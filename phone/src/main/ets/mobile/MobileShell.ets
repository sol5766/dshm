/**
 * 手机 / 折叠屏折叠态 · 鸿蒙原生移动界面（首期垂直线）。
 *
 * 与官方 DSH Web 界面是同一份 Host 连接与业务能力：
 *   · 数据统一走 SessionHub（本机或经本机 /__dshm_remote 代理的远端主机）；
 *   · 主机列表与切换走本机 Host 的 /dshm-hosts/api/*；
 *   · 界面风格由 LocalPrefs 持久化，热切换不重启 Host。
 *
 * 首期覆盖：首页、会话列表、会话详情/输入区、待处理与运行中任务、我的（风格/主机/连接）。
 */

import { common, ConfigurationConstant } from '@kit.AbilityKit';
import { displaySync } from '@kit.ArkGraphics2D';
import { webview } from '@kit.ArkWeb';
import fs from '@ohos.file.fs';
import { vibrator } from '@kit.SensorServiceKit';
import { scanBarcode, scanCore } from '@kit.ScanKit';
import { FrameCallback, LengthMetrics, SymbolGlyphModifier, uiMaterial, curves } from '@kit.ArkUI';
import {
  HdsNavigation,
  HdsNavigationTitleMode,
  HdsNavDestination,
  HdsNavDestinationTitleMode,
  HdsNavigationMenuItemOptions,
  HdsTabs,
  HdsTabsController,
  hdsMaterial,
  ScrollEffectType,
  BlurStrategy,
  DividerShowType,
  TitleBarContentOptions,
  TitleBarStyleOptions,
  HdsSnackBar,
  SnackBarIconOptions,
  SnackBarMessageOptions,
  SnackBarOperationOptions,
  SnackBarStyleOptions,
  SnackBarOperationType
} from '@kit.UIDesignKit';
import { getBoolean, getNumber, getString, parseTarget } from 'connection';
import {
  HubPhase,
  NodeKind,
  PendingKind,
  PIAI_SETTINGS_NS,
  baseURLPlaceholder,
  buildRouteProfile,
  buildSubagentRoster,
  checkApiKeyDraft,
  checkBaseURL,
  checkModels,
  checkProtocol,
  checkRoute,
  deriveKeyRef,
  emptyAccountOverview,
  formatAccountBalance,
  formatBytes,
  makeItem,
  parseSettingInput,
  piAiRoutePath,
  protocolLabel,
  SettingsWriteOutcome,
  permissionConfirmCopy,
  permissionLabelOf,
  permissionNeedsConfirm,
  pluginSummary,
  presetIsBundled,
  projectGeneralGroups,
  SessionHub,
  SettingKind,
  subagentMetaLabel,
  SubagentRowState,
  Speaker,
  ToolState,
  TrajectoryKind
} from 'appstate';
import type {
  AccountOverview,
  AccountWallet,
  ActionNotice,
  AgentPresetRow,
  AttachOutcome,
  CommandCandidate,
  CredentialItem,
  CredentialWriteResult,
  FileNode,
  FilePreview,
  HubSnapshot,
  HubSubscriber,
  ModelOption,
  PendingAttachment,
  PendingItem,
  PermissionOption,
  SettingInputResult,
  PiAiModelRow,
  PiAiProviderView,
  PluginItem,
  QueuedItem,
  SessionJob,
  SettingChoice,
  SettingGroup,
  SettingItem,
  SessionListItem,
  SkillRow,
  SubagentRosterResult,
  SubagentRosterRow,
  TrajectoryItem,
  WorkspaceRow
} from 'appstate';
import {
  KEY_ACTIVE_HOST_ID,
  KEY_ACTIVE_HOST_NAME,
  KEY_APP_FOREGROUND,
  KEY_APP_FOREGROUND_ACTIVE,
  KEY_ACCOUNT_BROWSER_LOGIN,
  KEY_LOCAL_HOST_WORKSPACE,
  KEY_NATIVE_DARK,
  KEY_THEME_MODE,
  localized,
  BackgroundTransfer,
  LocalPrefs,
  CachedPermissionOption,
  MobileDefaultsCache,
  applyThemeMode,
  themeModeOf,
  ThemeMode,
  pickDocument,
  pickImage,
  pickFolder,
  takePhoto,
  ReadAloud,
  HeadsetVoiceController,
  shareText,
  PickOutcome,
  adaptiveMaterial,
  actionButtonMaterial,
  toggleSystemMaterial,
  dialogMaterial,
  immersiveMaterialSupported,
  isOpenableUrl,
  openExternalUrl,
  tintedMaterial,
  LiveViewDebugPanel,
  UiStyle
} from 'platform';
import type { PickedFile, PickedFolder } from 'platform';
import { MobileHostClient } from './MobileHostClient';
import type { MobileHostInfo } from './MobileHostClient';
import { permissionWebGlyph, WebUiGlyph, WebUiIcon } from './WebUiIcon';
import {
  MOBILE_DICTATION_CODE_BUSY,
  MOBILE_DICTATION_CODE_EMPTY,
  MOBILE_DICTATION_CODE_PERMISSION_BLOCKED,
  MOBILE_DICTATION_CODE_PERMISSION_DENIED,
  MOBILE_DICTATION_CODE_PERMISSION_FAILED,
  MOBILE_DICTATION_CODE_TIMEOUT,
  MOBILE_DICTATION_CODE_UNAVAILABLE,
  MOBILE_DICTATION_IDLE,
  MOBILE_DICTATION_PERMISSION_DENIED,
  MOBILE_DICTATION_REQUESTING,
  MobileDictationController,
  MobileDictationSystemEnv
} from './MobileDictation';
import type { MobileDictationListener } from './MobileDictation';
import { MarkdownView } from './MarkdownView';
import { MobileQuestionCard, questionDraftFor } from './MobileQuestionCard';
import { AboutPanel } from '../view/AboutPanel';

import {
  Light,
  PRESS_SCALE_ROW,
  PRESS_SCALE_SMALL,
  RADIUS_CARD,
  RADIUS_PILL,
  RADIUS_TILE,
  isNativeDark,
  sessionSegmentMaterial,
  setNativeDark,
  topControlLightColor
} from './MobileTheme';
import {
  COMPOSER_SHADOW_TOP_ROOM,
  EFFORT_HINT_DELAY_MS,
  EFFORT_STAR_CYCLE_MS,
  EFFORT_STAR_IDS,
  EFFORT_STAR_SPECS,
  EFFORT_THUMB_SIZE,
  EFFORT_TRACK_HEIGHT,
  EffortStarSpec,
  HeaderTopLightState,
  HomeComposerLightState,
  LOCAL_HOST_ID,
  SESSIONS_HEADER_SHADOW_ROOM,
  ConversationRowDataSource,
  RowListDataSource,
  SessionGroupDataSource,
  TAB_HOME,
  TAB_ME,
  TAB_SESSIONS,
  TAB_TASKS
} from './MobileModels';
import type {
  ConversationEntry,
  ConversationPart,
  ConversationRow,
  FileTreeRow,
  MeRow,
  ModelProviderGroup,
  SessionGroup,
  SessionGroupLimit,
  SessionGroupPage,
  SessionGroupPageAction,
  SettingRow,
  TaskRow
} from './MobileModels';
import { HomeSendButton, PressSurface, SessionAddButton } from './MobileControls';
import {
  AmbientBackdrop,
  DefaultAccountAvatar,
  EmptyCard,
  SectionTitle,
  WebEmptyCard
} from './MobileWidgets';
import {
  actionError,
  bottomActionTransition,
  busyEnterSteers,
  cachedPermissionOptionsForDisk,
  clockLabel,
  conversationBodyFontSize,
  conversationCodeFontSize,
  conversationEntryHasContent,
  effortDisplayName,
  effortTimeHaptic,
  experimentalPluginModules,
  generalChoiceText,
  generalGroupIconKind,
  generalGroupLabel,
  generalGroupSummary,
  generalItemHint,
  generalItemLabel,
  generalItemSummary,
  generalSettingVisible,
  greeting,
  greetingForHour,
  headsetVoiceEnabled,
  headsetVoiceText,
  compactHomeViewport,
  homeComposerTopY,
  homeStagedMeta,
  hostIdValue,
  hostStatusColor,
  hostStatusLabel,
  isImageStaged,
  isSubagentSession,
  joinConversationText,
  messageTime,
  activityDetail,
  activitySummary,
  isCommandTool,
  newConversationEntry,
  pathKey,
  permissionOptionsFromCache,
  sameConversationEntry,
  samePermissionOptionList,
  SESSION_PAGE_SIZE,
  SESSION_SHOW_ALL,
  sessionCwdLabel,
  sessionFolderChildTransition,
  sessionGroupCanShowLess,
  sessionGroupHasFooter,
  sessionGroupLessLabel,
  sessionGroupMoreLabel,
  sessionGroupNextLimit,
  sessionGroupPage,
  sessionHasStartedEvidence,
  sessionTitle,
  sessionVisibleInMobileList,
  setAccountBrowserLogin,
  speechText,
  subagentItemTitle,
  tabBarIconColor,
  tabFromIndex,
  tabTimeHaptic,
  themePreferenceInSnapshot,
  timeLabel,
  timeText,
  toggleHeadsetVoice,
  walletListText,
  workspaceTail
} from './MobileHelpers';

class ConversationFrame extends FrameCallback {
  private readonly run: () => void;

  constructor(run: () => void) {
    super();
    this.run = run;
  }

  onFrame(_frameTime: number): void {
    this.run();
  }
}

/** 会话行按下预读的触摸阈值：移动/长按即失效，只保留为原 onClick 加速。 */
const PRESS_PREFETCH_LONG_MS: number = 480;
const PRESS_PREFETCH_SLOP: number = 12;
const PRESS_PREFETCH_RELEASE_IDLE_MS: number = 200;

/** 输入区控件的焦点恢复：只给原本展开键盘的输入框留下一次性凭据，不轮询、不强制弹起已收起的键盘。 */
const COMPOSER_INPUT_ID_HOME: string = 'mobileHomeComposerInput';
const COMPOSER_INPUT_ID_CONVERSATION: string = 'mobileConversationComposerInput';
const COMPOSER_FOCUS_NONE: string = '';
const COMPOSER_FOCUS_HOME: string = 'home';
const COMPOSER_FOCUS_CONVERSATION: string = 'conversation';
const COMPOSER_FOCUS_RESTORE_DELAY_MS: number = 72;

interface MobileSessionLaunch {
  action: string;
  sessionId: string;
  hostId: string;
  refreshing: boolean;
}

@Observed
class MobileTextDraft {
  text: string = '';
  version: number = 0;
  private requestId: string = '';
  private requestFiles: string = '';

  markEdited(): void {
    this.version++;
    this.requestId = '';
  }

  promptId(hub: SessionHub, files: string = ''): string {
    if (!this.requestId || this.requestFiles !== files) {
      this.requestId = hub.newPromptId();
      this.requestFiles = files;
    }
    return this.requestId;
  }

  edit(next: string): void {
    if (next !== this.text) {
      this.markEdited();
      this.text = next;
    }
  }

  acknowledge(version: number): boolean {
    if (this.version === version) {
      this.edit('');
      return true;
    }
    return false;
  }
}

@Observed
class MobileHomeDraft extends MobileTextDraft {
  files: PickedFile[] = [];
  goal: string = '';
  plan: boolean = false;
  retrySession: string = '';
  workspace: string = '';
  appliedGoal: string = '';
  appliedPlan: boolean = false;
  appliedPreset: string = '';
}

/** 按键只影响输入行。按钮材质与弹簧动画仅在可发送状态变化时更新。 */
@Component
struct ConversationSendButton {
  @Prop ready: boolean = false;
  @Prop tint: string = '';
  onControlTouch: (event: TouchEvent) => void = (_event: TouchEvent): void => {};
  submit: () => void = (): void => {};

  build() {
    Button({ type: ButtonType.Circle }) {
      SymbolGlyph($r('sys.symbol.arrow_up'))
        .fontSize(18)
        .fontWeight(600)
        .fontColor([Color.White])
    }
    .width(40)
    .height(40)
    .backgroundColor($r('sys.color.brand'))
    .systemMaterial(tintedMaterial('thick', true, this.tint, true))
    .accessibilityText('发送消息')
    .focusOnTouch(false)
    .onTouch((event: TouchEvent): void => { this.onControlTouch(event); })
    .enabled(this.ready)
    .opacity(this.ready ? 1 : 0.35)
    .scale({ x: this.ready ? 1 : 0.92, y: this.ready ? 1 : 0.92 })
    .animation({ duration: 240, curve: curves.springMotion(0.34, 0.78) })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .responseRegion({ x: -3, y: -3, width: 46, height: 46 })
    .onClick(() => {
      this.submit();
    })
  }
}

/**
 * 输入卡内的待发附件预览：图片显示 90vp 圆角缩略图，文件与加载失败的图片回退为文件名卡片。
 * 只持有本地临时 URI（不持有/不持久化编码内容），同一对象键下图片源不变时不重复解码。
 */
@Component
struct MobileAttachmentPreview {
  @Prop source: string = '';
  @Prop attachmentName: string = '';
  @Prop attachmentMeta: string = '';
  @Prop isImage: boolean = false;
  onRemove: () => void = (): void => {};
  /** 供父级在按下前记录编辑态，避免控件触摸把焦点/软键盘带走。 */
  onRemoveTouch: (event: TouchEvent) => void = (_event: TouchEvent): void => {};
  @State private previewFailed: boolean = false;

  private showImage(): boolean {
    return this.isImage && !this.previewFailed && this.source.length > 0;
  }

  build() {
    Stack({ alignContent: Alignment.TopEnd }) {
      if (this.showImage()) {
        Image(this.source)
          .width(90)
          .height(90)
          .objectFit(ImageFit.Cover)
          .borderRadius(RADIUS_TILE)
          .sourceSize({ width: 270, height: 270 })
          .backgroundColor(Light.SURFACE_ALT)
          .onError(() => {
            this.previewFailed = true;
          })
      } else {
        Column({ space: 4 }) {
          Row() {
            SymbolGlyph(this.isImage ? $r('sys.symbol.picture') : $r('sys.symbol.doc_text'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
          }
          .width(24)
          .height(24)
          .borderRadius(8)
          .backgroundColor(Light.ACCENT_SOFT)
          .justifyContent(FlexAlign.Center)
          Text(this.attachmentName)
            .fontSize(11)
            .lineHeight(13)
            .fontWeight(500)
            .fontColor(Light.TEXT)
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
            .textAlign(TextAlign.Start)
          if (this.attachmentMeta.length > 0) {
            Text(this.attachmentMeta)
              .fontSize(10)
              .lineHeight(12)
              .fontColor(Light.TEXT_TERTIARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
              .textAlign(TextAlign.Start)
          }
        }
        .width(150)
        .height(90)
        .padding({ left: 9, right: 9, top: 7, bottom: 7 })
        .borderRadius(RADIUS_TILE)
        .backgroundColor(Light.SURFACE_ALT)
        .border({ width: 0.5, color: Light.TILE_BORDER })
        .alignItems(HorizontalAlign.Start)
        .justifyContent(FlexAlign.Start)
      }
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.xmark'))
          .fontSize(13)
          .fontWeight(600)
          .fontColor([Color.White])
      }
      .width(24)
      .height(24)
      .backgroundColor('#B3444444')
      .border({ width: 0.5, color: Light.BORDER })
      .shadow({ radius: 4, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 1 })
      .responseRegion({ x: -8, y: -8, width: 40, height: 40 })
      .margin({ top: 4, right: 4 })
      .focusOnTouch(false)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
      .accessibilityText($r('app.string.action_delete'))
      .onTouch((event: TouchEvent): void => { this.onRemoveTouch(event); })
      .onClick(() => {
        this.onRemove();
      })
    }
  }
}

@Component
export struct MobileShell {
  /** 当前是否显示原生界面（由 WebApp 按界面风格传入）；隐藏时保留状态 */
  @Prop @Watch('onActiveChanged') active: boolean = false;
  /** 本机 Host 启动 URL（含 token；由 WebApp 透传，不落盘、不打印） */
  @Prop @Watch('onLaunchUrlChanged') launchUrl: string = '';
  @Prop hostBootError: string = '';
  /** 应用外观是否深色（仅作占位，视觉主要用系统语义色） */
  /** 顶部状态栏系统避让高度（vp）；用于首页无标题栏滚动首段与浮层定位 */
  @Prop topInset: number = 0;
  /** 底部系统避让高度（vp）；WebApp 已持有该读数，原生壳沿用同一安全区 */
  @Prop bottomInset: number = 0;
  /** 软键盘是否打开（由 WebApp 的 avoidAreaChange 同步）；打开时隐藏底部四页签 */
  @Prop @Watch('onComposerKeyboardChanged') keyboardOpen: boolean = false;
  /** 切换到另一套界面风格（由 WebApp 落盘并切换可见性） */
  onSwitchStyle: (style: string) => void = (_style: string): void => {};
  /** 通知宿主重新断言状态栏外观（明亮/暗黑主题切换后同步系统栏） */
  onNeedLightChrome: () => void = (): void => {};
  /** 打开宿主原生云同步/云备份面板 */
  onOpenCloudSync: () => void = (): void => {};
  /** 打开华为账号中心（应用级账号登录/退出） */
  onOpenHuaweiAccount: () => void = (): void => {};
  /** 打开原生恢复页（Host 启动失败时仍可用的本地修复入口） */
  onOpenRecovery: () => void = (): void => {};
  /** 打开原生问题反馈面板（与关于DSHM 同一套 Sheet 形态） */
  onOpenFeedback: () => void = (): void => {};

  @StorageProp(KEY_ACTIVE_HOST_ID) @Watch('onActiveHostStorageChanged') activeHostId: string = '';
  @StorageProp(KEY_ACTIVE_HOST_NAME) activeHostName: string = '';
  /** 本机 Host 沙箱默认工作区（EntryAbility 从 host-ready.json 发布） */
  @StorageProp(KEY_LOCAL_HOST_WORKSPACE) localHostWorkspace: string = '';
  @StorageProp(KEY_NATIVE_DARK) @Watch('onNativeDarkChanged') private nativeDark: boolean = false;
  @State private tabsThemeDark: boolean = false;
  @StorageProp(KEY_THEME_MODE) @Watch('onThemeModeChanged') private themeModeSetting: string = 'system';
  @State private themeModeLabel: string = '跟随系统';
  @StorageProp(KEY_APP_FOREGROUND) @Watch('onAppForeground') private appForegroundTick: number = 0;
  @StorageProp(KEY_APP_FOREGROUND_ACTIVE) @Watch('onForegroundActiveChanged')
  private appForegroundActive: boolean = true;
  @StorageProp('dshBackTick') @Watch('onShellBackTick') private shellBackTick: number = 0;
  /** WebApp 转交的快捷方式动作（phone 原生界面不加载 Web DOM，改由本壳执行）。 */
  @StorageProp('dshNativeLaunchAction') @Watch('onNativeLaunchActionChanged')
  private nativeLaunchAction: string = '';
  private pendingNativeLaunch: MobileSessionLaunch | undefined = undefined;

  @State private snap: HubSnapshot = SessionHub.shared().snapshot();
  /** API 26 沉浸光感可用（不可用时回退到渐变/模糊兜底样式） */
  @State private materialSupported: boolean = false;
  @State @Watch('onChromeLayoutChanged') private tab: string = TAB_HOME;
  @State @Watch('onChromeLayoutChanged') private detailOpen: boolean = false;
  // 根页签仅在自身需要避让时更新。进出详情不重新配置整条悬浮栏。
  @State private rootKeyboardOpen: boolean = false;
  @State private shellWidth: number = 440;
  /** 展开/收起的思考与工具行（按条目/工具 id 记录）。 */
  @State private expandedReasons: string[] = [];
  @State private expandedTools: string[] = [];
  /** 会话详情是否停在底部；停在底部时新消息自动跟随，否则只提示有新内容。 */
  private detailAtBottom: boolean = true;
  private detailScrolling: boolean = false;
  @State private detailHasNew: boolean = false;
  @State private detailViewportHeight: number = 800;
  // IME 已经持有编辑中的正文。逐键只写草稿，避免把文本再送回 TextInput 触发第二次布局。
  private sessionInput: MobileTextDraft = new MobileTextDraft();
  @State private editorRevision: number = 0;
  @State private sessionHasText: boolean = false;
  @State private homeInput: MobileHomeDraft = new MobileHomeDraft();
  private sessionDrafts: Map<string, MobileTextDraft> = new Map<string, MobileTextDraft>();
  private homeDrafts: Map<string, MobileHomeDraft> = new Map<string, MobileHomeDraft>();
  private composerKey: string = '';
  private composerHost: string = '';
  private composerSession: string = '';
  /** 输入区控件被按下时的焦点恢复凭据：仅对原本展开键盘且上下文未变的输入框按需恢复。 */
  private composerFocusTarget: string = COMPOSER_FOCUS_NONE;
  private composerFocusContext: string = '';
  private composerFocusToken: number = 0;
  private composerFocusTimer: number = -1;
  private homeComposerFocused: boolean = false;
  private conversationComposerFocused: boolean = false;
  /** 系统相机/选图/文件选择器与权限设置进行中：保留凭据，回到前台/返回后恢复，不抢弹窗焦点。 */
  private systemPickerActive: boolean = false;
  private dictationPermissionDialogOpen: boolean = false;
  /** 本端已确认发出首条提示词（含离线待发）的会话：Host 列表刷新前也立即出现在列表。 */
  private locallyStartedSessions: string[] = [];
  /** 会话输入栏与首页输入卡共用语音听写：识别中的文本只在内存预览，停止后一次性写入各自草稿。 */
  @State private dictationState: string = MOBILE_DICTATION_IDLE;
  @State private dictationPreview: string = '';
  private dictation: MobileDictationController | undefined = undefined;
  private dictationToken: number = 0;
  private dictationBaseText: string = '';
  private dictationTargetHost: string = '';
  private dictationTargetSession: string = '';
  private dictationTargetKey: string = '';
  private dictationTargetDraft: MobileTextDraft | undefined = undefined;
  private dictationTargetHome: boolean = false;
  /** 首页草稿预览回滚/提交时忽略一次原生输入框回流，避免误把程序同步当成用户编辑。 */
  private homeDraftEchoPending: boolean = false;
  private homeDraftEchoText: string = '';
  /** 麦克风权限被拒/受限后置位：下次点按语音按钮由用户主动确认重新授权，不连弹、不自动跳设置。 */
  private dictationPermissionBlocked: boolean = false;
  private dictationPermissionBusy: boolean = false;
  private dictationPermissionToken: number = 0;
  private dictationPermissionHome: boolean = false;
  @State private sending: boolean = false;
  @State private notice: string = '';
  @State private sessionGroups: SessionGroup[] = [];
  private sessionGroupSource: SessionGroupDataSource = new SessionGroupDataSource();
  private conversationRowSource: ConversationRowDataSource = new ConversationRowDataSource();
  private taskRunSource: RowListDataSource<TaskRow> = new RowListDataSource<TaskRow>();
  private taskSubSource: RowListDataSource<TaskRow> = new RowListDataSource<TaskRow>();
  private taskTrajSource: RowListDataSource<TaskRow> = new RowListDataSource<TaskRow>();
  /** 任务页展示用计数：显式 @State 才能在派生缓存命中时仍被 ArkUI 订阅重绘 */
  @State private taskRunningCount: number = 0;
  @State private taskActiveSubagentCount: number = 0;
  @State private taskSubagentRowCount: number = 0;
  @State private taskSubagentListCount: number = 0;
  @State private taskTrajectoryCount: number = 0;
  @State private taskHistoryCount: number = 0;
  @State private taskHistoryExpanded: boolean = false;
  private meGeneralSource: RowListDataSource<MeRow> = new RowListDataSource<MeRow>();
  /** 我的页通用设置分组是否有行：显式 @State 才能在派生缓存命中时仍被 ArkUI 订阅重绘 */
  @State private meGeneralVisible: boolean = false;
  private settingRowSource: RowListDataSource<SettingRow> = new RowListDataSource<SettingRow>();
  private taskRunSig: string = '';
  private taskSubSig: string = '';
  private taskTrajSig: string = '';
  private meGeneralSig: string = '';
  private settingRowSig: string = '';

  @State private hosts: MobileHostInfo[] = [];
  @State private localName: string = '本机';
  @State private hostsLoading: boolean = false;
  @State private hostsError: string = '';
  @State private hostsChecking: boolean = false;
  @State private hostPickerOpen: boolean = false;
  @State private connectBusy: boolean = false;

  /** 已登录 DeepSeek 账号概览（我的页顶部卡片 + 账号管理浮层） */
  @State private account: AccountOverview = emptyAccountOverview();
  @State private accountLoading: boolean = false;
  @State private accountLoaded: boolean = false;
  @State private accountEntered: boolean = false;
  @State private accountAvatarFailed: boolean = false;
  @State private accountNote: string = '';
  @State private accountSignOutBusy: boolean = false;
  @State private accountSignInBusy: boolean = false;
  /** 用户主动发起的登录流程（用于自动打开发送授权页一次）。 */
  private accountSignInFlow: boolean = false;
  private accountAutoOpenUrl: string = '';
  private accountPollTimer: number = -1;
  /** 内嵌 DeepSeek 登录页（系统浏览器不可用或回调失败时的备用通道）。 */
  @State private accountWebUrl: string = '';
  @State private accountWebLoading: boolean = false;
  private accountWebController: webview.WebviewController = new webview.WebviewController();
  /** 账号管理子页（应用内登录）是否已挂载，用于退出时保留滑动动画。 */
  @State private accountWebPresent: boolean = false;
  /** 功能 Sheet：'' | model | permission | commands | files */
  @State @Watch('onModelFlowSheetChanged') private sheet: string = '';
  /** 最近一次真正展示功能浮层的时间戳，用于拦截弹出瞬间的遮罩误触 */
  private featureSheetShownAt: number = 0;
  @State private currentModelProvider: string = '';
  @State private currentModelId: string = '';
  @State private currentModelName: string = '';
  @State private currentModelEffort: string = '';
  @State private modelPickProvider: string = '';
  @State @Watch('onModelFlowStateChanged') private modelPickModel: string = '';
  /** 选择模型列表是否展开；false 时浮层首页直接显示当前模型的思考强度滑块。 */
  @State @Watch('onModelFlowStateChanged') private modelPickShowList: boolean = false;
  @State private modelPickName: string = '';
  @State private modelPickEfforts: string[] = [];
  @State private modelPickEffort: string = '';
  /** 思考强度滑块连续位置（0..档位数-1），松手后弹簧吸附到整数档位。 */
  @State private modelPickEffortPos: number = 0;
  @State private effortSliderWidth: number = 0;
  @State private effortDragging: boolean = false;
  @State private effortLabelScale: number = 1;
  /** 模型名/“使用额度消耗更快”标题的墨汁晕染过渡状态。 */
  @State private effortHintOpacity: number = 0;
  @State private effortHintScale: number = 1;
  @State private effortModelOpacity: number = 1;
  @State private effortModelScale: number = 1;
  @State private effortModelShift: number = 0;
  @State private effortInkOpacity: number = 0;
  @State private effortInkSpread: number = 0;
  private effortHintTimer: number = -1;
  private effortRevealTimer: number = -1;
  private effortInkFadeTimer: number = -1;
  private effortTitleGen: number = 0;
  private effortStarSettings: RenderingContextSettings = new RenderingContextSettings(true);
  private effortStarCtx: CanvasRenderingContext2D = new CanvasRenderingContext2D(this.effortStarSettings);
  private effortStarCanvasWidth: number = 0;
  private effortStarCanvasHeight: number = EFFORT_TRACK_HEIGHT;
  private effortStarCanvasReady: boolean = false;
  private effortStarPhase: number = 0;
  private effortStarLastTick: number = 0;
  private effortStarRunning: boolean = false;
  private effortStarFallbackTimer: number = -1;
  private effortStarSync: displaySync.DisplaySync | undefined = undefined;
  private effortStarFrameListener: ((info: displaySync.IntervalInfo) => void) | undefined = undefined;
  private effortAutoSaveTimer: number = -1;
  /** 模型设置串行写入队列：自动保存与“设为默认”共用，避免并发写设置 revision 冲突。 */
  private saveChain: Promise<void> = Promise.resolve();
  private desiredKey: string = '';
  private desiredProvider: string = '';
  private desiredModelId: string = '';
  private desiredName: string = '';
  private desiredEffort: string = '';
  private desiredMode: string = '';
  private lastSavedKey: string = '';
  /** 乐观更新：先刷新 UI，再等 Host 确认；失败时回滚到最近一次 Host 确认值并提示。 */
  private lastGoodProvider: string = '';
  private lastGoodModelId: string = '';
  private lastGoodName: string = '';
  private lastGoodEffort: string = '';
  @State private optimisticDefaultActive: boolean = false;
  private optimisticDefaultProvider: string = '';
  private optimisticDefaultModelId: string = '';
  private optimisticDefaultName: string = '';
  private optimisticDefaultEffort: string = '';
  @State private modelDefaultBusy: boolean = false;
  @State private modelDefaultDone: boolean = false;
    private modelDefaultCloseTimer: number = -1;
  private modelDefaultGen: number = 0;
  private effortPanStartPos: number = 0;
  @State private attachBusy: boolean = false;
  /** 首页输入卡暂存的本地附件（发送时才创建会话并上传）。 */
  @State private homeAttachBusy: boolean = false;
  /** 首页下一条新会话的会话指令：计划模式与长期目标。 */
  @State private homeGoalDraft: string = '';
  @State private sessionGoalBusy: boolean = false;
  private goalSession: string = '';
  private goalHost: string = '';
  private goalGeneration: number = -1;
  private goalRequest: number = 0;
  @State private homeToolsVisible: boolean = false;
  @State private chatToolsVisible: boolean = false;
  @State private realtimeStarting: boolean = false;
  @StorageProp('dshRealtimeInline') private realtimeInline: boolean = false;
  /** 添加菜单逐项入场进度（0..6）。 */
  @State private composerRevealStep: number = 0;
  private composerRevealTimer: number = -1;
  /** 模型设置 / 会话模式浮层内容的整体入场动画开关。 */
  @State private sheetReveal: boolean = false;
  private sheetRevealTimer: number = -1;
  @State private modelTarget: string = 'session';
  /** 从模型设置进入的“选择默认模型”子页：标题与返回行为按子页处理。 */
  @State private modelFromSettings: boolean = false;
  /** 设置子页标识（设置项已整合到“我的”页，不再有抽屉里的设置中心首页）。 */
  @State private settingsTab: string = '';
  /** 模型设置子页标识：'' = 首页，models = 可用模型，add = 添加模型方式选择，providers = 第三方模型提供商，credentials = 自定义模型 API。 */
  @State @Watch('onModelFlowStateChanged') private modelsPage: string = '';
  /** 通用设置当前浮窗对应的 Host 分组标题（如 ui-theme / ui-chat），每个分组一个独立浮窗。 */
  @State @Watch('onGeneralPageChanged') private generalPage: string = '';
  /** 通用设置浮窗内部二级页：'' = 分组项列表，非空 = 单个设置项的 key。 */
  @State private generalItemKey: string = '';
  @State private generalItemDraft: string = '';
  @State private generalItemSwitch: boolean = false;
  /** 原生会话字号：由 Host 通用设置「字号大小」「代码字号」换算，仅作用于会话内容。 */
  @State private chatBodyFontSize: number = 15;
  @State private chatCodeFontSize: number = 13;
  @State private generalRefreshing: boolean = false;
  /** 诊断与日志子页标识：'' = 首页，status = 连接状态，events = 未识别事件，logs = 运行日志。 */
  @State private diagnosticsPage: string = '';
  @State private credentialEditing: string = '';
  @State private credentialDraft: string = '';
  @State private credentialBusy: boolean = false;
  @State private credentialNote: string = '';
  /** 当前选择的工作空间（空 = 使用 Host 默认工作区） */
  @State private selectedWorkspaceId: string = '';
  @State private selectedWorkspacePath: string = '';
  @State private cachedWorkspaceName: string = '';
  @State private workspacePicking: boolean = false;
  @State private workspaceNote: string = '';
  /** 启动时先从 ArkTS 本地缓存展示的默认值；Host 加载完成后核对并回退到 Host 真值。 */
  @State private cachedModelActive: boolean = false;
  private cachedModelProvider: string = '';
  private cachedModelId: string = '';
  private cachedModelName: string = '';
  private cachedModelEffort: string = '';
  @State private cachedPermissionActive: boolean = false;
  private cachedPermissionPreset: string = '';
  private cachedPermissionLabel: string = '';
  /** 启动缓存里的权限预设目录：Host 未就绪或目录尚未刷新时回退展示，避免启动即显示“暂无权限选项”。 */
  @State private cachedPermissionOptions: PermissionOption[] = [];
  @State private cachedPermissionDefaultOptions: PermissionOption[] = [];
  /** 首页工具条显示的权限文案（具体预设名，不使用泛称）。 */
  @State private permissionChipLabel: string = '工作区内修改';
  private bootModelFromCache: boolean = false;
  private modelUserTouched: boolean = false;
  private mobileCacheHydrated: boolean = false;
  private prefsReady: Promise<void> = Promise.resolve();
  /** 主题双端同步：本地改了待写 Host / 正在写 Host（期间忽略旧快照回写，避免界面来回闪）。 */
  private themeSyncPending: boolean = false;
  private themeWriteBusy: boolean = false;
  private themeWriteRetries: number = 0;
  /** 权限浮层：首页编辑当前新会话权限（UI 立即生效），会话内编辑当前会话，我的页编辑新会话默认权限。 */
  @State private permissionTarget: string = 'default';
  @State private permissionDraft: string = '';
  /** 首页为下一个新会话单独选择的权限；创建会话后再补给 Host，不污染默认权限。 */
  @State private newPermissionPreset: string = '';
  @State private permissionConfirmOpen: boolean = false;
  @State private permissionPending: string = '';
  @State private permissionAck: boolean = false;
  @State private permissionNote: string = '';
  @State private permissionBusy: boolean = false;
  @State private permissionDone: boolean = false;
  @State private optimisticSessionPermissionActive: boolean = false;
  @State private optimisticSessionPermissionPreset: string = '';
  private desiredSessionPermission: string = '';
  private desiredSessionPermissionSession: string = '';
  private desiredSessionPermissionKey: string = '';
  /** 新建会话的权限补给先挂起，等 UI 快照切到新会话后再进入会话权限队列，避免误改上一个会话。 */
  private pendingCreatedSessionPermissionId: string = '';
  private pendingCreatedSessionPermissionPreset: string = '';
  private lastSavedSessionPermissionKey: string = '';
  private permissionSaveChain: Promise<void> = Promise.resolve();
  private permissionBootRefreshed: boolean = false;
  private permissionCloseTimer: number = -1;
  private permissionGen: number = 0;
  /** 通用设置 / 预设 / 诊断交互态 */
  @State private settingsNote: string = '';
  @State private settingBusy: boolean = false;
  @State private presetFromId: string = '';
  @State private presetCopyId: string = '';
  @State private presetCopyName: string = '';
  @State private presetViewId: string = '';
  @State private presetViewText: string = '';
  @State private diagnosticsNote: string = '';
  @State private meScrolled: boolean = false;
  @State private homeScrolled: boolean = false;
  /** 首页本地核心启动卡片循环动画相位：核心呼吸、轨道角度、扩散光环与三点波。 */
  @State private bootPulse: number = 1;
  @State private bootSpin: number = 0;
  @State private bootHalo: number = 0;
  @State private bootDotA: number = 0.35;
  @State private bootDotB: number = 0.35;
  @State private bootDotC: number = 0.35;
  @State private tasksScrolled: boolean = false;
  /** 新增主机（扫码/配对码） */
  @State private pairingUri: string = '';
  @State private pairingToken: string = '';
  @State private pairingNote: string = '';
  @State private pairingBusy: boolean = false;
  @State private scanning: boolean = false;
  /** 新增主机子页：'' 主列表 | scan 扫码 | link 粘贴链接 | local 本机配对码 */
  @State private pairingPage: string = '';
  /** 退场动画期间保留的详情页展示态，避免退出瞬间内容闪回「本机配对码」 */
  @State private pairingViewPage: string = '';
  private pairingExitTimer: number = -1;
  @State private ossCode: string = '';
  @State private pairIncludeToken: boolean = true;
  @State private hostPairRunning: boolean = false;
  @State private hostPairUri: string = '';
  @State private hostPairCode: string = '';
  @State private hostPairExpires: number = 0;
  private pairPollTimer: number = -1;
  private floatingPollTimer: number = -1;
  /** 设备控制（无线调试） */
  @State private devicePort: string = '';
  @State private deviceAuthorized: boolean = false;
  @State private deviceAutoReconnect: boolean = false;
  @State private deviceNote: string = '';
  @State private deviceBusy: boolean = false;
  @State private deviceDiscovering: boolean = false;
  /** 设备控制子页：'' 主列表 | headset 耳机语音 | wireless 无线调试 */
  @State private devicePage: string = '';
  /** 鸿蒙特性（悬浮球/隐私/云同步/后台继续任务） */
  @State private backgroundTransferEnabled: boolean = true;
  @State private floatingEnabled: boolean = false;
  @State private floatingPrivacy: boolean = false;
  @State private floatingOpacity: number = 100;
  @State private floatingBg: string = '#1769df';
  @State private floatingFg: string = '#ffffff';
  @State private floatingTitle: string = '';
  @State private floatingContent: string = '';
  @State private floatingSessionTitle: string = '';
  @State private floatingPhase: string = 'idle';
  @State private floatingRunning: number = 0;
  @State private floatingWaiting: number = 0;
  @State private floatingNote: string = '';
  @State private floatingBusy: boolean = false;
  /** 鸿蒙特性子页：'' 主列表 | cloud 云同步 | floating 悬浮球 | privacy 后台与隐私 */
  @State private harmonyPage: string = '';
  /** 新增模型提供方 */
  @State private addModelRoute: string = '';
  @State private addModelName: string = '';
  @State private addModelBaseUrl: string = '';
  @State private addModelApi: string = '';
  @State private addModelId: string = '';
  @State private addModelDisplay: string = '';
  @State private addModelKey: string = '';
  @State private addModelNote: string = '';
  @State private addModelBusy: boolean = false;
  @State private newModelProvider: string = '';
  @State private newModelId: string = '';
  @State private newModelName: string = '';
  @State private newModelEffort: string = '';
  /** 新建会话浮窗当前子页：'' 为根页，其余为 workspace / model / permission。 */
  @State @Watch('onNewSessionPageChanged') private newSessionPage: string = '';
  @State private creatingSession: boolean = false;
  /** 底栏按钮过渡状态：当前渲染面、翻转角度、缩放、透明度与位移。 */
  @State private bottomFace: string = '';
  @State private bottomAngle: number = 0;
  @State private bottomScale: number = 1;
  @State private bottomOpacity: number = 1;
  @State private bottomOffsetY: number = 0;
  @State private bottomFlipping: boolean = false;
  /** 模型设置底栏翻转状态：当前渲染面、翻转角度、缩放、透明度与位移。 */
  @State private modelFlowFace: string = '';
  @State private modelFlowAngle: number = 0;
  @State private modelFlowScale: number = 1;
  @State private modelFlowOpacity: number = 1;
  @State private modelFlowOffsetY: number = 0;
  @State private modelFlowFlipping: boolean = false;
  @State private sessionQuery: string = '';
  @State private appliedSessionQuery: string = '';
  private sessionQueryTimer: number = -1;
  private sessionFocusTimer: number = -1;
  private pressPrefetchTarget: string = '';
  private pressPrefetchLongTimer: number = -1;
  private pressPrefetchReleaseTimer: number = -1;
  private pressPrefetchStartX: number = 0;
  private pressPrefetchStartY: number = 0;
  private pressPrefetchCancelled: boolean = false;
  @State private sessionSearchOpen: boolean = false;
  @State private pendingArchivedIds: string[] = [];
  @State private pendingUnarchivedIds: string[] = [];
  @State private pendingPinnedIds: string[] = [];
  @State private pendingUnpinnedIds: string[] = [];
  @State private showArchived: boolean = false;
  /** 会话页各工作区分组的折叠状态 key（会话/归档分开记）。 */
  @State private collapsedGroupKeys: string[] = [];
  /** 会话页各工作区分组当前的展示条数上限（默认 5 条，支持 +5 / -5 / 展开全部 / 收起）。 */
  @State private groupLimits: SessionGroupLimit[] = [];
  @State private openedGroupCwd: string = '';
  @State private openedGroupArchived: boolean = false;
  @State private archivedGroups: SessionGroup[] = [];
  @State private headerTopLight: HeaderTopLightState = new HeaderTopLightState();
  /** 首页输入卡光场分组状态（控制发送键与相邻光感按钮的光晕隔离）。 */
  @State private homeComposerLight: HomeComposerLightState = new HomeComposerLightState();

  /** 正在朗读的助手卡 entry id（空 = 未朗读） */
  @State private readingEntryId: string = '';

  private hub: SessionHub = SessionHub.shared();
  private hostClient: MobileHostClient = new MobileHostClient();
  private prefs: LocalPrefs = new LocalPrefs();
  private listener: HubSubscriber = (snapshot: HubSnapshot): void => {
    if (!this.active || !this.appForegroundActive) {
      this.snapshotDirty = true;
      return;
    }
    // 首批历史不排在流式合并窗口后面。仍在下一轮事件循环消费最新快照，
    // 避免在 Hub.notify 内重入，切会话、退后台时沿用同一取消路径。
    const firstHistory: boolean = this.detailOpen && this.snap.historyLoading === true &&
      this.snap.selectedSessionId === snapshot.selectedSessionId && snapshot.historyLoading === false;
    this.pendingSnapshot = snapshot;
    if (this.snapshotFlushTimer >= 0) {
      if (!firstHistory || this.historyFlushQueued) {
        return;
      }
      clearTimeout(this.snapshotFlushTimer);
    }
    this.historyFlushQueued = firstHistory;
    this.snapshotFlushTimer = setTimeout((): void => {
      this.snapshotFlushTimer = -1;
      this.historyFlushQueued = false;
      const next: HubSnapshot | undefined = this.pendingSnapshot;
      this.pendingSnapshot = undefined;
      if (next === undefined) {
        return;
      }
      if (!this.active || !this.appForegroundActive) {
        this.snapshotDirty = true;
        return;
      }
      this.applySnapshot(next);
    }, firstHistory ? 0 : 80);
  };
  private historyFlushQueued: boolean = false;
  private pendingSnapshot: HubSnapshot | undefined = undefined;
  private snapshotFlushTimer: number = -1;
  private bottomFlipTimer: number = -1;
  private bottomFlipToken: number = 0;
  private modelFlowFlipTimer: number = -1;
  private modelFlowFlipToken: number = 0;
  /** 隐藏/后台期间跳过的快照更新标记：重新激活时一次性补齐。 */
  private snapshotDirty: boolean = false;
  /** 对话条目/待处理项派生缓存：每次快照刷新只计算一次。 */
  private cachedEntries: ConversationEntry[] = [];
  /** 实例内单调递增。切换会话时不重置，避免不同会话中同 ID 的节点复用旧内容。 */
  private conversationRevision: number = 0;
  private rowStyle: string = '';
  private entriesReady: boolean = false;
  private cachedPending: PendingItem[] = [];
  private pendingReady: boolean = false;
  private detailScrollFrame: ConversationFrame | undefined = undefined;
  /** 派生列表（运行中会话/插件/设置分组等）每次快照只计算一次。 */
  private snapshotVersion: number = 0;
  private groupsVersion: number = 0;
  private derivedReady: boolean = false;
  private derivedRunningSessions: SessionListItem[] = [];
  private derivedMainRunning: SessionListItem[] = [];
  private derivedSubagentRoster: SubagentRosterRow[] = [];
  private derivedSubagentRunningCount: number = 0;
  private derivedSubagentHistoryCount: number = 0;
  private derivedSubagentTrajectory: TrajectoryItem[] = [];
  private derivedVisiblePlugins: PluginItem[] = [];
  private derivedGeneralGroups: SettingGroup[] = [];
  private modelGroupsReady: boolean = false;
  private cachedModelProviderGroups: ModelProviderGroup[] = [];
  @State private activeSessionCountValue: number = 0;
  @State private archivedSessionCountValue: number = 0;
  private openedGroupCacheKey: string = '';
  private openedGroupCache: SessionListItem[] = [];
  private fileTreeCache: FileTreeRow[] = [];
  private fileTreeVersion: number = -1;
  private lastGroupsSessions: SessionListItem[] | undefined = undefined;
  private lastGroupsArchived: string[] | undefined = undefined;
  private lastGroupsPinned: string[] | undefined = undefined;
  private lastGroupsWorkspace: WorkspaceRow[] | undefined = undefined;
  private lastGroupsQuery: string = '';
  private lastGroupsOverride: string = '';
  private lastGroupsArchivedKey: string = '';
  private lastGroupsPinnedKey: string = '';
  private lastGroupsLocalKey: string = '';
  private archiveSnackBar: HdsSnackBar | undefined = undefined;
  private connectedKey: string = '';
  private cachedLocalWorkspace: string = '';
  private cachedLocalWorkspaceRead: boolean = false;
  private hostsInflight: boolean = false;
  private switching: boolean = false;
  private connectGeneration: number = 0;
  private lastSelectedSession: string = '';
  private hdsStack: NavPathStack = new NavPathStack();
  private hdsTabs: HdsTabsController = new HdsTabsController();
  /** 被动监听页签栏长按拖选，只负责触觉反馈；切换与动画全部交给 HdsTabs 原生逻辑。 */
  private tabScrubActive: boolean = false;
  private tabScrubIndex: number = -1;
  private tabPressTimer: number = -1;
  private tabPressIndex: number = -1;
  private tabPressStartX: number = 0;
  private tabPressStartY: number = 0;
  private tabBarMonitorWidth: number = 0;
  /** 最近一次页签栏触摸时间：用于把点按/页签栏滑动引起的变化与内容区横滑区分开。 */
  private lastTabBarTouchAt: number = 0;
  /** 代码主动调用 changeIndex 切换页签时置位，避免把程序切换当成滑动而震动。 */
  private tabSwitchProgrammatic: boolean = false;
  private homeScroller: Scroller = new Scroller();
  private sessionsScroller: ListScroller = new ListScroller();
  private tasksScroller: Scroller = new Scroller();
  private meScroller: Scroller = new Scroller();
  private detailScroller: Scroller = new Scroller();
  private detailScrollKey: string = '';
  // 保存 Hub 发布的原始数组引用，避免把 ArkUI 的 @State 代理和原始值相比。
  private previousSnapshot: HubSnapshot | undefined = undefined;
  private readAloud: ReadAloud = ReadAloud.sharedInstance();
  private readTimer: number = -1;
  private taskPollTimer: number = -1;
  /** 任务页空闲轮询降频计数：每 3 个周期（约 6 秒）刷新一次，运行中仍每 2 秒刷新。 */
  private taskPollIdleTick: number = 0;
  @State private featureSheetVisible: boolean = false;
  /** 刚弹出的一小段时间内锁住浮层内容，避免连续点击的第二下落到正在滑入的页面控件上 */
  @State private sheetInputLocked: boolean = false;
  private sheetInputTimer: number = -1;
  /** 仅在短视口分界变化时更新布局，键盘状态由 WebApp 提供。 */
  @State private shortHomeViewport: boolean = false;
  /** 首页输入卡顶部位置（vp）：绝对定位，显式动画过渡，避免随窗口 RESIZE 的原生布局动画抖动。 */
  @State private homeComposerY: number = -1;
  /** 首页纵向滚动偏移：让输入卡材质承载层跟着内容一起滚动。 */
  @State private homeScrollY: number = 0;
  /** 对话底部输入浮层实测高度：列表据此预留底部滚动余量，滚动内容可从输入卡下方穿过。 */
  @State private detailComposerHeight: number = 0;
  /** 耳机语音状态 JSON（由 platform/HeadsetVoiceController 写入 AppStorage） */
  @StorageProp('dshHeadsetVoiceStatus') private headsetVoiceStatus: string = '';
  /** 关于 DSHM 独立浮层（与 Web 壳同一份 AboutPanel，从设置页最后一项进入）。 */
  @State private aboutOpen: boolean = false;
  private sheetMaterialBuilt: boolean = false;
  private sheetMaterialDark: boolean = false;
  private sheetMaterial: uiMaterial.ImmersiveMaterial | undefined = undefined;
  /** 半模态是否处于收起动画中；此期间的新打开请求挂起，等收起结束再呈现。 */
  @State private sheetDismissing: boolean = false;
  private pendingSheet: string = '';

  aboutToAppear(): void {
    this.tabsThemeDark = this.nativeDark;
    setNativeDark(this.nativeDark);
    this.syncThemeModeLabel();
    this.materialSupported = immersiveMaterialSupported();
    BackgroundTransfer.init();
    this.backgroundTransferEnabled = BackgroundTransfer.enabled();
    this.rootKeyboardOpen = !this.detailOpen && this.keyboardOpen;
    this.bindComposerHost();
    this.hub.subscribe(this.listener);
    this.applySnapshot(this.hub.snapshot());
    this.startTaskPoll();
    this.prefsReady = this.prefs.attach(getContext(this) as common.UIAbilityContext).then(async () => {
      await this.restoreMobileDefaultsCache();
    }).catch((_err: Object) => {});
    if (this.launchUrl.length > 0) {
      this.onLaunchUrlChanged();
    }
    if (this.active) {
      this.startOrRefresh(false);
      this.consumeNativeLaunchAction();
    }
  }

  private onNativeLaunchActionChanged(): void {
    this.consumeNativeLaunchAction();
  }

  /** 消费快捷方式动作：new-session / open-last-session / open-task-status（phone 原生界面）。 */
  private consumeNativeLaunchAction(): void {
    if (!this.active) {
      return;
    }
    const id: string = this.nativeLaunchAction;
    if (id.length === 0) {
      return;
    }
    this.pendingNativeLaunch = undefined;
    AppStorage.setOrCreate<string>('dshNativeLaunchAction', '');
    if (id === 'new-session') {
      this.tab = TAB_HOME;
      this.detailOpen = false;
      this.notice = '';
      return;
    }
    if (id === 'open-task-status') {
      this.showNativeTaskStatus();
      return;
    }
    if (id !== 'open-session' && id !== 'open-last-session' && id !== 'stop-task') {
      return;
    }
    const sid: string = id === 'open-last-session'
      ? (AppStorage.get<string>('dshActiveSessionId') ?? '')
      : (AppStorage.get<string>('dshNativeLaunchSessionId') ?? '');
    AppStorage.setOrCreate<string>('dshNativeLaunchSessionId', '');
    // 通知和桌面卡片来自本机 task-state / card-state，不可把它们的会话 ID 投向远端。
    if (id !== 'open-last-session' && this.activeHostId.length > 0) {
      this.notice = localized(getContext(this), $r('app.string.mobile_launch_local_required'));
      return;
    }
    this.pendingNativeLaunch = {
      action: id, sessionId: sid, hostId: this.activeHostId, refreshing: false
    };
    this.resolveNativeLaunch();
  }

  /** 首次连接先公布 LIVE，再加载列表。等待连接完成，缺项最多主动补拉一次。 */
  private resolveNativeLaunch(afterRefresh: boolean = false): void {
    const launch: MobileSessionLaunch | undefined = this.pendingNativeLaunch;
    if (launch === undefined || !this.active || !this.appForegroundActive) {
      return;
    }
    if (launch.hostId !== this.activeHostId) {
      this.pendingNativeLaunch = undefined;
      return;
    }
    if (this.connectBusy || this.launchUrl.length === 0 ||
      this.connectedKey !== `${this.launchUrl}|${this.activeHostId}`) {
      return;
    }
    // this.snap 可能还在等待合并刷新，必须以当前连接的最新快照为准。
    const latest: HubSnapshot = this.hub.snapshot();
    if (!latest.connected) {
      return;
    }
    const id: string = launch.action;
    if (id === 'stop-task') {
      this.pendingNativeLaunch = undefined;
      const sid: string = launch.sessionId.length > 0 ? launch.sessionId : latest.selectedSessionId;
      if (sid.length === 0) {
        this.notice = '当前没有可停止的任务';
        return;
      }
      this.hub.cancelTurn(sid).then((ok: boolean): void => {
        if (!ok) {
          const fresh: HubSnapshot = this.hub.snapshot();
          this.notice = fresh.lastError.length > 0 ? fresh.lastError : '停止任务失败';
        }
      }).catch((_err: Object): void => {
        this.notice = '停止任务失败';
      });
      return;
    }
    let target: SessionListItem | undefined = undefined;
    for (let i = 0; i < latest.sessions.length; i++) {
      const row: SessionListItem = latest.sessions[i];
      if (id === 'open-last-session' && row.origin === 'subagent') {
        continue;
      }
      if (launch.sessionId.length > 0 && row.id === launch.sessionId) {
        target = row;
        break;
      }
      if (id === 'open-last-session' && (target === undefined || row.updatedAt > target.updatedAt)) {
        target = row;
      }
    }
    if (target !== undefined) {
      this.pendingNativeLaunch = undefined;
      this.openSession(target);
      return;
    }
    if (afterRefresh) {
      this.pendingNativeLaunch = undefined;
      this.notice = id === 'open-session' ? '找不到对应会话' : '暂无最近会话';
      return;
    }
    if (launch.refreshing) {
      return;
    }
    launch.refreshing = true;
    this.hub.refreshSessions().then((): void => {
      if (this.pendingNativeLaunch === launch) {
        launch.refreshing = false;
        this.resolveNativeLaunch(true);
      }
    }).catch((_err: Object): void => {
      if (this.pendingNativeLaunch === launch) {
        this.pendingNativeLaunch = undefined;
        this.notice = this.hub.snapshot().lastError;
      }
    });
  }

  /** 读 task-state.json 并用系统 Toast + 页内提示告知任务状态。 */
  private showNativeTaskStatus(): void {
    let message: string = '当前无进行中任务';
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const path: string = ctx.filesDir + '/dsh/home/task-state.json';
      if (fs.accessSync(path)) {
        const rec = JSON.parse(fs.readTextSync(path)) as Record<string, Object>;
        if (rec.active === true) {
          const title: string = String(rec.title ?? '').length > 0 ? String(rec.title) : 'DSHM 任务';
          const turn: number = Number(rec.turn);
          message = '任务执行中：' + title + (Number.isFinite(turn) && turn > 0 ? '（第 ' + turn + ' 轮）' : '');
        } else if (rec.anyActive === true) {
          message = localized(ctx, $r('app.string.mobile_task_other_active'));
        } else if (String(rec.state ?? '') === 'error') {
          message = '最近任务失败';
        } else if (String(rec.state ?? '') === 'done') {
          message = '最近任务已完成';
        }
      }
    } catch (e) { /* 读不到按无任务 */ }
    this.notice = message;
    try {
      this.getUIContext().getPromptAction().showToast({ message: message, duration: 2500 });
    } catch (e) { /* ignore */ }
  }

  aboutToDisappear(): void {
    this.cancelSessionPressPrefetch();
    this.cancelComposerFocusRestore();
    this.pendingNativeLaunch = undefined;
    this.hub.unsubscribe(this.listener);
    this.cancelSessionSearchTimers();
    if (this.snapshotFlushTimer >= 0) {
      clearTimeout(this.snapshotFlushTimer);
      this.snapshotFlushTimer = -1;
    }
    this.historyFlushQueued = false;
    this.pendingSnapshot = undefined;
    this.detailScrollFrame = undefined;
    if (this.taskPollTimer >= 0) {
      clearInterval(this.taskPollTimer);
      this.taskPollTimer = -1;
    }
    this.stopAccountPoll();
    this.stopOssPairPoll();
    if (this.floatingPollTimer >= 0) {
      clearInterval(this.floatingPollTimer);
      this.floatingPollTimer = -1;
    }
    this.cancelDictation();
    this.stopReadAloud();
    this.stopEffortStarTimer();
    try {
      this.readAloud.release();
    } catch (e) { /* 已释放 */ }
  }

  /** 任务页轮询：事件流可能漏掉状态变化，这里确保运行中会话/子智能体实时刷新。 */
  private startTaskPoll(): void {
    if (this.taskPollTimer >= 0) {
      return;
    }
    this.taskPollTimer = setInterval((): void => {
      if (!this.active || !this.appForegroundActive) {
        return;
      }
      if (this.tab !== TAB_TASKS || this.detailOpen) {
        this.taskPollIdleTick = 0;
        return;
      }
      const busy: boolean = this.snap.running || this.snap.pending.length > 0
        || this.runningSessions().length > 0 || this.activeSubagentCount() > 0;
      this.taskPollIdleTick++;
      // 空闲时每 4 拍（约 12 秒）才兜底拉一次；有任务运行或子智能体活跃时保持 3 秒节奏。
      if (!busy && this.taskPollIdleTick % 4 !== 0) {
        return;
      }
      this.hub.refreshSessions().catch((_err: Object): void => {});
    }, 3000);
  }

  private onShellBackTick(): void {
    if (!this.active) {
      return;
    }
    if (this.dictation !== undefined || this.dictationActive() || this.dictationPermissionBusy
      || this.dictationPermissionHome) {
      this.cancelDictation();
      return;
    }
    if (this.sheet.length > 0 || this.featureSheetVisible || this.hostPickerOpen) {
      this.hostPickerOpen = false;
      this.closeSheet();
      return;
    }
    if (this.detailOpen) {
      this.closeDetail();
      return;
    }
    try {
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      ctx.moveAbilityToBackground().then((): void => {}).catch((_err: Object): void => {});
    } catch (e) { /* 最小化失败则保持前台 */ }
  }

  private closeDetail(): void {
    this.cancelComposerFocusRestore();
    this.conversationComposerFocused = false;
    this.cancelDictation();
    this.stopReadAloud();
    this.detailOpen = false;
    this.notice = '';
    if (typeof this.rebuildGroups === 'function') {
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    }
  }

  private onNativeDarkChanged(): void {
    setNativeDark(this.nativeDark);
    this.onNeedLightChrome();
    this.tabsThemeDark = this.nativeDark;
  }

  /** 回到前台补拉当前会话历史与运行态：后台期间模型/工具结果可能已结束但事件流未送达。 */
  private onAppForeground(): void {
    if (!this.active || this.launchUrl.length === 0) {
      return;
    }
    if (this.tab === TAB_ME) {
      this.refreshAccountHeader();
    }
    // 恢复后由 applySnapshot 根据实际可见内容和用户的贴底状态决定是否跟随。
    this.hub.resumeAfterForeground().catch((_err: Object) => {});
  }

  private syncThemeModeLabel(): void {
    if (this.themeModeSetting === 'light') {
      this.themeModeLabel = '浅色';
    } else if (this.themeModeSetting === 'dark') {
      this.themeModeLabel = '深色';
    } else {
      this.themeModeLabel = '跟随系统';
    }
  }

  private onThemeModeChanged(): void {
    this.syncThemeModeLabel();
  }

  /** 系统强调蓝：浅色 #0A59F7，深色使用更亮一档以避免过深；带透明度供沉浸材质着色。 */
  private systemAccentTint(): string {
    return this.nativeDark ? '#B8317AF7' : '#B80A59F7';
  }

  private systemAccentSolid(): string {
    return this.nativeDark ? '#317AF7' : '#0A59F7';
  }

  /** 底部 HdsTabs 图标颜色：直接随 nativeDark 重算，避免切换深浅后系统资源色被缓存成旧模式。 */
  /** 危险操作按钮材质着色：与系统强调蓝同档透明度，保持同一套沉浸光感。 */
  private systemDangerTint(): string {
    return this.nativeDark ? '#B8D94A40' : '#B8D93025';
  }

  /** 次级按钮（取消）材质着色：中性半透明玻璃底。 */
  private systemNeutralTint(): string {
    return this.nativeDark ? '#40FFFFFF' : '#99FFFFFF';
  }

  /** 设置原生界面主题：跟随系统 / 浅色 / 深色；同时写入 Host 的 ui-theme.preference，让 WebUI 跟随。 */
  private setNativeTheme(mode: string): void {
    this.themeWriteRetries = 0;
    this.applyNativeThemeLocally(mode, true);
    this.themeSyncPending = true;
    this.pushThemePreferenceToHost();
  }

  private applyNativeThemeLocally(mode: string, persistLocal: boolean): void {
    const next: ThemeMode = themeModeOf(mode);
    const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
    if (persistLocal) {
      this.prefs.saveThemeMode(next).catch((_err: Object) => {});
    }
    applyThemeMode(ctx, next);
    AppStorage.setOrCreate<string>(KEY_THEME_MODE, next as string);
    let dark: boolean = next === ThemeMode.DARK;
    if (next === ThemeMode.SYSTEM) {
      try {
        dark = ctx.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
      } catch (e) {
        dark = false;
      }
    }
    AppStorage.setOrCreate<boolean>(KEY_NATIVE_DARK, dark);
    setTimeout(() => {
      try {
        const saved: string = AppStorage.get<string>(KEY_THEME_MODE) ?? (ThemeMode.SYSTEM as string);
        if (saved === (next as string) && next === ThemeMode.SYSTEM) {
          const d: boolean = ctx.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
          AppStorage.setOrCreate<boolean>(KEY_NATIVE_DARK, d);
        }
      } catch (e) {
        // 忽略配置读取失败
      }
      this.onNeedLightChrome();
    }, 160);
  }

  /** Host 设置到达/更新时核对主题：WebUI 改了 Host 的 ui-theme.preference，ArkUI 跟随。 */
  private reconcileThemeFromHostSnapshot(snapshot: HubSnapshot): void {
    const hostMode: string = themePreferenceInSnapshot(snapshot);
    if (hostMode !== 'light' && hostMode !== 'dark' && hostMode !== 'system') {
      return;
    }
    const localMode: string = AppStorage.get<string>(KEY_THEME_MODE) ?? (ThemeMode.SYSTEM as string);
    if (this.themeSyncPending) {
      // 本地切换后 Host 设置可能还在路上：只有 Host 追平到当前本地模式才解除保护，
      // 期间旧快照一律不能把本地主题回滚。
      if (hostMode === localMode) {
        this.themeSyncPending = false;
        return;
      }
      this.pushThemePreferenceToHost();
      return;
    }
    if (this.themeWriteBusy) {
      return;
    }
    if (hostMode !== localMode) {
      this.applyNativeThemeLocally(hostMode, true);
    }
  }

  /** 把本地主题模式写到 Host（ui-theme.preference）；设置尚未加载或离线时保留待同步标记。 */
  private pushThemePreferenceToHost(): void {
    if (this.themeWriteBusy || !this.themeSyncPending) {
      return;
    }
    const item: SettingItem | undefined = this.findSettingItem('ui-theme.preference');
    if (item === undefined) {
      return;
    }
    const desired: string = AppStorage.get<string>(KEY_THEME_MODE) ?? this.themeModeSetting;
    if (item.textValue === desired) {
      this.themeSyncPending = false;
      return;
    }
    this.themeWriteBusy = true;
    this.hub.writeSetting('ui-theme.preference', desired as Object).then((result): void => {
      this.finishThemeWrite(desired, result.outcome === SettingsWriteOutcome.OK,
        result.outcome === SettingsWriteOutcome.OK ? '' : result.message);
    }).catch((e: Error): void => {
      this.finishThemeWrite(desired, false, e.message);
    });
  }

  /** 写入收尾：写入期间用户又切了主题时继续同步最新值，而不是清掉 pending 让旧快照回滚。 */
  private finishThemeWrite(written: string, ok: boolean, message: string): void {
    this.themeWriteBusy = false;
    const localMode: string = AppStorage.get<string>(KEY_THEME_MODE) ?? this.themeModeSetting;
    if (ok) {
      if (localMode !== written) {
        this.themeWriteRetries = 0;
        this.themeSyncPending = true;
        this.pushThemePreferenceToHost();
        return;
      }
      const hostMode: string = themePreferenceInSnapshot(this.hub.snapshot());
      if (hostMode === localMode) {
        this.themeSyncPending = false;
        return;
      }
      if (this.themeWriteRetries < 2) {
        this.themeWriteRetries += 1;
        this.themeSyncPending = true;
        this.pushThemePreferenceToHost();
        return;
      }
      this.themeSyncPending = false;
      return;
    }
    if (localMode !== written) {
      this.themeWriteRetries = 0;
      this.themeSyncPending = true;
      this.pushThemePreferenceToHost();
      return;
    }
    this.themeSyncPending = false;
    this.notice = `主题同步到 Host 失败：${message}`;
  }

  private findSettingItem(key: string): SettingItem | undefined {
    const groups: SettingGroup[] = this.snap.settings;
    for (let i: number = 0; i < groups.length; i++) {
      const items: SettingItem[] = groups[i].items;
      for (let j: number = 0; j < items.length; j++) {
        if (items[j].key === key) {
          return items[j];
        }
      }
    }
    return undefined;
  }

  private settingTextValue(key: string): string {
    const item: SettingItem | undefined = this.findSettingItem(key);
    return item === undefined ? '' : item.textValue;
  }

  /** 从 Host 通用设置派生原生会话字号；设置在缺省或非法时回落到原生默认字号。 */
  private syncChatTypography(): void {
    const body: number = conversationBodyFontSize(this.settingTextValue('ui-theme.fontSize'));
    const code: number = conversationCodeFontSize(this.settingTextValue('ui-theme.codeFontSize'));
    if (body !== this.chatBodyFontSize) {
      this.chatBodyFontSize = body;
    }
    if (code !== this.chatCodeFontSize) {
      this.chatCodeFontSize = code;
    }
  }

  /** 繁忙时发送是否采用插话（ui-conversation.busyEnter = steer）。 */
  private busySendSteers(): boolean {
    return busyEnterSteers(this.settingTextValue('ui-conversation.busyEnter'));
  }

  private reasoningFontSize(): number {
    const size: number = this.chatBodyFontSize - 3;
    return size < 11 ? 11 : size;
  }

  private reasoningLineHeight(): number {
    return this.reasoningFontSize() + 6;
  }

  private toolTextFontSize(): number {
    const size: number = this.chatCodeFontSize - 1;
    return size < 11 ? 11 : size;
  }

  private toolTextLineHeight(): number {
    return this.toolTextFontSize() + 4;
  }

  // ───────────────────────── 功能面板：模型 / 插件 / 会话模式 / 主机 / 设备 / 鸿蒙特性 ─────────────────────────

  // ───────────────────────── DeepSeek 账号（我的页顶部卡片 + 账号管理浮层） ─────────────────────────

  /** 拉取账号状态/资料/余额；用于连接成功、进入“我的”页、登录轮询和打开账号管理时。 */
  private refreshAccountHeader(): void {
    if (this.accountLoading) {
      return;
    }
    this.accountLoading = true;
    const wasSignedIn: boolean = this.account.signedIn;
    this.hub.loadAccountOverview().then((overview: AccountOverview): void => {
      this.applyAccountOverview(overview, wasSignedIn);
    }).catch((_err: Object): void => {
      this.accountLoading = false;
      this.accountLoaded = true;
    });
  }

  private applyAccountOverview(overview: AccountOverview, wasSignedIn: boolean): void {
    if (overview.avatarUrl !== this.account.avatarUrl) {
      this.accountAvatarFailed = false;
    }
    this.account = overview;
    this.accountLoaded = true;
    this.accountLoading = false;
    if (overview.signedIn) {
      this.accountSignInFlow = false;
      this.accountAutoOpenUrl = '';
      setAccountBrowserLogin(false);
      this.closeAccountWeb();
      this.stopAccountPoll();
      if (!wasSignedIn) {
        this.accountNote = '已登录 DeepSeek';
        this.accountEntered = false;
        setTimeout((): void => {
          this.accountEntered = true;
        }, 24);
      } else {
        this.accountEntered = true;
      }
      return;
    }

    this.accountEntered = false;
    const phase: string = overview.loginPhase;
    if (phase === 'failed' || phase === 'expired') {
      this.accountSignInFlow = false;
      this.accountAutoOpenUrl = '';
      setAccountBrowserLogin(false);
      this.closeAccountWeb();
      this.stopAccountPoll();
      this.accountNote = phase === 'expired' ? '登录已超时，请重新尝试' : '登录失败，请重试';
      return;
    }
    if (this.accountLoginActive()) {
      if (this.accountSignInFlow && overview.loginAuthorizeUrl.length > 0
        && this.accountAutoOpenUrl !== overview.loginAuthorizeUrl) {
        this.accountAutoOpenUrl = overview.loginAuthorizeUrl;
        this.launchAccountSignInUrl(overview.loginAuthorizeUrl);
      }
      this.startAccountPoll();
      return;
    }
    this.stopAccountPoll();
  }

  private accountLoginActive(): boolean {
    const phase: string = this.account.loginPhase;
    return phase === 'initializing' || phase === 'waiting-browser'
      || phase === 'exchanging' || phase === 'committing';
  }

  private startAccountPoll(): void {
    if (this.accountPollTimer >= 0) {
      return;
    }
    this.accountPollTimer = setInterval((): void => {
      if (!this.active || !this.appForegroundActive) {
        return;
      }
      if (!this.accountLoginActive()) {
        this.stopAccountPoll();
        return;
      }
      this.refreshAccountHeader();
    }, 1200);
  }

  private closeAccountWeb(): void {
    this.accountWebUrl = '';
    this.accountWebLoading = false;
  }

  private stopAccountPoll(): void {
    if (this.accountPollTimer >= 0) {
      clearInterval(this.accountPollTimer);
      this.accountPollTimer = -1;
    }
  }

  private beginAccountSignIn(): void {
    if (this.accountSignInBusy) {
      return;
    }
    this.accountSignInBusy = true;
    this.accountNote = '';
    this.notice = '';
    this.accountAutoOpenUrl = '';
    setAccountBrowserLogin(false);
    this.showSheet('account');
    this.hub.startAccountSignIn().then((overview: AccountOverview): void => {
      this.accountSignInBusy = false;
      if (overview.signedIn) {
        this.applyAccountOverview(overview, false);
        return;
      }
      if (overview.loginAttemptId.length === 0) {
        this.accountSignInFlow = false;
        this.closeAccountWeb();
        this.accountNote = this.snap.phase === HubPhase.LIVE
          ? '暂时无法启动登录，请稍后重试'
          : '请先连接主机后再登录 DeepSeek';
        return;
      }
      this.account = overview;
      this.accountLoaded = true;
      this.accountEntered = false;
      this.accountSignInFlow = true;
      if (overview.loginAuthorizeUrl.length > 0) {
        this.accountAutoOpenUrl = overview.loginAuthorizeUrl;
        this.launchAccountSignInUrl(overview.loginAuthorizeUrl);
      }
      this.startAccountPoll();
    }).catch((_err: Object): void => {
      this.accountSignInBusy = false;
      this.accountSignInFlow = false;
      this.accountNote = this.snap.phase === HubPhase.LIVE
        ? '暂时无法启动登录，请稍后重试'
        : '请先连接主机后再登录 DeepSeek';
    });
  }

  private resumeAccountSignIn(): void {
    this.accountNote = '';
    this.notice = '';
    this.showSheet('account');
    if (this.account.loginAuthorizeUrl.length > 0) {
      this.launchAccountSignInUrl(this.account.loginAuthorizeUrl);
    }
    if (this.accountLoginActive()) {
      this.startAccountPoll();
    }
  }

  /** 系统浏览器等待回调期间通知 EntryAbility 保活 Host；退出等待即释放。 */
  private launchAccountSignInUrl(url: string): void {
    if (url.indexOf('https://') !== 0 && url.indexOf('http://') !== 0) {
      this.accountNote = '登录链接无效，请重新尝试';
      return;
    }
    this.accountNote = '';
    this.closeAccountWeb();
    setAccountBrowserLogin(true);
    openExternalUrl(url).then((ok: boolean): void => {
      if (!ok) {
        setAccountBrowserLogin(false);
        this.openAccountInApp(url, '系统浏览器打开失败，已切换到应用内登录');
      }
    }).catch((_err: Object): void => {
      setAccountBrowserLogin(false);
      this.openAccountInApp(url, '系统浏览器打开失败，已切换到应用内登录');
    });
  }

  /** 备用通道：在账号管理浮层内用 ArkWeb 完成授权，不依赖后台保活。 */
  private openAccountInApp(url: string, note: string): void {
    if (url.indexOf('https://') !== 0 && url.indexOf('http://') !== 0) {
      this.accountNote = '登录链接无效，请重新尝试';
      return;
    }
    setAccountBrowserLogin(false);
    this.accountNote = note;
    this.accountWebPresent = true;
    if (this.accountWebUrl.length === 0) {
      this.accountWebController = new webview.WebviewController();
      this.accountWebUrl = url;
    } else if (this.accountWebUrl !== url) {
      try {
        this.accountWebController.loadUrl(url);
      } catch (_err) {
        this.accountWebUrl = url;
      }
    }
    this.accountWebLoading = true;
  }

  /** 是否正在展示内嵌登录页（账号管理抽屉切换到 Web 登录视图）。 */
  private accountWebVisible(): boolean {
    return this.sheet === 'account' && this.accountWebUrl.length > 0;
  }

  private cancelAccountSignIn(): void {
    if (this.accountSignInBusy) {
      return;
    }
    const attemptId: string = this.account.loginAttemptId;
    this.closeAccountWeb();
    setAccountBrowserLogin(false);
    this.accountSignInFlow = false;
    this.accountAutoOpenUrl = '';
    if (attemptId.length === 0) {
      this.stopAccountPoll();
      return;
    }
    this.accountSignInBusy = true;
    this.hub.cancelAccountSignIn(attemptId).then((overview: AccountOverview): void => {
      this.accountSignInBusy = false;
      this.account = overview;
      this.accountLoading = false;
      this.accountLoaded = true;
      this.stopAccountPoll();
      if (overview.signedIn) {
        this.accountNote = '已登录 DeepSeek';
        this.accountEntered = true;
      } else {
        this.accountEntered = false;
        this.accountNote = '已取消登录';
      }
    }).catch((_err: Object): void => {
      this.accountSignInBusy = false;
      this.accountNote = '取消登录失败，请稍后重试';
    });
  }

  private accountDisplayName(): string {
    if (this.account.name.length > 0) {
      return this.account.name;
    }
    return '已登录 DeepSeek';
  }

  private accountSubtitle(): string {
    if (this.account.contact.length > 0) {
      return this.account.contact;
    }
    if (this.accountLoading && !this.account.profileLoaded) {
      return '正在读取账号信息…';
    }
    if (this.account.profileFailed) {
      return '账号资料暂不可用';
    }
    return 'DeepSeek 账号';
  }

  private rechargeBalanceText(): string {
    const text: string = walletListText(this.account.rechargeWallets);
    if (text.length > 0) {
      return text;
    }
    if (!this.account.balanceLoaded) {
      return this.accountLoading ? '读取中…' : '前往开放平台查看';
    }
    return '前往开放平台查看';
  }

  private bonusBalanceText(): string {
    const text: string = walletListText(this.account.bonusWallets);
    if (text.length > 0) {
      return text;
    }
    return this.account.balanceLoaded ? '' : (this.accountLoading ? '读取中…' : '前往开放平台查看');
  }

  private showBonusBalanceRow(): boolean {
    return this.account.bonusWallets.length > 0 || !this.account.balanceLoaded;
  }

  private openAccountSheet(): void {
    this.accountNote = '';
    this.notice = '';
    this.refreshAccountHeader();
    this.showSheet('account');
  }

  private openAccountLink(url: string): void {
    if (url.length === 0) {
      this.accountNote = '暂未获取到开放平台入口';
      return;
    }
    this.openAboutLink(url);
  }

  private confirmAccountSignOut(): void {
    if (this.accountSignOutBusy) {
      return;
    }
    this.accountSignOutBusy = true;
    this.hub.hasRunningAccountTasks().then((running: boolean): void => {
      this.accountSignOutBusy = false;
      this.showAccountSignOutDialog(running);
    }).catch((_err: Object): void => {
      this.accountSignOutBusy = false;
      this.showAccountSignOutDialog(false);
    });
  }

  private showAccountSignOutDialog(running: boolean): void {
    this.getUIContext().showAlertDialog({
      title: '退出登录？',
      message: running
        ? '当前有任务正在执行，退出登录会打断这些任务，是否继续？'
        : '退出登录不会丢失任何数据，你仍可以登录此账号。',
      autoCancel: true,
      systemMaterial: dialogMaterial(),
      primaryButton: {
        value: '取消',
        action: (): void => {
        }
      },
      secondaryButton: {
        value: '退出登录',
        action: (): void => {
          this.performAccountSignOut();
        }
      }
    });
  }

  private performAccountSignOut(): void {
    if (this.accountSignOutBusy) {
      return;
    }
    this.accountSignOutBusy = true;
    this.accountNote = '';
    this.hub.signOutAccount().then((ok: boolean): void => {
      this.accountSignOutBusy = false;
      if (!ok) {
        this.accountNote = '退出登录失败，请稍后重试';
        return;
      }
      this.account = emptyAccountOverview();
      this.accountAvatarFailed = false;
      this.accountEntered = false;
      this.accountSignInFlow = false;
      this.accountAutoOpenUrl = '';
      setAccountBrowserLogin(false);
      this.stopAccountPoll();
      this.accountNote = '已退出 DeepSeek 账号';
    }).catch((_err: Object): void => {
      this.accountSignOutBusy = false;
      this.accountNote = '退出登录失败，请稍后重试';
    });
  }

  private openModelsSheet(): void {
    this.settingsNote = '';
    this.notice = '';
    this.modelsPage = '';
    this.hub.refreshSettings().catch((_err: Object) => {});
    this.hub.loadStaticFacts().catch((_err: Object) => {});
    this.showSheet('modelsettings');
  }

  /** 从设置页（我的）直接打开一个设置子页；不再经过抽屉里的设置中心首页。 */
  private openSettingsSubpage(tab: string): void {
    this.settingsNote = '';
    this.notice = '';
    if (tab === 'presets' || tab === 'credentials' || tab === 'general' || tab === 'permissions') {
      this.hub.refreshSettings().catch((_err: Object) => {});
    }
    if (tab === 'skills') {
      this.hub.loadStaticFacts().catch((_err: Object) => {});
    }
    this.settingsTab = tab;
    this.generalPage = '';
    this.generalItemKey = '';
    this.generalItemDraft = '';
    this.generalItemSwitch = false;
    this.diagnosticsPage = '';
    this.showSheet('settings');
  }

  private openPluginsSheet(): void {
    this.notice = '';
    this.hub.loadStaticFacts().catch((_err: Object) => {});
    this.showSheet('plugins');
  }

  /** 打开模型设置的二级页（models=可用模型，add=添加模型方式选择，providers=第三方模型提供商，credentials=自定义模型 API）。 */
  private openModelsPage(page: string): void {
    if (page === 'credentials') {
      this.credentialEditing = '';
      this.credentialDraft = '';
      this.credentialNote = '';
      this.hub.refreshSettings().catch((_err: Object) => {});
    }
    this.modelsPage = page;
  }

  /** 模型设置各层的固定顺序，用于决定横向滑入/滑出方向。 */
  private modelsPageIndex(): number {
    if (this.sheet === 'addmodel') {
      return 5;
    }
    if (this.modelsPage === 'models') {
      return 1;
    }
    if (this.modelsPage === 'add') {
      return 2;
    }
    if (this.modelsPage === 'providers') {
      return 3;
    }
    if (this.modelsPage === 'credentials') {
      return 4;
    }
    return 0;
  }

  private modelsLayerOffset(index: number): string {
    const current: number = this.modelsPageIndex();
    if (current === index) {
      return '0%';
    }
    return index > current ? '28%' : '-28%';
  }

  private modelsHomeActive(): boolean {
    return this.sheet === 'modelsettings' && this.modelsPage.length === 0;
  }

  private modelsSubActive(page: string): boolean {
    return this.sheet === 'modelsettings' && this.modelsPage === page;
  }

  /** 直接打开某个 General 分组对应的独立浮窗（每个分组一个浮窗，不再经过通用设置首页）。 */
  private openGeneralGroupSheet(groupTitle: string): void {
    this.settingsNote = '';
    this.notice = '';
    this.generalItemKey = '';
    this.generalItemDraft = '';
    this.generalItemSwitch = false;
    this.hub.refreshSettings().catch((_err: Object) => {});
    this.settingsTab = 'general';
    this.generalPage = groupTitle;
    this.diagnosticsPage = '';
    this.showSheet('settings');
  }

  /** 打开单个通用设置项子页，并带入当前值作为草稿。 */
  private openGeneralItemSheet(item: SettingItem): void {
    this.settingsNote = '';
    this.generalItemKey = item.key;
    this.generalItemDraft = item.textValue;
    this.generalItemSwitch = item.boolValue;
  }

  /** 从单个设置项子页返回到所属分组列表。 */
  private backGeneralItem(): void {
    this.settingsNote = '';
    this.generalItemKey = '';
    this.generalItemDraft = '';
    this.generalItemSwitch = false;
  }

  private generalItemHomeActive(): boolean {
    return this.generalItemKey.length === 0;
  }

  private generalItemSubActive(): boolean {
    return this.generalItemKey.length > 0;
  }

  private openDiagnosticsPage(page: string): void {
    this.diagnosticsPage = page;
  }

  private diagnosticsHomeActive(): boolean {
    return this.sheet === 'settings' && this.settingsTab === 'diagnostics' && this.diagnosticsPage.length === 0;
  }

  private diagnosticsSubActive(page: string): boolean {
    return this.sheet === 'settings' && this.settingsTab === 'diagnostics' && this.diagnosticsPage === page;
  }

  private defaultModelSummary(): string {
    const name: string = this.defaultModelName();
    const effort: string = this.defaultModelEffortLabel();
    return effort.length > 0 ? `${name} · ${effort}` : name;
  }

  private openAddModelSheet(): void {
    this.addModelRoute = '';
    this.addModelName = '';
    this.addModelBaseUrl = '';
    this.addModelApi = this.snap.piAiProtocols.length > 0 ? this.snap.piAiProtocols[0] : '';
    this.addModelId = '';
    this.addModelDisplay = '';
    this.addModelKey = '';
    this.addModelNote = '';
    this.addModelBusy = false;
    this.hub.refreshSettings().catch((_err: Object) => {});
    this.showSheet('addmodel');
  }

  private async submitAddModel(): Promise<void> {
    if (this.addModelBusy) {
      return;
    }
    const route: string = this.addModelRoute.trim();
    const taken: string[] = [];
    for (let i = 0; i < this.snap.piAiProviders.length; i++) {
      taken.push(this.snap.piAiProviders[i].route);
    }
    let check = checkRoute(route, taken);
    if (!check.ok) {
      this.addModelNote = check.message;
      return;
    }
    check = checkBaseURL(this.addModelBaseUrl);
    if (!check.ok) {
      this.addModelNote = check.message;
      return;
    }
    check = checkProtocol(this.addModelApi, this.snap.piAiProtocols);
    if (!check.ok) {
      this.addModelNote = check.message;
      return;
    }
    const modelId: string = this.addModelId.trim();
    const models: PiAiModelRow[] = [{
      id: modelId,
      name: this.addModelDisplay.trim(),
      contextWindow: 0,
      maxTokens: 0
    }];
    check = checkModels(models);
    if (!check.ok) {
      this.addModelNote = check.message;
      return;
    }
    check = checkApiKeyDraft(this.addModelKey);
    if (!check.ok) {
      this.addModelNote = check.message;
      return;
    }
    const storesKey: boolean = this.addModelKey.trim().length > 0;
    const keyRef: string = deriveKeyRef(route);
    const view: PiAiProviderView = {
      route: route,
      displayName: this.addModelName.trim(),
      baseURL: this.addModelBaseUrl.trim(),
      api: this.addModelApi,
      apiKeyEnv: storesKey ? keyRef : '',
      models: models
    };
    const profile: Record<string, Object> = buildRouteProfile(view, storesKey, keyRef);
    this.addModelBusy = true;
    this.addModelNote = '正在保存模型提供方…';
    try {
      const res = await this.hub.writeSettingPath(PIAI_SETTINGS_NS, piAiRoutePath(route), profile as Object);
      if (res.outcome !== SettingsWriteOutcome.OK) {
        this.addModelNote = res.message;
        return;
      }
      if (storesKey) {
        const stored: CredentialWriteResult = await this.hub.setCredential(keyRef, this.addModelKey.trim());
        if (!stored.ok) {
          this.addModelNote = `提供方已保存，但密钥未写入：${stored.message}`;
          return;
        }
      }
      this.settingsNote = `已添加模型提供方「${route}」${storesKey ? '，密钥已写入' : ''}。`;
      this.notice = this.settingsNote;
      this.hub.refreshSettings().catch((_err: Object) => {});
      this.hub.loadStaticFacts().catch((_err: Object) => {});
      this.openModelsSheet();
      this.settingsNote = this.notice;
    } catch (e) {
      this.addModelNote = `保存失败：${(e as Error).message}`;
    } finally {
      this.addModelBusy = false;
    }
  }

  private clearPairingExit(): void {
    if (this.pairingExitTimer >= 0) {
      clearTimeout(this.pairingExitTimer);
      this.pairingExitTimer = -1;
    }
    this.pairingViewPage = '';
  }

  private openPairingSheet(): void {
    this.pairingUri = '';
    this.pairingToken = '';
    this.pairingNote = '';
    this.ossCode = '';
    this.pairingBusy = false;
    this.scanning = false;
    this.pairingPage = '';
    this.clearPairingExit();
    this.stopOssPairPoll();
    this.showSheet('pairing');
    this.hostClient.hostPairState().then((res): void => {
      if (res.ok && res.body !== undefined) {
        this.applyHostPairSnapshot(res.body);
      }
    }).catch((_err: Object) => {});
  }

  private openPairingPage(page: string): void {
    this.clearPairingExit();
    this.pairingPage = page;
    this.pairingViewPage = page;
    this.pairingNote = '';
  }

  private backPairingPage(): void {
    if (this.pairingBusy || this.scanning) {
      return;
    }
    const leaving: string = this.pairingPage;
    this.pairingPage = '';
    this.pairingNote = '';
    if (leaving.length === 0) {
      this.clearPairingExit();
      return;
    }
    // 详情层还要播放 380ms 滑出动画，期间保持其内容与底部按钮不变，动画结束后再清展示态
    this.pairingViewPage = leaving;
    if (this.pairingExitTimer >= 0) {
      clearTimeout(this.pairingExitTimer);
    }
    this.pairingExitTimer = setTimeout((): void => {
      this.pairingExitTimer = -1;
      this.pairingViewPage = '';
    }, 420);
  }

  private async scanPairing(): Promise<void> {
    if (this.scanning || this.pairingBusy) {
      return;
    }
    this.scanning = true;
    this.pairingNote = '正在打开扫码…';
    try {
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      const result = await scanBarcode.startScanForResult(ctx, { scanTypes: [scanCore.ScanType.QR_CODE] });
      const text: string = result !== undefined && result !== null && typeof result.originalValue === 'string'
        ? result.originalValue : '';
      this.scanning = false;
      if (text.length === 0) {
        this.pairingNote = '已取消扫码';
        if (this.sheet !== 'pairing') {
          this.showSheet('pairing');
        }
        return;
      }
      await this.handlePairingText(text);
    } catch (e) {
      this.scanning = false;
      this.pairingNote = '扫码失败或已取消';
    }
    if (this.sheet !== 'pairing') {
      this.showSheet('pairing');
    }
  }

  private async handlePairingText(text: string): Promise<void> {
    const value: string = text.trim();
    if (value.length === 0) {
      this.pairingNote = '请扫码或粘贴配对链接';
      return;
    }
    this.pairingBusy = true;
    this.ossCode = '';
    this.pairingNote = '正在配对…';
    try {
      if (value.startsWith('dshkit:')) {
        const res = await this.hostClient.connectRemote(value, this.pairingToken.trim());
        if (res.ok) {
          this.pairingNote = '配对成功，远程主机已加入主机列表。';
          this.pairingUri = '';
          this.pairingToken = '';
          await this.loadHosts();
        } else {
          this.pairingNote = `连接失败：${res.error}`;
        }
        return;
      }
      if (/^https?:\/\//i.test(value)) {
        const res = await this.hostClient.ossPairStart(value);
        if (res.ok && res.body !== undefined) {
          const code: string = getString(res.body, 'verificationCode') ?? '';
          this.ossCode = code;
          this.pairingUri = '';
          this.pairingNote = code.length > 0
            ? `已读取配对码，请把 8 位验证码 ${code} 告诉对方，并在对方设备上确认绑定。`
            : '配对请求已发送，等待对方确认…';
          this.startOssPairPoll();
        } else {
          this.pairingNote = `配对失败：${res.error}`;
        }
        return;
      }
      this.pairingNote = '无法识别的内容：请扫描 DSHM 或 Remote 配对二维码';
    } catch (e) {
      this.pairingNote = `配对失败：${(e as Error).message}`;
    } finally {
      this.pairingBusy = false;
    }
  }

  private stopOssPairPoll(): void {
    if (this.pairPollTimer !== -1) {
      clearInterval(this.pairPollTimer);
      this.pairPollTimer = -1;
    }
  }

  private startOssPairPoll(): void {
    this.stopOssPairPoll();
    this.pairPollTimer = setInterval((): void => {
      this.hostClient.ossPairStatus().then((res): void => {
        if (!res.ok || res.body === undefined) {
          return;
        }
        const state: string = getString(res.body, 'state') ?? '';
        if (state === 'completed') {
          this.stopOssPairPoll();
          this.ossCode = '';
          this.pairingNote = '配对完成，远程主机已加入主机列表。';
          this.loadHosts().catch((_err: Object) => {});
        } else if (state === 'failed' || state === 'expired' || state === 'cancelled') {
          this.stopOssPairPoll();
          const reason: string = getString(res.body, 'failureReason') ?? '';
          this.pairingNote = `配对结束：${state}${reason.length > 0 ? '（' + reason + '）' : ''}`;
        }
      }).catch((_err: Object) => {});
    }, 2200);
  }

  private applyHostPairSnapshot(body: Record<string, Object>): void {
    this.hostPairRunning = getBoolean(body, 'running') === true;
    this.hostPairUri = getString(body, 'uri') ?? '';
    this.hostPairCode = getString(body, 'manualCode') ?? '';
    this.hostPairExpires = getNumber(body, 'expiresAt') ?? 0;
    if (!this.hostPairRunning) {
      this.hostPairUri = '';
      this.hostPairCode = '';
      this.hostPairExpires = 0;
    }
  }

  private async generateHostPairing(): Promise<void> {
    if (this.pairingBusy) {
      return;
    }
    this.pairingBusy = true;
    this.pairingNote = '正在生成配对码…';
    try {
      const res = await this.hostClient.hostPair(this.pairIncludeToken);
      if (res.ok && res.body !== undefined) {
        this.applyHostPairSnapshot(res.body);
        this.pairingNote = this.hostPairCode.length > 0
          ? '配对码已生成，5 分钟内有效。'
          : '已开启被连接，可直接用其他设备扫码配对。';
      } else {
        this.pairingNote = `生成配对码失败：${res.error}`;
      }
    } catch (e) {
      this.pairingNote = `生成配对码失败：${(e as Error).message}`;
    } finally {
      this.pairingBusy = false;
    }
  }

  private async stopHostPairing(): Promise<void> {
    if (this.pairingBusy) {
      return;
    }
    this.pairingBusy = true;
    try {
      const res = await this.hostClient.hostStop();
      if (res.ok) {
        this.hostPairRunning = false;
        this.hostPairUri = '';
        this.hostPairCode = '';
        this.hostPairExpires = 0;
        this.pairingNote = '已停止被连接。';
      } else {
        this.pairingNote = `停止失败：${res.error}`;
      }
    } finally {
      this.pairingBusy = false;
    }
  }

  /** 把当前选中会话同步到 AppStorage，供耳机语音发送/展示使用（与 WebApp 的 reportActiveSession 同键）。 */
  private publishActiveSession(snapshot: HubSnapshot): void {
    try {
      const sid: string = snapshot.selectedSessionId;
      const item: SessionListItem | undefined = snapshot.sessions.find((row: SessionListItem): boolean => row.id === sid);
      const title: string = item !== undefined ? sessionTitle(item) : '';
      if (AppStorage.get<string>('dshActiveSessionId') !== sid) {
        AppStorage.setOrCreate<string>('dshActiveSessionId', sid);
      }
      if (AppStorage.get<string>('dshActiveSessionTitle') !== title) {
        AppStorage.setOrCreate<string>('dshActiveSessionTitle', title);
      }
    } catch (_e) { /* ignore */ }
  }

  private openDevicePage(page: string): void {
    this.devicePage = page;
    this.deviceNote = '';
  }

  private backDevicePage(): void {
    if (this.deviceBusy || this.deviceDiscovering) {
      return;
    }
    this.devicePage = '';
    this.deviceNote = '';
  }

  private openDeviceControlSheet(): void {
    this.deviceNote = '';
    this.deviceBusy = false;
    this.devicePage = '';
    this.showSheet('devicecontrol');
    this.refreshDeviceControl().catch((_err: Object) => {});
  }

  private async refreshDeviceControl(): Promise<void> {
    const res = await this.hostClient.deviceControlState();
    if (res.ok && res.body !== undefined) {
      this.applyDeviceControlState(res.body);
    } else {
      this.deviceNote = `读取设备控制状态失败：${res.error}`;
    }
  }

  private applyDeviceControlState(body: Record<string, Object>): void {
    this.deviceAuthorized = getBoolean(body, 'authenticated') === true;
    this.deviceAutoReconnect = getBoolean(body, 'autoReconnect') === true;
    const draftPort: number = getNumber(body, 'draftPort') ?? 0;
    const savedPort: number = getNumber(body, 'port') ?? 0;
    if (this.devicePort.length === 0) {
      const port: number = draftPort > 0 ? draftPort : savedPort;
      if (port > 0) {
        this.devicePort = String(port);
      }
    }
  }

  private async discoverDevicePort(): Promise<void> {
    if (this.deviceDiscovering) {
      return;
    }
    this.deviceDiscovering = true;
    this.deviceNote = '正在查找本机无线调试端口…';
    try {
      const res = await this.hostClient.deviceDiscover();
      if (res.body !== undefined) {
        const port: number = getNumber(res.body, 'port') ?? 0;
        if (port > 0) {
          this.devicePort = String(port);
          this.deviceNote = `已发现无线调试端口 ${port}，请点“授权连接”。`;
        } else {
          const reason: string = getString(res.body, 'error') ?? '';
          this.deviceNote = reason.length > 0 ? `未找到端口：${reason}` : '未找到无线调试端口，请确认已开启无线调试后手动输入。';
        }
      } else {
        this.deviceNote = `查找端口失败：${res.error}`;
      }
    } catch (e) {
      this.deviceNote = `查找端口失败：${(e as Error).message}`;
    } finally {
      this.deviceDiscovering = false;
    }
  }

  private async authorizeDevice(): Promise<void> {
    if (this.deviceBusy) {
      return;
    }
    const port: number = Number(this.devicePort.trim());
    if (!this.devicePort.trim().match(/^[0-9]{1,5}$/) || port < 1 || port > 65535) {
      this.deviceNote = '请输入手机「无线调试」页面显示的端口';
      return;
    }
    this.deviceBusy = true;
    this.deviceNote = '正在请求系统 HDC 授权认证…';
    try {
      const res = await this.hostClient.deviceAuthorize(port);
      if (res.ok) {
        this.deviceAuthorized = true;
        this.deviceNote = 'HDC 授权认证成功，本机无线调试已连接。';
      } else {
        const reason: string = res.body !== undefined ? (getString(res.body, 'error') ?? '') : '';
        this.deviceNote = `授权失败：${reason.length > 0 ? reason : res.error}`;
      }
    } catch (e) {
      this.deviceNote = `授权失败：${(e as Error).message}`;
    } finally {
      this.deviceBusy = false;
    }
  }

  private async saveDeviceAutoReconnect(value: boolean): Promise<void> {
    this.deviceAutoReconnect = value;
    const body: Record<string, Object> = { 'autoReconnect': value };
    const res = await this.hostClient.deviceControlSave(body);
    if (!res.ok) {
      this.deviceAutoReconnect = !value;
      this.deviceNote = `保存设置失败：${res.error}`;
    } else {
      this.deviceNote = value ? '已开启自动重连。' : '已关闭自动重连。';
    }
  }

  private openHarmonyPage(page: string): void {
    if (page === 'recovery') {
      this.openRecoveryFromHarmony();
      return;
    }
    this.harmonyPage = page;
    this.floatingNote = '';
  }

  private backHarmonyPage(): void {
    this.harmonyPage = '';
    this.floatingNote = '';
  }

  private openHarmonySheet(): void {
    this.floatingNote = '';
    this.harmonyPage = '';
    this.showSheet('harmony');
    this.refreshFloating().catch((_err: Object) => {});
    if (this.floatingPollTimer >= 0) {
      clearInterval(this.floatingPollTimer);
    }
    this.floatingPollTimer = setInterval((): void => {
      if (this.sheet === 'harmony') {
        this.refreshFloating().catch((_err: Object) => {});
      }
    }, 3000);
  }

  private applyFloatingState(body: Record<string, Object>): void {
    // POST /dshm-floating/api/settings 只回 settings 字段，不包含运行态；
    // 若整包覆盖会把正在运行的 title/running/waiting/state 清空，故按字段存在性局部更新。
    const enabled: boolean | undefined = getBoolean(body, 'enabled');
    if (enabled !== undefined) {
      this.floatingEnabled = enabled;
    }
    const phase: string | undefined = getString(body, 'state');
    if (phase !== undefined && phase.length > 0) {
      this.floatingPhase = phase;
    }
    const running: number | undefined = getNumber(body, 'running');
    if (running !== undefined) {
      this.floatingRunning = running;
    }
    const waiting: number | undefined = getNumber(body, 'waiting');
    if (waiting !== undefined) {
      this.floatingWaiting = waiting;
    }
    const title: string | undefined = getString(body, 'title');
    if (title !== undefined) {
      this.floatingTitle = title;
    }
    const sessionTitle: string | undefined = getString(body, 'sessionTitle');
    if (sessionTitle !== undefined) {
      this.floatingSessionTitle = sessionTitle;
    }
    const content: string | undefined = getString(body, 'content');
    if (content !== undefined) {
      this.floatingContent = content;
    }
    const bg: string = getString(body, 'bgColor') ?? '';
    if (/^#[0-9a-fA-F]{6}$/.test(bg)) {
      this.floatingBg = bg;
    }
    const fg: string = getString(body, 'fgColor') ?? '';
    if (/^#[0-9a-fA-F]{6}$/.test(fg)) {
      this.floatingFg = fg;
    }
    const opacity: number = getNumber(body, 'opacity') ?? -1;
    if (opacity >= 10 && opacity <= 100) {
      this.floatingOpacity = opacity;
    }
    const privacy: boolean | undefined = getBoolean(body, 'privacy');
    if (privacy !== undefined) {
      this.floatingPrivacy = privacy;
    }
  }

  private showRealtimeStart(): boolean {
    return this.activeHostId.length === 0 && this.snap.selectedSessionId.length > 0 &&
      !this.realtimeInline && /^http:\/\/127\.0\.0\.1:\d+\//.test(this.launchUrl);
  }

  private async startRealtime(): Promise<void> {
    if (!this.active || this.realtimeStarting || !this.showRealtimeStart()) return;
    if (this.dictationActive() || this.dictationPermissionBusy) {
      this.notice = '请先结束语音听写';
      return;
    }
    this.realtimeStarting = true;
    try {
      const result = await this.hostClient.startRealtime(this.snap.selectedSessionId);
      if (result.ok && result.body !== undefined && getBoolean(result.body, 'enabled') === true) {
        AppStorage.setOrCreate<boolean>('dshRealtimeMicBlocked', false);
      } else {
        this.notice = result.error || '实时操控未开启';
      }
    } catch (_e) {
      this.notice = '实时操控未开启';
    } finally {
      this.realtimeStarting = false;
    }
  }

  private async refreshFloating(): Promise<void> {
    const res = await this.hostClient.floatingStatus();
    if (res.ok && res.body !== undefined) {
      this.applyFloatingState(res.body);
    } else {
      this.floatingNote = `读取悬浮球状态失败：${res.error}`;
    }
  }

  private async saveFloating(body: Record<string, Object>): Promise<void> {
    if (this.floatingBusy) {
      return;
    }
    this.floatingBusy = true;
    this.floatingNote = '';
    try {
      const res = await this.hostClient.floatingSave(body);
      if (res.ok && res.body !== undefined) {
        this.applyFloatingState(res.body);
      } else {
        this.floatingNote = `保存失败：${res.error}`;
      }
    } catch (e) {
      this.floatingNote = `保存失败：${(e as Error).message}`;
    } finally {
      this.floatingBusy = false;
    }
  }

  private openNativeCloudSync(): void {
    this.closeSheet();
    setTimeout(() => {
      this.onOpenCloudSync();
    }, 120);
  }

  private onActiveChanged(): void {
    if (!this.active) {
      this.cancelSessionPressPrefetch();
      this.cancelDictation();
      if (!this.systemPickerActive && !this.dictationPermissionBusy) {
        this.cancelComposerFocusRestore();
      }
      this.pendingNativeLaunch = undefined;
      this.stopReadAloud();
      return;
    }
    if (this.active) {
      // 隐藏/后台期间 listener 只置脏标记；重新显示时一次性补齐最新快照。
      this.flushSnapshotNow();
      if (this.launchUrl.length > 0) {
        this.hostClient.configure(this.launchUrl);
        this.loadHosts();
      }
      this.startOrRefresh(false);
      this.consumeNativeLaunchAction();
      this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    }
  }

  /** 回到前台：补上后台期间跳过的快照更新（不重新订阅/不重建连接）。 */
  private onForegroundActiveChanged(): void {
    if (!this.appForegroundActive) {
      this.cancelSessionPressPrefetch();
      this.cancelDictation();
      if (!this.systemPickerActive && !this.dictationPermissionBusy) {
        this.cancelComposerFocusRestore();
      }
      if (this.snapshotFlushTimer >= 0) {
        clearTimeout(this.snapshotFlushTimer);
        this.snapshotFlushTimer = -1;
      }
      this.historyFlushQueued = false;
      this.pendingSnapshot = undefined;
      this.snapshotDirty = true;
      return;
    }
    if (!this.active) {
      return;
    }
    this.flushSnapshotNow();
    this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
  }

  /** 立即消费最新 Hub 快照（取消尚未触发的节流定时器）。 */
  private flushSnapshotNow(): void {
    if (this.snapshotFlushTimer >= 0) {
      clearTimeout(this.snapshotFlushTimer);
      this.snapshotFlushTimer = -1;
    }
    this.historyFlushQueued = false;
    this.pendingSnapshot = undefined;
    this.snapshotDirty = false;
    this.applySnapshot(this.hub.snapshot());
  }

  /** 一个会话目的页。通知在详情内切换目标时复用导航栈，由列表重新定位。 */
  private onChromeLayoutChanged(): void {
    this.rootKeyboardOpen = !this.detailOpen && this.keyboardOpen;
    if (this.tab !== TAB_SESSIONS || this.detailOpen) {
      this.cancelSessionSearchTimers();
    } else if (this.sessionSearchOpen) {
      this.onSessionQueryChanged(true);
    }
    if (this.dictation !== undefined || this.dictationPermissionBusy) {
      const homeScope: boolean = this.dictationTargetHome || this.dictationPermissionHome;
      const stillVisible: boolean = homeScope ? this.tab === TAB_HOME && !this.detailOpen : this.detailOpen;
      if (!stillVisible) {
        this.cancelDictation();
      }
    }
    if (this.detailOpen) {
      if (this.hdsStack.size() === 0) {
        this.hdsStack.pushPathByName('conversation', this.snap.selectedSessionId, true);
      }
    } else {
      this.detailScrollFrame = undefined;
      if (this.hdsStack.size() > 0) {
        this.hdsStack.pop(true);
      }
      this.onNeedLightChrome();
    }
  }

  private onLaunchUrlChanged(): void {
    if (this.connectedKey.length > 0) {
      this.pendingNativeLaunch = undefined;
    }
    this.cachedLocalWorkspaceRead = false;
    if (this.launchUrl.length === 0) {
      return;
    }
    this.hostClient.configure(this.launchUrl);
    this.loadHosts();
    if (this.active) {
      this.startOrRefresh(false);
    }
  }

  private onActiveHostStorageChanged(): void {
    this.bindComposerHost();
    this.pendingNativeLaunch = undefined;
    if (!this.active) {
      // 非激活期间主机变了：下次显示时按新主机重连
      this.connectedKey = '';
      return;
    }
    this.startOrRefresh(false);
  }

  private applySnapshot(snapshot: HubSnapshot): void {
    const selectionChanged: boolean = snapshot.selectedSessionId !== this.lastSelectedSession;
    const previous: HubSnapshot | undefined = this.previousSnapshot;
    this.previousSnapshot = snapshot;
    const historyChanged: boolean = selectionChanged || !previous || previous.trajectory !== snapshot.trajectory;
    const pendingChanged: boolean = selectionChanged || !previous || previous.pending !== snapshot.pending;
    const settingsChanged: boolean = !previous || previous.settings !== snapshot.settings;
    // 只有运行中的会话使用轨迹补齐子任务。阅读已完成的历史不必重新遍历所有工作区。
    const tasksChanged: boolean = !previous || previous.sessions !== snapshot.sessions ||
      previous.running !== snapshot.running || (snapshot.running && historyChanged);
    if (selectionChanged) {
      if (this.sheet === 'sessionGoal') {
        this.closeSheet();
      }
      this.cachedEntries = [];
      this.cachedPending = [];
    }
    if (historyChanged) {
      this.entriesReady = false;
    }
    if (pendingChanged) {
      this.pendingReady = false;
    }
    if (tasksChanged) {
      this.derivedReady = false;
    }
    if (!previous || previous.models !== snapshot.models) {
      this.modelGroupsReady = false;
    }
    this.snapshotVersion++;
    this.snap = snapshot;
    this.selectComposer(snapshot.selectedSessionId);
    const oldBody: number = this.chatBodyFontSize;
    const oldCode: number = this.chatCodeFontSize;
    if (!previous || previous.plugins !== snapshot.plugins) {
      this.refreshVisiblePlugins();
    }
    if (settingsChanged) {
      this.derivedGeneralGroups = this.phoneGeneralGroups(snapshot.settings);
      this.syncChatTypography();
      this.rebuildMeRows();
      this.rebuildSettingRows();
    }
    if (selectionChanged || !previous || previous.sessions !== snapshot.sessions) {
      this.publishActiveSession(snapshot);
    }
    this.rebuildGroups(snapshot.sessions, snapshot.archivedSessionIds);
    if (tasksChanged) {
      this.rebuildTaskRows();
    }
    if (selectionChanged) {
      this.lastSelectedSession = snapshot.selectedSessionId;
      this.optimisticSessionPermissionActive = false;
      this.optimisticSessionPermissionPreset = '';
      this.desiredSessionPermissionKey = '';
      if (this.pendingCreatedSessionPermissionId.length > 0
        && snapshot.selectedSessionId === this.pendingCreatedSessionPermissionId) {
        this.activatePendingCreatedSessionPermission();
      }
    } else if (this.optimisticSessionPermissionActive
      && snapshot.permissionsCurrent === this.optimisticSessionPermissionPreset) {
      this.optimisticSessionPermissionActive = false;
      this.optimisticSessionPermissionPreset = '';
    }
    // 默认模型只在 App 启动（当前选择尚为空或仍来自本地启动缓存）时作为初始选择；
    // Host 快照到达后核对：以 Host 的默认模型为准并回写本地缓存。
    if (snapshot.defaultSelection !== undefined) {
      if (this.currentModelId.length === 0
        || (this.bootModelFromCache && !this.modelUserTouched && !this.optimisticDefaultActive)) {
        this.bootModelFromCache = false;
        this.cachedModelActive = false;
        this.syncDefaultModel(snapshot);
      }
      this.cacheDefaultModelFromSnapshot(snapshot);
    }
    this.reconcileCachedPermission(snapshot);
    this.cachePermissionCatalogFromSnapshot(snapshot);
    this.syncPermissionChipLabel();
    this.reconcileCachedWorkspace(snapshot);
    this.reconcileThemeFromHostSnapshot(snapshot);
    if (snapshot.phase !== HubPhase.LIVE) {
      this.permissionBootRefreshed = false;
    } else if (!this.permissionBootRefreshed) {
      this.permissionBootRefreshed = true;
      this.hub.refreshPermissionCatalog().catch((_err: Object) => {});
      this.hub.refreshSettings().catch((_err: Object) => {});
    }
    if (this.detailOpen && (historyChanged || pendingChanged ||
      oldBody !== this.chatBodyFontSize || oldCode !== this.chatCodeFontSize)) {
      this.rebuildConversationRows();
      const entries: ConversationEntry[] = this.conversationEntries();
      const pending: PendingItem[] = this.pendingForSelected();
      const tail: string = entries.length > 0 ? entries[entries.length - 1].key : '';
      // 前插旧记录时总行数会变，但末行没有变化，不应打断阅读。
      const key: string = `${snapshot.selectedSessionId}:${tail}`;
      let added: boolean = false;
      if (pendingChanged) {
        for (let i = 0; i < pending.length; i++) {
          const id: string = pending[i].id;
          if (!previous || !previous.pending.some((item: PendingItem): boolean => item.id === id)) {
            added = true;
            break;
          }
        }
      }
      if (key !== this.detailScrollKey || added) {
        this.detailScrollKey = key;
        if (this.detailAtBottom) {
          this.scrollConversationToBottom();
        } else {
          this.detailHasNew = true;
        }
      }
    }
    this.resolveNativeLaunch();
  }

  private isReasoningExpanded(id: string): boolean {
    return this.expandedReasons.indexOf(id) >= 0;
  }

  private toggleReasoning(id: string): void {
    const next: string[] = this.expandedReasons.slice();
    const index: number = next.indexOf(id);
    if (index >= 0) {
      next.splice(index, 1);
    } else {
      next.push(id);
    }
    this.expandedReasons = next;
  }

  private isToolExpanded(id: string): boolean {
    return this.expandedTools.indexOf(id) >= 0;
  }

  private toggleTool(id: string): void {
    const next: string[] = this.expandedTools.slice();
    const index: number = next.indexOf(id);
    if (index >= 0) {
      next.splice(index, 1);
    } else {
      next.push(id);
    }
    this.expandedTools = next;
  }

  private onComposerKeyboardChanged(): void {
    this.rootKeyboardOpen = !this.detailOpen && this.keyboardOpen;
    if (this.active && this.detailOpen && this.detailAtBottom) {
      this.scrollConversationToBottom();
    }
  }

  private scrollConversationToBottomNow(): void {
    this.detailAtBottom = true;
    this.detailHasNew = false;
    this.scrollConversationToBottom();
  }

  private conversationBottomInset(): number {
    return this.keyboardOpen ? 0 : this.bottomInset;
  }

  private conversationAttachmentStripExtra(): number {
    return this.snap.attachments.length > 0 ? 92 : 0;
  }

  private conversationCardHeight(): number {
    return this.expandedComposer() ? 102 + this.conversationAttachmentStripExtra() : 56;
  }

  private conversationBarHeight(): number {
    return this.conversationCardHeight() + this.goalStripHeight() + COMPOSER_SHADOW_TOP_ROOM + 8 + this.conversationBottomInset();
  }

  /**
   * 消息列表底部渐隐长度：从列表底边向上延伸到浮动输入区（含目标条）上沿，与输入框自然衔接。
   * 计入收起/展开高度、键盘避让与底部安全区；ArkUI fadingEdge 上下共用同一长度，
   * 顶部由 HDS 沉浸标题栏与既有 80vp 遮罩覆盖，不额外叠加手工渐隐。
   */
  private conversationFadeLength(): number {
    return Math.max(28, this.conversationBarHeight() - COMPOSER_SHADOW_TOP_ROOM);
  }

  private conversationBottomFadeStart(): number {
    const viewport: number = Math.max(1, this.detailViewportHeight);
    return Math.max(0.01, 1 - (this.conversationFadeLength() + 18) / viewport);
  }

  /**
   * 统一 HDS 标题栏沉浸光感样式（页签页与会话详情共用）：
   * 静止全透明不画色带，轻滑 1vp 起触发原生 IMMERSIVE_GRADIENT_BLUR 贯穿至状态栏时钟后方。
   */
  private immersiveTitleBarStyle(): TitleBarStyleOptions {
    return {
      scrollEffectOpts: {
        enableScrollEffect: true,
        scrollEffectType: ScrollEffectType.IMMERSIVE_GRADIENT_BLUR,
        blurEffectiveStartOffset: LengthMetrics.vp(0),
        blurEffectiveEndOffset: LengthMetrics.vp(1)
      },
      blurStrategy: BlurStrategy.ENABLE,
      thermoCtrl: true,
      originalStyle: {
        backgroundStyle: {
          backgroundColor: Color.Transparent,
          maskExtraHeight: 0,
          blurRadius: 0
        },
        contentStyle: {
          titleStyle: {
            mainTitleColor: Light.TEXT,
            subTitleColor: Light.TEXT_SECONDARY
          },
          menuStyle: {
            iconColor: Light.ICON
          },
          backIconStyle: {
            iconColor: Light.ICON
          }
        }
      },
      scrollEffectStyle: {
        backgroundStyle: {
          backgroundColor: Color.Transparent,
          maskExtraHeight: 0
        }
      },
      systemMaterialEffect: {
        materialType: hdsMaterial.MaterialType.IMMERSIVE,
        materialLevel: hdsMaterial.MaterialLevel.ADAPTIVE
      }
    };
  }

  /** 输入浮层占位高度：扣除承载层顶部为阴影预留的透明区，保持列表末尾位置不变。 */
  private detailComposerContentHeight(): number {
    return this.detailComposerHeight > 0 ? Math.max(0, this.detailComposerHeight - COMPOSER_SHADOW_TOP_ROOM)
      : this.conversationBarHeight() - COMPOSER_SHADOW_TOP_ROOM + 6;
  }

  /** 首帧由 initialIndex 定位。后续布局变化每帧至多跟随一次，手势开始立即作废。 */
  private scrollConversationToBottom(): void {
    if (!this.detailOpen || !this.detailAtBottom || this.detailScrollFrame !== undefined) {
      return;
    }
    const sessionId: string = this.snap.selectedSessionId;
    const frame: ConversationFrame = new ConversationFrame((): void => {
      if (this.detailScrollFrame !== frame) {
        return;
      }
      this.detailScrollFrame = undefined;
      if (!this.detailOpen || !this.detailAtBottom || sessionId !== this.snap.selectedSessionId) {
        return;
      }
      const total: number = this.conversationRowSource.totalCount();
      if (total > 0) {
        try {
          this.detailScroller.scrollToIndex(total, false, ScrollAlign.END);
        } catch (err) { /* 导航切换时列表可能已卸载 */ }
      }
    });
    this.detailScrollFrame = frame;
    this.getUIContext().postFrameCallback(frame);
  }

  private syncDefaultModel(snapshot: HubSnapshot): void {
    const def = snapshot.defaultSelection;
    if (def === undefined || def.modelId.length === 0) {
      return;
    }
    this.currentModelProvider = def.provider;
    this.currentModelId = def.modelId;
    this.currentModelEffort = def.effort;
    let name: string = def.modelId;
    for (let i = 0; i < snapshot.models.length; i++) {
      const m: ModelOption = snapshot.models[i];
      if (m.provider === def.provider && m.modelId === def.modelId) {
        name = m.modelName.length > 0 ? m.modelName : m.modelId;
        break;
      }
    }
    this.currentModelName = name;
    this.lastGoodProvider = def.provider;
    this.lastGoodModelId = def.modelId;
    this.lastGoodName = name;
    this.lastGoodEffort = def.effort;
  }

  /** 读取 ArkTS 启动缓存：先立刻展示上次与 Host 对齐的默认模型 / 工作空间 / 权限。 */
  private async restoreMobileDefaultsCache(): Promise<void> {
    const cached: MobileDefaultsCache | undefined = await this.prefs.loadMobileDefaultsCache();
    if (cached !== undefined) {
      this.cachedModelProvider = cached.modelProvider;
      this.cachedModelId = cached.modelId;
      this.cachedModelName = cached.modelName;
      this.cachedModelEffort = cached.modelEffort;
      if (this.snap.defaultSelection === undefined && this.currentModelId.length === 0
        && cached.modelId.length > 0) {
        this.cachedModelActive = true;
        this.bootModelFromCache = true;
        this.currentModelProvider = cached.modelProvider;
        this.currentModelId = cached.modelId;
        this.currentModelName = cached.modelName.length > 0 ? cached.modelName : cached.modelId;
        this.currentModelEffort = cached.modelEffort;
      }
      if (this.selectedWorkspacePath.length === 0 && cached.workspacePath.length > 0) {
        this.selectedWorkspacePath = cached.workspacePath;
        this.selectedWorkspaceId = cached.workspaceId;
        this.cachedWorkspaceName = cached.workspaceName;
        this.hub.setDefaultWorkspace(cached.workspacePath);
        if (this.hub.snapshot().connected) {
          this.reconcileCachedWorkspaceWithHost();
        }
      }
      if (this.snap.permissionDefaultPreset.length === 0 && cached.permissionPreset.length > 0) {
        this.cachedPermissionActive = true;
        this.cachedPermissionPreset = cached.permissionPreset;
        this.cachedPermissionLabel = cached.permissionLabel;
      }
      if (this.snap.permissionOptions.length === 0 && this.cachedPermissionOptions.length === 0) {
        this.cachedPermissionOptions = permissionOptionsFromCache(cached.permissionOptions);
      }
      if (this.snap.permissionDefaultOptions.length === 0 && this.cachedPermissionDefaultOptions.length === 0) {
        this.cachedPermissionDefaultOptions = permissionOptionsFromCache(cached.permissionDefaultOptions);
      }
    }
    this.mobileCacheHydrated = true;
    this.syncPermissionChipLabel();
  }

  /** 把当前内存中的默认值写入本机缓存（供下次启动首帧直接展示）。 */
  private persistMobileDefaultsCache(): void {
    const cache: MobileDefaultsCache = {
      modelProvider: this.cachedModelProvider,
      modelId: this.cachedModelId,
      modelName: this.cachedModelName,
      modelEffort: this.cachedModelEffort,
      workspacePath: this.selectedWorkspacePath,
      workspaceId: this.selectedWorkspaceId,
      workspaceName: this.cachedWorkspaceName,
      permissionPreset: this.cachedPermissionPreset,
      permissionLabel: this.cachedPermissionLabel,
      permissionOptions: cachedPermissionOptionsForDisk(this.cachedPermissionOptions),
      permissionDefaultOptions: cachedPermissionOptionsForDisk(this.cachedPermissionDefaultOptions)
    };
    this.prefsReady.then((): void => {
      this.prefs.saveMobileDefaultsCache(cache).catch((_err: Object) => {});
    }).catch((_err: Object) => {});
  }

  private cacheDefaultModel(provider: string, modelId: string, name: string, effort: string): void {
    const displayName: string = name.length > 0 ? name : modelId;
    if (this.cachedModelProvider === provider && this.cachedModelId === modelId
      && this.cachedModelName === displayName && this.cachedModelEffort === effort) {
      return;
    }
    this.cachedModelProvider = provider;
    this.cachedModelId = modelId;
    this.cachedModelName = displayName;
    this.cachedModelEffort = effort;
    if (this.mobileCacheHydrated) {
      this.persistMobileDefaultsCache();
    }
  }

  private cacheDefaultModelFromSnapshot(snapshot: HubSnapshot): void {
    const def = snapshot.defaultSelection;
    if (def === undefined || def.modelId.length === 0) {
      return;
    }
    let name: string = def.modelId;
    for (let i: number = 0; i < snapshot.models.length; i++) {
      const m: ModelOption = snapshot.models[i];
      if (m.provider === def.provider && m.modelId === def.modelId) {
        name = m.modelName.length > 0 ? m.modelName : m.modelId;
        break;
      }
    }
    this.cacheDefaultModel(def.provider, def.modelId, name, def.effort);
  }

  private reconcileCachedPermission(snapshot: HubSnapshot): void {
    const preset: string = snapshot.permissionDefaultPreset;
    if (preset.length === 0) {
      return;
    }
    const options: PermissionOption[] = snapshot.permissionDefaultOptions.length > 0
      ? snapshot.permissionDefaultOptions
      : (snapshot.permissionOptions.length > 0 ? snapshot.permissionOptions
        : (this.cachedPermissionDefaultOptions.length > 0
          ? this.cachedPermissionDefaultOptions : this.cachedPermissionOptions));
    const label: string = permissionLabelOf(preset, options);
    const changed: boolean = this.cachedPermissionPreset !== preset || this.cachedPermissionLabel !== label;
    this.cachedPermissionActive = false;
    this.cachedPermissionPreset = preset;
    this.cachedPermissionLabel = label;
    if (changed && this.mobileCacheHydrated && !this.permissionBusy) {
      this.persistMobileDefaultsCache();
    }
  }

  /** Host 快照给出权限目录后回写本地缓存；离线/启动阶段空目录不覆盖已有缓存。 */
  private cachePermissionCatalogFromSnapshot(snapshot: HubSnapshot): void {
    let changed: boolean = false;
    if (snapshot.permissionOptions.length > 0
      && !samePermissionOptionList(snapshot.permissionOptions, this.cachedPermissionOptions)) {
      this.cachedPermissionOptions = snapshot.permissionOptions.slice();
      changed = true;
    }
    if (snapshot.permissionDefaultOptions.length > 0
      && !samePermissionOptionList(snapshot.permissionDefaultOptions, this.cachedPermissionDefaultOptions)) {
      this.cachedPermissionDefaultOptions = snapshot.permissionDefaultOptions.slice();
      changed = true;
    }
    if (changed && this.mobileCacheHydrated) {
      this.persistMobileDefaultsCache();
    }
  }

  private reconcileCachedWorkspace(snapshot: HubSnapshot): void {
    if (this.selectedWorkspacePath.length === 0) {
      return;
    }
    for (let i: number = 0; i < snapshot.workspaceRows.length; i++) {
      const row: WorkspaceRow = snapshot.workspaceRows[i];
      if (row.path === this.selectedWorkspacePath) {
        const title: string = row.title.length > 0 ? row.title : this.cachedWorkspaceName;
        if (this.selectedWorkspaceId !== row.id || this.cachedWorkspaceName !== title) {
          this.selectedWorkspaceId = row.id;
          this.cachedWorkspaceName = title;
          if (this.mobileCacheHydrated) {
            this.persistMobileDefaultsCache();
          }
        }
        return;
      }
    }
  }

  /** 连接成功/缓存恢复后用 Host 重新注册工作空间，核对 workspaceId。 */
  private reconcileCachedWorkspaceWithHost(): void {
    const path: string = this.selectedWorkspacePath;
    if (path.length === 0 || !this.hub.snapshot().connected) {
      return;
    }
    this.hub.setDefaultWorkspace(path);
    this.hub.ensureWorkspace(path).then((note: string): void => {
      if (note.indexOf('工作区已') !== 0 || this.selectedWorkspacePath !== path) {
        return;
      }
      this.reconcileCachedWorkspace(this.hub.snapshot());
      this.hub.refreshWorkspaceRegistry();
    }).catch((_err: Object): void => {});
  }

  private workspaceTitleFor(path: string): string {
    const tail: string = workspaceTail(path);
    return tail.length > 0 ? tail : (path.length > 0 ? path : '未分组工作区');
  }

  private findOrCreateGroup(groups: SessionGroup[], index: Map<string, SessionGroup>,
    cwd: string, title: string): SessionGroup {
    const key: string = pathKey(cwd);
    const found: SessionGroup | undefined = index.get(key);
    if (found !== undefined) {
      return found;
    }
    const created: SessionGroup = {
      cwd: cwd,
      label: title.length > 0 ? title : this.workspaceTitleFor(cwd),
      sessions: [],
      pinnedSig: '',
      rows: new RowListDataSource<SessionListItem>()
    };
    groups.push(created);
    index.set(key, created);
    return created;
  }

  private effectivePinnedOrder(): string[] {
    const base: string[] = this.snap.pinnedSessionIds || [];
    const pendingUnpin: string[] = this.pendingUnpinnedIds || [];
    const pendingPin: string[] = this.pendingPinnedIds || [];
    const out: string[] = [];
    for (let i: number = 0; i < pendingPin.length; i++) {
      const id: string = pendingPin[i];
      if (pendingUnpin.indexOf(id) < 0 && out.indexOf(id) < 0) {
        out.push(id);
      }
    }
    for (let i: number = 0; i < base.length; i++) {
      const id: string = base[i];
      if (pendingUnpin.indexOf(id) < 0 && out.indexOf(id) < 0) {
        out.push(id);
      }
    }
    return out;
  }

  private isSessionPinned(sessionId: string): boolean {
    if (sessionId.length === 0 || this.showArchived) {
      return false;
    }
    const pendingUnpin: string[] = this.pendingUnpinnedIds || [];
    if (pendingUnpin.indexOf(sessionId) >= 0) {
      return false;
    }
    const pendingPin: string[] = this.pendingPinnedIds || [];
    if (pendingPin.indexOf(sessionId) >= 0) {
      return true;
    }
    const base: string[] = this.snap.pinnedSessionIds || [];
    return base.indexOf(sessionId) >= 0;
  }

  private sortGroupSessionsWithPins(sessions: SessionListItem[], pinOrder: string[]): void {
    if (sessions.length <= 1 || pinOrder.length === 0) {
      return;
    }
    const pinRank: Map<string, number> = new Map<string, number>();
    for (let i: number = 0; i < pinOrder.length; i++) {
      pinRank.set(pinOrder[i], i);
    }
    const pinned: SessionListItem[] = [];
    const normal: SessionListItem[] = [];
    for (let i: number = 0; i < sessions.length; i++) {
      const item: SessionListItem = sessions[i];
      if (pinRank.has(item.id)) {
        pinned.push(item);
      } else {
        normal.push(item);
      }
    }
    if (pinned.length === 0) {
      return;
    }
    pinned.sort((a: SessionListItem, b: SessionListItem): number => {
      const ra: number = pinRank.get(a.id) ?? 999999;
      const rb: number = pinRank.get(b.id) ?? 999999;
      return ra - rb;
    });
    let idx: number = 0;
    for (let i: number = 0; i < pinned.length; i++) {
      sessions[idx++] = pinned[i];
    }
    for (let i: number = 0; i < normal.length; i++) {
      sessions[idx++] = normal[i];
    }
  }

  private rebuildGroups(sessions: SessionListItem[], archivedIds: string[]): void {
    let localStarted: string[] = this.locallyStartedSessions || [];
    if (localStarted.length > 0) {
      const kept: string[] = [];
      for (let i: number = 0; i < localStarted.length; i++) {
        const startedId: string = localStarted[i];
        let hostConfirmed: boolean = false;
        for (let j: number = 0; j < sessions.length; j++) {
          const candidate: SessionListItem = sessions[j];
          if (candidate.id === startedId && sessionHasStartedEvidence(candidate)) {
            hostConfirmed = true;
            break;
          }
        }
        if (!hostConfirmed) {
          kept.push(startedId);
        }
      }
      if (kept.length !== localStarted.length) {
        this.locallyStartedSessions = kept;
      }
      localStarted = kept;
    }
    const selectedId: string = this.snap.selectedSessionId || '';
    const selectedRunning: boolean = this.snap.running === true;
    let localDraftKey: string = '';
    const drafts: Map<string, MobileTextDraft> | undefined = this.sessionDrafts;
    if (drafts !== undefined) {
      drafts.forEach((draft: MobileTextDraft, key: string): void => {
        if (draft.text.trim().length > 0) {
          localDraftKey += `${key};`;
        }
      });
    }
    const activeComposer: string = this.composerSession || '';
    if (activeComposer.length > 0 && this.sessionHasText === true) {
      localDraftKey += `active:${activeComposer};`;
    }
    const attachHub: SessionHub | undefined = this.hub;
    const attachRevision: number = attachHub !== undefined ? attachHub.mobileAttachmentDraftRevision() : 0;
    const pinnedIds: string[] = this.snap.pinnedSessionIds || [];
    const pendingPin: string[] = this.pendingPinnedIds || [];
    const pendingUnpin: string[] = this.pendingUnpinnedIds || [];
    const localKey: string = `${this.composerHost}|${selectedId}|${selectedRunning ? '1' : '0'}|${localStarted.join(',')}|${localDraftKey}|${attachRevision}`;
    const overrideKey: string = `${this.pendingArchivedIds.join(',')}|${this.pendingUnarchivedIds.join(',')}|${pendingPin.join(',')}|${pendingUnpin.join(',')}`;
    const archivedKey: string = archivedIds.join('|');
    const pinnedKey: string = pinnedIds.join('|');
    if (this.lastGroupsSessions === sessions && this.lastGroupsArchived === archivedIds
      && this.lastGroupsPinned === pinnedIds
      && this.lastGroupsWorkspace === this.snap.workspaceRows
      && this.lastGroupsQuery === this.appliedSessionQuery
      && this.lastGroupsOverride === overrideKey
      && this.lastGroupsArchivedKey === archivedKey
      && this.lastGroupsPinnedKey === pinnedKey
      && this.lastGroupsLocalKey === localKey) {
      return;
    }
    this.lastGroupsSessions = sessions;
    this.lastGroupsArchived = archivedIds;
    this.lastGroupsPinned = pinnedIds;
    this.lastGroupsWorkspace = this.snap.workspaceRows;
    this.lastGroupsQuery = this.appliedSessionQuery;
    this.lastGroupsOverride = overrideKey;
    this.lastGroupsArchivedKey = archivedKey;
    this.lastGroupsPinnedKey = pinnedKey;
    this.lastGroupsLocalKey = localKey;
    const activeGroups: SessionGroup[] = [];
    const archivedGroups: SessionGroup[] = [];
    const query: string = this.appliedSessionQuery;
    const activeIndex: Map<string, SessionGroup> = new Map<string, SessionGroup>();
    const archiveIndex: Map<string, SessionGroup> = new Map<string, SessionGroup>();
    // 保持工作区注册顺序及空工作区，搜索时仅建立命中的分组。
    if (query.length === 0) {
      for (let i: number = 0; i < this.snap.workspaceRows.length; i++) {
        const row: WorkspaceRow = this.snap.workspaceRows[i];
        this.findOrCreateGroup(activeGroups, activeIndex, row.path, row.title);
      }
    }
    const archived: Set<string> = new Set<string>(archivedIds);
    for (let i: number = 0; i < this.pendingUnarchivedIds.length; i++) {
      archived.delete(this.pendingUnarchivedIds[i]);
    }
    for (let i: number = 0; i < this.pendingArchivedIds.length; i++) {
      archived.add(this.pendingArchivedIds[i]);
    }
    let activeCount: number = 0;
    let archivedCount: number = 0;
    for (let i: number = 0; i < sessions.length; i++) {
      const item: SessionListItem = sessions[i];
      if (isSubagentSession(item)) {
        continue;
      }
      if (!sessionVisibleInMobileList(item,
        this.sessionLocallyStarted(item.id), this.sessionLocalDraftExists(item.id),
        selectedId === item.id && selectedRunning)) {
        continue;
      }
      if (query.length > 0 && `${sessionTitle(item)} ${item.cwd}`.toLowerCase().indexOf(query) < 0) {
        continue;
      }
      if (archived.has(item.id)) {
        this.findOrCreateGroup(archivedGroups, archiveIndex, item.cwd, '').sessions.push(item);
        archivedCount++;
      } else {
        this.findOrCreateGroup(activeGroups, activeIndex, item.cwd, '').sessions.push(item);
        activeCount++;
      }
    }
    const pinOrder: string[] = this.effectivePinnedOrder();
    const pinSet: Set<string> = new Set<string>(pinOrder);
    for (let i: number = 0; i < activeGroups.length; i++) {
      const g: SessionGroup = activeGroups[i];
      this.sortGroupSessionsWithPins(g.sessions, pinOrder);
      let sig: string = '';
      for (let j: number = 0; j < g.sessions.length; j++) {
        if (pinSet.has(g.sessions[j].id)) {
          sig += `${g.sessions[j].id},`;
        }
      }
      g.pinnedSig = sig;
    }
    const activeChanged: boolean = this.syncSessionGroupRows(activeGroups, this.sessionGroups, 's');
    const archiveChanged: boolean = this.syncSessionGroupRows(archivedGroups, this.archivedGroups, 'a');
    if (!activeChanged && !archiveChanged) {
      return;
    }
    this.activeSessionCountValue = activeCount;
    this.archivedSessionCountValue = archivedCount;
    if (activeChanged) {
      this.sessionGroups = activeGroups;
    }
    if (archiveChanged) {
      this.archivedGroups = archivedGroups;
    }
    if (this.showArchived ? archiveChanged : activeChanged) {
      this.sessionGroupSource.setData(this.showArchived ? archivedGroups : activeGroups);
    }
    this.groupsVersion++;
  }

  private sessionLocallyStarted(id: string): boolean {
    const started: string[] = this.locallyStartedSessions || [];
    for (let i: number = 0; i < started.length; i++) {
      if (started[i] === id) {
        return true;
      }
    }
    return false;
  }

  private sessionLocalDraftExists(id: string): boolean {
    if (id.length === 0) {
      return false;
    }
    if (this.composerSession === id && this.sessionInput.text.trim().length > 0) {
      return true;
    }
    const key: string = `${this.composerHost.length}:${this.composerHost}:${id}`;
    const draft: MobileTextDraft | undefined = this.sessionDrafts.get(key);
    if (draft !== undefined && draft.text.trim().length > 0) {
      return true;
    }
    const hub: SessionHub | undefined = this.hub;
    if (hub !== undefined) {
      return hub.hasMobileAttachmentDraft(id);
    }
    return false;
  }

  private sameSessionGroupRow(a: SessionListItem, b: SessionListItem): boolean {
    return a.id === b.id && a.title === b.title && a.blank === b.blank && a.running === b.running
      && a.updatedAt === b.updatedAt && a.cwd === b.cwd && a.origin === b.origin
      && a.parentSessionId === b.parentSessionId;
  }

  /** 仅在可见行或置顶集发生变化时通知组内数据源，默认按每组当前分页上限截取可见行。 */
  private syncSessionGroupRows(next: SessionGroup[], prev: SessionGroup[], scope: string = 's'): boolean {
    const previous: Map<string, SessionGroup> = new Map<string, SessionGroup>();
    for (let i: number = 0; i < prev.length; i++) {
      previous.set(prev[i].cwd, prev[i]);
    }
    let changed: boolean = next.length !== prev.length;
    for (let i: number = 0; i < next.length; i++) {
      const group: SessionGroup = next[i];
      const limit: number = this.groupLimitByKey(`${scope}:${group.cwd.length > 0 ? group.cwd : '__default__'}`);
      const page: SessionGroupPage = sessionGroupPage(group.sessions.length, limit);
      const visible: SessionListItem[] = group.sessions.slice(0, page.visible);
      const old: SessionGroup | undefined = previous.get(group.cwd);
      if (old === undefined || old.label !== group.label
        || old.sessions.length !== group.sessions.length
        || old.pinnedSig !== group.pinnedSig
        || old.rows.totalCount() !== visible.length) {
        if (old !== undefined) {
          group.rows = old.rows;
        }
        group.rows.setData(visible);
        changed = true;
        continue;
      }
      if (prev[i] !== old) {
        changed = true;
      }
      group.rows = old.rows;
      let rowChanged: boolean = false;
      for (let j: number = 0; j < visible.length; j++) {
        if (!this.sameSessionGroupRow(visible[j], old.rows.getData(j))) {
          rowChanged = true;
          break;
        }
      }
      if (rowChanged) {
        group.rows.setData(visible);
        changed = true;
      } else {
        for (let j: number = 0; j < group.sessions.length; j++) {
          if (!this.sameSessionGroupRow(group.sessions[j], old.sessions[j])) {
            changed = true;
            break;
          }
        }
      }
    }
    return changed;
  }

  private sessionGroupLazyKey(group: SessionGroup): string {
    return `${this.sessionGroupKey(group)}|${group.label}|${group.sessions.length}`;
  }

  private sessionItemLazyKey(item: SessionListItem): string {
    return `${item.id}|${item.updatedAt}|${item.blank}|${item.running}|${this.isSessionPinned(item.id) ? '1' : '0'}|${item.title}`;
  }

  /** 同步任务页三个懒加载列表：按内容签名判断是否需要重建，避免流式快照触发整表刷新。 */
  private rebuildTaskRows(): void {
    const main: SessionListItem[] = this.mainRunningSessions();
    const roster: SubagentRosterRow[] = this.subagentRoster();
    const trajs: TrajectoryItem[] = this.subagentTrajectoryItems();
    const runRows: TaskRow[] = [];
    let runSig: string = '';
    for (let i = 0; i < main.length; i++) {
      const item: SessionListItem = main[i];
      const runTitle: string = sessionTitle(item);
      const runHint: string = `${sessionCwdLabel(item.cwd)} · ${timeLabel(item.updatedAt)}`;
      const row: TaskRow = {
        key: `task:run:${item.id}:${runTitle}:${runHint}`,
        title: runTitle,
        hint: runHint,
        body: '',
        elapsedMs: 0,
        gapAfter: i === main.length - 1 ? 14 : 0,
        first: i === 0,
        last: i === main.length - 1,
        session: item,
        parentId: '',
        running: true,
        done: false,
        meta: '',
        historyToggle: false,
        subagentId: '',
        subagentMode: '',
        depth: 0
      };
      runRows.push(row);
      runSig += `${row.key}|${row.title}|${row.hint}|${row.gapAfter}|${row.first ? '1' : '0'}|${row.last ? '1' : '0'};`;
    }
    if (runSig !== this.taskRunSig) {
      this.taskRunSig = runSig;
      this.taskRunSource.setData(runRows);
    }
    const activeRows: SubagentRosterRow[] = [];
    const historyRows: SubagentRosterRow[] = [];
    for (let i = 0; i < roster.length; i++) {
      const entry: SubagentRosterRow = roster[i];
      if (entry.state === SubagentRowState.RUNNING) {
        activeRows.push(entry);
      } else {
        historyRows.push(entry);
      }
    }
    const subRows: TaskRow[] = [];
    let subSig: string = '';
    for (let i = 0; i < activeRows.length; i++) {
      const entry: SubagentRosterRow = activeRows[i];
      const activeHint: string = `上级：${entry.parentTitle}`;
      const activeMeta: string = subagentMetaLabel(entry.durationMs, entry.tokensTotal);
      const row: TaskRow = {
        key: `task:sub:${entry.id}:running:${entry.depth}:${entry.title}:${activeHint}:${activeMeta}`,
        title: entry.title,
        hint: activeHint,
        body: '',
        elapsedMs: 0,
        gapAfter: 0,
        first: false,
        last: false,
        session: undefined,
        parentId: entry.parentId,
        running: true,
        done: false,
        meta: activeMeta,
        historyToggle: false,
        subagentId: entry.id,
        subagentMode: entry.mode,
        depth: entry.depth
      };
      subRows.push(row);
    }
    if (historyRows.length > 0) {
      if (this.taskHistoryExpanded) {
        for (let i = 0; i < historyRows.length; i++) {
          const entry: SubagentRosterRow = historyRows[i];
          const historyHint: string = `上级：${entry.parentTitle}`;
          const historyMeta: string = subagentMetaLabel(entry.durationMs, entry.tokensTotal);
          const row: TaskRow = {
            key: `task:sub:${entry.id}:${entry.state}:${entry.depth}:${entry.title}:${historyHint}:${historyMeta}`,
            title: entry.title,
            hint: historyHint,
            body: '',
            elapsedMs: 0,
            gapAfter: 0,
            first: false,
            last: false,
            session: undefined,
            parentId: entry.parentId,
            running: false,
            done: entry.state === SubagentRowState.DONE,
            meta: historyMeta,
            historyToggle: false,
            subagentId: entry.id,
            subagentMode: entry.mode,
            depth: entry.depth
          };
          subRows.push(row);
        }
      }
      const toggleRow: TaskRow = {
        key: `task:sub:history:${this.taskHistoryExpanded ? '1' : '0'}:${historyRows.length}`,
        title: this.taskHistoryExpanded ? '收起历史委派' : `历史委派 ${historyRows.length} 条`,
        hint: this.taskHistoryExpanded ? '点击收起' : '点击展开查看已完成/空闲条目',
        body: '',
        elapsedMs: 0,
        gapAfter: 0,
        first: false,
        last: false,
        session: undefined,
        parentId: '',
        running: false,
        done: false,
        meta: '',
        historyToggle: true,
        subagentId: '',
        subagentMode: '',
        depth: 0
      };
      subRows.push(toggleRow);
    }
    for (let i = 0; i < subRows.length; i++) {
      const row: TaskRow = subRows[i];
      row.first = i === 0;
      row.last = i === subRows.length - 1;
      row.gapAfter = row.last && trajs.length > 0 ? 14 : 0;
      subSig += `${row.key}|${row.title}|${row.hint}|${row.meta}|${row.running ? '1' : '0'}|${row.done ? '1' : '0'}|${row.historyToggle ? '1' : '0'}|${row.subagentId}|${row.subagentMode}|${row.depth}|${row.gapAfter}|${row.first ? '1' : '0'}|${row.last ? '1' : '0'};`;
    }
    if (subSig !== this.taskSubSig) {
      this.taskSubSig = subSig;
      this.taskSubSource.setData(subRows);
    }
    const trajRows: TaskRow[] = [];
    let trajSig: string = '';
    for (let i = 0; i < trajs.length; i++) {
      const item: TrajectoryItem = trajs[i];
      const last: boolean = i === trajs.length - 1;
      const trajTitle: string = subagentItemTitle(item);
      const row: TaskRow = {
        key: `task:traj:${item.id}:${trajTitle}:${item.model}:${item.elapsedMs}:${item.body}`,
        title: trajTitle,
        hint: item.model,
        body: item.body,
        elapsedMs: item.elapsedMs,
        gapAfter: last ? 0 : 8,
        first: false,
        last: false,
        session: undefined,
        parentId: '',
        running: false,
        done: false,
        meta: '',
        historyToggle: false,
        subagentId: '',
        subagentMode: '',
        depth: 0
      };
      trajRows.push(row);
      trajSig += `${row.key}|${row.title}|${row.hint}|${row.body}|${row.elapsedMs}|${row.gapAfter};`;
    }
    if (trajSig !== this.taskTrajSig) {
      this.taskTrajSig = trajSig;
      this.taskTrajSource.setData(trajRows);
    }
    this.taskRunningCount = main.length;
    this.taskActiveSubagentCount = this.activeSubagentCount();
    this.taskSubagentRowCount = this.subagentRowCount();
    this.taskSubagentListCount = subRows.length;
    this.taskTrajectoryCount = trajs.length;
    this.taskHistoryCount = historyRows.length;
  }

  /** 展开/收起历史委派行（纯本地状态，不重新请求宿主）。 */
  private toggleTaskHistory(): void {
    this.taskHistoryExpanded = !this.taskHistoryExpanded;
    this.rebuildTaskRows();
  }

  /** 任务页子智能体行的左缩进：按嵌套层级递增，最多三层，避免深层把内容压得过窄。 */
  private taskDepthIndent(depth: number): number {
    const capped: number = depth > 3 ? 3 : depth;
    return 14 + capped * 12;
  }

  /** 同步我的页通用设置分组的懒加载行。 */
  private rebuildMeRows(): void {
    const groups: SettingGroup[] = this.generalGroups();
    const rows: MeRow[] = [];
    let sig: string = '';
    for (let i = 0; i < groups.length; i++) {
      const group: SettingGroup = groups[i];
      const last: boolean = i === groups.length - 1;
      const row: MeRow = {
        key: `me:general:${group.title}`,
        title: generalGroupLabel(group.title),
        iconKind: generalGroupIconKind(group.title),
        action: `general:${group.title}`,
        first: i === 0,
        last: last,
        gapAfter: last ? 16 : 0
      };
      rows.push(row);
      sig += `${row.key}|${row.title}|${row.iconKind}|${row.action}|${row.first ? '1' : '0'}|${row.last ? '1' : '0'}|${row.gapAfter};`;
    }
    const visible: boolean = rows.length > 0;
    if (this.meGeneralVisible !== visible) {
      this.meGeneralVisible = visible;
    }
    if (sig === this.meGeneralSig) {
      return;
    }
    this.meGeneralSig = sig;
    this.meGeneralSource.setData(rows);
  }

  /** 同步设置分组页的懒加载设置项行。 */
  private rebuildSettingRows(): void {
    const items: SettingItem[] = this.generalActiveItems();
    const rows: SettingRow[] = [];
    let sig: string = this.generalPage + '|';
    for (let i = 0; i < items.length; i++) {
      const item: SettingItem = items[i];
      const row: SettingRow = {
        key: `setting:${item.key}:${generalItemSummary(item)}:${item.userSet ? '1' : '0'}`,
        item: item,
        first: i === 0,
        last: i === items.length - 1
      };
      rows.push(row);
      sig += `${item.key}|${generalItemLabel(item)}|${generalItemSummary(item)}|${item.userSet ? '1' : '0'};`;
    }
    if (sig === this.settingRowSig) {
      return;
    }
    this.settingRowSig = sig;
    this.settingRowSource.setData(rows);
  }

  private onGeneralPageChanged(): void {
    this.rebuildSettingRows();
  }

  private cancelSessionSearchTimers(): void {
    if (this.sessionQueryTimer >= 0) {
      clearTimeout(this.sessionQueryTimer);
      this.sessionQueryTimer = -1;
    }
    if (this.sessionFocusTimer >= 0) {
      clearTimeout(this.sessionFocusTimer);
      this.sessionFocusTimer = -1;
    }
  }

  private applySessionQuery(query: string): void {
    if (this.appliedSessionQuery !== query) {
      this.appliedSessionQuery = query;
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    }
  }

  private onSessionQueryChanged(immediate: boolean = false): void {
    if (this.sessionQueryTimer >= 0) {
      clearTimeout(this.sessionQueryTimer);
      this.sessionQueryTimer = -1;
    }
    const query: string = this.sessionQuery.trim().toLowerCase();
    if (immediate || query.length === 0) {
      this.applySessionQuery(query);
    } else if (query !== this.appliedSessionQuery) {
      this.sessionQueryTimer = setTimeout((): void => {
        this.sessionQueryTimer = -1;
        if (this.sessionSearchOpen && this.tab === TAB_SESSIONS && !this.detailOpen) {
          this.applySessionQuery(query);
        }
      }, 120);
    }
  }

  private sessionSearching(): boolean {
    return this.appliedSessionQuery.length > 0;
  }

  private setShowArchived(value: boolean): void {
    if (this.showArchived === value) {
      return;
    }
    if (this.sessionsScroller !== undefined) {
      try {
        this.sessionsScroller.closeAllSwipeActions();
      } catch (_err) {}
    }
    this.showArchived = value;
    this.sessionGroupSource.setData(value ? this.archivedGroups : this.sessionGroups);
  }

  private activeSessionCount(): number {
    return this.activeSessionCountValue;
  }

  private archivedSessionCount(): number {
    return this.archivedSessionCountValue;
  }

  private readLocalHostWorkspaceFile(): string {
    try {
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      const path: string = `${ctx.filesDir}/dsh/home/host-ready.json`;
      if (!fs.accessSync(path)) {
        return '';
      }
      const parsed = JSON.parse(fs.readTextSync(path)) as Record<string, string>;
      return typeof parsed.workspace === 'string' ? parsed.workspace : '';
    } catch (e) {
      return '';
    }
  }

  private dshCoreVersion(): string {
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      const names: string[] = fs.listFileSync(`${ctx.filesDir}/dsh/cores`);
      const versions: string[] = [];
      for (let i = 0; i < names.length; i++) {
        const n: string = names[i];
        if (!n.endsWith('.staging') && !n.startsWith('.')) {
          versions.push(n);
        }
      }
      if (versions.length === 0) {
        return '（核心树为空）';
      }
      versions.sort();
      return versions[versions.length - 1];
    } catch (e) {
      return '（未知）';
    }
  }

  private async loadHosts(): Promise<void> {
    if (!this.hostClient.isConfigured()) {
      return;
    }
    // 单飞：激活/回前台/URL 变化可能同时触发多次主机列表请求，避免旧响应覆盖新状态。
    if (this.hostsInflight) {
      return;
    }
    this.hostsInflight = true;
    this.hostsLoading = true;
    try {
      const result = await this.hostClient.listHosts();
      if (result.ok) {
        this.hosts = result.hosts;
        this.localName = result.localName.length > 0 ? result.localName : '本机';
        this.hostsError = '';
      } else {
        this.hostsError = result.error;
      }
    } finally {
      this.hostsInflight = false;
      this.hostsLoading = false;
    }
  }

  /** 生成 SessionHub 可连接的目标：本机启动 URL，或带路径前缀的本机远端代理 URL */
  private connectUrlFor(hostId: string): string {
    if (hostId.length === 0) {
      return this.launchUrl;
    }
    const target = parseTarget(this.launchUrl);
    if (target === undefined) {
      return '';
    }
    const tokenPart: string = target.token !== undefined && target.token.length > 0
      ? `?token=${encodeURIComponent(target.token)}` : '';
    return `${target.address.origin}/__dshm_remote/${encodeURIComponent(hostId)}${tokenPart}`;
  }

  private hostNameOf(hostId: string): string {
    if (hostId.length === 0) {
      return this.localName.length > 0 ? this.localName : '本机';
    }
    for (let i = 0; i < this.hosts.length; i++) {
      if (this.hosts[i].id === hostId) {
        return this.hosts[i].name;
      }
    }
    return this.activeHostName.length > 0 ? this.activeHostName : '远端主机';
  }

  private activeHostLabel(): string {
    return this.hostNameOf(this.activeHostId);
  }

  private async startOrRefresh(force: boolean): Promise<void> {
    if (!this.active || this.launchUrl.length === 0) {
      return;
    }
    this.hostClient.configure(this.launchUrl);
    const hostId: string = this.activeHostId;
    const key: string = `${this.launchUrl}|${hostId}`;
    if (!force && key === this.connectedKey) {
      return;
    }
    this.connectedKey = key;
    const generation: number = ++this.connectGeneration;
    const url: string = this.connectUrlFor(hostId);
    if (url.length === 0) {
      this.notice = '无法解析本机启动地址';
      return;
    }
    this.connectBusy = true;
    this.notice = '';
    this.cancelSessionPressPrefetch();
    const hub: SessionHub = this.hub;
    await hub.disconnect();
    if (generation !== this.connectGeneration) {
      return;
    }
    hub.bindMobileHost(hostId);
    if (!hub.configure(url, this.hostNameOf(hostId))) {
      this.connectBusy = false;
      this.notice = 'Host 地址无法解析';
      return;
    }
    const ok: boolean = await hub.connect();
    if (generation !== this.connectGeneration) {
      return;
    }
    this.connectBusy = false;
    if (!ok) {
      const fresh: HubSnapshot = hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '连接 Host 失败';
      if (hostId.length > 0) {
        this.hostsError = this.notice;
        this.loadHosts().catch((_err: Object) => {});
      }
      return;
    }
    this.resolveNativeLaunch();
    this.refreshAccountHeader();
    const localWs: string = this.localWorkspacePath();
    if (this.activeHostId.length === 0 && localWs.length > 0
      && this.selectedWorkspacePath.length === 0) {
      this.hub.setDefaultWorkspace(localWs);
      this.hub.ensureWorkspace(localWs).catch((_err: Object) => {});
    } else if (this.selectedWorkspacePath.length > 0) {
      this.reconcileCachedWorkspaceWithHost();
    }
  }

  private isActiveHost(id: string): boolean {
    return hostIdValue(id) === this.activeHostId;
  }

  private openHostPicker(): void {
    this.hostPickerOpen = true;
    this.hostsError = '';
    this.loadHosts().then(() => this.detectHosts(false)).catch((_err: Object) => {});
  }

  /** 检测所有已配对远端主机是否在线；connectWhenOnline 为真时自动切换到在线主机 */
  private async detectHosts(connectWhenOnline: boolean): Promise<void> {
    if (this.hostsChecking || !this.hostClient.isConfigured()) {
      return;
    }
    this.hostsChecking = true;
    this.hostsError = '';
    try {
      await this.loadHosts();
      const targets: MobileHostInfo[] = this.hosts.slice();
      let onlineId: string = '';
      let onlineName: string = '';
      let lastError: string = '';
      for (let i = 0; i < targets.length; i++) {
        const h: MobileHostInfo = targets[i];
        const result = await this.hostClient.connectHost(h.id);
        if (result.ok) {
          if (result.hosts.length > 0) {
            this.hosts = result.hosts;
          }
          const status: string = result.host !== undefined ? result.host.status : 'online';
          if (status === 'online' || status.length === 0) {
            if (onlineId.length === 0 || h.id === this.activeHostId) {
              onlineId = h.id;
              onlineName = h.name;
            }
          }
        } else if (lastError.length === 0) {
          lastError = result.error;
        }
      }
      await this.loadHosts();
      if (onlineId.length > 0) {
        this.hostsError = '';
        if (connectWhenOnline) {
          if (onlineId === this.activeHostId) {
            this.notice = `主机「${onlineName}」在线`;
            this.startOrRefresh(true).catch((_err: Object) => {});
          } else {
            await this.selectHost(onlineId, onlineName, true);
          }
        } else {
          this.notice = `检测到在线主机：${onlineName}`;
        }
      } else if (targets.length > 0) {
        this.hostsError = lastError.length > 0 ? `远端主机均不可用：${lastError}` : '未检测到在线的远端主机';
        this.notice = this.hostsError;
      }
    } catch (e) {
      this.hostsError = `检测主机失败：${(e as Error).message}`;
    } finally {
      this.hostsChecking = false;
    }
  }

  private async selectHost(id: string, name: string, skipProbe: boolean = false): Promise<void> {
    if (this.connectBusy) {
      return;
    }
    const targetId: string = hostIdValue(id);
    if (targetId === this.activeHostId) {
      this.hostPickerOpen = false;
      return;
    }
    this.connectBusy = true;
    this.hostsError = '';
    this.notice = '';
    try {
      if (targetId.length > 0) {
        let status: string = '';
        for (let i = 0; i < this.hosts.length; i++) {
          if (this.hosts[i].id === targetId) {
            status = this.hosts[i].status;
            break;
          }
        }
        if (!skipProbe || status !== 'online') {
          this.notice = `正在检测「${name}」是否在线…`;
          const result = await this.hostClient.connectHost(targetId);
          if (!result.ok) {
            this.connectBusy = false;
            this.hostsError = `主机「${name}」连接失败：${result.error}`;
            this.notice = this.hostsError;
            this.loadHosts().catch((_err: Object) => {});
            return;
          }
          if (result.hosts.length > 0) {
            this.hosts = result.hosts;
          }
          const onlineStatus: string = result.host !== undefined ? result.host.status : 'online';
          if (onlineStatus.length > 0 && onlineStatus !== 'online') {
            this.connectBusy = false;
            this.hostsError = `主机「${name}」当前离线（${hostStatusLabel(onlineStatus)}）`;
            this.notice = this.hostsError;
            this.loadHosts().catch((_err: Object) => {});
            return;
          }
        }
      }
      this.connectBusy = false;
      const targetName: string = targetId.length === 0
        ? (this.localName.length > 0 ? this.localName : '本机') : name;
      AppStorage.setOrCreate<string>(KEY_ACTIVE_HOST_ID, targetId);
      AppStorage.setOrCreate<string>(KEY_ACTIVE_HOST_NAME, targetName);
      this.hostPickerOpen = false;
      this.notice = '';
      this.prefs.saveActiveHost(targetId, targetName).catch((_err: Object) => {});
    } catch (e) {
      this.connectBusy = false;
      this.hostsError = `切换主机失败：${(e as Error).message}`;
      this.notice = this.hostsError;
    }
  }

  private async switchStyle(style: string): Promise<void> {
    if (this.switching) {
      return;
    }
    this.switching = true;
    this.onSwitchStyle(style);
    this.switching = false;
  }

  private openWorkspaceGroup(group: SessionGroup, archived: boolean): void {
    this.openedGroupCwd = group.cwd;
    this.openedGroupArchived = archived;
    this.showSheet('workspaceSessions');
  }

  private openedGroupSessions(): SessionListItem[] {
    const key: string = `${this.groupsVersion}|${this.openedGroupArchived ? '1' : '0'}|${this.openedGroupCwd}`;
    if (key === this.openedGroupCacheKey) {
      return this.openedGroupCache;
    }
    const groups: SessionGroup[] = this.openedGroupArchived ? this.archivedGroups : this.sessionGroups;
    let found: SessionListItem[] = [];
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].cwd === this.openedGroupCwd) {
        found = groups[i].sessions;
        break;
      }
    }
    this.openedGroupCacheKey = key;
    this.openedGroupCache = found;
    return found;
  }

  private openedGroupLabel(): string {
    const groups: SessionGroup[] = this.openedGroupArchived ? this.archivedGroups : this.sessionGroups;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].cwd === this.openedGroupCwd) {
        return groups[i].label;
      }
    }
    return this.workspaceTitleFor(this.openedGroupCwd);
  }

  /** 进入会话详情前的公共状态复位（普通会话与子智能体会话共用）。 */
  private beginDetailOpen(fromTasks: boolean): void {
    this.cancelComposerFocusRestore();
    this.homeComposerFocused = false;
    this.conversationComposerFocused = false;
    if (this.dictation !== undefined || this.dictationActive() || this.dictationPermissionBusy
      || this.dictationPermissionHome) {
      this.cancelDictation();
    }
    this.pendingNativeLaunch = undefined;
    if (this.readingEntryId.length > 0 || this.readTimer >= 0) {
      this.stopReadAloud();
    }
    const replacing: boolean = this.detailOpen;
    this.detailScrollFrame = undefined;
    if (!replacing) {
      this.detailComposerHeight = 0;
    }
    this.detailScrolling = false;
    // 已挂载时 applySnapshot 已同步行，只有新挂载才需要初始化数据源。
    if (!replacing) {
      this.rebuildConversationRows();
    }
    const entries: ConversationEntry[] = this.conversationEntries();
    const tail: string = entries.length > 0 ? entries[entries.length - 1].key : '';
    this.detailScrollKey = `${this.snap.selectedSessionId}:${tail}`;
    this.detailAtBottom = true;
    this.detailHasNew = false;
    this.tab = fromTasks ? TAB_TASKS : TAB_SESSIONS;
    this.detailOpen = true;
    if (replacing) {
      this.scrollConversationToBottom();
    }
    this.notice = '';
    if (this.featureSheetVisible || this.sheet.length > 0) {
      if (this.featureSheetVisible) {
        this.sheetDismissing = true;
      }
      this.featureSheetVisible = false;
      this.resetSheetState();
    }
  }

  private openSession(item: SessionListItem, fromTasks: boolean = false): void {
    this.clearSessionPressTimers();
    this.pressPrefetchTarget = '';
    this.pressPrefetchCancelled = false;
    const selected: Promise<void> = this.hub.selectSession(item.id);
    // 预读已在 selectSession 内同步消费；这里只清理未被点击消费的残留，不影响正常回退。
    this.hub.cancelPressPrefetch();
    this.showSelectedConversation(item.id, fromTasks, selected);
  }

  private showSelectedConversation(id: string, fromTasks: boolean, selected: Promise<void>): void {
    // Hub 在首次 await 前发布目标会话。取消尚未合并的旧快照，首帧不绘制上一个会话。
    this.flushSnapshotNow();
    if (this.snap.selectedSessionId === id) {
      this.beginDetailOpen(fromTasks);
    }
    selected.then((): void => {
      if (this.detailOpen && this.hub.snapshot().selectedSessionId === id) {
        this.hub.refreshGoal().catch((_err: Object) => {});
      }
    }).catch((_err: Object) => {});
  }

  /** 打开子智能体会话：走 subagent 追流地址（父会话 id + 子会话 id + 模式）。 */
  private openSubagentSession(row: TaskRow): void {
    const childId: string = row.subagentId;
    const parentId: string = row.parentId;
    if (childId.length === 0 || parentId.length === 0) {
      return;
    }
    if (row.subagentMode === 'external') {
      this.openSubagentParentById(parentId);
      return;
    }
    const selected: Promise<void> = this.hub.selectSubagent(parentId, childId, row.subagentMode);
    this.showSelectedConversation(childId, true, selected);
  }

  private async newSession(): Promise<void> {
    this.openNewSessionSheet();
  }

  private openNewSessionSheet(): void {
    this.notice = '';
    const def = this.snap.defaultSelection;
    if (this.currentModelProvider.length > 0 && this.currentModelId.length > 0) {
      this.newModelProvider = this.currentModelProvider;
      this.newModelId = this.currentModelId;
      this.newModelEffort = this.currentModelEffort;
      this.newModelName = this.currentModelName.length > 0 ? this.currentModelName : this.currentModelId;
    } else {
      this.newModelProvider = def === undefined ? '' : def.provider;
      this.newModelId = def === undefined ? '' : def.modelId;
      this.newModelEffort = def === undefined ? '' : def.effort;
      this.newModelName = this.newModelId.length > 0 ? this.newModelId : '';
    }
    for (let i = 0; i < this.snap.models.length; i++) {
      const m: ModelOption = this.snap.models[i];
      if (m.provider === this.newModelProvider && m.modelId === this.newModelId) {
        this.newModelName = m.modelName.length > 0 ? m.modelName : m.modelId;
        break;
      }
    }
    this.newSessionPage = '';
    this.resetNewSessionBottomFlip();
    this.clearPermissionSheetState();
    this.showSheet('new');
  }

  private pickNewSessionModel(model: ModelOption): void {
    this.newModelProvider = model.provider;
    this.newModelId = model.modelId;
    this.newModelName = model.modelName.length > 0 ? model.modelName : model.modelId;
    this.newModelEffort = model.defaultEffort.length > 0
      ? model.defaultEffort : (model.efforts.length > 0 ? model.efforts[0] : '');
    this.newSessionPage = '';
  }

  /** 新建会话根页三项设置进入各自子页（与配对/模型等浮窗子页共用同一套滑入与返回动画）。 */
  private openNewSessionPage(page: string): void {
    if (page === 'workspace') {
      this.workspaceNote = '';
      this.workspacePicking = false;
      this.notice = '';
      this.hub.refreshWorkspaceRegistry();
      this.hub.refreshSessions().catch((_err: Object) => {});
      this.newSessionPage = 'workspace';
      return;
    }
    if (page === 'model') {
      this.notice = '';
      this.newSessionPage = 'model';
      return;
    }
    if (page === 'permission') {
      this.clearPermissionSheetState();
      this.permissionTarget = 'new';
      this.permissionDraft = this.permissionCurrentFor('new');
      this.notice = '';
      this.hub.refreshPermissionCatalog().catch((_err: Object) => {});
      this.hub.refreshSettings().catch((_err: Object) => {});
      this.newSessionPage = 'permission';
    }
  }

  private backNewSessionPage(): void {
    if (this.newSessionPage === 'permission') {
      if (this.permissionConfirmOpen) {
        this.cancelPermissionConfirm();
        return;
      }
      this.clearPermissionSheetState();
    }
    if (this.newSessionPage === 'workspace') {
      this.workspacePicking = false;
      this.workspaceNote = '';
    }
    this.newSessionPage = '';
  }

  private onNewSessionPageChanged(): void {
    if (this.sheet !== 'new') {
      this.resetNewSessionBottomFlip();
      return;
    }
    this.syncNewSessionBottomFace();
  }

  private resetNewSessionBottomFlip(): void {
    this.bottomFlipToken++;
    if (this.bottomFlipTimer >= 0) {
      clearTimeout(this.bottomFlipTimer);
      this.bottomFlipTimer = -1;
    }
    this.bottomFace = '';
    this.bottomAngle = 0;
    this.bottomScale = 1;
    this.bottomOpacity = 1;
    this.bottomOffsetY = 0;
    this.bottomFlipping = false;
  }

  private animateBottom(angle: number, scale: number, opacity: number, offsetY: number,
    duration: number, curve: Curve): void {
    this.getUIContext().animateTo({ duration: duration, curve: curve }, () => {
      this.bottomAngle = angle;
      this.bottomScale = scale;
      this.bottomOpacity = opacity;
      this.bottomOffsetY = offsetY;
    });
  }

  /** 进入工作空间子页与从任意子页退回根页时使用 3D 翻转；进入模型、权限子页仍用正常淡出。 */
  private syncNewSessionBottomFace(): void {
    const target: string = this.newSessionPage === ''
      ? '' : (this.newSessionPage === 'workspace' ? 'workspace' : 'none');
    this.bottomFlipToken++;
    const token: number = this.bottomFlipToken;
    if (this.bottomFlipTimer >= 0) {
      clearTimeout(this.bottomFlipTimer);
      this.bottomFlipTimer = -1;
    }
    if (target === this.bottomFace) {
      this.bottomFlipping = false;
      this.animateBottom(0, 1, 1, 0, 160, Curve.EaseOut);
      return;
    }
    if (this.bottomFace === 'none') {
      this.bottomFace = target;
      if (target === '') {
        this.bottomAngle = -54;
        this.bottomScale = 0.93;
        this.bottomOpacity = 0;
        this.bottomOffsetY = 0;
        this.bottomFlipping = true;
        this.animateBottom(0, 1, 1, 0, 200, Curve.EaseOut);
        this.bottomFlipTimer = setTimeout((): void => {
          this.bottomFlipTimer = -1;
          if (token === this.bottomFlipToken) {
            this.bottomFlipping = false;
          }
        }, 210);
        return;
      }
      this.bottomAngle = 0;
      this.bottomScale = 1;
      this.bottomOpacity = 0;
      this.bottomOffsetY = 8;
      this.bottomFlipping = true;
      this.animateBottom(0, 1, 1, 0, 240, Curve.EaseOut);
      this.bottomFlipTimer = setTimeout((): void => {
        this.bottomFlipTimer = -1;
        if (token === this.bottomFlipToken) {
          this.bottomFlipping = false;
        }
      }, 250);
      return;
    }
    const enteringWorkspace: boolean = this.bottomFace === '' && target === 'workspace';
    const returningRoot: boolean = this.bottomFace === 'workspace' && target === '';
    if (enteringWorkspace || returningRoot) {
      const outAngle: number = enteringWorkspace ? -54 : 54;
      this.bottomFlipping = true;
      this.animateBottom(outAngle, 0.93, 0, 0, 110, Curve.EaseIn);
      this.bottomFlipTimer = setTimeout((): void => {
        this.bottomFlipTimer = -1;
        if (token !== this.bottomFlipToken) {
          return;
        }
        this.bottomFace = target;
        this.bottomAngle = -outAngle;
        this.bottomScale = 0.93;
        this.bottomOpacity = 0;
        this.bottomOffsetY = 0;
        this.animateBottom(0, 1, 1, 0, 190, Curve.EaseOut);
        this.bottomFlipTimer = setTimeout((): void => {
          this.bottomFlipTimer = -1;
          if (token === this.bottomFlipToken) {
            this.bottomFlipping = false;
          }
        }, 200);
      }, 110);
      return;
    }
    this.bottomFlipping = true;
    this.animateBottom(0, 1, 0, 8, 130, Curve.EaseIn);
    this.bottomFlipTimer = setTimeout((): void => {
      this.bottomFlipTimer = -1;
      if (token !== this.bottomFlipToken) {
        return;
      }
      this.bottomFace = target;
      if (target === 'none') {
        this.bottomAngle = 0;
        this.bottomScale = 1;
        this.bottomOpacity = 1;
        this.bottomOffsetY = 0;
        this.bottomFlipping = false;
        return;
      }
      this.bottomAngle = 0;
      this.bottomScale = 1;
      this.bottomOpacity = 0;
      this.bottomOffsetY = 8;
      this.animateBottom(0, 1, 1, 0, 220, Curve.EaseOut);
      this.bottomFlipTimer = setTimeout((): void => {
        this.bottomFlipTimer = -1;
        if (token === this.bottomFlipToken) {
          this.bottomFlipping = false;
        }
      }, 230);
    }, 130);
  }

  /** 模型设置底栏当前应展示的面：'add' 添加模型，'default' 设为默认，'' 无底部操作。 */
  private modelFlowFaceTarget(): string {
    if (this.modelsAddBottomActive()) {
      return 'add';
    }
    if (this.modelDefaultBottomActive()) {
      return 'default';
    }
    return '';
  }

  /** 翻转过程中按状态机当前面渲染，其余时间直接跟随最新目标面。 */
  private modelFlowShowingFace(): string {
    if (this.modelFlowFlipping) {
      return this.modelFlowFace;
    }
    const target: string = this.modelFlowFaceTarget();
    return target.length > 0 ? target : this.modelFlowFace;
  }

  private resetModelFlowBottomFlip(): void {
    this.modelFlowFlipToken++;
    if (this.modelFlowFlipTimer >= 0) {
      clearTimeout(this.modelFlowFlipTimer);
      this.modelFlowFlipTimer = -1;
    }
    this.modelFlowFace = '';
    this.modelFlowAngle = 0;
    this.modelFlowScale = 1;
    this.modelFlowOpacity = 1;
    this.modelFlowOffsetY = 0;
    this.modelFlowFlipping = false;
  }

  private cancelModelFlowFlip(): void {
    this.modelFlowFlipToken++;
    if (this.modelFlowFlipTimer >= 0) {
      clearTimeout(this.modelFlowFlipTimer);
      this.modelFlowFlipTimer = -1;
    }
    this.modelFlowAngle = 0;
    this.modelFlowScale = 1;
    this.modelFlowOpacity = 1;
    this.modelFlowOffsetY = 0;
    this.modelFlowFlipping = false;
  }

  private animateModelFlow(angle: number, scale: number, opacity: number, offsetY: number,
    duration: number, curve: Curve): void {
    this.getUIContext().animateTo({ duration: duration, curve: curve }, () => {
      this.modelFlowAngle = angle;
      this.modelFlowScale = scale;
      this.modelFlowOpacity = opacity;
      this.modelFlowOffsetY = offsetY;
    });
  }

  /** 模型设置首页与默认模型子页之间的底部操作交接使用 3D 翻转，返回时反向。 */
  private onModelFlowSheetChanged(): void {
    if (this.sheet !== 'modelsettings' && this.sheet !== 'model') {
      this.resetModelFlowBottomFlip();
      return;
    }
    const target: string = this.modelFlowFaceTarget();
    if (target.length === 0) {
      // 新页面不展示底部操作（如默认模型先落到列表页）：按钮卸载并复位变换。
      this.cancelModelFlowFlip();
      return;
    }
    const from: string = this.modelFlowFace;
    if (from.length === 0 || from === target) {
      this.cancelModelFlowFlip();
      this.modelFlowFace = target;
      return;
    }
    const enteringDefault: boolean = from === 'add' && target === 'default';
    const outAngle: number = enteringDefault ? -54 : 54;
    this.modelFlowFlipToken++;
    const token: number = this.modelFlowFlipToken;
    if (this.modelFlowFlipTimer >= 0) {
      clearTimeout(this.modelFlowFlipTimer);
      this.modelFlowFlipTimer = -1;
    }
    this.modelFlowFace = from;
    this.modelFlowFlipping = true;
    this.animateModelFlow(outAngle, 0.93, 0, 0, 110, Curve.EaseIn);
    this.modelFlowFlipTimer = setTimeout((): void => {
      this.modelFlowFlipTimer = -1;
      if (token !== this.modelFlowFlipToken) {
        return;
      }
      this.modelFlowFace = target;
      this.modelFlowAngle = -outAngle;
      this.modelFlowScale = 0.93;
      this.modelFlowOpacity = 0;
      this.modelFlowOffsetY = 0;
      this.animateModelFlow(0, 1, 1, 0, 190, Curve.EaseOut);
      this.modelFlowFlipTimer = setTimeout((): void => {
        this.modelFlowFlipTimer = -1;
        if (token === this.modelFlowFlipToken) {
          this.modelFlowFlipping = false;
        }
      }, 200);
    }, 110);
  }

  /** 子页内部列表/模型草稿变化时静默同步当前面，不触发翻转。 */
  private onModelFlowStateChanged(): void {
    if (this.sheet !== 'modelsettings' && this.sheet !== 'model') {
      return;
    }
    if (this.modelFlowFlipping) {
      return;
    }
    const target: string = this.modelFlowFaceTarget();
    if (target.length > 0) {
      this.modelFlowFace = target;
    }
  }

  private newSessionWorkspaceSummary(): string {
    return this.selectedWorkspacePath.length > 0 ? this.workspaceLabel() : '默认工作区';
  }

  private newSessionModelSummary(): string {
    if (this.newModelName.length > 0) {
      return this.newModelName;
    }
    return this.newModelId.length > 0 ? this.newModelId : 'Host 默认模型';
  }

  private newSessionPermissionSummary(): string {
    const value: string = this.permissionCurrentFor('new');
    if (value.length === 0) {
      return '工作区内修改';
    }
    return this.permissionLabelForTarget(value, 'default');
  }

  private newSessionSummaryFor(page: string): string {
    if (page === 'workspace') {
      return this.newSessionWorkspaceSummary();
    }
    if (page === 'model') {
      return this.newSessionModelSummary();
    }
    return this.newSessionPermissionSummary();
  }

  private async confirmNewSession(): Promise<void> {
    if (this.creatingSession) {
      return;
    }
    this.creatingSession = true;
    this.notice = '';
    try {
      const workspaceReady: boolean = await this.prepareWorkspaceForNewSession();
      if (!workspaceReady) {
        return;
      }
      const pendingPreset: string = this.newPermissionPreset;
      const id: string | undefined = await this.hub.createSession();
      if (id === undefined) {
        const fresh: HubSnapshot = this.hub.snapshot();
        this.notice = fresh.lastError.length > 0 ? fresh.lastError : '新建会话失败';
        return;
      }
      if (pendingPreset.length > 0) {
        this.newPermissionPreset = '';
      }
      if (this.newModelProvider.length > 0 && this.newModelId.length > 0) {
        await this.hub.selectSessionModel(this.newModelProvider, this.newModelId, this.newModelEffort);
      }
      this.scheduleCreatedSessionPermission(id, pendingPreset);
      this.closeSheet();
      this.flushSnapshotNow();
      this.beginDetailOpen(false);
    } finally {
      this.creatingSession = false;
    }
  }

  /** 从本端 host-ready.json 读取沙箱默认工作区（AppStorage 未及时发布时的兜底） */
  private localWorkspacePath(): string {
    if (this.localHostWorkspace.length > 0) {
      return this.localHostWorkspace;
    }
    if (!this.cachedLocalWorkspaceRead) {
      this.cachedLocalWorkspace = this.readLocalHostWorkspaceFile();
      this.cachedLocalWorkspaceRead = true;
    }
    return this.cachedLocalWorkspace;
  }

  private pickerWorkspaceRows(): WorkspaceRow[] {
    const out: WorkspaceRow[] = [];
    const localPath: string = this.localWorkspacePath();
    const localKey: string = this.activeHostId.length === 0 && localPath.length > 0
      ? pathKey(localPath) : '';
    for (let i = 0; i < this.snap.workspaceRows.length; i++) {
      const row: WorkspaceRow = this.snap.workspaceRows[i];
      if (localKey.length > 0 && pathKey(row.path) === localKey) {
        continue;
      }
      out.push(row);
    }
    return out;
  }

  /**
   * 建会话前准备有效工作区：本机优先使用 Host 沙箱默认目录并注册，
   * 避免 Host 回落到工作目录 / 被 DSHM 访问围栏拒绝；远端主机保留其自身默认工作区。
   */
  private async prepareWorkspaceForNewSession(): Promise<boolean> {
    if (this.selectedWorkspacePath.length > 0) {
      this.hub.setDefaultWorkspace(this.selectedWorkspacePath);
      const note: string = await this.hub.ensureWorkspace(this.selectedWorkspacePath);
      if (note.indexOf('工作区已') !== 0) {
        this.notice = note;
        return false;
      }
      return true;
    }
    if (this.activeHostId.length === 0) {
      let path: string = this.localWorkspacePath();
      if (path.length === 0) {
        const rows: WorkspaceRow[] = this.pickerWorkspaceRows();
        if (rows.length > 0) {
          path = rows[0].path;
        }
      }
      if (path.length === 0) {
        this.hub.clearWorkspaceSelection();
        this.notice = '未找到可用的默认工作区，请先打开「工作空间」选择或创建目录。';
        return false;
      }
      this.hub.setDefaultWorkspace(path);
      const note: string = await this.hub.ensureWorkspace(path);
      if (note.indexOf('工作区已') !== 0) {
        this.notice = '默认工作区准备失败：' + note;
        return false;
      }
      return true;
    }
    this.hub.clearWorkspaceSelection();
    this.hub.setDefaultWorkspace('');
    return true;
  }

  private workspaceLabel(): string {
    if (this.selectedWorkspacePath.length === 0) {
      const localPath: string = this.localWorkspacePath();
      if (this.activeHostId.length === 0 && localPath.length > 0) {
        return '应用专属目录';
      }
      return '工作空间';
    }
    for (let i = 0; i < this.snap.workspaceRows.length; i++) {
      const row: WorkspaceRow = this.snap.workspaceRows[i];
      if (row.path === this.selectedWorkspacePath && row.title.length > 0) {
        return row.title;
      }
    }
    if (this.cachedWorkspaceName.length > 0) {
      return this.cachedWorkspaceName;
    }
    const fallbackName: string = workspaceTail(this.selectedWorkspacePath);
    return fallbackName.length > 0 ? fallbackName : this.selectedWorkspacePath;
  }

  private openWorkspaceSheet(): void {
    this.workspaceNote = '';
    this.workspacePicking = false;
    this.notice = '';
    this.hub.refreshWorkspaceRegistry();
    this.hub.refreshSessions().catch((_err: Object) => {});
    this.showSheet('workspace');
  }

  private selectDefaultWorkspace(): void {
    this.hub.clearWorkspaceSelection();
    this.hub.setDefaultWorkspace('');
    this.selectedWorkspaceId = '';
    this.selectedWorkspacePath = '';
    this.cachedWorkspaceName = '';
    this.workspaceNote = '';
    if (this.mobileCacheHydrated) {
      this.persistMobileDefaultsCache();
    }
    if (this.sheet === 'new') {
      this.newSessionPage = '';
      return;
    }
    this.closeSheet();
  }

  private async chooseWorkspaceRow(row: WorkspaceRow): Promise<void> {
    if (this.workspacePicking) {
      return;
    }
    this.workspacePicking = true;
    this.workspaceNote = `正在选择工作空间：${row.path}`;
    try {
      this.hub.setDefaultWorkspace(row.path);
      const note: string = await this.hub.ensureWorkspace(row.path);
      if (note.indexOf('工作区已') === 0) {
        this.selectedWorkspaceId = row.id;
        this.selectedWorkspacePath = row.path;
        this.cachedWorkspaceName = row.title.length > 0 ? row.title : workspaceTail(row.path);
        this.persistMobileDefaultsCache();
        this.workspaceNote = '';
        if (this.sheet === 'new') {
          this.newSessionPage = '';
        } else {
          this.closeSheet();
        }
      } else {
        this.workspaceNote = note;
      }
    } catch (e) {
      this.workspaceNote = `选择工作空间失败：${(e as Error).message}`;
    } finally {
      this.workspacePicking = false;
    }
  }

  private async pickNewWorkspace(): Promise<void> {
    if (this.workspacePicking) {
      return;
    }
    this.workspacePicking = true;
    this.workspaceNote = '正在打开文件夹选择器…';
    try {
      const picked: PickedFolder = await pickFolder(getContext(this) as common.UIAbilityContext);
      if (picked.outcome === PickOutcome.CANCELLED) {
        this.workspaceNote = '已取消选择文件夹';
        return;
      }
      if (picked.outcome !== PickOutcome.PICKED || picked.path.length === 0) {
        this.workspaceNote = picked.reason.length > 0 ? picked.reason : '未能取得所选文件夹路径';
        return;
      }
      const path: string = picked.path;
      this.hub.setDefaultWorkspace(path);
      const note: string = await this.hub.ensureWorkspace(path);
      if (note.indexOf('工作区已') !== 0) {
        this.workspaceNote = note;
        return;
      }
      this.selectedWorkspaceId = '';
      this.selectedWorkspacePath = path;
      this.cachedWorkspaceName = workspaceTail(path);
      for (let i: number = 0; i < this.snap.workspaceRows.length; i++) {
        const row: WorkspaceRow = this.snap.workspaceRows[i];
        if (row.path === path) {
          this.selectedWorkspaceId = row.id;
          if (row.title.length > 0) {
            this.cachedWorkspaceName = row.title;
          }
          break;
        }
      }
      this.persistMobileDefaultsCache();
      this.hub.refreshWorkspaceRegistry();
      this.hub.refreshSessions().catch((_err: Object) => {});
      if (this.sheet === 'new') {
        this.workspaceNote = '';
        this.newSessionPage = '';
      } else {
        this.workspaceNote = picked.reason.length > 0 ? `${note}；${picked.reason}` : note;
      }
    } catch (e) {
      this.workspaceNote = `创建工作空间失败：${(e as Error).message}`;
    } finally {
      this.workspacePicking = false;
    }
  }

  private async archiveCurrentSession(): Promise<void> {
    const sid: string = this.snap.selectedSessionId;
    if (sid.length === 0) {
      return;
    }
    let title: string = this.snap.selectedTitle.length > 0 ? this.snap.selectedTitle : '当前会话';
    for (let i: number = 0; i < this.snap.sessions.length; i++) {
      if (this.snap.sessions[i].id === sid) {
        title = sessionTitle(this.snap.sessions[i]);
        break;
      }
    }
    const note: ActionNotice = await this.hub.archiveSession(sid);
    if (note.code === 'session.archived') {
      this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
      if (this.pendingArchivedIds.indexOf(sid) < 0) {
        this.pendingArchivedIds = this.pendingArchivedIds.concat([sid]);
      }
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
      this.detailOpen = false;
      this.notice = '';
      this.showArchiveUndoToast(sid, title);
    } else {
      const reason: string = note.params['reason'] ?? note.code;
      this.notice = `归档失败：${reason}`;
    }
  }

  private async saveCredential(): Promise<void> {
    if (this.credentialBusy || this.credentialEditing.length === 0) {
      return;
    }
    const ref: string = this.credentialEditing;
    const value: string = this.credentialDraft;
    this.credentialBusy = true;
    const result: CredentialWriteResult = await this.hub.setCredential(ref, value);
    this.credentialBusy = false;
    this.credentialNote = result.message;
    if (result.ok) {
      this.credentialDraft = '';
      this.credentialEditing = '';
    }
  }

  private async clearCredential(ref: string): Promise<void> {
    if (this.credentialBusy) {
      return;
    }
    this.credentialBusy = true;
    const result: CredentialWriteResult = await this.hub.unsetCredential(ref);
    this.credentialBusy = false;
    this.credentialNote = result.message;
  }

  private async deletePreset(id: string): Promise<void> {
    const note: ActionNotice = await this.hub.deleteAgentPreset(id);
    if (note.code !== 'agentPreset.deleted' && note.code !== 'preset.deleted') {
      if (note.code !== 'preset.delete.ok') {
        const reason: string = note.params['reason'] ?? '';
        if (reason.length > 0) {
          this.notice = `删除预设失败：${reason}`;
        }
      }
    }
  }

  private bindComposerHost(): void {
    if (this.composerHost !== this.activeHostId) {
      this.cancelComposerFocusRestore();
      this.homeComposerFocused = false;
      this.conversationComposerFocused = false;
      if (this.dictation !== undefined || this.dictationPermissionBusy || this.dictationPermissionHome) {
        this.cancelDictation();
      }
      this.homeDrafts.set(this.composerHost, this.homeInput);
      this.composerHost = this.activeHostId;
      this.homeInput = this.homeDrafts.get(this.composerHost) ?? new MobileHomeDraft();
      this.homeDrafts.delete(this.composerHost);
      this.homeGoalDraft = '';
      this.newPermissionPreset = '';
      this.detailOpen = false;
      this.locallyStartedSessions = [];
      this.selectComposer('');
    }
  }

  private selectComposer(id: string): void {
    const key: string = this.composerHost.length + ':' + this.composerHost + ':' + id;
    if (this.composerKey === key) {
      return;
    }
    this.cancelComposerFocusRestore();
    if (this.dictation !== undefined || this.dictationPermissionBusy) {
      this.cancelDictation();
    }
    if (this.composerKey.length > 0 && this.sessionInput.text.length > 0) {
      this.sessionDrafts.set(this.composerKey, this.sessionInput);
    }
    if (this.expandedReasons.length > 0) {
      this.expandedReasons = [];
    }
    if (this.expandedTools.length > 0) {
      this.expandedTools = [];
    }
    this.composerKey = key;
    this.composerSession = id;
    this.sessionInput = this.sessionDrafts.get(key) ?? new MobileTextDraft();
    this.sessionDrafts.delete(key);
    this.syncEditor();
  }

  private syncEditor(): void {
    this.sessionHasText = this.sessionInput.text.trim().length > 0;
    this.editorRevision++;
  }

  private editSessionInput(text: string): void {
    if (this.dictation !== undefined && this.dictationActive() && !this.dictationTargetHome) {
      if (text === this.dictationPreview) {
        return;
      }
      // 用户在听写期间手动编辑：取消听写并保留用户输入，避免合并冲突覆盖草稿。
      this.cancelDictation();
    }
    this.sessionInput.edit(text);
    const ready: boolean = text.trim().length > 0;
    if (this.sessionHasText !== ready) {
      this.sessionHasText = ready;
    }
  }

  /** 首页输入框回流：听写中忽略预览回流；用户主动编辑则取消听写并保留其输入与附件。 */
  private editHomeInput(text: string): void {
    if (this.homeDictationActive()) {
      if (text === this.dictationPreview) {
        this.homeDraftEchoPending = false;
        this.homeDraftEchoText = '';
        return;
      }
      this.cancelDictation();
    }
    if (this.homeDraftEchoPending && text === this.homeDraftEchoText) {
      this.homeDraftEchoPending = false;
      this.homeDraftEchoText = '';
      return;
    }
    this.homeDraftEchoPending = false;
    this.homeDraftEchoText = '';
    if (this.homeInput.text !== text) {
      this.homeInput.text = text;
    }
    this.homeInput.markEdited();
  }

  private acknowledgeSessionInput(input: MobileTextDraft, version: number): void {
    if (input.acknowledge(version) && input === this.sessionInput) {
      this.syncEditor();
    }
  }

  private async sendDraft(): Promise<void> {
    if (this.dictation !== undefined && this.dictationActive()) {
      return;
    }
    const input: MobileTextDraft = this.sessionInput;
    const text: string = input.text.trim();
    const version: number = input.version;
    const sendHost: string = this.composerHost;
    const sid: string = this.composerSession;
    const pendingAttachments: PendingAttachment[] = this.hub.snapshot().attachments.slice();
    const hasAttachments: boolean = pendingAttachments.length > 0;
    if ((!text && !hasAttachments) || !sid || this.sending || this.attachBusy || this.connectBusy ||
      sid !== this.snap.selectedSessionId || sid !== this.hub.snapshot().selectedSessionId) {
      return;
    }
    this.sending = true;
    this.notice = '';
    try {
      if (text.length > 0) {
        const command: CommandCandidate | undefined = this.findCommandForText(text);
        if (command !== undefined) {
          const note: ActionNotice = await this.hub.executeCommand(text);
          const err: string = actionError(note, ['command.executed']);
          if (err.length === 0) {
            this.acknowledgeSessionInput(input, version);
          } else if (this.sessionInput === input) {
            this.notice = `命令执行失败：${err}`;
          }
          return;
        }
      }
      const attachments: string = pendingAttachments.map((file: PendingAttachment): string => file.receiptId).join('|');
      const promptText: string = text.length > 0 ? text : '请查看附件';
      const ok: boolean = await this.hub.sendPrompt(promptText, this.busySendSteers(), input.promptId(this.hub, attachments));
      if (ok || this.hub.promptWasQueuedOffline()) {
        this.acknowledgeSessionInput(input, version);
        if (this.composerHost === sendHost && this.locallyStartedSessions && this.locallyStartedSessions.indexOf(sid) < 0) {
          this.locallyStartedSessions.push(sid);
        }
      }
      if (!ok && this.sessionInput === input) {
        this.showSendFailure();
      }
    } catch (err) {
      if (this.sessionInput === input) {
        this.showSendFailure();
      }
    } finally {
      this.sending = false;
    }
  }

  private showSendFailure(): void {
    const error: string = this.hub.snapshot().lastError;
    this.notice = error.length > 0 ? error : localized(getContext(this), $r('app.string.mobile_send_failed'));
  }

  private stillSendingHome(input: MobileHomeDraft, generation: number, id: string): boolean {
    if (this.active && generation === this.connectGeneration && input === this.homeInput &&
      this.activeHostId === this.composerHost && this.hub.snapshot().selectedSessionId === id) {
      return true;
    }
    if (input === this.homeInput) {
      this.notice = localized(getContext(this), $r('app.string.mobile_target_changed'));
    }
    return false;
  }

  private async quickSend(): Promise<void> {
    if ((this.dictation !== undefined && this.dictationActive()) || !this.homeCanSend()) {
      return;
    }
    this.sending = true;
    this.notice = '';
    const input: MobileHomeDraft = this.homeInput;
    try {
      await this.submitHome(input, this.connectGeneration);
    } catch (err) {
      if (this.homeInput === input) {
        this.showSendFailure();
      }
    } finally {
      this.sending = false;
    }
  }

  private async submitHome(input: MobileHomeDraft, generation: number): Promise<void> {
    const version: number = input.version;
    const text: string = input.text.trim();
    const files: PickedFile[] = input.files.slice();
    const requestId: string = input.promptId(this.hub);
    const preset: string = this.newPermissionPreset;
    const provider: string = this.currentModelProvider;
    const model: string = this.currentModelId;
    const effort: string = this.currentModelEffort;
    const initial: string = this.hub.snapshot().selectedSessionId;
    const workspace: string = this.selectedWorkspacePath;
    const goal: string = input.goal.trim();
    const plan: boolean = input.plan;
    // 同一个首页草稿的重试继续使用原会话。更换工作区或已生效的目标时重新创建。
    let id: string = input.retrySession;
    if (!id || id !== initial || input.workspace !== workspace || input.appliedGoal !== '' && input.appliedGoal !== goal ||
      input.appliedPlan && !plan || input.appliedPreset !== '' && input.appliedPreset !== preset) {
      if (!await this.prepareWorkspaceForNewSession() || !this.stillSendingHome(input, generation, initial)) {
        return;
      }
      const created: string | undefined = await this.hub.createSession();
      if (!created) {
        if (this.homeInput === input) {
          this.showSendFailure();
        }
        return;
      }
      id = created;
      if (!this.stillSendingHome(input, generation, id)) {
        return;
      }
      input.retrySession = id;
      input.workspace = workspace;
      input.appliedGoal = '';
      input.appliedPlan = false;
      input.appliedPreset = '';
    }
    if (provider && model) {
      const modelNote: ActionNotice = await this.hub.selectSessionModel(provider, model, effort);
      if (!this.stillSendingHome(input, generation, id)) {
        return;
      }
      const modelError: string = actionError(modelNote, ['model.selected']);
      if (modelError.length > 0) {
        this.notice = modelError;
        return;
      }
    }
    if (preset && input.appliedPreset !== preset) {
      const pNote: ActionNotice = await this.hub.setSessionPermission(preset);
      if (!this.stillSendingHome(input, generation, id)) {
        return;
      }
      const pErr: string = actionError(pNote, ['permission.session.set']);
      if (pErr.length > 0) {
        this.notice = `设置新会话权限失败：${pErr}`;
        return;
      }
      input.appliedPreset = preset;
      this.optimisticSessionPermissionPreset = preset;
      this.optimisticSessionPermissionActive = true;
    }
    if (goal && input.appliedGoal !== goal) {
      const goalNote: ActionNotice = await this.hub.createGoal(goal);
      if (!this.stillSendingHome(input, generation, id)) {
        return;
      }
      let goalErr: string = actionError(goalNote, ['goal.created']);
      if (goalErr.length > 0) {
        const cmdNote: ActionNotice = await this.hub.executeCommand(`/goal ${goal}`);
        if (!this.stillSendingHome(input, generation, id)) {
          return;
        }
        goalErr = actionError(cmdNote, ['command.executed']);
        if (goalErr.length === 0) {
          this.hub.refreshGoal().catch((_err: Object) => {});
        }
      }
      if (goalErr.length > 0) {
        this.notice = `设置目标失败：${goalErr}`;
        return;
      }
      input.appliedGoal = goal;
    }
    if (plan && !input.appliedPlan) {
      const planNote: ActionNotice = await this.hub.executeCommand('/plan');
      if (!this.stillSendingHome(input, generation, id)) {
        return;
      }
      const planErr: string = actionError(planNote, ['command.executed']);
      if (planErr.length > 0) {
        this.notice = `开启计划模式失败：${planErr}`;
        return;
      }
      input.appliedPlan = true;
    }
    // 回执只供本次提交使用。任一上传失败后仍保留完整文件，重试重新上传，避免引用过期回执。
    const receipts: PendingAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      const file: PickedFile = files[i];
      const outcome: AttachOutcome = await this.hub.attachLocalFile(file.name, file.base64,
        file.bytes, file.mediaType, receipts);
      if (!this.stillSendingHome(input, generation, id)) {
        return;
      }
      if (!outcome.ok) {
        this.notice = `附件「${file.name}」添加失败：${outcome.reason}`;
        return;
      }
    }
    const promptText: string = text.length > 0 ? text : '请查看附件';
    const ok: boolean = await this.hub.sendPreparedPrompt(id, promptText, receipts, requestId);
    if (!ok) {
      if (this.homeInput === input) {
        this.showSendFailure();
      }
      return;
    }
    if (this.homeInput === input && this.locallyStartedSessions && this.locallyStartedSessions.indexOf(id) < 0) {
      this.locallyStartedSessions.push(id);
    }
    input.acknowledge(version);
    input.files = input.files.filter((file: PickedFile): boolean => files.indexOf(file) < 0);
    input.retrySession = '';
    if (input.goal.trim() === goal) {
      input.goal = '';
    }
    if (plan) {
      input.plan = false;
    }
    if (input !== this.homeInput || generation !== this.connectGeneration) {
      return;
    }
    if (this.newPermissionPreset === preset) {
      this.newPermissionPreset = '';
    }
    if (this.hub.snapshot().selectedSessionId === id && this.tab === TAB_HOME && !this.detailOpen) {
      this.flushSnapshotNow();
      this.beginDetailOpen(false);
    }
  }

  private async stopTurn(): Promise<void> {
    await this.hub.cancelTurn();
  }

  private decidePending(item: PendingItem, allow: boolean): void {
    if (item.kind === PendingKind.APPROVAL) {
      this.hub.decideApproval(item.id, allow, false).catch((_err: Object) => {});
    }
  }

  // ───────────────────────── 会话内 DSH 原生能力 ─────────────────────────

  private lockSheetInput(): void {
    if (this.sheetInputTimer >= 0) {
      clearTimeout(this.sheetInputTimer);
    }
    this.sheetInputLocked = true;
    this.sheetInputTimer = setTimeout((): void => {
      this.sheetInputTimer = -1;
      this.sheetInputLocked = false;
    }, 430);
  }

  private clearSheetInputLock(): void {
    if (this.sheetInputTimer >= 0) {
      clearTimeout(this.sheetInputTimer);
      this.sheetInputTimer = -1;
    }
    this.sheetInputLocked = false;
  }

  private showSheet(name: string): void {
    if (name === 'settings' && this.settingsTab.length === 0) {
      this.settingsTab = 'theme';
    }
    if (this.featureSheetVisible) {
      this.sheet = name;
      return;
    }
    if (this.sheetDismissing) {
      // 上一个浮层仍在收起动画中：挂起请求，待 onDisappear 后再真正弹出
      this.pendingSheet = name;
      return;
    }
    this.sheet = name;
    this.featureSheetShownAt = Date.now();
    this.lockSheetInput();
    this.featureSheetVisible = true;
  }

  /**
   * 交互式关闭（下滑/侧滑/点遮罩/返回键）开始收起时标记收起中。
   *
   * 不挂 onWillDismiss：声明它后必须调用 action.dismiss()，系统会丢弃当前拖拽位移、
   * 从完全展开位置重新播放关闭动画，表现为浮窗先向上弹一下再向下关闭。
   * 改用 onWillDisappear 只记录时序，让 bindSheet 沿用用户松手时的位移与速度自然下滑。
   */
  private onFeatureSheetWillDisappear(): void {
    this.sheetDismissing = true;
  }

  /** 关闭动画结束回调：若收起期间有新请求，等原生彻底结束后再弹出新浮层。 */
  private onFeatureSheetDisappear(): void {
    this.sheetDismissing = false;
    if (this.pendingSheet.length > 0) {
      const next: string = this.pendingSheet;
      this.pendingSheet = '';
      this.sheet = next;
      setTimeout((): void => {
        this.featureSheetShownAt = Date.now();
        this.lockSheetInput();
        this.featureSheetVisible = true;
      }, 16);
      return;
    }
    if (!this.featureSheetVisible) {
      this.resetSheetState();
    }
    this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
  }

  private closeSheet(): void {
    if (this.featureSheetVisible) {
      this.sheetDismissing = true;
    }
    this.featureSheetVisible = false;
    this.resetSheetState();
  }

  private resetSheetState(): void {
    this.goalRequest++;
    this.goalSession = '';
    this.sessionGoalBusy = false;
    this.clearSheetInputLock();
    this.closeAccountWeb();
    this.accountWebPresent = false;
    setAccountBrowserLogin(false);
    this.stopOssPairPoll();
    if (this.floatingPollTimer >= 0) {
      clearInterval(this.floatingPollTimer);
      this.floatingPollTimer = -1;
    }
    if (this.composerRevealTimer >= 0) {
      clearInterval(this.composerRevealTimer);
      this.composerRevealTimer = -1;
    }
    this.composerRevealStep = 0;
    this.sheet = '';
    this.newSessionPage = '';
    this.resetNewSessionBottomFlip();
    this.resetModelFlowBottomFlip();
    this.settingsTab = '';
    this.modelsPage = '';
    this.modelFromSettings = false;
    this.generalPage = '';
    this.generalItemKey = '';
    this.generalItemDraft = '';
    this.generalItemSwitch = false;
    this.generalRefreshing = false;
    this.diagnosticsPage = '';
    this.clearModelPickSubpage();
    this.clearPermissionSheetState();
  }

  /** 浮层/半模态材质：档位交给系统决定，仅用低透明度底色让抽屉略实心一点。 */
  private sheetSystemMaterial(): uiMaterial.ImmersiveMaterial | undefined {
    if (!this.sheetMaterialBuilt || this.sheetMaterialDark !== this.nativeDark) {
      this.sheetMaterialBuilt = true;
      this.sheetMaterialDark = this.nativeDark;
      this.sheetMaterial = adaptiveMaterial(false, Light.GLASS_SHADE);
    }
    return this.sheetMaterial;
  }

  /** 关于浮层：与其他原生浮窗一致的固定高度底部半模态（不设 detents，不可拖动拉大），边距沿用内容 16vp。 */
  private aboutSheetOptions(): SheetOptions {
    return {
      preferType: SheetType.BOTTOM,
      height: 600,
      dragBar: false,
      showClose: false,
      systemMaterial: this.sheetSystemMaterial(),
      onDisappear: (): void => { this.onAboutDisappear(); }
    };
  }

  /** 当前运行的 dsh 核心版本：core 目录名（与 Web 壳关于页同口径）。 */
  /** 设置页最后一项 → 专门的关于浮层；关闭后留在设置页。 */
  private openAboutFromSettings(): void {
    this.closeSheet();
    this.aboutOpen = true;
  }

  private openFeedbackFromSettings(): void {
    this.closeSheet();
    setTimeout((): void => { this.onOpenFeedback(); }, 120);
  }

  private openRecoveryFromHarmony(): void {
    this.closeSheet();
    setTimeout((): void => { this.onOpenRecovery(); }, 120);
  }

  private closeAbout(): void {
    this.aboutOpen = false;
  }

  private onAboutDisappear(): void {
    this.aboutOpen = false;
  }

  private openAboutLink(url: string): void {
    const target: string = url.trim();
    if (!isOpenableUrl(target)) {
      return;
    }
    this.getUIContext().showAlertDialog({
      title: '打开外部浏览器？',
      message: target,
      autoCancel: true,
      systemMaterial: dialogMaterial(),
      primaryButton: {
        value: '取消',
        action: (): void => {
        }
      },
      secondaryButton: {
        value: '打开',
        action: (): void => {
          openExternalUrl(target).then((ok: boolean): void => {
            if (!ok) {
              this.notice = '无法打开外部浏览器，请确认已安装浏览器';
            }
          }).catch((_err: Object): void => {
          });
        }
      }
    });
  }

  private sheetHasHeader(): boolean {
    // 所有原生浮层统一使用顶部标题 + 副标题 + 关闭按钮，避免不同面板头部样式不一致。
    return this.sheet.length > 0;
  }

  private sheetTitle(): string {
    if (this.sheet === 'model') {
      return this.modelFromSettings ? '选择默认模型' : '选择模型';
    }
    if (this.sheet === 'permission') {
      if (this.permissionTarget === 'default') {
        return '默认会话权限';
      }
      return '会话权限';
    }
    if (this.sheet === 'modelsettings') {
      if (this.modelsPage === 'models') {
        return '可用模型';
      }
      if (this.modelsPage === 'add') {
        return '添加模型';
      }
      if (this.modelsPage === 'providers') {
        return '第三方模型提供商';
      }
      if (this.modelsPage === 'credentials') {
        return '自定义模型 API';
      }
      return '模型设置';
    }
    if (this.sheet === 'plugins') {
      return '插件';
    }
    if (this.sheet === 'pairing') {
      return '新增主机';
    }
    if (this.sheet === 'devicecontrol') {
      return '设备控制';
    }
    if (this.sheet === 'harmony') {
      return '鸿蒙特性';
    }
    if (this.sheet === 'addmodel') {
      return '添加模型提供方';
    }
    if (this.sheet === 'workspaceSessions') {
      return this.openedGroupLabel();
    }
    if (this.sheet === 'workspace') {
      return '工作空间';
    }
    if (this.sheet === 'commands') {
      return '斜杠命令';
    }
    if (this.sheet === 'composer') {
      return '添加';
    }
    if (this.sheet === 'goal' || this.sheet === 'sessionGoal') {
      return '设置目标';
    }
    if (this.sheet === 'files') {
      return '工作区文件';
    }
    if (this.sheet === 'settings') {
      return this.settingsPageTitle();
    }
    if (this.sheet === 'new') {
      if (this.newSessionPage === 'workspace') {
        return '工作空间';
      }
      if (this.newSessionPage === 'model') {
        return '选择模型';
      }
      if (this.newSessionPage === 'permission') {
        return '会话权限';
      }
      return '新建会话';
    }
    if (this.sheet === 'account') {
      return this.accountWebVisible() ? '登录 DeepSeek' : '账号管理';
    }
    return '';
  }

  private sheetSubtitle(): string {
    if (this.sheet === 'model') {
      if (this.modelFromSettings) {
        return '选择新会话默认使用的模型与思考强度';
      }
      return this.modelTarget === 'default'
        ? '切换当前使用的模型与推理强度'
        : '选择当前会话使用的模型与推理强度';
    }
    if (this.sheet === 'permission') {
      if (this.permissionTarget === 'default') {
        return '选择新会话默认使用的权限模式';
      }
      return this.permissionTarget === 'session'
        ? '选择当前会话的权限模式'
        : '选择当前新会话的权限模式';
    }
    if (this.sheet === 'modelsettings') {
      if (this.modelsPage === 'models') {
        return '点选模型可调整思考强度或设为默认';
      }
      if (this.modelsPage === 'add') {
        return '选择第三方模型提供商或自定义模型 API';
      }
      if (this.modelsPage === 'providers') {
        return '接入中转站或自部署服务，配置端点与模型';
      }
      if (this.modelsPage === 'credentials') {
        return '填写 API Key 或管理 Host 凭据引用';
      }
      return '默认模型与可用模型';
    }
    if (this.sheet === 'plugins') {
      return '查看已安装插件的启用状态与运行阶段';
    }
    if (this.sheet === 'pairing') {
      if (this.pairingPage === 'scan') {
        return '扫描其他设备「被远程连接」的二维码';
      }
      if (this.pairingPage === 'link') {
        return '粘贴配对链接并填写启动令牌';
      }
      if (this.pairingPage === 'local') {
        return '让其他设备扫描二维码或输入配对码连接本机';
      }
      return '选择一种方式连接其他设备或本机';
    }
    if (this.sheet === 'devicecontrol') {
      if (this.devicePage === 'headset') {
        return '耳机按键听写与自动播报';
      }
      if (this.devicePage === 'wireless') {
        return '通过无线调试授权操作本机';
      }
      return '选择耳机语音或无线调试';
    }
    if (this.sheet === 'harmony') {
      if (this.harmonyPage === 'cloud') {
        return '华为账号云同步、上传/拉取与云备份';
      }
      if (this.harmonyPage === 'floating') {
        return '悬浮球开关、外观与运行状态';
      }
      if (this.harmonyPage === 'privacy') {
        return '后台运行与会话隐私保护';
      }
      return '云同步、悬浮球、恢复模式与后台隐私';
    }
    if (this.sheet === 'addmodel') {
      return '新增自定义模型 API 与模型';
    }
    if (this.sheet === 'workspaceSessions') {
      return `${this.openedGroupSessions().length} 个会话`;
    }
    if (this.sheet === 'workspace') {
      return '选择或创建 Agent 工作目录';
    }
    if (this.sheet === 'commands') {
      return '点选后填入输入框，补充参数后发送执行';
    }
    if (this.sheet === 'composer') {
      return '为下一条任务添加内容或会话指令';
    }
    if (this.sheet === 'goal' || this.sheet === 'sessionGoal') {
      return this.sheet === 'sessionGoal' ? localized(getContext(this), $r('app.string.mobile_add_goal_current')) : '设定新会话要持续推进的长期目标';
    }
    if (this.sheet === 'files') {
      return '浏览当前会话工作区并预览文本文件';
    }
    if (this.sheet === 'settings') {
      return this.settingsPageSubtitle();
    }
    if (this.sheet === 'new') {
      if (this.newSessionPage === 'workspace') {
        return '选择新会话的工作目录';
      }
      if (this.newSessionPage === 'model') {
        return '选择新会话使用的模型';
      }
      if (this.newSessionPage === 'permission') {
        return '选择当前新会话的权限模式';
      }
      return '工作空间、模型与会话权限';
    }
    if (this.sheet === 'account') {
      if (this.accountWebVisible()) {
        return '完成授权后自动返回账号管理';
      }
      return this.account.signedIn ? 'DeepSeek 账号、余额与登录状态' : 'DeepSeek 账号';
    }
    return '';
  }

  private settingsPageTitle(): string {
    if (this.settingsTab === 'theme' || this.settingsTab === 'appearance') {
      return '主题';
    }
    if (this.settingsTab === 'style') {
      return '界面风格';
    }
    if (this.settingsTab === 'general') {
      if (this.generalItemKey.length > 0) {
        const item: SettingItem | undefined = this.findSettingItem(this.generalItemKey);
        if (item !== undefined) {
          return generalItemLabel(item);
        }
      }
      return this.generalPageTitle();
    }
    if (this.settingsTab === 'permissions') {
      return '默认会话权限';
    }
    if (this.settingsTab === 'models') {
      return '模型设置';
    }
    if (this.settingsTab === 'credentials') {
      return '凭据';
    }
    if (this.settingsTab === 'plugins') {
      return '插件';
    }
    if (this.settingsTab === 'skills') {
      return '技能';
    }
    if (this.settingsTab === 'presets') {
      return 'Agent 预设';
    }
    if (this.settingsTab === 'usage') {
      return '用量统计';
    }
    if (this.settingsTab === 'diagnostics') {
      if (this.diagnosticsPage === 'status') {
        return '连接状态';
      }
      if (this.diagnosticsPage === 'events') {
        return '未识别事件';
      }
      if (this.diagnosticsPage === 'logs') {
        return '运行日志';
      }
    }
    return '诊断与日志';
  }

  private settingsPageSubtitle(): string {
    if (this.settingsTab === 'theme' || this.settingsTab === 'appearance') {
      return '选择浅色、深色或跟随系统';
    }
    if (this.settingsTab === 'style') {
      return '选择鸿蒙原生或官方 DSH 界面';
    }
    if (this.settingsTab === 'general') {
      if (this.generalItemKey.length > 0) {
        return generalGroupLabel(this.generalPage);
      }
      return this.generalPageSubtitle();
    }
    if (this.settingsTab === 'permissions') {
      return '新会话默认权限与当前会话权限';
    }
    if (this.settingsTab === 'models') {
      return '默认模型、自定义模型提供方与模型目录';
    }
    if (this.settingsTab === 'credentials') {
      return '查看、修改或清除 Host 凭据引用';
    }
    if (this.settingsTab === 'plugins') {
      return '查看已安装插件的启用状态与运行阶段';
    }
    if (this.settingsTab === 'skills') {
      return '当前 Host 可用的技能清单';
    }
    if (this.settingsTab === 'presets') {
      return '查看、复制或删除 Agent 预设';
    }
    if (this.settingsTab === 'usage') {
      return '当前会话的轮次、步骤与 Token 用量';
    }
    if (this.settingsTab === 'diagnostics') {
      if (this.diagnosticsPage === 'status') {
        return 'Host 连接阶段、地址与最近错误';
      }
      if (this.diagnosticsPage === 'events') {
        return 'Host 未识别的事件类型';
      }
      if (this.diagnosticsPage === 'logs') {
        return 'Host 最近记录与诊断结果';
      }
    }
    return '连接状态、未识别事件与运行日志';
  }

  /** 浮层头部是否需要返回按钮：所有子页面统一把返回收到标题栏左侧。 */
  private sheetCanGoBack(): boolean {
    if (this.sheet === 'addmodel' || (this.sheet === 'goal' || this.sheet === 'sessionGoal') || this.accountWebVisible()) {
      return true;
    }
    if (this.sheet === 'new' && this.newSessionPage.length > 0) {
      return true;
    }
    if (this.sheet === 'modelsettings' && this.modelsPage.length > 0) {
      return true;
    }
    if (this.sheet === 'settings' && this.settingsTab === 'diagnostics' && this.diagnosticsPage.length > 0) {
      return true;
    }
    if (this.sheet === 'settings' && this.settingsTab === 'general' && this.generalItemKey.length > 0) {
      return true;
    }
    if (this.sheet === 'model' && (this.modelPickShowList || this.modelFromSettings)) {
      return true;
    }
    if (this.sheet === 'permission' && this.permissionConfirmOpen) {
      return true;
    }
    if (this.sheet === 'pairing' && this.pairingPage.length > 0) {
      return true;
    }
    if (this.sheet === 'devicecontrol' && this.devicePage.length > 0) {
      return true;
    }
    return this.sheet === 'harmony' && this.harmonyPage.length > 0;
  }

  private sheetGoBack(): void {
    if (this.accountWebVisible()) {
      this.closeAccountWeb();
      return;
    }
    if (this.sheet === 'new' && this.newSessionPage.length > 0) {
      this.backNewSessionPage();
      return;
    }
    if (this.sheet === 'addmodel') {
      this.sheet = 'modelsettings';
      return;
    }
    if (this.sheet === 'modelsettings' && (this.modelsPage === 'providers' || this.modelsPage === 'credentials')) {
      this.modelsPage = 'add';
      return;
    }
    if (this.sheet === 'modelsettings' && this.modelsPage.length > 0) {
      this.modelsPage = '';
      return;
    }
    if (this.sheet === 'settings' && this.settingsTab === 'diagnostics' && this.diagnosticsPage.length > 0) {
      this.diagnosticsPage = '';
      return;
    }
    if (this.sheet === 'settings' && this.settingsTab === 'general' && this.generalItemKey.length > 0) {
      this.backGeneralItem();
      return;
    }
    if (this.sheet === 'goal' || this.sheet === 'sessionGoal') {
      this.closeSheet();
      return;
    }
    if (this.sheet === 'model' && this.modelPickShowList) {
      this.closeModelPickList();
      return;
    }
    if (this.sheet === 'model' && this.modelFromSettings) {
      this.clearModelPickSubpage();
      this.modelFromSettings = false;
      this.sheet = 'modelsettings';
      return;
    }
    if (this.sheet === 'permission' && this.permissionConfirmOpen) {
      this.cancelPermissionConfirm();
      return;
    }
    if (this.sheet === 'pairing' && this.pairingPage.length > 0) {
      this.backPairingPage();
      return;
    }
    if (this.sheet === 'devicecontrol' && this.devicePage.length > 0) {
      this.backDevicePage();
      return;
    }
    if (this.sheet === 'harmony' && this.harmonyPage.length > 0) {
      this.backHarmonyPage();
    }
  }

  private modelLabel(): string {
    const name: string = this.currentModelName.length > 0 ? this.currentModelName : this.currentModelId;
    if (name.length === 0) {
      return '选择模型';
    }
    if (this.currentModelEffort.length > 0) {
      return `${name} · ${this.currentModelEffort}`;
    }
    return name;
  }

  private defaultModelLabel(): string {
    if (this.optimisticDefaultActive) {
      const oname: string = this.optimisticDefaultName.length > 0 ? this.optimisticDefaultName : this.optimisticDefaultModelId;
      return this.optimisticDefaultEffort.length > 0 ? `${oname} · ${this.optimisticDefaultEffort}` : oname;
    }
    if (this.cachedModelActive) {
      const cname: string = this.cachedModelName.length > 0 ? this.cachedModelName : this.cachedModelId;
      return this.cachedModelEffort.length > 0 ? `${cname} · ${this.cachedModelEffort}` : cname;
    }
    const def = this.snap.defaultSelection;
    if (def !== undefined && def.modelId.length > 0) {
      let name: string = def.modelId;
      for (let i: number = 0; i < this.snap.models.length; i++) {
        const m: ModelOption = this.snap.models[i];
        if (m.provider === def.provider && m.modelId === def.modelId) {
          name = m.modelName.length > 0 ? m.modelName : m.modelId;
          break;
        }
      }
      return def.effort.length > 0 ? `${name} · ${def.effort}` : name;
    }
    return this.modelLabel();
  }

  private defaultModelName(): string {
    if (this.optimisticDefaultActive) {
      return this.optimisticDefaultName.length > 0 ? this.optimisticDefaultName : this.optimisticDefaultModelId;
    }
    if (this.cachedModelActive) {
      return this.cachedModelName.length > 0 ? this.cachedModelName : this.cachedModelId;
    }
    const def = this.snap.defaultSelection;
    if (def !== undefined && def.modelId.length > 0) {
      for (let i: number = 0; i < this.snap.models.length; i++) {
        const m: ModelOption = this.snap.models[i];
        if (m.provider === def.provider && m.modelId === def.modelId) {
          return m.modelName.length > 0 ? m.modelName : m.modelId;
        }
      }
      return def.modelId;
    }
    return this.modelLabel();
  }

  private defaultModelEffortLabel(): string {
    if (this.optimisticDefaultActive) {
      return this.optimisticDefaultEffort.length > 0 ? effortDisplayName(this.optimisticDefaultEffort) : '';
    }
    if (this.cachedModelActive) {
      return this.cachedModelEffort.length > 0 ? effortDisplayName(this.cachedModelEffort) : '';
    }
    const def = this.snap.defaultSelection;
    return def !== undefined && def.effort.length > 0 ? effortDisplayName(def.effort) : '';
  }

  private isDefaultModelOption(model: ModelOption): boolean {
    if (model.modelId.length === 0) {
      return false;
    }
    if (this.optimisticDefaultActive) {
      return model.modelId === this.optimisticDefaultModelId && model.provider === this.optimisticDefaultProvider;
    }
    if (this.cachedModelActive) {
      return model.modelId === this.cachedModelId && model.provider === this.cachedModelProvider;
    }
    const def = this.snap.defaultSelection;
    if (def !== undefined && def.modelId.length > 0) {
      return model.modelId === def.modelId && model.provider === def.provider;
    }
    return model.modelId === this.currentModelId && model.provider === this.currentModelProvider;
  }

  /** 模型列表高亮：优先对应当前浮层里正在预览的模型，避免改动未确认时勾选跳到旧模型。 */
  private isModelRowSelected(model: ModelOption): boolean {
    if (this.modelPickModel.length > 0) {
      return model.provider === this.modelPickProvider && model.modelId === this.modelPickModel;
    }
    return model.modelId.length > 0 && model.modelId === this.currentModelId
      && model.provider === this.currentModelProvider;
  }

  /** 模型按提供商分组：同一快照内复用结果，避免多个选择列表在每次渲染时重复分组。 */
  private modelProviderGroups(): ModelProviderGroup[] {
    if (this.modelGroupsReady) {
      return this.cachedModelProviderGroups;
    }
    const groups: ModelProviderGroup[] = [];
    for (let i: number = 0; i < this.snap.models.length; i++) {
      const model: ModelOption = this.snap.models[i];
      const key: string = model.provider.length > 0 ? model.provider
        : (model.providerName.length > 0 ? model.providerName : 'default');
      let found: number = -1;
      for (let j: number = 0; j < groups.length; j++) {
        if (groups[j].key === key) {
          found = j;
          break;
        }
      }
      if (found < 0) {
        const label: string = model.providerName.length > 0 ? model.providerName
          : (model.provider.length > 0 ? model.provider : '默认提供商');
        groups.push({ key: key, label: label, models: [] });
        found = groups.length - 1;
      }
      groups[found].models.push(model);
    }
    this.cachedModelProviderGroups = groups;
    this.modelGroupsReady = true;
    return groups;
  }

  private permissionLabel(): string {
    const current: string = this.sessionPermissionValue();
    if (current.length === 0) {
      return '权限';
    }
    return this.permissionLabelForTarget(current, 'session');
  }

  private clearEffortTitleTimers(): void {
    this.effortTitleGen++;
    if (this.effortHintTimer >= 0) {
      clearTimeout(this.effortHintTimer);
      this.effortHintTimer = -1;
    }
    if (this.effortRevealTimer >= 0) {
      clearTimeout(this.effortRevealTimer);
      this.effortRevealTimer = -1;
    }
    if (this.effortInkFadeTimer >= 0) {
      clearTimeout(this.effortInkFadeTimer);
      this.effortInkFadeTimer = -1;
    }
  }

  /** 重置思考强度标题：最高档先显示“使用额度消耗更快”，其余档位直接显示模型名与箭头。 */
  private resetEffortTitleState(): void {
    this.clearEffortTitleTimers();
    this.effortInkOpacity = 0;
    this.effortInkSpread = 0;
    this.effortHintScale = 1;
    this.effortModelScale = 1;
    this.effortModelShift = 0;
    if (this.isModelPickMaxEffort()) {
      this.effortHintOpacity = 1;
      this.effortModelOpacity = 0;
    } else {
      this.effortHintOpacity = 0;
      this.effortModelOpacity = 1;
    }
  }

  /** 直接展示模型名与箭头，不播提示和晕染（用于从子页面返回）。 */
  private showEffortModelTitleDirect(): void {
    this.clearEffortTitleTimers();
    this.effortInkOpacity = 0;
    this.effortInkSpread = 0;
    this.effortHintOpacity = 0;
    this.effortHintScale = 1;
    this.effortModelOpacity = 1;
    this.effortModelScale = 1;
    this.effortModelShift = 0;
  }

  private scheduleEffortHintMorph(): void {
    this.clearEffortTitleTimers();
    if (!this.isModelPickMaxEffort()) {
      return;
    }
    const gen: number = this.effortTitleGen;
    this.effortHintTimer = setTimeout((): void => {
      this.effortHintTimer = -1;
      if (gen !== this.effortTitleGen) {
        return;
      }
      if (this.sheet !== 'model' || this.modelPickShowList || !this.isModelPickMaxEffort()) {
        return;
      }
      this.playEffortHintMorph(gen);
    }, EFFORT_HINT_DELAY_MS);
  }

  /** 墨汁晕染：墨滴先从中心洇开，旧提示被墨色吞没淡出，随后模型名从墨晕中浮现并收拢清晰。 */
  private playEffortHintMorph(gen: number): void {
    const ui = this.getUIContext();
    this.effortInkSpread = 0;
    this.effortInkOpacity = 0;
    this.effortModelOpacity = 0;
    this.effortModelScale = 0.92;
    this.effortModelShift = 4;
    this.effortHintOpacity = 1;
    this.effortHintScale = 1;
    ui.animateTo({ duration: 150, curve: Curve.EaseOut }, () => {
      this.effortInkOpacity = 1;
    });
    ui.animateTo({ duration: 840, curve: Curve.EaseOut }, () => {
      this.effortInkSpread = 1;
    });
    ui.animateTo({ duration: 250, curve: Curve.EaseIn }, () => {
      this.effortHintOpacity = 0;
      this.effortHintScale = 0.9;
    });
    this.effortRevealTimer = setTimeout((): void => {
      this.effortRevealTimer = -1;
      if (gen !== this.effortTitleGen) {
        return;
      }
      ui.animateTo({ duration: 380, curve: Curve.EaseOut }, () => {
        this.effortModelOpacity = 1;
        this.effortModelScale = 1;
        this.effortModelShift = 0;
      });
    }, 180);
    this.effortInkFadeTimer = setTimeout((): void => {
      this.effortInkFadeTimer = -1;
      if (gen !== this.effortTitleGen) {
        return;
      }
      ui.animateTo({ duration: 460, curve: Curve.EaseOut }, () => {
        this.effortInkOpacity = 0;
      });
    }, 420);
  }

  private onEffortTitleChanged(wasMax: boolean): void {
    if (this.isModelPickMaxEffort()) {
      this.resetEffortTitleState();
      this.scheduleEffortHintMorph();
      return;
    }
    this.clearEffortTitleTimers();
    this.effortInkOpacity = 0;
    this.effortInkSpread = 0;
    this.effortHintScale = 1;
    this.effortModelScale = 1;
    this.effortModelShift = 0;
    if (wasMax && this.effortHintOpacity > 0) {
      this.getUIContext().animateTo({ duration: 220, curve: Curve.EaseOut }, () => {
        this.effortHintOpacity = 0;
        this.effortModelOpacity = 1;
      });
    } else {
      this.effortHintOpacity = 0;
      this.effortModelOpacity = 1;
    }
  }

  private openModelPickList(): void {
    this.clearEffortTitleTimers();
    this.stopEffortStarTimer();
    this.modelPickShowList = true;
  }

  private closeModelPickList(): void {
    this.modelPickShowList = false;
    this.showEffortModelTitleDirect();
    this.syncEffortStarTimer();
  }

  private clearModelPickSubpage(): void {
    this.cancelEffortAutoSave();
    this.modelDefaultGen++;
    if (this.modelDefaultCloseTimer >= 0) {
      clearTimeout(this.modelDefaultCloseTimer);
      this.modelDefaultCloseTimer = -1;
    }
    this.modelDefaultBusy = false;
    this.modelDefaultDone = false;
    this.stopEffortStarTimer();
    this.clearEffortTitleTimers();
    this.effortHintOpacity = 0;
    this.effortHintScale = 1;
    this.effortModelOpacity = 1;
    this.effortModelScale = 1;
    this.effortModelShift = 0;
    this.effortInkOpacity = 0;
    this.effortInkSpread = 0;
    this.modelPickShowList = false;
    this.modelPickModel = '';
    this.modelPickProvider = '';
    this.modelPickName = '';
    this.modelPickEfforts = [];
    this.modelPickEffort = '';
    this.modelPickEffortPos = 0;
    this.effortSliderWidth = 0;
    this.effortDragging = false;
    this.effortLabelScale = 1;
    this.effortStarPhase = 0;
    this.effortStarCanvasReady = false;
  }

  private findModelOption(provider: string, modelId: string): ModelOption | undefined {
    if (provider.length === 0 || modelId.length === 0) {
      return undefined;
    }
    for (let i: number = 0; i < this.snap.models.length; i++) {
      const model: ModelOption = this.snap.models[i];
      if (model.provider === provider && model.modelId === modelId) {
        return model;
      }
    }
    return undefined;
  }

  /** 填充思考强度页数据；preferredEffort 无效时回退到模型默认档位。 */
  private enterModelPick(model: ModelOption, preferredEffort: string): boolean {
    const efforts: string[] = model.efforts.slice();
    if (efforts.length === 0 && preferredEffort.length > 0) {
      efforts.push(preferredEffort);
    }
    if (efforts.length === 0 && model.defaultEffort.length > 0) {
      efforts.push(model.defaultEffort);
    }
    if (efforts.length === 0) {
      return false;
    }
    this.cancelEffortAutoSave();
    this.stopEffortStarTimer();
    this.modelPickProvider = model.provider;
    this.modelPickModel = model.modelId;
    this.modelPickName = model.modelName.length > 0 ? model.modelName : model.modelId;
    this.modelPickEfforts = efforts;
    let target: string = preferredEffort;
    if (target.length === 0 || efforts.indexOf(target) < 0) {
      target = model.defaultEffort.length > 0 && efforts.indexOf(model.defaultEffort) >= 0
        ? model.defaultEffort : efforts[0];
    }
    this.modelPickEffort = target;
    this.modelPickEffortPos = Math.max(0, efforts.indexOf(target));
    this.effortDragging = false;
    this.effortLabelScale = 1;
    this.effortStarPhase = 0;
    this.resetEffortTitleState();
    this.scheduleEffortHintMorph();
    return true;
  }

  /** 打开模型浮层：首页直接展示当前模型的思考强度滑块，点当前模型才进入模型列表。 */
  private openModelSheet(target: string = 'session'): void {
    this.modelFromSettings = target === 'default' && this.sheet === 'modelsettings';
    this.modelTarget = target;
    this.clearModelPickSubpage();
    this.notice = '';
    let provider: string = this.currentModelProvider;
    let modelId: string = this.currentModelId;
    let effort: string = this.currentModelEffort;
    const def = this.snap.defaultSelection;
    if (target === 'default' && this.optimisticDefaultActive) {
      provider = this.optimisticDefaultProvider;
      modelId = this.optimisticDefaultModelId;
      effort = this.optimisticDefaultEffort;
    } else if (target === 'default' && this.cachedModelActive) {
      provider = this.cachedModelProvider;
      modelId = this.cachedModelId;
      effort = this.cachedModelEffort;
    } else if (target === 'default' && def !== undefined && def.modelId.length > 0) {
      // 从“模型设置 → 更换”进入时，以 Host 的默认模型作为草稿起点，不受首页当前会话选择影响。
      provider = def.provider;
      modelId = def.modelId;
      effort = def.effort;
    } else if ((provider.length === 0 || modelId.length === 0) && def !== undefined) {
      provider = def.provider;
      modelId = def.modelId;
      effort = def.effort;
    }
    let current: ModelOption | undefined = this.findModelOption(provider, modelId);
    if (current === undefined && this.snap.models.length > 0) {
      current = this.snap.models[0];
      effort = '';
    }
    let seeded: boolean = false;
    if (current !== undefined) {
      seeded = this.enterModelPick(current, effort);
    }
    this.modelPickShowList = !seeded;
    this.showSheet('model');
  }

  private pickModel(model: ModelOption): void {
    const sameDraft: boolean = model.provider === this.modelPickProvider && model.modelId === this.modelPickModel;
    if (this.enterModelPick(model, sameDraft ? this.modelPickEffort : model.defaultEffort)) {
      this.modelPickShowList = false;
      this.showEffortModelTitleDirect();
      this.syncEffortStarTimer();
      if (this.modelTarget === 'session') {
        this.syncActiveModelFromPick();
        this.cancelEffortAutoSave();
        this.enqueueModelPersist(model.provider, model.modelId, this.modelPickName,
          this.modelPickEffort, 'session').catch((_err: Object) => {});
      } else {
        // 默认模型浮层里的选择也直接提交 Host；成功后再由保存队列同步首页当前模型。
        this.cancelEffortAutoSave();
        this.enqueueModelPersist(model.provider, model.modelId, this.modelPickName,
          this.modelPickEffort, 'default').catch((_err: Object) => {});
      }
      return;
    }
    const effort: string = model.efforts.length === 1 ? model.efforts[0] : (model.defaultEffort.length > 0 ? model.defaultEffort : '');
    this.applyModelSelection(model.provider, model.modelId,
      model.modelName.length > 0 ? model.modelName : model.modelId, effort)
      .then((ok: boolean): void => {
        if (ok) {
          this.closeSheet();
        }
      }).catch((_err: Object) => {});
  }

  /** Codex 风格档位名称：内部仍是后端原始 id，仅展示层映射为 Codex 的称呼。 */
  private effortSliderMax(): number {
    return Math.max(0, this.modelPickEfforts.length - 1);
  }

  private effortSliderRatio(): number {
    const max: number = this.effortSliderMax();
    if (max <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(max, this.modelPickEffortPos)) / max;
  }

  private effortFillWidth(): number {
    const width: number = Math.max(0, this.effortSliderWidth);
    return width * this.effortSliderRatio();
  }

  private effortThumbX(): number {
    const width: number = Math.max(0, this.effortSliderWidth);
    return width * this.effortSliderRatio() - EFFORT_THUMB_SIZE / 2;
  }

  private effortStopX(index: number): number {
    const width: number = Math.max(0, this.effortSliderWidth);
    const max: number = this.effortSliderMax();
    if (max <= 0 || width <= 12) {
      return 0;
    }
    const raw: number = width * index / max - 2.5;
    return Math.max(9, Math.min(width - 14, raw));
  }

  /** 当前是否处于该模型的最高思考档位（DeepSeek 为 max），用于触发 Codex 紫蓝星尘效果。 */
  private isModelPickMaxEffort(): boolean {
    const max: number = this.effortSliderMax();
    return max > 0 && this.modelPickEffort === this.modelPickEfforts[max];
  }

  private isModelPickOffEffort(): boolean {
    const key: string = this.modelPickEffort.trim().toLowerCase();
    return key === 'off' || key === 'none';
  }

  private ensureEffortStarSync(): displaySync.DisplaySync {
    if (this.effortStarSync === undefined) {
      const created: displaySync.DisplaySync = displaySync.create();
      try {
        created.setExpectedFrameRateRange({ expected: 60, min: 30, max: 60 });
      } catch (e) { /* 跟随应用当前帧率 */ }
      this.effortStarSync = created;
    }
    const sync: displaySync.DisplaySync = this.effortStarSync;
    if (this.effortStarFrameListener === undefined) {
      const listener: (info: displaySync.IntervalInfo) => void = (info: displaySync.IntervalInfo): void => {
        this.onEffortStarFrame(info);
      };
      this.effortStarFrameListener = listener;
      sync.on('frame', listener);
    }
    return sync;
  }

  private stopEffortStarTimer(): void {
    if (this.effortStarRunning && this.effortStarSync !== undefined) {
      try {
        this.effortStarSync.stop();
      } catch (e) { /* 已停止 */ }
    }
    this.effortStarRunning = false;
    if (this.effortStarFallbackTimer >= 0) {
      clearInterval(this.effortStarFallbackTimer);
      this.effortStarFallbackTimer = -1;
    }
    this.effortStarLastTick = 0;
  }

  private startEffortStarFallback(): void {
    if (this.effortStarFallbackTimer >= 0) {
      return;
    }
    this.effortStarFallbackTimer = setInterval((): void => {
      if (!this.active || !this.appForegroundActive) {
        this.effortStarLastTick = 0;
        return;
      }
      const now: number = Date.now();
      const elapsed: number = this.effortStarLastTick > 0
        ? Math.max(1, Math.min(60, now - this.effortStarLastTick)) : 16;
      this.effortStarLastTick = now;
      this.effortStarPhase = (this.effortStarPhase + elapsed / EFFORT_STAR_CYCLE_MS) % 1;
      this.drawEffortStars();
    }, 16);
  }

  /** 优先跟随 VSync（DisplaySync）驱动星尘，避免 setInterval 与屏幕刷新错拍产生轻微卡顿。 */
  private syncEffortStarTimer(): void {
    if (!this.isModelPickMaxEffort()) {
      this.stopEffortStarTimer();
      return;
    }
    if (this.effortStarRunning) {
      return;
    }
    this.effortStarLastTick = 0;
    this.drawEffortStars();
    try {
      const sync: displaySync.DisplaySync = this.ensureEffortStarSync();
      sync.start();
      this.effortStarRunning = true;
    } catch (e) {
      this.effortStarRunning = false;
      this.startEffortStarFallback();
    }
  }

  private onEffortStarFrame(info: displaySync.IntervalInfo): void {
    if (!this.effortStarRunning) {
      return;
    }
    if (!this.active || !this.appForegroundActive) {
      this.effortStarLastTick = 0;
      return;
    }
    const nowMs: number = info.timestamp / 1000000;
    const elapsed: number = this.effortStarLastTick > 0
      ? Math.max(1, Math.min(50, nowMs - this.effortStarLastTick)) : 16.67;
    this.effortStarLastTick = nowMs;
    this.effortStarPhase = (this.effortStarPhase + elapsed / EFFORT_STAR_CYCLE_MS) % 1;
    this.drawEffortStars();
  }

  /** 单块 Canvas 按 VSync 自绘星尘，预计算布局，逐帧只做坐标与透明度更新。 */
  private drawEffortStars(): void {
    if (!this.effortStarCanvasReady) {
      return;
    }
    const width: number = this.effortStarCanvasWidth;
    const height: number = this.effortStarCanvasHeight > 0 ? this.effortStarCanvasHeight : EFFORT_TRACK_HEIGHT;
    const ctx: CanvasRenderingContext2D = this.effortStarCtx;
    ctx.clearRect(0, 0, width, height);
    if (!this.isModelPickMaxEffort() || width <= 0) {
      return;
    }
    ctx.fillStyle = '#FFFFFF';
    for (let i: number = 0; i < EFFORT_STAR_SPECS.length; i++) {
      const spec: EffortStarSpec = EFFORT_STAR_SPECS[i];
      const progress: number = (this.effortStarPhase + spec.offset) % 1;
      const radius: number = spec.size / 2;
      const centerX: number = Math.max(radius, Math.min(width - radius, progress * width));
      const centerY: number = radius + 3
        + spec.yRatio * Math.max(1, height - 2 * radius - 6);
      const edgeFade: number = Math.min(1, Math.min(progress / 0.1, (1 - progress) / 0.1));
      const twinkle: number = 0.45 + 0.55
        * (0.5 + 0.5 * Math.sin(2 * Math.PI * (this.effortStarPhase * 2 + spec.twinkle)));
      ctx.globalAlpha = Math.max(0, Math.min(1, edgeFade * twinkle));
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** 思考强度档位切换触感：优先偏硬预置效果，退回较长短振，尽量明显。 */
  private effortHaptic(): void {
    try {
      const effect: vibrator.VibratePreset = {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_HARD
      };
      vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {
        effortTimeHaptic();
      });
    } catch (err) {
      effortTimeHaptic();
    }
  }

  private pulseEffortLabel(): void {
    this.effortLabelScale = 0.88;
    this.getUIContext().animateTo({ curve: curves.springMotion(0.28, 0.68) }, () => {
      this.effortLabelScale = 1;
    });
  }

  /** 更新当前档位；animateToStop=true 时位置带物理弹簧吸附到整数档位。 */
  private updateEffortSelection(position: number, animateToStop: boolean): void {
    const max: number = this.effortSliderMax();
    if (max <= 0) {
      return;
    }
    const clampedPos: number = Math.max(0, Math.min(max, position));
    const snapped: number = Math.max(0, Math.min(max, Math.round(clampedPos)));
    const effort: string = this.modelPickEfforts[snapped] ?? '';
    const changed: boolean = effort.length > 0 && effort !== this.modelPickEffort;
    const wasMax: boolean = this.isModelPickMaxEffort();
    if (changed) {
      this.modelPickEffort = effort;
      const mode: string = this.modelTarget === 'session' ? 'session' : 'default';
      this.previewModelSelection(this.modelPickProvider, this.modelPickModel,
        this.modelPickName, effort, mode);
      this.effortHaptic();
      this.onEffortTitleChanged(wasMax);
    }
    if (animateToStop) {
      this.getUIContext().animateTo({ curve: curves.springMotion(0.34, 0.84) }, () => {
        this.modelPickEffortPos = snapped;
      });
    } else {
      this.modelPickEffortPos = clampedPos;
    }
    if (changed) {
      this.pulseEffortLabel();
      this.scheduleEffortAutoSave();
    }
    this.syncEffortStarTimer();
  }

  private snapEffortSlider(): void {
    this.updateEffortSelection(this.modelPickEffortPos, true);
  }

  private onEffortSliderPanUpdate(offsetX: number): void {
    const max: number = this.effortSliderMax();
    const width: number = this.effortSliderWidth;
    if (max <= 0 || width <= 0) {
      return;
    }
    const nextPos: number = this.effortPanStartPos + offsetX / width * max;
    this.updateEffortSelection(nextPos, false);
  }

  private onEffortTrackClick(event: ClickEvent): void {
    const max: number = this.effortSliderMax();
    const width: number = this.effortSliderWidth;
    if (max <= 0 || width <= 0) {
      return;
    }
    const ratio: number = Math.max(0, Math.min(1, event.x / width));
    this.updateEffortSelection(ratio * max, true);
  }

  private cancelEffortAutoSave(): void {
    if (this.effortAutoSaveTimer >= 0) {
      clearTimeout(this.effortAutoSaveTimer);
      this.effortAutoSaveTimer = -1;
    }
  }

  /** 拖动/点选滑块后稍等片刻自动保存，避免连续跨档时重复发起请求。 */
  private scheduleEffortAutoSave(): void {
    if (this.modelPickModel.length === 0 || this.modelPickEffort.length === 0) {
      return;
    }
    this.cancelEffortAutoSave();
    const provider: string = this.modelPickProvider;
    const modelId: string = this.modelPickModel;
    const name: string = this.modelPickName;
    const effort: string = this.modelPickEffort;
    // 当前会话直接保存当前模型；默认模型浮层则直接写 Host 默认模型，成功后同步首页当前模型。
    const mode: string = this.modelTarget === 'session' ? 'session' : 'default';
    this.effortAutoSaveTimer = setTimeout(() => {
      this.effortAutoSaveTimer = -1;
      this.enqueueModelPersist(provider, modelId, name, effort, mode).catch((_err: Object) => {});
    }, 220);
  }

  /**
   * 把一次模型写入挂到串行队列。队列每一步执行时读取最新目标值，
   * 因此连续拖动只会落盘最后一次；自动保存与“设为默认”也不会并发写 revision。
   */
  private enqueueModelPersist(provider: string, modelId: string, name: string,
    effort: string, mode: string): Promise<void> {
    this.desiredProvider = provider;
    this.desiredModelId = modelId;
    this.desiredName = name;
    this.desiredEffort = effort;
    this.desiredMode = mode;
    this.desiredKey = `${mode}|${provider}|${modelId}|${effort}`;
    this.previewModelSelection(provider, modelId, name, effort, mode);
    if (mode === 'default' || mode === 'both') {
      this.cacheDefaultModel(provider, modelId, name, effort);
    }
    this.saveChain = this.saveChain.then(async (): Promise<void> => {
      await this.drainDesiredModelSave();
    }).catch((_err: Object): void => {});
    return this.saveChain;
  }

  private async drainDesiredModelSave(): Promise<void> {
    if (this.desiredKey.length === 0) {
      return;
    }
    if (this.desiredKey === this.lastSavedKey) {
      this.syncCurrentModelFromDesired();
      return;
    }
    const key: string = this.desiredKey;
    const provider: string = this.desiredProvider;
    const modelId: string = this.desiredModelId;
    const name: string = this.desiredName;
    const effort: string = this.desiredEffort;
    const mode: string = this.desiredMode;
    if (mode === 'local') {
      this.lastSavedKey = key;
      this.syncCurrentModelFromDesired();
      return;
    }
    if (mode === 'session' || mode === 'both') {
      const note: ActionNotice = await this.hub.selectSessionModel(provider, modelId, effort);
      const err: string = actionError(note, ['model.selected']);
      if (err.length > 0) {
        if (this.desiredKey === key) {
          if (mode === 'both') {
            this.optimisticDefaultActive = false;
          }
          this.restoreLastGoodModel();
          if (mode === 'both' && this.lastGoodModelId.length > 0) {
            this.cacheDefaultModel(this.lastGoodProvider, this.lastGoodModelId, this.lastGoodName, this.lastGoodEffort);
          }
          this.notice = `切换模型失败：${err}`;
        }
        return;
      }
    }
    if (mode === 'default' || mode === 'both') {
      const message: string = await this.hub.setDefaultModel(provider, modelId, effort);
      if (message.indexOf('默认模型已设为') !== 0) {
        if (this.desiredKey === key) {
          this.optimisticDefaultActive = false;
          this.restoreLastGoodModel();
          if (this.lastGoodModelId.length > 0) {
            this.cacheDefaultModel(this.lastGoodProvider, this.lastGoodModelId, this.lastGoodName, this.lastGoodEffort);
          }
          this.notice = message.length > 0 ? message : '设置默认模型失败';
        }
        return;
      }
    }
    this.lastSavedKey = key;
    this.lastGoodProvider = provider;
    this.lastGoodModelId = modelId;
    this.lastGoodName = name;
    this.lastGoodEffort = effort;
    if (this.desiredKey === key) {
      if (mode === 'default' || mode === 'both') {
        this.optimisticDefaultActive = false;
        this.cachedModelActive = false;
      }
      this.syncCurrentModelFromDesired();
    }
  }

  /** 乐观刷新：模型选择/强度调整先立即反映到 UI，再等待 Host 确认或在失败时回滚。 */
  private previewModelSelection(provider: string, modelId: string, name: string,
    effort: string, mode: string): void {
    if (mode === 'local') {
      return;
    }
    const displayName: string = name.length > 0 ? name : modelId;
    if (mode === 'default' || mode === 'both') {
      this.optimisticDefaultProvider = provider;
      this.optimisticDefaultModelId = modelId;
      this.optimisticDefaultName = displayName;
      this.optimisticDefaultEffort = effort;
      this.optimisticDefaultActive = true;
    }
    this.currentModelProvider = provider;
    this.currentModelId = modelId;
    this.currentModelName = displayName;
    this.currentModelEffort = effort;
    this.modelUserTouched = true;
  }

  private restoreLastGoodModel(): void {
    if (this.lastGoodModelId.length > 0) {
      this.currentModelProvider = this.lastGoodProvider;
      this.currentModelId = this.lastGoodModelId;
      this.currentModelName = this.lastGoodName;
      this.currentModelEffort = this.lastGoodEffort;
      return;
    }
    const def = this.snap.defaultSelection;
    if (def !== undefined && def.modelId.length > 0) {
      this.currentModelProvider = def.provider;
      this.currentModelId = def.modelId;
      this.currentModelName = def.modelId;
      this.currentModelEffort = def.effort;
    }
  }

  private syncCurrentModelFromDesired(): void {
    this.currentModelProvider = this.desiredProvider;
    this.currentModelId = this.desiredModelId;
    this.currentModelName = this.desiredName;
    this.currentModelEffort = this.desiredEffort;
  }

  /** 切换模型或调整思考强度后立即更新当前选中模型（不改变默认模型）。 */
  private syncActiveModelFromPick(): void {
    this.currentModelProvider = this.modelPickProvider;
    this.currentModelId = this.modelPickModel;
    this.currentModelName = this.modelPickName;
    this.currentModelEffort = this.modelPickEffort;
  }

  private async applyModelSelection(provider: string, modelId: string, name: string, effort: string): Promise<boolean> {
    this.cancelEffortAutoSave();
    const mode: string = this.modelTarget === 'default' ? 'default' : 'both';
    const key: string = `${mode}|${provider}|${modelId}|${effort}`;
    await this.enqueueModelPersist(provider, modelId, name, effort, mode);
    if (this.lastSavedKey === key) {
      this.currentModelProvider = provider;
      this.currentModelId = modelId;
      this.currentModelName = name;
      this.currentModelEffort = effort;
      return true;
    }
    return false;
  }

  /** “设为默认”显式提交：处理中显示原生加载球，成功后短暂显示“设置成功”再关闭浮窗。 */
  private onSetDefaultClick(): void {
    if (this.modelDefaultBusy || this.modelDefaultDone) {
      return;
    }
    const gen: number = this.modelDefaultGen;
    this.modelDefaultBusy = true;
    this.modelDefaultDone = false;
    this.applyModelSelection(this.modelPickProvider, this.modelPickModel,
      this.modelPickName, this.modelPickEffort).then((ok: boolean): void => {
      if (gen !== this.modelDefaultGen) {
        return;
      }
      this.modelDefaultBusy = false;
      if (!ok) {
        return;
      }
      this.modelDefaultDone = true;
      this.modelDefaultCloseTimer = setTimeout((): void => {
        this.modelDefaultCloseTimer = -1;
        if (gen !== this.modelDefaultGen) {
          return;
        }
        this.modelDefaultDone = false;
        this.closeSheet();
      }, 900);
    }).catch((_err: Object): void => {
      if (gen !== this.modelDefaultGen) {
        return;
      }
      this.modelDefaultBusy = false;
      this.modelDefaultDone = false;
    });
  }

  private cancelPermissionTimers(): void {
    this.permissionGen++;
    if (this.permissionCloseTimer >= 0) {
      clearTimeout(this.permissionCloseTimer);
      this.permissionCloseTimer = -1;
    }
  }

  private clearPermissionSheetState(): void {
    this.cancelPermissionTimers();
    this.permissionTarget = 'default';
    this.permissionDraft = '';
    this.permissionConfirmOpen = false;
    this.permissionPending = '';
    this.permissionAck = false;
    this.permissionNote = '';
    this.permissionBusy = false;
    this.permissionDone = false;
  }

  /** 打开权限浮层：首页编辑当前新会话权限，会话内编辑当前会话，我的页编辑新会话默认权限。 */
  private openPermissionSheet(target: string = 'default'): void {
    const resolved: string = target === 'session' ? 'session' : (target === 'new' ? 'new' : 'default');
    this.clearPermissionSheetState();
    this.permissionTarget = resolved;
    this.permissionDraft = resolved === 'default' ? this.permissionCurrentFor('default')
      : (resolved === 'new' ? this.permissionCurrentFor('new') : '');
    this.notice = '';
    this.hub.refreshPermissionCatalog().catch((_err: Object) => {});
    this.hub.refreshSettings().catch((_err: Object) => {});
    this.showSheet('permission');
  }

  private permissionOptionsFor(target: string): PermissionOption[] {
    if (target === 'default' || target === 'new') {
      if (this.snap.permissionDefaultOptions.length > 0) {
        return this.snap.permissionDefaultOptions;
      }
      if (this.snap.permissionOptions.length > 0) {
        return this.snap.permissionOptions;
      }
      return this.cachedPermissionDefaultOptions.length > 0
        ? this.cachedPermissionDefaultOptions : this.cachedPermissionOptions;
    }
    if (this.snap.permissionOptions.length > 0) {
      return this.snap.permissionOptions;
    }
    if (this.snap.permissionDefaultOptions.length > 0) {
      return this.snap.permissionDefaultOptions;
    }
    return this.cachedPermissionOptions.length > 0
      ? this.cachedPermissionOptions : this.cachedPermissionDefaultOptions;
  }

  private sessionPermissionValue(): string {
    if (this.optimisticSessionPermissionActive && this.optimisticSessionPermissionPreset.length > 0) {
      return this.optimisticSessionPermissionPreset;
    }
    if (this.snap.permissionsCurrent.length > 0) {
      return this.snap.permissionsCurrent;
    }
    if (this.snap.permissionDefaultPreset.length > 0) {
      return this.snap.permissionDefaultPreset;
    }
    if (this.cachedPermissionPreset.length > 0) {
      return this.cachedPermissionPreset;
    }
    return '';
  }

  private permissionCurrentFor(target: string): string {
    if (target === 'session') {
      return this.sessionPermissionValue();
    }
    if (target === 'new') {
      if (this.newPermissionPreset.length > 0) {
        return this.newPermissionPreset;
      }
      return this.cachedPermissionActive ? this.cachedPermissionPreset : this.snap.permissionDefaultPreset;
    }
    if (this.cachedPermissionActive) {
      return this.cachedPermissionPreset;
    }
    return this.snap.permissionDefaultPreset;
  }

  private permissionDraftValue(): string {
    return this.permissionDraft.length > 0 ? this.permissionDraft : this.permissionCurrentFor(this.permissionTarget);
  }

  private permissionLabelForTarget(value: string, target: string): string {
    if (value.length === 0) {
      return target === 'default' ? '未设置' : '未报告';
    }
    if (target === 'default' && this.cachedPermissionActive && value === this.cachedPermissionPreset
      && this.cachedPermissionLabel.length > 0) {
      return this.cachedPermissionLabel;
    }
    return permissionLabelOf(value, this.permissionOptionsFor(target));
  }

  private permissionConfirmTitle(): string {
    return permissionConfirmCopy(this.permissionPending).title;
  }

  private permissionConfirmDescription(): string {
    const text: string = permissionConfirmCopy(this.permissionPending).description;
    if (this.permissionTarget === 'session') {
      return text.replace('新会话', '当前会话');
    }
    return text;
  }

  private permissionConfirmAckLabel(): string {
    return permissionConfirmCopy(this.permissionPending).ack;
  }

  private permissionConfirmCancelLabel(): string {
    return permissionConfirmCopy(this.permissionPending).cancel;
  }

  private permissionConfirmEnableLabel(): string {
    return permissionConfirmCopy(this.permissionPending).enable;
  }

  private cancelPermissionConfirm(): void {
    if (this.permissionBusy) {
      return;
    }
    this.permissionConfirmOpen = false;
    this.permissionPending = '';
    this.permissionAck = false;
    this.permissionNote = '';
  }

  /** 点击权限项：会话权限立即乐观生效并后台等待 Host；默认权限只改草稿，由底部「设为默认」统一提交。 */
  private choosePermission(preset: string): void {
    if (!this.permissionCanEdit() || this.permissionBusy || this.permissionDone) {
      return;
    }
    if (this.permissionTarget === 'session') {
      if (preset === this.permissionCurrentFor('session')) {
        this.permissionDraft = '';
        this.permissionNote = '';
        this.closeSheet();
        return;
      }
      if (permissionNeedsConfirm(preset)) {
        this.permissionPending = preset;
        this.permissionAck = false;
        this.permissionNote = '';
        this.permissionConfirmOpen = true;
        return;
      }
      this.applySessionPermissionSelection(preset);
      return;
    }
    if (this.permissionTarget === 'new') {
      const inNewSheet: boolean = this.sheet === 'new';
      const sameAsCurrent: boolean = preset === this.permissionCurrentFor('new');
      if (!sameAsCurrent && permissionNeedsConfirm(preset)) {
        this.permissionPending = preset;
        this.permissionAck = false;
        this.permissionNote = '';
        this.permissionConfirmOpen = true;
        return;
      }
      if (inNewSheet) {
        this.newPermissionPreset = preset;
        this.permissionConfirmOpen = false;
        this.permissionPending = '';
        this.permissionAck = false;
        this.permissionNote = '';
        this.clearPermissionSheetState();
        this.newSessionPage = '';
        return;
      }
      if (sameAsCurrent) {
        this.closeSheet();
        return;
      }
      this.applyNewPermissionSelection(preset);
      return;
    }
    if (preset === this.permissionCurrentFor('default')) {
      this.permissionDraft = preset;
      this.permissionNote = '';
      return;
    }
    if (permissionNeedsConfirm(preset)) {
      this.permissionPending = preset;
      this.permissionAck = false;
      this.permissionNote = '';
      this.permissionConfirmOpen = true;
      return;
    }
    this.permissionDraft = preset;
    this.permissionNote = '';
  }

  /** 首页新会话权限：UI 立即生效并关闭浮窗，不等待 Host；创建会话后再补给该会话。 */
  private applyNewPermissionSelection(preset: string): void {
    if (preset.length === 0) {
      return;
    }
    this.permissionConfirmOpen = false;
    this.permissionPending = '';
    this.permissionAck = false;
    this.permissionNote = '';
    this.newPermissionPreset = preset;
    if (this.sheet === 'new') {
      this.clearPermissionSheetState();
      this.newSessionPage = '';
      return;
    }
    this.closeSheet();
  }

  /** 新会话建好后等 UI 快照切到该会话，再乐观应用权限并后台补发 Host 命令。 */
  private scheduleCreatedSessionPermission(sessionId: string, preset: string): void {
    if (sessionId.length === 0 || preset.length === 0) {
      return;
    }
    this.pendingCreatedSessionPermissionId = sessionId;
    this.pendingCreatedSessionPermissionPreset = preset;
    if (this.snap.selectedSessionId === sessionId) {
      this.activatePendingCreatedSessionPermission();
    }
  }

  private activatePendingCreatedSessionPermission(): void {
    const preset: string = this.pendingCreatedSessionPermissionPreset;
    this.pendingCreatedSessionPermissionId = '';
    this.pendingCreatedSessionPermissionPreset = '';
    if (preset.length === 0) {
      return;
    }
    this.enqueueSessionPermission(preset);
  }

  /** 会话权限乐观更新：UI 立即选中并关闭面板，Host 命令在串行队列里后台执行，失败再回滚提示。 */
  private applySessionPermissionSelection(preset: string): void {
    if (preset.length === 0) {
      return;
    }
    this.permissionConfirmOpen = false;
    this.permissionPending = '';
    this.permissionAck = false;
    this.permissionNote = '';
    this.enqueueSessionPermission(preset);
    this.closeSheet();
  }

  private enqueueSessionPermission(preset: string): void {
    const sessionId: string = this.snap.selectedSessionId;
    if (preset.length === 0 || sessionId.length === 0) {
      return;
    }
    this.desiredSessionPermission = preset;
    this.desiredSessionPermissionSession = sessionId;
    this.desiredSessionPermissionKey = `${sessionId}|${preset}`;
    this.lastSavedSessionPermissionKey = '';
    this.optimisticSessionPermissionPreset = preset;
    this.optimisticSessionPermissionActive = true;
    this.notice = '';
    this.permissionSaveChain = this.permissionSaveChain.then(async (): Promise<void> => {
      await this.drainDesiredSessionPermission();
    }).catch((_err: Object): void => {});
  }

  private async drainDesiredSessionPermission(): Promise<void> {
    const key: string = this.desiredSessionPermissionKey;
    if (key.length === 0 || key === this.lastSavedSessionPermissionKey) {
      return;
    }
    if (this.desiredSessionPermissionSession !== this.snap.selectedSessionId) {
      return;
    }
    const preset: string = this.desiredSessionPermission;
    let note: ActionNotice;
    try {
      note = await this.hub.setSessionPermission(preset);
    } catch (e) {
      if (this.desiredSessionPermissionKey === key) {
        this.optimisticSessionPermissionActive = false;
        this.optimisticSessionPermissionPreset = '';
        this.notice = `切换会话权限失败：${(e as Error).message}`;
      }
      return;
    }
    if (this.desiredSessionPermissionKey !== key) {
      return;
    }
    const err: string = actionError(note, ['permission.session.set']);
    if (err.length > 0) {
      this.optimisticSessionPermissionActive = false;
      this.optimisticSessionPermissionPreset = '';
      const reason: string = note.code === 'permission.session.none' ? '请先选择一个会话'
        : (note.code === 'offline' ? '当前未连接 Host' : err);
      this.notice = `切换会话权限失败：${reason}`;
      return;
    }
    this.lastSavedSessionPermissionKey = key;
  }

  private onPermissionDefaultClick(): void {
    if (this.permissionTarget !== 'default' || this.permissionBusy || this.permissionDone
      || !this.permissionCanEdit()) {
      return;
    }
    const preset: string = this.permissionDraftValue();
    if (preset.length === 0) {
      return;
    }
    if (permissionNeedsConfirm(preset) && preset !== this.permissionCurrentFor('default')) {
      this.permissionPending = preset;
      this.permissionAck = false;
      this.permissionNote = '';
      this.permissionConfirmOpen = true;
      return;
    }
    this.applyPermission(preset).catch((_err: Object) => {});
  }

  private async applyPermission(preset: string): Promise<void> {
    if (this.permissionTarget === 'session') {
      if (preset.length === 0 || !this.permissionCanEdit()) {
        return;
      }
      this.applySessionPermissionSelection(preset);
      return;
    }
    if (this.permissionTarget === 'new') {
      if (preset.length === 0 || !this.permissionCanEdit()) {
        return;
      }
      this.applyNewPermissionSelection(preset);
      return;
    }
    if (this.permissionBusy || this.permissionDone || preset.length === 0) {
      return;
    }
    const gen: number = ++this.permissionGen;
    this.permissionBusy = true;
    this.permissionNote = '';
    try {
      const note: ActionNotice = await this.hub.setDefaultPermission(preset);
      if (gen !== this.permissionGen) {
        return;
      }
      if (note.code === 'permission.default.set') {
        this.permissionPending = '';
        this.permissionAck = false;
        this.permissionConfirmOpen = false;
        const label: string = this.permissionLabelForTarget(preset, 'default');
        this.cachedPermissionActive = true;
        this.cachedPermissionPreset = preset;
        this.cachedPermissionLabel = permissionLabelOf(preset, this.permissionOptionsFor('default'));
        this.syncPermissionChipLabel();
        this.persistMobileDefaultsCache();
        this.permissionDraft = preset;
        this.permissionNote = `已设置新会话默认权限：${label}`;
        this.hub.refreshPermissionCatalog().catch((_err: Object) => {});
        this.hub.refreshSettings().catch((_err: Object) => {});
        this.permissionDone = true;
        this.permissionCloseTimer = setTimeout((): void => {
          this.permissionCloseTimer = -1;
          if (gen !== this.permissionGen) {
            return;
          }
          this.permissionDone = false;
          this.closeSheet();
        }, 900);
      } else {
        const reason: string = note.params['reason'] ?? '';
        this.permissionNote = reason.length > 0
          ? `设置默认权限失败：${reason}`
          : '设置默认权限失败，请检查 Host 权限设置是否可写。';
      }
    } catch (e) {
      if (gen === this.permissionGen) {
        this.permissionNote = `修改权限失败：${(e as Error).message}`;
      }
    } finally {
      if (gen === this.permissionGen) {
        this.permissionBusy = false;
      }
    }
  }

  private generalGroups(): SettingGroup[] {
    return this.derivedGeneralGroups;
  }

  /** 手机端通用设置过滤：已在「主题/模型设置/权限」提供的项，以及内部 onboarding 状态不再重复展示。 */
  private phoneGeneralGroups(groups: SettingGroup[]): SettingGroup[] {
    const projected: SettingGroup[] = projectGeneralGroups(groups);
    const out: SettingGroup[] = [];
    for (let i = 0; i < projected.length; i++) {
      const group: SettingGroup = projected[i];
      const items: SettingItem[] = [];
      for (let j = 0; j < group.items.length; j++) {
        const item: SettingItem = group.items[j];
        if (generalSettingVisible(item.key)) {
          items.push(item);
        }
      }
      if (items.length > 0) {
        const filteredGroup: SettingGroup = { title: group.title, items: items };
        out.push(filteredGroup);
      }
    }
    return out;
  }

  private generalPageTitle(): string {
    return this.generalPage.length > 0 ? generalGroupLabel(this.generalPage) : '通用设置';
  }

  private generalPageSubtitle(): string {
    return this.generalPage.length > 0 ? generalGroupSummary(this.generalPage) : 'Host 通用设置';
  }

  private generalActiveItems(): SettingItem[] {
    const groups: SettingGroup[] = this.generalGroups();
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].title === this.generalPage) {
        return groups[i].items;
      }
    }
    return [];
  }

  /** 去掉 hint 里的「Host 设置项 key」，只保留对用户有意义的说明。 */
  private async refreshGeneralSettings(): Promise<void> {
    if (this.generalRefreshing) {
      return;
    }
    this.generalRefreshing = true;
    this.settingsNote = '正在刷新通用设置…';
    try {
      await this.hub.refreshSettings();
      this.settingsNote = '通用设置已刷新';
    } catch (e) {
      this.settingsNote = `刷新设置失败：${(e as Error).message}`;
    } finally {
      this.generalRefreshing = false;
    }
  }

  private generalActiveItem(): SettingItem | undefined {
    if (this.generalItemKey.length === 0) {
      return undefined;
    }
    return this.findSettingItem(this.generalItemKey);
  }

  private generalItemWritable(): boolean {
    const item: SettingItem | undefined = this.generalActiveItem();
    return item !== undefined && item.hostWritable && !item.readOnly;
  }

  private generalActiveItemUserSet(): boolean {
    const item: SettingItem | undefined = this.generalActiveItem();
    return item !== undefined && item.userSet;
  }

  private generalActiveItemList(): SettingItem[] {
    const item: SettingItem | undefined = this.generalActiveItem();
    if (item === undefined) {
      return [];
    }
    return [item];
  }

  private async saveGeneralItem(): Promise<void> {
    const item: SettingItem | undefined = this.generalActiveItem();
    if (item === undefined || this.settingBusy) {
      return;
    }
    this.settingBusy = true;
    this.settingsNote = '';
    try {
      let value: Object = this.generalItemDraft;
      if (item.kind === SettingKind.TEXT) {
        const parsed: SettingInputResult = parseSettingInput(item, this.generalItemDraft);
        if (!parsed.ok) {
          this.settingsNote = parsed.message;
          return;
        }
        value = parsed.value as Object;
      } else if (item.kind === SettingKind.TOGGLE) {
        value = this.generalItemSwitch as Object;
      } else if (item.kind !== SettingKind.CHOICE) {
        this.settingsNote = '此设置形态暂不支持在手机端编辑。';
        return;
      }
      const result = await this.hub.writeSetting(item.key, value);
      this.settingsNote = result.message;
      if (result.outcome === SettingsWriteOutcome.OK) {
        this.generalItemKey = '';
        this.generalItemDraft = '';
        this.generalItemSwitch = false;
      }
    } catch (e) {
      this.settingsNote = `写入设置失败：${(e as Error).message}`;
    } finally {
      this.settingBusy = false;
    }
  }

  private async restoreGeneralItemDefault(): Promise<void> {
    const item: SettingItem | undefined = this.generalActiveItem();
    if (item === undefined || this.settingBusy) {
      return;
    }
    this.settingBusy = true;
    this.settingsNote = '';
    try {
      const result = await this.hub.unsetSetting(item.key);
      this.settingsNote = result.message;
      if (result.outcome === SettingsWriteOutcome.OK) {
        this.generalItemKey = '';
        this.generalItemDraft = '';
        this.generalItemSwitch = false;
      }
    } catch (e) {
      this.settingsNote = `恢复默认失败：${(e as Error).message}`;
    } finally {
      this.settingBusy = false;
    }
  }

  private startCopyPreset(preset: AgentPresetRow): void {
    this.presetFromId = preset.id;
    this.presetCopyId = `${preset.id}-copy`;
    this.presetCopyName = `${preset.name.length > 0 ? preset.name : preset.id} 副本`;
    this.presetViewId = '';
    this.presetViewText = '';
    this.settingsNote = '';
  }

  private async confirmCopyPreset(): Promise<void> {
    const id: string = this.presetCopyId.trim();
    const name: string = this.presetCopyName.trim();
    const note: ActionNotice = await this.hub.copyAgentPreset(this.presetFromId, id, name);
    if (note.code === 'preset.copied') {
      this.settingsNote = `已复制预设：${name}`;
      this.presetFromId = '';
    } else {
      const reason: string = note.params['reason'] ?? note.code;
      this.settingsNote = `复制预设失败：${reason}`;
    }
  }

  private async viewPreset(preset: AgentPresetRow): Promise<void> {
    this.presetViewId = preset.id;
    this.presetViewText = '正在读取预设内容…';
    const text: string = await this.hub.readAgentPreset(preset.id);
    if (this.presetViewId !== preset.id) {
      return;
    }
    const clipped: string = text.length > 4000 ? `${text.substring(0, 4000)}…` : text;
    this.presetViewText = clipped.length > 0 ? clipped : '没有读取到预设内容。';
  }

  private async diagnoseNow(): Promise<void> {
    this.diagnosticsNote = '正在运行诊断…';
    try {
      await this.hub.diagnose();
      this.diagnosticsNote = '诊断检查已完成，结果已记录到运行日志。';
    } catch (e) {
      this.diagnosticsNote = `诊断失败：${(e as Error).message}`;
    }
  }

  private openCommandsSheet(): void {
    this.notice = '';
    this.hub.refreshCommands().catch((_err: Object) => {});
    this.showSheet('commands');
  }

  private chooseCommand(cmd: CommandCandidate): void {
    const hint: string = cmd.args.trim();
    this.sessionInput.edit(`${cmd.name} `);
    this.syncEditor();
    this.closeSheet();
    this.notice = hint.length > 0
      ? `已填入 ${cmd.name}（参数：${hint}），补充后发送即可执行`
      : `已填入 ${cmd.name}，发送即可执行`;
  }

  private openFilesSheet(): void {
    this.notice = '';
    if (this.snap.selectedSessionId.length > 0) {
      this.hub.openWorkspace(this.snap.selectedSessionId).catch((_err: Object) => {});
    }
    this.showSheet('files');
  }

  private collectFileRows(nodes: FileNode[], depth: number, out: FileTreeRow[]): void {
    for (let i = 0; i < nodes.length; i++) {
      const node: FileNode = nodes[i];
      out.push({ node: node, depth: depth });
      if (node.kind === NodeKind.DIRECTORY && node.children.length > 0) {
        this.collectFileRows(node.children, depth + 1, out);
      }
    }
  }

  private fileTreeRows(): FileTreeRow[] {
    if (this.fileTreeVersion === this.snapshotVersion) {
      return this.fileTreeCache;
    }
    const out: FileTreeRow[] = [];
    this.collectFileRows(this.snap.fileNodes, 0, out);
    this.fileTreeCache = out;
    this.fileTreeVersion = this.snapshotVersion;
    return out;
  }

  private tapFileNode(node: FileNode): void {
    if (node.kind === NodeKind.DIRECTORY) {
      this.hub.toggleDirectory(node.path).catch((_err: Object) => {});
    } else {
      this.hub.openFile(node.path, node.name).catch((_err: Object) => {});
    }
  }

  private onComposerChip(kind: string): void {
    if (kind === 'model') {
      this.openModelSheet();
    } else if (kind === 'permission') {
      this.openPermissionSheet('session');
    } else if (kind === 'commands') {
      this.openCommandsSheet();
    } else if (kind === 'files') {
      this.openFilesSheet();
    } else if (kind === 'attach') {
      this.addAttachment().catch((_err: Object) => {});
    } else if (kind === 'camera') {
      this.addPhoto().catch((_err: Object) => {});
    } else if (kind === 'image') {
      this.addAttachment(true).catch((_err: Object) => {});
    } else if (kind === 'goal') {
      this.openSessionGoalEditor();
    } else if (kind === 'plan') {
      this.togglePlan().catch((_err: Object) => {});
    }
  }

  private openComposerSheet(): void {
    this.notice = '';
    this.showSheet('composer');
    this.startComposerReveal();
  }

  private startComposerReveal(): void {
    if (this.composerRevealTimer >= 0) {
      clearInterval(this.composerRevealTimer);
      this.composerRevealTimer = -1;
    }
    this.composerRevealStep = 0;
    this.composerRevealTimer = setInterval((): void => {
      if (this.composerRevealStep >= 6) {
        clearInterval(this.composerRevealTimer);
        this.composerRevealTimer = -1;
        return;
      }
      this.composerRevealStep = this.composerRevealStep + 1;
    }, 46);
  }

  private startSheetReveal(): void {
    if (this.sheetRevealTimer >= 0) {
      clearTimeout(this.sheetRevealTimer);
      this.sheetRevealTimer = -1;
    }
    this.sheetReveal = false;
    this.sheetRevealTimer = setTimeout((): void => {
      this.sheetReveal = true;
      this.sheetRevealTimer = -1;
    }, 60);
  }

  private stopSheetReveal(): void {
    if (this.sheetRevealTimer >= 0) {
      clearTimeout(this.sheetRevealTimer);
      this.sheetRevealTimer = -1;
    }
  }

  private composerRevealOpacity(index: number): number {
    return this.composerRevealStep > index ? 1 : 0;
  }

  private composerRevealOffset(index: number): number {
    return this.composerRevealStep > index ? 0 : 18;
  }

  private homeComposerAttachmentExtra(): number {
    return this.homeInput.files.length > 0 ? 102 : 0;
  }

  private homeComposerChipExtra(): number {
    return this.homeInput.plan || this.homeInput.goal.length > 0 ? 46 : 0;
  }

  private compactHome(): boolean {
    return this.shortHomeViewport || this.keyboardOpen;
  }

  /** 紧凑布局减少 36vp 输入高度和 10vp 工具条间距；附件条 90vp + 12vp 间距，计划/目标 34vp + 12vp 间距。 */
  private homeComposerBlockHeight(): number {
    return (this.compactHome() ? 198 : 244) + this.homeComposerAttachmentExtra() + this.homeComposerChipExtra();
  }

  private homeComposerBarHeight(): number {
    return this.compactHome() ? this.homeComposerBlockHeight() + 30 : 340 + this.homeComposerAttachmentExtra();
  }

  private homeCanSend(): boolean {
    return (this.homeInput.text.trim().length > 0 || this.homeInput.files.length > 0)
      && !(this.dictation !== undefined && this.dictationActive())
      && !this.homeAttachBusy && !this.connectBusy && this.composerHost === this.activeHostId
      && !this.sending && this.snap.phase === HubPhase.LIVE;
  }

  private addHomeStaged(picked: PickedFile): void {
    const next: PickedFile[] = this.homeInput.files.slice();
    next.push(picked);
    this.getUIContext().animateTo({ curve: curves.springMotion(0.34, 0.86) }, (): void => {
      this.homeInput.markEdited();
      this.homeInput.files = next;
    });
    this.notice = `已添加「${picked.name}」`;
  }

  private removeHomeStaged(index: number): void {
    if (index < 0 || index >= this.homeInput.files.length) {
      return;
    }
    const next: PickedFile[] = this.homeInput.files.slice();
    next.splice(index, 1);
    this.getUIContext().animateTo({ duration: 240, curve: Curve.EaseOut }, (): void => {
      this.homeInput.markEdited();
      this.homeInput.files = next;
    });
  }

  private async pickHomeStaged(kind: string): Promise<void> {
    if (this.homeAttachBusy) {
      return;
    }
    this.closeSheet();
    const target: MobileHomeDraft = this.homeInput;
    this.homeAttachBusy = true;
    this.systemPickerActive = true;
    try {
      const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
      let picked: PickedFile;
      if (kind === 'file') {
        picked = await pickDocument(ctx);
      } else if (kind === 'image') {
        picked = await pickImage(ctx);
      } else {
        picked = await takePhoto(ctx);
      }
      this.systemPickerActive = false;
      if (picked.outcome === PickOutcome.CANCELLED) {
        return;
      }
      if (picked.outcome === PickOutcome.TOO_LARGE || picked.outcome === PickOutcome.FAILED) {
        this.notice = picked.reason.length > 0 ? picked.reason : '选择失败';
        return;
      }
      if (kind === 'image' && picked.mediaType.indexOf('image/') !== 0) {
        picked.mediaType = 'image/jpeg';
      }
      if (this.homeInput === target) {
        this.addHomeStaged(picked);
      }
    } catch (e) {
      this.notice = '添加内容失败';
    } finally {
      this.homeAttachBusy = false;
      this.systemPickerActive = false;
      this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    }
  }

  private toggleHomePlanNext(): void {
    const next: boolean = !this.homeInput.plan;
    this.homeInput.plan = next;
    this.closeSheet();
    this.notice = next ? '已开启计划模式：新会话会先规划再执行' : '已关闭计划模式';
  }

  private openSessionGoalEditor(): void {
    if (!this.detailOpen || this.snap.selectedSessionId.length === 0) {
      return;
    }
    this.goalRequest++;
    this.goalSession = this.snap.selectedSessionId;
    this.goalHost = this.activeHostId;
    this.goalGeneration = this.connectGeneration;
    this.homeGoalDraft = this.snap.goalText;
    this.showSheet('sessionGoal');
  }

  private currentGoalEditor(request: number): boolean {
    return this.sheet === 'sessionGoal' && request === this.goalRequest
      && this.goalGeneration === this.connectGeneration && this.goalHost === this.activeHostId
      && this.detailOpen && this.goalSession.length > 0 && this.goalSession === this.snap.selectedSessionId
      && this.goalSession === this.hub.snapshot().selectedSessionId;
  }

  private async submitSessionGoal(): Promise<void> {
    const request: number = this.goalRequest;
    const objective: string = this.homeGoalDraft.trim();
    if (this.sessionGoalBusy || objective.length === 0) {
      return;
    }
    if (!this.currentGoalEditor(request)) {
      this.closeSheet();
      return;
    }
    this.sessionGoalBusy = true;
    try {
      const note: ActionNotice = await this.hub.createGoal(objective);
      if (!this.currentGoalEditor(request)) {
        return;
      }
      const error: string = actionError(note, ['goal.created']);
      if (error.length > 0) {
        this.getUIContext().getPromptAction().showToast({ message: error });
        return;
      }
      this.closeSheet();
      this.hub.refreshGoal().catch((_err: Object) => {});
    } catch (e) {
      if (this.currentGoalEditor(request)) {
        this.getUIContext().getPromptAction().showToast({ message: $r('app.string.mobile_add_goal_failed') });
      }
    } finally {
      if (this.goalRequest === request) {
        this.sessionGoalBusy = false;
      }
    }
  }

  private openHomeGoalEditor(): void {
    this.homeGoalDraft = this.homeInput.goal;
    this.showSheet('goal');
  }

  private submitHomeGoal(): void {
    const text: string = this.homeGoalDraft.trim();
    if (text.length === 0) {
      return;
    }
    this.homeInput.goal = text;
    this.homeGoalDraft = '';
    this.closeSheet();
    this.notice = `已设定目标「${text}」，发送后生效`;
  }

  private clearHomeGoal(): void {
    this.homeInput.goal = '';
    this.homeGoalDraft = '';
  }

  private async togglePlan(): Promise<void> {
    if (this.snap.selectedSessionId.length === 0) {
      this.notice = '请先选择一个会话';
      return;
    }
    const note: ActionNotice = await this.hub.executeCommand('/plan');
    const err: string = actionError(note, ['command.executed']);
    if (err.length > 0) {
      this.notice = `切换计划模式失败：${err}`;
    }
  }

  private attachmentMeta(att: PendingAttachment): string {
    return formatBytes(att.bytes);
  }

  private async addAttachment(fromGallery: boolean = false): Promise<void> {
    if (this.attachBusy || this.sending || this.connectBusy) {
      return;
    }
    if (this.snap.selectedSessionId.length === 0) {
      this.notice = '请先选择一个会话再添加附件';
      return;
    }
    const generation: number = this.connectGeneration;
    const targetHost: string = this.activeHostId || this.composerHost || '';
    const sid: string = this.snap.selectedSessionId;
    this.attachBusy = true;
    this.systemPickerActive = true;
    try {
      const ctx: common.Context = getContext(this);
      const picked: PickedFile = fromGallery ? await pickImage(ctx) : await pickDocument(ctx);
      this.systemPickerActive = false;
      if (picked.outcome === PickOutcome.CANCELLED) {
        return;
      }
      if (picked.outcome === PickOutcome.TOO_LARGE || picked.outcome === PickOutcome.FAILED) {
        if (generation === this.connectGeneration && sid === this.hub.snapshot().selectedSessionId) {
          this.notice = picked.reason.length > 0 ? picked.reason : '选择文件失败';
        }
        return;
      }
      if (generation !== this.connectGeneration || sid !== this.hub.snapshot().selectedSessionId) {
        return;
      }
      const mediaType: string = fromGallery && picked.mediaType.indexOf('image/') !== 0
        ? 'image/jpeg' : picked.mediaType;
      const outcome: AttachOutcome = await this.hub.attachLocalFile(picked.name, picked.base64,
        picked.bytes, mediaType, undefined, picked.uri);
      const visible: boolean = generation === this.connectGeneration
        && targetHost === (this.activeHostId || this.composerHost || '')
        && sid === this.hub.snapshot().selectedSessionId;
      if (!outcome.ok && visible) {
        this.notice = `附件「${picked.name}」添加失败：${outcome.reason}`;
      }
    } catch (e) {
      if (generation === this.connectGeneration && sid === this.hub.snapshot().selectedSessionId) {
        this.notice = '添加附件失败';
      }
    } finally {
      this.attachBusy = false;
      this.systemPickerActive = false;
      this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    }
  }

  /** 系统相机拍照入会话（F3，无需 CAMERA 权限）；与附件共用同一上传链路。 */
  private async addPhoto(): Promise<void> {
    if (this.attachBusy || this.sending || this.connectBusy) {
      return;
    }
    if (this.snap.selectedSessionId.length === 0) {
      this.notice = '请先选择一个会话再拍照';
      return;
    }
    const generation: number = this.connectGeneration;
    const targetHost: string = this.activeHostId || this.composerHost || '';
    const sid: string = this.snap.selectedSessionId;
    this.attachBusy = true;
    this.systemPickerActive = true;
    try {
      const picked: PickedFile = await takePhoto(getContext(this) as common.UIAbilityContext);
      this.systemPickerActive = false;
      if (picked.outcome === PickOutcome.CANCELLED) {
        return;
      }
      if (picked.outcome === PickOutcome.TOO_LARGE || picked.outcome === PickOutcome.FAILED) {
        if (generation === this.connectGeneration && sid === this.hub.snapshot().selectedSessionId) {
          this.notice = picked.reason.length > 0 ? picked.reason : '拍照失败';
        }
        return;
      }
      if (generation !== this.connectGeneration || sid !== this.hub.snapshot().selectedSessionId) {
        return;
      }
      const outcome: AttachOutcome = await this.hub.attachLocalFile(picked.name, picked.base64,
        picked.bytes, picked.mediaType, undefined, picked.uri);
      const visible: boolean = generation === this.connectGeneration
        && targetHost === (this.activeHostId || this.composerHost || '')
        && sid === this.hub.snapshot().selectedSessionId;
      if (!outcome.ok && visible) {
        this.notice = `照片「${picked.name}」添加失败：${outcome.reason}`;
      }
    } catch (e) {
      if (generation === this.connectGeneration && sid === this.hub.snapshot().selectedSessionId) {
        this.notice = '拍照失败';
      }
    } finally {
      this.attachBusy = false;
      this.systemPickerActive = false;
      this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    }
  }

  private removeAttachment(receiptId: string): void {
    this.hub.removeAttachment(receiptId);
  }

  private async steerQueued(item: QueuedItem): Promise<void> {
    const ok: boolean = await this.hub.steerQueuedItem(item.id);
    if (!ok) {
      const fresh: HubSnapshot = this.hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '插话失败';
    }
  }

  private async removeQueued(item: QueuedItem): Promise<void> {
    const ok: boolean = await this.hub.removeQueuedItem(item.id);
    if (!ok) {
      const fresh: HubSnapshot = this.hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '移除排队项失败';
    }
  }

  private findCommandForText(text: string): CommandCandidate | undefined {
    const trimmed: string = text.trim();
    if (!trimmed.startsWith('/')) {
      return undefined;
    }
    const space: number = trimmed.indexOf(' ');
    const token: string = space >= 0 ? trimmed.substring(0, space) : trimmed;
    for (let i = 0; i < this.snap.commands.length; i++) {
      const cmd: CommandCandidate = this.snap.commands[i];
      if (cmd.name === token) {
        return cmd;
      }
    }
    return undefined;
  }

  /**
   * 对话视图条目：同一用户消息之后、下一条用户消息之前的助手消息 / 思考 / 工具 / 错误
   * 合并到一张助手卡，避免 Host 分步落盘的大模型输出显示成很多段。
   * 空内容助手事件（只有 tool-call 块）不单独成卡；对应工具卡直接并入同一轮。
   */
  private conversationEntries(): ConversationEntry[] {
    if (this.entriesReady) {
      return this.cachedEntries;
    }
    const out: ConversationEntry[] = [];
    let current: ConversationEntry | undefined = undefined;
    const trajectory: TrajectoryItem[] = this.snap.trajectory;
    for (let i = 0; i < trajectory.length; i++) {
      const item: TrajectoryItem = trajectory[i];
      if (item.internal) {
        continue;
      }
      // 系统注入的上下文提醒不是用户可见对话（官方 Web 会话区同样不展示）
      if (item.kind === TrajectoryKind.MESSAGE
        && item.body.trimStart().startsWith('<system-reminder>')) {
        continue;
      }
      if (item.kind === TrajectoryKind.MESSAGE && item.speaker === Speaker.USER) {
        if (current !== undefined) {
          if (conversationEntryHasContent(current)) {
            out.push(current);
          }
          current = undefined;
        }
        const entry: ConversationEntry = newConversationEntry(`user:${item.id}`, 'user', item.at, item);
        entry.body = item.body;
        out.push(entry);
        continue;
      }
      if (item.kind === TrajectoryKind.MESSAGE || item.kind === TrajectoryKind.REASONING
        || item.kind === TrajectoryKind.TOOL || item.kind === TrajectoryKind.ERROR) {
        if (current === undefined) {
          current = newConversationEntry(`assistant:${item.id}`, 'assistant', item.at, item);
        }
        if (item.at > current.at) {
          current.at = item.at;
        }
        if (item.kind === TrajectoryKind.MESSAGE) {
          if (item.reasoning.length > 0) {
            current.reasoning = joinConversationText(current.reasoning, item.reasoning);
          }
          if (item.body.length > 0) {
            current.body = joinConversationText(current.body, item.body);
            current.parts.push({ id: `text:${item.id}`, kind: 'text', text: item.body, item: item });
          }
          if (item.model.length > 0 && current.model.length === 0) {
            current.model = item.model;
          }
          if (item.streaming) {
            current.streaming = true;
          }
        } else if (item.kind === TrajectoryKind.REASONING) {
          current.reasoning = joinConversationText(current.reasoning, item.body);
        } else if (item.kind === TrajectoryKind.TOOL) {
          current.tools.push(item);
          current.parts.push({ id: `tool:${item.id}`, kind: 'tool', text: '', item: item });
        } else {
          const detail: string = item.title.length > 0 && item.title !== item.body
            ? joinConversationText(item.title, item.body) : item.body;
          const errorText: string = detail.length > 0 ? detail : '执行出错';
          current.errors = joinConversationText(current.errors, errorText);
          current.parts.push({ id: `error:${item.id}`, kind: 'error', text: errorText, item: item });
        }
        continue;
      }
      if (current !== undefined) {
        if (conversationEntryHasContent(current)) {
          out.push(current);
        }
        current = undefined;
      }
      const standalone: ConversationEntry = newConversationEntry(`item:${item.id}`, 'item', item.at, item);
      standalone.item = item;
      out.push(standalone);
    }
    if (current !== undefined && conversationEntryHasContent(current)) {
      out.push(current);
    }
    // 同位置和追加直接比较；前插、移除或重排时才索引剩余历史，保证未变条目的键稳定。
    let shifted: Map<string, ConversationEntry> | undefined = undefined;
    for (let i = 0; i < out.length; i++) {
      const next: ConversationEntry = out[i];
      let prior: ConversationEntry | undefined = this.cachedEntries[i];
      if (shifted === undefined && prior !== undefined && prior.id !== next.id) {
        shifted = new Map<string, ConversationEntry>();
        for (let j = i; j < this.cachedEntries.length; j++) {
          const old: ConversationEntry = this.cachedEntries[j];
          shifted.set(old.id, old);
        }
      }
      if (shifted !== undefined) {
        prior = shifted.get(next.id);
      }
      if (prior !== undefined && sameConversationEntry(prior, next)) {
        out[i] = prior;
      } else {
        // 助手卡收到新工具结果或正文时 ID 不变，必须换键；无需再拼接和哈希整段内容。
        this.conversationRevision++;
        next.key = `${next.id}#${this.conversationRevision}`;
      }
    }
    this.cachedEntries = out;
    this.entriesReady = true;
    return out;
  }

  /** 同步会话详情懒加载数据源：对话条目 + 待处理卡，供 LazyForEach 按变化重建。 */
  private rebuildConversationRows(): void {
    const entries: ConversationEntry[] = this.conversationEntries();
    const pending: PendingItem[] = this.pendingForSelected();
    const rows: ConversationRow[] = [];
    const style: string = `${this.chatBodyFontSize}:${this.chatCodeFontSize}`;
    const reuse: boolean = style === this.rowStyle;
    this.rowStyle = style;
    const oldCount: number = this.conversationRowSource.totalCount();
    for (let i = 0; i < entries.length; i++) {
      const entry: ConversationEntry = entries[i];
      if (reuse && i < oldCount) {
        const old: ConversationRow = this.conversationRowSource.getData(i);
        if (old.entry === entry) {
          rows.push(old);
          continue;
        }
      }
      const row: ConversationRow = {
        key: `entry:${entry.key}:${style}`,
        entry: entry,
        pending: undefined
      };
      rows.push(row);
    }
    for (let i = 0; i < pending.length; i++) {
      const item: PendingItem = pending[i];
      const row: ConversationRow = {
        key: `pending:${item.id}`,
        entry: undefined,
        pending: item
      };
      rows.push(row);
    }
    this.conversationRowSource.setData(rows);
  }

  private selectedSession(): SessionListItem | undefined {
    for (let i = 0; i < this.snap.sessions.length; i++) {
      if (this.snap.sessions[i].id === this.snap.selectedSessionId) {
        return this.snap.sessions[i];
      }
    }
    return undefined;
  }

  private phaseLabel(): string {
    if (this.connectBusy) {
      return '连接中…';
    }
    if (this.snap.phase === HubPhase.LIVE) {
      return '已连接';
    }
    if (this.snap.phase === HubPhase.CONNECTING) {
      return '连接中';
    }
    if (this.snap.phase === HubPhase.DEGRADED) {
      return '连接异常';
    }
    if (this.snap.phase === HubPhase.IDLE) {
      return '未连接';
    }
    return '连接中';
  }

  private phaseColor(): string {
    if (this.snap.phase === HubPhase.LIVE) {
      return Light.SUCCESS;
    }
    if (this.snap.phase === HubPhase.DEGRADED) {
      return Light.DANGER;
    }
    return Light.WARNING;
  }

  // ───────────────────────── 明亮主题通用构件 ─────────────────────────

  private tabTitle(): string {
    if (this.tab === TAB_SESSIONS) {
      return '会话';
    }
    if (this.tab === TAB_TASKS) {
      return '任务';
    }
    if (this.tab === TAB_ME) {
      return '我的';
    }
    return '首页';
  }

  private currentTabIndex(): number {
    if (this.tab === TAB_SESSIONS) {
      return 1;
    }
    if (this.tab === TAB_TASKS) {
      return 2;
    }
    if (this.tab === TAB_ME) {
      return 3;
    }
    return 0;
  }

  private switchTab(tab: string): void {
    this.cancelComposerFocusRestore();
    this.stopReadAloud();
    const prevIndex: number = this.currentTabIndex();
    this.tab = tab;
    this.detailOpen = false;
    this.notice = '';
    if (tab === TAB_SESSIONS && typeof this.rebuildGroups === 'function') {
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    }
    if (tab === TAB_TASKS) {
      this.hub.refreshSessions().catch((_err: Object): void => {});
    }
    if (tab === TAB_ME) {
      this.refreshAccountHeader();
    }
    const nextIndex: number = this.currentTabIndex();
    if (prevIndex === nextIndex) {
      return;
    }
    this.homeComposerFocused = false;
    this.conversationComposerFocused = false;
    this.tabSwitchProgrammatic = true;
    setTimeout((): void => {
      this.tabSwitchProgrammatic = false;
    }, 600);
    try {
      this.hdsTabs.changeIndex(nextIndex);
    } catch (e) {
      /* 首次渲染前控制器未绑定 */
      this.tabSwitchProgrammatic = false;
    }
  }

  /** 长按拖选页签的触感：预置偏硬效果更易感知，不支持时退回短时振动。 */
  private tabScrubHaptic(): void {
    try {
      const effect: vibrator.VibratePreset = {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_HARD
      };
      vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {
        tabTimeHaptic();
      });
    } catch (err) {
      tabTimeHaptic();
    }
  }

  private clearTabPressTimer(): void {
    if (this.tabPressTimer >= 0) {
      clearTimeout(this.tabPressTimer);
      this.tabPressTimer = -1;
    }
  }

  /** 悬浮页签栏四个页签项的横向命中区间（与 HdsTabs 默认底栏布局一致）。 */
  private tabIndexFromBarX(x: number): number {
    if (this.tabBarMonitorWidth <= 0) {
      return -1;
    }
    const nx: number = x / this.tabBarMonitorWidth;
    if (nx < 0.09 || nx > 0.91) {
      return -1;
    }
    const raw: number = Math.floor((nx - 0.1106) / 0.1945);
    if (raw < 0) {
      return 0;
    }
    if (raw > 3) {
      return 3;
    }
    return raw;
  }

  private endTabScrub(): void {
    if (!this.tabScrubActive) {
      return;
    }
    this.tabScrubActive = false;
    this.tabScrubIndex = -1;
  }

  /**
   * 页签栏被动触摸监听：不拦截、不消费事件，不主动切换页面，
   * 因此 HdsTabs 原生的点按跳转、长按光圈跟随和页面切换动画都保持原样。
   * 仅在页签栏区域长按进入拖选以及滑过相邻页签项时给出可感知的短振反馈。
   */
  private onTabBarTouchObserve(event: TouchEvent): void {
    let touch: TouchObject | undefined = undefined;
    if (event.touches.length > 0) {
      touch = event.touches[0];
    } else if (event.changedTouches.length > 0) {
      touch = event.changedTouches[0];
    }
    if (touch === undefined) {
      return;
    }
    this.lastTabBarTouchAt = Date.now();
    if (event.type === TouchType.Down) {
      this.clearTabPressTimer();
      this.tabScrubActive = false;
      this.tabScrubIndex = -1;
      this.tabPressIndex = -1;
      /* 只观察底部悬浮页签栏区域，内容区的滚动与长按不触发触觉反馈。 */
      if (this.keyboardOpen) {
        return;
      }
      this.tabPressStartX = touch.x;
      this.tabPressStartY = touch.y;
      this.tabPressIndex = this.tabIndexFromBarX(touch.x);
      if (this.tabPressIndex < 0) {
        return;
      }
      this.tabPressTimer = setTimeout((): void => {
        this.tabPressTimer = -1;
        if (this.tabPressIndex < 0) {
          return;
        }
        this.tabScrubActive = true;
        this.tabScrubIndex = this.tabPressIndex;
        this.tabScrubHaptic();
      }, 320);
    } else if (event.type === TouchType.Move) {
      if (this.tabScrubActive) {
        const nextIndex: number = this.tabIndexFromBarX(touch.x);
        if (nextIndex >= 0 && nextIndex !== this.tabScrubIndex) {
          this.tabScrubIndex = nextIndex;
          this.tabScrubHaptic();
        }
      } else if (this.tabPressIndex >= 0) {
        const dx: number = touch.x - this.tabPressStartX;
        const dy: number = touch.y - this.tabPressStartY;
        if (dx * dx + dy * dy > 400) {
          this.clearTabPressTimer();
          /* 未长按但横向滑过页签栏时也进入滑动反馈；纵向移动视为误触并取消。 */
          if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12) {
            this.tabScrubActive = true;
            const nextIndex: number = this.tabIndexFromBarX(touch.x);
            if (nextIndex >= 0 && nextIndex !== this.tabPressIndex) {
              this.tabScrubIndex = nextIndex;
              this.tabScrubHaptic();
            } else {
              this.tabScrubIndex = this.tabPressIndex;
            }
          } else {
            this.tabPressIndex = -1;
          }
        }
      }
    } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
      this.clearTabPressTimer();
      this.tabPressIndex = -1;
      this.endTabScrub();
    }
  }

  @Builder
  NavItem(tab: string, symbol: Resource, label: string) {
    Column() {
      Column({ space: 3 }) {
        SymbolGlyph(symbol)
          .fontSize(22)
          .fontColor([this.tab === tab && !this.detailOpen ? Light.ACCENT : Light.TEXT_TERTIARY])
        Text(label)
          .fontSize(12)
          .fontWeight(this.tab === tab && !this.detailOpen ? 600 : 400)
          .fontColor(this.tab === tab && !this.detailOpen ? Light.ACCENT : Light.TEXT_TERTIARY)
      }
      .width('100%')
      .height(48)
      .justifyContent(FlexAlign.Center)
      .borderRadius(RADIUS_TILE)
      .backgroundColor(this.tab === tab && !this.detailOpen ? Light.ACCENT_SOFT : Color.Transparent)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        this.switchTab(tab);
      })
    }
    .layoutWeight(1)
    .padding({ left: 4, right: 4 })
  }

  private homeModelLabel(): string {
    if (this.currentModelName.length > 0) return this.currentModelName;
    if (this.currentModelId.length > 0) return this.currentModelId;
    const def = this.snap.defaultSelection;
    if (def !== undefined && def.modelId.length > 0) return def.modelId;
    return '默认模型';
  }

  private computeHomePermissionLabel(): string {
    if (this.cachedPermissionActive && this.cachedPermissionPreset.length > 0) {
      return this.cachedPermissionLabel.length > 0 ? this.cachedPermissionLabel
        : permissionLabelOf(this.cachedPermissionPreset, this.snap.permissionDefaultOptions);
    }
    if (this.snap.permissionDefaultPreset.length > 0) {
      return permissionLabelOf(this.snap.permissionDefaultPreset, this.permissionOptionsFor('default'));
    }
    if (this.cachedPermissionPreset.length > 0) {
      return this.cachedPermissionLabel.length > 0 ? this.cachedPermissionLabel
        : permissionLabelOf(this.cachedPermissionPreset, this.permissionOptionsFor('default'));
    }
    return '工作区内修改';
  }

  private syncPermissionChipLabel(): void {
    const next: string = this.computeHomePermissionLabel();
    if (this.permissionChipLabel !== next) {
      this.permissionChipLabel = next;
    }
  }

  private homePermissionLabel(): string {
    return this.permissionChipLabel;
  }

  private homeNewPermissionLabel(): string {
    if (this.newPermissionPreset.length > 0) {
      return this.permissionLabelForTarget(this.newPermissionPreset, 'default');
    }
    return this.homePermissionLabel();
  }

  private homeNewPermissionGlyph(): WebUiGlyph {
    if (this.newPermissionPreset.length > 0) {
      return permissionWebGlyph(this.newPermissionPreset);
    }
    return this.homePermissionGlyph();
  }

  private homePermissionGlyph(): WebUiGlyph {
    if (this.cachedPermissionActive && this.cachedPermissionPreset.length > 0) {
      return permissionWebGlyph(this.cachedPermissionPreset);
    }
    if (this.snap.permissionDefaultPreset.length > 0) {
      return permissionWebGlyph(this.snap.permissionDefaultPreset);
    }
    if (this.snap.permissionsCurrent.length > 0) {
      return permissionWebGlyph(this.snap.permissionsCurrent);
    }
    return WebUiGlyph.SHIELD;
  }

  private currentPermissionGlyph(): WebUiGlyph {
    const current: string = this.sessionPermissionValue();
    if (current.length > 0) {
      return permissionWebGlyph(current);
    }
    return WebUiGlyph.SHIELD;
  }

  private onHomeMeta(kind: string): void {
    if (kind === 'host') {
      this.openHostPicker();
    } else if (kind === 'workspace') {
      this.openWorkspaceSheet();
    } else if (kind === 'permission') {
      // 首页权限胶囊只设置当前新会话的权限，不改全局默认权限
      this.openPermissionSheet('new');
    }
  }

  // ───────────────────────── 首页 ─────────────────────────

  @Builder
  StatusHint() {
    if (this.notice.length > 0) {
      Row({ space: 8 }) {
        SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
          .fontSize(16)
          .fontColor([Light.WARNING])
        Text(this.notice)
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .lineHeight(18)
          .layoutWeight(1)
          .maxLines(3)
      }
      .width('100%')
      .padding({ left: 12, right: 12, top: 10, bottom: 10 })
      .borderRadius(RADIUS_PILL)
      .backgroundColor(Light.WARNING_SOFT)
    }
  }

  @Builder
  SessionRow(item: SessionListItem) {
    PressSurface({
      radius: 22,
      baseColor: '#00000000',
      weight: 0,
      onTap: () => {
        this.openSession(item);
      }
    }) {
    Row({ space: 12 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph($r('sys.symbol.doc_text'))
          .fontSize(19)
          .fontColor([Light.ICON])
      }
      .width(40)
      .height(40)
      .borderRadius(13)
      .backgroundColor(Light.TILE_BG)
      .border({ width: 0.5, color: Light.TILE_BORDER })

      Column({ space: 3 }) {
        Row({ space: 6 }) {
          Text(sessionTitle(item))
            .fontSize(15)
            .fontWeight(500)
            .letterSpacing(0.1)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          if (item.running) {
            Text('运行中')
              .fontSize(12)
              .fontWeight(500)
              .letterSpacing(0.2)
              .fontColor(Light.SUCCESS)
              .padding({ left: 7, right: 7, top: 2, bottom: 2 })
              .borderRadius(9)
              .backgroundColor(Light.SUCCESS_SOFT)
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        Text(`${sessionCwdLabel(item.cwd)} · ${timeLabel(item.updatedAt)}`)
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      SymbolGlyph($r('sys.symbol.chevron_right'))
        .fontSize(12)
        .fontColor([Light.TEXT_TERTIARY])
    }
    .width('100%')
    .constraintSize({ minHeight: 66 })
    .padding({ left: 14, right: 12 })
    .alignItems(VerticalAlign.Center)
    .borderRadius(RADIUS_CARD)
    }
  }

  /** 会话页分组卡片内的单行：置顶标、运行态、标题与相对时间（外层 ListItemGroup 统一承载圆角卡片）。 */
  @Builder
  SessionCompactRow(item: SessionListItem) {
    Row({ space: 8 }) {
      if (this.isSessionPinned(item.id)) {
        SymbolGlyph($r('sys.symbol.pin_fill'))
          .fontSize(12)
          .fontColor([Light.ACCENT])
          .flexShrink(0)
      }
      if (item.running) {
        LoadingProgress()
          .width(14)
          .height(14)
          .color(Light.ACCENT)
          .flexShrink(0)
      }
      Text(sessionTitle(item))
        .fontSize(14.5)
        .fontWeight(500)
        .letterSpacing(0.1)
        .fontColor(item.blank ? Light.TEXT_SECONDARY : Light.TEXT)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      if (item.blank) {
        Text('未开始')
          .fontSize(12)
          .fontWeight(500)
          .fontColor(Light.TEXT_SECONDARY)
          .padding({ left: 7, right: 7, top: 2, bottom: 2 })
          .borderRadius(9)
          .backgroundColor(Light.TILE_BG)
          .maxLines(1)
      }
      Text(timeLabel(item.updatedAt))
        .fontSize(12)
        .fontColor(Light.TEXT_SECONDARY)
        .fontFeature('"tnum" on')
        .maxLines(1)
    }
    .width('100%')
    .height(52)
    .padding({ left: 16, right: 16 })
    .alignItems(VerticalAlign.Center)
    .backgroundColor(Light.SURFACE)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onTouch((event: TouchEvent): void => { this.onSessionRowTouch(item.id, event); })
    .onClick(() => {
      this.clickSessionRow(item);
    })
  }

  @Builder
  HomeMetaChip(label: string, kind: string, weight: number) {
    PressSurface({
      radius: RADIUS_CARD,
      baseColor: '#00000000',
      weight: weight,
      onTap: () => {
        this.onHomeMeta(kind);
      },
      onPress: (pressed: boolean): void => {
        this.homeComposerLight.otherPressed = pressed;
        this.onComposerControlPress(true, pressed);
      }
    }) {
      Row({ space: 5 }) {
        if (kind === 'host') {
          SymbolGlyph($r('sys.symbol.link'))
            .fontSize(13)
            .fontColor([Light.ACCENT])
        } else if (kind === 'workspace') {
          SymbolGlyph($r('sys.symbol.folder'))
            .fontSize(13)
            .fontColor([Light.WARNING])
        } else {
          WebUiIcon({ glyph: this.homeNewPermissionGlyph(), iconSize: 14, color: Light.SUCCESS, strokeWidth: 1.15 })
        }

        Text(kind === 'permission' ? this.homeNewPermissionLabel() : label)
          .fontSize(12.5)
          .fontWeight(500)
          .letterSpacing(0.1)
          .fontColor(Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .constraintSize({ maxWidth: '82%' })
      }
      .width('100%')
      .height(40)
      .padding({ left: 10, right: 10 })
      .justifyContent(FlexAlign.Center)
      .borderRadius(20)
      .backgroundColor(Light.TILE_BG)
      .border({ width: 0.5, color: this.nativeDark ? '#1FFFFFFF' : '#DCE3EE' })
      .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
      .systemMaterial(tintedMaterial('thin', true, this.nativeDark ? '#66181A21' : '#99FFFFFF', true,
        topControlLightColor(this.nativeDark)))
      .alignItems(VerticalAlign.Center)
    }
  }

  @Builder
  HomeAttachmentStrip() {
    Scroll() {
      Row({ space: 8 }) {
        ForEach(this.homeInput.files, (file: PickedFile, index: number) => {
          MobileAttachmentPreview({
            source: isImageStaged(file) ? file.uri : '',
            attachmentName: file.name,
            attachmentMeta: homeStagedMeta(file),
            isImage: isImageStaged(file),
            onRemove: (): void => {
              this.removeHomeStaged(index);
            },
            onRemoveTouch: (event: TouchEvent): void => {
              this.onComposerControlTouch(true, event);
            }
          })
        }, (file: PickedFile, index: number) => `staged:${index}:${file.name}:${file.bytes}:${file.uri}`)
      }
      .padding({ left: 4, right: 4 })
      .constraintSize({ minWidth: '100%' })
      .justifyContent(FlexAlign.Start)
    }
    .width('100%')
    .height(90)
    .scrollable(ScrollDirection.Horizontal)
    .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(18) })
    .scrollBar(BarState.Off)
  }

  @Builder
  HomeComposerBlock() {
    Column({ space: this.compactHome() ? 10 : 20 }) {
        // 悬浮输入卡
        Column({ space: 12 }) {
          if (this.homeInput.files.length > 0) {
            this.HomeAttachmentStrip()
          }
          TextArea({ text: $$this.homeInput.text, placeholder: '描述你想完成的任务…' })
            .id(COMPOSER_INPUT_ID_HOME)
            .enableKeyboardOnFocus(true)
            .stopBackPress(true)
            .onFocus((): void => {
              this.homeComposerFocused = true;
            })
            .onBlur((): void => {
              this.homeComposerFocused = false;
            })
            .onChange((text: string): void => { this.editHomeInput(text); })
            .accessibilityText('任务输入框')
            .fontSize(16)
            .lineHeight(24)
            .fontColor(Light.TEXT)
            .placeholderColor(Light.TEXT_TERTIARY)
            .backgroundColor(Color.Transparent)
            .borderRadius(0)
            .padding({ left: 4, right: 4 })
            .height(this.compactHome() ? 52 : 88)
            .width('100%')

          if (this.homeInput.plan || this.homeInput.goal.length > 0) {
            Scroll() {
              Row({ space: 8 }) {
                if (this.homeInput.plan) {
                  Row({ space: 5 }) {
                    WebUiIcon({ glyph: WebUiGlyph.PLAN, iconSize: 13, color: Light.ACCENT, strokeWidth: 1.15 })
                    Text('计划模式')
                      .fontSize(12)
                      .fontWeight(600)
                      .fontColor(Light.ACCENT)
                    SymbolGlyph($r('sys.symbol.xmark'))
                      .fontSize(12)
                      .fontColor([Light.ACCENT])
                  }
                  .height(32)
                  .padding({ left: 9, right: 8 })
                  .borderRadius(RADIUS_TILE)
                  .backgroundColor(Light.ACCENT_SOFT)
                  .alignItems(VerticalAlign.Center)
                  .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                  .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
                    .combine(TransitionEffect.scale({ x: 0.86, y: 0.86 }).animation({
                      duration: 300,
                      curve: curves.springMotion(0.34, 0.82)
                    })))
                  .focusOnTouch(false)
                  .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(true, event); })
                  .onClick(() => {
                    this.getUIContext().animateTo({ duration: 220, curve: Curve.EaseOut }, (): void => {
                      this.homeInput.plan = false;
                    });
                  })
                }
                if (this.homeInput.goal.length > 0) {
                  Row({ space: 5 }) {
                    WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 13, color: Light.ACCENT, strokeWidth: 1.15 })
                    Text(`目标 · ${this.homeInput.goal}`)
                      .fontSize(12)
                      .fontWeight(600)
                      .fontColor(Light.ACCENT)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .constraintSize({ maxWidth: 150 })
                    SymbolGlyph($r('sys.symbol.xmark'))
                      .fontSize(12)
                      .fontColor([Light.ACCENT])
                  }
                  .height(32)
                  .padding({ left: 9, right: 8 })
                  .borderRadius(RADIUS_TILE)
                  .backgroundColor(Light.ACCENT_SOFT)
                  .alignItems(VerticalAlign.Center)
                  .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                  .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
                    .combine(TransitionEffect.scale({ x: 0.86, y: 0.86 }).animation({
                      duration: 300,
                      curve: curves.springMotion(0.34, 0.82)
                    })))
                  .focusOnTouch(false)
                  .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(true, event); })
                  .onClick(() => {
                    this.getUIContext().animateTo({ duration: 220, curve: Curve.EaseOut }, (): void => {
                      this.clearHomeGoal();
                    });
                  })
                }
              }
              .padding({ left: 1, right: 1 })
              .constraintSize({ minWidth: '100%' })
              .justifyContent(FlexAlign.Start)
            }
            .width('100%')
            .height(34)
            .scrollable(ScrollDirection.Horizontal)
            .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(18) })
            .scrollBar(BarState.Off)
            .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
              .combine(TransitionEffect.translate({ y: -6 }).animation({ duration: 260, curve: Curve.EaseOut })))
          }

          Row({ space: 10 }) {
            Button({ type: ButtonType.Circle }) {
              if (this.homeAttachBusy) {
                LoadingProgress()
                  .width(18)
                  .height(18)
                  .color(Light.ACCENT)
              } else {
                SymbolGlyph($r('sys.symbol.plus'))
                  .fontSize(18)
                  .fontWeight(600)
                  .fontColor([this.homeInput.files.length > 0 || this.homeInput.plan || this.homeInput.goal.length > 0
                    ? Light.ACCENT : Light.ICON])
                  .rotate({ angle: this.homeToolsVisible ? 45 : 0 })
                  .animation({ duration: 280, curve: curves.springMotion(0.34, 0.82) })
              }
            }
            .width(40)
            .height(40)
            .backgroundColor(this.homeInput.files.length > 0 || this.homeInput.plan || this.homeInput.goal.length > 0
              ? Light.ACCENT_SOFT : Light.TILE_BG)
            .systemMaterial(tintedMaterial('thin', true,
              Light.GLASS_FILL, false, topControlLightColor(this.nativeDark)))
            .border({ width: 0.5, color: Light.TILE_BORDER })
            .animation({ duration: 240, curve: Curve.EaseOut })
            .focusOnTouch(false)
            .accessibilityText('添加内容或指令')
            .responseRegion({ x: -3, y: -3, width: 46, height: 46 })
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onTouch((event: TouchEvent) => { this.onHomeOtherTouch(event); })
            .onClick(() => { this.homeToolsVisible = true; })
            .bindPopup(this.homeToolsVisible, this.addMenuOptions(true))

            Blank()

            Row({ space: 5 }) {
              WebUiIcon({ glyph: WebUiGlyph.MODEL, iconSize: 15, color: Light.ACCENT, strokeWidth: 1.2 })
              Text(this.homeModelLabel())
                .fontSize(12)
                .fontWeight(500)
                .letterSpacing(0.1)
                .fontColor(Light.TEXT)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .constraintSize({ maxWidth: Math.max(0, Math.min(170, this.shellWidth - 284)) })
              SymbolGlyph($r('sys.symbol.chevron_right'))
                .fontSize(12)
                .fontColor([Light.TEXT_TERTIARY])
                .rotate({ angle: 90 })
            }
            .height(40)
            .padding({ left: 12, right: 10 })
            .borderRadius(20)
            .backgroundColor(Light.SURFACE_ALT)
            .systemMaterial(tintedMaterial('thin', true, Light.GLASS_FILL, false,
              topControlLightColor(this.nativeDark)))
            .border({ width: 0.5, color: Light.TILE_BORDER })
            .alignItems(VerticalAlign.Center)
            .focusOnTouch(false)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onTouch((event: TouchEvent) => { this.onHomeOtherTouch(event); })
            .onClick(() => {
              this.openModelSheet('default');
            })

            this.HomeDictationButton()

            HomeSendButton({
              lightState: this.homeComposerLight,
              accentTint: this.systemAccentTint(),
              dark: this.nativeDark,
              canSend: this.homeCanSend(),
              onTap: () => {
                this.quickSend().catch((_err: Object) => {});
              }
            })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        }
      .width('100%')
      .padding({ left: 14, right: 14, top: 18, bottom: 12 })
      .borderRadius(28)
      .backgroundColor(Light.CARD)
      .border({ width: 0.5, color: Light.CARD_BORDER })
      .shadow({ radius: 18, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 6 })
      .systemMaterial(tintedMaterial('thick', false,
        Light.GLASS_THICK, true))

        // 输入框下方工具栏（本机 / 工作空间 / 权限）
        Row({ space: 8 }) {
          this.HomeMetaChip(this.activeHostLabel(), 'host', 0.9)
          this.HomeMetaChip(this.workspaceLabel(), 'workspace', 1.55)
          this.HomeMetaChip(this.homeNewPermissionLabel(), 'permission', 1.15)
        }
        .width('100%')
        .height(40)
        .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .constraintSize({ minHeight: this.homeComposerBarHeight() - 30 })
    .alignItems(HorizontalAlign.Center)
  }


  @Builder
  HomeComposerTabBar() {
    Column() {
      this.HomeComposerBlock()
    }
    .width('100%')
    .height('100%')
    .padding({ left: 18, right: 18 })
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  /**
   * 沉浸光感材质仅对导航标题栏 / 横向 Tabs 底部 TabBar 生效。
   * 用一个单页签、透明背板的 HdsTabs 作为承载层，把输入卡放进底部 TabBar 区域；
   * 外层对齐滚动内容中的实际占位，用显式动画过渡，避免窗口 RESIZE 的原生布局动画
   * 先把承载层下推再拉回造成的输入卡抖动。
   */
  @Builder
  HomeComposerOverlay() {
    Stack({ alignContent: Alignment.TopStart }) {
      Row() {
        HdsTabs() {
          TabContent() {
          }
          .tabBar(this.HomeComposerTabBar())
        }
        // 承载层铺满屏幕，给输入卡四周阴影留出绘制空间；卡片自身由 TabBar 内边距保持原宽度
        .width('100%')
        .height(this.homeComposerBarHeight())
        .vertical(false)
        .scrollable(false)
        .barPosition(BarPosition.End)
        .barHeight(this.homeComposerBarHeight())
        .barBackgroundColor(Color.Transparent)
        .barBackgroundBlurStyle(BlurStyle.NONE)
        .focusOnTouch(false)
      }
      .width('100%')
      .height(this.homeComposerBarHeight())
      .justifyContent(FlexAlign.Center)
      .position({ x: 0, y: this.homeComposerY >= 0 ? this.homeComposerY : homeComposerTopY(this.compactHome() ? 18 + this.topInset : 193 + this.topInset) })
      .hitTestBehavior(HitTestMode.Transparent)
    }
    .width('100%')
    .height('100%')
    .translate({ y: -this.homeScrollY })
    .hitTestBehavior(HitTestMode.Transparent)
    .onAreaChange((_oldArea: Area, newArea: Area) => {
      const nextHeight: number = Number(newArea.height);
      if (nextHeight > 0) {
        const shortViewport: boolean = compactHomeViewport(nextHeight, false);
        if (this.shortHomeViewport !== shortViewport) {
          this.shortHomeViewport = shortViewport;
        }
      }
    })
  }

  private homeBootAccent(): string {
    return this.hostBootError.length > 0 ? Light.WARNING : Light.ACCENT;
  }

  /** 启动卡片循环动画：核心呼吸、光点绕轨、光环扩散、三点波依次起伏。 */
  private startHomeBootAnimations(): void {
    this.getUIContext().keyframeAnimateTo({ delay: 0, iterations: -1 }, [
      { duration: 900, curve: Curve.EaseInOut, event: () => { this.bootPulse = 0.3; } },
      { duration: 900, curve: Curve.EaseInOut, event: () => { this.bootPulse = 1; } }
    ]);
    this.getUIContext().animateTo({ duration: 2600, curve: Curve.Linear, iterations: -1 }, () => {
      this.bootSpin = 360;
    });
    this.getUIContext().animateTo({ duration: 1800, curve: Curve.EaseOut, iterations: -1 }, () => {
      this.bootHalo = 1;
    });
    this.getUIContext().keyframeAnimateTo({ delay: 0, iterations: -1 }, [
      { duration: 340, curve: Curve.EaseInOut, event: () => { this.bootDotA = 1; } },
      { duration: 340, curve: Curve.EaseInOut, event: () => { this.bootDotA = 0.28; } }
    ]);
    this.getUIContext().keyframeAnimateTo({ delay: -170, iterations: -1 }, [
      { duration: 340, curve: Curve.EaseInOut, event: () => { this.bootDotB = 1; } },
      { duration: 340, curve: Curve.EaseInOut, event: () => { this.bootDotB = 0.28; } }
    ]);
    this.getUIContext().keyframeAnimateTo({ delay: -340, iterations: -1 }, [
      { duration: 340, curve: Curve.EaseInOut, event: () => { this.bootDotC = 1; } },
      { duration: 340, curve: Curve.EaseInOut, event: () => { this.bootDotC = 0.28; } }
    ]);
  }

  @Builder
  HomeBootStatusCard() {
    Row({ space: 12 }) {
      Stack({ alignContent: Alignment.Center }) {
        Circle()
          .width(30)
          .height(30)
          .fill(Color.Transparent)
          .stroke(this.homeBootAccent())
          .strokeWidth(1.2)
          .opacity(0.5 * (1 - this.bootHalo))
          .scale({
            x: 0.8 + this.bootHalo * 0.9,
            y: 0.8 + this.bootHalo * 0.9
          })
        Circle()
          .width(28)
          .height(28)
          .fill(Color.Transparent)
          .stroke(this.homeBootAccent())
          .strokeWidth(1)
          .opacity(0.22)
        Stack({ alignContent: Alignment.Top }) {
          Circle()
            .width(5)
            .height(5)
            .fill(this.homeBootAccent())
        }
        .width(28)
        .height(28)
        .rotate({ angle: this.bootSpin })
        Circle()
          .width(11)
          .height(11)
          .fill(this.homeBootAccent())
          .opacity(0.72 + 0.28 * this.bootPulse)
          .scale({
            x: 0.85 + 0.2 * this.bootPulse,
            y: 0.85 + 0.2 * this.bootPulse
          })
          .shadow({ radius: 10, color: this.homeBootAccent(), offsetX: 0, offsetY: 0 })
      }
      .width(42)
      .height(42)

      Column({ space: 4 }) {
        Row({ space: 5 }) {
          Text('正在启动本地核心')
            .fontSize(14)
            .fontWeight(600)
            .letterSpacing(0.2)
            .fontColor(Light.TEXT)
          Row({ space: 3 }) {
            Circle()
              .width(3)
              .height(3)
              .fill(this.homeBootAccent())
              .opacity(0.28 + 0.72 * this.bootDotA)
            Circle()
              .width(3)
              .height(3)
              .fill(this.homeBootAccent())
              .opacity(0.28 + 0.72 * this.bootDotB)
            Circle()
              .width(3)
              .height(3)
              .fill(this.homeBootAccent())
              .opacity(0.28 + 0.72 * this.bootDotC)
          }
          .alignItems(VerticalAlign.Center)
          .margin({ top: 3 })
        }
        .alignItems(VerticalAlign.Center)

        Text(this.hostBootError.length > 0 ? this.hostBootError : '正在准备会话、工作区与模型服务')
          .fontSize(12)
          .lineHeight(17)
          .fontColor(this.hostBootError.length > 0 ? Light.DANGER : Light.TEXT_SECONDARY)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.hostBootError.length > 0) {
          Button('恢复模式')
            .height(32)
            .fontSize(12)
            .onClick((): void => {
              this.onOpenRecovery();
            })
        }
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .width('100%')
    .padding({ left: 12, right: 14, top: 12, bottom: 12 })
    .borderRadius(20)
    .linearGradient({
      angle: 135,
      colors: [
        [this.nativeDark ? '#2A3346' : '#FFFFFF', 0],
        [this.nativeDark ? '#191D26' : '#F4F8FF', 1]
      ]
    })
    .border({ width: 0.7, color: this.nativeDark ? '#334C7FE0' : '#D7E5FF' })
    .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
    .onAppear(() => {
      this.startHomeBootAnimations();
    })
    .transition(TransitionEffect.OPACITY.animation({ duration: 240, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ y: 14 }).animation({
        duration: 420,
        curve: curves.springMotion(0.34, 0.86)
      }))
      .combine(TransitionEffect.scale({ x: 0.96, y: 0.96 }).animation({
        duration: 420,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  HomeTab() {
    HdsNavigation() {
      Stack({ alignContent: Alignment.TopStart }) {
        Scroll(this.homeScroller) {
          Column({ space: 20 }) {
            if (!this.compactHome()) {
              // 无品牌标识的简洁首页：留白、分时问候与清晰的输入卡构成主视觉
              Column({ space: 8 }) {
                Text(`${greetingForHour(new Date().getHours())}，想完成什么？`)
                  .fontSize(27)
                  .fontWeight(600)
                  .letterSpacing(0.4)
                  .fontColor(Light.TEXT)
                Text('对话、文件与任务，一个入口完成')
                  .fontSize(14)
                  .letterSpacing(0.3)
                  .fontColor(Light.TEXT_SECONDARY)
              }
              .width('100%')
              .alignItems(HorizontalAlign.Center)
              .padding({ top: 100, bottom: 4 })
            }

            // 输入区由横向页签底栏承载层渲染，保持原高度占位
            Column()
              .width('100%')
              .height(this.homeComposerBlockHeight())
              .onAreaChange((_oldArea: Area, newArea: Area): void => {
                // position 相对于滚动内容，滚动偏移仅由外层 translate 处理一次。
                const nextY: number = homeComposerTopY(Number(newArea.position.y));
                if (this.homeComposerY < 0) {
                  this.homeComposerY = nextY;
                } else if (Math.abs(nextY - this.homeComposerY) > 0.5) {
                  this.getUIContext().animateTo({ duration: 240, curve: Curve.FastOutSlowIn }, (): void => {
                    this.homeComposerY = nextY;
                  });
                }
              })

            if (this.launchUrl.length === 0) {
              this.HomeBootStatusCard()
            }

            this.StatusHint()

            if (this.snap.pending.length > 0 || this.runningSessions().length > 0) {
              Row({ space: 12 }) {
                Stack({ alignContent: Alignment.Center }) {
                  SymbolGlyph($r('sys.symbol.checkmark_circle'))
                    .fontSize(19)
                    .fontColor([Light.ICON])
                }
                .width(40)
                .height(40)
                .borderRadius(13)
                .backgroundColor(Light.TILE_BG)
                .border({ width: 0.5, color: Light.TILE_BORDER })
                Column({ space: 3 }) {
                  Text(this.snap.pending.length > 0 ? `有 ${this.snap.pending.length} 项待处理` : `${this.runningSessions().length} 个会话运行中`)
                    .fontSize(15)
                    .fontWeight(500)
                    .fontColor(Light.TEXT)
                  Text('点按查看任务进度并处理审批')
                    .fontSize(12)
                    .fontColor(Light.TEXT_SECONDARY)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                SymbolGlyph($r('sys.symbol.chevron_right'))
                  .fontSize(12)
                  .fontColor([Light.TEXT_TERTIARY])
              }
              .width('100%')
              .padding(14)
              .borderRadius(RADIUS_CARD)
              .backgroundColor(Light.CARD_STRONG)
              .border({ width: 0.5, color: Light.CARD_BORDER })
              .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
              .onClick(() => {
                this.switchTab(TAB_TASKS);
              })
            }

          }
          .width('100%')
          .padding({ left: 16, right: 16, top: 18 + this.topInset, bottom: 132 + this.bottomInset })
        }
        .width(LayoutPolicy.matchParent)
        .height(LayoutPolicy.matchParent)
        .clip(false)
        .align(Alignment.TopStart)
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .scrollBar(BarState.Off)
        .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])
        .onDidScroll((_xOffset: number, _yOffset: number): void => {
          const current: number = this.homeScroller.currentOffset().yOffset;
          const scrolled: boolean = current > 6;
          if (scrolled !== this.homeScrolled) {
            this.homeScrolled = scrolled;
          }
          if (Math.abs(current - this.homeScrollY) > 0.25) {
            this.homeScrollY = current;
          }
        })
        this.HomeComposerOverlay()
      }
      .width(LayoutPolicy.matchParent)
      .height(LayoutPolicy.matchParent)
      .clip(false)
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .mode(NavigationMode.Stack)
    .hideBackButton(true)
    .hideToolBar(true)
    .titleMode(HdsNavigationTitleMode.MINI)
    .titleBar({
      avoidLayoutSafeArea: true,
      enableComponentSafeArea: false,
      style: this.immersiveTitleBarStyle(),
      content: { divider: { showType: DividerShowType.OFF } }
    })
    .bindToScrollable([this.homeScroller])
    .backgroundColor(Color.Transparent)
  }

  // ───────────────────────── 会话列表 ─────────────────────────

  private onHeaderLeftTouch(event: TouchEvent): void {
    if (event.type === TouchType.Down) {
      this.headerTopLight.leftPressed = true;
    } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
      this.headerTopLight.leftPressed = false;
    }
  }

  private onHomeOtherTouch(event: TouchEvent): void {
    if (event.type === TouchType.Down) {
      this.homeComposerLight.otherPressed = true;
      this.armComposerFocusRestore(COMPOSER_FOCUS_HOME);
    } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
      this.homeComposerLight.otherPressed = false;
      if (event.type === TouchType.Up) {
        this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
      } else if (this.composerFocusTarget === COMPOSER_FOCUS_HOME) {
        this.cancelComposerFocusRestore();
      }
    }
  }

  /** 输入区控件的按下/抬起：只记录与恢复，不拦截触摸，手势与点空白收键盘保持原样。 */
  private onComposerControlTouch(home: boolean, event: TouchEvent): void {
    const target: string = home ? COMPOSER_FOCUS_HOME : COMPOSER_FOCUS_CONVERSATION;
    if (event.type === TouchType.Down) {
      this.armComposerFocusRestore(target);
    } else if (event.type === TouchType.Up) {
      this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    } else if (event.type === TouchType.Cancel && this.composerFocusTarget === target) {
      this.cancelComposerFocusRestore();
    }
  }

  private onComposerControlPress(home: boolean, pressed: boolean): void {
    const target: string = home ? COMPOSER_FOCUS_HOME : COMPOSER_FOCUS_CONVERSATION;
    if (pressed) {
      this.armComposerFocusRestore(target);
    } else {
      this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    }
  }

  private composerFocusContextFor(target: string): string {
    if (target === COMPOSER_FOCUS_HOME) {
      if (this.tab !== TAB_HOME || this.detailOpen || this.composerHost !== this.activeHostId) {
        return '';
      }
      return this.tab + '|' + this.composerHost + '|' + this.activeHostId;
    }
    if (target === COMPOSER_FOCUS_CONVERSATION) {
      if (!this.detailOpen || this.composerSession.length === 0
        || this.composerSession !== this.snap.selectedSessionId
        || this.composerSession !== this.hub.snapshot().selectedSessionId) {
        return '';
      }
      return this.composerHost + '|' + this.activeHostId + '|' + this.composerSession;
    }
    return '';
  }

  /** 按下输入区控件前键盘原本展开才留凭据；已收起的键盘绝不因为点击控件被强制弹起。 */
  private armComposerFocusRestore(target: string): void {
    if (!this.active || !this.keyboardOpen) {
      return;
    }
    const context: string = this.composerFocusContextFor(target);
    if (context.length === 0) {
      return;
    }
    this.composerFocusToken++;
    this.composerFocusTarget = target;
    this.composerFocusContext = context;
  }

  private scheduleComposerFocusRestore(delayMs: number): void {
    if (this.composerFocusTarget === COMPOSER_FOCUS_NONE) {
      return;
    }
    if (this.composerFocusTimer >= 0) {
      clearTimeout(this.composerFocusTimer);
      this.composerFocusTimer = -1;
    }
    const token: number = ++this.composerFocusToken;
    this.composerFocusTimer = setTimeout((): void => {
      this.composerFocusTimer = -1;
      if (token !== this.composerFocusToken) {
        return;
      }
      this.restoreComposerFocus();
    }, delayMs);
  }

  private clearComposerFocusArm(): void {
    this.composerFocusToken++;
    this.composerFocusTarget = COMPOSER_FOCUS_NONE;
    this.composerFocusContext = '';
  }

  private cancelComposerFocusRestore(): void {
    this.clearComposerFocusArm();
    if (this.composerFocusTimer >= 0) {
      clearTimeout(this.composerFocusTimer);
      this.composerFocusTimer = -1;
    }
  }

  /** 系统选择器/浮层/听写弹窗仍在展示时绝不抢焦点；离开当前页、换会话或返回时凭据已作废。 */
  private composerFocusBlocked(): boolean {
    return this.sheet.length > 0 || this.featureSheetVisible || this.sheetDismissing
      || this.hostPickerOpen || this.homeToolsVisible || this.chatToolsVisible
      || this.systemPickerActive || this.dictationPermissionDialogOpen
      || this.dictationPermissionBusy || this.dictationState === MOBILE_DICTATION_REQUESTING;
  }

  private restoreComposerFocus(): void {
    const target: string = this.composerFocusTarget;
    if (target === COMPOSER_FOCUS_NONE) {
      return;
    }
    if (!this.active) {
      this.cancelComposerFocusRestore();
      return;
    }
    if (!this.appForegroundActive) {
      return;
    }
    if (this.composerFocusContextFor(target) !== this.composerFocusContext) {
      this.cancelComposerFocusRestore();
      return;
    }
    if (this.composerFocusBlocked()) {
      return;
    }
    const alreadyFocused: boolean = target === COMPOSER_FOCUS_HOME
      ? this.homeComposerFocused
      : this.conversationComposerFocused;
    this.clearComposerFocusArm();
    if (alreadyFocused && this.keyboardOpen) {
      return;
    }
    const inputId: string = target === COMPOSER_FOCUS_HOME
      ? COMPOSER_INPUT_ID_HOME
      : COMPOSER_INPUT_ID_CONVERSATION;
    try {
      this.getUIContext().getFocusController().requestFocus(inputId);
    } catch (e) {
      /* 输入框已卸载或暂不可获焦：保持当前焦点，不重试、不回退页面或会话 */
    }
  }

  /** 会话行按下预读：松手后仍由原 onClick 选择与导航；滚动/侧滑/长按/取消等只让预读失效。 */
  private clearSessionPressTimers(): void {
    if (this.pressPrefetchLongTimer >= 0) {
      clearTimeout(this.pressPrefetchLongTimer);
      this.pressPrefetchLongTimer = -1;
    }
    if (this.pressPrefetchReleaseTimer >= 0) {
      clearTimeout(this.pressPrefetchReleaseTimer);
      this.pressPrefetchReleaseTimer = -1;
    }
  }

  private cancelSessionPressPrefetch(): void {
    this.clearSessionPressTimers();
    this.pressPrefetchTarget = '';
    this.pressPrefetchCancelled = false;
    this.hub.cancelPressPrefetch();
  }

  private clickSessionRow(item: SessionListItem): void {
    if (this.pressPrefetchTarget === item.id && this.pressPrefetchCancelled) {
      this.cancelSessionPressPrefetch();
      return;
    }
    this.openSession(item);
  }

  private onSessionRowTouch(sessionId: string, event: TouchEvent): void {
    if (event.type === TouchType.Down) {
      this.clearSessionPressTimers();
      this.pressPrefetchTarget = sessionId;
      this.pressPrefetchCancelled = false;
      let touch: TouchObject | undefined = undefined;
      if (event.touches.length > 0) {
        touch = event.touches[0];
      } else if (event.changedTouches.length > 0) {
        touch = event.changedTouches[0];
      }
      this.pressPrefetchStartX = touch === undefined ? 0 : touch.screenX;
      this.pressPrefetchStartY = touch === undefined ? 0 : touch.screenY;
      this.hub.prefetchSessionOnPress(sessionId);
      this.pressPrefetchLongTimer = setTimeout((): void => {
        this.pressPrefetchLongTimer = -1;
        if (this.pressPrefetchTarget === sessionId) {
          this.pressPrefetchCancelled = true;
          this.hub.cancelPressPrefetch();
        }
      }, PRESS_PREFETCH_LONG_MS);
    } else if (event.type === TouchType.Move) {
      if (this.pressPrefetchCancelled || this.pressPrefetchTarget !== sessionId) {
        return;
      }
      let moved: TouchObject | undefined = undefined;
      if (event.touches.length > 0) {
        moved = event.touches[0];
      } else if (event.changedTouches.length > 0) {
        moved = event.changedTouches[0];
      }
      if (moved === undefined) {
        return;
      }
      const dx: number = moved.screenX - this.pressPrefetchStartX;
      const dy: number = moved.screenY - this.pressPrefetchStartY;
      if (dx * dx + dy * dy > PRESS_PREFETCH_SLOP * PRESS_PREFETCH_SLOP) {
        this.pressPrefetchCancelled = true;
        this.clearSessionPressTimers();
        this.hub.cancelPressPrefetch();
      }
    } else if (event.type === TouchType.Up) {
      if (this.pressPrefetchTarget !== sessionId) {
        return;
      }
      if (this.pressPrefetchLongTimer >= 0) {
        clearTimeout(this.pressPrefetchLongTimer);
        this.pressPrefetchLongTimer = -1;
      }
      // 松手后原 onClick 同步消费预读；若未命中点击则短暂等待后失效，避免残留。
      if (this.pressPrefetchReleaseTimer >= 0) {
        clearTimeout(this.pressPrefetchReleaseTimer);
      }
      this.pressPrefetchReleaseTimer = setTimeout((): void => {
        this.pressPrefetchReleaseTimer = -1;
        if (this.pressPrefetchTarget === sessionId) {
          this.pressPrefetchTarget = '';
          this.hub.cancelPressPrefetch();
        }
      }, PRESS_PREFETCH_RELEASE_IDLE_MS);
    } else if (event.type === TouchType.Cancel) {
      if (this.pressPrefetchTarget === sessionId) {
        this.cancelSessionPressPrefetch();
      }
    }
  }

  /*
   * 会话页顶部导航栏放在会话页 TabContent 内部，随根 HdsTabs 横向滑页一起移动。
   * ArkUI 沉浸光感对普通组件仅限定在导航标题栏 / 横向页签底栏区域生效，
   * 因此用单页签透明背板的 HdsTabs 底部 TabBar 作为材质承载层。
   */
  @Builder
  SessionsHeaderRow() {
    Row({ space: 8 }) {
      Stack({ alignContent: Alignment.Center }) {
        Row({ space: 4 }) {
          Text(`会话 ${this.activeSessionCount()}`)
            .fontSize(13)
            .fontWeight(this.showArchived ? FontWeight.Regular : FontWeight.Medium)
            .fontColor(this.showArchived ? Light.TEXT_SECONDARY : Light.TEXT)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
            .height(36)
            .borderRadius(18)
            .backgroundColor(this.showArchived ? Color.Transparent : Light.SURFACE)
            .systemMaterial(sessionSegmentMaterial(!this.showArchived, this.nativeDark))
            .onClick(() => { this.setShowArchived(false); })
          Text(`归档 ${this.archivedSessionCount()}`)
            .fontSize(13)
            .fontWeight(this.showArchived ? FontWeight.Medium : FontWeight.Regular)
            .fontColor(this.showArchived ? Light.TEXT : Light.TEXT_SECONDARY)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
            .height(36)
            .borderRadius(18)
            .backgroundColor(this.showArchived ? Light.SURFACE : Color.Transparent)
            .systemMaterial(sessionSegmentMaterial(this.showArchived, this.nativeDark))
            .onClick(() => { this.setShowArchived(true); })
        }
        .width('100%')
        .height(44)
        .padding(4)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.TRACK_BG)
        .systemMaterial(tintedMaterial('thin', true,
          Light.GLASS_FILL, false, topControlLightColor(this.nativeDark)))
        .scale({ x: this.sessionSearchOpen ? 0.93 : 1, y: this.sessionSearchOpen ? 0.93 : 1 })
        .translate({ x: this.sessionSearchOpen ? -16 : 0 })
        .opacity(this.sessionSearchOpen ? 0 : 1)
        .animation({ duration: 280, curve: curves.springMotion(0.32, 0.86) })
        .hitTestBehavior(this.sessionSearchOpen ? HitTestMode.None : HitTestMode.Default)
        .onTouch((event: TouchEvent) => { this.onHeaderLeftTouch(event); })

        Row({ space: 6 }) {
          SymbolGlyph($r('sys.symbol.magnifyingglass'))
            .fontSize(15)
            .fontColor([Light.TEXT_TERTIARY])
          TextInput({ text: this.sessionQuery, placeholder: '搜索会话标题或工作区' })
            .id('sessionSearchInput')
            .fontSize(13)
            .fontColor(Light.TEXT)
            .placeholderColor(Light.TEXT_TERTIARY)
            .backgroundColor(Color.Transparent)
            .borderRadius(0)
            .padding({ left: 0, right: 0, top: 0, bottom: 0 })
            .height(40)
            .layoutWeight(1)
            .enterKeyType(EnterKeyType.Search)
            .caretColor(Light.ACCENT)
            .onChange((value: string) => {
              this.sessionQuery = value;
              this.onSessionQueryChanged();
            })
            .onSubmit((): void => { this.onSessionQueryChanged(true); })
          if (this.sessionQuery.length > 0) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.xmark'))
                .fontSize(12)
                .fontColor([Light.TEXT_SECONDARY])
            }
            .width(26)
            .height(26)
            .borderRadius(13)
            .backgroundColor(Light.SURFACE_ALT)
            .systemMaterial(tintedMaterial('thin', true,
              Light.GLASS_FILL, false, topControlLightColor(this.nativeDark)))
            .responseRegion({ x: -9, y: -9, width: 44, height: 44 })
            .accessibilityText('清空搜索内容')
            .onClick(() => {
              this.sessionQuery = '';
              this.onSessionQueryChanged();
            })
          }
        }
        .width('100%')
        .height(44)
        .padding({ left: 12, right: 8 })
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .systemMaterial(tintedMaterial('thick', true,
          Light.GLASS_THICK, true, topControlLightColor(this.nativeDark)))
        .opacity(this.sessionSearchOpen ? 1 : 0)
        .scale({ x: this.sessionSearchOpen ? 1 : 0.88, y: 1 })
        .translate({ x: this.sessionSearchOpen ? 0 : 18 })
        .visibility(this.sessionSearchOpen ? Visibility.Visible : Visibility.Hidden)
        .enabled(this.sessionSearchOpen)
        .animation({ duration: 280, curve: curves.springMotion(0.32, 0.86) })
        .hitTestBehavior(this.sessionSearchOpen ? HitTestMode.Default : HitTestMode.None)
        .onTouch((event: TouchEvent) => { this.onHeaderLeftTouch(event); })
      }
      .layoutWeight(1)
      .height(44)

      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r(this.sessionSearchOpen ? 'sys.symbol.xmark' : 'sys.symbol.magnifyingglass'))
          .fontSize(this.sessionSearchOpen ? 17 : 19)
          .fontColor([this.sessionSearchOpen ? Light.ACCENT : Light.ICON])
      }
      .width(44)
      .height(44)
      .backgroundColor(Light.SURFACE)
      .border({ width: 0.5, color: Light.TILE_BORDER })
      .systemMaterial(tintedMaterial('thick', true,
        Light.GLASS_THICK, true, topControlLightColor(this.nativeDark)))
      .accessibilityText(this.sessionSearchOpen ? '关闭搜索' : '搜索会话')
      .onTouch((event: TouchEvent) => { this.onHeaderLeftTouch(event); })
      .onClick(() => {
        if (this.sessionSearchOpen) {
          this.sessionSearchOpen = false;
          this.cancelSessionSearchTimers();
          this.getUIContext().getFocusController().clearFocus();
          if (this.sessionQuery.length > 0) {
            this.sessionQuery = '';
            this.onSessionQueryChanged();
          }
        } else {
          this.sessionSearchOpen = true;
          this.sessionFocusTimer = setTimeout((): void => {
            this.sessionFocusTimer = -1;
            if (this.sessionSearchOpen && this.tab === TAB_SESSIONS && !this.detailOpen) {
              this.getUIContext().getFocusController().requestFocus('sessionSearchInput');
            }
          }, 260);
        }
      })

      SessionAddButton({
        lightState: this.headerTopLight,
        accentTint: this.systemAccentTint(),
        dark: this.nativeDark,
        onTap: () => { this.newSession().catch((_err: Object) => {}); }
      })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 6, bottom: 6 })
    .clip(false)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  SessionsHeaderTabBar() {
    Column() {
      this.SessionsHeaderRow()
    }
    .width('100%')
    .height('100%')
    .clip(false)
    .justifyContent(FlexAlign.Center)
  }
  private archiveSnackBarInstance(): HdsSnackBar {
    if (this.archiveSnackBar === undefined) {
      this.archiveSnackBar = new HdsSnackBar(this.getUIContext());
    }
    return this.archiveSnackBar;
  }

  private showArchiveUndoToast(sid: string, title: string): void {
    const snack: HdsSnackBar = this.archiveSnackBarInstance();
    snack.dismiss();
    const icon: SnackBarIconOptions = {
      icon: $r('sys.symbol.archivebox')
    };
    const message: SnackBarMessageOptions = {
      title: `已归档「${title}」`
    };
    const operation: SnackBarOperationOptions = {
      operationType: SnackBarOperationType.TEXT_ONLY,
      content: '撤销',
      onContentClick: (): void => {
        snack.dismiss();
        this.undoArchiveSession(sid);
      }
    };
    const style: SnackBarStyleOptions = {
      duration: 5000
    };
    snack.show(icon, message, operation, style);
  }

  private async archiveSessionFromList(item: SessionListItem): Promise<void> {
    const sid: string = item.id;
    const title: string = sessionTitle(item);
    this.folderLightHaptic();
    let applied: boolean = false;
    const applyOptimisticHide = (): void => {
      if (applied) {
        return;
      }
      applied = true;
      this.runSessionSpring((): void => {
        this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
        if (this.pendingArchivedIds.indexOf(sid) < 0) {
          this.pendingArchivedIds = this.pendingArchivedIds.concat([sid]);
        }
        this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
      });
    };
    this.sessionsScroller.closeAllSwipeActions({ onFinish: applyOptimisticHide });
    setTimeout(applyOptimisticHide, 200);
    const note: ActionNotice = await this.hub.archiveSession(sid);
    if (note.code === 'session.archived') {
      this.snap = this.hub.snapshot();
      this.pendingArchivedIds = this.pendingArchivedIds.filter((id: string): boolean => id !== sid);
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
      this.showArchiveUndoToast(sid, title);
    } else {
      this.pendingArchivedIds = this.pendingArchivedIds.filter((id: string): boolean => id !== sid);
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
      const reason: string = note.params['reason'] ?? note.code;
      this.notice = `归档失败：${reason}`;
    }
  }

  private undoArchiveSession(sid: string): void {
    if (sid.length === 0) {
      return;
    }
    this.pendingArchivedIds = this.pendingArchivedIds.filter((id: string): boolean => id !== sid);
    if (this.pendingUnarchivedIds.indexOf(sid) < 0) {
      this.pendingUnarchivedIds = this.pendingUnarchivedIds.concat([sid]);
    }
    this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    this.hub.unarchiveSession(sid).then((note: ActionNotice) => {
      if (note.code !== 'session.unarchived') {
        const reason: string = note.params['reason'] ?? note.code;
        this.notice = `撤销归档失败：${reason}`;
        this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
      } else {
        this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
      }
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    }).catch((_err: Object) => {
      this.notice = '撤销归档失败';
      this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    });
  }
  private folderLightHaptic(): void {
    try {
      const effect: vibrator.VibratePreset = {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_SOFT
      };
      vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {});
    } catch (_err) {
      /* 无振动能力或单测环境静默跳过 */
    }
  }

  private runSessionSpring(fn: () => void): void {
    try {
      const ui = this.getUIContext();
      if (ui !== undefined) {
        ui.animateTo({ curve: curves.springMotion(0.34, 0.90) }, fn);
        return;
      }
    } catch (_err) {
      /* 离屏或单测环境直接执行 */
    }
    fn();
  }

  private async togglePinSession(item: SessionListItem): Promise<void> {
    const sid: string = item.id;
    if (sid.length === 0) {
      return;
    }
    const currentlyPinned: boolean = this.isSessionPinned(sid);
    this.folderLightHaptic();
    let applied: boolean = false;
    const applyOptimistic = (): void => {
      if (applied) {
        return;
      }
      applied = true;
      this.runSessionSpring((): void => {
        if (currentlyPinned) {
          this.pendingPinnedIds = this.pendingPinnedIds.filter((id: string): boolean => id !== sid);
          if (this.pendingUnpinnedIds.indexOf(sid) < 0) {
            this.pendingUnpinnedIds = this.pendingUnpinnedIds.concat([sid]);
          }
        } else {
          this.pendingUnpinnedIds = this.pendingUnpinnedIds.filter((id: string): boolean => id !== sid);
          this.pendingPinnedIds = [sid].concat(
            this.pendingPinnedIds.filter((id: string): boolean => id !== sid)
          );
        }
        this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
      });
    };
    this.sessionsScroller.closeAllSwipeActions({ onFinish: applyOptimistic });
    setTimeout(applyOptimistic, 200);
    const note: ActionNotice = currentlyPinned
      ? await this.hub.unpinSession(sid)
      : await this.hub.pinSession(sid);
    const expectedCode: string = currentlyPinned ? 'session.unpinned' : 'session.pinned';
    if (note.code === expectedCode) {
      this.snap = this.hub.snapshot();
    } else {
      const reason: string = note.params['reason'] ?? note.code;
      this.notice = `${currentlyPinned ? '取消置顶' : '置顶'}失败：${reason}`;
    }
    this.pendingPinnedIds = this.pendingPinnedIds.filter((id: string): boolean => id !== sid);
    this.pendingUnpinnedIds = this.pendingUnpinnedIds.filter((id: string): boolean => id !== sid);
    this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
  }

  private async unarchiveSessionFromList(item: SessionListItem): Promise<void> {
    const sid: string = item.id;
    if (sid.length === 0) {
      return;
    }
    this.folderLightHaptic();
    let applied: boolean = false;
    const applyOptimistic = (): void => {
      if (applied) {
        return;
      }
      applied = true;
      this.runSessionSpring((): void => {
        this.pendingArchivedIds = this.pendingArchivedIds.filter((id: string): boolean => id !== sid);
        if (this.pendingUnarchivedIds.indexOf(sid) < 0) {
          this.pendingUnarchivedIds = this.pendingUnarchivedIds.concat([sid]);
        }
        this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
      });
    };
    this.sessionsScroller.closeAllSwipeActions({ onFinish: applyOptimistic });
    setTimeout(applyOptimistic, 200);
    const note: ActionNotice = await this.hub.unarchiveSession(sid);
    if (note.code === 'session.unarchived') {
      this.snap = this.hub.snapshot();
    } else {
      const reason: string = note.params['reason'] ?? note.code;
      this.notice = `恢复失败：${reason}`;
    }
    this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
    this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
  }

  private sessionSwipeAction(item: SessionListItem): SwipeActionOptions {
    return {
      end: {
        builder: (): void => {
          this.SessionSwipeActions(item);
        }
      }
    };
  }

  private sessionGroupKey(group: SessionGroup): string {
    const scope: string = this.showArchived ? 'a' : 's';
    return `${scope}:${group.cwd.length > 0 ? group.cwd : '__default__'}`;
  }

  private groupLimitByKey(key: string): number {
    const limits: SessionGroupLimit[] = this.groupLimits || [];
    for (let i: number = 0; i < limits.length; i++) {
      if (limits[i].key === key) {
        return limits[i].limit;
      }
    }
    return SESSION_PAGE_SIZE;
  }

  private groupLimitOf(group: SessionGroup): number {
    return this.groupLimitByKey(this.sessionGroupKey(group));
  }

  private groupPageOf(group: SessionGroup): SessionGroupPage {
    return sessionGroupPage(group.sessions.length, this.groupLimitOf(group));
  }

  private groupHasFooter(group: SessionGroup): boolean {
    return sessionGroupHasFooter(this.groupPageOf(group));
  }

  private groupHasRunningSession(group: SessionGroup): boolean {
    for (let i: number = 0; i < group.sessions.length; i++) {
      if (group.sessions[i].running) {
        return true;
      }
    }
    return false;
  }

  private isGroupCollapsed(group: SessionGroup): boolean {
    return this.collapsedGroupKeys.indexOf(this.sessionGroupKey(group)) >= 0;
  }

  private expandSessionGroup(group: SessionGroup, action: SessionGroupPageAction): void {
    this.folderLightHaptic();
    const key: string = this.sessionGroupKey(group);
    const current: number = this.groupLimitByKey(key);
    const nextLimit: number = sessionGroupNextLimit(group.sessions.length, current, action);
    const nextPage: SessionGroupPage = sessionGroupPage(group.sessions.length, nextLimit);
    const nextVisible: SessionListItem[] = group.sessions.slice(0, nextPage.visible);
    this.runSessionSpring((): void => {
      const limits: SessionGroupLimit[] = this.groupLimits || [];
      this.groupLimits = limits.filter((g: SessionGroupLimit): boolean => g.key !== key)
        .concat([{ key: key, limit: nextLimit }]);
      group.rows.syncPagedTail(nextVisible);
    });
  }

  private toggleGroupCollapsed(group: SessionGroup): void {
    this.folderLightHaptic();
    if (this.sessionsScroller !== undefined) {
      try {
        this.sessionsScroller.closeAllSwipeActions();
      } catch (_err) {}
    }
    const key: string = this.sessionGroupKey(group);
    const collapsing: boolean = this.collapsedGroupKeys.indexOf(key) < 0;
    this.runSessionSpring((): void => {
      if (collapsing) {
        this.collapsedGroupKeys = this.collapsedGroupKeys.concat([key]);
        const limits: SessionGroupLimit[] = this.groupLimits || [];
        if (limits.some((g: SessionGroupLimit): boolean => g.key === key)) {
          this.groupLimits = limits.filter((g: SessionGroupLimit): boolean => g.key !== key);
          const resetPage: SessionGroupPage = sessionGroupPage(group.sessions.length, SESSION_PAGE_SIZE);
          group.rows.setData(group.sessions.slice(0, resetPage.visible));
        }
      } else {
        this.collapsedGroupKeys = this.collapsedGroupKeys.filter((k: string): boolean => k !== key);
      }
    });
  }

  /** 分组卡片内相邻子行之间的固定细线（挂在 ListItem.overlay 上，左滑行内容时细线不动）。 */
  @Builder
  SessionRowDivider() {
    Divider()
      .strokeWidth(0.5)
      .color(Light.DIVIDER)
      .width('100%')
      .padding({ left: 16, right: 16 })
  }

  @Builder
  SessionGroupHeader(group: SessionGroup) {
    Row({ space: 10 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph($r('sys.symbol.folder_fill'))
          .fontSize(14)
          .fontColor([Light.ACCENT])
      }
      .width(28)
      .height(28)
      .borderRadius(9)
      .backgroundColor(Light.ACCENT_SOFT)
      .flexShrink(0)

      Text(group.label)
        .fontSize(15)
        .fontWeight(600)
        .letterSpacing(0.1)
        .fontColor(Light.TEXT)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .ellipsisMode(EllipsisMode.CENTER)
        .layoutWeight(1)

      if (this.isGroupCollapsed(group) && this.groupHasRunningSession(group)) {
        LoadingProgress()
          .width(14)
          .height(14)
          .color(Light.ACCENT)
          .flexShrink(0)
      }

      Text(`${group.sessions.length}`)
        .fontSize(12)
        .fontWeight(500)
        .fontColor(Light.TEXT_SECONDARY)
        .fontFeature('"tnum" on')
        .padding({ left: 7, right: 7, top: 2, bottom: 2 })
        .borderRadius(9)
        .backgroundColor(Light.TILE_BG)
        .flexShrink(0)

      SymbolGlyph($r('sys.symbol.chevron_right'))
        .fontSize(12)
        .fontWeight(FontWeight.Bold)
        .fontColor([Light.TEXT_TERTIARY])
        .rotate({ angle: this.isGroupCollapsed(group) ? 0 : 90 })
        .animation({ curve: curves.springMotion(0.32, 0.92) })
        .flexShrink(0)
    }
    .width('100%')
    .constraintSize({ minHeight: 52 })
    .padding({ left: 16, right: 16, top: 10, bottom: 10 })
    .backgroundColor(Color.Transparent)
    .alignItems(VerticalAlign.Center)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .accessibilityText(`${group.label}，${group.sessions.length} 个会话，${this.isGroupCollapsed(group) ? '已折叠' : '已展开'}`)
    .onClick(() => {
      this.toggleGroupCollapsed(group);
    })
  }

  /** 分组底部展开/收起条：对齐随行鸭，支持再显示 5 条、少显示 5 条、展开全部与收起。 */
  @Builder
  SessionGroupFooterRow(group: SessionGroup) {
    Flex({
      wrap: FlexWrap.Wrap,
      alignItems: ItemAlign.Center,
      space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) }
    }) {
      if (this.groupPageOf(group).remaining > 0) {
        Button(sessionGroupMoreLabel(this.groupPageOf(group).remaining), { type: ButtonType.Capsule })
          .fontSize(12)
          .fontWeight(500)
          .fontColor(Light.TEXT_SECONDARY)
          .backgroundColor(Light.TILE_BG)
          .height(30)
          .padding({ left: 12, right: 12 })
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .onClick(() => {
            this.expandSessionGroup(group, 'more');
          })
      }
      if (sessionGroupCanShowLess(this.groupPageOf(group))) {
        Button(sessionGroupLessLabel(this.groupPageOf(group).visible), { type: ButtonType.Capsule })
          .fontSize(12)
          .fontWeight(500)
          .fontColor(Light.TEXT_SECONDARY)
          .backgroundColor(Light.TILE_BG)
          .height(30)
          .padding({ left: 12, right: 12 })
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .onClick(() => {
            this.expandSessionGroup(group, 'less');
          })
      }
      if (this.groupPageOf(group).remaining > 0) {
        Button('展开全部', { type: ButtonType.Capsule })
          .fontSize(12)
          .fontWeight(500)
          .fontColor(Light.TEXT_SECONDARY)
          .backgroundColor(Light.TILE_BG)
          .height(30)
          .padding({ left: 12, right: 12 })
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .onClick(() => {
            this.expandSessionGroup(group, 'all');
          })
      } else {
        Button('收起', { type: ButtonType.Capsule })
          .fontSize(12)
          .fontWeight(500)
          .fontColor(Light.TEXT_SECONDARY)
          .backgroundColor(Light.TILE_BG)
          .height(30)
          .padding({ left: 12, right: 12 })
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .onClick(() => {
            this.expandSessionGroup(group, 'reset');
          })
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 10, bottom: 12 })
    .backgroundColor(Light.SURFACE)
  }

  /** 左滑菜单单个圆形功能按钮（40×40vp，垂直居中，与行内容和屏幕边界保持对称留白）。 */
  @Builder
  SessionSwipeButton(icon: Resource, label: string, bg: string, fg: string, bordered: boolean, onTap: () => void) {
    Stack({ alignContent: Alignment.Center }) {
      SymbolGlyph(icon)
        .fontSize(18)
        .fontColor([fg])
    }
    .width(40)
    .height(40)
    .borderRadius(20)
    .backgroundColor(bg)
    .border(bordered ? { width: 0.5, color: Light.TILE_BORDER } : { width: 0, color: Color.Transparent })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .accessibilityText(label)
    .onClick(() => {
      onTap();
    })
  }

  /** 从右往左滑菜单：置顶/取消置顶、归档/恢复；左右与按钮间距均对齐卡片边距（16vp）。 */
  @Builder
  SessionSwipeActions(item: SessionListItem) {
    Row({ space: 16 }) {
      if (!this.showArchived) {
        this.SessionSwipeButton(
          this.isSessionPinned(item.id) ? $r('sys.symbol.pin_slash') : $r('sys.symbol.pin'),
          this.isSessionPinned(item.id) ? '取消置顶' : '置顶',
          this.isSessionPinned(item.id) ? Light.ACCENT_SOFT : Light.TILE_BG,
          this.isSessionPinned(item.id) ? Light.ACCENT : Light.ICON,
          true,
          (): void => {
            this.togglePinSession(item).catch((_err: Object): void => {});
          }
        )
        this.SessionSwipeButton(
          $r('sys.symbol.archivebox'),
          '归档',
          Light.ACCENT,
          Light.ON_ACCENT,
          false,
          (): void => {
            this.archiveSessionFromList(item).catch((_err: Object): void => {});
          }
        )
      } else {
        this.SessionSwipeButton(
          $r('sys.symbol.arrow_counterclockwise'),
          '恢复会话',
          Light.ACCENT,
          Light.ON_ACCENT,
          false,
          (): void => {
            this.unarchiveSessionFromList(item).catch((_err: Object): void => {});
          }
        )
      }
    }
    .height('100%')
    .padding({ left: 16, right: 16 })
    .alignItems(VerticalAlign.Center)
  }

  /** 会话页空态卡：直接读 @State（全局 @Builder 按值传参不会随状态变化重绘）。 */
  @Builder
  SessionsEmptyCard() {
    Column({ space: 12 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph($r('sys.symbol.doc_text'))
          .fontSize(23)
          .fontColor([Light.ICON])
      }
      .width(50)
      .height(50)
      .borderRadius(RADIUS_TILE)
      .backgroundColor(Light.TILE_BG)
      .border({ width: 0.5, color: Light.TILE_BORDER })
      Text(this.snap.phase === HubPhase.LIVE ? (this.showArchived ? '没有归档会话' : '暂无会话') : '正在连接 Host…')
        .fontSize(15)
        .fontWeight(500)
        .letterSpacing(0.1)
        .fontColor(Light.TEXT)
      Text(this.snap.lastError.length > 0 ? this.snap.lastError : '连接就绪后，这里会列出当前主机的全部会话。')
        .fontSize(12)
        .fontColor(Light.TEXT_SECONDARY)
        .textAlign(TextAlign.Center)
        .lineHeight(19)
    }
    .width('100%')
    .padding({ left: 24, right: 24, top: 28, bottom: 28 })
    .borderRadius(RADIUS_CARD)
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  SessionsTab() {
    HdsNavigation() {
      if ((this.showArchived ? this.archivedGroups : this.sessionGroups).length === 0) {
        Scroll(this.sessionsScroller) {
          Column({ space: 12 }) {
            this.StatusHint()
            if (this.sessionSearching()) {
              EmptyCard($r('sys.symbol.magnifyingglass'), '没有匹配的会话',
                '换个关键词试试，或清空搜索查看全部会话。')
            } else {
              this.SessionsEmptyCard()
            }
          }
          .width('100%')
          .padding({ left: 16, right: 16, top: 12, bottom: 110 + this.bottomInset })
        }
        .width(LayoutPolicy.matchParent)
        .height(LayoutPolicy.matchParent)
        .clip(false)
        .align(Alignment.TopStart)
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .scrollBar(BarState.Off)
        .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])
      } else {
        List({ space: 12, scroller: this.sessionsScroller }) {
          if (this.notice.length > 0) {
            ListItem() {
              this.StatusHint()
            }
          }
          LazyForEach(this.sessionGroupSource, (group: SessionGroup) => {
            ListItemGroup({ space: 0 }) {
              ListItem() {
                this.SessionGroupHeader(group)
              }
              if (!this.isGroupCollapsed(group) && group.sessions.length > 0) {
                LazyForEach(group.rows, (item: SessionListItem) => {
                  ListItem() {
                    this.SessionCompactRow(item)
                  }
                  .clip(true)
                  .overlay(this.SessionRowDivider(), { align: Alignment.Top })
                  .transition(sessionFolderChildTransition())
                  .swipeAction(this.sessionSwipeAction(item))
                }, (item: SessionListItem) => this.sessionItemLazyKey(item))
                if (this.groupHasFooter(group)) {
                  ListItem() {
                    this.SessionGroupFooterRow(group)
                  }
                  .clip(true)
                  .overlay(this.SessionRowDivider(), { align: Alignment.Top })
                  .transition(sessionFolderChildTransition())
                }
              }
            }
            .borderRadius(RADIUS_CARD)
            .backgroundColor(Light.SURFACE)
            .border({ width: 0.5, color: Light.BORDER })
            .shadow({ radius: 14, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 4 })
            .clip(true)
          }, (group: SessionGroup) => this.sessionGroupLazyKey(group))
        }
        .width(LayoutPolicy.matchParent)
        .height(LayoutPolicy.matchParent)
        .padding({ left: 16, right: 16 })
        .cachedCount(3, true)
        .clip(false)
        .contentStartOffset(0)
        .contentEndOffset(110 + this.bottomInset)
        .onScrollStart((): void => { this.cancelSessionPressPrefetch(); })
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .scrollBar(BarState.Off)
        .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])
      }
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .mode(NavigationMode.Stack)
    .hideBackButton(true)
    .hideToolBar(true)
    .titleMode(HdsNavigationTitleMode.MINI)
    .titleBar({
      avoidLayoutSafeArea: true,
      enableComponentSafeArea: true,
      style: this.immersiveTitleBarStyle(),
      content: {
        stackBuilder: (): void => { this.SessionsHeaderTabBar(); },
        divider: { showType: DividerShowType.OFF }
      }
    })
    .bindToScrollable([this.sessionsScroller])
    .backgroundColor(Color.Transparent)
  }

  // ───────────────────────── 会话详情 ─────────────────────────

  @Builder
  PendingCard(item: PendingItem) {
    Column({ space: 10 }) {
      Row({ space: 10 }) {
        Stack({ alignContent: Alignment.Center }) {
          SymbolGlyph(item.kind === PendingKind.APPROVAL
            ? $r('sys.symbol.exclamationmark_circle')
            : $r('sys.symbol.questionmark_circle'))
            .fontSize(19)
            .fontColor([Light.WARNING])
        }
        .width(38)
        .height(38)
        .borderRadius(13)
        .backgroundColor(Light.WARNING_SOFT)

        Column({ space: 2 }) {
          Text(item.kind === PendingKind.APPROVAL ? '需要授权' : '需要回答')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.WARNING)
          Text(item.title.length > 0 ? item.title : '执行前需要确认')
            .fontSize(14)
            .fontWeight(600)
            .fontColor(Light.TEXT)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (item.detail.length > 0) {
        Text(item.detail)
          .fontSize(12)
          .lineHeight(18)
          .fontColor(Light.TEXT_SECONDARY)
          .width('100%')
      }
      if (item.kind === PendingKind.APPROVAL) {
        Row({ space: 10 }) {
          Button('拒绝')
            .fontSize(13)
            .fontWeight(500)
            .constraintSize({ minHeight: 44 })
            .layoutWeight(1)
            .backgroundColor(Light.SURFACE_ALT)
            .fontColor(Light.TEXT_SECONDARY)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onClick(() => {
              this.decidePending(item, false);
            })
          Button('允许')
            .fontSize(13)
            .fontWeight(600)
            .constraintSize({ minHeight: 44 })
            .layoutWeight(1)
            .backgroundColor(Light.ACCENT)
            .fontColor(Light.ON_ACCENT)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onClick(() => {
              this.decidePending(item, true);
            })
        }
        .width('100%')
      } else {
        MobileQuestionCard({
          draft: questionDraftFor(item),
          choices: item.choices,
          multiSelect: item.multiSelect,
          allowFreeText: item.allowFreeText,
          sendAnswer: (selected: string[], custom: string): Promise<boolean> => {
            return this.hub.answerQuestion(item.id, selected, custom);
          }
        })
      }
    }
    .width('100%')
    .padding(14)
    .borderRadius(18)
    .backgroundColor(Light.SURFACE)
    .border({ width: 1, color: Light.WARNING_BORDER })
    .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
  }

  private pendingForSelected(): PendingItem[] {
    if (this.pendingReady) {
      return this.cachedPending;
    }
    const out: PendingItem[] = [];
    const sid: string = this.snap.selectedSessionId;
    for (let i = 0; i < this.snap.pending.length; i++) {
      const item: PendingItem = this.snap.pending[i];
      if (item.sessionId.length === 0 || item.sessionId === sid) {
        out.push(item);
      }
    }
    this.cachedPending = out;
    this.pendingReady = true;
    return out;
  }

  private composerHint(): string {
    const current: string = this.sessionPermissionValue();
    if (current.length > 0) {
      return `${this.activeHostLabel()} · ${this.permissionLabelForTarget(current, 'session')}`;
    }
    return `${this.activeHostLabel()} · ${this.phaseLabel()}`;
  }

  private activityLabel(item: TrajectoryItem, expanded: boolean): string {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext();
    if (ctx === undefined) {
      return item.title || item.toolName || item.body;
    }
    return expanded ? activityDetail(item, ctx) : activitySummary(item, ctx);
  }

  private activitySymbol(item: TrajectoryItem): Resource {
    if (item.kind === TrajectoryKind.TOOL) {
      return isCommandTool(item) ? $r('sys.symbol.code') : $r('sys.symbol.wrench_and_screwdriver');
    }
    if (item.kind === TrajectoryKind.DELIVERABLE) {
      return $r('sys.symbol.doc_text');
    }
    if (item.kind === TrajectoryKind.SUBAGENT) {
      return $r('sys.symbol.person');
    }
    return $r('sys.symbol.list_bullet');
  }

  private activityColor(item: TrajectoryItem): string {
    if (item.kind === TrajectoryKind.TOOL) {
      if (item.toolState === ToolState.FAILED || item.toolState === ToolState.REJECTED) {
        return Light.DANGER;
      }
      if (item.toolState === ToolState.RUNNING) {
        return Light.ACCENT;
      }
    }
    return Light.TEXT_SECONDARY;
  }

  /** 常态只建摘要，展开才读取参数和完整输出。 */
  @Builder
  InlineToolRow(item: TrajectoryItem) {
    Column({ space: 4 }) {
      Row({ space: 6 }) {
        SymbolGlyph(this.activitySymbol(item))
          .fontSize(15)
          .fontColor([this.activityColor(item)])
        Text(this.activityLabel(item, false))
          .fontSize(14)
          .fontColor(this.activityColor(item))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .constraintSize({ maxWidth: '81%' })
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(11)
          .fontColor([Light.TEXT_TERTIARY])
          .rotate({ angle: this.isToolExpanded(item.id) ? 90 : 0 })
      }
      .width('100%')
      .constraintSize({ minHeight: 38 })
      .accessibilityGroup(true)
      .accessibilityDescription(this.isToolExpanded(item.id) ? $r('app.string.chat_collapse') : $r('app.string.chat_expand'))
      .onClick(() => { this.toggleTool(item.id); })
      if (this.isToolExpanded(item.id)) {
        Text(this.activityLabel(item, true))
          .fontSize(this.toolTextFontSize())
          .lineHeight(this.toolTextLineHeight())
          .fontFamily('monospace')
          .fontColor(Light.TEXT_SECONDARY)
          .copyOption(CopyOptions.LocalDevice)
          .width('100%')
          .padding(12)
          .borderRadius(12)
          .backgroundColor(Light.SURFACE_ALT)
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  ConversationReasoning(entry: ConversationEntry) {
    Column({ space: 4 }) {
      Row({ space: 6 }) {
        Text(entry.streaming && entry.body.length === 0 ? $r('app.string.chat_thinking') : $r('app.string.chat_thought'))
          .fontSize(14)
          .fontColor(Light.TEXT_SECONDARY)
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(11)
          .fontColor([Light.TEXT_SECONDARY])
          .rotate({ angle: this.isReasoningExpanded(entry.id) ? 90 : 0 })
      }
      .constraintSize({ minHeight: 38, minWidth: 94 })
      .accessibilityGroup(true)
      .accessibilityDescription(this.isReasoningExpanded(entry.id) ? $r('app.string.chat_collapse') : $r('app.string.chat_expand'))
      .onClick(() => { this.toggleReasoning(entry.id); })
      if (this.isReasoningExpanded(entry.id)) {
        Text(entry.reasoning)
          .fontSize(this.reasoningFontSize())
          .lineHeight(this.reasoningLineHeight())
          .fontColor(Light.TEXT_SECONDARY)
          .copyOption(CopyOptions.LocalDevice)
          .width('100%')
          .border({ width: { left: 2 }, color: Light.DIVIDER })
          .padding({ left: 12, top: 3, bottom: 3 })
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  AnswerText(body: string) {
    MarkdownView({
      text: body,
      textColor: Light.TEXT,
      secondaryColor: Light.TEXT_SECONDARY,
      accentColor: Light.ACCENT,
      codeBackground: Light.SURFACE_ALT,
      dividerColor: Light.DIVIDER,
      bodySize: this.chatBodyFontSize,
      codeSize: this.chatCodeFontSize
    })
  }

  @Builder
  ConversationPartView(part: ConversationPart) {
    if (part.kind === 'tool') {
      this.InlineToolRow(part.item)
    } else if (part.kind === 'error') {
      Text(part.text)
        .fontSize(14)
        .fontColor(Light.DANGER)
        .lineHeight(21)
        .width('100%')
        .copyOption(CopyOptions.LocalDevice)
    } else {
      this.AnswerText(part.text)
    }
  }

  @Builder
  AssistantTurnCard(entry: ConversationEntry) {
    Column({ space: 6 }) {
      if (entry.reasoning.length > 0) {
        this.ConversationReasoning(entry)
      }
      if (entry.parts.length === 1) {
        this.ConversationPartView(entry.parts[0])
      } else if (entry.parts.length > 1) {
        ForEach(entry.parts, (part: ConversationPart) => {
          this.ConversationPartView(part)
        }, (part: ConversationPart) => part.id)
      }
      if (entry.streaming && (entry.reasoning.length === 0 || entry.body.length > 0)) {
        Row({ space: 7 }) {
          LoadingProgress()
            .width(15)
            .height(15)
            .color(Light.TEXT_SECONDARY)
          Text(entry.body.length > 0 ? $r('app.string.chat_writing') : $r('app.string.chat_thinking'))
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
        }
      }

      if (!entry.streaming && entry.body.length > 0) {
        Row({ space: 6 }) {
          Button({ type: ButtonType.Circle }) {
            SymbolGlyph(this.readingEntryId === entry.id ? $r('sys.symbol.speaker_wave_3') : $r('sys.symbol.speaker_wave_2'))
              .fontSize(17)
              .fontColor([this.readingEntryId === entry.id ? Light.ACCENT : Light.TEXT_SECONDARY])
          }
          .width(36)
          .height(36)
          .backgroundColor(Color.Transparent)
          .responseRegion({ x: -4, y: -4, width: 40, height: 44 })
          .accessibilityText(this.readingEntryId === entry.id ? $r('app.string.chat_read_stop') : $r('app.string.chat_read'))
          .onClick(() => { this.toggleReadAloud(entry); })
          Button({ type: ButtonType.Circle }) {
            SymbolGlyph($r('sys.symbol.share'))
              .fontSize(16)
              .fontColor([Light.TEXT_SECONDARY])
          }
          .width(36)
          .height(36)
          .backgroundColor(Color.Transparent)
          .responseRegion({ x: -4, y: -4, width: 44, height: 44 })
          .accessibilityText($r('app.string.chat_share'))
          .onClick(() => { this.shareAssistantText(entry); })
          Blank()
          if (entry.model.length > 0) {
            Text(entry.model)
              .fontSize(11)
              .fontColor(Light.TEXT_TERTIARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .constraintSize({ maxWidth: '42%' })
          }
          if (entry.at > 0) {
            Text(messageTime(entry.at))
              .fontSize(11)
              .fontColor(Light.TEXT_TERTIARY)
              .maxLines(1)
          }
        }
        .width('100%')
      }
    }
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 4, right: 4 })
    .width('100%')
  }

  @Builder
  ConversationEntryRow(entry: ConversationEntry) {
    if (entry.role === 'user') {
      Row() {
        Text(entry.body)
          .fontSize(this.chatBodyFontSize)
          .lineHeight(this.chatBodyFontSize + 7)
          .fontColor(this.nativeDark ? '#F2F2F2' : '#1E2025')
          .padding({ left: 15, right: 15, top: 11, bottom: 11 })
          .borderRadius({ topLeft: 20, topRight: 20, bottomLeft: 20, bottomRight: 6 })
          .backgroundColor(this.nativeDark ? '#292929' : '#F0F3F9')
          .constraintSize({ maxWidth: '82%' })
          .copyOption(CopyOptions.LocalDevice)
      }
      .width('100%')
      .justifyContent(FlexAlign.End)
    } else if (entry.role === 'item') {
      this.InlineToolRow(entry.item)
    } else {
      this.AssistantTurnCard(entry)
    }
  }

  /** 标题、返回键和菜单交给目的页，分别参与系统导航转场。 */
  private detailTitleBarContent(): TitleBarContentOptions {
    const items: HdsNavigationMenuItemOptions[] = [];
    if (this.snap.running) {
      items.push({
        content: {
          icon: new SymbolGlyphModifier($r('sys.symbol.stop_circle')).fontColor([Light.DANGER]),
          label: $r('app.string.mobile_stop_turn'),
          action: (): void => { this.stopTurn().catch((_err: Object): void => {}); }
        }
      });
    }
    items.push({
      content: {
        icon: new SymbolGlyphModifier($r('sys.symbol.archivebox')).fontColor([Light.ICON]),
        label: $r('app.string.mobile_archive_session'),
        action: (): void => { this.archiveCurrentSession().catch((_err: Object): void => {}); }
      }
    });
    return {
      title: {
        mainTitle: this.snap.selectedTitle.length > 0 ? this.snap.selectedTitle : $r('app.string.mobile_conversation'),
        subTitle: this.composerHint()
      },
      menu: { value: items, maxCount: 2 }
    };
  }

  // 显式订阅外部修订号；普通按键由原生编辑器持有，不逐键重设文本。
  private editorText(_revision: number): string {
    if (this.dictation !== undefined && this.dictationActive() && !this.dictationTargetHome) {
      return this.dictationPreview;
    }
    return this.sessionInput.text;
  }

  private dictationActive(): boolean {
    return this.dictationState !== MOBILE_DICTATION_IDLE;
  }

  private homeDictationActive(): boolean {
    return this.dictationActive() && this.dictationTargetHome;
  }

  private dictationNoticeResource(code: string): Resource {
    if (code === MOBILE_DICTATION_CODE_PERMISSION_BLOCKED) {
      return $r('app.string.mobile_dictation_permission_blocked');
    }
    if (code === MOBILE_DICTATION_CODE_PERMISSION_DENIED) {
      return $r('app.string.mobile_dictation_permission_denied');
    }
    if (code === MOBILE_DICTATION_CODE_PERMISSION_FAILED) {
      return $r('app.string.mobile_dictation_permission_failed');
    }
    if (code === MOBILE_DICTATION_CODE_BUSY) {
      return $r('app.string.mobile_dictation_busy');
    }
    if (code === MOBILE_DICTATION_CODE_UNAVAILABLE) {
      return $r('app.string.mobile_dictation_unavailable');
    }
    if (code === MOBILE_DICTATION_CODE_TIMEOUT) {
      return $r('app.string.mobile_dictation_timeout');
    }
    if (code === MOBILE_DICTATION_CODE_EMPTY) {
      return $r('app.string.mobile_dictation_empty');
    }
    if (code === 'no-session') {
      return $r('app.string.mobile_dictation_no_session');
    }
    if (code === 'draft-changed') {
      return $r('app.string.mobile_dictation_draft_changed');
    }
    return $r('app.string.mobile_dictation_failed');
  }

  private showDictationNotice(code: string): void {
    this.notice = localized(getContext(this), this.dictationNoticeResource(code));
  }

  private toggleDictation(): void {
    this.toggleDictationFor(false);
  }

  private toggleHomeDictation(): void {
    this.toggleDictationFor(true);
  }

  private toggleDictationFor(home: boolean): void {
    if (this.dictationActive() && this.dictationTargetHome === home) {
      const active: MobileDictationController | undefined = this.dictation;
      if (active !== undefined) {
        active.stop();
      }
      return;
    }
    this.startDictation(home);
  }

  /** 首页听写预览镜像到首页草稿文本（不改版本/请求号），取消时按基线回滚。 */
  private writeHomeDictationPreview(next: string): void {
    const target: MobileTextDraft | undefined = this.dictationTargetDraft;
    if (target === undefined || target !== this.homeInput) {
      return;
    }
    this.homeDraftEchoPending = true;
    this.homeDraftEchoText = next;
    target.text = next;
  }

  private restoreHomeDictationPreview(target: MobileTextDraft | undefined, preview: string, baseText: string): void {
    if (target === undefined || target.text !== preview) {
      return;
    }
    if (target === this.homeInput) {
      this.homeDraftEchoPending = true;
      this.homeDraftEchoText = baseText;
    }
    target.text = baseText;
  }

  /** 会话输入栏与首页输入卡共用同一条系统离线听写生命周期；home 为 true 时写入首页独立草稿。 */
  private startDictation(home: boolean = false): void {
    if (!this.active || !this.appForegroundActive) {
      return;
    }
    if (home) {
      if (this.tab !== TAB_HOME || this.detailOpen) {
        return;
      }
    } else if (!this.detailOpen) {
      return;
    }
    if (this.dictation !== undefined || this.dictationActive() || this.sending || this.connectBusy) {
      return;
    }
    if (home && (this.homeAttachBusy || this.composerHost !== this.activeHostId)) {
      return;
    }
    let sid: string = '';
    if (!home) {
      sid = this.composerSession;
      if (sid.length === 0 || sid !== this.snap.selectedSessionId) {
        this.showDictationNotice('no-session');
        return;
      }
    }
    if (this.dictationPermissionBusy) {
      return;
    }
    this.dictationPermissionHome = home;
    // 用户可能已在系统设置里改过权限，每次主动点击都以系统当前状态为准。
    try {
      const env: MobileDictationSystemEnv = new MobileDictationSystemEnv(getContext(this));
      this.dictationPermissionBlocked = env.checkMicPermission() === MOBILE_DICTATION_PERMISSION_DENIED;
    } catch (e) {
      this.dictationPermissionHome = false;
      this.showDictationNotice(MOBILE_DICTATION_CODE_PERMISSION_FAILED);
      return;
    }
    if (this.dictationPermissionBlocked) {
      this.promptDictationPermission();
      return;
    }
    this.dictationPermissionHome = false;
    this.notice = '';
    this.dictationToken++;
    const token: number = this.dictationToken;
    const targetDraft: MobileTextDraft = home ? this.homeInput : this.sessionInput;
    this.dictationBaseText = targetDraft.text;
    this.dictationPreview = this.dictationBaseText;
    this.dictationTargetHost = this.composerHost;
    this.dictationTargetSession = sid;
    this.dictationTargetKey = this.composerKey;
    this.dictationTargetDraft = targetDraft;
    this.dictationTargetHome = home;
    const listener: MobileDictationListener = {
      onState: (state: string, _detail: string): void => {
        if (token !== this.dictationToken) {
          return;
        }
        this.dictationState = state;
        if (state !== MOBILE_DICTATION_REQUESTING) {
          this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
        }
      },
      onTranscript: (text: string): void => {
        if (token !== this.dictationToken) {
          return;
        }
        const next: string = this.dictationBaseText + text;
        this.dictationPreview = next;
        if (this.dictationTargetHome) {
          this.writeHomeDictationPreview(next);
        } else {
          this.editorRevision++;
        }
      },
      onFinished: (text: string, cancelled: boolean, code: string): void => {
        if (token !== this.dictationToken) {
          return;
        }
        this.onDictationFinished(text, cancelled, code);
      }
    };
    const controller: MobileDictationController =
      new MobileDictationController(new MobileDictationSystemEnv(getContext(this)), listener);
    this.dictation = controller;
    this.dictationState = MOBILE_DICTATION_REQUESTING;
    controller.start();
  }

  private promptDictationPermission(): void {
    if (this.dictationPermissionBusy) {
      return;
    }
    const ctx: common.Context = getContext(this);
    this.dictationPermissionDialogOpen = true;
    this.getUIContext().showAlertDialog({
      title: localized(ctx, $r('app.string.mobile_dictation_permission_title')),
      message: localized(ctx, $r('app.string.mobile_dictation_permission_message')),
      autoCancel: true,
      systemMaterial: dialogMaterial(),
      cancel: (): void => {
        this.dictationPermissionHome = false;
        this.dictationPermissionDialogOpen = false;
        this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
      },
      onDidDisappear: (): void => {
        this.dictationPermissionDialogOpen = false;
        this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
      },
      primaryButton: {
        value: localized(ctx, $r('app.string.mobile_dictation_permission_cancel')),
        action: (): void => {
          this.dictationPermissionHome = false;
          this.dictationPermissionDialogOpen = false;
          this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
        }
      },
      secondaryButton: {
        value: localized(ctx, $r('app.string.mobile_dictation_permission_reauth')),
        action: (): void => {
          this.dictationPermissionDialogOpen = false;
          this.reauthorizeDictation();
          this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
        }
      }
    });
  }

  private reauthorizeDictation(): void {
    if (this.dictationPermissionBusy) {
      return;
    }
    if (!this.active || !this.appForegroundActive) {
      return;
    }
    if (this.dictationPermissionHome) {
      if (this.tab !== TAB_HOME || this.detailOpen || this.composerHost !== this.activeHostId) {
        return;
      }
    } else if (!this.detailOpen) {
      return;
    }
    this.dictationPermissionBusy = true;
    this.dictationPermissionToken++;
    const token: number = this.dictationPermissionToken;
    const env: MobileDictationSystemEnv = new MobileDictationSystemEnv(getContext(this));
    env.requestMicPermissionOnSetting()
      .then((granted: boolean): void => {
        this.dictationPermissionBusy = false;
        this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
        if (token !== this.dictationPermissionToken) {
          return;
        }
        if (!granted) {
          this.showDictationNotice(MOBILE_DICTATION_CODE_PERMISSION_BLOCKED);
          return;
        }
        this.dictationPermissionBlocked = false;
        if (this.active && this.appForegroundActive && this.dictation === undefined && !this.dictationActive()) {
          if (this.dictationPermissionHome) {
            if (this.tab === TAB_HOME && !this.detailOpen && this.composerHost === this.activeHostId) {
              this.startDictation(true);
            }
          } else if (this.detailOpen) {
            this.startDictation();
          }
        }
      })
      .catch((_err: Object): void => {
        this.dictationPermissionBusy = false;
        this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
        if (token === this.dictationPermissionToken) {
          this.showDictationNotice(MOBILE_DICTATION_CODE_PERMISSION_FAILED);
        }
      });
  }

  private cancelDictation(): void {
    this.dictationPermissionToken++;
    this.dictationPermissionHome = false;
    const active: MobileDictationController | undefined = this.dictation;
    if (active === undefined && this.dictationState === MOBILE_DICTATION_IDLE && this.dictationPreview.length === 0) {
      return;
    }
    const targetHome: boolean = this.dictationTargetHome;
    const targetDraft: MobileTextDraft | undefined = this.dictationTargetDraft;
    const preview: string = this.dictationPreview;
    const baseText: string = this.dictationBaseText;
    this.dictationToken++;
    this.dictation = undefined;
    this.dictationState = MOBILE_DICTATION_IDLE;
    this.dictationPreview = '';
    this.dictationTargetDraft = undefined;
    this.dictationTargetHome = false;
    if (targetHome) {
      this.restoreHomeDictationPreview(targetDraft, preview, baseText);
    }
    if (active !== undefined) {
      active.cancel();
    }
    this.editorRevision++;
  }

  private onDictationFinished(text: string, cancelled: boolean, code: string): void {
    const targetHome: boolean = this.dictationTargetHome;
    const preview: string = this.dictationPreview;
    const baseText: string = this.dictationBaseText;
    const targetDraft: MobileTextDraft | undefined = this.dictationTargetDraft;
    this.dictation = undefined;
    this.dictationState = MOBILE_DICTATION_IDLE;
    this.dictationPreview = '';
    this.dictationTargetDraft = undefined;
    this.dictationTargetHome = false;
    this.editorRevision++;
    this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
    if (cancelled) {
      if (targetHome) {
        this.restoreHomeDictationPreview(targetDraft, preview, baseText);
      }
      return;
    }
    if (text.length === 0) {
      if (targetHome) {
        this.restoreHomeDictationPreview(targetDraft, preview, baseText);
      }
      if (code === MOBILE_DICTATION_CODE_PERMISSION_DENIED || code === MOBILE_DICTATION_CODE_PERMISSION_BLOCKED) {
        this.dictationPermissionBlocked = true;
      }
      this.showDictationNotice(code.length > 0 ? code : MOBILE_DICTATION_CODE_EMPTY);
      return;
    }
    if (targetHome) {
      if (targetDraft === undefined || targetDraft !== this.homeInput || !this.active || !this.appForegroundActive
        || this.tab !== TAB_HOME || this.detailOpen
        || this.composerHost !== this.dictationTargetHost || this.composerHost !== this.activeHostId
        || this.composerKey !== this.dictationTargetKey) {
        this.restoreHomeDictationPreview(targetDraft, preview, baseText);
        this.showDictationNotice('draft-changed');
        return;
      }
      if (targetDraft.text !== preview && targetDraft.text !== baseText) {
        this.homeDraftEchoPending = false;
        this.homeDraftEchoText = '';
        this.showDictationNotice('draft-changed');
        return;
      }
      const nextText: string = baseText + text;
      this.homeDraftEchoPending = true;
      this.homeDraftEchoText = nextText;
      if (targetDraft.text === nextText) {
        targetDraft.markEdited();
      } else {
        targetDraft.edit(nextText);
      }
      if (code.length > 0) {
        this.showDictationNotice(code);
      }
      return;
    }
    if (targetDraft === undefined || targetDraft !== this.sessionInput || !this.active || !this.appForegroundActive
      || !this.detailOpen || this.composerHost !== this.dictationTargetHost
      || this.composerSession !== this.dictationTargetSession || this.composerKey !== this.dictationTargetKey
      || this.snap.selectedSessionId !== this.dictationTargetSession) {
      this.showDictationNotice('draft-changed');
      return;
    }
    if (targetDraft.text === this.dictationBaseText) {
      targetDraft.edit(this.dictationBaseText + text);
    } else if (targetDraft.text.startsWith(this.dictationBaseText)) {
      // 听写期间用户在末尾继续输入：保留并追加，不覆盖并发编辑。
      targetDraft.edit(targetDraft.text + text);
    } else {
      this.showDictationNotice('draft-changed');
      return;
    }
    this.syncEditor();
    if (code.length > 0) {
      this.showDictationNotice(code);
    }
  }

  private expandedComposer(): boolean {
    return this.keyboardOpen || this.sessionHasText || this.snap.attachments.length > 0;
  }

  private goalStripHeight(): number {
    return this.snap.goalText.length > 0 || this.snap.planActive ? 44 : 0;
  }

  private showGoalText(): void {
    this.getUIContext().showAlertDialog({
      title: $r('app.string.chat_goal_label'),
      message: this.snap.goalText,
      cancel: (): void => { this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS); },
      confirm: {
        value: $r('app.string.chat_close'),
        action: (): void => { this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS); }
      }
    });
  }

  @Builder
  ConversationGoalBanner() {
    if (this.snap.goalText.length > 0 || this.snap.planActive) {
      Row({ space: 8 }) {
        if (this.snap.planActive) {
          Row({ space: 5 }) {
            WebUiIcon({ glyph: WebUiGlyph.PLAN, iconSize: 15, color: Light.ACCENT, strokeWidth: 1.25 })
            Text($r('app.string.chat_plan_on'))
              .fontSize(13)
              .fontColor(Light.ACCENT)
          }
          .height(34)
          .padding({ left: 12, right: 12 })
          .borderRadius(17)
          .backgroundColor(this.materialSupported ? Color.Transparent : Light.ACCENT_SOFT)
          .systemMaterial(tintedMaterial('thin', true, Light.GLASS_FILL, true, topControlLightColor(this.nativeDark)))
          .focusOnTouch(false)
          .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(false, event); })
          .onClick(() => { this.onComposerChip('plan'); })
        }
        if (this.snap.goalText.length > 0) {
          Row({ space: 5 }) {
            WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 15, color: Light.TEXT, strokeWidth: 1.25 })
            Text($r('app.string.chat_goal_label'))
              .fontSize(13)
              .fontWeight(500)
              .fontColor(Light.TEXT)
            Text(this.snap.goalText)
              .fontSize(13)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .constraintSize({ maxWidth: Math.max(48, Math.min(248, this.shellWidth - (this.snap.planActive ? 226 : 132))) })
            SymbolGlyph($r('sys.symbol.chevron_right'))
              .fontSize(10)
              .fontColor([Light.TEXT_SECONDARY])
          }
          .height(34)
          .padding({ left: 11, right: 11 })
          .borderRadius(17)
          .backgroundColor(this.materialSupported ? Color.Transparent : Light.CARD_STRONG)
          .systemMaterial(tintedMaterial('regular', true, Light.GLASS_THICK, true, topControlLightColor(this.nativeDark)))
          .accessibilityGroup(true)
          .focusOnTouch(false)
          .onClick(() => {
            this.armComposerFocusRestore(COMPOSER_FOCUS_CONVERSATION);
            this.showGoalText();
          })
        }
      }
      .width('100%')
      .height(44)
      .alignItems(VerticalAlign.Top)
      .padding({ left: 4 })
    }
  }

  /** 收起/展开共用唯一语音输入按钮；听写中同一按钮变为显式停止按钮，发送按钮同步禁用。 */
  @Builder
  ConversationDictationButton() {
    Button({ type: ButtonType.Circle }) {
      if (this.dictationActive()) {
        SymbolGlyph($r('sys.symbol.square_fill'))
          .fontSize(15)
          .fontColor([Light.ACCENT])
      } else {
        SymbolGlyph($r('sys.symbol.mic'))
          .fontSize(22)
          .fontWeight(500)
          .fontColor([Light.TEXT])
      }
    }
    .width(38)
    .height(38)
    .stateStyles({
      normal: {
        .backgroundColor(Color.Transparent)
        .border({ width: 0.5, color: Color.Transparent })
      },
      pressed: {
        .backgroundColor(Light.GLASS_FILL)
        .border({ width: 0.5, color: Light.GLASS_BORDER })
      }
    })
    .enabled(this.dictationActive() || (!this.attachBusy && !this.sending && !this.connectBusy))
    .accessibilityText(this.dictationActive()
      ? $r('app.string.mobile_dictation_listening')
      : $r('app.string.mobile_dictation_start'))
    .focusOnTouch(false)
    .responseRegion({ x: -2, y: -3, width: 43, height: 44 })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(false, event); })
    .onClick(() => { this.toggleDictation(); })
  }

  @Builder
  ConversationAttachmentStrip() {
    Scroll() {
      Row({ space: 8 }) {
        ForEach(this.snap.attachments, (att: PendingAttachment) => {
          MobileAttachmentPreview({
            source: att.previewUri ?? '',
            attachmentName: att.name,
            attachmentMeta: this.attachmentMeta(att),
            isImage: att.mediaType.indexOf('image/') === 0,
            onRemove: (): void => {
              this.removeAttachment(att.receiptId);
            },
            onRemoveTouch: (event: TouchEvent): void => {
              this.onComposerControlTouch(false, event);
            }
          })
        }, (att: PendingAttachment) => att.receiptId)
      }
      .padding({ left: 6, right: 4 })
      .constraintSize({ minWidth: '100%' })
      .justifyContent(FlexAlign.Start)
    }
    .width('100%')
    .height(90)
    .scrollable(ScrollDirection.Horizontal)
    .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(18) })
    .scrollBar(BarState.Off)
  }

  /** 首页输入卡语音按钮：同款空心麦克风与透明按压，听写中变为停止。 */
  @Builder
  HomeDictationButton() {
    Button({ type: ButtonType.Circle }) {
      if (this.homeDictationActive()) {
        SymbolGlyph($r('sys.symbol.square_fill'))
          .fontSize(15)
          .fontColor([Light.ACCENT])
      } else {
        SymbolGlyph($r('sys.symbol.mic'))
          .fontSize(22)
          .fontWeight(500)
          .fontColor([Light.TEXT])
      }
    }
    .width(38)
    .height(38)
    .backgroundColor(Color.Transparent)
    .border({ width: 1, color: Color.Transparent })
    .stateStyles({
      pressed: {
        .backgroundColor(Light.PRESS_BG)
        .border({ width: 1, color: Light.CONTROL_BORDER })
      }
    })
    .enabled(this.homeDictationActive() || (!this.homeAttachBusy && !this.sending && !this.connectBusy
      && this.composerHost === this.activeHostId))
    .accessibilityText(this.homeDictationActive()
      ? $r('app.string.mobile_dictation_listening')
      : $r('app.string.mobile_dictation_start'))
    .focusOnTouch(false)
    .responseRegion({ x: -2, y: -3, width: 43, height: 44 })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .onTouch((event: TouchEvent) => { this.onHomeOtherTouch(event); })
    .onClick(() => { this.toggleHomeDictation(); })
  }

  /** 只把材质和操作交给 HDS 底栏，原生输入框独立于页签测量、显隐和键盘重排。 */
  @Builder
  ConversationBarSurface() {
    Column() {
      this.ConversationGoalBanner()
      Column({ space: 2 }) {
        if (this.expandedComposer() && this.snap.attachments.length > 0) {
          this.ConversationAttachmentStrip()
        }
        if (this.expandedComposer()) {
          Row()
            .width('100%')
            .height(44)
            .hitTestBehavior(HitTestMode.None)
        }
        Row({ space: 5 }) {
          Button({ type: ButtonType.Circle }) {
            SymbolGlyph($r('sys.symbol.plus'))
              .fontSize(21)
              .fontWeight(500)
              .fontColor([Light.TEXT])
          }
          .width(38)
          .height(38)
          .stateStyles({
            normal: {
              .backgroundColor(Color.Transparent)
              .border({ width: 0.5, color: Color.Transparent })
            },
            pressed: {
              .backgroundColor(Light.GLASS_FILL)
              .border({ width: 0.5, color: Light.GLASS_BORDER })
            }
          })
          .focusOnTouch(false)
          .responseRegion({ x: -3, y: -3, width: 44, height: 44 })
          .accessibilityText($r('app.string.chat_tools'))
          .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(false, event); })
          .onClick(() => { this.chatToolsVisible = true; })
          .bindPopup(this.chatToolsVisible, this.addMenuOptions(false))

          if (this.showRealtimeStart()) {
            Button('实时', { type: ButtonType.Circle })
              .width(38)
              .height(38)
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(Light.TEXT)
              .backgroundColor(Light.GLASS_FILL)
              .focusOnTouch(false)
              .accessibilityText('实时操控')
              .enabled(!this.realtimeStarting)
              .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(false, event); })
              .onClick(() => { void this.startRealtime(); })
          }

          if (this.expandedComposer()) {
            Button({ type: ButtonType.Circle }) {
              WebUiIcon({ glyph: this.currentPermissionGlyph(), iconSize: 19,
                color: this.currentPermissionGlyph() === WebUiGlyph.PERMISSION_FULL_ACCESS ? Light.WARNING : Light.TEXT,
                strokeWidth: 1.3 })
            }
            .width(38)
            .height(38)
            .stateStyles({
              normal: {
                .backgroundColor(Color.Transparent)
                .border({ width: 0.5, color: Color.Transparent })
              },
              pressed: {
                .backgroundColor(Light.GLASS_FILL)
                .border({ width: 0.5, color: Light.GLASS_BORDER })
              }
            })
            .focusOnTouch(false)
            .accessibilityText(this.permissionLabel())
            .responseRegion({ x: -2, y: -3, width: 43, height: 44 })
            .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(false, event); })
            .onClick(() => { this.onComposerChip('permission'); })
          }
          Blank()
          if (this.expandedComposer()) {
            Row({ space: 4 }) {
              Text(this.modelLabel())
                .fontSize(13)
                .fontWeight(500)
                .fontColor(Light.TEXT)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .constraintSize({ maxWidth: Math.max(50, Math.min(210, this.shellWidth - (this.showRealtimeStart() ? 309 : 266))) })
              SymbolGlyph($r('sys.symbol.chevron_down'))
                .fontSize(10)
                .fontColor([Light.TEXT_SECONDARY])
            }
            .height(36)
            .accessibilityText(this.modelLabel())
            .padding({ left: 10, right: 9 })
            .borderRadius(18)
            .stateStyles({
              normal: {
                .backgroundColor(Color.Transparent)
                .border({ width: 0.5, color: Color.Transparent })
              },
              pressed: {
                .backgroundColor(Light.GLASS_FILL)
                .border({ width: 0.5, color: Light.GLASS_BORDER })
              }
            })
            .focusOnTouch(false)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onTouch((event: TouchEvent): void => { this.onComposerControlTouch(false, event); })
            .onClick(() => { this.onComposerChip('model'); })
          }
          this.ConversationDictationButton()
          if (this.expandedComposer()) {
            ConversationSendButton({
              ready: (this.sessionHasText || this.snap.attachments.length > 0) && !this.dictationActive() && !this.sending && !this.attachBusy && !this.connectBusy,
              tint: this.systemAccentTint(),
              onControlTouch: (event: TouchEvent): void => { this.onComposerControlTouch(false, event); },
              submit: (): void => { this.sendDraft().catch((_err: Object) => {}); }
            })
          }
        }
        .width('100%')
        .height(44)
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .height(this.conversationCardHeight())
      .padding({ left: 8, right: 8, top: this.expandedComposer() ? 6 : 0, bottom: 6 })
      .justifyContent(this.expandedComposer() ? FlexAlign.Start : FlexAlign.End)
      .borderRadius(this.expandedComposer() ? 26 : 28)
      .backgroundColor(this.materialSupported ? Color.Transparent : Light.CARD_STRONG)
      .border({ width: this.materialSupported ? 0 : 0.5, color: Light.CARD_BORDER })
      .systemMaterial(tintedMaterial('regular', false, this.nativeDark ? '#9E29292C' : '#B5FFFFFF', true,
        topControlLightColor(this.nativeDark)))
    }
    .width('100%')
    .height('100%')
    .padding({ left: 12, right: 12, top: COMPOSER_SHADOW_TOP_ROOM, bottom: 8 + this.conversationBottomInset() })
    .justifyContent(FlexAlign.End)
  }

  @Builder
  ConversationComposer() {
    Stack({ alignContent: Alignment.TopStart }) {
      HdsTabs() {
        TabContent() {
        }
        .tabBar(this.ConversationBarSurface())
      }
      .width('100%')
      .height(this.conversationBarHeight())
      .vertical(false)
      .scrollable(false)
      .barPosition(BarPosition.End)
      .barHeight(this.conversationBarHeight())
      .barBackgroundColor(Color.Transparent)
      .barBackgroundBlurStyle(BlurStyle.NONE)
      .focusOnTouch(false)

      TextInput({ text: this.editorText(this.editorRevision), placeholder: '给 DSH 发消息…' })
        .id(COMPOSER_INPUT_ID_CONVERSATION)
        .enableKeyboardOnFocus(true)
        .stopBackPress(true)
        .onFocus((): void => {
          this.conversationComposerFocused = true;
        })
        .onBlur((): void => {
          this.conversationComposerFocused = false;
        })
        .onChange((text: string): void => { this.editSessionInput(text); })
        .accessibilityText('消息输入框')
        .fontSize(16)
        .fontColor(Light.TEXT)
        .placeholderColor(Light.TEXT_TERTIARY)
        .backgroundColor(Color.Transparent)
        .borderRadius(0)
        .padding({ left: 3, right: 3 })
        .onSubmit(() => { this.sendDraft().catch((_err: Object) => {}); })
        .width(this.expandedComposer() ? 'calc(100% - 52vp)' :
          (this.showRealtimeStart() ? 'calc(100% - 171vp)' : 'calc(100% - 128vp)'))
        .height(44)
        .position({ x: this.expandedComposer() ? 26 : (this.showRealtimeStart() ? 107 : 64),
          y: COMPOSER_SHADOW_TOP_ROOM + this.goalStripHeight() + 6 +
            (this.expandedComposer() ? this.conversationAttachmentStripExtra() : 0) })
    }
    .width('100%')
    .height(this.conversationBarHeight())
  }

  @Builder
  ConversationRowItem(row: ConversationRow) {
    if (row.entry !== undefined) {
      this.ConversationEntryRow(row.entry);
    } else if (row.pending !== undefined) {
      this.PendingCard(row.pending);
    }
  }

  @Builder
  ConversationDestination(_name: string, _params: Object) {
    HdsNavDestination() {
      this.ConversationView()
    }
    .titleMode(HdsNavDestinationTitleMode.MINI)
    .bindToScrollable([this.detailScroller])
    .titleBar({
      avoidLayoutSafeArea: true,
      enableComponentSafeArea: true,
      content: this.detailTitleBarContent(),
      style: this.immersiveTitleBarStyle()
    })
    .backgroundColor(this.nativeDark ? '#101010' : '#FFFFFF')
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .systemTransition(NavigationSystemTransitionType.DEFAULT)
    .onShown((): void => { this.onNeedLightChrome(); })
    .onBackPressed((): boolean => {
      this.onShellBackTick();
      return true;
    })
    .onWillDisappear((): void => {
      if (this.detailOpen && this.hdsStack.size() === 0) {
        this.closeDetail();
      }
    })
  }

  @Builder
  ConversationView() {
    Stack({ alignContent: Alignment.Bottom }) {
      // 消息流占满整页并开放顶部绘制，上滑内容直达状态栏由 HDS 标题栏渐变模糊；底部仅对列表容器加原生 linearGradientBlur。
      Stack({ alignContent: Alignment.TopStart }) {
        if (this.snap.historyLoading === true && this.snap.trajectory.length === 0 && this.pendingForSelected().length === 0) {
          LoadingProgress()
            .width(26)
            .height(26)
            .color(Light.TEXT_TERTIARY)
            .position({ x: '50%', y: '45%' })
            .markAnchor({ x: '50%', y: '50%' })
        } else if (this.snap.trajectory.length === 0 && this.pendingForSelected().length === 0) {
          Column({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.doc_text'))
                .fontSize(28)
                .fontColor([Light.ACCENT])
            }
            .width(64)
            .height(64)
            .borderRadius(RADIUS_CARD)
            .backgroundColor(Light.ACCENT_SOFT)
            Text('这个会话还没有消息')
              .fontSize(16)
              .fontWeight(600)
              .fontColor(Light.TEXT)
            Text('在下方输入任务开始对话。')
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
          }
          .width('100%')
          .height('100%')
          .padding({ bottom: this.detailComposerContentHeight() })
          .justifyContent(FlexAlign.Center)
          .alignItems(HorizontalAlign.Center)
        } else {
          List({ space: 14, scroller: this.detailScroller, initialIndex: this.conversationRowSource.totalCount() }) {
            LazyForEach(this.conversationRowSource, (row: ConversationRow) => {
              ListItem() {
                this.ConversationRowItem(row)
              }
            }, (row: ConversationRow) => row.key)
            // 底部输入浮层占位：用尾部留白项撑起滚动空间，避免 List padding 裁掉输入卡下方内容
            ListItem() {
              Column()
                .width('100%')
                .height(this.detailComposerContentHeight() + 12)
            }
          }
          .width(LayoutPolicy.matchParent)
          .height(LayoutPolicy.matchParent)
          // 顶部由 HDS 标题栏 enableComponentSafeArea 自动避让，列表保持 clip(false) 让内容穿入标题与状态栏模糊区
          .padding({ left: 16, right: 16 })
          .contentStartOffset(0)
          .cachedCount(4, true)
          .clip(false)
          .maintainVisibleContentPosition(true)
          .scrollBar(BarState.Auto)
          .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])
          .onAreaChange((oldArea: Area, newArea: Area) => {
            // RESIZE 会先缩短列表再通知键盘高度；仅手动滚动可以解除贴底。
            if (this.detailAtBottom && !this.detailScrolling && Number(oldArea.height) > 0 && Number(oldArea.height) !== Number(newArea.height)) {
              this.scrollConversationToBottom();
            }
          })
          .onScrollStop(() => {
            this.detailScrolling = false;
          })
          .onScrollStart(() => {
            this.detailScrolling = true;
            this.detailScrollFrame = undefined;
          })
          .onScrollIndex((_start: number, end: number, _center: number) => {
            const total: number = this.conversationRowSource.totalCount();
            // 末尾还有一项输入浮层留白占位（下标为 total）
            const atBottom: boolean = total <= 0 || end >= total;
            if (atBottom !== this.detailAtBottom && (atBottom || this.detailScrolling)) {
              this.detailAtBottom = atBottom;
            }
            if (atBottom && this.detailHasNew) {
              this.detailHasNew = false;
            }
          })
        }
      }
      .width(LayoutPolicy.matchParent)
      .height(LayoutPolicy.matchParent)
      .clip(false)
      .linearGradientBlur(26, {
        direction: GradientDirection.Bottom,
        fractionStops: [
          [0, this.conversationBottomFadeStart()],
          [1, Math.min(0.99, this.conversationBottomFadeStart() + 56 / Math.max(1, this.detailViewportHeight))],
          [1, 1]
        ]
      })

      // 底部不拦截触摸的页面底色渐隐：只覆盖输入框下方区域，不削弱顶部 HDS 沉浸模糊。
      Stack() {
        Column().width('100%').height('100%').backgroundColor(this.nativeDark ? '#101010' : '#FFFFFF')
        Column().width('100%').height('100%')
          .linearGradient({
            direction: GradientDirection.Bottom,
            colors: [[Color.Transparent, 0], [Color.White, 0.72], [Color.White, 1]]
          })
          .blendMode(BlendMode.DST_IN)
      }
      .width('100%')
      .height(this.conversationFadeLength() + 18)
      .blendMode(BlendMode.SRC_OVER, BlendApplyType.OFFSCREEN)
      .hitTestBehavior(HitTestMode.None)

      // 底部输入浮层：覆盖在列表上方，让消息内容延伸到输入卡下方
      Column() {
        Column({ space: 8 }) {
      if (this.detailHasNew) {
        Row({ space: 5 }) {
          SymbolGlyph($r('sys.symbol.chevron_down'))
            .fontSize(12)
            .fontColor([Light.ACCENT])
          Text('有新内容，回到底部')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
        }
        .constraintSize({ minHeight: 44 })
        .padding({ left: 14, right: 14 })
        .borderRadius(RADIUS_TILE)
        .backgroundColor(Light.ACCENT_SOFT)
        .border({ width: 0.5, color: Light.BORDER })
        .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
        .transition(TransitionEffect.OPACITY.animation({ duration: 200, curve: Curve.EaseOut })
          .combine(TransitionEffect.translate({ y: 8 }).animation({ duration: 200, curve: Curve.EaseOut })))
        .onClick(() => {
          this.scrollConversationToBottomNow();
        })
      }

      // 状态条随输入框一起避让键盘。
      Column({ space: 8 }) {
        if (this.notice.length > 0 || this.snap.queued.length > 0) {
          Column({ space: 8 }) {
            if (this.notice.length > 0) {
              this.StatusHint()
            }
            if (this.snap.queued.length > 0) {
              Column({ space: 6 }) {
                ForEach(this.snap.queued.slice(0, 2), (item: QueuedItem) => {
                  Row({ space: 8 }) {
                    Column({ space: 2 }) {
                      Text(item.placement === 'steering' ? '插话中' : '排队中')
                        .fontSize(12)
                        .fontWeight(600)
                        .fontColor(Light.WARNING)
                      Text(item.text)
                        .fontSize(12)
                        .lineHeight(17)
                        .fontColor(Light.TEXT)
                        .maxLines(2)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                    }
                    .alignItems(HorizontalAlign.Start)
                    .layoutWeight(1)
                    Text('插话')
                      .fontSize(12)
                      .fontWeight(600)
                      .fontColor(Light.ACCENT)
                      .padding({ left: 8, right: 8, top: 5, bottom: 5 })
                      .borderRadius(10)
                      .backgroundColor(Light.ACCENT_SOFT)
                      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                      .onClick(() => {
                        this.steerQueued(item).catch((_err: Object) => {});
                      })
                    Text('移除')
                      .fontSize(12)
                      .fontColor(Light.TEXT_SECONDARY)
                      .padding({ left: 8, right: 8, top: 5, bottom: 5 })
                      .borderRadius(10)
                      .backgroundColor(Light.SURFACE_ALT)
                      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                      .onClick(() => {
                        this.removeQueued(item).catch((_err: Object) => {});
                      })
                  }
                  .width('100%')
                  .padding({ left: 10, right: 8, top: 8, bottom: 8 })
                  .borderRadius(RADIUS_PILL)
                  .backgroundColor(Light.WARNING_SOFT)
                  .alignItems(VerticalAlign.Top)
                }, (item: QueuedItem) => `queued:${item.id}`)
                if (this.snap.queued.length > 2) {
                  Text(`另有 ${this.snap.queued.length - 2} 条排队消息`)
                    .fontSize(12)
                    .fontColor(Light.TEXT_TERTIARY)
                    .width('100%')
                    .padding({ left: 4 })
                }
              }
              .width('100%')
            }
          }
          .width('100%')
          .padding({ left: 12, right: 12 })
        }
        this.ConversationComposer()
      }
      .width('100%')
      .padding({ left: 0, right: 0, top: 6, bottom: 0 })
      }
      .width('100%')
      .onAreaChange((_oldArea: Area, newArea: Area) => {
        const next: number = Number(newArea.height);
        if (next > 0) {
          const before: number = this.detailComposerContentHeight();
          const current: number = this.detailComposerHeight > 0
            ? Math.max(0, this.detailComposerHeight - COMPOSER_SHADOW_TOP_ROOM)
            : before;
          const measured: number = Math.max(0, next - COMPOSER_SHADOW_TOP_ROOM);
          // 实测高度与当前生效占位一致时不再写状态，避免首帧后多一次整页重绘。
          if (Math.abs(measured - current) > 0.5) {
            this.detailComposerHeight = next;
          }
          // 输入卡已按附件或目标条算出新高度时，测量值与占位相等，仍需跟随真实的高度变化。
          const previousHeight: number = Number(_oldArea.height);
          const resized: boolean = previousHeight > 0 && Math.abs(previousHeight - next) > 0.5;
          if (this.detailAtBottom && !this.detailScrolling
            && (resized || Math.abs(before - this.detailComposerContentHeight()) > 0.5)) {
            this.scrollConversationToBottom();
          }
        }
      })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.End)
    .alignItems(HorizontalAlign.Center)
    .hitTestBehavior(HitTestMode.Transparent)
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .backgroundColor(this.nativeDark ? '#101010' : '#FFFFFF')
    .onAreaChange((_oldArea: Area, newArea: Area): void => {
      const nextHeight: number = Number(newArea.height);
      if (nextHeight > 0 && Math.abs(nextHeight - this.detailViewportHeight) > 0.5) {
        this.detailViewportHeight = nextHeight;
      }
    })
  }

  /** 朗读文本预处理：剥离 Markdown 标记与代码块，避免读出符号。 */
  private stopReadAloud(): void {
    if (this.readTimer >= 0) {
      clearTimeout(this.readTimer);
      this.readTimer = -1;
    }
    this.readingEntryId = '';
    try {
      this.readAloud.stop();
    } catch (e) { /* 尚未初始化 */ }
  }

  private toggleReadAloud(entry: ConversationEntry): void {
    if (this.readingEntryId === entry.id) {
      this.stopReadAloud();
      return;
    }
    this.stopReadAloud();
    const clean: string = speechText(entry.body);
    if (clean.length === 0) {
      this.notice = '这条回答没有可朗读的文本';
      return;
    }
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      if (ctx === undefined || ctx === null) {
        this.notice = '当前环境不支持语音播报';
        return;
      }
      const outcome: string = this.readAloud.start(ctx, clean);
      if (outcome === 'unavailable' || outcome === 'empty') {
        this.notice = '当前设备不支持语音播报';
        return;
      }
      this.readingEntryId = entry.id;
      const estimate: number = Math.min(300000, Math.max(4000, clean.length * 190));
      this.readTimer = setTimeout((): void => {
        this.readingEntryId = '';
        this.readTimer = -1;
      }, estimate);
    } catch (e) {
      this.notice = '语音播报启动失败';
    }
  }

  private shareAssistantText(entry: ConversationEntry): void {
    const text: string = entry.body.trim();
    if (text.length === 0) {
      return;
    }
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      if (ctx === undefined || ctx === null) {
        this.notice = '无法打开系统分享面板';
        return;
      }
      const title: string = this.snap.selectedTitle.length > 0 ? this.snap.selectedTitle : 'DSHM 回答';
      shareText(ctx, { content: text, title: title }).then((ok: boolean): void => {
        if (!ok) {
          this.notice = '未能打开系统分享面板';
        }
      }).catch((_err: Object): void => {
        this.notice = '分享失败';
      });
    } catch (e) {
      this.notice = '分享失败';
    }
  }

  // ───────────────────────── 任务中心 ───────────���─────────────

  private ensureDerived(): void {
    if (this.derivedReady) {
      return;
    }
    const running: SessionListItem[] = [];
    const mainRunning: SessionListItem[] = [];
    let hasSelected: boolean = false;
    for (let i = 0; i < this.snap.sessions.length; i++) {
      const item: SessionListItem = this.snap.sessions[i];
      if (!item.running) {
        continue;
      }
      running.push(item);
      if (!isSubagentSession(item)) {
        mainRunning.push(item);
        if (item.id === this.snap.selectedSessionId) {
          hasSelected = true;
        }
      }
    }
    if (!hasSelected && this.snap.running && this.snap.selectedSessionId.length > 0) {
      for (let i = 0; i < this.snap.sessions.length; i++) {
        const item: SessionListItem = this.snap.sessions[i];
        if (item.id === this.snap.selectedSessionId && !isSubagentSession(item)) {
          mainRunning.unshift(item);
          break;
        }
      }
    }
    let selectedHasCatalog: boolean = false;
    for (let i = 0; i < mainRunning.length; i++) {
      const parent: SessionListItem = mainRunning[i];
      if (parent.id === this.snap.selectedSessionId && parent.subagentCatalog.length > 0) {
        selectedHasCatalog = true;
        break;
      }
    }
    const roster: SubagentRosterResult = buildSubagentRoster(mainRunning, this.snap.sessions, Date.now());
    const subTrajectory: TrajectoryItem[] = [];
    if (this.snap.running && !selectedHasCatalog) {
      for (let i = 0; i < this.snap.trajectory.length; i++) {
        const item: TrajectoryItem = this.snap.trajectory[i];
        if (item.kind === TrajectoryKind.SUBAGENT && !item.internal) {
          subTrajectory.push(item);
        }
      }
    }
    this.derivedRunningSessions = running;
    this.derivedMainRunning = mainRunning;
    this.derivedSubagentRoster = roster.rows;
    this.derivedSubagentRunningCount = roster.runningCount;
    this.derivedSubagentHistoryCount = roster.historyCount;
    this.derivedSubagentTrajectory = subTrajectory;
    this.derivedReady = true;
  }

  private runningSessions(): SessionListItem[] {
    this.ensureDerived();
    return this.derivedRunningSessions;
  }

  private mainRunningSessions(): SessionListItem[] {
    this.ensureDerived();
    return this.derivedMainRunning;
  }

  private subagentRoster(): SubagentRosterRow[] {
    this.ensureDerived();
    return this.derivedSubagentRoster;
  }

  private subagentTrajectoryItems(): TrajectoryItem[] {
    this.ensureDerived();
    return this.derivedSubagentTrajectory;
  }

  /** 任务页“活跃子智能体”指标：只在运行的子智能体与轨迹条目计入 */
  private activeSubagentCount(): number {
    this.ensureDerived();
    return this.derivedSubagentRunningCount + this.subagentTrajectoryItems().length;
  }

  /** 任务页子智能体分区展示的总行数（含目录里已完成/空闲的历史委派） */
  private subagentRowCount(): number {
    return this.subagentRoster().length + this.subagentTrajectoryItems().length;
  }

  /** 历史委派（已完成或空闲）行数 */
  private subagentHistoryCount(): number {
    this.ensureDerived();
    return this.derivedSubagentHistoryCount;
  }

  private openSubagentParentById(parentId: string): void {
    if (parentId.length === 0) {
      return;
    }
    for (let i = 0; i < this.snap.sessions.length; i++) {
      const parent: SessionListItem = this.snap.sessions[i];
      if (parent.id === parentId) {
        this.openSession(parent, true);
        return;
      }
    }
  }

  /** 任务页分区标题：直接读 @State 计数，保证运行中数量变化时刷新。 */
  @Builder
  TaskSectionHeader(kind: string) {
    Row({ space: 8 }) {
      Text(kind === 'run' ? '运行中的会话' : '子智能体')
        .fontSize(13)
        .fontWeight(600)
        .letterSpacing(0.6)
        .fontColor(Light.TEXT_SECONDARY)
        .layoutWeight(1)
      Text(kind === 'run' ? `${this.taskRunningCount}`
        : (this.taskHistoryCount > 0
          ? `活跃 ${this.taskActiveSubagentCount} · 历史 ${this.taskHistoryCount}`
          : `${this.taskActiveSubagentCount}`))
        .fontSize(12)
        .fontWeight(500)
        .fontColor(Light.TEXT_SECONDARY)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  /** 任务页：无会话时只展示空态图标与描述；有任务时展示分区计数与关键行信息。 */
  @Builder
  TasksTab() {
    HdsNavigation() {
      if (this.taskRunningCount === 0 && this.taskSubagentRowCount === 0) {
        Column({ space: 14 }) {
          SymbolGlyph($r('sys.symbol.doc_text'))
            .fontSize(72)
            .fontColor([Light.TEXT_TERTIARY])
          Text('无运行中会话、子智能体')
            .fontSize(14)
            .fontColor(Light.TEXT_SECONDARY)
        }
        .width(LayoutPolicy.matchParent)
        .height(LayoutPolicy.matchParent)
        .padding({ left: 24, right: 24, bottom: 96 + this.bottomInset })
        .alignItems(HorizontalAlign.Center)
        .justifyContent(FlexAlign.Center)
      } else {
        List({ scroller: this.tasksScroller }) {
          if (this.notice.length > 0) {
            ListItem() {
              Column() {
                this.StatusHint()
              }
              .width('100%')
              .padding({ bottom: 14 })
            }
          }
          ListItem() {
            Column() {
              this.TaskSectionHeader('run')
            }
            .width('100%')
            .padding({ bottom: 14 })
          }
          if (this.taskRunningCount === 0) {
            ListItem() {
              Text('暂无运行中的会话')
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
                .width('100%')
                .padding({ left: 4, bottom: 14 })
            }
          } else {
            LazyForEach(this.taskRunSource, (row: TaskRow) => {
              ListItem() {
                Column() {
                  this.TaskSessionRow(row, 'run')
                }
                .width('100%')
                .padding({ bottom: row.gapAfter })
              }
            }, (row: TaskRow) => row.key)
          }
          ListItem() {
            Column() {
              this.TaskSectionHeader('sub')
            }
            .width('100%')
            .padding({ bottom: 14 })
          }
          if (this.taskSubagentRowCount === 0) {
            ListItem() {
              Text('暂无活跃的子智能体')
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
                .width('100%')
                .padding({ left: 4, bottom: 14 })
            }
          } else {
            if (this.taskSubagentListCount > 0) {
              LazyForEach(this.taskSubSource, (row: TaskRow) => {
                ListItem() {
                  Column() {
                    this.TaskSessionRow(row, 'sub')
                  }
                  .width('100%')
                  .padding({ bottom: row.gapAfter })
                }
              }, (row: TaskRow) => row.key)
            }
            if (this.taskTrajectoryCount > 0) {
              ListItem() {
                Column() {
                  Row({ space: 6 }) {
                    Text('当前会话')
                      .fontSize(12)
                      .fontWeight(500)
                      .fontColor(Light.TEXT_SECONDARY)
                    Blank()
                    Text('运行中')
                      .fontSize(12)
                      .fontColor(Light.SUCCESS)
                  }
                  .width('100%')
                  .padding({ left: 4, right: 4 })
                  .alignItems(VerticalAlign.Center)
                }
                .width('100%')
                .padding({ bottom: 8 })
              }
              LazyForEach(this.taskTrajSource, (row: TaskRow) => {
                ListItem() {
                  Column() {
                    this.TaskTrajectoryRow(row)
                  }
                  .width('100%')
                  .padding({ bottom: row.gapAfter })
                }
              }, (row: TaskRow) => row.key)
            }
          }
        }
        .width(LayoutPolicy.matchParent)
        .height(LayoutPolicy.matchParent)
        .padding({ left: 16, right: 16 })
        .contentStartOffset(0)
        .contentEndOffset(110 + this.bottomInset)
        .clip(false)
        .cachedCount(4, true)
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .scrollBar(BarState.Off)
        .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])
        .onDidScroll((_offset: number, _state: ScrollState): void => {
          const scrolled: boolean = this.tasksScroller.currentOffset().yOffset > 6;
          if (scrolled !== this.tasksScrolled) {
            this.tasksScrolled = scrolled;
          }
        })
      }
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .mode(NavigationMode.Stack)
    .hideBackButton(true)
    .hideToolBar(true)
    .titleMode(HdsNavigationTitleMode.MINI)
    .titleBar({
      avoidLayoutSafeArea: true,
      enableComponentSafeArea: true,
      style: this.immersiveTitleBarStyle(),
      content: { title: { mainTitle: '任务' }, divider: { showType: DividerShowType.OFF } }
    })
    .bindToScrollable([this.tasksScroller])
    .backgroundColor(Color.Transparent)
    .onAppear(() => {
      this.hub.refreshSessions().catch((_err: Object): void => {});
    })
  }

  /** 任务会话行：运行中的会话（run）或子智能体会话（sub），首尾行拼接为同一张卡片。 */
  @Builder
  TaskSessionRow(row: TaskRow, variant: string) {
    Column() {
      PressSurface({
        radius: 20,
        baseColor: '#00000000',
        weight: 0,
        onTap: () => {
          if (variant === 'run') {
            const item: SessionListItem | undefined = row.session;
            if (item !== undefined) {
              this.openSession(item, true);
            }
            return;
          }
          if (row.historyToggle) {
            this.toggleTaskHistory();
            return;
          }
          this.openSubagentSession(row);
        }
      }) {
        if (variant === 'run') {
          Row({ space: 8 }) {
            Text(row.title)
              .fontSize(15)
              .fontWeight(500)
              .letterSpacing(0.1)
              .fontColor(Light.TEXT)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            Text('运行中')
              .fontSize(12)
              .fontWeight(500)
              .fontColor(Light.SUCCESS)
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: 14, bottom: 14 })
          .alignItems(VerticalAlign.Center)
          .borderRadius(20)
        } else if (row.historyToggle) {
          Row() {
            Text(this.taskHistoryExpanded
              ? '收起历史委派'
              : `历史委派 ${this.taskHistoryCount} 条`)
              .fontSize(12)
              .fontWeight(500)
              .fontColor(Light.ACCENT)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: 12, bottom: 12 })
          .alignItems(VerticalAlign.Center)
          .borderRadius(20)
        } else {
          Row() {
            Column({ space: 3 }) {
              Row({ space: 8 }) {
                Text(row.title)
                  .fontSize(14)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(Light.TEXT)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .layoutWeight(1)
                Text(row.running ? '运行中' : (row.done ? '已完成' : '空闲'))
                  .fontSize(12)
                  .fontWeight(500)
                  .fontColor(row.running ? Light.SUCCESS : (row.done ? Light.ACCENT : Light.TEXT_SECONDARY))
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              if (row.meta.length > 0) {
                Text(row.meta)
                  .fontSize(11)
                  .fontColor(Light.TEXT_TERTIARY)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
              }
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)
          }
          .width('100%')
          .padding({ left: this.taskDepthIndent(row.depth), right: 14, top: 12, bottom: 12 })
          .alignItems(VerticalAlign.Center)
          .borderRadius(20)
        }
      }
    }
    .width('100%')
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .borderRadius({
      topLeft: row.first ? RADIUS_CARD : 0,
      topRight: row.first ? RADIUS_CARD : 0,
      bottomLeft: row.last ? RADIUS_CARD : 0,
      bottomRight: row.last ? RADIUS_CARD : 0
    })
  }

  /** 子智能体轨迹卡片：标题、模型标签、正文摘要与耗时。 */
  @Builder
  TaskTrajectoryRow(row: TaskRow) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text(row.title)
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor(Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        if (row.hint.length > 0) {
          Text(row.hint)
            .fontSize(12)
            .fontColor(Light.ACCENT)
            .padding({ left: 7, right: 7, top: 2, bottom: 2 })
            .borderRadius(8)
            .backgroundColor(Light.ACCENT_SOFT)
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      if (row.body.length > 0) {
        Text(row.body)
          .fontSize(12)
          .lineHeight(18)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(4)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      if (row.elapsedMs > 0) {
        Text(`耗时 ${Math.max(1, Math.round(row.elapsedMs / 1000))} 秒`)
          .fontSize(12)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
      }
    }
    .width('100%')
    .padding(12)
    .borderRadius(18)
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .shadow({ radius: 14, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 4 })
    .alignItems(HorizontalAlign.Start)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => {
      const selected: SessionListItem | undefined = this.selectedSession();
      if (selected !== undefined) {
        this.openSession(selected, true);
      }
    })
  }
  // ───────────────────────── 我的 ─────────────────────────

  /** 界面风格卡片：纯文字信息，无图形装饰；当前项用强调色边框与文字标签区分。 */
  @Builder
  StyleCard(style: string, title: string, desc: string) {
    PressSurface({
      radius: 18,
      baseColor: style === this.currentUiStyle() ? Light.ACCENT_SOFT : Light.SURFACE_ALT,
      weight: 1,
      onTap: () => {
        if (style !== this.currentUiStyle()) {
          this.switchStyle(style).catch((_err: Object) => {});
        }
      }
    }) {
      Column({ space: 5 }) {
        Row({ space: 6 }) {
          Text(title)
            .fontSize(14)
            .fontWeight(600)
            .letterSpacing(0.2)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          if (style === this.currentUiStyle()) {
            Text('当前')
              .fontSize(12)
              .fontWeight(600)
              .fontColor(Light.ACCENT)
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        Text(desc)
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      .width('100%')
      .padding({ left: 14, right: 14, top: 15, bottom: 15 })
      .borderRadius(18)
      .border({
        width: style === this.currentUiStyle() ? 1.2 : 0.5,
        color: style === this.currentUiStyle() ? Light.ACCENT : Light.BORDER
      })
      .shadow({
        radius: style === this.currentUiStyle() ? 12 : 0,
        color: style === this.currentUiStyle() ? Light.SHADOW_SOFT : '#00000000',
        offsetX: 0,
        offsetY: 4
      })
    }
  }
  @Builder
  HostRow(id: string, name: string, provider: string, status: string, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(name)
            .fontSize(16)
            .fontWeight(600)
            .fontColor(this.isActiveHost(id) ? Light.ACCENT : Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Row({ space: 5 }) {
            Circle({ width: 7, height: 7 })
              .fill(hostIdValue(id).length === 0 ? Light.SUCCESS : hostStatusColor(status))
            Text(hostIdValue(id).length === 0
              ? '本地核心 · 在线'
              : `${provider === 'native' ? '原生远端' : '远端主机'} · ${hostStatusLabel(status)}`)
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .alignItems(VerticalAlign.Center)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        if (this.isActiveHost(id)) {
          Text('当前')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
            .padding({ left: 9, right: 9, top: 4, bottom: 4 })
            .borderRadius(11)
            .backgroundColor(Light.ACCENT_BADGE_BG)
        }
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: this.isActiveHost(id)
          ? (this.nativeDark
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (this.nativeDark
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        this.selectHost(id, name).catch((_err: Object) => {});
      })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }
  @Builder
  HostChip(id: string, name: string, status: string) {
    Row({ space: 6 }) {
      Circle({ width: 7, height: 7 })
        .fill(hostIdValue(id).length === 0 ? Light.SUCCESS : hostStatusColor(status))
      Text(name)
        .fontSize(12)
        .fontWeight(this.isActiveHost(id) ? 600 : 500)
        .fontColor(this.isActiveHost(id) ? Light.ACCENT : Light.TEXT_SECONDARY)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .constraintSize({ maxWidth: 130 })
    }
    .height(34)
    .padding({ left: 11, right: 11 })
    .borderRadius(17)
    .backgroundColor(this.isActiveHost(id) ? Light.ACCENT_SOFT : Light.TILE_BG)
    .border({
      width: 0.5,
      color: this.isActiveHost(id) ? Light.ACCENT : Light.TILE_BORDER
    })
    .alignItems(VerticalAlign.Center)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .onClick(() => {
      this.selectHost(id, name).catch((_err: Object): void => {});
    })
  }

  private onMeFeature(action: string): void {
    // 浮层已弹出/正在弹出时忽略底层设置行的连续点击，避免误切子页或误触遮罩
    if (this.featureSheetVisible) {
      return;
    }
    if (action.startsWith('general:')) {
      this.openGeneralGroupSheet(action.substring(8));
      return;
    }
    if (action === 'models') {
      this.openModelsSheet();
    } else if (action === 'theme') {
      this.openSettingsSubpage('theme');
    } else if (action === 'style' || action === 'appearance') {
      this.openSettingsSubpage('style');
    } else if (action === 'presets') {
      this.openSettingsSubpage('presets');
    } else if (action === 'permissions') {
      this.openPermissionSheet('default');
    } else if (action === 'plugins') {
      this.openPluginsSheet();
    } else if (action === 'skills') {
      this.openSettingsSubpage('skills');
    } else if (action === 'credentials') {
      this.openSettingsSubpage('credentials');
    } else if (action === 'general') {
      if (this.generalGroups().length > 0) {
        this.openGeneralGroupSheet(this.generalGroups()[0].title);
      }
    } else if (action === 'usage') {
      this.openSettingsSubpage('usage');
    } else if (action === 'diagnostics') {
      this.openSettingsSubpage('diagnostics');
    } else if (action === 'pair') {
      this.openPairingSheet();
    } else if (action === 'device') {
      this.openDeviceControlSheet();
    } else if (action === 'harmony') {
      this.openHarmonySheet();
    } else if (action === 'feedback') {
      this.openFeedbackFromSettings();
    } else if (action === 'about') {
      this.openAboutFromSettings();
    }
  }

  @Builder
  MeFeatureRow(iconKind: string, title: string, action: string) {
    PressSurface({
      radius: 16,
      baseColor: '#00000000',
      weight: 0,
      onTap: () => {
        this.onMeFeature(action);
      }
    }) {
      Row({ space: 12 }) {
        Stack({ alignContent: Alignment.Center }) {
          if (iconKind === 'model') {
            WebUiIcon({ glyph: WebUiGlyph.MODEL, iconSize: 18, color: Light.ICON, strokeWidth: 1.2 })
          } else if (iconKind === 'session') {
            WebUiIcon({
              glyph: this.snap.selectedSessionId.length > 0 ? this.currentPermissionGlyph() : this.homePermissionGlyph(),
              iconSize: 18,
              color: Light.ICON,
              strokeWidth: 1.2
            })
          } else if (iconKind === 'plugin') {
            WebUiIcon({ glyph: WebUiGlyph.PLUGIN, iconSize: 18, color: Light.ICON, strokeWidth: 1.2 })
          } else if (iconKind === 'theme') {
            SymbolGlyph($r('sys.symbol.sun_max'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'appearance') {
            SymbolGlyph($r('sys.symbol.picture'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'presets') {
            SymbolGlyph($r('sys.symbol.person_2'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'skills') {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'credentials') {
            SymbolGlyph($r('sys.symbol.key'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'usage') {
            SymbolGlyph($r('sys.symbol.doc_text'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general:ui-theme') {
            SymbolGlyph($r('sys.symbol.textformat'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general:locale') {
            SymbolGlyph($r('sys.symbol.list_bullet'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general:ui-conversation') {
            SymbolGlyph($r('sys.symbol.message'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general:ui-chat') {
            SymbolGlyph($r('sys.symbol.doc_text'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general') {
            WebUiIcon({ glyph: WebUiGlyph.SETTINGS, iconSize: 18, color: Light.ICON, strokeWidth: 1.2 })
          } else if (iconKind === 'diagnostics') {
            SymbolGlyph($r('sys.symbol.wrench_and_screwdriver'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'harmony') {
            SymbolGlyph($r('sys.symbol.code'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'feedback') {
            SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'about') {
            Image($r('app.media.logo_dark'))
              .width(20)
              .height(20)
              .objectFit(ImageFit.Contain)
          } else if (iconKind === 'pair') {
            SymbolGlyph($r('sys.symbol.plus_circle'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'device') {
            SymbolGlyph($r('sys.symbol.link'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else {
            SymbolGlyph($r('sys.symbol.list_bullet'))
              .fontSize(18)
              .fontColor([Light.ICON])
          }
        }
        .width(28)
        .height(28)
        Text(title)
          .fontSize(15)
          .fontWeight(500)
          .letterSpacing(0.1)
          .fontColor(Light.TEXT)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(12)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .constraintSize({ minHeight: 52 })
      .padding({ left: 16, right: 16 })
      .alignItems(VerticalAlign.Center)
    }
  }

  /** 我的页通用设置分组入口行：首尾行拼接为同一张卡片。 */
  @Builder
  MeGeneralRowCard(row: MeRow) {
    Column() {
      this.MeFeatureRow(row.iconKind, row.title, row.action)
    }
    .width('100%')
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .borderRadius({
      topLeft: row.first ? RADIUS_CARD : 0,
      topRight: row.first ? RADIUS_CARD : 0,
      bottomLeft: row.last ? RADIUS_CARD : 0,
      bottomRight: row.last ? RADIUS_CARD : 0
    })
  }

  /** 当前生效的界面风格：原生壳可见时为鸿蒙原生，否则为官方 DSH。 */
  private currentUiStyle(): string {
    return this.active ? UiStyle.HARMONY : UiStyle.DSH;
  }

  private handleSystemRadio(kind: string, value: string): void {
    if (kind === 'theme') {
      if (this.themeModeSetting !== value) {
        this.setNativeTheme(value);
      }
      return;
    }
    if (value !== this.currentUiStyle()) {
      this.switchStyle(value).catch((_err: Object) => {});
    }
  }

  @Builder
  SystemRadioRow(kind: string, value: string, title: string, desc: string, last: boolean) {
    Column() {
      Row({ space: 12 }) {
        Column({ space: 2 }) {
          Text(title)
            .fontSize(15)
            .fontWeight(500)
            .fontColor(Light.TEXT)
          if (desc.length > 0) {
            Text(desc)
              .fontSize(12)
              .lineHeight(17)
              .fontColor(Light.TEXT_SECONDARY)
          }
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        Radio({ value: `${kind}:${value}`, group: kind === 'theme' ? 'theme-radio' : 'style-radio' })
          .checked(kind === 'theme' ? this.themeModeSetting === value : value === this.currentUiStyle())
          .radioStyle({
            checkedBackgroundColor: this.systemAccentSolid(),
            uncheckedBorderColor: Light.CONTROL_BORDER,
            indicatorColor: '#FFFFFF'
          })
          .width(24)
          .height(24)
          .hitTestBehavior(HitTestMode.None)
      }
      .width('100%')
      .constraintSize({ minHeight: desc.length > 0 ? 64 : 54 })
      .padding({ left: 16, right: 14, top: 10, bottom: 10 })
      .alignItems(VerticalAlign.Center)
      .onClick(() => {
        this.handleSystemRadio(kind, value);
      })
      if (!last) {
        Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 16, right: 16 })
      }
    }
    .width('100%')
  }

  @Builder
  AccountAvatar(size: number) {
    Stack({ alignContent: Alignment.Center }) {
      SymbolGlyph($r('sys.symbol.person_fill'))
        .fontSize(size * 0.44)
        .fontColor([Light.ACCENT])
      if (this.account.avatarUrl.length > 0 && !this.accountAvatarFailed) {
        Image(this.account.avatarUrl)
          .width(size)
          .height(size)
          .objectFit(ImageFit.Cover)
          .borderRadius(size / 2)
          .backgroundColor(Light.ACCENT_SOFT)
          .onError(() => {
            this.accountAvatarFailed = true;
          })
      }
    }
    .width(size)
    .height(size)
    .borderRadius(size / 2)
    .backgroundColor(Light.ACCENT_SOFT)
    .border({ width: 0.5, color: Light.TILE_BORDER })
    .clip(true)
  }

  @Builder
  AccountSheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      // 柔和环境光晕：垫在玻璃卡片下方，让账号管理浮窗也有沉浸光感层次
      Column()
        .width(220)
        .height(220)
        .borderRadius(110)
        .radialGradient({
          center: ['50%', '50%'],
          radius: 110,
          colors: [[Light.HERO_AURA_1, 0], ['#00000000', 1]]
        })
        .position({ x: 150, y: -110 })
        .hitTestBehavior(HitTestMode.None)
      Column()
        .width(190)
        .height(190)
        .borderRadius(95)
        .radialGradient({
          center: ['50%', '50%'],
          radius: 95,
          colors: [[Light.HERO_AURA_3, 0], ['#00000000', 1]]
        })
        .position({ x: -90, y: 240 })
        .hitTestBehavior(HitTestMode.None)

    Scroll() {
      Column({ space: 12 }) {
        if (this.account.signedIn) {
          Column({ space: 12 }) {
            Row({ space: 14 }) {
              this.AccountAvatar(56)
              Column({ space: 4 }) {
                Text(this.accountDisplayName())
                  .fontSize(18)
                  .fontWeight(600)
                  .letterSpacing(0.1)
                  .fontColor(Light.TEXT)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(this.accountSubtitle())
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            if (this.account.accountInfoUrl.length > 0) {
              Divider().strokeWidth(0.5).color(Light.DIVIDER)
              Row({ space: 8 }) {
                Text('更多账号信息')
                  .fontSize(14)
                  .fontWeight(500)
                  .fontColor(Light.TEXT)
                  .layoutWeight(1)
                Text('开放平台')
                  .fontSize(12)
                  .fontColor(Light.TEXT_TERTIARY)
                SymbolGlyph($r('sys.symbol.chevron_right'))
                  .fontSize(12)
                  .fontColor([Light.TEXT_TERTIARY])
              }
              .width('100%')
              .constraintSize({ minHeight: 44 })
              .alignItems(VerticalAlign.Center)
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
              .onClick(() => {
                this.openAccountLink(this.account.accountInfoUrl);
              })
            }
          }
          .width('100%')
          .padding(16)
          .borderRadius(RADIUS_CARD)
          .linearGradient({
            angle: 135,
            colors: [[Light.BRAND_GRAD_1, 0], [Light.BRAND_GRAD_2, 1]]
          })
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          .systemMaterial(tintedMaterial('thin', false,
            Light.GLASS_SHADE, false))

          Column({ space: 12 }) {
            Row({ space: 8 }) {
              Text('充值余额')
                .fontSize(14)
                .fontColor(Light.TEXT_SECONDARY)
                .layoutWeight(1)
              Text(this.rechargeBalanceText())
                .fontSize(16)
                .fontWeight(600)
                .fontColor(Light.TEXT)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            if (this.showBonusBalanceRow()) {
              Divider().strokeWidth(0.5).color(Light.DIVIDER)
              Row({ space: 8 }) {
                Text('赠金余额')
                  .fontSize(14)
                  .fontColor(Light.TEXT_SECONDARY)
                  .layoutWeight(1)
                Text(this.bonusBalanceText())
                  .fontSize(15)
                  .fontWeight(500)
                  .fontColor(Light.TEXT)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
            }

            Divider().strokeWidth(0.5).color(Light.DIVIDER)
            Row({ space: 8 }) {
              Text('更多')
                .fontSize(13)
                .fontColor(Light.TEXT_SECONDARY)
                .layoutWeight(1)
              Text('查询用量')
                .fontSize(13)
                .fontWeight(500)
                .fontColor(Light.ACCENT)
                .constraintSize({ minHeight: 44 })
                .padding({ left: 8, right: 8 })
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => {
                  this.openAccountLink(this.account.usageUrl);
                })
              Text('去充值')
                .fontSize(13)
                .fontWeight(600)
                .fontColor(Light.ACCENT)
                .padding({ left: 14, right: 14, top: 9, bottom: 9 })
                .borderRadius(12)
                .backgroundColor(Light.ACCENT_SOFT)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => {
                  this.openAccountLink(this.account.topUpUrl);
                })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)
          }
          .width('100%')
          .padding(16)
          .borderRadius(RADIUS_CARD)
          .linearGradient({
            angle: 135,
            colors: [[Light.BRAND_GRAD_1, 0], [Light.BRAND_GRAD_2, 1]]
          })
          .systemMaterial(tintedMaterial('thin', false,
            Light.GLASS_SHADE, false))
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })

          this.AccountSignOutButton()
        } else {
          Column({ space: 12 }) {
            DefaultAccountAvatar(56)
            Text(this.accountLoginActive() ? '等待完成登录' : '登录 DeepSeek')
              .fontSize(17)
              .fontWeight(600)
              .fontColor(Light.TEXT)
            Text(this.accountLoginActive()
              ? (this.account.loginAuthorizeUrl.length > 0
                ? '请在系统浏览器完成 DeepSeek 授权，完成后会自动返回当前账号。若回调无响应，可改用应用内登录。'
                : '正在准备登录页面，请稍候…')
              : '登录后可同步头像、昵称与余额，并可在账号管理中查看用量与充值。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .textAlign(TextAlign.Center)
            if (this.accountLoginActive()) {
              if (this.account.loginAuthorizeUrl.length > 0) {
                Button('重新打开系统浏览器')
                  .fontSize(14)
                  .fontWeight(600)
                  .constraintSize({ minHeight: 44 })
                  .width('100%')
                  .backgroundColor(Light.ACCENT)
                  .fontColor(Light.ON_ACCENT)
                  .borderRadius(RADIUS_PILL)
                  .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
                  .onClick(() => {
                    this.launchAccountSignInUrl(this.account.loginAuthorizeUrl);
                  })
                Button('改用应用内登录')
                  .fontSize(14)
                  .fontWeight(500)
                  .constraintSize({ minHeight: 44 })
                  .width('100%')
                  .backgroundColor(Light.TILE_BG)
                  .fontColor(Light.TEXT)
                  .border({ width: 0.5, color: Light.BORDER })
                  .borderRadius(RADIUS_PILL)
                  .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
                  .onClick(() => {
                    this.openAccountInApp(this.account.loginAuthorizeUrl, '');
                  })
              }
              Button(this.accountSignInBusy ? '正在取消…' : '取消登录')
                .fontSize(14)
                .fontWeight(500)
                .constraintSize({ minHeight: 44 })
                .width('100%')
                .backgroundColor(Light.TILE_BG)
                .fontColor(Light.TEXT)
                .border({ width: 0.5, color: Light.BORDER })
                .borderRadius(RADIUS_PILL)
                .enabled(!this.accountSignInBusy)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
                .onClick(() => {
                  this.cancelAccountSignIn();
                })
            } else {
              Button(this.accountSignInBusy ? '正在准备登录…' : '登录 DeepSeek')
                .fontSize(14)
                .fontWeight(600)
                .constraintSize({ minHeight: 44 })
                .width('100%')
                .backgroundColor(Light.ACCENT)
                .fontColor(Light.ON_ACCENT)
                .borderRadius(RADIUS_PILL)
                .enabled(!this.accountSignInBusy)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
                .onClick(() => {
                  this.beginAccountSignIn();
                })
              Button('暂不登录')
                .fontSize(14)
                .fontWeight(500)
                .constraintSize({ minHeight: 44 })
                .width('100%')
                .backgroundColor(Light.TILE_BG)
                .fontColor(Light.TEXT)
                .border({ width: 0.5, color: Light.BORDER })
                .borderRadius(RADIUS_PILL)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
                .onClick(() => {
                  this.closeSheet();
                })
            }
          }
          .width('100%')
          .padding(20)
          .borderRadius(RADIUS_CARD)
          .linearGradient({
            angle: 135,
            colors: [[Light.BRAND_GRAD_1, 0], [Light.BRAND_GRAD_2, 1]]
          })
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          .systemMaterial(tintedMaterial('thin', false,
            Light.GLASS_SHADE, false))
        }

        if (this.accountNote.length > 0) {
          Text(this.accountNote)
            .fontSize(12)
            .lineHeight(18)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
            .padding(10)
            .borderRadius(12)
            .backgroundColor(Light.ACCENT_SOFT_2)
            .systemMaterial(tintedMaterial('thin', false,
              Light.GLASS_SHADE, false))
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    }
    .width('100%')
    .layoutWeight(1)
  }

  @Builder
  AccountSignOutTabBar() {
    Column() {
      Button() {
        Row({ space: 8 }) {
          if (this.accountSignOutBusy) {
            LoadingProgress()
              .width(18)
              .height(18)
              .color(Color.White)
          }
          Text(this.accountSignOutBusy ? '正在退出…' : '退出登录')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
        .height('100%')
        .alignItems(VerticalAlign.Center)
        .justifyContent(FlexAlign.Center)
      }
      .width('100%')
      .height(50)
      .padding(0)
      .backgroundColor(Color.Transparent)
      .systemMaterial(actionButtonMaterial(this.systemDangerTint()))
      .enabled(!this.accountSignOutBusy)
      .opacity(this.accountSignOutBusy ? 0.8 : 1)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        this.confirmAccountSignOut();
      })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 0, right: 0, top: 6, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  AccountSignOutButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.AccountSignOutTabBar())
    }
    .width('100%')
    .height(62)
    .vertical(false)
    .scrollable(false)
    .barPosition(BarPosition.End)
    .barHeight(62)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  /**
   * 内嵌 DeepSeek 授权页（备用通道）。
   * 默认仍跳系统浏览器，并在等待回调期间由 EntryAbility 临时保活 Host；
   * 系统浏览器打不开或回调无响应时，可切换到应用内 ArkWeb，让授权页与 Host 同在前台应用内。
   */
  @Builder
  AccountWebLoginContent() {
    Stack({ alignContent: Alignment.Center }) {
      Web({ src: this.accountWebUrl, controller: this.accountWebController })
        .width('100%')
        .height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(false)
        .darkMode(WebDarkMode.Auto)
        .backgroundColor(this.nativeDark ? '#14151A' : '#FFFFFF')
        .onPageBegin((_event: OnPageBeginEvent) => {
          this.accountWebLoading = true;
        })
        .onPageEnd((event: OnPageEndEvent) => {
          this.accountWebLoading = false;
          const url: string = event && typeof event.url === 'string' ? event.url : '';
          if (url.indexOf('/oauth/callback') >= 0 || url.indexOf('/dsh/authorized') >= 0) {
            this.refreshAccountHeader();
          }
        })
        .onErrorReceive((_event: OnErrorReceiveEvent) => {
          this.accountWebLoading = false;
        })
      if (this.accountWebLoading) {
        LoadingProgress()
          .width(28)
          .height(28)
          .color(Light.ACCENT)
          .hitTestBehavior(HitTestMode.None)
      }
    }
    .width('100%')
    .layoutWeight(1)
    .margin({ left: 14, right: 14, bottom: 6 })
    .borderRadius(18)
    .clip(true)
    .backgroundColor(this.nativeDark ? '#14151A' : '#FFFFFF')
  }

  /** 账号管理 <-> 应用内登录 子页滑动容器：两页同时层叠，前进从左滑入/旧页左移淡出，返回反向。 */
  @Builder
  AccountSheetStack() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.AccountSheetContent()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.accountWebVisible() ? '-28%' : '0%' })
      .scale({
        x: this.accountWebVisible() ? 0.96 : 1,
        y: this.accountWebVisible() ? 0.96 : 1
      })
      .opacity(this.accountWebVisible() ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.accountWebVisible() ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      if (this.accountWebPresent) {
        Column() {
          this.AccountWebLoginContent()
        }
        .width('100%')
        .height('100%')
        .translate({ x: this.accountWebVisible() ? '0%' : '28%' })
        .scale({
          x: this.accountWebVisible() ? 1 : 0.96,
          y: this.accountWebVisible() ? 1 : 0.96
        })
        .opacity(this.accountWebVisible() ? 1 : 0)
        .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
        .hitTestBehavior(this.accountWebVisible() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
      }
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

  @Builder
  MeTab() {
    HdsNavigation() {
      List({ scroller: this.meScroller }) {
        ListItem() {
          Column() {
        // 账号管理放最上方，主机与连接信息统一收进同一张卡片；整块可点，右侧不再放独立按钮
        Column() {
          if (this.account.signedIn) {
            PressSurface({
              radius: 24,
              baseColor: '#00000000',
              weight: 0,
              onTap: () => {
                this.openAccountSheet();
              }
            }) {
              Row({ space: 14 }) {
                this.AccountAvatar(52)
                Column({ space: 3 }) {
                  Text(this.accountDisplayName())
                    .fontSize(17)
                    .fontWeight(600)
                    .fontColor(Light.TEXT)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(this.accountSubtitle())
                    .fontSize(13)
                    .lineHeight(18)
                    .fontColor(Light.TEXT_SECONDARY)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                SymbolGlyph($r('sys.symbol.chevron_right'))
                  .fontSize(13)
                  .fontColor([Light.TEXT_TERTIARY])
              }
              .width('100%')
              .padding({ left: 16, right: 14, top: 18, bottom: 18 })
              .alignItems(VerticalAlign.Center)
              .opacity(this.accountEntered ? 1 : 0)
              .translate({ y: this.accountEntered ? 0 : 6 })
              .animation({ duration: 280, curve: Curve.EaseOut })
            }
          } else {
            PressSurface({
              radius: 24,
              baseColor: '#00000000',
              weight: 0,
              onTap: () => {
                if (this.accountSignInBusy) {
                  return;
                }
                if (this.accountLoginActive()) {
                  this.resumeAccountSignIn();
                } else {
                  this.beginAccountSignIn();
                }
              }
            }) {
              Row({ space: 14 }) {
                DefaultAccountAvatar(52)
                Column({ space: 3 }) {
                  Text('账号管理')
                    .fontSize(17)
                    .fontWeight(600)
                    .fontColor(Light.TEXT)
                  Text(this.accountSignInBusy ? '准备中…'
                    : (this.accountLoginActive() ? '正在等待完成登录…' : '登录 DeepSeek 账号同步余额与用量'))
                    .fontSize(13)
                    .lineHeight(18)
                    .fontColor(Light.TEXT_SECONDARY)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                SymbolGlyph($r('sys.symbol.chevron_right'))
                  .fontSize(13)
                  .fontColor([Light.TEXT_TERTIARY])
              }
              .width('100%')
              .padding({ left: 16, right: 14, top: 18, bottom: 18 })
              .alignItems(VerticalAlign.Center)
            }
          }

          Divider()
            .strokeWidth(0.5)
            .color(Light.DIVIDER)
            .margin({ left: 16, right: 16 })

          Row({ space: 12 }) {
            Column() {
              SymbolGlyph($r('sys.symbol.person_fill'))
                .fontSize(19)
                .fontColor([Light.ACCENT])
            }
            .width(40)
            .height(40)
            .borderRadius(20)
            .backgroundColor(Light.ACCENT_SOFT)
            .justifyContent(FlexAlign.Center)
            Column({ space: 2 }) {
              Text('华为账号')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Light.TEXT)
              Text('登录、账号管理与云服务')
                .fontSize(11)
                .lineHeight(15)
                .fontColor(Light.TEXT_SECONDARY)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)
            Text('管理')
              .fontSize(12)
              .fontWeight(500)
              .fontColor(Light.ACCENT)
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: 12, bottom: 12 })
          .alignItems(VerticalAlign.Center)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: 0.98 })
          .onClick(() => {
            this.onOpenHuaweiAccount();
          })

          Divider()
            .strokeWidth(0.5)
            .color(Light.DIVIDER)
            .margin({ left: 14, right: 14 })

          Column({ space: 8 }) {
            PressSurface({
              radius: 24,
              baseColor: '#00000000',
              weight: 0,
              onTap: () => {
                this.openHostPicker();
              }
            }) {
              Row({ space: 7 }) {
                Circle({ width: 7, height: 7 })
                  .fill(this.phaseColor())
                Text(this.activeHostLabel())
                  .fontSize(14)
                  .fontWeight(600)
                  .fontColor(Light.TEXT)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .constraintSize({ maxWidth: 110 })
                Text(`· ${this.phaseLabel()}`)
                  .fontSize(13)
                  .fontWeight(500)
                  .fontColor(this.snap.phase === HubPhase.LIVE ? Light.SUCCESS : Light.WARNING)
                  .maxLines(1)
                if (this.snap.authority.length > 0) {
                  Text(`· ${this.snap.authority}`)
                    .fontSize(13)
                    .fontColor(Light.TEXT_TERTIARY)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .layoutWeight(1)
                } else {
                  Blank()
                }
                SymbolGlyph($r('sys.symbol.chevron_right'))
                  .fontSize(13)
                  .fontColor([Light.TEXT_TERTIARY])
              }
              .width('100%')
              .padding({ left: 16, right: 14, top: 15, bottom: 15 })
              .alignItems(VerticalAlign.Center)
            }

            if (!this.hostPickerOpen && (this.hostsLoading || this.hostsError.length > 0)) {
              Text(this.hostsLoading ? '正在读取主机…' : this.hostsError)
                .fontSize(12)
                .fontColor(this.hostsError.length > 0 ? Light.DANGER : Light.TEXT_TERTIARY)
                .width('100%')
                .padding({ left: 16, right: 16 })
                .maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }

            if (this.snap.lastError.length > 0) {
              Text(this.snap.lastError)
                .fontSize(12)
                .lineHeight(18)
                .fontColor(Light.DANGER)
                .width('100%')
                .padding({ left: 16, right: 16 })
                .maxLines(3)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
          }
          .width('100%')
          .padding({ top: 4, bottom: 8 })
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')
        .borderRadius(24)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 7 })
          }
          .width('100%')
          .padding({ bottom: 16 })
        }
        ListItem() {
          Column({ space: 16 }) {
        SectionTitle('外观与个性化', '')
        Column() {
          this.MeFeatureRow('theme', '主题', 'theme')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('appearance', '界面风格', 'style')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          .width('100%')
          .padding({ bottom: 16 })
        }
        if (this.meGeneralVisible) {
          ListItem() {
            Column() {
              SectionTitle('通用设置', '')
            }
            .width('100%')
            .padding({ bottom: 16 })
          }
          LazyForEach(this.meGeneralSource, (row: MeRow) => {
            ListItem() {
              Column() {
                this.MeGeneralRowCard(row)
              }
              .width('100%')
              .padding({ bottom: row.gapAfter })
            }
          }, (row: MeRow) => row.key)
        }
        ListItem() {
          Column({ space: 16 }) {
        SectionTitle('模型与对话', '')
        Column() {
          this.MeFeatureRow('model', '模型设置', 'models')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('presets', 'Agent 预设', 'presets')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('session', '默认会话权限', 'permissions')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          .width('100%')
          .padding({ bottom: 16 })
        }
        ListItem() {
          Column({ space: 16 }) {
        SectionTitle('扩展', '')
        Column() {
          this.MeFeatureRow('plugin', '插件', 'plugins')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('skills', '技能', 'skills')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          .width('100%')
          .padding({ bottom: 16 })
        }
        ListItem() {
          Column({ space: 16 }) {
        SectionTitle('系统与运行', '')
        Column() {
          this.MeFeatureRow('usage', '用量统计', 'usage')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('diagnostics', '诊断与日志', 'diagnostics')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          .width('100%')
          .padding({ bottom: 16 })
        }
        ListItem() {
          Column({ space: 16 }) {
        SectionTitle('连接与设备', '')
        Column() {
          this.MeFeatureRow('pair', '新增主机', 'pair')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('device', '设备控制', 'device')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('harmony', '鸿蒙特性', 'harmony')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          .width('100%')
          .padding({ bottom: 16 })
        }
        ListItem() {
          Column({ space: 16 }) {
        SectionTitle('关于', '')
        Column() {
          this.MeFeatureRow('feedback', '问题反馈', 'feedback')
          Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
          this.MeFeatureRow('about', '关于 DSHM', 'about')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          .width('100%')
        }
      }
      .width(LayoutPolicy.matchParent)
      .height(LayoutPolicy.matchParent)
      .padding({ left: 16, right: 16 })
      .contentStartOffset(0)
      .contentEndOffset(110 + this.bottomInset)
      .clip(false)
      .cachedCount(4, true)
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      .scrollBar(BarState.Off)
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.BOTTOM])
      .onDidScroll((_offset: number, _state: ScrollState): void => {
        const scrolled: boolean = this.meScroller.currentOffset().yOffset > 6;
        if (scrolled !== this.meScrolled) {
          this.meScrolled = scrolled;
        }
      })
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .mode(NavigationMode.Stack)
    .hideBackButton(true)
    .hideToolBar(true)
    .titleMode(HdsNavigationTitleMode.MINI)
    .titleBar({
      avoidLayoutSafeArea: true,
      enableComponentSafeArea: true,
      style: this.immersiveTitleBarStyle(),
      content: { title: { mainTitle: '我的' }, divider: { showType: DividerShowType.OFF } }
    })
    .bindToScrollable([this.meScroller])
    .backgroundColor(Color.Transparent)
  }

  /** 加号菜单统一选项：系统真 systemMaterial 自适应材质，低版本回退纯色底。 */
  private addMenuOptions(home: boolean): CustomPopupOptions {
    const options: CustomPopupOptions = {
      builder: home ? (): void => this.homeTools() : (): void => this.conversationTools(),
      placement: Placement.TopLeft,
      enableArrow: false,
      focusable: false,
      keyboardAvoidMode: KeyboardAvoidMode.DEFAULT,
      autoCancel: true,
      radius: 22,
      targetSpace: 6,
      systemMaterial: this.sheetSystemMaterial(),
      onStateChange: (event: PopupStateChangeParam): void => {
        if (!event.isVisible) {
          if (home) {
            this.homeToolsVisible = false;
          } else {
            this.chatToolsVisible = false;
          }
          this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
        }
      }
    };
    if (!this.materialSupported) {
      options.popupColor = Light.CARD_STRONG;
    }
    return options;
  }

  @Builder
  AddToolItem(icon: Resource, label: Resource, enabled: boolean, action: () => void) {
    Row({ space: 14 }) {
      SymbolGlyph(icon)
        .fontSize(21)
        .fontColor([Light.TEXT])
      Text(label)
        .fontSize(16)
        .fontWeight(500)
        .fontColor(Light.TEXT)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
    }
    .width('100%')
    .height(48)
    .padding({ left: 14, right: 12 })
    .borderRadius(14)
    .backgroundColor(Color.Transparent)
    .enabled(enabled)
    .opacity(enabled ? 1 : 0.42)
    .stateStyles({ pressed: { .backgroundColor(Light.PRESS_BG) } })
    .onClick(() => {
      this.homeToolsVisible = false;
      this.chatToolsVisible = false;
      action();
    })
  }

  @Builder
  AddToolDivider() {
    Divider().color(Light.TILE_BORDER).margin({ top: 5, bottom: 5 }).width('90%')
  }

  @Builder
  homeTools() {
    Scroll() {
      Column() {
        this.AddToolItem($r('sys.symbol.camera'), $r('app.string.mobile_add_camera'),
          !this.homeAttachBusy && !this.sending, () => { this.pickHomeStaged('photo').catch((_err: Object) => {}); })
        this.AddToolItem($r('sys.symbol.picture'), $r('app.string.mobile_add_photo'),
          !this.homeAttachBusy && !this.sending, () => { this.pickHomeStaged('image').catch((_err: Object) => {}); })
        this.AddToolItem($r('sys.symbol.doc_text'), $r('app.string.mobile_add_file'),
          !this.homeAttachBusy && !this.sending, () => { this.pickHomeStaged('file').catch((_err: Object) => {}); })
        this.AddToolDivider()
        this.AddToolItem($r('sys.symbol.scope'), $r('app.string.mobile_add_goal'),
          true, () => { this.openHomeGoalEditor(); })
        this.AddToolItem($r('sys.symbol.list_bullet'), $r('app.string.mobile_add_plan'),
          true, () => { this.toggleHomePlanNext(); })
        this.AddToolDivider()
        this.AddToolItem($r('sys.symbol.code'), $r('app.string.mobile_add_commands'),
          true, () => { this.openCommandsSheet(); })
      }
      .width('100%')
      .padding(6)
    }
    .width(285)
    .constraintSize({ maxHeight: 380 })
    .scrollBar(BarState.Auto)
    .borderRadius(22)
    .backgroundColor(this.materialSupported ? Color.Transparent : Light.CARD_STRONG)
    .clip(true)
  }

  @Builder
  conversationTools() {
    Scroll() {
      Column() {
        this.AddToolItem($r('sys.symbol.camera'), $r('app.string.mobile_add_camera'),
          !this.attachBusy && !this.sending, () => { this.onComposerChip('camera'); })
        this.AddToolItem($r('sys.symbol.picture'), $r('app.string.mobile_add_photo'),
          !this.attachBusy && !this.sending, () => { this.onComposerChip('image'); })
        this.AddToolItem($r('sys.symbol.doc_text'), $r('app.string.mobile_add_file'),
          !this.attachBusy && !this.sending, () => { this.onComposerChip('attach'); })
        this.AddToolDivider()
        this.AddToolItem($r('sys.symbol.scope'), $r('app.string.mobile_add_goal'),
          true, () => { this.onComposerChip('goal'); })
        this.AddToolItem($r('sys.symbol.list_bullet'), $r('app.string.mobile_add_plan'),
          true, () => { this.onComposerChip('plan'); })
        this.AddToolDivider()
        this.AddToolItem($r('sys.symbol.folder'), $r('app.string.mobile_add_workspace'),
          true, () => { this.onComposerChip('files'); })
        this.AddToolItem($r('sys.symbol.code'), $r('app.string.mobile_add_commands'),
          true, () => { this.onComposerChip('commands'); })
      }
      .width('100%')
      .padding(6)
    }
    .width(285)
    .constraintSize({ maxHeight: 380 })
    .scrollBar(BarState.Auto)
    .borderRadius(22)
    .backgroundColor(this.materialSupported ? Color.Transparent : Light.CARD_STRONG)
    .clip(true)
  }

  /** Codex 风格思考强度滑块：顶部档位标签 + 模型名，下方宽轨道；最高档淡入蓝紫渐变与流动星尘。 */
  @Builder
  EffortSliderCard() {
    Column({ space: 10 }) {
      Column({ space: 3 }) {
        Text(effortDisplayName(this.modelPickEffort))
          .fontSize(18)
          .fontWeight(600)
          .fontColor(this.isModelPickMaxEffort()
            ? '#b06dff'
            : (this.isModelPickOffEffort() ? (isNativeDark() ? '#9AA3B2' : '#4B5563') : Light.ACCENT))
          .padding({ left: 12, right: 12, top: 5, bottom: 5 })
          .borderRadius(10)
          .backgroundColor(this.isModelPickMaxEffort()
            ? (isNativeDark() ? '#3A2358' : '#F1E8FF')
            : (isNativeDark() ? '#20304A' : '#EEF1F6'))
          .animation({ duration: 340, curve: Curve.EaseOut })
          .scale({ x: this.effortLabelScale, y: this.effortLabelScale })
          .animation({ duration: 120, curve: Curve.EaseOut })
        Stack({ alignContent: Alignment.Center }) {
          // 墨汁晕染底层：墨心先浓、随后向两侧洇开成柔边云团，并甩出细小墨滴
          Column()
            .width(96)
            .height(34)
            .borderRadius(17)
            .radialGradient({
              center: ['50%', '50%'],
              radius: 17,
              colors: [['#B3B06DFF', 0], ['#00B06DFF', 1]]
            })
            .opacity(this.effortInkOpacity * 0.9)
            .scale({
              x: 0.18 + this.effortInkSpread * 1.45,
              y: 0.18 + this.effortInkSpread * 0.9
            })
            .offset({ x: 0, y: 1 })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(68)
            .height(32)
            .borderRadius(RADIUS_TILE)
            .radialGradient({
              center: ['50%', '50%'],
              radius: 16,
              colors: [['#A66C8CFF', 0], ['#006C8CFF', 1]]
            })
            .opacity(this.effortInkOpacity * 0.85)
            .scale({
              x: 0.14 + this.effortInkSpread * 1.25,
              y: 0.14 + this.effortInkSpread * 0.95
            })
            .offset({
              x: -38 - this.effortInkSpread * 44,
              y: -2 - this.effortInkSpread * 4
            })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(64)
            .height(30)
            .borderRadius(15)
            .radialGradient({
              center: ['50%', '50%'],
              radius: 15,
              colors: [['#9E9273F8', 0], ['#009273F8', 1]]
            })
            .opacity(this.effortInkOpacity * 0.82)
            .scale({
              x: 0.14 + this.effortInkSpread * 1.25,
              y: 0.14 + this.effortInkSpread * 0.92
            })
            .offset({
              x: 38 + this.effortInkSpread * 46,
              y: 1 + this.effortInkSpread * 3
            })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(24)
            .height(16)
            .borderRadius(8)
            .radialGradient({
              center: ['50%', '50%'],
              radius: 8,
              colors: [['#996A46E8', 0], ['#006A46E8', 1]]
            })
            .opacity(this.effortInkOpacity * 0.55)
            .scale({ x: this.effortInkSpread, y: this.effortInkSpread })
            .offset({ x: -6 - this.effortInkSpread * 4, y: 0 })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(14)
            .height(12)
            .borderRadius(7)
            .backgroundColor('#CCB06DFF')
            .opacity(this.effortInkOpacity * 0.8)
            .scale({ x: this.effortInkSpread, y: this.effortInkSpread })
            .offset({
              x: -64 - this.effortInkSpread * 52,
              y: -8 - this.effortInkSpread * 8
            })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(11)
            .height(9)
            .borderRadius(5.5)
            .backgroundColor('#C49273F8')
            .opacity(this.effortInkOpacity * 0.78)
            .scale({ x: this.effortInkSpread, y: this.effortInkSpread })
            .offset({
              x: 62 + this.effortInkSpread * 48,
              y: 7 + this.effortInkSpread * 6
            })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(7)
            .height(7)
            .borderRadius(3.5)
            .backgroundColor('#BF6C8CFF')
            .opacity(this.effortInkOpacity * 0.72)
            .scale({ x: this.effortInkSpread, y: this.effortInkSpread })
            .offset({
              x: -24 - this.effortInkSpread * 16,
              y: -10 - this.effortInkSpread * 10
            })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(8)
            .height(8)
            .borderRadius(4)
            .backgroundColor('#B39273F8')
            .opacity(this.effortInkOpacity * 0.72)
            .scale({ x: this.effortInkSpread, y: this.effortInkSpread })
            .offset({
              x: 28 + this.effortInkSpread * 22,
              y: 9 + this.effortInkSpread * 7
            })
            .hitTestBehavior(HitTestMode.None)
          Text(`${this.modelPickName} ›`)
            .fontSize(13)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .opacity(this.effortModelOpacity)
            .scale({ x: this.effortModelScale, y: this.effortModelScale })
            .translate({ x: 0, y: this.effortModelShift })
            .padding({ left: 8, right: 8, top: 2, bottom: 2 })
            .hitTestBehavior(HitTestMode.None)
          Text('使用额度消耗更快')
            .fontSize(13)
            .fontColor('#b06dff')
            .opacity(this.effortHintOpacity)
            .scale({ x: this.effortHintScale, y: this.effortHintScale })
            .hitTestBehavior(HitTestMode.None)
          // 墨色薄雾覆在文字上，旧字和新字交替时由墨晕自然遮接，不使用模糊
          Column()
            .width(84)
            .height(24)
            .borderRadius(12)
            .radialGradient({
              center: ['50%', '50%'],
              radius: 12,
              colors: [['#73B06DFF', 0], ['#00B06DFF', 1]]
            })
            .opacity(this.effortInkOpacity * 0.62)
            .scale({
              x: 0.2 + this.effortInkSpread * 1.3,
              y: 0.2 + this.effortInkSpread * 0.85
            })
            .hitTestBehavior(HitTestMode.None)
          Column()
            .width(48)
            .height(18)
            .borderRadius(9)
            .radialGradient({
              center: ['50%', '50%'],
              radius: 9,
              colors: [['#666C8CFF', 0], ['#006C8CFF', 1]]
            })
            .opacity(this.effortInkOpacity * 0.5)
            .scale({
              x: 0.18 + this.effortInkSpread * 1.2,
              y: 0.18 + this.effortInkSpread * 0.9
            })
            .offset({
              x: -26 - this.effortInkSpread * 28,
              y: -1 - this.effortInkSpread * 2
            })
            .hitTestBehavior(HitTestMode.None)
        }
        .width('100%')
        .height(20)
        .accessibilityText('更换模型')
        .onClick(() => {
          this.openModelPickList();
        })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Center)

      Column() {
        Stack({ alignContent: Alignment.Start }) {
          Row()
            .width('100%')
            .height(EFFORT_TRACK_HEIGHT)
            .borderRadius(EFFORT_TRACK_HEIGHT / 2)
            .backgroundColor(isNativeDark() ? '#2B2E38' : '#E9EBF0')
            .position({ x: 0, y: 14 })
            .hitTestBehavior(HitTestMode.None)
          Row()
            .width(this.effortFillWidth())
            .height(EFFORT_TRACK_HEIGHT)
            .borderRadius(EFFORT_TRACK_HEIGHT / 2)
            .linearGradient({
              angle: 90,
              colors: [[isNativeDark() ? '#1F73E8' : '#0169cc', 0], ['#4C8DFF', 1]]
            })
            .position({ x: 0, y: 14 })
            .hitTestBehavior(HitTestMode.None)
          Row()
            .width(this.effortFillWidth())
            .height(EFFORT_TRACK_HEIGHT)
            .borderRadius(EFFORT_TRACK_HEIGHT / 2)
            .linearGradient({
              angle: 90,
              colors: [['#2b4cc2', 0], ['#ac72ff', 0.55], ['#9273f8', 1]]
            })
            .opacity(this.isModelPickMaxEffort() ? 1 : 0)
            .animation({ duration: 340, curve: Curve.EaseOut })
            .position({ x: 0, y: 14 })
            .hitTestBehavior(HitTestMode.None)
          ForEach(this.modelPickEfforts, (effort: string, index: number) => {
            Row()
              .width(5)
              .height(5)
              .borderRadius(2.5)
              .backgroundColor(index <= Math.round(this.modelPickEffortPos)
                ? '#CCFFFFFF' : (isNativeDark() ? '#80FFFFFF' : '#66000000'))
              .opacity(this.isModelPickMaxEffort() ? 0 : 1)
              .animation({ duration: 240, curve: Curve.EaseOut })
              .position({ x: this.effortStopX(index), y: 25.5 })
              .hitTestBehavior(HitTestMode.None)
          }, (effort: string) => effort)
          Canvas(this.effortStarCtx)
            .width('100%')
            .height(EFFORT_TRACK_HEIGHT)
            .opacity(this.isModelPickMaxEffort() ? 1 : 0)
            .animation({ duration: 340, curve: Curve.EaseOut })
            .position({ x: 0, y: 14 })
            .hitTestBehavior(HitTestMode.None)
            .onReady(() => {
              this.effortStarCanvasReady = true;
              this.drawEffortStars();
            })
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.effortStarCanvasWidth = Number(newArea.width);
              this.effortStarCanvasHeight = Number(newArea.height);
              this.drawEffortStars();
            })
          Row()
            .width(EFFORT_THUMB_SIZE)
            .height(EFFORT_THUMB_SIZE)
            .borderRadius(EFFORT_THUMB_SIZE / 2)
            .backgroundColor('#FFFFFF')
            .border({ width: 0.5, color: isNativeDark() ? '#26FFFFFF' : '#14000000' })
            .shadow({ radius: 10, color: '#2E000000', offsetX: 0, offsetY: 2 })
            .scale({
              x: this.effortDragging ? 1.12 : 1,
              y: this.effortDragging ? 1.12 : 1
            })
            .animation({ duration: 140, curve: Curve.EaseOut })
            .position({ x: this.effortThumbX(), y: 10 })
            .hitTestBehavior(HitTestMode.None)
        }
        .width('100%')
        .height(56)
        .accessibilityText(`思考强度滑块，当前${effortDisplayName(this.modelPickEffort)}`)
        .onAreaChange((_oldArea: Area, newArea: Area) => {
          const nextWidth: number = Number(newArea.width);
          if (nextWidth > 0 && Math.abs(nextWidth - this.effortSliderWidth) > 0.5) {
            this.effortSliderWidth = nextWidth;
          }
        })
        .gesture(
          PanGesture({ fingers: 1, direction: PanDirection.Horizontal, distance: 1 })
            .onActionStart((_event: GestureEvent): void => {
              this.effortDragging = true;
              this.effortPanStartPos = this.modelPickEffortPos;
            })
            .onActionUpdate((event: GestureEvent): void => {
              this.onEffortSliderPanUpdate(event.offsetX);
            })
            .onActionEnd((_event: GestureEvent): void => {
              this.effortDragging = false;
              this.snapEffortSlider();
            })
            .onActionCancel((_event: GestureEvent): void => {
              this.effortDragging = false;
              this.snapEffortSlider();
            })
        )
        .onClick((event: ClickEvent): void => {
          this.onEffortTrackClick(event);
        })
      }
      .width('100%')
      .padding({ left: 16, right: 16 })
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 14, bottom: 12 })
    .borderRadius(24)
    .backgroundColor(Light.SURFACE)
    .systemMaterial(tintedMaterial('thin', true, isNativeDark() ? '#66000000' : '#E6FFFFFF', false))
    .border({ width: 0.5, color: Light.CARD_BORDER })
    .shadow({ radius: 24, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 10 })
    .onAppear(() => {
      this.syncEffortStarTimer();
    })
    .onDisAppear(() => {
      this.stopEffortStarTimer();
      this.effortStarCanvasReady = false;
    })
  }

  @Builder
  ModelSliderPage() {
    Scroll() {
      Column({ space: 10 }) {
        if (this.modelPickModel.length > 0) {
          this.EffortSliderCard()
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  ModelOptionRow(model: ModelOption, last: boolean) {
    Column() {
      Row({ space: 12 }) {
        Text(model.modelName.length > 0 ? model.modelName : model.modelId)
          .fontSize(16)
          .fontWeight(600)
          .fontColor(this.isModelRowSelected(model) ? Light.ACCENT : Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)

        if (this.isDefaultModelOption(model)) {
          Text('默认')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
            .padding({ left: 9, right: 9, top: 4, bottom: 4 })
            .borderRadius(11)
            .backgroundColor(isNativeDark() ? '#24365E' : '#E6EEFF')
        }
      }
      .width('100%')
      .height(58)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: this.isModelRowSelected(model)
          ? (isNativeDark()
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (isNativeDark()
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.pickModel(model); })

      if (!last) {
        Divider()
          .color(isNativeDark() ? '#14FFFFFF' : '#0B0F172A')
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  ModelListPage() {
    Scroll() {
      Column({ space: 16 }) {
        if (this.snap.models.length === 0) {
          WebEmptyCard(WebUiGlyph.MODEL, '暂无可用模型', '模型目录会在连接 Host 后自动读取。')
        } else {
          ForEach(this.modelProviderGroups(), (group: ModelProviderGroup) => {
            Column({ space: 8 }) {
              Text(group.label)
                .fontSize(12)
                .fontWeight(600)
                .fontColor(Light.TEXT_SECONDARY)
                .padding({ left: 4 })

              Column() {
                ForEach(group.models, (model: ModelOption, index: number) => {
                  this.ModelOptionRow(model, index === group.models.length - 1)
                }, (model: ModelOption) => `pick:${group.key}/${model.provider}/${model.modelId}`)
              }
              .width('100%')
              .borderRadius(RADIUS_CARD)
              .clip(true)
              .backgroundColor(Light.SURFACE_ELEVATED)
              .border({ width: 0.8, color: Light.BORDER })
              .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          }, (group: ModelProviderGroup) => `provider:${group.key}`)
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  ModelSheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.ModelSliderPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelPickShowList ? '-28%' : '0%' })
      .scale({
        x: this.modelPickShowList ? 0.96 : 1,
        y: this.modelPickShowList ? 0.96 : 1
      })
      .opacity(this.modelPickShowList ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelPickShowList ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.ModelListPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelPickShowList ? '0%' : '28%' })
      .scale({
        x: this.modelPickShowList ? 1 : 0.96,
        y: this.modelPickShowList ? 1 : 0.96
      })
      .opacity(this.modelPickShowList ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelPickShowList ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

  private permissionCanEdit(): boolean {
    if (this.permissionTarget === 'session') {
      return this.snap.selectedSessionId.length > 0 && this.permissionOptionsFor('session').length > 0;
    }
    if (this.permissionTarget === 'new') {
      return this.permissionOptionsFor('new').length > 0;
    }
    return this.snap.permissionDefaultPresent && this.snap.permissionDefaultWritable;
  }

  private isPermissionDraft(opt: PermissionOption): boolean {
    return opt.value === this.permissionDraftValue();
  }

  private isDefaultPermission(opt: PermissionOption): boolean {
    return opt.value === this.permissionCurrentFor('default');
  }

  @Builder
  PermissionOptionRow(opt: PermissionOption, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Text(permissionLabelOf(opt.value, [opt]))
          .fontSize(16)
          .fontWeight(600)
          .fontColor(this.isPermissionDraft(opt) ? Light.ACCENT : Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        if (this.isDefaultPermission(opt)) {
          Text('默认')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
            .padding({ left: 9, right: 9, top: 4, bottom: 4 })
            .borderRadius(11)
            .backgroundColor(Light.ACCENT_BADGE_BG)
        }
      }
      .width('100%')
      .height(58)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: this.isPermissionDraft(opt)
          ? (this.nativeDark
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (this.nativeDark
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .opacity(this.permissionCanEdit() ? 1 : 0.55)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.choosePermission(opt.value); })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  PermissionDefaultTabBar() {
    Column() {
      Button() {
        Row({ space: 8 }) {
          if (this.permissionBusy) {
            LoadingProgress()
              .width(18)
              .height(18)
              .color(Color.White)
          } else if (this.permissionDone) {
            SymbolGlyph($r('sys.symbol.checkmark'))
              .fontSize(15)
              .fontColor([Light.SUCCESS])
          }
          Text(this.permissionBusy ? '处理中' : (this.permissionDone ? '设置成功' : '设为默认'))
            .fontSize(15)
            .fontWeight(600)
            .fontColor(this.permissionDone ? Light.SUCCESS : Color.White)
        }
        .height('100%')
        .alignItems(VerticalAlign.Center)
        .justifyContent(FlexAlign.Center)
      }
        .height(50)
        .width('100%')
        .padding(0)
        .backgroundColor(this.permissionDone
          ? (this.nativeDark ? '#332F9E63' : '#CCEAF6EF')
          : Color.Transparent)
        .systemMaterial(this.permissionDone
          ? undefined
          : actionButtonMaterial(this.systemAccentTint()))
        .enabled(this.permissionCanEdit() && !this.permissionBusy)
        .opacity(this.permissionCanEdit() ? 1 : 0.55)
        .onClick(() => {
          this.onPermissionDefaultClick();
        })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  /** 与「选择模型」同款的底部「设为默认」沉浸光感按钮。 */
  @Builder
  PermissionDefaultButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.PermissionDefaultTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
    .transition(TransitionEffect.OPACITY.animation({ duration: 260, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ x: 64, y: 12 }).animation({
        duration: 320,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  PermissionDefaultPage() {
    Scroll() {
      Column({ space: 12 }) {
        if (this.permissionNote.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
            Text(this.permissionNote)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.ACCENT_SOFT_2)
          .alignItems(VerticalAlign.Top)
          .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
            .combine(TransitionEffect.translate({ y: 8 }).animation({
              duration: 280,
              curve: curves.springMotion(0.36, 0.86)
            })))
        }
        if (this.snap.permissionError.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
              .fontSize(15)
              .fontColor([Light.DANGER])
            Text(this.snap.permissionError)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.DANGER)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.DANGER_SOFT)
          .alignItems(VerticalAlign.Top)
        }
        if (this.permissionTarget === 'default' && !this.snap.connected
          && this.permissionOptionsFor('default').length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
            Text('Host 尚未连接，当前展示上次缓存的权限选项；连接完成后可修改新会话默认权限。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.ACCENT_SOFT_2)
          .alignItems(VerticalAlign.Top)
        }
        if (this.permissionTarget === 'default' && this.snap.connected
          && (!this.snap.permissionDefaultPresent || !this.snap.permissionDefaultWritable)) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
              .fontSize(15)
              .fontColor([Light.WARNING])
            Text(!this.snap.permissionDefaultPresent
              ? 'Host 没有报告 permission 设置命名空间，当前无法修改新会话默认权限。'
              : 'Host 当前不接受修改新会话默认权限。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.WARNING_SOFT)
          .alignItems(VerticalAlign.Top)
        }
        if (this.permissionTarget === 'session' && this.snap.selectedSessionId.length === 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
              .fontSize(15)
              .fontColor([Light.WARNING])
            Text('请先选择一个会话后再设置当前会话权限。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.WARNING_SOFT)
          .alignItems(VerticalAlign.Top)
        }

        if (this.permissionOptionsFor(this.permissionTarget).length === 0) {
          Column({ space: 12 }) {
            WebEmptyCard(WebUiGlyph.SHIELD, '暂无权限选项', '权限预设目录会在连接 Host 后自动读取。')
            Button('重新读取权限目录')
              .fontSize(13)
              .fontWeight(600)
              .height(44)
              .width('100%')
              .backgroundColor(Light.ACCENT_SOFT)
              .fontColor(Light.ACCENT)
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
              .onClick(() => {
                this.hub.refreshPermissionCatalog().catch((_err: Object) => {});
              })
          }
          .width('100%')
        } else {
          Column() {
            ForEach(this.permissionOptionsFor(this.permissionTarget), (opt: PermissionOption, index: number) => {
              this.PermissionOptionRow(opt, index === this.permissionOptionsFor(this.permissionTarget).length - 1)
            }, (opt: PermissionOption) => `permission:${opt.value}`)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .clip(true)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 16 })
          .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  PermissionConfirmTabBar() {
    Column() {
      Row({ space: 10 }) {
        Button() {
          Text(this.permissionConfirmCancelLabel())
            .fontSize(15)
            .fontWeight(600)
            .fontColor(this.nativeDark ? Light.TEXT : '#1F2937')
        }
          .height(50)
          .layoutWeight(1)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemNeutralTint()))
          .enabled(!this.permissionBusy)
          .opacity(this.permissionBusy ? 0.5 : 1)
          .onClick(() => {
            this.cancelPermissionConfirm();
          })

        Button() {
          Row({ space: 8 }) {
            if (this.permissionBusy) {
              LoadingProgress()
                .width(18)
                .height(18)
                .color(Color.White)
            }
            Text(this.permissionBusy ? '处理中' : this.permissionConfirmEnableLabel())
              .fontSize(15)
              .fontWeight(600)
              .fontColor(Color.White)
          }
          .height('100%')
          .alignItems(VerticalAlign.Center)
          .justifyContent(FlexAlign.Center)
        }
          .height(50)
          .layoutWeight(1)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemDangerTint()))
          .enabled(this.permissionAck && !this.permissionBusy)
          .opacity(this.permissionAck ? (this.permissionBusy ? 0.86 : 1) : 0.55)
          .onClick(() => {
            this.applyPermission(this.permissionPending).catch((_err: Object) => {});
          })
      }
      .width('100%')
      .height('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 6 })
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  /** 完全权限确认子页底部的两个材质按钮，同样交给 HdsTabs 底栏承载系统沉浸光感。 */
  @Builder
  PermissionConfirmButtonBar() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.PermissionConfirmTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
    .transition(TransitionEffect.OPACITY.animation({ duration: 260, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ x: 64, y: 12 }).animation({
        duration: 320,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  PermissionConfirmPage() {
    Scroll() {
      Column({ space: 14 }) {
        Column({ space: 16 }) {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
                .fontSize(22)
                .fontColor([Light.WARNING])
            }
            .width(46)
            .height(46)
            .borderRadius(23)
            .backgroundColor(this.nativeDark ? '#33F2A45E' : '#26D9772A')

            Text(this.permissionConfirmTitle())
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .lineHeight(24)
              .layoutWeight(1)
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          Text(this.permissionConfirmDescription())
            .fontSize(13)
            .lineHeight(21)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')

          Row({ space: 10 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.checkmark_circle'))
                .fontSize(19)
                .fontColor([Light.ACCENT])
                .scale({ x: this.permissionAck ? 1 : 0.55, y: this.permissionAck ? 1 : 0.55 })
                .opacity(this.permissionAck ? 1 : 0)
                .animation({ duration: 220, curve: curves.springMotion(0.34, 0.78) })
            }
            .width(21)
            .height(21)
            .borderRadius(10.5)
            .border({
              width: this.permissionAck ? 0 : 1.5,
              color: this.permissionAck ? Light.ACCENT : Light.TEXT_TERTIARY
            })
            Text(this.permissionConfirmAckLabel())
              .fontSize(13)
              .lineHeight(19)
              .fontWeight(500)
              .fontColor(Light.TEXT)
              .layoutWeight(1)
          }
          .width('100%')
          .padding({ left: 13, right: 13, top: 13, bottom: 13 })
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.FIELD_BG)
          .border({
            width: 0.8,
            color: this.permissionAck ? (this.nativeDark ? '#4D7AA7FF' : '#804F7FE0') : Light.BORDER
          })
          .alignItems(VerticalAlign.Center)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
          .onClick(() => {
            if (!this.permissionBusy) {
              this.permissionAck = !this.permissionAck;
            }
          })
          .animation({ duration: 240, curve: curves.springMotion(0.34, 0.82) })

          if (this.permissionNote.length > 0) {
            Row({ space: 7 }) {
              SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
                .fontSize(14)
                .fontColor([Light.DANGER])
              Text(this.permissionNote)
                .fontSize(12)
                .lineHeight(18)
                .fontColor(Light.DANGER)
                .layoutWeight(1)
            }
            .width('100%')
            .alignItems(VerticalAlign.Top)
            .transition(TransitionEffect.OPACITY.animation({ duration: 200, curve: Curve.EaseOut }))
          }
        }
        .width('100%')
        .padding({ left: 20, right: 20, top: 20, bottom: 20 })
        .borderRadius(26)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
        .alignItems(HorizontalAlign.Start)
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 12 })
        .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }
  /** 主页面与完全权限确认子页横向滑入滑出，交互与模型列表子页一致。 */
  @Builder
  PermissionSheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.PermissionDefaultPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.permissionConfirmOpen ? '-28%' : '0%' })
      .scale({
        x: this.permissionConfirmOpen ? 0.96 : 1,
        y: this.permissionConfirmOpen ? 0.96 : 1
      })
      .opacity(this.permissionConfirmOpen ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.permissionConfirmOpen
        ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.PermissionConfirmPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.permissionConfirmOpen ? '0%' : '28%' })
      .scale({
        x: this.permissionConfirmOpen ? 1 : 0.96,
        y: this.permissionConfirmOpen ? 1 : 0.96
      })
      .opacity(this.permissionConfirmOpen ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.permissionConfirmOpen
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }
  @Builder
  ComposerTile(index: number, kind: string, label: string, desc: string) {
    Column({ space: 5 }) {
      Stack({ alignContent: Alignment.Center }) {
        if (kind === 'file') {
          SymbolGlyph($r('sys.symbol.doc_text'))
            .fontSize(20)
            .fontColor([Light.ACCENT])
        } else if (kind === 'image') {
          SymbolGlyph($r('sys.symbol.picture'))
            .fontSize(20)
            .fontColor([Light.ACCENT])
        } else {
          SymbolGlyph($r('sys.symbol.camera'))
            .fontSize(20)
            .fontColor([Light.ACCENT])
        }
      }
      .width(44)
      .height(44)
      .borderRadius(15)
      .backgroundColor(Light.ACCENT_SOFT)
      .border({ width: 0.5, color: this.nativeDark ? '#334F7FE0' : '#1F2A5CE6' })

      Text(label)
        .fontSize(14)
        .fontWeight(600)
        .fontColor(Light.TEXT)
        .maxLines(1)
      Text(desc)
        .fontSize(12)
        .fontColor(Light.TEXT_TERTIARY)
        .maxLines(1)
    }
    .layoutWeight(1)
    .height(112)
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
    .borderRadius(20)
    .backgroundColor(Light.SURFACE_ALT)
    .systemMaterial(tintedMaterial('thin', true, Light.GLASS_FILL, false))
    .border({ width: 0.5, color: Light.TILE_BORDER })
    .shadow({ radius: 12, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 4 })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .opacity(this.composerRevealOpacity(index))
    .translate({ y: this.composerRevealOffset(index) })
    .animation({ duration: 360, curve: curves.springMotion(0.36, 0.86) })
    .onClick(() => {
      if (kind === 'commands') {
        this.startComposerReveal();
      } else {
        this.pickHomeStaged(kind).catch((_err: Object) => {});
      }
    })
  }

  @Builder
  ComposerActionRow(index: number, kind: string, label: string, desc: string) {
    Row({ space: 11 }) {
      Stack({ alignContent: Alignment.Center }) {
        if (kind === 'plan') {
          WebUiIcon({ glyph: WebUiGlyph.PLAN, iconSize: 18, color: this.homeInput.plan ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
        } else if (kind === 'goal') {
          WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 18, color: this.homeInput.goal.length > 0 ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
        } else {
          SymbolGlyph($r('sys.symbol.code'))
            .fontSize(18)
            .fontColor([Light.TEXT_SECONDARY])
        }
      }
      .width(40)
      .height(40)
      .borderRadius(RADIUS_PILL)
      .backgroundColor(kind === 'plan' && this.homeInput.plan
        || kind === 'goal' && this.homeInput.goal.length > 0 ? Light.ACCENT_SOFT : Light.TILE_BG)
      .animation({ duration: 240, curve: Curve.EaseOut })

      Column({ space: 2 }) {
        Text(label)
          .fontSize(14)
          .fontWeight(600)
          .fontColor(Light.TEXT)
        Text(desc)
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      if (kind === 'plan') {
        Text(this.homeInput.plan ? '已开启' : '关闭')
          .fontSize(12)
          .fontWeight(600)
          .fontColor(this.homeInput.plan ? Light.ACCENT : Light.TEXT_TERTIARY)
          .padding({ left: 10, right: 10, top: 5, bottom: 5 })
          .borderRadius(12)
          .backgroundColor(this.homeInput.plan ? Light.ACCENT_SOFT : Light.SURFACE_ALT)
          .animation({ duration: 220, curve: Curve.EaseOut })
      } else {
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
    }
    .width('100%')
    .height(58)
    .padding({ left: 10, right: 10 })
    .borderRadius(17)
    .backgroundColor(Light.SURFACE_ALT)
    .systemMaterial(tintedMaterial('thin', true, Light.GLASS_FILL, false))
    .border({ width: 0.5, color: Light.TILE_BORDER })
    .alignItems(VerticalAlign.Center)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .opacity(this.composerRevealOpacity(index))
    .translate({ y: this.composerRevealOffset(index) })
    .animation({ duration: 360, curve: curves.springMotion(0.36, 0.86) })
    .onClick(() => {
      if (kind === 'plan') {
        this.toggleHomePlanNext();
      } else if (kind === 'goal') {
        this.openHomeGoalEditor();
      } else {
        this.openCommandsSheet();
      }
    })
  }

  @Builder
  ComposerMenuSheetContent() {
    Column({ space: 12 }) {
      Text('添加内容')
        .fontSize(12)
        .fontWeight(600)
        .letterSpacing(0.5)
        .fontColor(Light.TEXT_SECONDARY)
        .width('100%')
      Row({ space: 10 }) {
        this.ComposerTile(0, 'file', '文件', '任意格式')
        this.ComposerTile(1, 'image', '图片', '从相册选择')
        this.ComposerTile(2, 'photo', '拍照', '相机拍摄')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text('会话指令')
        .fontSize(12)
        .fontWeight(600)
        .letterSpacing(0.5)
        .fontColor(Light.TEXT_SECONDARY)
        .width('100%')
        .margin({ top: 2 })
      Column({ space: 8 }) {
        this.ComposerActionRow(3, 'plan', '计划模式',
          this.homeInput.plan ? '新会话会先制定计划再执行' : '先规划步骤，再开始执行')
        this.ComposerActionRow(4, 'goal', '目标',
          this.homeInput.goal.length > 0 ? `已设定：${this.homeInput.goal}` : '设定新会话的长期目标')
        this.ComposerActionRow(5, 'commands', '斜杠命令', '选择 Host 提供的命令并填入输入框')
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, bottom: 20 })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  HomeGoalSheetContent() {
    Column({ space: 14 }) {
      Row({ space: 11 }) {
        Stack({ alignContent: Alignment.Center }) {
          WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 20, color: Light.ACCENT, strokeWidth: 1.15 })
        }
        .width(42)
        .height(42)
        .borderRadius(RADIUS_PILL)
        .backgroundColor(Light.ACCENT_SOFT)
        Column({ space: 2 }) {
          Text('长期目标')
            .fontSize(14)
            .fontWeight(600)
            .fontColor(Light.TEXT)
          Text(this.sheet === 'sessionGoal' ? $r('app.string.mobile_add_goal_current') : '目标会附加到新会话，Agent 会围绕它持续推进')
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(2)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      TextArea({ text: $$this.homeGoalDraft, placeholder: '例如：持续优化移动端性能与交互体验' })
        .enabled(!this.sessionGoalBusy)
        .fontSize(15)
        .lineHeight(22)
        .fontColor(Light.TEXT)
        .placeholderColor(Light.TEXT_TERTIARY)
        .backgroundColor(Light.SURFACE_ALT)
        .borderRadius(18)
        .border({ width: 0.5, color: Light.TILE_BORDER })
        .padding(14)
        .height(108)
        .width('100%')

      Button() {
        Row({ space: 8 }) {
          SymbolGlyph($r('sys.symbol.checkmark'))
            .fontSize(15)
            .fontColor([Light.ON_ACCENT])
          Text('设定目标')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Light.ON_ACCENT)
        }
        .height('100%')
        .alignItems(VerticalAlign.Center)
      }
      .height(50)
      .width('100%')
      .padding(0)
      .backgroundColor(Light.ACCENT)
      .systemMaterial(tintedMaterial('thick', true,
        this.nativeDark ? '#997AA7FF' : '#992A5CE6', true))
      .shadow({ radius: 18, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 6 })
      .enabled(!this.sessionGoalBusy && this.homeGoalDraft.trim().length > 0)
      .opacity(this.homeGoalDraft.trim().length > 0 ? 1 : 0.4)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
      .onClick(() => {
        if (this.sheet === 'sessionGoal') {
          this.submitSessionGoal().catch((_err: Object) => {});
        } else {
          this.submitHomeGoal();
        }
      })
    }
    .width('100%')
    .padding({ left: 16, right: 16, bottom: 20 })
    .alignItems(HorizontalAlign.Center)
    .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ x: 24 }).animation({
        duration: 300,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  CommandSheetContent() {
    Scroll() {
      Column({ space: 8 }) {
        if (this.snap.commands.length === 0) {
          EmptyCard($r('sys.symbol.code'), '暂无可用命令', '当前会话没有返回斜杠命令目录。')
        } else {
          ForEach(this.snap.commands, (cmd: CommandCandidate) => {
            Row({ space: 10 }) {
              Stack({ alignContent: Alignment.Center }) {
                SymbolGlyph($r('sys.symbol.code'))
                  .fontSize(16)
                  .fontColor([Light.ACCENT])
              }
              .width(36)
              .height(36)
              .borderRadius(12)
              .backgroundColor(Light.ACCENT_SOFT)
              Column({ space: 3 }) {
                Text(`${cmd.name}${cmd.args.length > 0 ? ' ' + cmd.args : ''}`)
                  .fontSize(14)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(Light.TEXT)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                if (cmd.detail.length > 0) {
                  Text(cmd.detail)
                    .fontSize(12)
                    .lineHeight(17)
                    .fontColor(Light.TEXT_SECONDARY)
                    .maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              SymbolGlyph($r('sys.symbol.chevron_right'))
                .fontSize(13)
                .fontColor([Light.TEXT_TERTIARY])
            }
            .width('100%')
            .padding(12)
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.SURFACE_ALT)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onClick(() => { this.chooseCommand(cmd); })
          }, (cmd: CommandCandidate) => `${cmd.name}|${cmd.args}`)
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 20 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  private hasPreview(): boolean { return this.snap.filePreview !== undefined; }
  private previewName(): string { const p: FilePreview | undefined = this.snap.filePreview; return p === undefined ? '' : p.name; }
  private previewPath(): string { const p: FilePreview | undefined = this.snap.filePreview; return p === undefined ? '' : p.path; }
  private previewNote(): string { const p: FilePreview | undefined = this.snap.filePreview; return p === undefined ? '' : p.note; }
  private previewText(): string { const p: FilePreview | undefined = this.snap.filePreview; return p === undefined ? '' : p.text; }
  private workspaceLabelOfSelected(): string {
    const selected: SessionListItem | undefined = this.selectedSession();
    return selected !== undefined ? sessionCwdLabel(selected.cwd) : '当前会话';
  }

  @Builder
  FilesSheetContent() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Column({ space: 2 }) {
          Text(this.workspaceLabelOfSelected())
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.snap.fileTruncated ? '文件较多，仅显示前一部分条目' : '点按目录展开，点按文本文件预览')
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        Button('刷新')
          .fontSize(12)
          .constraintSize({ minHeight: 44 })
          .padding({ left: 12, right: 12 })
          .backgroundColor(Light.SURFACE_ALT)
          .fontColor(Light.TEXT)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .onClick(() => {
            if (this.snap.selectedSessionId.length > 0) {
              this.hub.openWorkspace(this.snap.selectedSessionId).catch((_err: Object) => {});
            }
          })
      }
      .width('100%')
      .padding({ left: 16, right: 16 })
      .alignItems(VerticalAlign.Center)

      if (this.hasPreview()) {
        Column({ space: 6 }) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.doc_text'))
              .fontSize(16)
              .fontColor([Light.ACCENT])
            Text(this.previewName())
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(Light.TEXT)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            Text('关闭')
              .fontSize(12)
              .fontColor(Light.ACCENT)
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
              .onClick(() => { this.hub.closeFilePreview(); })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
          Text(this.previewPath())
            .fontSize(12)
            .fontColor(Light.TEXT_TERTIARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
          if (this.previewNote().length > 0) {
            Text(this.previewNote())
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')
          } else {
            Text(this.previewText())
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT)
              .maxLines(18)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 10, bottom: 10 })
        .backgroundColor(Light.ACCENT_SOFT_2)
        .alignItems(HorizontalAlign.Start)
      }

      if (this.snap.fileNodes.length === 0) {
        Column() {
          EmptyCard($r('sys.symbol.folder'), '暂无可显示的文件', '当前会话没有返回工作区文件列表。')
        }
        .width('100%')
        .padding({ left: 16, right: 16 })
      } else {
        Scroll() {
          Column({ space: 2 }) {
            ForEach(this.fileTreeRows(), (row: FileTreeRow) => {
              PressSurface({
                radius: 12,
                baseColor: '#00000000',
                weight: 0,
                onTap: () => {
                  this.tapFileNode(row.node);
                }
              }) {
              Row({ space: 7 }) {
                SymbolGlyph(row.node.kind === NodeKind.DIRECTORY ? $r('sys.symbol.folder') : $r('sys.symbol.doc_text'))
                  .fontSize(16)
                  .fontColor([row.node.kind === NodeKind.DIRECTORY ? Light.ACCENT : Light.TEXT_SECONDARY])
                Text(row.node.name)
                  .fontSize(14)
                  .fontColor(Light.TEXT)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .layoutWeight(1)
                if (row.node.deliverable) {
                  Text('交付物')
                    .fontSize(12)
                    .fontColor(Light.ACCENT)
                    .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                    .borderRadius(6)
                    .backgroundColor(Light.ACCENT_SOFT)
                }
                if (row.node.kind === NodeKind.DIRECTORY) {
                  SymbolGlyph($r('sys.symbol.chevron_right'))
                    .fontSize(12)
                    .fontColor([Light.TEXT_TERTIARY])
                    .rotate({ angle: row.node.loaded ? 90 : 0 })
                    .animation({ duration: 200, curve: Curve.FastOutSlowIn })
                }
              }
              .width('100%')
              .constraintSize({ minHeight: 44 })
              .padding({ left: 16 + row.depth * 16, right: 16 })
              .alignItems(VerticalAlign.Center)
              .borderRadius(12)
              }
            }, (row: FileTreeRow) => `${row.node.path}|${row.node.loaded ? '1' : '0'}`)
          }
          .width('100%')
          .padding({ top: 2, bottom: 16 })
        }
        .width('100%')
        .layoutWeight(1)
        .align(Alignment.TopStart)
        .scrollBar(BarState.Off)
      }
    }
    .width('100%')
    .layoutWeight(1)
  }

@Builder
  SettingsModelRow(model: ModelOption, last: boolean) {
    Column() {
      Row({ space: 12 }) {
        Text(model.modelName.length > 0 ? model.modelName : model.modelId)
          .fontSize(15)
          .fontWeight(600)
          .fontColor(this.isDefaultModelOption(model) ? Light.ACCENT : Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)

        if (this.isDefaultModelOption(model)) {
          Text('默认')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
            .padding({ left: 9, right: 9, top: 4, bottom: 4 })
            .borderRadius(11)
            .backgroundColor(isNativeDark() ? '#24365E' : '#E6EEFF')
        }
        if (model.efforts.length > 0) {
          Text(`${model.efforts.length} 档`)
            .fontSize(12)
            .fontColor(Light.TEXT_TERTIARY)
        }
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(12)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(56)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: this.isDefaultModelOption(model)
          ? (isNativeDark()
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (isNativeDark()
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .alignItems(VerticalAlign.Center)
      .accessibilityText(`${model.modelName.length > 0 ? model.modelName : model.modelId}，${model.providerName.length > 0 ? model.providerName : model.provider}`)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.openModelSheet('default'); })

      if (!last) {
        Divider()
          .strokeWidth(0.8)
          .color(isNativeDark() ? '#14FFFFFF' : '#0B0F172A')
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

@Builder
  ModelsHomeRow(title: string, subtitle: string, action: string, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(title)
            .fontSize(16)
            .fontWeight(600)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(subtitle)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        if (action === 'default') {
          this.openModelSheet('default');
        } else {
          this.openModelsPage(action);
        }
      })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  /** 模型设置首页：极简两行入口，添加模型走底部光感按钮与选择子页，目录、提供方与凭据收进子页。 */
  @Builder
  SettingsModelsContent() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.ModelsHomeRow('默认模型', this.defaultModelSummary(), 'default', false)
          this.ModelsHomeRow('可用模型',
            this.snap.models.length > 0 ? `${this.snap.models.length} 个模型可选` : '连接 Host 后读取模型目录',
            'models', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        if (this.settingsNote.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
            Text(this.settingsNote)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.ACCENT_SOFT_2)
          .alignItems(VerticalAlign.Top)
          .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut }))
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  /** 添加模型方式选择子页：第三方模型提供商或自定义模型 API。 */
  @Builder
  ModelsAddPickerPage() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.ModelsHomeRow('第三方模型提供商', '接入中转站或自部署服务', 'providers', false)
          this.ModelsHomeRow('自定义模型 API', '填写 API Key 管理模型凭据', 'credentials', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  /** 可用模型子页：按提供方分组的极简模型列表。 */
  @Builder
  ModelsListPage() {
    Scroll() {
      Column({ space: 12 }) {
        if (this.snap.models.length === 0) {
          WebEmptyCard(WebUiGlyph.MODEL, '暂无模型', '连接 Host 后自动读取模型目录与提供方。')
        } else {
          ForEach(this.modelProviderGroups(), (group: ModelProviderGroup, index: number) => {
            Column({ space: 8 }) {
              Text(group.label)
                .fontSize(12)
                .fontWeight(600)
                .fontColor(Light.TEXT_SECONDARY)
                .padding({ left: 4 })

              Column() {
                ForEach(group.models, (model: ModelOption, rowIndex: number) => {
                  this.SettingsModelRow(model, rowIndex === group.models.length - 1)
                }, (model: ModelOption) => `settings-model:${group.key}/${model.provider}/${model.modelId}`)
              }
              .width('100%')
              .borderRadius(RADIUS_CARD)
              .clip(true)
              .backgroundColor(Light.SURFACE_ELEVATED)
              .border({ width: 0.8, color: Light.BORDER })
              .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
            .opacity(this.sheetReveal ? 1 : 0)
            .translate({ y: this.sheetReveal ? 0 : 16 })
            .animation({ duration: 420, delay: 60 + index * 45, curve: curves.springMotion(0.36, 0.86) })
          }, (group: ModelProviderGroup) => `settings-provider-group:${group.key}`)
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 模型提供方子页：添加入口、自定义提供方明细与已注册列表。 */
  @Builder
  ModelsProvidersPage() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.plus'))
                .fontSize(16)
                .fontColor([Light.ACCENT])
            }
            .width(32)
            .height(32)
            .borderRadius(10)
            .backgroundColor(Light.ACCENT_SOFT)

            Column({ space: 2 }) {
              Text('添加模型提供方')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Light.TEXT)
              Text('声明 pi-ai 目录之外的中转站或自部署服务')
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)

            SymbolGlyph($r('sys.symbol.chevron_right'))
              .fontSize(13)
              .fontColor([Light.TEXT_TERTIARY])
          }
          .width('100%')
          .height(64)
          .padding({ left: 16, right: 16 })
          .alignItems(VerticalAlign.Center)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
          .onClick(() => { this.openAddModelSheet(); })
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        if (this.snap.piAiProviders.length === 0) {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.link'))
                .fontSize(18)
                .fontColor([Light.TEXT_TERTIARY])
            }
            .width(40)
            .height(40)
            .borderRadius(13)
            .backgroundColor(this.nativeDark ? '#222533' : '#F1F3F7')

            Text('未配置自定义模型提供方。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(14)
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .alignItems(VerticalAlign.Center)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 16 })
          .animation({ duration: 420, delay: 100, curve: curves.springMotion(0.36, 0.86) })
        } else {
          Column() {
            ForEach(this.snap.piAiProviders, (provider: PiAiProviderView, index: number) => {
              Column() {
                Row({ space: 12 }) {
                  Stack({ alignContent: Alignment.Center }) {
                    SymbolGlyph($r('sys.symbol.link'))
                      .fontSize(18)
                      .fontColor([Light.ACCENT])
                  }
                  .width(40)
                  .height(40)
                  .borderRadius(13)
                  .backgroundColor(Light.ACCENT_SOFT)

                  Column({ space: 2 }) {
                    Text(provider.displayName.length > 0 ? provider.displayName : provider.route)
                      .fontSize(15)
                      .fontWeight(600)
                      .fontColor(Light.TEXT)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    Text(`${provider.api} · ${provider.baseURL.length > 0 ? provider.baseURL : '未配置端点'}`)
                      .fontSize(12)
                      .fontColor(Light.TEXT_SECONDARY)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    Text(`${provider.models.length} 个模型 · 凭据 ${provider.apiKeyEnv.length > 0 ? provider.apiKeyEnv : '—'}`)
                      .fontSize(12)
                      .fontColor(Light.TEXT_TERTIARY)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                }
                .width('100%')
                .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                .alignItems(VerticalAlign.Center)

                if (index < this.snap.piAiProviders.length - 1) {
                  Divider()
                    .strokeWidth(0.8)
                    .color(Light.DIVIDER)
                    .margin({ left: 66, right: 14 })
                }
              }
              .width('100%')
            }, (provider: PiAiProviderView) => provider.route)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .clip(true)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 16 })
          .animation({ duration: 420, delay: 100, curve: curves.springMotion(0.36, 0.86) })
        }

        if (this.snap.providerCatalog.length > 0) {
          Text(`已注册：${this.snap.providerCatalog.join(' · ')}`)
            .fontSize(12)
            .lineHeight(16)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
            .padding({ left: 4, right: 4 })
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .opacity(this.sheetReveal ? 1 : 0)
            .translate({ y: this.sheetReveal ? 0 : 12 })
            .animation({ duration: 420, delay: 140, curve: curves.springMotion(0.36, 0.86) })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  SettingsCredentialsContent() {
    Scroll() {
      Column({ space: 10 }) {
        if (this.credentialNote.length > 0) {
          Text(this.credentialNote)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
            .padding(10)
            .borderRadius(12)
            .backgroundColor(Light.ACCENT_SOFT_2)
        }
        if (this.snap.credentials.length === 0) {
          EmptyCard($r('sys.symbol.key'), '暂无凭据引用', 'Host 返回的凭据引用会显示在这里。')
        } else {
          ForEach(this.snap.credentials, (cred: CredentialItem) => {
            Column({ space: 8 }) {
              Row({ space: 12 }) {
                Stack({ alignContent: Alignment.Center }) {
                  SymbolGlyph($r('sys.symbol.key'))
                    .fontSize(16)
                    .fontColor([cred.configured ? Light.SUCCESS : Light.TEXT_TERTIARY])
                }
                .width(34)
                .height(34)
                .borderRadius(11)
                .backgroundColor(cred.configured ? Light.SUCCESS_SOFT : Light.SURFACE_ALT)
                Column({ space: 2 }) {
                  Text(cred.ref)
                    .fontSize(14)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(Light.TEXT)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(`${cred.configured ? '已配置' : '未配置'}${cred.source.length > 0 ? ' · ' + cred.source : ''}${cred.writable ? '' : ' · 只读'}`)
                    .fontSize(12)
                    .fontColor(Light.TEXT_SECONDARY)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                if (cred.writable && this.credentialEditing !== cred.ref) {
                  Text(cred.configured ? '修改' : '设置')
                    .fontSize(13)
                    .fontColor(Light.ACCENT)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => {
                      this.credentialEditing = cred.ref;
                      this.credentialDraft = '';
                      this.credentialNote = '';
                    })
                }
                if (cred.writable && cred.configured && this.credentialEditing !== cred.ref) {
                  Text('清除')
                    .fontSize(13)
                    .fontColor(Light.DANGER)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => { this.clearCredential(cred.ref).catch((_err: Object) => {}); })
                }
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              if (this.credentialEditing === cred.ref) {
                Row({ space: 8 }) {
                  TextInput({ text: this.credentialDraft, placeholder: '输入新值' })
                    .type(InputType.Password)
                    .fontSize(13)
                    .backgroundColor(Light.SURFACE_ALT)
                    .borderRadius(RADIUS_PILL)
                    .constraintSize({ minHeight: 44 })
                    .layoutWeight(1)
                    .onChange((value: string) => { this.credentialDraft = value; })
                  Button('保存')
                    .fontSize(12)
                    .constraintSize({ minHeight: 44 })
                    .backgroundColor(Light.ACCENT)
                    .fontColor(Light.ON_ACCENT)
                    .enabled(!this.credentialBusy && this.credentialDraft.length > 0)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => { this.saveCredential().catch((_err: Object) => {}); })
                  Button('取消')
                    .fontSize(12)
                    .constraintSize({ minHeight: 44 })
                    .backgroundColor(Light.SURFACE_ALT)
                    .fontColor(Light.TEXT_SECONDARY)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => { this.credentialEditing = ''; this.credentialDraft = ''; })
                }
                .width('100%')
              }
            }
            .width('100%')
            .padding(12)
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.SURFACE)
            .border({ width: 0.5, color: Light.BORDER })
          }, (cred: CredentialItem) => cred.ref)
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 20 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 仅展示官方实验性插件与用户自行安装的插件 */
  private refreshVisiblePlugins(): void {
    const experimental: string[] = experimentalPluginModules();
    const plugins: PluginItem[] = [];
    for (let i = 0; i < this.snap.plugins.length; i++) {
      const item: PluginItem = this.snap.plugins[i];
      const isExperimental: boolean = experimental.indexOf(item.moduleName) >= 0;
      const isCustom: boolean = item.moduleName.indexOf('@deepseek-ai/dshm-') === 0 || !item.firstParty;
      if (isExperimental || isCustom) {
        plugins.push(item);
      }
    }
    this.derivedVisiblePlugins = plugins;
  }

  private visiblePlugins(): PluginItem[] {
    return this.derivedVisiblePlugins;
  }

  @Builder
  SettingsPluginsContent() {
    Scroll() {
      Column({ space: 8 }) {
        Text(pluginSummary(this.visiblePlugins()))
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .width('100%')
        if (this.visiblePlugins().length === 0) {
          WebEmptyCard(WebUiGlyph.PLUGIN, '暂无插件',
            '这里只显示官方实验性插件和用户自行安装的插件。')
        } else {
          Column() {
            ForEach(this.visiblePlugins(), (plugin: PluginItem, index: number) => {
              Row({ space: 12 }) {
                Stack({ alignContent: Alignment.Center }) {
                  Image($r('app.media.webui_plugin_row'))
                    .width(24)
                    .height(24)
                    .opacity(plugin.enabled ? 1 : 0.45)
                }
                .width(34)
                .height(34)
                .borderRadius(11)
                .backgroundColor(Light.ACCENT_SOFT)

                Column({ space: 2 }) {
                  Text(plugin.moduleName)
                    .fontSize(13)
                    .fontColor(Light.TEXT)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(`${plugin.enabled ? '已启用' : '未启用'}${plugin.phase.length > 0 ? ' · ' + plugin.phase : ''}${experimentalPluginModules().indexOf(plugin.moduleName) >= 0 ? ' · 官方实验性' : ' · 用户安装'}`)
                    .fontSize(12)
                    .fontColor(Light.TEXT_SECONDARY)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
              }
              .width('100%')
              .padding({ left: 12, right: 12, top: 10, bottom: 10 })
              .alignItems(VerticalAlign.Center)

              if (index < this.visiblePlugins().length - 1) {
                Divider()
                  .strokeWidth(0.5)
                  .color(Light.DIVIDER)
                  .margin({ left: 58, right: 12 })
              }
            }, (plugin: PluginItem) => plugin.entryId)
          }
          .width('100%')
          .borderRadius(18)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
        }
        Text('仅显示官方实验性插件与用户自行安装的插件；基础运行模块不在此列出。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 20 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  SettingsSkillsContent() {
    Scroll() {
      Column({ space: 10 }) {
        if (this.snap.skillNote.length > 0) {
          Text(this.snap.skillNote)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
        }
        if (this.snap.skills.length === 0) {
          EmptyCard($r('sys.symbol.lightbulb'), '暂无技能', '当前 Host 没有返回技能清单。')
        } else {
          Column() {
            ForEach(this.snap.skills, (skill: SkillRow, index: number) => {
              Row({ space: 12 }) {
                Stack({ alignContent: Alignment.Center }) {
                  SymbolGlyph($r('sys.symbol.lightbulb'))
                    .fontSize(17)
                    .fontColor([Light.ACCENT])
                }
                .width(34)
                .height(34)
                .borderRadius(11)
                .backgroundColor(Light.ACCENT_SOFT)

                Column({ space: 3 }) {
                  Text(skill.name)
                    .fontSize(14)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(Light.TEXT)
                  if (skill.description.length > 0) {
                    Text(skill.description)
                      .fontSize(12)
                      .lineHeight(16)
                      .fontColor(Light.TEXT_SECONDARY)
                      .maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
              }
              .width('100%')
              .padding(12)
              .alignItems(VerticalAlign.Top)

              if (index < this.snap.skills.length - 1) {
                Divider()
                  .strokeWidth(0.5)
                  .color(Light.DIVIDER)
                  .margin({ left: 58, right: 12 })
              }
            }, (skill: SkillRow) => `${skill.provider}/${skill.name}`)
          }
          .width('100%')
          .borderRadius(18)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 20 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  SettingsPresetsContent() {
    Scroll() {
      Column({ space: 10 }) {
        if (this.settingsNote.length > 0) {
          Text(this.settingsNote)
            .fontSize(12)
            .lineHeight(18)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
            .padding(10)
            .borderRadius(12)
            .backgroundColor(Light.ACCENT_SOFT_2)
        }
        if (this.snap.presetNote.length > 0) {
          Text(this.snap.presetNote)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
        }
        if (this.snap.presets.length === 0) {
          EmptyCard($r('sys.symbol.person_2'), '暂无预设', '当前 Host 没有返回 Agent 预设。')
        } else {
          ForEach(this.snap.presets, (preset: AgentPresetRow) => {
            Column({ space: 8 }) {
              Row({ space: 12 }) {
                Stack({ alignContent: Alignment.Center }) {
                  SymbolGlyph($r('sys.symbol.person_2'))
                    .fontSize(17)
                    .fontColor([Light.ACCENT])
                }
                .width(34)
                .height(34)
                .borderRadius(11)
                .backgroundColor(Light.ACCENT_SOFT)
                Column({ space: 2 }) {
                  Row({ space: 6 }) {
                    Text(preset.name.length > 0 ? preset.name : preset.id)
                      .fontSize(14)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(Light.TEXT)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                    if (preset.isDefault) {
                      Text('默认')
                        .fontSize(12)
                        .fontColor(Light.ACCENT)
                        .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                        .borderRadius(7)
                        .backgroundColor(Light.ACCENT_SOFT)
                    }
                    if (presetIsBundled(preset)) {
                      Text('随附')
                        .fontSize(12)
                        .fontColor(Light.TEXT_TERTIARY)
                        .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                        .borderRadius(7)
                        .backgroundColor(Light.SURFACE)
                    }
                  }
                  .width('100%')
                  .alignItems(VerticalAlign.Center)
                  if (preset.description.length > 0) {
                    Text(preset.description)
                      .fontSize(12)
                      .fontColor(Light.TEXT_SECONDARY)
                      .maxLines(2)
                  }
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                Row({ space: 10 }) {
                  Text('查看')
                    .fontSize(12)
                    .fontColor(Light.ACCENT)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => { this.viewPreset(preset).catch((_err: Object) => {}); })
                  Text('复制')
                    .fontSize(12)
                    .fontColor(Light.ACCENT)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => { this.startCopyPreset(preset); })
                  if (!presetIsBundled(preset)) {
                    Text('删除')
                      .fontSize(12)
                      .fontColor(Light.DANGER)
                      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                      .onClick(() => { this.deletePreset(preset.id).catch((_err: Object) => {}); })
                  }
                }
                .alignItems(VerticalAlign.Center)
              }
              .width('100%')
              .alignItems(VerticalAlign.Top)

              if (this.presetFromId === preset.id) {
                Column({ space: 8 }) {
                  TextInput({ text: this.presetCopyId, placeholder: '新预设 ID（kebab-case）' })
                    .fontSize(13)
                    .fontColor(Light.TEXT)
                    .backgroundColor(Light.SURFACE)
                    .borderRadius(12)
                    .height(38)
                    .width('100%')
                    .onChange((value: string) => { this.presetCopyId = value; })
                  TextInput({ text: this.presetCopyName, placeholder: '显示名称' })
                    .fontSize(13)
                    .fontColor(Light.TEXT)
                    .backgroundColor(Light.SURFACE)
                    .borderRadius(12)
                    .constraintSize({ minHeight: 44 })
                    .width('100%')
                    .onChange((value: string) => { this.presetCopyName = value; })
                  Row({ space: 8 }) {
                    Button('取消')
                      .fontSize(12)
                      .height(36)
                      .layoutWeight(1)
                      .backgroundColor(Light.SURFACE)
                      .fontColor(Light.TEXT_SECONDARY)
                      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                      .onClick(() => { this.presetFromId = ''; })
                    Button('确认复制')
                      .fontSize(12)
                      .height(36)
                      .layoutWeight(1)
                      .backgroundColor(Light.ACCENT)
                      .fontColor(Light.ON_ACCENT)
                      .enabled(this.presetCopyId.trim().length > 0 && this.presetCopyName.trim().length > 0)
                      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                      .onClick(() => { this.confirmCopyPreset().catch((_err: Object) => {}); })
                  }
                  .width('100%')
                }
                .width('100%')
                .padding(10)
                .borderRadius(12)
                .backgroundColor(Light.ACCENT_SOFT_2)
              }

              if (this.presetViewId === preset.id) {
                Column({ space: 6 }) {
                  Row() {
                    Text('预设内容')
                      .fontSize(12)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(Light.TEXT)
                      .layoutWeight(1)
                    Text('关闭')
                      .fontSize(12)
                      .fontColor(Light.ACCENT)
                      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                      .onClick(() => {
                        this.presetViewId = '';
                        this.presetViewText = '';
                      })
                  }
                  .width('100%')
                  Text(this.presetViewText)
                    .fontSize(12)
                    .lineHeight(16)
                    .fontColor(Light.TEXT_SECONDARY)
                    .width('100%')
                    .maxLines(16)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .width('100%')
                .padding(10)
                .borderRadius(12)
                .backgroundColor(Light.ACCENT_SOFT_2)
                .alignItems(HorizontalAlign.Start)
              }
            }
            .width('100%')
            .padding(12)
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.SURFACE)
            .border({ width: 0.5, color: Light.BORDER })
            .alignItems(HorizontalAlign.Start)
          }, (preset: AgentPresetRow) => preset.id)
        }
        Text('可复制任意预设创建自定义版本；随附预设不可删除。')
          .fontSize(12)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 通用设置分组列表行：只做入口，具体修改进入对应设置项子页。 */
  @Builder
  GeneralSettingRow(item: SettingItem) {
    Row({ space: 8 }) {
      Column({ space: 2 }) {
        Text(generalItemLabel(item))
          .fontSize(15)
          .fontWeight(500)
          .fontColor(Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Text(generalItemSummary(item))
        .fontSize(12)
        .fontColor(Light.TEXT_SECONDARY)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .constraintSize({ maxWidth: 140 })
      SymbolGlyph($r('sys.symbol.chevron_right'))
        .fontSize(13)
        .fontColor([Light.TEXT_TERTIARY])
    }
    .width('100%')
    .constraintSize({ minHeight: 60 })
    .padding({ left: 16, right: 14, top: 10, bottom: 10 })
    .alignItems(VerticalAlign.Center)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => { this.openGeneralItemSheet(item); })
  }

  /** 设置分组卡片行：首尾行拼接圆角，行间共享边界形成整卡。 */
  @Builder
  SettingCardRow(row: SettingRow) {
    Column() {
      this.GeneralSettingRow(row.item)
    }
    .width('100%')
    .backgroundColor(Light.SURFACE_ELEVATED)
    .border({ width: 0.8, color: Light.BORDER })
    .borderRadius({
      topLeft: row.first ? RADIUS_CARD : 0,
      topRight: row.first ? RADIUS_CARD : 0,
      bottomLeft: row.last ? RADIUS_CARD : 0,
      bottomRight: row.last ? RADIUS_CARD : 0
    })
    .clip(true)
  }

  @Builder
  GeneralNoteBanner() {
    if (this.settingsNote.length > 0) {
      Text(this.settingsNote)
        .fontSize(12)
        .lineHeight(18)
        .fontColor(Light.TEXT_SECONDARY)
        .width('100%')
        .padding(10)
        .borderRadius(12)
        .backgroundColor(Light.ACCENT_SOFT_2)
    }
  }

  /** 单个通用设置分组浮窗首页：列出该分组下的设置项，点击进入设置项子页。 */
  @Builder
  SettingsGeneralGroupPage() {
    List() {
      if (this.settingsNote.length > 0) {
        ListItem() {
          Column() {
            this.GeneralNoteBanner()
          }
          .width('100%')
          .padding({ bottom: 12 })
        }
      }
      if (this.generalActiveItems().length === 0) {
        ListItem() {
          WebEmptyCard(WebUiGlyph.SETTINGS, '该分组暂无可调项', '连接 Host 后会自动读取这一分组的设置。')
        }
      } else {
        LazyForEach(this.settingRowSource, (row: SettingRow) => {
          ListItem() {
            this.SettingCardRow(row)
          }
        }, (row: SettingRow) => row.key)
      }
    }
    .width('100%')
    .layoutWeight(1)
    .padding({ left: 16, right: 16 })
    .contentStartOffset(2)
    .contentEndOffset(24)
    .scrollBar(BarState.Off)
    .cachedCount(4)
  }

  /** 单个设置项子页：展示说明与控件，保存/恢复默认由底部沉浸光感按钮触发。 */
  @Builder
  GeneralItemPageBody(item: SettingItem) {
    Scroll() {
      Column({ space: 12 }) {
        this.GeneralNoteBanner()
        Column({ space: 12 }) {
          if (generalItemHint(item).length > 0) {
            Text(generalItemHint(item))
              .fontSize(13)
              .lineHeight(19)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')
          }
          if (item.kind !== SettingKind.TEXT && item.kind !== SettingKind.CHOICE) {
            Row() {
              Blank()
              Text(`当前值 ${generalItemSummary(item)}`)
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .constraintSize({ maxWidth: 170 })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)
          }

          if (item.kind === SettingKind.TEXT) {
            TextInput({
              text: this.generalItemDraft,
              placeholder: item.textValue.length > 0 ? item.textValue : '请输入'
            })
              .fontSize(17)
              .fontColor(Light.TEXT)
              .backgroundColor(Light.SURFACE_ALT)
              .borderRadius(RADIUS_TILE)
              .height(56)
              .width('100%')
              .enabled(item.hostWritable && !item.readOnly)
              .onChange((value: string) => { this.generalItemDraft = value; })
          } else if (item.kind === SettingKind.TOGGLE) {
            Row() {
              Text(generalItemLabel(item))
                .fontSize(15)
                .fontWeight(500)
                .fontColor(Light.TEXT)
                .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.generalItemSwitch })
                .enabled(item.hostWritable && !item.readOnly)
                .onChange((isOn: boolean) => { this.generalItemSwitch = isOn; })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .constraintSize({ minHeight: 56 })
            .alignItems(VerticalAlign.Center)
          } else if (item.kind === SettingKind.CHOICE && item.choices.length > 0) {
            Column() {
              ForEach(item.choices, (choice: SettingChoice, index: number) => {
                Row({ space: 12 }) {
                  Column({ space: 2 }) {
                    Text(generalChoiceText(item.key, choice.value, choice.label))
                      .fontSize(15)
                      .fontWeight(500)
                      .fontColor(Light.TEXT)
                      .maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                  Radio({ value: choice.value, group: 'general-item-choice' })
                    .checked(this.generalItemDraft === choice.value)
                    .radioStyle({
                      checkedBackgroundColor: this.systemAccentSolid(),
                      uncheckedBorderColor: Light.CONTROL_BORDER,
                      indicatorColor: '#FFFFFF'
                    })
                    .width(24)
                    .height(24)
                    .hitTestBehavior(HitTestMode.None)
                }
                .width('100%')
                .constraintSize({ minHeight: 56 })
                .padding({ top: 8, bottom: 8 })
                .alignItems(VerticalAlign.Center)
                .opacity(item.hostWritable && !item.readOnly ? 1 : 0.6)
                .onClick(() => {
                  if (item.hostWritable && !item.readOnly) {
                    this.generalItemDraft = choice.value;
                  }
                })
                if (index < item.choices.length - 1) {
                  Divider().strokeWidth(0.8).color(Light.DIVIDER)
                }
              }, (choice: SettingChoice) => choice.value)
            }
            .width('100%')
          } else if (item.kind === SettingKind.CHOICE && item.options.length > 0) {
            Column() {
              ForEach(item.options, (opt: string, index: number) => {
                Row({ space: 12 }) {
                  Text(opt)
                    .fontSize(15)
                    .fontWeight(500)
                    .fontColor(Light.TEXT)
                    .layoutWeight(1)
                  Radio({ value: opt, group: 'general-item-choice' })
                    .checked(this.generalItemDraft === opt)
                    .radioStyle({
                      checkedBackgroundColor: this.systemAccentSolid(),
                      uncheckedBorderColor: Light.CONTROL_BORDER,
                      indicatorColor: '#FFFFFF'
                    })
                    .width(24)
                    .height(24)
                    .hitTestBehavior(HitTestMode.None)
                }
                .width('100%')
                .constraintSize({ minHeight: 56 })
                .padding({ top: 8, bottom: 8 })
                .alignItems(VerticalAlign.Center)
                .opacity(item.hostWritable && !item.readOnly ? 1 : 0.6)
                .onClick(() => {
                  if (item.hostWritable && !item.readOnly) {
                    this.generalItemDraft = opt;
                  }
                })
                if (index < item.options.length - 1) {
                  Divider().strokeWidth(0.8).color(Light.DIVIDER)
                }
              }, (opt: string) => opt)
            }
            .width('100%')
          } else {
            Text(generalItemSummary(item))
              .fontSize(15)
              .fontColor(Light.TEXT)
              .width('100%')
          }

          if ((!item.hostWritable || item.readOnly) && item.kind !== SettingKind.INFO) {
            Text(item.hostWritable ? '此设置形态暂不支持在手机端编辑。' : 'Host 不允许修改这一项。')
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
              .width('100%')
          }
        }
        .width('100%')
        .padding(16)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  SettingsGeneralItemPage() {
    if (this.generalActiveItemList().length === 0) {
      Scroll() {
        Column() {
          WebEmptyCard(WebUiGlyph.SETTINGS, '设置项已不存在', '返回上一页重新选择设置项。')
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 2, bottom: 24 })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
      .scrollBar(BarState.Off)
    } else {
      ForEach(this.generalActiveItemList(), (item: SettingItem) => {
        this.GeneralItemPageBody(item)
      }, (item: SettingItem) => item.key)
    }
  }

  /** 通用设置：分组列表 <-> 单个设置项子页滑动容器。 */
  @Builder
  GeneralStack() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.SettingsGeneralGroupPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.generalItemHomeActive() ? '0%' : '-28%' })
      .scale({
        x: this.generalItemHomeActive() ? 1 : 0.96,
        y: this.generalItemHomeActive() ? 1 : 0.96
      })
      .opacity(this.generalItemHomeActive() ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.generalItemHomeActive()
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.SettingsGeneralItemPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.generalItemSubActive() ? '0%' : '28%' })
      .scale({
        x: this.generalItemSubActive() ? 1 : 0.96,
        y: this.generalItemSubActive() ? 1 : 0.96
      })
      .opacity(this.generalItemSubActive() ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.generalItemSubActive()
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

  /** 单个设置项底部操作：恢复默认（中性材质）与保存（强调材质），由 HdsTabs 承载系统沉浸光感。 */
  @Builder
  GeneralItemActionTabBar() {
    Column() {
      Row({ space: 10 }) {
        if (this.generalActiveItemUserSet()) {
          Button() {
            Text('恢复默认')
              .fontSize(15)
              .fontWeight(600)
              .fontColor(this.nativeDark ? Light.TEXT : '#1F2937')
          }
          .height(50)
          .layoutWeight(1)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemNeutralTint()))
          .enabled(!this.settingBusy)
          .onClick(() => {
            this.restoreGeneralItemDefault().catch((_err: Object) => {});
          })
        }
        Button() {
          Text(this.settingBusy ? '保存中…' : '保存')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
        .height(50)
        .layoutWeight(1)
        .padding(0)
        .backgroundColor(Color.Transparent)
        .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
        .enabled(!this.settingBusy)
        .onClick(() => {
          this.saveGeneralItem().catch((_err: Object) => {});
        })
      }
      .width('100%')
      .height('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 6 })
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  GeneralItemActionButton() {
    if (this.generalItemWritable()) {
      HdsTabs() {
        TabContent() {
        }
        .tabBar(this.GeneralItemActionTabBar())
      }
      .width('100%')
      .height(72)
      .vertical(false)
      .barPosition(BarPosition.End)
      .barHeight(72)
      .barBackgroundColor(Color.Transparent)
      .barBackgroundBlurStyle(BlurStyle.NONE)
      .transition(this.bottomActionEnterTransition())
    }
  }

  /** 通用设置分组浮窗底部操作：刷新 Host 通用设置，由 HdsTabs 承载系统沉浸光感。 */
  @Builder
  GeneralRefreshTabBar() {
    Column() {
      Button() {
        Text(this.generalRefreshing ? '刷新中…' : '刷新设置')
          .fontSize(15)
          .fontWeight(600)
          .fontColor(Color.White)
      }
      .height(50)
      .width('100%')
      .padding(0)
      .backgroundColor(Color.Transparent)
      .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
      .onClick(() => {
        this.refreshGeneralSettings().catch((_err: Object) => {});
      })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  GeneralRefreshButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.GeneralRefreshTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
    .transition(this.bottomActionEnterTransition())
  }

  @Builder
  SettingsGeneralContent() {
    this.GeneralStack()
  }

@Builder
  SettingsPermissionsContent() {
    Scroll() {
      Column({ space: 14 }) {
        if (this.permissionNote.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
            Text(this.permissionNote)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.ACCENT_SOFT_2)
          .alignItems(VerticalAlign.Top)
        }
        if (this.snap.permissionError.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
              .fontSize(15)
              .fontColor([Light.DANGER])
            Text(this.snap.permissionError)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.DANGER)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.DANGER_SOFT)
          .alignItems(VerticalAlign.Top)
        }

        Column({ space: 10 }) {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.checkmark_circle'))
                .fontSize(19)
                .fontColor([Light.ACCENT])
            }
            .width(42)
            .height(42)
            .borderRadius(RADIUS_PILL)
            .backgroundColor(this.nativeDark ? '#20304A' : '#E6EEFF')

            Column({ space: 3 }) {
              Text('新会话默认权限')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Light.TEXT)
              Text(this.homePermissionLabel())
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)

            Row({ space: 3 }) {
              Text('修改')
                .fontSize(12)
                .fontWeight(600)
                .fontColor(Light.ACCENT)
              SymbolGlyph($r('sys.symbol.chevron_right'))
                .fontSize(12)
                .fontColor([Light.ACCENT])
            }
            .height(34)
            .padding({ left: 11, right: 8 })
            .borderRadius(17)
            .backgroundColor(Light.ACCENT_SOFT)
            .alignItems(VerticalAlign.Center)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onClick(() => { this.openPermissionSheet('default'); })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          Text('对应 Host 设置 permission.defaultPreset，影响之后创建的新会话。')
            .fontSize(12)
            .lineHeight(16)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
        }
        .width('100%')
        .padding(14)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .alignItems(HorizontalAlign.Start)
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 14 })
        .animation({ duration: 420, curve: curves.springMotion(0.36, 0.86) })

        Column({ space: 10 }) {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              WebUiIcon({ glyph: WebUiGlyph.SHIELD, iconSize: 20, color: Light.ACCENT, strokeWidth: 1.2 })
            }
            .width(42)
            .height(42)
            .borderRadius(RADIUS_PILL)
            .backgroundColor(this.nativeDark ? '#20304A' : '#E6EEFF')

            Column({ space: 3 }) {
              Text('当前会话权限')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Light.TEXT)
              Text(this.snap.selectedSessionId.length > 0
                ? this.permissionLabelForTarget(this.sessionPermissionValue(), 'session')
                : '未选择会话')
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)

            Row({ space: 3 }) {
              Text('修改')
                .fontSize(12)
                .fontWeight(600)
                .fontColor(this.snap.selectedSessionId.length > 0 ? Light.ACCENT : Light.TEXT_TERTIARY)
              SymbolGlyph($r('sys.symbol.chevron_right'))
                .fontSize(12)
                .fontColor([this.snap.selectedSessionId.length > 0 ? Light.ACCENT : Light.TEXT_TERTIARY])
            }
            .height(34)
            .padding({ left: 11, right: 8 })
            .borderRadius(17)
            .backgroundColor(this.snap.selectedSessionId.length > 0
              ? Light.ACCENT_SOFT : (this.nativeDark ? '#222533' : '#F1F3F7'))
            .alignItems(VerticalAlign.Center)
            .enabled(this.snap.selectedSessionId.length > 0)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onClick(() => { this.openPermissionSheet('session'); })
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          Text('通过 Host 权限预设接口切换当前会话权限，需要先选中会话。')
            .fontSize(12)
            .lineHeight(16)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
        }
        .width('100%')
        .padding(14)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .alignItems(HorizontalAlign.Start)
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        Button('重新读取权限目录')
          .fontSize(13)
          .fontWeight(600)
          .height(44)
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.ACCENT_SOFT)
          .fontColor(Light.ACCENT)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .onClick(() => {
            this.hub.refreshPermissionCatalog().catch((_err: Object) => {});
          })
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 18 })
          .animation({ duration: 420, delay: 120, curve: curves.springMotion(0.36, 0.86) })
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  SettingsUsageContent() {
    Scroll() {
      Column({ space: 12 }) {
        Row({ space: 12 }) {
          Column({ space: 4 }) {
            Text('轮次')
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
            Text(`${this.snap.statsTurns}`)
              .fontSize(24)
              .fontWeight(FontWeight.Medium)
              .fontColor(Light.TEXT)
          }
          .layoutWeight(1)
          .padding(14)
          .borderRadius(18)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
          .alignItems(HorizontalAlign.Start)

          Column({ space: 4 }) {
            Text('步数')
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
            Text(`${this.snap.statsSteps}`)
              .fontSize(24)
              .fontWeight(FontWeight.Medium)
              .fontColor(Light.TEXT)
          }
          .layoutWeight(1)
          .padding(14)
          .borderRadius(18)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')

        Column({ space: 10 }) {
          Row() {
            Text('模型用时').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(timeText(this.snap.statsLlmMs)).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('工具用时').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(timeText(this.snap.statsToolMs)).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('首字延迟').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${timeText(this.snap.statsTtftMs)} · ${this.snap.statsTtftSteps} 步`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('解码速度').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.snap.statsDecodeTokens} tokens · ${timeText(this.snap.statsDecodeMs)}`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })

        SectionTitle('Token 用量', '')
        Column({ space: 10 }) {
          Row() {
            Text('未缓存输入').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.snap.tokensUncachedInput}`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('输出').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.snap.tokensOutput}`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('缓存读取').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.snap.tokensCacheRead}`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('缓存写入').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.snap.tokensCacheWrite}`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })

        if (this.snap.statsTurns === 0 && this.snap.statsSteps === 0) {
          Text('当前会话还没有可用的用量统计；发起对话后会自动累计。')
            .fontSize(12)
            .lineHeight(18)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  DiagnosticsHomeRow(title: string, subtitle: string, page: string, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(title)
            .fontSize(16)
            .fontWeight(600)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(subtitle)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.openDiagnosticsPage(page); })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  /** 诊断与日志首页：极简三行入口，状态细节、事件与日志收进子页。 */
  @Builder
  SettingsDiagnosticsContent() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.DiagnosticsHomeRow('连接状态',
            this.snap.authority.length > 0
              ? `${this.phaseLabel()} · ${this.snap.authority}` : this.phaseLabel(),
            'status', false)
          this.DiagnosticsHomeRow('未识别事件',
            this.snap.unknownEventTypes.length > 0
              ? `${this.snap.unknownEventTypes.length} 类事件` : '暂无未识别事件',
            'events', false)
          this.DiagnosticsHomeRow('运行日志',
            this.snap.trace.length > 0 ? `${this.snap.trace.length} 条记录` : '暂无运行日志',
            'logs', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        if (this.diagnosticsNote.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
            Text(this.diagnosticsNote)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.ACCENT_SOFT_2)
          .alignItems(VerticalAlign.Top)
          .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut }))
        }
        LiveViewDebugPanel()
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  /** 连接状态子页：阶段、地址、流与最近错误。 */
  @Builder
  DiagnosticsStatusPage() {
    Scroll() {
      Column() {
        Column({ space: 12 }) {
          Row({ space: 8 }) {
            Circle({ width: 8, height: 8 }).fill(this.phaseColor())
            Text(this.phaseLabel())
              .fontSize(16)
              .fontWeight(600)
              .fontColor(Light.TEXT)
              .layoutWeight(1)
            Text(`流 ${this.snap.activeStreams} · 待发 ${this.snap.outbox}`)
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          Divider()
            .strokeWidth(0.8)
            .color(Light.HAIRLINE)

          Column({ space: 4 }) {
            Text('Host 地址')
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
            Text(this.snap.authority.length > 0 ? this.snap.authority : '未知 Host 地址')
              .fontSize(14)
              .fontWeight(500)
              .fontColor(Light.TEXT)
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          }
          .alignItems(HorizontalAlign.Start)
          .width('100%')

          if (this.snap.lastError.length > 0) {
            Row({ space: 8 }) {
              SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
                .fontSize(15)
                .fontColor([Light.DANGER])
              Text(this.snap.lastError)
                .fontSize(12)
                .lineHeight(18)
                .fontColor(Light.DANGER)
                .layoutWeight(1)
            }
            .width('100%')
            .padding(12)
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.DANGER_SOFT)
            .alignItems(VerticalAlign.Top)
          }

          if (this.diagnosticsNote.length > 0) {
            Row({ space: 8 }) {
              SymbolGlyph($r('sys.symbol.lightbulb'))
                .fontSize(15)
                .fontColor([Light.ACCENT])
              Text(this.diagnosticsNote)
                .fontSize(12)
                .lineHeight(18)
                .fontColor(Light.TEXT_SECONDARY)
                .layoutWeight(1)
            }
            .width('100%')
            .padding(12)
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.ACCENT_SOFT_2)
            .alignItems(VerticalAlign.Top)
          }
        }
        .width('100%')
        .padding(16)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .alignItems(HorizontalAlign.Start)
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 未识别事件子页：按类型列出的极简列表。 */
  @Builder
  DiagnosticsEventsPage() {
    Scroll() {
      Column() {
        if (this.snap.unknownEventTypes.length === 0) {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.checkmark_circle'))
                .fontSize(18)
                .fontColor([Light.SUCCESS])
            }
            .width(40)
            .height(40)
            .borderRadius(13)
            .backgroundColor(Light.SUCCESS_SOFT)
            Text('暂无未识别事件')
              .fontSize(13)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(14)
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .alignItems(VerticalAlign.Center)
        } else {
          Column() {
            ForEach(this.snap.unknownEventTypes, (eventType: string, index: number) => {
              Column() {
                Row({ space: 12 }) {
                  Stack({ alignContent: Alignment.Center }) {
                    SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
                      .fontSize(17)
                      .fontColor([Light.WARNING])
                  }
                  .width(36)
                  .height(36)
                  .borderRadius(12)
                  .backgroundColor(Light.WARNING_SOFT)
                  Text(eventType)
                    .fontSize(14)
                    .fontColor(Light.TEXT)
                    .layoutWeight(1)
                    .maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .width('100%')
                .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                .alignItems(VerticalAlign.Center)
                if (index < this.snap.unknownEventTypes.length - 1) {
                  Divider()
                    .strokeWidth(0.8)
                    .color(Light.DIVIDER)
                    .margin({ left: 62, right: 14 })
                }
              }
              .width('100%')
            }, (eventType: string) => eventType)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .clip(true)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
      .opacity(this.sheetReveal ? 1 : 0)
      .translate({ y: this.sheetReveal ? 0 : 16 })
      .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 运行日志子页：最近记录文本卡。 */
  @Builder
  DiagnosticsLogsPage() {
    Scroll() {
      Column() {
        if (this.snap.trace.length === 0) {
          Row({ space: 12 }) {
            Stack({ alignContent: Alignment.Center }) {
              SymbolGlyph($r('sys.symbol.doc_text'))
                .fontSize(18)
                .fontColor([Light.TEXT_TERTIARY])
            }
            .width(40)
            .height(40)
            .borderRadius(13)
            .backgroundColor(this.nativeDark ? '#222533' : '#F1F3F7')
            Text('暂无运行日志')
              .fontSize(13)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(14)
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .alignItems(VerticalAlign.Center)
        } else {
          Column({ space: 8 }) {
            Text(`最近 ${Math.min(25, this.snap.trace.length)} 条 / 共 ${this.snap.trace.length} 条`)
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
              .width('100%')
            Text(this.snap.trace.slice(Math.max(0, this.snap.trace.length - 25)).join('\n'))
              .fontSize(12)
              .lineHeight(17)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')
              .maxLines(80)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .width('100%')
          .padding(14)
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          .alignItems(HorizontalAlign.Start)
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 24 })
      .opacity(this.sheetReveal ? 1 : 0)
      .translate({ y: this.sheetReveal ? 0 : 16 })
      .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 诊断与日志首页 <-> 连接状态 / 未识别事件 / 运行日志 子页滑动容器。 */
  @Builder
  DiagnosticsStack() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.SettingsDiagnosticsContent()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.diagnosticsHomeActive() ? '0%' : '-28%' })
      .scale({
        x: this.diagnosticsHomeActive() ? 1 : 0.96,
        y: this.diagnosticsHomeActive() ? 1 : 0.96
      })
      .opacity(this.diagnosticsHomeActive() ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.diagnosticsHomeActive()
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.DiagnosticsStatusPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.diagnosticsSubActive('status') ? '0%' : '28%' })
      .scale({
        x: this.diagnosticsSubActive('status') ? 1 : 0.96,
        y: this.diagnosticsSubActive('status') ? 1 : 0.96
      })
      .opacity(this.diagnosticsSubActive('status') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.diagnosticsSubActive('status')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.DiagnosticsEventsPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.diagnosticsSubActive('events') ? '0%' : '28%' })
      .scale({
        x: this.diagnosticsSubActive('events') ? 1 : 0.96,
        y: this.diagnosticsSubActive('events') ? 1 : 0.96
      })
      .opacity(this.diagnosticsSubActive('events') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.diagnosticsSubActive('events')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.DiagnosticsLogsPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.diagnosticsSubActive('logs') ? '0%' : '28%' })
      .scale({
        x: this.diagnosticsSubActive('logs') ? 1 : 0.96,
        y: this.diagnosticsSubActive('logs') ? 1 : 0.96
      })
      .opacity(this.diagnosticsSubActive('logs') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.diagnosticsSubActive('logs')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

  /** 诊断与日志底部操作栏：清理缓存（中性材质）与运行诊断（强调材质），由 HdsTabs 承载系统沉浸光感。 */
  @Builder
  DiagnosticsActionTabBar() {
    Column() {
      Row({ space: 10 }) {
        Button() {
          Text('清理本机缓存')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(this.nativeDark ? Light.TEXT : '#1F2937')
        }
          .height(50)
          .layoutWeight(1)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemNeutralTint()))
          .onClick(() => {
            this.hub.clearLocalCache();
            this.diagnosticsNote = '已清理本机缓存';
          })

        Button() {
          Text('运行诊断')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
          .height(50)
          .layoutWeight(1)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
          .onClick(() => { this.diagnoseNow().catch((_err: Object) => {}); })
      }
      .width('100%')
      .height('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 6 })
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  DiagnosticsActionButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.DiagnosticsActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
    .transition(TransitionEffect.OPACITY.animation({ duration: 260, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ x: 64, y: 12 }).animation({
        duration: 320,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  ThemeSheetContent() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.SystemRadioRow('theme', 'system', '跟随系统', '', false)
          this.SystemRadioRow('theme', 'light', '浅色', '', false)
          this.SystemRadioRow('theme', 'dark', '深色', '', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        Text('选择「跟随系统」时，会随设备深浅色自动切换。')
          .fontSize(12)
          .lineHeight(17)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 6, bottom: 24 })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  StyleSheetContent() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.SystemRadioRow('style', UiStyle.HARMONY, '鸿蒙原生', '更轻快，适合日常使用', false)
          this.SystemRadioRow('style', UiStyle.DSH, '官方 DSH', '保留完整官方 Web 界面', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        Text('切换风格不会重启 Host，也不会丢失当前会话；每台设备独立保存。')
          .fontSize(12)
          .lineHeight(17)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 6, bottom: 24 })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  SettingsSheetContent() {
    if (this.settingsTab === 'theme' || this.settingsTab === 'appearance') {
      this.ThemeSheetContent()
    } else if (this.settingsTab === 'style') {
      this.StyleSheetContent()
    } else if (this.settingsTab === 'general') {
      this.SettingsGeneralContent()
    } else if (this.settingsTab === 'permissions') {
      this.SettingsPermissionsContent()
    } else if (this.settingsTab === 'models') {
      this.SettingsModelsContent()
    } else if (this.settingsTab === 'credentials') {
      this.SettingsCredentialsContent()
    } else if (this.settingsTab === 'plugins') {
      this.SettingsPluginsContent()
    } else if (this.settingsTab === 'skills') {
      this.SettingsSkillsContent()
    } else if (this.settingsTab === 'presets') {
      this.SettingsPresetsContent()
    } else if (this.settingsTab === 'usage') {
      this.SettingsUsageContent()
    } else if (this.settingsTab === 'diagnostics') {
      this.DiagnosticsStack()
    } else {
      this.ThemeSheetContent()
    }
  }

  @Builder
  NewSessionActionTabBar() {
    Column() {
      Button() {
        Row({ space: 8 }) {
          if (this.creatingSession) {
            LoadingProgress()
              .width(18)
              .height(18)
              .color(Color.White)
          }
          Text(this.creatingSession ? '正在创建…' : '创建会话')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
        .height('100%')
        .alignItems(VerticalAlign.Center)
        .justifyContent(FlexAlign.Center)
      }
        .height(50)
        .width('100%')
        .padding(0)
        .backgroundColor(Color.Transparent)
        .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
        .enabled(!this.creatingSession)
        .opacity(this.creatingSession ? 0.65 : 1)
        .onClick(() => {
          this.confirmNewSession().catch((_err: Object) => {});
        })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  NewSessionActionButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.NewSessionActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  /** 新建会话根页与工作空间子页共用的固定底栏槽位，进入工作空间与子页退回时做 3D 翻转交接。 */
  @Builder
  NewSessionBottomActions() {
    Stack({ alignContent: Alignment.Bottom }) {
      Column() {
        if (this.bottomFace === 'workspace') {
          this.WorkspaceActionTabs()
        } else if (this.bottomFace === '') {
          this.NewSessionActionButton()
        }
      }
      .width('100%')
      .height(72)
      .rotate({
        x: 0,
        y: 1,
        z: 0,
        angle: this.bottomAngle,
        perspective: 1100
      })
      .scale({ x: this.bottomScale, y: this.bottomScale })
      .opacity(this.bottomOpacity)
      .translate({ y: this.bottomOffsetY })
      .hitTestBehavior(this.bottomFlipping ? HitTestMode.Block : HitTestMode.Default)
    }
    .width('100%')
    .height(72)
    .transition(TransitionEffect.OPACITY.animation({ duration: 240, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ y: 12 }).animation({
        duration: 320,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  NewSessionOptionRow(title: string, page: string, last: boolean) {
    Column() {
      Row({ space: 12 }) {
        Text(title)
          .fontSize(15)
          .fontWeight(500)
          .fontColor(Light.TEXT)
          .maxLines(1)

        Text(this.newSessionSummaryFor(page))
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .textAlign(TextAlign.End)
          .layoutWeight(1)

        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(60)
      .padding({ left: 18, right: 14 })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.openNewSessionPage(page); })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 14 })
      }
    }
    .width('100%')
  }

  @Builder
  NewSessionHomePage() {
    Scroll() {
      Column({ space: 14 }) {
        Column() {
          this.NewSessionOptionRow('工作空间', 'workspace', false)
          this.NewSessionOptionRow('模型', 'model', false)
          this.NewSessionOptionRow('会话权限', 'permission', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  NewSessionModelRow(model: ModelOption, last: boolean) {
    Column() {
      Row({ space: 10 }) {
        Column({ space: 2 }) {
          Text(model.modelName.length > 0 ? model.modelName : model.modelId)
            .fontSize(15)
            .fontWeight(500)
            .fontColor(this.newModelProvider === model.provider && this.newModelId === model.modelId
              ? Light.ACCENT : Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (model.providerName.length > 0 || model.provider.length > 0) {
            Text(model.providerName.length > 0 ? model.providerName : model.provider)
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        if (this.newModelProvider === model.provider && this.newModelId === model.modelId) {
          SymbolGlyph($r('sys.symbol.checkmark_circle'))
            .fontSize(17)
            .fontColor([Light.ACCENT])
        }
      }
      .width('100%')
      .height(60)
      .padding({ left: 18, right: 16 })
      .alignItems(VerticalAlign.Center)
      .linearGradient({
        angle: 120,
        colors: this.newModelProvider === model.provider && this.newModelId === model.modelId
          ? (this.nativeDark ? [['#1C2A45', 0], ['#25213D', 1]] : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (this.nativeDark ? [['#181A21', 0], ['#181A21', 1]] : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.pickNewSessionModel(model); })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  NewSessionModelPage() {
    Scroll() {
      Column({ space: 16 }) {
        if (this.snap.models.length === 0) {
          WebEmptyCard(WebUiGlyph.MODEL, '暂无可用模型', '模型目录会在连接 Host 后自动读取。')
        } else {
          ForEach(this.modelProviderGroups(), (group: ModelProviderGroup) => {
            Column({ space: 8 }) {
              Text(group.label)
                .fontSize(12)
                .fontWeight(600)
                .fontColor(Light.TEXT_SECONDARY)
                .padding({ left: 4 })
              Column() {
                ForEach(group.models, (model: ModelOption, index: number) => {
                  this.NewSessionModelRow(model, index === group.models.length - 1)
                }, (model: ModelOption) => `new-pick:${group.key}/${model.provider}/${model.modelId}`)
              }
              .width('100%')
              .borderRadius(RADIUS_CARD)
              .clip(true)
              .backgroundColor(Light.SURFACE_ELEVATED)
              .border({ width: 0.8, color: Light.BORDER })
              .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          }, (group: ModelProviderGroup) => `new-provider:${group.key}`)
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 20 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  NewSessionPermissionPage() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.PermissionDefaultPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.permissionConfirmOpen ? '-28%' : '0%' })
      .scale({
        x: this.permissionConfirmOpen ? 0.96 : 1,
        y: this.permissionConfirmOpen ? 0.96 : 1
      })
      .opacity(this.permissionConfirmOpen ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.permissionConfirmOpen
        ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.PermissionConfirmPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.permissionConfirmOpen ? '0%' : '28%' })
      .scale({
        x: this.permissionConfirmOpen ? 1 : 0.96,
        y: this.permissionConfirmOpen ? 1 : 0.96
      })
      .opacity(this.permissionConfirmOpen ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.permissionConfirmOpen
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .height('100%')
    .clip(true)
  }

  @Builder
  NewSessionSheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.NewSessionHomePage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.newSessionPage.length > 0 ? '-28%' : '0%' })
      .scale({
        x: this.newSessionPage.length > 0 ? 0.96 : 1,
        y: this.newSessionPage.length > 0 ? 0.96 : 1
      })
      .opacity(this.newSessionPage.length > 0 ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.newSessionPage.length > 0
        ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        if (this.newSessionPage === 'workspace') {
          this.WorkspaceSheetContent()
        } else if (this.newSessionPage === 'model') {
          this.NewSessionModelPage()
        } else if (this.newSessionPage === 'permission') {
          this.NewSessionPermissionPage()
        }
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.newSessionPage.length > 0 ? '0%' : '28%' })
      .scale({
        x: this.newSessionPage.length > 0 ? 1 : 0.96,
        y: this.newSessionPage.length > 0 ? 1 : 0.96
      })
      .opacity(this.newSessionPage.length > 0 ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.newSessionPage.length > 0
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

  private onPairingPrimaryAction(): void {
    if (this.pairingPage.length === 0 && this.pairingViewPage.length > 0) {
      return;
    }
    if (this.pairingViewPage === 'link') {
      this.handlePairingText(this.pairingUri).catch((_err: Object) => {});
      return;
    }
    if (this.pairingViewPage === 'local') {
      this.generateHostPairing().catch((_err: Object) => {});
      return;
    }
    if (this.pairingPage.length === 0) {
      this.clearPairingExit();
      this.pairingPage = 'scan';
      this.pairingViewPage = 'scan';
      this.pairingNote = '';
    }
    this.scanPairing().catch((_err: Object) => {});
  }

  @Builder
  PairingMethodRow(title: string, subtitle: string, page: string, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(title)
            .fontSize(16)
            .fontWeight(600)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(subtitle)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        this.openPairingPage(page);
      })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  PairingNoteCard() {
    Row({ space: 8 }) {
      SymbolGlyph($r('sys.symbol.lightbulb'))
        .fontSize(15)
        .fontColor([Light.ACCENT])
      Text(this.pairingNote)
        .fontSize(12)
        .lineHeight(18)
        .fontColor(Light.TEXT_SECONDARY)
        .layoutWeight(1)
    }
    .width('100%')
    .padding(12)
    .borderRadius(RADIUS_TILE)
    .backgroundColor(Light.FIELD_BG)
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  PairingHomePage() {
    Scroll() {
      Column({ space: 12 }) {
        if (this.pairingNote.length > 0) {
          this.PairingNoteCard()
        }

        Column() {
          this.PairingMethodRow('扫码配对', '扫描其他设备「被远程连接」的二维码', 'scan', false)
          this.PairingMethodRow('粘贴配对链接',
            '粘贴 dshkit:// 或 https:// 配对链接', 'link', false)
          this.PairingMethodRow('本机配对码',
            '让其他设备扫描二维码或输入配对码连接本机', 'local', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        Text('配对成功后，主机会出现在「主机」列表，可直接切换并接管远端会话。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  PairingDetailPage() {
    Scroll() {
      Column({ space: 14 }) {
        if (this.pairingViewPage === 'scan') {
          Column({ space: 16 }) {
            Text('扫码添加主机')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')
            Text('扫描其他设备「被远程连接」的二维码')
              .fontSize(13)
              .lineHeight(21)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')

            if (this.ossCode.length > 0) {
              Column({ space: 5 }) {
                Text('8 位验证码')
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
                Text(this.ossCode)
                  .fontSize(28)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(Light.TEXT)
                  .letterSpacing(4)
                Text('请把这个验证码告诉对方，并在对方设备上确认绑定')
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
                  .textAlign(TextAlign.Center)
              }
              .width('100%')
              .padding(14)
              .borderRadius(RADIUS_TILE)
              .backgroundColor(Light.FIELD_BG)
              .alignItems(HorizontalAlign.Center)
            }
            if (this.pairingNote.length > 0) {
              this.PairingNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        } else if (this.pairingViewPage === 'link') {
          Column({ space: 14 }) {
            Text('粘贴配对链接')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')
            TextInput({
              text: this.pairingUri,
              placeholder: '粘贴 dshkit://pair?... 或 https://.../pair#v1...'
            })
              .fontSize(13)
              .fontColor(Light.TEXT)
              .placeholderColor(Light.TEXT_TERTIARY)
              .backgroundColor(Light.FIELD_BG)
              .borderRadius(RADIUS_PILL)
              .height(46)
              .padding({ left: 14, right: 14 })
              .width('100%')
              .onChange((value: string) => { this.pairingUri = value; })
            TextInput({
              text: this.pairingToken,
              placeholder: 'PC 启动令牌（配对URI未含 dshToken 时填写）'
            })
              .type(InputType.Password)
              .fontSize(13)
              .fontColor(Light.TEXT)
              .placeholderColor(Light.TEXT_TERTIARY)
              .backgroundColor(Light.FIELD_BG)
              .borderRadius(RADIUS_PILL)
              .height(46)
              .padding({ left: 14, right: 14 })
              .width('100%')
              .onChange((value: string) => { this.pairingToken = value; })
            if (this.pairingNote.length > 0) {
              this.PairingNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        } else {
          Column({ space: 12 }) {
            Text('本机配对码')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')

            Row({ space: 10 }) {
              Column({ space: 3 }) {
                Text('包含启动令牌')
                  .fontSize(14)
                  .fontWeight(600)
                  .fontColor(Light.TEXT)
                Text('仅分享给可信设备，扫码后可直连')
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.pairIncludeToken })
                .onChange((isOn: boolean) => { this.pairIncludeToken = isOn; })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .padding({ left: 14, right: 12, top: 12, bottom: 12 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)

            if (this.hostPairRunning && this.hostPairUri.length > 0) {
              Column({ space: 10 }) {
                Stack({ alignContent: Alignment.Center }) {
                  QRCode(this.hostPairUri)
                    .width(144)
                    .height(144)
                }
                .padding(8)
                .borderRadius(18)
                .backgroundColor('#FFFFFF')
                if (this.hostPairCode.length > 0) {
                  Text(`配对码 ${this.hostPairCode}`)
                    .fontSize(22)
                    .fontWeight(FontWeight.Bold)
                    .fontColor(Light.TEXT)
                    .letterSpacing(2)
                }
                if (this.hostPairExpires > 0) {
                  Text(`有效期至 ${clockLabel(this.hostPairExpires)}`)
                    .fontSize(12)
                    .fontColor(Light.TEXT_TERTIARY)
                }
              }
              .width('100%')
              .padding({ top: 2, bottom: 0 })
              .alignItems(HorizontalAlign.Center)
            }
            if (this.pairingNote.length > 0) {
              this.PairingNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 18, right: 18, top: 18, bottom: 16 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        }

        Text('配对成功后，主机会出现在「主机」列表，可直接切换并接管远端会话。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  PairingActionTabBar() {
    Column() {
      if (this.pairingViewPage === 'local' && this.hostPairRunning && this.hostPairUri.length > 0) {
        Row({ space: 10 }) {
          Button() {
            Row({ space: 8 }) {
              if (this.pairingBusy) {
                LoadingProgress()
                  .width(18)
                  .height(18)
                  .color(Color.White)
              }
              Text(this.pairingBusy ? '处理中…' : '刷新配对码')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Color.White)
            }
            .height('100%')
            .alignItems(VerticalAlign.Center)
            .justifyContent(FlexAlign.Center)
          }
            .height(50)
            .layoutWeight(1)
            .padding(0)
            .backgroundColor(Color.Transparent)
            .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
            .enabled(!this.pairingBusy)
            .opacity(this.pairingBusy ? 0.65 : 1)
            .onClick(() => { this.generateHostPairing().catch((_err: Object) => {}); })

          Button() {
            Text('停止被连接')
              .fontSize(15)
              .fontWeight(600)
              .fontColor(this.nativeDark ? Light.TEXT : '#1F2937')
          }
            .height(50)
            .layoutWeight(1)
            .padding(0)
            .backgroundColor(Color.Transparent)
            .systemMaterial(actionButtonMaterial(this.systemNeutralTint()))
            .enabled(!this.pairingBusy)
            .opacity(this.pairingBusy ? 0.5 : 1)
            .onClick(() => { this.stopHostPairing().catch((_err: Object) => {}); })
        }
        .width('100%')
        .height('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: 6 })
        .alignItems(VerticalAlign.Center)
      } else {
        Button() {
          Row({ space: 8 }) {
            if (this.pairingViewPage === 'link'
              ? this.pairingBusy
              : (this.pairingViewPage === 'local' ? this.pairingBusy : (this.scanning || this.pairingBusy))) {
              LoadingProgress()
                .width(18)
                .height(18)
                .color(Color.White)
            }
            Text(this.pairingViewPage === 'link'
              ? (this.pairingBusy ? '正在处理…' : '连接 / 配对')
              : (this.pairingViewPage === 'local'
                ? (this.pairingBusy ? '正在生成…' : '生成配对二维码')
                : (this.scanning ? '正在打开扫码…' : '扫码配对')))
              .fontSize(15)
              .fontWeight(600)
              .fontColor(Color.White)
          }
          .height('100%')
          .alignItems(VerticalAlign.Center)
          .justifyContent(FlexAlign.Center)
        }
          .height(50)
          .width('100%')
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
          .enabled(this.pairingViewPage === 'link'
            ? (!this.pairingBusy && this.pairingUri.trim().length > 0)
            : (this.pairingViewPage === 'local'
              ? !this.pairingBusy : (!this.scanning && !this.pairingBusy)))
          .opacity(this.pairingViewPage === 'link'
            ? (!this.pairingBusy && this.pairingUri.trim().length > 0 ? 1 : 0.55)
            : (this.pairingViewPage === 'local'
              ? (this.pairingBusy ? 0.65 : 1) : (!this.scanning && !this.pairingBusy ? 1 : 0.65)))
          .onClick(() => { this.onPairingPrimaryAction(); })
      }
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  PairingActionButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.PairingActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  @Builder
  PairingSheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.PairingHomePage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.pairingPage.length > 0 ? '-28%' : '0%' })
      .scale({
        x: this.pairingPage.length > 0 ? 0.96 : 1,
        y: this.pairingPage.length > 0 ? 0.96 : 1
      })
      .opacity(this.pairingPage.length > 0 ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.pairingPage.length > 0
        ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.PairingDetailPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.pairingPage.length > 0 ? '0%' : '28%' })
      .scale({
        x: this.pairingPage.length > 0 ? 1 : 0.96,
        y: this.pairingPage.length > 0 ? 1 : 0.96
      })
      .opacity(this.pairingPage.length > 0 ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.pairingPage.length > 0
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }
  @Builder
  DeviceMethodRow(title: string, page: string, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(title)
            .fontSize(16)
            .fontWeight(600)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (page === 'headset') {
            Text(headsetVoiceText(this.headsetVoiceStatus))
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          } else {
            Text(this.deviceAuthorized ? '已授权 · 可通过无线调试操作本机' : '未连接 · 需要无线调试授权')
              .fontSize(12)
              .fontColor(this.deviceAuthorized ? Light.SUCCESS : Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.openDevicePage(page); })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  DeviceNoteCard() {
    Row({ space: 8 }) {
      SymbolGlyph($r('sys.symbol.lightbulb'))
        .fontSize(15)
        .fontColor([Light.ACCENT])
      Text(this.deviceNote)
        .fontSize(12)
        .lineHeight(18)
        .fontColor(Light.TEXT_SECONDARY)
        .layoutWeight(1)
    }
    .width('100%')
    .padding(12)
    .borderRadius(RADIUS_TILE)
    .backgroundColor(Light.FIELD_BG)
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  DeviceControlHomePage() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.DeviceMethodRow('耳机语音', 'headset', false)
          this.DeviceMethodRow('无线调试', 'wireless', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        Text('授权后 AI 可在当前对话中通过无线调试操作本机；仅在你信任的任务中使用。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  DeviceControlDetailPage() {
    Scroll() {
      Column({ space: 14 }) {
        if (this.devicePage === 'headset') {
          Column({ space: 16 }) {
            Text('耳机语音')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')
            Text('按一下耳机键开始听写，再按一下结束并发送到当前会话；模型完成后自动播报')
              .fontSize(13)
              .lineHeight(21)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')
            Row({ space: 10 }) {
              Text(headsetVoiceText(this.headsetVoiceStatus))
                .fontSize(13)
                .fontColor(Light.TEXT)
                .maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: headsetVoiceEnabled(this.headsetVoiceStatus) })
                .onChange((isOn: boolean) => {
                  toggleHeadsetVoice(isOn);
                })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .padding({ left: 14, right: 12, top: 12, bottom: 12 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)
            if (this.deviceNote.length > 0) {
              this.DeviceNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        } else {
          Column({ space: 14 }) {
            Text('无线调试')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')
            Row({ space: 8 }) {
              Circle({ width: 8, height: 8 })
                .fill(this.deviceAuthorized ? Light.SUCCESS : Light.TEXT_TERTIARY)
              Text(this.deviceAuthorized ? '本机无线调试已授权' : '本机无线调试未连接')
                .fontSize(14)
                .fontWeight(600)
                .fontColor(this.deviceAuthorized ? Light.SUCCESS : Light.TEXT)
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            Row({ space: 8 }) {
              Text('无线调试端口')
                .fontSize(13)
                .fontColor(Light.TEXT_SECONDARY)
                .layoutWeight(1)
              Text('扫描本机监听端口')
                .fontSize(12)
                .fontWeight(500)
                .fontColor(Light.ACCENT)
                .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                .borderRadius(13)
                .backgroundColor(this.nativeDark ? '#1F2B44' : '#EAF2FF')
                .opacity(this.deviceDiscovering ? 0.5 : 1)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => {
                  if (!this.deviceDiscovering) {
                    this.discoverDevicePort().catch((_err: Object) => {});
                  }
                })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            TextInput({ text: this.devicePort, placeholder: '输入无线调试页面显示的端口' })
              .type(InputType.Number)
              .fontSize(14)
              .fontColor(Light.TEXT)
              .placeholderColor(Light.TEXT_TERTIARY)
              .backgroundColor(Light.FIELD_BG)
              .borderRadius(RADIUS_PILL)
              .height(46)
              .padding({ left: 14, right: 14 })
              .width('100%')
              .onChange((value: string) => {
                this.devicePort = value.replace(/[^0-9]/g, '').slice(0, 5);
              })
            Text('开启路径：设置 → 系统 → 开发者选项 → 无线调试（需连接 Wi-Fi）')
              .fontSize(12)
              .lineHeight(17)
              .fontColor(Light.TEXT_TERTIARY)
              .width('100%')

            Row({ space: 10 }) {
              Column({ space: 3 }) {
                Text('自动重连')
                  .fontSize(14)
                  .fontWeight(600)
                  .fontColor(Light.TEXT)
                Text('启动时自动连接上次授权的设备')
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.deviceAutoReconnect })
                .onChange((isOn: boolean) => {
                  this.saveDeviceAutoReconnect(isOn).catch((_err: Object) => {});
                })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .padding({ left: 14, right: 12, top: 12, bottom: 12 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)

            if (this.deviceNote.length > 0) {
              this.DeviceNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        }

        if (this.devicePage !== 'headset') {
          Text('授权后 AI 可在当前对话中通过无线调试操作本机；仅在你信任的任务中使用。')
            .fontSize(12)
            .lineHeight(16)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
            .padding({ left: 4, right: 4 })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  DeviceControlActionTabBar() {
    Column() {
      if (this.devicePage === 'wireless' && !this.deviceAuthorized) {
        Row({ space: 10 }) {
          Button() {
            Text('刷新状态')
              .fontSize(15)
              .fontWeight(600)
              .fontColor(this.nativeDark ? Light.TEXT : '#1F2937')
          }
            .height(50)
            .layoutWeight(1)
            .padding(0)
            .backgroundColor(Color.Transparent)
            .systemMaterial(actionButtonMaterial(this.systemNeutralTint()))
            .onClick(() => {
              this.deviceNote = '';
              this.refreshDeviceControl().catch((_err: Object) => {});
            })

          Button() {
            Row({ space: 8 }) {
              if (this.deviceBusy) {
                LoadingProgress()
                  .width(18)
                  .height(18)
                  .color(Color.White)
              }
              Text(this.deviceBusy ? '正在授权…' : '授权连接')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Color.White)
            }
            .height('100%')
            .alignItems(VerticalAlign.Center)
            .justifyContent(FlexAlign.Center)
          }
            .height(50)
            .layoutWeight(1)
            .padding(0)
            .backgroundColor(Color.Transparent)
            .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
            .enabled(!this.deviceBusy)
            .opacity(this.deviceBusy ? 0.65 : 1)
            .onClick(() => { this.authorizeDevice().catch((_err: Object) => {}); })
        }
        .width('100%')
        .height('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: 6 })
        .alignItems(VerticalAlign.Center)
      } else if (this.devicePage === 'headset') {
        Button() {
          Text(headsetVoiceEnabled(this.headsetVoiceStatus) ? '关闭耳机语音' : '开启耳机语音')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(headsetVoiceEnabled(this.headsetVoiceStatus) || this.nativeDark
              ? Color.White : '#1F2937')
        }
          .height(50)
          .width('100%')
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(headsetVoiceEnabled(this.headsetVoiceStatus)
            ? this.systemNeutralTint() : this.systemAccentTint()))
          .onClick(() => {
            toggleHeadsetVoice(!headsetVoiceEnabled(this.headsetVoiceStatus));
          })
      } else {
        Button() {
          Text('刷新状态')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
          .height(50)
          .width('100%')
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
          .onClick(() => {
            this.deviceNote = '';
            this.refreshDeviceControl().catch((_err: Object) => {});
          })
      }
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  DeviceControlActionButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.DeviceControlActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  @Builder
  DeviceControlSheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.DeviceControlHomePage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.devicePage.length > 0 ? '-28%' : '0%' })
      .scale({
        x: this.devicePage.length > 0 ? 0.96 : 1,
        y: this.devicePage.length > 0 ? 0.96 : 1
      })
      .opacity(this.devicePage.length > 0 ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.devicePage.length > 0
        ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.DeviceControlDetailPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.devicePage.length > 0 ? '0%' : '28%' })
      .scale({
        x: this.devicePage.length > 0 ? 1 : 0.96,
        y: this.devicePage.length > 0 ? 1 : 0.96
      })
      .opacity(this.devicePage.length > 0 ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.devicePage.length > 0
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }
  private floatingPhaseLabel(): string {
    if (this.floatingPhase === 'waiting') {
      return '有待授权操作';
    }
    if (this.floatingPhase === 'running') {
      return '任务执行中';
    }
    if (this.floatingPhase === 'done') {
      return '刚完成一个任务';
    }
    return '空闲';
  }

  @Builder
  HarmonyMethodRow(title: string, page: string, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(title)
            .fontSize(16)
            .fontWeight(600)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (page === 'recovery') {
            Text('不启动 Host，本地修复核心、插件与配置')
              .fontSize(11)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          } else if (page === 'cloud') {
            Text('华为账号云同步、上传/拉取与云备份')
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          } else if (page === 'floating') {
            Text(this.floatingEnabled
              ? (this.floatingTitle.length > 0 ? this.floatingTitle
                : (this.floatingSessionTitle.length > 0
                  ? this.floatingSessionTitle : `已开启 · ${this.floatingPhaseLabel()}`))
              : '在其他应用上方显示任务状态')
              .fontSize(12)
              .fontColor(this.floatingEnabled ? Light.SUCCESS : Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          } else {
            Text('后台继续任务与会话防截屏')
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        SymbolGlyph($r('sys.symbol.chevron_right'))
          .fontSize(13)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.openHarmonyPage(page); })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  HarmonyNoteCard() {
    Row({ space: 8 }) {
      SymbolGlyph($r('sys.symbol.lightbulb'))
        .fontSize(15)
        .fontColor([Light.ACCENT])
      Text(this.floatingNote)
        .fontSize(12)
        .lineHeight(18)
        .fontColor(Light.TEXT_SECONDARY)
        .layoutWeight(1)
    }
    .width('100%')
    .padding(12)
    .borderRadius(RADIUS_TILE)
    .backgroundColor(Light.FIELD_BG)
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  HarmonyHomePage() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          this.HarmonyMethodRow('恢复模式', 'recovery', false)
          this.HarmonyMethodRow('云同步与云备份', 'cloud', false)
          this.HarmonyMethodRow('悬浮球', 'floating', false)
          this.HarmonyMethodRow('后台与隐私', 'privacy', true)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        Text('云同步使用 Host 原生云同步面板；悬浮球开关、防截屏与外观直接写入 Host 配置。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  HarmonyDetailPage() {
    Scroll() {
      Column({ space: 14 }) {
        if (this.harmonyPage === 'cloud') {
          Column({ space: 16 }) {
            Text('云同步与云备份')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')
            Text('华为账号云同步、上传/拉取与云备份')
              .fontSize(13)
              .lineHeight(21)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        } else if (this.harmonyPage === 'floating') {
          Column({ space: 14 }) {
            Text('悬浮球')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')

            Row({ space: 10 }) {
              Column({ space: 3 }) {
                if (this.floatingEnabled) {
                  Text(this.floatingTitle.length > 0 ? this.floatingTitle
                    : (this.floatingSessionTitle.length > 0 ? this.floatingSessionTitle : '空闲'))
                    .fontSize(14)
                    .fontWeight(600)
                    .fontColor(Light.TEXT)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')
                  Text(this.floatingContent.length > 0 ? this.floatingContent
                    : `${this.floatingPhaseLabel()} · 执行中 ${this.floatingRunning} · 待授权 ${this.floatingWaiting}`)
                    .fontSize(12)
                    .fontColor(Light.TEXT_SECONDARY)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')
                } else {
                  Text('在其他应用上方显示任务状态')
                    .fontSize(13)
                    .fontColor(Light.TEXT_SECONDARY)
                }
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.floatingEnabled })
                .enabled(!this.floatingBusy)
                .onChange((isOn: boolean) => {
                  this.saveFloating({ 'enabled': isOn }).catch((_err: Object) => {});
                })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .padding({ left: 14, right: 12, top: 12, bottom: 12 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)

            Row({ space: 8 }) {
              Text('透明档位')
                .fontSize(13)
                .fontColor(Light.TEXT_SECONDARY)
                .layoutWeight(1)
              Text('100%')
                .fontSize(12)
                .fontColor(this.floatingOpacity === 100 ? Light.ACCENT : Light.TEXT_SECONDARY)
                .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                .borderRadius(12)
                .backgroundColor(this.floatingOpacity === 100 ? Light.ACCENT_SOFT
                  : (Light.FIELD_BG))
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => { this.saveFloating({ 'opacity': 100 }).catch((_err: Object) => {}); })
              Text('85%')
                .fontSize(12)
                .fontColor(this.floatingOpacity === 85 ? Light.ACCENT : Light.TEXT_SECONDARY)
                .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                .borderRadius(12)
                .backgroundColor(this.floatingOpacity === 85 ? Light.ACCENT_SOFT
                  : (Light.FIELD_BG))
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => { this.saveFloating({ 'opacity': 85 }).catch((_err: Object) => {}); })
              Text('70%')
                .fontSize(12)
                .fontColor(this.floatingOpacity === 70 ? Light.ACCENT : Light.TEXT_SECONDARY)
                .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                .borderRadius(12)
                .backgroundColor(this.floatingOpacity === 70 ? Light.ACCENT_SOFT
                  : (Light.FIELD_BG))
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => { this.saveFloating({ 'opacity': 70 }).catch((_err: Object) => {}); })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            Row({ space: 8 }) {
              Text('悬浮球底色')
                .fontSize(13)
                .fontColor(Light.TEXT_SECONDARY)
                .layoutWeight(1)
              this.FloatingColorDot('#1769df')
              this.FloatingColorDot('#2eb872')
              this.FloatingColorDot('#f59e0b')
              this.FloatingColorDot('#8b5cf6')
              this.FloatingColorDot('#1f2328')
            }
            .width('100%')
            .padding({ left: 14, right: 10, top: 6, bottom: 6 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)

            if (this.floatingNote.length > 0) {
              this.HarmonyNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        } else {
          Column({ space: 12 }) {
            Text('后台与隐私')
              .fontSize(18)
              .fontWeight(700)
              .fontColor(Light.TEXT)
              .width('100%')

            Row({ space: 10 }) {
              Column({ space: 3 }) {
                Text('后台继续任务')
                  .fontSize(14)
                  .fontWeight(600)
                  .fontColor(Light.TEXT)
                Text('切到后台时保持会话运行，系统可能显示通知')
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
                  .maxLines(2)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.backgroundTransferEnabled })
                .onChange((isOn: boolean) => {
                  this.backgroundTransferEnabled = isOn;
                  BackgroundTransfer.confirm(isOn);
                })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .padding({ left: 14, right: 12, top: 12, bottom: 12 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)

            Row({ space: 10 }) {
              Column({ space: 3 }) {
                Text('会话防截屏')
                  .fontSize(14)
                  .fontWeight(600)
                  .fontColor(Light.TEXT)
                Text('截屏与录屏显示黑屏')
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.floatingPrivacy })
                .enabled(!this.floatingBusy)
                .onChange((isOn: boolean) => {
                  this.saveFloating({ 'privacy': isOn }).catch((_err: Object) => {});
                })
                .systemMaterial(toggleSystemMaterial())
            }
            .width('100%')
            .padding({ left: 14, right: 12, top: 12, bottom: 12 })
            .borderRadius(RADIUS_TILE)
            .backgroundColor(Light.FIELD_BG)
            .alignItems(VerticalAlign.Center)

            if (this.floatingNote.length > 0) {
              this.HarmonyNoteCard()
            }
          }
          .width('100%')
          .padding({ left: 20, right: 20, top: 20, bottom: 20 })
          .borderRadius(26)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 8 })
          .alignItems(HorizontalAlign.Start)
          .opacity(this.sheetReveal ? 1 : 0)
          .translate({ y: this.sheetReveal ? 0 : 12 })
          .animation({ duration: 380, delay: 40, curve: curves.springMotion(0.36, 0.86) })
        }

        Text(this.harmonyPage === 'cloud' ? '云同步使用 Host 原生云同步面板。'
          : (this.harmonyPage === 'floating' ? '悬浮球开关与外观直接写入 Host 配置。'
            : '后台与防截屏设置直接写入 Host 配置。'))
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  HarmonyActionTabBar() {
    Column() {
      Button() {
        Text(this.harmonyPage === 'cloud' ? '打开云同步' : '刷新状态')
          .fontSize(15)
          .fontWeight(600)
          .fontColor(Color.White)
      }
        .height(50)
        .width('100%')
        .padding(0)
        .backgroundColor(Color.Transparent)
        .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
        .onClick(() => {
          if (this.harmonyPage === 'cloud') {
            this.openNativeCloudSync();
            return;
          }
          this.floatingNote = '';
          this.refreshFloating().catch((_err: Object) => {});
        })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  HarmonyActionButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.HarmonyActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  @Builder
  HarmonySheetContent() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.HarmonyHomePage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.harmonyPage.length > 0 ? '-28%' : '0%' })
      .scale({
        x: this.harmonyPage.length > 0 ? 0.96 : 1,
        y: this.harmonyPage.length > 0 ? 0.96 : 1
      })
      .opacity(this.harmonyPage.length > 0 ? 0 : 1)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.harmonyPage.length > 0
        ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)

      Column() {
        this.HarmonyDetailPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.harmonyPage.length > 0 ? '0%' : '28%' })
      .scale({
        x: this.harmonyPage.length > 0 ? 1 : 0.96,
        y: this.harmonyPage.length > 0 ? 1 : 0.96
      })
      .opacity(this.harmonyPage.length > 0 ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.harmonyPage.length > 0
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }
  @Builder
  FloatingColorDot(color: string) {
    Column()
      .width(28)
      .height(28)
      .borderRadius(RADIUS_PILL)
      .backgroundColor(color)
      .border({
        width: this.floatingBg.toLowerCase() === color.toLowerCase() ? 2 : 0.8,
        color: this.floatingBg.toLowerCase() === color.toLowerCase() ? Light.TEXT : Light.TILE_BORDER
      })
      .responseRegion({ x: -8, y: -8, width: 44, height: 44 })
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
      .onClick(() => {
        this.saveFloating({ 'bgColor': color }).catch((_err: Object) => {});
      })
  }

  /** 浮窗底部操作按钮统一样式：淡入 + 右下侧滑入。 */
  /** 底部操作按钮仅播放入场动画，退场直接移除，避免父子页按钮进出场叠播。 */
  private bottomActionEnterTransition(): TransitionEffect {
    return TransitionEffect.asymmetric(bottomActionTransition(), TransitionEffect.IDENTITY);
  }

  /** 模型设置首页底部操作是否激活（「添加模型」）。 */
  private modelsAddBottomActive(): boolean {
    return this.sheet === 'modelsettings' && this.modelsPage.length === 0;
  }

  /** 模型子页默认模型底部操作是否激活（「设为默认」）。 */
  private modelDefaultBottomActive(): boolean {
    return this.sheet === 'model' && !this.modelPickShowList && this.modelPickModel.length > 0;
  }

  /**
   * 模型设置/默认模型共用的底部操作按钮：用单页签透明背板的 HdsTabs 承载系统沉浸光感，
   * 按钮外壳保持挂载，父子页切换时仅标签文字淡入淡出。
   */
  @Builder
  ModelFlowActionTabBar() {
    Column() {
      Button() {
        Stack({ alignContent: Alignment.Center }) {
          if (this.modelFlowShowingFace() === 'add') {
            Row() {
              Text('添加模型')
                .fontSize(15)
                .fontWeight(600)
                .fontColor(Color.White)
            }
            .width('100%')
            .height('100%')
            .alignItems(VerticalAlign.Center)
            .justifyContent(FlexAlign.Center)
            .hitTestBehavior(HitTestMode.None)
          } else {
            Row({ space: 8 }) {
              if (this.modelDefaultBusy) {
                LoadingProgress()
                  .width(18)
                  .height(18)
                  .color(Color.White)
              } else if (this.modelDefaultDone) {
                SymbolGlyph($r('sys.symbol.checkmark'))
                  .fontSize(15)
                  .fontColor([Light.SUCCESS])
              }
              Text(this.modelDefaultBusy ? '处理中' : (this.modelDefaultDone ? '设置成功' : '设为默认'))
                .fontSize(15)
                .fontWeight(600)
                .fontColor(this.modelDefaultDone ? Light.SUCCESS : Color.White)
            }
            .width('100%')
            .height('100%')
            .alignItems(VerticalAlign.Center)
            .justifyContent(FlexAlign.Center)
            .hitTestBehavior(HitTestMode.None)
          }
        }
        .width('100%')
        .height('100%')
      }
      .height(50)
      .width('100%')
      .padding(0)
      .backgroundColor(this.modelFlowShowingFace() !== 'add' && this.modelDefaultDone
        ? (this.nativeDark ? '#332F9E63' : '#CCEAF6EF')
        : Color.Transparent)
      .systemMaterial(this.modelFlowShowingFace() !== 'add' && this.modelDefaultDone
        ? undefined
        : actionButtonMaterial(this.systemAccentTint()))
      .onClick(() => {
        if (this.modelFlowShowingFace() === 'add') {
          this.openModelsPage('add');
        } else {
          this.onSetDefaultClick();
        }
      })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  ModelFlowActionButton() {
    Stack({ alignContent: Alignment.Bottom }) {
      Column() {
        HdsTabs() {
          TabContent() {
          }
          .tabBar(this.ModelFlowActionTabBar())
        }
        .width('100%')
        .height(72)
        .vertical(false)
        .barPosition(BarPosition.End)
        .barHeight(72)
        .barBackgroundColor(Color.Transparent)
        .barBackgroundBlurStyle(BlurStyle.NONE)
      }
      .width('100%')
      .height(72)
      .rotate({
        x: 0,
        y: 1,
        z: 0,
        angle: this.modelFlowAngle,
        perspective: 1100
      })
      .scale({ x: this.modelFlowScale, y: this.modelFlowScale })
      .opacity(this.modelFlowOpacity)
      .translate({ y: this.modelFlowOffsetY })
      .hitTestBehavior(this.modelFlowFlipping ? HitTestMode.Block : HitTestMode.Default)
    }
    .width('100%')
    .height(72)
    .transition(this.bottomActionEnterTransition())
  }

  /** 模型设置各层子页滑动容器：首页 / 可用模型 / 添加模型选择 / 第三方模型提供商 / 自定义模型 API / 添加提供方表单。 */
  @Builder
  ModelsSettingsStack() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        this.SettingsModelsContent()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelsLayerOffset(0) })
      .scale({
        x: this.modelsHomeActive() ? 1 : 0.96,
        y: this.modelsHomeActive() ? 1 : 0.96
      })
      .opacity(this.modelsHomeActive() ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelsHomeActive() ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.ModelsListPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelsLayerOffset(1) })
      .scale({
        x: this.modelsSubActive('models') ? 1 : 0.96,
        y: this.modelsSubActive('models') ? 1 : 0.96
      })
      .opacity(this.modelsSubActive('models') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelsSubActive('models')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.ModelsAddPickerPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelsLayerOffset(2) })
      .scale({
        x: this.modelsSubActive('add') ? 1 : 0.96,
        y: this.modelsSubActive('add') ? 1 : 0.96
      })
      .opacity(this.modelsSubActive('add') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelsSubActive('add')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.ModelsProvidersPage()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelsLayerOffset(3) })
      .scale({
        x: this.modelsSubActive('providers') ? 1 : 0.96,
        y: this.modelsSubActive('providers') ? 1 : 0.96
      })
      .opacity(this.modelsSubActive('providers') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelsSubActive('providers')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.SettingsCredentialsContent()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelsLayerOffset(4) })
      .scale({
        x: this.modelsSubActive('credentials') ? 1 : 0.96,
        y: this.modelsSubActive('credentials') ? 1 : 0.96
      })
      .opacity(this.modelsSubActive('credentials') ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.modelsSubActive('credentials')
        ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)

      Column() {
        this.AddModelSheetContent()
      }
      .width('100%')
      .height('100%')
      .translate({ x: this.modelsLayerOffset(5) })
      .scale({
        x: this.sheet === 'addmodel' ? 1 : 0.96,
        y: this.sheet === 'addmodel' ? 1 : 0.96
      })
      .opacity(this.sheet === 'addmodel' ? 1 : 0)
      .animation({ duration: 380, curve: curves.springMotion(0.34, 0.86) })
      .hitTestBehavior(this.sheet === 'addmodel' ? HitTestMode.Default : HitTestMode.BLOCK_DESCENDANTS)
    }
    .width('100%')
    .layoutWeight(1)
    .clip(true)
  }

@Builder
  AddModelSheetContent() {
    Scroll() {
      Column({ space: 14 }) {
        Row({ space: 8 }) {
          SymbolGlyph($r('sys.symbol.lightbulb'))
            .fontSize(15)
            .fontColor([Light.ACCENT])
          Text('为 pi-ai 目录之外的中转站或自部署服务声明端点、协议与模型。')
            .fontSize(12)
            .lineHeight(18)
            .fontColor(Light.TEXT_SECONDARY)
            .layoutWeight(1)
        }
        .width('100%')
        .padding(12)
        .borderRadius(RADIUS_TILE)
        .backgroundColor(Light.ACCENT_SOFT_2)
        .alignItems(VerticalAlign.Top)

        Column({ space: 10 }) {
          Text('连接信息')
            .fontSize(13)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')

          Text('Provider ID')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          TextInput({ text: this.addModelRoute, placeholder: 'my-gateway' })
            .fontSize(14)
            .fontColor(Light.TEXT)
            .backgroundColor(Light.SURFACE_MUTED)
            .borderRadius(RADIUS_PILL)
            .height(46)
            .width('100%')
            .onChange((value: string) => { this.addModelRoute = value.trim(); })
          Text('小写字母、数字与连字符，同时作为设置键与凭据引用名。')
            .fontSize(12)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')

          Text('显示名（可选）')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          TextInput({ text: this.addModelName, placeholder: '我的模型服务' })
            .fontSize(14)
            .fontColor(Light.TEXT)
            .backgroundColor(Light.SURFACE_MUTED)
            .borderRadius(RADIUS_PILL)
            .height(46)
            .width('100%')
            .onChange((value: string) => { this.addModelName = value; })

          Text('API 地址（端点）')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          TextInput({ text: this.addModelBaseUrl, placeholder: baseURLPlaceholder(this.addModelApi) })
            .fontSize(14)
            .fontColor(Light.TEXT)
            .backgroundColor(Light.SURFACE_MUTED)
            .borderRadius(RADIUS_PILL)
            .height(46)
            .width('100%')
            .onChange((value: string) => { this.addModelBaseUrl = value; })

          Text('API 协议')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          if (this.snap.piAiProtocols.length === 0) {
            Text('Host 未报告可声明的协议（schema 未读到），暂时无法新增模型。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.WARNING)
              .width('100%')
              .padding(12)
              .borderRadius(RADIUS_PILL)
              .backgroundColor(Light.WARNING_SOFT)
          } else {
            Scroll() {
              Row({ space: 8 }) {
                ForEach(this.snap.piAiProtocols, (api: string) => {
                  Text(protocolLabel(api))
                    .fontSize(12)
                    .fontWeight(this.addModelApi === api ? 600 : 500)
                    .fontColor(this.addModelApi === api ? Light.ACCENT : Light.TEXT_SECONDARY)
                    .padding({ left: 13, right: 13, top: 9, bottom: 9 })
                    .borderRadius(15)
                    .backgroundColor(this.addModelApi === api
                      ? Light.ACCENT_SOFT : (Light.SURFACE_MUTED))
                    .animation({ duration: 220, curve: Curve.EaseOut })
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                    .onClick(() => { this.addModelApi = api; })
                }, (api: string) => api)
              }
            }
            .width('100%')
            .scrollable(ScrollDirection.Horizontal)
            .scrollBar(BarState.Off)
          }
        }
        .width('100%')
        .padding(16)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .alignItems(HorizontalAlign.Start)
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 14 })
        .animation({ duration: 420, curve: curves.springMotion(0.36, 0.86) })

        Column({ space: 10 }) {
          Text('模型凭据')
            .fontSize(13)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')

          Text('模型 ID')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          TextInput({ text: this.addModelId, placeholder: '例如 deepseek-chat' })
            .fontSize(14)
            .fontColor(Light.TEXT)
            .backgroundColor(Light.SURFACE_MUTED)
            .borderRadius(RADIUS_PILL)
            .height(46)
            .width('100%')
            .onChange((value: string) => { this.addModelId = value; })

          Text('模型显示名（可选）')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          TextInput({ text: this.addModelDisplay, placeholder: '例如 DeepSeek Chat' })
            .fontSize(14)
            .fontColor(Light.TEXT)
            .backgroundColor(Light.SURFACE_MUTED)
            .borderRadius(RADIUS_PILL)
            .height(46)
            .width('100%')
            .onChange((value: string) => { this.addModelDisplay = value; })

          Text('API 密钥（可选）')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT_SECONDARY)
            .width('100%')
          TextInput({ text: this.addModelKey, placeholder: '留空可稍后在凭据中配置' })
            .type(InputType.Password)
            .fontSize(14)
            .fontColor(Light.TEXT)
            .backgroundColor(Light.SURFACE_MUTED)
            .borderRadius(RADIUS_PILL)
            .height(46)
            .width('100%')
            .onChange((value: string) => { this.addModelKey = value; })
        }
        .width('100%')
        .padding(16)
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .alignItems(HorizontalAlign.Start)
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        if (this.addModelNote.length > 0) {
          Text(this.addModelNote)
            .fontSize(12)
            .lineHeight(18)
            .fontColor(this.addModelNote.indexOf('已添加') === 0 ? Light.SUCCESS : Light.DANGER)
            .width('100%')
            .padding(12)
            .borderRadius(RADIUS_TILE)
            .backgroundColor(this.addModelNote.indexOf('已添加') === 0
              ? Light.SUCCESS_SOFT : Light.DANGER_SOFT)
        }

        Row({ space: 8 }) {
          Button('取消')
            .fontSize(13)
            .fontWeight(600)
            .height(46)
            .borderRadius(23)
            .layoutWeight(1)
            .backgroundColor(this.nativeDark ? '#2A2D38' : '#FFFFFF')
            .fontColor(Light.TEXT_SECONDARY)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onClick(() => { this.showSheet('modelsettings'); })
          Button(this.addModelBusy ? '正在保存…' : '添加')
            .fontSize(13)
            .fontWeight(600)
            .height(46)
            .borderRadius(23)
            .layoutWeight(1)
            .backgroundColor(Light.ACCENT)
            .fontColor(Light.ON_ACCENT)
            .enabled(!this.addModelBusy)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onClick(() => { this.submitAddModel().catch((_err: Object) => {}); })
        }
        .width('100%')
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 18 })
        .animation({ duration: 420, delay: 120, curve: curves.springMotion(0.36, 0.86) })
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }

  @Builder
  WorkspaceSessionsContent() {
    Scroll() {
      Column({ space: 10 }) {
        if (this.openedGroupCwd.length > 0) {
          Text(this.openedGroupCwd)
            .fontSize(12)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
            .padding({ left: 4, right: 4 })
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (this.openedGroupSessions().length === 0) {
          EmptyCard($r('sys.symbol.doc_text'), '该工作区暂无会话', '在首页输入任务或点击「+」即可在该工作区新建会话。')
        } else {
          Column() {
            ForEach(this.openedGroupSessions(), (item: SessionListItem, index: number) => {
              Column() {
                this.SessionRow(item)
                if (index < this.openedGroupSessions().length - 1) {
                  Divider()
                    .strokeWidth(0.5)
                    .color(Light.DIVIDER)
                    .margin({ left: 70, right: 16 })
                }
              }
              .width('100%')

              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
              .onTouch((event: TouchEvent): void => { this.onSessionRowTouch(item.id, event); })
              .onClick(() => { this.clickSessionRow(item); })
            }, (item: SessionListItem) => item.id)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
        }
        Text('点击会话后会加载历史记录，并在原会话内继续发送消息。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, bottom: 24 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  @Builder
  WorkspaceDefaultRow(last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(this.activeHostId.length === 0 && this.localWorkspacePath().length > 0
            ? '应用专属目录' : '默认工作区')
            .fontSize(16)
            .fontWeight(600)
            .fontColor(this.selectedWorkspacePath.length === 0 ? Light.ACCENT : Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.activeHostId.length === 0 && this.localWorkspacePath().length > 0
            ? 'Host 沙箱默认工作区' : '使用 Host 默认工作区')
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        if (this.selectedWorkspacePath.length === 0) {
          Text('当前')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
            .padding({ left: 9, right: 9, top: 4, bottom: 4 })
            .borderRadius(11)
            .backgroundColor(Light.ACCENT_BADGE_BG)
        }
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: this.selectedWorkspacePath.length === 0
          ? (this.nativeDark
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (this.nativeDark
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        this.selectDefaultWorkspace();
      })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  WorkspaceOptionRow(row: WorkspaceRow, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(row.title.length > 0 ? row.title : this.workspaceTitleFor(row.path))
            .fontSize(16)
            .fontWeight(600)
            .fontColor(row.path === this.selectedWorkspacePath ? Light.ACCENT : Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(`${row.path} · ${row.sessionCount} 个会话`)
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        if (row.path === this.selectedWorkspacePath) {
          Text('当前')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.ACCENT)
            .padding({ left: 9, right: 9, top: 4, bottom: 4 })
            .borderRadius(11)
            .backgroundColor(Light.ACCENT_BADGE_BG)
        }
      }
      .width('100%')
      .height(64)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: row.path === this.selectedWorkspacePath
          ? (this.nativeDark
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (this.nativeDark
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .alignItems(VerticalAlign.Center)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => {
        this.chooseWorkspaceRow(row).catch((_err: Object) => {});
      })

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 18, right: 18 })
      }
    }
    .width('100%')
  }

  @Builder
  WorkspaceActionTabBar() {
    Column() {
      Button() {
        Row({ space: 8 }) {
          if (this.workspacePicking) {
            LoadingProgress()
              .width(18)
              .height(18)
              .color(Color.White)
          }
          Text(this.workspacePicking ? '正在处理…' : '选择文件夹并创建工作空间')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
        .height('100%')
        .alignItems(VerticalAlign.Center)
        .justifyContent(FlexAlign.Center)
      }
        .height(50)
        .width('100%')
        .padding(0)
        .backgroundColor(Color.Transparent)
        .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
        .enabled(!this.workspacePicking)
        .opacity(this.workspacePicking ? 0.65 : 1)
        .onClick(() => {
          this.pickNewWorkspace().catch((_err: Object) => {});
        })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  WorkspaceActionTabs() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.WorkspaceActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  @Builder
  WorkspaceActionButton() {
    Column() {
      this.WorkspaceActionTabs()
    }
    .width('100%')
    .height(72)
    .transition(TransitionEffect.OPACITY.animation({ duration: 260, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ x: 64, y: 12 }).animation({
        duration: 320,
        curve: curves.springMotion(0.34, 0.86)
      })))
  }

  @Builder
  WorkspaceSheetContent() {
    Scroll() {
      Column({ space: 12 }) {
        if (this.workspaceNote.length > 0) {
          Row({ space: 8 }) {
            SymbolGlyph($r('sys.symbol.lightbulb'))
              .fontSize(15)
              .fontColor([Light.ACCENT])
            Text(this.workspaceNote)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .layoutWeight(1)
          }
          .width('100%')
          .padding(12)
          .borderRadius(RADIUS_TILE)
          .backgroundColor(Light.ACCENT_SOFT_2)
          .alignItems(VerticalAlign.Top)
        }

        Column() {
          this.WorkspaceDefaultRow(this.pickerWorkspaceRows().length === 0)
          ForEach(this.pickerWorkspaceRows(), (row: WorkspaceRow, index: number) => {
            this.WorkspaceOptionRow(row, index === this.pickerWorkspaceRows().length - 1)
          }, (row: WorkspaceRow) => `ws:${row.id}`)
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .clip(true)
        .backgroundColor(Light.SURFACE_ELEVATED)
        .border({ width: 0.8, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        .opacity(this.sheetReveal ? 1 : 0)
        .translate({ y: this.sheetReveal ? 0 : 16 })
        .animation({ duration: 420, delay: 60, curve: curves.springMotion(0.36, 0.86) })

        if (this.pickerWorkspaceRows().length === 0) {
          Text('还没有注册的工作区，可点下方按钮选择文件夹创建。')
            .fontSize(12)
            .lineHeight(18)
            .fontColor(Light.TEXT_TERTIARY)
            .width('100%')
            .padding({ left: 4, right: 4 })
        }

        Text('选择工作区后，新会话会在该目录下创建；创建只登记目录，不会改动目录里的文件。')
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_TERTIARY)
          .width('100%')
          .padding({ left: 4, right: 4 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 2, bottom: 16 })
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
    .onAppear(() => {
      this.startSheetReveal();
    })
    .onDisAppear(() => {
      this.stopSheetReveal();
    })
  }
  @Builder
  ProjectAboutSheet() {
    WithTheme({ colorMode: this.nativeDark ? ThemeColorMode.DARK : ThemeColorMode.LIGHT }) {
      AboutPanel({
        coreVersion: this.dshCoreVersion(),
        themeDark: this.nativeDark,
        dragHandle: true,
        solidSurface: this.sheetSystemMaterial() === undefined,
        onLink: (url: string): void => this.openAboutLink(url),
        onClose: (): void => { this.closeAbout(); }
      })
    }
  }

  @Builder
  SheetCloseTabBar() {
    Column() {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.xmark'))
          .fontSize(16)
          .fontWeight(FontWeight.Bold)
          .fontColor([Light.ICON])
      }
      .width(40)
      .height(40)
      .backgroundColor(this.materialSupported ? Color.Transparent : Light.TILE_BG)
      .systemMaterial(tintedMaterial('thick', true, Light.GLASS_BORDER, true,
        topControlLightColor(this.nativeDark)))
      .border({ width: this.materialSupported ? 0 : 0.5, color: Light.TILE_BORDER })
      .accessibilityText('关闭')
      .responseRegion({ x: -6, y: -6, width: 52, height: 52 })
      .onClick(() => { this.closeSheet(); })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  SheetBackTabBar() {
    Column() {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.chevron_left'))
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor([Light.ICON])
      }
      .width(40)
      .height(40)
      .backgroundColor(this.materialSupported ? Color.Transparent : Light.TILE_BG)
      .systemMaterial(tintedMaterial('thick', true, Light.GLASS_BORDER, true,
        topControlLightColor(this.nativeDark)))
      .border({ width: this.materialSupported ? 0 : 0.5, color: Light.TILE_BORDER })
      .accessibilityText('返回')
      .responseRegion({ x: -6, y: -6, width: 52, height: 52 })
      .onClick(() => { this.sheetGoBack(); })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  FeatureSheetLayer() {
    Column({ space: 10 }) {
      Row()
        .width(32)
        .height(4)
        .borderRadius(2)
        .backgroundColor(Light.TEXT_TERTIARY)
        .opacity(0.45)
        .margin({ top: 8 })

      Row() {
        // 返回钮始终挂载，进入/退出子页时随槽位宽度、透明度与弹性缩放一起展开/收起，标题同步平滑让位
        Stack({ alignContent: Alignment.Center }) {
          HdsTabs() {
            TabContent() {
            }
            .tabBar(this.SheetBackTabBar())
          }
          .width(84)
          .height(88)
          .position({ x: -16, y: -18 })
          .vertical(false)
          .scrollable(false)
          .barPosition(BarPosition.End)
          .barHeight(88)
          .barBackgroundColor(Color.Transparent)
          .barBackgroundBlurStyle(BlurStyle.NONE)
          .hitTestBehavior(HitTestMode.Transparent)
        }
        .width(this.sheetCanGoBack() ? 52 : 0)
        .height(52)
        .margin({ right: this.sheetCanGoBack() ? 10 : 0 })
        .opacity(this.sheetCanGoBack() ? 1 : 0)
        .scale({
          x: this.sheetCanGoBack() ? 1 : 0.55,
          y: this.sheetCanGoBack() ? 1 : 0.55
        })
        .translate({ x: this.sheetCanGoBack() ? 0 : -14 })
        .hitTestBehavior(this.sheetCanGoBack() ? HitTestMode.Default : HitTestMode.None)
        .animation({ duration: 360, curve: curves.springMotion(0.34, 0.86) })

        if (this.sheetHasHeader()) {
          Column({ space: 3 }) {
            Text(this.sheetTitle())
              .fontSize(22)
              .fontWeight(600)
              .letterSpacing(0.2)
              .fontColor(Light.TEXT)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(this.sheetSubtitle())
              .fontSize(12)
              .lineHeight(17)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
          .margin({ right: 10 })
        } else {
          Blank()
        }
        // 承载层向外扩出阴影空间，避免原生材质阴影被 HdsTabs 自身边界裁切
        Stack({ alignContent: Alignment.Center }) {
          HdsTabs() {
            TabContent() {
            }
            .tabBar(this.SheetCloseTabBar())
          }
          .width(84)
          .height(88)
          .position({ x: -16, y: -18 })
          .vertical(false)
          .scrollable(false)
          .barPosition(BarPosition.End)
          .barHeight(88)
          .barBackgroundColor(Color.Transparent)
          .barBackgroundBlurStyle(BlurStyle.NONE)
          .hitTestBehavior(HitTestMode.Transparent)
        }
        .width(52)
        .height(52)
      }
      .width('100%')
      .padding({ left: 18, right: 18, top: 0 })
      .alignItems(VerticalAlign.Center)
      .margin({ bottom: 8 })

      if (this.notice.length > 0 && !this.accountWebVisible()) {
        Column() {
          this.StatusHint()
        }
        .width('100%')
        .padding({ left: 16, right: 16 })
      }
      if (this.sheet === 'model') {
        this.ModelSheetContent()
      } else if (this.sheet === 'permission') {
        this.PermissionSheetContent()
      } else if (this.sheet === 'commands') {
        this.CommandSheetContent()
      } else if (this.sheet === 'composer') {
        this.ComposerMenuSheetContent()
      } else if (this.sheet === 'goal' || this.sheet === 'sessionGoal') {
        this.HomeGoalSheetContent()
      } else if (this.sheet === 'files') {
        this.FilesSheetContent()
      } else if (this.sheet === 'settings') {
        this.SettingsSheetContent()
      } else if (this.sheet === 'new') {
        this.NewSessionSheetContent()
      } else if (this.sheet === 'workspace') {
        this.WorkspaceSheetContent()
      } else if (this.sheet === 'modelsettings' || this.sheet === 'addmodel') {
        this.ModelsSettingsStack()
      } else if (this.sheet === 'plugins') {
        this.SettingsPluginsContent()
      } else if (this.sheet === 'pairing') {
        this.PairingSheetContent()
      } else if (this.sheet === 'devicecontrol') {
        this.DeviceControlSheetContent()
      } else if (this.sheet === 'harmony') {
        this.HarmonySheetContent()
      } else if (this.sheet === 'workspaceSessions') {
        this.WorkspaceSessionsContent()
      } else if (this.sheet === 'account') {
        this.AccountSheetStack()
      }
      if (this.modelsAddBottomActive() || this.modelDefaultBottomActive()) {
        this.ModelFlowActionButton()
      } else if (this.sheet === 'permission' && this.permissionTarget === 'default'
        && this.snap.connected && !this.permissionConfirmOpen
        && this.permissionOptionsFor('default').length > 0) {
        this.PermissionDefaultButton()
      } else if (this.permissionConfirmOpen && (this.sheet === 'permission' || this.sheet === 'new')) {
        this.PermissionConfirmButtonBar()
      } else if (this.sheet === 'workspace') {
        this.WorkspaceActionButton()
      } else if (this.sheet === 'new' && !this.permissionConfirmOpen) {
        this.NewSessionBottomActions()
      } else if (this.sheet === 'pairing') {
        this.PairingActionButton()
      } else if (this.sheet === 'devicecontrol') {
        this.DeviceControlActionButton()
      } else if (this.sheet === 'harmony') {
        this.HarmonyActionButton()
      } else if (this.sheet === 'settings' && this.settingsTab === 'diagnostics'
        && this.diagnosticsPage.length === 0) {
        this.DiagnosticsActionButton()
      } else if (this.sheet === 'settings' && this.settingsTab === 'general'
        && this.generalItemKey.length > 0) {
        this.GeneralItemActionButton()
      } else if (this.sheet === 'settings' && this.settingsTab === 'general') {
        this.GeneralRefreshButton()
      }
    }
    .width('100%')
    .height('100%')
    .padding({ bottom: 4 + this.bottomInset })
    .alignItems(HorizontalAlign.Center)
    .hitTestBehavior(this.sheetInputLocked ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)
  }

  // ───────────────────────── 主机选择浮层 ─────────────────────────

  @Builder
  HostActionTabBar() {
    Column() {
      Button() {
        Row({ space: 8 }) {
          if (this.hostsChecking || this.connectBusy) {
            LoadingProgress()
              .width(18)
              .height(18)
              .color(Color.White)
          }
          Text(this.hostsChecking ? '正在检测在线主机…' : '检测在线并连接')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(Color.White)
        }
        .height('100%')
        .alignItems(VerticalAlign.Center)
        .justifyContent(FlexAlign.Center)
      }
        .height(50)
        .width('100%')
        .padding(0)
        .backgroundColor(Color.Transparent)
        .systemMaterial(actionButtonMaterial(this.systemAccentTint()))
        .enabled(!this.hostsChecking && !this.connectBusy)
        .opacity(!this.hostsChecking && !this.connectBusy ? 1 : 0.65)
        .onClick(() => {
          this.detectHosts(true).catch((_err: Object) => {});
        })
    }
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 6 })
    .justifyContent(FlexAlign.Center)
  }

  @Builder
  HostActionButton() {
    HdsTabs() {
      TabContent() {
      }
      .tabBar(this.HostActionTabBar())
    }
    .width('100%')
    .height(72)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(72)
    .barBackgroundColor(Color.Transparent)
    .barBackgroundBlurStyle(BlurStyle.NONE)
  }

  @Builder
  HostPickerCloseTabBar() {
    Column() {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.xmark'))
          .fontSize(16)
          .fontWeight(FontWeight.Bold)
          .fontColor([Light.ICON])
      }
      .width(40)
      .height(40)
      .backgroundColor(this.materialSupported ? Color.Transparent : Light.TILE_BG)
      .systemMaterial(tintedMaterial('thick', true, Light.GLASS_BORDER, true,
        topControlLightColor(this.nativeDark)))
      .border({ width: this.materialSupported ? 0 : 0.5, color: Light.TILE_BORDER })
      .accessibilityText('关闭主机选择')
      .responseRegion({ x: -6, y: -6, width: 52, height: 52 })
      .onClick(() => {
        this.hostPickerOpen = false;
      })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  HostPickerLayer() {
    Column({ space: 10 }) {
      Row()
        .width(32)
        .height(4)
        .borderRadius(2)
        .backgroundColor(Light.TEXT_TERTIARY)
        .opacity(0.45)
        .margin({ top: 8 })

      Row({ space: 10 }) {
        Column({ space: 3 }) {
          Text('选择主机')
            .fontSize(22)
            .fontWeight(600)
            .letterSpacing(0.2)
            .fontColor(Light.TEXT)
          Text('只显示已配对的远端主机，切换后接管对应会话')
            .fontSize(12)
            .lineHeight(17)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        // 承载层向外扩出阴影空间，避免原生材质阴影被 HdsTabs 自身边界裁切
        Stack({ alignContent: Alignment.Center }) {
          HdsTabs() {
            TabContent() {
            }
            .tabBar(this.HostPickerCloseTabBar())
          }
          .width(84)
          .height(88)
          .position({ x: -16, y: -18 })
          .vertical(false)
          .scrollable(false)
          .barPosition(BarPosition.End)
          .barHeight(88)
          .barBackgroundColor(Color.Transparent)
          .barBackgroundBlurStyle(BlurStyle.NONE)
          .hitTestBehavior(HitTestMode.Transparent)
        }
        .width(52)
        .height(52)
      }
      .width('100%')
      .padding({ left: 18, right: 18, top: 0 })
      .alignItems(VerticalAlign.Center)
      .margin({ bottom: 8 })

      if (this.hostsError.length > 0) {
        Row({ space: 8 }) {
          SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
            .fontSize(15)
            .fontColor([Light.DANGER])
          Text(this.hostsError)
            .fontSize(12)
            .lineHeight(18)
            .fontColor(Light.DANGER)
            .layoutWeight(1)
        }
        .width('100%')
        .padding({ left: 16, right: 16 })
        .alignItems(VerticalAlign.Top)
      }
      if (this.hostsError.length === 0) {
        this.StatusHint()
      }

      Scroll() {
        Column({ space: 12 }) {
          Column() {
            this.HostRow(LOCAL_HOST_ID, this.localName, '', 'online', this.hosts.length === 0)
            ForEach(this.hosts, (host: MobileHostInfo, index: number) => {
              this.HostRow(host.id, host.name, host.provider, host.status,
                index === this.hosts.length - 1)
            }, (host: MobileHostInfo) => `pick:${host.id}`)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .clip(true)
          .backgroundColor(Light.SURFACE_ELEVATED)
          .border({ width: 0.8, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })

          if (this.hosts.length === 0 && this.hostsLoading) {
            Text('正在读取已配对主机…')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_TERTIARY)
              .width('100%')
              .padding({ left: 4, right: 4 })
          }

          Row({ space: 8 }) {
            Button('刷新主机')
              .fontSize(13)
              .fontWeight(500)
              .fontColor(Light.TEXT)
              .height(40)
              .layoutWeight(1)
              .backgroundColor(Light.TILE_BG)
              .border({ width: 0.5, color: Light.TILE_BORDER })
              .borderRadius(RADIUS_PILL)
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
              .onClick(() => {
                this.loadHosts().catch((_err: Object) => {});
              })
            Button('重新连接')
              .fontSize(13)
              .fontWeight(600)
              .fontColor(Light.ACCENT)
              .height(40)
              .layoutWeight(1)
              .backgroundColor(Light.ACCENT_SOFT)
              .borderRadius(RADIUS_PILL)
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
              .onClick(() => {
                this.startOrRefresh(true).catch((_err: Object) => {});
              })
          }
          .width('100%')

          Button() {
            Row({ space: 6 }) {
              SymbolGlyph($r('sys.symbol.plus'))
                .fontSize(13)
                .fontColor([Light.ACCENT])
              Text('新增主机')
                .fontSize(13)
                .fontWeight(600)
                .fontColor(Light.ACCENT)
            }
            .alignItems(VerticalAlign.Center)
            .justifyContent(FlexAlign.Center)
          }
            .height(42)
            .width('100%')
            .backgroundColor(Light.ACCENT_SOFT)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onClick(() => {
              this.hostPickerOpen = false;
              this.openPairingSheet();
            })
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 2, bottom: 16 })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
      .scrollBar(BarState.Off)

      this.HostActionButton()
    }
    .width('100%')
    .height('100%')
    .padding({ bottom: 4 + this.bottomInset })
    .alignItems(HorizontalAlign.Center)
  }
  @Builder
  RootTabsStack(dark: boolean) {
    Stack({ alignContent: Alignment.Bottom }) {
    HdsTabs({ controller: this.hdsTabs, index: this.currentTabIndex() }) {
      TabContent() {
        this.HomeTab()
      }
      .clip(false)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.house_fill'))
          .fontColor([tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.house_fill'))
          .fontColor([tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '首页'))

      TabContent() {
        this.SessionsTab()
      }
      .clip(false)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.message_fill'))
          .fontColor([tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.message_fill'))
          .fontColor([tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '会话'))

      TabContent() {
        this.TasksTab()
      }
      .clip(false)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.list_bullet_square_fill'))
          .fontColor([tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.list_bullet_square_fill'))
          .fontColor([tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '任务'))

      TabContent() {
        this.MeTab()
      }
      .clip(false)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.person_fill'))
          .fontColor([tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.person_fill'))
          .fontColor([tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '我的'))
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
    .barOverlap(true)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(this.rootKeyboardOpen ? 0 : 56)
    .barFloatingStyle(this.rootKeyboardOpen ? undefined : {
      barBottomMargin: 28,
      adaptToHandedness: true,
      lightColor: dark ? '#808080' : '#FFFFFF',
      systemMaterialEffect: {
        materialType: hdsMaterial.MaterialType.IMMERSIVE,
        materialLevel: hdsMaterial.MaterialLevel.ADAPTIVE
      }
    })
    .onChange((index: number) => {
      const programmatic: boolean = this.tabSwitchProgrammatic;
      const fromTabBar: boolean = Date.now() - this.lastTabBarTouchAt < 400;
      const prevTab: string = this.tab;
      this.tabSwitchProgrammatic = false;
      this.tab = tabFromIndex(index);
      if (this.tab === TAB_ME && prevTab !== TAB_ME) {
        this.refreshAccountHeader();
      }
      /* 页签栏自身的点按/滑动已由旁听层处理；内容区横滑翻页时补一次触觉反馈。 */
      if (!programmatic && !fromTabBar) {
        this.tabScrubHaptic();
      }
    })
    if (!this.rootKeyboardOpen) {
      Row()
        .width('100%')
        .height(110)
        .backgroundColor(Color.Transparent)
        /* 仅被动旁听，不消费事件：HdsTabs 原生点击、长按滑动和切换动画照常工作。 */
        .hitTestBehavior(HitTestMode.Transparent)
        .onTouch((event: TouchEvent) => {
          this.onTabBarTouchObserve(event);
        })
    }
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .onAreaChange((_oldArea: Area, newArea: Area) => {
      this.tabBarMonitorWidth = Number(newArea.width);
    })
  }

  private rootTabsThemes(): boolean[] {
    return [this.tabsThemeDark];
  }

  /** 应用氛围背景：根页与消息页各自持有一份，消息页滑入时可完整盖住原页面，保持视觉连续。 */
  build() {
    Stack() {
      // 氛围背景层：铺满含状态栏与手势条的整块窗口，为 HDS 标题栏/悬浮页签提供可透视内容
      AmbientBackdrop(this.nativeDark)

      Column() {
        HdsNavigation(this.hdsStack) {
          Stack() {
            // 仅主题切换时重建 HdsTabs；进出会话由导航栈保留列表及滚动位置。
            ForEach(this.rootTabsThemes(), (dark: boolean) => {
              this.RootTabsStack(dark)
            }, (dark: boolean): string => dark ? 'root-tabs-dark' : 'root-tabs-light')
          }
          .width(LayoutPolicy.matchParent)
          .height(LayoutPolicy.matchParent)
          .clip(false)
        }
        .width(LayoutPolicy.matchParent)
        .height(LayoutPolicy.matchParent)
        .clip(false)
        .mode(NavigationMode.Stack)
        .hideBackButton(true)
        .hideTitleBar(true, false)
        .hideToolBar(true)
        .titleMode(HdsNavigationTitleMode.MINI)
        .bindToScrollable([this.homeScroller, this.sessionsScroller, this.tasksScroller, this.meScroller])
        .navDestination(this.ConversationDestination)
      }
      .width(LayoutPolicy.matchParent)
      .height(LayoutPolicy.matchParent)
      .clip(false)
      .backgroundColor(Color.Transparent)

      // 功能浮层自带页面内蒙层（配合 enableOutsideInteractive: true 避免弹出瞬间被连续点击误关）
      if (this.featureSheetVisible) {
        Row()
          .width(LayoutPolicy.matchParent)
          .height(LayoutPolicy.matchParent)
          .backgroundColor(this.nativeDark ? '#66000000' : '#33000000')
          .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
          .transition(TransitionEffect.OPACITY.animation({ duration: 200, curve: Curve.EaseOut }))
          .onClick((): void => {
            if (Date.now() - this.featureSheetShownAt < 420) {
              return;
            }
            this.closeSheet();
          })
      }

      /*
       * 弹层/半模态走系统接口（不铺内容区材质）：
       * API 26 + 应用级 UIMaterial.state=enable 时，bindSheet 自动获得材质、形变与流光；
       * systemMaterial 使用系统自适应沉浸材质（不写死档位，低透明度底色让浮层略实心），
       * 材质强度仍由系统沉浸光感配置决定；低版本返回 undefined 时回退系统默认背景。
       */
      Column()
        .width(1)
        .height(1)
        .position({ x: 0, y: 0 })
        .hitTestBehavior(HitTestMode.None)
        .bindSheet($$this.hostPickerOpen, this.HostPickerLayer(), {
          preferType: SheetType.BOTTOM,
          height: 600,
          dragBar: false,
          showClose: false,
          systemMaterial: this.sheetSystemMaterial(),
          onDisappear: () => {
            this.hostPickerOpen = false;
            this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);
          }
        })

      Column()
        .width(1)
        .height(1)
        .position({ x: 0, y: 0 })
        .hitTestBehavior(HitTestMode.None)
        .bindSheet($$this.featureSheetVisible, this.FeatureSheetLayer(), {
          preferType: SheetType.BOTTOM,
          // 模型与权限选择占满原键盘区域，文字编辑面板仍需避让输入法。
          keyboardAvoidMode: this.sheet === 'model' || this.sheet === 'permission'
            ? SheetKeyboardAvoidMode.NONE : SheetKeyboardAvoidMode.TRANSLATE_AND_SCROLL,
          height: this.sheet === 'settings' && (this.settingsTab === 'theme' || this.settingsTab === 'style')
            ? 384
            : (this.sheet === 'composer'
              ? 566
              : ((this.sheet === 'goal' || this.sheet === 'sessionGoal') ? 420 : (this.accountWebVisible() ? 760 : 620))),
          dragBar: false,
          showClose: false,
          systemMaterial: this.sheetSystemMaterial(),
          // 关闭系统蒙层（否则连续点击的第二下会落在刚出现的蒙层上把浮窗立刻点掉），
          // 改由页面内蒙层接管：短时间防误触 + 点击空白处关闭，下滑/返回键仍走系统自然手势。
          enableOutsideInteractive: true,
          onWillDisappear: (): void => { this.onFeatureSheetWillDisappear(); },
          onDisappear: () => { this.onFeatureSheetDisappear(); }
        })

      Column()
        .width(1)
        .height(1)
        .position({ x: 0, y: 0 })
        .hitTestBehavior(HitTestMode.None)
        .bindSheet($$this.aboutOpen, this.ProjectAboutSheet(), this.aboutSheetOptions())
    }
    .width(LayoutPolicy.matchParent)
    .height(LayoutPolicy.matchParent)
    .clip(false)
    .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .onAreaChange((_oldArea: Area, newArea: Area) => {
        const next: number = Number(newArea.width);
        if (next > 0 && Math.abs(next - this.shellWidth) > 0.5) {
          this.shellWidth = next;
        }
      })
  }
}
