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
import { LengthMetrics, SymbolGlyphModifier, uiMaterial, curves } from '@kit.ArkUI';
import {
  HdsNavigation,
  HdsNavigationTitleMode,
  HdsTabs,
  HdsTabsController,
  hdsMaterial,
  ScrollEffectType,
  BlurStrategy,
  TitleBarContentOptions,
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
  checkApiKeyDraft,
  checkBaseURL,
  checkModels,
  checkProtocol,
  checkRoute,
  deriveKeyRef,
  emptyAccountOverview,
  formatAccountBalance,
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
  PendingChoice,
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
  UiStyle
} from 'platform';
import type { PickedFile, PickedFolder } from 'platform';
import { MobileHostClient } from './MobileHostClient';
import type { MobileHostInfo } from './MobileHostClient';
import { permissionWebGlyph, WebUiGlyph, WebUiIcon } from './WebUiIcon';
import { MarkdownView } from './MarkdownView';
import { AboutPanel } from '../view/AboutPanel';

const TAB_HOME: string = 'home';
const TAB_SESSIONS: string = 'sessions';
const TAB_TASKS: string = 'tasks';
const TAB_ME: string = 'me';
/** @Builder 参数不使用空串（ArkUI 对空串实参的行为不可靠）；选择本地时用该哨兵再归一为 '' */
const LOCAL_HOST_ID: string = '__local__';
/** 会话页顶部控件的系统跟手光晕色：深色用中性灰、浅色用白，贴近原生标题栏按钮的淡淡反馈。 */
function topControlLightColor(dark: boolean): string {
  return dark ? '#808080' : '#FFFFFF';
}
/** 会话/归档切换段的选中滑块材质；未选中项返回 undefined 不挂材质。 */
function sessionSegmentMaterial(active: boolean, dark: boolean): uiMaterial.ImmersiveMaterial | undefined {
  if (!active) {
    return undefined;
  }
  return tintedMaterial('thick', true, dark ? '#80000000' : '#CCFFFFFF', true, topControlLightColor(dark));
}

/** 对话列表展示条目：把同一轮里被 Host 分成多段的助手输出收拢成一张卡 */
interface ConversationEntry {
  id: string;
  /** 'user' | 'assistant' | 'item'（item = 目标/任务/子代理等独立后续条目） */
  role: string;
  at: number;
  model: string;
  body: string;
  reasoning: string;
  streaming: boolean;
  tools: TrajectoryItem[];
  errors: string;
  item: TrajectoryItem;
  /** ForEach 键（含内容摘要；构建条目时算一次，避免每次渲染重复哈希全文） */
  key: string;
}

/** 模型选择列表按提供商分组 */
interface ModelProviderGroup {
  key: string;
  label: string;
  models: ModelOption[];
}

let NATIVE_DARK: boolean = false;
const EFFORT_STAR_IDS: number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19
];
const EFFORT_TRACK_HEIGHT: number = 28;
const EFFORT_THUMB_SIZE: number = 36;
const EFFORT_STAR_CYCLE_MS: number = 1500;
/** 最高档先展示“使用额度消耗更快”的停留时长，随后墨汁晕染回模型名与箭头。 */
const EFFORT_HINT_DELAY_MS: number = 1700;
/** 悬浮输入卡承载层顶部为阴影留出的透明空间，不计入列表占位高度。 */
const COMPOSER_SHADOW_TOP_ROOM: number = 14;
/** 会话页顶部悬浮控件承载层上下为系统材质阴影预留的透明空间。 */
const SESSIONS_HEADER_SHADOW_ROOM: number = 22;

class EffortStarSpec {
  size: number = 2;
  yRatio: number = 0;
  offset: number = 0;
  twinkle: number = 0;

  constructor(size: number, yRatio: number, offset: number, twinkle: number) {
    this.size = size;
    this.yRatio = yRatio;
    this.offset = offset;
    this.twinkle = twinkle;
  }
}

function effortStarHash(index: number, salt: number): number {
  const raw: number = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

/** 预生成 20 颗星尘的尺寸/纵向位置/相位，逐帧只做轻量坐标与透明度计算。 */
function buildEffortStarSpecs(): EffortStarSpec[] {
  const out: EffortStarSpec[] = [];
  for (let i: number = 0; i < EFFORT_STAR_IDS.length; i++) {
    out.push(new EffortStarSpec(
      2 + effortStarHash(i, 2.17) * 2.4,
      effortStarHash(i, 1.31),
      i / EFFORT_STAR_IDS.length,
      i * 0.41
    ));
  }
  return out;
}

const EFFORT_STAR_SPECS: EffortStarSpec[] = buildEffortStarSpecs();

/** 统一交互与圆角 token：避免各页面按压缩放和圆角取值各自漂移。 */
const PRESS_SCALE_SMALL: number = 0.96;
const PRESS_SCALE_ROW: number = 0.98;
const RADIUS_CARD: number = 22;
const RADIUS_TILE: number = 16;
const RADIUS_PILL: number = 14;

/**
 * 原生界面主题色板：明亮/暗黑两套，由主题模式解析后的 NATIVE_DARK 实时取值。
 * 暗黑模式使用纯黑 OLED 背景（#000000）+ 中性深灰表面，避免蓝灰/藏青色调。
 */
class Light {
  static get BG(): string { return NATIVE_DARK ? '#000000' : '#F4F5F8'; }
  static get SURFACE(): string { return NATIVE_DARK ? '#14151A' : '#FFFFFF'; }
  static get SURFACE_ALT(): string { return NATIVE_DARK ? '#1D1F26' : '#F3F5F9'; }
  static get ACCENT(): string { return NATIVE_DARK ? '#7AA7FF' : '#2A5CE6'; }
  static get ACCENT_DARK(): string { return NATIVE_DARK ? '#4F7FE0' : '#1E46BE'; }
  static get BUBBLE(): string { return NATIVE_DARK ? '#2F5BD8' : '#2A5CE6'; }
  static get ACCENT_SOFT(): string { return NATIVE_DARK ? '#182130' : '#EDF2FA'; }
  static get ON_ACCENT(): string { return NATIVE_DARK ? '#0B1220' : '#FFFFFF'; }
  static get PRESS_BG(): string { return NATIVE_DARK ? '#14FFFFFF' : '#0D000000'; }
  static get ACCENT_SOFT_2(): string { return NATIVE_DARK ? '#12161E' : '#F6F8FC'; }
  static get TEXT(): string { return NATIVE_DARK ? '#F4F5F7' : '#12151B'; }
  static get TEXT_SECONDARY(): string { return NATIVE_DARK ? '#A0A6B2' : '#5B6475'; }
  static get TEXT_TERTIARY(): string { return NATIVE_DARK ? '#8A91A0' : '#687184'; }
  static get BORDER(): string { return NATIVE_DARK ? '#262832' : '#E7EAF0'; }
  static get DIVIDER(): string { return NATIVE_DARK ? '#1F2129' : '#EEF1F5'; }
  static get SUCCESS(): string { return NATIVE_DARK ? '#57C99A' : '#1F7A4A'; }
  static get SUCCESS_SOFT(): string { return NATIVE_DARK ? '#12291F' : '#EAF6EF'; }
  static get WARNING(): string { return NATIVE_DARK ? '#F2A45E' : '#A85310'; }
  static get WARNING_SOFT(): string { return NATIVE_DARK ? '#2B2116' : '#FFF4E8'; }
  static get WARNING_BORDER(): string { return NATIVE_DARK ? '#3E3021' : '#F3DDC4'; }
  static get DANGER(): string { return NATIVE_DARK ? '#FF7A70' : '#C03424'; }
  static get DANGER_SOFT(): string { return NATIVE_DARK ? '#2B1716' : '#FCEEEC'; }
  static get SHADOW(): string { return NATIVE_DARK ? '#4D000000' : '#120F172A'; }
  static get SHADOW_SOFT(): string { return NATIVE_DARK ? '#26000000' : '#0A0F172A'; }
  static get BACKDROP(): string { return NATIVE_DARK ? '#99000000' : '#40182431'; }
  static get CARD(): string { return NATIVE_DARK ? '#E616171C' : '#F2FFFFFF'; }
  static get CARD_BORDER(): string { return NATIVE_DARK ? '#26FFFFFF' : '#E6FFFFFF'; }
  static get CARD_STRONG(): string { return NATIVE_DARK ? '#EB1A1C22' : '#F7FFFFFF'; }
  static get TOOLBAR_BG(): string { return NATIVE_DARK ? '#CC1B1D24' : '#EBFFFFFF'; }
  static get TRACK_BG(): string { return NATIVE_DARK ? '#1A1C22' : '#E9ECF2'; }
  static get TILE_BG(): string { return NATIVE_DARK ? '#1E2028' : '#F2F4F8'; }
  static get PILL_BG(): string { return NATIVE_DARK ? '#2A2D37' : '#FFFFFF'; }
  static get TILE_BORDER(): string { return NATIVE_DARK ? '#2B2E3A' : '#E7EBF2'; }
  static get AVATAR_BG(): string { return NATIVE_DARK ? '#2A2D35' : '#E9EBEF'; }
  static get AVATAR_FG(): string { return NATIVE_DARK ? '#A0A6B2' : '#7B8391'; }
  static get ICON(): string { return NATIVE_DARK ? '#C3C9D4' : '#4E5766'; }
  static get BRAND_GRAD_1(): string { return NATIVE_DARK ? '#1B1E26' : '#FFFFFF'; }
  static get BRAND_GRAD_2(): string { return NATIVE_DARK ? '#0F1116' : '#F1F6FF'; }
  static get HERO_INNER(): string { return NATIVE_DARK ? '#121317' : '#FFFFFF'; }
  static get HERO_GLOW(): string { return NATIVE_DARK ? '#22FFFFFF' : '#66FFFFFF'; }
  static get HERO_SHADOW(): string { return NATIVE_DARK ? '#66000000' : '#12415A8A'; }
  static get HERO_FLOAT_BG(): string { return NATIVE_DARK ? '#F2141416' : '#F7FFFFFF'; }
  static get HERO_FLOAT_SHADOW(): string { return NATIVE_DARK ? '#44000000' : '#12000000'; }
  static get SHADOW_CARD(): string { return NATIVE_DARK ? '#33000000' : '#100F172A'; }
  static get RING_1(): string { return NATIVE_DARK ? '#5B9BFF' : '#5B8CFF'; }
  static get RING_2(): string { return NATIVE_DARK ? '#A78BFA' : '#9C7CFF'; }
  static get RING_3(): string { return NATIVE_DARK ? '#FF9A76' : '#FFAE87'; }
  static get RING_LINE(): string { return NATIVE_DARK ? '#2C2C30' : '#D9E4FF'; }
  static get HERO_AURA_1(): string { return NATIVE_DARK ? '#14FFFFFF' : '#4DDCE8FF'; }
  static get HERO_AURA_2(): string { return NATIVE_DARK ? '#0DFFFFFF' : '#38EDE4FF'; }
  static get HERO_AURA_3(): string { return NATIVE_DARK ? '#0AFFFFFF' : '#2EFFE1D2'; }
  static get GRAD_1(): string { return NATIVE_DARK ? '#000000' : '#FAFBFD'; }
  static get GRAD_2(): string { return NATIVE_DARK ? '#000000' : '#F3F5FA'; }
  static get GRAD_3(): string { return NATIVE_DARK ? '#000000' : '#F6F7FB'; }
  static get GRAD_4(): string { return NATIVE_DARK ? '#000000' : '#FBF8F5'; }
  static get CIRCLE_1(): string { return NATIVE_DARK ? '#1E3E7DFF' : '#1F9CC5FF'; }
  static get CIRCLE_2(): string { return NATIVE_DARK ? '#14A78BFA' : '#18FFD3B8'; }
  static get CIRCLE_3(): string { return NATIVE_DARK ? '#1200A3FF' : '#149B7CFF'; }
  static get CIRCLE_4(): string { return NATIVE_DARK ? '#10FF9A76' : '#12F4A9A0'; }
  static get CIRCLE_1_END(): string { return NATIVE_DARK ? '#003E7DFF' : '#009CC5FF'; }
  static get CIRCLE_2_END(): string { return NATIVE_DARK ? '#00A78BFA' : '#00FFD3B8'; }
  static get CIRCLE_3_END(): string { return NATIVE_DARK ? '#0000A3FF' : '#009B7CFF'; }
  static get CIRCLE_4_END(): string { return NATIVE_DARK ? '#00FF9A76' : '#00F4A9A0'; }
  static get OVERLAY_1(): string { return NATIVE_DARK ? '#E6000000' : '#E6FFFFFF'; }
  static get OVERLAY_2(): string { return NATIVE_DARK ? '#99000000' : '#99FFFFFF'; }
  static get OVERLAY_3(): string { return NATIVE_DARK ? '#00000000' : '#00FFFFFF'; }
  static get SURFACE_ELEVATED(): string { return NATIVE_DARK ? '#181A21' : '#FFFFFF'; }
  static get FIELD_BG(): string { return NATIVE_DARK ? '#1F2129' : '#F5F7FB'; }
  static get HAIRLINE(): string { return NATIVE_DARK ? '#14FFFFFF' : '#0B0F172A'; }
  static get GLASS_FILL(): string { return NATIVE_DARK ? '#66000000' : '#80FFFFFF'; }
  static get SURFACE_MUTED(): string { return NATIVE_DARK ? '#222533' : '#F4F6FA'; }
  static get GLASS_BORDER(): string { return NATIVE_DARK ? '#33FFFFFF' : '#66FFFFFF'; }
  static get GLASS_SHADE(): string { return NATIVE_DARK ? '#4D000000' : '#4DFFFFFF'; }
  static get GLASS_THICK(): string { return NATIVE_DARK ? '#80000000' : '#99FFFFFF'; }
  static get ACCENT_BADGE_BG(): string { return NATIVE_DARK ? '#24365E' : '#E6EEFF'; }
  static get CONTROL_BORDER(): string { return NATIVE_DARK ? '#80FFFFFF' : '#80182431'; }
}
interface SessionGroup {
  cwd: string;
  label: string;
  sessions: SessionListItem[];
}

/** 会话分组列表的懒加载数据源：分组重建时统一通知 LazyForEach 刷新。 */
class SessionGroupDataSource implements IDataSource {
  private items: SessionGroup[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number {
    return this.items.length;
  }

  getData(index: number): SessionGroup {
    return this.items[index];
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (this.listeners.indexOf(listener) < 0) {
      this.listeners.push(listener);
    }
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener);
    if (index >= 0) {
      this.listeners.splice(index, 1);
    }
  }

  setData(items: SessionGroup[]): void {
    this.items = items;
    for (let i: number = 0; i < this.listeners.length; i++) {
      this.listeners[i].onDataReloaded();
    }
  }
}

interface FileTreeRow {
  node: FileNode;
  depth: number;
}

/**
 * 会话页顶部光场分组状态：左侧滑块/搜索共用灰光，按住左侧时让右侧蓝色按钮退出共享光场，
 * 避免灰光映射到强调蓝按钮。
 */
@Observed
class HeaderTopLightState {
  leftPressed: boolean = false;
}

/**
 * 首页输入卡光场分组状态：按压其他光感按钮时让发送键退出共享光场，
 * 避免灰白光晕映射到蓝色发送键；按压发送键时的蓝光可映照到其他按钮。
 */
@Observed
class HomeComposerLightState {
  otherPressed: boolean = false;
}

/**
 * 会话页新建会话按钮：同色系蓝光柔晕；左侧控件按压期间暂时不挂自定义 lightEffect，
 * 使自身保持纯蓝显示且不受左侧灰光串染。
 */
@Component
struct SessionAddButton {
  @ObjectLink lightState: HeaderTopLightState;
  @Prop accentTint: string = '';
  @Prop dark: boolean = false;
  onTap: () => void = () => {};

  private lightColor(): string {
    if (this.lightState.leftPressed) {
      return '';
    }
    return this.dark ? '#3B6FD8' : '#66A3FF';
  }

  build() {
    Button({ type: ButtonType.Circle }) {
      SymbolGlyph($r('sys.symbol.plus'))
        .fontSize(22)
        .fontColor([Color.White])
    }
    .width(44)
    .height(44)
    .backgroundColor($r('sys.color.brand'))
    .systemMaterial(tintedMaterial('thick', true, this.accentTint, true, this.lightColor()))
    .accessibilityText('新建会话')
    .onClick(() => {
      this.onTap();
    })
  }
}

/**
 * 首页输入卡发送按钮：与会话页新建会话按钮同一套蓝色光晕；
 * 其他光感按钮按压期间退出共享光场，避免灰白光晕映射到蓝色按钮。
 */
@Component
struct HomeSendButton {
  @ObjectLink lightState: HomeComposerLightState;
  @Prop accentTint: string = '';
  @Prop dark: boolean = false;
  @Prop canSend: boolean = false;
  onTap: () => void = () => {};

  private lightColor(): string {
    if (this.lightState.otherPressed) {
      return '';
    }
    return this.dark ? '#3B6FD8' : '#66A3FF';
  }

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
    .systemMaterial(tintedMaterial('thick', true, this.accentTint, true, this.lightColor()))
    .shadow({ radius: 12, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 4 })
    .accessibilityText('发送消息')
    .enabled(this.canSend)
    .opacity(this.canSend ? 1 : 0.35)
    .scale({ x: this.canSend ? 1 : 0.92, y: this.canSend ? 1 : 0.92 })
    .animation({ duration: 240, curve: curves.springMotion(0.34, 0.78) })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
    .responseRegion({ x: -3, y: -3, width: 46, height: 46 })
    .onClick(() => {
      this.onTap();
    })
  }
}

/**
 * 可点击行的按压反馈容器：把按压态与背景色动画收敛在独立小组件内，
 * 避免整页 @State 变更触发 MobileShell.build() 全量重走造成点击延迟或丢点。
 */
@Component
struct PressSurface {
  @Prop radius: number = 0;
  @Prop baseColor: string = '#00000000';
  @Prop weight: number = 0;
  onTap: () => void = () => {};
  onPress: (pressed: boolean) => void = (_pressed: boolean): void => {};
  @State private pressed: boolean = false;
  @BuilderParam content: () => void = this.emptyContent;

  @Builder
  emptyContent() {
  }

  build() {
    Row() {
      this.content()
    }
    .width('100%')
    .layoutWeight(this.weight)
    .alignItems(VerticalAlign.Center)
    .borderRadius(this.radius)
    .backgroundColor(this.pressed ? Light.PRESS_BG : this.baseColor)
    .animation({ duration: 140, curve: Curve.EaseOut })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => {
      this.onTap();
    })
    .onTouch((event: TouchEvent) => {
      if (event.type === TouchType.Down) {
        this.pressed = true;
        this.onPress(true);
      } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
        this.pressed = false;
        this.onPress(false);
      }
    })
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
  /** 底部系统避让高度（vp）；WebApp 已持有该读数，原生壳沿用同一安全区 */
  @Prop bottomInset: number = 0;
  /** 软键盘是否打开（由 WebApp 的 avoidAreaChange 同步）；打开时隐藏底部四页签 */
  @Prop keyboardOpen: boolean = false;
  /** 切换到另一套界面风格（由 WebApp 落盘并切换可见性） */
  onSwitchStyle: (style: string) => void = (_style: string): void => {};
  /** 通知宿主重新断言状态栏外观（明亮/暗黑主题切换后同步系统栏） */
  onNeedLightChrome: () => void = (): void => {};
  /** 打开宿主原生云同步/云备份面板 */
  onOpenCloudSync: () => void = (): void => {};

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

  @State private snap: HubSnapshot = SessionHub.shared().snapshot();
  /** API 26 沉浸光感可用（不可用时回退到渐变/模糊兜底样式） */
  @State private materialSupported: boolean = false;
  @State @Watch('onChromeLayoutChanged') private tab: string = TAB_HOME;
  @State @Watch('onChromeLayoutChanged') private detailOpen: boolean = false;
  /** 消息页容器横向位移：0 为完全展开，shellWidth 为位于屏幕右侧外；正文内部再反向一半形成画幕揭示视差。 */
  @State private detailShift: number = 440;
  /** 标题栏与消息页在进入/退出动画期间保持挂载，滑出完成后才卸载。 */
  @State private detailTitleVisible: boolean = false;
  /** 标题与副标题透明度：独立淡入淡出，不随位移动画抖动。 */
  @State private detailTitleIn: boolean = false;
  /** 返回按钮延迟到页面快到位时再快速淡入，关闭时最先淡出。 */
  @State private detailBackIn: boolean = false;
  @State private shellWidth: number = 440;
  private detailTitleAtOpen: boolean = false;
  private detailTitleEnterPending: boolean = false;
  private detailTitleEnterToken: number = 0;
  /** 展开/收起的思考与工具行（按条目/工具 id 记录）。 */
  @State private expandedReasons: string[] = [];
  @State private expandedTools: string[] = [];
  /** 会话详情是否停在底部；停在底部时新消息自动跟随，否则只提示有新内容。 */
  @State private detailAtBottom: boolean = true;
  @State private detailHasNew: boolean = false;
  /** 流式输出指示点的呼吸系数（0.28~1），由关键帧动画循环驱动。 */
  @State private streamDotPulse: number = 1;
  @State private draft: string = '';
  @State private sending: boolean = false;
  @State private notice: string = '';
  @State private sessionGroups: SessionGroup[] = [];
  private sessionGroupSource: SessionGroupDataSource = new SessionGroupDataSource();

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
  @State private homeStagedFiles: PickedFile[] = [];
  @State private homeAttachBusy: boolean = false;
  /** 首页下一条新会话的会话指令：计划模式与长期目标。 */
  @State private homePlanNext: boolean = false;
  @State private homeGoalNext: string = '';
  @State private homeGoalDraft: string = '';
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
  @State private generalPage: string = '';
  /** 通用设置浮窗内部二级页：'' = 分组项列表，非空 = 单个设置项的 key。 */
  @State private generalItemKey: string = '';
  @State private generalItemDraft: string = '';
  @State private generalItemSwitch: boolean = false;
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
  @State private sessionSearchOpen: boolean = false;
  @State private pendingArchivedIds: string[] = [];
  @State private pendingUnarchivedIds: string[] = [];
  @State private showArchived: boolean = false;
  /** 会话页各工作区分组的折叠状态 key（会话/归档分开记）。 */
  @State private collapsedGroupKeys: string[] = [];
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
    // 合并短时间内的多次快照通知（事件流/流式帧），按约一帧的节奏批量刷新 UI。
    this.pendingSnapshot = snapshot;
    if (this.snapshotFlushTimer >= 0) {
      return;
    }
    this.snapshotFlushTimer = setTimeout((): void => {
      this.snapshotFlushTimer = -1;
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
    }, 80);
  };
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
  private entriesReady: boolean = false;
  private cachedPending: PendingItem[] = [];
  private pendingReady: boolean = false;
  private detailScrollTimer: number = -1;
  /** 派生列表（运行中会话/插件/设置分组等）每次快照只计算一次。 */
  private snapshotVersion: number = 0;
  private groupsVersion: number = 0;
  private derivedReady: boolean = false;
  private derivedRunningSessions: SessionListItem[] = [];
  private derivedMainRunning: SessionListItem[] = [];
  private derivedSubagentSessions: SessionListItem[] = [];
  private derivedSubagentTrajectory: TrajectoryItem[] = [];
  private derivedVisiblePlugins: PluginItem[] = [];
  private derivedGeneralGroups: SettingGroup[] = [];
  @State private activeSessionCountValue: number = 0;
  @State private archivedSessionCountValue: number = 0;
  private openedGroupCacheKey: string = '';
  private openedGroupCache: SessionListItem[] = [];
  private fileTreeCache: FileTreeRow[] = [];
  private fileTreeVersion: number = -1;
  private lastGroupsSessions: SessionListItem[] | undefined = undefined;
  private lastGroupsArchived: string[] | undefined = undefined;
  private lastGroupsWorkspace: WorkspaceRow[] | undefined = undefined;
  private lastGroupsQuery: string = '';
  private lastGroupsOverride: string = '';
  private lastGroupsArchivedKey: string = '';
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
  private readAloud: ReadAloud = ReadAloud.sharedInstance();
  private readTimer: number = -1;
  private taskPollTimer: number = -1;
  /** 任务页空闲轮询降频计数：每 3 个周期（约 6 秒）刷新一次，运行中仍每 2 秒刷新。 */
  private taskPollIdleTick: number = 0;
  @State private featureSheetVisible: boolean = false;
  /** 刚弹出的一小段时间内锁住浮层内容，避免连续点击的第二下落到正在滑入的页面控件上 */
  @State private sheetInputLocked: boolean = false;
  private sheetInputTimer: number = -1;
  /** 首页输入浮层上一次布局高度（vp）：用于判断视口高度变化并驱动输入卡位置过渡。 */
  private homeOverlayHeight: number = 0;
  /** 首页输入卡顶部位置（vp）：绝对定位，显式动画过渡，避免随窗口 RESIZE 的原生布局动画抖动。 */
  @State private homeComposerY: number = -1;
  /** 首页纵向滚动偏移：让输入卡材质承载层跟着内容一起滚动。 */
  @State private homeScrollY: number = 0;
  @State private detailGoalHeight: number = 0;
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
    NATIVE_DARK = this.nativeDark;
    this.syncThemeModeLabel();
    this.materialSupported = immersiveMaterialSupported();
    BackgroundTransfer.init();
    this.backgroundTransferEnabled = BackgroundTransfer.enabled();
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
    AppStorage.setOrCreate<string>('dshNativeLaunchAction', '');
    if (id === 'new-session') {
      this.tab = TAB_HOME;
      this.detailOpen = false;
      this.notice = '';
      return;
    }
    if (id === 'open-session') {
      const sid: string = AppStorage.get<string>('dshNativeLaunchSessionId') ?? '';
      AppStorage.setOrCreate<string>('dshNativeLaunchSessionId', '');
      let target: SessionListItem | undefined = undefined;
      for (let i = 0; i < this.snap.sessions.length; i++) {
        if (this.snap.sessions[i].id === sid) {
          target = this.snap.sessions[i];
          break;
        }
      }
      if (target !== undefined) {
        this.openSession(target);
      } else {
        this.notice = '找不到对应会话';
      }
      return;
    }
    if (id === 'open-last-session') {
      let target: SessionListItem | undefined = undefined;
      const activeSid: string = AppStorage.get<string>('dshActiveSessionId') ?? '';
      let latestAt: number = -1;
      for (let i = 0; i < this.snap.sessions.length; i++) {
        const row: SessionListItem = this.snap.sessions[i];
        if (row.origin === 'subagent') {
          continue;
        }
        if (activeSid.length > 0 && row.id === activeSid) {
          target = row;
          break;
        }
        if (target === undefined || row.updatedAt > latestAt) {
          target = row;
          latestAt = row.updatedAt;
        }
      }
      if (target !== undefined) {
        this.openSession(target);
      } else {
        this.notice = '暂无最近会话';
      }
      return;
    }
    if (id === 'open-task-status') {
      this.showNativeTaskStatus();
      return;
    }
    if (id === 'stop-task') {
      const overrideSid: string = AppStorage.get<string>('dshNativeLaunchSessionId') ?? '';
      AppStorage.setOrCreate<string>('dshNativeLaunchSessionId', '');
      const sid: string = overrideSid.length > 0 ? overrideSid : this.snap.selectedSessionId;
      if (sid.length === 0) {
        this.notice = '当前没有可停止的任务';
        return;
      }
      this.hub.cancelTurn(sid).then((ok: boolean): void => {
        if (!ok) {
          const fresh = this.hub.snapshot();
          this.notice = fresh.lastError.length > 0 ? fresh.lastError : '停止任务失败';
        }
      }).catch((_err: Object): void => {
        this.notice = '停止任务失败';
      });
    }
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
    this.hub.unsubscribe(this.listener);
    if (this.snapshotFlushTimer >= 0) {
      clearTimeout(this.snapshotFlushTimer);
      this.snapshotFlushTimer = -1;
    }
    this.pendingSnapshot = undefined;
    if (this.detailScrollTimer >= 0) {
      clearTimeout(this.detailScrollTimer);
      this.detailScrollTimer = -1;
    }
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
        || this.runningSessions().length > 0 || this.subagentTrajectoryItems().length > 0;
      this.taskPollIdleTick++;
      if (!busy && this.taskPollIdleTick % 3 !== 0) {
        return;
      }
      this.hub.refreshSessions().catch((_err: Object): void => {});
    }, 2000);
  }

  private onShellBackTick(): void {
    if (!this.active) {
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
    this.stopReadAloud();
    this.detailOpen = false;
    this.notice = '';
  }

  private onNativeDarkChanged(): void {
    NATIVE_DARK = this.nativeDark;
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
    this.hub.resumeAfterForeground().then((): void => {
      if (this.detailOpen) {
        this.detailScrollKey = '';
        this.scrollConversationToBottom();
      }
    }).catch((_err: Object) => {});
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
  private tabBarIconColor(selected: boolean, dark: boolean): string {
    if (selected) {
      return dark ? '#317AF7' : '#0A59F7';
    }
    return dark ? '#99FFFFFF' : '#99000000';
  }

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

  private themePreferenceInSnapshot(snapshot: HubSnapshot): string {
    for (let i: number = 0; i < snapshot.settings.length; i++) {
      const items: SettingItem[] = snapshot.settings[i].items;
      for (let j: number = 0; j < items.length; j++) {
        if (items[j].key === 'ui-theme.preference') {
          return items[j].textValue;
        }
      }
    }
    return '';
  }

  /** Host 设置到达/更新时核对主题：WebUI 改了 Host 的 ui-theme.preference，ArkUI 跟随。 */
  private reconcileThemeFromHostSnapshot(snapshot: HubSnapshot): void {
    const hostMode: string = this.themePreferenceInSnapshot(snapshot);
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
      const hostMode: string = this.themePreferenceInSnapshot(this.hub.snapshot());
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

  private clockLabel(ms: number): string {
    if (ms <= 0) {
      return '';
    }
    const d: Date = new Date(ms);
    const hh: string = d.getHours() < 10 ? `0${d.getHours()}` : `${d.getHours()}`;
    const mm: string = d.getMinutes() < 10 ? `0${d.getMinutes()}` : `${d.getMinutes()}`;
    return `${hh}:${mm}`;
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
      this.setAccountBrowserLogin(false);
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
      this.setAccountBrowserLogin(false);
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
    this.setAccountBrowserLogin(false);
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
  private setAccountBrowserLogin(active: boolean): void {
    const current: boolean = AppStorage.get<boolean>(KEY_ACCOUNT_BROWSER_LOGIN) ?? false;
    if (current !== active) {
      AppStorage.setOrCreate<boolean>(KEY_ACCOUNT_BROWSER_LOGIN, active);
    }
  }

  private launchAccountSignInUrl(url: string): void {
    if (url.indexOf('https://') !== 0 && url.indexOf('http://') !== 0) {
      this.accountNote = '登录链接无效，请重新尝试';
      return;
    }
    this.accountNote = '';
    this.closeAccountWeb();
    this.setAccountBrowserLogin(true);
    openExternalUrl(url).then((ok: boolean): void => {
      if (!ok) {
        this.setAccountBrowserLogin(false);
        this.openAccountInApp(url, '系统浏览器打开失败，已切换到应用内登录');
      }
    }).catch((_err: Object): void => {
      this.setAccountBrowserLogin(false);
      this.openAccountInApp(url, '系统浏览器打开失败，已切换到应用内登录');
    });
  }

  /** 备用通道：在账号管理浮层内用 ArkWeb 完成授权，不依赖后台保活。 */
  private openAccountInApp(url: string, note: string): void {
    if (url.indexOf('https://') !== 0 && url.indexOf('http://') !== 0) {
      this.accountNote = '登录链接无效，请重新尝试';
      return;
    }
    this.setAccountBrowserLogin(false);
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
    this.setAccountBrowserLogin(false);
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

  private walletListText(wallets: AccountWallet[]): string {
    const parts: string[] = [];
    for (let i = 0; i < wallets.length; i++) {
      const wallet: AccountWallet = wallets[i];
      parts.push(formatAccountBalance(wallet.balance, wallet.currency));
    }
    return parts.join(' · ');
  }

  private rechargeBalanceText(): string {
    const text: string = this.walletListText(this.account.rechargeWallets);
    if (text.length > 0) {
      return text;
    }
    if (!this.account.balanceLoaded) {
      return this.accountLoading ? '读取中…' : '前往开放平台查看';
    }
    return '前往开放平台查看';
  }

  private bonusBalanceText(): string {
    const text: string = this.walletListText(this.account.bonusWallets);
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
      this.setAccountBrowserLogin(false);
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
      const item: SessionListItem | undefined = this.selectedSession();
      const title: string = item !== undefined ? this.sessionTitle(item) : '';
      if (AppStorage.get<string>('dshActiveSessionId') !== sid) {
        AppStorage.setOrCreate<string>('dshActiveSessionId', sid);
      }
      if (AppStorage.get<string>('dshActiveSessionTitle') !== title) {
        AppStorage.setOrCreate<string>('dshActiveSessionTitle', title);
      }
    } catch (_e) { /* ignore */ }
  }

  private headsetVoiceEnabled(json: string): boolean {
    if (json.length === 0) {
      return false;
    }
    try {
      const parsed: Record<string, Object> = JSON.parse(json) as Record<string, Object>;
      return parsed['enabled'] === true;
    } catch (_e) {
      return false;
    }
  }

  private headsetVoiceText(json: string): string {
    if (json.length === 0) {
      return '状态：已关闭';
    }
    try {
      const parsed: Record<string, Object> = JSON.parse(json) as Record<string, Object>;
      const error: string = typeof parsed['error'] === 'string' ? parsed['error'] as string : '';
      if (error.length > 0) {
        return error;
      }
      const phase: string = typeof parsed['phase'] === 'string' ? parsed['phase'] as string : '';
      const phaseLabels: Record<string, string> = {
        'disabled': '已关闭',
        'idle': '等待耳机键',
        'listening': '正在听写',
        'transcribing': '正在识别',
        'thinking': '正在执行',
        'speaking': '正在播报',
        'error': '异常'
      };
      const label: string = phaseLabels[phase] !== undefined ? phaseLabels[phase] : '已关闭';
      const title: string = typeof parsed['sessionTitle'] === 'string' ? parsed['sessionTitle'] as string : '';
      return title.length > 0 ? `${label} · 当前会话：${title}` : label;
    } catch (_e) {
      return '状态：已关闭';
    }
  }

  private toggleHeadsetVoice(on: boolean): void {
    try {
      HeadsetVoiceController.sharedInstance().toggle(on ? '1' : '0');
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
    }
  }

  /** 回到前台：补上后台期间跳过的快照更新（不重新订阅/不重建连接）。 */
  private onForegroundActiveChanged(): void {
    if (!this.appForegroundActive) {
      if (this.snapshotFlushTimer >= 0) {
        clearTimeout(this.snapshotFlushTimer);
        this.snapshotFlushTimer = -1;
      }
      this.pendingSnapshot = undefined;
      this.snapshotDirty = true;
      return;
    }
    if (!this.active) {
      return;
    }
    this.flushSnapshotNow();
  }

  /** 立即消费最新 Hub 快照（取消尚未触发的节流定时器）。 */
  private flushSnapshotNow(): void {
    if (this.snapshotFlushTimer >= 0) {
      clearTimeout(this.snapshotFlushTimer);
      this.snapshotFlushTimer = -1;
    }
    this.pendingSnapshot = undefined;
    this.snapshotDirty = false;
    this.applySnapshot(this.hub.snapshot());
  }

  /**
   * HDS 在页签切换 / 进出详情后会按系统外观重写状态栏图标（系统深色时变白）；
   * 等本帧 HDS 布局完成后再让宿主把明亮状态栏（深色图标）补回来。
   */
  private onChromeLayoutChanged(): void {
    this.syncDetailTitleAnimation();
    setTimeout(() => {
      this.onNeedLightChrome();
    }, 120);
    setTimeout(() => {
      this.onNeedLightChrome();
    }, 450);
  }

  /**
   * 仿系统设置子页面转场：
   * - 消息页容器从右向左滑入（位移 C），旧页同弹簧进度向左让位（最大约 0.2W）；
   * - 消息页正文在容器内部反向平移 -C/2 并被容器左边缘裁剪，滑入初期先露出页面中部，随容器展开回正；
   * - 标题栏随消息页容器一起位移，标题与副标题独立做透明度淡入淡出（与系统设置子页一致，无回弹）；
   *   返回与右侧按钮延迟到页面快到位时快速淡入，关闭时最先淡出。
   */
  private syncDetailTitleAnimation(): void {
    if (!this.detailOpen) {
      this.onDetailTitleClosed();
      return;
    }
    if (this.detailTitleVisible && (this.detailTitleAtOpen || this.detailTitleEnterPending)) {
      return;
    }
    const token: number = ++this.detailTitleEnterToken;
    this.detailTitleVisible = true;
    this.detailTitleEnterPending = true;
    this.detailTitleAtOpen = false;
    this.detailTitleIn = false;
    this.detailBackIn = false;
    this.detailShift = this.shellWidth;
    setTimeout(() => {
      if (token !== this.detailTitleEnterToken || !this.detailOpen) {
        return;
      }
      this.detailTitleEnterPending = false;
      this.detailTitleAtOpen = true;
      this.getUIContext().animateTo({ duration: 340, curve: curves.springMotion(0.34, 1) }, (): void => {
        this.detailShift = 0;
      });
      this.detailTitleIn = true;
      setTimeout((): void => {
        if (token !== this.detailTitleEnterToken || !this.detailOpen) {
          return;
        }
        this.detailBackIn = true;
      }, 220);
    }, 16);
  }

  private onDetailTitleClosed(): void {
    this.detailTitleEnterPending = false;
    this.detailTitleIn = false;
    this.detailBackIn = false;
    if (!this.detailTitleVisible) {
      this.detailTitleAtOpen = false;
      this.detailShift = this.shellWidth;
      return;
    }
    const token: number = ++this.detailTitleEnterToken;
    this.detailTitleAtOpen = false;
    if (this.detailShift !== this.shellWidth) {
      this.getUIContext().animateTo({
        duration: 340,
        curve: curves.springMotion(0.34, 1),
        onFinish: (): void => {
          if (token !== this.detailTitleEnterToken || this.detailOpen) {
            return;
          }
          this.detailTitleVisible = false;
        }
      }, (): void => {
        this.detailShift = this.shellWidth;
      });
    } else {
      this.detailTitleVisible = false;
    }
  }

  /** 位移统一钳制在静止位右侧，避免任何曲线过冲把页面/标题栏带回弹。 */
  private detailSlideOffset(): number {
    return Math.max(0, this.detailShift);
  }

  private detailTitleOffset(): number {
    return this.detailSlideOffset();
  }

  private detailProgress(): number {
    const width: number = Math.max(1, this.shellWidth);
    return Math.max(0, Math.min(1, 1 - this.detailSlideOffset() / width));
  }

  private detailBackOpacity(): number {
    return this.detailBackIn ? 1 : 0;
  }

  /** 旧页与消息页共用同一条弹簧进度，避免两条动画曲线不同步造成复位发顿。 */
  private detailRootOffset(): number {
    return -this.shellWidth * 0.2 * this.detailProgress();
  }

  private onLaunchUrlChanged(): void {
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
    if (!this.active) {
      // 非激活期间主机变了：下次显示时按新主机重连
      this.connectedKey = '';
      return;
    }
    this.startOrRefresh(false);
  }

  private applySnapshot(snapshot: HubSnapshot): void {
    const selectionChanged: boolean = snapshot.selectedSessionId !== this.lastSelectedSession;
    this.entriesReady = false;
    this.pendingReady = false;
    this.derivedReady = false;
    this.snapshotVersion++;
    this.snap = snapshot;
    this.publishActiveSession(snapshot);
    this.rebuildGroups(snapshot.sessions, snapshot.archivedSessionIds);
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
    if (this.detailOpen) {
      const key: string = `${snapshot.selectedSessionId}:${snapshot.trajectory.length}`;
      if (key !== this.detailScrollKey) {
        this.detailScrollKey = key;
        if (this.detailAtBottom) {
          this.scrollConversationToBottom();
        } else {
          this.detailHasNew = true;
        }
      }
    }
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

  private scrollConversationToBottomNow(): void {
    this.detailAtBottom = true;
    this.detailHasNew = false;
    this.scrollConversationToBottom();
  }

  /** 输入浮层占位高度：扣除承载层顶部为阴影预留的透明区，保持列表末尾位置不变。 */
  private detailComposerContentHeight(): number {
    return Math.max(0, this.detailComposerHeight - COMPOSER_SHADOW_TOP_ROOM);
  }

  /** 打开会话与收到新消息时滚动到最新一条（历史记录从旧到新，打开即见当前进度）。 */
  private scrollConversationToBottom(): void {
    if (this.detailScrollTimer >= 0) {
      clearTimeout(this.detailScrollTimer);
      this.detailScrollTimer = -1;
    }
    this.detailScrollTimer = setTimeout((): void => {
      this.detailScrollTimer = -1;
      if (!this.detailOpen) {
        return;
      }
      const total: number = this.conversationEntries().length + this.pendingForSelected().length;
      if (total <= 0) {
        return;
      }
      try {
        // total 是尾部留白占位项的下标：滚到占位项底部，最新消息才会完整停在输入浮层上方
        this.detailScroller.scrollToIndex(total, false, ScrollAlign.END);
      } catch (e) { /* 列表尚未挂载时忽略，下一次快照会再试 */ }
    }, 160);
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
        this.cachedPermissionOptions = this.permissionOptionsFromCache(cached.permissionOptions);
      }
      if (this.snap.permissionDefaultOptions.length === 0 && this.cachedPermissionDefaultOptions.length === 0) {
        this.cachedPermissionDefaultOptions = this.permissionOptionsFromCache(cached.permissionDefaultOptions);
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
      permissionOptions: this.cachedPermissionOptionsForDisk(this.cachedPermissionOptions),
      permissionDefaultOptions: this.cachedPermissionOptionsForDisk(this.cachedPermissionDefaultOptions)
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

  private permissionOptionsFromCache(list: CachedPermissionOption[] | undefined): PermissionOption[] {
    const result: PermissionOption[] = [];
    if (list === undefined) {
      return result;
    }
    for (let i: number = 0; i < list.length; i++) {
      const one: CachedPermissionOption = list[i];
      result.push({ value: one.value, name: one.name, description: one.description });
    }
    return result;
  }

  private cachedPermissionOptionsForDisk(list: PermissionOption[]): CachedPermissionOption[] {
    const result: CachedPermissionOption[] = [];
    for (let i: number = 0; i < list.length; i++) {
      const one: PermissionOption = list[i];
      result.push({ value: one.value, name: one.name, description: one.description });
    }
    return result;
  }

  private samePermissionOptionList(a: PermissionOption[], b: PermissionOption[]): boolean {
    if (a.length !== b.length) {
      return false;
    }
    for (let i: number = 0; i < a.length; i++) {
      if (a[i].value !== b[i].value || a[i].name !== b[i].name
        || a[i].description !== b[i].description) {
        return false;
      }
    }
    return true;
  }

  /** Host 快照给出权限目录后回写本地缓存；离线/启动阶段空目录不覆盖已有缓存。 */
  private cachePermissionCatalogFromSnapshot(snapshot: HubSnapshot): void {
    let changed: boolean = false;
    if (snapshot.permissionOptions.length > 0
      && !this.samePermissionOptionList(snapshot.permissionOptions, this.cachedPermissionOptions)) {
      this.cachedPermissionOptions = snapshot.permissionOptions.slice();
      changed = true;
    }
    if (snapshot.permissionDefaultOptions.length > 0
      && !this.samePermissionOptionList(snapshot.permissionDefaultOptions, this.cachedPermissionDefaultOptions)) {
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

  private isSubagentSession(item: SessionListItem): boolean {
    return item.origin === 'subagent' || item.parentSessionId.length > 0;
  }

  private pathKey(path: string): string {
    let out: string = path;
    while (out.length > 1 && (out.charAt(out.length - 1) === '/' || out.charAt(out.length - 1) === '\\')) {
      out = out.substring(0, out.length - 1);
    }
    return out;
  }

  private workspaceTitleFor(path: string): string {
    const tail: string = this.workspaceTail(path);
    return tail.length > 0 ? tail : (path.length > 0 ? path : '未分组工作区');
  }

  private findOrCreateGroup(groups: SessionGroup[], cwd: string, title: string): SessionGroup {
    const key: string = this.pathKey(cwd);
    for (let i = 0; i < groups.length; i++) {
      if (this.pathKey(groups[i].cwd) === key) {
        return groups[i];
      }
    }
    const created: SessionGroup = {
      cwd: cwd,
      label: title.length > 0 ? title : this.workspaceTitleFor(cwd),
      sessions: []
    };
    groups.push(created);
    return created;
  }

  private rebuildGroups(sessions: SessionListItem[], archivedIds: string[]): void {
    const overrideKey: string = `${this.pendingArchivedIds.join(',')}|${this.pendingUnarchivedIds.join(',')}`;
    const archivedKey: string = archivedIds.join('|');
    if (this.lastGroupsSessions === sessions && this.lastGroupsArchived === archivedIds
      && this.lastGroupsWorkspace === this.snap.workspaceRows
      && this.lastGroupsQuery === this.sessionQuery
      && this.lastGroupsOverride === overrideKey
      && this.lastGroupsArchivedKey === archivedKey) {
      return;
    }
    this.lastGroupsSessions = sessions;
    this.lastGroupsArchived = archivedIds;
    this.lastGroupsWorkspace = this.snap.workspaceRows;
    this.lastGroupsQuery = this.sessionQuery;
    this.lastGroupsOverride = overrideKey;
    this.lastGroupsArchivedKey = archivedKey;
    const activeGroups: SessionGroup[] = [];
    const archivedGroups: SessionGroup[] = [];
    const query: string = this.sessionQuery.trim().toLowerCase();
    // 原生工作区注册表锚定分组：每个工作区目录一组，空工作区也如实显示 0 个会话
    if (query.length === 0) {
      for (let i = 0; i < this.snap.workspaceRows.length; i++) {
        const row: WorkspaceRow = this.snap.workspaceRows[i];
        const existingKey: string = this.pathKey(row.path);
        let exists: boolean = false;
        for (let j = 0; j < activeGroups.length; j++) {
          if (this.pathKey(activeGroups[j].cwd) === existingKey) {
            exists = true;
            break;
          }
        }
        if (!exists) {
          activeGroups.push({
            cwd: row.path,
            label: row.title.length > 0 ? row.title : this.workspaceTitleFor(row.path),
            sessions: []
          });
        }
      }
    }
    for (let i = 0; i < sessions.length; i++) {
      const item: SessionListItem = sessions[i];
      // 子智能体会话归任务页，不作为工作区普通会话重复显示
      if (this.isSubagentSession(item)) {
        continue;
      }
      const listedArchived: boolean = archivedIds.indexOf(item.id) >= 0;
      const isArchived: boolean = this.pendingArchivedIds.indexOf(item.id) >= 0
        ? true
        : (this.pendingUnarchivedIds.indexOf(item.id) >= 0 ? false : listedArchived);
      if (query.length > 0) {
        const haystack: string = `${this.sessionTitle(item)} ${item.cwd}`.toLowerCase();
        if (haystack.indexOf(query) < 0) {
          continue;
        }
      }
      const groups: SessionGroup[] = isArchived ? archivedGroups : activeGroups;
      const cwd: string = item.cwd.length > 0 ? item.cwd : '';
      const group: SessionGroup = this.findOrCreateGroup(groups, cwd, '');
      group.sessions.push(item);
    }
    if (query.length > 0) {
      for (let i = activeGroups.length - 1; i >= 0; i--) {
        if (activeGroups[i].sessions.length === 0) {
          activeGroups.splice(i, 1);
        }
      }
      for (let i = archivedGroups.length - 1; i >= 0; i--) {
        if (archivedGroups[i].sessions.length === 0) {
          archivedGroups.splice(i, 1);
        }
      }
    }
    let activeCount: number = 0;
    for (let i = 0; i < activeGroups.length; i++) {
      activeCount += activeGroups[i].sessions.length;
    }
    let archivedCount: number = 0;
    for (let i = 0; i < archivedGroups.length; i++) {
      archivedCount += archivedGroups[i].sessions.length;
    }
    this.activeSessionCountValue = activeCount;
    this.archivedSessionCountValue = archivedCount;
    this.sessionGroups = activeGroups;
    this.archivedGroups = archivedGroups;
    // LazyForEach 只绑定单一数据源：按当前分段（会话/归档）同步可见分组，切换分段时由 setShowArchived 刷新。
    this.sessionGroupSource.setData(this.showArchived ? archivedGroups : activeGroups);
    this.groupsVersion++;
  }

  private onSessionQueryChanged(): void {
    this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
  }

  private sessionSearching(): boolean {
    return this.sessionQuery.trim().length > 0;
  }

  private setShowArchived(value: boolean): void {
    if (this.showArchived === value) {
      return;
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
    const hub: SessionHub = this.hub;
    await hub.disconnect();
    if (generation !== this.connectGeneration) {
      return;
    }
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

  private hostIdValue(id: string): string {
    return id === LOCAL_HOST_ID ? '' : id;
  }

  private isActiveHost(id: string): boolean {
    return this.hostIdValue(id) === this.activeHostId;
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
    const targetId: string = this.hostIdValue(id);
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
            this.hostsError = `主机「${name}」当前离线（${this.hostStatusLabel(onlineStatus)}）`;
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

  private openSession(item: SessionListItem, fromTasks: boolean = false): void {
    this.stopReadAloud();
    this.detailOpen = true;
    this.detailScrollKey = '';
    this.detailAtBottom = true;
    this.detailHasNew = false;
    this.tab = fromTasks ? TAB_TASKS : TAB_SESSIONS;
    this.notice = '';
    if (this.featureSheetVisible) {
      this.sheetDismissing = true;
    }
    this.featureSheetVisible = false;
    this.resetSheetState();
    this.hub.selectSession(item.id).then((): void => {
      // commandsFor 在 selectSession 内异步拉取命令目录后才有值，稍等再读目标
      setTimeout((): void => {
        if (this.snap.selectedSessionId === item.id) {
          this.hub.refreshGoal().catch((_err: Object) => {});
        }
      }, 700);
    }).catch((_err: Object) => {});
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
      this.tab = TAB_SESSIONS;
      this.detailOpen = true;
    } finally {
      this.creatingSession = false;
    }
  }

  private workspaceTail(path: string): string {
    if (path.length === 0) {
      return '';
    }
    let end: number = path.length;
    while (end > 0 && (path.charAt(end - 1) === '/' || path.charAt(end - 1) === '\\')) {
      end--;
    }
    let start: number = end;
    while (start > 0) {
      const ch: string = path.charAt(start - 1);
      if (ch === '/' || ch === '\\') {
        break;
      }
      start--;
    }
    return path.substring(start, end);
  }

  /** 从本端 host-ready.json 读取沙箱默认工作区（AppStorage 未及时发布时的兜底） */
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
      ? this.pathKey(localPath) : '';
    for (let i = 0; i < this.snap.workspaceRows.length; i++) {
      const row: WorkspaceRow = this.snap.workspaceRows[i];
      if (localKey.length > 0 && this.pathKey(row.path) === localKey) {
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
    const fallbackName: string = this.workspaceTail(this.selectedWorkspacePath);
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
        this.cachedWorkspaceName = row.title.length > 0 ? row.title : this.workspaceTail(row.path);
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
      this.cachedWorkspaceName = this.workspaceTail(path);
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
        title = this.sessionTitle(this.snap.sessions[i]);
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

  private async sendDraft(): Promise<void> {
    const text: string = this.draft.trim();
    if (text.length === 0 || this.sending) {
      return;
    }
    if (this.snap.selectedSessionId.length === 0) {
      await this.newSession();
      if (this.snap.selectedSessionId.length === 0) {
        return;
      }
    }
    this.sending = true;
    this.notice = '';
    const command: CommandCandidate | undefined = this.findCommandForText(text);
    if (command !== undefined) {
      const note: ActionNotice = await this.hub.executeCommand(text);
      this.sending = false;
      const err: string = this.actionError(note, ['command.executed']);
      if (err.length > 0) {
        this.notice = `命令执行失败：${err}`;
      } else {
        this.draft = '';
      }
      return;
    }
    const ok: boolean = await this.hub.sendPrompt(text);
    this.sending = false;
    if (ok) {
      this.draft = '';
    } else if (this.hub.promptWasQueuedOffline()) {
      // 已进入离线待发队列：清空草稿，避免再点发送重复入队
      this.draft = '';
      const fresh: HubSnapshot = this.hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '当前离线：已加入待发队列，连接恢复后自动发送';
    } else {
      const fresh: HubSnapshot = this.hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '发送失败';
    }
  }

  private async quickSend(): Promise<void> {
    const text: string = this.draft.trim();
    const hasFiles: boolean = this.homeStagedFiles.length > 0;
    if ((text.length === 0 && !hasFiles) || this.sending) {
      return;
    }
    this.sending = true;
    this.notice = '';
    const workspaceReady: boolean = await this.prepareWorkspaceForNewSession();
    if (!workspaceReady) {
      this.sending = false;
      return;
    }
    const pendingPreset: string = this.newPermissionPreset;
    const id: string | undefined = await this.hub.createSession();
    if (id === undefined) {
      this.sending = false;
      const fresh: HubSnapshot = this.hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '新建会话失败';
      return;
    }
    if (pendingPreset.length > 0) {
      this.newPermissionPreset = '';
    }
    if (this.currentModelProvider.length > 0 && this.currentModelId.length > 0) {
      await this.hub.selectSessionModel(this.currentModelProvider, this.currentModelId, this.currentModelEffort);
    }
    if (pendingPreset.length > 0) {
      // 直接把首页所选权限补给刚创建的会话，再发送首条消息，避免首轮沿用全局默认
      const pNote: ActionNotice = await this.hub.setSessionPermission(pendingPreset);
      const pErr: string = this.actionError(pNote, ['permission.session.set']);
      if (pErr.length > 0) {
        this.sending = false;
        this.notice = `设置新会话权限失败：${pErr}`;
        return;
      }
      this.optimisticSessionPermissionPreset = pendingPreset;
      this.optimisticSessionPermissionActive = true;
    }
    if (this.homeGoalNext.trim().length > 0) {
      const goalText: string = this.homeGoalNext.trim();
      const goalNote: ActionNotice = await this.hub.createGoal(goalText);
      let goalErr: string = this.actionError(goalNote, ['goal.created']);
      if (goalErr.length > 0) {
        const cmdNote: ActionNotice = await this.hub.executeCommand(`/goal ${goalText}`);
        goalErr = this.actionError(cmdNote, ['command.executed']);
        if (goalErr.length === 0) {
          this.hub.refreshGoal().catch((_err: Object) => {});
        }
      }
      if (goalErr.length > 0) {
        this.sending = false;
        this.notice = `设置目标失败：${goalErr}`;
        return;
      }
      this.homeGoalNext = '';
    }
    if (this.homePlanNext) {
      const planNote: ActionNotice = await this.hub.executeCommand('/plan');
      const planErr: string = this.actionError(planNote, ['command.executed']);
      if (planErr.length > 0) {
        this.sending = false;
        this.notice = `开启计划模式失败：${planErr}`;
        return;
      }
      this.homePlanNext = false;
    }
    const remaining: PickedFile[] = this.homeStagedFiles.slice();
    for (let i = 0; i < remaining.length; i++) {
      const file: PickedFile = remaining[i];
      const outcome: AttachOutcome = await this.hub.attachLocalFile(file.name, file.base64,
        file.bytes, file.mediaType);
      if (!outcome.ok) {
        this.homeStagedFiles = remaining.slice(i);
        this.sending = false;
        this.notice = `附件「${file.name}」添加失败：${outcome.reason}`;
        return;
      }
      this.homeStagedFiles = remaining.slice(i + 1);
    }
    const promptText: string = text.length > 0 ? text : '请查看附件';
    const ok: boolean = await this.hub.sendPrompt(promptText);
    this.sending = false;
    if (ok) {
      this.draft = '';
      this.homeStagedFiles = [];
      this.homeGoalNext = '';
      this.homePlanNext = false;
      this.tab = TAB_SESSIONS;
      this.detailOpen = true;
    } else {
      const fresh: HubSnapshot = this.hub.snapshot();
      this.notice = fresh.lastError.length > 0 ? fresh.lastError : '发送失败';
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

  private answerPending(item: PendingItem, choiceId: string): void {
    const selected: string[] = [choiceId];
    this.hub.answerQuestion(item.id, selected, '').catch((_err: Object) => {});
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
  }

  private closeSheet(): void {
    if (this.featureSheetVisible) {
      this.sheetDismissing = true;
    }
    this.featureSheetVisible = false;
    this.resetSheetState();
  }

  private resetSheetState(): void {
    this.clearSheetInputLock();
    this.closeAccountWeb();
    this.accountWebPresent = false;
    this.setAccountBrowserLogin(false);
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

  /** 关于浮层：与 Web 壳同源的底部半模态，中/大两档停靠，材质交给系统决定强度。 */
  private aboutSheetOptions(): SheetOptions {
    return {
      preferType: SheetType.BOTTOM,
      height: 560,
      detents: [SheetSize.MEDIUM, SheetSize.LARGE],
      dragBar: false,
      showClose: false,
      systemMaterial: this.sheetSystemMaterial(),
      onDisappear: (): void => { this.onAboutDisappear(); }
    };
  }

  /** 当前运行的 dsh 核心版本：core 目录名（与 Web 壳关于页同口径）。 */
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

  /** 设置页最后一项 → 专门的关于浮层；关闭后留在设置页。 */
  private openAboutFromSettings(): void {
    this.closeSheet();
    this.aboutOpen = true;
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
    if (this.sheet === 'goal') {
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
      return '选择云同步、悬浮球或后台与隐私';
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
    if (this.sheet === 'goal') {
      return '设定新会话要持续推进的长期目标';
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
          return this.generalItemLabel(item);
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
        return this.generalGroupLabel(this.generalPage);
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
    if (this.sheet === 'addmodel' || this.sheet === 'goal' || this.accountWebVisible()) {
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
    if (this.sheet === 'goal') {
      this.sheet = 'composer';
      this.startComposerReveal();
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

  private actionError(note: ActionNotice, okCodes: string[]): string {
    for (let i = 0; i < okCodes.length; i++) {
      if (note.code === okCodes[i]) {
        return '';
      }
    }
    const reason: string = note.params['reason'] ?? '';
    if (reason.length > 0) {
      return reason;
    }
    return note.code;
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
      return this.optimisticDefaultEffort.length > 0 ? this.effortDisplayName(this.optimisticDefaultEffort) : '';
    }
    if (this.cachedModelActive) {
      return this.cachedModelEffort.length > 0 ? this.effortDisplayName(this.cachedModelEffort) : '';
    }
    const def = this.snap.defaultSelection;
    return def !== undefined && def.effort.length > 0 ? this.effortDisplayName(def.effort) : '';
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

  private modelProviderGroups(): ModelProviderGroup[] {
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
  private effortDisplayName(effort: string): string {
    const key: string = effort.trim().toLowerCase();
    if (key === 'off' || key === 'none') {
      return 'Off';
    }
    if (key === 'minimal') {
      return 'Minimal';
    }
    if (key === 'low' || key === 'light') {
      return 'Light';
    }
    if (key === 'medium') {
      return 'Medium';
    }
    if (key === 'high') {
      return 'High';
    }
    if (key === 'xhigh' || key === 'extra-high' || key === 'extra_high' || key === 'extrahigh') {
      return 'Extra High';
    }
    if (key === 'max') {
      return 'Max';
    }
    if (key === 'ultra') {
      return 'Ultra';
    }
    return effort.length > 0 ? effort.charAt(0).toUpperCase() + effort.substring(1) : '—';
  }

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
        this.effortTimeHaptic();
      });
    } catch (err) {
      this.effortTimeHaptic();
    }
  }

  private effortTimeHaptic(): void {
    try {
      const effect: vibrator.VibrateTime = { type: 'time', duration: 40 };
      vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {});
    } catch (err) { /* 无马达或触感关闭时静默 */ }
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
      const err: string = this.actionError(note, ['model.selected']);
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
    const err: string = this.actionError(note, ['permission.session.set']);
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
    this.ensureDerived();
    return this.derivedGeneralGroups;
  }

  /** 手机端通用设置过滤：已在「主题/模型设置/权限」提供的项，以及内部 onboarding 状态不再重复展示。 */
  private generalSettingVisible(key: string): boolean {
    if (key === 'ui-theme.preference' || key === 'ui-settings.enabled') {
      return false;
    }
    return !key.startsWith('agent-default-model.') && !key.startsWith('permission.')
      && !key.startsWith('ui-settings-account.') && !key.startsWith('ui-onboarding.');
  }

  private phoneGeneralGroups(groups: SettingGroup[]): SettingGroup[] {
    const projected: SettingGroup[] = projectGeneralGroups(groups);
    const out: SettingGroup[] = [];
    for (let i = 0; i < projected.length; i++) {
      const group: SettingGroup = projected[i];
      const items: SettingItem[] = [];
      for (let j = 0; j < group.items.length; j++) {
        const item: SettingItem = group.items[j];
        if (this.generalSettingVisible(item.key)) {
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

  private generalGroupIconKind(title: string): string {
    if (title === 'ui-theme') {
      return 'general:ui-theme';
    }
    if (title === 'locale') {
      return 'general:locale';
    }
    if (title === 'ui-conversation') {
      return 'general:ui-conversation';
    }
    if (title === 'ui-chat') {
      return 'general:ui-chat';
    }
    return 'general';
  }

  private generalGroupLabel(title: string): string {
    if (title === 'ui-theme') {
      return '字体与显示';
    }
    if (title === 'locale') {
      return '区域格式';
    }
    if (title === 'ui-conversation') {
      return '会话交互';
    }
    if (title === 'ui-chat') {
      return '聊天显示';
    }
    return title;
  }

  private generalGroupSummary(title: string): string {
    if (title === 'ui-theme') {
      return '字号、代码与终端字体';
    }
    if (title === 'locale') {
      return '区域与语言偏好';
    }
    if (title === 'ui-conversation') {
      return '忙碌发送与上传并发';
    }
    if (title === 'ui-chat') {
      return '消息展示、折叠与链接打开';
    }
    if (title === '其他已修改项') {
      return '用户改过的其它 Host 设置';
    }
    return 'Host 通用设置分组';
  }

  private generalPageTitle(): string {
    return this.generalPage.length > 0 ? this.generalGroupLabel(this.generalPage) : '通用设置';
  }

  private generalPageSubtitle(): string {
    return this.generalPage.length > 0 ? this.generalGroupSummary(this.generalPage) : 'Host 通用设置';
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

  private generalItemLabel(item: SettingItem): string {
    if (item.key === 'ui-theme.fontSize') {
      return '界面字号';
    }
    if (item.key === 'ui-theme.codeFontSize') {
      return '代码字号';
    }
    if (item.key === 'ui-theme.terminalFontSize') {
      return '终端字号';
    }
    if (item.key === 'ui-theme.textFontFamily') {
      return '正文字体';
    }
    if (item.key === 'ui-theme.codeFontFamily') {
      return '代码字体';
    }
    if (item.key === 'ui-theme.terminalFontFamily') {
      return '终端字体';
    }
    if (item.key === 'locale.preference') {
      return '区域偏好';
    }
    if (item.key === 'ui-conversation.busyEnter') {
      return '忙碌时发送方式';
    }
    if (item.key === 'ui-conversation.maxConcurrentFileUploads') {
      return '并发上传文件数';
    }
    if (item.key === 'ui-chat.transcriptView') {
      return '对话显示密度';
    }
    if (item.key === 'ui-chat.collapseTiming') {
      return '自动折叠工具输出';
    }
    if (item.key === 'ui-chat.foldedReplies') {
      return '回复折叠方式';
    }
    if (item.key === 'ui-chat.performanceUsage') {
      return '运行用量显示';
    }
    if (item.key === 'ui-chat.linkOpening') {
      return '链接打开方式';
    }
    return item.label;
  }

  /** 去掉 hint 里的「Host 设置项 key」，只保留对用户有意义的说明。 */
  private generalItemHint(item: SettingItem): string {
    if (item.key === 'locale.preference') {
      return '语言区域代码，例如 zh-CN';
    }
    let hint: string = item.hint.replace(`Host 设置项 ${item.key}`, '').trim();
    while (hint.length > 0) {
      const tail: string = hint.substring(hint.length - 1);
      if (tail === ';' || tail === '；' || tail === ',' || tail === '，' || tail === ' ') {
        hint = hint.substring(0, hint.length - 1).trim();
      } else {
        break;
      }
    }
    return hint;
  }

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

  private generalItemSummary(item: SettingItem): string {
    if (item.kind === SettingKind.TOGGLE) {
      return item.boolValue ? '已开启' : '已关闭';
    }
    if (item.kind === SettingKind.CHOICE) {
      for (let i = 0; i < item.choices.length; i++) {
        const choice: SettingChoice = item.choices[i];
        if (choice.value === item.textValue) {
          return choice.label.length > 0 ? choice.label : choice.value;
        }
      }
      for (let i = 0; i < item.options.length; i++) {
        if (item.options[i] === item.textValue) {
          return item.options[i];
        }
      }
      return item.textValue.length > 0 ? item.textValue : '未设置';
    }
    return item.textValue.length > 0 ? item.textValue : '未设置';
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
    this.draft = `${cmd.name} `;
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

  private homeComposerHasExtras(): boolean {
    return this.homeStagedFiles.length > 0 || this.homePlanNext || this.homeGoalNext.length > 0;
  }

  /** 首页输入卡 + 元信息工具条的占位高度，供内容区保持原有排布。 */
  private homeComposerBlockHeight(): number {
    return this.homeComposerHasExtras() ? 290 : 244;
  }

  private homeCanSend(): boolean {
    return (this.draft.trim().length > 0 || this.homeStagedFiles.length > 0)
      && !this.sending && this.snap.phase === HubPhase.LIVE;
  }

  private homeStagedMeta(file: PickedFile): string {
    const kind: string = file.mediaType.indexOf('image/') === 0 ? '图片' : '文件';
    if (file.bytes < 1024) {
      return `${kind} · ${file.bytes} B`;
    }
    if (file.bytes < 1024 * 1024) {
      return `${kind} · ${Math.round(file.bytes / 1024)} KB`;
    }
    return `${kind} · ${(file.bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  private isImageStaged(file: PickedFile): boolean {
    return file.mediaType.indexOf('image/') === 0;
  }

  private addHomeStaged(picked: PickedFile): void {
    const next: PickedFile[] = this.homeStagedFiles.slice();
    next.push(picked);
    this.getUIContext().animateTo({ curve: curves.springMotion(0.34, 0.86) }, (): void => {
      this.homeStagedFiles = next;
    });
    this.notice = `已添加「${picked.name}」`;
  }

  private removeHomeStaged(index: number): void {
    if (index < 0 || index >= this.homeStagedFiles.length) {
      return;
    }
    const next: PickedFile[] = this.homeStagedFiles.slice();
    next.splice(index, 1);
    this.getUIContext().animateTo({ duration: 240, curve: Curve.EaseOut }, (): void => {
      this.homeStagedFiles = next;
    });
  }

  private async pickHomeStaged(kind: string): Promise<void> {
    if (this.homeAttachBusy) {
      return;
    }
    this.closeSheet();
    this.homeAttachBusy = true;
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
      if (picked.outcome === PickOutcome.CANCELLED) {
        return;
      }
      if (picked.outcome === PickOutcome.TOO_LARGE || picked.outcome === PickOutcome.FAILED) {
        this.notice = picked.reason.length > 0 ? picked.reason : '选择失败';
        return;
      }
      this.addHomeStaged(picked);
    } catch (e) {
      this.notice = '添加内容失败';
    } finally {
      this.homeAttachBusy = false;
    }
  }

  private toggleHomePlanNext(): void {
    const next: boolean = !this.homePlanNext;
    this.homePlanNext = next;
    this.closeSheet();
    this.notice = next ? '已开启计划模式：新会话会先规划再执行' : '已关闭计划模式';
  }

  private openHomeGoalEditor(): void {
    this.homeGoalDraft = this.homeGoalNext;
    this.sheet = 'goal';
  }

  private submitHomeGoal(): void {
    const text: string = this.homeGoalDraft.trim();
    if (text.length === 0) {
      return;
    }
    this.homeGoalNext = text;
    this.homeGoalDraft = '';
    this.closeSheet();
    this.notice = `已设定目标「${text}」，发送后生效`;
  }

  private clearHomeGoal(): void {
    this.homeGoalNext = '';
    this.homeGoalDraft = '';
  }

  private async togglePlan(): Promise<void> {
    if (this.snap.selectedSessionId.length === 0) {
      this.notice = '请先选择一个会话';
      return;
    }
    const note: ActionNotice = await this.hub.executeCommand('/plan');
    const err: string = this.actionError(note, ['command.executed']);
    if (err.length > 0) {
      this.notice = `切换计划模式失败：${err}`;
    }
  }

  private async addAttachment(): Promise<void> {
    if (this.attachBusy) {
      return;
    }
    if (this.snap.selectedSessionId.length === 0) {
      this.notice = '请先选择一个会话再添加附件';
      return;
    }
    this.attachBusy = true;
    try {
      const picked: PickedFile = await pickDocument(getContext(this) as common.UIAbilityContext);
      if (picked.outcome === PickOutcome.CANCELLED) {
        return;
      }
      if (picked.outcome === PickOutcome.TOO_LARGE || picked.outcome === PickOutcome.FAILED) {
        this.notice = picked.reason.length > 0 ? picked.reason : '选择文件失败';
        return;
      }
      const outcome: AttachOutcome = await this.hub.attachLocalFile(picked.name, picked.base64,
        picked.bytes, picked.mediaType);
      if (!outcome.ok) {
        this.notice = `附件「${picked.name}」添加失败：${outcome.reason}`;
      }
    } catch (e) {
      this.notice = '添加附件失败';
    } finally {
      this.attachBusy = false;
    }
  }

  /** 系统相机拍照入会话（F3，无需 CAMERA 权限）；与附件共用同一上传链路。 */
  private async addPhoto(): Promise<void> {
    if (this.attachBusy) {
      return;
    }
    if (this.snap.selectedSessionId.length === 0) {
      this.notice = '请先选择一个会话再拍照';
      return;
    }
    this.attachBusy = true;
    try {
      const picked: PickedFile = await takePhoto(getContext(this) as common.UIAbilityContext);
      if (picked.outcome === PickOutcome.CANCELLED) {
        return;
      }
      if (picked.outcome === PickOutcome.TOO_LARGE || picked.outcome === PickOutcome.FAILED) {
        this.notice = picked.reason.length > 0 ? picked.reason : '拍照失败';
        return;
      }
      const outcome: AttachOutcome = await this.hub.attachLocalFile(picked.name, picked.base64,
        picked.bytes, picked.mediaType);
      if (!outcome.ok) {
        this.notice = `照片「${picked.name}」添加失败：${outcome.reason}`;
      }
    } catch (e) {
      this.notice = '拍照失败';
    } finally {
      this.attachBusy = false;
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

  private newConversationEntry(id: string, role: string, at: number, item: TrajectoryItem): ConversationEntry {
    return {
      id: id,
      role: role,
      at: at,
      model: '',
      body: '',
      reasoning: '',
      streaming: false,
      tools: [],
      errors: '',
      item: item,
      key: ''
    };
  }

  private joinConversationText(previous: string, next: string): string {
    if (previous.length === 0) {
      return next;
    }
    if (next.length === 0 || previous === next) {
      return previous;
    }
    return previous + '\n\n' + next;
  }

  /**
   * ForEach 键：同一轮助手卡 id 固定（assistant:<首条记录 id>），新增工具结果或最终回答时
   * 只有条目内容变化而 id 不变；若键只看 id，ArkUI 会复用旧节点导致界面停在“运行中”。
   * 把可变的正文/思考/错误/流式状态与工具状态一起纳入哈希，内容推进时键随之变化。
   */
  private conversationEntryKey(entry: ConversationEntry): string {
    return entry.key.length > 0 ? entry.key : this.conversationEntryHash(entry);
  }

  private conversationEntryHash(entry: ConversationEntry): string {
    let raw: string = entry.role + '|' + entry.body + '|' + entry.reasoning + '|' + entry.errors
      + '|' + (entry.streaming ? '1' : '0');
    for (let i = 0; i < entry.tools.length; i++) {
      const tool: TrajectoryItem = entry.tools[i];
      raw += '|' + tool.id + ':' + tool.toolState + ':' + tool.toolArgs + ':' + tool.toolOutput;
    }
    if (entry.item !== undefined) {
      raw += '|' + entry.item.id + ':' + entry.item.title + ':' + entry.item.progress + ':' + entry.item.body;
    }
    let hash: number = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      hash ^= raw.charCodeAt(i);
      hash = (hash * 16777619) >>> 0;
    }
    return entry.id + '#' + hash.toString(16);
  }

  private conversationEntryHasContent(entry: ConversationEntry): boolean {
    return entry.body.length > 0 || entry.reasoning.length > 0
      || entry.tools.length > 0 || entry.errors.length > 0 || entry.streaming;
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
    for (let i = 0; i < this.snap.trajectory.length; i++) {
      const item: TrajectoryItem = this.snap.trajectory[i];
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
          if (this.conversationEntryHasContent(current)) {
            out.push(current);
          }
          current = undefined;
        }
        const entry: ConversationEntry = this.newConversationEntry(`user:${item.id}`, 'user', item.at, item);
        entry.body = item.body;
        out.push(entry);
        continue;
      }
      if (item.kind === TrajectoryKind.MESSAGE || item.kind === TrajectoryKind.REASONING
        || item.kind === TrajectoryKind.TOOL || item.kind === TrajectoryKind.ERROR) {
        if (current === undefined) {
          current = this.newConversationEntry(`assistant:${item.id}`, 'assistant', item.at, item);
        }
        if (item.at > current.at) {
          current.at = item.at;
        }
        if (item.kind === TrajectoryKind.MESSAGE) {
          if (item.reasoning.length > 0) {
            current.reasoning = this.joinConversationText(current.reasoning, item.reasoning);
          }
          if (item.body.length > 0) {
            current.body = this.joinConversationText(current.body, item.body);
          }
          if (item.model.length > 0 && current.model.length === 0) {
            current.model = item.model;
          }
          if (item.streaming) {
            current.streaming = true;
          }
        } else if (item.kind === TrajectoryKind.REASONING) {
          current.reasoning = this.joinConversationText(current.reasoning, item.body);
        } else if (item.kind === TrajectoryKind.TOOL) {
          current.tools.push(item);
        } else {
          current.errors = this.joinConversationText(current.errors,
            item.body.length > 0 ? item.body : '执行出错');
        }
        continue;
      }
      if (current !== undefined) {
        if (this.conversationEntryHasContent(current)) {
          out.push(current);
        }
        current = undefined;
      }
      const standalone: ConversationEntry = this.newConversationEntry(`item:${item.id}`, 'item', item.at, item);
      standalone.item = item;
      out.push(standalone);
    }
    if (current !== undefined && this.conversationEntryHasContent(current)) {
      out.push(current);
    }
    for (let i = 0; i < out.length; i++) {
      out[i].key = this.conversationEntryHash(out[i]);
    }
    this.cachedEntries = out;
    this.entriesReady = true;
    return out;
  }

  private selectedSession(): SessionListItem | undefined {
    for (let i = 0; i < this.snap.sessions.length; i++) {
      if (this.snap.sessions[i].id === this.snap.selectedSessionId) {
        return this.snap.sessions[i];
      }
    }
    return undefined;
  }

  private sessionTitle(item: SessionListItem): string {
    if (item.blank) {
      return '新会话';
    }
    return item.title.length > 0 ? item.title : '未命名会话';
  }

  private sessionCwdLabel(cwd: string): string {
    if (cwd.length === 0) {
      return '默认工作区';
    }
    const parts: string[] = cwd.split('/');
    for (let i = parts.length - 1; i >= 0; i--) {
      if (parts[i].length > 0) {
        return parts[i];
      }
    }
    return cwd;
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

  private timeLabel(ms: number): string {
    if (ms <= 0) {
      return '';
    }
    const diff: number = Date.now() - ms;
    if (diff < 60000) {
      return '刚刚';
    }
    if (diff < 3600000) {
      return `${Math.floor(diff / 60000)} 分钟前`;
    }
    if (diff < 86400000) {
      return `${Math.floor(diff / 3600000)} 小时前`;
    }
    const days: number = Math.floor(diff / 86400000);
    if (days < 30) {
      return `${days} 天前`;
    }
    const d: Date = new Date(ms);
    const month: number = d.getMonth() + 1;
    const day: number = d.getDate();
    return `${month}/${day}`;
  }

  private greeting(): string {
    const hour: number = new Date().getHours();
    if (hour < 6) {
      return '夜深了';
    }
    if (hour < 12) {
      return '上午好';
    }
    if (hour < 18) {
      return '下午好';
    }
    return '晚上好';
  }

  private hostStatusLabel(status: string): string {
    if (status === 'online') {
      return '在线';
    }
    if (status === 'reauth') {
      return '需重新授权';
    }
    if (status === 'incompatible') {
      return '版本不兼容';
    }
    if (status === 'connecting') {
      return '连接中';
    }
    return '离线';
  }

  private hostStatusColor(status: string): string {
    if (status === 'online') {
      return Light.SUCCESS;
    }
    if (status === 'reauth' || status === 'incompatible') {
      return Light.WARNING;
    }
    return Light.TEXT_TERTIARY;
  }

  // ───────────────────────── 明亮主题通用构件 ─────────────────────────

  @Builder
  SectionTitle(title: string, hint: string) {
    Row({ space: 8 }) {
      Text(title)
        .fontSize(13)
        .fontWeight(600)
        .letterSpacing(0.6)
        .fontColor(Light.TEXT_SECONDARY)
        .layoutWeight(1)
      if (hint.length > 0) {
        Text(hint)
          .fontSize(12)
          .fontWeight(500)
          .fontColor(Light.TEXT_SECONDARY)
      }
    }
    .width('100%')
    .padding({ left: 4, right: 4 })
  }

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

  private tabFromIndex(index: number): string {
    if (index === 1) {
      return TAB_SESSIONS;
    }
    if (index === 2) {
      return TAB_TASKS;
    }
    if (index === 3) {
      return TAB_ME;
    }
    return TAB_HOME;
  }

  private switchTab(tab: string): void {
    this.stopReadAloud();
    const prevIndex: number = this.currentTabIndex();
    this.tab = tab;
    this.detailOpen = false;
    this.notice = '';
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
        this.tabTimeHaptic();
      });
    } catch (err) {
      this.tabTimeHaptic();
    }
  }

  private tabTimeHaptic(): void {
    try {
      const effect: vibrator.VibrateTime = { type: 'time', duration: 30 };
      vibrator.startVibration(effect, { usage: 'touch' }).catch((_err: Object): void => {});
    } catch (err) { /* 无马达或触感关闭时静默 */ }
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
          Text(this.sessionTitle(item))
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
        Text(`${this.sessionCwdLabel(item.cwd)} · ${this.timeLabel(item.updatedAt)}`)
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

  /** 会话页分组列表的单行：仅标题与相对时间，首尾行圆角拼成整组卡片。 */
  @Builder
  SessionCompactRow(item: SessionListItem, first: boolean, last: boolean) {
    Row({ space: 10 }) {
      Text(this.sessionTitle(item))
        .fontSize(15)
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
      Text(this.timeLabel(item.updatedAt))
        .fontSize(12)
        .fontColor(Light.TEXT_SECONDARY)
        .maxLines(1)
    }
    .width('100%')
    .height(52)
    .padding({ left: 16, right: 16 })
    .alignItems(VerticalAlign.Center)
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .borderRadius({
      topLeft: first ? 22 : 0,
      topRight: first ? 22 : 0,
      bottomLeft: last ? 22 : 0,
      bottomRight: last ? 22 : 0
    })
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => {
      this.openSession(item);
    })
  }

  @Builder
  EmptyCard(icon: Resource, title: string, desc: string) {
    Column({ space: 12 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph(icon)
          .fontSize(23)
          .fontColor([Light.ICON])
      }
      .width(50)
      .height(50)
      .borderRadius(RADIUS_TILE)
      .backgroundColor(Light.TILE_BG)
      .border({ width: 0.5, color: Light.TILE_BORDER })
      Text(title)
        .fontSize(15)
        .fontWeight(500)
        .letterSpacing(0.1)
        .fontColor(Light.TEXT)
      Text(desc)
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
  WebEmptyCard(glyph: WebUiGlyph, title: string, desc: string) {
    Column({ space: 12 }) {
      Stack({ alignContent: Alignment.Center }) {
        WebUiIcon({ glyph: glyph, iconSize: 24, color: Light.ICON, strokeWidth: 1.15 })
      }
      .width(50)
      .height(50)
      .borderRadius(RADIUS_TILE)
      .backgroundColor(Light.TILE_BG)
      .border({ width: 0.5, color: Light.TILE_BORDER })
      Text(title)
        .fontSize(15)
        .fontWeight(500)
        .letterSpacing(0.1)
        .fontColor(Light.TEXT)
      Text(desc)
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
  TopGlassOverlay() {
    if (this.materialSupported) {
      Row()
        .width('100%')
        .height(72)
        .systemMaterial(tintedMaterial('thin', false,
          Light.GLASS_FILL, false))
        .hitTestBehavior(HitTestMode.None)
    } else {
      Row()
        .width('100%')
        .height(72)
        .backdropBlur(24)
        .linearGradient({
          angle: 180,
          colors: [[Light.OVERLAY_1, 0], [Light.OVERLAY_2, 0.55], [Light.OVERLAY_3, 1]]
        })
        .hitTestBehavior(HitTestMode.None)
    }
  }

  private greetingForHour(hour: number): string {
    if (hour >= 5 && hour < 11) {
      return '早上好';
    }
    if (hour >= 11 && hour < 13) {
      return '中午好';
    }
    if (hour >= 13 && hour < 18) {
      return '下午好';
    }
    return '晚上好';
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
  HomeComposerBlock() {
    Column({ space: 20 }) {
        // 悬浮输入卡
        Column({ space: 12 }) {
          TextArea({ text: $$this.draft, placeholder: '描述你想完成的任务…' })
            .accessibilityText('任务输入框')
            .fontSize(16)
            .lineHeight(24)
            .fontColor(Light.TEXT)
            .placeholderColor(Light.TEXT_TERTIARY)
            .backgroundColor(Color.Transparent)
            .borderRadius(0)
            .padding({ left: 4, right: 4 })
            .height(88)
            .width('100%')

          if (this.homeStagedFiles.length > 0 || this.homePlanNext || this.homeGoalNext.length > 0) {
            Scroll() {
              Row({ space: 8 }) {
                ForEach(this.homeStagedFiles, (file: PickedFile, index: number) => {
                  Row({ space: 5 }) {
                    SymbolGlyph($r(this.isImageStaged(file) ? 'sys.symbol.picture' : 'sys.symbol.doc_text'))
                      .fontSize(13)
                      .fontColor([Light.ACCENT])
                    Text(file.name)
                      .fontSize(12)
                      .fontWeight(500)
                      .fontColor(Light.TEXT)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .constraintSize({ maxWidth: 140 })
                    SymbolGlyph($r('sys.symbol.xmark'))
                      .fontSize(12)
                      .fontColor([Light.TEXT_TERTIARY])
                  }
                  .height(32)
                  .padding({ left: 9, right: 8 })
                  .borderRadius(RADIUS_TILE)
                  .backgroundColor(Light.ACCENT_SOFT)
                  .border({ width: 0.5, color: this.nativeDark ? '#334F7FE0' : '#332A5CE6' })
                  .alignItems(VerticalAlign.Center)
                  .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                  .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
                    .combine(TransitionEffect.scale({ x: 0.86, y: 0.86 }).animation({
                      duration: 300,
                      curve: curves.springMotion(0.34, 0.82)
                    })))
                  .onClick(() => {
                    this.removeHomeStaged(index);
                  })
                }, (file: PickedFile, index: number) => `staged:${index}:${file.name}:${file.bytes}`)
                if (this.homePlanNext) {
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
                  .onClick(() => {
                    this.getUIContext().animateTo({ duration: 220, curve: Curve.EaseOut }, (): void => {
                      this.homePlanNext = false;
                    });
                  })
                }
                if (this.homeGoalNext.length > 0) {
                  Row({ space: 5 }) {
                    WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 13, color: Light.ACCENT, strokeWidth: 1.15 })
                    Text(`目标 · ${this.homeGoalNext}`)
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
                  .fontColor([this.homeStagedFiles.length > 0 || this.homePlanNext || this.homeGoalNext.length > 0
                    ? Light.ACCENT : Light.ICON])
                  .rotate({ angle: this.featureSheetVisible && this.sheet === 'composer' && !this.sheetDismissing ? 45 : 0 })
                  .animation({ duration: 280, curve: curves.springMotion(0.34, 0.82) })
              }
            }
            .width(40)
            .height(40)
            .backgroundColor(this.homeStagedFiles.length > 0 || this.homePlanNext || this.homeGoalNext.length > 0
              ? Light.ACCENT_SOFT : Light.TILE_BG)
            .systemMaterial(tintedMaterial('thin', true,
              Light.GLASS_FILL, false, topControlLightColor(this.nativeDark)))
            .border({ width: 0.5, color: Light.TILE_BORDER })
            .animation({ duration: 240, curve: Curve.EaseOut })
            .accessibilityText('添加内容或指令')
            .responseRegion({ x: -3, y: -3, width: 46, height: 46 })
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
            .onTouch((event: TouchEvent) => { this.onHomeOtherTouch(event); })
            .onClick(() => {
              this.openComposerSheet();
            })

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
                .constraintSize({ maxWidth: 170 })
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
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onTouch((event: TouchEvent) => { this.onHomeOtherTouch(event); })
            .onClick(() => {
              this.openModelSheet('default');
            })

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
      .shadow({ radius: 26, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 12 })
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
    .constraintSize({ minHeight: 310 })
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

  private homeComposerTopY(height: number): number {
    const h: number = height > 0 ? height : 805.037;
    const pad: number = Math.max(0, Math.min(110, (h - 491) * 0.35));
    return Math.max(0, (h - 340 - pad) / 2);
  }

  /**
   * 沉浸光感材质仅对导航标题栏 / 横向 Tabs 底部 TabBar 生效。
   * 用一个单页签、透明背板的 HdsTabs 作为承载层，把输入卡放进底部 TabBar 区域；
   * 外层按视口高度计算顶部 Y 并绝对定位，用显式动画过渡，避免窗口 RESIZE 的原生布局动画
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
        .height(340)
        .vertical(false)
        .scrollable(false)
        .barPosition(BarPosition.End)
        .barHeight(340)
        .barBackgroundColor(Color.Transparent)
        .barBackgroundBlurStyle(BlurStyle.NONE)
      }
      .width('100%')
      .height(340)
      .justifyContent(FlexAlign.Center)
      .position({ x: 0, y: this.homeComposerY >= 0 ? this.homeComposerY : this.homeComposerTopY(805.037) })
      .hitTestBehavior(HitTestMode.Transparent)
    }
    .width('100%')
    .height('100%')
    .translate({ y: -this.homeScrollY })
    .hitTestBehavior(HitTestMode.Transparent)
    .onAreaChange((_oldArea: Area, newArea: Area) => {
      const nextHeight: number = Number(newArea.height);
      if (nextHeight > 0 && Math.abs(nextHeight - this.homeOverlayHeight) > 0.5) {
        this.homeOverlayHeight = nextHeight;
        const nextY: number = this.homeComposerTopY(nextHeight);
        if (this.homeComposerY < 0) {
          this.homeComposerY = nextY;
        } else if (Math.abs(nextY - this.homeComposerY) > 0.1) {
          this.getUIContext().animateTo({ duration: 280, curve: Curve.FastOutSlowIn }, (): void => {
            this.homeComposerY = nextY;
          });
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
    Stack({ alignContent: Alignment.TopStart }) {
    Scroll(this.homeScroller) {
      Column({ space: 20 }) {
        // 无品牌标识的简洁首页：留白、分时问候与清晰的输入卡构成主视觉
        Column({ space: 8 }) {
          Text(`${this.greetingForHour(new Date().getHours())}，想完成什么？`)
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

        // 输入区由横向页签底栏承载层渲染，保持原高度占位
        Column()
          .width('100%')
          .height(this.homeComposerBlockHeight())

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
      .padding({ left: 16, right: 16, top: 18, bottom: 132 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
    .scrollBar(BarState.Off)
    .onScroll((_xOffset: number, yOffset: number): void => {
      const scrolled: boolean = yOffset > 6;
      if (scrolled !== this.homeScrolled) {
        this.homeScrolled = scrolled;
      }
      const current: number = this.homeScroller.currentOffset().yOffset;
      if (Math.abs(current - this.homeScrollY) > 0.25) {
        this.homeScrollY = current;
      }
    })
    if (this.homeScrolled) {
      this.TopGlassOverlay()
    }
    this.HomeComposerOverlay()
    }
    .width('100%')
    .height('100%')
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
    } else if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
      this.homeComposerLight.otherPressed = false;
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
          this.getUIContext().getFocusController().clearFocus();
          if (this.sessionQuery.length > 0) {
            this.sessionQuery = '';
            this.onSessionQueryChanged();
          }
        } else {
          this.sessionSearchOpen = true;
          setTimeout(() => {
            focusControl.requestFocus('sessionSearchInput');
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
    .padding({ left: 16, right: 16, top: 6 + SESSIONS_HEADER_SHADOW_ROOM, bottom: 6 + SESSIONS_HEADER_SHADOW_ROOM })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  SessionsHeaderTabBar() {
    Column() {
      this.SessionsHeaderRow()
    }
    .width('100%')
    .height('100%')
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
    const title: string = this.sessionTitle(item);
    const applyOptimisticHide = (): void => {
      this.pendingUnarchivedIds = this.pendingUnarchivedIds.filter((id: string): boolean => id !== sid);
      if (this.pendingArchivedIds.indexOf(sid) < 0) {
        this.pendingArchivedIds = this.pendingArchivedIds.concat([sid]);
      }
      this.rebuildGroups(this.snap.sessions, this.snap.archivedSessionIds);
    };
    this.sessionsScroller.closeAllSwipeActions({ onFinish: applyOptimisticHide });
    setTimeout(applyOptimisticHide, 200);
    const note: ActionNotice = await this.hub.archiveSession(sid);
    if (note.code === 'session.archived') {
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
  private sessionSwipeAction(item: SessionListItem): SwipeActionOptions {
    if (this.showArchived) {
      return {};
    }
    return {
      end: {
        builder: (): void => {
          this.SessionArchiveAction(item);
        },
        onAction: (): void => {
          this.archiveSessionFromList(item).catch((_err: Object): void => {});
        },
        actionAreaDistance: 76
      }
    };
  }

  private sessionGroupKey(group: SessionGroup): string {
    const scope: string = this.showArchived ? 'a' : 's';
    return `${scope}:${group.cwd.length > 0 ? group.cwd : '__default__'}`;
  }

  private isGroupCollapsed(group: SessionGroup): boolean {
    return this.collapsedGroupKeys.indexOf(this.sessionGroupKey(group)) >= 0;
  }

  private toggleGroupCollapsed(group: SessionGroup): void {
    const key: string = this.sessionGroupKey(group);
    if (this.collapsedGroupKeys.indexOf(key) >= 0) {
      this.collapsedGroupKeys = this.collapsedGroupKeys.filter((k: string): boolean => k !== key);
    } else {
      this.collapsedGroupKeys = this.collapsedGroupKeys.concat([key]);
    }
  }

  @Builder
  SessionGroupHeader(group: SessionGroup) {
    Row({ space: 8 }) {
      SymbolGlyph($r('sys.symbol.folder'))
        .fontSize(14)
        .fontColor([Light.ACCENT])
      Text(group.label)
        .fontSize(13)
        .fontWeight(600)
        .letterSpacing(0.2)
        .fontColor(Light.TEXT)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Text(`${group.sessions.length}`)
        .fontSize(12)
        .fontWeight(500)
        .fontColor(Light.TEXT_SECONDARY)
        .padding({ left: 7, right: 7, top: 2, bottom: 2 })
        .borderRadius(9)
        .backgroundColor(this.nativeDark ? '#24FFFFFF' : '#12000000')
      SymbolGlyph($r('sys.symbol.chevron_right'))
        .fontSize(12)
        .fontWeight(FontWeight.Bold)
        .fontColor([Light.TEXT_TERTIARY])
        .rotate({ angle: this.isGroupCollapsed(group) ? 0 : 90 })
        .animation({ duration: 200, curve: Curve.FastOutSlowIn })
    }
    .width('100%')
    .padding({ left: 12, right: 12, top: 8, bottom: 8 })
    .borderRadius(RADIUS_PILL)
    .backgroundColor(Light.BG)
    .systemMaterial(tintedMaterial('thin', true, this.nativeDark ? '#B3000000' : '#CCFFFFFF', false))
    .alignItems(VerticalAlign.Center)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .accessibilityText(`${group.label}，${group.sessions.length} 个会话，${this.isGroupCollapsed(group) ? '已折叠' : '已展开'}`)
    .onClick(() => {
      this.toggleGroupCollapsed(group);
    })
  }

  @Builder
  SessionArchiveAction(item: SessionListItem) {
    Row({ space: 5 }) {
      SymbolGlyph($r('sys.symbol.archivebox'))
        .fontSize(16)
        .fontColor([Light.ON_ACCENT])
      Text('归档')
        .fontSize(13)
        .fontWeight(600)
        .fontColor(Light.ON_ACCENT)
    }
    .width(76)
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .borderRadius(RADIUS_CARD)
    .backgroundColor(Light.ACCENT)
    .alignItems(VerticalAlign.Center)
    .onClick(() => {
      this.archiveSessionFromList(item).catch((_err: Object): void => {});
    })
  }

  @Builder
  SessionsTab() {
    Stack({ alignContent: Alignment.TopStart }) {
    if ((this.showArchived ? this.archivedGroups : this.sessionGroups).length === 0) {
      Scroll(this.sessionsScroller) {
        Column({ space: 12 }) {
          this.StatusHint()
          if (this.sessionSearching()) {
            this.EmptyCard($r('sys.symbol.magnifyingglass'), '没有匹配的会话',
              '换个关键词试试，或清空搜索查看全部会话。')
          } else {
            this.EmptyCard($r('sys.symbol.doc_text'),
              this.snap.phase === HubPhase.LIVE ? (this.showArchived ? '没有归档会话' : '暂无会话') : '正在连接 Host…',
              this.snap.lastError.length > 0 ? this.snap.lastError : '连接就绪后，这里会列出当前主机的全部会话。')
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 78, bottom: 110 })
      }
      .width('100%')
      .height('100%')
      .align(Alignment.TopStart)
      .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
      .scrollBar(BarState.Off)
    } else {
      List({ space: 10, scroller: this.sessionsScroller }) {
        if (this.notice.length > 0) {
          ListItem() {
            this.StatusHint()
          }
        }
        LazyForEach(this.sessionGroupSource, (group: SessionGroup) => {
          ListItemGroup({ header: this.SessionGroupHeader(group) }) {
            if (!this.isGroupCollapsed(group)) {
              ForEach(group.sessions, (item: SessionListItem, index: number) => {
                ListItem() {
                  this.SessionCompactRow(item, index === 0, index === group.sessions.length - 1)
                }
                .swipeAction(this.sessionSwipeAction(item))
              }, (item: SessionListItem) => `session:${item.id}`)
            }
          }
        }, (group: SessionGroup) => `${this.showArchived ? 'a' : 's'}|${group.cwd.length > 0 ? group.cwd : '__default__'}|${group.label}|${this.groupsVersion}`)
      }
      .width('100%')
      .height('100%')
      .padding({ left: 16, right: 16 })
      // 用 contentStart/EndOffset 预留悬浮控件空间，避免 padding 收缩绘制区把内容裁在 HdsTabs 上方
      .contentStartOffset(78)
      .contentEndOffset(110)
      .sticky(StickyStyle.Header)
      .edgeEffect(EdgeEffect.Spring)
      .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
      .scrollBar(BarState.Off)
    }
      HdsTabs() {
        TabContent() {
        }
        .tabBar(this.SessionsHeaderTabBar())
      }
      .width('100%')
      .height(56 + SESSIONS_HEADER_SHADOW_ROOM * 2)
      .translate({ y: -SESSIONS_HEADER_SHADOW_ROOM })
      .vertical(false)
      .scrollable(false)
      .barPosition(BarPosition.End)
      .barHeight(56 + SESSIONS_HEADER_SHADOW_ROOM * 2)
      .barBackgroundColor(Color.Transparent)
      .barBackgroundBlurStyle(BlurStyle.NONE)
    }
    .width('100%')
    .height('100%')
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
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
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
          .maxLines(4)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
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
        Row({ space: 8 }) {
          ForEach(item.choices.slice(0, 3), (choice: PendingChoice) => {
            Button(choice.label)
              .fontSize(12)
              .fontWeight(500)
              .constraintSize({ minHeight: 44 })
              .layoutWeight(1)
              .backgroundColor(Light.ACCENT_SOFT)
              .fontColor(Light.ACCENT)
              .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
              .onClick(() => {
                this.answerPending(item, choice.id);
              })
          }, (choice: PendingChoice) => choice.id)
        }
        .width('100%')
      }
    }
    .width('100%')
    .padding(14)
    .borderRadius(18)
    .backgroundColor(Light.SURFACE)
    .border({ width: 1, color: Light.WARNING_BORDER })
    .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
  }

  @Builder
  TrajectoryRow(item: TrajectoryItem) {
    if (item.kind === TrajectoryKind.MESSAGE) {
      if (item.speaker === Speaker.USER) {
        Row() {
          // 气泡样式直接挂在 Text 上：避免 Column 限宽 + 子 Text width 100% 造成宽度反算、
          // 文本溢出气泡左侧（真机旧版出现过白字「1+1」飘在蓝色气泡外）。
          Text(item.body)
            .fontSize(15)
            .lineHeight(22)
            .fontColor('#FFFFFF')
            .padding({ left: 14, right: 14, top: 11, bottom: 11 })
            .borderRadius({ topLeft: 18, topRight: 18, bottomLeft: 18, bottomRight: 4 })
            .backgroundColor(Light.BUBBLE)
            .constraintSize({ maxWidth: '80%' })
            .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
        }
        .width('100%')
        .justifyContent(FlexAlign.End)
      } else {
        Row({ space: 8 }) {
          Stack({ alignContent: Alignment.Center }) {
            Image($r('app.media.logo_dark'))
              .width(19)
              .height(19)
              .objectFit(ImageFit.Contain)
          }
          .width(30)
          .height(30)
          .borderRadius(15)
          .backgroundColor(Light.HERO_INNER)
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 4, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 1 })

          Column({ space: 7 }) {
            Row({ space: 6 }) {
              if (item.model.length > 0) {
                Text(item.model)
                  .fontSize(12)
                  .fontColor(Light.TEXT_TERTIARY)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .constraintSize({ maxWidth: 150 })
              }
              if (item.at > 0) {
                Text(this.messageTime(item.at))
                  .fontSize(12)
                  .fontColor(Light.TEXT_TERTIARY)
              }
            }
            .alignItems(VerticalAlign.Center)
            if (item.reasoning.length > 0) {
              Column({ space: 3 }) {
                PressSurface({
                  radius: 10,
                  baseColor: '#00000000',
                  weight: 0,
                  onTap: () => {
                    this.toggleReasoning(item.id);
                  }
                }) {
                Row({ space: 4 }) {
                  SymbolGlyph($r('sys.symbol.lightbulb'))
                    .fontSize(12)
                    .fontColor([Light.TEXT_TERTIARY])
                  Text('思考过程')
                    .fontSize(12)
                    .fontWeight(500)
                    .fontColor(Light.TEXT_SECONDARY)
                  Blank()
                  Text(this.isReasoningExpanded(item.id) ? '收起' : '展开')
                    .fontSize(12)
                    .fontColor(Light.ACCENT)
                }
                .width('100%')
                .alignItems(VerticalAlign.Center)
                .accessibilityText(this.isReasoningExpanded(item.id) ? '思考过程，点击收起' : '思考过程，点击展开')
                .borderRadius(10)
                }
                Text(item.reasoning)
                  .fontSize(12)
                  .lineHeight(18)
                  .fontColor(Light.TEXT_SECONDARY)
                  .maxLines(this.isReasoningExpanded(item.id) ? 200 : 3)
                  .textOverflow({ overflow: this.isReasoningExpanded(item.id) ? TextOverflow.Clip : TextOverflow.Ellipsis })
                  .width('100%')
                  .copyOption(CopyOptions.LocalDevice)
              }
              .width('100%')
              .padding({ left: 9, right: 9, top: 7, bottom: 8 })
              .borderRadius(12)
              .backgroundColor(Light.SURFACE_ALT)
              .alignItems(HorizontalAlign.Start)
            }
            if (item.body.length > 0) {
              MarkdownView({
                text: item.body,
                textColor: Light.TEXT,
                secondaryColor: Light.TEXT_SECONDARY,
                accentColor: Light.ACCENT,
                codeBackground: Light.SURFACE_ALT,
                dividerColor: Light.DIVIDER
              })
                .width('100%')
            } else if (item.reasoning.length === 0) {
              Text(item.streaming ? '正在思考…' : '（空消息）')
                .fontSize(13)
                .fontColor(Light.TEXT_TERTIARY)
            }
          }
          .alignItems(HorizontalAlign.Start)
          .padding({ left: 13, right: 13, top: 11, bottom: 12 })
          .borderRadius({ topLeft: 4, topRight: 18, bottomLeft: 18, bottomRight: 18 })
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
          .layoutWeight(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)
      }
    } else if (item.kind === TrajectoryKind.TOOL) {
      Row({ space: 10 }) {
        Stack({ alignContent: Alignment.Center }) {
          SymbolGlyph($r('sys.symbol.wrench_and_screwdriver'))
            .fontSize(18)
            .fontColor([Light.ACCENT])
        }
        .width(38)
        .height(38)
        .borderRadius(12)
        .backgroundColor(Light.ACCENT_SOFT)

        Column({ space: 4 }) {
          Row({ space: 6 }) {
            Text(item.toolName.length > 0 ? item.toolName : '工具调用')
              .fontSize(14)
              .fontWeight(600)
              .fontColor(Light.TEXT)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
            Text(item.toolState === ToolState.RUNNING ? '运行中'
              : (item.toolState === ToolState.FAILED ? '失败' : '工具'))
              .fontSize(12)
              .fontWeight(600)
              .fontColor(item.toolState === ToolState.FAILED ? Light.DANGER
                : (item.toolState === ToolState.RUNNING ? Light.ACCENT : Light.TEXT_TERTIARY))
              .padding({ left: 7, right: 7, top: 2, bottom: 2 })
              .borderRadius(8)
              .backgroundColor(item.toolState === ToolState.FAILED ? Light.DANGER_SOFT
                : (item.toolState === ToolState.RUNNING ? Light.ACCENT_SOFT : Light.SURFACE_ALT))
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
          if (item.toolOutput.length > 0) {
            Text(item.toolOutput)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(5)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          } else if (item.toolArgs.length > 0) {
            Text(item.toolArgs)
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          }
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')
      .padding(12)
      .borderRadius(18)
      .backgroundColor(Light.SURFACE)
      .border({ width: 0.5, color: Light.BORDER })
    } else if (item.kind === TrajectoryKind.REASONING) {
      Column({ space: 4 }) {
        Row({ space: 4 }) {
          SymbolGlyph($r('sys.symbol.lightbulb'))
            .fontSize(12)
            .fontColor([Light.TEXT_TERTIARY])
          Text('思考过程')
            .fontSize(12)
            .fontWeight(500)
            .fontColor(Light.TEXT_SECONDARY)
        }
        .alignItems(VerticalAlign.Center)
        Text(item.body)
          .fontSize(12)
          .lineHeight(18)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(4)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      .width('100%')
      .padding({ left: 12, right: 12, top: 8, bottom: 9 })
      .borderRadius(RADIUS_PILL)
      .backgroundColor(Light.SURFACE_ALT)
      .border({ width: 0.5, color: Light.BORDER })
      .alignItems(HorizontalAlign.Start)
    } else if (item.kind === TrajectoryKind.ERROR) {
      Row({ space: 8 }) {
        SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
          .fontSize(16)
          .fontColor([Light.DANGER])
        Text(item.body.length > 0 ? item.body : '执行出错')
          .fontSize(13)
          .fontColor(Light.DANGER)
          .lineHeight(19)
          .layoutWeight(1)
      }
      .width('100%')
      .padding(12)
      .borderRadius(RADIUS_TILE)
      .backgroundColor(Light.DANGER_SOFT)
    } else if (item.body.length > 0) {
      Text(item.body)
        .fontSize(13)
        .fontColor(Light.TEXT_SECONDARY)
        .maxLines(3)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
        .padding({ left: 4, right: 4 })
    }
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

  private messageTime(at: number): string {
    if (at <= 0) {
      return '';
    }
    const d: Date = new Date(at);
    const hh: string = d.getHours() < 10 ? `0${d.getHours()}` : `${d.getHours()}`;
    const mm: string = d.getMinutes() < 10 ? `0${d.getMinutes()}` : `${d.getMinutes()}`;
    const now: Date = new Date();
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
      && d.getDate() === now.getDate()) {
      return `今天 ${hh}:${mm}`;
    }
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  }

  private composerHint(): string {
    const current: string = this.sessionPermissionValue();
    if (current.length > 0) {
      return `${this.activeHostLabel()} · 权限 ${this.permissionLabelForTarget(current, 'session')}`;
    }
    return `${this.activeHostLabel()} · ${this.phaseLabel()}`;
  }

  @Builder
  InlineToolRow(item: TrajectoryItem) {
    Row({ space: 8 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph($r('sys.symbol.wrench_and_screwdriver'))
          .fontSize(14)
          .fontColor([Light.ACCENT])
      }
      .width(28)
      .height(28)
      .borderRadius(9)
      .backgroundColor(Light.ACCENT_SOFT)

      Column({ space: 3 }) {
        Row({ space: 6 }) {
          Text(item.toolName.length > 0 ? item.toolName : '工具调用')
            .fontSize(12)
            .fontWeight(600)
            .fontColor(Light.TEXT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          Text(item.toolState === ToolState.RUNNING ? '运行中'
            : (item.toolState === ToolState.FAILED ? '失败' : '工具'))
            .fontSize(12)
            .fontWeight(600)
            .fontColor(item.toolState === ToolState.FAILED ? Light.DANGER
              : (item.toolState === ToolState.RUNNING ? Light.ACCENT : Light.TEXT_TERTIARY))
            .padding({ left: 6, right: 6, top: 1, bottom: 1 })
            .borderRadius(7)
            .backgroundColor(item.toolState === ToolState.FAILED ? Light.DANGER_SOFT
              : (item.toolState === ToolState.RUNNING ? Light.ACCENT_SOFT : Light.SURFACE))
          if (item.toolOutput.length > 0 || item.toolArgs.length > 0) {
            SymbolGlyph($r('sys.symbol.chevron_right'))
              .fontSize(12)
              .fontColor([Light.TEXT_TERTIARY])
              .rotate({ angle: this.isToolExpanded(item.id) ? 90 : 0 })
              .animation({ duration: 200, curve: Curve.FastOutSlowIn })
          }
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        if (item.toolOutput.length > 0) {
          Text(item.toolOutput)
            .fontSize(12)
            .lineHeight(16)
            .fontColor(Light.TEXT_SECONDARY)
            .maxLines(this.isToolExpanded(item.id) ? 200 : 3)
            .textOverflow({ overflow: this.isToolExpanded(item.id) ? TextOverflow.Clip : TextOverflow.Ellipsis })
            .width('100%')
            .copyOption(CopyOptions.LocalDevice)
        } else if (item.toolArgs.length > 0) {
          Text(item.toolArgs)
            .fontSize(12)
            .fontColor(Light.TEXT_TERTIARY)
            .maxLines(this.isToolExpanded(item.id) ? 200 : 2)
            .textOverflow({ overflow: this.isToolExpanded(item.id) ? TextOverflow.Clip : TextOverflow.Ellipsis })
            .width('100%')
            .copyOption(CopyOptions.LocalDevice)
        }
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .width('100%')
    .padding(9)
    .borderRadius(12)
    .backgroundColor(Light.SURFACE_ALT)
    .border({ width: 1, color: Light.DIVIDER })
    .alignItems(VerticalAlign.Top)
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => {
      this.toggleTool(item.id);
    })
  }

  @Builder
  AssistantTurnCard(entry: ConversationEntry) {
    Row({ space: 8 }) {
      Stack({ alignContent: Alignment.Center }) {
        Image($r('app.media.logo_dark'))
          .width(19)
          .height(19)
          .objectFit(ImageFit.Contain)
      }
      .width(30)
      .height(30)
      .borderRadius(15)
      .backgroundColor(Light.HERO_INNER)
      .border({ width: 0.5, color: Light.BORDER })
      .shadow({ radius: 4, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 1 })

      Column({ space: 7 }) {
        Row({ space: 6 }) {
          if (entry.model.length > 0) {
            Text(entry.model)
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .constraintSize({ maxWidth: 150 })
          }
          if (entry.at > 0) {
            Text(this.messageTime(entry.at))
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
          }
        }
        .alignItems(VerticalAlign.Center)

        if (entry.reasoning.length > 0) {
          Column({ space: 3 }) {
            PressSurface({
              radius: 10,
              baseColor: '#00000000',
              weight: 0,
              onTap: () => {
                this.toggleReasoning(entry.id);
              }
            }) {
            Row({ space: 4 }) {
              SymbolGlyph($r('sys.symbol.lightbulb'))
                .fontSize(12)
                .fontColor([Light.TEXT_TERTIARY])
              Text('思考过程')
                .fontSize(12)
                .fontWeight(500)
                .fontColor(Light.TEXT_SECONDARY)
              Blank()
              Text(this.isReasoningExpanded(entry.id) ? '收起' : '展开')
                .fontSize(12)
                .fontColor(Light.ACCENT)
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)
            .accessibilityText(this.isReasoningExpanded(entry.id) ? '思考过程，点击收起' : '思考过程，点击展开')
            .borderRadius(10)
            }
            Text(entry.reasoning)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.TEXT_SECONDARY)
              .maxLines(this.isReasoningExpanded(entry.id) ? 200 : 4)
              .textOverflow({ overflow: this.isReasoningExpanded(entry.id) ? TextOverflow.Clip : TextOverflow.Ellipsis })
              .width('100%')
              .copyOption(CopyOptions.LocalDevice)
          }
          .width('100%')
          .padding({ left: 9, right: 9, top: 7, bottom: 8 })
          .borderRadius(12)
          .backgroundColor(Light.SURFACE_ALT)
          .alignItems(HorizontalAlign.Start)
        }

        if (entry.tools.length > 0) {
          Column({ space: 6 }) {
            ForEach(entry.tools, (tool: TrajectoryItem) => {
              this.InlineToolRow(tool)
            }, (tool: TrajectoryItem) => tool.id)
          }
          .width('100%')
        }

        if (entry.body.length > 0) {
          MarkdownView({
            text: entry.body,
            textColor: Light.TEXT,
            secondaryColor: Light.TEXT_SECONDARY,
            accentColor: Light.ACCENT,
            codeBackground: Light.SURFACE_ALT,
            dividerColor: Light.DIVIDER
          })
            .width('100%')
        } else if (entry.tools.length === 0 && entry.errors.length === 0) {
          Text(entry.streaming ? '正在思考…' : '（无文本回复）')
            .fontSize(13)
            .fontColor(Light.TEXT_TERTIARY)
        }

        if (entry.errors.length > 0) {
          Row({ space: 6 }) {
            SymbolGlyph($r('sys.symbol.exclamationmark_circle'))
              .fontSize(14)
              .fontColor([Light.DANGER])
            Text(entry.errors)
              .fontSize(12)
              .lineHeight(18)
              .fontColor(Light.DANGER)
              .layoutWeight(1)
          }
          .width('100%')
          .padding({ left: 9, right: 9, top: 8, bottom: 8 })
          .borderRadius(12)
          .backgroundColor(Light.DANGER_SOFT)
          .alignItems(VerticalAlign.Top)
        }

        if (entry.streaming) {
          Row({ space: 6 }) {
            Circle({ width: 6, height: 6 })
              .fill(Light.ACCENT)
              .opacity(this.streamDotPulse)
              .scale({ x: 0.75 + 0.35 * this.streamDotPulse, y: 0.75 + 0.35 * this.streamDotPulse })
            Text('正在输出…')
              .fontSize(12)
              .fontColor(Light.TEXT_TERTIARY)
              .opacity(0.55 + 0.45 * this.streamDotPulse)
          }
          .alignItems(VerticalAlign.Center)
          .transition(TransitionEffect.OPACITY.animation({ duration: 220, curve: Curve.EaseOut })
            .combine(TransitionEffect.translate({ y: 6 }).animation({ duration: 220, curve: Curve.EaseOut })))
          .onAppear(() => {
            this.getUIContext().keyframeAnimateTo({ delay: -400, iterations: -1 }, [
              { duration: 620, curve: Curve.EaseInOut, event: () => { this.streamDotPulse = 0.28; } },
              { duration: 620, curve: Curve.EaseInOut, event: () => { this.streamDotPulse = 1; } }
            ]);
          })
        }

        if (!entry.streaming && entry.body.trim().length > 0) {
          Row({ space: 8 }) {
            Row({ space: 4 }) {
              if (this.readingEntryId === entry.id) {
                SymbolGlyph($r('sys.symbol.speaker_wave_3'))
                  .fontSize(13)
                  .fontColor([Light.ACCENT])
              } else {
                SymbolGlyph($r('sys.symbol.speaker_wave_2'))
                  .fontSize(13)
                  .fontColor([Light.TEXT_SECONDARY])
              }
              Text(this.readingEntryId === entry.id ? '停止朗读' : '朗读')
                .fontSize(12)
                .fontColor(this.readingEntryId === entry.id ? Light.ACCENT : Light.TEXT_SECONDARY)
            }
            .constraintSize({ minHeight: 44 })
            .padding({ left: 9, right: 10 })
            .borderRadius(RADIUS_PILL)
            .backgroundColor(Light.SURFACE_ALT)
            .alignItems(VerticalAlign.Center)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onClick(() => {
              this.toggleReadAloud(entry);
            })
            Row({ space: 4 }) {
              SymbolGlyph($r('sys.symbol.share'))
                .fontSize(13)
                .fontColor([Light.TEXT_SECONDARY])
              Text('分享')
                .fontSize(12)
                .fontColor(Light.TEXT_SECONDARY)
            }
            .constraintSize({ minHeight: 44 })
            .padding({ left: 9, right: 10 })
            .borderRadius(RADIUS_PILL)
            .backgroundColor(Light.SURFACE_ALT)
            .alignItems(VerticalAlign.Center)
            .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
            .onClick(() => {
              this.shareAssistantText(entry);
            })
          }
          .alignItems(VerticalAlign.Center)
        }
      }
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 13, right: 13, top: 11, bottom: 12 })
      .borderRadius({ topLeft: 4, topRight: 18, bottomLeft: 18, bottomRight: 18 })
      .backgroundColor(Light.SURFACE)
      .border({ width: 0.5, color: Light.BORDER })
      .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
      .layoutWeight(1)
    }
    .width('100%')
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  ConversationEntryRow(entry: ConversationEntry) {
    if (entry.role === 'user') {
      Row() {
        Text(entry.body)
          .fontSize(15)
          .lineHeight(22)
          .fontColor('#FFFFFF')
          .padding({ left: 14, right: 14, top: 11, bottom: 11 })
          .borderRadius({ topLeft: 18, topRight: 18, bottomLeft: 18, bottomRight: 4 })
          .backgroundColor(Light.BUBBLE)
          .constraintSize({ maxWidth: '80%' })
          .shadow({ radius: 8, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 2 })
      }
      .width('100%')
      .justifyContent(FlexAlign.End)
    } else if (entry.role === 'item') {
      this.TrajectoryRow(entry.item)
    } else {
      this.AssistantTurnCard(entry)
    }
  }

  /** 会话页标题栏内容：自定义 stackBuilder 承载标题行，使返回/标题/操作整体随页面滑入滑出。 */
  private detailTitleBarContent(): TitleBarContentOptions {
    return {
      title: {
        mainTitle: '',
        subTitle: ''
      },
      stackBuilder: (): void => {
        this.ConversationTitleBar()
      }
    };
  }

  @Builder
  ConversationTitleBar() {
    Row() {
      Row({ space: 10 }) {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.chevron_left'))
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor([Light.ICON])
      }
      .width(38)
      .height(38)
      .padding(0)
      .backgroundColor(this.materialSupported ? Color.Transparent : Light.TILE_BG)
      .systemMaterial(tintedMaterial('thick', true, Light.GLASS_BORDER, true,
        topControlLightColor(this.nativeDark)))
      .border({ width: this.materialSupported ? 0 : 0.5, color: Light.TILE_BORDER })
      .opacity(this.detailBackOpacity())
      .animation({ duration: 110, curve: Curve.FastOutSlowIn })
      .responseRegion({ x: -6, y: -6, width: 50, height: 50 })
      .accessibilityText('返回')
      .onClick((): void => {
        this.closeDetail();
      })

      Column({ space: 1 }) {
        Text(this.snap.selectedTitle.length > 0 ? this.snap.selectedTitle : '会话')
          .fontSize(19)
          .fontWeight(600)
          .fontColor(Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.composerHint())
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
      .opacity(this.detailTitleIn ? 1 : 0)
      .animation({ duration: 340, curve: Curve.FastOutSlowIn })

      if (this.snap.running) {
        Button({ type: ButtonType.Capsule }) {
          Text('停止')
            .fontSize(13)
            .fontWeight(500)
            .fontColor(Light.TEXT)
        }
        .height(38)
        .padding({ left: 14, right: 14 })
        .backgroundColor(this.materialSupported ? Color.Transparent : Light.TILE_BG)
        .systemMaterial(tintedMaterial('thick', true, Light.GLASS_BORDER, true,
          topControlLightColor(this.nativeDark)))
        .border({ width: this.materialSupported ? 0 : 0.5, color: Light.TILE_BORDER })
        .opacity(this.detailBackOpacity())
        .animation({ duration: 110, curve: Curve.FastOutSlowIn })
        .accessibilityText('停止')
        .onClick((): void => {
          this.stopTurn().catch((_err: Object): void => {});
        })
      }

      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph($r('sys.symbol.archivebox'))
          .fontSize(18)
          .fontWeight(FontWeight.Bold)
          .fontColor([Light.ICON])
      }
      .width(38)
      .height(38)
      .borderRadius(RADIUS_PILL)
      .backgroundColor(this.materialSupported ? Color.Transparent : Light.TILE_BG)
      .systemMaterial(tintedMaterial('thick', true, Light.GLASS_BORDER, true,
        topControlLightColor(this.nativeDark)))
      .border({ width: this.materialSupported ? 0 : 0.5, color: Light.TILE_BORDER })
      .opacity(this.detailBackOpacity())
      .animation({ duration: 110, curve: Curve.FastOutSlowIn })
      .responseRegion({ x: -6, y: -6, width: 50, height: 50 })
      .accessibilityText('归档')
      .onClick((): void => {
        this.archiveCurrentSession().catch((_err: Object): void => {});
      })
    }
    .width('100%')
      .height(56)
      .padding({ left: 16, right: 16 })
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .height(56)
    .translate({ x: this.detailTitleOffset() })
  }

  @Builder
  ConversationGoalBanner() {
    if (this.snap.goalText.length > 0) {
      Column() {
        Row({ space: 8 }) {
          WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 15, color: Light.ACCENT, strokeWidth: 1.15 })
          Column({ space: 1 }) {
            Text('当前目标')
              .fontSize(12)
              .fontWeight(600)
              .fontColor(Light.ACCENT)
            Text(this.snap.goalText)
              .fontSize(12)
              .lineHeight(17)
              .fontColor(Light.TEXT)
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)
        }
        .width('100%')
        .padding({ left: 12, right: 12, top: 8, bottom: 8 })
        .borderRadius(RADIUS_TILE)
        .backgroundColor(Light.ACCENT_SOFT_2)
        .border({ width: 0.5, color: Light.BORDER })
        .alignItems(VerticalAlign.Top)
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 64, bottom: 4 })
      .hitTestBehavior(HitTestMode.None)
      .onAreaChange((_oldArea: Area, newArea: Area) => {
        const next: number = Number(newArea.height);
        if (next > 0 && Math.abs(next - this.detailGoalHeight) > 0.5) {
          this.detailGoalHeight = next;
        }
      })
    }
  }

  @Builder
  ConversationComposerTabBar() {
    Column() {
      Column({ space: 8 }) {
        Scroll() {
          Row({ space: 8 }) {
            this.ComposerChip('model', this.modelLabel(), false)
            this.ComposerChip('permission', this.permissionLabel(), false)
            this.ComposerChip('commands', '命令', false)
            this.ComposerChip('files', '文件', false)
            this.ComposerChip('attach',
              this.attachBusy ? '上传中…' : (this.snap.attachments.length > 0 ? `${this.snap.attachments.length} 个附件` : '附件'),
              this.snap.attachments.length > 0)
            this.ComposerChip('camera', '拍照', false)
            this.ComposerChip('plan',
              this.snap.planActive ? '计划中' : '计划', this.snap.planActive)
          }
        }
        .width('100%')
        .height(36)
        .scrollable(ScrollDirection.Horizontal)
        .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(20) })
        .scrollBar(BarState.Off)
        Row({ space: 10 }) {
          TextInput({ text: $$this.draft, placeholder: '给 DSH 发消息…' })
            .accessibilityText('消息输入框')
            .fontSize(15)
            .fontColor(Light.TEXT)
            .placeholderColor(Light.TEXT_TERTIARY)
            .backgroundColor(Color.Transparent)
            .borderRadius(RADIUS_CARD)
            .height(44)
            .padding({ left: 4, right: 4 })
            .layoutWeight(1)
            .onSubmit(() => {
              this.sendDraft().catch((_err: Object) => {});
            })
          Button({ type: ButtonType.Circle }) {
            SymbolGlyph($r('sys.symbol.arrow_up'))
              .fontSize(18)
              .fontWeight(600)
              .fontColor([Color.White])
          }
          .width(40)
          .height(40)
          .backgroundColor($r('sys.color.brand'))
          .systemMaterial(tintedMaterial('thick', true, this.systemAccentTint(), true))
          .shadow({ radius: 12, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 4 })
          .accessibilityText('发送消息')
          .enabled(this.draft.trim().length > 0 && !this.sending)
          .opacity(this.draft.trim().length > 0 && !this.sending ? 1 : 0.35)
          .scale({ x: this.draft.trim().length > 0 && !this.sending ? 1 : 0.92, y: this.draft.trim().length > 0 && !this.sending ? 1 : 0.92 })
          .animation({ duration: 240, curve: curves.springMotion(0.34, 0.78) })
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
          .responseRegion({ x: -3, y: -3, width: 46, height: 46 })
          .onClick(() => {
            this.sendDraft().catch((_err: Object) => {});
          })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .padding({ left: 12, right: 12, top: 10, bottom: 10 })
      .borderRadius(RADIUS_CARD)
      .backgroundColor(Light.CARD)
      .border({ width: 0.5, color: Light.CARD_BORDER })
      .shadow({ radius: 26, color: Light.SHADOW_CARD, offsetX: 0, offsetY: 12 })
      .systemMaterial(tintedMaterial('thick', false,
        Light.GLASS_THICK, true))
    }
    .width('100%')
    .height('100%')
    .padding({ left: 12, right: 12, top: COMPOSER_SHADOW_TOP_ROOM, bottom: 8 + this.bottomInset })
    .justifyContent(FlexAlign.Center)
  }
  @Builder
  ConversationView() {
    Stack({ alignContent: Alignment.TopStart }) {
      // 消息页自持氛围背景，滑入时完整盖住原会话列表页（仿系统设置子页面切换）
      this.AmbientBackdrop()
      Stack({ alignContent: Alignment.TopStart }) {
      if (this.snap.trajectory.length === 0) {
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
        List({ space: 12, scroller: this.detailScroller }) {
          ForEach(this.conversationEntries(), (entry: ConversationEntry) => {
            ListItem() {
              this.ConversationEntryRow(entry)
            }
          }, (entry: ConversationEntry) => this.conversationEntryKey(entry))
          ForEach(this.pendingForSelected(), (item: PendingItem) => {
            ListItem() {
              this.PendingCard(item)
            }
          }, (item: PendingItem) => `pending:${item.id}`)
          // 底部输入浮层占位：用尾部留白项撑起滚动空间，避免 List padding 裁掉输入卡下方内容
          ListItem() {
            Column()
              .width('100%')
              .height(this.detailComposerContentHeight() + 12)
          }
        }
        .width('100%')
        .height('100%')
        .padding({
          left: 16,
          right: 16,
          top: this.snap.goalText.length > 0 && this.detailGoalHeight > 0
            ? this.detailGoalHeight + 8 : 68
        })
        .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
        .scrollBar(BarState.Off)
        .onScrollIndex((_start: number, end: number, _center: number) => {
          const total: number = this.conversationEntries().length + this.pendingForSelected().length;
          // 末尾还有一项输入浮层留白占位（下标为 total）
          const atBottom: boolean = total <= 0 || end >= total;
          if (atBottom !== this.detailAtBottom) {
            this.detailAtBottom = atBottom;
          }
          if (atBottom && this.detailHasNew) {
            this.detailHasNew = false;
          }
        })
        .onAppear(() => {
          this.scrollConversationToBottom();
        })
      }

      this.ConversationGoalBanner()
      }
      .width('100%')
      .height('100%')
      .translate({ x: -this.detailSlideOffset() * 0.5 })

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

      // 输入区（含 DSH 原生工具条、附件、排队项）：主卡片由 HdsTabs 底栏承载系统沉浸光感
      Column({ space: 8 }) {
        if (this.notice.length > 0 || this.snap.queued.length > 0 || this.snap.attachments.length > 0) {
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
            if (this.snap.attachments.length > 0) {
              Scroll() {
                Row({ space: 8 }) {
                  ForEach(this.snap.attachments, (att: PendingAttachment) => {
                    Row({ space: 5 }) {
                      SymbolGlyph($r('sys.symbol.paperclip'))
                        .fontSize(12)
                        .fontColor([Light.ACCENT])
                      Text(att.name)
                        .fontSize(12)
                        .fontColor(Light.TEXT)
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .constraintSize({ maxWidth: 140 })
                      SymbolGlyph($r('sys.symbol.xmark'))
                        .fontSize(12)
                        .fontColor([Light.TEXT_TERTIARY])
                    }
                    .constraintSize({ minHeight: 44 })
                    .padding({ left: 9, right: 8 })
                    .borderRadius(15)
                    .backgroundColor(Light.ACCENT_SOFT)
                    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
                    .onClick(() => {
                      this.removeAttachment(att.receiptId);
                    })
                  }, (att: PendingAttachment) => att.receiptId)
                }
              }
              .width('100%')
              .height(34)
              .scrollable(ScrollDirection.Horizontal)
              .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(20) })
              .scrollBar(BarState.Off)
            }
          }
          .width('100%')
          .padding({ left: 12, right: 12 })
        }
        HdsTabs() {
          TabContent() {
          }
          .tabBar(this.ConversationComposerTabBar())
        }
        // 承载层铺满屏幕宽度并向下延伸到屏幕底部，给卡片四周阴影留出完整绘制空间
        .width('100%')
        .height(108 + COMPOSER_SHADOW_TOP_ROOM + 8 + this.bottomInset)
        .vertical(false)
        .scrollable(false)
        .barPosition(BarPosition.End)
        .barHeight(108 + COMPOSER_SHADOW_TOP_ROOM + 8 + this.bottomInset)
        .barBackgroundColor(Color.Transparent)
        .barBackgroundBlurStyle(BlurStyle.NONE)
      }
      .width('100%')
      .padding({ left: 0, right: 0, top: 6, bottom: 0 })
      }
      .width('100%')
      .onAreaChange((_oldArea: Area, newArea: Area) => {
        const next: number = Number(newArea.height);
        if (next > 0 && Math.abs(next - this.detailComposerHeight) > 0.5) {
          this.detailComposerHeight = next;
        }
      })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.End)
    .alignItems(HorizontalAlign.Center)
    .translate({ x: -this.detailSlideOffset() * 0.5 })
    .hitTestBehavior(HitTestMode.Transparent)
    }
    .width('100%')
    .layoutWeight(1)
    .backgroundColor(Color.Transparent)
    .translate({ x: this.detailSlideOffset() })
    .clip(true)
    .hitTestBehavior(this.detailOpen ? HitTestMode.Default : HitTestMode.None)
    .gesture(
      PanGesture({ direction: PanDirection.Right, distance: 90 })
        .onActionEnd(() => {
          if (this.detailOpen) {
            this.closeDetail();
          }
        })
    )
  }

  /** 朗读文本预处理：剥离 Markdown 标记与代码块，避免读出符号。 */
  private speechText(markdown: string): string {
    const clean: string = markdown
      .replace(/```[\s\S]*?```/g, ' 代码块 ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/[*_>~|#]/g, ' ')
      .replace(/\s+/g, ' ');
    return clean.trim();
  }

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
    const clean: string = this.speechText(entry.body);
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
    const subagentSessions: SessionListItem[] = [];
    let hasSelected: boolean = false;
    for (let i = 0; i < this.snap.sessions.length; i++) {
      const item: SessionListItem = this.snap.sessions[i];
      if (!item.running) {
        continue;
      }
      running.push(item);
      if (this.isSubagentSession(item)) {
        subagentSessions.push(item);
      } else {
        mainRunning.push(item);
        if (item.id === this.snap.selectedSessionId) {
          hasSelected = true;
        }
      }
    }
    if (!hasSelected && this.snap.running && this.snap.selectedSessionId.length > 0) {
      for (let i = 0; i < this.snap.sessions.length; i++) {
        const item: SessionListItem = this.snap.sessions[i];
        if (item.id === this.snap.selectedSessionId && !this.isSubagentSession(item)) {
          mainRunning.unshift(item);
          break;
        }
      }
    }
    const subTrajectory: TrajectoryItem[] = [];
    if (this.snap.running) {
      for (let i = 0; i < this.snap.trajectory.length; i++) {
        const item: TrajectoryItem = this.snap.trajectory[i];
        if (item.kind === TrajectoryKind.SUBAGENT && !item.internal) {
          subTrajectory.push(item);
        }
      }
    }
    const experimental: string[] = this.experimentalPluginModules();
    const plugins: PluginItem[] = [];
    for (let i = 0; i < this.snap.plugins.length; i++) {
      const item: PluginItem = this.snap.plugins[i];
      const isExperimental: boolean = experimental.indexOf(item.moduleName) >= 0;
      const isCustom: boolean = item.moduleName.indexOf('@deepseek-ai/dshm-') === 0 || !item.firstParty;
      if (isExperimental || isCustom) {
        plugins.push(item);
      }
    }
    this.derivedRunningSessions = running;
    this.derivedMainRunning = mainRunning;
    this.derivedSubagentSessions = subagentSessions;
    this.derivedSubagentTrajectory = subTrajectory;
    this.derivedVisiblePlugins = plugins;
    this.derivedGeneralGroups = this.phoneGeneralGroups(this.snap.settings);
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

  private runningSubagentSessions(): SessionListItem[] {
    this.ensureDerived();
    return this.derivedSubagentSessions;
  }

  private subagentTrajectoryItems(): TrajectoryItem[] {
    this.ensureDerived();
    return this.derivedSubagentTrajectory;
  }

  private parentTitleOf(item: SessionListItem): string {
    if (item.parentSessionId.length === 0) {
      return '';
    }
    for (let i = 0; i < this.snap.sessions.length; i++) {
      const parent: SessionListItem = this.snap.sessions[i];
      if (parent.id === item.parentSessionId) {
        return this.sessionTitle(parent);
      }
    }
    return '上级会话';
  }

  private subagentItemTitle(item: TrajectoryItem): string {
    return item.subagentName.length > 0 ? item.subagentName : (item.title.length > 0 ? item.title : '未命名子代理');
  }

  private activeSubagentCount(): number {
    return this.runningSubagentSessions().length + this.subagentTrajectoryItems().length;
  }

  private openSubagentParent(item: SessionListItem): void {
    if (item.parentSessionId.length === 0) {
      return;
    }
    for (let i = 0; i < this.snap.sessions.length; i++) {
      const parent: SessionListItem = this.snap.sessions[i];
      if (parent.id === item.parentSessionId) {
        this.openSession(parent, true);
        return;
      }
    }
  }

  @Builder
  TaskEmptyRow(icon: Resource, title: string, desc: string) {
    Row({ space: 12 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph(icon)
          .fontSize(17)
          .fontColor([Light.TEXT_TERTIARY])
      }
      .width(36)
      .height(36)
      .borderRadius(12)
      .backgroundColor(Light.TILE_BG)
      .border({ width: 0.5, color: Light.TILE_BORDER })
      Column({ space: 2 }) {
        Text(title)
          .fontSize(13)
          .fontWeight(500)
          .fontColor(Light.TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
        Text(desc)
          .fontSize(12)
          .lineHeight(16)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .width('100%')
    .padding({ left: 12, right: 14, top: 12, bottom: 12 })
    .borderRadius(20)
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .shadow({ radius: 16, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 5 })
    .alignItems(VerticalAlign.Center)
  }

  /** 任务页顶部指标卡：图标 + 数值 + 说明，两张等宽并排。 */
  @Builder
  TaskMetricTile(icon: Resource, color: string, soft: string, count: number, label: string) {
    Row({ space: 10 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph(icon)
          .fontSize(16)
          .fontColor([color])
      }
      .width(34)
      .height(34)
      .borderRadius(12)
      .backgroundColor(soft)
      Column({ space: 1 }) {
        Text(`${count}`)
          .fontSize(22)
          .fontWeight(700)
          .letterSpacing(-0.3)
          .fontColor(Light.TEXT)
        Text(label)
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .layoutWeight(1)
    .padding({ left: 12, right: 10, top: 12, bottom: 12 })
    .borderRadius(20)
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .shadow({ radius: 14, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 5 })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  TasksTab() {
    Stack({ alignContent: Alignment.TopStart }) {
    Scroll(this.tasksScroller) {
      Column({ space: 14 }) {
        Row() {
          Column({ space: 2 }) {
            Text('任务')
              .fontSize(28)
              .fontWeight(700)
              .letterSpacing(-0.3)
              .fontColor(Light.TEXT)
            Text('后台会话与子智能体')
              .fontSize(12)
              .fontColor(Light.TEXT_SECONDARY)
          }
          .alignItems(HorizontalAlign.Start)
          Blank()
          Row({ space: 5 }) {
            Circle()
              .width(6)
              .height(6)
              .fill(this.mainRunningSessions().length + this.activeSubagentCount() > 0 ? Light.SUCCESS : Light.TEXT_TERTIARY)
            Text(this.mainRunningSessions().length + this.activeSubagentCount() > 0 ? '运行中' : '空闲')
              .fontSize(12)
              .fontWeight(500)
              .fontColor(this.mainRunningSessions().length + this.activeSubagentCount() > 0 ? Light.SUCCESS : Light.TEXT_SECONDARY)
          }
          .height(28)
          .padding({ left: 10, right: 11 })
          .borderRadius(RADIUS_PILL)
          .backgroundColor(Light.TILE_BG)
          .border({ width: 0.5, color: Light.TILE_BORDER })
          .alignItems(VerticalAlign.Center)
        }
        .width('100%')
        .padding({ left: 4, right: 4, top: 2, bottom: 2 })
        .alignItems(VerticalAlign.Center)

        Row({ space: 10 }) {
          this.TaskMetricTile($r('sys.symbol.checkmark_circle'), Light.ACCENT, Light.ACCENT_SOFT,
            this.mainRunningSessions().length, '运行中会话')
          this.TaskMetricTile($r('sys.symbol.person_2'), Light.SUCCESS, Light.SUCCESS_SOFT,
            this.activeSubagentCount(), '活跃子智能体')
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)

        this.StatusHint()

        if (this.mainRunningSessions().length === 0 && this.activeSubagentCount() === 0) {
          this.EmptyCard($r('sys.symbol.checkmark_circle'), '当前没有运行中的任务',
            '会话开始运行或委派子智能体后，会实时显示在这里。')
        } else {
        this.SectionTitle('运行中的会话', `${this.mainRunningSessions().length}`)
        if (this.mainRunningSessions().length === 0) {
          this.TaskEmptyRow($r('sys.symbol.checkmark_circle'), '暂无运行中的会话', '会话开始运行后会实时显示在这里')
        } else {
          Column() {
            ForEach(this.mainRunningSessions(), (item: SessionListItem, index: number) => {
              Column() {
                PressSurface({
                  radius: 20,
                  baseColor: '#00000000',
                  weight: 0,
                  onTap: () => {
                    this.openSession(item, true);
                  }
                }) {
                Row({ space: 12 }) {
                  Stack({ alignContent: Alignment.Center }) {
                    SymbolGlyph($r('sys.symbol.doc_text'))
                      .fontSize(18)
                      .fontColor([Light.ACCENT])
                  }
                  .width(40)
                  .height(40)
                  .borderRadius(13)
                  .backgroundColor(Light.ACCENT_SOFT)
                  Column({ space: 3 }) {
                    Row({ space: 6 }) {
                      Text(this.sessionTitle(item))
                        .fontSize(15)
                        .fontWeight(500)
                        .letterSpacing(0.1)
                        .fontColor(Light.TEXT)
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .layoutWeight(1)
                      Row({ space: 4 }) {
                        Circle()
                          .width(5)
                          .height(5)
                          .fill(Light.SUCCESS)
                        Text('运行中')
                          .fontSize(12)
                          .fontWeight(500)
                          .fontColor(Light.SUCCESS)
                      }
                      .padding({ left: 7, right: 8, top: 3, bottom: 3 })
                      .borderRadius(10)
                      .backgroundColor(Light.SUCCESS_SOFT)
                      .alignItems(VerticalAlign.Center)
                    }
                    .width('100%')
                    .alignItems(VerticalAlign.Center)
                    Text(`${this.sessionCwdLabel(item.cwd)} · ${this.timeLabel(item.updatedAt)}`)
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
                .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                .alignItems(VerticalAlign.Center)
                .borderRadius(20)
                }
                if (index < this.mainRunningSessions().length - 1) {
                  Divider()
                    .strokeWidth(0.5)
                    .color(Light.DIVIDER)
                    .margin({ left: 66, right: 16 })
                }
              }
              .width('100%')
            }, (item: SessionListItem) => `task-run:${item.id}`)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        }

        this.SectionTitle('子智能体', `${this.activeSubagentCount()}`)
        if (this.runningSubagentSessions().length === 0 && this.subagentTrajectoryItems().length === 0) {
          this.TaskEmptyRow($r('sys.symbol.person_2'), '暂无活跃的子智能体', '委派子智能体后，执行进展会显示在这里')
        } else {
          if (this.runningSubagentSessions().length > 0) {
            Column() {
              ForEach(this.runningSubagentSessions(), (item: SessionListItem, index: number) => {
                Column() {
                  PressSurface({
                    radius: 20,
                    baseColor: '#00000000',
                    weight: 0,
                    onTap: () => {
                      this.openSubagentParent(item);
                    }
                  }) {
                  Row({ space: 12 }) {
                    Stack({ alignContent: Alignment.Center }) {
                      SymbolGlyph($r('sys.symbol.person_2'))
                        .fontSize(17)
                        .fontColor([Light.SUCCESS])
                    }
                    .width(40)
                    .height(40)
                    .borderRadius(13)
                    .backgroundColor(Light.SUCCESS_SOFT)
                    Column({ space: 3 }) {
                      Row({ space: 6 }) {
                        Text(this.sessionTitle(item))
                          .fontSize(14)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(Light.TEXT)
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .layoutWeight(1)
                        Row({ space: 4 }) {
                          Circle()
                            .width(5)
                            .height(5)
                            .fill(Light.SUCCESS)
                          Text('运行中')
                            .fontSize(12)
                            .fontWeight(500)
                            .fontColor(Light.SUCCESS)
                        }
                        .padding({ left: 7, right: 8, top: 3, bottom: 3 })
                        .borderRadius(10)
                        .backgroundColor(Light.SUCCESS_SOFT)
                        .alignItems(VerticalAlign.Center)
                      }
                      .width('100%')
                      .alignItems(VerticalAlign.Center)
                      Text(`上级：${this.parentTitleOf(item)} · ${this.sessionCwdLabel(item.cwd)}`)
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
                  .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                  .alignItems(VerticalAlign.Center)
                  .borderRadius(20)
                  }
                  if (index < this.runningSubagentSessions().length - 1 && this.subagentTrajectoryItems().length === 0) {
                    Divider()
                      .strokeWidth(0.5)
                      .color(Light.DIVIDER)
                      .margin({ left: 66, right: 16 })
                  }
                }
                .width('100%')
              }, (item: SessionListItem) => `task-sub:${item.id}`)
            }
            .width('100%')
            .borderRadius(RADIUS_CARD)
            .backgroundColor(Light.SURFACE)
            .border({ width: 0.5, color: Light.BORDER })
            .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
          }
          if (this.subagentTrajectoryItems().length > 0) {
            Column({ space: 8 }) {
              Row({ space: 6 }) {
                SymbolGlyph($r('sys.symbol.person_2'))
                  .fontSize(13)
                  .fontColor([Light.ACCENT])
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
              ForEach(this.subagentTrajectoryItems(), (item: TrajectoryItem) => {
                Column({ space: 6 }) {
                  Row({ space: 8 }) {
                    Text(this.subagentItemTitle(item))
                      .fontSize(14)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(Light.TEXT)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)
                    if (item.model.length > 0) {
                      Text(item.model)
                        .fontSize(12)
                        .fontColor(Light.ACCENT)
                        .padding({ left: 7, right: 7, top: 2, bottom: 2 })
                        .borderRadius(8)
                        .backgroundColor(Light.ACCENT_SOFT)
                    }
                  }
                  .width('100%')
                  .alignItems(VerticalAlign.Center)
                  if (item.body.length > 0) {
                    Text(item.body)
                      .fontSize(12)
                      .lineHeight(18)
                      .fontColor(Light.TEXT_SECONDARY)
                      .maxLines(4)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .width('100%')
                  }
                  if (item.elapsedMs > 0) {
                    Text(`耗时 ${Math.max(1, Math.round(item.elapsedMs / 1000))} 秒`)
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
              }, (item: TrajectoryItem) => `task-subitem:${item.id}`)
            }
            .width('100%')
          }
        }
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 16, bottom: 110 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
    .scrollBar(BarState.Off)
    .onScroll((_xOffset: number, yOffset: number): void => {
      const scrolled: boolean = yOffset > 6;
      if (scrolled !== this.tasksScrolled) {
        this.tasksScrolled = scrolled;
      }
    })
    if (this.tasksScrolled) {
      this.TopGlassOverlay()
    }
    }
    .width('100%')
    .height('100%')
    .onAppear(() => {
      this.hub.refreshSessions().catch((_err: Object): void => {});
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
              .fill(this.hostIdValue(id).length === 0 ? Light.SUCCESS : this.hostStatusColor(status))
            Text(this.hostIdValue(id).length === 0
              ? '本地核心 · 在线'
              : `${provider === 'native' ? '原生远端' : '远端主机'} · ${this.hostStatusLabel(status)}`)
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
        .fill(this.hostIdValue(id).length === 0 ? Light.SUCCESS : this.hostStatusColor(status))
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
            SymbolGlyph($r('sys.symbol.sun_max'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general:locale') {
            SymbolGlyph($r('sys.symbol.list_bullet'))
              .fontSize(18)
              .fontColor([Light.ICON])
          } else if (iconKind === 'general:ui-conversation') {
            SymbolGlyph($r('sys.symbol.message_fill'))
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
  DefaultAccountAvatar(size: number) {
    Stack({ alignContent: Alignment.Center }) {
      SymbolGlyph($r('sys.symbol.person_fill'))
        .fontSize(size * 0.52)
        .fontColor([Light.AVATAR_FG])
    }
    .width(size)
    .height(size)
    .borderRadius(size / 2)
    .backgroundColor(Light.AVATAR_BG)
    .border({ width: 0.5, color: Light.TILE_BORDER })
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
            this.DefaultAccountAvatar(56)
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
    Stack({ alignContent: Alignment.TopStart }) {
    Scroll(this.meScroller) {
      Column({ space: 16 }) {
        Column({ space: 4 }) {
          Text('我的')
            .fontSize(28)
            .fontWeight(700)
            .letterSpacing(-0.2)
            .fontColor(Light.TEXT)
          Text('外观、模型与连接设置')
            .fontSize(12)
            .fontColor(Light.TEXT_SECONDARY)
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ left: 4, top: 4, bottom: 2 })
        // 账号管理放最上方，主机与连接信息统一收进同一张简洁卡片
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
              Row({ space: 12 }) {
                this.AccountAvatar(40)
                Column({ space: 2 }) {
                  Text(this.accountDisplayName())
                    .fontSize(15)
                    .fontWeight(600)
                    .fontColor(Light.TEXT)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(this.accountSubtitle())
                    .fontSize(12)
                    .lineHeight(15)
                    .fontColor(Light.TEXT_SECONDARY)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                Text('账号管理')
                  .fontSize(12)
                  .fontWeight(500)
                  .fontColor(Light.ACCENT)
                  .padding({ left: 11, right: 11, top: 6, bottom: 6 })
                  .borderRadius(RADIUS_PILL)
                  .backgroundColor(Light.ACCENT_SOFT)
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 13, bottom: 13 })
              .alignItems(VerticalAlign.Center)
              .opacity(this.accountEntered ? 1 : 0)
              .translate({ y: this.accountEntered ? 0 : 6 })
              .animation({ duration: 280, curve: Curve.EaseOut })
            }
          } else {
            Row({ space: 12 }) {
              this.DefaultAccountAvatar(40)
              Column({ space: 2 }) {
                Text('账号管理')
                  .fontSize(15)
                  .fontWeight(600)
                  .fontColor(Light.TEXT)
                Text(this.accountLoginActive() ? '正在等待完成登录…' : '登录 DeepSeek 账号同步余额与用量')
                  .fontSize(12)
                  .lineHeight(15)
                  .fontColor(Light.TEXT_SECONDARY)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              Button(this.accountSignInBusy ? '准备中…'
                : (this.accountLoginActive() ? '继续登录' : '登录'))
                .fontSize(12)
                .fontWeight(600)
                .height(34)
                .padding({ left: 16, right: 16 })
                .backgroundColor(Light.ACCENT)
                .fontColor(Light.ON_ACCENT)
                .borderRadius(17)
                .enabled(!this.accountSignInBusy)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => {
                  if (this.accountLoginActive()) {
                    this.resumeAccountSignIn();
                  } else {
                    this.beginAccountSignIn();
                  }
                })
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: 13, bottom: 13 })
            .alignItems(VerticalAlign.Center)
          }

          Divider()
            .strokeWidth(0.5)
            .color(Light.DIVIDER)
            .margin({ left: 14, right: 14 })

          Column({ space: 8 }) {
            Row({ space: 7 }) {
              Circle({ width: 7, height: 7 })
                .fill(this.phaseColor())
              Text(this.activeHostLabel())
                .fontSize(13)
                .fontWeight(600)
                .fontColor(Light.TEXT)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .constraintSize({ maxWidth: 110 })
              Text(`· ${this.phaseLabel()}`)
                .fontSize(12)
                .fontWeight(500)
                .fontColor(this.snap.phase === HubPhase.LIVE ? Light.SUCCESS : Light.WARNING)
                .maxLines(1)
              if (this.snap.authority.length > 0) {
                Text(`· ${this.snap.authority}`)
                  .fontSize(12)
                  .fontColor(Light.TEXT_TERTIARY)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .layoutWeight(1)
              } else {
                Blank()
              }
              Text('管理')
                .fontSize(12)
                .fontWeight(500)
                .fontColor(Light.ACCENT)
                .padding({ left: 11, right: 11, top: 6, bottom: 6 })
                .borderRadius(RADIUS_PILL)
                .backgroundColor(Light.ACCENT_SOFT)
                .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
                .onClick(() => {
                  this.openHostPicker();
                })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)

            if (!this.hostPickerOpen && (this.hostsLoading || this.hostsError.length > 0)) {
              Text(this.hostsLoading ? '正在读取主机…' : this.hostsError)
                .fontSize(12)
                .fontColor(this.hostsError.length > 0 ? Light.DANGER : Light.TEXT_TERTIARY)
                .width('100%')
                .maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }

            if (this.snap.lastError.length > 0) {
              Text(this.snap.lastError)
                .fontSize(12)
                .lineHeight(18)
                .fontColor(Light.DANGER)
                .width('100%')
                .maxLines(3)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
          }
          .width('100%')
          .padding({ left: 14, right: 14, top: 11, bottom: 11 })
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')
        .borderRadius(24)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 20, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 7 })
        // 设置项直接整合在设置页（我的）内，不再经过设置中心抽屉首页。
        this.SectionTitle('外观与个性化', '')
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

        if (this.generalGroups().length > 0) {
          this.SectionTitle('通用设置', '')
          Column() {
            ForEach(this.generalGroups(), (group: SettingGroup, index: number) => {
              this.MeFeatureRow(this.generalGroupIconKind(group.title), this.generalGroupLabel(group.title), `general:${group.title}`)
              if (index < this.generalGroups().length - 1) {
                Divider().strokeWidth(0.5).color(Light.DIVIDER).margin({ left: 56, right: 16 })
              }
            }, (group: SettingGroup) => group.title)
          }
          .width('100%')
          .borderRadius(RADIUS_CARD)
          .backgroundColor(Light.SURFACE)
          .border({ width: 0.5, color: Light.BORDER })
          .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
        }

        this.SectionTitle('模型与对话', '')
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

        this.SectionTitle('扩展', '')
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

        this.SectionTitle('系统与运行', '')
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

        this.SectionTitle('连接与设备', '')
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

        this.SectionTitle('关于', '')
        Column() {
          this.MeFeatureRow('about', '关于 DSHM', 'about')
        }
        .width('100%')
        .borderRadius(RADIUS_CARD)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })
        .shadow({ radius: 18, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 6 })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 18, bottom: 110 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.TopStart)
    .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
    .scrollBar(BarState.Off)
    .onScroll((_xOffset: number, yOffset: number): void => {
      const scrolled: boolean = yOffset > 6;
      if (scrolled !== this.meScrolled) {
        this.meScrolled = scrolled;
      }
    })
    if (this.meScrolled) {
      this.TopGlassOverlay()
    }
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  ComposerChip(kind: string, label: string, active: boolean) {
    Row({ space: 5 }) {
      if (kind === 'model') {
        WebUiIcon({ glyph: WebUiGlyph.MODEL, iconSize: 15, color: active ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
      } else if (kind === 'permission') {
        WebUiIcon({ glyph: this.currentPermissionGlyph(), iconSize: 15, color: active ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
      } else if (kind === 'commands') {
        SymbolGlyph($r('sys.symbol.code'))
          .fontSize(14)
          .fontColor([active ? Light.ACCENT : Light.TEXT_SECONDARY])
      } else if (kind === 'files') {
        SymbolGlyph($r('sys.symbol.folder'))
          .fontSize(14)
          .fontColor([active ? Light.ACCENT : Light.TEXT_SECONDARY])
      } else if (kind === 'attach') {
        SymbolGlyph($r('sys.symbol.paperclip'))
          .fontSize(14)
          .fontColor([active ? Light.ACCENT : Light.TEXT_SECONDARY])
      } else if (kind === 'camera') {
        SymbolGlyph($r('sys.symbol.picture'))
          .fontSize(14)
          .fontColor([active ? Light.ACCENT : Light.TEXT_SECONDARY])
      } else if (kind === 'plan') {
        WebUiIcon({ glyph: WebUiGlyph.PLAN, iconSize: 15, color: active ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
      } else if (kind === 'goal') {
        WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 15, color: active ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
      }
      Text(kind === 'permission' ? this.permissionLabel()
        : (kind === 'model' ? this.modelLabel() : label))
        .fontSize(12)
        .fontWeight(active ? 600 : 400)
        .fontColor(active ? Light.ACCENT : Light.TEXT_SECONDARY)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .constraintSize({ maxWidth: 130 })
    }
    .constraintSize({ minHeight: 44 })
    .padding({ left: 10, right: 12 })
    .borderRadius(17)
    .backgroundColor(active ? Light.ACCENT_SOFT : Light.SURFACE_ALT)
    .systemMaterial(tintedMaterial('thin', true, Light.GLASS_FILL, false))
    .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
    .onClick(() => {
      this.onComposerChip(kind);
    })
  }

  /** Codex 风格思考强度滑块：顶部档位标签 + 模型名，下方宽轨道；最高档淡入蓝紫渐变与流动星尘。 */
  @Builder
  EffortSliderCard() {
    Column({ space: 10 }) {
      Column({ space: 3 }) {
        Text(this.effortDisplayName(this.modelPickEffort))
          .fontSize(18)
          .fontWeight(600)
          .fontColor(this.isModelPickMaxEffort()
            ? '#b06dff'
            : (this.isModelPickOffEffort() ? (NATIVE_DARK ? '#9AA3B2' : '#4B5563') : Light.ACCENT))
          .padding({ left: 12, right: 12, top: 5, bottom: 5 })
          .borderRadius(10)
          .backgroundColor(this.isModelPickMaxEffort()
            ? (NATIVE_DARK ? '#3A2358' : '#F1E8FF')
            : (NATIVE_DARK ? '#20304A' : '#EEF1F6'))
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
            .backgroundColor(NATIVE_DARK ? '#2B2E38' : '#E9EBF0')
            .position({ x: 0, y: 14 })
            .hitTestBehavior(HitTestMode.None)
          Row()
            .width(this.effortFillWidth())
            .height(EFFORT_TRACK_HEIGHT)
            .borderRadius(EFFORT_TRACK_HEIGHT / 2)
            .linearGradient({
              angle: 90,
              colors: [[NATIVE_DARK ? '#1F73E8' : '#0169cc', 0], ['#4C8DFF', 1]]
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
                ? '#CCFFFFFF' : (NATIVE_DARK ? '#80FFFFFF' : '#66000000'))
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
            .border({ width: 0.5, color: NATIVE_DARK ? '#26FFFFFF' : '#14000000' })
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
        .accessibilityText(`思考强度滑块，当前${this.effortDisplayName(this.modelPickEffort)}`)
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
    .systemMaterial(tintedMaterial('thin', true, NATIVE_DARK ? '#66000000' : '#E6FFFFFF', false))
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
            .backgroundColor(NATIVE_DARK ? '#24365E' : '#E6EEFF')
        }
      }
      .width('100%')
      .height(58)
      .padding({ left: 18, right: 16 })
      .linearGradient({
        angle: 120,
        colors: this.isModelRowSelected(model)
          ? (NATIVE_DARK
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (NATIVE_DARK
            ? [['#181A21', 0], ['#181A21', 1]]
            : [['#FFFFFF', 0], ['#FFFFFF', 1]])
      })
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
      .onClick(() => { this.pickModel(model); })

      if (!last) {
        Divider()
          .color(NATIVE_DARK ? '#14FFFFFF' : '#0B0F172A')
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
          this.WebEmptyCard(WebUiGlyph.MODEL, '暂无可用模型', '模型目录会在连接 Host 后自动读取。')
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
            this.WebEmptyCard(WebUiGlyph.SHIELD, '暂无权限选项', '权限预设目录会在连接 Host 后自动读取。')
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
          WebUiIcon({ glyph: WebUiGlyph.PLAN, iconSize: 18, color: this.homePlanNext ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
        } else if (kind === 'goal') {
          WebUiIcon({ glyph: WebUiGlyph.GOAL, iconSize: 18, color: this.homeGoalNext.length > 0 ? Light.ACCENT : Light.TEXT_SECONDARY, strokeWidth: 1.15 })
        } else {
          SymbolGlyph($r('sys.symbol.code'))
            .fontSize(18)
            .fontColor([Light.TEXT_SECONDARY])
        }
      }
      .width(40)
      .height(40)
      .borderRadius(RADIUS_PILL)
      .backgroundColor(kind === 'plan' && this.homePlanNext
        || kind === 'goal' && this.homeGoalNext.length > 0 ? Light.ACCENT_SOFT : Light.TILE_BG)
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
        Text(this.homePlanNext ? '已开启' : '关闭')
          .fontSize(12)
          .fontWeight(600)
          .fontColor(this.homePlanNext ? Light.ACCENT : Light.TEXT_TERTIARY)
          .padding({ left: 10, right: 10, top: 5, bottom: 5 })
          .borderRadius(12)
          .backgroundColor(this.homePlanNext ? Light.ACCENT_SOFT : Light.SURFACE_ALT)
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
          this.homePlanNext ? '新会话会先制定计划再执行' : '先规划步骤，再开始执行')
        this.ComposerActionRow(4, 'goal', '目标',
          this.homeGoalNext.length > 0 ? `已设定：${this.homeGoalNext}` : '设定新会话的长期目标')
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
          Text('目标会附加到新会话，Agent 会围绕它持续推进')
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
      .enabled(this.homeGoalDraft.trim().length > 0)
      .opacity(this.homeGoalDraft.trim().length > 0 ? 1 : 0.4)
      .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_SMALL })
      .onClick(() => {
        this.submitHomeGoal();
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
          this.EmptyCard($r('sys.symbol.code'), '暂无可用命令', '当前会话没有返回斜杠命令目录。')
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
    return selected !== undefined ? this.sessionCwdLabel(selected.cwd) : '当前会话';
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
          this.EmptyCard($r('sys.symbol.folder'), '暂无可显示的文件', '当前会话没有返回工作区文件列表。')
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
            .backgroundColor(NATIVE_DARK ? '#24365E' : '#E6EEFF')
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
          ? (NATIVE_DARK
            ? [['#1C2A45', 0], ['#25213D', 1]]
            : [['#EFF5FF', 0], ['#F5F1FF', 1]])
          : (NATIVE_DARK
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
          .color(NATIVE_DARK ? '#14FFFFFF' : '#0B0F172A')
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
          this.WebEmptyCard(WebUiGlyph.MODEL, '暂无模型', '连接 Host 后自动读取模型目录与提供方。')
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
          this.EmptyCard($r('sys.symbol.key'), '暂无凭据引用', 'Host 返回的凭据引用会显示在这里。')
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

  private experimentalPluginModules(): string[] {
    // 与内置核心 cordis.patch.yml 的实验性插件条目一一对应（按实际模块名，不是 bundle 别名）。
    return [
      '@deepseek-ai/dsh-client-ui-connectors',
      '@deepseek-ai/dsh-client-ui-exec-host',
      '@deepseek-ai/dsh-client-ui-office-frame-forwarding',
      '@deepseek-ai/dsh-client-ui-plugin-market',
      '@deepseek-ai/dsh-client-ui-read-aloud',
      '@deepseek-ai/dsh-client-ui-slot-inspector',
      '@deepseek-ai/dsh-exec-host',
      '@deepseek-ai/dsh-exec-host-ssh-config',
      '@deepseek-ai/dsh-experimental-api-speech-to-text',
      '@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-client-ui-cot-translation',
      '@deepseek-ai/dsh-experimental-client-ui-forge',
      '@deepseek-ai/dsh-experimental-client-ui-stats',
      '@deepseek-ai/dsh-experimental-client-ui-voice-input',
      '@deepseek-ai/dsh-experimental-forge',
      '@deepseek-ai/dsh-experimental-forge-github',
      '@deepseek-ai/dsh-experimental-forge-session',
      '@deepseek-ai/dsh-experimental-inspector',
      '@deepseek-ai/dsh-experimental-liveshare',
      '@deepseek-ai/dsh-experimental-session-inspector',
      '@deepseek-ai/dsh-experimental-speech-to-text',
      '@deepseek-ai/dsh-experimental-speech-to-text-sensevoice',
      '@deepseek-ai/dsh-experimental-tool-worktree',
      '@deepseek-ai/dsh-experimental-translator',
      '@deepseek-ai/dsh-experimental-worktree',
      '@deepseek-ai/dsh-forge-gitlab',
      '@deepseek-ai/dsh-plugin-market',
      '@deepseek-ai/dsh-read-aloud',
      '@deepseek-ai/dsh-session-auto-resume',
      '@deepseek-ai/dsh-session-query-sqlite',
      '@deepseek-ai/dsh-session-title-all-prompts-llm',
      '@deepseek-ai/dsh-skill-badge',
      '@deepseek-ai/dsh-speech-to-text-deepseek',
      '@deepseek-ai/dsh-terminal',
      '@deepseek-ai/dsh-terminal-panel',
      '@deepseek-ai/dsh-text-to-speech',
      '@deepseek-ai/dsh-text-to-speech-deepseek',
      '@deepseek-ai/dsh-timeline',
      '@deepseek-ai/dsh-tool-exec-host',
      '@deepseek-ai/dsh-tool-ralph',
      '@deepseek-ai/dsh-tool-session-query',
      '@deepseek-ai/dsh-tool-terminal',
      '@deepseek-ai/dsh-workflow-ptc'
    ];
  }

  /** 仅展示官方实验性插件与用户自行安装的插件 */
  private visiblePlugins(): PluginItem[] {
    this.ensureDerived();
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
          this.WebEmptyCard(WebUiGlyph.PLUGIN, '暂无插件',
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
                  Text(`${plugin.enabled ? '已启用' : '未启用'}${plugin.phase.length > 0 ? ' · ' + plugin.phase : ''}${this.experimentalPluginModules().indexOf(plugin.moduleName) >= 0 ? ' · 官方实验性' : ' · 用户安装'}`)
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
          this.EmptyCard($r('sys.symbol.lightbulb'), '暂无技能', '当前 Host 没有返回技能清单。')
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
          this.EmptyCard($r('sys.symbol.person_2'), '暂无预设', '当前 Host 没有返回 Agent 预设。')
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

  private timeText(ms: number): string {
    if (ms <= 0) {
      return '—';
    }
    if (ms < 1000) {
      return `${ms} 毫秒`;
    }
    return `${(ms / 1000).toFixed(1)} 秒`;
  }

  /** 通用设置分组列表行：只做入口，具体修改进入对应设置项子页。 */
  @Builder
  GeneralSettingRow(item: SettingItem, last: boolean) {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 2 }) {
          Row({ space: 6 }) {
            Text(this.generalItemLabel(item))
              .fontSize(15)
              .fontWeight(500)
              .fontColor(Light.TEXT)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            if (item.userSet) {
              Text('已修改')
                .fontSize(12)
                .fontColor(Light.WARNING)
                .padding({ left: 5, right: 5, top: 1, bottom: 1 })
                .borderRadius(6)
                .backgroundColor(Light.WARNING_SOFT)
            }
          }
          .alignItems(VerticalAlign.Center)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(this.generalItemSummary(item))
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

      if (!last) {
        Divider()
          .color(Light.HAIRLINE)
          .strokeWidth(0.8)
          .margin({ left: 16, right: 16 })
      }
    }
    .width('100%')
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
    Scroll() {
      Column({ space: 12 }) {
        this.GeneralNoteBanner()
        if (this.generalActiveItems().length === 0) {
          this.WebEmptyCard(WebUiGlyph.SETTINGS, '该分组暂无可调项', '连接 Host 后会自动读取这一分组的设置。')
        } else {
          Column() {
            ForEach(this.generalActiveItems(), (item: SettingItem, index: number) => {
              this.GeneralSettingRow(item, index === this.generalActiveItems().length - 1)
            }, (item: SettingItem) => item.key)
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
    }
    .width('100%')
    .layoutWeight(1)
    .align(Alignment.TopStart)
    .scrollBar(BarState.Off)
  }

  /** 单个设置项子页：展示说明与控件，保存/恢复默认由底部沉浸光感按钮触发。 */
  @Builder
  GeneralItemPageBody(item: SettingItem) {
    Scroll() {
      Column({ space: 12 }) {
        this.GeneralNoteBanner()
        Column({ space: 12 }) {
          if (this.generalItemHint(item).length > 0) {
            Text(this.generalItemHint(item))
              .fontSize(13)
              .lineHeight(19)
              .fontColor(Light.TEXT_SECONDARY)
              .width('100%')
          }
          if (item.userSet) {
            Row() {
              Text('已修改')
                .fontSize(12)
                .fontColor(Light.WARNING)
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                .borderRadius(7)
                .backgroundColor(Light.WARNING_SOFT)
              Blank()
              Text(`当前值 ${this.generalItemSummary(item)}`)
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
              Text(this.generalItemLabel(item))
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
                    Text(choice.label.length > 0 ? choice.label : choice.value)
                      .fontSize(15)
                      .fontWeight(500)
                      .fontColor(Light.TEXT)
                      .maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    if (choice.label.length > 0 && choice.label !== choice.value) {
                      Text(choice.value)
                        .fontSize(12)
                        .fontColor(Light.TEXT_TERTIARY)
                    }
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
            Text(this.generalItemSummary(item))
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
          this.WebEmptyCard(WebUiGlyph.SETTINGS, '设置项已不存在', '返回上一页重新选择设置项。')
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
            Text(this.timeText(this.snap.statsLlmMs)).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('工具用时').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(this.timeText(this.snap.statsToolMs)).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('首字延迟').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.timeText(this.snap.statsTtftMs)} · ${this.snap.statsTtftSteps} 步`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
          Divider().strokeWidth(0.5).color(Light.DIVIDER)
          Row() {
            Text('解码速度').fontSize(13).fontColor(Light.TEXT_SECONDARY).layoutWeight(1)
            Text(`${this.snap.statsDecodeTokens} tokens · ${this.timeText(this.snap.statsDecodeMs)}`).fontSize(13).fontColor(Light.TEXT)
          }.width('100%')
        }
        .width('100%')
        .padding(14)
        .borderRadius(18)
        .backgroundColor(Light.SURFACE)
        .border({ width: 0.5, color: Light.BORDER })

        this.SectionTitle('Token 用量', '')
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
          this.WebEmptyCard(WebUiGlyph.MODEL, '暂无可用模型', '模型目录会在连接 Host 后自动读取。')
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
                  Text(`有效期至 ${this.clockLabel(this.hostPairExpires)}`)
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
            Text(this.headsetVoiceText(this.headsetVoiceStatus))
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
              Text(this.headsetVoiceText(this.headsetVoiceStatus))
                .fontSize(13)
                .fontColor(Light.TEXT)
                .maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.headsetVoiceEnabled(this.headsetVoiceStatus) })
                .onChange((isOn: boolean) => {
                  this.toggleHeadsetVoice(isOn);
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
          Text(this.headsetVoiceEnabled(this.headsetVoiceStatus) ? '关闭耳机语音' : '开启耳机语音')
            .fontSize(15)
            .fontWeight(600)
            .fontColor(this.headsetVoiceEnabled(this.headsetVoiceStatus) || this.nativeDark
              ? Color.White : '#1F2937')
        }
          .height(50)
          .width('100%')
          .padding(0)
          .backgroundColor(Color.Transparent)
          .systemMaterial(actionButtonMaterial(this.headsetVoiceEnabled(this.headsetVoiceStatus)
            ? this.systemNeutralTint() : this.systemAccentTint()))
          .onClick(() => {
            this.toggleHeadsetVoice(!this.headsetVoiceEnabled(this.headsetVoiceStatus));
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
          if (page === 'cloud') {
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
  private bottomActionTransition(): TransitionEffect {
    return TransitionEffect.OPACITY.animation({ duration: 260, curve: Curve.EaseOut })
      .combine(TransitionEffect.translate({ x: 64, y: 12 }).animation({
        duration: 320,
        curve: curves.springMotion(0.34, 0.86)
      }));
  }

  /** 底部操作按钮仅播放入场动画，退场直接移除，避免父子页按钮进出场叠播。 */
  private bottomActionEnterTransition(): TransitionEffect {
    return TransitionEffect.asymmetric(this.bottomActionTransition(), TransitionEffect.IDENTITY);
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
          this.EmptyCard($r('sys.symbol.doc_text'), '该工作区暂无会话', '在首页输入任务或点击「+」即可在该工作区新建会话。')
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
              .onClick(() => { this.openSession(item); })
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
      } else if (this.sheet === 'goal') {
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
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.house_fill'))
          .fontColor([this.tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.house_fill'))
          .fontColor([this.tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '首页'))

      TabContent() {
        this.SessionsTab()
      }
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.message_fill'))
          .fontColor([this.tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.message_fill'))
          .fontColor([this.tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '会话'))

      TabContent() {
        this.TasksTab()
      }
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.list_bullet_square_fill'))
          .fontColor([this.tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.list_bullet_square_fill'))
          .fontColor([this.tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '任务'))

      TabContent() {
        this.MeTab()
      }
      .tabBar(new BottomTabBarStyle({
        normal: new SymbolGlyphModifier($r('sys.symbol.person_fill'))
          .fontColor([this.tabBarIconColor(false, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE),
        selected: new SymbolGlyphModifier($r('sys.symbol.person_fill'))
          .fontColor([this.tabBarIconColor(true, dark)])
          .renderingStrategy(SymbolRenderingStrategy.SINGLE)
      }, '我的'))
    }
    .width('100%')
    .height('100%')
    .barOverlap(true)
    .vertical(false)
    .barPosition(BarPosition.End)
    .barHeight(this.keyboardOpen ? 0 : 56)
    .barFloatingStyle(this.keyboardOpen ? undefined : {
      barBottomMargin: 14,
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
      this.tab = this.tabFromIndex(index);
      if (this.tab === TAB_ME && prevTab !== TAB_ME) {
        this.refreshAccountHeader();
      }
      /* 页签栏自身的点按/滑动已由旁听层处理；内容区横滑翻页时补一次触觉反馈。 */
      if (!programmatic && !fromTabBar) {
        this.tabScrubHaptic();
      }
    })
    if (!this.keyboardOpen) {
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
    .width('100%')
    .height('100%')
    .onAreaChange((_oldArea: Area, newArea: Area) => {
      this.tabBarMonitorWidth = Number(newArea.width);
    })
  }

  private rootTabsThemes(): boolean[] {
    return [this.tabsThemeDark];
  }

  /** 应用氛围背景：根页与消息页各自持有一份，消息页滑入时可完整盖住原页面，保持视觉连续。 */
  @Builder
  AmbientBackdrop() {
    Column() {
      Column()
        .width(460)
        .height(460)
        .borderRadius(230)
        .radialGradient({
          center: ['50%', '50%'],
          radius: 230,
          colors: [[Light.CIRCLE_1, 0], [Light.CIRCLE_1_END, 1]]
        })
        .position({ x: -140, y: -150 })
      Column()
        .width(430)
        .height(430)
        .borderRadius(215)
        .radialGradient({
          center: ['50%', '50%'],
          radius: 215,
          colors: [[Light.CIRCLE_2, 0], [Light.CIRCLE_2_END, 1]]
        })
        .position({ x: 220, y: 20 })
      Column()
        .width(420)
        .height(420)
        .borderRadius(210)
        .radialGradient({
          center: ['50%', '50%'],
          radius: 210,
          colors: [[Light.CIRCLE_3, 0], [Light.CIRCLE_3_END, 1]]
        })
        .position({ x: 170, y: 900 })
      Column()
        .width(420)
        .height(420)
        .borderRadius(210)
        .radialGradient({
          center: ['50%', '50%'],
          radius: 210,
          colors: [[Light.CIRCLE_4, 0], [Light.CIRCLE_4_END, 1]]
        })
        .position({ x: -160, y: 1360 })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Light.BG)
    .linearGradient({
      angle: 150,
      colors: [[Light.GRAD_1, 0], [Light.GRAD_2, 0.32], [Light.GRAD_3, 0.62], [Light.GRAD_4, 1]]
    })
    .hitTestBehavior(HitTestMode.None)
  }

  build() {
    Stack() {
      // 氛围背景层：落在内容下方，为 HDS 标题栏/悬浮页签和顶部玻璃提供可透视内容
      this.AmbientBackdrop()

      Column() {
        /*
         * 沉浸光感采用官方 Demo 的 HDS 组件轨道（API 23+）：
         *   · 标题栏材质写在 HdsNavigation titleBar.style.systemMaterialEffect；
         *   · 底部悬浮页签走 HdsTabs 的 barOverlap + vertical(false) + barPosition(End)
         *     + barFloatingStyle.systemMaterialEffect；
         *   · 普通内容区不挂 systemMaterial（官方明确不在生效范围内）；
         *   · 会话页顶部搜索框、按钮与归档滑块放进标题栏 stackBuilder / bottomBuilder 内再挂材质。
         */
        HdsNavigation() {
          Stack() {
            // 原页面常驻垫底：进入时线性左移让位，退出时反向回位，同时保留列表滚动位置
            Stack() {
              /* HdsTabs 会缓存底栏样式与材质；用 ForEach 主题 key 强制销毁重建页签树，避免复用旧节点。 */
              ForEach(this.rootTabsThemes(), (dark: boolean) => {
                this.RootTabsStack(dark)
              }, (dark: boolean): string => dark ? 'root-tabs-dark' : 'root-tabs-light')
            }
            .width('100%')
            .height('100%')
            .translate({ x: this.detailRootOffset() })
            .hitTestBehavior(this.detailOpen ? HitTestMode.None : HitTestMode.Default)

            if (this.detailOpen || this.detailTitleVisible) {
              this.ConversationView()
            }
          }
          .width('100%')
          .height('100%')
        }
        .width('100%')
        .height('100%')
        .mode(NavigationMode.Stack)
        .hideBackButton(true)
        .hideTitleBar(!this.detailTitleVisible, false)
        .titleMode(HdsNavigationTitleMode.MINI)
        .bindToScrollable(this.detailOpen
          ? [this.detailScroller]
          : [this.homeScroller, this.sessionsScroller, this.tasksScroller, this.meScroller])
        .titleBar({
          content: this.detailTitleBarContent(),
          style: {
            scrollEffectOpts: {
              enableScrollEffect: true,
              scrollEffectType: ScrollEffectType.IMMERSIVE_GRADIENT_BLUR,
              blurEffectiveStartOffset: LengthMetrics.vp(0),
              blurEffectiveEndOffset: LengthMetrics.vp(24)
            },
            blurStrategy: BlurStrategy.ENABLE,
            /*
             * 明亮版统一沉浸：顶部原始态完全透明；上滑后由浅色玻璃 + 模糊接管，
             * maskExtraHeight 归零去掉系统深色模式在状态栏交界处留下的黑色渐变阴影。
             */
            originalStyle: {
              backgroundStyle: {
                backgroundColor: NATIVE_DARK ? '#00000000' : '#00FFFFFF',
                maskExtraHeight: 0,
                blurRadius: 0
              }
            },
            scrollEffectStyle: {
              backgroundStyle: {
                backgroundColor: NATIVE_DARK ? '#CC000000' : '#D9FFFFFF',
                maskExtraHeight: 0,
                blurRadius: 24
              }
            },
            systemMaterialEffect: {
              materialType: hdsMaterial.MaterialType.IMMERSIVE,
              materialLevel: hdsMaterial.MaterialLevel.GENTLE
            }
          }
        })
      }
      .width('100%')
      .height('100%')
      .backgroundColor(Color.Transparent)

      // 功能浮层自带页面内蒙层（配合 enableOutsideInteractive: true 避免弹出瞬间被连续点击误关）
      if (this.featureSheetVisible) {
        Row()
          .width('100%')
          .height('100%')
          .backgroundColor(NATIVE_DARK ? '#66000000' : '#33000000')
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
          onDisappear: () => { this.hostPickerOpen = false; }
        })

      Column()
        .width(1)
        .height(1)
        .position({ x: 0, y: 0 })
        .hitTestBehavior(HitTestMode.None)
        .bindSheet($$this.featureSheetVisible, this.FeatureSheetLayer(), {
          preferType: SheetType.BOTTOM,
          height: this.sheet === 'settings' && (this.settingsTab === 'theme' || this.settingsTab === 'style')
            ? 384
            : (this.sheet === 'composer'
              ? 566
              : (this.sheet === 'goal' ? 420 : (this.accountWebVisible() ? 760 : 620))),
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
    .width('100%')
    .height('100%')
      .onAreaChange((_oldArea: Area, newArea: Area) => {
        const next: number = Number(newArea.width);
        if (next > 0 && Math.abs(next - this.shellWidth) > 0.5) {
          this.shellWidth = next;
        }
      })
  }
}
