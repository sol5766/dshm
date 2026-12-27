import { Speaker, TrajectoryItem, Fs, Radius } from 'appstate';
import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { CommonModifier, curves, LengthMetrics } from '@kit.ArkUI';
import { unifiedDataChannel } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { desktopPreferences } from './DesktopPreferencesCache';
import { pasteboard } from '@kit.BasicServicesKit';
import { i18n, resourceManager } from '@kit.LocalizationKit';
import { getRecord, getString } from 'connection';
import { FILE_UPLOAD_ENDPOINT, SESSION_CANCEL_ENDPOINT, SESSION_PROMPT_ENDPOINT } from 'dshcompat';
import { composerButtonMaterial, composerMaterial, copyText, dialogMaterial, openFileLocation, motionDuration, FormFactor, readDeviceFacts }
  from 'platform';
import { desktopFocusBox } from './DesktopFocus';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { DESKTOP_ATTACHMENT_DROP_TYPES, desktopClipboardHasAttachments, desktopClipboardHasText,
  desktopDroppedFiles } from './DesktopAttachmentIntake';
import type { DesktopDroppedFiles } from './DesktopAttachmentIntake';
import type { ModelOption, ModelSelection } from 'appstate';
import { desktopAssistantReasoningText } from './DesktopConversation';
import { desktopSessionMenuCopy, desktopSessionMenuExplicit, desktopSessionMenuLocale } from './DesktopSessionMenu';
import type { DesktopSessionMenuCopy } from './DesktopSessionMenu';
import { desktopConversationLabels, desktopConversationTemplate, desktopPermissionLabel, desktopPermissionPresetName } from './DesktopConversationLabels';
import { desktopCommandFace } from './DesktopCommandLocale';
import { desktopWorkspaceWriteUnavailable } from './DesktopSandboxCapacity';
import type { DesktopConversationLabels } from './DesktopConversationLabels';
import type { DesktopOpenInAppMenu, DesktopOpenInAppOption } from './DesktopOpenInApp';
import type { DesktopConversationLiveSnapshot, DesktopConversationSnapshot, DesktopLiveAssistantAttempt,
  DesktopLiveAssistantBlock, DesktopLiveAssistantCommit, DesktopPermissionOption,
  DesktopSettledAssistantBlock, DesktopSettledAssistantImage, DesktopTranscriptItem } from './DesktopConversation';
import { DesktopInteractionPane } from './DesktopInteractionPane';
import type { DesktopInteraction, DesktopQuestionAnswer } from './DesktopInteractions';
import type { DesktopQuestionProgress } from './DesktopQuestionDrafts';
import type { DesktopPlanDocument } from './DesktopPlan';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { DesktopArtifactsPane } from './DesktopArtifactsPane';
import { desktopFileTypeIcon } from './DesktopFileType';
import { DesktopWorkspacePicker } from './DesktopWorkspacePicker';
import type { DesktopWorkspacePickerSnapshot } from './DesktopWorkspacePickerModel';
import { DesktopAgentPresetPicker } from './DesktopAgentPresetPicker';
import { DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK, DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS,
  DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME,
  DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER,
  DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU,
  DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY, DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER,
  DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL, DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER,
  DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_BODY, DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE,
  DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE, DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES, DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT, DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS, desktopNativePluginAssistantTargetJson,
  DesktopNativePluginSurface, desktopNativePluginTarget } from './DesktopNativePluginSurface';
import { DesktopConversationRegionSurface } from './DesktopConversationRegionSurface';
import type { DesktopNativeBeforeSize, DesktopNativePluginMenuItem, DesktopNativeNodeSeatRect } from './DesktopNativePluginSurface';
import { desktopFileName, DesktopChangeTarget } from './DesktopArtifacts';
import { DesktopReplyFileVocabulary } from './DesktopReplyFileMentions';
import { DesktopHostActions } from './DesktopHostActions';
import { DesktopJobsControl } from './DesktopJobsControl';
import { DesktopSharedTasksSection, DesktopSubagentsControl, desktopSubagentPanelCounts, desktopTeamPanelCounts }
  from './DesktopSubagentsControl';
import type { DesktopSubagentPanelCounts } from './DesktopSubagentsControl';
import type { DesktopSubagentEntry } from './DesktopSubagents';
import type { DesktopFileRowModalState } from './DesktopFileRowActionProtocol';
import type { SessionListItem } from 'appstate';
import { DesktopProcessPane } from './DesktopProcessPane';
import type { DesktopProcessQuestionPanel } from './DesktopProcessPane';
import type { DesktopProcessGroup, DesktopToolStep } from './DesktopToolLog';
import { DesktopTranscriptDisclosureRow } from './DesktopTranscriptDisclosureRow';
import { DesktopTranscriptNoticeRow } from './DesktopTranscriptNotices';
import { DesktopCompactionRow } from './DesktopCompactionRow';
import { DesktopContextMessageRow, DesktopContextUnknownBlock } from './DesktopContextMessageRow';
import type { DesktopContextMessage } from './DesktopContextMessageModel';
import { DesktopQuestionHistoryView } from './DesktopQuestionHistoryView';
import type { DesktopQuestionHistoryRow } from './DesktopQuestionHistory';
import { DesktopTurnTriggerRow } from './DesktopTurnTriggerRow';
import { DesktopChatRunningStatus } from './DesktopChatRunningStatus';
import { DesktopReasoningStickyHeader, DesktopReasoningStickyScroll } from './DesktopReasoningStickyHeader';
import type { DesktopCompactionRow as DesktopCompactionInfo } from './DesktopCompactionModel';
import { DesktopUserMessageActions, desktopUserSlotBubbleNodeId,
  desktopUserSlotImagesNodeId } from './DesktopUserMessageActions';
import { desktopMessageReveal } from './DesktopMessageReveal';
import type { DesktopMessageReveal } from './DesktopMessageReveal';
import { observeDesktopHoverPointer, releaseDesktopHoverPointer } from './DesktopHoverPointer';
import { desktopTranscriptItemHasReasoningBlocks, desktopTranscriptItemIsResponse,
  desktopTranscriptRowsIncremental } from './DesktopTranscriptPresentation';
import { DesktopTranscriptListSource } from './DesktopTranscriptListSource';
import type { DesktopTranscriptListItem } from './DesktopTranscriptListSource';
import type { DesktopTranscriptDisclosure, DesktopTranscriptPolicy, DesktopTranscriptRow,
  DesktopTranscriptRowsState, DesktopTranscriptTurn } from './DesktopTranscriptPresentation';
import type { DesktopSubmissionEcho } from './DesktopSubmissionEcho';
import { DesktopTrajectoryPane } from './DesktopTrajectoryPane';
import { DesktopChatHistoryEdge, DesktopChatReturnToTail, desktopChatHistoryState } from './DesktopChatScrollControls';
import { DesktopTurnOutline } from './DesktopTurnOutline';
import { desktopTurnOutlineItems } from './DesktopTurnOutlineModel';
import type { DesktopTurnOutlineEntry, DesktopTurnOutlineItem } from './DesktopTurnOutlineModel';
import { DesktopCordisCardView } from './DesktopCordisCardView';
import { desktopCordisAction, desktopCordisCardIcon, desktopCordisCardTitle } from './DesktopCordisCards';
import type { DesktopCordisCard } from './DesktopCordisCards';
import type { DesktopCordisRuntime } from './DesktopCordisRuntime';
import type { DesktopCordisWebLocation } from './DesktopWorkspaceHandoff';
import { DesktopCommandPalette, DesktopPaletteRow } from './DesktopCommandPalette';
import { desktopLauncherIcon, desktopLauncherIconKey } from './DesktopLauncherIcons';
import { activeDesktopSlash, commandCandidates, commandInvocation, desktopComposerArgumentToken,
  desktopCommandIconData, desktopPlusMenuSection, resolveDesktopCommand } from './DesktopCommands';
import { DesktopSkill, desktopMayHaveSkillReference, desktopSkillCandidates } from './DesktopSkills';
import { desktopPreparingSkillTool } from './DesktopSkillToolModel';
import { DesktopSkillToolRow } from './DesktopSkillToolRow';
import type { DesktopCommand, DesktopCommandContribution, DesktopCommandRecord, DesktopSlashToken } from './DesktopCommands';
import { loadDesktopPluginComponentSearch } from './DesktopPluginComponentSearch';
import type { DesktopPluginComponentSearchFactory } from './DesktopPluginComponentSearch';
import { desktopMenuOptions, desktopPluginEntryItems } from './DesktopMenuOptions';
import { DesktopMenuRow } from './DesktopMenuList';
import { DesktopModelPicker } from './DesktopModelPicker';
import { activeDesktopReference, desktopDraftFileReferencePath, desktopReferenceChoices, desktopReferenceCrumbs, desktopReferenceText,
  desktopFileReferenceInsertion, desktopSettledReference } from './DesktopReferences';
import type { DesktopReferenceChoice, DesktopReferenceCrumb, DesktopReferenceToken } from './DesktopReferences';
import { DesktopGoalBar } from './DesktopGoalBar';
import { DesktopPlanModeChip } from './DesktopPlanModeChip';
import { DesktopTimelineDock } from './DesktopTimelineDock';
import { DesktopGoalAction, DesktopGoalRef } from './DesktopGoal';
import { DesktopRating, DesktopRatingFailure } from './DesktopFeedback';
import { DesktopReferenceMessage } from './DesktopReferenceMessage';
import { desktopSecretRanges } from './DesktopSecretMask';
import { DesktopReferenceAction } from './DesktopReferenceActions';
import type { DesktopFileReferenceOffer } from './DesktopReferenceActions';
import { DesktopReplyActions } from './DesktopReplyActions';
import { DesktopChatUsageDock } from './DesktopChatUsage';
import type { DesktopReplyMedia } from './DesktopReplyMedia';
import { DesktopVoiceInput } from './DesktopVoiceInput';
import { DesktopContextMeter } from './DesktopContextMeter';
import { DesktopTodoDock } from './DesktopTodoDock';
import type { DesktopVoiceInsertion } from './DesktopVoiceInput';
import { DesktopWorkflowPane } from './DesktopWorkflowPane';
import { DesktopActionCardPane } from './DesktopActionCardPane';
import { desktopHideActionCardFences } from './DesktopActionCards';
import type { DesktopActionCard } from './DesktopActionCards';
import { desktopTeamBoardVisible } from './DesktopTeam';
import type { DesktopWorkflowView } from './DesktopWorkflowTimeline';
import { DesktopQueueDock } from './DesktopQueueDock';
import { DesktopDraftAttachmentCard, DesktopDraftAttachmentRail, DesktopAttachmentThumbnail } from './DesktopAttachments';
import { desktopQueueFileSize } from './DesktopPromptQueue';
import type { DesktopDraftAttachment, DesktopMediaAttachment } from './DesktopAttachments';
import { DesktopMessageFileCard } from './DesktopMessageFileCard';
import type { QueueActionBody } from 'appstate';
import { DesktopDraftEditor } from './DesktopDraftEditor';
import type { DesktopDraftQuoteMarker } from './DesktopDraftEditor';
import { desktopMessageQuotes, desktopQuoteWire } from './DesktopMessageQuotes';
import { clearDesktopTranscriptTextSelection, desktopTranscriptQuoteMenu } from '../view/DesktopTranscriptQuoteSelection';
import { DEFAULT_DESKTOP_TYPOGRAPHY, desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import type { DesktopTypography } from './DesktopTheme';
import { DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_ELEVATION_PANEL_RADIUS, DESKTOP_HAIRLINE_BORDER,
  DESKTOP_MENU_BLUR, DESKTOP_RADIUS_LG,
  DESKTOP_RADIUS_PILL, DESKTOP_RADIUS_SM, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL,
  DESKTOP_TYPE_TABLE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import lazy { DesktopReasoningBody } from './DesktopReasoningBody';
import { desktopDraftCommandDeletion, desktopDraftEditorOffset, desktopDraftTriggerText, desktopDraftWireOffset,
  desktopNormalizeDraftCommand, EMPTY_DESKTOP_DRAFT, desktopDraftQuoteReplacement, desktopRecalledQuoteReferences,
  replaceDesktopDraftRange, sameDesktopDraft } from './DesktopDraftReferences';
import type { DesktopComposerDraft, DesktopDraftReference } from './DesktopDraftReferences';
import { desktopPromptHistoryStep } from './DesktopPromptHistory';
import { DesktopStopSequence } from './DesktopStopSequence';
import type { DesktopStopRegion, DesktopStopTarget } from './DesktopStopSequence';
import { DesktopConversationWidthHandle } from './DesktopConversationWidthHandle';
import { advanceDesktopConversationWidthDrag, beginDesktopConversationWidthDrag, commitDesktopConversationWidthDrag,
  desktopConversationIdealWidth, desktopConversationWidthGeometry, desktopConversationWidthPreference } from './DesktopConversationWidth';
import type { DesktopConversationWidthDrag, DesktopConversationWidthGeometry,
  DesktopConversationWidthSide } from './DesktopConversationWidth';
import { readDesktopConversationWidth, readDesktopSessionPanelPinned, readDesktopSessionPanelSections,
  saveDesktopConversationWidth, saveDesktopSessionPanelPinned, saveDesktopSessionPanelSections } from './DesktopWorkspacePreference';
import { desktopSessionPanelDropAt, desktopSessionPanelSections, moveDesktopSessionPanelSection } from './DesktopSessionPanelSections';
import type { DesktopSessionPanelDrop, DesktopSessionPanelSectionBounds, DesktopSessionPanelSectionId }
  from './DesktopSessionPanelSections';
import { desktopSessionPanelLayout } from './DesktopSessionPanelLayout';
import type { DesktopSessionPanelLayout } from './DesktopSessionPanelLayout';
import { desktopSessionDirectory } from './DesktopSessionDirectory';
import type { DesktopSessionDirectory } from './DesktopSessionDirectory';
import { DesktopSessionEnvironmentPanel } from './DesktopSessionEnvironmentPanel';
import { DesktopScheduleCatalog, desktopScheduleSessionTaskIds } from './DesktopScheduleCatalog';
import type { DesktopScheduleCatalogSnapshot } from './DesktopScheduleCatalog';

// WebUI 的 .scroll 左右内边距 = composer 侧边留白 16px + 16px = 32px（ChatView.module.css:32）。
const TRANSCRIPT_SIDE_INSET: number = 32;
// WebUI 的 .scroll 上下内边距是 16px（ChatView.module.css:32）；reasoning 吸附点共用此值，随之上移 4。
const TRANSCRIPT_VERTICAL_INSET: number = 16;
// 尾部跟随：16ms 流式 tick 合并调度（沿用旧 30ms 延迟等一帧布局），实际滚到底之间至少间隔 80ms；
// 合并窗口内到达的新内容仍由同一计时器收尾，不丢最后一段。
const TAIL_FOLLOW_DELAY_MS: number = 30;
const TAIL_FOLLOW_MIN_INTERVAL_MS: number = 80;
const COMPOSER_SIDE_INSET: number = 16;
const COMPOSER_FRAME_EXTRA: number = 32;
// ConversationRoot leaves 2vp at the outer edge and 5vp for the reserved scrollbar.
const HERO_SCROLL_GUTTER: number = 7;
const COMPOSER_DOCK_INSET: number = 8;
const COMPOSER_MIN_HEIGHT: number = 36;
// WebUI 的 hero 输入区有更高的下限：`.hero .input { min-height: 52px }`（InputBar.module.css:255-259，
// 两行文本 + 4 上内边距），停靠态仍是 36。
const COMPOSER_HERO_MIN_HEIGHT: number = 52;
// WebUI 工具行间距是 gap: 12px（InputBar.module.css:278、304-310、320），
// 卡片容器宽度低于 560px 时收敛到 8px（InputBar.module.css:324-330）。
const COMPOSER_TOOLBAR_GAP: number = 12;
const COMPOSER_TOOLBAR_GAP_COMPACT: number = 8;
const COMPOSER_TOOLBAR_COMPACT_WIDTH: number = 560;
const COMPOSER_TOOLBAR_BUTTON: number = 32;
// DesktopModelPicker 窄态触发器固定占 44vp（8 左内距 + 16 图标 + 4 间距 + 12 尾部槽 + 4 右内距，
// ModelSelect.module.css:69-85）。工具行单行判定必须按模型实际最小宽度预留，不能沿用 32vp 按钮口径，
// 否则分给模型 32–43vp 时仍判 NoWrap，44vp 触发器会越出 trailing 槽。
const COMPOSER_MODEL_PICKER_MIN_WIDTH: number = 44;
const COMPOSER_PERMISSION_COMPACT_WIDTH: number = 220;
// 权限药丸菜单按内容量宽后再钳住（同共享 Menu 行度量：MenuSurface 4vp×2 + 行内 8vp×2 计 24，
// 图标/尾勾各 14vp + 6vp 间隙计 20，Auto 的 EXP badge 连间隙预留 40）。
const PERMISSION_MENU_WIDTH_MIN: number = 144;
const PERMISSION_MENU_WIDTH_MAX: number = 320;
const PERMISSION_MENU_ROW_CHROME: number = 24;
const PERMISSION_MENU_ICON_SLOT: number = 20;
const PERMISSION_MENU_TRAILING_SLOT: number = 20;
const PERMISSION_MENU_BADGE_SLOT: number = 40;
const COMPOSER_MAX_HEIGHT: number = 336;
// 原版 Maid Atelier 输入卡蕾丝：三块 54×33 的贴图段（左右横向平铺、中间单图），
// 原版左右各内缩 53；窄卡先收内缩，超出部分由 12 高的可视窗口裁掉。
const COMPOSER_SKIN_LACE_SEGMENT: number = 54;
const COMPOSER_SKIN_LACE_TILE_HEIGHT: number = 33;
const COMPOSER_SKIN_LACE_INSET: number = 53;
const COMPOSER_SKIN_LACE_VISIBLE: number = 12;
// 非 embedded 的非 width-axis 快路径沿用旧上限（WebUI 的 --dsh-chat-content-width 默认 748px）。
const MAIN_FALLBACK_CONTENT_MAX: number = 748;
const MAIN_FALLBACK_DOCK_MAX: number = 688;
// 右坞 embedded（ConversationRoot.module.css `.embeddedBody`）：
// --dsh-chat-content-width: min(calc(100% - 32px), 880px)；原版 ChatView.module.css `.scroll` 在
// embedded 左右各 calc(8vp+16vp)=24，`.column` max-width 的百分比基于 Scroll 内容框后再减 32。
const EMBEDDED_CONTENT_MAX: number = 880;
// 第一层：转录区 `.scroll` 左右各 24（8+16）。
const EMBEDDED_TRANSCRIPT_SIDE_INSET: number = 24;
// 第二层：转录列 `.column` 的 CSS 32 约束，基于 Scroll 内容框再扣。
const EMBEDDED_TRANSCRIPT_COLUMN_SIDE_INSET: number = 32;
// --dsh-composer-side-clearance: 8px（InputBar `.root` 左右外距）。
const EMBEDDED_COMPOSER_SIDE_CLEARANCE: number = 8;
// --dsh-composer-card-max-width: min(calc(100% - 16px), 912px)：
// 百分比基准是 `.root` 内框（hostWidth - 2×8），再减 16 得窄档有效卡宽 hostWidth - 32。
const EMBEDDED_COMPOSER_CARD_SIDE_INSET: number = 16;
const EMBEDDED_COMPOSER_CARD_MAX: number = 912;
// WebUI Modal.module.css:70-96、TeamDisableConfirmation.module.css:15-20、Button.module.css:11-25：
// 警告态弹层标题 16/24/500，正文与页脚按钮 14/22（按钮高 36、r12）。
const TEAM_DIALOG_TITLE_LINE: number = 24;
const TEAM_DIALOG_BODY_LINE: number = 22;
let nextComposerFocusId: number = 0;
const SESSION_PANEL_END: number = 8;
const SESSION_PANEL_TOP: number = 12;
const SESSION_PANEL_TOGGLE_ID: string = 'desktopSessionEnvironmentToggle';
const STOP_MODIFIER_KEYS: number[] = [KeyCode.KEYCODE_SHIFT_LEFT, KeyCode.KEYCODE_SHIFT_RIGHT,
  KeyCode.KEYCODE_CTRL_LEFT, KeyCode.KEYCODE_CTRL_RIGHT, KeyCode.KEYCODE_ALT_LEFT, KeyCode.KEYCODE_ALT_RIGHT];
/** 斜杠面板里的「原版插件命令」入口；独立于命令缓存，选取后只打开投影浮层。 */
const DESKTOP_ORIGINAL_COMMAND_ENTRY: string = 'entry:desktop-original-plugin-commands';
/** 输入框「+」斜杠面板里的「原版输入框停靠」入口；选取后同样只打开投影浮层，不替换任何输入字符。 */
const DESKTOP_ORIGINAL_DOCK_ENTRY: string = 'entry:desktop-original-composer-dock';
/** 原版输入卡底部停靠槽（conversation.composer.dock）在原生输入卡里让出的最大高度（vp）。 */
const COMPOSER_DOCK_MAX_HEIGHT: number = 240;
const COMPOSER_DOCK_SEAT_ID: string = 'conversation.composer.dock';

interface DesktopMessageBodyScan {
  body: string;
  at: boolean;
  secret: boolean;
  quote: boolean;
  skill: boolean;
}

const desktopMessageBodyScans: WeakMap<Object, DesktopMessageBodyScan> = new WeakMap<Object, DesktopMessageBodyScan>();

/** 用户消息正文扫描按事件载荷实例缓存：@ / 密钥 / 引用 / 技能只在正文变化时重扫。 */
function desktopMessageBodyScan(item: Object, body: string): DesktopMessageBodyScan {
  const cached = desktopMessageBodyScans.get(item);
  if (cached !== undefined && cached.body === body) { return cached; }
  const next: DesktopMessageBodyScan = {
    body: body, at: body.includes('@'), secret: desktopSecretRanges(body).length > 0,
    quote: desktopMessageQuotes(body).length > 0, skill: desktopMayHaveSkillReference(body)
  };
  desktopMessageBodyScans.set(item, next);
  return next;
}

interface DesktopAssistantBlockSplit {
  reasoning: DesktopSettledAssistantBlock[];
  response: DesktopSettledAssistantBlock[];
}

const desktopAssistantBlockSplits: WeakMap<Object, DesktopAssistantBlockSplit> =
  new WeakMap<Object, DesktopAssistantBlockSplit>();

/** 已结算 assistant 块拆分按数组实例缓存：同一结算项重绘不重复 filter。 */
function desktopAssistantBlockSplit(blocks: DesktopSettledAssistantBlock[]): DesktopAssistantBlockSplit {
  const cached = desktopAssistantBlockSplits.get(blocks);
  if (cached !== undefined) { return cached; }
  const split: DesktopAssistantBlockSplit = {
    reasoning: blocks.filter((block: DesktopSettledAssistantBlock): boolean => block.kind === 'reasoning'),
    response: blocks.filter((block: DesktopSettledAssistantBlock): boolean => block.kind !== 'reasoning')
  };
  desktopAssistantBlockSplits.set(blocks, split);
  return split;
}

interface DesktopTranscriptProjectionCache {
  transcript?: DesktopTranscriptItem[];
  turns?: DesktopTranscriptTurn[];
  displayMode: string;
  collapseTiming: string;
  foldedReplies: string;
  stepGrouping: string;
  liveProcessDetail: boolean;
  settledReasoningPreview: boolean;
  foldCompletedTurns: boolean;
  pending: boolean;
  previewPrefix: string;
  developerTools: boolean;
  historyRowVisible: boolean;
  sessionId: string;
  transcriptListSession: string;
  expandedReasoning: Map<string, number[]>;
}

interface DesktopTranscriptCellCache {
  sessionId: string;
  prefix: string;
  row: DesktopTranscriptRow;
  cell: DesktopTranscriptListItem;
}

/** 窄 live 通道先于结构快照回调到达时暂存的 reasoning 保留请求，待 refreshTranscript 后兑现。 */
interface DesktopPendingLiveRetention {
  sequence: number;
  indices: number[];
}

interface DesktopQuestionReviewSelection {
  callId: string;
  openedAfter: number;
  page: number;
}

interface DesktopInputOverlayCapture {
  serial: number;
  draftRev: number;
  sessionId: string;
  text: string;
  start: number;
  end: number;
  selectionStart: number;
  selectionEnd: number;
}

export interface DesktopUserSlotProjection {
  session: string;
  anchorId: string;
  mode: string;
  width: number;
  height: number;
}

interface DesktopInputOverlayDismissRequest {
  serial: number;
  x: number;
  y: number;
}

/**
 * 右槽动作令牌：只是"签发那一刻"的凭据，不含正文。
 * `sessionId` / `draftRev` 回传是给页面做一致性对照的，原生侧仍以自己存的副本为准。
 */
interface DesktopInputRightActionCapture {
  serial: number;
  sessionId: string;
  draftRev: number;
}

/**
 * 原位通道的一条节点矩形（vp，相对承载正文的 Stack）。
 * key 是**核心 chat 节点 key**（`${kind.length}:${kind}${id}`，命令 `7:command<id>`、
 * 工具 `9:tool-call<callId>`），与插件 seat 的 `data-chat-node-key` 逐字对位；
 * 禁止末段 / 前缀变体，会话唯一性由载荷 `sessionId` 与精确 key 双闸门保证。
 */
interface DesktopNodeLaneRect {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  turn?: number;
  seq?: number;
  maxWidth?: number;
  measureOnly?: boolean;
  ownerHeight?: number;
  confirmed?: boolean;
  /** 内层过程组滚动裁剪：相对完整行顶/底要裁掉的非负 vp 像素（不含外层滚动）。 */
  clipTop?: number;
  clipBottom?: number;
}

export interface DesktopComposerSkinLaceProps {
  lace: string;
  cardWidth: number;
}

/** 两个输入面只共享装饰，不占据布局空间或接管操作。 */
@Builder
export function DesktopComposerSkinLace($$: DesktopComposerSkinLaceProps) {
  if ($$.lace.length > 0) {
    Row({ space: 16 }) {
      Column().layoutWeight(1).height(COMPOSER_SKIN_LACE_VISIBLE)
        .backgroundImage($$.lace, ImageRepeat.X)
        .backgroundImageSize({ width: COMPOSER_SKIN_LACE_SEGMENT, height: COMPOSER_SKIN_LACE_TILE_HEIGHT })
        .backgroundImagePosition({ x: -4, y: 0 })
        .hitTestBehavior(HitTestMode.None)
      Column().width(COMPOSER_SKIN_LACE_SEGMENT).height(COMPOSER_SKIN_LACE_VISIBLE)
        .backgroundImage($$.lace)
        .backgroundImageSize({ width: COMPOSER_SKIN_LACE_SEGMENT, height: COMPOSER_SKIN_LACE_TILE_HEIGHT })
        .backgroundImagePosition(Alignment.Top)
        .hitTestBehavior(HitTestMode.None)
      Column().layoutWeight(1).height(COMPOSER_SKIN_LACE_VISIBLE)
        .backgroundImage($$.lace, ImageRepeat.X)
        .backgroundImageSize({ width: COMPOSER_SKIN_LACE_SEGMENT, height: COMPOSER_SKIN_LACE_TILE_HEIGHT })
        .backgroundImagePosition(Alignment.TopEnd)
        .hitTestBehavior(HitTestMode.None)
    }
    .width('100%').height(COMPOSER_SKIN_LACE_VISIBLE)
    .padding({ left: Math.min(COMPOSER_SKIN_LACE_INSET, $$.cardWidth / 8),
      right: Math.min(COMPOSER_SKIN_LACE_INSET, $$.cardWidth / 8) })
    .clip(true).opacity(0.38)
    .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
  }
}

@Component
export struct DesktopConversationPane {
  private readonly stopSequence = new DesktopStopSequence();
  host?: DesktopHostActions;
  cordis?: DesktopCordisRuntime;
  replyMedia?: DesktopReplyMedia;
  @Prop @Watch('onSnapshotChanged') snapshot: DesktopConversationSnapshot | undefined = undefined;
  /**
   * 流式窄通道：partial / liveAttempt / liveAssistantCommit / preparingTool 从结构快照拆出，
   * 父级每帧只重置这一组窄字段；结构快照未变时不再重置整份 @Prop snapshot。
   * 未接入窄通道的宿主（嵌入会话/右坞直传 snapshot）保持 undefined，读取时回退 snapshot 自带字段。
   */
  @Prop @Watch('onLiveSnapshotChanged') live: DesktopConversationLiveSnapshot | undefined = undefined;
  @Prop @Watch('refreshSessionPanelSubagents') sessionSummaries: SessionListItem[] = [];
  @Prop @Watch('composerDockModeChanged') embedded: boolean = false;
  @Prop settledLinkFocusOwner: string = '';
  @Prop settledLinkFocusOccurrence: string = '';
  onSettledKeyboardLink?: (href: string) => void;
  @Prop @Watch('codingToolsChanged') developerTools: boolean = true;
  /** 插件清单变化代号：透传给原版输入浮层，让它在停用 / 启用后重载、右槽跟着来去。 */
  @Prop @Watch('pluginEpochChanged') pluginEpoch: number = 0;
  /**
   * R25-7 零第三方硬门禁：来自 DesktopWorkspace 的真实 bundle 清单结论。
   * false（已知零第三方贡献）时所有原版整页宿主都不挂载；翻真后按既有探针路径恢复。
   */
  @Prop @Watch('pluginCompatibleChanged') pluginCompatible: boolean = false;
  /** R25-7：页面真实可见性（工作台 pageActive && pageVisible）；整域探针不可见时停轮询。 */
  @Prop @Watch('composerPluginVisibilityChanged') pageVisible: boolean = true;
  onTimelineReceipt: (session: string, tree: string, task: string) => void = (): void => {};
  onSubagent: (entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[]) => void = (): void => {};
  onSubagentAside: (entry: DesktopSubagentEntry, parents: DesktopSubagentEntry[]) => void = (): void => {};
  onSubagentParent: (child: DesktopSubagentEntry) => void = (): void => {};
  onOpenMain: () => void = (): void => {};
  @Prop title: ResourceStr = '';
  @Prop sessionTitleActions: MenuElement[] = [];
  @Prop sessionOpenInApp?: DesktopOpenInAppMenu;
  @Prop @Watch('composerWorkspaceChanged') sessionDirectory: string = '';
  @Prop @Watch('composerWorkspaceChanged') workspaceDirectory: string = '';
  @Prop localSessionHost: boolean = false;
  /**
   * 会话头部「插件工具」入口的宿主启动链接：**只有宿主在线**时由 DesktopWorkspace 传入，
   * 空串即入口不出现（宿主未就绪 / 未认证时不能凭空长出一颗钮）。
   */
  @Prop @Watch('pluginToolsChanged') pluginLaunchUrl: string = '';
  /**
   * 打开原版客户端命令投影浮层；会话 id 在点击时锁定，原生草稿与会话都不切换。
   * `action` 非空表示由第三方 commandUi 贡献行发起：父级把该候选行 id 交给同一浮层的
   * 既有 `inlineMenuAction` 一次性选择通道，由原版控制器 `pick(source,index)` 承接。
   */
  onOpenPluginCommandMenu: (session: string, leading: boolean,
    applyInput: (kind: string, text: string, keepOpen: boolean) => boolean,
    restoreFocus: () => void, action: string) => void =
    (_session: string, _leading: boolean,
      _applyInput: (kind: string, text: string, keepOpen: boolean) => boolean,
      _restoreFocus: () => void, _action: string): void => {};
  @Prop @Watch('scheduleComposerSync') draft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  @Prop @Watch('scheduleComposerSync') draftSessionId: string = '';
  @Prop @Watch('scheduleComposerSync') appearance: string = 'system';
  @Prop @Watch('onTypographyChanged') typography: DesktopTypography = DEFAULT_DESKTOP_TYPOGRAPHY;
  @Prop @Watch('syncSessionMenuLocale') locale: string = 'system';
  @Prop @Watch('insertFileReference') referenceOffer: DesktopFileReferenceOffer | undefined = undefined;
  @Prop @Watch('pendingInteractionChanged') interactions: DesktopInteraction[] = [];
  @Prop attachments: DesktopDraftAttachment[] = [];
  @Prop @Watch('onPermissionBusyChanged') busy: boolean = false;
  @Prop stopping: boolean = false;
  @Prop terminalOpen: boolean = false;
  @Prop filesOpen: boolean = false;
  @Prop rightDockOpen: boolean = false;
  @Prop timelineOpen: boolean = false;
  @Prop timelineRoot: string = '';
  @Prop timelineDecimals: number = 2;
  @Prop timelineSegmented: boolean = true;
  onTimelineDockToggle: (session: string, tree: string) => void = (): void => {};
  onTimelineDockRemove: (session: string, tree: string) => Promise<boolean> = (): Promise<boolean> => Promise.resolve(false);
  onTimeline: () => void = (): void => {};
  @Prop @Watch('composerNoticeChanged') commandError: string = '';
  @Prop menuOptions: MenuOptions | undefined = undefined;
  @Prop copyingTranscript: boolean = false;
  @Prop exportingLog: boolean = false;
  @Prop choosingFeedback: boolean = false;
  @Prop forking: boolean = false;
  @Prop replyForkAllowed: boolean = false;
  @Prop composerPromptAllowed: boolean = false;
  @Prop @Watch('composerCancelAccessChanged') composerCancelAllowed: boolean = false;
  @Prop composerUploadAllowed: boolean = false;
  /** The page can record one waiting intent even though the host cannot send yet. */
  @Prop composerIntentAllowed: boolean = false;
  /** 原版 Maid Atelier 输入卡顶部的蕾丝贴图（data URI）；空串表示不渲染。 */
  @Prop composerSkinLace: string = '';
  /**
   * Parent-owned copy for a send the user already made while the host was still
   * booting. It occupies the tail slot of the live reply, so real streamed output
   * replaces it in place instead of adding another row; empty means show nothing.
   */
  @Prop @Watch('hostStartupSendNoticeChanged') hostStartupSendNotice: string = '';
  /** Waiting / unconfirmed copy from the page; empty while nothing is pending. */
  @Prop @Watch('composerNoticeChanged') sendNotice: string = '';
  /** 有资源文案的草稿提示（restored / busy / attachments …），由面板用 `$r` 解析。 */
  @Prop @Watch('composerNoticeChanged') sendNoticeKey: string = '';
  /** 宿主给出的具体拒绝原因（例如没选模型），跟在「发送结果未确认」下面一行显示。 */
  @Prop @Watch('composerNoticeChanged') sendProblem: string = '';
  @Prop sendCancelVisible: boolean = false;
  onSendCancel: () => void = (): void => {}
  composerActionAllowed: (session: string, endpoint: string) => boolean = (): boolean => false;
  onFork: (sessionId: string, atSeq: number) => void = (_sessionId: string, _atSeq: number): void => {};
  onDraft: (session: string, value: DesktopComposerDraft) => void = () => {};
  onAddAttachment: () => void = () => {};
  onDropAttachments: (files: DesktopDroppedFiles) => void = (_files: DesktopDroppedFiles): void => {};
  onPasteAttachments: () => void = (): void => {};
  onOpenImage: (row: DesktopMediaAttachment) => void = (_row: DesktopMediaAttachment): void => {};
  onLink?: (href: string) => void;
  onRemoveAttachment: (receiptId: string) => void = () => {};
  onSend: (alternateDelivery: boolean) => void = (_alternateDelivery: boolean): void => {};
  /**
   * 右侧插件控件请求发送（`conversation.input.right`）：文本已经过一次性令牌与状态校验。
   * 可选第三参是整包载荷 JSON（暂存附件与引用片段）；各宿主接线决定是否并入本次发送。
   * 返回 false 表示宿主没有发出（页面不得当作已发送）。
   */
  onInputRightSubmit: (text: string, payloadJson?: string) => boolean =
    (_text: string, _payloadJson?: string): boolean => false;
  onQueueAction: (session: string, id: string, action: QueueActionBody) => Promise<string> =
    (_session: string, _id: string, _action: QueueActionBody): Promise<string> => Promise.resolve('');
  onSteerQueue: () => void = (): void => {};
  onLoadModels: (refresh: boolean) => void = () => {};
  onModelsSettings: () => void = () => {};
  onPluginDetails: (name: string, title: string, description: string) => void = (): void => {};
  onBrowsePlugins?: () => void;
  onCreatePlugin?: () => void;
  onLoadCommands: () => void = () => {};
  onLoadSkills: () => void = (): void => {};
  onCommand: (name: string) => Promise<string> = (_name: string): Promise<string> => Promise.resolve('');
  onSelectModel: (selection: ModelSelection) => Promise<string> =
    (_selection: ModelSelection): Promise<string> => Promise.resolve('');
  onSlashPermission: (preset: string) => Promise<string> = (_preset: string): Promise<string> => Promise.resolve('');
  onStop: () => void = () => {};
  onContinue: (sequence: number) => void = (_sequence: number): void => {};
  onEarlier: () => void = () => {};
  onWeb: () => void = () => {};
  onCordisWeb: (location: DesktopCordisWebLocation) => void = (): void => {};
  onCopyTranscript: () => void = () => {};
  onExportLog: (sessionId: string) => void = (_sessionId: string): void => {};
  onSessionFeedback: (sessionId: string) => Promise<string> = (_sessionId: string): Promise<string> => Promise.resolve('');
  onWarmFeedback: (sessionId: string) => void = (_sessionId: string): void => {};
  onReplyRating: (sessionId: string, messageId: string, rating: DesktopRating) => Promise<DesktopRatingFailure> =
    (_sessionId: string, _messageId: string, _rating: DesktopRating): Promise<DesktopRatingFailure> =>
      Promise.resolve(DesktopRatingFailure.NONE);
  @Prop heroWorkspace: DesktopWorkspacePickerSnapshot =
    { owner: '', rows: [], selectedId: '', ready: false, loading: false, disabled: true, directoryAvailable: false };
  @Prop heroWorkspaceTitle: ResourceStr = '';
  @Prop heroWindowWidth: number = 0;
  onHeroWorkspacePick: (id: string) => void = (_id: string): void => {};
  onHeroWorkspaceAdd: () => void = (): void => {};
  @Prop heroOptionsAvailable: boolean = false;
  onPickWorkspaceDirectory?: () => Promise<string>;
  onHeroOptions: (sessionId: string) => void = (_sessionId: string): void => {};
  /** 原版消息操作入口的可用性：由 Workspace 按宿主 / 会话态给出，面板再叠加自身归属判定。 */
  @Prop assistantActionsAvailable: boolean = false;
  /**
   * R265：原版文件树行内动作。父级（Workspace）把 opt-in、一次性请求与「当前租约是否有
   * 原版 Modal」的判定传下来；面板只负责把它接到既有 `conversation-node` 隐藏探针，
   * 并在 Modal 可交互时把同一块已就绪 carrier 放大到可见可交互。请求空串 = 无请求。
   */
  @Prop fileRowHostEnabled: boolean = false;
  @Prop fileRowRequest: string = '';
  @Prop fileRowInvoke: string = '';
  @Prop fileRowModalVisible: boolean = false;
  @Prop fileRowModalInteractive: boolean = false;
  onFileRowEvent: (raw: string) => void = (_raw: string): void => {};
  onFileRowModalState: (state: DesktopFileRowModalState) => void =
    (_state: DesktopFileRowModalState): void => {};
  /** 会话视图面白名单正文槽当前有插件注册的数量（0 = 无注册，默认与旧行为一致）。 */
  @Prop chatBodySlotCount: number = 0;
  onAssistantActions: (sessionId: string, messageId: string, turn: number, endSeq: number) => void =
    (_sessionId: string, _messageId: string, _turn: number, _endSeq: number): void => {};
  /** 打开已完成回复的整段原版渲染；参数与 onAssistantActions 相同，由 Workspace 接线。 */
  onOriginalAssistantRender: (sessionId: string, messageId: string, turn: number, endSeq: number) => void =
    (_sessionId: string, _messageId: string, _turn: number, _endSeq: number): void => {};
  @Prop userSlotProjection: DesktopUserSlotProjection | undefined = undefined;
  /**
   * 用户消息子槽（images / content / text / text-node）：同一权威 user 消息 id 与
   * turn / seq，只多一个精确模式；由 Workspace 挂到对应的原生浮层挂载点。
   */
  onOriginalUserSlot: (sessionId: string, mode: string, messageId: string, turn: number,
    seq: number) => void =
    (_sessionId: string, _mode: string, _messageId: string, _turn: number, _seq: number): void => {};
  /**
   * 正文滚动：用户子槽浮层贴着真实气泡，滚动时由 Workspace 重读同一节点 key 的矩形；
   * 气泡移出会话视口 / 被虚拟化回收时立即关掉浮层，不让 ArkWeb 留在原地。
   */
  onTranscriptScroll: () => void = (): void => {};
  onOriginalActionCard: (sessionId: string, messageId: string, turn: number, endSeq: number, cardId: string) => void =
    (_sessionId: string, _messageId: string, _turn: number, _endSeq: number, _cardId: string): void => {};
  onTerminal: () => void = () => {};
  onFiles: () => void = () => {};
  onRightDock: () => void = () => {};
  /** 自动化任务目录（与排程面板共用同一份 `DesktopWorkspaceData.scheduleCatalog`）。 */
  scheduleCatalog?: DesktopScheduleCatalog;
  /** 点击会话头 chip：焦点任务 id（下一次运行最早的那条）。 */
  onScheduleTask: (taskId: string) => void = (_taskId: string): void => {};
  onSessionPanelBackChanged?: (dismiss: (() => void) | undefined) => void;
  onPermission: (preset: string) => void = () => {};
  onDecision: (id: string, allow: boolean) => void = (_id: string, _allow: boolean): void => {};
  onAnswer: (id: string, answers: DesktopQuestionAnswer[]) => void =
    (_id: string, _answers: DesktopQuestionAnswer[]): void => {};
  onQuestionProgress: (id: string, progress: DesktopQuestionProgress, engage: boolean) => void =
    (_id: string, _progress: DesktopQuestionProgress, _engage: boolean): void => {};
  onQuestionHold: (id: string) => void = (_id: string): void => {};
  onQuestionFocus: (id: string, focused: boolean) => void = (_id: string, _focused: boolean): void => {};
  onQuestionClose: (id: string) => void = (_id: string): void => {};
  onQuestionResume: (id: string) => void = (_id: string): void => {};
  onExitPlanMode: (session: string) => Promise<string> = (_session: string): Promise<string> => Promise.resolve('');
  onTeamMode: (id: string, enabled: boolean) => Promise<string> = (): Promise<string> => Promise.resolve('');
  onGoalAction: (action: DesktopGoalAction, ref: DesktopGoalRef, objective: string) => Promise<string> =
    (_action: DesktopGoalAction, _ref: DesktopGoalRef, _objective: string): Promise<string> => Promise.resolve('');
  onPlanPreview: (plan: DesktopPlanDocument) => void = (_plan: DesktopPlanDocument): void => {};
  onPlanReviewMounted?: (sessionId: string, plan: DesktopPlanDocument) => void;
  onOpenCompaction: (sequence: number, isCurrent: () => boolean) => Promise<ResourceStr | undefined> =
    (_sequence: number, _isCurrent: () => boolean): Promise<ResourceStr | undefined> => Promise.resolve(undefined);
  onPlanDecision: (id: string, approve: boolean) => void = (_id: string, _approve: boolean): void => {};
  onPlanResume: (id: string) => void = (_id: string): void => {};
  onReferenceFileAction: (action: DesktopReferenceAction, path: string, name: string) => void =
    (_action: DesktopReferenceAction, _path: string, _name: string): void => {};
  onArtifactFile: (path: string, name: string) => void = (_path: string, _name: string): void => {};
  onArtifactAction: (path: string, name: string, reveal: boolean) => void =
    (_path: string, _name: string, _reveal: boolean): void => {};
  onChanges: (target: DesktopChangeTarget) => void = (_target: DesktopChangeTarget): void => {};
  /** 滚动时把「首个可见消息序号 / 消息总数」报给外层，供跨端交接还原滚动位置。 */
  onTranscriptAnchor: (first: number, count: number) => void = (_first: number, _count: number): void => {};
  /** 从 WebUI 带回来的滚动比例（0–1）；负数表示这次不用还原。 */
  @Prop @Watch('onTranscriptRestoreRatioChanged') transcriptRestoreRatio: number = -1;
  /** 还原动作已发起：外层据此把比例清掉，避免同一比例反复触发。 */
  onTranscriptRestored: () => void = (): void => {};

  private readonly scroller: Scroller = new Scroller();
  private readonly reasoningStickyScroll: DesktopReasoningStickyScroll = new DesktopReasoningStickyScroll(TRANSCRIPT_VERTICAL_INSET);
  private readonly transcriptList = new DesktopTranscriptListSource();
  /** 上次上报的锚点，避免每次滚动都回调外层。 */
  private reportedAnchor: string = '';
  private transcriptListSession: string = '';
  @State private transcriptEmpty: boolean = true;
  @State private outlineWide: boolean = false;
  @State private sessionMenuCopy: DesktopSessionMenuCopy = desktopSessionMenuCopy('en');
  @State private sessionLocale: string = 'en';
  @State private conversationCopy: DesktopConversationLabels = desktopConversationLabels('en');
  @State private outlineHeight: number = 0;
  @State private outlineEndOffset: number = 0;
  @State private conversationFooterHeight: number = 0;
  @State private conversationFooterTop: number = -1;
  @State private composerDockTop: number = -1;
  @State private inputOverlayAnchor: string = '';
  @State private inputOverlayState: string = '';
  private inputOverlayStateSessionReady: boolean = false;
  @State private inputOverlaySurfaceMounted: boolean = false;
  /**
   * 轨迹族的插件面是否已接管（wave5）：由 `DesktopNativePluginSurface` 的 `onNodeBody`
   * 上报。未接管时透明宿主不拦指针，原生 `DesktopTrajectoryPane` 继续兜底。
   */
  @State private trajectoryPluginReady: boolean = false;
  /**
   * 命令 / 工具共用原位通道（wave6）的状态：
   * · `nodeGeometryJson` —— 推给宿主的逐节点矩形（空串 = 没有可定位节点，通道不显示也不拦指针）；
   * · 探针确认命令或工具注册后才生成载荷，当前会话的实测坐标保留至行出屏或会话切换。
   */
  @State @Watch('resetNodeProjection') private nodeGeometryJson: string = '';
  private nodeLayoutRevision: number = 0;
  private publishedNodeLayout: DesktopNodeLaneRect[] = [];
  private projectedNodeGeometry: string = '';
  @State private projectedNodeKeys: string[] = [];
  @State private projectedNodeHeights: Map<string, number> = new Map<string, number>();
  @State private nodeCommandEnabled: boolean = false;
  @State private nodeToolEnabled: boolean = false;
  @State private nodeBeforeEnabled: boolean = false;
  @State private nodeBeforeSizes: Map<string, DesktopNativeBeforeSize> = new Map<string, DesktopNativeBeforeSize>();
  /**
   * 用户节点族（`user-node`）在**当前会话**真实注册的**逐槽槽名**：只由本面板那块
   * `conversation-node` 注册探针上报（`onNodeSlots` 给族、`onSeatSlotNames` 给逐槽槽名）。
   * 空表 = 该族没有可用子槽 ⇒ 四个入口整行不出现；`known` 没拿到之前同样一律视为"未注册"。
   *
   * 逐槽而不是族级：族里只注册了 `user-text` 时，images / content / text-node 三行都不许出现，
   * 否则点下去只会得到 `user-slot-unregistered` 的空浮层。只保留四个真实槽名，其余槽一律丢弃。
   */
  @State private userNodeSlotNames: string[] = [];
  /** `userNodeSlotNames` 的 O(1) 查表镜像：逐槽入口每行调用 4 次，避免重复线性扫描。 */
  private userSlotNameSet?: Set<string>;
  private userNodeSlotsKnown: boolean = false;
  private userNodeSlotsSession: string = '';
  /** 结构指纹：仅流式 live/partial 变化的 tick 走 early-out（不重跑面板/宽度/大纲/分页/行数）。 */
  private structureValid: boolean = false;
  private structureTranscript?: DesktopTranscriptItem[];
  private structureTurns?: DesktopTranscriptTurn[];
  private structurePolicy?: DesktopTranscriptPolicy;
  private structureEchoes?: DesktopSubmissionEcho[];
  private structureInbox?: DesktopSubmissionEcho[];
  private structureOutline?: DesktopTurnOutlineEntry[];
  private structureSubagents?: DesktopSubagentEntry[];
  private structureSummaries?: SessionListItem[];
  private structureSessionId?: string;
  private structureHistoryError?: string;
  private structureError?: string;
  // 标量指纹用位掩码，避免每个流式 tick 都拼接字符串。
  private structureFlags: number = 0;
  /** 上次投影的等价输入缓存：数组按引用重建但元素逐项相同（强制刷新）时跳过重投影。 */
  private transcriptProjection?: DesktopTranscriptProjectionCache;
  private transcriptRowsState?: DesktopTranscriptRowsState;
  private nodeSeatRects: Map<string, DesktopNodeLaneRect> = new Map<string, DesktopNodeLaneRect>();
  private nodePublishPending: boolean = false;
  private beforeMotionTimer: number = -1;
  private nodeSeatSession: string = '';
  // 无槽位注册时的滚动只累加位移，注册瞬间一次性折算，避免空转 O(n) 遍历。
  private nodeDormantShift: number = 0;
  private nodeSeatTrimTick: number = 0;
  private nodePaneX: number = 0;
  private nodePaneY: number = 0;
  /** 正文 Stack 的屏幕原点是否已量到：没量到之前不记矩形，避免用 (0,0) 把 seat 放歪。 */
  private nodePaneMeasured: boolean = false;
  private inputOverlaySurfaceSession: string = '';
  @State private inputOverlayDismissRequest: string = '';
  private inputOverlayDismissSerial: number = 0;
  private inputOverlayDismissLastX: number = -1;
  private inputOverlayDismissLastY: number = -1;
  private inputOverlayDismissLastAt: number = 0;
  private inputOverlayViewportX: number = 0;
  private inputOverlayViewportY: number = 0;
  private inputOverlayCardX: number = 0;
  private inputOverlayCardY: number = 0;
  private inputOverlayCardWidth: number = 0;
  private inputOverlayCardHeight: number = 0;
  /**
   * composer / input / hero 族原版原位面：逐槽把原版 `[data-slot]` 锚点钉到原生对应控件的
   * 实测矩形上，并用逐槽 ready 清单决定隐藏哪个原生等价控件（未就绪即回退原生）。
   * 矩形表是 JSON、ready 清单是换行分隔的槽 id —— 都只含槽名与几何，不含任何用户数据。
   */
  @State private composerSeatRects: string = '';
  @State private composerSeatReadyIds: string[] = [];
  @State private composerSeatSurfaceMounted: boolean = false;
  /** 输入浮层同页探测到的第三方槽贡献；为真才允许再起 composer-seats 全页面。 */
  @State private composerSeatProbe: boolean = false;
  /** 输入浮层同页探测到第三方 conversation.hero.frame HOC；为真才允许再起隔离承载面。 */
  @State private heroFrameProbe: boolean = false;
  private composerSeatBox: Map<string, number[]> = new Map<string, number[]>();
  /**
   * 原版 composer.dock 的实测高度（vp，0..COMPOSER_DOCK_MAX_HEIGHT）：只由输入浮层快照的
   * composerDockHeight 上报，且必须精确属于 composerDockSession。0 即不占任何布局。
   */
  @State private composerDockHeight: number = 0;
  private composerDockSession: string = '';
  /** 输入浮层最近一次真实上报的 dock 高度与会话：输入浮层侧对同值去重，临时隐藏结束后由此缓存恢复。 */
  private composerDockReportSession: string = '';
  private composerDockReportHeight: number = 0;

  /**
   * 逐槽矩形上报：面积非正（控件被原版接管后隐藏、或首帧未测量）时**保留上一次有效几何**，
   * 不删除 —— 否则"原版就绪→隐藏原生→量到 0→撤矩形→原版回退→显示原生"会来回抖。
   * 换会话时整表清空（见覆盖层挂载判定）。
   */
  private takeComposerSeatRect(id: string, area: Area): void {
    const width: number = Number(area.width);
    const height: number = Number(area.height);
    if (width <= 0 || height <= 0) {
      // 被原版就绪接管的槽（隐藏后保留占位）仍保留上一次几何；其余零面积说明原生占位已
      // 消失，必须收回旧矩形，不能留下过期的钉住 / 点击区域。独立停靠槽自身收起时一律收回。
      if (id === COMPOSER_DOCK_SEAT_ID || !this.composerSeatReady(id)) {
        this.dropComposerSeatRect(id);
      }
      return;
    }
    // 存窗口全局坐标；发布时统一减去当前窗格原点（父级 onAreaChange 可能更晚才报到）。
    this.composerSeatBox.set(id, [Math.round(Number(area.globalPosition.x)), Math.round(Number(area.globalPosition.y)),
      Math.round(width), Math.round(height)]);
    this.publishComposerSeatRects();
  }

  /** 收回单个槽的旧矩形并立即同步给页面；不存在则不重发。 */
  private dropComposerSeatRect(id: string): void {
    if (this.composerSeatBox.delete(id)) { this.publishComposerSeatRects(); }
  }

  /** 把逐槽几何拼成页面注入表；键与契约槽 id 同源，页面只认白名单。 */
  private publishComposerSeatRects(): void {
    const parts: string[] = [];
    this.composerSeatBox.forEach((value: number[], key: string): void => {
      const x: number = value[0] - this.inputOverlayViewportX;
      const y: number = value[1] - this.inputOverlayViewportY;
      parts.push(JSON.stringify(key) + ':{"x":' + x + ',"y":' + y
        + ',"width":' + value[2] + ',"height":' + value[3] + '}');
    });
    const next: string = '{' + parts.join(',') + '}';
    if (next !== this.composerSeatRects) { this.composerSeatRects = next; }
  }

  /** 原版该槽已就绪 ⇒ 原生等价控件让位；未就绪 / 换会话即回退。 */
  private composerSeatReady(id: string): boolean {
    return this.composerSeatReadyIds.includes(id);
  }

  /** 整卡接管：composer 链接管或 bar 接管任一生效时，原生输入卡整段让位给原版。 */
  private composerSeatTakeover(): boolean {
    return this.composerSeatReady('conversation.composer') || this.composerSeatReady('conversation.composer.bar');
  }

  /**
   * 原生输入卡唯一可见性表达式：控件隐藏时整卡 None；整卡被原版接管时用 Hidden，
   * 保留布局与测量（onAreaChange 不会丢），同时由 composerCardInteractive() 收掉交互。
   */
  private composerCardVisibility(): Visibility {
    if (!this.composerControlsVisible()) { return Visibility.None; }
    return this.composerSeatTakeover() ? Visibility.Hidden : Visibility.Visible;
  }

  /** 原生输入卡是否承接原生响应（命中 / 键盘 / 可访问性）：隐藏或整卡接管时一律收回。 */
  private composerCardInteractive(): boolean {
    return this.composerControlsVisible() && !this.composerSeatTakeover();
  }

  /** 页面逐槽读数（换行分隔的 ready 槽 id）：跨会话 / 空读数一律清空，全部回退原生。 */
  private onComposerSeatSnapshot(session: string, ids: string): void {
    if (session !== this.sessionId || this.sessionId.length === 0) {
      if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }
      this.clearComposerDockState();
      return;
    }
    const next: string[] = ids.length > 0 ? ids.split('\n') : [];
    if (next.join('\n') !== this.composerSeatReadyIds.join('\n')) { this.composerSeatReadyIds = next; }
    // 整卡 / bar 被原版接管时输入卡整段让位，独立停靠槽不能再让原版钉第二次（不可双绘）。
    if (this.composerSeatTakeover()) { this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID); }
  }

  /** 清空独立停靠槽的原生占位、高度与会话归属，并收回已发布的矩形与 dock ready 槽。 */
  private clearComposerDockState(): void {
    this.composerDockSession = '';
    if (this.composerDockHeight !== 0) { this.composerDockHeight = 0; }
    this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID);
    if (this.composerSeatReadyIds.includes(COMPOSER_DOCK_SEAT_ID)) {
      this.composerSeatReadyIds = this.composerSeatReadyIds.filter((id: string): boolean => id !== COMPOSER_DOCK_SEAT_ID);
    }
  }

  /** 独立停靠槽 Blank 当前是否允许出现（不含高度与会话归属；临时抑制结束后可据上报缓存恢复）。 */
  private composerDockAllowed(): boolean {
    if (this.embedded || this.pluginToolsOpen || this.showTrajectory) { return false; }
    if (this.sessionId.length === 0 || (this.snapshot?.sessionId ?? '') !== this.sessionId) { return false; }
    if (!this.composerSeatProbe || !this.composerSeatSurfaceMounted || !this.inputOverlaySurfaceMounted) { return false; }
    if (!this.composerControlsVisible() || this.composerSeatTakeover()) { return false; }
    return true;
  }

  /**
   * 临时抑制（轨迹 / 嵌入 / 插件工具浮层）结束后恢复最近一次真实上报的 dock 高度：
   * 输入浮层侧对相同高度去重，不会重复回调，必须由本侧缓存恢复，否则 Blank 永不回来。
   */
  private restoreComposerDockState(): void {
    if (!(this.composerDockReportHeight > 0)) { return; }
    if (this.composerDockReportSession !== this.sessionId || !this.composerDockAllowed()) { return; }
    if (this.composerDockHeight === this.composerDockReportHeight &&
      this.composerDockSession === this.composerDockReportSession) { return; }
    this.composerDockSession = this.composerDockReportSession;
    if (this.composerDockHeight !== this.composerDockReportHeight) { this.composerDockHeight = this.composerDockReportHeight; }
    this.publishComposerSeatRects();
  }

  /** 轨迹 / 嵌入 / 插件工具浮层开关：立即同步 seat 面与 dock 占位，Blank 消失即清理、恢复时重建。 */
  private composerDockModeChanged(): void {
    if (this.pluginToolsOpen) { this.resetInputRightPlaceholder(); }
    this.updateInputOverlaySurfaceMount();
    if (!this.composerDockAllowed()) { this.clearComposerDockState(); }
  }

  /** 嵌入输入浮层随页面可见性撤销：隐藏时清旧插入令牌，挂载/清理交给既有探测复位。 */
  private composerPluginVisibilityChanged(): void {
    if (this.embedded && !this.pageVisible && this.inputOverlayCaptureJson.length > 0) {
      this.inputOverlayCaptureJson = '';
    }
    this.updateInputOverlaySurfaceMount();
  }

  /**
   * 输入浮层快照上报的 composer.dock 高度：严格按会话绑定，裁剪到 0..240vp 并取整；
   * 跨会话 / 空会话 / 快照未挂载一律按 0 处理并清理旧矩形。只写状态，布局让位由
   * composerDockExtent() 统一门禁（零高度不渲染任何占位节点）。
   */
  private receiveComposerDockHeight(session: string, height: number): void {
    const numeric: number = Number.isFinite(height) ? height : 0;
    const clamped: number = Math.max(0, Math.min(COMPOSER_DOCK_MAX_HEIGHT, Math.round(numeric)));
    const snapshotSession: string = this.snapshot?.sessionId ?? '';
    const exact: boolean = session.length > 0 && session === this.sessionId &&
      snapshotSession === session && this.inputOverlaySurfaceMounted;
    const next: number = exact ? clamped : 0;
    const owner: string = next > 0 ? session : '';
    // 记住最近一次有效上报（输入浮层对相同值去重，不会重复回调），供临时隐藏结束恢复。
    this.composerDockReportSession = owner;
    this.composerDockReportHeight = next;
    if (next > 0 && !this.composerDockAllowed()) {
      this.clearComposerDockState();
      return;
    }
    if (next === this.composerDockHeight && owner === this.composerDockSession) {
      if (next === 0) { this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID); }
      return;
    }
    this.composerDockSession = owner;
    if (next !== this.composerDockHeight) { this.composerDockHeight = next; }
    if (next === 0) {
      this.dropComposerSeatRect(COMPOSER_DOCK_SEAT_ID);
    } else {
      this.publishComposerSeatRects();
    }
  }

  /**
   * 原生输入卡里为 composer.dock 让出的真实高度：会话精确、探测到第三方贡献并已挂
   * composer-seats、输入卡可见且未被整卡 / bar 接管时才生效；否则恒为 0（不占布局）。
   */
  private composerDockExtent(): number {
    if (!(this.composerDockHeight > 0) || this.composerDockSession.length === 0) { return 0; }
    if (this.sessionId.length === 0 || this.composerDockSession !== this.sessionId) { return 0; }
    if ((this.snapshot?.sessionId ?? '') !== this.sessionId) { return 0; }
    if (this.embedded || this.pluginToolsOpen || this.showTrajectory) { return 0; }
    if (!this.composerSeatProbe || !this.composerSeatSurfaceMounted || !this.inputOverlaySurfaceMounted) { return 0; }
    if (!this.composerControlsVisible() || this.composerSeatTakeover()) { return 0; }
    return Math.min(COMPOSER_DOCK_MAX_HEIGHT, this.composerDockHeight);
  }

  /** 只有原生占位真实可见且该槽已就绪时才接住矩形内点击（交给上层原版承载面）。 */
  private composerDockInteractive(): boolean {
    return this.composerDockExtent() > 0 && this.composerSeatReady(COMPOSER_DOCK_SEAT_ID);
  }

  /**
   * 插件清单一变就立刻收回逐槽 ready 清单：原生控件先回退，页面防抖重载后再按新注册恢复。
   * 命令和工具等同一份探针重新上报，期间保留当前会话的行位置。
   */
  private pluginEpochChanged(): void {
    if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }
    if (this.composerSeatProbe) { this.composerSeatProbe = false; }
    if (this.heroFrameProbe) { this.heroFrameProbe = false; }
    if (this.composerSeatSurfaceMounted) { this.composerSeatSurfaceMounted = false; }
    this.composerDockReportSession = '';
    this.composerDockReportHeight = 0;
    this.clearComposerDockState();
    this.resetInputRightPlaceholder();
    this.resetNodeLaneSlots();
    // 插件清单变化：上一轮的"用户族逐槽注册"结论立即作废，等探针按新台账重新上报。
    // 停用 / 卸载后不会留下失效入口，重新启用则由探针恢复。
    this.resetUserNodeSlots();
  }

  /** R25-7：门禁翻假时立刻撤回逐槽结论与整域接管态；翻真由既有探针按真实台账重新上报。 */
  private pluginCompatibleChanged(): void {
    if (this.pluginCompatible) { return; }
    this.pluginEpochChanged();
    if (this.regionHeaderReady) { this.regionHeaderReady = false; }
    if (this.regionBodyReady) { this.regionBodyReady = false; }
    if (this.regionBodyMounted) { this.regionBodyMounted = false; }
    if (this.regionBodySession.length > 0) { this.regionBodySession = ''; }
    if (this.trajectoryPluginReady) { this.trajectoryPluginReady = false; }
  }

  /** 用户族注册结论作废（换会话 / 插件清单变化 / 探针卸载）：入口随之消失，等真实读数。 */
  private resetUserNodeSlots(): void {
    this.userNodeSlotsKnown = false;
    this.userNodeSlotsSession = '';
    this.userSlotNameSet = undefined;
    if (this.userNodeSlotNames.length > 0) { this.userNodeSlotNames = []; }
  }

  /**
   * 用户族注册探针的挂载前提：主区真实会话、非嵌入、非新会话 hero、宿主启动地址可加载，
   * 且宿主在线。缺一条就不建这块 1vp 的透明页面（无插件不付页面成本）。
   */
  private userNodeProbeAvailable(): boolean {
    return this.pluginCompatible && !this.embedded && this.sessionId.length > 0 &&
      (this.snapshot?.sessionId ?? '') === this.sessionId && this.pluginCommandEntryAvailable();
  }

  /** R265：隐藏探针里的原版 Modal 是否当前允许露出（父级已判定属于当前租约）。 */
  private fileRowCarrierActive(): boolean {
    return this.fileRowHostEnabled && this.userNodeProbeAvailable() &&
      (this.fileRowModalVisible || this.fileRowModalInteractive);
  }

  /** 只有真是可交互 Modal 才接过命中 / 焦点 / 无障碍；仅 Toast 可见时保持穿透。 */
  private fileRowCarrierInteractive(): boolean {
    return this.fileRowHostEnabled && this.userNodeProbeAvailable() &&
      this.fileRowModalVisible && this.fileRowModalInteractive;
  }

  private acceptFileRowProbeEvent(raw: string): void {
    if (!this.fileRowHostEnabled || !this.userNodeProbeAvailable()) { return; }
    this.onFileRowEvent(raw);
  }

  private acceptFileRowProbeModalState(state: DesktopFileRowModalState): void {
    if (!this.fileRowHostEnabled) { return; }
    // 完整状态原样上交（含 closeRequested / closeRequestSerial）；归属与跨会话降级由父级统一判定。
    this.onFileRowModalState(state);
  }

  /**
   * 探针上报的族槽注册（真实注册信号，来自 `DesktopNativePluginSurface.onNodeSlots`）。
   * 会话必须与当前面板逐字一致：别的会话 / 空会话的读数一律丢弃，不带旧清单。
   */
  private onUserNodeSlotKinds(session: string, kinds: string[]): void {
    if (session.length === 0 || session !== this.sessionId) { return; }
    this.userNodeSlotsSession = session;
    this.userNodeSlotsKnown = true;
    // 族级读数只做"整族撤掉"的兜底：族未注册时逐槽表必须一起清空，绝不留上一轮的槽名。
    const registered: boolean = kinds.some((kind: string): boolean => kind === 'user-node');
    if (!registered && this.userNodeSlotNames.length > 0) {
      this.userNodeSlotNames = [];
      this.userSlotNameSet = undefined;
    }
  }

  /**
   * 逐槽槽名上报（真实注册信号，`onSeatSlotNames`）：只保留用户消息前置链、内容槽和操作槽，
   * 会话必须与当前面板逐字一致；别的会话 / 空会话读数一律丢弃，不带旧清单。
   */
  private onUserNodeSeatSlotNames(session: string, names: string[]): void {
    if (session.length === 0 || session !== this.sessionId) { return; }
    this.userNodeSlotsSession = session;
    this.userNodeSlotsKnown = true;
    const next: string[] = [];
    for (let i = 0; i < names.length; i++) {
      const name: string = names[i];
      if (!this.isUserNodeSlotName(name)) { continue; }
      if (next.some((entry: string): boolean => entry === name)) { continue; }
      next.push(name);
    }
    if (this.sameUserNodeSlotNames(next)) { return; }
    this.userNodeSlotNames = next;
    this.userSlotNameSet = new Set<string>(next);
  }

  /** 用户消息槽白名单。其他节点族不能让用户操作行多出菜单。 */
  private isUserNodeSlotName(name: string): boolean {
    return name === 'conversation.chat.user.before' ||
      name === 'conversation.chat.user.images' || name === 'conversation.chat.user.content' ||
      name === 'conversation.user.text' || name === 'conversation.user.text.node' ||
      name === 'conversation.chat.user-actions';
  }

  /** 顺序无关比较：页面重排槽清单不算变化，不重绘整棵子树。 */
  private sameUserNodeSlotNames(next: string[]): boolean {
    if (next.length !== this.userNodeSlotNames.length) { return false; }
    return next.every((name: string): boolean => this.userNodeSlotNames.includes(name));
  }

  /** 模式 → 真实 WebUI 槽名（与宿主 `user-node` 四项同口径）；未知模式返回空串（fail closed）。 */
  private userSlotSourceName(mode: string): string {
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS) { return 'conversation.chat.user-actions'; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) { return 'conversation.chat.user.images'; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) { return 'conversation.chat.user.content'; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT) { return 'conversation.user.text'; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE) { return 'conversation.user.text.node'; }
    return '';
  }

  /** 当前会话的用户族是否有真实外部注册；会话不符 / 尚未拿到读数 / 空槽表都算 false。 */
  private userNodeSlotsExact(): boolean {
    // 首次渲染也要读取 @State，不能让尚未上报的普通字段短路掉槽名订阅。
    return this.userNodeSlotNames.length > 0 && this.userNodeSlotsKnown &&
      this.userNodeSlotsSession.length > 0 && this.userNodeSlotsSession === this.sessionId &&
      (this.snapshot?.sessionId ?? '') === this.sessionId && !this.embedded;
  }

  /**
   * 单个子槽的精确门禁：族级成立之外，还要求**该模式对应的真实槽名**在逐槽表里。
   * 空态 / 只注册别的子槽都不放行，因此不会凭空多出一行点了没反应的入口。
   */
  private userSlotRegistered(mode: string): boolean {
    const slot: string = this.userSlotSourceName(mode);
    if (slot.length === 0 || !this.userNodeSlotsExact()) { return false; }
    const names = this.userSlotNameSet;
    if (names !== undefined) { return names.has(slot); }
    return this.userNodeSlotNames.some((name: string): boolean => name === slot);
  }

  /**
   * `conversation.input.right` 的原生预留位：宽度由页面报告的右槽固有宽度决定（0 = 不预留），
   * `inputRightAnchor` 是这块预留位在页面坐标里的矩形，推给页面让它把右槽内容摆进去。
   */
  @State private inputRightWidth: number = 0;
  // 必须是 @State：只有父级重绘才会把 @Prop 同步给覆盖层组件，普通字段在首帧
  // onAreaChange 之后改值不会触发重绘，锚点就永远送不到页面（对照 `inputOverlayAnchor`）。
  @State private inputRightAnchor: string = '';
  private inputRightNativeX: number = 0;
  private inputRightNativeY: number = 0;
  private inputRightNativeWidth: number = 0;
  private inputRightNativeHeight: number = 0;
  private inputRightNativeSession: string = '';
  /** 右槽一次性动作令牌的签发状态：与输入覆盖层捕获同构，提交时必须逐项相等。 */
  private inputRightCaptureJson: string = '';
  private inputRightCaptureSession: string = '';
  private inputRightCaptureHost?: DesktopHostActions;
  private inputRightCaptureDraft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  private inputRightCaptureRevision: number = -1;
  private inputRightCaptureSerial: number = 0;
  /** 最近一次捕获被拒的守卫代号（空串 = 上次捕获通过），只用于诊断输出。 */
  private inputRightRefusalCode: string = '';
  /**
   * `conversation.input.left` 的原生预留位，与右槽同构：宽度由页面报告的左槽固有宽度决定
   * （0 = 不预留），`inputLeftAnchor` 是这块预留位在页面坐标里的矩形。
   */
  @State private inputLeftWidth: number = 0;
  @State private inputLeftAnchor: string = '';
  private inputLeftNativeX: number = 0;
  private inputLeftNativeY: number = 0;
  private inputLeftNativeWidth: number = 0;
  private inputLeftNativeHeight: number = 0;
  private inputLeftNativeSession: string = '';
  private readonly composerSystemMaterial = composerMaterial();
  private readonly composerBarModifier: CommonModifier = new CommonModifier();
  private readonly composerAddMaterial = composerButtonMaterial($r('app.color.composer_selector_fill'));
  /**
   * `.add:hover` 走**实色**档
   * `interactive-bg-hover-solid`（InputBar.module.css:347-351），而 tabBar 形态把加号的底色
   * 换成了沉浸材质（`systemMaterial`），单靠 `backgroundColor` 盖不上去——只能换材质 tint。 */
  private readonly composerAddMaterialHover = composerButtonMaterial($r('app.color.desktop_surface_hover_solid'));
  private readonly composerSendMaterialHover = composerButtonMaterial($r('app.color.desktop_composer_submit_hover'));
  private readonly composerSendMaterial = composerButtonMaterial($r('app.color.desktop_state_business_primary'));
  @State private outlineItems: DesktopTurnOutlineItem[] = [];
  @State private outlineActiveTurn: number = -1;
  @State private outlineBusyTurn: number = -1;
  private outlineTranscript?: DesktopTranscriptItem[];
  private outlineProjection?: DesktopTurnOutlineEntry[];
  private outlineAnchors: DesktopTurnOutlineItem[] = [];
  private outlineFirstVisible: number = 0;
  private outlineJumpGeneration: number = 0;
  @State private transcriptRows: DesktopTranscriptRow[] = [];
  /** transcriptRows 的逐轮首个 process 索引：行构建时不再线性 find（refreshTranscript 同步重建）。 */
  private transcriptDisclosures: Map<number, DesktopTranscriptDisclosure> = new Map<number, DesktopTranscriptDisclosure>();
  @State private transcriptStatusRows: Map<string, DesktopTranscriptItem> = new Map();
  @State private messageReveal: DesktopMessageReveal = { latestInputId: '', latestReplyId: '' };
  @State private hoverPointer: boolean = false;
  @State private hoveredRow: string = '';
  /**
   * 输入区 / hero 面里当前 hover 的控件 id（空串 = 无）。
   *
   * 【为什么不用系统高亮】WebUI 这几颗钮的 hover 是**确定叠色**：
   * 加号走实色档 `interactive-bg-hover-solid`（InputBar.module.css:347-351），
   * 权限药丸与 hero 选项钮走半透明 `interactive-bg-hover`（PermissionSelect.module.css:23-27、
   * HeroShell.module.css:170-176）；ArkUI 的 `HoverEffect.Highlight` 是系统灰，两套主题都对不上，
   * 所以与侧栏 chrome 同一套受控铺底（`hoverPointer` 过滤触屏，见 :499 的 onHoverPointer）。
   */
  @State private hoveredControl: string = '';
  @State private viewMenuOpen: boolean = false;
  @State private scheduleChipFocused: boolean = false;
  @State private touchedActionRow: string = '';
  @State private planCardHover: string = '';
  private revealedRows?: DesktopTranscriptRow[];
  private revealedEchoes?: DesktopSubmissionEcho[];
  private revealedSteering?: DesktopSubmissionEcho[];
  private revealedTurn?: DesktopTranscriptTurn;
  private revealedLive: boolean = false;
  private readonly onHoverPointer: (hover: boolean) => void = (hover: boolean): void => {
    if (this.hoverPointer !== hover) { this.hoverPointer = hover; }
    if (!hover) {
      if (this.hoveredRow !== '') { this.hoveredRow = ''; }
      // 指针离开窗口时把受控铺底一并清掉，避免触屏接管后仍留一块 hover 底。
      if (this.hoveredControl !== '') { this.hoveredControl = ''; }
      this.clearComposerHover();
    }
  };
  private transcriptSource?: DesktopTranscriptItem[];
  private transcriptTurns?: DesktopTranscriptTurn[];
  private transcriptPolicy?: DesktopTranscriptPolicy;
  private pendingTranscriptInput: boolean = false;
  private submissionEchoes?: DesktopSubmissionEcho[];
  private readonly transcriptOverrides: Map<number, boolean> = new Map();
  private visibleTranscript: DesktopTranscriptItem[] = [];
  private transcriptRowIndices: number[] = [];
  private visibleItemIndices: number[] = [];
  @State private following: boolean = true;
  @State private transcriptWidth: number = 0;
  @State private widthGeometry: DesktopConversationWidthGeometry = desktopConversationWidthGeometry(0);
  @State private widthDragSide: DesktopConversationWidthSide | '' = '';
  private savedContentWidth?: number;
  private widthDrag?: DesktopConversationWidthDrag;
  @State private sessionPanelLayout: DesktopSessionPanelLayout = desktopSessionPanelLayout(0, 0);
  @State private sessionPanelPinned: boolean = true;
  @State private sessionPanelOverlay: boolean = false;
  @State private sessionPanelJobCount: number = 0;
  @State private sessionPanelHasJobs: boolean = false;
  @State private sessionPanelOrder: DesktopSessionPanelSectionId[] = desktopSessionPanelSections();
  @State private sessionPanelSubagentCounts: DesktopSubagentPanelCounts = { completed: 0, active: 0, inactive: 0, external: 0 };
  @State private sessionPanelDragSection: DesktopSessionPanelSectionId | undefined = undefined;
  @State private sessionPanelDrop: DesktopSessionPanelDrop | undefined = undefined;
  private lastPanelSubagents?: DesktopSubagentEntry[];
  private lastPanelSummaries?: SessionListItem[];
  /** updateConversationWidth 的输入指纹（transcriptWidth + 偏置偏好）：同值 tick 直接跳过几何重建。 */
  private widthLayoutKey: string = '';
  /** questionToolPanels 的按内容缓存：同 group/交互/会话且面板内容未变时返回同一个 Map，保住 ProcessPane 的步骤缓存。 */
  private questionPanelsOwner?: DesktopProcessGroup;
  private questionPanelsInteractions?: DesktopInteraction[];
  private questionPanelsSession: string = '';
  private questionPanelsRead?: (callId: string) => DesktopQuestionHistoryRow | undefined;
  private questionPanelsSignature: string = '';
  private questionPanelsValue?: Map<string, DesktopProcessQuestionPanel>;
  /** transcriptRowKey 的引用标签段按 settled item 实例缓存（合并历史保留同一 item 对象）。 */
  private readonly transcriptReferenceKeyCache = new WeakMap<DesktopTranscriptItem, string>();
  /** sessionSummaries 数组引用对应的 id 索引；避免头部/宽度热路径反复线性 find。 */
  private presetSummarySource?: SessionListItem[];
  private presetSummaryLookup: Map<string, SessionListItem> = new Map<string, SessionListItem>();
  private presetBlankIds: Set<string> = new Set<string>();
  private readonly sessionPanelSectionBounds: Map<DesktopSessionPanelSectionId, DesktopSessionPanelSectionBounds> = new Map();
  private readonly sessionPanelScroller: Scroller = new Scroller();
  private sessionPanelViewport?: Area;
  private sessionPanelToggleArea?: Area;
  private sessionPanelPointerY: number = 0;
  private sessionPanelScrollDirection: number = 0;
  private sessionPanelScrollTimer: number = -1;
  @State private transcriptTop: number = 0;
  /** R228：滚动窗口内暂时卸载区域 ArkWeb 面，停止滚动后 onAppear 重建恢复。 */
  @State private transcriptScrolling: boolean = false;
  private transcriptScrollIdleTimer: number = -1;
  private sessionPanelFocusTimer: number = -1;
  @State private historyProcessing: boolean = false;
  /**
   * 历史行是否参与渲染。`startupHistory` 是普通字段，清掉它不会让条件分支重算，
   * 所以这里把"历史行该不该在"落成 @State，由 refreshTranscript 每次对账后同步。
   */
  @State private historyRowVisible: boolean = false;
  private historyPaging: boolean = false;
  private historyCommitTimer: number = -1;
  private historyProbeTimer: number = -1;
  private sessionId: string = '';
  private preparing: string = '';
  @State @Watch('composerDockModeChanged') showTrajectory: boolean = false;
  @State private inspectTrajectoryCall: string = '';
  private readonly trajectorySessions: Set<string> = new Set();
  private messageCount: number = 0;
  @State private partial: string = '';
  @State private liveBlocks: DesktopLiveAssistantBlock[] = [];
  @State private expandedLiveReasoning: number[] = [];
  private liveBlockSource?: DesktopLiveAssistantBlock[];
  private liveBlockCacheSource?: DesktopLiveAssistantBlock[];
  private liveBlockCache: Map<number, DesktopLiveAssistantBlock> =
    new Map<number, DesktopLiveAssistantBlock>();
  private liveAttemptId: string = '';
  private pendingLiveRetention?: DesktopPendingLiveRetention = undefined;
  private transcriptCellCache: WeakMap<DesktopTranscriptRow, DesktopTranscriptCellCache> =
    new WeakMap<DesktopTranscriptRow, DesktopTranscriptCellCache>();
  /**
   * R27-3：稳定键 cell 表（键 = 会话 id + 行/消息/部件身份）。同一行内容换 row 对象时
   * 复用同一 cell 对象并原地换 row，键不变 ⇒ LazyForEach 不销毁行组件（焦点/读屏位置保留）。
   */
  private transcriptLiveCells?: Map<string, DesktopTranscriptListItem>;
  /** R27-3：按行 key（消息/部件 id）索引的当前 row；行内 builder 更新时据此读取最新进度/展开状态。 */
  private transcriptLiveRows?: Map<string, DesktopTranscriptRow>;
  /** R27-3：稳定键行内容被就地替换时递增；行内读取它的 props/文案节点随状态刷新，不换 key。 */
  @State private transcriptRowRevision: number = 0;
  private scrollTimer: number = -1;
  /** 上次真正滚到底的时间戳（尾部跟随节流基准）。 */
  private tailFollowAt: number = 0;
  /** 计时器挂起期间是否又有新内容到达（尾部跟随合并标记）。 */
  private tailFollowPending: boolean = false;
  @State private attachmentOver: boolean = false;
  @State private compactHeader: boolean = true;
  /** 会话头部「插件工具」浮层是否打开：只有打开时才构建桌面插件宿主，关掉即销毁。 */
  @State @Watch('composerDockModeChanged') pluginToolsOpen: boolean = false;
  /** 打开浮层时锁定的会话 id（宿主按它注入 `__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__`）。 */
  @State private pluginToolsSession: string = '';
  /** 浮层当前模式：默认会话头部；从环境面板可切到原版会话面板。 */
  @State private pluginToolsMode: string = DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER;
  /**
   * 会话头整域回退面是否已露出**真实原版**区域（第五轮）。
   *
   * `conversation.header` / `conversation.header.leading` / `conversation.session.header*`
   * 有第三方注册时，原生把原版整条会话头挂到同一位置并置真——此时原生标题行仍在下面，
   * 但被不透明的原版层整条盖住（顶层替换）；没有第三方注册时页面报 `region-native-fallback`，
   * 这里恒为 false，原生标题行照常可见（无插件原生兜底）。
   */
  @State private regionHeaderReady: boolean = false;
  /** 会话正文整域回退面是否已露出（`main.conversation` / `conversation.content` / `conversation.session`）。 */
  @State private regionBodyReady: boolean = false;
  /**
   * 会话正文面是否按需挂载：由头部探针页快照的 `regionBody` 置真。
   * 空注册 / 只有头部注册时这里恒为 false ⇒ 不常驻第二块完整 WebView。
   */
  @State private regionBodyMounted: boolean = false;
  /** 正文面当前挂载的目标会话；与 `sessionId` 不符即视为已销毁（切换目标后隔离）。 */
  @State private regionBodySession: string = '';
  /** 原生标题行 + 页签 + 载入提示的真实高度（vp）：两段整域面按原位对齐，不用固定 44。 */
  @State private conversationBodyTop: number = 0;
  /** 正文 / 底部栈的真实高度（vp）；正文面高度 = 它减去底部输入区实测高度。 */
  @State private conversationBodyHeight: number = 0;
  @State private expandedProcesses: string[] = [];
  @State private expandedSkills: string[] = [];
  @State private workflowViews: Map<string, DesktopWorkflowView> = new Map();
  private workflowTranscript?: DesktopTranscriptItem[];
  @State private expandedReasoning: Map<string, number[]> = new Map();
  @State private assistantReasoningFlags: Map<string, number> = new Map();
  @State private expandedTranscriptDetails: string[] = [];
  private compactionRequest: number = 0;
  @State private expandedTeamCommands: string[] = [];
  @State private inspectedTool: string = '';
  @State private reviewedQuestion?: DesktopQuestionReviewSelection = undefined;
  private readonly composer = new DesktopDraftEditor();
  private readonly composerFocusId: string = 'desktopComposerFocus-' + (++nextComposerFocusId);
  @State private composerQuoteMarkers: DesktopDraftQuoteMarker[] = [];
  /** 指针悬停在 16×16 删除 overlay 上的 quote 偏移。 */
  @State private hoveredComposerQuote: number = -1;
  /** 指针悬停在引用文字本体（同一 DraftReferenceSpan 命中）上的 quote 偏移。 */
  @State private hoveredComposerQuoteText: number = -1;
  /** 键盘焦点落在删除按钮（focus-within）上的 quote 偏移。 */
  @State private focusedComposerQuote: number = -1;
  private composerQuoteLayoutTimer: number = -1;
  private composerQuoteLayoutVersion: number = 0;
  private composerEditorWidth: number = 0;
  private composerEditorHeight: number = 0;
  private composerReady: boolean = false;
  @State private composerArgumentPreedit: boolean = false;
  /** QA 合成预编辑态测试桥；只参与输入区捕获/提交拒发，不写入草稿。 */
  private inputRightTestPreedit: boolean = false;
  @State private composerCommandSelected: boolean = false;
  private composerCommandBackward?: boolean;
  private composerPreeditEnterKey: number = 0;
  private composerPreeditEnterDevice: number = -1;
  private readonly composerEnterPresses: Set<string> = new Set<string>();
  @State private composerVoiceExpanded: boolean = false;
  @State private composerToolbarWidth: number = 0;
  @State private composerPermissionWidth: number = 0;
  @State private composerPlanWidth: number = 0;
  private composerVoiceTimer: number = -1;
  private composerSession: string = '';
  @State private startupToolbarHeight: number = 0;
  private startupHistory?: DesktopConversationSnapshot;
  private composerDraft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  private composerHydratingSession: string = '';
  private composerDark: boolean = false;
  private composerTextSize: number = 0;
  private composerTextFamily: string = '';
  private composerSyncTimer: number = -1;
  private composerSelectionEnd: number = -1;
  private readonly paletteScroller: Scroller = new Scroller();
  private slashFrame: number = -1;
  private slashToken?: DesktopSlashToken;
  private referenceToken?: DesktopReferenceToken;
  private referenceTimer: number = -1;
  private referenceVersion: number = 0;
  @State private referenceRows: DesktopReferenceChoice[] = [];
  @State private inputTriggerRows: DesktopNativePluginMenuItem[] = [];
  @State private inputTriggerRevision: number = 0;
  @State private inputTriggerPick: string = '';
  private inputTriggerCapture?: DesktopComposerDraft;
  private inputTriggerCaptureSession: string = '';
  private inputTriggerCaptureSessionDirectory: string = '';
  private inputTriggerCaptureWorkspaceDirectory: string = '';
  private inputTriggerCaptureLaunchUrl: string = '';
  private inputTriggerCaptureCaret: number = -1;
  private inputTriggerCaptureToken?: DesktopReferenceToken;
  /**
   * R205 P1.1：既有命令菜单表面快照回传的第三方 commandUi 贡献行（Host 目录行不在此列）。
   * 仅在加号 commands 面板打开、宿主兼容且会话归属一致时落表；面板开合 / 会话切换 /
   * 草稿世代变化时清空，不与命令菜单表面同名行双重挂载。
   */
  @State private commandContributionRows: DesktopNativePluginMenuItem[] = [];
  private inputOverlayCaptureJson: string = '';
  private inputOverlayCaptureDraft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  private inputOverlayCaptureSession: string = '';
  private inputOverlayCaptureHost?: DesktopHostActions;
  private inputOverlayCaptureStart: number = -1;
  private inputOverlayCaptureEnd: number = -1;
  private inputOverlayCaptureSelectionStart: number = -1;
  private inputOverlayCaptureSelectionEnd: number = -1;
  private inputOverlayCaptureRevision: number = -1;
  private inputOverlayCaptureSerial: number = 0;
  @State private inputOverlayNativeRevision: number = 0;
  private composerFocused: boolean = false;
  private inputOverlaySelectionGesture: boolean = false;
  private inputOverlaySelectionStart: number = -1;
  private inputOverlaySelectionEnd: number = -1;
  private inputOverlaySelectionRevision: number = -1;
  private inputOverlaySelectionDraft: DesktopComposerDraft = EMPTY_DESKTOP_DRAFT;
  private inputOverlaySelectionSession: string = '';
  private inputOverlaySelectionHost?: DesktopHostActions;
  @State private referenceTrail: DesktopReferenceCrumb[] = [];
  @State private referenceLoading: boolean = false;
  @State private referenceError: string = '';
  private paletteDraft: string = '';
  private dismissedDraft?: string;
  @State private palette: string = '';
  @State private commandLauncherDraft?: DesktopComposerDraft = undefined;
  // 加号主菜单切到 model/permission 二级（含确认页）时继续沿用加号 popup 锚点，closePalette 清理。
  @State private launcherChoiceSource: boolean = false;
  @State private commandSearchLoading: boolean = false;
  private commandSearchFactory?: DesktopPluginComponentSearchFactory;
  @State private query: string = '';
  @State private leading: boolean = true;
  @State private paletteFilter: string = '';
  @State private highlight: number = 0;
  private paletteAnchorPending: boolean = false;
  private paletteAnchorLoading: boolean = false;
  private paletteAnchorCatalog?: Object = undefined;
  private paletteAnchorSession: string = '';
  @State private riskPreset: string = '';
  @State @Watch('permissionMenuOpenChanged') private permissionMenuOpen: boolean = false;
  /** 权限菜单由键盘打开：行内键盘焦点沿用原版 Menu 的 hover 填充（无 2px 环）。 */
  @State private permissionMenuKeyboard: boolean = false;
  private permissionMenuKeyActivate: boolean = false;
  @State private sessionTitleContextOwner: string = '';
  private sessionTitleContextSerial: number = 0;
  private sessionTitleContextOffset: Position = { x: 0, y: 0 };
  private sessionTitleHeight: number = 0;
  private permissionCatalogVersion: number = -1;
  private palettePermissionOwner: string = '';
  private palettePermissionVersion: number = -1;
  private footerPermissionOwner: string = '';
  private footerPermissionVersion: number = -1;
  @State private agreed: boolean = false;
  @State @Watch('composerNoticeChanged') private paletteNotice: string = '';
  @State @Watch('composerNoticeChanged') private paletteNoticeKey: string = '';
  /** 最近一次已播报的输入区提示签名（文本 + 级别）：同值不重播，消失/换会话后允许再次播报。 */
  private announcedComposerNotice: string = '';
  @State private teamSaving: boolean = false;
  @State @Watch('onTeamProblemChanged') private teamProblem: ResourceStr = '';
  /** WebUI Modal/Button hover 态（关闭钮/取消 outline/确认 primary 各自 interactive-bg-hover 与 primary-hover）。 */
  @State private teamCloseHover: boolean = false;
  @State private teamCancelHover: boolean = false;
  @State private teamConfirmHover: boolean = false;
  private teamDialog: number = -1;
  private teamDialogOwner: string = '';
  private teamDialogVersion: number = 0;
  private teamActionVersion: number = 0;
  private paneWidth: number = 472;
  /** 本会话名下的 active 自动化任务 id（按下次运行升序）。 */
  @State private scheduleTaskIds: string[] = [];
  private scheduleCatalogTasks: Object[] = [];
  private scheduleCatalogOwner?: DesktopScheduleCatalog;
  private stopScheduleWatch?: () => void;

  private canRemoveTimelineDraft(): boolean {
    const snapshot = this.snapshot;
    return snapshot?.historyLoaded === true && !snapshot.running && !snapshot.runningHolding &&
      !this.busy && snapshot.submissionEchoes.length === 0 && snapshot.queue.length === 0 &&
      this.sessionSummaryBlank(snapshot.sessionId);
  }

  private subagentCanSend(): boolean {
    return this.snapshot?.subagent === undefined ||
      (this.snapshot.subagent.mode === 'continuable' && this.snapshot.historyLoaded);
  }

  private subagentParentTitle(): string {
    const id = this.snapshot?.subagent?.parentId;
    return this.sessionSummaryById(id)?.title ||
      this.conversationCopy.parentSession;
  }

  /** sessionSummaries 按 id 的首次命中索引，随数组引用变化重建；供头部/宽度等热路径 O(1) 读取。 */
  private sessionSummaryById(id: string | undefined): SessionListItem | undefined {
    if (id === undefined) { return undefined; }
    const summaries = this.sessionSummaries;
    if (this.presetSummarySource !== summaries) {
      const lookup = new Map<string, SessionListItem>();
      const blankIds = new Set<string>();
      for (const row of summaries) {
        if (!lookup.has(row.id)) { lookup.set(row.id, row); }
        if (row.blank) { blankIds.add(row.id); }
      }
      this.presetSummaryLookup = lookup;
      this.presetBlankIds = blankIds;
      this.presetSummarySource = summaries;
    }
    return this.presetSummaryLookup.get(id);
  }

  /** sessionSummaries 中该 id 是否存在空白行（与逐行 some(row.id === id && row.blank) 同义）。 */
  private sessionSummaryBlank(id: string): boolean {
    if (this.presetSummarySource !== this.sessionSummaries) { this.sessionSummaryById(id); }
    return this.presetBlankIds.has(id);
  }

  private agentPresetSummary(): SessionListItem | undefined {
    return this.sessionSummaryById(this.snapshot?.sessionId);
  }

  private agentPresetId(): string {
    const projections = getRecord(this.agentPresetSummary()?.raw, 'projections');
    return getString(getRecord(projections, 'values'), 'agentPreset') ?? '';
  }

  private canSelectAgentPreset(): boolean {
    const snapshot = this.snapshot;
    return !this.embedded && snapshot !== undefined && snapshot.subagent === undefined && !snapshot.loading &&
      !snapshot.running && snapshot.submissionEchoes.length === 0 && snapshot.queue.length === 0 &&
      this.agentPresetSummary()?.blank === true;
  }

  private showAgentPreset(): boolean {
    return this.agentPresetId().length > 0 &&
      (this.canSelectAgentPreset() || this.agentPresetSummary()?.blank === false);
  }

  aboutToAppear(): void {
    this.composerBarModifier.clip(false);
    if (!this.embedded) {
      const context = this.getUIContext().getHostContext();
      if (context !== undefined) {
        this.savedContentWidth = desktopConversationWidthPreference(readDesktopConversationWidth(context) ?? 0);
        this.sessionPanelPinned = readDesktopSessionPanelPinned(context);
        this.sessionPanelOrder = desktopSessionPanelSections(readDesktopSessionPanelSections(context));
      }
      this.updateConversationWidth();
    }
    // 目录 watch 会立即回调一次当前快照，并顺带触发一次刷新（首个订阅者）。
    this.bindScheduleCatalog();
    observeDesktopHoverPointer(this.onHoverPointer);
    this.syncSessionMenuLocale();
    this.onSnapshotChanged();
    // 比例可能先于本组件就位（页面重建时 @Watch 不会为初始值触发），这里补一次。
    if (this.transcriptRestoreRatio >= 0) { this.restoreTranscriptRatio(8); }
  }

  aboutToDisappear(): void {
    this.nodePublishPending = false;
    if (this.beforeMotionTimer >= 0) { clearTimeout(this.beforeMotionTimer); this.beforeMotionTimer = -1; }
    this.stopScheduleWatch?.();
    this.stopScheduleWatch = undefined;
    this.scheduleCatalogOwner = undefined;
    this.scheduleCatalogTasks = [];
    releaseDesktopHoverPointer(this.onHoverPointer);
    this.stopSequence.reset();
    this.closeSessionTitleContext();
    this.resetComposerEnter();
    this.cancelConversationWidth();
    this.closeSessionPanelOverlay(false);
    this.outlineJumpGeneration++;
    this.compactionRequest++;
    clearTimeout(this.historyCommitTimer);
    clearTimeout(this.historyProbeTimer);
    this.composerReady = false;
    this.composer.dispose();
    this.commandSearchLoading = false;
    clearTimeout(this.composerQuoteLayoutTimer);
    this.composerQuoteLayoutTimer = -1;
    this.composerQuoteLayoutVersion++;
    this.composerQuoteMarkers = [];
    this.hoveredComposerQuote = -1;
    this.hoveredComposerQuoteText = -1;
    this.focusedComposerQuote = -1;
    this.resetComposerVoiceActivity();
    this.teamActionVersion++;
    this.closeTeamDialog();
    if (this.composerSyncTimer !== -1) { clearTimeout(this.composerSyncTimer); this.composerSyncTimer = -1; }
    this.cancelSlashRefresh();
    this.cancelReferenceLookup();
    if (this.scrollTimer !== -1) {
      clearTimeout(this.scrollTimer);
      this.scrollTimer = -1;
    }
    if (this.transcriptScrollIdleTimer !== -1) {
      clearTimeout(this.transcriptScrollIdleTimer);
      this.transcriptScrollIdleTimer = -1;
    }
    if (this.transcriptScrolling) { this.transcriptScrolling = false; }
    this.tailFollowPending = false;
    this.tailFollowAt = 0;
  }

  /**
   * 结构指纹：只有当转录 / 轮次 / 策略 / 回显 / 侧栏 / 大纲 / 标量状态引用全部未变，
   * 且宽度几何键已建立时返回 true。未建立或不一致时记下当前基线并返回 false（走完整刷新）。
   * 仅 partial / liveAttempt / preparingTool 变化的流式 tick 返回 true，仍会更新 live 字段与尾部跟随。
   */
  private structureUnchanged(snapshot: DesktopConversationSnapshot | undefined): boolean {
    if (this.widthLayoutKey.length === 0 && !this.embedded) { return false; }
    const transcript = snapshot?.transcript;
    const turns = snapshot?.transcriptTurns;
    const policy = snapshot?.transcriptPolicy;
    const echoes = snapshot?.submissionEchoes;
    const inbox = snapshot?.inboxSteering;
    const outline = snapshot?.turnOutline;
    const subagents = snapshot?.subagents;
    const summaries = this.sessionSummaries;
    if (this.structureValid && this.structureTranscript === transcript && this.structureTurns === turns &&
        this.structurePolicy === policy && this.structureEchoes === echoes && this.structureInbox === inbox &&
        this.structureOutline === outline && this.structureSubagents === subagents &&
        this.structureSummaries === summaries &&
        this.structureSessionId === snapshot?.sessionId && this.structureHistoryError === snapshot?.historyError &&
        this.structureError === snapshot?.error) {
      const flags = snapshot === undefined ? 512 :
        (snapshot.loading ? 1 : 0) | (snapshot.historyPaging ? 2 : 0) | (snapshot.hasEarlier ? 4 : 0) |
        (snapshot.coldPaint === true ? 8 : 0) | (snapshot.historyLoaded ? 16 : 0) | (snapshot.running ? 32 : 0) |
        (snapshot.runningPaused ? 64 : 0) | (snapshot.runningHolding ? 128 : 0) |
        (snapshot.waitingForInput ? 256 : 0);
      if (this.structureFlags === flags) { return true; }
      this.structureFlags = flags;
      return false;
    }
    const flags = snapshot === undefined ? 512 :
      (snapshot.loading ? 1 : 0) | (snapshot.historyPaging ? 2 : 0) | (snapshot.hasEarlier ? 4 : 0) |
      (snapshot.coldPaint === true ? 8 : 0) | (snapshot.historyLoaded ? 16 : 0) | (snapshot.running ? 32 : 0) |
      (snapshot.runningPaused ? 64 : 0) | (snapshot.runningHolding ? 128 : 0) |
      (snapshot.waitingForInput ? 256 : 0);
    this.structureValid = true;
    this.structureTranscript = transcript;
    this.structureTurns = turns;
    this.structurePolicy = policy;
    this.structureEchoes = echoes;
    this.structureInbox = inbox;
    this.structureOutline = outline;
    this.structureSubagents = subagents;
    this.structureSummaries = summaries;
    this.structureSessionId = snapshot?.sessionId;
    this.structureHistoryError = snapshot?.historyError;
    this.structureError = snapshot?.error;
    this.structureFlags = flags;
    return false;
  }

  private onSnapshotChanged(): void {
    // 父级换宿/重建后目录实例可能变化（非 @Prop 的普通成员）：跟着重订。
    if (this.scheduleCatalog !== this.scheduleCatalogOwner) { this.bindScheduleCatalog(); }
    const id = this.snapshot?.sessionId ?? '';
    const sameSession = id === this.sessionId;
    // 原位通道的几何跟着会话走：快照换了会话 / 会话没了 / 不可挂载，先收回旧矩形，
    // 不让上一个会话的坐标留在命中表里。
    if ((this.nodeSeatSession.length > 0 && id !== this.nodeSeatSession) || id.length === 0 ||
      this.showTrajectory) {
      this.clearNodeLaneRects();
    }
    if (!sameSession || !this.userNodeProbeAvailable()) { this.resetNodeLaneSlots(); }
    if (!sameSession) {
      this.announcedComposerNotice = '';
      this.resetInputRightPlaceholder();
      this.inputOverlayNativeRevision++;
      this.inputOverlayCaptureJson = '';
      this.inputOverlaySelectionStart = -1;
      this.inputOverlaySelectionEnd = -1;
      this.inputOverlaySelectionRevision = -1;
      // 换会话 / 会话关闭：用户子槽的逐槽读数立即作废。回到旧会话时让探针重新上报，
      // 绝不拿上一个文档的槽名点亮入口（切换清理的唯一入口，与节点矩形同时机）。
      this.resetUserNodeSlots();
    }
    // 换会话 / 会话关闭（快照消失）/ 重新打开中：插件工具浮层连同宿主一起收起，不跨会话残留。
    if (this.pluginToolsOpen && (!sameSession || id.length === 0 || this.snapshot?.loading === true)) {
      this.closePluginTools();
    }

    const catalogVersion = this.snapshot?.permissionCatalogVersion ?? -1;
    if (!sameSession || catalogVersion !== this.permissionCatalogVersion) {
      this.permissionCatalogVersion = catalogVersion;
      this.closePermissionChoices();
    } else if (this.riskPreset && (this.riskPreset === this.snapshot?.permission ||
      !this.snapshot?.permissions.some((row: DesktopPermissionOption): boolean => row.value === this.riskPreset))) {
      this.closePermissionChoices();
    }
    this.syncPaletteAnchor();
    if (sameSession) { this.stopSequence.retain(id, this.stopShortcutTurn()); }
    else { this.stopSequence.reset(); }
    this.refreshSessionPanelSubagents();
    const partial = this.currentPartial();
    const live = this.currentLiveAttempt();
    const liveChanged = this.liveBlockSource !== live?.blocks;
    const preparing = this.currentPreparingTool();
    this.updateWorkflowViews();
    if (id !== this.sessionId) {
      this.pendingLiveRetention = undefined;
      if (this.scrollTimer !== -1) {
        clearTimeout(this.scrollTimer);
        this.scrollTimer = -1;
      }
      this.tailFollowAt = 0;
      this.tailFollowPending = false;
      this.startupHistory = undefined;
      this.startupToolbarHeight = 0;
      this.closeSessionTitleContext();
      this.cancelConversationWidth();
      this.closeSessionPanelOverlay(false);
      this.sessionPanelJobCount = 0;
      this.sessionPanelHasJobs = false;
      this.resetComposerVoiceActivity();
      this.teamActionVersion++;
      this.closeTeamDialog();
      this.teamSaving = false;
      this.teamProblem = '';
      this.sessionId = id;
      // 换目标会话：两段整域面一律先销毁（含正文面），旧文档的 ready / 注册读数作废。
      this.regionHeaderReady = false;
      this.regionBodyReady = false;
      this.regionBodyMounted = false;
      this.regionBodySession = '';
      this.inputOverlayStateSessionReady = false;
      this.publishInputOverlayState();
      this.applyScheduleSessionTasks();
      this.outlineJumpGeneration++;
      this.outlineBusyTurn = -1;
      this.outlineFirstVisible = 0;
      this.outlineEndOffset = 0;
      this.outlineItems = [];
      this.outlineAnchors = [];
      this.outlineTranscript = undefined;
      this.outlineProjection = undefined;
      this.transcriptOverrides.clear();
      this.transcriptRowsState = undefined;
      this.structureValid = false;
      clearTimeout(this.historyCommitTimer);
      clearTimeout(this.historyProbeTimer);
      this.historyCommitTimer = -1;
      this.historyProbeTimer = -1;
      this.historyPaging = false;
      this.historyProcessing = false;
      this.inspectTrajectoryCall = '';
      this.showTrajectory = this.developerTools && this.preferredTrajectory(id);
      this.viewMenuOpen = false;
      this.composerSelectionEnd = -1;
      this.scheduleComposerSync();
      this.following = true;
      this.expandedProcesses = [];
      this.expandedSkills = [];
      this.expandedReasoning = new Map<string, number[]>();
      this.expandedTranscriptDetails = [];
      this.compactionRequest++;
      this.hoveredRow = '';
      this.touchedActionRow = '';
      this.expandedTeamCommands = [];
      this.inspectedTool = '';
      this.reviewedQuestion = undefined;
      this.dismissedDraft = undefined;
      this.closePalette();
    }
    this.updateInputOverlaySurfaceMount();
    const previousAttempt = this.liveAttemptId;
    const previousExpansion = this.expandedLiveReasoning;
    const attemptChanged = previousAttempt !== (live?.attemptId ?? '');
    if (!sameSession || attemptChanged) {
      this.expandedLiveReasoning = [];
      this.liveAttemptId = live?.attemptId ?? '';
    }
    if (liveChanged || !sameSession) {
      this.liveBlockSource = live?.blocks;
      this.liveBlocks = live?.blocks ?? [];
      this.liveBlockCacheSource = undefined;
      this.liveBlockCache.clear();
    }
    const echoes = this.snapshot?.submissionEchoes;
    const newSubmission = sameSession && this.submissionEchoes !== echoes &&
      (echoes?.some((echo: DesktopSubmissionEcho): boolean =>
        !this.submissionEchoes?.some((previous: DesktopSubmissionEcho): boolean => previous.requestId === echo.requestId)) ?? false);
    this.submissionEchoes = echoes;
    const transcriptBefore = this.visibleTranscript;
    this.reconcileStartupHistory(newSubmission);
    this.refreshTranscript(!sameSession);
    if (this.pendingLiveRetention !== undefined) {
      const retained = this.pendingLiveRetention;
      this.pendingLiveRetention = undefined;
      this.retainLiveReasoning(retained.sequence, retained.indices);
    }
    const transcriptChanged = transcriptBefore !== this.visibleTranscript;
    // Running/preparing state changes even when the settled transcript does not.
    this.refreshMessageReveal();
    const commit = this.currentLiveAssistantCommit();
    if (sameSession && attemptChanged && commit?.attemptId === previousAttempt && previousExpansion.length > 0) {
      this.retainLiveReasoning(commit.sequence, previousExpansion);
    }
    // 结构引用全部未变（仅 partial / liveAttempt / preparingTool 在动）时跳过面板 / 宽度 / 大纲 / 分页 / 行数投影。
    const structureSame = sameSession && !transcriptChanged && this.structureUnchanged(this.snapshot);
    if (structureSame) {
      // 宽度键命中时 updateConversationWidth 只剩 dockable 浮层收回这一处副作用，行保持旧。
      if (!this.embedded && this.sessionPanelLayout.dockable && this.sessionPanelOverlay) {
        this.closeSessionPanelOverlay(false);
      }
    } else {
      this.updateConversationWidth();
      this.refreshTurnOutline();
      this.updateHistoryPaging();
    }
    const count = structureSame ? this.messageCount : this.transcriptRowCount();
    if (newSubmission && !this.showTrajectory) { this.returnToTail(); }
    // snapshot.error 等错误不挂在独立 @Prop 上，随快照刷新统一检查一次动态播报（内部按文本去重）。
    this.composerNoticeChanged();
    if (sameSession && !liveChanged && count === this.messageCount && partial === this.partial &&
      preparing === this.preparing) {
      return;
    }
    this.messageCount = count;
    this.partial = partial;
    this.preparing = preparing;
    this.scheduleTailFollow();
  }

  /** 可信窄 live 通道：仅当 live 与结构快照指向同一会话时生效，否则回退快照自带字段。 */
  private liveCacheValid: boolean = false;
  private liveCacheLive?: DesktopConversationLiveSnapshot;
  private liveCacheSnapshot?: DesktopConversationSnapshot;
  private liveCacheResult?: DesktopConversationLiveSnapshot;

  private liveSnapshotCurrent(): DesktopConversationLiveSnapshot | undefined {
    if (this.liveCacheValid && this.liveCacheLive === this.live && this.liveCacheSnapshot === this.snapshot) {
      return this.liveCacheResult;
    }
    const live = this.live;
    const snapshot = this.snapshot;
    let result: DesktopConversationLiveSnapshot | undefined = undefined;
    if (live !== undefined && snapshot !== undefined && snapshot.sessionId.length > 0 &&
      live.sessionId === snapshot.sessionId) {
      result = live;
    }
    this.liveCacheValid = true;
    this.liveCacheLive = live;
    this.liveCacheSnapshot = snapshot;
    this.liveCacheResult = result;
    return result;
  }

  private currentPartial(): string {
    const live = this.liveSnapshotCurrent();
    return live !== undefined ? live.partial : (this.snapshot?.partial ?? '');
  }

  private currentLiveAttempt(): DesktopLiveAssistantAttempt | undefined {
    const live = this.liveSnapshotCurrent();
    return live !== undefined ? live.liveAttempt : this.snapshot?.liveAttempt;
  }

  private currentPreparingTool(): string {
    const live = this.liveSnapshotCurrent();
    return live !== undefined ? live.preparingTool : (this.snapshot?.preparingTool ?? '');
  }

  private currentLiveAssistantCommit(): DesktopLiveAssistantCommit | undefined {
    const live = this.liveSnapshotCurrent();
    return live !== undefined ? live.liveAssistantCommit : this.snapshot?.liveAssistantCommit;
  }

  /**
   * 流式窄通道刷新：结构快照未变时由父级 `@State chatLive` 单独驱动这里。
   * 等价于 onSnapshotChanged 在 partial / liveAttempt / preparingTool 变化时的行为：
   * 同步 live 块与镜像字段、attempt 切换（含结算 reasoning 保留的暂存）、消息揭示与尾部跟随；
   * 不重复执行结构调整、权限目录、插件浮层等结构性工作，也不重复播报 composerNotice。
   */
  private onLiveSnapshotChanged(): void {
    const snapshot = this.snapshot;
    const liveState = this.liveSnapshotCurrent();
    if (snapshot === undefined || liveState === undefined || liveState.sessionId !== this.sessionId) { return; }
    const live = liveState.liveAttempt;
    const liveChanged = this.liveBlockSource !== live?.blocks;
    const partial = liveState.partial;
    const preparing = liveState.preparingTool;
    const previousAttempt = this.liveAttemptId;
    const previousExpansion = this.expandedLiveReasoning;
    const attemptId = live?.attemptId ?? '';
    if (previousAttempt !== attemptId) {
      this.expandedLiveReasoning = [];
      this.liveAttemptId = attemptId;
      const commit = liveState.liveAssistantCommit;
      if (commit?.attemptId === previousAttempt && previousExpansion.length > 0) {
        this.pendingLiveRetention = { sequence: commit.sequence, indices: previousExpansion };
      }
    }
    if (liveChanged) {
      this.liveBlockSource = live?.blocks;
      this.liveBlocks = live?.blocks ?? [];
      this.liveBlockCacheSource = undefined;
      this.liveBlockCache.clear();
    }
    this.refreshMessageReveal();
    if (!liveChanged && partial === this.partial && preparing === this.preparing) { return; }
    this.partial = partial;
    this.preparing = preparing;
    this.scheduleTailFollow();
  }

  /**
   * The first visible history remains the same projection while the Host loads
   * the same settled tail. The live snapshot still drives commands, composer
   * permissions and new output. Reading older history, receiving new text, or
   * the live projection knowing about earlier pages opts into the full live
   * projection.
   */
  private reconcileStartupHistory(newSubmission: boolean): void {
    const snapshot = this.snapshot;
    if (snapshot?.coldPaint && snapshot.historyLoaded && !snapshot.loading) {
      this.startupHistory = snapshot;
      return;
    }
    const painted = this.startupHistory;
    if (painted === undefined) { return; }
    if (snapshot === undefined || snapshot.sessionId !== painted.sessionId || newSubmission) {
      this.startupHistory = undefined;
      return;
    }
    const liveState = this.live;
    const liveLive = liveState !== undefined && liveState.sessionId === snapshot.sessionId ? liveState : undefined;
    if (snapshot.running || snapshot.runningHolding ||
      (liveLive !== undefined ? liveLive.partial : snapshot.partial) ||
      ((liveLive !== undefined ? liveLive.liveAttempt : snapshot.liveAttempt)?.blocks.length ?? 0) > 0) {
      this.startupHistory = undefined;
      return;
    }
    if (snapshot.historyLoaded && !snapshot.loading) {
      // 冷启动预览只有文本。正式用户行还提供时间、来源、消息标识及轮次，尾文相同也必须交接。
      if (snapshot.transcript.some((item: DesktopTranscriptItem): boolean => item.message?.speaker === Speaker.USER)) {
        this.startupHistory = undefined;
        return;
      }
      const previous = this.lastHistoryMessage(painted);
      const live = this.lastHistoryMessage(snapshot);
      if (previous?.message?.body.trim() !== live?.message?.body.trim() ||
        previous?.message?.speaker !== live?.message?.speaker) {
        this.startupHistory = undefined;
      }
      // 预览只是缓存末页：真投影一旦带来更早的历史，预览就把会话伪装成已经完整。
      // 高窗口下这几行填不满视口、列表不可滚，滚动换投影（yieldTailToReader）永不触发，
      // 旧页与「加载更早」都没有可达路径；这时换回真投影，由它自己提供滚动翻页与历史行。
      if (snapshot.hasEarlier === true && painted.hasEarlier !== true) {
        this.startupHistory = undefined;
      }
    }
  }

  private lastHistoryMessage(snapshot: DesktopConversationSnapshot): DesktopTranscriptItem | undefined {
    for (let index = snapshot.transcript.length - 1; index >= 0; index--) {
      const item = snapshot.transcript[index];
      const message = item.message;
      if (message !== undefined && (message.speaker === Speaker.USER || message.speaker === Speaker.ASSISTANT) &&
        message.body.trim()) { return item; }
    }
    return undefined;
  }

  private revealLiveHistory(): void {
    if (this.startupHistory === undefined || !this.snapshot?.historyLoaded || this.snapshot.coldPaint) { return; }
    this.startupHistory = undefined;
    this.refreshTranscript(true);
    this.messageCount = this.transcriptRowCount();
    this.refreshTurnOutline();
  }

  /**
   * 尾部跟随：把 16ms 流式 tick 合并为一次调度，并把实际 scrollEdge 限流到 TAIL_FOLLOW_MIN_INTERVAL_MS。
   * 挂起期间到达的新内容只置 pending（同一计时器到点仍会滚到底，不丢最后一段）；暂停/换会话/导航会清计时器
   * 或在回调内按 owner 拒绝，恢复跟随入口（returnToTail）立即滚到底。
   */
  private scheduleTailFollow(): void {
    if (!this.following || (this.startupHistory !== undefined && this.snapshot?.coldPaint !== true) ||
      this.outlineBusyTurn >= 0) {
      this.tailFollowPending = false;
      return;
    }
    if (this.scrollTimer !== -1) {
      this.tailFollowPending = true;
      return;
    }
    const now = Date.now();
    const remaining = this.tailFollowAt > 0 ? TAIL_FOLLOW_MIN_INTERVAL_MS - (now - this.tailFollowAt) : 0;
    const delay = remaining > TAIL_FOLLOW_DELAY_MS ? remaining : TAIL_FOLLOW_DELAY_MS;
    const owner = this.sessionId;
    this.tailFollowPending = true;
    this.scrollTimer = setTimeout((): void => { this.flushTailFollow(owner); }, delay);
  }

  private flushTailFollow(owner: string): void {
    this.scrollTimer = -1;
    if (!this.following || this.outlineBusyTurn >= 0 || this.sessionId !== owner || this.snapshot?.sessionId !== owner) {
      this.tailFollowPending = false;
      return;
    }
    const now = Date.now();
    const wait = TAIL_FOLLOW_MIN_INTERVAL_MS - (now - this.tailFollowAt);
    if (wait > 0) {
      this.scrollTimer = setTimeout((): void => { this.flushTailFollow(owner); },
        wait > TAIL_FOLLOW_MIN_INTERVAL_MS ? TAIL_FOLLOW_MIN_INTERVAL_MS : wait);
      return;
    }
    this.tailFollowPending = false;
    this.tailFollowAt = now;
    this.scroller.scrollEdge(Edge.Bottom);
  }

  /** Keep the waiting line in view only while the reader still owns the tail. */
  /**
   * 草稿对账的提示优先用资源文案：`$r` 跟随应用内语言偏好，页面侧的 `getStringSync` 只认系统语言。
   * 没有 key 的提示（协调器按状态拼出的）仍然原样显示。
   */
  private sendNoticeValue(): ResourceStr {
    const key = this.sendNoticeKey;
    if (key === 'restored') { return $r('app.string.desktop_draft_notice_restored'); }
    if (key === 'waiting') { return $r('app.string.desktop_draft_notice_waiting'); }
    if (key === 'unconfirmed') { return $r('app.string.desktop_draft_notice_unconfirmed'); }
    if (key === 'sending') { return $r('app.string.desktop_draft_notice_sending'); }
    if (key === 'sendingNoCancel') { return $r('app.string.desktop_draft_notice_sending_no_cancel'); }
    if (key === 'busy') { return $r('app.string.desktop_draft_notice_busy'); }
    if (key === 'attachments') { return $r('app.string.desktop_draft_notice_attachments'); }
    if (key === 'forbidden') { return $r('app.string.desktop_draft_notice_forbidden'); }
    if (this.paletteNoticeKey.length > 0) { return $r('app.string.desktop_palette_no_attachments'); }
    return this.sendNotice || this.paletteNotice || this.commandError || this.snapshot?.error || '';
  }

  /** 输入区提示/错误的纯文本形式（资源文案解析为当前语言，附带 sendProblem）。 */
  private composerNoticeText(): string {
    const value = this.sendNoticeValue();
    let text = '';
    if (typeof value === 'string') {
      text = value;
    } else {
      try {
        text = this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
      } catch (_) {
        text = '';
      }
    }
    const problem = this.sendProblem;
    if (problem.length === 0) { return text; }
    return text.length > 0 ? text + ' ' + problem : problem;
  }

  private composerNoticeVisible(): boolean {
    return this.sendNotice.length > 0 || this.sendNoticeKey.length > 0 ||
      this.paletteNotice.length > 0 || this.paletteNoticeKey.length > 0 ||
      this.commandError.length > 0 || (this.snapshot?.error ?? '').length > 0;
  }

  /** 命令错误 / 会话错误 / 发送拒绝原因属于 error 级（WebUI showToast role="alert"）；其余是 info notice。 */
  private composerNoticeUrgent(): boolean {
    return this.commandError.trim().length > 0 || (this.snapshot?.error ?? '').trim().length > 0 ||
      this.sendProblem.trim().length > 0;
  }

  /**
   * WebUI `InputBar.tsx:451-453` info notice 是 `role="status"`（polite），error 走 toast 的 `role="alert"`
   * （assertive）。SDK API 26 无 accessibilityLiveRegion 属性，沿用仓内方案用 announceForAccessibility* 动态事件。
   * 以「最终文本 + 级别」做去重签名：内容不变不重播，消失或换会话后再次出现才允许重播，避免每次 build 刷屏。
   */
  private composerNoticeChanged(): void {
    if (!this.composerNoticeVisible()) {
      this.announcedComposerNotice = '';
      return;
    }
    const text = this.composerNoticeText();
    if (text.length === 0) { return; }
    const urgent = this.composerNoticeUrgent();
    const signature = (urgent ? '1' : '0') + ':' + text;
    if (signature === this.announcedComposerNotice) { return; }
    this.announcedComposerNotice = signature;
    this.announceComposerNoticeText(text, urgent);
  }

  private announceComposerNoticeText(text: string, urgent: boolean): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(urgent ? 'announceForAccessibility' :
        'announceForAccessibilityNotInterrupt', context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private announcedTeamProblem: string = '';

  /** R13 a11y #11：团队设置失败原因出现时单次播报（去重签名含参数，清空后允许再次播报）。 */
  private onTeamProblemChanged(): void {
    const value = this.teamProblem;
    if (value === '') { this.announcedTeamProblem = ''; return; }
    const signature = typeof value === 'string' ? 's:' + value :
      'r:' + String(value.id) + ':' + JSON.stringify(value.params ?? []);
    if (signature === this.announcedTeamProblem) { return; }
    this.announcedTeamProblem = signature;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibility',
        context.applicationInfo.name, 'common');
      if (typeof value === 'string') { event.textAnnouncedForAccessibility = value; }
      else { event.textResourceAnnouncedForAccessibility = value; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private hostStartupSendNoticeChanged(): void {
    if (this.hostStartupSendNotice !== '') { this.scheduleTailFollow(); }
  }

  private yieldTailToReader(offset: number, source: ScrollSource): void {
    if (this.showTrajectory || offset === 0) { return; }
    if (source === ScrollSource.DRAG || source === ScrollSource.FLING ||
      source === ScrollSource.OTHER_USER_INPUT || source === ScrollSource.SCROLL_BAR ||
      source === ScrollSource.SCROLL_BAR_FLING) {
      this.revealLiveHistory();
      if (this.scrollTimer < 0) { return; }
      clearTimeout(this.scrollTimer);
      this.scrollTimer = -1;
      this.tailFollowPending = false;
      this.following = false;
    }
  }

  private widthAxisCacheValid: boolean = false;
  private widthAxisCacheSnapshot?: DesktopConversationSnapshot;
  private widthAxisCacheLive?: DesktopConversationLiveSnapshot;
  private widthAxisCacheSummaries?: SessionListItem[];
  private widthAxisCacheWidth: number = -1;
  private widthAxisCacheEmbedded: boolean = false;
  private widthAxisCacheValue: boolean = false;

  private hasConversationWidthAxis(): boolean {
    if (this.widthAxisCacheValid && this.widthAxisCacheSnapshot === this.snapshot &&
      this.widthAxisCacheLive === this.live && this.widthAxisCacheSummaries === this.sessionSummaries &&
      this.widthAxisCacheWidth === this.transcriptWidth && this.widthAxisCacheEmbedded === this.embedded) {
      return this.widthAxisCacheValue;
    }
    const snapshot = this.snapshot;
    let value = false;
    if (!this.embedded && snapshot !== undefined && !!snapshot.sessionId && this.transcriptWidth > 0) {
      value = snapshot.running || snapshot.runningHolding || snapshot.transcript.length > 0 ||
        this.currentPartial().length > 0 ||
        snapshot.submissionEchoes.length > 0 || (snapshot.historyLoaded && this.agentPresetSummary()?.blank === false);
    }
    this.widthAxisCacheValid = true;
    this.widthAxisCacheSnapshot = snapshot;
    this.widthAxisCacheLive = this.live;
    this.widthAxisCacheSummaries = this.sessionSummaries;
    this.widthAxisCacheWidth = this.transcriptWidth;
    this.widthAxisCacheEmbedded = this.embedded;
    this.widthAxisCacheValue = value;
    return value;
  }

  private transcriptSideInset(): number {
    return this.embedded ? EMBEDDED_TRANSCRIPT_SIDE_INSET : TRANSCRIPT_SIDE_INSET;
  }

  private composerSideClearance(): number {
    if (this.embedded) { return EMBEDDED_COMPOSER_SIDE_CLEARANCE; }
    return this.hasConversationWidthAxis() ? COMPOSER_SIDE_INSET : TRANSCRIPT_SIDE_INSET;
  }

  private embeddedTranscriptContentWidth(): number {
    const hostWidth: number = this.transcriptWidth;
    if (!(hostWidth > 0)) { return EMBEDDED_CONTENT_MAX; }
    const scrollContentWidth: number = hostWidth - 2 * EMBEDDED_TRANSCRIPT_SIDE_INSET;
    return Math.max(0, Math.min(EMBEDDED_CONTENT_MAX, scrollContentWidth - EMBEDDED_TRANSCRIPT_COLUMN_SIDE_INSET));
  }

  private embeddedComposerCardWidth(): number {
    const hostWidth: number = this.transcriptWidth;
    if (!(hostWidth > 0)) { return EMBEDDED_COMPOSER_CARD_MAX; }
    const rootContentWidth: number = Math.max(0, hostWidth - 2 * EMBEDDED_COMPOSER_SIDE_CLEARANCE);
    return Math.max(0, Math.min(rootContentWidth - EMBEDDED_COMPOSER_CARD_SIDE_INSET, EMBEDDED_COMPOSER_CARD_MAX));
  }

  private transcriptContentWidth(): number {
    if (this.embedded) { return this.embeddedTranscriptContentWidth(); }
    return this.hasConversationWidthAxis() ? this.widthGeometry.renderedWidth : MAIN_FALLBACK_CONTENT_MAX;
  }

  private composerContentWidth(): number {
    if (this.embedded) { return this.embeddedComposerCardWidth(); }
    // Blank sessions have no width drag handles, but their cards still follow the saved width.
    const hero = this.transcriptWidth > 0 && !this.embedded && this.showsNewSessionHero();
    if (!hero && !this.hasConversationWidthAxis()) { return MAIN_FALLBACK_CONTENT_MAX; }
    const available = this.transcriptWidth - this.sessionPanelInset() - 2 * COMPOSER_SIDE_INSET;
    return Math.min(this.widthGeometry.idealWidth + COMPOSER_FRAME_EXTRA,
      Math.max(0, available - (hero ? HERO_SCROLL_GUTTER : 0)));
  }

  private dockContentWidth(inset: number): number {
    if (this.embedded) { return Math.max(0, this.composerContentWidth() - inset); }
    return this.hasConversationWidthAxis() ? Math.max(0, this.composerContentWidth() - inset) : MAIN_FALLBACK_DOCK_MAX;
  }

  private updateConversationWidth(): void {
    if (this.embedded) { return; }
    const preference = this.widthDrag?.width ?? this.savedContentWidth;
    // 宽度几何/侧栏布局只由 (transcriptWidth, preference) 决定；同一个快照 tick 链上输入不变时不再重建对象。
    const key = this.transcriptWidth + '|' + (preference === undefined ? 'n' : String(preference));
    if (key === this.widthLayoutKey) {
      if (this.sessionPanelLayout.dockable && this.sessionPanelOverlay) { this.closeSessionPanelOverlay(false); }
      return;
    }
    this.widthLayoutKey = key;
    const layout = desktopSessionPanelLayout(this.transcriptWidth, desktopConversationIdealWidth(this.transcriptWidth, preference));
    const previous = this.sessionPanelLayout;
    if (layout.dockable !== previous.dockable || layout.endInset !== previous.endInset ||
        layout.dockedWidth !== previous.dockedWidth || layout.overlayWidth !== previous.overlayWidth) {
      this.sessionPanelLayout = layout;
    }
    if (layout.dockable && this.sessionPanelOverlay) { this.closeSessionPanelOverlay(false); }
    const next = desktopConversationWidthGeometry(this.transcriptWidth, preference, this.sessionPanelInset(), TRANSCRIPT_SIDE_INSET);
    const width = this.widthGeometry;
    if (width.idealWidth !== next.idealWidth || width.renderedWidth !== next.renderedWidth ||
        width.contentLeft !== next.contentLeft || width.rightHandleX !== next.rightHandleX ||
        width.leftHandleWidth !== next.leftHandleWidth || width.rightHandleWidth !== next.rightHandleWidth) {
      this.widthGeometry = next;
    }
  }

  private beginConversationWidth(side: DesktopConversationWidthSide): boolean {
    if (!this.hasConversationWidthAxis() || this.showTrajectory || this.widthDrag !== undefined) { return false; }
    this.widthDrag = beginDesktopConversationWidthDrag(this.transcriptWidth, this.savedContentWidth, side, 0);
    this.widthDragSide = side;
    return true;
  }

  private moveConversationWidth(side: DesktopConversationWidthSide, offset: number): void {
    const drag = this.widthDrag;
    if (drag?.side !== side || !Number.isFinite(offset) || offset === drag.appliedX) { return; }
    this.widthDrag = advanceDesktopConversationWidthDrag(drag, offset, this.sessionPanelInset());
    this.updateConversationWidth();
  }

  private finishConversationWidth(side: DesktopConversationWidthSide, offset: number): void {
    const drag = this.widthDrag;
    if (drag?.side !== side) { return; }
    const width = Number.isFinite(offset) ?
      commitDesktopConversationWidthDrag(drag, offset, this.transcriptWidth, this.sessionPanelInset()) : undefined;
    if (width !== undefined && width !== this.savedContentWidth) {
      this.savedContentWidth = width;
      const context = this.getUIContext().getHostContext();
      if (context !== undefined) { saveDesktopConversationWidth(context, width); }
    }
    this.cancelConversationWidth();
  }

  private cancelConversationWidth(side?: DesktopConversationWidthSide): void {
    if (this.widthDrag === undefined || (side !== undefined && side !== this.widthDrag.side)) { return; }
    this.widthDrag = undefined;
    this.widthDragSide = '';
    this.updateConversationWidth();
  }

  private canShowSessionPanel(): boolean { return !this.showTrajectory && this.hasConversationWidthAxis(); }

  private sessionPanelDocked(): boolean {
    return this.canShowSessionPanel() && this.sessionPanelLayout.dockable && this.sessionPanelPinned;
  }

  private sessionPanelInset(): number { return this.sessionPanelDocked() ? this.sessionPanelLayout.endInset : 0; }

  private sessionPanelFocus(key: string): void {
    clearTimeout(this.sessionPanelFocusTimer);
    const owner = this.sessionId;
    this.sessionPanelFocusTimer = setTimeout((): void => {
      this.sessionPanelFocusTimer = -1;
      if (this.sessionId !== owner || !this.canShowSessionPanel()) { return; }
      try { this.getUIContext().getFocusController().requestFocus(key); } catch (_) {}
    }, 16);
  }

  private closeSessionPanelOverlay(restoreFocus: boolean = true): void {
    this.cancelSessionPanelDrag();
    clearTimeout(this.sessionPanelFocusTimer);
    this.sessionPanelFocusTimer = -1;
    if (!this.sessionPanelOverlay) { return; }
    this.sessionPanelOverlay = false;
    this.onSessionPanelBackChanged?.(undefined);
    if (restoreFocus) { this.sessionPanelFocus(SESSION_PANEL_TOGGLE_ID); }
  }

  private sessionPanelPointOutside(area: Area | undefined, x: number, y: number): boolean {
    if (area === undefined) { return false; }
    const left = Number(area.globalPosition.x);
    const top = Number(area.globalPosition.y);
    const width = Number(area.width);
    const height = Number(area.height);
    return Number.isFinite(left) && Number.isFinite(top) && Number.isFinite(width) && Number.isFinite(height) &&
      width > 0 && height > 0 && (x < left || x > left + width || y < top || y > top + height);
  }

  private dismissSessionPanelForOutsidePress(x: number, y: number): void {
    if (this.sessionPanelFloating() && this.sessionPanelDragSection === undefined &&
      Number.isFinite(x) && Number.isFinite(y) && this.sessionPanelPointOutside(this.sessionPanelViewport, x, y) &&
      this.sessionPanelPointOutside(this.sessionPanelToggleArea, x, y)) {
      this.closeSessionPanelOverlay(false);
    }
  }

  private toggleSessionPanel(): void {
    if (!this.canShowSessionPanel()) { return; }
    if (this.sessionPanelLayout.dockable) {
      this.closeSessionPanelOverlay(false);
      // WebUI 的会话面板用 160ms cubic-bezier(0.4, 0, 0.2, 1) 进出（SessionPanel.module.css 的
      // dsh-session-panel-enter / -exit），这里用同一时长与缓动过渡面板宽度。
      const flip = (): void => {
        this.sessionPanelPinned = !this.sessionPanelPinned;
        this.updateConversationWidth();
      };
      try {
        this.getUIContext().animateTo({ duration: motionDuration(160, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, flip);
      } catch (_) {
        flip();
      }
      const context = this.getUIContext().getHostContext();
      if (context !== undefined) { saveDesktopSessionPanelPinned(context, this.sessionPanelPinned); }
      this.updateConversationWidth();
    } else if (this.sessionPanelOverlay) {
      this.closeSessionPanelOverlay();
    } else {
      this.sessionPanelOverlay = true;
      this.onSessionPanelBackChanged?.((): void => { this.closeSessionPanelOverlay(); });
      const focus = this.workingDirectory().path ? 'desktopSessionWorkingDirectoryMenu' : SESSION_PANEL_TOGGLE_ID;
      this.sessionPanelFocus(focus);
    }
  }

  private workingDirectory(): DesktopSessionDirectory {
    return desktopSessionDirectory(this.snapshot?.workingDirectory ?? '', this.sessionDirectory,
      this.workspaceDirectory, this.snapshot?.hostHome ?? '');
  }

  private workingDirectoryAbility(): common.UIAbilityContext | undefined {
    return this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
  }

  private canRevealWorkingDirectory(path: string): boolean {
    return this.localSessionHost && path.startsWith('/') && this.workingDirectoryAbility() !== undefined;
  }

  private async copyWorkingDirectory(path: string): Promise<void> {
    if (!path || path !== this.workingDirectory().path) { return; }
    const owner = this.sessionId;
    this.closeSessionPanelOverlay();
    const copied = await copyText(path);
    if (this.sessionId !== owner) { return; }
    this.getUIContext().getPromptAction().showToast({ message: copied ? $r('app.string.desktop_file_context_copied') :
      $r('app.string.desktop_file_context_copy_failed') });
  }

  private revealWorkingDirectory(path: string): void {
    if (path !== this.workingDirectory().path || !this.canRevealWorkingDirectory(path)) { return; }
    const ability = this.workingDirectoryAbility();
    this.closeSessionPanelOverlay();
    if (ability !== undefined && openFileLocation(ability, path) === 'ok') { return; }
    this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_file_context_reveal_failed') });
  }

  private sessionPanelFloating(): boolean {
    return this.sessionPanelOverlay && this.canShowSessionPanel() && !this.sessionPanelLayout.dockable;
  }

  private sessionPanelShown(): boolean {
    return this.outlineHeight > 2 * SESSION_PANEL_TOP && (this.sessionPanelDocked() || this.sessionPanelFloating());
  }

  private sessionPanelWidth(): number {
    return this.sessionPanelFloating() ? this.sessionPanelLayout.overlayWidth : this.sessionPanelLayout.dockedWidth;
  }

  private sessionPanelDark(): boolean {
    return this.appearance === 'dark' || (this.appearance === 'system' &&
      this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode === resourceManager.ColorMode.DARK);
  }

  private refreshSessionPanelSubagents(): void {
    if (this.embedded) { return; }
    const entries = this.snapshot?.subagents;
    if (this.lastPanelSubagents === entries && this.lastPanelSummaries === this.sessionSummaries) { return; }
    this.lastPanelSubagents = entries;
    this.lastPanelSummaries = this.sessionSummaries;
    this.sessionPanelSubagentCounts = desktopSubagentPanelCounts(entries ?? [], this.sessionSummaries);
  }

  private sessionPanelHasSection(id: DesktopSessionPanelSectionId): boolean {
    if (id === 'subagents') { return (this.snapshot?.subagents.length ?? 0) > 0; }
    if (id === 'shared-tasks') { return desktopTeamBoardVisible(this.snapshot?.team); }
    return this.sessionPanelHasJobs;
  }

  private sessionPanelVisibleSections(): DesktopSessionPanelSectionId[] {
    return this.sessionPanelOrder.filter((section: DesktopSessionPanelSectionId): boolean => this.sessionPanelHasSection(section));
  }

  private sessionPanelDivider(id: DesktopSessionPanelSectionId): boolean {
    if (this.workingDirectory().path) { return true; }
    return this.sessionPanelVisibleSections().indexOf(id) > 0;
  }

  /**
   * 会话头部「插件工具」是否出现：宿主在线（启动链接可加载）+ 有真实会话 + 不在打开中，
   * 且这是主区会话（嵌在右坞里的会话不再重复长这颗钮）。
   */
  private pluginToolsAvailable(): boolean {
    if (this.embedded) { return false; }
    const id: string = this.snapshot?.sessionId ?? '';
    if (id.length === 0 || this.snapshot?.loading === true) { return false; }
    return desktopNativePluginTarget(this.pluginLaunchUrl).length > 0;
  }

  /** 「原版插件命令」只在主区当前真实会话 + 宿主在线时出现，与插件工具入口同口径。 */
  private pluginCommandEntryAvailable(): boolean {
    const id: string = this.snapshot?.sessionId ?? '';
    return id.length > 0 && id === this.sessionId && this.pluginToolsAvailable();
  }

  private pluginToolsChanged(): void {
    this.updateInputOverlaySurfaceMount();
    if (this.pluginToolsOpen && !this.pluginToolsAvailable()) { this.closePluginTools(); }
  }

  /**
   * 打开时**锁定**当前会话 id 再建宿主：宿主拿到的必须是一个确定的值，
   * 而不是"每次重绘再读一遍快照"——后者会在会话切换的中间态把旧工具接到新会话上。
   */
  private togglePluginTools(): void {
    if (this.pluginToolsOpen) { this.closePluginTools(); return; }
    if (!this.pluginToolsAvailable()) { return; }
    this.pluginToolsMode = DESKTOP_NATIVE_PLUGIN_MODE_SESSION_HEADER;
    this.pluginToolsSession = this.snapshot?.sessionId ?? '';
    this.pluginToolsOpen = this.pluginToolsSession.length > 0;
  }

  /** 原版「会话工具」全页：只在已有确定会话且不在新会话 Hero 上时打开。 */
  private openOriginalSessionPanel(): void {
    if (!this.pluginCommandEntryAvailable() || this.showsNewSessionHero()) { return; }
    this.pluginToolsSession = this.sessionId;
    this.pluginToolsMode = DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL;
    this.pluginToolsOpen = true;
  }

  private closePluginTools(): void {
    this.pluginToolsOpen = false;
  }

  /** 浮层宽度：放得下原版会话工具页（含上下文诊断），又不越出会话正文列。 */
  private pluginToolsWidth(): number {
    const width: number = this.transcriptWidth > 0 ? this.transcriptWidth : this.paneWidth;
    return Math.max(320, Math.min(720, width - 2 * SESSION_PANEL_END));
  }

  private pluginToolsHeight(): number {
    const height: number = this.outlineHeight > 0 ? this.outlineHeight : 600;
    return Math.max(240, Math.min(560, height - 2 * SESSION_PANEL_TOP));
  }

  private sessionPanelSectionLabel(id: DesktopSessionPanelSectionId): Resource {
    if (id === 'subagents') { return $r('app.string.desktop_subagent_panel_title'); }
    if (id === 'shared-tasks') { return $r('app.string.desktop_team_panel_title'); }
    return $r('app.string.desktop_jobs_section');
  }

  private sessionPanelCountLabel(label: Resource, count: number, numeric: boolean = false): string {
    if (count === 0) { return ''; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id, numeric ? count : String(count)) ?? '';
  }

  private sessionPanelProgress(id: DesktopSessionPanelSectionId): string {
    if (id === 'subagents') {
      const counts = this.sessionPanelSubagentCounts;
      return [
        this.sessionPanelCountLabel($r('app.string.desktop_subagent_panel_progress_completed'), counts.completed),
        this.sessionPanelCountLabel($r('app.string.desktop_subagent_panel_progress_active'), counts.active),
        this.sessionPanelCountLabel($r('app.string.desktop_subagent_panel_progress_inactive'), counts.inactive),
        this.sessionPanelCountLabel($r('app.string.desktop_subagent_panel_progress_external'), counts.external)
      ].filter((label: string): boolean => !!label).join('\u2002·\u2002');
    }
    if (id === 'shared-tasks') {
      const counts = desktopTeamPanelCounts(this.snapshot?.team);
      return [
        this.sessionPanelCountLabel($r('app.string.desktop_team_panel_progress_completed'), counts.completed),
        this.sessionPanelCountLabel($r('app.string.desktop_team_panel_progress_active'), counts.active),
        this.sessionPanelCountLabel($r('app.string.desktop_team_panel_progress_pending'), counts.pending)
      ].filter((label: string): boolean => !!label).join('\u2002·\u2002');
    }
    return '';
  }

  private sessionPanelGripDescription(id: DesktopSessionPanelSectionId): Resource {
    const label = this.getUIContext().getHostContext()?.resourceManager.getStringSync(this.sessionPanelSectionLabel(id).id) ?? '';
    return $r('app.string.desktop_session_panel_reorder_section', label);
  }

  private applySessionPanelOrder(id: DesktopSessionPanelSectionId, drop: DesktopSessionPanelDrop): void {
    if (!this.sessionPanelHasSection(id) || !this.sessionPanelHasSection(drop.section)) { return; }
    const next = moveDesktopSessionPanelSection(this.sessionPanelOrder, id, drop);
    if (next === this.sessionPanelOrder) { return; }
    this.sessionPanelOrder = next;
    const context = this.getUIContext().getHostContext();
    if (context !== undefined) { saveDesktopSessionPanelSections(context, next); }
  }

  private sessionPanelGripKey(id: DesktopSessionPanelSectionId, event: KeyEvent): boolean {
    const up = event.keyCode === KeyCode.KEYCODE_DPAD_UP;
    if (event.type !== KeyType.Down || (!up && event.keyCode !== KeyCode.KEYCODE_DPAD_DOWN)) { return false; }
    const rows = this.sessionPanelVisibleSections();
    const index = rows.indexOf(id);
    const target = rows[index + (up ? -1 : 1)];
    if (index >= 0 && target !== undefined) {
      this.applySessionPanelOrder(id, { section: target, after: !up });
      this.sessionPanelFocus('desktopSessionPanelSectionGrip-' + id);
    }
    event.stopPropagation();
    return true;
  }

  private sessionPanelScroll(direction: number): void {
    this.sessionPanelScrollDirection = direction;
    if (direction === 0) {
      if (this.sessionPanelScrollTimer >= 0) { clearInterval(this.sessionPanelScrollTimer); }
      this.sessionPanelScrollTimer = -1;
    } else if (this.sessionPanelScrollTimer < 0) {
      this.sessionPanelScrollTimer = setInterval((): void => {
        if (!this.sessionPanelShown()) { this.cancelSessionPanelDrag(); return; }
        this.sessionPanelScroller.scrollBy(0, this.sessionPanelScrollDirection * 10);
        this.updateSessionPanelDrop(this.sessionPanelPointerY);
      }, 45);
    }
  }

  private updateSessionPanelDrop(position: number): void {
    const id = this.sessionPanelDragSection;
    if (id === undefined) { return; }
    const drop = desktopSessionPanelDropAt(this.sessionPanelVisibleSections(), id, this.sessionPanelSectionBounds, position);
    if (drop?.section !== this.sessionPanelDrop?.section || drop?.after !== this.sessionPanelDrop?.after) {
      this.sessionPanelDrop = drop;
    }
  }

  private updateSessionPanelDrag(event: GestureEvent): void {
    if (this.sessionPanelDragSection === undefined) { return; }
    const point = event.fingerList[0];
    const viewport = this.sessionPanelViewport;
    if (point === undefined || viewport === undefined) { return; }
    const left = Number(viewport.globalPosition.x);
    const top = Number(viewport.globalPosition.y);
    const bottom = top + Number(viewport.height);
    const x = point.globalX;
    const y = point.globalY;
    if (x < left - 12 || x > left + Number(viewport.width) + 12 || y < top - 20 || y > bottom + 20) {
      this.sessionPanelDrop = undefined;
      this.sessionPanelScroll(0);
      return;
    }
    this.sessionPanelPointerY = y;
    this.updateSessionPanelDrop(y);
    this.sessionPanelScroll(y < top + 24 ? -1 : (y > bottom - 24 ? 1 : 0));
  }

  private beginSessionPanelDrag(id: DesktopSessionPanelSectionId, event: GestureEvent): void {
    if (!this.sessionPanelShown() || !this.sessionPanelHasSection(id) || this.sessionPanelVisibleSections().length < 2) { return; }
    this.cancelSessionPanelDrag();
    this.sessionPanelDragSection = id;
    this.updateSessionPanelDrag(event);
  }

  private finishSessionPanelDrag(event: GestureEvent): void {
    this.updateSessionPanelDrag(event);
    const id = this.sessionPanelDragSection;
    const drop = this.sessionPanelDrop;
    this.cancelSessionPanelDrag();
    if (id !== undefined && drop !== undefined) { this.applySessionPanelOrder(id, drop); }
  }

  private cancelSessionPanelDrag(): void {
    this.sessionPanelScroll(0);
    this.sessionPanelDragSection = undefined;
    this.sessionPanelDrop = undefined;
  }

  @Builder
  private SessionPanelSectionGrip(id: DesktopSessionPanelSectionId) {
    Button('', { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .key('desktopSessionPanelSectionGrip-' + id).id('desktopSessionPanelSectionGrip-' + id)
      .width(24).height(24).padding(0).borderRadius(Radius.XS).focusBox(desktopFocusBox()).focusOnTouch(false)
      .backgroundImage($r('app.media.dsh_model_drag_handle'), ImageRepeat.NoRepeat)
      .backgroundImageSize({ width: 14, height: 14 }).backgroundImagePosition(Alignment.Center)
      .accessibilityText(this.sessionPanelGripDescription(id))
      .accessibilityDescription($r('app.string.desktop_session_panel_reorder_hint'))
      .onKeyPreIme((event: KeyEvent): boolean => this.sessionPanelGripKey(id, event))
      .priorityGesture(GestureGroup(GestureMode.Exclusive,
        PanGesture({ direction: PanDirection.Vertical, distance: 5 }).allowedTypes([SourceTool.MOUSE, SourceTool.TOUCHPAD])
          .onActionStart((event: GestureEvent): void => { this.beginSessionPanelDrag(id, event); })
          .onActionUpdate((event: GestureEvent): void => { this.updateSessionPanelDrag(event); })
          .onActionEnd((event: GestureEvent): void => { this.finishSessionPanelDrag(event); })
          .onActionCancel((): void => { this.cancelSessionPanelDrag(); }),
        GestureGroup(GestureMode.Sequence,
          LongPressGesture({ duration: 280 }).allowedTypes([SourceTool.Finger, SourceTool.Pen]),
          PanGesture({ direction: PanDirection.Vertical, distance: 5 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
            .onActionStart((event: GestureEvent): void => { this.beginSessionPanelDrag(id, event); })
            .onActionUpdate((event: GestureEvent): void => { this.updateSessionPanelDrag(event); })
            .onActionEnd((event: GestureEvent): void => { this.finishSessionPanelDrag(event); })
            .onActionCancel((): void => { this.cancelSessionPanelDrag(); }))))
  }

  @Builder
  private SessionPanelSectionHeader(id: DesktopSessionPanelSectionId) {
    Row({ space: 6 }) {
      Text(this.sessionPanelSectionLabel(id)).fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
        .lineHeight(18).fontColor($r('sys.color.font_secondary')).maxLines(1)
      if (id !== 'background-jobs') {
        Text(this.sessionPanelProgress(id)).key('desktopSessionPanelSectionProgress-' + id)
          .layoutWeight(1).textAlign(TextAlign.End)
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary')).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      } else {
        Blank().layoutWeight(1)
      }
      if (this.sessionPanelVisibleSections().length > 1) { this.SessionPanelSectionGrip(id) }
    }.key('desktopSessionPanelSectionHeader-' + id).width('100%').height(24).padding({ left: 6, right: 6 })
  }

  @Builder
  private SessionPanelSectionBody(id: DesktopSessionPanelSectionId) {
    if (id === 'subagents') {
      DesktopSubagentsControl({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
        entries: this.snapshot?.subagents ?? [], summaries: this.sessionSummaries, panelVisible: this.sessionPanelShown(),
        onOpen: (item: DesktopSubagentEntry, parents: DesktopSubagentEntry[]): void => {
          this.closeSessionPanelOverlay(false);
          this.onSubagent(item, parents);
        },
        onOpenAside: (item: DesktopSubagentEntry, parents: DesktopSubagentEntry[]): void => {
          this.closeSessionPanelOverlay(false);
          this.onSubagentAside(item, parents);
        } })
    } else if (id === 'shared-tasks') {
      DesktopSharedTasksSection({ sessionId: this.snapshot?.sessionId ?? '', team: this.snapshot?.team,
        panelVisible: this.sessionPanelShown() })
    } else {
      DesktopJobsControl({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
        panelVisible: this.sessionPanelShown(), appearance: this.appearance, codeFamily: this.typography.codeFamily,
        onRunningCount: (count: number): void => { this.sessionPanelJobCount = count; },
        onRowsChanged: (hasRows: boolean): void => { this.sessionPanelHasJobs = hasRows; } })
    }
  }

  @Builder
  private SessionPanelSection(id: DesktopSessionPanelSectionId) {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        if (this.sessionPanelShown() && this.sessionPanelHasSection(id)) {
          this.SessionPanelSectionHeader(id)
        }
        this.SessionPanelSectionBody(id)
      }.width('100%')
        .padding({ top: this.sessionPanelDivider(id) ? 8 : 4, bottom: 6 })
        .border({ width: { top: this.sessionPanelDivider(id) ? 0.5 : 0 }, color: $r('app.color.workspace_border') })
        .opacity(this.sessionPanelDragSection === id ? 0.5 : 1)
      // 分节拖入插入线：WebUI `.section[data-drop-target]::after` 取 `state-business-primary`
      // （SessionPanel.module.css:173-190，2px 高、左右各 6、圆角 1）。
      if (this.sessionPanelDrop?.section === id && this.sessionPanelDrop?.after) {
        Row().height(2).position({ left: 6, right: 6, bottom: 0 }).borderRadius(1)
          .backgroundColor($r('app.color.desktop_state_business_primary')).hitTestBehavior(HitTestMode.None)
      } else if (this.sessionPanelDrop?.section === id) {
        Row().height(2).position({ left: 6, right: 6, top: 0 }).borderRadius(1)
          .backgroundColor($r('app.color.desktop_state_business_primary')).hitTestBehavior(HitTestMode.None)
      }
    }.key('desktopSessionPanelSection-' + id).width('100%')
      .margin({ top: this.sessionPanelDivider(id) ? 2 : 0 })
      .visibility(this.sessionPanelShown() && this.sessionPanelHasSection(id) ? Visibility.Visible : Visibility.None)
      .onAreaChange((_previous: Area, area: Area): void => {
        const top = Number(area.globalPosition.y);
        this.sessionPanelSectionBounds.set(id, { top: top, bottom: top + Number(area.height) });
      })
  }

  /**
   * 会话头部「插件工具」浮层：锚在会话正文右上的**有界**原生浮层，内部按需挂原版插件宿主。
   *
   * 【为什么不进右坞 / 不占正文】入口是会话头部的一颗钮，用户要的是"原版会话工具"这一次
   * 上下文诊断，看完还要接着聊——所以只盖住正文一角，原生会话本身不动。
   * 【为什么要 `if` 包住】宿主是一份带 WebView 的沙箱页：只有浮层打开时才构建，
   * 关闭 / 换会话即整棵销毁，避免常驻一份 WebView。
   *
   * 【会话面板两个官方工厂的挂载位】`mode=session-panel` 时，这份浮层就是实际会话面板位置：
   * 原版 `conversation.session.panel.details`（PanelDetails 的 HoverCard body portal）与
   * `conversation.session.panel.fold`（PanelFold 的真实折叠行）都在这里由原版组件原样渲染，
   * 原生只消费 `DesktopNativePluginSurface` 上报的 `details` / `fold` 事实，不另起整页。
   */
  @Builder
  private PluginToolsOverlay() {
    Column() {
      DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
        mode: this.pluginToolsMode, sessionId: this.pluginToolsSession,
        compact: this.compactHeader,
        onClose: (): void => { this.closePluginTools(); } })
    }
    .width(this.pluginToolsWidth()).height(this.pluginToolsHeight())
    // 原版 SessionPanel 由 build() 后绘制，同层没有 zIndex 会盖住浮层；两个全页模式都抬到 2 让关闭钮可点。
    .zIndex(this.pluginToolsMode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
      this.pluginToolsMode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK ? 2 : 0)
    .borderRadius(DESKTOP_RADIUS_LG).clip(true)
    // 插件工具浮层对齐 WebUI 的玻璃浮层：填充 --dsw-menu-surface-fill、描边取菜单材料档
    // --dsw-alias-border-l3（`[data-menu-material]` 把 elevation-stroke-color 降到 l3，
    // gradient-shadow-text.css:23-25；亮 l3 #1F000000 / 暗 l3 #29FFFFFF，比 l4 的 #29000000 / #33FFFFFF 淡）、
    // 阴影取 elevation-prominent 的色档；页面自身对这些模式是透明的（client.js 的 shell-overlay /
    // session 段 `background:transparent!important`），所以模糊落在原生壳上就能看见。
    .backgroundColor($r('app.color.desktop_surface_menu_fill'))
    .backdropBlur(DESKTOP_MENU_BLUR)
    .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
    .shadow({ radius: 20, offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
      color: $r('app.color.desktop_surface_shadow_prominent') })
    .accessibilityDescription(this.pluginToolsMode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL
      ? $r('app.string.desktop_native_plugin_session_panel_title')
      : this.pluginToolsMode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK
        ? $r('app.string.desktop_native_plugin_composer_dock_title')
        : $r('app.string.desktop_native_plugin_session_title'))
    .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ x: 8, y: 0 }))
      .animation({ duration: motionDuration(160, this.getUIContext().getHostContext()),
        curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }))
    .position({ x: Math.max(0, this.transcriptWidth - SESSION_PANEL_END - this.pluginToolsWidth()),
      y: this.transcriptTop + SESSION_PANEL_TOP })
  }

  @Builder
  private SessionPanel() {
    // WebUI 的会话面板进出都有过渡（SessionPanel.module.css：dsh-session-panel-enter / -exit 160ms
    // cubic-bezier(0.4, 0, 0.2, 1)，从 opacity 0 + translateX(panel-edge) 起）。这里改成 if 渲染配 transition，
    // 让浮层和停靠两种形态都有同样的淡入 + 横移，而不再用 visibility 瞬时切换。
    if (this.sessionPanelShown() && (!!this.workingDirectory().path || this.sessionPanelVisibleSections().length > 0)) {
      Scroll(this.sessionPanelScroller) {
      Column() {
        if (this.sessionPanelShown()) {
          ForEach([this.snapshot?.sessionId ?? ''], (_owner: string): void => {
            DesktopSessionEnvironmentPanel({ directoryPath: this.workingDirectory().path,
              directoryLabel: this.workingDirectory().shown, directoryName: this.workingDirectory().name,
              directoryParent: this.workingDirectory().parent, canReveal: this.canRevealWorkingDirectory(this.workingDirectory().path),
              appearance: this.appearance, floatingPanel: this.sessionPanelFloating(),
              onCopy: (path: string): void => { this.copyWorkingDirectory(path); },
              onReveal: (path: string): void => { this.revealWorkingDirectory(path); },
              onClose: (): void => { this.closeSessionPanelOverlay(); } })
          }, (owner: string): string => owner)
        }
        if (this.pluginCommandEntryAvailable() && !this.showsNewSessionHero()) {
          Button($r('app.string.desktop_native_plugin_session_panel_title'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopOpenOriginalSessionPanel')
            .fontSize(Fs.CAPTION)
            .height(30)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.openOriginalSessionPanel(); }).borderRadius(Radius.M)
        }
        ForEach(this.sessionPanelOrder, (section: DesktopSessionPanelSectionId): void => {
          this.SessionPanelSection(section)
        }, (section: DesktopSessionPanelSectionId): string => section)
      }.width('100%').padding({ top: 6, bottom: 6, left: 8, right: 8 })
    }.key(this.sessionPanelFloating() ? 'desktopSessionEnvironmentOverlay' : 'desktopSessionEnvironmentDocked')
      .fadingEdge(true)
      .width(this.sessionPanelWidth()).constraintSize({ maxHeight: Math.max(0, this.outlineHeight - 2 * SESSION_PANEL_TOP) })
      .align(Alignment.TopStart).scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None).borderRadius(DESKTOP_RADIUS_LG)
      // WebUI 的会话面板 `.panel` 是**不透明** `--dsw-alias-bg-layer-1` 且没有 backdrop-filter
      // （SessionPanel.module.css:83、:55-86）；菜单玻璃（menu_fill + blur）只属于插件 WebView 浮层
      // （本文件 PluginToolsOverlay）。此前这里误套了菜单玻璃，透出正文底导致面板行叠色偏灰。
      .backgroundColor($r('app.color.desktop_surface_layer1'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      // 阴影两档：dock 取 elevation-panel 近层（0 3px 8px rgba(0,0,0,.03)），overlay 取
      // elevation-prominent（0 0 20px rgba(0,0,0,.05)）——SessionPanel.module.css:84/:114。
      // ArkUI 单 shadow 只能表达一层，近层的 8px 模糊由 DESKTOP_ELEVATION_PANEL_RADIUS 承担，
      // 远层柔光记为平台限制（P-2），不再用 prominent 色冒充 panel 档。
      .shadow({ radius: this.sessionPanelFloating() ? 20 : DESKTOP_ELEVATION_PANEL_RADIUS,
        offsetX: 0, offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y,
        color: this.sessionPanelFloating() ? $r('app.color.desktop_surface_shadow_prominent') :
          $r('app.color.desktop_surface_shadow_panel') })
      .accessibilityDescription($r('app.string.desktop_session_environment_panel'))
      .onAreaChange((_previous: Area, area: Area): void => { this.sessionPanelViewport = area; })
      .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ x: 8, y: 0 }))
        .animation({ duration: motionDuration(160, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }))
      .position({ x: Math.max(0, this.transcriptWidth - SESSION_PANEL_END - this.sessionPanelWidth()),
        y: this.transcriptTop + SESSION_PANEL_TOP })
    }
  }

  /** WebUI SessionPanelToggle.module.css:17-37：展开静置 interactive-bg-hover、悬停 interactive-bg-active；收起悬停 hover；禁用不铺底。 */
  private sessionPanelToggleFill(): ResourceColor {
    if (!this.canShowSessionPanel()) { return Color.Transparent; }
    const hovered: boolean = this.headerUtilityHovered('headerPanel', true);
    if (this.sessionPanelShown()) {
      return hovered ? $r('app.color.desktop_surface_active') : $r('app.color.desktop_surface_hover');
    }
    return hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  private sessionPanelRunningDescription(): string {
    if (this.sessionPanelShown()) { return ''; }
    const subagents = this.sessionPanelCountLabel($r('app.string.desktop_subagent_panel_running'), this.sessionPanelSubagentCounts.active);
    const jobs = this.sessionPanelCountLabel($r('app.string.desktop_session_jobs_running_indicator'), this.sessionPanelJobCount, true);
    return [subagents, jobs].filter((label: string): boolean => !!label).join(' ');
  }

  @Builder
  private SessionPanelGlyph() {
    Stack({ alignContent: Alignment.Center }) {
      // WebUI 的 SessionPanelToggle 图标平时是 label-secondary，展开后升到 label-primary
      // （SessionPanelToggle.module.css:9-16）。
      Image($r('app.media.dsh_session_environment_outline')).width(16).height(16)
        .supportSvg2(true).accessibilityLevel('no')
        .colorFilter(this.sessionPanelShown() ? $r('app.color.desktop_surface_label_primary') :
          $r('app.color.desktop_surface_label_secondary'))
      if (!this.sessionPanelShown() && (this.sessionPanelJobCount > 0 || this.sessionPanelSubagentCounts.active > 0)) {
        // 角标 6px 落在 28 按钮的 (5,5)：28 钮里居中一个 24 盒，盒内偏移 = 5 - 2 = 3
        // （SessionPanelToggle.module.css:51-60）。
        Circle().width(6).height(6).fill($r('app.color.desktop_state_business_primary'))
          .stroke($r('app.color.desktop_surface_layer2')).strokeWidth(1.5)
          .key(this.sessionPanelSubagentCounts.active > 0 ? 'desktopSessionSubagentsRunningIndicator' :
            'desktopSessionJobsRunningIndicator').accessibilityLevel('no')
          .position({ top: 3, right: 3 }).hitTestBehavior(HitTestMode.None)
      }
    }.width(24).height(24)
  }

  @Builder
  private ConversationWidthHandle(side: DesktopConversationWidthSide) {
    if ((side === 'left' ? this.widthGeometry.leftHandleWidth : this.widthGeometry.rightHandleWidth) > 0 ||
      this.widthDragSide === side) {
      DesktopConversationWidthHandle({ leftSide: side === 'left',
        hitWidth: Math.max(this.widthDragSide === side ? 1 : 0,
          side === 'left' ? this.widthGeometry.leftHandleWidth : this.widthGeometry.rightHandleWidth),
        dragActive: this.widthDragSide === side,
        onBegin: (): boolean => this.beginConversationWidth(side),
        onMove: (offset: number): void => { this.moveConversationWidth(side, offset); },
        onEnd: (offset: number): void => { this.finishConversationWidth(side, offset); },
        onCancel: (): void => { this.cancelConversationWidth(side); },
        onWheel: (delta: number): void => { this.scroller.scrollBy(0, delta); } })
        .position({ x: side === 'left' ? this.widthGeometry.leftHandleX : this.widthGeometry.rightHandleX, y: 0 })
    }
  }

  private updateHistoryPaging(): void {
    const next = this.snapshot?.historyPaging === true;
    if (this.historyPaging && !next && !this.snapshot?.historyError && this.snapshot?.loading === false) {
      this.historyProcessing = true;
      clearTimeout(this.historyCommitTimer);
      this.historyCommitTimer = setTimeout((): void => {
        this.historyCommitTimer = -1;
        this.historyProcessing = false;
      }, 32);
    }
    if (this.historyPaging !== next) { this.historyPaging = next; }
  }

  private loadOlderMessages(): void {
    if (this.showTrajectory || this.snapshot?.hasEarlier !== true || this.outlineBusyTurn >= 0) { return; }
    this.following = false;
    if (this.scrollTimer >= 0) { clearTimeout(this.scrollTimer); this.scrollTimer = -1; }
    this.tailFollowPending = false;
    this.onEarlier();
  }

  private markTranscriptScrolling(): void {
    if (!this.transcriptScrolling) { this.transcriptScrolling = true; }
    if (this.transcriptScrollIdleTimer !== -1) { clearTimeout(this.transcriptScrollIdleTimer); }
    this.transcriptScrollIdleTimer = setTimeout((): void => {
      this.transcriptScrollIdleTimer = -1;
      if (this.transcriptScrolling) { this.transcriptScrolling = false; }
    }, 700);
  }

  private trackChatScroll(): void {
    if (this.showTrajectory || this.startupHistory !== undefined || this.outlineBusyTurn >= 0 || this.scrollTimer >= 0) { return; }
    this.following = this.scroller.isAtEnd();
    if (this.following || this.historyProbeTimer >= 0 || this.snapshot?.hasEarlier !== true ||
      this.historyProcessing || this.snapshot.historyError) { return; }
    this.historyProbeTimer = setTimeout((): void => {
      this.historyProbeTimer = -1;
      if (!this.following && !this.historyProcessing && !this.snapshot?.historyError &&
        this.scroller.currentOffset().yOffset <= this.outlineHeight * 2) {
        this.loadOlderMessages();
      }
    }, 0);
  }

  private returnToTail(): void {
    this.revealLiveHistory();
    this.outlineJumpGeneration++;
    this.outlineBusyTurn = -1;
    this.outlineEndOffset = 0;
    this.following = true;
    clearTimeout(this.scrollTimer);
    this.tailFollowAt = 0;
    this.tailFollowPending = false;
    this.scrollTimer = setTimeout((): void => {
      this.scrollTimer = -1;
      if (this.following && !this.showTrajectory) {
        this.tailFollowAt = Date.now();
        this.scroller.scrollEdge(Edge.Bottom);
      }
    }, 0);
  }

  private historyRowOffset(): number { return (this.startupHistory ?? this.snapshot)?.wasPartialHistory === true ? 1 : 0; }

  /**
   * WebUI 的 flow 行只在助手响应节点上打 data-chat-group-part="response"（ChatView.module.css:89-98），
   * 该节点的自身间距取 12、其后继同样 12。原生按"承载助手正文/附件（含挂着操作尾巴的行）"来判定。
   */
  private isTranscriptResponseRow(cell: DesktopTranscriptListItem): boolean {
    const cached = cell.response;
    if (cached !== undefined) { return cached; }
    const response = desktopTranscriptItemIsResponse(cell.row.item);
    cell.response = response;
    return response;
  }

  /**
   * WebUI 的 turn-tail 是独立 kind：只吃 12 上距、不吃 12 下距（ChatView.module.css:82-98）。
   * 原生把 tail 归进 response，所以 tail 行的下距要单独退回 flow 的默认 4。
   */
  private isTranscriptTailRow(cell: DesktopTranscriptListItem): boolean {
    return cell.row.item?.replyTail !== undefined;
  }

  /** 进程头行上距 16：flow space 4 + 12（ChatView.module.css:140-143 自身 16）。 */
  private transcriptRowTopMargin(cell: DesktopTranscriptListItem): number {
    if (cell.row.process !== undefined) { return 12; }
    return this.isTranscriptResponseRow(cell) ? 8 : 0;
  }

  /** 进程头行下距 16 由「自身 4 + 紧随响应行的 8」凑成（ChatView.module.css:140-143 后继 16）。 */
  private transcriptRowBottomMargin(cell: DesktopTranscriptListItem): number {
    if (cell.row.process !== undefined) { return 4; }
    if (this.isTranscriptTailRow(cell)) { return 0; }
    return this.isTranscriptResponseRow(cell) ? 8 : 0;
  }

  private onTranscriptRestoreRatioChanged(): void {
    if (this.transcriptRestoreRatio < 0) { return; }
    setTimeout((): void => { this.restoreTranscriptRatio(8); }, 60);
  }

  /**
   * 按比例落到相近位置：两端消息粒度不同（WebUI 按 DOM 行、原生按 transcript 块），
   * 只能把比例换算成条目序号再滚过去；列表还没建好时有限次重试。
   */
  private restoreTranscriptRatio(attempts: number): void {
    const total = this.messageCount;
    if (total >= 2) {
      const index = Math.round(Math.min(1, Math.max(0, this.transcriptRestoreRatio)) * (total - 1)) +
        this.historyRowOffset();
      this.scroller.scrollToIndex(index, false, ScrollAlign.START);
      this.onTranscriptRestored();
      return;
    }
    if (attempts > 0) {
      setTimeout((): void => { this.restoreTranscriptRatio(attempts - 1); }, 120);
    }
  }

  private preferredTrajectory(session: string): boolean {
    const context = this.getUIContext().getHostContext();
    if (session && context !== undefined) {
      try {
        return desktopPreferences(context, 'dsh_desktop_conversation_view').getSync(session, false) === true;
      } catch (_) {}
    }
    return this.trajectorySessions.has(session);
  }

  private rememberTrajectory(session: string, selected: boolean): void {
    if (!session) { return; }
    if (selected) { this.trajectorySessions.add(session); }
    else { this.trajectorySessions.delete(session); }
    const context = this.getUIContext().getHostContext();
    if (context !== undefined) {
      try {
        const view = desktopPreferences(context, 'dsh_desktop_conversation_view');
        if (view.getSync(session, false) !== selected) { view.putSync(session, selected); view.flush().catch((): void => {}); }
      } catch (_) {}
    }
  }

  private codingToolsChanged(): void {
    if (!this.developerTools) { this.viewMenuOpen = false; }
    this.showTrajectory = this.developerTools && this.preferredTrajectory(this.sessionId);
    if (this.showTrajectory) { this.cancelConversationWidth(); this.closeSessionPanelOverlay(false); }
    else { this.inspectTrajectoryCall = ''; }
    this.updateConversationWidth();
    this.refreshTranscript(true);
    this.messageCount = this.transcriptRowCount();
    this.refreshTurnOutline();
    this.updateHistoryPaging();
  }

  private refreshTranscript(force: boolean): void {
    const snapshot = this.startupHistory ?? this.snapshot;
    const pending = snapshot?.submissionEchoes.some((echo: DesktopSubmissionEcho): boolean =>
      echo.placement === 'transcript') ?? false;
    if (!force && this.transcriptSource === snapshot?.transcript && this.transcriptTurns === snapshot?.transcriptTurns &&
        this.transcriptPolicy === snapshot?.transcriptPolicy && this.pendingTranscriptInput === pending) { return; }
    this.transcriptSource = snapshot?.transcript;
    this.transcriptTurns = snapshot?.transcriptTurns;
    this.transcriptPolicy = snapshot?.transcriptPolicy;
    this.pendingTranscriptInput = pending;
    // LazyForEach 保留同键的旧行。预览和正式消息可能共用事件 ID，交接时只替换一次预览行。
    const previewPrefix: string = snapshot?.coldPaint === true ? 'seed:' : '';
    // 强制重投影（或数组按引用重建）时若逐项输入等价，直接复用上次投影结果，不重扫 / 不重拼键。
    let reusableProjection = false;
    const cachedProjection = this.transcriptProjection;
    if (!force && cachedProjection !== undefined && snapshot !== undefined) {
      const itemsNow = snapshot.transcript;
      const turnsNow = snapshot.transcriptTurns;
      const policyNow = snapshot.transcriptPolicy;
      const previousItems = cachedProjection.transcript;
      const previousTurns = cachedProjection.turns;
      reusableProjection = previousItems !== undefined && previousTurns !== undefined && policyNow !== undefined &&
        this.sessionId === cachedProjection.sessionId && previewPrefix === cachedProjection.previewPrefix &&
        this.developerTools === cachedProjection.developerTools && pending === cachedProjection.pending &&
        (this.historyRowOffset() > 0) === cachedProjection.historyRowVisible &&
        this.transcriptListSession === cachedProjection.sessionId &&
        this.expandedReasoning === cachedProjection.expandedReasoning &&
        policyNow.displayMode === cachedProjection.displayMode &&
        policyNow.collapseTiming === cachedProjection.collapseTiming &&
        policyNow.foldedReplies === cachedProjection.foldedReplies &&
        policyNow.stepGrouping === cachedProjection.stepGrouping &&
        policyNow.liveProcessDetail === cachedProjection.liveProcessDetail &&
        policyNow.settledReasoningPreview === cachedProjection.settledReasoningPreview &&
        policyNow.foldCompletedTurns === cachedProjection.foldCompletedTurns &&
        previousItems.length === itemsNow.length && previousTurns.length === turnsNow.length;
      if (reusableProjection && previousItems !== undefined && previousTurns !== undefined) {
        for (let index = 0; index < itemsNow.length; index++) {
          if (previousItems[index] !== itemsNow[index]) { reusableProjection = false; break; }
        }
        if (reusableProjection) {
          for (let index = 0; index < turnsNow.length; index++) {
            if (previousTurns[index] !== turnsNow[index]) { reusableProjection = false; break; }
          }
        }
      }
    }
    if (reusableProjection) {
      this.refreshMessageReveal();
      return;
    }
    const projectedState = snapshot === undefined ? undefined :
      desktopTranscriptRowsIncremental(this.transcriptRowsState, snapshot.transcript, snapshot.transcriptTurns,
        snapshot.transcriptPolicy, this.transcriptOverrides, pending);
    this.transcriptRowsState = projectedState;
    const projected = projectedState === undefined ? [] : projectedState.rows;
    /*
     * 【2026-12-13】非开发者工具档不再过滤"只有改动、没有交付文件"的 artifacts 行。
     * 原版 WebUI 在同机 A/B 里（开发者工具**关**）照样显示
     * 「查看 …的改动 / 已编辑 … +1 −0」，所以这行本身就是通用界面，不是开发者专属；
     * 之前这里只放行 `files.length > 0`，纯改动轮会在原生被整行滤掉。
     */
    // 投影已标记不存在「无交付文件且无改动序号」的 artifacts 行时直接复用 rows 引用，避免每次整表 filter 拷贝。
    const rows = this.developerTools || projectedState?.hasFilterableArtifacts !== true ? projected :
      projected.filter((row: DesktopTranscriptRow): boolean =>
        row.item?.artifacts === undefined || row.item.artifacts.files.length > 0 ||
        row.item.artifacts.changeSequence >= 0);
    const visible: DesktopTranscriptItem[] = [];
    const rowIndices: number[] = [];
    const itemIndices: number[] = [];
    const statuses: Map<string, DesktopTranscriptItem> = new Map();
    const retainedReasoning = new Map<string, number[]>();
    const reasoningFlags = new Map<string, number>();
    let reasoningFlagsChanged = false;
    const cells: DesktopTranscriptListItem[] = [];
    const nextLiveCells: Map<string, DesktopTranscriptListItem> = new Map<string, DesktopTranscriptListItem>();
    const nextLiveRows: Map<string, DesktopTranscriptRow> = new Map<string, DesktopTranscriptRow>();
    let stableRowUpdated = false;
    const disclosures = new Map<number, DesktopTranscriptDisclosure>();
    // 仅登记当前已在 nodeSeatRects 的命令 id（剥离 `7:command` 前缀），随后复用下方既有 rows 遍历删除存活项；不额外扫 cells。
    const pendingCommandSeats: Set<string> = new Set<string>();
    if (this.nodeSeatRects.size > 0 && this.nodeSeatSession.length > 0 &&
      this.nodeSeatSession === this.sessionId) {
      this.nodeSeatRects.forEach((_rect: DesktopNodeLaneRect, key: string): void => {
        if (key.startsWith('7:command')) { pendingCommandSeats.add(key.substring(9)); }
      });
    }
    rows.forEach((row: DesktopTranscriptRow, index: number): void => {
      nextLiveRows.set(row.key, row);
      if (pendingCommandSeats.size > 0) {
        const seatedCommand: DesktopCommandRecord | undefined = row.item?.command;
        if (seatedCommand !== undefined && seatedCommand.id.length > 0) {
          pendingCommandSeats.delete(seatedCommand.id);
        }
      }
      // 逐行键/cell 缓存：结构不变的稳定前缀行由投影复用同一 row 对象，同会话同前缀直接复用 cell，
      // 不重复拼接键字符串，也让 LazyForEach 的 key/row 引用在全量重投影后保持稳定。
      const cachedCell = this.transcriptCellCache?.get(row);
      if (cachedCell !== undefined && cachedCell.sessionId === this.sessionId &&
        cachedCell.prefix === previewPrefix && cachedCell.row === row) {
        cells.push(cachedCell.cell);
        nextLiveCells.set(cachedCell.cell.key, cachedCell.cell);
      } else {
        const cellKey: string = previewPrefix + this.transcriptRowKey(row);
        const previousCell = this.transcriptLiveCells?.get(cellKey);
        let cell: DesktopTranscriptListItem;
        if (previousCell !== undefined && previousCell.key === cellKey) {
          // R27-3：键只编码结构身份；同一行的进度/展开/状态变化换 row 对象但不换键，
          // 复用同一个 cell 对象并原地换 row（清 response 分类缓存），随后递增
          // transcriptRowRevision 让依赖行数据的 props/文案按状态刷新，LazyForEach 不销毁节点。
          cell = previousCell;
          if (cell.row !== row) {
            cell.row = row;
            cell.response = undefined;
            stableRowUpdated = true;
          }
        } else {
          cell = { key: cellKey, row: row };
        }
        this.transcriptCellCache?.set(row, { sessionId: this.sessionId, prefix: previewPrefix, row: row, cell: cell });
        cells.push(cell);
        nextLiveCells.set(cellKey, cell);
      }
      const process = row.process;
      if (process !== undefined && !disclosures.has(process.turn)) { disclosures.set(process.turn, process); }
      if (row.item !== undefined) {
        const item = row.item;
        visible.push(item);
        rowIndices.push(index);
        const openReasoning = this.expandedReasoning.get(item.id);
        if (row.showReasoning && openReasoning !== undefined) { retainedReasoning.set(item.id, openReasoning); }
        if (item.assistantBlocks !== undefined && desktopTranscriptItemHasReasoningBlocks(item)) {
          const flags = (row.showReasoning ? 1 : 0) | (row.previewReasoning ? 2 : 0);
          reasoningFlags.set(item.id, flags);
          reasoningFlagsChanged = reasoningFlagsChanged || this.assistantReasoningFlags.get(item.id) !== flags;
        }
        if (item.notice !== undefined || item.compaction !== undefined || item.contextMessage !== undefined ||
          item.questionReply !== undefined) {
          statuses.set(item.id, item);
        }
      }
      itemIndices.push(Math.max(0, visible.length - 1));
    });
    this.visibleTranscript = visible;
    this.transcriptRowIndices = rowIndices;
    this.visibleItemIndices = itemIndices;
    this.transcriptStatusRows = statuses;
    this.transcriptRows = rows;
    this.transcriptDisclosures = disclosures;
    if (retainedReasoning.size !== this.expandedReasoning.size) { this.expandedReasoning = retainedReasoning; }
    if (reasoningFlagsChanged || reasoningFlags.size !== this.assistantReasoningFlags.size) {
      this.assistantReasoningFlags = reasoningFlags;
    }
    const resetList = this.transcriptListSession !== this.sessionId;
    this.transcriptListSession = this.sessionId;
    this.transcriptLiveCells = nextLiveCells;
    this.transcriptLiveRows = nextLiveRows;
    this.transcriptList.replace(cells, resetList);
    this.reconcileCommandNodeRects(pendingCommandSeats);
    if (stableRowUpdated) { this.transcriptRowRevision = (this.transcriptRowRevision || 0) + 1; }
    this.transcriptEmpty = cells.length === 0;
    this.historyRowVisible = this.historyRowOffset() > 0;
    const storedPolicy = snapshot?.transcriptPolicy;
    this.transcriptProjection = {
      transcript: snapshot?.transcript, turns: snapshot?.transcriptTurns,
      displayMode: storedPolicy?.displayMode ?? '', collapseTiming: storedPolicy?.collapseTiming ?? '',
      foldedReplies: storedPolicy?.foldedReplies ?? '', stepGrouping: storedPolicy?.stepGrouping ?? '',
      liveProcessDetail: storedPolicy?.liveProcessDetail === true,
      settledReasoningPreview: storedPolicy?.settledReasoningPreview === true,
      foldCompletedTurns: storedPolicy?.foldCompletedTurns === true,
      pending: pending, previewPrefix: previewPrefix, developerTools: this.developerTools,
      historyRowVisible: this.historyRowVisible, sessionId: this.sessionId,
      transcriptListSession: this.transcriptListSession, expandedReasoning: this.expandedReasoning
    };
    this.refreshMessageReveal();
  }

  /**
   * A live or preparing turn is the last flow row, so no settled tail ends the
   * chat yet. Reads the snapshot rather than the mirrored state fields because
   * the reveal is refreshed before those mirrors are assigned in this pass.
   */
  private liveTailActive(): boolean {
    const snapshot = this.snapshot;
    if (snapshot === undefined) { return false; }
    if (this.currentPartial().length > 0 || (this.currentLiveAttempt()?.blocks?.length ?? 0) > 0) { return true; }
    return snapshot.running || snapshot.runningHolding || this.currentPreparingTool().length > 0;
  }

  /**
   * Resolves the two default-visible action bars once per projection (the WebUI
   * `hover` / `always` reveal kinds) so List cells only read their own props.
   */
  private refreshMessageReveal(): void {
    const snapshot = this.snapshot;
    const turns = snapshot?.transcriptTurns;
    const latestTurn = turns === undefined ? undefined : turns[turns.length - 1];
    const live = this.liveTailActive();
    if (this.revealedRows === this.transcriptRows && this.revealedEchoes === snapshot?.submissionEchoes &&
      this.revealedSteering === snapshot?.inboxSteering && this.revealedTurn === latestTurn && this.revealedLive === live) {
      return;
    }
    this.revealedRows = this.transcriptRows;
    this.revealedEchoes = snapshot?.submissionEchoes;
    this.revealedSteering = snapshot?.inboxSteering;
    this.revealedTurn = latestTurn;
    this.revealedLive = live;
    const reveal = desktopMessageReveal(this.transcriptRows, this.submissionRows('transcript'),
      this.submissionRows('steering'), live, latestTurn);
    if (reveal.latestInputId === this.messageReveal.latestInputId &&
      reveal.latestReplyId === this.messageReveal.latestReplyId) { return; }
    this.messageReveal = reveal;
  }

  private transcriptDisclosure(turn: number): DesktopTranscriptDisclosure | undefined {
    // R27-3：读取 @State transcriptRowRevision，让稳定键披露行在行内容刷新后同步状态/时长/开放判定。
    if (this.transcriptRowRevision < 0) { return undefined; }
    return this.transcriptDisclosures.get(turn);
  }

  private toggleTranscriptDisclosure(turn: number): void {
    const disclosure = this.transcriptDisclosure(turn);
    if (disclosure?.canToggle !== true) { return; }
    // WebUI 折叠 Turn 时给非 motion 行 160ms 的 margin-top 过渡，曲线 cubic-bezier(0.4, 0, 0.2, 1)
    // （dsh-client-ui-chat/src/client/chat/ChatView.module.css 的 .column[data-chat-motion] 规则）。
    // 这里用同一时长与曲线包住折叠状态变更，让下方的行平滑让位而不是瞬移。
    const apply = (): void => {
      this.transcriptOverrides.set(turn, !disclosure.open);
      this.refreshTranscript(true);
    };
    try {
      this.getUIContext().animateTo({ duration: motionDuration(160, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, apply);
    } catch (_) {
      apply();
    }
    this.messageCount = this.transcriptRowCount();
    this.refreshTurnOutline();
  }

  private retainLiveReasoning(sequence: number, indices: number[]): void {
    const row = this.transcriptRows.find((entry: DesktopTranscriptRow): boolean => entry.showReasoning &&
      entry.item?.sequence === sequence && entry.item.message?.speaker === Speaker.ASSISTANT);
    const item = row?.item;
    if (item === undefined) { return; }
    const surviving = item.assistantBlocks === undefined ?
      ((item.message?.reasoning ?? '') ? [-1] : []) : item.assistantBlocks.filter((block: DesktopSettledAssistantBlock): boolean =>
      block.kind === 'reasoning' && block.text.trim().length > 0 && indices.includes(block.index))
      .map((block: DesktopSettledAssistantBlock): number => block.index);
    if (surviving.length > 0) { this.setReasoningExpanded(item.id, surviving); }
  }

  private setReasoningExpanded(id: string, indices: number[]): void {
    const state = new Map<string, number[]>(this.expandedReasoning);
    if (indices.length > 0) { state.set(id, indices); }
    else { state.delete(id); }
    this.expandedReasoning = state;
  }

  private toggleReasoning(id: string, index: number): void {
    const open = this.expandedReasoning.get(id) ?? [];
    this.setReasoningExpanded(id, open.includes(index) ? open.filter((value: number): boolean => value !== index) :
      [...open, index]);
  }

  /** 取首个可见行之前（含本行）的最后一个锚点，首锚之前沿用第一项。 */
  private visibleOutlineTurn(): number {
    const anchors = this.outlineAnchors;
    if (anchors.length === 0) { return -1; }
    let lo = 0;
    let hi = anchors.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (anchors[mid].anchorIndex <= this.outlineFirstVisible) { lo = mid + 1; }
      else { hi = mid; }
    }
    return anchors[Math.max(0, lo - 1)].turn;
  }

  private refreshTurnOutline(): void {
    const snapshot = this.snapshot;
    if (!this.outlineWide || snapshot === undefined || this.showTrajectory) { return; }
    if (this.outlineTranscript !== this.visibleTranscript || this.outlineProjection !== snapshot.turnOutline) {
      this.outlineTranscript = this.visibleTranscript;
      this.outlineProjection = snapshot.turnOutline;
      const items = desktopTurnOutlineItems(this.visibleTranscript, snapshot.turnOutline);
      // 大纲按轮次排序，锚点可能乱序或尚未加载。仅在投影变化时为已加载项建索引。
      this.outlineAnchors = items.filter((item: DesktopTurnOutlineItem): boolean => item.anchorIndex >= 0)
        .sort((a: DesktopTurnOutlineItem, b: DesktopTurnOutlineItem): number =>
          a.anchorIndex - b.anchorIndex || a.turn - b.turn);
      this.outlineItems = items;
    }
    this.outlineActiveTurn = this.visibleOutlineTurn();
  }

  private async navigateTurn(item: DesktopTurnOutlineItem): Promise<void> {
    const snapshot = this.snapshot;
    if (snapshot === undefined || this.outlineBusyTurn >= 0 || this.showTrajectory) { return; }
    const generation = ++this.outlineJumpGeneration;
    const requested = (): boolean => this.outlineJumpGeneration === generation &&
      this.sessionId === snapshot.sessionId && !this.showTrajectory && this.outlineWide;
    this.following = false;
    if (this.scrollTimer >= 0) {
      clearTimeout(this.scrollTimer);
      this.scrollTimer = -1;
    }
    this.tailFollowPending = false;
    this.outlineBusyTurn = item.turn;
    try {
      const loaded = item.anchorIndex >= 0 || await snapshot.loadTurnHistory(item.seq, requested);
      if (!requested()) { return; }
      if (loaded) {
        await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 0); });
        if (!requested()) { return; }
        this.refreshTurnOutline();
        const transcriptAnchor = this.outlineItems.find((row: DesktopTurnOutlineItem): boolean =>
          row.turn === item.turn)?.anchorIndex ?? -1;
        const anchor = this.transcriptRowIndices[transcriptAnchor] ?? -1;
        if (anchor >= 0) {
          await this.scrollToTurnAnchor(anchor + this.historyRowOffset(), requested);
          if (!requested()) { return; }
          this.outlineActiveTurn = item.turn;
          return;
        }
      }
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_turn_outline_failed') });
    } finally {
      if (this.outlineJumpGeneration === generation) { this.outlineBusyTurn = -1; }
    }
  }

  private async scrollToTurnAnchor(index: number, requested: () => boolean): Promise<void> {
    this.scroller.scrollToIndex(index, false, ScrollAlign.START);
    await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 20); });
    if (!requested()) { return; }
    let position = this.scroller.getItemRect(index);
    for (let frame = 0; frame < 3 && position.height <= 0; frame++) {
      await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 16); });
      if (!requested()) { return; }
      position = this.scroller.getItemRect(index);
    }
    const gap = position.y - 12;
    if (position.height <= 0 || gap <= 6) { return; }
    // Extend the end only when the list clipped start alignment for a short trailing turn.
    this.outlineEndOffset = Math.ceil(Math.max(0, Math.min(
      this.outlineHeight - this.composerTranscriptOverlap() - 24, this.outlineEndOffset + gap)));
    await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 20); });
    if (requested()) { this.scroller.scrollToIndex(index, false, ScrollAlign.START); }
  }

  private actionCardForTurn(turn: number): DesktopActionCard[] {
    const card = this.snapshot?.actionCards.get(turn);
    return card === undefined ? [] : [card];
  }

  private updateWorkflowViews(): void {
    const transcript = this.snapshot?.transcript;
    if (transcript === this.workflowTranscript) { return; }
    this.workflowTranscript = transcript;
    const next: Map<string, DesktopWorkflowView> = new Map();
    let changed = false;
    for (const item of transcript ?? []) {
      if (item.workflow === undefined) { continue; }
      next.set(item.id, item.workflow.view);
      changed = changed || this.workflowViews.get(item.id) !== item.workflow.view;
    }
    if (changed || next.size !== this.workflowViews.size) { this.workflowViews = next; }
  }

  private closePalette(): void {
    this.cancelSlashRefresh();
    this.palette = '';
    this.launcherChoiceSource = false;
    this.commandLauncherDraft = undefined;
    this.inputTriggerRows = [];
    this.inputTriggerPick = '';
    this.commandContributionRows = [];
    this.inputTriggerCapture = undefined;
    this.inputTriggerCaptureSession = '';
    this.inputTriggerCaptureSessionDirectory = '';
    this.inputTriggerCaptureWorkspaceDirectory = '';
    this.inputTriggerCaptureLaunchUrl = '';
    this.inputTriggerCaptureCaret = -1;
    this.inputTriggerCaptureToken = undefined;
    this.slashToken = undefined;
    this.closeReferences();
    this.riskPreset = '';
    this.agreed = false;
    this.palettePermissionOwner = '';
    this.palettePermissionVersion = -1;
    this.footerPermissionOwner = '';
    this.footerPermissionVersion = -1;
    this.paletteAnchorPending = false;
    this.paletteAnchorLoading = false;
    this.paletteAnchorCatalog = undefined;
    this.paletteAnchorSession = '';
    this.paletteNotice = '';
    this.paletteNoticeKey = '';
  }

  /** 菜单收起（选择 / Esc / 外部关闭 / 会话切换）时复位键盘模态，下次打开按实际输入方式重新判定。 */
  private permissionMenuOpenChanged(): void {
    if (!this.permissionMenuOpen) {
      this.permissionMenuKeyboard = false;
      this.permissionMenuKeyActivate = false;
    }
  }

  private closePermissionChoices(): void {
    this.permissionMenuOpen = false;
    this.permissionMenuKeyboard = false;
    this.permissionMenuKeyActivate = false;
    if (this.palette === 'permission') {
      if (this.slashToken !== undefined) { this.dismissedDraft = this.draft.text; }
      this.closePalette();
    }
  }

  private onPermissionBusyChanged(): void {
    this.inputOverlayNativeRevision++;
    this.publishInputOverlayState();
    if (this.busy) { this.closePermissionChoices(); }
  }

  private composerWorkspaceChanged(): void {
    if (this.palette === 'reference') { this.closePalette(); }
  }

  private requiresPermissionConsent(preset: string): boolean {
    return preset === 'danger-full-access' || preset === 'auto';
  }

  private canChoosePermission(owner: string, version: number, preset: string): boolean {
    return !this.busy && owner.length > 0 && owner === this.snapshot?.sessionId && owner === this.sessionId &&
      version === this.snapshot?.permissionCatalogVersion && preset !== this.snapshot?.permission &&
      this.snapshot?.permissions.some((row: DesktopPermissionOption): boolean => row.value === preset) === true;
  }

  /**
   * 访问模式的显示名。Host 的权限目录只带 value；随包 WebUI 用 permission-presets 的官方译名渲染
   * （`preset.readOnly` / `preset.workspaceWrite` / `preset.fullAccess`），原生此前直接把 value 当标题，
   * 于是输入卡下方和菜单里出现 `danger-full-access`、`workspace-write` 这种原始 id。
   * 未知 value 仍用 Host 给的标题，标题等于 value 时视为没有标题。
   */
  private permissionLabel(value: string | undefined, hostTitle: string | undefined): string {
    const raw: string = value ?? '';
    const title: string = hostTitle ?? '';
    const known: string = desktopPermissionLabel(this.conversationCopy, raw);
    if (known !== '') { return known; }
    if (raw === 'auto') {
      let autoLabel: string = '';
      try {
        autoLabel = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
          $r('app.string.desktop_permission_auto_label').id) ?? '';
      } catch (e) {
        autoLabel = '';
      }
      if (autoLabel.length > 0) { return autoLabel; }
    }
    if (title.length > 0 && title !== raw) { return desktopPermissionPresetName(title); }
    return desktopPermissionPresetName(raw);
  }

  private permissionDescription(value: string, hostDescription: string): string {
    if (value !== 'auto') { return hostDescription; }
    let localized: string = '';
    try {
      localized = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
        $r('app.string.desktop_permission_auto_description').id) ?? '';
    } catch (e) {
      localized = '';
    }
    return localized.length > 0 ? localized : hostDescription;
  }

  /** 本地化后缀：这一档在本机等于「命令与终端都跑不起来」（见 DesktopSandboxCapacity）。 */
  private permissionUnavailableSuffix(): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_sandbox_menu_workspace_unavailable').id) ?? '';
  }

  /** 输入卡上的权限药丸文案；当前档不可用时同样带上原因。 */
  private permissionPillLabel(): string {
    const current = this.snapshot?.permission;
    const title = this.snapshot?.permissions.find((row: DesktopPermissionOption): boolean =>
      row.value === current)?.title;
    const label = this.permissionLabel(current ?? '', title) ||
      (current === undefined ? this.conversationCopy.accessMode :
        this.permissionLabel(current, undefined) || this.conversationCopy.accessMode);
    return desktopWorkspaceWriteUnavailable(current ?? '') ? label + this.permissionUnavailableSuffix() : label;
  }

  /** 权限药丸的无障碍补充说明：当前档的平台说明（WebUI 触发器 title=optionDescription）。 */
  private permissionPillDescription(): string {
    const snapshot = this.snapshot;
    const current = snapshot?.permission;
    if (snapshot === undefined || current === undefined) { return ''; }
    const detail = snapshot.permissions.find((row: DesktopPermissionOption): boolean => row.value === current)?.detail ?? '';
    return this.permissionDescription(current, detail);
  }

  private permissionMenuOptions(): MenuOptions {
    const options = desktopMenuOptions(this.menuOptions?.placement ?? Placement.TopLeft, DESKTOP_RADIUS_LG);
    options.onDisappear = (): void => { this.permissionMenuOpen = false; };
    return options;
  }

  private chooseFooterPermission(owner: string, version: number, preset: string): void {
    this.permissionMenuOpen = false;
    if (!this.canChoosePermission(owner, version, preset)) { return; }
    if (!this.requiresPermissionConsent(preset)) { this.onPermission(preset); return; }
    this.closePalette();
    this.footerPermissionOwner = owner;
    this.footerPermissionVersion = version;
    this.riskPreset = preset;
    this.palette = 'permission';
  }

  private dismissPermissionConsent(): void {
    this.composerEnterPresses.clear();
    if (this.footerPermissionOwner.length > 0) { this.closePalette(); this.focusComposer(); return; }
    this.riskPreset = '';
    this.agreed = false;
  }

  private cancelReferenceLookup(): void {
    this.referenceVersion++;
    if (this.referenceTimer !== -1) {
      clearTimeout(this.referenceTimer);
      this.referenceTimer = -1;
    }
  }

  private closeReferences(): void {
    if (this.referenceToken === undefined) { return; }
    this.cancelReferenceLookup();
    this.referenceToken = undefined;
    this.referenceRows = [];
    this.referenceTrail = [];
    this.referenceLoading = false;
    this.referenceError = '';
  }

  private showReferences(text: string, token: DesktopReferenceToken): void {
    const previous = this.referenceToken;
    const changed = this.palette !== 'reference' || previous?.query !== token.query || previous?.quoted !== token.quoted;
    if (previous?.start !== token.start) { this.referenceTrail = []; }
    this.referenceToken = token;
    this.slashToken = undefined;
    this.paletteDraft = text;
    this.palette = 'reference';
    this.inputTriggerRevision++;
    this.inputTriggerRows = [];
    this.inputTriggerPick = '';
    this.inputTriggerCapture = this.composerDraft;
    this.inputTriggerCaptureSession = this.sessionId;
    this.inputTriggerCaptureSessionDirectory = this.sessionDirectory;
    this.inputTriggerCaptureWorkspaceDirectory = this.workspaceDirectory;
    this.inputTriggerCaptureLaunchUrl = this.pluginLaunchUrl;
    this.inputTriggerCaptureCaret = this.composerCaret();
    this.inputTriggerCaptureToken = token;
    if (changed) {
      this.queryReferences(token);
    }
  }

  private inputTriggerRowsChanged(session: string, revision: number, rows: DesktopNativePluginMenuItem[]): void {
    if (this.palette !== 'reference' || session !== this.sessionId || session !== this.inputTriggerCaptureSession ||
      this.sessionDirectory !== this.inputTriggerCaptureSessionDirectory ||
      this.workspaceDirectory !== this.inputTriggerCaptureWorkspaceDirectory ||
      this.pluginLaunchUrl !== this.inputTriggerCaptureLaunchUrl ||
      revision !== this.inputTriggerRevision || !sameDesktopDraft(this.inputTriggerCapture ?? EMPTY_DESKTOP_DRAFT,
        this.composerDraft) || this.inputTriggerCaptureCaret !== this.composerCaret()) { return; }
    if (rows.length === this.inputTriggerRows.length && rows.every((row: DesktopNativePluginMenuItem, index: number): boolean => {
      const current: DesktopNativePluginMenuItem = this.inputTriggerRows[index];
      return current.id === row.id && current.label === row.label && current.detail === row.detail &&
        current.disabled === row.disabled;
    })) { return; }
    this.inputTriggerRows = rows;
  }

  private inputTriggerInsert(session: string, revision: number, start: number, end: number, text: string): void {
    const captured = this.inputTriggerCapture;
    const token = this.inputTriggerCaptureToken;
    if (captured === undefined || token === undefined || this.palette !== 'reference' ||
      session !== this.sessionId || session !== this.inputTriggerCaptureSession || revision !== this.inputTriggerRevision ||
      this.sessionDirectory !== this.inputTriggerCaptureSessionDirectory ||
      this.workspaceDirectory !== this.inputTriggerCaptureWorkspaceDirectory ||
      this.pluginLaunchUrl !== this.inputTriggerCaptureLaunchUrl ||
      start !== token.start || end !== token.end || this.inputTriggerCaptureCaret !== this.composerCaret() ||
      !sameDesktopDraft(captured, this.composerDraft) || !sameDesktopDraft(captured, this.draft) || this.busy) { return; }
    this.inputTriggerPick = '';
    this.inputTriggerCapture = undefined;
    this.inputTriggerRows = [];
    this.closePalette();
    this.replaceComposerRange(captured.text, start, end, text, true, false);
  }

  private queryReferences(token: DesktopReferenceToken): void {
    const host = this.host;
    const session = this.sessionId;
    if (host === undefined || !session) { return; }
    this.cancelReferenceLookup();
    const version = this.referenceVersion;
    this.highlight = 0;
    this.referenceRows = [];
    this.referenceError = '';
    this.referenceLoading = true;
    this.referenceTimer = setTimeout(async (): Promise<void> => {
      this.referenceTimer = -1;
      const result = await desktopReferenceChoices(host, session, token);
      if (version === this.referenceVersion && session === this.sessionId && this.palette === 'reference') {
        this.referenceRows = result.rows;
        this.referenceError = result.error;
        this.referenceLoading = false;
      }
    }, 100);
  }

  private referenceInDraft(): DesktopReferenceToken | undefined {
    const previous = this.referenceToken;
    if (previous === undefined || this.paletteDraft === this.draft.text) { return previous; }
    const current = activeDesktopReference(desktopDraftTriggerText(this.composerDraft), this.composerCaret());
    return current?.start === previous.start ? current : undefined;
  }

  private pickReference(id: string, drill: boolean = false): void {
    const row = this.referenceRows.find((item: DesktopReferenceChoice): boolean => item.id === id);
    const token = this.referenceInDraft();
    if (row === undefined || token === undefined || this.busy) { return; }
    if (drill && row.kind === 'directory') {
      this.drillReference(desktopReferenceText(row.path + '/', token.quoted, false));
      return;
    }
    const mention = desktopSettledReference(row, this.sessionDirectory, token.quoted);
    if (!mention) { return; }
    const original = this.draft.text;
    const spacer = /^\s/u.test(original.slice(token.end)) ? '' : ' ';
    this.closePalette();
    const reference: DesktopDraftReference = { start: token.start, end: token.start + mention.length,
      kind: row.kind, label: row.label };
    this.replaceComposerRange(original, token.start, token.end, mention + spacer, true, false, reference);
  }

  private drillReference(replacement: string): void {
    const token = this.referenceInDraft();
    const original = this.draft.text;
    if (!replacement || token === undefined || this.busy) { return; }
    const next = original.slice(0, token.start) + replacement + original.slice(token.end);
    const nextToken = activeDesktopReference(next, token.start + replacement.length);
    if (nextToken === undefined) { return; }
    this.showReferences(next, nextToken);
    this.referenceTrail = desktopReferenceCrumbs(nextToken);
    this.replaceComposerRange(original, token.start, token.end, replacement, true, true);
  }

  private cancelSlashRefresh(): void {
    if (this.slashFrame !== -1) { clearTimeout(this.slashFrame); this.slashFrame = -1; }
  }

  private refreshSlash(): void {
    if (this.palette === 'model' || this.palette === 'permission') { return; }
    if (this.slashFrame !== -1) { return; }
    this.slashFrame = setTimeout((): void => {
      this.slashFrame = -1;
      if (!this.composerReady || this.composerSession !== this.sessionId) { return; }
      const selection = this.composer.controller.getSelection();
      if (selection?.start === selection?.end) {
        this.detectTrigger(this.composerDraft.text, this.composerCaret());
      }
    }, 16);
  }

  private detectTrigger(text: string, caret: number): void {
    if (this.palette === 'model' || this.palette === 'permission') { return; }
    if (this.commandLauncherDraft !== undefined) {
      const token = this.slashToken;
      if (this.palette === 'commands' && token !== undefined && text === this.paletteDraft &&
        sameDesktopDraft(this.commandLauncherDraft, this.composerDraft) && caret >= token.start && caret <= token.end) { return; }
      this.commandLauncherDraft = undefined;
    }
    if (text === this.dismissedDraft || this.busy || this.snapshot?.loading !== false) {
      this.closePalette();
      return;
    }
    const triggerText = desktopDraftTriggerText(this.composerDraft);
    const reference = activeDesktopReference(triggerText, caret);
    if (reference !== undefined) {
      this.showReferences(text, reference);
      return;
    }
    this.closeReferences();
    const token = activeDesktopSlash(triggerText, caret);
    if (token === undefined) { this.closePalette(); return; }
    const refresh = this.palette !== 'commands' || this.query !== token.query || this.leading !== token.leading;
    this.slashToken = token;
    this.paletteDraft = text;
    this.query = token.query;
    this.leading = token.leading;
    if (refresh) { this.highlight = 0; }
    this.palette = 'commands';
    this.requestCommandSearch();
    this.requestCommandCatalog();
    this.requestSkillCatalog();
  }

  private requestCommandCatalog(): void {
    const snapshot = this.snapshot;
    if (snapshot !== undefined && !snapshot.commands && !snapshot.commandLoading && !snapshot.commandError) {
      this.onLoadCommands();
    }
  }

  private requestCommandSearch(): void {
    if (!this.query || this.commandSearchFactory !== undefined || this.commandSearchLoading) { return; }
    this.commandSearchLoading = true;
    loadDesktopPluginComponentSearch().then((factory: DesktopPluginComponentSearchFactory): void => {
      if (this.composerReady) { this.commandSearchFactory = factory; }
    }).catch((): void => {}).finally((): void => {
      if (this.composerReady) { this.commandSearchLoading = false; }
    });
  }

  private composerCommandsAvailable(): boolean {
    return this.acceptsAttachments() && this.snapshot?.sessionId === this.sessionId &&
      this.subagentCanSend() && this.composerControlsVisible();
  }

  private launcherPopupOpen(): boolean {
    return this.palette === 'commands' && this.commandLauncherDraft !== undefined;
  }

  private launcherChoiceOpen(): boolean {
    return this.launcherChoiceSource && (this.palette === 'model' || this.palette === 'permission');
  }

  /** 加号锚点当前承载的面板：主菜单或由它打开的 model/permission 二级。 */
  private launcherAnchored(): boolean {
    return this.launcherPopupOpen() || this.launcherChoiceOpen();
  }

  private composerPopupChanged(launcher: boolean, visible: boolean): void {
    if (visible || !this.palette) { return; }
    if (launcher) {
      if (!this.launcherAnchored()) { return; }
    } else if (this.launcherAnchored()) {
      return;
    }
    this.dismissedDraft = this.draft.text;
    this.closePalette();
  }

  private toggleComposerCommands(): void {
    if (!this.composerCommandsAvailable() || this.composerComposing()) { return; }
    if (this.palette === 'commands' && this.commandLauncherDraft !== undefined) {
      this.dismissedDraft = this.draft.text;
      this.closePalette();
      return;
    }
    const insertion = this.composerInsertion();
    if (insertion === undefined || !sameDesktopDraft(insertion.draft, this.draft)) { return; }
    this.closePalette();
    this.focusComposer();
    this.dismissedDraft = undefined;
    this.commandLauncherDraft = insertion.draft;
    this.paletteDraft = insertion.draft.text;
    this.query = '';
    this.leading = this.paletteDraft.slice(0, insertion.start).trim() === '';
    this.slashToken = { start: insertion.start, end: insertion.end, leading: this.leading, query: '' };
    this.highlight = 0;
    this.palette = 'commands';
    this.requestCommandCatalog();
  }

  private requestSkillCatalog(): void {
    const snapshot = this.snapshot;
    if (snapshot?.historyLoaded && snapshot.subagent === undefined && snapshot.skills === undefined &&
      !snapshot.skillsLoading && !snapshot.skillError) { this.onLoadSkills(); }
  }

  /**
   * 搜索用的临时展示副本：只把六个内置命令的 label/description 换成当前会话语言，
   * name/alias/kind/hint 仍是命令缓存原值，不回写缓存；其余命令原样返回。
   */
  private localizedCommandChoices(commands: DesktopCommand[]): DesktopCommand[] {
    return commands.map((item: DesktopCommand): DesktopCommand => {
      const face = desktopCommandFace(this.sessionLocale, item.kind);
      if (face === undefined || (face.label === item.label && face.description === item.description)) {
        return item;
      }
      const copy: DesktopCommand = { name: item.name, alias: item.alias, label: face.label,
        description: face.description, kind: item.kind, hint: item.hint, attachments: item.attachments,
        disabled: item.disabled, checked: item.checked, iconKey: item.iconKey, iconData: item.iconData,
        rowId: item.rowId, source: item.source };
      return copy;
    });
  }

  /**
   * R205 P1.1：既有命令菜单表面快照回传的第三方贡献行，按会话归属 / 宿主兼容守卫落表。
   * 上游命令名取快照 `commandId`（缺失时退回展示标题）；同名去重在 commandCandidates 内
   * 再按 Host 目录行保留一次。
   */
  private commandContributionChoices(): DesktopCommandContribution[] {
    const session = this.sessionId;
    const snapshot = this.snapshot;
    if (session.length === 0 || snapshot === undefined || snapshot.sessionId !== session ||
      !this.pluginCompatible) {
      return [];
    }
    const choices: DesktopCommandContribution[] = [];
    const seen: Set<string> = new Set();
    for (const row of this.commandContributionRows) {
      const name: string = row.commandId.length > 0 ? row.commandId : row.label;
      const key: string = name.toLowerCase();
      if (name.length === 0 || seen.has(key)) { continue; }
      seen.add(key);
      choices.push({
        rowId: row.id, source: row.parentId, name: name,
        label: row.label, description: row.detail, iconKey: row.iconKey, iconData: row.iconData,
        disabled: row.disabled, checked: row.checked
      });
    }
    return choices;
  }

  private paletteCommands(): DesktopCommand[] {
    const canPick = this.composerFilePickerAvailable();
    const commands = this.localizedCommandChoices(this.snapshot?.commands ?? []);
    return commandCandidates(commands, this.query, this.leading, this.commandSearchFactory,
      this.commandContributionChoices())
      .filter((row: DesktopCommand): boolean => row.kind !== 'file' || canPick);
  }

  private modelKey(option: ModelOption): string {
    return JSON.stringify([option.provider, option.modelId]);
  }

  /**
   * 六个内置 Host 命令的面板文案与随包 WebUI 同源（8 个语言）；解析仍用命令缓存里的
   * name/alias，搜索前由 localizedCommandChoices 按当前语言套一层临时展示副本；
   * file/model 与自定义命令保留原有资源键或 Host 文案。
   */
  private commandTitle(row: DesktopCommand): ResourceStr {
    const face = desktopCommandFace(this.sessionLocale, row.kind);
    if (face !== undefined) { return face.label; }
    switch (row.kind) {
      case 'file': return $r('app.string.desktop_command_file_title');
      case 'model': return $r('app.string.desktop_command_model_title');
      default: return row.label;
    }
  }

  private commandDetail(row: DesktopCommand): ResourceStr {
    const face = desktopCommandFace(this.sessionLocale, row.kind);
    if (face !== undefined) { return face.description; }
    switch (row.kind) {
      case 'file': return '';
      case 'model': return $r('app.string.desktop_command_model_detail');
      default: return row.description;
    }
  }

  /**
   * 内置行先按 row.kind 取内置字形，Host 同名 iconKey 不覆盖；其余已知字符串键优先；
   * 有效原图镜像由 commandIconData 走 DesktopPluginArtwork，贡献行无图/非法回退 pinwheel。
   */
  private commandIcon(row: DesktopCommand): Resource | undefined {
    if (row.kind === 'contribution') {
      if (row.iconKey !== undefined && row.iconKey.length > 0) {
        const keyed: Resource | undefined = desktopLauncherIconKey(row.iconKey);
        if (keyed !== undefined) { return keyed; }
      }
      if (this.commandIconData(row).length > 0) { return undefined; }
      return $r('app.media.dsh_plugin_pinwheel_outline');
    }
    const builtin: Resource | undefined = desktopLauncherIcon(row.kind);
    if (builtin !== undefined) { return builtin; }
    if (row.iconKey !== undefined && row.iconKey.length > 0) {
      const keyed: Resource | undefined = desktopLauncherIconKey(row.iconKey);
      if (keyed !== undefined) { return keyed; }
    }
    return undefined;
  }

  /** 原图镜像优先级：内置 kind / 已知字符串 iconKey 命中后不再叠 artwork；否则校验 SVG 协议。 */
  private commandIconData(row: DesktopCommand): string {
    if (row.kind === 'contribution') {
      if (row.iconKey !== undefined && row.iconKey.length > 0 &&
        desktopLauncherIconKey(row.iconKey) !== undefined) { return ''; }
      return desktopCommandIconData(row.iconData);
    }
    if (desktopLauncherIcon(row.kind) !== undefined) { return ''; }
    if (row.iconKey !== undefined && row.iconKey.length > 0 &&
      desktopLauncherIconKey(row.iconKey) !== undefined) { return ''; }
    return desktopCommandIconData(row.iconData);
  }

  /** 合法 Host 命令名的面板 token 一律用 canonical name；name 不合规时退回 alias 保留中文输入兼容。 */
  private commandToken(row: DesktopCommand): string {
    return new RegExp('^[a-z][a-z0-9_-]*$').test(row.name) ? `/${row.name}` : `/${row.alias}`;
  }

  /**
   * 写入输入框的可见 token：Goal / Plan 跟随当前会话语言显示本地化别名（带前导斜杠），
   * 例如 zh「/目标」「/计划」；英文等与 canonical name 同词的语言仍用规范小写 /goal、/plan。
   * 发送与提示解析由 DesktopCommands.findDesktopCommand 归一为 canonical wire 命令。
   */
  private commandEditorToken(row: DesktopCommand): string {
    if (row.kind === 'goal' || row.kind === 'plan') {
      const face = desktopCommandFace(this.sessionLocale, row.kind);
      if (face !== undefined) {
        const visible: string = face.label.trim();
        if (visible.length > 0 && !new RegExp('\\s').test(visible)) {
          if (visible.toLowerCase() === row.name.toLowerCase()) { return `/${row.name}`; }
          return `/${visible}`;
        }
      }
    }
    return this.commandToken(row);
  }

  /**
   * 菜单别名与随包 WebUI MenuView 的 `.itemAlias` 同口径：仅当展示标题与命令名
   * （忽略大小写）不同时显示命令名，纯展示、不加斜杠，真实执行仍走 commandToken。
   */
  private commandAlias(row: DesktopCommand, title: ResourceStr): string {
    let titleText: string = '';
    if (typeof title === 'string') {
      titleText = title;
    } else {
      try {
        titleText = this.getUIContext().getHostContext()?.resourceManager.getStringSync(title.id) ?? '';
      } catch (_) {
        titleText = '';
      }
    }
    const name: string = row.name.startsWith('/') ? row.name.slice(1) : row.name;
    return titleText.toLowerCase() === name.toLowerCase() ? '' : name;
  }

  private modelProviderLabel(provider: string, providerName: string): string {
    if (provider === 'deepseek-account') {
      try {
        const localized = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
          $r('app.string.desktop_chat_model_account_provider').id) ?? '';
        if (localized.length > 0) { return localized; }
      } catch (_) {
        return providerName.length > 0 ? providerName : provider;
      }
    }
    return providerName.length > 0 ? providerName : provider;
  }

  private paletteRows(): DesktopPaletteRow[] {
    if (this.palette === 'reference') {
      const nativeRows: DesktopPaletteRow[] = this.referenceRows.map((row: DesktopReferenceChoice): DesktopPaletteRow => ({
        id: row.id, title: row.label + (row.kind === 'directory' ? '/' : ''),
        detail: this.referenceTrail.length && row.kind !== 'session' ? '' : row.detail,
        section: row.kind === 'session' ? 'session' : 'file', drill: row.kind === 'directory',
        icon: row.kind === 'session' ? $r('app.media.dsh_reference_session') :
          row.kind === 'directory' ? $r('app.media.dsh_reference_folder') : $r('app.media.dsh_reference_file')
      }));
      const providerRows: DesktopPaletteRow[] = this.inputTriggerRows.map((row: DesktopNativePluginMenuItem): DesktopPaletteRow => {
        return { id: 'provider:' + row.id, title: row.label, detail: row.detail,
          section: 'provider', icon: $r('app.media.dsh_plugin_pinwheel_outline') };
      });
      return [...nativeRows, ...providerRows];
    }
    if (this.palette === 'commands') {
      const commands = this.paletteCommands().map((row: DesktopCommand): DesktopPaletteRow => {
        const title: ResourceStr = this.commandTitle(row);
        const contribution: boolean = row.rowId !== undefined;
        return { id: contribution && row.rowId !== undefined ? row.rowId : row.name,
          title: title, detail: this.commandDetail(row),
          alias: this.commandAlias(row, title),
          icon: this.commandIcon(row),
          iconData: this.commandIconData(row),
          section: this.query.length > 0 ? 'group' : desktopPlusMenuSection(row.name),
          checked: row.checked === true,
          disabled: row.disabled === true };
      });
      if (this.pluginCommandEntryAvailable()) {
        commands.push({ id: DESKTOP_ORIGINAL_COMMAND_ENTRY, title: $r('app.string.desktop_native_plugin_commands_entry'),
          detail: $r('app.string.desktop_native_plugin_commands_entry_detail'), section: 'command',
          icon: $r('app.media.dsh_plugin_pinwheel_outline') });
        commands.push({ id: DESKTOP_ORIGINAL_DOCK_ENTRY, title: $r('app.string.desktop_native_plugin_composer_dock_title'),
          detail: '', section: 'command', icon: $r('app.media.dsh_plugin_pinwheel_outline') });
      }
      if (this.commandLauncherDraft !== undefined) { return commands; }
      const skills = desktopSkillCandidates(this.snapshot?.skills ?? [], this.query)
        .map((skill: DesktopSkill): DesktopPaletteRow => ({ id: 'skill:' + skill.name, title: skill.name,
          detail: skill.description, section: 'skill', userOnly: !skill.modelInvocable }));
      return [...commands, ...skills];
    }
    const needle = this.paletteFilter.trim().toLowerCase();
    if (this.palette === 'model') {
      // 按 provider 稳定聚合：保留首次出现顺序与组内模型顺序；搜索兼容 modelName/modelId/providerName。
      const current = this.snapshot?.selection;
      const providerOrder: string[] = [];
      const grouped: Map<string, ModelOption[]> = new Map<string, ModelOption[]>();
      const models: ModelOption[] = this.snapshot?.models ?? [];
      for (const row of models) {
        const label = this.modelProviderLabel(row.provider, row.providerName);
        const haystack = `${row.modelName} ${row.modelId} ${row.providerName} ${label}`.toLowerCase();
        if (needle.length > 0 && !haystack.includes(needle)) { continue; }
        let list = grouped.get(row.provider);
        if (list === undefined) {
          list = [];
          grouped.set(row.provider, list);
          providerOrder.push(row.provider);
        }
        list.push(row);
      }
      const rows: DesktopPaletteRow[] = [];
      for (const provider of providerOrder) {
        const list = grouped.get(provider);
        if (list === undefined || list.length === 0) { continue; }
        const label = this.modelProviderLabel(provider, list[0].providerName);
        for (const row of list) {
          rows.push({
            id: this.modelKey(row), title: row.modelName, detail: '', section: '',
            groupId: row.provider, groupLabel: label,
            checked: current?.provider === row.provider && current?.modelId === row.modelId
          });
        }
      }
      return rows;
    }
    const permissionRows: DesktopPaletteRow[] = [];
    for (const row of this.snapshot?.permissions ?? []) {
      const title: string = this.permissionLabel(row.value, row.title) || row.title;
      const detail: string = this.permissionDescription(row.value, row.detail);
      if (!`${title} ${detail} ${row.value}`.toLowerCase().includes(needle)) { continue; }
      const checked: boolean = this.snapshot?.permission === row.value;
      if (row.value === 'auto') {
        permissionRows.push({ id: row.value, title: title, detail: detail, section: '',
          badge: $r('app.string.desktop_permission_auto_badge'), checked: checked });
      } else {
        permissionRows.push({ id: row.value, title: title, detail: detail, section: '', checked: checked });
      }
    }
    return permissionRows;
  }

  private insertFileReference(): void {
    const offer = this.referenceOffer;
    if (offer === undefined) { return; }
    setTimeout((): void => {
      if (offer.sessionId !== this.sessionId || !this.acceptsAttachments()) { return; }
      const original = this.draft.text;
      const insert = desktopFileReferenceInsertion(original, this.composerSelectionEnd, offer.path);
      if (insert === undefined) { return; }
      const start = insert.position + insert.text.indexOf('@');
      const end = insert.position + insert.text.trimEnd().length;
      const reference: DesktopDraftReference = { start: start, end: end, kind: 'file',
        label: offer.path.slice(offer.path.lastIndexOf('/') + 1) };
      this.closePalette();
      this.replaceComposerRange(original, insert.position, insert.position, insert.text, true, false, reference);
    }, 0);
  }

  private canInsertTranscriptQuote(owner: string): boolean {
    return !!owner && owner === this.sessionId && owner === this.snapshot?.sessionId &&
      this.composerReady && this.composerSession === owner && this.subagentCanSend() &&
      this.acceptsAttachments() && this.composerControlsVisible();
  }

  private insertTranscriptQuote(owner: string, excerpt: string): boolean {
    if (!this.canInsertTranscriptQuote(owner) || !excerpt.trim()) { return false; }
    const draft = this.composerDraft;
    let position = Math.max(0, Math.min(draft.text.length, this.composerSelectionEnd));
    const token = draft.references.find((part: DesktopDraftReference): boolean => position > part.start && position < part.end);
    if (token !== undefined) { position = token.end; }
    const quote = desktopDraftQuoteReplacement(position, excerpt);
    this.closePalette();
    this.replaceComposerRange(draft.text, position, position, desktopQuoteWire(excerpt) + ' ', true, false, quote);
    return true;
  }

  private deleteComposerQuote(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || (event.keyCode !== KeyCode.KEYCODE_DEL && event.keyCode !== KeyCode.KEYCODE_FORWARD_DEL) ||
      !this.composerReady || this.composerSession !== this.sessionId || this.composer.controller.getPreviewText()?.value) {
      return false;
    }
    const selection = this.composer.controller.getSelection();
    if (selection?.start !== selection?.end) { return false; }
    const draft = this.composerDraft;
    const offset = this.composerCaret();
    const quote = draft.references.find((part: DesktopDraftReference): boolean => part.kind === 'quote' &&
      (event.keyCode === KeyCode.KEYCODE_FORWARD_DEL ? part.start === offset :
        part.end === offset || (part.end + 1 === offset && draft.text.charAt(part.end) === ' ')));
    if (quote === undefined) { return false; }
    this.removeComposerQuote(quote);
    return true;
  }

  private removeComposerQuote(quote: DesktopDraftReference): void {
    const draft = this.composerDraft;
    const end = quote.end + (draft.text.charAt(quote.end) === ' ' ? 1 : 0);
    this.closePalette();
    this.replaceComposerRange(draft.text, quote.start, end, '', true);
  }

  private composerHoverEnabled(): boolean {
    return this.composerReady && this.composerSession === this.sessionId && this.draftSessionId === this.sessionId &&
      this.snapshot?.sessionId === this.sessionId && this.composerControlsVisible() && !this.composerComposing();
  }

  private updateComposerHover(x: number, y: number): void {
    // 无引用时快速过滤，避免每次鼠标移动都进 composing 守卫并查 preview text。
    if (this.composerDraft.references.length === 0) {
      this.clearComposerHover();
      return;
    }
    if (!this.composerHoverEnabled()) {
      this.clearComposerHover();
      return;
    }
    const quote = this.composer.hoverAt(x, y, this.getUIContext());
    if (this.hoveredComposerQuoteText !== quote) { this.hoveredComposerQuoteText = quote; }
  }

  private clearComposerHover(): void {
    this.composer.clearHover();
    if (this.hoveredComposerQuoteText !== -1) { this.hoveredComposerQuoteText = -1; }
  }

  private composerQuoteShowsClose(offset: number): boolean {
    // QuotePreview.module.css:112-128：@media (hover: none) 常显叉号；有鼠标/触控板时 hover（整段 .quote）或
    // focus-within 才把 quoteMark 与 closeMark 互斥切到叉号，二者只渲染其一。hoverPointer 由
    // observeDesktopHoverPointer 按输入设备统一维护，不复用指针事件来源判断。
    if (!this.hoverPointer) { return true; }
    return this.hoveredComposerQuote === offset || this.hoveredComposerQuoteText === offset ||
      this.focusedComposerQuote === offset;
  }

  private removeComposerQuoteMarker(marker: DesktopDraftQuoteMarker): void {
    if (!this.composerReady || this.composerSession !== this.sessionId || this.busy) { return; }
    const offset = this.composer.quoteMarkerAt(marker.x + marker.width / 2, marker.y + marker.height / 2, this.getUIContext());
    if (offset !== marker.offset) { return; }
    const start = desktopDraftWireOffset(this.composerDraft, offset);
    const quote = this.composerDraft.references.find((part: DesktopDraftReference): boolean =>
      part.kind === 'quote' && part.start === start);
    if (quote !== undefined) { this.removeComposerQuote(quote); }
  }

  private scheduleComposerQuoteMarkers(): void {
    if (!this.composerReady || this.composerQuoteLayoutTimer !== -1 ||
      (this.composerQuoteMarkers.length === 0 &&
        !this.composerDraft.references.some((part: DesktopDraftReference): boolean => part.kind === 'quote'))) {
      return;
    }
    this.composerQuoteLayoutTimer = setTimeout((): void => {
      this.composerQuoteLayoutTimer = -1;
      if (!this.composerReady || this.composerSession !== this.sessionId) { return; }
      const next = this.composer.quoteMarkers(this.getUIContext(), this.composerEditorWidth, this.composerEditorHeight);
      if (next.length === this.composerQuoteMarkers.length && next.every((marker: DesktopDraftQuoteMarker, index: number): boolean => {
        const other = this.composerQuoteMarkers[index];
        return marker.offset === other.offset && marker.x === other.x && marker.y === other.y &&
          marker.width === other.width && marker.height === other.height;
      })) { return; }
      // 滚动/回流/换行会移动 quote 的标记与文字框：按最新几何撤掉旧的整段文字悬停，避免停在旧偏移。
      if (this.hoveredComposerQuoteText !== -1) { this.hoveredComposerQuoteText = -1; }
      this.composerQuoteMarkers = next;
    }, 0);
  }

  private replaceSlash(original: string, token: DesktopSlashToken, replacement: string, refocus: boolean = true): void {
    this.replaceComposerRange(original, token.start, token.end, replacement, refocus);
  }

  private replaceComposerRange(original: string, start: number, end: number, replacement: string, refocus: boolean,
    keepOpen: boolean = false, reference?: DesktopDraftReference): boolean {
    if (!this.composerReady || this.composerSession !== this.sessionId || this.draftSessionId !== this.sessionId ||
      this.snapshot?.sessionId !== this.sessionId || !this.inputOverlayStateSessionReady ||
      this.composerHydratingSession === this.sessionId || this.composerDraft.text !== original) { return false; }
    const draft = replaceDesktopDraftRange(this.composerDraft, start, end, replacement, reference);
    this.dismissedDraft = keepOpen ? undefined : draft.text;
    this.renderComposer(draft);
    this.onDraft(this.composerSession, draft);
    this.composerSelectionEnd = start + replacement.length;
    const caret = desktopDraftEditorOffset(draft, this.composerSelectionEnd);
    this.composer.controller.setCaretOffset(caret);
    if (!refocus) { return true; }
    const session = this.sessionId;
    this.focusComposer();
    setTimeout((): void => {
      if (this.composerReady && session === this.sessionId && sameDesktopDraft(this.composerDraft, draft)) {
        this.composer.controller.setCaretOffset(caret);
      }
    }, 0);
    return true;
  }

  private composerFocusTarget(): string {
    return this.embedded ? this.composerFocusId : 'desktopSlashComposer';
  }

  private focusComposer(): void {
    try { this.getUIContext().getFocusController().requestFocus(this.composerFocusTarget()); } catch (_) {}
  }

  private composerInsertion(): DesktopVoiceInsertion | undefined {
    if (!this.composerReady || this.composerSession !== this.sessionId || this.draftSessionId !== this.sessionId ||
      this.snapshot?.sessionId !== this.sessionId) { return undefined; }
    const range = this.composer.controller.getSelection();
    if (range?.start === undefined || range.end === undefined || range.start === range.end) {
      const caret = this.composerCaret();
      return { draft: this.composerDraft, start: caret, end: caret };
    }
    return { draft: this.composerDraft,
      start: desktopDraftWireOffset(this.composerDraft, Math.min(range.start, range.end)),
      end: desktopDraftWireOffset(this.composerDraft, Math.max(range.start, range.end)) };
  }

  private composerInsertionAtSelection(selectionStart: number, selectionEnd: number): DesktopVoiceInsertion | undefined {
    if (!this.composerReady || this.composerSession !== this.sessionId || this.draftSessionId !== this.sessionId ||
      this.snapshot?.sessionId !== this.sessionId || selectionStart < 0 || selectionEnd < 0) {
      return undefined;
    }
    return { draft: this.composerDraft,
      start: desktopDraftWireOffset(this.composerDraft, Math.min(selectionStart, selectionEnd)),
      end: desktopDraftWireOffset(this.composerDraft, Math.max(selectionStart, selectionEnd)) };
  }

  private publishInputOverlayState(): void {
    const exact: boolean = this.inputOverlayStateSessionReady && this.sessionId.length > 0 &&
      this.snapshot?.sessionId === this.sessionId && this.composerSession === this.sessionId && this.composerReady;
    this.inputOverlayState = JSON.stringify({ draft: exact ? this.composerDraft.text : '', busy: exact ?
      (this.busy || this.promptSending()) : true, draftRev: this.inputOverlayNativeRevision, sessionId: this.sessionId });
  }

  private updateInputOverlaySurfaceMount(): void {
    const snapshotSession: string = this.snapshot?.sessionId ?? '';
    if (snapshotSession !== this.inputOverlaySurfaceSession) {
      this.inputOverlaySurfaceSession = snapshotSession;
      this.inputOverlaySurfaceMounted = false;
      this.composerSeatSurfaceMounted = false;
      this.composerSeatProbe = false;
      this.heroFrameProbe = false;
      this.composerSeatReadyIds = [];
      this.composerSeatBox.clear();
      this.composerSeatRects = '';
      this.composerDockReportSession = '';
      this.composerDockReportHeight = 0;
      this.clearComposerDockState();
      this.resetInputRightPlaceholder();
    }
    if (snapshotSession.length === 0 || snapshotSession !== this.sessionId || this.pluginLaunchUrl.length === 0 ||
      (this.embedded && !this.pageVisible)) {
      // 空会话/无宿主时输入浮层一律不挂：状态已全部复位就直接返回，不再每个快照 tick 重写 @State [] / ''。
      if (this.inputOverlaySurfaceMounted || this.composerSeatSurfaceMounted || this.composerSeatProbe ||
        this.heroFrameProbe || this.composerSeatReadyIds.length > 0 || this.composerSeatBox.size > 0 ||
        this.composerSeatRects !== '' || this.composerDockReportSession !== '' || this.composerDockReportHeight !== 0 ||
        this.composerDockSession !== '' || this.composerDockHeight !== 0 || this.inputRightCaptureJson.length > 0 ||
        this.inputRightWidth !== 0 || this.inputRightAnchor.length > 0 || this.inputLeftWidth !== 0 ||
        this.inputLeftAnchor.length > 0) {
        if (this.inputOverlaySurfaceMounted) { this.inputOverlaySurfaceMounted = false; }
        if (this.composerSeatSurfaceMounted) { this.composerSeatSurfaceMounted = false; }
        if (this.composerSeatProbe) { this.composerSeatProbe = false; }
        if (this.heroFrameProbe) { this.heroFrameProbe = false; }
        if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }
        if (this.composerSeatBox.size > 0) { this.composerSeatBox.clear(); }
        if (this.composerSeatRects !== '') { this.composerSeatRects = ''; }
        this.composerDockReportSession = '';
        this.composerDockReportHeight = 0;
        this.clearComposerDockState();
        this.resetInputRightPlaceholder();
      }
      return;
    }
    if (!this.inputOverlaySurfaceMounted && (!this.embedded || this.pageVisible) && this.composerControlsVisible() && this.composerReady &&
      this.composerSession === snapshotSession && this.draftSessionId === snapshotSession &&
      this.inputOverlayStateSessionReady && this.composerHydratingSession !== snapshotSession &&
      this.snapshot?.loading === false) {
      this.inputOverlaySurfaceMounted = true;
    }
    this.updateComposerSeatSurfaceMount();
  }

  /**
   * composer-seats 全页面只在输入浮层同页探测到第三方真实槽贡献后才挂：
   * 未注册时保持原生模型 / 权限 / hero，不为官方 stock 内容多起一块全页 WebView。
   */
  private updateComposerSeatSurfaceMount(): void {
    const snapshotSession: string = this.snapshot?.sessionId ?? '';
    const mounted: boolean = this.composerSeatProbe && this.inputOverlaySurfaceMounted &&
      snapshotSession.length > 0 && snapshotSession === this.sessionId && this.pluginLaunchUrl.length > 0 &&
      this.composerControlsVisible() && this.composerReady && this.composerSession === snapshotSession &&
      this.draftSessionId === snapshotSession && this.inputOverlayStateSessionReady &&
      this.composerHydratingSession !== snapshotSession && this.snapshot?.loading === false &&
      (!this.embedded || this.pageVisible) && !this.showTrajectory && !this.pluginToolsOpen;
    if (mounted !== this.composerSeatSurfaceMounted) { this.composerSeatSurfaceMounted = mounted; }
    if (!mounted) {
      if (this.composerSeatReadyIds.length > 0) { this.composerSeatReadyIds = []; }
      this.composerSeatBox.clear();
      if (this.composerSeatRects !== '') { this.composerSeatRects = ''; }
      this.clearComposerDockState();
      return;
    }
    // 输入浮层同值去重不会再回调：挂载条件恢复后由最近一次真实上报缓存重建 dock 占位。
    if (this.composerDockReportHeight > 0 && this.composerDockReportSession === this.sessionId) {
      this.restoreComposerDockState();
    }
  }

  /**
   * hero-frame 承载面挂载条件：
   *   · 有会话：只认输入浮层同页探测到的第三方 HOC 贡献，绝不按"会话存在"就多起一块 WebView；
   *   · 无会话（新会话首屏）：只在没有目标（非嵌入、非轨迹视图）、唯一 hero 首屏真的在屏时挂载；
   *     是否有第三方贡献由页面快照（唯一 hero 锚点 + 台账）再判，未命中整层透明不接命中。
   */
  private showsHeroFrameSurface(): boolean {
    if (this.embedded) { return false; }
    if (this.pluginLaunchUrl.length === 0 || this.pluginToolsOpen || this.showTrajectory) { return false; }
    if (this.sessionId.length > 0) { return this.heroFrameProbe && this.composerControlsVisible(); }
    return this.showsNewSessionHero();
  }

  /** 覆盖层不在时撤销侧槽预留位：没有页面内容就不该在原生输入区留一块点不到的空白。 */
  private resetInputRightPlaceholder(): void {
    this.inputRightCaptureJson = '';
    this.inputRightCaptureSession = '';
    this.inputRightCaptureHost = undefined;
    this.inputRightCaptureDraft = EMPTY_DESKTOP_DRAFT;
    this.inputRightCaptureRevision = -1;
    this.inputRightNativeX = 0;
    this.inputRightNativeY = 0;
    this.inputRightNativeWidth = 0;
    this.inputRightNativeHeight = 0;
    this.inputRightNativeSession = '';
    this.inputLeftNativeX = 0;
    this.inputLeftNativeY = 0;
    this.inputLeftNativeWidth = 0;
    this.inputLeftNativeHeight = 0;
    this.inputLeftNativeSession = '';
    if (this.inputRightWidth !== 0 || this.inputRightAnchor.length !== 0) {
      this.inputRightWidth = 0;
      this.inputRightAnchor = '';
    }
    if (this.inputLeftWidth !== 0 || this.inputLeftAnchor.length !== 0) {
      this.inputLeftWidth = 0;
      this.inputLeftAnchor = '';
    }
  }

  private completeComposerHydrationIfApplied(): boolean {
    if (this.composerHydratingSession !== this.sessionId || this.composerSession !== this.sessionId ||
      this.draftSessionId !== this.sessionId || this.snapshot?.sessionId !== this.sessionId || !this.composerReady ||
      !sameDesktopDraft(this.composer.read(), this.composerDraft)) { return false; }
    this.composerHydratingSession = '';
    this.inputOverlayStateSessionReady = true;
    this.publishInputOverlayState();
    this.updateInputOverlaySurfaceMount();
    return true;
  }

  private rememberInputOverlaySelection(start: number, end: number): void {
    if (start < 0 || end < 0 || !this.composerReady || this.composerSession !== this.sessionId) { return; }
    if (start !== this.inputOverlaySelectionStart || end !== this.inputOverlaySelectionEnd) {
      this.inputOverlaySelectionStart = start;
      this.inputOverlaySelectionEnd = end;
      this.inputOverlayNativeRevision++;
      this.publishInputOverlayState();
      this.inputOverlayCaptureJson = '';
    }
    this.inputOverlaySelectionRevision = this.inputOverlayNativeRevision;
    this.inputOverlaySelectionDraft = this.composerDraft;
    this.inputOverlaySelectionSession = this.sessionId;
    this.inputOverlaySelectionHost = this.host;
  }

  private composerFocusChanged(focused: boolean): void {
    if (this.composerFocused === focused) { return; }
    this.composerFocused = focused;
    this.inputOverlaySelectionGesture = false;
    if (!focused) { return; }
    this.inputOverlayNativeRevision++;
    this.publishInputOverlayState();
    this.inputOverlayCaptureJson = '';
    const selection = this.composer.controller.getSelection();
    const start: number = selection?.start !== undefined && selection.start >= 0 ? selection.start :
      this.composer.controller.getCaretOffset();
    const end: number = selection?.end !== undefined && selection.end >= 0 ? selection.end : start;
    this.rememberInputOverlaySelection(start, end);
  }

  private updateInputOverlayAnchor(): void {
    const x: number = this.inputOverlayCardX - this.inputOverlayViewportX;
    const y: number = this.inputOverlayCardY - this.inputOverlayViewportY;
    if (this.inputOverlayCardWidth <= 0 || this.inputOverlayCardHeight <= 0 || x < 0 || y < 0) {
      this.inputOverlayAnchor = '';
      return;
    }
    this.inputOverlayAnchor = JSON.stringify({ x: x, y: y, width: this.inputOverlayCardWidth,
      height: this.inputOverlayCardHeight });
  }

  private requestInputOverlayDismiss(windowX: number, windowY: number): void {
    if (this.inputOverlayAnchor.length === 0 || this.pluginToolsOpen || this.sessionId.length === 0 ||
      !Number.isFinite(windowX) || !Number.isFinite(windowY)) { return; }
    const x: number = windowX - this.inputOverlayViewportX;
    const y: number = windowY - this.inputOverlayViewportY;
    const now: number = Date.now();
    if (now - this.inputOverlayDismissLastAt < 350 && Math.abs(x - this.inputOverlayDismissLastX) <= 3 &&
      Math.abs(y - this.inputOverlayDismissLastY) <= 3) { return; }
    this.inputOverlayDismissLastX = x;
    this.inputOverlayDismissLastY = y;
    this.inputOverlayDismissLastAt = now;
    const request: DesktopInputOverlayDismissRequest = { serial: ++this.inputOverlayDismissSerial, x: x, y: y };
    this.inputOverlayDismissRequest = JSON.stringify(request);
  }

  /** One-shot native CAS token for the original conversation.input.overlay slot. */
  inputOverlayCapture(): string {
    this.inputOverlayCaptureJson = '';
    if (this.embedded && !this.pageVisible) { return ''; }
    const snapshot = this.snapshot;
    if (!this.composerReady || this.composerSession !== this.sessionId || this.draftSessionId !== this.sessionId ||
      !this.inputOverlayStateSessionReady || this.composerHydratingSession === this.sessionId ||
      this.sessionId.length === 0 ||
      snapshot?.sessionId !== this.sessionId || snapshot.loading !== false || this.busy || this.promptSending() ||
      this.inputRightTestPreedit || this.composerArgumentPreedit ||
      !!this.composer.controller.getPreviewText()?.value) { return ''; }
    let editorStart: number = this.inputOverlaySelectionStart;
    let editorEnd: number = this.inputOverlaySelectionEnd;
    if (this.composerFocused) {
      const selection = this.composer.controller.getSelection();
      editorStart = selection?.start !== undefined && selection.start >= 0 ? selection.start :
        this.composer.controller.getCaretOffset();
      editorEnd = selection?.end !== undefined && selection.end >= 0 ? selection.end : editorStart;
      this.rememberInputOverlaySelection(editorStart, editorEnd);
    } else if (this.inputOverlaySelectionRevision !== this.inputOverlayNativeRevision ||
      this.inputOverlaySelectionSession !== this.sessionId || this.inputOverlaySelectionHost !== this.host ||
      !sameDesktopDraft(this.inputOverlaySelectionDraft, this.composerDraft)) {
      return '';
    }
    if (editorStart < 0 || editorEnd < 0) { return ''; }
    const insertion = this.composerInsertionAtSelection(editorStart, editorEnd);
    if (insertion === undefined || !sameDesktopDraft(insertion.draft, this.composerDraft)) { return ''; }
    const serial: number = ++this.inputOverlayCaptureSerial;
    const capture: DesktopInputOverlayCapture = {
      serial: serial,
      draftRev: this.inputOverlayNativeRevision,
      sessionId: this.sessionId,
      text: this.composerDraft.text,
      start: insertion.start,
      end: insertion.end,
      selectionStart: editorStart,
      selectionEnd: editorEnd
    };
    this.inputOverlayCaptureJson = JSON.stringify(capture);
    this.inputOverlayCaptureDraft = this.composerDraft;
    this.inputOverlayCaptureSession = this.sessionId;
    this.inputOverlayCaptureHost = this.host;
    this.inputOverlayCaptureStart = insertion.start;
    this.inputOverlayCaptureEnd = insertion.end;
    this.inputOverlayCaptureSelectionStart = editorStart;
    this.inputOverlayCaptureSelectionEnd = editorEnd;
    this.inputOverlayCaptureRevision = this.inputOverlayNativeRevision;
    return this.inputOverlayCaptureJson;
  }

  /** Commits only against the exact still-current native draft and selection captured above. */
  inputOverlayInsert(snapshot: string, text: string): boolean {
    const captured: string = this.inputOverlayCaptureJson;
    this.inputOverlayCaptureJson = '';
    if (this.embedded && !this.pageVisible) { return false; }
    if (captured.length === 0 || snapshot !== captured || text.length > 4096 ||
      !this.composerReady || this.composerSession !== this.sessionId || this.draftSessionId !== this.sessionId ||
      !this.inputOverlayStateSessionReady || this.composerHydratingSession === this.sessionId ||
      this.sessionId !== this.inputOverlayCaptureSession ||
      this.host !== this.inputOverlayCaptureHost || this.snapshot?.sessionId !== this.sessionId ||
      this.inputOverlayNativeRevision !== this.inputOverlayCaptureRevision ||
      this.snapshot?.loading !== false || this.busy || this.promptSending() || this.inputRightTestPreedit ||
      this.composerArgumentPreedit || !!this.composer.controller.getPreviewText()?.value ||
      !sameDesktopDraft(this.inputOverlayCaptureDraft, this.composerDraft)) {
      return false;
    }
    const selection = this.composer.controller.getSelection();
    const selectionStart: number = this.composerFocused ?
      (selection?.start !== undefined && selection.start >= 0 ? selection.start : this.composer.controller.getCaretOffset()) :
      this.inputOverlaySelectionStart;
    const selectionEnd: number = this.composerFocused ?
      (selection?.end !== undefined && selection.end >= 0 ? selection.end : selectionStart) :
      this.inputOverlaySelectionEnd;
    if (selectionStart !== this.inputOverlayCaptureSelectionStart || selectionEnd !== this.inputOverlayCaptureSelectionEnd) {
      return false;
    }
    if (!this.composerFocused && (this.inputOverlaySelectionRevision !== this.inputOverlayCaptureRevision ||
      this.inputOverlaySelectionSession !== this.sessionId || this.inputOverlaySelectionHost !== this.host ||
      !sameDesktopDraft(this.inputOverlaySelectionDraft, this.composerDraft))) { return false; }
    const current = this.composerInsertionAtSelection(selectionStart, selectionEnd);
    if (current === undefined || !sameDesktopDraft(current.draft, this.inputOverlayCaptureDraft) ||
      current.start !== this.inputOverlayCaptureStart || current.end !== this.inputOverlayCaptureEnd) { return false; }
    try {
      return this.replaceComposerRange(this.inputOverlayCaptureDraft.text, this.inputOverlayCaptureStart,
        this.inputOverlayCaptureEnd, text, true, false);
    } catch (_) {
      return false;
    }
  }

  /**
   * 右槽动作的共同前置：与输入覆盖层捕获同一批守卫。少任何一项都不签发、也不提交，
   * 因为插件动作是"另一路"发送入口，它只能在原生输入区确实可用且草稿/附件都干净时介入，
   * 否则会把用户正在编辑的内容或待发附件混进这次发送。
   * 拒绝原因走 {@link inputRightRefusal}，只用于诊断输出，不改变判定。
   */
  private inputRightActionAllowed(): boolean {
    return this.inputRightRefusal().length === 0;
  }

  /**
   * 返回第一条不成立的守卫代号（空串 = 全部通过）。顺序与 {@link inputRightActionAllowed}
   * 的历史判据一致，便于在真机日志里区分「忙 / 输入法预览」等拒绝原因。暂存附件与引用
   * 不再作为捕获拒绝项：由各宿主接线决定是否把它们并入本次独立提交（主栏仍只发动作文本，
   * 右坞按整包载荷暂存并在成功后清场）。
   */
  private inputRightRefusal(): string {
    if (this.embedded && !this.pageVisible) { return 'hidden'; }
    if (!this.inputOverlaySurfaceMounted) { return 'surface'; }
    if (this.sessionId.length === 0) { return 'session'; }
    if (!this.composerControlsVisible()) { return 'controls'; }
    if (!this.composerReady) { return 'ready'; }
    if (this.composerSession !== this.sessionId) { return 'composerSession'; }
    if (this.draftSessionId !== this.sessionId) { return 'draftSession'; }
    if (!this.inputOverlayStateSessionReady) { return 'stateSession'; }
    if (this.composerHydratingSession === this.sessionId) { return 'hydrating'; }
    if (this.snapshot?.sessionId !== this.sessionId) { return 'snapshotSession'; }
    if (this.snapshot?.loading !== false) { return 'loading'; }
    if (this.busy) { return 'busy'; }
    if (this.promptSending()) { return 'sending'; }
    if (this.stopping) { return 'stopping'; }
    if (this.inputRightTestPreedit) { return 'argumentPreedit'; }
    if (this.composerArgumentPreedit) { return 'argumentPreedit'; }
    if (this.composer.controller.getPreviewText()?.value) { return 'imePreview'; }
    return '';
  }

  /**
   * 合成预编辑态测试桥（QA 验证用）：真实 ArkUI IME 组字态由系统输入法私有持有，
   * DOM composition 事件到不了原生 TextInput；本入口只切换拒发标记，便于真机
   * 验证“预编辑期间拒发、结束后重新捕获并提交”的守卫链路，不写草稿也不发送。
   */
  private setInputRightPreeditForTest(active: boolean): boolean {
    this.inputRightTestPreedit = active;
    return this.inputRightTestPreedit === active;
  }

  /**
   * 右槽一次性动作令牌（`conversation.input.right`）。空串 = 拒绝，此时页面不得提交。
   * 令牌绑定会话 / 草稿版本，提交时逐项回比；状态一变即作废，页面不能拿旧令牌重放。
   */
  inputRightCapture(): string {
    this.inputRightCaptureJson = '';
    const refusal: string = this.inputRightRefusal();
    this.inputRightRefusalCode = refusal;
    if (refusal.length > 0) { return ''; }
    const serial: number = ++this.inputRightCaptureSerial;
    const capture: DesktopInputRightActionCapture = {
      serial: serial,
      sessionId: this.sessionId,
      draftRev: this.inputOverlayNativeRevision
    };
    this.inputRightCaptureJson = JSON.stringify(capture);
    this.inputRightCaptureSession = this.sessionId;
    this.inputRightCaptureHost = this.host;
    this.inputRightCaptureDraft = this.composerDraft;
    this.inputRightCaptureRevision = this.inputOverlayNativeRevision;
    return this.inputRightCaptureJson;
  }

  /**
   * 消费右槽令牌并请求宿主走冻结发送链。令牌**先作废**（一次性），任何一项不成立都返回
   * false 且什么都不发：失败绝不能顺带清空或改写原生草稿，也不能吞掉附件。
   */
  inputRightSubmit(snapshot: string, text: string, payloadJson?: string): boolean {
    const captured: string = this.inputRightCaptureJson;
    this.inputRightCaptureJson = '';
    if (captured.length === 0 || snapshot !== captured || text.length > 4096 || text.trim().length === 0) {
      return false;
    }
    if (!this.inputRightActionAllowed() || this.sessionId !== this.inputRightCaptureSession ||
      this.host !== this.inputRightCaptureHost || this.inputOverlayNativeRevision !== this.inputRightCaptureRevision ||
      !sameDesktopDraft(this.inputRightCaptureDraft, this.composerDraft)) {
      return false;
    }
    return this.onInputRightSubmit(text, payloadJson);
  }

  /**
   * 右槽捕获的页面入口：只在外面加一条只读诊断日志，方便真机区分「忙 / 输入法预览 / 附件 / 引用」。
   * 判定与返回值完全沿用 {@link inputRightCapture}。
   */
  private captureInputRightForPage(): string {
    const captured: string = this.inputRightCapture();
    if (captured.length > 0) {
      console.info('[dshm-input-right] capture ok');
    } else {
      console.info(`[dshm-input-right] capture refused: ${this.inputRightRefusalCode}`);
    }
    return captured;
  }

  /** 右槽提交的页面入口：同样只加一条只读诊断日志。 */
  private submitInputRightFromPage(snapshot: string, text: string, payloadJson?: string): boolean {
    const accepted: boolean = this.inputRightSubmit(snapshot, text, payloadJson);
    console.info(`[dshm-input-right] submit ${accepted ? 'accepted' : 'refused'}`);
    return accepted;
  }

  /** 预留位矩形：与输入卡锚点同一算法（减视口原点），无效时推空串让页面收回右槽内容。 */
  private updateInputRightAnchor(): void {
    if (this.inputRightNativeSession.length === 0 || this.inputRightNativeSession !== this.sessionId ||
      this.snapshot?.sessionId !== this.inputRightNativeSession) {
      this.inputRightAnchor = '';
      return;
    }
    const x: number = this.inputRightNativeX - this.inputOverlayViewportX;
    const y: number = this.inputRightNativeY - this.inputOverlayViewportY;
    if (this.inputRightWidth <= 0 || this.inputRightNativeWidth <= 0 || this.inputRightNativeHeight <= 0 ||
      x < 0 || y < 0) {
      this.inputRightAnchor = '';
      return;
    }
    this.inputRightAnchor = JSON.stringify({ x: x, y: y, width: this.inputRightNativeWidth,
      height: this.inputRightNativeHeight });
  }

  /** 左槽预留位在页面坐标里的矩形（与右槽同一换算：原生全局位置减覆盖层视口原点）。 */
  private updateInputLeftAnchor(): void {
    if (this.inputLeftNativeSession.length === 0 || this.inputLeftNativeSession !== this.sessionId ||
      this.snapshot?.sessionId !== this.inputLeftNativeSession) {
      this.inputLeftAnchor = '';
      return;
    }
    const x: number = this.inputLeftNativeX - this.inputOverlayViewportX;
    const y: number = this.inputLeftNativeY - this.inputOverlayViewportY;
    if (this.inputLeftWidth <= 0 || this.inputLeftNativeWidth <= 0 || this.inputLeftNativeHeight <= 0 ||
      x < 0 || y < 0) {
      this.inputLeftAnchor = '';
      return;
    }
    this.inputLeftAnchor = JSON.stringify({ x: x, y: y, width: this.inputLeftNativeWidth,
      height: this.inputLeftNativeHeight });
  }

  /**
   * 侧槽内容宽 → 原生预留位宽。注入容器左右 padding 已归 0，这里只保留内容实测宽（向上取整并钳到 320），
   * 不再补 +6vp；槽位与相邻控件的间距全部由工具行预算承担，0 / 无效值归零收回预留位。
   */
  private inputSideReservation(width: number): number {
    return width > 0 ? Math.min(320, Math.ceil(width)) : 0;
  }

  private insertVoice(text: string, insertion?: DesktopVoiceInsertion): boolean {
    const span = insertion ?? this.composerInsertion();
    if (!this.composerReady || this.composerSession !== this.sessionId || span === undefined ||
      !sameDesktopDraft(span.draft, this.composerDraft)) { return false; }
    this.closePalette();
    this.replaceComposerRange(span.draft.text, span.start, span.end, text, true);
    return true;
  }

  private composerCaret(): number {
    const offset = this.composer.controller.getCaretOffset();
    return offset < 0 ? this.composerDraft.text.length : desktopDraftWireOffset(this.composerDraft, offset);
  }

  private scheduleComposerSync(): void {
    if (!this.composerReady || this.composerSyncTimer !== -1) { return; }
    this.composerSyncTimer = setTimeout((): void => {
      this.composerSyncTimer = -1;
      this.syncComposer();
    }, 0);
  }

  private syncComposer(force?: boolean): void {
    const snapshot = this.snapshot;
    if (this.sessionId.length === 0 || this.draftSessionId !== this.sessionId || snapshot?.sessionId !== this.sessionId) {
      this.inputOverlayStateSessionReady = false;
      this.publishInputOverlayState();
      return;
    }
    if (snapshot !== undefined && snapshot.sessionId === this.sessionId && !snapshot.loading &&
      snapshot.commands === undefined && !snapshot.commandLoading && !snapshot.commandError &&
      desktopComposerArgumentToken(this.draft.text)) { this.onLoadCommands(); }
    const dark = this.appearance === 'dark' || (this.appearance === 'system' &&
      this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode === resourceManager.ColorMode.DARK);
    if (this.composerSession !== this.sessionId) { this.composerHydratingSession = this.sessionId; }
    const sampleCaret = this.composerSession === this.sessionId && sameDesktopDraft(this.composerDraft, this.draft);
    if (!force && sampleCaret && this.composerDark === dark && this.composerTextSize === this.composerEditorFontSize() &&
      this.composerTextFamily === this.typography.textFamily) {
      this.composerDraft = this.draft;
      if (sameDesktopDraft(this.composer.read(), this.draft)) {
        this.composerHydratingSession = '';
        this.inputOverlayStateSessionReady = true;
        this.publishInputOverlayState();
      } else {
        this.composerHydratingSession = this.sessionId;
        this.inputOverlayStateSessionReady = false;
        this.publishInputOverlayState();
      }
      return;
    }
    // onReady 重挂原生 RichEditor 时缓存可能仍然命中：新挂上的编辑器是空的，读它的
    // caret 只会得到 0/-1，所以强制回放时改用最后一次记录的选区（wire offset）作为落点；
    // 普通增量同步仍按原逻辑读编辑器 caret。
    let caret = this.draft.text.length;
    if (sampleCaret) {
      if (force) {
        if (this.composerSelectionEnd >= 0) { caret = Math.min(this.draft.text.length, this.composerSelectionEnd); }
      } else {
        caret = this.composerCaret();
      }
    }
    if (this.composerSession !== this.sessionId) {
      this.resetComposerEnter();
      this.composerArgumentPreedit = false;
    }
    this.composerSession = this.sessionId;
    this.composerDark = dark;
    this.composerTextSize = this.composerEditorFontSize();
    this.composerTextFamily = this.typography.textFamily;
    this.composer.controller.setTypingStyle({ fontSize: this.composerTextSize, fontFamily: this.composerTextFamily, fontColor: $r('app.color.desktop_surface_label_primary') });
    this.renderComposer(this.draft);
    this.composerSelectionEnd = caret;
    const editorCaret: number = desktopDraftEditorOffset(this.draft, caret);
    this.composer.controller.setCaretOffset(editorCaret);
    this.rememberInputOverlaySelection(editorCaret, editorCaret);
    const hydrated: boolean = this.composerHydratingSession === this.sessionId ?
      this.completeComposerHydrationIfApplied() : sameDesktopDraft(this.composer.read(), this.draft);
    this.inputOverlayStateSessionReady = hydrated && this.composerReady && this.snapshot?.sessionId === this.sessionId &&
      this.composerSession === this.sessionId && this.draftSessionId === this.sessionId;
    this.publishInputOverlayState();
    this.updateInputOverlaySurfaceMount();
  }

  private renderComposer(draft: DesktopComposerDraft): void {
    this.selectComposerCommand();
    this.composerDraft = draft;
    this.inputOverlayNativeRevision++;
    this.publishInputOverlayState();
    if (this.composerQuoteMarkers.length > 0) { this.composerQuoteMarkers = []; }
    if (this.hoveredComposerQuote >= 0) { this.hoveredComposerQuote = -1; }
    if (this.hoveredComposerQuoteText !== -1) { this.hoveredComposerQuoteText = -1; }
    if (this.focusedComposerQuote !== -1) { this.focusedComposerQuote = -1; }
    const version = ++this.composerQuoteLayoutVersion;
    const session = this.composerSession;
    this.composer.controller.setStyledString(this.composer.format(draft, this.getUIContext(), this.composerDark,
      this.composerEditorFontSize(), this.typography.textFamily, (): void => {
        if (version === this.composerQuoteLayoutVersion) { this.scheduleComposerQuoteMarkers(); }
      }, (event: ClickEvent, wire: string): void => {
        if (version === this.composerQuoteLayoutVersion) { this.openComposerFileReference(event, session, wire); }
      }));
  }

  private selectComposerCommand(backward?: boolean): void {
    if (this.composerCommandBackward === backward) { return; }
    this.composerCommandBackward = backward;
    this.composerCommandSelected = backward !== undefined;
    this.composer.selectCommand(this.composerCommandSelected);
  }

  private allowComposerChange(change: StyledStringChangeValue): boolean {
    if (this.composerHydratingSession === this.composerSession) {
      if (!this.completeComposerHydrationIfApplied()) { return false; }
    }
    const range = this.composer.controller.getSelection();
    const direction = change.replacementString.length === 0 && range.start === range.end &&
      this.composerSession === this.sessionId && !this.composerComposing() ?
      desktopDraftCommandDeletion(this.composerDraft, change.range.start ?? -1, change.range.end ?? -1, range.end ?? -1) :
      undefined;
    if (direction === undefined || direction === this.composerCommandBackward) {
      this.selectComposerCommand();
      return true;
    }
    this.selectComposerCommand(direction);
    return false;
  }

  private openComposerFileReference(event: ClickEvent, session: string, wire: string): void {
    if (!session || session !== this.sessionId || session !== this.composerSession ||
      session !== this.snapshot?.sessionId || !this.composerReady || !this.composerControlsVisible() ||
      this.composerComposing() || (event.source === SourceType.Mouse && event.getModifierKeyState?.(['Shift']) === true)) {
      return;
    }
    const selection = this.composer.controller.getSelection();
    if (selection.start !== selection.end || !this.composerDraft.references.some((reference: DesktopDraftReference) =>
      reference.kind === 'file' && this.composerDraft.text.slice(reference.start, reference.end) === wire)) { return; }
    const path = desktopDraftFileReferencePath(wire, this.snapshot?.workingDirectory ?? this.sessionDirectory);
    if (!path) { return; }
    event.preventDefault?.();
    this.onArtifactFile(path, desktopFileName(path));
  }

  private prepareComposer(): void {
    this.composerReady = true;
    // ArkUI 会在普通底栏与居中 hero 之间重新挂载 RichEditor，但 controller 里的
    // session/draft 缓存不会失效；这里必须强制回放当前草稿，否则同草稿早退会让
    // 新挂上的原生编辑器停在空内容（只剩 placeholder）。
    this.syncComposer(true);
    this.composer.controller.onContentChanged({ onWillChange: (change: StyledStringChangeValue): boolean =>
      this.allowComposerChange(change), onDidChange: (): void => {
      // 键入 / 删除 / 撤销都会移动或销毁标签：先撤掉悬停底，下面的 read() 会回填实时索引。
      this.clearComposerHover();
      if (this.composerSession !== this.sessionId || this.draftSessionId !== this.sessionId ||
        this.snapshot?.sessionId !== this.sessionId) { return; }
      this.syncComposerArgumentPreedit();
      const observed = this.composer.read();
      const draft = desktopNormalizeDraftCommand(observed);
      if (this.composerHydratingSession === this.composerSession) {
        if (sameDesktopDraft(this.composerDraft, draft)) { this.completeComposerHydrationIfApplied(); }
        return;
      }
      if (sameDesktopDraft(this.composerDraft, draft)) { return; }
      if (draft === observed) {
        this.composerDraft = draft;
        this.inputOverlayNativeRevision++;
        this.publishInputOverlayState();
        this.inputOverlayCaptureJson = '';
        const selection = this.composer.controller.getSelection();
        const start: number = selection?.start !== undefined && selection.start >= 0 ? selection.start :
          this.composer.controller.getCaretOffset();
        const end: number = selection?.end !== undefined && selection.end >= 0 ? selection.end : start;
        this.rememberInputOverlaySelection(start, end);
      } else {
        const caret = desktopDraftWireOffset(observed, this.composer.controller.getCaretOffset());
        this.renderComposer(draft);
        const editorCaret: number = desktopDraftEditorOffset(draft, caret);
        this.composer.controller.setCaretOffset(editorCaret);
        this.rememberInputOverlaySelection(editorCaret, editorCaret);
      }
      this.scheduleComposerQuoteMarkers();
      this.composerSelectionEnd = this.composerCaret();
      this.paletteNotice = '';
      this.paletteNoticeKey = '';
      if (draft.text !== this.dismissedDraft) { this.dismissedDraft = undefined; }
      this.onDraft(this.composerSession, draft);
      this.refreshSlash();
    } });
  }

  private composerSelectionChanged(range: RichEditorRange): void {
    if (range.end === undefined || range.end < 0 || !this.composerReady || this.composerSession !== this.sessionId ||
      this.draftSessionId !== this.sessionId || this.snapshot?.sessionId !== this.sessionId) { return; }
    if (!this.composerFocused) { return; }
    if (this.composerCommandBackward !== undefined &&
      (range.start !== range.end || range.end !== (this.composerCommandBackward ? 1 : 0))) { this.selectComposerCommand(); }
    this.syncComposerArgumentPreedit();
    this.composerSelectionEnd = desktopDraftWireOffset(this.composerDraft, range.end);
    const selectionStart: number = range.start ?? range.end;
    if (selectionStart === range.end && this.inputOverlaySelectionStart >= 0 &&
      this.inputOverlaySelectionStart !== this.inputOverlaySelectionEnd && !this.inputOverlaySelectionGesture) {
      return;
    }
    this.inputOverlaySelectionGesture = false;
    this.rememberInputOverlaySelection(selectionStart, range.end);
    if (this.palette === 'commands' && this.commandLauncherDraft !== undefined &&
      range.start !== undefined && range.start !== range.end) {
      const token = this.slashToken;
      const start = desktopDraftWireOffset(this.composerDraft, Math.min(range.start, range.end));
      const end = desktopDraftWireOffset(this.composerDraft, Math.max(range.start, range.end));
      if (token === undefined || start !== token.start || end !== token.end) { this.closePalette(); }
    }
    if (range.start === range.end) { this.refreshSlash(); }
    else if (this.palette === 'reference') { this.closePalette(); }
  }

  private copyComposerSelection(event: CopyEvent, cut: boolean): void {
    if (this.composerDraft.references.length === 0 || event.preventDefault === undefined) { return; }
    const range = this.composer.controller.getSelection();
    if (range?.start === undefined || range.end === undefined || range.start === range.end) { return; }
    const start = desktopDraftWireOffset(this.composerDraft, Math.min(range.start, range.end));
    const end = desktopDraftWireOffset(this.composerDraft, Math.max(range.start, range.end));
    if (!this.composerDraft.references.some((reference: DesktopDraftReference): boolean =>
      reference.start >= start && reference.end <= end)) { return; }
    try {
      pasteboard.getSystemPasteboard().setDataSync(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN,
        this.composerDraft.text.slice(start, end)));
    } catch (_) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    if (cut) { this.replaceComposerRange(this.composerDraft.text, start, end, '', false); }
  }

  private paletteChoiceLoading(): boolean {
    if (this.palette === 'model') { return this.snapshot?.modelsLoading === true; }
    if (this.palette === 'permission') { return this.snapshot?.permissionCatalogLoading === true; }
    return false;
  }

  private validPaletteRow(rows: DesktopPaletteRow[], index: number): DesktopPaletteRow | undefined {
    return index >= 0 && index < rows.length ? rows[index] : undefined;
  }

  private syncPaletteAnchor(): void {
    if (!this.paletteAnchorPending) { return; }
    const snapshot = this.snapshot;
    if ((this.palette !== 'model' && this.palette !== 'permission') ||
      this.paletteAnchorSession.length === 0 || this.paletteAnchorSession !== this.sessionId ||
      snapshot === undefined || snapshot.sessionId !== this.sessionId) {
      this.paletteAnchorPending = false;
      this.paletteAnchorLoading = false;
      this.paletteAnchorCatalog = undefined;
      this.paletteAnchorSession = '';
      return;
    }
    const rows = this.paletteRows();
    if (rows.length > 0) {
      let index = 0;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].checked === true) { index = i; break; }
      }
      if (this.highlight !== index) { this.highlight = index; }
    }
    if (this.paletteChoiceLoading()) {
      this.paletteAnchorLoading = true;
      return;
    }
    const catalog: Object | undefined = this.palette === 'model' ? snapshot.models : snapshot.permissions;
    const changed: boolean = this.paletteAnchorCatalog !== undefined && catalog !== undefined &&
      this.paletteAnchorCatalog !== catalog;
    if (!changed && !this.paletteAnchorLoading) { return; }
    this.paletteAnchorPending = false;
    this.paletteAnchorLoading = false;
    this.paletteAnchorCatalog = undefined;
    this.paletteAnchorSession = '';
  }

  private openChoice(kind: string): void {
    const fromLauncher: boolean = this.launcherPopupOpen();
    this.paletteFilter = '';
    this.highlight = 0;
    this.riskPreset = '';
    this.agreed = false;
    this.palette = kind;
    this.launcherChoiceSource = fromLauncher && (kind === 'model' || kind === 'permission');
    const anchorKind: boolean = kind === 'model' || kind === 'permission';
    this.paletteAnchorPending = anchorKind;
    this.paletteAnchorLoading = false;
    const anchorCatalog: Object | undefined = kind === 'model' ? this.snapshot?.models :
      kind === 'permission' ? this.snapshot?.permissions : undefined;
    this.paletteAnchorCatalog = anchorCatalog;
    this.paletteAnchorSession = anchorKind ? this.sessionId : '';
    if (kind === 'permission') {
      this.palettePermissionOwner = this.snapshot?.sessionId ?? '';
      this.palettePermissionVersion = this.snapshot?.permissionCatalogVersion ?? -1;
    }
    if (kind === 'model') { this.onLoadModels(false); }
    if (kind === 'permission') { this.snapshot?.loadPermissionCatalog?.(); }
    if (this.paletteAnchorPending) { this.syncPaletteAnchor(); }
  }

  private canOpenPermissionPicker(): boolean {
    const snapshot = this.snapshot;
    return snapshot !== undefined && snapshot.sessionId === this.sessionId && snapshot.permission.length > 0;
  }

  private async pickPalette(id: string): Promise<void> {
    if (this.palette === 'reference') {
      if (id.startsWith('provider:')) {
        const providerId: string = id.slice('provider:'.length);
        if (this.inputTriggerRows.some((row: DesktopNativePluginMenuItem): boolean => row.id === providerId &&
          !row.disabled) && this.inputTriggerCapture !== undefined &&
          sameDesktopDraft(this.inputTriggerCapture, this.composerDraft)) {
          this.inputTriggerPick = providerId;
        }
        return;
      }
      this.pickReference(id);
      return;
    }
    const session = this.sessionId;
    if (this.footerPermissionOwner.length > 0) {
      const preset = this.riskPreset;
      if (session.length > 0 && session === this.sessionId && this.snapshot?.sessionId === session &&
        this.footerPermissionOwner === session && id === 'confirm' && this.agreed &&
        this.canChoosePermission(this.footerPermissionOwner, this.footerPermissionVersion, preset)) {
        this.closePalette();
        this.onPermission(preset);
      }
      return;
    }
    const token = this.slashToken;
    const original = this.paletteDraft;
    if (token === undefined || original !== this.draft.text || this.busy) { return; }
    if (this.commandLauncherDraft !== undefined && !sameDesktopDraft(this.commandLauncherDraft, this.composerDraft)) {
      this.closePalette();
      return;
    }
    const view = this.palette;
    let problem = '';
    if (view === 'commands') {
      // 原版命令通道（含 R205 P1.1 内联贡献行）共用同一套会话/草稿/世代守卫与回焦回执。
      const owner: string = this.snapshot?.sessionId ?? '';
      const captured: DesktopComposerDraft = this.composerDraft;
      const fromLauncher: boolean = this.commandLauncherDraft !== undefined;
      const draftHost = this.host;
      const epochAtOpen: number = this.pluginEpoch;
      const applyOriginalCommand = (kind: string, text: string, keepOpen: boolean): boolean => {
        if (owner !== this.sessionId || this.composerSession !== owner || !this.composerReady || this.busy ||
          !sameDesktopDraft(captured, this.composerDraft) || !sameDesktopDraft(captured, this.draft)) { return false; }
        if (kind === 'claim' && token.leading &&
          captured.text.slice(0, token.start).trim() === '') {
          const label = '/' + text;
          const chip: DesktopDraftReference = { start: 0, end: label.length, kind: 'command', label: label };
          this.replaceComposerRange(captured.text, 0, token.end, label + ' ', true, false, chip);
          return true;
        }
        if (kind === 'text') {
          this.replaceComposerRange(captured.text, token.start, token.end, text, true, keepOpen);
          return true;
        }
        if (kind === 'consume' && !keepOpen && !fromLauncher) {
          const nameValid: boolean = text.length > 0 && text.length <= 128 &&
            new RegExp('^[a-z][a-z0-9_-]*$').test(text);
          const start: number = token.start;
          const end: number = token.end;
          if (nameValid && start >= 0 && start < end && end <= captured.text.length &&
            captured.text.charAt(start) === '/') {
            const fragment: string = captured.text.slice(start, end);
            const resolved = activeDesktopSlash(captured.text, end);
            if (!new RegExp('\\s').test(fragment) && token.query === fragment.slice(1) &&
              resolved !== undefined && resolved.start === start && resolved.end === end &&
              resolved.query === token.query && resolved.leading === token.leading) {
              this.replaceComposerRange(captured.text, start, end, '', true);
              return true;
            }
          }
          return false;
        }
        return false;
      };
      const restoreFocusOriginalCommand = (): void => {
        if (draftHost === undefined || this.host !== draftHost || this.pluginEpoch !== epochAtOpen ||
          !this.pageVisible || !this.pluginCompatible || !this.composerReady || owner.length === 0 ||
          this.sessionId !== owner || this.snapshot?.sessionId !== owner ||
          this.composerSession !== owner || this.draftSessionId !== owner ||
          !this.composerCardInteractive()) { return; }
        this.focusComposer();
      };
      if (id === DESKTOP_ORIGINAL_COMMAND_ENTRY) {
        if (!this.pluginCommandEntryAvailable()) { return; }
        this.closePalette();
        this.onOpenPluginCommandMenu(owner, token.leading, applyOriginalCommand, restoreFocusOriginalCommand, '');
        return;
      }
      if (id === DESKTOP_ORIGINAL_DOCK_ENTRY) {
        if (!this.pluginCommandEntryAvailable()) { return; }
        this.closePalette();
        this.pluginToolsSession = this.sessionId;
        this.pluginToolsMode = DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK;
        this.pluginToolsOpen = true;
        return;
      }
      if (id.startsWith('skill:')) {
        const skill = this.snapshot?.skills?.find((item: DesktopSkill): boolean => 'skill:' + item.name === id);
        if (skill === undefined) { return; }
        const literal = '/' + skill.name;
        const reference: DesktopDraftReference = { start: token.start, end: token.start + literal.length,
          kind: 'skill', label: literal };
        this.closePalette();
        this.replaceComposerRange(original, token.start, token.end, literal + ' ', true, false, reference);
        return;
      }
      const row = this.paletteCommands().find((item: DesktopCommand): boolean =>
        (item.rowId !== undefined && item.rowId === id) || item.name === id);
      if (row === undefined) { return; }
      if (row.disabled === true) { return; }
      if (row.rowId !== undefined) {
        // R205 P1.1：第三方贡献行点选路由既有原版命令菜单表面（command/input-trigger 桥）。
        // 选择 id 交表面既有 select 通道由原版控制器 pick(source,index) 承接；会话 / 草稿 /
        // 世代 / stale 守卫由表面既有校验承担，这里不合成 submit/text，也不新增未登记桥方法。
        const action: string = row.rowId;
        this.closePalette();
        this.onOpenPluginCommandMenu(owner, token.leading, applyOriginalCommand, restoreFocusOriginalCommand, action);
        return;
      }
      if (row.kind === 'file') {
        if (!this.canReadComposerAttachments()) { return; }
        this.closePalette();
        if (token.start !== token.end) { this.replaceSlash(original, token, ''); }
        this.onAddAttachment();
        return;
      }
      if (row.kind === 'model' || (row.kind === 'permission' && this.canOpenPermissionPicker())) {
        this.openChoice(row.kind);
        return;
      }
      this.closePalette();
      if (row.kind === 'feedback') {
        problem = await this.onSessionFeedback(session);
        if (session === this.sessionId) {
          this.paletteNotice = problem;
          if (!problem) { this.replaceSlash(original, token, '', false); }
        }
        return;
      } else if (row.hint !== undefined) {
        const label = this.commandEditorToken(row);
        if (token.start === 0) {
          const chip: DesktopDraftReference = { start: 0, end: label.length, kind: 'command', label: label };
          this.replaceComposerRange(original, token.start, token.end, label + ' ', true, false, chip);
        } else {
          this.replaceSlash(original, token, label + ' ');
        }
        return;
      } else {
        this.following = true;
        problem = await this.onCommand(row.name);
      }
    } else if (view === 'model') {
      const snapshot = this.snapshot;
      if (snapshot === undefined || session.length === 0 || session !== this.sessionId ||
        snapshot.sessionId !== session) { return; }
      const option = snapshot.models.find((row: ModelOption): boolean => this.modelKey(row) === id);
      if (option === undefined) { return; }
      this.closePalette();
      problem = await this.onSelectModel({ provider: option.provider, modelId: option.modelId,
        effort: option.defaultEffort });
      if (session === this.sessionId && this.snapshot?.sessionId === session) {
        this.paletteNotice = problem;
      }
    } else if (view === 'permission') {
      const snapshot = this.snapshot;
      const preset = this.riskPreset || id;
      if (snapshot === undefined || session.length === 0 || session !== this.sessionId ||
        snapshot.sessionId !== session || this.palettePermissionOwner !== session) { return; }
      if (id === 'confirm' && (!this.riskPreset || !this.agreed)) { return; }
      if (!snapshot.permissions.some((row: DesktopPermissionOption): boolean => row.value === preset)) { return; }
      if (this.riskPreset && this.palettePermissionVersion !== snapshot.permissionCatalogVersion) { return; }
      if (preset === snapshot.permission) {
        this.closePalette();
        if (session === this.sessionId && this.snapshot?.sessionId === session) {
          this.replaceSlash(original, token, '');
        }
        return;
      }
      if (id !== 'confirm' && this.requiresPermissionConsent(preset)) {
        this.riskPreset = preset;
        this.agreed = false;
        this.palettePermissionOwner = snapshot.sessionId;
        this.palettePermissionVersion = snapshot.permissionCatalogVersion;
        return;
      }
      if (!this.canChoosePermission(session, this.palettePermissionVersion, preset)) { return; }
      this.closePalette();
      if (session !== this.sessionId || this.snapshot?.sessionId !== session) { return; }
      problem = await this.onSlashPermission(preset);
      if (session === this.sessionId && this.snapshot?.sessionId === session) {
        this.paletteNotice = problem;
      }
    }
    if (session === this.sessionId && this.snapshot?.sessionId === session && !problem) {
      this.replaceSlash(original, token, '');
    }
  }

  private hasDraft(): boolean {
    return this.draft.text.trim().length > 0 || this.attachments.length > 0;
  }

  private promptSending(): boolean {
    return this.snapshot?.sessionId === this.sessionId && this.snapshot?.promptSending === true;
  }

  private primaryStops(): boolean {
    return this.snapshot?.running === true && this.snapshot.subagent === undefined && !this.promptSending() &&
      (!this.hasDraft() || this.visibleInteraction().length > 0);
  }

  private canContinue(): boolean {
    return (this.snapshot?.continuationSequence ?? -1) >= 0 && !this.hasDraft() && this.palette.length === 0 &&
      !this.busy && !this.stopping && this.visibleInteraction().length === 0;
  }

  private stopAlongsideSend(): boolean {
    const snapshot = this.snapshot;
    return snapshot?.running === true && (snapshot.subagent?.mode === 'continuable' ||
      (snapshot.subagent === undefined && this.promptSending()));
  }

  private composerShowsStop(): boolean {
    return this.composerCancelAllowed && this.stopAlongsideSend();
  }

  private composerShowsPrimary(): boolean {
    // A pane without a Session keeps the existing inert composer. With a verified
    // local session the primary may be shown before the host grants the prompt
    // endpoint: pressing it records the page's single waiting intent.
    return !this.sessionId || (this.primaryStops() ? this.composerCancelAllowed :
      (this.composerPromptAllowed || this.composerIntentAllowed));
  }

  private composerActionCurrent(endpoint: string): boolean {
    return !!this.sessionId && this.snapshot?.sessionId === this.sessionId &&
      this.composerActionAllowed(this.sessionId, endpoint);
  }

  private composerCancelAccessChanged(): void { this.stopSequence.reset(); }

  private stopFromComposer(): void {
    if (this.composerActionCurrent(SESSION_CANCEL_ENDPOINT)) { this.onStop(); }
  }

  private stopShortcutTurn(): number {
    const snapshot = this.snapshot;
    if (snapshot === undefined || snapshot.sessionId !== this.sessionId || !this.sessionId || !snapshot.running ||
      this.stopping || !this.composerActionCurrent(SESSION_CANCEL_ENDPOINT) ||
      (snapshot.subagent !== undefined && snapshot.subagent.mode !== 'continuable') ||
      this.interactions.some((row: DesktopInteraction): boolean =>
        row.sessionId === this.sessionId && !row.reviewHidden && !row.questionHidden)) { return -1; }
    const turns = snapshot.transcriptTurns;
    const latest = turns[turns.length - 1];
    return latest !== undefined && latest.endSequence < 0 ? latest.startSequence : -1;
  }

  private stopShortcutKey(event: KeyEvent, region: DesktopStopRegion): boolean {
    if (event.keyCode !== KeyCode.KEYCODE_ESCAPE) {
      this.observeStopKey(event);
      return false;
    }
    if (event.type === KeyType.Up) { this.stopSequence.release(event.deviceId); return false; }
    if (event.type !== KeyType.Down) { return false; }
    const turn = this.stopShortcutTurn();
    const composing = region === 'composer' && this.composerComposing();
    const eligible = turn >= 0 && !composing && !this.palette && !this.sessionPanelOverlay &&
      this.sessionPanelDragSection === undefined && this.questionReview() === undefined &&
      !(region === 'transcript' && this.showTrajectory) && !this.stopSequence.hasModifier() && event.metaKey !== 1 &&
      event.getModifierKeyState?.(['Ctrl']) !== true && event.getModifierKeyState?.(['Alt']) !== true &&
      event.getModifierKeyState?.(['Shift']) !== true;
    const target: DesktopStopTarget | undefined = eligible ?
      { sessionId: this.sessionId, turnSequence: turn, region: region } : undefined;
    const stop = this.stopSequence.press(target, event.timestamp, event.deviceId, this.snapshot?.stopSequenceMs);
    if (target === undefined) { return false; }
    event.stopPropagation();
    if (stop) { this.stopFromComposer(); }
    return true;
  }

  private composeEscapePreIme(event: KeyEvent): void {
    if (event.keyCode !== KeyCode.KEYCODE_ESCAPE) { this.observeStopKey(event); }
    else if (event.type === KeyType.Down && (this.composerComposing() || !!this.palette)) {
      this.stopSequence.press(undefined, event.timestamp, event.deviceId);
    } else if (event.type === KeyType.Up) { this.stopSequence.release(event.deviceId); }
  }

  private composerComposing(): boolean {
    return this.composerReady && !!this.composer.controller.getPreviewText()?.value;
  }

  private syncComposerArgumentPreedit(): void {
    if (!this.composerArgumentPreedit && !this.composerDraft.text.startsWith('/')) { return; }
    const composing = this.composerComposing();
    if (this.composerArgumentPreedit !== composing) { this.composerArgumentPreedit = composing; }
  }

  private resetComposerPreeditEnter(): void {
    this.composerPreeditEnterKey = 0;
    this.composerPreeditEnterDevice = -1;
  }

  private resetComposerEnter(): void {
    this.composerEnterPresses.clear();
    this.resetComposerPreeditEnter();
  }

  private isComposerEnter(keyCode: number): boolean {
    return keyCode === KeyCode.KEYCODE_ENTER || keyCode === KeyCode.KEYCODE_NUMPAD_ENTER;
  }

  private releaseComposerEnter(event: KeyEvent): void {
    if (event.type !== KeyType.Up || !this.isComposerEnter(event.keyCode)) { return; }
    this.composerEnterPresses.delete(`${event.deviceId}:${event.keyCode}`);
    if (event.keyCode === this.composerPreeditEnterKey && event.deviceId === this.composerPreeditEnterDevice) {
      this.resetComposerPreeditEnter();
    }
  }

  private composerEnterInPreedit(event: KeyEvent): boolean | undefined {
    if (this.composerComposing()) {
      this.composerPreeditEnterKey = event.keyCode;
      this.composerPreeditEnterDevice = event.deviceId;
      // Let the IME commit its candidate. Ignore repeats of this press after preedit ends.
      return false;
    }
    return event.keyCode === this.composerPreeditEnterKey && event.deviceId === this.composerPreeditEnterDevice ?
      true : undefined;
  }

  private composerSubmitted(event: SubmitEvent): void {
    event.keepEditableState();
    if (this.riskPreset || this.palette === 'model' || this.palette === 'permission') { return; }
    if (!this.composerComposing() && this.composerPreeditEnterKey === 0 && this.composerEnterPresses.size === 0 &&
      this.hasDraft()) { this.handleSend(); }
  }

  private observeStopKey(event: KeyEvent): void {
    if (event.type === KeyType.Down) { this.stopSequence.disarm(); }
    if (STOP_MODIFIER_KEYS.includes(event.keyCode) && (event.type === KeyType.Down || event.type === KeyType.Up)) {
      this.stopSequence.updateModifier(event.deviceId, event.keyCode, event.type === KeyType.Down);
    }
  }

  private transcriptRowCount(): number {
    const snapshot = this.snapshot;
    const inbox = snapshot?.inboxSteering;
    let steering = 0;
    if (inbox !== undefined) {
      for (let index = 0; index < inbox.length; index++) {
        if (inbox[index].inbox === true) { steering++; }
      }
    }
    return this.transcriptRows.length + (snapshot?.submissionEchoes.length ?? 0) + steering +
      (snapshot?.running || snapshot?.runningHolding ? 1 : 0);
  }

  private runningDivider(): boolean {
    if (this.liveBlocks.length > 0 || this.currentPartial().length > 0 || this.currentPreparingTool().length > 0) {
      return true;
    }
    if (this.pendingTranscriptInput) { return false; }
    const last = this.transcriptRows[this.transcriptRows.length - 1];
    return last !== undefined && last.item?.message?.speaker !== Speaker.USER &&
      last.item?.contextMessage?.kind !== 'turn-trigger' && last.item?.questionReply === undefined;
  }

  private canSteerQueue(): boolean {
    const snapshot = this.snapshot;
    return snapshot !== undefined && snapshot.sessionId === this.sessionId && !snapshot.loading && snapshot.running &&
      snapshot.queue.length > 0 && this.composerPromptAllowed && this.subagentCanSend() &&
      !this.hasDraft() && !this.busy && !this.stopping &&
      !this.palette && this.composerControlsVisible();
  }

  /**
   * 与随包 WebUI 的 composer 占位文案一致：plan 模式用 placeholder.plan，
   * 新会话首屏（hero 可见）用 placeholder.hero，其余用 placeholder.default。
   * 见 dsh-client-ui-conversation/src/client/locales.ts 的 'placeholder.*'。
   */
  private composerPlaceholder(): Resource {
    if (this.canSteerQueue()) { return $r('app.string.desktop_composer_steer_queue'); }
    if (this.snapshot?.planMode === true) { return $r('app.string.desktop_composer_plan_placeholder'); }
    return this.showsNewSessionHero() ? $r('app.string.desktop_chat_placeholder_hero') :
      $r('app.string.desktop_chat_placeholder');
  }

  private handleSend(alternateDelivery: boolean = false): void {
    if (this.busy || this.promptSending() || this.stopping || this.snapshot?.loading !== false) { return; }
    const command = commandInvocation(this.draft.text);
    if (command !== undefined && !command.suffix) {
      const choices = commandCandidates(this.snapshot.commands ?? [], '', true);
      const row = resolveDesktopCommand(choices, command.token);
      if (row?.kind === 'file' && (!this.composerFilePickerAvailable() || !this.canReadComposerAttachments())) { return; }
      if (row?.kind === 'file' || row?.kind === 'model' ||
        (row?.kind === 'permission' && this.canOpenPermissionPicker())) {
        if (row.kind !== 'file' && this.attachments.length > 0) {
          this.paletteNoticeKey = 'noAttachments';
          return;
        }
        this.slashToken = activeDesktopSlash(this.draft.text, this.draft.text.trimEnd().length);
        this.paletteDraft = this.draft.text;
        this.query = command.token;
        this.leading = true;
        this.palette = 'commands';
        this.pickPalette(row.name);
        return;
      }
    }
    if (!this.composerActionCurrent(SESSION_PROMPT_ENDPOINT) && !this.composerIntentAllowed) { return; }
    this.dismissedDraft = this.draft.text;
    this.closePalette();
    this.following = true;
    // The page decides: submit now, or record the single waiting intent.
    this.onSend(alternateDelivery);
  }

  private acceptsAttachments(): boolean {
    return !this.busy && this.snapshot?.loading === false;
  }

  private composerAttachmentIntakeAvailable(): boolean {
    return this.composerUploadAllowed && this.acceptsAttachments() && this.snapshot?.sessionId === this.sessionId &&
      this.subagentCanSend() && this.composerControlsVisible();
  }

  private composerFilePickerAvailable(): boolean {
    return this.snapshot?.subagent === undefined && this.composerAttachmentIntakeAvailable();
  }

  private canReadComposerAttachments(): boolean {
    return this.composerAttachmentIntakeAvailable() && this.composerActionCurrent(FILE_UPLOAD_ENDPOINT);
  }

  private composerPasted(event?: PasteEvent): void {
    if (!this.composerReady || !this.sessionId || this.composerSession !== this.sessionId ||
      !this.canReadComposerAttachments() || this.composerComposing() || !desktopClipboardHasAttachments()) { return; }
    if (!desktopClipboardHasText()) { event?.preventDefault?.(); }
    this.onPasteAttachments();
  }

  private composerKey(event: KeyEvent): boolean {
    this.composeEscapePreIme(event);
    this.syncComposerArgumentPreedit();
    this.releaseComposerEnter(event);
    if (this.composerCommandSelected && event.type === KeyType.Down && event.keyCode !== KeyCode.KEYCODE_DEL &&
      event.keyCode !== KeyCode.KEYCODE_FORWARD_DEL && event.keyCode !== KeyCode.KEYCODE_UNKNOWN &&
      !STOP_MODIFIER_KEYS.includes(event.keyCode)) { this.selectComposerCommand(); }
    if (event.type === KeyType.Down && this.isComposerEnter(event.keyCode)) { return this.composerEnter(event); }
    if (this.deleteComposerQuote(event)) { return true; }
    return this.paletteKey(event) || this.recallComposerPrompt(event);
  }

  private composerEnter(event: KeyEvent): boolean {
    const identity = `${event.deviceId}:${event.keyCode}`;
    const control = event.getModifierKeyState?.(['Ctrl']) === true;
    const shift = event.getModifierKeyState?.(['Shift']) === true;
    const meta = event.metaKey === 1;
    if (event.getModifierKeyState?.(['Alt']) === true || (control && meta) || (shift && (control || meta))) {
      this.composerEnterPresses.add(identity);
      return true;
    }
    const preedit = this.composerEnterInPreedit(event);
    if (preedit !== undefined) { return preedit; }
    const repeat = this.composerEnterPresses.has(identity);
    this.composerEnterPresses.add(identity);
    if (shift) {
      const range = this.composer.controller.getSelection();
      const caret = this.composerCaret();
      const start = range?.start !== undefined && range.start >= 0 ?
        desktopDraftWireOffset(this.composerDraft, range.start) : caret;
      const end = range?.end !== undefined && range.end >= 0 ?
        desktopDraftWireOffset(this.composerDraft, range.end) : caret;
      this.closePalette();
      this.replaceComposerRange(this.composerDraft.text, Math.min(start, end), Math.max(start, end), '\n', true);
    } else {
      this.submitComposerEnter(control || meta, repeat);
    }
    return true;
  }

  private recallComposerPrompt(event: KeyEvent): boolean {
    const older = event.keyCode === KeyCode.KEYCODE_DPAD_UP;
    if (event.type !== KeyType.Down || (!older && event.keyCode !== KeyCode.KEYCODE_DPAD_DOWN) ||
      this.palette || this.busy || !this.composerReady || this.composerSession !== this.sessionId ||
      this.attachments.length > 0 ||
      this.draftSessionId !== this.sessionId ||
      this.snapshot?.sessionId !== this.sessionId || this.snapshot?.loading !== false ||
      event.metaKey === 1 || event.getModifierKeyState?.(['Ctrl']) === true ||
      event.getModifierKeyState?.(['Alt']) === true || event.getModifierKeyState?.(['Shift']) === true) { return false; }
    const controller = this.composer.controller;
    const draft = this.composerDraft;
    const selection = controller.getSelection();
    if (selection?.start !== selection?.end || !!controller.getPreviewText()?.value ||
      controller.getCaretOffset() !== desktopDraftEditorOffset(draft, draft.text.length) ||
      (draft.recalledSequence === undefined && draft.text !== '')) { return false; }
    const next = desktopPromptHistoryStep(this.snapshot.transcript, draft.recalledSequence, older);
    if (next === undefined) { return false; }
    const recalled: DesktopComposerDraft = { text: next.text, references: desktopRecalledQuoteReferences(next.text),
      recalledSequence: next.sequence };
    this.dismissedDraft = undefined;
    this.paletteNotice = '';
    this.paletteNoticeKey = '';
    this.renderComposer(recalled);
    this.composerSelectionEnd = recalled.text.length;
    controller.setCaretOffset(this.composerSelectionEnd);
    this.onDraft(this.composerSession, recalled);
    this.refreshSlash();
    return true;
  }

  private dropAttachments(event: DragEvent): void {
    this.attachmentOver = false;
    if (this.canReadComposerAttachments()) {
      try {
        if (this.deliverAttachmentDrop(event.getData(), this.sessionId)) {
          event.setResult(DragResult.DRAG_SUCCESSFUL);
          return;
        }
      } catch (_) {}
      const owner = this.sessionId;
      const host = this.host;
      try {
        event.startDataLoading({ progressIndicator: unifiedDataChannel.ProgressIndicator.NONE,
          dataProgressListener: (progress: unifiedDataChannel.ProgressInfo, data: unifiedDataChannel.UnifiedData | null): void => {
            if (progress.progress === 100 && data !== null && this.host === host) {
              this.deliverAttachmentDrop(data, owner);
            }
          } });
        event.setResult(DragResult.DRAG_SUCCESSFUL);
        return;
      } catch (_) {}
    }
    event.setResult(DragResult.DRAG_FAILED);
  }

  private deliverAttachmentDrop(data: unifiedDataChannel.UnifiedData, owner: string): boolean {
    if (owner !== this.sessionId || !this.canReadComposerAttachments()) { return false; }
    const files = desktopDroppedFiles(data);
    if (files.uris.length === 0 && !files.hasFolder) { return false; }
    this.onDropAttachments(files);
    return true;
  }

  private scrollToReference(rows: DesktopPaletteRow[]): void {
    let offset = 0;
    for (let index = 0; index <= this.highlight; index++) {
      if (index === 0 || rows[index - 1].section !== rows[index].section) { offset += 24; }
      if (index < this.highlight) { offset += 34; }
    }
    const top = this.paletteScroller.currentOffset().yOffset;
    if (offset < top || offset + 34 > top + 244) {
      this.paletteScroller.scrollTo({ xOffset: 0, yOffset: offset < top ? offset : offset + 34 - 244 });
    }
  }

  private paletteKey(event: KeyEvent): boolean {
    if (event.type === KeyType.Up) {
      this.releaseComposerEnter(event);
      return false;
    }
    if (event.type !== KeyType.Down) { return false; }
    if (!this.riskPreset && (this.palette === 'model' || this.palette === 'permission') &&
      this.composerComposing()) {
      return false;
    }
    if (this.palette && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
      if (this.riskPreset) { this.dismissPermissionConsent(); }
      else {
        this.dismissedDraft = this.draft.text;
        this.closePalette();
        this.focusComposer();
      }
      return true;
    }
    if (this.riskPreset) { return false; }
    if ((this.palette === 'model' || this.palette === 'permission') && this.isComposerEnter(event.keyCode)) {
      if (this.composerComposing()) { return false; }
      const identity = `${event.deviceId}:${event.keyCode}`;
      if (this.composerEnterPresses.has(identity)) { return true; }
      this.composerEnterPresses.add(identity);
      if (this.paletteChoiceLoading()) { return true; }
      const enterRows = this.paletteRows();
      const enterItem = this.validPaletteRow(enterRows, this.highlight);
      if (enterItem !== undefined) { this.pickPalette(enterItem.id); }
      return true;
    }
    const triggerTab = event.keyCode === KeyCode.KEYCODE_TAB &&
      (this.palette === 'commands' || this.palette === 'reference' ||
        this.palette === 'model' || this.palette === 'permission');
    if (triggerTab && this.composerComposing()) { return false; }
    if (triggerTab && event.getModifierKeyState?.(['Shift']) === true) {
      this.dismissedDraft = this.draft.text;
      this.closePalette();
      this.focusComposer();
      return true;
    }
    if (triggerTab && this.paletteChoiceLoading()) { return true; }
    const rows = this.palette ? this.paletteRows() : [];
    const up = event.keyCode === KeyCode.KEYCODE_DPAD_UP;
    if (rows.length > 0 && (up || event.keyCode === KeyCode.KEYCODE_DPAD_DOWN)) {
      this.paletteAnchorPending = false;
      this.paletteAnchorLoading = false;
      this.paletteAnchorCatalog = undefined;
      this.paletteAnchorSession = '';
      this.highlight = (this.highlight + (up ? -1 : 1) + rows.length) % rows.length;
      if (this.palette === 'reference') { this.scrollToReference(rows); }
      else { this.paletteScroller.scrollToIndex(this.highlight, false, ScrollAlign.AUTO); }
      return true;
    }
    const item = this.palette === 'model' || this.palette === 'permission' ?
      this.validPaletteRow(rows, this.highlight) : (rows[this.highlight] ?? rows[0]);
    if (!triggerTab || item === undefined) { return false; }
    if (this.palette === 'reference') {
      if (item.id.startsWith('provider:')) { this.pickPalette(item.id); }
      else if (!this.referenceLoading) { this.pickReference(item.id, item.drill === true); }
    } else {
      let loading: boolean = false;
      if (this.palette === 'model') { loading = this.snapshot?.modelsLoading === true; }
      else if (this.palette === 'permission') { loading = this.snapshot?.permissionCatalogLoading === true; }
      else {
        loading = item.id.startsWith('skill:') ? this.snapshot?.skillsLoading === true :
          this.snapshot?.commandLoading === true || (this.query.length > 0 && this.commandSearchLoading);
      }
      if (!loading) { this.pickPalette(item.id); }
    }
    return true;
  }

  private submitComposerEnter(accelerated: boolean, repeat: boolean): void {
    if (this.palette === 'model' || this.palette === 'permission') {
      if (repeat || this.riskPreset || this.paletteChoiceLoading()) { return; }
      const choiceRows = this.paletteRows();
      if (choiceRows.length === 0) { return; }
      const choice = this.validPaletteRow(choiceRows, this.highlight);
      if (choice !== undefined) { this.pickPalette(choice.id); }
      return;
    }
    if ((this.palette === 'reference' && this.referenceLoading) ||
      (this.palette === 'commands' && this.query.length > 0 && this.commandSearchLoading)) { return; }
    const rows = this.palette ? this.paletteRows() : [];
    const item = rows[this.highlight] ?? rows[0];
    if (item !== undefined) { this.pickPalette(item.id); }
    else if (!repeat && accelerated && this.canSteerQueue()) {
      if (this.composerActionCurrent(SESSION_PROMPT_ENDPOINT)) { this.onSteerQueue(); }
    } else if (!repeat && this.hasDraft()) { this.handleSend(accelerated); }
  }

  /** 命令面板要贴合输入卡：优先用 RichEditor 实测宽度，未测到前用卡片的内容宽度上限。 */
  private commandPaletteWidth(): number {
    return this.composerEditorWidth > 0 ? this.composerEditorWidth : this.composerContentWidth();
  }

  @Builder
  private CommandPopup() {
    DesktopCommandPalette({ rows: this.paletteRows(), viewMode: this.palette, filter: this.paletteFilter,
      modelFailures: this.palette === 'model' ? this.snapshot?.modelCatalog?.failures ?? [] : [],
      highlight: this.highlight, scroller: this.paletteScroller, agreed: this.agreed,
      launcher: this.launcherAnchored(),
      hostWidth: this.commandPaletteWidth(),
      riskPreset: this.riskPreset, loading: this.palette === 'reference' ? this.referenceLoading :
        this.palette === 'commands' ? this.snapshot?.commandLoading === true ||
          (this.query.length > 0 && this.commandSearchLoading) ||
          (this.commandLauncherDraft === undefined && this.snapshot?.skillsLoading === true) :
          this.palette === 'permission' ? this.snapshot?.permissionCatalogLoading === true :
            (this.palette === 'model' && this.snapshot?.modelsLoading === true),
      error: this.palette === 'reference' ? this.referenceError : this.palette === 'commands' ?
        this.snapshot?.commandError ?? '' : this.palette === 'permission' ? this.snapshot?.permissionCatalogError ?? '' : '',
      skillError: this.palette === 'commands' && this.commandLauncherDraft === undefined && this.snapshot?.skillError === true,
      crumbs: this.referenceTrail,
      onPick: (id: string): void => { this.pickPalette(id); },
      onDrill: (id: string): void => { this.pickReference(id, true); },
      onCrumb: (text: string): void => { this.drillReference(text); },
      onAgree: (value: boolean): void => { this.agreed = value; },
      onFilter: (value: string): void => {
        this.paletteFilter = value; this.highlight = 0;
        this.paletteAnchorPending = false; this.paletteAnchorLoading = false;
        this.paletteAnchorCatalog = undefined; this.paletteAnchorSession = '';
      },
      onHighlight: (index: number): void => {
        this.paletteAnchorPending = false; this.paletteAnchorLoading = false;
        this.paletteAnchorCatalog = undefined; this.paletteAnchorSession = '';
        if (index >= 0 && this.highlight !== index) { this.highlight = index; }
      },
      onRetry: (): void => {
        if (this.palette === 'permission') { this.snapshot?.loadPermissionCatalog?.(); }
        else if (this.palette === 'reference' && this.referenceToken !== undefined) { this.queryReferences(this.referenceToken); }
        else {
          if (this.snapshot?.commandError) { this.onLoadCommands(); }
          if (this.commandLauncherDraft === undefined && this.snapshot?.skillError) { this.onLoadSkills(); }
        }
      },
      onModelsSettings: (): void => { this.closePalette(); this.onModelsSettings(); },
      onBack: (): void => { this.dismissPermissionConsent(); },
      onKey: (event: KeyEvent): boolean => this.paletteKey(event) })
      .key('desktopCommandPalette-' + this.palette + '-' + (this.launcherChoiceSource ? 'launcher' : 'input') + '-' + this.riskPreset)
  }

  @Builder
  private TeamCommand(row: DesktopCommandRecord, ownerId: string) {
    Column() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          Image($r('app.media.dsh_team_users_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          Text(this.conversationCopy.teamCollaboration).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
          // R27-3：进度/结果文案在更新作用域里现查最新 command（transcriptRowRevision 触发），Button key 只认稳定 command id。
          Text(this.liveTranscriptCommand(ownerId, row).completed < 0 ? this.conversationCopy.running :
            this.liveTranscriptCommand(ownerId, row).outcome === 'error' ?
              (this.liveTranscriptCommand(ownerId, row).text ?
                this.conversationCopy.failedPrefix + this.liveTranscriptCommand(ownerId, row).text.trim().split('\n')[0] :
                this.conversationCopy.failed) :
              this.liveTranscriptCommand(ownerId, row).text || this.conversationCopy.completed)
            .fontSize(Fs.COMPACT).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor(this.liveTranscriptCommand(ownerId, row).outcome === 'error' ?
              $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
          if (this.liveTranscriptCommand(ownerId, row).text &&
            (this.liveTranscriptCommand(ownerId, row).outcome === 'error' ||
              this.liveTranscriptCommand(ownerId, row).text.includes('\n'))) {
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
              .rotate({ angle: this.expandedTeamCommands.includes(row.id) ? 180 : 0 }).accessibilityLevel('no')
          }
        }.width('100%')
      }.key('desktopTeamCommand-' + row.id).width('100%').height(24).padding({ left: 0, right: 0 })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilitySelected(this.expandedTeamCommands.includes(row.id)).onClick((): void => {
          const current = this.liveTranscriptCommand(ownerId, row);
          if (!current.text || (current.outcome !== 'error' && !current.text.includes('\n'))) { return; }
          this.expandedTeamCommands = this.expandedTeamCommands.includes(row.id) ?
            this.expandedTeamCommands.filter((id: string): boolean => id !== row.id) : this.expandedTeamCommands.concat([row.id]);
        }).borderRadius(Radius.M).fontSize(Fs.COMPACT)
      if (this.expandedTeamCommands.includes(row.id)) {
        // 展开体是代码块面：padding 12·16、r16、0.5 l1 边、markdown-code-block 底、11/16 等宽字、
        // 最高 260 内部滚动（TeamCommandRow.module.css:32-44）。
        Scroll() {
          Text(this.liveTranscriptCommand(ownerId, row).text)
            .fontSize(this.typography.codeSize).lineHeight(this.typography.codeSize + 5)
            .fontFamily(this.typography.codeFamily)
            .wordBreak(WordBreak.BREAK_WORD).width('100%').copyOption(CopyOptions.LocalDevice)
            .fontColor(this.liveTranscriptCommand(ownerId, row).outcome === 'error' ?
              $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))
        }.width('100%').constraintSize({ maxHeight: 260 }).align(Alignment.TopStart)
        .fadingEdge(true)
        .scrollable(ScrollDirection.Vertical).scrollBar(BarState.Auto)
        .padding({ left: 16, right: 16, top: 12, bottom: 12 })
        .margin({ left: 4, top: 4, bottom: 4 })
        .borderRadius(Radius.L).border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
        .backgroundColor($r('app.color.markdown_code_block_fill'))
      }
    }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private CommandCard(row: DesktopCommandRecord, ownerId: string) {
    // R55-2 B-01：GenericCommandCard / CommandStatusRow——24px 单行 disclosure，仅多行输出可展开且默认收起。
    Column({ space: 4 }) {
      DesktopCommandStatusHeader({ name: this.liveTranscriptCommand(ownerId, row).name,
        summary: this.liveTranscriptCommand(ownerId, row).completed < 0 ? this.conversationCopy.running : this.commandSummary(ownerId, row),
        failed: this.liveTranscriptCommand(ownerId, row).outcome === 'error', expandable: this.commandExpandable(ownerId, row),
        expanded: this.expandedTranscriptDetails.includes(ownerId), commandId: row.id, bodySize: this.typography.textSize,
        fontFamily: this.typography.textFamily, onToggle: (): void => { if (this.commandExpandable(ownerId, row)) { this.toggleTranscriptDetails(ownerId); } } })
      if (this.expandedTranscriptDetails.includes(ownerId) && this.commandExpandable(ownerId, row)) {
        if (this.liveTranscriptCommand(ownerId, row).text) {
          DesktopCommandOutput({ outputKey: 'desktopCommandOutput-' + ownerId,
            text: this.liveTranscriptCommand(ownerId, row).text, failed: this.liveTranscriptCommand(ownerId, row).outcome === 'error',
            codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily })
        }
      }
    }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() }).alignItems(HorizontalAlign.Start).padding({ top: 2, bottom: 2 })
  }

  private interactionCacheValid: boolean = false;
  private interactionCacheSource?: DesktopInteraction[];
  private interactionCacheVisible: DesktopInteraction[] = [];
  private interactionCacheHidden: DesktopInteraction[] = [];

  private refreshInteractionCache(): void {
    const source = this.interactions;
    if (this.interactionCacheValid && this.interactionCacheSource === source) { return; }
    let chosen: DesktopInteraction | undefined;
    let priority = -1;
    for (const row of source) {
      if (row.reviewHidden || row.questionHidden) { continue; }
      const rank = row.planReview !== undefined ? 2 : row.kind === 'question' ? 1 : 0;
      if (rank >= priority) { chosen = row; priority = rank; }
    }
    this.interactionCacheVisible = chosen === undefined ? [] : [chosen];
    this.interactionCacheHidden = source.filter((row: DesktopInteraction): boolean => row.questionHidden === true);
    this.interactionCacheSource = source;
    this.interactionCacheValid = true;
  }

  private visibleInteraction(): DesktopInteraction[] {
    this.refreshInteractionCache();
    return this.interactionCacheVisible;
  }

  private liveApproval(id: string): DesktopInteraction | undefined {
    const row = this.liveInteraction(id);
    return row?.kind === 'approval' ? row : undefined;
  }

  private liveInteraction(id: string): DesktopInteraction | undefined {
    const session: string | undefined = this.snapshot?.sessionId;
    return session === undefined ? undefined : this.interactions.find((row: DesktopInteraction): boolean =>
      row.id === id && row.sessionId === session);
  }

  private approvalCommand(id: string): string {
    const approval: DesktopInteraction | undefined = this.liveApproval(id);
    if (approval === undefined || approval.callId.length === 0) { return ''; }
    return this.snapshot?.readApprovalCommand?.(approval.callId) ?? '';
  }

  private decideApproval(id: string, allow: boolean): void {
    const approval: DesktopInteraction | undefined = this.liveApproval(id);
    if (approval === undefined || approval.approvalSubmitting === true || this.visibleInteraction()[0]?.id !== id ||
      this.questionReview() !== undefined) {
      return;
    }
    this.onDecision(id, allow);
  }

  private hiddenQuestions(): DesktopInteraction[] {
    this.refreshInteractionCache();
    return this.interactionCacheHidden;
  }

  private questionReview(): DesktopQuestionHistoryRow | undefined {
    const review = this.reviewedQuestion;
    if (review === undefined) { return undefined; }
    const pending = this.visibleInteraction()[0];
    if (pending?.planReview !== undefined ||
      (pending?.kind === 'question' && (pending.presentationOrder ?? 0) > review.openedAfter)) {
      return undefined;
    }
    const row = this.snapshot?.readQuestionHistory?.(review.callId);
    return row?.kind === 'queued' ? undefined : row;
  }

  private setQuestionReviewPage(sessionId: string, callId: string, page: number): void {
    const selection = this.reviewedQuestion;
    const row = this.questionReview();
    if (selection === undefined || row === undefined || row.sessionId !== sessionId || row.callId !== callId ||
      !Number.isInteger(page) || page < 0 || page >= row.questions.length || page === selection.page) { return; }
    this.reviewedQuestion = { callId: selection.callId, openedAfter: selection.openedAfter, page: page };
  }

  private liveToolQuestion(callId: string): DesktopInteraction | undefined {
    return this.interactions.find((row: DesktopInteraction): boolean =>
      !!callId && row.callId === callId && row.sessionId === this.snapshot?.sessionId && row.kind === 'question');
  }

  private questionQueuedSignature(row: DesktopQuestionHistoryRow): string {
    let signature = row.callId + '\u0001' + row.text;
    for (const question of row.questions) {
      signature += '\u0002' + question.id + '\u0003' + question.question + '\u0003' + (question.detail ?? '') +
        '\u0003' + (question.header ?? '') + '\u0003' + (question.multiSelect ? '1' : '0');
      if (question.options !== undefined) {
        for (const option of question.options) {
          signature += '\u0004' + option.label + '\u0005' + (option.description ?? '');
        }
      }
    }
    for (const answer of row.answers) {
      signature += '\u0006' + answer.id + '\u0007' + answer.selected.join('\u0008') + '\u0007' + (answer.custom ?? '');
    }
    return signature;
  }

  private questionToolPanels(group: DesktopProcessGroup): Map<string, DesktopProcessQuestionPanel> | undefined {
    const read = this.snapshot?.readQuestionHistory;
    const session = this.snapshot?.sessionId ?? '';
    const sameOwner = this.questionPanelsOwner === group && this.questionPanelsInteractions === this.interactions &&
      this.questionPanelsSession === session && this.questionPanelsRead === read;
    const ids: string[] = [];
    const queuedRows: Array<DesktopQuestionHistoryRow | undefined> = [];
    const liveRows: Array<DesktopInteraction | undefined> = [];
    let signature = '';
    for (const step of group.steps) {
      if (step.item.toolName !== 'ask_user_question' || step.questionExit !== undefined) { continue; }
      const history = read?.(step.id);
      const live = this.liveToolQuestion(step.id);
      if (live === undefined && history === undefined) { continue; }
      const queued = history?.kind === 'queued' ? history : undefined;
      ids.push(step.id);
      queuedRows.push(queued);
      liveRows.push(live);
      // 内容签名包含面板渲染用到的全部字段；detail() 每次新建行对象但内容不变时仍命中同一份 Map。
      signature += '\u0000' + step.id + '\u0001' + (live === undefined ? '0' : 'L') + '\u0001' +
        (history === undefined ? '' : history.kind) + '\u0001' + (queued === undefined ? '' : this.questionQueuedSignature(queued));
    }
    if (sameOwner && signature === this.questionPanelsSignature) { return this.questionPanelsValue; }
    this.questionPanelsOwner = group;
    this.questionPanelsInteractions = this.interactions;
    this.questionPanelsSession = session;
    this.questionPanelsRead = read;
    this.questionPanelsSignature = signature;
    if (ids.length === 0) {
      this.questionPanelsValue = undefined;
      return undefined;
    }
    const panels: Map<string, DesktopProcessQuestionPanel> = new Map<string, DesktopProcessQuestionPanel>();
    for (let index = 0; index < ids.length; index++) {
      const queued = queuedRows[index];
      panels.set(ids[index], {
        label: queued !== undefined || liveRows[index] === undefined ? $r('app.string.desktop_question_tool_review') :
          $r('app.string.desktop_question_tool_answer'), queued: queued
      });
    }
    this.questionPanelsValue = panels;
    return panels;
  }

  private openToolQuestion(callId: string): boolean {
    const history = this.snapshot?.readQuestionHistory?.(callId);
    if (history?.kind === 'queued') { return false; }
    const live = this.liveToolQuestion(callId);
    if (live !== undefined) {
      this.closePalette();
      this.onQuestionResume(live.id);
      return true;
    }
    if (history === undefined) { return false; }
    this.closePalette();
    // History joins the same priority as ordinary pending questions. Publishing one later takes the seat.
    const openedAfter = this.interactions.reduce((last: number, row: DesktopInteraction): number =>
      Math.max(last, row.presentationOrder ?? 0), 0);
    const previous = this.reviewedQuestion;
    const page = previous !== undefined && previous.callId === callId ? previous.page : 0;
    this.reviewedQuestion = { callId: callId, openedAfter: openedAfter, page: page };
    return true;
  }

  private pendingInteractionChanged(): void {
    this.stopSequence.retain(this.sessionId, this.stopShortcutTurn());
    if (this.palette && this.visibleInteraction().length > 0) { this.closePalette(); }
  }

  @Builder
  private PlanCard(plan: DesktopPlanDocument) {
    // 计划卡：60 高、padding 8·10、gap 10、r16、0.5 l1 边、card-fill 底，hover 换 card-fill-hover
    // （PlanPreview.module.css:2-25）。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 10 }) {
        Stack({ alignContent: Alignment.Center }) {
          Image(desktopFileTypeIcon('plan.md')).width(20).height(20).supportSvg2(true).accessibilityLevel('no')
        }.width(40).height(40).borderRadius(10)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
        .backgroundColor($r('app.color.desktop_card_tile_fill'))
        Column({ space: 2 }) {
          Text(plan.title).fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.conversationCopy.planDocument).fontSize(Fs.CAPTION_XS).lineHeight(16)
            .fontColor($r('sys.color.font_tertiary')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .layoutWeight(1).alignItems(HorizontalAlign.Start)
        // 「打开」是 28 高的胶囊：12/18、padding 4·8、r8、0.5 l3 边、floating-fill 底。
        Text(this.conversationCopy.open).fontSize(Fs.CAPTION).lineHeight(18).height(28).maxLines(1)
          .fontColor($r('sys.color.font_primary')).padding({ left: 8, right: 8, top: 4, bottom: 4 })
          .borderRadius(Radius.S).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .backgroundColor($r('app.color.desktop_workspace_landing_fill'))
      }.width('100%')
    }
    .width('100%').height(60).constraintSize({ maxWidth: this.transcriptContentWidth() })
    .padding({ left: 10, right: 10, top: 8, bottom: 8 }).borderRadius(Radius.L)
    .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
    // PlanCard.tsx:48-49：`aria-label={t('preview.openNamed', { title: plan.title })}`。
    .accessibilityText($r('app.string.desktop_plan_open_named', plan.title))
    .focusBox(desktopFocusBox()).focusOnTouch(false)
    .backgroundColor(this.planCardHover === plan.callId ?
      $r('app.color.desktop_card_fill_hover') : $r('app.color.desktop_card_fill'))
    .onHover((active: boolean): void => {
      if (active) { this.planCardHover = plan.callId; }
      else if (this.planCardHover === plan.callId) { this.planCardHover = ''; }
    })
    .onClick((): void => { this.onPlanPreview(plan); })
  }

  private teamAvailable(): boolean {
    const snapshot = this.snapshot;
    return snapshot?.team !== undefined && snapshot.subagent === undefined &&
      getString(this.sessionSummaryById(snapshot.sessionId)?.raw, 'origin') !== 'subagent';
  }

  private async applyTeamMode(owner: string, enabled: boolean): Promise<void> {
    if (this.teamSaving || !this.teamAvailable() || owner !== this.snapshot?.sessionId ||
      !this.snapshot.teamModelReady) { return; }
    this.teamProblem = '';
    this.teamSaving = true;
    const operation = ++this.teamActionVersion;
    let failed = false;
    let problem: ResourceStr = '';
    try {
      const error = await this.onTeamMode(owner, enabled);
      failed = error.length > 0;
      if (failed) { problem = $r('app.string.desktop_team_save_unconfirmed', error); }
    } catch (_) {
      failed = true;
      problem = $r('app.string.desktop_team_host_unreachable');
    }
    if (operation !== this.teamActionVersion || owner !== this.snapshot?.sessionId) { return; }
    this.teamSaving = false;
    if (failed) {
      this.teamProblem = problem;
      if (this.teamDialogOwner !== owner) {
        this.getUIContext().getPromptAction().showToast({ message: this.teamProblem });
      }
    } else if (this.teamDialogOwner === owner) { this.closeTeamDialog(); }
  }

  private chooseTeamMode(enabled: boolean): void {
    const owner = this.snapshot?.sessionId ?? '';
    if (!owner || this.teamSaving || this.busy || this.snapshot?.team?.enabled === enabled) { return; }
    if (!enabled && this.snapshot?.teamModelUsed) { this.confirmTeamDisable(owner); }
    else { this.applyTeamMode(owner, enabled); }
  }

  /** WebUI Modal Escape 关闭（useModalLayer.ts:73-80）：无修饰 Escape 等同取消，忙碌时忽略、绝不触发禁用确认。 */
  private teamDisableDialogEscape(event: KeyEvent): boolean {
    return desktopDialogEscapeClose(event, (): void => {
      if (!this.teamSaving) { this.dismissTeamDialog(); }
    });
  }

  /** 用户取消/关闭/ESC：只关弹层并归还焦点，不调用 onTeamMode。 */
  private dismissTeamDialog(): void {
    if (this.teamSaving) { return; }
    this.closeTeamDialog();
    setTimeout((): void => {
      if (this.composerCardInteractive() && this.composerReady && this.snapshot?.sessionId === this.sessionId) {
        this.focusComposer();
      }
    }, 0);
  }

  @Builder
  private TeamDisableDialog(owner: string) {
    // WebUI `TeamDisableConfirmation.tsx:59-74`（Modal tone="warning" + footer outline/primary）：
    // Modal.module.css:70-151 —— 卡片底部 24、content↔footer gap 20、header 22/24/12、
    // warning 标题 18 图标（state-warn-primary，顶距 3）与 16/24/500 标题 gap 8、关闭钮 28×28 r8、
    // 标题到正文 12（warning 覆盖 `.header + .body { margin-top: 0 }`）、正文 14/22 secondary、
    // footer 按钮高 36 r12（Button.module.css:11-25,36-66：outline 透明底 + 0.5 l3 描边、primary 主色填充）。
    Column({ space: 20 }) {
      Column({ space: 12 }) {
        Row({ space: 8 }) {
          Row({ space: 8 }) {
            Image($r('app.media.dsh_permission_warning_outline')).width(18).height(18)
              .margin({ top: 3 }).supportSvg2(true).draggable(false)
              .colorFilter($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')
            Text(this.conversationCopy.confirmDisableTeam).fontSize(Fs.TITLE_S).lineHeight(TEAM_DIALOG_TITLE_LINE)
              .fontWeight(FontWeight.Medium).layoutWeight(1)
          }.layoutWeight(1).alignItems(VerticalAlign.Top)
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true)
              .draggable(false).accessibilityLevel('no')
          }.width(28).height(28).padding(0).borderRadius(Radius.S)
            .backgroundColor(this.teamCloseHover && !this.teamSaving ?
              $r('app.color.desktop_surface_hover') : Color.Transparent)
            .accessibilityText(this.conversationCopy.close).enabled(!this.teamSaving)
            .hoverEffect(HoverEffect.None).onHover((active: boolean): void => { this.teamCloseHover = active; })
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .onClick((): void => { this.dismissTeamDialog(); })
        }.width('100%').alignItems(VerticalAlign.Center)
        Text(this.conversationCopy.disableTeamEffect).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)
          .fontColor($r('sys.color.font_secondary'))
        Text(this.conversationCopy.disableTeamCost).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)
          .fontColor($r('sys.color.font_secondary'))
        if (this.teamProblem) { Text(this.teamProblem).key('desktopTeamDisableError').fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('app.color.desktop_state_error_primary')) }
      }.width('100%').padding({ left: 24, right: 24, top: 22 }).alignItems(HorizontalAlign.Start)
      Row({ space: 8 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(this.conversationCopy.cancel).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)
            .fontColor($r('sys.color.font_primary'))
        }
          .key('desktopTeamDisableCancel').defaultFocus(true)
          .height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
          .backgroundColor(this.teamCancelHover && !this.teamSaving ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
          .enabled(!this.teamSaving).opacity(this.teamSaving ? 0.4 : 1)
          .hoverEffect(HoverEffect.None).onHover((active: boolean): void => { this.teamCancelHover = active; })
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.dismissTeamDialog(); }).fontSize(Fs.SECONDARY)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(this.conversationCopy.confirmClose).fontSize(Fs.SECONDARY).lineHeight(TEAM_DIALOG_BODY_LINE)
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }
          .key('desktopTeamDisableConfirm').enabled(!this.teamSaving)
          .height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 }).borderRadius(Radius.M)
          .backgroundColor(this.teamConfirmHover && !this.teamSaving ?
            $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary'))
          .opacity(this.teamSaving ? 0.4 : 1)
          .hoverEffect(HoverEffect.None).onHover((active: boolean): void => { this.teamConfirmHover = active; })
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { if (!this.teamSaving) { this.applyTeamMode(owner, false); } }).fontSize(Fs.SECONDARY)
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24 })
    }.key('desktopTeamDisableDialog').width('100%').padding({ bottom: 24 }).alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText(this.conversationCopy.confirmDisableTeam)
      // 物理键盘 Escape 不会自动关闭 openCustomDialog（PITFALLS 20261216），根节点显式接共享判据。
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.teamDisableDialogEscape(event))
  }

  private async confirmTeamDisable(owner: string): Promise<void> {
    if (this.teamDialogOwner) { return; }
    const version = ++this.teamDialogVersion;
    this.teamDialogOwner = owner;
    this.teamProblem = '';
    const prompt = this.getUIContext().getPromptAction();
    const material = dialogMaterial();
    try {
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.TeamDisableDialog(owner); }, alignment: DialogAlignment.Center,
        width: Math.max(220, Math.min(440, this.paneWidth - 32)),
        autoCancel: true, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => { if (!this.teamSaving) { action.dismiss(); } },
        onDidDisappear: (): void => {
          if (version === this.teamDialogVersion) {
            this.teamDialog = -1;
            this.teamDialogOwner = '';
            this.teamProblem = '';
            this.teamCloseHover = false;
            this.teamCancelHover = false;
            this.teamConfirmHover = false;
            this.teamDialogVersion++;
          }
        }
      });
      if (version === this.teamDialogVersion && owner === this.snapshot?.sessionId) { this.teamDialog = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.teamDialogVersion) {
        this.teamDialogOwner = '';
        prompt.showToast({ message: $r('app.string.desktop_team_dialog_open_failed') });
      }
    }
  }

  private closeTeamDialog(): void {
    const dialog = this.teamDialog;
    this.teamDialog = -1;
    this.teamDialogOwner = '';
    this.teamDialogVersion++;
    this.teamProblem = '';
    this.teamCloseHover = false;
    this.teamCancelHover = false;
    this.teamConfirmHover = false;
    if (dialog >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(dialog); }
  }

  private syncSessionMenuLocale(): void {
    const preference = this.locale;
    const systemLanguages: string[] = desktopSessionMenuExplicit(preference) ? [] :
      i18n.System.getPreferredLanguageList().concat([i18n.System.getSystemLanguage()]);
    const resolved = desktopSessionMenuLocale(preference, systemLanguages);
    this.sessionLocale = resolved;
    this.sessionMenuCopy = desktopSessionMenuCopy(resolved);
    this.conversationCopy = desktopConversationLabels(resolved);
  }

  private sessionMenu(): MenuElement[] {
    const copy = this.sessionMenuCopy;
    const owner = this.snapshot?.sessionId ?? '';
    const host = this.host;
    return [
      { value: copy.copyMarkdown, icon: $r('app.media.dsh_session_copy'),
        enabled: !this.copyingTranscript, action: this.onCopyTranscript },
      { value: copy.download, icon: $r('app.media.dsh_session_download'),
        enabled: !this.exportingLog, action: (): void => {
          if (owner.length === 0 || this.sessionId !== owner || this.snapshot?.sessionId !== owner ||
            this.snapshot?.loading !== false || this.host !== host || this.exportingLog) { return; }
          this.onExportLog(owner);
        } },
      { value: copy.feedback, icon: $r('app.media.dsh_feedback_paper_plane_outline'), enabled: !this.choosingFeedback,
        action: (): void => { this.onSessionFeedback(this.snapshot?.sessionId ?? ''); } }
    ];
  }

  private closeSessionTitleContext(): void {
    this.sessionTitleContextSerial++;
    this.sessionTitleContextOwner = '';
  }

  private openSessionTitleContext(offset: Position): boolean {
    const owner = this.sessionId;
    if (!owner || this.blankHeaderChrome() || this.snapshot?.sessionId !== owner || this.snapshot?.loading !== false ||
      (this.sessionTitleActions.length === 0 && !this.hasSessionOpenInApp())) { return false; }
    if (this.sessionTitleContextOwner === owner) { return true; }
    try { this.getUIContext().getFocusController().requestFocus(this.composerFocusId + '-title'); } catch (_) {}
    this.sessionTitleContextSerial++;
    this.sessionTitleContextOffset = offset;
    this.sessionTitleContextOwner = owner;
    this.sessionOpenInApp?.prepare?.();
    return true;
  }

  private sessionTitleContextMouse(event: MouseEvent): void {
    if (event.button !== MouseButton.Right) { return; }
    if (event.action === MouseAction.Press) { event.stopPropagation(); }
    if (event.action === MouseAction.Release && this.openSessionTitleContext({ x: event.x, y: event.y - this.sessionTitleHeight })) {
      event.stopPropagation();
    }
  }

  private sessionTitleContextKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.metaKey === 1 || event.getModifierKeyState?.(['Alt']) === true ||
      event.getModifierKeyState?.(['Ctrl']) === true) { return false; }
    const plain = event.getModifierKeyState?.(['Shift']) !== true;
    const activate = plain && (event.keyCode === KeyCode.KEYCODE_ENTER || event.keyCode === KeyCode.KEYCODE_NUMPAD_ENTER ||
      event.keyCode === KeyCode.KEYCODE_SPACE);
    const menuKey = event.keyCode === KeyCode.KEYCODE_MENU ||
      (event.keyCode === KeyCode.KEYCODE_F10 && event.getModifierKeyState?.(['Shift']) === true);
    if (!activate && !menuKey) { return false; }
    return this.openSessionTitleContext({ x: 0, y: 0 });
  }

  private sessionTitleContextItems(): MenuElement[] {
    const owner = this.sessionTitleContextOwner;
    const serial = this.sessionTitleContextSerial;
    if (!owner || owner !== this.sessionId || owner !== this.snapshot?.sessionId) { return []; }
    return this.sessionTitleActions.map((item: MenuElement): MenuElement => ({ value: item.value, icon: item.icon,
      symbolIcon: item.symbolIcon, enabled: item.enabled, action: (): void => {
        if (serial === this.sessionTitleContextSerial && owner === this.sessionId && owner === this.snapshot?.sessionId &&
          item.enabled !== false) { item.action(); }
      } }));
  }

  private sessionTitleContextOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomLeft);
    const serial = this.sessionTitleContextSerial;
    options.offset = this.sessionTitleContextOffset;
    options.showInSubWindow = false;
    options.onDisappear = (): void => {
      if (serial === this.sessionTitleContextSerial) { this.sessionTitleContextOwner = ''; }
    };
    return options;
  }

  private hasSessionOpenInApp(): boolean {
    return this.sessionOpenInApp !== undefined;
  }

  private chooseSessionOpenInApp(id: string, rendered: DesktopOpenInAppOption[], owner: string, serial: number): void {
    const descriptor = this.sessionOpenInApp;
    if (descriptor === undefined || descriptor.enabled === false) { return; }
    if (this.sessionTitleContextOwner === '' || owner !== this.sessionId || owner !== this.snapshot?.sessionId ||
      serial !== this.sessionTitleContextSerial ||
      rendered.some((row: DesktopOpenInAppOption): boolean => row.id === id) !== true ||
      descriptor.options.some((row: DesktopOpenInAppOption): boolean => row.id === id) !== true) { return; }
    descriptor.choose(id);
  }

  @Builder
  private SessionTitleContextMenu() {
    Menu() {
      ForEach(this.sessionTitleContextItems(), (item: MenuElement, _index: number): void => {
        MenuItem({ content: item.value, startIcon: item.icon, symbolStartIcon: item.symbolIcon })
          .enabled(item.enabled !== false)
          .onChange((): void => { item.action(); })
      }, (_item: MenuElement, index: number): string => 'desktopSessionTitleContextItem-' + index)
      if (this.sessionOpenInApp !== undefined) {
        MenuItemGroup() {
          MenuItem({ content: this.sessionOpenInApp?.label ?? '', startIcon: $r('app.media.dsh_reference_menu_right_up'), builder: (): void => {
            this.SessionOpenInAppMenu(this.sessionTitleContextOwner, this.sessionTitleContextSerial,
              this.sessionOpenInApp?.options ?? []);
          } })
            .id('desktopSessionTitleOpenInApp').key('desktopSessionTitleOpenInApp')
            .enabled(this.sessionOpenInApp?.enabled === true)
        }
      }
    }
  }

  @Builder
  private SessionOpenInAppMenu(owner: string, serial: number, options: DesktopOpenInAppOption[]) {
    Menu() {
      ForEach(options, (option: DesktopOpenInAppOption): void => {
        MenuItem({ content: option.label, startIcon: option.icon ?? $r('app.media.dsh_reference_menu_right_up') })
          .id('desktopSessionTitleOpenInApp-' + option.id).key('desktopSessionTitleOpenInApp-' + option.id)
          .enabled(this.sessionOpenInApp?.enabled === true)
          .onChange((): void => { this.chooseSessionOpenInApp(option.id, options, owner, serial); })
      }, (option: DesktopOpenInAppOption): string => option.id)
    }
  }

  @Builder
  private ViewTab(label: Resource, trajectory: boolean, key: string) {
    // WebUI 的页签是「文字 + 左右各 10px 点击区」再带一条 2px 下划线（.tab 的 inline padding 10 +
    // active 的 state-business-primary 下划线），没有固定宽度。原生原先按 54/83 写死宽度，
    // 这里改成文字撑开、下划线用按钮自身的底边框，宽度随文案变化（英文页签不会截断）。
    // WebUI `.tab::after { bottom: -1px; height: 2px }`（ConversationRoot.module.css:265-274）相对 25 行
    // 占 y=24..26，向下压住头部 hairline 1px；故文字盒 26（正文 16 + 底内距 8 + 底描边 2）、按钮 26，
    // 行容器仍固定 25，仅指示条向下溢出 1px。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // `.tab` 行高 16px（ConversationRoot.module.css:257），与 13 号字配成紧凑页签。
      // 激活字色与下划线取 `state-business-primary`（ConversationRoot.module.css:276-285 `.tabActive`）。
      // .tab::after 左右各缩进 10px（只盖文字宽）、高 2、圆角 2（ConversationRoot.module.css:265-274）：
      // 下划线画在文字自身底边，按钮只保留左右 10 的点击区。
      Text(label).fontSize(Fs.COMPACT).lineHeight(16).fontWeight(FontWeight.Medium)
        .fontColor(this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary') :
          $r('app.color.desktop_surface_label_tertiary'))
        .height(26).padding({ bottom: 8 })
        .border({ width: { bottom: 2 },
          color: this.showTrajectory === trajectory ? $r('app.color.desktop_state_business_primary') : Color.Transparent,
          radius: { bottomLeft: 2, bottomRight: 2 } })
    }.key(key).height(26).padding({ left: 10, right: 10 }).backgroundColor(Color.Transparent)
      .accessibilityText(label).accessibilitySelected(this.showTrajectory === trajectory).focusOnTouch(false)
      .focusBox(desktopFocusBox())
      .onClick((): void => { this.selectView(trajectory); })
  }

  private selectView(trajectory: boolean): void {
    this.stopSequence.reset();
    this.viewMenuOpen = false;
    if (!this.developerTools) { return; }
    if (trajectory) { this.cancelConversationWidth(); this.closeSessionPanelOverlay(false); }
    // 切换轨迹视图先收回上一轮的插件接管态：新视图的 seat 还没核验，原生托盘先兜底。
    this.trajectoryPluginReady = false;
    this.showTrajectory = trajectory;
    this.updateConversationWidth();
    this.rememberTrajectory(this.sessionId, trajectory);
    if (!trajectory) { this.inspectTrajectoryCall = ''; }
    this.closePalette();
  }

  private inspectToolInTrajectory(call: string): void {
    if (!this.developerTools) { return; }
    this.inspectTrajectoryCall = call;
    this.selectView(true);
  }

  private trajectoryInMenu(): boolean {
    return this.developerTools && !this.embedded && this.onCreatePlugin !== undefined &&
      this.paneWidth > 0 && this.paneWidth < 288;
  }

  private viewMenu(): MenuElement[] {
    const items = desktopPluginEntryItems(this.onBrowsePlugins, this.onCreatePlugin ?? (() => {}));
    if (this.trajectoryInMenu()) {
      items.unshift({ value: $r('app.string.desktop_trace_tab'), action: (): void => { this.selectView(true); } });
    }
    return items;
  }

  private viewMenuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomLeft);
    options.onDisappear = (): void => { if (this.viewMenuOpen) { this.viewMenuOpen = false; } };
    return options;
  }

  /**
   * WebUI 的空白会话头部只留全局导航（ConversationHeader.tsx 的 blank 判定传 hideChrome，
   * 标题行渲染成空行、会话级动作全部收起）。原生对齐：空白会话里标题与 Agent 预设不显示，
   * 头部条带按 .headerBlank 收成 40 高、不画分隔线、不渲染页签行（ConversationRoot.module.css:38-45），
   * 文件和终端等原生工具随右坞展开，空白首页仅保留右坞入口。
   */
  private blankHeaderChrome(): boolean {
    // 右坞嵌入同样按 WebUI .headerBlank 收起标题/页签与工具、收成 40 高且不画线；
    // 只作用于头部，不影响嵌入正文不显示 hero 的既有布局。
    return this.blankSessionTranscript();
  }

  private headerToolsVisible(): boolean {
    return this.embedded || !this.blankHeaderChrome() || this.rightDockOpen || this.pluginToolsOpen;
  }

  private blankSessionTranscript(): boolean {
    if (this.snapshot === undefined) { return false; }
    if (this.snapshot.loading) { return false; }
    if (this.snapshot.running || this.snapshot.runningHolding) { return false; }
    if (this.currentPreparingTool().length > 0) { return false; }
    if (this.liveBlocks.length > 0 || this.partial.length > 0 || this.hostStartupSendNotice !== '') { return false; }
    if (this.historyRowOffset() > 0) { return false; }
    return this.transcriptEmpty;
  }

  private showsNewSessionHero(): boolean {
    if (this.embedded) { return false; }
    return this.blankSessionTranscript();
  }

  // ConversationMainPanel uses the application headline. WebBrand supplies the mark and hides the badge.
  private compactHero(): boolean {
    return (this.heroWindowWidth > 0 ? this.heroWindowWidth : this.transcriptWidth) <= 640;
  }

  @Builder
  private NewSessionHero() {
    Row({ space: this.compactHero() ? 15 : 17 }) {
      Image($r('app.media.logo_dark')).width(this.compactHero() ? 26 : 32).height(this.compactHero() ? 26 : 32)
        .objectFit(ImageFit.Contain).accessibilityLevel('no')
        .visibility(this.composerSeatReady('conversation.hero.brand.mark') ? Visibility.Hidden : Visibility.Visible)
        .onAreaChange((_previous: Area, area: Area): void => {
          this.takeComposerSeatRect('conversation.hero.brand.mark', area);
        })
        .onDisAppear((): void => { this.dropComposerSeatRect('conversation.hero.brand.mark'); })
      Text($r('app.string.desktop_experiment_welcome'))
        .fontSize(this.compactHero() ? 21 : 26).lineHeight(this.compactHero() ? 26 : 32)
        .fontWeight(FontWeight.Medium).fontFamily(this.typography.textFamily)
        .fontColor($r('app.color.desktop_surface_label_primary'))
        .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
    }.key('desktopNewSessionHero').alignItems(VerticalAlign.Center).justifyContent(FlexAlign.Center)
  }

  @Builder
  private HeroWorkspaceRow() {
    Row({ space: 2 }) {
      if (this.heroWorkspace.owner.length > 0) {
        Row() {
          DesktopWorkspacePicker({ snapshot: this.heroWorkspace, selectedTitle: this.heroWorkspaceTitle,
            locale: this.sessionLocale, onPick: this.onHeroWorkspacePick, onAdd: this.onHeroWorkspaceAdd })
        }.constraintSize({ minWidth: 0, maxWidth: '48%' }).flexShrink(1)
          .onAreaChange((_previous: Area, area: Area): void => {
            this.takeComposerSeatRect('conversation.hero.workspace', area);
          })
          .onDisAppear((): void => { this.dropComposerSeatRect('conversation.hero.workspace'); })
      }
      if (this.showAgentPreset()) {
        Row() {
          DesktopAgentPresetPicker({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
            presetId: this.agentPresetId(), editable: this.canSelectAgentPreset(), developerTools: this.developerTools })
        }.constraintSize({ minWidth: 0, maxWidth: 180 }).flexShrink(1)
          .visibility(this.composerSeatReady('conversation.hero.agentPreset') ? Visibility.Hidden : Visibility.Visible)
          .enabled(!this.composerSeatReady('conversation.hero.agentPreset'))
          .accessibilityLevel(this.composerSeatReady('conversation.hero.agentPreset') ? 'no-hide-descendants' : 'auto')
          .onAreaChange((_previous: Area, area: Area): void => {
            this.takeComposerSeatRect('conversation.hero.agentPreset', area);
          })
          .onDisAppear((): void => { this.dropComposerSeatRect('conversation.hero.agentPreset'); })
      }
      if (this.heroOptionsAvailable && (this.pluginCompatible || this.rightDockOpen) && this.snapshot?.sessionId === this.sessionId && this.sessionId.length > 0) {
        Blank().layoutWeight(1)
        // 徽章口径：WebUI `.workspace`（HeroShell.module.css:152-167）min-height 28 / padding 0 8 /
        // radius-sm 8 / 13·20 字重 500，字色 label-primary（:164），hover 铺 `interactive-bg-hover`（:170-176）。
        // ArkUI 的 ButtonAttribute 没有 lineHeight，20 行高落在内部 Text 上（按钮仍是 TEXTUAL 无底色）。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text($r('app.string.desktop_native_plugin_hero_options_title'))
            .fontSize(DESKTOP_TYPE_TABLE).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
          .key('desktopHeroOriginalOptions').accessibilityText($r('app.string.desktop_native_plugin_hero_options_title'))
          .focusOnTouch(false).focusBox(desktopFocusBox())
          // hover 接线紧贴 key 放：check-composer-hover 以 key 取窗口，长注释把接线挤到窗口外会判红。
          .borderRadius(DESKTOP_RADIUS_SM)
          .hoverEffect(HoverEffect.None)
          .backgroundColor(this.hoverPointer && this.hoveredControl === 'heroOptions' ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => { this.controlHover('heroOptions', hovered); })
          .height(28).padding({ left: 8, right: 8 }).constraintSize({ maxWidth: '38%' })
          .onClick((): void => { this.onHeroOptions(this.sessionId); }).fontSize(Fs.COMPACT)
      }
    }.width('100%').constraintSize({ minHeight: 28, maxWidth: this.composerContentWidth() })
      .padding({ left: 4 }).margin({ top: 16 }).alignItems(VerticalAlign.Center)
  }

  @Builder
  private NewSessionHeroStack() {
    Column({ space: 8 }) {
      this.NewSessionHero()
      this.HeroWorkspaceRow()
      this.Composer(false)
    }
    .key('desktopNewSessionComposerStack')
    .width('100%').alignItems(HorizontalAlign.Center)
    .padding({ left: COMPOSER_SIDE_INSET,
      right: COMPOSER_SIDE_INSET + HERO_SCROLL_GUTTER + this.sessionPanelInset(), bottom: 32 })
  }

  // WebUI 的 .header 是「拥有底部分隔线」的整条，页签只是它内部一行（ConversationRoot.module.css:23-31）。
  // 页签在渲染时这条带子的 10+30+10 由头部行承担、25 由页签行承担，分隔线只画在页签行上；
  // 反之头部行自己画线、没有页签行。两处共用这一个布尔，避免叠出两条 hairline。
  // 空白会话走 hideChrome 分支：showTabs = !hideChrome && tabs.length > 1（ConversationSession.tsx:119），
  // 所以空白态不渲染页签行，也就不再需要那条 25 高的占位和只有「对话」的单页签。
  private showsViewTabs(): boolean {
    // 右坞聊天（WebUI `sidebar-chat` 固定 Chat 视图，variant='embedded'）没有视图页签行；
    // 嵌入头部只保留 40/50 高的标题条，不再额外叠 25 高页签行与分隔线。
    return !this.embedded && (this.snapshot?.sessionId ?? '') !== '' && this.developerTools && !this.blankHeaderChrome();
  }

  @Builder
  private ConversationTabs() {
    // WebUI 的 .viewTabs gap 是 32px；原生此前用 13。
    // 高度 25 对齐 `.viewTabs { min-height: 25px }`（同文件:251）；右侧 8 内边距去掉，
    // 由 .header 的 28 右侧内边距统一收边（:29），不改变 More 按钮在行内的位置。
    // WebUI .tabs 列间距 20px、.viewTabs 内间距 32px，二者均 align-items:flex-start
    // （ConversationRoot.module.css:213-240）：页签组与 More 是同级 flex 子项。
    Row({ space: 20 }) {
      Row({ space: 32 }) {
        this.ViewTab($r('app.string.desktop_trace_chat'), false, 'desktopViewChat')
        if (this.developerTools && !this.trajectoryInMenu()) {
          this.ViewTab($r('app.string.desktop_trace_tab'), true, 'desktopViewTrajectory')
        }
      }.alignItems(VerticalAlign.Top)
      if (!this.embedded && this.onCreatePlugin !== undefined) {
        // WebUI 的 .viewsMore 是 22×22、margin-top -3（把 22 盒心对到 16 行高的文字上），
        // ConversationRoot.module.css:291-306；图标色 label-secondary，当前视图在菜单内时取业务蓝，
        // hover 或 aria-expanded=true 铺 interactive-bg-hover。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_ellipsis')).width(13).height(13).supportSvg2(true).draggable(false)
            .colorFilter(this.trajectoryInMenu() && this.showTrajectory ?
              $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_surface_label_secondary'))
            .accessibilityLevel('no')
        }.key('desktopConversationViewsMore').width(22).height(22).padding(0).margin({ top: -3 }).focusOnTouch(false)
          .focusBox(desktopFocusBox())
          .hoverEffect(HoverEffect.None)
          .backgroundColor(this.viewMenuOpen || (this.hoverPointer && this.hoveredControl === 'headerViewsMore') ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => { this.controlHover('headerViewsMore', hovered); })
          .accessibilityText($r('app.string.desktop_plugin_entry_more_views')).enabled(this.snapshot?.loading === false)
          .accessibilitySelected(this.trajectoryInMenu() && this.showTrajectory)
          .onClick((): void => {
            if (this.snapshot?.loading === false) { this.viewMenuOpen = !this.viewMenuOpen; }
          })
          .bindMenu(this.viewMenuOpen, this.viewMenu(), this.viewMenuOptions())
      }
    }.alignItems(VerticalAlign.Top)
    // 页签行不是头部条带的独立一段，而是 .header 的 padding-left 20 之内的 .tabs padding-left 8
    // （ConversationRoot.module.css:29、:237）：文字落在 20 + 8 + 10 = 38，原生此前只补了 20。
    .key('desktopConversationTabs').height(25).width('100%').padding({ left: 28 })
      // 唯一的那条 hairline：只在页签行渲染时由它画（.header 的 border-bottom，:30）。
      .border({ width: { bottom: this.showsViewTabs() ? 0.5 : 0 }, color: $r('app.color.desktop_chrome_divider') })
      // 页签行同属头部整域：让位时一并隐藏（占位保留），分隔线也不会多出一层；隐藏时禁用后代避免 Tab 落入。
      .visibility(this.regionHeaderReplacesNative() ? Visibility.Hidden : Visibility.Visible)
      .enabled(!this.regionHeaderReplacesNative())
      .accessibilityLevel(this.regionHeaderReplacesNative() ? 'no-hide-descendants' : 'auto')
  }

  private transcriptRowKey(row: DesktopTranscriptRow): string {
    const item = row.item;
    if (item === undefined) { return this.sessionId + ':' + row.key; }
    /*
     * R27-3（K24-05）：结构身份只编码稳定字段——会话 id、行/消息/部件 id（row.key，含 turn 级
     * process-disclosure:<turn>、message id、command/cordis 的部件 id）、引用标签与 fileMentions 部件。
     * process.version、旧式 showReasoning/previewReasoning、groupProcess/liveProcessDetail、
     * command.completed 与 cordis 状态都是随时间/交互变化的进度或可交互状态，不再入键；
     * 它们由行内 props/状态（transcriptRowRevision + 行内查表）刷新，键不变 ⇒ LazyForEach
     * 不销毁行，ProcessPane 按钮、推理头展开/折叠钮与回复操作（复制/重试）按钮的焦点与读屏位置保持。
     */
    let referenceKey = '';
    if (item.referenceLabels !== undefined) {
      const cachedReference = this.transcriptReferenceKeyCache?.get(item);
      if (cachedReference !== undefined) {
        referenceKey = cachedReference;
      } else {
        referenceKey = ':ref';
        for (let i = 0; i < item.referenceLabels.length; i++) {
          const label: string = item.referenceLabels[i];
          referenceKey += ':' + label.length + ':' + label;
        }
        this.transcriptReferenceKeyCache?.set(item, referenceKey);
      }
    }
    return this.sessionId + ':' + row.key + referenceKey +
      (item.fileMentions === undefined ? '' : ':' + item.fileMentions.key);
  }

  /**
   * R27-3：行内查表辅助。方法在节点更新作用域里被调用、读取 @State transcriptRowRevision，
   * 因此稳定键行内容就地变化后，依赖它的 props/文案节点会重算并拿到最新 row/item，而节点身份不变。
   */
  private liveTranscriptRow(id: string, fallback: DesktopTranscriptRow): DesktopTranscriptRow {
    if (this.transcriptRowRevision < 0) { return fallback; }
    return this.transcriptLiveRows?.get(id) ?? fallback;
  }

  private liveTranscriptProcess(id: string, fallback: DesktopProcessGroup): DesktopProcessGroup {
    if (this.transcriptRowRevision < 0) { return fallback; }
    return this.transcriptLiveRows?.get(id)?.item?.process ?? fallback;
  }

  private liveTranscriptCommand(id: string, fallback: DesktopCommandRecord): DesktopCommandRecord {
    if (this.transcriptRowRevision < 0) { return fallback; }
    return this.transcriptLiveRows?.get(id)?.item?.command ?? fallback;
  }

  /** R55-2 B-01：GenericCommandCard summary = 运行中标签 → 输出正文（单行省略）→ 失败/完成。 */
  private commandSummary(ownerId: string, row: DesktopCommandRecord): ResourceStr {
    const current = this.liveTranscriptCommand(ownerId, row);
    if (current.text) { return current.text; }
    return current.outcome === 'success' ? this.conversationCopy.done : this.conversationCopy.failedShort;
  }

  /** R55-2 B-01：GenericCommandCard 仅 body = text 含换行时可展开；单行文本只留在 summary。 */
  private commandExpandable(ownerId: string, row: DesktopCommandRecord): boolean {
    return this.liveTranscriptCommand(ownerId, row).text.includes('\n');
  }

  private liveTranscriptCordis(id: string, fallback: DesktopCordisCard): DesktopCordisCard {
    if (this.transcriptRowRevision < 0) { return fallback; }
    return this.transcriptLiveRows?.get(id)?.item?.cordis ?? fallback;
  }

  private liveTranscriptShowReasoning(id: string, fallback: boolean): boolean {
    if (this.transcriptRowRevision < 0) { return fallback; }
    return this.transcriptLiveRows?.get(id)?.showReasoning ?? fallback;
  }

  private liveTranscriptPreviewReasoning(id: string, fallback: boolean): boolean {
    if (this.transcriptRowRevision < 0) { return fallback; }
    return this.transcriptLiveRows?.get(id)?.previewReasoning ?? fallback;
  }

  private liveTranscriptStatus(id: string): DesktopTranscriptItem | undefined {
    if (this.transcriptRowRevision < 0) { return undefined; }
    return this.transcriptStatusRows.get(id);
  }

  private toggleTranscriptDetails(key: string): void {
    this.expandedTranscriptDetails = this.expandedTranscriptDetails.includes(key) ?
      this.expandedTranscriptDetails.filter((id: string): boolean => id !== key) : [...this.expandedTranscriptDetails, key];
  }

  private openTranscriptCompaction(sequence: number): Promise<ResourceStr | undefined> {
    const request = ++this.compactionRequest;
    // The request belongs to the conversation, even if the source row scrolls out of the List cache.
    return this.onOpenCompaction(sequence, (): boolean => request === this.compactionRequest);
  }

  private showAiDisclosure(item: DesktopTranscriptItem): boolean {
    return !this.embedded && item.replyTail !== undefined;
  }

  /**
   * 「原版回复」只在真实会话、非嵌入、已完成尾闩（turn / messageId / endSeq 稳定）时出现。
   * 正文可达条件二选一：回复正文里确有 Markdown 围栏，或会话视图面已有插件注册白名单正文槽
   * （`chatBodySlotCount > 0`）。与「原版卡片」同一套归属校验；count 默认 0，无插件时行为与旧版一致。
   */
  private showsOriginalAssistantRender(item: DesktopTranscriptItem): boolean {
    const tail = item.replyTail;
    return tail !== undefined && this.assistantActionsAvailable && !this.embedded &&
      this.sessionId.length > 0 && tail.messageId.length > 0 && tail.turn >= 0 && tail.endSeq >= 0 &&
      this.snapshot?.sessionId === this.sessionId && this.snapshot?.loading !== true &&
      (this.replyHasMarkdownFence(tail.text) || this.chatBodySlotCount > 0);
  }

  /**
   * 「用户消息前」原版插件扩展：只在真实会话、非嵌入、真实 human prompt、权威 user 消息 id、
   * 合法 turn 且没有继承 / 待发标记时出现。判定只用事件 data.id，合成行 id 不参与。
   */
  private canProjectUserMessage(originalUser: DesktopTranscriptItem | undefined, pendingInbox: boolean): boolean {
    if (originalUser === undefined || pendingInbox || originalUser.inheritedHistory === true ||
      this.snapshot?.coldPaint === true || originalUser.sequence < 0) { return false; }
    const id: string = originalUser.originalUserMessageId ?? '';
    const turn: number = originalUser.turn ?? -1;
    return this.pluginCommandEntryAvailable() && id.length > 0 && turn >= 0 &&
      originalUser.humanPrompt === true;
  }

  private showsOriginalUserBefore(originalUser: DesktopTranscriptItem | undefined, pendingInbox: boolean): boolean {
    return this.userNodeSlotsExact() && this.userNodeSlotNames.includes('conversation.chat.user.before') &&
      this.canProjectUserMessage(originalUser, pendingInbox);
  }

  /**
   * 用户节点子槽点击：复核会话 / 权威 id / turn / seq，
   * 只多带一个精确模式；模式合法性由 Workspace 侧再收一次。
   */
  private openOriginalUserSlot(mode: string, originalUser: DesktopTranscriptItem | undefined,
    pendingInbox: boolean): void {
    if (!this.canProjectUserMessage(originalUser, pendingInbox) || originalUser === undefined) { return; }
    // 点击时复核**该模式自己的**真实注册：族级读数作废（换会话 / 插件停用）或这个子槽没注册，
    // 都不打开失效浮层，气泡保持原样。
    if (!this.userSlotRegistered(mode)) { return; }
    const session: string = this.snapshot?.sessionId ?? '';
    const id: string = originalUser.originalUserMessageId ?? '';
    const turn: number = originalUser.turn ?? -1;
    const seq: number = originalUser.sequence;
    if (session.length === 0 || session !== this.sessionId || id.length === 0 || turn < 0 || seq < 0) { return; }
    this.onOriginalUserSlot(session, mode, id, turn, seq);
  }

  /**
   * 用户节点子槽入口的**逐行**判定：族级真实注册（`conversation-node` 探针上报的
   * `user-node`）+ 该条消息自身内容匹配，两条同时成立才出现这一行。
   *
   * 内容口径与原版 `UserMessageNodeView` 一致：图片子槽只对真实图片附件、内容栈对整段
   * 用户内容（附件或正文）、文本 / 文本节点只对文本正文；没有对应内容时原版也渲染不出
   * 这块槽位。未注册 / 换会话 / 插件停用一律 false，入口不保留。
   */
  private showsOriginalUserSlot(mode: string, originalUser: DesktopTranscriptItem | undefined,
    attachments: DesktopMediaAttachment[], body: string, pendingInbox: boolean): boolean {
    if (!this.canProjectUserMessage(originalUser, pendingInbox)) { return false; }
    // 逐槽精确匹配：只注册了别的子槽时，这一行依然不出现（空态不增加入口）。
    if (!this.userSlotRegistered(mode)) { return false; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) {
      return attachments.some((row: DesktopMediaAttachment): boolean => row.image);
    }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) {
      return attachments.length > 0 || body.length > 0;
    }
    return body.length > 0;
  }

  /**
   * 纯检测正文里是否有 Markdown 围栏：只做一次线性扫描，不切分 / 重建整段消息。
   * 与 desktopHideActionCardFences 同规则跳过 action-card 围栏，避免仅有卡片的回复露出入口。
   */
  private replyHasMarkdownFence(text: string): boolean {
    if (text.indexOf('```') < 0 && text.indexOf('~~~') < 0) { return false; }
    const fence = /^( {0,3})(`{3,}|~{3,})([^\n]*)$/gm;
    let actionCardMarker: string = '';
    let line = fence.exec(text);
    while (line !== null) {
      const marker: string = line[2];
      const info: string = line[3];
      if (actionCardMarker.length > 0) {
        // 卡片围栏内部的所有行都跳过，只有同字符、等长或更长的空 info 闭围栏才结束跳过。
        if (marker.charAt(0) === actionCardMarker.charAt(0) && marker.length >= actionCardMarker.length &&
          info.trim() === '') {
          actionCardMarker = '';
        }
      } else if (!(marker.charAt(0) === '`' && info.includes('`'))) {
        // 合法的 action-card 开围栏只登记 marker，不计入 Markdown 围栏。
        if (/^action-card(?:[^\w-]|$)/i.test(info.trimStart())) {
          actionCardMarker = marker;
        } else {
          return true;
        }
      }
      line = fence.exec(text);
    }
    return false;
  }

  @Builder
  private TranscriptContent(item: DesktopTranscriptItem, row: DesktopTranscriptRow) {
    if (item.questionReply !== undefined) {
      DesktopQuestionHistoryView({ row: this.liveTranscriptStatus(item.id)?.questionReply ?? item.questionReply,
        contentMaxWidth: this.transcriptContentWidth(), bodySize: this.typography.textSize,
        bodyFamily: this.typography.textFamily, locale: this.sessionLocale })
    } else if (item.contextMessage !== undefined) {
      this.ContextMessage(this.liveTranscriptStatus(item.id)?.contextMessage ?? item.contextMessage)
    } else if (item.notice !== undefined) {
      DesktopTranscriptNoticeRow({ notice: this.liveTranscriptStatus(item.id)?.notice ?? item.notice,
        contentMaxWidth: this.transcriptContentWidth(), fontSize: this.typography.textSize,
        secondaryFontSize: desktopSecondaryFontSize(this.typography.textSize),
        codeFamily: this.typography.codeFamily })
    } else if (item.compaction !== undefined) {
      DesktopCompactionRow({ row: this.liveTranscriptStatus(item.id)?.compaction ?? item.compaction,
        previewAvailable: true, bodySize: this.typography.textSize, fontFamily: this.typography.textFamily,
        codeFamily: this.typography.codeFamily,
        expanded: this.expandedTranscriptDetails.includes(item.id), onExpand: (): void => this.toggleTranscriptDetails(item.id),
        onOpenSummary: (sequence: number): Promise<ResourceStr | undefined> => this.openTranscriptCompaction(sequence) })
    } else if (item.plan !== undefined) {
      this.PlanCard(item.plan)
    } else if (item.command !== undefined) {
      // 保留命令行的布局与外层测量，只有已在本行成功渲染的 Web 节点才接管交互。
      Column() {
        if (item.command.name === 'team') { this.TeamCommand(item.command, item.id) }
        else if (item.command.name === 'compact') {
          DesktopCompactionRow({ row: this.compactionCommand(this.liveTranscriptCommand(item.id, item.command)),
            bodySize: this.typography.textSize,
            fontFamily: this.typography.textFamily, codeFamily: this.typography.codeFamily,
            expanded: this.expandedTranscriptDetails.includes(item.id),
            onExpand: (): void => this.toggleTranscriptDetails(item.id) })
        }
        else { this.CommandCard(item.command, item.id) }
      }
      .width('100%')
      .constraintSize({ minHeight: this.projectedNodeHeights.get(this.chatNodeKey('command', item.command.id)) ?? 0 })
      .visibility(this.commandProjected(item.command.id) ? Visibility.Hidden : Visibility.Visible)
      .enabled(!this.commandProjected(item.command.id))
      .hitTestBehavior(this.commandProjected(item.command.id) ? HitTestMode.None : HitTestMode.Default)
      .accessibilityLevel(this.commandProjected(item.command.id) ? 'no-hide-descendants' : 'auto')
    } else if (item.workflow !== undefined) {
      DesktopWorkflowPane({ runId: item.workflow.id, contentMaxWidth: this.transcriptContentWidth(),
        view: this.workflowViews.get(item.id) ?? item.workflow.view, sessionId: this.snapshot?.sessionId ?? '',
        locale: this.sessionLocale, summaries: this.sessionSummaries, onOpen: (child: DesktopSubagentEntry): void => {
          const parent = this.snapshot?.subagent;
          this.onSubagent(child, parent === undefined ? [] : [parent]);
        } })
    } else if (item.replyTail !== undefined) {
      // WebUI 的 turn 尾部栈 gap 是 16px（TurnTailNodeView.module.css:1-5 的 .root）。
      Column({ space: 16 }) {
        if (this.snapshot?.actionCards.has(item.replyTail.turn)) {
          ForEach(this.actionCardForTurn(item.replyTail.turn), (card: DesktopActionCard): void => {
            Column({ space: 8 }) {
              DesktopActionCardPane({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
                card: this.snapshot?.actionCards.get(item.replyTail?.turn ?? -1) ?? card,
                onPlugin: this.onPluginDetails, onWeb: this.onWeb })
              if (this.assistantActionsAvailable && !this.embedded) {
                Button($r('app.string.desktop_chat_r14_original_card'))
                  .key('desktopReplyOriginalCard-' + card.id)
                  .type(ButtonType.Normal)
                  .fontSize(Fs.CAPTION)
                  .height(24)
                  .padding({ left: 8, right: 8 })
                  .fontColor($r('sys.color.font_tertiary'))
                  .backgroundColor(Color.Transparent)
                  .border({ width: 0.5, color: $r('app.color.workspace_border') })
                  .borderRadius(Radius.XS)
                  .focusBox(desktopFocusBox()).focusOnTouch(false)
                  .onClick((): void => {
                    const tail = item.replyTail;
                    const session = this.snapshot?.sessionId ?? '';
                    if (tail !== undefined && session.length > 0 && session === this.sessionId &&
                      this.snapshot?.actionCards.get(tail.turn)?.id === card.id) {
                      this.onOriginalActionCard(session, tail.messageId, tail.turn, tail.endSeq, card.id);
                    }
                  })
              }
            }.alignItems(HorizontalAlign.Start).width('100%')
          }, (card: DesktopActionCard): string => card.id)
        }
        DesktopReplyActions({ messageId: item.replyTail.messageId, scopeId: this.snapshot?.sessionId ?? '',
          contentMaxWidth: this.transcriptContentWidth(), replyMedia: this.replyMedia, bodySize: this.typography.textSize,
          text: desktopHideActionCardFences(item.replyTail.text),
          timestamp: item.replyTail.responseTime, feedbackRows: this.snapshot?.feedbackRows ?? [],
          feedbackLoadFailed: this.snapshot?.feedbackLoadFailed === true,
          turnUsage: item.turnUsage, compactUsage: this.snapshot?.compactUsage === true,
          availableWidth: this.transcriptWidth,
          forkAllowed: this.replyForkAllowed,
          canFork: item.replyTail.lastContentSeq === item.replyTail.messageSeq, forking: this.forking,
          revealOnHover: this.hoverPointer && this.messageReveal.latestReplyId !== item.id,
          messageHovered: this.hoveredRow === item.id || this.touchedActionRow === item.id, locale: this.sessionLocale,
          turn: item.replyTail.turn, endSeq: item.replyTail.endSeq,
          assistantActionsAvailable: this.assistantActionsAvailable && !this.embedded &&
            this.snapshot?.sessionId === this.sessionId && this.snapshot?.loading !== true,
          onAssistantActions: (sessionId: string, messageId: string, turn: number, endSeq: number): void => {
            if (this.snapshot?.sessionId !== sessionId) { return; }
            this.onAssistantActions(sessionId, messageId, turn, endSeq);
          },
          onFork: (): void => { this.onFork(this.sessionId, item.replyTail?.endSeq ?? -1); },
          choosing: this.choosingFeedback, onWarm: (): void => { this.onWarmFeedback(this.sessionId); },
          onRating: (messageId: string, rating: DesktopRating): Promise<DesktopRatingFailure> =>
            this.onReplyRating(this.sessionId, messageId, rating) })
        if (this.showsOriginalAssistantRender(item)) {
          Button($r('app.string.desktop_reply_original_render'))
            .key('desktopOpenOriginalAssistantRender-' + (item.replyTail?.messageId ?? ''))
            .type(ButtonType.Normal)
            .fontSize(Fs.CAPTION)
            .height(24)
            .padding({ left: 8, right: 8 })
            .fontColor($r('sys.color.font_tertiary'))
            .backgroundColor(Color.Transparent)
            .border({ width: 0.5, color: $r('app.color.workspace_border') })
            .borderRadius(Radius.XS)
            .alignSelf(ItemAlign.Start)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => {
              const tail = item.replyTail;
              const session = this.snapshot?.sessionId ?? '';
              if (tail !== undefined && session.length > 0 && session === this.sessionId &&
                this.showsOriginalAssistantRender(item)) {
                this.onOriginalAssistantRender(session, tail.messageId, tail.turn, tail.endSeq);
              }
            })
        }
        if (this.showAiDisclosure(item)) {
          Text($r('app.string.desktop_ai_disclosure'))
            .key('desktopAiDisclosure-' + (item.replyTail?.messageId ?? ''))
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
            .height(16)
            .accessibilityText($r('app.string.desktop_ai_disclosure'))
            .alignSelf(ItemAlign.Start)
        }
      }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() })
        .onHover((active: boolean): void => { this.hoverRow(item.id, active); })
        .onTouch((event: TouchEvent): void => { this.revealRowOnTouch(item.id, event); })
        .parallelGesture(TapGesture().allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onAction((): void => { if (this.touchedActionRow !== item.id) { this.touchedActionRow = item.id; } }))
    } else if (item.inheritedHistory === true) {
      // WebUI MessageItem.module.css：`.inheritedHistoryRow` gap 12 / padding 2 0 20；
      // 发丝线 flex 1 1 0 / min-width 16 / border-l2，caption 内 gap 6、tertiary，label 单行省略。
      Row({ space: 12 }) {
        Divider().layoutWeight(1).constraintSize({ minWidth: 16 })
          .strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.desktop_hairline_l2'))
        Row({ space: 6 }) {
          Image($r('app.media.dsh_session_branch_outline'))
            .width(14 + desktopContentFontDelta(this.typography.textSize))
            .height(14 + desktopContentFontDelta(this.typography.textSize))
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
          Text(this.conversationCopy.inheritedHistory).key('desktopInheritedHistory')
            .fontSize(desktopSecondaryFontSize(this.typography.textSize))
            .lineHeight(24 + desktopContentFontDelta(this.typography.textSize))
            .fontColor($r('app.color.desktop_surface_label_tertiary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
        }.constraintSize({ minWidth: 0 }).flexShrink(1).alignItems(VerticalAlign.Center)
        Divider().layoutWeight(1).constraintSize({ minWidth: 16 })
          .strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.desktop_hairline_l2'))
      }.width('100%').padding({ top: 2, bottom: 20 })
        .constraintSize({ maxWidth: this.transcriptContentWidth() })
    } else if (item.message !== undefined) {
      this.Message(item.message, item.attachments ?? [], item.referenceLabels ?? [],
        row.showReasoning, row.previewReasoning, item.userCopyText ?? '', item.interrupted === true, item.fileMentions,
        item.assistantBlocks, false, item, this.sessionId)
    } else if (item.artifacts !== undefined) {
      DesktopArtifactsPane({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
        directory: this.snapshot?.workingDirectory ?? this.sessionDirectory,
        canAddReference: this.subagentCanSend() && this.acceptsAttachments() && this.composerControlsVisible(),
        contentMaxWidth: this.transcriptContentWidth(),
        artifacts: this.liveTranscriptRow(item.id, row).item?.artifacts ?? item.artifacts,
        locale: this.sessionLocale, codeFamily: this.typography.codeFamily,
        onFile: this.onArtifactFile, onFileAction: this.onArtifactAction,
        onReferenceAction: (owner: string, action: DesktopReferenceAction, path: string, name: string): void => {
          if (owner === this.sessionId && owner === this.snapshot?.sessionId && !this.showTrajectory) {
            this.onReferenceFileAction(action, path, name);
          }
        },
        onReview: this.onChanges })
    } else if (item.cordis !== undefined) {
      DesktopCordisCardView({ runtime: this.cordis, card: this.liveTranscriptCordis(item.id, item.cordis),
        contentMaxWidth: this.transcriptContentWidth(), sessionId: this.snapshot?.sessionId ?? '',
        codeSize: this.typography.codeSize,
        codeFamily: this.typography.codeFamily, inspectAvailable: this.developerTools,
        onInspect: (call: string): void => { this.inspectToolInTrajectory(call); },
        onWeb: this.onCordisWeb })
    } else if (item.process !== undefined) {
      DesktopProcessPane({ group: this.liveTranscriptProcess(item.id, item.process),
        grouped: this.liveTranscriptRow(item.id, row).groupProcess,
        liveProcessDetail: this.liveTranscriptRow(item.id, row).liveProcessDetail,
        projectedNodeKeys: this.projectedNodeKeys, projectedNodeHeights: this.projectedNodeHeights,
        contentMaxWidth: this.transcriptContentWidth(), expanded: this.expandedProcesses.includes(item.id),
        questionPanels: this.questionToolPanels(this.liveTranscriptProcess(item.id, item.process)),
        expandedSkills: this.expandedSkills, skillInspection: this.developerTools,
        bodySize: this.typography.textSize, bodyFamily: this.typography.textFamily,
        codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily, timelineDecimals: this.timelineDecimals,
        inspected: this.inspectedTool, onFile: this.onArtifactFile,
        onSkillToggle: (id: string): void => {
          this.expandedSkills = this.expandedSkills.includes(id) ?
            this.expandedSkills.filter((active: string): boolean => active !== id) : [...this.expandedSkills, id];
        },
        onSkillInspect: (id: string): void => { this.inspectToolInTrajectory(id); },
        onTimelineReceipt: (tree: string, task: string): void => {
          this.onTimelineReceipt(this.snapshot?.sessionId ?? '', tree, task);
        },
        onOpenQuestion: (id: string): boolean => this.openToolQuestion(id),
        onToggle: (): void => {
          this.expandedProcesses = this.expandedProcesses.includes(item.id) ?
            this.expandedProcesses.filter((id: string): boolean => id !== item.id) : [...this.expandedProcesses, item.id];
        },
        onInspect: (id: string): void => {
          if (this.projectedNodeKeys.includes(this.chatNodeKey('tool-call', id))) { return; }
          this.inspectedTool = this.inspectedTool === id ? '' : id;
        },
        // 工具族按**具体 tool call** 的步骤级 onAreaChange 记录矩形（折叠 / 展开 / 复用都收敛到这里）。
        onStepAreaChange: (callId: string, x: number, y: number, width: number, height: number,
          clipTop?: number, clipBottom?: number): void => {
          this.recordNodeLaneStepRect(callId, x, y, width, height, clipTop, clipBottom);
        } })
    }
  }

  @Builder
  private ContextMessage(context: DesktopContextMessage) {
    if (context.kind === 'turn-trigger') {
      DesktopTurnTriggerRow({ row: context, typography: this.typography, contentMaxWidth: this.transcriptContentWidth() })
    } else {
      DesktopContextMessageRow({ row: context, bodySize: this.typography.textSize, textFamily: this.typography.textFamily,
        codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily,
        open: this.expandedTranscriptDetails.includes('context:' + context.id),
        onExpand: (): void => this.toggleTranscriptDetails('context:' + context.id) })
    }
  }

  private compactionCommand(command: DesktopCommandRecord): DesktopCompactionInfo {
    const running = command.completed < 0;
    const failed = !running && command.outcome !== 'success';
    return { id: 'manual:' + command.id, commandId: command.id, sequence: command.sequence,
      status: running ? 'running' : 'ended', error: failed ? command.text : undefined,
      fallbackSummary: !running && !failed ? command.text : undefined };
  }

  private submissionRows(placement: 'transcript' | 'steering'): DesktopSubmissionEcho[] {
    if (placement === 'steering' && this.snapshot?.inboxSteering !== undefined) { return this.snapshot.inboxSteering; }
    return this.snapshot?.submissionEchoes.filter((echo: DesktopSubmissionEcho): boolean => echo.placement === placement) ?? [];
  }

  @Builder
  private SubmissionRows(placement: 'transcript' | 'steering') {
    ForEach(this.submissionRows(placement),
      (echo: DesktopSubmissionEcho): void => {
        ListItem() {
          Row() {
            this.Message(echo.message, echo.attachments, [], false, false, echo.message.body, false,
              undefined, undefined, echo.inbox === true)
          }
            .width('100%').justifyContent(FlexAlign.Center)
        }.key(echo.inbox === true ? 'desktopPendingSteering-' + echo.message.id : 'desktopSubmissionEcho-' + echo.requestId)
      }, (echo: DesktopSubmissionEcho): string => echo.inbox === true ? echo.message.id : echo.requestId)
  }

  private reasoningPreview(text: string, running: boolean): string {
    if (!running) { return text.split('\n', 1)[0].replaceAll('**', ''); }
    const separator = /\r?\n(?:[\t ]*\r?\n)+/g;
    let start = 0;
    let summary = '';
    for (let next = separator.exec(text); ; next = separator.exec(text)) {
      const newline = text.indexOf('\n', start);
      if (newline !== -1 && (next === null || newline <= next.index + next[0].indexOf('\n'))) {
        const candidate = text.slice(start, newline).trim();
        if (candidate.length > 0) { summary = candidate; }
      }
      if (next === null) { return summary.replaceAll('**', ''); }
      start = next.index + next[0].length;
    }
  }

  private liveBlockByIndex(index: number): DesktopLiveAssistantBlock | undefined {
    const blocks: DesktopLiveAssistantBlock[] = this.liveBlocks;
    if (this.liveBlockCacheSource !== blocks) {
      this.liveBlockCacheSource = blocks;
      this.liveBlockCache.clear();
      for (let i = 0; i < blocks.length; i++) {
        const block: DesktopLiveAssistantBlock = blocks[i];
        if (!this.liveBlockCache.has(block.index)) {
          this.liveBlockCache.set(block.index, block);
        }
      }
    }
    return this.liveBlockCache.get(index);
  }

  private liveBlockText(index: number): string {
    return this.liveBlockByIndex(index)?.text ?? '';
  }

  private liveBlockRunning(index: number): boolean {
    return this.liveBlockByIndex(index)?.running ?? false;
  }

  /**
   * The waiting line for a send that raced the host boot. It is drawn inside the
   * same live ListItem the real reply uses, never as a page-wide banner.
   */
  @Builder
  private HostStartupSendRow() {
    Row({ space: 8 }) {
      LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
      Text(this.hostStartupSendNotice).fontSize(this.typography.textSize)
        .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
        .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      if (this.sendCancelVisible) {
        Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopComposerSendCancel').height(26).fontSize(Fs.CAPTION).focusOnTouch(false).focusBox(desktopFocusBox())
          .onClick((): void => { this.onSendCancel(); })
      }
    }
    .key('desktopHostStartupSendRow').width('100%')
    .padding({ left: 7, top: 2, bottom: 2 })
    .alignItems(VerticalAlign.Center)
  }

  private liveReasoningPreview(index: number): string {
    const running = this.liveBlockRunning(index);
    return running || this.snapshot?.transcriptPolicy.settledReasoningPreview ?
      this.reasoningPreview(this.liveBlockText(index), running) : '';
  }

  private reasoningIndent(): number {
    return 22 + this.typography.textSize - 14;
  }

  @Builder
  private SettledReasoning(item: TrajectoryItem, text: string, index: number, preview: boolean) {
    if (text.trim()) {
      Column() {
        DesktopReasoningStickyHeader({ rowKey: 'desktopReasoning-' + this.assistantBlockKey(item.id, index),
          previewKey: 'desktopReasoningPreview-' + this.assistantBlockKey(item.id, index),
          preview: (index < 0 ? this.liveTranscriptPreviewReasoning(item.id, preview) :
            ((this.assistantReasoningFlags.get(item.id) ?? 0) & 2) !== 0) ?
            this.reasoningPreview(text, false) : '', expanded: this.expandedReasoning.get(item.id)?.includes(index) ?? false,
          bodySize: this.typography.textSize, bodyFamily: this.typography.textFamily,
          groupId: this.reasoningStickyScroll.groupId('desktopReasoning-' + this.assistantBlockKey(item.id, index)),
          observeScroll: this.reasoningStickyScroll.observe, onToggle: (): void => this.toggleReasoning(item.id, index) })
        if (this.expandedReasoning.get(item.id)?.includes(index)) {
          Column() {
            DesktopReasoningBody({ text: text, onLink: this.onLink, typography: this.typography,
              host: this.host, sessionId: this.sessionId, directory: this.sessionDirectory,
              quoteOwner: this.assistantQuoteOwner(item),
              quoteSourceKey: 'desktopAssistantQuoteReasoning-' + this.assistantBlockKey(item.id, index),
              canQuote: (owner: string): boolean => this.canInsertTranscriptQuote(owner),
              onQuote: (owner: string, excerpt: string): boolean => this.insertTranscriptQuote(owner, excerpt) })
          }.key('desktopAssistantReasoningBody-' + this.assistantBlockKey(item.id, index)).width('100%')
            .padding({ left: this.reasoningIndent(), top: 4, bottom: 4 })
        }
      }.id(this.reasoningStickyScroll.groupId('desktopReasoning-' + this.assistantBlockKey(item.id, index)))
        .width('100%').alignItems(HorizontalAlign.Start)
        .onSizeChange((): void => this.refreshReasoningGeometry('desktopReasoning-' + this.assistantBlockKey(item.id, index)))
        .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
          this.reasoningGeometryVisible('desktopReasoning-' + this.assistantBlockKey(item.id, index), visible && ratio > 0);
        })
    }
  }

  private assistantBlockKey(id: string, index: number): string {
    return index < 0 ? id : `${id}-${index}`;
  }

  private assistantTextKey(id: string, index: number, blocks: DesktopSettledAssistantBlock[]): string {
    return blocks.some((block: DesktopSettledAssistantBlock): boolean => block.kind === 'text' && block.index !== index) ?
      this.assistantBlockKey(id, index) : id;
  }

  private assistantLinkFocusScope(item: TrajectoryItem, quoteKey: string): string {
    const owner = this.settledLinkFocusOwner;
    if (!owner || owner !== this.sessionId || this.snapshot?.sessionId !== owner ||
      this.snapshot?.loading !== false || item.speaker !== Speaker.ASSISTANT || !item.id || !quoteKey) {
      return '';
    }
    if (this.embedded) {
      const occurrence = this.settledLinkFocusOccurrence;
      if (!occurrence || this.onSettledKeyboardLink === undefined || this.snapshot?.subagent !== undefined) { return ''; }
      return 'desktopDockAssistantReplyLink-' + JSON.stringify([occurrence, owner, item.id, quoteKey]);
    }
    return 'desktopAssistantReplyLink-' + JSON.stringify([owner, item.id, quoteKey]);
  }

  @Builder
  private AssistantText(item: TrajectoryItem, text: string, quoteKey: string, fileMentions?: DesktopReplyFileVocabulary) {
    MarkdownRenderer({ text: text, onLink: this.onLink, typography: this.typography,
      previewLinkFocusScope: this.assistantLinkFocusScope(item, quoteKey),
      onKeyboardLink: this.embedded ? this.onSettledKeyboardLink : undefined,
      assetHost: this.host, assetSessionId: this.sessionId, assetDirectory: this.sessionDirectory,
      replyFileMentions: fileMentions, canAddFileMention: this.acceptsAttachments(),
      onFileMention: (owner: string, path: string): void => {
        if (owner && owner === this.sessionId && this.snapshot?.sessionId === owner) {
          this.onArtifactFile(path, desktopFileName(path));
        }
      },
      onFileMentionAction: (owner: string, action: DesktopReferenceAction, path: string): void => {
        if (owner && owner === this.sessionId && this.snapshot?.sessionId === owner) {
          this.onReferenceFileAction(action, path, desktopFileName(path));
        }
      },
      quoteOwner: this.assistantQuoteOwner(item), quoteSourceKey: 'desktopAssistantQuoteSource-' + quoteKey,
      canQuote: (owner: string): boolean => this.canInsertTranscriptQuote(owner),
      onQuote: (owner: string, excerpt: string): boolean => this.insertTranscriptQuote(owner, excerpt) })
  }

  @Builder
  private SettledResponseBlock(item: TrajectoryItem, block: DesktopSettledAssistantBlock,
    blocks: DesktopSettledAssistantBlock[], fileMentions?: DesktopReplyFileVocabulary) {
    if (block.kind === 'text' && block.text.trim()) {
      Column() {
        this.AssistantText(item, block.text, this.assistantTextKey(item.id, block.index, blocks), fileMentions)
      }.key('desktopAssistantText-' + this.assistantBlockKey(item.id, block.index)).width('100%')
    } else if (block.kind === 'images' && block.images !== undefined) {
      Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start,
        space: { main: LengthMetrics.vp(10), cross: LengthMetrics.vp(10) } }) {
        ForEach(block.images, (picture: DesktopSettledAssistantImage): void => {
          DesktopAttachmentThumbnail({ attachment: picture.attachment, sessionId: this.sessionId, host: this.host,
            maxEdge: (block.images?.length ?? 0) > 1 ? 64 : 240,
            messageGallery: (block.images?.length ?? 0) > 1 ? 'tile' : 'single',
            nodeKey: 'desktopAssistantImage-' + this.assistantBlockKey(item.id, picture.index), onOpen: this.onOpenImage,
            retainsDragOwner: (id: string): boolean => this.sessionId === id && this.snapshot?.sessionId === id })
        }, (picture: DesktopSettledAssistantImage): string => String(picture.index))
      }.key('desktopAssistantImages-' + this.assistantBlockKey(item.id, block.index)).width('100%')
    } else if (block.kind === 'other') {
      DesktopContextUnknownBlock({ nodeKey: 'desktopAssistantUnknown-' + this.assistantBlockKey(item.id, block.index),
        block: block.payload, codeSize: this.typography.codeSize, codeFamily: this.typography.codeFamily })
    }
  }

  @Builder
  private LiveReasoning(index: number) {
    Column() {
      DesktopReasoningStickyHeader({ rowKey: 'desktopConversationLiveReasoningToggle-' + index,
        previewKey: 'desktopConversationLiveReasoningPreview-' + index, preview: this.liveReasoningPreview(index),
        expanded: this.expandedLiveReasoning.includes(index), running: this.liveBlockRunning(index),
        bodySize: this.typography.textSize, bodyFamily: this.typography.textFamily,
        groupId: this.reasoningStickyScroll.groupId('desktopConversationLiveReasoningToggle-' + index),
        observeScroll: this.reasoningStickyScroll.observe, onToggle: (): void => {
          this.expandedLiveReasoning = this.expandedLiveReasoning.includes(index) ?
            this.expandedLiveReasoning.filter((value: number): boolean => value !== index) :
            [...this.expandedLiveReasoning, index];
        } })
      if (this.expandedLiveReasoning.includes(index)) {
        Column() {
          DesktopReasoningBody({ text: this.liveBlockText(index), running: this.liveBlockRunning(index),
            typography: this.typography, host: this.host, sessionId: this.sessionId,
            directory: this.sessionDirectory, onLink: this.onLink })
        }.key('desktopConversationLiveReasoningBody-' + index).width('100%')
          .padding({ left: this.reasoningIndent(), top: 4, bottom: 4 })
      }
    }.key('desktopConversationLiveReasoning-' + index)
      .id(this.reasoningStickyScroll.groupId('desktopConversationLiveReasoningToggle-' + index))
      .width('100%').alignItems(HorizontalAlign.Start)
      .onSizeChange((): void => this.refreshReasoningGeometry('desktopConversationLiveReasoningToggle-' + index))
      .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
        this.reasoningGeometryVisible('desktopConversationLiveReasoningToggle-' + index, visible && ratio > 0);
      })
  }

  private refreshReasoningGeometry(rowKey: string): void {
    this.reasoningStickyScroll.refreshGroup(this.getUIContext(), this.reasoningStickyScroll.groupId(rowKey));
  }

  private reasoningGeometryVisible(rowKey: string, visible: boolean): void {
    this.reasoningStickyScroll.setVisible(this.getUIContext(), this.reasoningStickyScroll.groupId(rowKey), visible);
  }

  /** 只登记主区正式用户行。嵌入会话、冷启动预览和待发回显不能与主区共用锚点。 */
  private userSlotLayoutId(originalUser: DesktopTranscriptItem | undefined, pendingInbox: boolean): string {
    if (this.embedded || pendingInbox || originalUser === undefined || originalUser.humanPrompt !== true ||
      originalUser.inheritedHistory === true || originalUser.message?.speaker !== Speaker.USER ||
      (originalUser.originalUserMessageId ?? '').length === 0 || (originalUser.turn ?? -1) < 0 ||
      originalUser.sequence < 0) { return ''; }
    return originalUser.message.id;
  }

  private userActionsTarget(original: DesktopTranscriptItem | undefined, pending: boolean): string {
    if (!this.userSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS) || original === undefined ||
      !this.canProjectUserMessage(original, pending) ||
      this.userSlotLayoutId(original, pending).length === 0) { return ''; }
    return desktopNativePluginAssistantTargetJson(original.originalUserMessageId ?? '', original.turn ?? -1,
      original.sequence);
  }

  private userSlotProjected(anchorId: string, kind: string): boolean {
    const slot = this.userSlotProjection;
    if (slot === undefined || this.embedded || anchorId.length === 0 || slot.anchorId !== anchorId ||
      slot.session.length === 0 || slot.session !== this.sessionId || slot.session !== this.snapshot?.sessionId ||
      !(slot.width > 0) || !(slot.height > 0)) { return false; }
    if (kind === 'images') { return slot.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES; }
    if (kind === 'content') { return slot.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT; }
    return kind === 'bubble' && (slot.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT ||
      slot.mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE);
  }

  private userSlotMinWidth(anchorId: string, kind: string): number {
    return this.userSlotProjected(anchorId, kind) ?
      Math.min(this.userBubbleMaxWidth(), this.userSlotProjection?.width ?? 0) : 0;
  }

  private userSlotMinHeight(anchorId: string, kind: string): number {
    return this.userSlotProjected(anchorId, kind) ? Math.min(720, this.userSlotProjection?.height ?? 0) : 0;
  }

  private userSlotAreaChanged(anchorId: string, kind: string): void {
    if (this.userSlotProjected(anchorId, kind)) { this.onTranscriptScroll(); }
  }

  @Builder
  private UserAttachments(item: TrajectoryItem, attachments: DesktopMediaAttachment[], multipleImages: boolean,
    anchorId: string) {
    // 附件统一 8 间距（UserContent.tsx:23-45 全部直接子项走 .attachmentRow gap 8），不再逐项加 margin。
    Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End,
      space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
      ForEach(attachments, (row: DesktopMediaAttachment, index: number): void => {
        Row() {
          if (row.image) {
            // 用户消息图片走消息相册：单图 240（clamp .25–4）、多图 64 瓦片（UserContent.tsx:26-31、
            // MessageImage.tsx:36-48、MessageImage.module.css:18-44），与助手图片一致。
            DesktopAttachmentThumbnail({ attachment: row, sessionId: this.sessionId, host: this.host,
              maxEdge: multipleImages ? 64 : 240,
              messageGallery: multipleImages ? 'tile' : 'single',
              nodeKey: 'desktopHistoryImage-' + item.id + '-' + index, onOpen: this.onOpenImage,
              retainsDragOwner: (id: string): boolean => this.sessionId === id && this.snapshot?.sessionId === id })
          } else {
            DesktopMessageFileCard({ filename: row.name, bytes: row.bytes,
              nodeKey: 'desktopMessageFile-' + item.id + '-' + index })
          }
        }
      }, (row: DesktopMediaAttachment, index: number): string =>
        // key 带上瓦片/单图形态：纯单图转混合附件时强制重建缩略图，避免沿用旧 maxEdge。
        (multipleImages ? 'tile' : 'single') + ':' + row.id + ':' + index)
    }.width('100%').constraintSize({ maxWidth: this.userBubbleMaxWidth(),
      minHeight: this.userSlotMinHeight(anchorId, 'images') })
      .visibility(this.userSlotProjected(anchorId, 'images') ? Visibility.Hidden : Visibility.Visible)
      .enabled(!this.userSlotProjected(anchorId, 'images'))
      .hitTestBehavior(this.userSlotProjected(anchorId, 'images') ? HitTestMode.None : HitTestMode.Default)
      .accessibilityLevel(this.userSlotProjected(anchorId, 'images') ? 'no-hide-descendants' : 'auto')
      .onAreaChange((): void => { this.userSlotAreaChanged(anchorId, 'images'); })
      // 图片族锚点：与文本气泡分开登记，user-images 只覆盖真实图片网格。
      .id(anchorId.length > 0 ? desktopUserSlotImagesNodeId(anchorId) : '')
  }

  /** Message 行内引用渲染门禁：与旧内联条件等价；正文扫描按事件载荷实例缓存。 */
  private messageNeedsReferenceBody(item: TrajectoryItem, referenceLabels: string[]): boolean {
    if (referenceLabels.length > 0) { return true; }
    const scan = desktopMessageBodyScan(item, item.body);
    if (scan.at || scan.secret || scan.quote) { return true; }
    return scan.skill && this.snapshot?.subagent === undefined;
  }

  private messageHasAtReference(item: TrajectoryItem, referenceLabels: string[]): boolean {
    return referenceLabels.length > 0 || desktopMessageBodyScan(item, item.body).at;
  }

  private messageReasoningBlocks(blocks: DesktopSettledAssistantBlock[]): DesktopSettledAssistantBlock[] {
    return desktopAssistantBlockSplit(blocks).reasoning;
  }

  private messageResponseBlocks(blocks: DesktopSettledAssistantBlock[]): DesktopSettledAssistantBlock[] {
    return desktopAssistantBlockSplit(blocks).response;
  }

  @Builder
  private Message(item: TrajectoryItem, attachments: DesktopMediaAttachment[], referenceLabels: string[],
    showReasoning: boolean, previewReasoning: boolean, userCopyText: string, interrupted: boolean,
    fileMentions?: DesktopReplyFileVocabulary, assistantBlocks?: DesktopSettledAssistantBlock[], pendingInbox: boolean = false,
    originalUser?: DesktopTranscriptItem, sourceSession: string = '') {
    // WebUI：assistant 块间距 16px（AssistantMarkdown.module.css:21 的 --dsh-assistant-block-gap）；
    // 用户行外层 .userRow 的 gap 是 6px（MessageItem.module.css:7）。
    Column({ space: item.speaker === Speaker.USER ? 6 : 16 }) {
      if (item.speaker === Speaker.USER) {
        // The measured row is a sibling of userStack; the existing userRow gap supplies exactly 6vp.
        if (this.beforeExtent(originalUser, pendingInbox, false) > 0) {
          Row() {}
            .width(this.beforeExtent(originalUser, pendingInbox, true))
            .height(this.beforeExtent(originalUser, pendingInbox, false))
            .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
            .onAreaChange((_previous: Area, area: Area): void => {
              this.recordBeforeArea(sourceSession, originalUser, pendingInbox, area, true);
            })
        }
        // .userStack gap：附件 / 气泡 / 引用摘要之间保持 8px（MessageItem.module.css:14）。
        Column({ space: 8 }) {
          if (attachments.length > 0) {
            // compactImages 按附件总数判定：1 图 + 文件也算多附件，走 64 瓦片（UserContent.tsx:18）。
            this.UserAttachments(item, attachments, attachments.length > 1,
              this.userSlotLayoutId(originalUser, pendingInbox))
          }
          if (this.messageNeedsReferenceBody(item, referenceLabels)) {
            DesktopReferenceMessage({ text: item.body, referenceLabels: referenceLabels,
              skills: this.snapshot?.skills, skillLookupEnabled: !pendingInbox && this.snapshot?.subagent === undefined,
              onSkillsNeeded: (): void => { this.requestSkillCatalog(); },
              bodySize: this.typography.textSize, bodyFamily: this.typography.textFamily,
              codeFamily: this.typography.codeFamily, locale: this.sessionLocale,
              // 引用气泡与纯文本气泡同宽：min(0.702W, 82%)（MessageItem.module.css:20 的 userStack）。
              bubbleMaxWidth: this.userBubbleMaxWidth(),
              sessionId: this.sessionId, host: pendingInbox ? undefined : this.host,
              nodeKey: (this.messageHasAtReference(item, referenceLabels) ?
                'desktopInlineReferences-' : 'desktopUserMessage-') + item.id,
              quoteOwner: this.snapshot?.sessionId ?? '',
              canQuote: (owner: string): boolean => !pendingInbox && this.canInsertTranscriptQuote(owner),
              onQuote: (owner: string, excerpt: string): boolean => !pendingInbox && this.insertTranscriptQuote(owner, excerpt),
              canAddReference: !pendingInbox && this.acceptsAttachments(), onFile: this.onArtifactFile, onAction: this.onReferenceFileAction })
              .constraintSize({ maxWidth: this.userBubbleMaxWidth(), minWidth: this.userSlotMinWidth(item.id, 'bubble'),
                minHeight: this.userSlotMinHeight(item.id, 'bubble') })
              .visibility(this.userSlotProjected(item.id, 'bubble') ? Visibility.Hidden : Visibility.Visible)
              .enabled(!this.userSlotProjected(item.id, 'bubble'))
              .hitTestBehavior(this.userSlotProjected(item.id, 'bubble') ? HitTestMode.None : HitTestMode.Default)
              .accessibilityLevel(this.userSlotProjected(item.id, 'bubble') ? 'no-hide-descendants' : 'auto')
              .onAreaChange((): void => { this.userSlotAreaChanged(item.id, 'bubble'); })
              // 引用气泡同样登记文本族锚点：子槽按这个气泡矩形就地投影。
              .id(this.userSlotLayoutId(originalUser, pendingInbox).length > 0 ?
                desktopUserSlotBubbleNodeId(item.id) : '')
          } else if (item.body) {
            this.PlainUserMessage(item, pendingInbox ? '' : this.snapshot?.sessionId ?? '', new TextController(),
              this.userSlotLayoutId(originalUser, pendingInbox))
          }
        }
        .width('100%').alignItems(HorizontalAlign.End)
        .id(this.userSlotLayoutId(originalUser, pendingInbox).length > 0 ? 'desktopUserSlotContent-' + item.id : '')
        .constraintSize({ minHeight: this.userSlotMinHeight(item.id, 'content') })
        .visibility(this.userSlotProjected(item.id, 'content') ? Visibility.Hidden : Visibility.Visible)
        .enabled(!this.userSlotProjected(item.id, 'content'))
        .hitTestBehavior(this.userSlotProjected(item.id, 'content') ? HitTestMode.None : HitTestMode.Default)
        .accessibilityLevel(this.userSlotProjected(item.id, 'content') ? 'no-hide-descendants' : 'auto')
        .onAreaChange((): void => { this.userSlotAreaChanged(item.id, 'content'); })
        DesktopUserMessageActions({ messageId: item.id, timestamp: item.at, text: userCopyText,
          actionTarget: this.userActionsTarget(originalUser, pendingInbox),
          actionSourceId: originalUser?.originalUserMessageId ?? '', actionSession: this.sessionId,
          actionLaunch: this.pluginLaunchUrl, actionEpoch: this.pluginEpoch,
          bodySize: this.typography.textSize, locale: this.sessionLocale,
          revealOnHover: this.hoverPointer && this.messageReveal.latestInputId !== item.id,
          messageHovered: this.hoveredRow === item.id || this.touchedActionRow === item.id,
          // 四个子槽入口逐行按「当前会话真实注册 + 该消息内容」点亮，未注册时整行不存在。
          showUserSlotImages: this.showsOriginalUserSlot(DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES,
            originalUser, attachments, item.body, pendingInbox),
          showUserSlotContent: this.showsOriginalUserSlot(DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT,
            originalUser, attachments, item.body, pendingInbox),
          showUserSlotText: this.showsOriginalUserSlot(DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT,
            originalUser, attachments, item.body, pendingInbox),
          showUserSlotTextNode: this.showsOriginalUserSlot(DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE,
            originalUser, attachments, item.body, pendingInbox),
          onOriginalUserSlot: (mode: string): void => this.openOriginalUserSlot(mode, originalUser, pendingInbox) })
      } else {
        if (assistantBlocks !== undefined) {
          if (((this.assistantReasoningFlags.get(item.id) ?? 0) & 1) !== 0) {
            ForEach(this.messageReasoningBlocks(assistantBlocks),
              (block: DesktopSettledAssistantBlock): void => {
                this.SettledReasoning(item, block.text, block.index, false)
              }, (block: DesktopSettledAssistantBlock): string => String(block.index))
          }
          ForEach(this.messageResponseBlocks(assistantBlocks),
            (block: DesktopSettledAssistantBlock): void => {
              this.SettledResponseBlock(item, block, assistantBlocks, fileMentions)
            }, (block: DesktopSettledAssistantBlock): string => String(block.index))
        } else {
          if (this.liveTranscriptShowReasoning(item.id, showReasoning) &&
            desktopAssistantReasoningText(item.reasoning).trim()) {
            this.SettledReasoning(item, desktopAssistantReasoningText(item.reasoning), -1, previewReasoning)
          }
          if (item.body) { this.AssistantText(item, item.body, item.id, fileMentions) }
        }
        if (interrupted) {
          // 中断标记是安静的小标签：11/18、左右 6、r8、interactive-bg-hover 底（AssistantMarkdown.module.css:76-84）。
          Text($r('app.string.desktop_transcript_process_stopped')).key('desktopInterruptedReply-' + item.id)
            .fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_tertiary'))
            .padding({ left: 6, right: 6 }).borderRadius(Radius.S)
            .backgroundColor($r('app.color.desktop_hover_fill'))
        }
      }
    }
    .width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() })
    .alignItems(item.speaker === Speaker.USER ? HorizontalAlign.End : HorizontalAlign.Start)
    .onAreaChange((_previous: Area, area: Area): void => {
      if (item.speaker === Speaker.USER) { this.recordBeforeArea(sourceSession, originalUser, pendingInbox, area, false); }
    })
    .onDisAppear((): void => {
      if (item.speaker === Speaker.USER) { this.releaseBeforeArea(sourceSession, originalUser); }
    })
    .onHover((active: boolean): void => {
      if (item.speaker !== Speaker.USER) { return; }
      this.hoverRow(item.id, active);
    })
    .onTouch((event: TouchEvent): void => {
      if (item.speaker !== Speaker.USER) { return; }
      this.revealRowOnTouch(item.id, event);
    })
    .parallelGesture(TapGesture().allowedTypes([SourceTool.Finger, SourceTool.Pen])
      .onAction((): void => {
        if (item.speaker === Speaker.USER && this.touchedActionRow !== item.id) { this.touchedActionRow = item.id; }
      }))
  }

  /**
   * The WebUI reveal is row scoped: a hover-capable window keeps earlier rows
   * hidden until their own row is hovered or focused, and a tap on a touch-only
   * pointer reveals the tapped row so its actions stay reachable.
   */
  private hoverRow(id: string, active: boolean): void {
    if (active) {
      if (this.hoveredRow !== id) { this.hoveredRow = id; }
    } else if (this.hoveredRow === id) {
      this.hoveredRow = '';
    }
  }

  private revealRowOnTouch(id: string, event: TouchEvent): void {
    if (event.type === TouchType.Down && (event.source === SourceType.TouchScreen || event.sourceTool === SourceTool.Pen)) {
      if (this.touchedActionRow !== id) { this.touchedActionRow = id; }
    }
  }

  private noteMessagePointer(event: MouseEvent): void {
    if (event.action !== MouseAction.Move || event.sourceTool === SourceTool.Finger || event.sourceTool === SourceTool.Pen) {
      return;
    }
    if (event.source === SourceType.Mouse || event.sourceTool === SourceTool.MOUSE || event.sourceTool === SourceTool.TOUCHPAD) {
      // 每次指针移动都走这里：已是目标状态就不写 @State，避免根节点整棵树重算。
      if (this.hoverPointer && this.touchedActionRow === '') { return; }
      if (!this.hoverPointer) { this.hoverPointer = true; }
      if (this.touchedActionRow !== '') { this.touchedActionRow = ''; }
    }
  }

  // WebUI 的 max-width 是 min(内容宽 * 0.702, 82%)（MessageItem.module.css:20）；ArkUI 的 constraintSize
  // 只吃单值、不能对百分比和 px 取 min，所以在调用处按 0.702 算成数值，只有它超过 82% 时才回落到 82%。
  private userBubbleMaxWidth(): number {
    const width = this.transcriptContentWidth();
    const scaled = Math.round(width * 0.702);
    const percent = Math.round(width * 0.82);
    return scaled > percent ? percent : scaled;
  }

  @Builder
  private PlainUserMessage(item: TrajectoryItem, owner: string, controller: TextController, anchorId: string) {
    Text(item.body, { controller: controller }).key('desktopUserMessage-' + item.id)
      // 用户子槽浮层的宿主锚点：文本族按这个真实气泡节点测量，而不是整行 / 整窗。
      .id(anchorId.length > 0 ? desktopUserSlotBubbleNodeId(anchorId) : '')
      .fontSize(this.typography.textSize).fontFamily(this.typography.textFamily)
      .fontColor($r('app.color.desktop_surface_label_primary')).copyOption(CopyOptions.LocalDevice)
      // 长 URL / 长串断行：对齐 UserMessageBubble.module.css:9-10 的 word-break: break-word。
      .wordBreak(WordBreak.BREAK_WORD)
      .editMenuOptions(desktopTranscriptQuoteMenu((): string => item.body,
        (): boolean => this.canInsertTranscriptQuote(owner),
        (excerpt: string): boolean => this.insertTranscriptQuote(owner, excerpt),
        (): void => { clearDesktopTranscriptTextSelection(controller); }))
      // 气泡左右内距 16：对齐 WebUI padding 10px 16px（UserMessageBubble.module.css:5）。
      .padding({ left: 16, right: 16, top: 10, bottom: 10 })
      // 气泡圆角 20：对齐 WebUI --dsw-radius-xl（UserMessageBubble.module.css:4）。
      // 用户气泡的底色是专用 token --dsw-specific-bubble（UserMessageBubble.module.css:3）：
      // 浅色 #EDF3FE（design-platform.css:29 的 deepseek-50）、暗色 #2C2C2E（:461 的 neutral-bluish-850）。
      // 原先借用 workspace_panel（浅色 #F4F5F6），在白色画布上几乎看不出气泡。
      .constraintSize({ maxWidth: this.userBubbleMaxWidth(), minWidth: this.userSlotMinWidth(anchorId, 'bubble'),
        minHeight: this.userSlotMinHeight(anchorId, 'bubble') }).borderRadius(Radius.XL)
      .visibility(this.userSlotProjected(anchorId, 'bubble') ? Visibility.Hidden : Visibility.Visible)
      .enabled(!this.userSlotProjected(anchorId, 'bubble'))
      .hitTestBehavior(this.userSlotProjected(anchorId, 'bubble') ? HitTestMode.None : HitTestMode.Default)
      .accessibilityLevel(this.userSlotProjected(anchorId, 'bubble') ? 'no-hide-descendants' : 'auto')
      .onAreaChange((): void => { this.userSlotAreaChanged(anchorId, 'bubble'); })
      .lineHeight(22 + desktopContentFontDelta(this.typography.textSize))
      .backgroundColor($r('app.color.user_bubble_fill'))
  }

  private assistantQuoteOwner(item: TrajectoryItem): string {
    const owner = this.snapshot?.sessionId ?? '';
    return item.speaker === Speaker.ASSISTANT && item.id.length > 0 &&
      owner === this.sessionId && this.subagentCanSend() ? owner : '';
  }

  private composerControlsVisible(): boolean {
    return this.visibleInteraction().length === 0 && this.questionReview() === undefined;
  }

  private resetComposerVoiceActivity(): void {
    clearTimeout(this.composerVoiceTimer);
    this.composerVoiceTimer = -1;
    this.composerVoiceExpanded = false;
  }

  private scheduleComposerVoiceActivity(owner: string, expanded: boolean): void {
    if (!owner || this.sessionId !== owner) { return; }
    clearTimeout(this.composerVoiceTimer);
    // Voice cancellation can be triggered during the child component's prop update.
    this.composerVoiceTimer = setTimeout((): void => {
      this.composerVoiceTimer = -1;
      if (this.composerReady && this.sessionId === owner) { this.composerVoiceExpanded = expanded; }
    }, 0);
  }

  private composerToolbarGap(): number {
    // 复用工具行量宽：WebUI @container 量 .row 内容盒（量宽减左右 16 内边距），max-width:560px 含 560。
    // 内宽不取整：576.5vp → 560.5 > 560，仍属常规档 12vp；floor 会把它误判成紧凑 8vp。
    const width: number = this.composerToolbarInnerWidth();
    return width > 0 && width <= COMPOSER_TOOLBAR_COMPACT_WIDTH ? COMPOSER_TOOLBAR_GAP_COMPACT : COMPOSER_TOOLBAR_GAP;
  }

  private composerToolbarInnerWidth(): number {
    return Math.max(0, this.composerToolbarWidth - 2 * COMPOSER_DOCK_INSET);
  }

  private composerPermissionCompact(width: number): boolean {
    return this.embedded && width > 0 && width < COMPOSER_PERMISSION_COMPACT_WIDTH;
  }

  // InputBar.module.css 采用主指针粗档的 16px 下限。平板插拔鼠标时不重排已有草稿。
  private readonly tabletEditor: boolean = readDeviceFacts().form === FormFactor.TABLET;

  private composerEditorFontSize(): number {
    return this.tabletEditor ? Math.max(16, this.typography.textSize) : this.typography.textSize;
  }

  /** 药丸触发器的权限图标映射（本地 4 枚 Medium 1.3px 资源）：不传 value 时取当前档，未知档返回空串。 */
  private permissionPillGlyph(value?: string): ResourceStr {
    const permission: string | undefined = value !== undefined ? value : this.snapshot?.permission;
    switch (permission) {
      case 'read-only': return $r('app.media.dsh_permission_read_only');
      case 'workspace-write': return $r('app.media.dsh_permission_workspace_write');
      case 'danger-full-access': return $r('app.media.dsh_permission_full_access');
      case 'auto': return $r('app.media.dsh_permission_auto_review');
      default: return '';
    }
  }

  /**
   * 权限菜单行图标：原版 PermissionSelect 菜单用 Regular（1px 描边），药丸触发器用 Medium（1.3px）。
   * 药丸资源是 Medium；菜单行单独取 Regular 资源，未知档无图（undefined），由共享行按无图标处理。
   */
  private permissionMenuGlyph(value: string): ResourceStr | undefined {
    switch (value) {
      case 'read-only': return $r('app.media.dsh_permission_read_only_regular');
      case 'workspace-write': return $r('app.media.dsh_permission_workspace_write_regular');
      case 'danger-full-access': return $r('app.media.dsh_permission_full_access_regular');
      case 'auto': return $r('app.media.dsh_permission_auto_review_regular');
      default: return undefined;
    }
  }

  /** `workspace-write` 在 HarmonyOS 上没有沙箱后端（Landlock/bubblewrap 都没有），保留本机不可用后缀说明原因。 */
  private permissionMenuRowLabel(row: DesktopPermissionOption): string {
    return (this.permissionLabel(row.value, row.title) || row.title) +
      (desktopWorkspaceWriteUnavailable(row.value) ? this.permissionUnavailableSuffix() : '');
  }

  private permissionMenuBadge(value: string): ResourceStr | undefined {
    return value === 'auto' ? $r('app.string.desktop_permission_auto_badge') : undefined;
  }

  /** 同一组内只要有一行带图标，共享行其余行也要预留 14vp 图标列（与 DesktopMenuList 的图标列规则一致）。 */
  private permissionMenuReserveIcon(): boolean {
    return (this.snapshot?.permissions ?? []).some((row: DesktopPermissionOption): boolean =>
      this.permissionMenuGlyph(row.value) !== undefined);
  }

  private permissionMenuTextWidth(text: string): number {
    try {
      const ui = this.getUIContext();
      const width: number = ui.px2vp(ui.getMeasureUtils().measureText({ textContent: text,
        fontSize: Fs.COMPACT, fontWeight: 400 }));
      return Number.isFinite(width) && width > 0 ? width : 0;
    } catch (_) { return 0; }
  }

  /**
   * 权限菜单宽度：按最宽一行文案量出内容宽（行外框 24 + 文案 + 图标/尾勾/badge 槽），
   * 钳在 144–320 并随输入面板收窄；超出上限的长标题由共享行单行省略。
   */
  private permissionMenuWidth(): number {
    const snapshot = this.snapshot;
    const maxWidth: number = Math.min(PERMISSION_MENU_WIDTH_MAX,
      Math.max(PERMISSION_MENU_WIDTH_MIN, this.paneWidth - 24));
    if (snapshot === undefined || snapshot.permissions.length === 0) { return PERMISSION_MENU_WIDTH_MIN; }
    const reserveIcon: boolean = this.permissionMenuReserveIcon();
    let width: number = PERMISSION_MENU_WIDTH_MIN;
    for (const row of snapshot.permissions) {
      let rowWidth: number = PERMISSION_MENU_ROW_CHROME + this.permissionMenuTextWidth(this.permissionMenuRowLabel(row));
      if (reserveIcon) { rowWidth += PERMISSION_MENU_ICON_SLOT; }
      if (row.value === snapshot.permission) { rowWidth += PERMISSION_MENU_TRAILING_SLOT; }
      if (row.value === 'auto') { rowWidth += PERMISSION_MENU_BADGE_SLOT; }
      width = Math.max(width, rowWidth);
    }
    return Math.min(maxWidth, Math.ceil(width));
  }

  @Builder
  private permissionMenuRow(row: DesktopPermissionOption, owner: string, version: number, current: string) {
    DesktopMenuRow({
      label: this.permissionMenuRowLabel(row),
      icon: this.permissionMenuGlyph(row.value),
      reserveIcon: this.permissionMenuReserveIcon(),
      checked: row.value === current,
      badge: this.permissionMenuBadge(row.value),
      focusRing: false,
      focusVisible: this.permissionMenuKeyboard,
      rowId: 'desktopComposerPermissionItem-' + row.value,
      onChoose: (): void => { this.chooseFooterPermission(owner, version, row.value); }
    })
  }

  /**
   * 权限药丸菜单体：沿用原 PermissionSelect 的普通 Menu 默认行，行度量交给共享 DesktopMenuRow——
   * 内置 4 档各用对应本地权限图标，未知档无图；尾部勾与读屏 selected 由 checked 对应当前档，
   * Auto 挂 EXP badge。owner / version 在菜单构建时随快照捕获，选择仍只走 chooseFooterPermission
   * 的 canChoosePermission / consent 守卫，不改变任何权限语义、点击确认或选择流程。
   */
  @Builder
  private permissionMenuItems() {
    Menu() {
      ForEach(this.snapshot?.permissions ?? [], (row: DesktopPermissionOption): void => {
        this.permissionMenuRow(row, this.snapshot?.sessionId ?? '', this.snapshot?.permissionCatalogVersion ?? -1,
          this.snapshot?.permission ?? '')
      }, (row: DesktopPermissionOption): string => row.value + ':' + this.permissionMenuRowLabel(row) + ':' +
        (this.snapshot?.permission === row.value ? '1' : '0') + ':' + (this.snapshot?.sessionId ?? '') + ':' +
        String(this.snapshot?.permissionCatalogVersion ?? -1))
    }
    .width(this.permissionMenuWidth())
  }

  private permissionPillShowsText(): boolean {
    const width = this.composerToolbarInnerWidth();
    return width === 0 || width > 460 || this.permissionPillGlyph() === '' ||
      desktopWorkspaceWriteUnavailable(this.snapshot?.permission ?? '');
  }

  private composerPermissionMaxWidth(): number | undefined {
    const width = this.composerToolbarInnerWidth();
    const besideAdd = width - COMPOSER_TOOLBAR_BUTTON - this.composerToolbarGap();
    const available = this.composerPermissionCompact(width) && besideAdd >= COMPOSER_TOOLBAR_BUTTON ? besideAdd : width;
    // 本机限制说明属于安全提示，宽栏保留完整文字。
    if (desktopWorkspaceWriteUnavailable(this.snapshot?.permission ?? '')) { return available || undefined; }
    return available > 0 ? Math.min(220, available) : 220;
  }

  private composerPermissionPadding(): Padding {
    // WebUI 的权限药丸是 padding 0 4px 0 12px（PermissionSelect.module.css:8），窄态左侧收到 8，右侧保持 4。
    const left: number = this.composerPermissionCompact(this.composerToolbarInnerWidth()) ? 8 : 12;
    return { left: left, right: 4 };
  }

  private composerHasPermission(): boolean { return (this.snapshot?.permissions.length ?? 0) > 0; }

  private composerPlanActive(): boolean {
    return this.snapshot?.sessionId === this.sessionId && this.snapshot?.planMode === true;
  }

  // The leading group holds add + permission + plan (no model); the trailing
  // group holds model + voice + stop/send. The usage dock now lives in the
  // .dock row below the card, so it no longer consumes toolbar width.
  private composerLeadingFixedWidth(): number {
    const gap: number = this.composerToolbarGap();
    let width: number = COMPOSER_TOOLBAR_BUTTON;
    if (this.composerHasPermission()) { width += gap + this.composerPermissionWidth; }
    if (this.composerPlanActive()) { width += gap + this.composerPlanWidth; }
    // 左槽宽度来自页面实测快照，不需要等原生量：有内容就整块计入 leading 组。
    if (this.inputLeftWidth > 0) { width += gap + this.inputLeftWidth; }
    return width;
  }

  private composerActionsWidth(): number {
    const gap: number = this.composerToolbarGap();
    if (this.composerShowsStop() && this.composerShowsPrimary()) { return COMPOSER_TOOLBAR_BUTTON * 2 + gap; }
    if (this.composerShowsStop() || this.composerShowsPrimary()) { return COMPOSER_TOOLBAR_BUTTON; }
    return 0;
  }

  private composerTrailingFixedWidth(): number {
    // Include the measured right slot and its gap in the same pass as
    // voice and stop/send, before selecting a model pill width or wrapping.
    // 右槽与模型同属原版 .standardControls 子组：其 gap 固定 12px，不随 @container 紧凑档降为 8。
    const gap: number = this.composerToolbarGap();
    const actions: number = this.composerActionsWidth();
    const children: number = actions > 0 ? 3 : 2;
    const right: number = this.inputRightWidth > 0 ? this.inputRightWidth + COMPOSER_TOOLBAR_GAP : 0;
    return COMPOSER_TOOLBAR_BUTTON + actions + (children - 1) * gap + right;
  }

  private composerTrailingSlotWidth(): number {
    // Room left for the trailing group once the leading group and the gap
    // between the two groups are reserved.
    return Math.max(0, this.composerToolbarInnerWidth() - this.composerLeadingFixedWidth() - this.composerToolbarGap());
  }

  private composerInlineModelWidth(): number {
    // Slack the model may take inside the trailing group after its fixed peers.
    return this.composerTrailingSlotWidth() - this.composerTrailingFixedWidth();
  }

  private composerLeadingWidth(): number | undefined {
    if (this.composerToolbarWidth === 0) { return undefined; }
    // Until every pill has reported its width (and while the model does not
    // fit), the leading group takes the whole row and the trailing group wraps.
    return this.composerControlWrap() === FlexWrap.NoWrap ?
      this.composerLeadingFixedWidth() : this.composerToolbarInnerWidth();
  }

  private composerTrailingWidth(): number | undefined {
    if (this.composerToolbarWidth === 0) { return undefined; }
    if (this.composerVoiceExpanded) { return this.composerToolbarInnerWidth(); }
    return this.composerControlWrap() === FlexWrap.NoWrap ?
      this.composerTrailingSlotWidth() : this.composerToolbarInnerWidth();
  }

  private composerControlWrap(): FlexWrap {
    const snapshot = this.snapshot;
    if (this.embedded || this.composerVoiceExpanded || !this.sessionId || snapshot === undefined ||
      snapshot.sessionId !== this.sessionId ||
      snapshot.loading || snapshot.subagent !== undefined) {
      return FlexWrap.Wrap;
    }
    // 用量胶囊已经挪到卡片下方的 .dock 行（见 Composer 之后的 Row），不再占工具行宽度，
    // 所以这里不能再等 composerUsageWidth：空会话首屏根本不渲染那行，宽度永远是 0，
    // 工具行会被判成「放不下模型」而折成两行——加号/权限跑到第一行居中，看着就是错的。
    if ((this.composerHasPermission() && this.composerPermissionWidth === 0) ||
      (this.composerPlanActive() && this.composerPlanWidth === 0)) {
      return FlexWrap.Wrap;
    }
    // A measured single row can use native linear traversal across both control groups.
    // 模型槽至少要容下 DesktopModelPicker 的 44vp 窄态触发器（32–43vp 时须折行）。
    return this.composerInlineModelWidth() >= COMPOSER_MODEL_PICKER_MIN_WIDTH ? FlexWrap.NoWrap : FlexWrap.Wrap;
  }

  /** 发送键是否不可点（取消 / 正在发 / 无草稿且不能继续）。 */
  private primaryDisabled(): boolean {
    if (this.stopping) { return true; }
    if (this.primaryStops()) { return false; }
    if (this.busy || this.promptSending()) { return true; }
    return !(this.canContinue() || (this.hasDraft() && this.snapshot?.loading === false));
  }

  private primaryHovered(): boolean {
    return this.hoverPointer && this.hoveredControl === 'composerSubmit' && !this.primaryDisabled();
  }

  private primaryShowsDisabledStyle(): boolean {
    return !this.promptSending() && this.primaryDisabled();
  }

  private stopHovered(): boolean {
    return this.hoverPointer && this.hoveredControl === 'composerStop' && !this.stopping;
  }

  /**
   * 受控 hover 铺底的唯一状态写入点：同一时刻只有一个控件带底。
   *
   * 只记 id、不判断指针来源；读侧统一用 `this.hoverPointer && this.hoveredControl === <id>`，
   * 所以触屏/手写笔不会留下 hover 底（与 `hoveredRow` 同一口径）。
   */
  private controlHover(id: string, hovered: boolean): void {
    if (hovered) {
      if (this.hoveredControl !== id) { this.hoveredControl = id; }
    } else if (this.hoveredControl === id) {
      this.hoveredControl = '';
    }
  }

  @Builder
  private ComposerControls(inTabBar: boolean) {
    Flex({ wrap: this.composerControlWrap(), alignItems: ItemAlign.Center,
      space: { main: LengthMetrics.vp(this.composerToolbarGap()), cross: LengthMetrics.vp(this.composerToolbarGap()) } }) {
      Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_composer_add')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')
      }
      // WebUI 的加号用 `.add { background: var(--dsw-specific-selector) }`（InputBar.module.css:333-345）：
      // 亮色 bluish-60 #F5F6F7、暗色 bluish-800 #353638。卡片底色是 workspace_panel，用它会让按钮消失。
      .width(32).height(32).flexShrink(0).focusOnTouch(false).focusBox(desktopFocusBox())
      // WebUI 加号的 hover 是**实色**档 `interactive-bg-hover-solid`（InputBar.module.css:347-351）：
      // 亮色 #F1F3F5、暗色 #353638 —— 暗色与 selector 底同值，所以 WebUI 在暗色下也没有可见变化。
      // 系统 Highlight 是灰档，两套主题都不等于这个值，改成受控实色铺底（2026-12-14）。
      .hoverEffect(HoverEffect.None)
      .stateEffect(false)
      .backgroundColor(inTabBar && this.composerAddMaterial !== undefined ?
        Color.Transparent : (this.hoverPointer && this.hoveredControl === 'composerAdd' && this.composerCommandsAvailable() ?
          $r('app.color.desktop_surface_hover_solid') : $r('app.color.composer_selector_fill')))
      .onHover((hovered: boolean): void => { this.controlHover('composerAdd', hovered); })
      .systemMaterial(inTabBar ? (this.hoverPointer && this.hoveredControl === 'composerAdd' && this.composerCommandsAvailable() &&
        this.composerAddMaterialHover !== undefined ? this.composerAddMaterialHover : this.composerAddMaterial) : undefined)
      .opacity(this.composerCommandsAvailable() ? 1 : 0.5)
      .enabled(this.composerCommandsAvailable()).key('desktopComposerCommands')
      .accessibilityText($r('app.string.desktop_composer_commands'))
      .accessibilitySelected(this.launcherAnchored())
      .onClick((): void => { this.toggleComposerCommands(); })
      if (this.composerHasPermission()) {
        // WebUI 的权限药丸是 28 高、padding 0 4px 0 12px，标签 13/20、字重 500（PermissionSelect.module.css:7-17）；
        // Button 的字符串 label 不能设行高，这里换成 Text 标签。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          // PermissionSelect.module.css:1-47,78-100。窄栏收起已知档位文案，保留自定义名和本机限制。
          Row({ space: 4 }) {
            if (this.permissionPillGlyph() !== '') {
              Image(this.permissionPillGlyph()).width(16).height(16).supportSvg2(true)
                .colorFilter($r('app.color.desktop_surface_label_secondary')).draggable(false).accessibilityLevel('no')
            }
            if (this.permissionPillShowsText()) {
              Text(this.permissionPillLabel())
                .fontSize(DESKTOP_TYPE_TABLE).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.desktop_surface_label_secondary')).flexShrink(1)
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_caption')).rotate({ angle: this.permissionMenuOpen ? 180 : 0 })
              .animation({ duration: motionDuration(120, this.getUIContext().getHostContext()), curve: Curve.Ease })
              .draggable(false).accessibilityLevel('no')
          }
          .constraintSize({ minWidth: 0 })
        }
          .height(28).flexShrink(0).borderRadius(DESKTOP_RADIUS_SM)
          // Visibility.Hidden 仍可能进 Tab 序列：插件接管 permission 槽时禁用并移出焦点序列。
          .enabled(!this.busy && !this.composerSeatReady('conversation.input.permission'))
          .focusable(!this.composerSeatReady('conversation.input.permission'))
          .tabIndex(this.composerSeatReady('conversation.input.permission') ? -1 : 0)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          // 权限药丸的 hover 在 WebUI 是半透明 `interactive-bg-hover`
          // （PermissionSelect.module.css:23-27 `.trigger:hover`），触发器本体底色透明。
          .hoverEffect(HoverEffect.None)
          .stateEffect(false)
          .backgroundColor(this.hoverPointer && this.hoveredControl === 'composerPermission' && !this.busy ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => {
            this.controlHover('composerPermission', hovered);
            if (hovered) {
              this.permissionMenuKeyboard = false;
              this.permissionMenuKeyActivate = false;
            }
          })
          .padding(this.composerPermissionPadding()).constraintSize({ maxWidth: this.composerPermissionMaxWidth() })
          .key('desktopComposerPermission')
          .accessibilityText($r('app.string.composer_permission_chip', this.permissionPillLabel()))
          .accessibilityDescription(this.permissionPillDescription())
          .accessibilitySelected(this.permissionMenuOpen)
          .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
            const width = Math.ceil(Number(size.width));
            if (width > 0 && width !== this.composerPermissionWidth) { this.composerPermissionWidth = width; }
          })
          .onKeyEvent((event: KeyEvent): void => {
            if (event.type !== KeyType.Down) { return; }
            if (this.busy || this.composerSeatReady('conversation.input.permission')) { return; }
            if (event.keyCode === KeyCode.KEYCODE_ENTER || event.keyCode === KeyCode.KEYCODE_NUMPAD_ENTER ||
              event.keyCode === KeyCode.KEYCODE_SPACE || event.keyCode === KeyCode.KEYCODE_DPAD_CENTER) {
              this.permissionMenuKeyActivate = true;
              this.permissionMenuKeyboard = true;
            }
          })
          .onClick((): void => {
            if (this.busy || this.composerSeatReady('conversation.input.permission')) { return; }
            if (this.permissionMenuKeyActivate) {
              this.permissionMenuKeyActivate = false;
            } else {
              this.permissionMenuKeyboard = false;
            }
            this.permissionMenuOpen = !this.permissionMenuOpen;
          })
          .bindMenu(this.permissionMenuOpen, this.permissionMenuItems(), this.permissionMenuOptions())
          .visibility(this.composerSeatReady('conversation.input.permission') ? Visibility.Hidden : Visibility.Visible)
          .onAreaChange((_previous: Area, area: Area): void => {
            this.takeComposerSeatRect('conversation.input.permission', area);
          })
      }
      ForEach([this.sessionId], (owner: string): void => {
        Row() {
          DesktopPlanModeChip({ sessionId: owner,
            active: this.snapshot?.sessionId === owner && this.snapshot?.planMode === true,
            locked: (this.busy && !this.promptSending()) || this.snapshot?.loading !== false ||
              !this.composerControlsVisible(), onExit: this.onExitPlanMode })
        }.flexShrink(0).visibility(!this.composerPlanActive() ? Visibility.None :
          (this.composerSeatReady('conversation.input.plan') ? Visibility.Hidden : Visibility.Visible))
          .enabled(this.composerPlanActive() && !this.composerSeatReady('conversation.input.plan'))
          .accessibilityLevel(this.composerPlanActive() && !this.composerSeatReady('conversation.input.plan') ?
            'auto' : 'no-hide-descendants')
          .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
            const width = Math.ceil(Number(size.width));
            if (width > 0 && width !== this.composerPlanWidth) { this.composerPlanWidth = width; }
          })
          .onAreaChange((_previous: Area, area: Area): void => {
            this.takeComposerSeatRect('conversation.input.plan', area);
          })
      }, (owner: string): string => owner)
      // 左侧插件控件（`conversation.input.left`）的原生预留位：原版把它排在权限 / 计划药丸之后，
      // 也就是 leading 组的末尾。宽度为 0 时整块不出现，输入区外观与没有该插槽时逐像素一致。
      ForEach([this.sessionId], (owner: string): void => {
        if (this.inputLeftWidth > 0) {
          Row().key('desktopComposerInputLeft').width(this.inputLeftWidth).height(28).flexShrink(0)
            .onAreaChange((_previous: Area, area: Area): void => {
              if (owner !== this.sessionId || this.snapshot?.sessionId !== owner) { return; }
              this.inputLeftNativeX = Number(area.globalPosition.x);
              this.inputLeftNativeY = Number(area.globalPosition.y);
              this.inputLeftNativeWidth = Number(area.width);
              this.inputLeftNativeHeight = Number(area.height);
              this.inputLeftNativeSession = owner;
              this.updateInputLeftAnchor();
            })
        }
      }, (owner: string): string => owner)
    }.width(this.composerLeadingWidth()).flexShrink(0)
  }

  @Builder
  private ComposerArgumentHint() {
    if (this.composerArgumentHint() !== undefined) {
      Row() {
        Blank().width(this.composerArgumentHintInset())
        Text(this.composerArgumentHint()).key('desktopComposerArgumentHint').layoutWeight(1).fontSize(this.composerEditorFontSize())
          .fontFamily(this.typography.textFamily).fontColor($r('app.color.desktop_surface_label_caption'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.width('100%').position({ x: 0, y: 10 }).padding({ right: 12 }).hitTestBehavior(HitTestMode.None)
    }
  }

  private composerArgumentHint(): ResourceStr | undefined {
    if (!this.draft.text.startsWith('/') || this.composerArgumentPreedit || this.composerComposing() ||
      this.snapshot?.sessionId !== this.sessionId ||
      this.draft.references.some((item: DesktopDraftReference): boolean => item.kind !== 'command')) { return undefined; }
    const token = desktopComposerArgumentToken(this.draft.text);
    if (!token) { return undefined; }
    const command = resolveDesktopCommand(this.snapshot?.commands ?? [], token);
    if (command?.hint === undefined) { return undefined; }
    if (command.kind === 'plan') { return $r('app.string.desktop_composer_plan_placeholder'); }
    if (command.kind === 'goal') {
      return this.snapshot?.goal === undefined ? $r('app.string.desktop_composer_goal_hint') :
        $r('app.string.desktop_composer_goal_active_hint');
    }
    return command.hint;
  }

  private composerArgumentHintInset(): number {
    const ui = this.getUIContext();
    const prefix = ui.getMeasureUtils().measureText({ textContent: this.draft.text, fontSize: this.composerEditorFontSize(),
      fontFamily: this.typography.textFamily });
    return (this.draft.references[0]?.kind === 'command' ? 24 : 16) + ui.px2vp(prefix);
  }

  private composerReferenceDescription(): string {
    // 引用标签分隔符随会话语言：中日文用顿号，其余语言用逗号+空格（避免英文语音/无障碍读中文标点）。
    const separator = this.sessionLocale === 'zh' || this.sessionLocale === 'ja' ? '、' : ', ';
    const labels = this.draft.references.map((item: DesktopDraftReference): string => item.label).join(separator);
    if (!this.composerCommandSelected) { return labels; }
    const selection = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_composer_command_selected').id) ?? '';
    return selection ? labels + ' ' + selection : labels;
  }

  @Builder
  private ComposerSkinLace() {
    DesktopComposerSkinLace({ lace: this.composerSkinLace, cardWidth: this.composerContentWidth() })
  }

  @Builder
  private Composer(inTabBar: boolean) {
    // InputBar 的行距为 12，ComposerAttachments 只将附件后的间距收紧 6。
    // 分别给各行留正间距，编辑器和可选 dock 的测量区域仍与控件本身一致。
    Column() {
      if (this.attachments.length > 0) {
        Column() {
          DesktopDraftAttachmentRail({ sessionId: this.sessionId, count: this.attachments.length,
            dark: this.sessionPanelDark() }) {
            ForEach(this.attachments, (item: DesktopDraftAttachment) => {
              DesktopDraftAttachmentCard({
                receiptId: item.receiptId, filename: item.name, sizeText: item.picture ? '' : desktopQueueFileSize(item.bytes),
                picture: item.picture, sessionId: this.sessionId, host: this.host,
                dark: item.picture !== undefined && this.sessionPanelDark(),
                busy: this.busy, hoverPointer: this.hoverPointer, onOpen: this.onOpenImage,
                removeLabel: desktopConversationTemplate(this.conversationCopy.removeAttachment, item.name),
                onRemove: this.onRemoveAttachment
              })
            }, (item: DesktopDraftAttachment): string => this.sessionId + ':' + item.receiptId)
          }
        }
        .width('100%').padding({ left: 10, right: 10, top: 2 }).margin({ bottom: 6 })
        .visibility(this.composerSeatReady('conversation.input.attachments') ? Visibility.Hidden : Visibility.Visible)
        .enabled(!this.composerSeatReady('conversation.input.attachments'))
        .accessibilityLevel(this.composerSeatReady('conversation.input.attachments') ? 'no-hide-descendants' : 'auto')
        .onAreaChange((_previous: Area, area: Area): void => {
          this.takeComposerSeatRect('conversation.input.attachments', area);
        })
      }
      Stack({ alignContent: Alignment.TopStart }) {
        RichEditor({ controller: this.composer.controller })
        // 占位文字走 label-caption 色（InputBar.module.css:235-238），否则默认占位色比参考更淡。
        .placeholder(this.composerPlaceholder(),
          { font: { size: this.composerEditorFontSize(), family: this.typography.textFamily },
            fontColor: $r('app.color.desktop_surface_label_caption') })
        .caretColor($r('app.color.desktop_state_business_primary'))
        .key('desktopSlashComposer').id(this.composerFocusTarget()).enterKeyType(EnterKeyType.Send)
        .width('100%').constraintSize({ minHeight: this.showsNewSessionHero() ? COMPOSER_HERO_MIN_HEIGHT : COMPOSER_MIN_HEIGHT,
          maxHeight: COMPOSER_MAX_HEIGHT })
        // WebUI `.input` 内边距 `4px 8px 0 14px`（InputBar.module.css:196）：右内边距 8，
        // 滚动条沟槽由外层 `.scroll` 的 margin-right 4 承担（:145-151），编辑器自身不再多留 4。
        // RichEditor 占位字按自身字高绘制，补齐原版 24 行盒的上半间距。
        .borderRadius(Radius.L).padding({ left: 14, right: 8, top: 7 }).barState(BarState.Auto)
        .backgroundColor(Color.Transparent)
        .allowDrop(DESKTOP_ATTACHMENT_DROP_TYPES)
        .onDragEnter((): void => { this.attachmentOver = this.composerAttachmentIntakeAvailable(); })
        .onDragMove((event: DragEvent): void => {
          event.setResult(this.composerAttachmentIntakeAvailable() ? DragResult.DROP_ENABLED : DragResult.DROP_DISABLED);
        })
        .onDragLeave((): void => { this.attachmentOver = false; })
        .onDrop((event: DragEvent): void => { this.dropAttachments(event); })
        .accessibilityDescription(this.composerReferenceDescription())
        .onClick((): void => {
          this.clearComposerHover();
          this.inputOverlaySelectionGesture = true;
          this.selectComposerCommand();
        })
        .onReady((): void => this.prepareComposer())
        .onAreaChange((previous: Area, area: Area): void => {
          this.clearComposerHover();
          this.composerEditorWidth = Number(area.width);
          this.composerEditorHeight = Number(area.height);
          this.takeComposerSeatRect('conversation.input.placeholder', area);
          this.scheduleComposerQuoteMarkers();
          if (Number(previous.height) > 0 && this.composerEditorHeight !== Number(previous.height) &&
            !this.showTrajectory && this.composerControlsVisible()) { this.scheduleTailFollow(); }
        })
        .onSelectionChange((range: RichEditorRange): void => this.composerSelectionChanged(range))
        .onTouch((event: TouchEvent): void => {
          if (event.type === TouchType.Down) {
            this.inputOverlaySelectionGesture = true;
            this.clearComposerHover();
          }
        })
        .onMouse((event: MouseEvent): void => {
          if (event.action === MouseAction.Press) {
            this.inputOverlaySelectionGesture = true;
            this.clearComposerHover();
          } else if (event.action === MouseAction.Move) {
            this.updateComposerHover(event.x, event.y);
          } else if (event.action === MouseAction.Release) {
            this.clearComposerHover();
          }
        })
        .onHover((hovered: boolean): void => {
          if (!hovered) { this.clearComposerHover(); }
        })
        .onAxisEvent((_event: AxisEvent): void => { this.clearComposerHover(); })
        .onCopy((event: CopyEvent): void => this.copyComposerSelection(event, false))
        .onCut((event: CutEvent): void => this.copyComposerSelection(event, true))
        .onPaste((event?: PasteEvent): void => this.composerPasted(event))
        .onKeyPreIme((event: KeyEvent): boolean => this.composerKey(event))
        .onKeyEvent((event: KeyEvent): boolean => {
          if (event.type === KeyType.Down) {
            if (this.composerFocused) { this.inputOverlaySelectionGesture = true; }
            this.clearComposerHover();
          }
          this.releaseComposerEnter(event);
          return this.stopShortcutKey(event, 'composer');
        })
        .onFocus((): void => { this.composerFocusChanged(true); })
        .onBlur((): void => {
          this.clearComposerHover();
          this.composerFocusChanged(false);
          this.stopSequence.reset();
          this.resetComposerEnter();
          this.composerArgumentPreedit = false;
          this.selectComposerCommand();
        })
        .onSubmit((_key: EnterKeyType, event: SubmitEvent): void => this.composerSubmitted(event))
        // WebUI 的菜单 `left:0/right:0` 贴合输入卡（MenuView.module.css:5-7）。ArkUI 弹层里的
        // 百分比宽度按窗口约束解析，写成 width('100%') 会撑满窗口；这里改由 builder 内部的
        // hostWidth 接收输入卡实测宽度，效果等价于 width('100%') 的贴合目标。
        .bindPopup(this.palette !== '' && !this.launcherAnchored(), { builder: this.CommandPopup(), placement: Placement.TopLeft,
          enableArrow: false, mask: true, focusable: true,
          radius: DESKTOP_RADIUS_LG, systemMaterial: desktopMenuOptions(Placement.TopLeft).systemMaterial,
          onStateChange: (event): void => { this.composerPopupChanged(false, event.isVisible); } })
        this.ComposerArgumentHint()
        ForEach(this.composerQuoteMarkers, (marker: DesktopDraftQuoteMarker): void => {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            if (this.composerQuoteShowsClose(marker.offset)) {
              // QuotePreview.tsx:83-97 + QuotePreview.module.css:96-128：同一 16×16 grid 单元内 quoteMark 与
              // closeMark（12px IconCloseOutlineRegular）互斥显示；叉号继承 .quote 的 business primary。
              Image($r('app.media.dsh_dock_close')).width(12).height(12).supportSvg2(true)
                .colorFilter($r('app.color.desktop_reference_text')).accessibilityLevel('no')
            } else {
              Image($r('app.media.dsh_message_quote')).width(16).height(16).supportSvg2(true)
                .colorFilter($r('app.color.desktop_reference_text')).accessibilityLevel('no')
            }
          }.key('desktopDraftQuoteRemove-' + marker.offset).position({ x: marker.x, y: marker.y })
            // `.remove` 是 16×16 圆形、border none、background transparent 的命中框（QuotePreview.module.css:83-94），
            // 图标本身不接收指针；删除仍走原 removeComposerQuoteMarker 的命中校验与 removeComposerQuote。
            .width(marker.width).height(marker.height).padding(0).borderRadius(DESKTOP_RADIUS_PILL)
            .backgroundColor(Color.Transparent)
            .focusOnTouch(false).enabled(!this.busy).focusBox(desktopFocusBox())
            .accessibilityText($r('app.string.desktop_transcript_quote_remove'))
            .onHover((hovered: boolean): void => {
              if (hovered) { this.hoveredComposerQuote = marker.offset; }
              else if (this.hoveredComposerQuote === marker.offset) { this.hoveredComposerQuote = -1; }
            })
            .onFocus((): void => { this.focusedComposerQuote = marker.offset; })
            .onBlur((): void => {
              if (this.focusedComposerQuote === marker.offset) { this.focusedComposerQuote = -1; }
            })
            .onClick((): void => { this.removeComposerQuoteMarker(marker); })
        }, (marker: DesktopDraftQuoteMarker): string => [marker.offset, marker.x, marker.y, marker.width, marker.height].join(':'))
      }.width('100%').margin({ bottom: 12 })
      Flex({ wrap: this.composerControlWrap(), justifyContent: FlexAlign.End, alignItems: ItemAlign.Center,
        space: { main: LengthMetrics.vp(this.composerToolbarGap()), cross: LengthMetrics.vp(this.composerToolbarGap()) } }) {
        if (!this.composerVoiceExpanded) {
          this.ComposerControls(inTabBar)
        }
        // WebUI 把模型药丸放在 .trailing 组（InputBar.tsx:538-544），与发送/停止同处右端；
        // 这里把模型、语音、停止/发送收进一个右对齐的 trailing Flex，避免换行时被拆散。
        Flex({ wrap: this.composerControlWrap(), justifyContent: FlexAlign.End, alignItems: ItemAlign.Center,
          space: { main: LengthMetrics.vp(this.composerToolbarGap()), cross: LengthMetrics.vp(this.composerToolbarGap()) } }) {
          // 原版 .standardControls 把右槽与模型放在同一子组：内部 gap 固定 12px（不随 @container 紧凑档变 8）；
          // 该子组与语音 / 发送仍共享外层 .trailing 的 12/8 间距。
          Row({ space: COMPOSER_TOOLBAR_GAP }) {
            // 右侧插件控件（`conversation.input.right`）的原生预留位，排在模型药丸之前，
            // 也就是页面右槽内容的默认落点（原版在原生发送键左侧）。宽度为 0 时整块不出现，
            // 输入区外观与没有该插槽时逐像素一致。
            ForEach([this.sessionId], (owner: string): void => {
              if (this.inputRightWidth > 0) {
                Row().key('desktopComposerInputRight').width(this.inputRightWidth).height(28).flexShrink(0)
                  .onAreaChange((_previous: Area, area: Area): void => {
                    if (owner !== this.sessionId || this.snapshot?.sessionId !== owner) { return; }
                    this.inputRightNativeX = Number(area.globalPosition.x);
                    this.inputRightNativeY = Number(area.globalPosition.y);
                    this.inputRightNativeWidth = Number(area.width);
                    this.inputRightNativeHeight = Number(area.height);
                    this.inputRightNativeSession = owner;
                    this.updateInputRightAnchor();
                  })
              }
            }, (owner: string): string => owner)
            Row() {
              DesktopModelPicker({ sessionId: this.snapshot?.sessionId ?? '', catalog: this.snapshot?.modelCatalog,
                selection: this.snapshot?.selection, loading: this.snapshot?.modelsLoading === true,
                availableTriggerWidth: this.composerToolbarWidth === 0 ? -1 : Math.max(0, this.composerInlineModelWidth()),
                problem: this.snapshot?.modelError ?? '', busy: this.busy, placement: this.menuOptions?.placement ?? Placement.TopLeft,
                hasTeam: this.teamAvailable(), teamEnabled: this.snapshot?.team?.enabled === true,
                teamReady: this.snapshot?.teamModelReady === true, teamUsed: this.snapshot?.teamModelUsed === true,
                teamSaving: this.teamSaving, teamProblem: this.teamProblem, onLoad: this.onLoadModels,
                onSettings: this.onModelsSettings, onSelect: this.onSelectModel,
                onTeamMode: (enabled: boolean): void => { this.chooseTeamMode(enabled); } })
            }.flexShrink(0)
            .visibility(this.composerSeatReady('conversation.input.model') ? Visibility.Hidden : Visibility.Visible)
            .enabled(!this.composerSeatReady('conversation.input.model'))
            .accessibilityLevel(this.composerSeatReady('conversation.input.model') ? 'no-hide-descendants' : 'auto')
            .onAreaChange((_previous: Area, area: Area): void => {
              this.takeComposerSeatRect('conversation.input.model', area);
            })
          }.flexShrink(0)
          Row() {
            DesktopVoiceInput({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
              locked: this.busy || this.snapshot?.loading !== false,
              onActivityChanged: (id: string, expanded: boolean): void => { this.scheduleComposerVoiceActivity(id, expanded); },
              onAnchor: (): DesktopVoiceInsertion | undefined => this.composerInsertion(),
              onInsert: (text: string, insertion?: DesktopVoiceInsertion): boolean => this.insertVoice(text, insertion),
              onSettings: (): void => {
                this.onPluginDetails('@deepseek-ai/dsh-experimental-voice-input-bundle',
                  this.getUIContext().getHostContext()?.resourceManager.getStringSync($r('app.string.desktop_voice_start').id) ?? '', '');
              } })
          }.flexShrink(0)
          .visibility(this.composerSeatReady('conversation.input.activity') ? Visibility.Hidden : Visibility.Visible)
          .enabled(!this.composerSeatReady('conversation.input.activity'))
          .accessibilityLevel(this.composerSeatReady('conversation.input.activity') ? 'no-hide-descendants' : 'auto')
          .onAreaChange((_previous: Area, area: Area): void => {
            this.takeComposerSeatRect('conversation.input.activity', area);
          })
          if (this.composerShowsStop() || this.composerShowsPrimary()) {
            Row({ space: this.composerToolbarGap() }) {
              if (this.composerShowsStop()) {
                Button({ type: ButtonType.Circle }) {
                  Image($r('app.media.dsh_composer_stop')).width(16).height(16).draggable(false).accessibilityLevel('no')
                    .colorFilter($r('sys.color.font_on_primary'))
                }.key('desktopComposerStop').width(32).height(32).focusOnTouch(false).focusBox(desktopFocusBox())
                  // InputBar.module.css .primary：停止钮与发送钮共用品牌底色、button-info-hover 与 100ms 过渡。
                  .hoverEffect(HoverEffect.None)
                  .stateEffect(false)
                  .backgroundColor(inTabBar && this.composerSendMaterial !== undefined && !this.stopping ? Color.Transparent :
                    (this.stopHovered() ? $r('app.color.desktop_composer_submit_hover') :
                      $r('app.color.desktop_state_business_primary')))
                  .animation({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: Curve.Ease })
                  .onHover((hovered: boolean): void => { this.controlHover('composerStop', hovered); })
                  .systemMaterial(inTabBar && !this.stopping ?
                    (this.stopHovered() && this.composerSendMaterialHover !== undefined ?
                      this.composerSendMaterialHover : this.composerSendMaterial) : undefined)
                  .enabled(!this.stopping).accessibilityText($r('app.string.desktop_chat_stop'))
                  .onClick((): void => { this.stopFromComposer(); })
              }
              if (this.composerShowsPrimary()) {
                Button({ type: ButtonType.Circle }) {
                  if (this.promptSending()) {
                    LoadingProgress().width(16).height(16).color(Color.White).accessibilityLevel('no')
                  } else if (this.canContinue()) {
                    Image($r('app.media.dsh_composer_continue')).width(24).height(24).draggable(false).accessibilityLevel('no')
                      .colorFilter($r('sys.color.font_on_primary'))
                  } else {
                    Image(this.primaryStops() ? $r('app.media.dsh_composer_stop') : $r('app.media.dsh_composer_send'))
                      .width(16).height(16).draggable(false).accessibilityLevel('no')
                      // WebUI InputBar.module.css:392-408 `.primary` 图标恒为 label-on-color（白），禁用态由整钮 opacity .4 淡化。
                      .colorFilter($r('sys.color.font_on_primary'))
                  }
                }
                .key('desktopComposerSubmit').width(32).height(32)
                // InputBar.module.css .primary 的两个品牌色同时用于实底与沉浸材质。
                // sending 保持正常亮度，但禁用期间不响应悬停。
                .hoverEffect(HoverEffect.None)
                .backgroundColor(inTabBar && this.composerSendMaterial !== undefined && !this.primaryShowsDisabledStyle() ? Color.Transparent :
                  (this.primaryHovered() ?
                    $r('app.color.desktop_composer_submit_hover') : $r('app.color.desktop_state_business_primary')))
                .animation({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: Curve.Ease })
                .stateEffect(false) // ArkUI 已对禁用 Button 整体降透明度，避免二次淡化。
                .onHover((hovered: boolean): void => { this.controlHover('composerSubmit', hovered); })
                .systemMaterial(inTabBar && !this.primaryShowsDisabledStyle() ?
                  (this.primaryHovered() && this.composerSendMaterialHover !== undefined ?
                    this.composerSendMaterialHover : this.composerSendMaterial) : undefined)
                .focusOnTouch(false).focusBox(desktopFocusBox())
                .accessibilityText(this.primaryStops() ? $r('app.string.desktop_chat_stop') :
                  this.promptSending() ? $r('app.string.desktop_composer_sending') :
                    this.canContinue() ? $r('app.string.desktop_chat_continue') :
                  (this.snapshot?.running && this.hasDraft() ? (this.snapshot.busyEnterSteers ?
                    $r('app.string.desktop_chat_steer') : $r('app.string.desktop_chat_queue')) :
                    $r('app.string.desktop_chat_send')))
                .enabled(!this.primaryDisabled())
                .onClick((): void => {
                  if (this.primaryStops()) {
                    this.stopFromComposer();
                  } else if (this.canContinue()) {
                    if (this.composerActionCurrent(SESSION_PROMPT_ENDPOINT)) {
                      this.onContinue(this.snapshot?.continuationSequence ?? -1);
                    }
                  } else {
                    this.handleSend();
                  }
                })
              }
            }.flexShrink(0)
          }
        }.width(this.composerTrailingWidth()).flexShrink(0)
      }
      .width('100%').constraintSize({ minHeight: this.snapshot?.coldPaint ? COMPOSER_MIN_HEIGHT + 8 : Math.max(COMPOSER_MIN_HEIGHT + 8, this.startupToolbarHeight) })
      // WebUI 的工具行是 .row（padding 4px 8px 8px，InputBar.module.css:279，行高 44 由内容撑开、没有 min-height）；
      // 原生这一行是可换行 Flex，左右加到 12 后发送键会被挤到第二行（实测 submit 比其它控件低 70 设备像素），
      // 所以只补 WebUI 的上下内边距（4/8，下沿 36+8=44），左右仍沿用卡片自己的 COMPOSER_DOCK_INSET。
      .padding({ left: COMPOSER_DOCK_INSET, right: COMPOSER_DOCK_INSET, top: 4, bottom: 8 })
      .onSizeChange((_old: SizeOptions, size: SizeOptions): void => {
        const height = Number(size.height);
        if (this.snapshot?.coldPaint && height > 0 && height !== this.startupToolbarHeight) { this.startupToolbarHeight = height; }
        const width = Number(size.width);
        if (width > 0 && width !== this.composerToolbarWidth) { this.composerToolbarWidth = width; }
      })
      // conversation.composer.dock 独立停靠槽：只在有实测高度时让出空间并上报矩形；
      // 高度为 0 时节点完全不出现，官方按钮、原版扩展与旧 composer-dock 菜单布局不变。
      if (this.composerDockExtent() > 0) {
        Blank().key('desktopComposerDockSeat').width('100%').height(this.composerDockExtent())
          .margin({ top: 12 })
          .hitTestBehavior(this.composerDockInteractive() ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel('no-hide-descendants')
          .onAreaChange((_previous: Area, area: Area): void => {
            this.takeComposerSeatRect(COMPOSER_DOCK_SEAT_ID, area);
          })
      }
    }
    .key(this.hasConversationWidthAxis() ? 'desktopConversationWidthComposer' : 'desktopConversationComposerCard')
    // composer / composer.bar 由外部插件整段接管时，原生输入卡让位给原版控件（未接管即原生）。
    .visibility(this.composerCardVisibility())
    .width('100%').constraintSize({ maxWidth: this.composerContentWidth() })
    // WebUI 的输入卡（InputBar.module.css 的 .card）有 8px 顶部内边距，正文区自己再留 4px（.input 的 padding-top），
    // 合计 12；原生此前只有正文区 10。
    .padding({ top: 8 })
    .enabled(this.composerCardInteractive())
    .hitTestBehavior(this.composerCardInteractive() ? HitTestMode.Default : HitTestMode.None)
    .accessibilityLevel(this.composerCardInteractive() ? 'auto' : 'no-hide-descendants')
    .onAreaChange((_previous: Area, area: Area): void => {
      this.inputOverlayCardX = Number(area.globalPosition.x);
      this.inputOverlayCardY = Number(area.globalPosition.y);
      this.inputOverlayCardWidth = Number(area.width);
      this.inputOverlayCardHeight = Number(area.height);
      this.updateInputOverlayAnchor();
      this.takeComposerSeatRect('conversation.composer', area);
      this.takeComposerSeatRect('conversation.composer.bar', area);
    })
    .bindPopup(this.launcherAnchored(), { builder: this.CommandPopup(), placement: Placement.TopLeft,
      enableArrow: false, mask: true, focusable: true, radius: DESKTOP_RADIUS_LG,
      systemMaterial: desktopMenuOptions(Placement.TopLeft).systemMaterial,
      targetSpace: 4,
      onStateChange: (event): void => { this.composerPopupChanged(true, event.isVisible); } })
    // WebUI `.card` 本身 `border: 0`，描边走 elevation-soft 的 0.5px l2 发丝（InputBar.module.css:68-69；
    // gradient-shadow-text.css:33,38-39）；悬浮拖入时改品牌色。ArkUI 只能叠一层投影，第二层柔光记平台限制。
    // 拖入描边取 `desktop_state_business_primary`（R15 D15-10/V15-06 收口）：WebUI 输入卡拖入是全屏 DropOverlay 蒙层、
    // 不画卡边（ComposerAttachments.tsx:168-174），原生以品牌蓝描边近似投放目标高亮，不沿用 Harmony 系统品牌蓝。
    .border({ width: DESKTOP_HAIRLINE_BORDER, radius: 28,
      color: this.attachmentOver ? $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l2') })
    // 非 tabBar 材质回退取 WebUI `.card` 的 `--dsw-specific-input-major`（InputBar.module.css:71；
    // design-platform.css:317,471），与既有 `desktop_surface_layer2` 亮/暗两档等值。
    .backgroundColor(inTabBar ? Color.Transparent : $r('app.color.desktop_surface_layer2'))
    .shadow({ radius: 14, offsetY: 4, color: $r('app.color.desktop_composer_shadow'), fill: false })
    .systemMaterial(inTabBar ? this.composerSystemMaterial : undefined)
    .overlay(this.ComposerSkinLace(), { align: Alignment.Top })
    .clip(inTabBar)
    .allowDrop(DESKTOP_ATTACHMENT_DROP_TYPES)
    .onKeyEvent((event: KeyEvent): boolean => this.composerCardInteractive() ? this.stopShortcutKey(event, 'composer') : false)
    .onDragEnter((): void => { this.attachmentOver = this.composerAttachmentIntakeAvailable(); })
    .onDragMove((event: DragEvent): void => {
      event.setResult(this.composerAttachmentIntakeAvailable() ? DragResult.DROP_ENABLED : DragResult.DROP_DISABLED);
    })
    .onDragLeave((): void => { this.attachmentOver = false; })
    .onDrop((event: DragEvent): void => { this.dropAttachments(event); })
  }

  /** 订阅（或换订）自动化任务目录；watch 会立即回调一次当前快照。 */
  private bindScheduleCatalog(): void {
    const catalog = this.scheduleCatalog;
    this.stopScheduleWatch?.();
    this.stopScheduleWatch = undefined;
    this.scheduleCatalogOwner = catalog;
    this.scheduleCatalogTasks = [];
    if (catalog === undefined) {
      this.applyScheduleSessionTasks();
      return;
    }
    this.stopScheduleWatch = catalog.watch((snapshot: DesktopScheduleCatalogSnapshot): void => {
      this.scheduleCatalogTasks = snapshot.tasks;
      this.applyScheduleSessionTasks();
    });
  }

  /** 重算本会话的 active 任务 id；结果逐项相同就不重建数组（避免无谓刷新）。 */
  private applyScheduleSessionTasks(): void {
    const ids = desktopScheduleSessionTaskIds(this.scheduleCatalogTasks, this.sessionId);
    let same = ids.length === this.scheduleTaskIds.length;
    if (same) {
      for (let index = 0; index < ids.length; index++) {
        if (ids[index] !== this.scheduleTaskIds[index]) { same = false; break; }
      }
    }
    if (same) { return; }
    this.scheduleTaskIds = ids;
  }

  private scheduleChipLabel(): string {
    const count = this.scheduleTaskIds.length;
    if (count <= 0) { return ''; }
    const title = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_schedule_session_tasks').id, count);
    return title ?? '';
  }

  /**
   * 会话头的自动化任务 chip（WebUI `ScheduleCatalogAction` 的 order −5，坐在溢出菜单左侧）：
   * 28×28 图标钮、16 的时钟 glyph、margin-left 4；语义只走 accessibilityText（带条数），
   * 0 条不挂载、不占位。点击聚焦「下次运行最早」的那条任务详情。
   */
  private headerUtilityHovered(key: string, enabled: boolean): boolean {
    return enabled && this.hoverPointer && this.hoveredControl === key;
  }

  private scheduleChipEmphasized(): boolean {
    return this.headerUtilityHovered('headerSchedule', true) || this.scheduleChipFocused;
  }

  @Builder
  private SessionScheduleChip() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // WebUI ScheduleCatalogAction.module.css:10-39 `.trigger`：28 圆钮、label-tertiary；hover / focus-visible 铺 hover 底并升 label-secondary。
      Image($r('app.media.dsh_clock_outline')).width(16).height(16).supportSvg2(true)
        .colorFilter(this.scheduleChipEmphasized() ? $r('app.color.desktop_surface_label_secondary') :
          $r('app.color.desktop_surface_label_tertiary'))
        .accessibilityLevel('no')
    }
    .key('desktopSessionScheduleChip').width(28).height(28).padding(0).margin({ left: 4 }).focusOnTouch(false)
    .borderRadius(28).hoverEffect(HoverEffect.None)
    .backgroundColor(this.scheduleChipEmphasized() ? $r('app.color.desktop_surface_hover') : Color.Transparent)
    .onHover((hovered: boolean): void => { this.controlHover('headerSchedule', hovered); })
    .onFocus((): void => { if (!this.scheduleChipFocused) { this.scheduleChipFocused = true; } })
    .onBlur((): void => { if (this.scheduleChipFocused) { this.scheduleChipFocused = false; } })
    .focusBox(desktopFocusBox())
    .accessibilityText(this.scheduleChipLabel())
    .onClick((): void => {
      const taskId = this.scheduleTaskIds.length > 0 ? this.scheduleTaskIds[0] : '';
      if (taskId.length > 0) { this.onScheduleTask(taskId); }
    })
  }

  @Builder
  private ConversationContents() {
    Column() {
      // WebUI 的标题行簇（ConversationRoot.module.css 的 .titleCluster）gap 固定 10px（原生原先窄宽压到 4）；
      // 唯一的窄宽规则是 `@container (max-width: 460px) { .headerActions { gap: 8px } }`（:178-182），
      // 原生用同一个 Row 间距承载标题↔预设动作组，因此只在 ≤460 时 10→8，其余内距/间距不随窄宽改写。
      Row({ space: this.compactHeader ? 8 : 10 }) {
        if (this.snapshot?.subagent !== undefined) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Image($r('app.media.dsh_browser_chevron_left_outline')).width(12).height(12).supportSvg2(true)
                .colorFilter($r('app.color.desktop_surface_label_tertiary'))
              if (!this.compactHeader) {
                // 父级面包屑 .crumb：14/20、label-tertiary，padding 4/8、radius-md（ConversationRoot.module.css:143-163）。
                Text(this.subagentParentTitle()).fontSize(Fs.SECONDARY).lineHeight(20).maxLines(1)
                  .fontColor($r('app.color.desktop_surface_label_tertiary'))
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }
          }.key('desktopSubagentParent').height(28).constraintSize({ maxWidth: 140 }).focusOnTouch(false)
            .focusBox(desktopFocusBox())
            .hoverEffect(HoverEffect.None)
            .borderRadius(Radius.M)
            .padding({ left: 8, right: 8 })
            .backgroundColor(this.hoverPointer && this.hoveredControl === 'subagentParentCrumb' ?
              $r('app.color.desktop_surface_hover') : Color.Transparent)
            .onHover((hovered: boolean): void => { this.controlHover('subagentParentCrumb', hovered); })
            .accessibilityText(desktopConversationTemplate(this.conversationCopy.backToParent,
              this.subagentParentTitle())).onClick((): void => {
              const child = this.snapshot?.subagent;
              if (child !== undefined) { this.onSubagentParent(child); }
            })
        }
        // 随包 WebUI 的标题行只有一行 14/20 的会话面包屑（工作区名不进标题行，靠侧栏分组表达），
        // 文字行高 20，行容器最小高 30（ConversationRoot.module.css 的 .titleRow min-height: 30px）。
        // 有页签的条带是 10 上 + 30 行 + (10 + 25) 页签 ≈ 75（.header 的 min-height 76 是下限，
        // :28）；无页签有标题时补 10 下内边距（:33-36）；**空白会话**另走 .headerBlank，只剩
        // 「10 内边距 + 30 标题行」的 40 高，并去掉下内边距与分隔线（:38-45）。
        Row() {
          // WebUI 的 .crumb 自身带 4/8 内边距与 radius-md 12 圆角，集群的 -4 外边距抵消后文字落在
          // 20 + 8 = 28（ConversationRoot.module.css:143-157）；当前会话是 .crumbCurrent，
          // 没有 hover 底色（:165-169），所以只补内边距和圆角。
          Text(this.title).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).lineHeight(20)
            .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .padding({ left: 8, right: 8, top: 4, bottom: 4 }).borderRadius(Radius.M)
            // WebUI ConversationRoot.module.css:143-157 `.crumb{max-width:220px}`。
            .constraintSize({ maxWidth: 220 })
            .visibility(this.blankHeaderChrome() ? Visibility.Hidden : Visibility.Visible)
            .key('desktopConversationTitleMenu').id(this.composerFocusId + '-title')
            // Visibility.Hidden 仍可能被纳入 Tab 序列（见 DesktopBrowserPane Go 钮）：空白会话标题必须不可聚焦。
            .focusable(!this.blankHeaderChrome() && (this.sessionTitleActions.length > 0 || this.hasSessionOpenInApp()))
            .tabIndex(this.blankHeaderChrome() ? -1 : 0).focusOnTouch(false)
            .accessibilityLevel(this.blankHeaderChrome() ? 'no-hide-descendants' : 'auto')
            .onAreaChange((_previous: Area, area: Area): void => { this.sessionTitleHeight = Number(area.height); })
            .onMouse((event: MouseEvent): void => { this.sessionTitleContextMouse(event); })
            .onKeyPreIme((event: KeyEvent): boolean => this.sessionTitleContextKey(event))
            .priorityGesture(LongPressGesture({ duration: 420 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
              .onAction((event: GestureEvent): void => {
                const point = event.fingerList[0];
                if (point !== undefined) { this.openSessionTitleContext({ x: point.localX, y: point.localY - this.sessionTitleHeight }); }
              }))
            .bindContextMenu(this.sessionTitleContextOwner !== '', this.SessionTitleContextMenu(),
              this.sessionTitleContextOptions())
        }
        .alignItems(VerticalAlign.Center).layoutWeight(1)
        .constraintSize({ minHeight: 30 })
        if (this.showAgentPreset()) {
          DesktopAgentPresetPicker({ host: this.host, sessionId: this.snapshot?.sessionId ?? '',
            presetId: this.agentPresetId(), editable: this.canSelectAgentPreset(), developerTools: this.developerTools })
            .constraintSize({ maxWidth: this.compactHeader ? 85 : 180 })
            .visibility(this.blankHeaderChrome() ? Visibility.Hidden : Visibility.Visible)
            .enabled(!this.blankHeaderChrome())
            .accessibilityLevel(this.blankHeaderChrome() ? 'no-hide-descendants' : 'auto')
        }
        // WebUI 头部右侧是 .headerUtilities：gap 8 的一整组 28 图标钮，与标题簇之间 margin-left 20
        // （ConversationRoot.module.css:184-190）；原生此前工具钮与标题同属一个 gap 10 的 Row，组内也是 10。
        // 组内所有前景取 label-secondary（.headerMenuButton，:196-206；SessionPanelToggle，:9），
        // 只有环境钮展开时升到 label-primary 并挂 interactive-bg-active 底（:13-16）。
        Row({ space: 8 }) {
          // WebUI 头部右侧的工具按钮在 50 高的头部条带、30 高的标题行里是 28（ConversationSession 的
          // headerUtilities 插槽与 contextMenu.button 实测 54 设备像素 ≈ 28vp）；原生原先一律 34，比 WebUI 大一号。
          if (this.headerToolsVisible()) {
            if (this.embedded) {
              Button(this.conversationCopy.mainArea, { buttonStyle: ButtonStyleMode.TEXTUAL })
                .fontSize(Fs.CAPTION).height(28).focusOnTouch(false).focusBox(desktopFocusBox())
                .key('desktopDockChatPromote').accessibilityText(this.conversationCopy.openInMainArea).onClick(this.onOpenMain)
            } else {
              if (this.snapshot?.sessionId) {
                Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                  this.SessionPanelGlyph()
                }.key(SESSION_PANEL_TOGGLE_ID).id(SESSION_PANEL_TOGGLE_ID).width(28).height(28).padding(0).focusOnTouch(false)
                  .focusBox(desktopFocusBox())
                  .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
                  .backgroundColor(this.sessionPanelToggleFill())
                  .onHover((hovered: boolean): void => { this.controlHover('headerPanel', hovered); })
                  .opacity(this.canShowSessionPanel() ? 1 : 0.4)
                  .enabled(this.canShowSessionPanel()).accessibilitySelected(this.sessionPanelShown())
                  .accessibilityDescription(this.sessionPanelRunningDescription())
                  .accessibilityText(!this.canShowSessionPanel() ? $r('app.string.desktop_session_environment_unavailable') :
                    this.sessionPanelShown() ? $r('app.string.desktop_session_environment_hide') :
                      $r('app.string.desktop_session_environment_show'))
                  .onAreaChange((_previous: Area, area: Area): void => { this.sessionPanelToggleArea = area; })
                  .onClick((): void => { this.toggleSessionPanel(); })
              }
              Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Image($r('app.media.dsh_file_folder')).width(18).height(18).supportSvg2(true)
                  .colorFilter($r('app.color.desktop_surface_label_secondary'))
              }
                .key('desktopWorkspaceFiles').width(28).height(28).padding(0).focusOnTouch(false)
                .focusBox(desktopFocusBox())
                .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
                .backgroundColor(this.headerUtilityHovered('headerFiles', true) ?
                  $r('app.color.desktop_surface_hover') : Color.Transparent)
                .onHover((hovered: boolean): void => { this.controlHover('headerFiles', hovered); })
                .accessibilityText(this.conversationCopy.workspaceFiles).accessibilitySelected(this.filesOpen).onClick(this.onFiles)
              if (this.snapshot?.timeline !== undefined) {
                Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                  Image($r('app.media.dsh_timeline_icon')).width(16).height(16)
                    .supportSvg2(true).accessibilityLevel('no')
                    .colorFilter($r('app.color.desktop_surface_label_secondary'))
                }.key('desktopConversationTimeline').width(28).height(28).padding(0).focusOnTouch(false)
                  .focusBox(desktopFocusBox())
                  .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
                  .backgroundColor(this.headerUtilityHovered('headerTimeline', true) ?
                    $r('app.color.desktop_surface_hover') : Color.Transparent)
                  .onHover((hovered: boolean): void => { this.controlHover('headerTimeline', hovered); })
                  .accessibilityText($r('app.string.desktop_timeline_title')).accessibilitySelected(this.timelineOpen)
                  .onClick(this.onTimeline)
              }
              Button(this.conversationCopy.terminal, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                .constraintSize({ minWidth: 40, maxWidth: 96 }).height(28).padding({ left: 4, right: 4 }).focusOnTouch(false)
                .focusBox(desktopFocusBox())
                .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
                .backgroundColor(this.headerUtilityHovered('headerTerminal', true) ?
                  $r('app.color.desktop_surface_hover') : Color.Transparent)
                .onHover((hovered: boolean): void => { this.controlHover('headerTerminal', hovered); })
                .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })
                .accessibilitySelected(this.terminalOpen)
                .onClick(this.onTerminal)
              // 会话头部「插件工具」：宿主在线且有真实会话时才有，按需打开原版会话工具浮层。
              if (this.pluginToolsAvailable()) {
                Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                  Image($r('app.media.dsh_cordis_plugin_outline')).width(16).height(16).supportSvg2(true)
                    .accessibilityLevel('no')
                    .colorFilter($r('app.color.desktop_surface_label_secondary'))
                }.key('desktopSessionPluginTools').width(28).height(28).padding(0).focusOnTouch(false)
                  .focusBox(desktopFocusBox())
                  .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
                  .backgroundColor(this.pluginToolsOpen ? $r('app.color.desktop_surface_active') :
                    this.headerUtilityHovered('headerPluginTools', true) ?
                      $r('app.color.desktop_surface_hover') : Color.Transparent)
                  .onHover((hovered: boolean): void => { this.controlHover('headerPluginTools', hovered); })
                  .accessibilitySelected(this.pluginToolsOpen)
                  .accessibilityText($r('app.string.desktop_native_plugin_session_title'))
                  .onClick((): void => { this.togglePluginTools(); })
              }
              // WebUI 头部右侧的工具按钮一律是 28~34 的纯图标按钮（ConversationSession 的
              // headerUtilities 插槽 + contextMenu.button），只有 Agent 预设带文字。原生长会话里
              // 这颗「用旧 WebUI 打开当前会话」的文本按钮要占 400 多 px，把会话标题挤成省略号；
              // 改成图标按钮后标题拿回整段宽度，语义仍由 accessibilityText 提供。
              Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Image($r('app.media.dsh_browser_link_outline')).width(16).height(16).supportSvg2(true)
                  .colorFilter($r('app.color.desktop_surface_label_secondary'))
              }.key('desktopOpenCompatSession').width(28).height(28).padding(0).focusOnTouch(false)
                .focusBox(desktopFocusBox())
                .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
                .backgroundColor(this.headerUtilityHovered('headerWeb', true) ?
                  $r('app.color.desktop_surface_hover') : Color.Transparent)
                .onHover((hovered: boolean): void => { this.controlHover('headerWeb', hovered); })
                .accessibilityText($r('app.string.desktop_experiment_open_web')).onClick(this.onWeb)
            }
            if (!this.embedded && !this.blankHeaderChrome() && this.scheduleTaskIds.length > 0) {
              this.SessionScheduleChip()
            }
            // WebUI 的 .headerMenuButton svg 是 15×15（ConversationRoot.module.css:203-206），钮 28。
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              // WebUI context-menu/Button.module.css:38-48 + primitives/Button.module.css:28-48 `.toolbar`：sm ghost 钮，28×28、radius-sm 8、label-secondary；
              // 禁用 opacity 0.4 且不铺 hover（:18-21 / :46-48）。
              Image($r('app.media.dsh_session_ellipsis')).width(15).height(15).supportSvg2(true).draggable(false)
                .colorFilter($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('no')
            }.key('desktopSessionMore').width(28).height(28).padding(0).focusOnTouch(false)
              .focusBox(desktopFocusBox())
              .borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
              .backgroundColor(this.headerUtilityHovered('headerMore', this.snapshot?.loading === false) ?
                $r('app.color.desktop_surface_hover') : Color.Transparent)
              .onHover((hovered: boolean): void => { this.controlHover('headerMore', hovered); })
              .opacity(this.snapshot?.loading === false ? 1 : 0.4)
              .accessibilityText($r('app.string.a11y_more_session_actions')).enabled(this.snapshot?.loading === false)
              .bindMenu(this.sessionMenu(), desktopMenuOptions(Placement.BottomRight))
          }
          // 头部右缘的会话收展钮属于主会话壳；右坞嵌入聊天没有这条 headerCorner（WebUI
          // 由 dockkit 页签条承载面板控制），且嵌入宿主不注入 onRightDock，不能留一个无效钮。
          if (!this.embedded) {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Image($r('app.media.sidebar_toggle')).width(15).height(15).rotate({ angle: 180 })
                .colorFilter($r('app.color.desktop_surface_label_secondary'))
            }.key('desktopToggleRightDock').width(28).height(28).padding(0).focusOnTouch(false)
              .focusBox(desktopFocusBox())
              .margin({ right: -16 }).borderRadius(DESKTOP_RADIUS_SM).hoverEffect(HoverEffect.None)
              .backgroundColor(this.hoverPointer && this.hoveredControl === 'headerDock' ?
                $r('app.color.desktop_surface_hover') : Color.Transparent)
              .onHover((hovered: boolean): void => { this.controlHover('headerDock', hovered); })
              .accessibilityText(this.rightDockOpen ? this.conversationCopy.collapseRightDock :
                this.conversationCopy.expandRightDock)
              .accessibilitySelected(this.rightDockOpen).onClick(this.onRightDock)
          }
        }
        // WebUI ConversationRoot.module.css:91-102/171-190：titleCluster gap 10（≤460 时 8），其内 headerActions
        // 即使为空仍是 flex 项占一个 gap；headerUtilities 另有 margin-left 20。组内统一 8。
        .margin({ left: this.showAgentPreset() ? 20 - (this.compactHeader ? 8 : 10) :
          (this.compactHeader ? 8 : 10) + 20 })
      }
      // 空白会话走 .headerBlank：10 内边距 + 30 标题行 = 40，且不补下内边距、不画分隔线（同文件:38-45）。
      .width('100%').height(this.blankHeaderChrome() ? 40 : 50)
      .padding({
        top: 10, bottom: this.blankHeaderChrome() ? 0 : 10,
        // WebUI .header 内距固定 `10px 28px 0 20px`（ConversationRoot.module.css:29），窄宽不压内距。
        left: 20, right: 28
      })
      // WebUI 的 .header 带一条 0.5px 的 border-bottom（--dsw-alias-border-l3，ConversationRoot.module.css:30），
      // 但 `.header:where(:not(:has(.tabs)))` 之外的带子不画线（同文件:33-36），空白态 .headerBlank 直接
      // border-bottom:none（:44）。分隔线取 desktop_chrome_divider（l3：亮 0.12 / 暗 0.16）。
      .border({
        width: { bottom: this.blankHeaderChrome() ? 0 : (this.showsViewTabs() ? 0 : 0.5) },
        color: $r('app.color.desktop_chrome_divider')
      })
      .onAreaChange((_, area: Area): void => {
        this.paneWidth = Number(area.width);
        // WebUI 会话头唯一的窄宽断点是标题行容器 `@container (max-width: 460px)`（ConversationRoot.module.css:178）。
        this.compactHeader = this.paneWidth <= 460;
      })
      // 整域替换（第五轮）：头部整域出现真实第三方注册、且这一层确实挂着时，原生标题行让位。
      // 用 Hidden 而不是 None —— 头部占位保留，量到的 conversationBodyTop 才不会塌，
      // 正文面 / 原生正文的位置不会因为让位而跳动；未命中即立刻回到 Visible。
      .visibility(this.regionHeaderReplacesNative() ? Visibility.Hidden : Visibility.Visible)
      .enabled(!this.regionHeaderReplacesNative())
      .accessibilityLevel(this.regionHeaderReplacesNative() ? 'no-hide-descendants' : 'auto')
      // WebUI 只在存在第二个视图时才渲染这行页签（ConversationSession 的 showTabs = tabs.length > 1，
      // 且空白会话的 hideChrome 会把它整行去掉，:119）；原生此前只要打开了插件入口就常驻一行
      // 只有「对话」的页签，与随包 WebUI 的行数不一致。
      // 与头部行边框共用 showsViewTabs()，保证任何时刻只有一条 0.5 分隔线。
      if (this.showsViewTabs()) {
        this.ConversationTabs()
      }
      if (this.snapshot?.loading) {
        // WebUI 的打开中状态是历史列首的一行 13/18 label-tertiary 文案（ChatView.tsx:252、
        // ChatView.module.css:212-216 的 .hint，列顶 16 是 .scroll 的 padding，:32）；
        // 原生此前是一个贴左缘的 22 转圈，形态与位置都与参考不同。
        Text($r('app.string.desktop_chat_open_loading')).fontSize(Fs.COMPACT).lineHeight(18)
          .fontColor($r('sys.color.font_tertiary')).width('100%').textAlign(TextAlign.Center)
          .padding({ top: TRANSCRIPT_VERTICAL_INSET })
          // 载入提示也在头部整域的覆盖范围内，让位时同样隐藏（占位保留，正文起点不跳）。
          .visibility(this.regionHeaderReplacesNative() ? Visibility.Hidden : Visibility.Visible)
          .enabled(!this.regionHeaderReplacesNative())
          .accessibilityLevel(this.regionHeaderReplacesNative() ? 'no-hide-descendants' : 'auto')
      }
      Stack({ alignContent: Alignment.Bottom }) {
        this.ConversationBody()
        this.ConversationFooter()
      }.width('100%').layoutWeight(1)
      // 正文 / 底部栈的**原位几何**：`position.y` 就是标题行 + 页签 + 载入提示后的起点，
      // 高度减去底部输入区实测高度即正文区。两段整域面据此对齐，不用 100% 盖住输入。
      .onAreaChange((_previous: Area, area: Area): void => {
        const top: number = Math.round(Number(area.position.y));
        const height: number = Math.round(Number(area.height));
        if (top !== this.conversationBodyTop) { this.conversationBodyTop = top; }
        if (height !== this.conversationBodyHeight) { this.conversationBodyHeight = height; }
      })
    }.width('100%').height('100%')
  }

  private composerTranscriptOverlap(): number {
    if (this.composerSystemMaterial === undefined || this.showsNewSessionHero() ||
      this.showTrajectory || !this.subagentCanSend() ||
      !this.composerControlsVisible() || this.composerDockTop < 0) { return 0; }
    // 审核、修复和发送提示等独立于 TabBar 的内容仍为正文留出空间。
    return this.composerDockTop === this.conversationFooterTop ? this.conversationFooterHeight : 0;
  }

  @Builder
  private ComposerDock(inTabBar: boolean) {
    Column({ space: 6 }) {
      if (this.subagentCanSend()) {
        if (this.sessionId) {
          DesktopTodoDock({ todos: this.snapshot?.todos ?? [], sessionId: this.sessionId,
            panelVisible: this.composerControlsVisible(), contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET) })
        }
        if (this.snapshot?.goal !== undefined && this.snapshot.goal.phase !== 'complete') {
          DesktopGoalBar({ goal: this.snapshot.goal, busy: this.busy, contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET),
            onAction: this.onGoalAction })
        }
        if (this.snapshot?.timelineTree !== undefined) {
          ForEach([this.snapshot?.sessionId ?? ''], (_owner: string): void => {
            DesktopTimelineDock({ owner: this.snapshot?.sessionId ?? '', tree: this.snapshot?.timelineTree,
              contentMaxWidth: this.dockContentWidth(2 * COMPOSER_DOCK_INSET),
              showing: this.timelineRoot === this.snapshot?.timelineTree?.id, removable: this.canRemoveTimelineDraft(),
              decimals: this.timelineDecimals, segmented: this.timelineSegmented,
              onToggle: this.onTimelineDockToggle, onRemove: this.onTimelineDockRemove })
          }, (owner: string): string => owner)
        }
      }
      if ((this.snapshot?.queue.length ?? 0) > 0) {
        DesktopQueueDock({ sessionId: this.sessionId, rows: this.snapshot?.queue ?? [],
          contentMaxWidth: this.dockContentWidth(4 * COMPOSER_DOCK_INSET),
          running: this.snapshot?.running === true, mutable: this.subagentCanSend(), host: this.host,
          attached: this.subagentCanSend() && this.visibleInteraction().length === 0 && this.questionReview() === undefined,
          skills: this.snapshot?.skills, skillLookupEnabled: this.snapshot?.subagent === undefined,
          codeFamily: this.typography.codeFamily, onSkillsNeeded: this.onLoadSkills, onAction: this.onQueueAction })
      }
      if (this.subagentCanSend()) {
        this.Composer(inTabBar)
      }
    }.width('100%')
      .onAreaChange((_previous: Area, current: Area): void => {
        this.composerDockTop = Math.round(Number(current.globalPosition.y));
      })
  }

  @Builder
  private ComposerTabBar() {
    this.ComposerDock(true)
  }

  @Builder
  private ComposerTabs() {
    // 正文仍由外层 Stack 叠放。底栏这里只承载使用系统材质的停靠卡和输入卡。
    Tabs({ barPosition: BarPosition.End, barModifier: this.composerBarModifier }) {
      TabContent() {
        Column().height(0)
      }.tabBar(this.ComposerTabBar)
    }
    .width('100%').constraintSize({ maxWidth: this.composerContentWidth() })
    .height('auto').barHeight('auto', true)
    .scrollable(false).divider(null)
    .barBackgroundColor(Color.Transparent)
    .clip(false)
  }

  /**
   * R265：原版文件树行内动作的隐藏 carrier（复用 userNodeProbeAvailable 的 conversation-node 1vp 探针）。
   * 固定挂在外层 build Stack、ConversationRegionLayers 之后的兄弟层：原版 Modal 可见时把同一实例
   * 在原位放大到整块面板，并抬到整域替换面之上承接真实点按 / 命中，不再被外层 ConversationRegionLayers
   * 盖住；原生正文的 visibility / enabled 仍只由 regionBodyReplacesNative 决定。
   * 只改尺寸 / opacity / 命中，不按 Modal 切换 builder 重建；缩回 1vp、toast 穿透、无障碍与槽位上报不变。
   */
  @Builder
  private FileRowCarrier() {
    if (this.userNodeProbeAvailable()) {
      DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
        mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE,
        // 默认仍是 1×1 不可见探针；只有父级确认「当前租约的原版 Modal 可交互」时，才把同一块
        // 已就绪 carrier 放开命中（Native 的 hiddenProbeSurface 会连带禁掉 ArkWeb 命中 / 焦点）。
        hiddenProbeSurface: !this.fileRowCarrierInteractive(),
        nativeFileRowHost: this.fileRowHostEnabled,
        fileRowRequest: this.fileRowRequest,
        fileRowInvoke: this.fileRowInvoke,
        onFileRowEvent: (raw: string): void => { this.acceptFileRowProbeEvent(raw); },
        onFileRowModalState: (state: DesktopFileRowModalState): void => {
          this.acceptFileRowProbeModalState(state);
        },
        sessionId: this.snapshot?.sessionId ?? '',
        pluginEpoch: this.pluginEpoch,
        onNodeSlots: (kinds: string[]): void => {
          this.onUserNodeSlotKinds(this.sessionId, kinds);
        },
        // 逐槽槽名（同一份台账的精确读数）：四个入口各认自己的真实槽名，空态不增加入口。
        onSeatSlotNames: (session: string, names: string[]): void => {
          this.onUserNodeSeatSlotNames(session, names);
          this.onNodeLaneSlots(session, names);
        } })
        // 1vp 而不是 0：0 高会让 ArkWeb 失去有效视口、页面台账读不出来（同其它探针）。
        // 绝对定位到父 Stack 左上角：探针在布局流里不占任何空间，hero / 输入卡 / 发送钮的基线
        // 一像素不动（历史 bug：Column 里的 1vp 子项把整块底栏顶高 1px）。不接命中、不进无障碍树。
        // R265：原版 Modal 出现时同一节点放大铺满整块面板（页面 CSS 只露出原版 dialog），
        // 不新建 WebView、不假装隐藏 Modal 已完成；关闭 / 租约撤销后立刻缩回 1×1。
        .position({ x: 0, y: 0 })
        .width(this.fileRowCarrierActive() ? '100%' : 1)
        .height(this.fileRowCarrierActive() ? '100%' : 1)
        .opacity(this.fileRowCarrierActive() ? 1 : 0)
        .zIndex(this.fileRowCarrierActive() ? 30 : 0)
        .hitTestBehavior(this.fileRowCarrierInteractive() ? HitTestMode.Default : HitTestMode.None)
        .accessibilityLevel(this.fileRowCarrierInteractive() ? 'auto' : 'no-hide-descendants')
    }
  }

  @Builder
  private ConversationBody() {
    // 叠加承载（寄生占位修复）：正文面只有一个参与布局的根 Stack。插件面 / 族注册探针一律是这层
    // Stack 里的叠加子项，不得再作为 Column 的直接兄弟占位。
    // 历史 bug：1vp 族注册探针在 Column 里实占 1vp，把新会话 hero、输入卡与发送钮整体从基线上顶 1px；
    // 全高 node-lane WebView 同样是 Column 兄弟，把正文 layoutWeight(1) 挤成 0。
    // 叠进 Stack 后：不占布局、不改文字区高度，正文测量原点（transcript Stack）与 node-lane 视口原点
    // 仍然重合，逐节点矩形（nodePaneX/Y）与宿主 responseRegion 的参考系一字不改。
    Stack({ alignContent: Alignment.TopStart }) {
      // 顺序要紧：空会话的 hero 栈必须排在 transcript 列表【之后】，才能压在列表上层拿到点击。
      // 早前 hero 在前、列表在后，列表是 height 100% 的滚动容器，即使没有一行也会吃掉整块内容区的
      // 触摸测试（点模型选择器 / 输入框 / 发送全无反应，侧栏不受影响）。
      Stack({ alignContent: this.showsNewSessionHero() ? Alignment.Center : Alignment.Start }) {
        // WebUI 的流式行间距完全由 --dsh-chat-flow-gap 决定（ChatView.module.css:82-86）：默认 4px，
        // 助手响应节点前后是 12px（同文件 :89-98 的 .flowItem[data-chat-group-part="response"]）。
        // 原生此前统一 12 并在过程行上额外补 4，导致过程行之间 20、其余 16，比 WebUI 松 8~16vp；
        // 这里取默认 4，响应行再单向下补 8（4 + 8 = 12）还原 WebUI 的节距。
        List({ space: 4, scroller: this.scroller }) {
          if (this.historyRowVisible) {
            ListItem() {
              DesktopChatHistoryEdge({
                status: desktopChatHistoryState(this.snapshot?.trajectoryHasEarlier === true,
                  this.snapshot?.wasPartialHistory === true, this.snapshot?.historyPaging === true,
                  this.historyProcessing, (this.snapshot?.historyError ?? '').length > 0),
                onLoad: (): void => { this.loadOlderMessages(); }
              })
            }.key('desktopChatHistoryRow')
          }
          LazyForEach(this.transcriptList, (cell: DesktopTranscriptListItem): void => {
            ListItem() {
              Row() {
                if (cell.row.process !== undefined) {
                  DesktopTranscriptDisclosureRow({ disclosure: this.transcriptDisclosure(cell.row.process.turn),
                    contentMaxWidth: this.transcriptContentWidth(), fontSize: this.typography.textSize,
                    onToggle: (): void => {
                      this.toggleTranscriptDisclosure(cell.row.process?.turn ?? -1);
                    } })
                } else if (cell.row.item !== undefined) {
                  this.TranscriptContent(cell.row.item, cell.row)
                }
              }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() })
                .key((this.embedded ? 'desktopEmbeddedConversationBody-' : 'desktopConversationWidthBody-') + cell.key)
                .justifyContent(FlexAlign.Center)
                // 原位通道（wave6）：按**真实行 key**记录这一行在屏幕上的矩形。
                // 命令行 / 过程行之外的行走空实现，不参与节点表；复用 / 出屏 / 重新布局都由这一处收敛。
                .onAreaChange((_oldArea: Area, area: Area): void => {
                  this.recordNodeLaneRect(cell, area);
                })
            }
            // WebUI 只有响应节点带 12px 节距：列表 space 4 之上给响应行上下各补 8 即可对齐；
            // 进程头行自身 16（：140-143），tail 行不吃下距（ChatView.module.css:82-98）。
            .margin({
              top: this.transcriptRowTopMargin(cell),
              bottom: this.transcriptRowBottomMargin(cell)
            })
          }, (cell: DesktopTranscriptListItem): string => cell.key)
          this.SubmissionRows('transcript')
          if (this.liveBlocks.length > 0 || this.partial.length > 0 || this.hostStartupSendNotice !== '') {
            ListItem() {
              // WebUI 的 assistant 块间距 16px（AssistantMarkdown.module.css:21），流式态同样取 16。
              Column({ space: 16 }) {
                if (this.liveBlocks.length > 0) {
                  ForEach(this.liveBlocks, (block: DesktopLiveAssistantBlock): void => {
                    if (block.kind === 'reasoning') {
                      this.LiveReasoning(block.index)
                    } else {
                      MarkdownRenderer({ text: this.liveBlockText(block.index), streaming: this.liveBlockRunning(block.index),
                        typography: this.typography, assetHost: this.host, assetSessionId: this.sessionId,
                        assetDirectory: this.sessionDirectory, onLink: this.onLink })
                    }
                  }, (block: DesktopLiveAssistantBlock): string => `${this.liveAttemptId}:${block.index}:${block.kind}`)
                } else if (this.partial.length > 0) {
                  MarkdownRenderer({ text: this.partial, streaming: true, typography: this.typography,
                    assetSessionId: this.sessionId, onLink: this.onLink })
                } else {
                  this.HostStartupSendRow()
                }
              }
              .key('desktopConversationLiveMarkdown').width('100%')
              .constraintSize({ maxWidth: this.transcriptContentWidth() }).alignItems(HorizontalAlign.Start)
              .onAreaChange((previous: Area, current: Area): void => {
                if (previous.height !== current.height) { this.scheduleTailFollow(); }
              })
            }
          }
          if (this.currentPreparingTool().length > 0) {
            ListItem() {
              Row({ space: 7 }) {
                if (this.currentPreparingTool() === 'skill') {
                  DesktopSkillToolRow({ view: desktopPreparingSkillTool(), callId: 'preparing',
                    bodySize: this.typography.textSize, bodyFamily: this.typography.textFamily })
                } else if (desktopCordisAction(this.currentPreparingTool())) {
                  Image(desktopCordisCardIcon(desktopCordisAction(this.currentPreparingTool())))
                    .width(14).height(14).supportSvg2(true).accessibilityLevel('no')
                  // WebUI CordisRunRow.module.css:18-25：卡片标题 = state-business-primary。
                  Text(desktopCordisCardTitle(desktopCordisAction(this.currentPreparingTool()))).fontSize(Fs.SECONDARY)
                    .fontColor($r('app.color.desktop_state_business_primary'))
                  LoadingProgress().key('desktopCordisPreparing-' + this.currentPreparingTool()).width(14).height(14)
                    .color($r('sys.color.font_tertiary'))
                    .accessibilityText($r('app.string.desktop_cordis_card_preparing'))
                } else {
                  // WebUI StateDot.module.css:53-57：spinner = label-tertiary。
                  LoadingProgress().width(16).height(16)
                    .color($r('sys.color.font_tertiary'))
                  Text(desktopConversationTemplate(this.conversationCopy.preparing,
                    this.currentPreparingTool())).fontSize(Fs.COMPACT)
                }
              }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() }).padding({ left: 7 })
            }
          }
          if (this.snapshot?.running || this.snapshot?.runningHolding) {
            ListItem() {
              Row() {
                DesktopChatRunningStatus({ startTime: this.snapshot?.runningStartedAt,
                  paused: this.snapshot?.runningPaused === true, holding: this.snapshot?.runningHolding === true,
                  showDivider: this.runningDivider(), bodySize: this.typography.textSize,
                  textFamily: this.typography.textFamily })
              }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() }).justifyContent(FlexAlign.Center)
            }
            // 运行状态行上距 12：flow space 4 + 8（ChatView.module.css:218-223；内部再留 4 达内容顶距 16）。
            .margin({ top: 8 })
          }
          this.SubmissionRows('steering')
        }
        .fadingEdge(true)
        .id(this.reasoningStickyScroll.viewportId).height('100%').width('100%').padding({ left: this.transcriptSideInset(),
          right: this.transcriptSideInset() + this.sessionPanelInset(), top: TRANSCRIPT_VERTICAL_INSET, bottom: TRANSCRIPT_VERTICAL_INSET })
        .alignListItem(ListItemAlign.Center)
        .contentEndOffset(this.outlineEndOffset + this.composerTranscriptOverlap())
        .cachedCount(2)
        .maintainVisibleContentPosition(true)
        .scrollBar(BarState.Auto)
        .onKeyEvent((event: KeyEvent): boolean => this.stopShortcutKey(event, 'transcript'))
        .onBlur((): void => { this.stopSequence.reset(); })
        .onWillScroll((offset: number, _state: ScrollState, source: ScrollSource): void => {
          this.yieldTailToReader(offset, source);
        })
        .onDidScroll((offset: number, _state: ScrollState): void => {
          this.markTranscriptScrolling();
          this.reasoningStickyScroll.refresh(this.getUIContext());
          this.trackChatScroll();
          this.onTranscriptScroll();
          // 滚动清理：逐节点矩形按滚动增量平移，出屏条目立刻从命中表里摘掉。
          this.shiftNodeLaneRects(offset);
        })
        .onAreaChange((_previous: Area, _current: Area): void => {
          this.reasoningStickyScroll.refresh(this.getUIContext());
        })
        .onScrollIndex((first: number, last: number): void => {
          if (this.showTrajectory) { return; }
          const offset = this.historyRowOffset();

          if (this.outlineBusyTurn < 0 && last - offset < this.messageCount - 1) { this.outlineEndOffset = 0; }
          this.outlineFirstVisible = this.visibleItemIndices[Math.max(0, first - offset)] ??
            Math.max(0, this.visibleTranscript.length - 1);
          const anchor = this.outlineFirstVisible + '/' + this.messageCount;
          if (anchor !== this.reportedAnchor) {
            this.reportedAnchor = anchor;
            this.onTranscriptAnchor(this.outlineFirstVisible, this.messageCount);
          }
          if (this.outlineWide) {
            this.outlineActiveTurn = this.visibleOutlineTurn();
          }
        })
        if (this.showsNewSessionHero()) {
          this.NewSessionHeroStack()
        }
        if (!this.showTrajectory && this.hasConversationWidthAxis()) {
          this.ConversationWidthHandle('left')
          this.ConversationWidthHandle('right')
        }
        if (!this.showTrajectory && this.outlineWide && this.snapshot?.loading === false && this.outlineItems.length >= 2) {
          DesktopTurnOutline({ items: this.outlineItems, activeTurn: this.outlineActiveTurn,
            busyTurn: this.outlineBusyTurn, transcriptHeight: this.outlineHeight - this.composerTranscriptOverlap(),
            onNavigate: (item: DesktopTurnOutlineItem): void => { this.navigateTurn(item); } })
            .margin({ left: this.sessionPanelDocked() ? Math.max(0, Math.min(12, this.widthGeometry.contentLeft - 32)) : 12 })
        }
        if (!this.showTrajectory && this.snapshot?.historyLoaded && !this.following && this.messageCount > 0) {
          DesktopChatReturnToTail({ onReturn: (): void => { this.returnToTail(); } })
            .position({ right: Math.max(this.embedded ? 24 : 32, this.hasConversationWidthAxis() ?
              this.transcriptWidth - this.widthGeometry.contentRight : (this.transcriptWidth - this.transcriptContentWidth()) / 2),
              bottom: 16 + this.composerTranscriptOverlap() })
        }
      }
      // 正文测量原点：这块 Stack 是 nodePaneX/Y 的唯一来源，高度必须撑满整块叠加面。
      // 这里绝不能再挂 layoutWeight / 任何固定高度兄弟 —— 它一旦被挤，正文与命中矩形同时归零。
        .width('100%').height('100%')
        .visibility(this.showTrajectory ? Visibility.None : Visibility.Visible)
        .enabled(!this.showTrajectory)
        .focusable(false)
        .hitTestBehavior(this.showTrajectory ? HitTestMode.None : HitTestMode.Default)
        .accessibilityLevel(this.showTrajectory ? 'no-hide-descendants' : 'auto')
        .onAreaChange((_old: Area, area: Area): void => {
          const width = Number(area.width);
          this.transcriptTop = Number(area.position.y);
          // 原位通道的坐标原点：正文 Stack 的屏幕位置。逐节点矩形都换算到它上面，
          // 与宿主 `responseRegion` 的参考系严格一致（同一块 Stack，vp = CSS px）。
          this.nodePaneX = Number(area.globalPosition.x);
          this.nodePaneY = Number(area.globalPosition.y);
          this.nodePaneMeasured = Number(area.width) > 0 && Number(area.height) > 0;
          const widthChanged = width > 0 && width !== this.transcriptWidth;
          if (widthChanged) {
            this.transcriptWidth = width;
            this.updateConversationWidth();
            this.reflowBeforeOnWidthChange();
          }
          const nextWide = this.transcriptWidth > 900;
          const nextHeight = Number(area.height);
          const heightChanged = nextHeight !== this.outlineHeight;
          const outlineChanged = nextWide !== this.outlineWide || heightChanged;
          this.outlineWide = nextWide;
          this.outlineHeight = nextHeight;
          // 外侧可见区变化会改变 node-lane 座位的合并裁剪；重新发布会触发投影刷新。
          if (heightChanged && (this.nodeCommandEnabled || this.nodeToolEnabled) && this.nodeSeatRects.size > 0) {
            this.queueNodeLanePublish();
          }
          // 同尺寸反复回调（焦点/子布局抖动）不重算大纲；宽度 / 高度或宽档真变了才刷新。
          if (widthChanged || outlineChanged) { this.refreshTurnOutline(); }
        })
      if (this.showTrajectory) {
        // 轨迹承载：原生托盘与插件面是同一块 Stack 上的两层。插件未 ready 时原生表就是最终形态，
        // 插件层透明、不接命中、不进无障碍树 —— 永远不挡原生托盘；两层同尺寸，切换不改任何几何。
        Stack({ alignContent: Alignment.TopStart }) {
          // 原生托盘兜底：轨迹表由 ArkUI 自绘；插件面未就绪时这块就是最终形态。
          // Visibility.Hidden 仍可能进 Tab 序列与读屏树（同 6718 权限药丸约定）：插件接管时
          // 用外层 Column 禁用后代并移出焦点/无障碍树，未就绪时保持原生表可用。
          Column() {
            DesktopTrajectoryPane({ host: this.host, readRecords: this.snapshot?.readTrajectory,
              inspectCall: this.inspectTrajectoryCall,
              revision: this.snapshot?.trajectoryRevision ?? 0,
              sessionId: this.snapshot?.sessionId ?? '', hasEarlier: this.snapshot?.hasEarlier ?? false,
              historyIncomplete: this.snapshot?.trajectoryHasEarlier ?? false,
              loading: this.snapshot?.loading ?? false, codeFamily: this.typography.codeFamily,
              codeSize: this.typography.codeSize, onEarlier: this.onEarlier })
              .width('100%').height('100%')
              // 整面替换（wave6）：原版轨迹表就绪后铺满承载面，原生表让位（保留节点与滚动位置，
              // 只是不再绘制），避免两张表叠在一起；未就绪 / 未注册时原生表照常是最终形态。
              .visibility(this.trajectoryPluginReady ? Visibility.Hidden : Visibility.Visible)
          }.width('100%').height('100%')
            .enabled(!this.trajectoryPluginReady)
            .focusable(false)
            .tabIndex(this.trajectoryPluginReady ? -1 : 0)
            .hitTestBehavior(this.trajectoryPluginReady ? HitTestMode.None : HitTestMode.Default)
            .accessibilityLevel(this.trajectoryPluginReady ? 'no-hide-descendants' : 'auto')
          // 插件优先（wave5）：同一会话的原版轨迹视图行由宿主打成规范 seat（可重入标记），
          // 这里只把已核验 seat 投影到原生托盘之上；未就绪时透明、不拦指针，原生表照常可用。
          if (this.trajectoryPluginAvailable()) {
            DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
              mode: DESKTOP_NATIVE_PLUGIN_MODE_TRAJECTORY_NODE,
              sessionId: this.snapshot?.sessionId ?? '',
              onNodeBody: (ready: boolean, _seats: number): void => {
                if (ready && !this.trajectoryPluginAvailable()) { return; }
                if (this.trajectoryPluginReady !== ready) { this.trajectoryPluginReady = ready; }
              } })
              .width('100%').height('100%')
              .opacity(this.trajectoryPluginReady ? 1 : 0)
              .hitTestBehavior(this.trajectoryPluginReady ? HitTestMode.Default : HitTestMode.None)
              .accessibilityLevel(this.trajectoryPluginReady ? 'auto' : 'no-hide-descendants')
              .zIndex(1)
          }
        }.width('100%').height('100%')
      }
      if (this.nodeLaneAvailable()) {
        DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE,
          sessionId: this.snapshot?.sessionId ?? '',
          pluginEpoch: this.pluginEpoch,
          onNodeBeforeSizes: (session: string, geometry: string, sizes: DesktopNativeBeforeSize[]): void => {
            this.acceptNodeBeforeSizes(session, geometry, sizes);
          },
          onNodeProjection: (session: string, keys: string[], geometry: string, heights: number[], settled: boolean): void => {
            this.acceptNodeProjection(session, keys, geometry, heights, settled);
          },
          isNodeProjectionCurrent: (session: string, geometry: string, hits: DesktopNativeNodeSeatRect[]): boolean =>
            this.isNodeProjectionCurrent(session, geometry, hits),
          nodeGeometry: this.nodeGeometryJson })
          // 只在已让位的行上截住指针；整页 Transparent 会把同一次点击也交给底下的原生按钮。
          .width('100%').height('100%')
          .zIndex(2)
          .hitTestBehavior(this.projectedNodeKeys.length > 0 ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel(this.projectedNodeKeys.length > 0 ? 'auto' : 'no-hide-descendants')
          .responseRegion(this.projectedNodeRegions())
          .mouseResponseRegion(this.projectedNodeRegions())
      }
    }.width('100%').height('100%').padding({
      bottom: this.conversationFooterHeight - this.composerTranscriptOverlap()
    })
    // 整域替换（第五轮）：正文面就绪且属于当前会话时，原生正文让位（Hidden 保留占位，
    // Stack 高度与底部输入区位置不变）；输入区 / 底部栈不在此列，永远保持原生可见可点。
    .visibility(this.regionBodyReplacesNative() ? Visibility.Hidden : Visibility.Visible)
    .enabled(!this.regionBodyReplacesNative())
    .accessibilityLevel(this.regionBodyReplacesNative() ? 'no-hide-descendants' : 'auto')
  }

  @Builder
  private ConversationFooter() {
    Column() {
      if (this.palette === 'reference' && this.referenceToken !== undefined && this.sessionId.length > 0 &&
        !this.embedded && this.pluginLaunchUrl.length > 0 && this.pluginCompatible) {
        DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER, hiddenProbeSurface: true, sessionId: this.sessionId,
          inputTriggerDraft: this.paletteDraft, inputTriggerCaret: this.inputTriggerCaptureCaret,
          inputTriggerRevision: this.inputTriggerRevision, inputTriggerPick: this.inputTriggerPick,
          onInputTriggerRows: (session: string, revision: number, rows: DesktopNativePluginMenuItem[]): void => {
            this.inputTriggerRowsChanged(session, revision, rows);
          },
          onInputTriggerInsert: (session: string, revision: number, start: number, end: number, text: string): void => {
            this.inputTriggerInsert(session, revision, start, end, text);
          } })
          .width(0).height(0).opacity(0).hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no-hide-descendants')
      }
      // R205 P1.1：既有命令菜单表面快照的隐藏读取面，只把第三方 commandUi 贡献行回传加号菜单；
      // 不重复打开原始命令浮层，点选走表面既有 select 桥。面板开合 / 会话切换 / 草稿世代变化时卸载清空。
      if (this.palette === 'commands' && this.sessionId.length > 0 && !this.embedded &&
        this.pluginLaunchUrl.length > 0 && this.pluginCompatible) {
        DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU, hiddenProbeSurface: true,
          sessionId: this.sessionId, pluginEpoch: this.pluginEpoch,
          commandMenuRowsReport: true,
          onInlineMenuRows: (rows: DesktopNativePluginMenuItem[]): void => {
            this.commandContributionRows = rows;
          },
          onInlineMenuFailure: (): void => {},
          onInlineMenuLegacy: (): void => {} })
          .width(0).height(0).opacity(0).hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no-hide-descendants')
      }
      if (!this.showTrajectory && this.snapshot?.historyRepair !== undefined) {
        Row() {
          Row({ space: 8 }) {
            if (this.snapshot?.historyRepair === 'loading') {
              LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
              Text($r('app.string.desktop_history_repair_loading')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
            } else {
              Text($r('app.string.desktop_history_repair_failed')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
              Button($r('app.string.desktop_experiment_retry'), { buttonStyle: ButtonStyleMode.TEXTUAL })
                .key('desktopHistoryRepairRetry').fontSize(Fs.COMPACT).focusOnTouch(false).focusBox(desktopFocusBox())
                .onClick((): void => { this.snapshot?.retryHistoryRepair?.(); })
            }
          }.width('100%').constraintSize({ maxWidth: this.transcriptContentWidth() })
        }.key('desktopHistoryRepair').width('100%').padding({ left: 24, right: 24 + this.sessionPanelInset(), bottom: 6 })
          .justifyContent(FlexAlign.Center)
      }
      if (this.questionReview() !== undefined) {
        Row() {
          DesktopQuestionHistoryView({ row: this.questionReview(), review: true,
            reviewPage: this.reviewedQuestion?.page ?? 0,
            contentMaxWidth: this.transcriptContentWidth(), bodySize: this.typography.textSize,
            bodyFamily: this.typography.textFamily, typography: this.typography, locale: this.sessionLocale,
            onLink: this.onLink,
            onReviewPage: (sessionId: string, callId: string, page: number): void => {
              this.setQuestionReviewPage(sessionId, callId, page);
            },
            onClose: (): void => { this.reviewedQuestion = undefined; } })
        }.width('100%').padding({ left: this.transcriptSideInset(), right: this.transcriptSideInset() + this.sessionPanelInset(), bottom: 8 })
          .justifyContent(FlexAlign.Center)
      } else if (this.visibleInteraction().length > 0) {
        Row() {
          ForEach(this.visibleInteraction(), (row: DesktopInteraction) => {
            DesktopInteractionPane({
              request: this.liveInteraction(row.id),
              contentMaxWidth: this.transcriptContentWidth(),
              pluginLaunchUrl: this.pluginLaunchUrl,
              pluginCompatible: this.pluginCompatible,
              approvalCommand: row.kind === 'approval' ? this.approvalCommand(row.id) : '',
              onAnswer: this.onAnswer,
              onDecision: (id: string, allow: boolean): void => { this.decideApproval(id, allow); },
              typography: this.typography,
              onPlanDecision: this.onPlanDecision, onPlanPreview: this.onPlanPreview,
              onPlanReviewMounted: this.onPlanReviewMounted, onLink: this.onLink,
              onQuestionProgress: this.onQuestionProgress, onQuestionHold: this.onQuestionHold,
              onQuestionFocus: this.onQuestionFocus,
              onQuestionClose: this.onQuestionClose
            })
          }, (row: DesktopInteraction): string => row.sessionId + ':' + row.id)
        }
        .width('100%').padding({ left: this.transcriptSideInset(), right: this.transcriptSideInset() + this.sessionPanelInset(), bottom: 8 })
        .justifyContent(FlexAlign.Center)
      } else if (this.interactions.some((row: DesktopInteraction): boolean => row.reviewHidden === true)) {
        Button(this.conversationCopy.continueReview, { buttonStyle: ButtonStyleMode.TEXTUAL })
          .focusOnTouch(false).focusBox(desktopFocusBox()).onClick((): void => {
          const review = this.interactions.find((row: DesktopInteraction): boolean => row.reviewHidden === true);
          if (review !== undefined) {
            this.onPlanResume(review.id);
          }
        })
      } else if (this.hiddenQuestions().length > 0) {
        ForEach(this.hiddenQuestions(), (row: DesktopInteraction) => {
          Button($r('app.string.desktop_question_resume'), { buttonStyle: ButtonStyleMode.TEXTUAL })
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .key('desktopQuestionResume-' + row.callId).onClick((): void => { this.onQuestionResume(row.id); })
        }, (row: DesktopInteraction): string => row.id)
      } else if (this.snapshot?.waitingForInput) {
        Text(this.conversationCopy.waitingForInput).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(8)
      }
      if (this.sendNotice || this.sendNoticeKey || this.paletteNotice || this.paletteNoticeKey ||
        this.commandError || this.snapshot?.error) {
        Row({ space: 8 }) {
          // WebUI `.notice`（InputBar.module.css:42-52）：padding 4px 8px、radius-md 12、
          // `interactive-bg-hover` 铺底、12/18。多态合并行的分支与状态色保留，只把外观收成一颗 pill。
          // 动态播报走 composerNoticeChanged() 的 accessibility 事件（SDK 无 liveRegion 属性）；
          // 视觉 pill 合并为一个无障碍节点，读屏聚焦时一次读完 notice + problem，不再拆成两段。
          Column({ space: 2 }) {
            Text(this.sendNoticeValue())
              .fontSize(DESKTOP_TYPE_SMALL).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('sys.color.font_secondary')).width('100%')
              .maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
              .key('desktopComposerSendNotice')
            if (this.sendProblem.length > 0) {
              Text(this.sendProblem)
                .fontSize(DESKTOP_TYPE_SMALL).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('sys.color.font_secondary')).width('100%')
                .maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
                .key('desktopComposerSendProblem')
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            .padding({ left: 8, right: 8, top: 4, bottom: 4 }).borderRadius(Radius.M)
            .backgroundColor($r('app.color.desktop_surface_hover'))
            .accessibilityGroup(true)
          if (this.sendCancelVisible && this.sendNotice) {
            Button($r('app.string.desktop_schedule_cancel'), { buttonStyle: ButtonStyleMode.TEXTUAL })
              .key('desktopComposerSendCancel').height(26).fontSize(Fs.CAPTION).focusOnTouch(false)
              .focusBox(desktopFocusBox())
              .accessibilityText(this.conversationCopy.cancelSend)
              .onClick((): void => { this.onSendCancel(); })
          }
        }
        // `.notice` 外边距只有 margin-bottom 6（InputBar.module.css:45），左右内边距由 pill 自身承担。
        .width('100%').padding({ bottom: 6 })
        .alignItems(VerticalAlign.Center)
      }
      // 空会话首屏把输入卡抬进居中的 hero 栈（见 NewSessionHeroStack），底部座位不再渲染。
      if (!this.showsNewSessionHero()) {
      Column({ space: 6 }) {
        if (this.subagentCanSend() || (this.snapshot?.queue.length ?? 0) > 0) {
          if (this.composerSystemMaterial !== undefined) {
            this.ComposerTabs()
          } else {
            this.ComposerDock(false)
          }
        }
        if (this.subagentCanSend()) {
          // WebUI 的 .dock 行位于卡片下方（InputBar.module.css:13-29）：padding-top 4、
          // min-height 22、用量胶囊与上下文计量条 gap 12。
          if (this.composerControlsVisible()) {
            Row({ space: 12 }) {
              if (this.snapshot?.chatUsage !== undefined) {
                Row() {
                  DesktopChatUsageDock({ stats: this.snapshot.chatUsage, compact: this.snapshot.compactUsage,
                    sessionId: this.snapshot.sessionId, availableWidth: this.transcriptWidth })
                }.flexShrink(0)
              }
              if (!this.composerVoiceExpanded && this.snapshot?.contextPressure !== undefined) {
                Row() {
                  DesktopContextMeter({ pressure: this.snapshot?.contextPressure, breakdown: this.snapshot?.contextBreakdown,
                    sessionId: this.sessionId, appearance: this.appearance })
                }.flexShrink(0)
              }
            }
            .width('100%').constraintSize({ maxWidth: this.composerContentWidth(), minHeight: 22 })
            .justifyContent(FlexAlign.End).alignItems(VerticalAlign.Center)
            .padding({ top: 4, right: 8 })
          }
        } else {
          // 子代理只读条：单行居中、13/20，strong 主色 510 + 正文 tertiary；min-h 54、padding 10·16、
          // r16、0.5 l4 边、layer-1 底、左右各留 24 / 下 20（SubagentReadOnlyComposer.module.css:1-19）。
          Column() {
            Row({ space: 8 }) {
              Text(this.snapshot?.subagent?.mode === 'one-shot' ?
                this.conversationCopy.oneShotSubagent : this.conversationCopy.readOnlySubagent)
                .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(510).fontColor($r('sys.color.font_primary'))
              Text(this.snapshot?.subagent?.mode === 'one-shot' ?
                this.conversationCopy.oneShotSubagentHint : this.conversationCopy.readOnlySubagentHint)
                .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_tertiary'))
            }.width('100%').justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
            .constraintSize({ minHeight: 54 }).padding({ left: 16, right: 16, top: 10, bottom: 10 })
            .borderRadius(Radius.L).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
            .backgroundColor($r('app.color.desktop_workspace_landing_fill'))
          }.key('desktopSubagentReadOnly').width('100%').constraintSize({ maxWidth: this.composerContentWidth() })
            .padding({ left: 24, right: 24, bottom: 20 })
        }
      }.width('100%').padding({
        left: this.composerSideClearance(),
        right: this.composerSideClearance() + this.sessionPanelInset(),
        // WebUI 的 .root 底部只留 4px（InputBar.module.css:10），输入卡到视口底边的间距此前是 16。
        bottom: 4
      }).alignItems(HorizontalAlign.Center)
      }
    }
    .width('100%')
    .onAreaChange((_previous: Area, current: Area): void => {
      const top = Math.round(Number(current.globalPosition.y));
      if (top !== this.conversationFooterTop) { this.conversationFooterTop = top; }
      const height = Math.round(Number(current.height));
      if (height !== this.conversationFooterHeight) {
        this.conversationFooterHeight = height;
        if (!this.showTrajectory) { this.scheduleTailFollow(); }
      }
    })
  }

  /** 原生标题行 + 页签 + 载入提示的真实高度；尚未量到时退回 stock 头部 50，避免 0 高页不加载。 */
  private conversationHeaderExtent(): number {
    return this.conversationBodyTop > 0 ? this.conversationBodyTop : 50;
  }

  /** 正文区实测高度：正文 / 底部栈高度减去输入区实测高度；任一未量到即 0（不挂正文面）。 */
  private conversationBodyExtent(): number {
    if (this.conversationBodyTop <= 0 || this.conversationBodyHeight <= 0 || this.conversationFooterHeight <= 0) {
      return 0;
    }
    return Math.max(0, this.conversationBodyHeight - this.conversationFooterHeight);
  }

  /**
   * 头部整域「已被真实原版替代」的门禁：页面报 ready 只是必要条件，还必须**本层此刻确实挂着**
   * （非嵌入、会话头工具浮层未开、启动地址与目标会话非空）。任一条不成立立即退回未命中，
   * 原生标题行 / 页签 / 载入提示重新可见 —— 换页面、开浮层、撤掉宿主时不会留下一块盖住原生的空层。
   */
  private regionHeaderReplacesNative(): boolean {
    return this.regionHeaderReady && !this.embedded && !this.pluginToolsOpen &&
      this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0;
  }

  /**
   * 正文整域「已被真实原版替代」的门禁：除 ready 与挂载前提外，还要求正文面属于**当前会话**
   * 且实测正文高度大于零。会话一换（regionBodySession 落后）即整段失效，原生正文立刻回来。
   */
  private regionBodyReplacesNative(): boolean {
    return this.regionBodyReady && this.regionBodyMounted &&
      this.regionBodySession === this.sessionId && !this.embedded && !this.pluginToolsOpen &&
      this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&
      this.conversationBodyExtent() > 0;
  }

  /**
   * 会话整域回退面（第五轮）：真实原版会话头 / 会话正文挂到原生同一位置。
   *
   * 只有**一块探针页**常驻：`conversation-header` 形态的宿主同时报 `regionHeader` /
   * `regionBody`（同一文档里两段各有第三方注册与否）。头部有注册就露出头部面；正文有
   * 注册才按需挂第二块 WebView —— 未注册会话不会常驻两块完整 WebView。
   *
   * 几何按原位量：头部面高度取标题行 + 页签 + 载入提示的实测值（不再固定 44 裁切）；
   * 正文面从标题区下方开始、到输入区上沿结束（不再 100% 盖住头和输入区）。
   * 换会话先销毁正文面（`regionBodySession !== sessionId` 即不构建），旧文档读数作废。
   *
   * 插件工具浮层打开时两层都不挂：那是一次性诊断浮层，避免第二份文档抢会话。
   * 未命中 / 未就绪时整层不可见也不接命中，原生照常可见、可点（无插件原生兜底）。
   */
  @Builder
  private ConversationRegionLayers() {
    if (this.pluginCompatible && !this.embedded && !this.pluginToolsOpen && !this.transcriptScrolling && this.pluginLaunchUrl.length > 0 &&
      this.sessionId.length > 0) {
      Stack({ alignContent: Alignment.TopStart }) {
        DesktopConversationRegionSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_HEADER, sessionId: this.sessionId,
          pageVisible: this.pageVisible, pluginEpoch: this.pluginEpoch,
          onRegionReady: (ready: boolean, _slot: string, _plugin: string): void => {
            if (ready !== this.regionHeaderReady) { this.regionHeaderReady = ready; }
          },
          onRegionBodyRegistered: (registered: boolean): void => {
            if (registered) {
              if (!this.regionBodyMounted || this.regionBodySession !== this.sessionId) {
                this.regionBodySession = this.sessionId;
                this.regionBodyMounted = true;
              }
            } else if (this.regionBodyMounted && this.regionBodySession === this.sessionId) {
              this.regionBodyMounted = false;
              this.regionBodySession = '';
              if (this.regionBodyReady) { this.regionBodyReady = false; }
            }
          } })
          .width('100%').height(this.conversationHeaderExtent())
          // R23：外层与真实接管状态同步。未就绪时退出焦点、命中与无障碍树，就绪后恢复；
          // 只门控探针宿主，不屏蔽原生会话内容；高度仍按实测头部 extent 保留布局与测量。
          // R24：不得按 regionHeaderReady 做 enabled 门控隐藏——enabled(false) 会冻结探针 ArkWeb 的
          // 文档加载与脚本执行，探针永不 ready；加载态始终保持 enabled，由 focusable/hitTest/a11y 隔离。
          .focusable(false)
          .hitTestBehavior(this.regionHeaderReady ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel(this.regionHeaderReady ? 'auto' : 'no-hide-descendants')
          .zIndex(3)
        if (this.regionBodyMounted && this.regionBodySession === this.sessionId &&
          this.conversationBodyExtent() > 0) {
          DesktopConversationRegionSurface({ launchUrl: this.pluginLaunchUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_BODY, sessionId: this.sessionId,
            pageVisible: this.pageVisible, pluginEpoch: this.pluginEpoch,
            onRegionReady: (ready: boolean, _slot: string, _plugin: string): void => {
              if (ready !== this.regionBodyReady) { this.regionBodyReady = ready; }
            } })
            .width('100%').height(this.conversationBodyExtent())
            .position({ x: 0, y: this.conversationBodyTop })
            // R23：正文回退面同样按 ready 状态门控焦点 / 命中 / 无障碍，隐藏时不再进 Tab 与读屏。
            // R24：同头部，禁止按 regionBodyReady 做 enabled 门控隐藏以免冻结探针加载；保持 enabled。
            .focusable(false)
            .hitTestBehavior(this.regionBodyReady ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.regionBodyReady ? 'auto' : 'no-hide-descendants')
            .zIndex(3)
        }
      }.width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent)
    }
  }

  /**
   * 轨迹族插件面的挂载前提（wave5）：已有插件、轨迹视图已开、会话精确、宿主启动地址可加载。
   * 条件同时成立才挂透明宿主；缺一条就完全不加载，避免为隐藏页付一次 ArkWeb 成本。
   */
  private trajectoryPluginAvailable(): boolean {
    return this.pluginCompatible && this.showTrajectory && this.sessionId.length > 0 &&
      (this.snapshot?.sessionId ?? '') === this.sessionId &&
      desktopNativePluginTarget(this.pluginLaunchUrl).length > 0;
  }

  /** 注册探针只决定是否需要共享通道，命中与布局另行逐条核对。 */
  private nodeLaneAvailable(): boolean {
    return (this.nodeCommandEnabled || this.nodeToolEnabled || this.nodeBeforeEnabled) && this.userNodeProbeAvailable() &&
      !this.showTrajectory && !this.showsNewSessionHero() && !this.regionBodyReplacesNative();
  }

  /**
   * 字号 / 窗宽变化后，前置链与原位内容的旧实测尺寸全部作废，等待页面重测后经
   * `acceptNodeBeforeSizes` 回传新尺寸。这里绝不按字号比例估算高度：估算会与插件
   * 真实换行不符，破坏「实测 + 双段确认」机制。
   */
  private invalidateBeforeSizes(): void {
    if (this.nodeBeforeSizes.size !== 0) { this.nodeBeforeSizes.clear(); }
  }

  /**
   * 字号变化：除同步输入框排版外，还要让 node-lane 重新发布并丢弃旧实测尺寸，
   * 使前置链按新字号重测（FR-001）。页面自身的字号由共用 `ui-theme` 存储驱动，
   * 原生只负责触发重测与重发版。
   */
  private onTypographyChanged(): void {
    this.scheduleComposerSync();
    this.invalidateBeforeSizes();
    if (this.nodeBeforeEnabled) { this.queueNodeLanePublish(); }
  }

  /**
   * 窗宽 / 朝向变化：座位的可用宽度与右对齐位置随之改变，旧实测尺寸作废并重发布，
   * 页面按新的 `maxWidth` 重测后再回传（FR-002）。滚动中旋屏仍由 `queueBeforeMotion`
   * 先交还命中再发版，不走估算。
   */
  private reflowBeforeOnWidthChange(): void {
    if (!this.nodeBeforeEnabled) { return; }
    this.invalidateBeforeSizes();
    this.queueNodeLanePublish();
  }

  private beforeExtent(item: DesktopTranscriptItem | undefined, pending: boolean, width: boolean): number {
    if (!this.nodeBeforeEnabled || item === undefined || !this.showsOriginalUserBefore(item, pending) ||
      this.regionBodyReplacesNative() || this.showTrajectory) { return 0; }
    const size = this.nodeBeforeSizes.get(this.chatNodeKey('input-message', item.originalUserMessageId ?? ''));
    if (size === undefined || size.turn !== item.turn || size.seq !== item.sequence) { return 0; }
    return width ? size.width : size.height;
  }

  private releaseBeforeArea(session: string, item: DesktopTranscriptItem | undefined): void {
    if (!session || session !== this.nodeSeatSession || !item?.originalUserMessageId) { return; }
    const key = this.chatNodeKey('input-message', item.originalUserMessageId);
    const rect = this.nodeSeatRects.get(key);
    if (!rect || rect.turn !== item.turn || rect.seq !== item.sequence) { return; }
    this.nodeSeatRects.delete(key);
    this.nodeBeforeSizes.delete(key);
    if (this.nodeBeforeEnabled) { this.queueNodeLanePublish(); }
  }

  // The native row supplies the available width and top edge even before a plugin registers.
  // Only the separately laid out sibling can supply an interactive rectangle.
  private recordBeforeArea(session: string, item: DesktopTranscriptItem | undefined, pending: boolean,
    area: Area, placed: boolean): void {
    if (!session || session !== this.sessionId || this.snapshot?.sessionId !== session || this.showTrajectory ||
      this.snapshot.coldPaint || this.snapshot.subagent !== undefined || !item ||
      !this.userSlotLayoutId(item, pending) || !item.originalUserMessageId) { return; }
    if (!this.nodePaneMeasured) {
      void Promise.resolve().then((): void => {
        if (this.nodePaneMeasured) { this.recordBeforeArea(session, item, pending, area, placed); }
      });
      return;
    }
    const key = this.chatNodeKey('input-message', item.originalUserMessageId);
    const turn = item.turn ?? -1;
    const seq = item.sequence;
    if (key.length > 512 || !Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(seq) || seq < 0) { return; }
    if (this.nodeSeatSession !== session) {
      this.clearNodeLaneRects();
      this.nodeSeatSession = session;
    }
    const previous = this.nodeSeatRects.get(key);
    const rawWidth = Number(area.width);
    const width = placed ? Math.round(rawWidth) : Math.min(900, Math.floor(rawWidth));
    const height = placed ? Math.round(Number(area.height)) : 1;
    const x = Math.round(Number(area.globalPosition.x) - this.nodePaneX + (placed ? 0 : rawWidth - width));
    const y = Math.round(Number(area.globalPosition.y) - this.nodePaneY);
    const confirmed = previous?.confirmed === true && previous.turn === turn && previous.seq === seq && this.nodeBeforeSizes.has(key);
    const ownerHeight = placed ? (previous?.ownerHeight ?? height) : Math.round(Number(area.height));
    const visibleHeight = confirmed ? ownerHeight : (placed ? height : (previous?.height ?? 1));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(width > 0) || !(height > 0) ||
      !Number.isFinite(ownerHeight) || !(ownerHeight > 0) ||
      x + width <= 0 || (this.transcriptWidth > 0 && x >= this.transcriptWidth) ||
      y + visibleHeight <= 0 || (this.outlineHeight > 0 && y >= this.outlineHeight)) {
      this.releaseBeforeArea(session, item);
      return;
    }
    const size = this.nodeBeforeSizes.get(key);
    if (placed) {
      if (!this.nodeBeforeEnabled || !size || !previous || previous.turn !== turn || previous.seq !== seq ||
        size.turn !== turn || size.seq !== seq || width !== size.width || height !== size.height ||
        width > (previous.maxWidth ?? 0)) { return; }
    } else if (size !== undefined) {
      if (size.turn === turn && size.seq === seq && previous && previous.maxWidth === width) {
        previous.ownerHeight = ownerHeight;
        return;
      }
      this.nodeBeforeSizes.delete(key);
    }
    if (previous && previous.turn === turn && previous.seq === seq && previous.measureOnly === !placed &&
      previous.x === x && previous.y === y && previous.width === width && previous.height === height) { return; }
    this.nodeSeatRects.set(key, { key: key, turn: turn, seq: seq, x: x, y: y, width: width, height: height,
      maxWidth: placed ? previous?.maxWidth : width, measureOnly: !placed, ownerHeight: ownerHeight,
      confirmed: placed && confirmed });
    if (placed && previous?.measureOnly === false && previous.width === width && previous.height === height &&
      !this.nodeCommandEnabled && !this.nodeToolEnabled && (y + height > 0 || previous.y + height > 0)) {
      this.queueBeforeMotion();
      return;
    }
    if (this.nodeBeforeEnabled) { this.queueNodeLanePublish(); }
  }

  // 弹性滚动中，同一帧既有 List 增量也有前置行的全局实测。先交还命中，再按最后
  // 一份实测发版；即使在同帧回到原位，也不能接受移动前的在途回执。
  private queueBeforeMotion(): void {
    if (this.beforeMotionTimer >= 0) { return; }
    this.nodePublishPending = false;
    this.projectedNodeGeometry = '';
    if (this.projectedNodeKeys.length > 0) { this.projectedNodeKeys = []; }
    this.beforeMotionTimer = setTimeout((): void => {
      this.beforeMotionTimer = -1;
      this.publishedNodeLayout = [];
      this.publishNodeLaneRects();
    }, 16);
  }

  private acceptNodeBeforeSizes(session: string, geometry: string, sizes: DesktopNativeBeforeSize[]): void {
    if (this.beforeMotionTimer >= 0 || !session || session !== this.sessionId || session !== this.snapshot?.sessionId ||
      !geometry || geometry !== this.nodeGeometryJson || !this.nodeBeforeEnabled || this.nodeSeatSession !== session) { return; }
    const next = new Map<string, DesktopNativeBeforeSize>();
    for (const size of sizes) {
      const rect = this.nodeSeatRects.get(size.key);
      if (!rect || rect.turn !== size.turn || rect.seq !== size.seq || size.width > (rect.maxWidth ?? 0) ||
        !this.publishedNodeLayout.some((row: DesktopNodeLaneRect): boolean =>
          row.key === size.key && row.turn === size.turn && row.seq === size.seq)) { continue; }
      next.set(size.key, size);
    }
    let changed: boolean = next.size !== this.nodeBeforeSizes.size;
    next.forEach((size: DesktopNativeBeforeSize, key: string): void => {
      const old = this.nodeBeforeSizes.get(key);
      if (!old || old.turn !== size.turn || old.seq !== size.seq ||
        old.width !== size.width || old.height !== size.height) { changed = true; }
    });
    if (changed) { this.nodeBeforeSizes = next; }
  }

  /** 位置变化立即交还原生操作。等待重测期间保留高度，防止扩展行在两种高度间振荡。 */
  private resetNodeProjection(): void {
    // 若本次布局的即时回执已先于观察者到达，不能再把同一版的让位清掉。
    if (this.nodeGeometryJson.length > 0 && this.projectedNodeGeometry === this.nodeGeometryJson) { return; }
    this.projectedNodeGeometry = '';
    this.projectedRegionsCache = undefined;
    if (this.projectedNodeKeys.length > 0) { this.projectedNodeKeys = []; }
    if (this.nodeGeometryJson.length === 0 && this.projectedNodeHeights.size > 0) {
      this.projectedNodeHeights = new Map<string, number>();
    }
  }

  private acceptNodeProjection(session: string, keys: string[], geometry: string, heights: number[],
    settled: boolean): void {
    if (this.beforeMotionTimer >= 0 || session.length === 0 || session !== this.sessionId || session !== this.snapshot?.sessionId ||
      geometry !== this.nodeGeometryJson) { return; }
    const accepted: string[] = [];
    const measured = new Map<string, number>();
    if (settled && geometry.length > 0) {
      for (let index = 0; index < keys.length && index < 32; index++) {
        const key: string = keys[index];
        if (!this.nodeSeatRects.has(key) || accepted.includes(key)) { continue; }
        const before = this.nodeBeforeEnabled && key.startsWith('13:input-message');
        if (!(this.nodeCommandEnabled && key.startsWith('7:command')) &&
          !(this.nodeToolEnabled && key.startsWith('9:tool-call')) && !before) { continue; }
        if (before) {
          const row = this.nodeSeatRects.get(key);
          const size = this.nodeBeforeSizes.get(key);
          if (!row || row.measureOnly !== false || !size || size.turn !== row.turn || size.seq !== row.seq ||
            row.width !== size.width || row.height !== size.height || row.y + row.height <= 0 ||
            !this.publishedNodeLayout.some((r: DesktopNodeLaneRect): boolean =>
              r.key === key && r.turn === size.turn && r.seq === size.seq && r.measureOnly === false)) { continue; }
          row.confirmed = true;
        }
        accepted.push(key);
        const height: number = heights[index] ?? 0;
        if (Number.isFinite(height) && height > 0) { measured.set(key, Math.min(720, Math.ceil(height))); }
      }
    }
    this.projectedNodeGeometry = accepted.length > 0 ? geometry : '';
    if (accepted.length !== this.projectedNodeKeys.length ||
      !accepted.every((key: string, i: number): boolean => key === this.projectedNodeKeys[i])) {
      this.projectedNodeKeys = accepted;
      this.projectedRegionsCache = undefined;
    }
    if (settled && (measured.size !== this.projectedNodeHeights.size ||
      accepted.some((key: string): boolean => measured.get(key) !== this.projectedNodeHeights.get(key)))) {
      this.projectedNodeHeights = measured;
    }
  }

  /** 页面和原生必须持有同一版、同一组命中；同一坐标的来回滚动也不能复用旧回执。 */
  private isNodeProjectionCurrent(session: string, geometry: string, hits: DesktopNativeNodeSeatRect[]): boolean {
    if (!session || session !== this.sessionId || session !== this.snapshot?.sessionId ||
      !geometry || geometry !== this.nodeGeometryJson || geometry !== this.projectedNodeGeometry ||
      hits.length !== this.projectedNodeKeys.length) { return false; }
    return hits.every((hit: DesktopNativeNodeSeatRect, index: number): boolean => {
      const rect = this.nodeSeatRects.get(hit.key);
      const clipped: boolean = hit.key.startsWith('7:command') || hit.key.startsWith('9:tool-call');
      return rect !== undefined && hit.key === this.projectedNodeKeys[index] &&
        hit.turn === rect.turn && hit.seq === rect.seq && hit.measureOnly !== true &&
        hit.x === rect.x && hit.y === rect.y && hit.width === rect.width && hit.height === rect.height &&
        (!clipped || ((hit.clipTop ?? 0) === this.nodeLaneClipTop(rect) &&
          (hit.clipBottom ?? 0) === this.nodeLaneClipBottom(rect)));
    });
  }

  // projectedNodeRegions 只保留一份已发布的非响应式矩形缓存，按生成顺序比较，变了才重建。
  private projectedRegionsCache?: Rectangle[] = undefined;

  private projectedNodeRegions(): Rectangle[] {
    const keys: string[] = this.projectedNodeKeys;
    const cached: Rectangle[] | undefined = this.projectedRegionsCache;
    let next: Rectangle[] | undefined = cached === undefined ? [] : undefined;
    let count: number = 0;
    for (const key of keys) {
      const rect: DesktopNodeLaneRect | undefined = this.nodeSeatRects.get(key);
      if (rect === undefined) { continue; }
      const x: number = Math.round(rect.x);
      let y: number = Math.round(rect.y);
      const width: number = Math.round(rect.width);
      let height: number = Math.round(rect.height);
      if (key.startsWith('7:command') || key.startsWith('9:tool-call')) {
        const clipTop: number = this.nodeLaneClipTop(rect);
        const clipBottom: number = this.nodeLaneClipBottom(rect);
        const visibleHeight: number = rect.height - clipTop - clipBottom;
        if (!(visibleHeight > 0)) { continue; }
        y = Math.round(rect.y + clipTop);
        height = Math.round(visibleHeight);
        if (!(height > 0)) { continue; }
      }
      if (next === undefined && (cached === undefined || count >= cached.length ||
        cached[count].x !== x || cached[count].y !== y ||
        cached[count].width !== width || cached[count].height !== height)) {
        next = cached === undefined ? [] : cached.slice(0, count);
      }
      if (next !== undefined) { next.push({ x: x, y: y, width: width, height: height }); }
      count++;
    }
    if (next === undefined) {
      if (count === 0) {
        if (cached !== undefined && cached.length === 1 && cached[0].x === 0 && cached[0].y === 0 &&
          cached[0].width === 0 && cached[0].height === 0) { return cached; }
        next = [{ x: 0, y: 0, width: 0, height: 0 }];
      } else if (cached !== undefined && cached.length === count) {
        return cached;
      } else {
        next = cached !== undefined ? cached.slice(0, count) : [];
      }
    }
    if (next.length === 0) { next.push({ x: 0, y: 0, width: 0, height: 0 }); }
    this.projectedRegionsCache = next;
    return next;
  }

  private commandProjected(id: string): boolean {
    return this.projectedNodeKeys.includes(this.chatNodeKey('command', id));
  }

  /** 切会话 / 撤通道时连同投影回执与响应区域缓存一起作废，避免旧会话残留。 */
  private clearNodeProjectionState(): void {
    this.projectedNodeGeometry = '';
    this.projectedRegionsCache = undefined;
    if (this.projectedNodeKeys.length > 0) { this.projectedNodeKeys = []; }
    if (this.projectedNodeHeights.size > 0) { this.projectedNodeHeights = new Map<string, number>(); }
    if (this.publishedNodeLayout.length > 0) { this.publishedNodeLayout = []; }
  }

  private resetNodeLaneSlots(): void {
    this.nodePublishPending = false;
    if (this.beforeMotionTimer >= 0) { clearTimeout(this.beforeMotionTimer); this.beforeMotionTimer = -1; }
    this.nodeCommandEnabled = false;
    this.nodeToolEnabled = false;
    this.nodeBeforeEnabled = false;
    this.nodeDormantShift = 0;
    if (this.nodeBeforeSizes.size > 0) { this.nodeBeforeSizes.clear(); }
    if (this.nodeGeometryJson.length > 0) { this.nodeGeometryJson = ''; }
    this.clearNodeProjectionState();
  }

  private onNodeLaneSlots(session: string, names: string[]): void {
    if (session.length === 0 || session !== this.sessionId || !this.userNodeProbeAvailable()) { return; }
    const command: boolean = names.includes('conversation.chat.commandview');
    const tool: boolean = names.includes('tool.call.toolview') || names.includes('tool.call.images') ||
      names.includes('tool.view.cordis');
    const before = names.includes('conversation.chat.user.before');
    if (command === this.nodeCommandEnabled && tool === this.nodeToolEnabled && before === this.nodeBeforeEnabled) { return; }
    this.nodeBeforeEnabled = before;
    if (!before && this.nodeBeforeSizes.size > 0) { this.nodeBeforeSizes.clear(); }
    this.nodeCommandEnabled = command;
    this.nodeToolEnabled = tool;
    const dormant = Number.isFinite(this.nodeDormantShift) ? this.nodeDormantShift : 0;
    if (dormant !== 0 && this.nodeSeatRects.size > 0) {
      const offset = dormant;
      const limit = this.outlineHeight;
      this.nodeSeatRects.forEach((rect: DesktopNodeLaneRect, id: string): void => {
        const y: number = rect.y - offset;
        const visibleHeight = rect.confirmed ? (rect.ownerHeight ?? rect.height) : rect.height;
        if (y + visibleHeight <= 0 || (limit > 0 && y >= limit)) {
          this.nodeSeatRects.delete(id);
          if (rect.measureOnly !== undefined) { this.nodeBeforeSizes.delete(id); }
          return;
        }
        rect.y = y;
      });
    }
    this.nodeDormantShift = 0;
    // 行未移动时不会再次触发 onAreaChange。仅撤回页面载荷，晚注册时重用原生实测值。
    this.publishNodeLaneRects();
  }

  /** 清空原位几何：换会话 / 撤通道 / 视图切换都走这里，绝不留旧坐标。 */
  private clearNodeLaneRects(): void {
    this.nodePublishPending = false;
    if (this.beforeMotionTimer >= 0) { clearTimeout(this.beforeMotionTimer); this.beforeMotionTimer = -1; }
    if (this.nodeBeforeSizes.size > 0) { this.nodeBeforeSizes.clear(); }
    this.nodeSeatRects.clear();
    this.nodeDormantShift = 0;
    this.nodeSeatTrimTick = 0;
    this.nodeSeatSession = '';
    if (this.nodeGeometryJson.length > 0) { this.nodeGeometryJson = ''; }
    this.clearNodeProjectionState();
  }

  /**
   * 核心 chat 节点 key（与原仓 `conversationContextKey(kind,id)` 逐字一致）：
   * `${kind.length}:${kind}${id}`。命令 `7:command<id>`、工具 `9:tool-call<callId>`。
   * 不再拼 `command:<会话>:<id>` 这类宿主私有 key，也不做末段 / 前缀变体。
   */
  private chatNodeKey(kind: string, id: string): string {
    return kind.length.toString() + ':' + kind + id;
  }

  /**
   * 命令行矩形（命令节点 key + `onAreaChange`）。
   *
   * 过程 / 工具行**不在这里**记分组矩形：工具族按 `DesktopProcessPane` 的步骤级回调逐调用记录，
   * seat 因此命中具体 tool call，而不是整个过程分组。过程分组收起 / 被回收时，
   * 该组每个调用已登记的旧矩形一并收回。
   */
  private recordNodeLaneRect(cell: DesktopTranscriptListItem, area: Area): void {
    if (cell.row.item?.command === undefined && cell.row.item?.process === undefined) { return; }
    if (!this.nodePaneMeasured || this.showTrajectory) { return; }
    if (this.nodeSeatSession !== this.sessionId) {
      this.clearNodeLaneRects();
      this.nodeSeatSession = this.sessionId;
    }
    const command: DesktopCommandRecord | undefined = cell.row.item?.command;
    if (command !== undefined && command.id.length > 0) {
      this.writeNodeLaneRect(this.chatNodeKey('command', command.id),
        Number(area.globalPosition.x), Number(area.globalPosition.y), Number(area.width), Number(area.height));
      return;
    }
    // 步骤挂在过程行的 `item.process`（DesktopProcessGroup.steps）上；披露头行本身只有 turn 读数。
    const process: DesktopProcessGroup | undefined = cell.row.item?.process;
    if (process !== undefined && (!(Number(area.width) > 0) || !(Number(area.height) > 0))) {
      this.clearStepNodeRects(process.steps);
    }
  }

  /**
   * LazyForEach 命令行的卸载 / 重排回收：行被替换或移除时不会再保证派发零尺寸
   * onAreaChange。refreshTranscript 在既有 rows 遍历中已按 chatNodeKey('command', id)
   * 核对当前命令座位是否仍有存活行，这里只删除未命中的座位键，不重扫全部历史；
   * 非当前会话或旧会话数据一律跳过。
   */
  private reconcileCommandNodeRects(staleCommandKeys: Set<string>): void {
    if (staleCommandKeys.size === 0 || this.nodeSeatRects.size === 0 || this.nodeSeatSession.length === 0 ||
      this.nodeSeatSession !== this.sessionId) { return; }
    let removed: boolean = false;
    staleCommandKeys.forEach((commandId: string): void => {
      if (commandId.length > 0 && this.nodeSeatRects.delete(this.chatNodeKey('command', commandId))) {
        removed = true;
      }
    });
    if (removed) { this.queueNodeLanePublish(); }
  }

  /**
   * 步骤级矩形：`DesktopProcessPane` 的 `desktopProcessStep-<callId>` 用 `onAreaChange` 透传。
   * 每个具体 tool call 独立一条；折叠时步骤卸载，回调带零尺寸把这条收回。
   */
  private recordNodeLaneStepRect(callId: string, globalX: number, globalY: number,
    width: number, height: number, clipTop?: number, clipBottom?: number): void {
    if (callId.length === 0 || !this.nodePaneMeasured || this.showTrajectory) { return; }
    if (this.nodeSeatSession !== this.sessionId) {
      this.clearNodeLaneRects();
      this.nodeSeatSession = this.sessionId;
    }
    this.writeNodeLaneRect(this.chatNodeKey('tool-call', callId), globalX, globalY, width, height,
      clipTop, clipBottom);
  }

  private clearStepNodeRects(steps: DesktopToolStep[]): void {
    for (let i = 0; i < steps.length; i++) {
      if (this.nodeSeatRects.size === 0) { break; }
      if (this.nodeSeatRects.delete(this.chatNodeKey('tool-call', steps[i].id)) && this.nodeToolEnabled) {
        this.queueNodeLanePublish();
      }
    }
  }

  /** 同一同步布局批次只序列化一次。滚动、注册变化仍同步发布并取消待发批次。 */
  private queueNodeLanePublish(): void {
    if (this.nodePublishPending || this.beforeMotionTimer >= 0) { return; }
    this.nodePublishPending = true;
    void Promise.resolve().then((): void => {
      if (this.nodePublishPending) { this.publishNodeLaneRects(); }
    });
  }

  /** 内层裁剪值：非负、有限、取整；缺失/非法按 0。 */
  private nodeLaneClipValue(value: number | undefined): number {
    if (value === undefined || !Number.isFinite(value) || value <= 0) { return 0; }
    return Math.round(value);
  }

  /** 有效顶部裁剪 = 内层裁剪与外层正文可见区 [0, outlineHeight] 的裁剪取最大。 */
  private nodeLaneClipTop(rect: DesktopNodeLaneRect): number {
    const inner: number = this.nodeLaneClipValue(rect.clipTop);
    const outer: number = rect.y < 0 ? -rect.y : 0;
    return Math.max(inner, outer);
  }

  /** 有效底部裁剪 = 内层裁剪与外层正文可见区 [0, outlineHeight] 的裁剪取最大。 */
  private nodeLaneClipBottom(rect: DesktopNodeLaneRect): number {
    const inner: number = this.nodeLaneClipValue(rect.clipBottom);
    const limit: number = this.outlineHeight;
    const bottom: number = rect.y + rect.height;
    const outer: number = limit > 0 && bottom > limit ? bottom - limit : 0;
    return Math.max(inner, outer);
  }

  /**
   * 把一条实测矩形换算到承载正文的 Stack 并写入表：非正尺寸 / 完全出屏的条目直接删除
   * （滚动出屏、行复用、分组折叠共用这条回收路径）；同一 key 几何与内层裁剪未变则不重发载荷。
   */
  private writeNodeLaneRect(key: string, globalX: number, globalY: number,
    width: number, height: number, clipTop?: number, clipBottom?: number): void {
    if (key.length === 0) { return; }
    const x: number = Math.round(globalX - this.nodePaneX);
    const y: number = Math.round(globalY - this.nodePaneY);
    const w: number = Math.round(width);
    const h: number = Math.round(height);
    const innerClipTop: number = this.nodeLaneClipValue(clipTop);
    const innerClipBottom: number = this.nodeLaneClipValue(clipBottom);
    // `outlineHeight` 尚未量到（0）时不做下界判断，否则首个布局拍会把所有行都当成出屏。
    if (!(w > 0) || !(h > 0) || y + h <= 0 || (this.outlineHeight > 0 && y >= this.outlineHeight) ||
      x + w <= 0 || w > 16384) {
      if (this.nodeSeatRects.delete(key) &&
        (key.startsWith('7:command') ? this.nodeCommandEnabled : this.nodeToolEnabled)) {
        this.queueNodeLanePublish();
      }
      return;
    }
    // 休眠期平移尚未折算：新写入的实测坐标先加回累计位移，注册折算时统一扣回。
    const dormant = Number.isFinite(this.nodeDormantShift) ? this.nodeDormantShift : 0;
    const storedY = y + dormant;
    const previous: DesktopNodeLaneRect | undefined = this.nodeSeatRects.get(key);
    if (previous !== undefined && previous.x === x && previous.y === storedY &&
      previous.width === w && previous.height === h &&
      (previous.clipTop ?? 0) === innerClipTop && (previous.clipBottom ?? 0) === innerClipBottom) {
      return;
    }
    if (previous !== undefined) {
      previous.x = x;
      previous.y = storedY;
      previous.width = w;
      previous.height = h;
      previous.clipTop = innerClipTop;
      previous.clipBottom = innerClipBottom;
    } else {
      this.nodeSeatRects.set(key, { key: key, x: x, y: storedY, width: w, height: h,
        clipTop: innerClipTop, clipBottom: innerClipBottom });
    }
    if (!this.nodeCommandEnabled && !this.nodeToolEnabled) {
      // 休眠期（三槽全关）惰性裁剪：写入累计到表规模/次数阈值才按已累计位移还原当前 y 并删除明显出屏条目，
      // 绝不在 onDidScroll 中遍历；窗口与注册时折算一致。
      if (!this.nodeBeforeEnabled) {
        this.nodeSeatTrimTick += 1;
        if (this.nodeSeatRects.size > 128 || this.nodeSeatTrimTick >= 64) {
          this.nodeSeatTrimTick = 0;
          const dormant = Number.isFinite(this.nodeDormantShift) ? this.nodeDormantShift : 0;
          const limit = this.outlineHeight;
          this.nodeSeatRects.forEach((rect: DesktopNodeLaneRect, id: string): void => {
            const y: number = rect.y - dormant;
            const visibleHeight = rect.confirmed ? (rect.ownerHeight ?? rect.height) : rect.height;
            if (y + visibleHeight <= 0 || (limit > 0 && y >= limit)) {
              this.nodeSeatRects.delete(id);
              if (rect.measureOnly !== undefined) { this.nodeBeforeSizes.delete(id); }
            }
          });
        }
      }
      return;
    }
    if (key.startsWith('7:command') ? this.nodeCommandEnabled : this.nodeToolEnabled) {
      this.queueNodeLanePublish();
    }
  }

  /**
   * 滚动位移：按列表回调给出的增量平移所有矩形并剪掉出屏条目。
   * 这是「滚动清理」的主路径；复用 / 卸载 / 会话切换分别由 onAreaChange 与 clear 兜住。
   */
  private shiftNodeLaneRects(offset: number): void {
    // List.onDidScroll 的 offset 已经是本次滚动增量。
    if (!Number.isFinite(offset) || offset === 0) { return; }
    if (this.nodeSeatRects.size === 0 && this.nodeGeometryJson.length === 0) { return; }
    if (!this.nodeCommandEnabled && !this.nodeToolEnabled && !this.nodeBeforeEnabled) {
      // 三个槽位全关时没有命中消费方：只累加位移保住晚注册的实测坐标，注册时一次性折算。
      this.nodeDormantShift = (Number.isFinite(this.nodeDormantShift) ? this.nodeDormantShift : 0) + offset;
      return;
    }
    const limit = this.outlineHeight;
    let beforeMoved = false;
    let beforeClipped = false;
    this.nodeSeatRects.forEach((rect: DesktopNodeLaneRect, id: string): void => {
      const y: number = rect.y - offset;
      const visibleHeight = rect.confirmed ? (rect.ownerHeight ?? rect.height) : rect.height;
      if (y + visibleHeight <= 0 || (limit > 0 && y >= limit)) {
        this.nodeSeatRects.delete(id);
        if (rect.measureOnly !== undefined) {
          this.nodeBeforeSizes.delete(id);
          beforeClipped = true;
        }
        return;
      }
      if (rect.measureOnly === false && (rect.y + rect.height > 0 || y + rect.height > 0)) { beforeMoved = true; }
      rect.y = y;
    });
    if (this.nodeBeforeEnabled && !this.nodeCommandEnabled && !this.nodeToolEnabled && beforeMoved && !beforeClipped) {
      this.queueBeforeMotion();
      return;
    }
    if (this.nodeCommandEnabled || this.nodeToolEnabled || this.nodeBeforeEnabled) { this.publishNodeLaneRects(); }
  }

  /**
   * 把当前矩形整理成宿主载荷：会话 + 形态双匹配由接收侧再校验一次；
   * 只在内容变化时写 @State，避免每拍滚动都重绘子树。
   */
  private publishNodeLaneRects(): void {
    this.nodePublishPending = false;
    if (this.beforeMotionTimer >= 0) {
      clearTimeout(this.beforeMotionTimer);
      this.beforeMotionTimer = -1;
      this.publishedNodeLayout = [];
    }
    // 会话切换的保护：表里若是上一个会话的矩形，宁可推空也不把它挂到新会话上。
    if ((!this.nodeCommandEnabled && !this.nodeToolEnabled && !this.nodeBeforeEnabled) || this.nodeSeatSession !== this.sessionId) {
      if (this.nodeGeometryJson.length > 0) { this.nodeGeometryJson = ''; }
      return;
    }
    if (this.nodeSeatRects.size === 0 && this.nodeGeometryJson.length === 0) { return; }
    const command = this.nodeCommandEnabled;
    const tool = this.nodeToolEnabled;
    const rows: DesktopNodeLaneRect[] = [];
    this.nodeSeatRects.forEach((rect: DesktopNodeLaneRect): void => {
      if (rows.length >= 32) { return; }
      if (this.nodeBeforeEnabled && rect.key.startsWith('13:input-message') && rect.measureOnly !== undefined) {
        if (this.outlineHeight > 0 && rect.y >= this.outlineHeight) { return; }
        if (rect.y + rect.height <= 0) {
          // 只让曾获正式命中的行在仍可见的原生区域维持测量。复用同一组件，但不可见、不可点击。
          if (rect.confirmed && this.nodeBeforeSizes.has(rect.key) && rect.maxWidth && rect.y + (rect.ownerHeight ?? 0) > 0) {
            rows.push({ key: rect.key, turn: rect.turn, seq: rect.seq, x: rect.x + rect.width - rect.maxWidth,
              y: 0, width: rect.maxWidth, height: 1, maxWidth: rect.maxWidth, measureOnly: true });
          }
          return;
        }
        // 即使上次的占位还没完成卸载布局，重新注册后也必须从测量阶段开始。
        if (!rect.measureOnly && rect.maxWidth && !this.nodeBeforeSizes.has(rect.key)) {
          rect.x += rect.width - rect.maxWidth;
          rect.width = rect.maxWidth;
          rect.height = 1;
          rect.measureOnly = true;
          rect.confirmed = false;
        }
        rows.push({ key: rect.key, turn: rect.turn, seq: rect.seq, x: rect.x, y: rect.y,
          width: rect.width, height: rect.height, maxWidth: rect.maxWidth, measureOnly: rect.measureOnly });
        return;
      }
      if (!(command && rect.key.startsWith('7:command')) &&
        !(tool && rect.key.startsWith('9:tool-call'))) { return; }
      const clipTop: number = this.nodeLaneClipTop(rect);
      const clipBottom: number = this.nodeLaneClipBottom(rect);
      if (!(rect.height - clipTop - clipBottom > 0)) { return; }
      const row: DesktopNodeLaneRect = { key: rect.key, x: rect.x, y: rect.y,
        width: rect.width, height: rect.height };
      if (clipTop > 0 || clipBottom > 0) {
        row.clipTop = clipTop;
        row.clipBottom = clipBottom;
      }
      rows.push(row);
    });
    // 对比独立副本，不能把会被滚动原地平移的矩形引用当成上一版布局。
    if (this.nodeGeometryJson.length > 0 && rows.length === this.publishedNodeLayout.length &&
      rows.every((row: DesktopNodeLaneRect, i: number): boolean => {
        const old = this.publishedNodeLayout[i];
        // A transparent, unplaced measurement has no hit coordinates. Its first visible
        // position stays valid until the owner, available width or placement changes.
        return row.key === old.key && (row.measureOnly === true || (row.x === old.x && row.y === old.y)) &&
          row.width === old.width && row.height === old.height && row.turn === old.turn && row.seq === old.seq &&
          row.maxWidth === old.maxWidth && row.measureOnly === old.measureOnly &&
          row.clipTop === old.clipTop && row.clipBottom === old.clipBottom;
      })) { return; }
    this.publishedNodeLayout = rows;
    this.nodeLayoutRevision = (this.nodeLayoutRevision || 0) + 1;
    const payload: Record<string, Object> = {
      'sessionId': this.sessionId, 'mode': DESKTOP_NATIVE_PLUGIN_MODE_NODE_LANE, 'rects': rows,
      // 同一帧发生 A → B → A 时，@Prop 可能只收到最终值。布局版本保证它仍触发重新确认。
      'layoutRevision': this.nodeLayoutRevision
    };
    const next: string = rows.length > 0 ? JSON.stringify(payload) : '';
    if (next !== this.nodeGeometryJson) { this.nodeGeometryJson = next; }
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      this.ConversationContents()
      this.ConversationRegionLayers()
      // R265：文件行原版 Modal 的 carrier 固定放在外层 Stack、整域替换面之后；Modal 可见时提高 zIndex
      // 覆盖整块正文（含 region layers），原生正文可见性 / 禁用仍只由 regionBodyReplacesNative 决定。
      this.FileRowCarrier()
      if (this.inputOverlaySurfaceMounted && (!this.embedded || this.pageVisible) && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&
        this.composerControlsVisible() && !this.pluginToolsOpen && this.pluginCompatible) {
        DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY, sessionId: this.sessionId,
          // 插件清单变化（停用/启用/升级）时让这块原版输入浮层重载一次，右槽才会跟着来去。
          pluginEpoch: this.pluginEpoch,
          inputOverlayAnchor: this.inputOverlayAnchor,
          inputOverlayState: this.inputOverlayState,
          inputOverlayRightAnchor: this.inputRightAnchor,
          inputOverlayLeftAnchor: this.inputLeftAnchor,
          inputOverlayDismissRequest: this.inputOverlayDismissRequest,
          onInputOverlayCapture: (): string => this.inputOverlayCapture(),
          onInputOverlayInsert: (snapshot: string, text: string): boolean => this.inputOverlayInsert(snapshot, text),
          // 右槽内容宽度（注入容器自身 padding 已为 0）→ 原生预留位宽度；间距计入工具行预算，0 即收回。
          onInputOverlayRightSize: (width: number): void => {
            const next: number = this.inputSideReservation(width);
            if (next !== this.inputRightWidth) {
              this.inputRightWidth = next;
              this.updateInputRightAnchor();
            }
          },
          // 左槽同口径：内容宽度即预留宽度（左槽与前置控件的 12/8 间距由 leading 预算承担），0 即收回。
          onInputOverlayLeftSize: (width: number): void => {
            const next: number = this.inputSideReservation(width);
            if (next !== this.inputLeftWidth) {
              this.inputLeftWidth = next;
              this.updateInputLeftAnchor();
            }
          },
          onInputRightCapture: (): string => this.captureInputRightForPage(),
          onInputRightSubmit: (snapshot: string, text: string, payloadJson?: string): boolean =>
            this.submitInputRightFromPage(snapshot, text, payloadJson),
          onInputRightPreedit: (active: boolean): boolean => this.setInputRightPreeditForTest(active),
          onComposerSeatProbe: (contribution: boolean): void => {
            if (contribution !== this.composerSeatProbe) { this.composerSeatProbe = contribution; }
            this.updateComposerSeatSurfaceMount();
          },
          onComposerDockHeight: (session: string, height: number): void => {
            this.receiveComposerDockHeight(session, height);
          },
          onHeroFrameProbe: (contribution: boolean): void => {
            if (contribution !== this.heroFrameProbe) { this.heroFrameProbe = contribution; }
          } })
          .width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent)
          .zIndex(2)
      }
      // composer / input / hero 族原版原位面：与输入浮层同源同窗，逐槽把真实原版控件钉到原生控件几何。
      if (this.composerSeatSurfaceMounted && this.pluginLaunchUrl.length > 0 && this.sessionId.length > 0 &&
        this.composerControlsVisible() && !this.showTrajectory && (!this.embedded || this.pageVisible) && !this.pluginToolsOpen &&
        this.pluginCompatible) {
        DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS, sessionId: this.sessionId,
          onPickWorkspaceDirectory: this.onPickWorkspaceDirectory,
          pluginEpoch: this.pluginEpoch,
          composerSeatRects: this.composerSeatRects,
          onComposerSeats: (session: string, ids: string): void => { this.onComposerSeatSnapshot(session, ids); } })
          .width('100%').height('100%')
          // 只有输入浮层探测到第三方贡献才挂本页；挂上后若某拍零 ready，保持页面但透明不接命中，
          // 后续热启注册可自动恢复；探测归零时则由 updateComposerSeatSurfaceMount 卸载。
          .opacity(this.composerSeatReadyIds.length > 0 ? 1 : 0)
          .hitTestBehavior(this.composerSeatReadyIds.length > 0 ? HitTestMode.Transparent : HitTestMode.None)
          .zIndex(1)
      }
      // conversation.hero.frame HOC：只隔离第三方包裹层，官方正文与输入区保持原生绘制。
      // 页面快照同时校验"目标会话 / 唯一 hero 锚点 + 第三方注册"，未命中整层透明且永不接命中。
      if (this.pluginCompatible && this.showsHeroFrameSurface()) {
        DesktopNativePluginSurface({ launchUrl: this.pluginLaunchUrl,
          mode: DESKTOP_NATIVE_PLUGIN_MODE_HERO_FRAME, sessionId: this.sessionId,
          pluginEpoch: this.pluginEpoch })
          .width('100%').height('100%')
          .hitTestBehavior(HitTestMode.None)
          .zIndex(0)
          .accessibilityLevel('no-hide-descendants')
      }
      // 会话头部「插件工具」浮层：盖住正文但不动会话本身；点空白处或 Esc 收起，关闭即销毁宿主。
      // R235-P3：仅真实打开且面板可见时挂载；embedded / 不可见状态不挂整页宿主。
      if (this.pluginToolsOpen && (!this.embedded || this.pageVisible)) {
        Blank().key('desktopSessionPluginToolsOutside').width('100%').height('100%')
          // Block：浮层是"看完就收起"的一次性工具页，点空白只收起，不把这一下透给底下的会话。
          .backgroundColor(Color.Transparent).hitTestBehavior(HitTestMode.Block)
          // 两个全页模式的遮罩只压在原生环境面板之上、原版浮层之下；原 header 模式保持 0。
          .zIndex(this.pluginToolsMode === DESKTOP_NATIVE_PLUGIN_MODE_SESSION_PANEL ||
            this.pluginToolsMode === DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_DOCK ? 1 : 0)
          .onTouch((event: TouchEvent): void => {
            if (event.type === TouchType.Down) { this.closePluginTools(); }
          })
          .onMouse((event: MouseEvent): void => {
            if (event.action === MouseAction.Press) { this.closePluginTools(); }
          })
        this.PluginToolsOverlay()
      }
      if (this.sessionPanelFloating()) {
        Blank().key('desktopSessionEnvironmentOutside').width('100%').height('100%')
          .backgroundColor(Color.Transparent).hitTestBehavior(HitTestMode.Transparent)
          .onTouch((event: TouchEvent): void => {
            if (event.type !== TouchType.Down) { return; }
            const point = event.changedTouches[0];
            if (point !== undefined) { this.dismissSessionPanelForOutsidePress(point.windowX, point.windowY); }
          })
          .onMouse((event: MouseEvent): void => {
            if (event.action === MouseAction.Press) { this.dismissSessionPanelForOutsidePress(event.windowX, event.windowY); }
          })
      }
      if (!this.embedded) {
        this.SessionPanel()
      }
    }.width('100%').height('100%').onAreaChange((_previous: Area, area: Area): void => {
      this.inputOverlayViewportX = Number(area.globalPosition.x);
      this.inputOverlayViewportY = Number(area.globalPosition.y);
      this.updateInputOverlayAnchor();
      this.updateInputRightAnchor();
      this.updateInputLeftAnchor();
      this.publishComposerSeatRects();
    }).onTouch((event: TouchEvent): void => {
      if (event.type !== TouchType.Down) { return; }
      const point = event.changedTouches[0];
      if (point !== undefined) { this.requestInputOverlayDismiss(point.windowX, point.windowY); }
    }).onMouse((event: MouseEvent): void => {
      this.noteMessagePointer(event);
      if (event.action === MouseAction.Press) { this.requestInputOverlayDismiss(event.windowX, event.windowY); }
    })
      .onKeyEvent((event: KeyEvent): boolean => {
      if (event.type === KeyType.Down) { this.stopSequence.disarm(); }
      else if (event.type === KeyType.Up && event.keyCode === KeyCode.KEYCODE_ESCAPE) { this.stopSequence.release(event.deviceId); }
      if (this.sessionPanelDragSection !== undefined && event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        this.cancelSessionPanelDrag();
        event.stopPropagation();
        return true;
      }
      if (this.pluginToolsOpen && event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        this.closePluginTools();
        event.stopPropagation();
        return true;
      }
      if (this.sessionPanelOverlay && event.type === KeyType.Down && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        this.closeSessionPanelOverlay();
        event.stopPropagation();
        return true;
      }
      return false;
    })
  }
}

/**
 * R55-2 B-01：GenericCommandCard / CommandStatusRow 的 24px 单行 disclosure 头。
 * 标题取命令名，右侧 dot 后是状态/输出摘要；只有多行输出时整行才是按钮。
 */
@Component
struct DesktopCommandStatusHeader {
  @Prop name: string = '';
  @Prop summary: ResourceStr = '';
  @Prop failed: boolean = false;
  @Prop expandable: boolean = false;
  @Prop expanded: boolean = false;
  @Prop commandId: string = '';
  @Prop bodySize: number = 14;
  @Prop fontFamily: string = '';
  onToggle: () => void = (): void => {};
  @State private hovered: boolean = false;
  @State private focused: boolean = false;
  @State private pressing: boolean = false;

  private active(): boolean {
    return this.hovered || this.focused || this.pressing;
  }

  private leadingIcon(): Resource {
    if (this.expanded && this.expandable) { return $r('app.media.dsh_queue_chevron_down_outline'); }
    if (this.active() && this.expandable) { return $r('app.media.dsh_browser_chevron_right_outline'); }
    return $r('app.media.dsh_compaction_api_outline');
  }

  private actionDescription(): Resource {
    return this.expanded ? $r('app.string.desktop_question_collapse') : $r('app.string.desktop_question_expand');
  }

  @Builder
  private Header() {
    Row() {
      Row() {
        Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)
          .supportSvg2(true).draggable(false).accessibilityLevel('no')
      }.width(this.bodySize + 2).justifyContent(FlexAlign.Center).margin({ right: 6 })
      // DisclosureRow.module.css:63-68：标题 secondary 13/24、400，退到 label-tertiary，hover/focus 才升 secondary。
      Text(this.name).fontSize(desktopSecondaryFontSize(this.bodySize)).fontFamily(this.fontFamily)
        .fontWeight(FontWeight.Normal)
        .fontColor(this.active() ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary')).maxLines(1)
        .copyOption(CopyOptions.LocalDevice)
      Circle({ width: 2, height: 2 }).fill($r('app.color.desktop_surface_label_caption')).margin({ left: 8, right: 8 })
        .accessibilityLevel('no')
      // CommandStatusRow.module.css:33-36：summary 失败取 state-error-primary。
      Text(this.summary).key('desktopCommandSummary-' + this.commandId)
        .fontSize(desktopSecondaryFontSize(this.bodySize)).fontFamily(this.fontFamily)
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        .fontColor(this.failed ? $r('app.color.desktop_state_error_primary')
          : this.active() ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary'))
        .copyOption(CopyOptions.LocalDevice)
    }.width('100%').height(this.bodySize + 10).alignItems(VerticalAlign.Center)
  }

  build() {
    if (this.expandable) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        this.Header()
      }.key('desktopCommand-' + this.commandId).width('100%').height(this.bodySize + 10)
        .fontSize(desktopSecondaryFontSize(this.bodySize)).padding(0).borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityGroup(true)
        .accessibilityDescription(this.actionDescription()).accessibilitySelected(this.expanded)
        .backgroundColor(this.active() ? $r('app.color.workspace_selection') : Color.Transparent)
        .onHover((hovered: boolean): void => { this.hovered = hovered; })
        .onFocus((): void => { this.focused = true; })
        .onBlur((): void => { this.focused = false; })
        .onTouch((event: TouchEvent): void => {
          this.pressing = event.type === TouchType.Down || event.type === TouchType.Move;
        })
        .onClick((): void => { this.onToggle(); }).hoverEffect(HoverEffect.None)
    } else {
      Row() {
        this.Header()
      }.width('100%').accessibilityGroup(true)
    }
  }
}

/** R55-2 B-01：CommandStatusRow body——代码块面（12·16 代码字、r16、0.5 border-l1、最高 260 滚动）。 */
@Component
struct DesktopCommandOutput {
  @Prop outputKey: string = '';
  @Prop text: string = '';
  @Prop failed: boolean = false;
  @Prop codeSize: number = 12;
  @Prop codeFamily: string = 'monospace';

  build() {
    Scroll() {
      Text(this.text).key(this.outputKey)
        .fontSize(this.codeSize).lineHeight(this.codeSize + 5).fontFamily(this.codeFamily)
        .wordBreak(WordBreak.BREAK_WORD).width('100%').copyOption(CopyOptions.LocalDevice)
        .fontColor(this.failed ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_primary'))
    }.width('100%').constraintSize({ maxHeight: 260 }).align(Alignment.TopStart)
      .fadingEdge(true)
      .scrollable(ScrollDirection.Vertical).scrollBar(BarState.Auto)
      .padding({ left: 16, right: 16, top: 12, bottom: 12 })
      .margin({ left: 4, top: 4, bottom: 4 })
      .borderRadius(Radius.L).border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .backgroundColor($r('app.color.markdown_code_block_fill'))
  }
}
