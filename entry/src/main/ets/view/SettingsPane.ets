/**
 * 设置页（D1 §7.6 / D3 §1）。
 *
 * 五个页签：通用 / 模型 / 凭据 / 插件 / 设备。
 *
 * 规格要点：
 *   - 每个设置项都带**说明文字**（D3 §4 文案纪律：不能只有名字）；
 *   - 凭据**只呈现状态，绝不含明文值**（D1 §11.5 S3/S4）；
 *   - 插件页展示 cordis fiber 阶段与启用状态；
 *   - 设备页列出 Host、接入级别（L0/L1）与授权状态，并给出配对/吊销入口（D1 §6.4）。
 */

import { KeyCode } from '@kit.InputKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { accessibility } from '@kit.AccessibilityKit';
import {
  AboutInfo,
  AgentPresetRow,
  CredentialItem,
  emptyCoreView,
  Fs,
  HostRecord,
  ModelOption,
  ModelSelection,
  Radius,
  PluginItem,
  PermissionOption,
  SettingGroup,
  SettingItem,
  SkillRow,
  Sp,
  Sz,
  settingsSectionLabelRes
} from 'appstate';
import type { CoreVersionRow, CoreViewState, PanelDescriptor, PiAiProviderView } from 'appstate';
import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';
import { SettingsInventory } from './SettingsInventory';
import { SettingsGeneral } from './SettingsGeneral';
import { desktopPresetVisible, emptyDesktopCodingToolsSnapshot } from '../desktop/DesktopCodingTools';
import type { DesktopCodingToolsSnapshot } from '../desktop/DesktopCodingTools';
import { SettingsDevice } from './SettingsDevice';
import { SettingsModels } from './SettingsModels';
import { SettingsPlugins } from './SettingsPlugins';
import { SettingsPresets } from './SettingsPresets';
import { SettingsSkills } from './SettingsSkills';
import { SettingsCore } from './SettingsCore';
import { DesktopCloudSyncSettings } from '../desktop/DesktopCloudSyncSettings';
import lazy { AboutPanel } from './AboutPanel';
import { DesktopAccountSettings } from '../desktop/DesktopAccountSettings';
import { DesktopRemoteConnection } from '../desktop/DesktopRemoteConnection';
import { DESKTOP_REMOTE_CONNECTION } from '../desktop/DesktopRemoteConnectionModel';
import type { DesktopRemoteFeedbackAccess } from '../desktop/DesktopRemoteFeedback';
import type { DesktopAccountSettingsIdentity } from '../desktop/DesktopAccountSettingsModel';
import type { DesktopAccountDetailsAccess } from '../desktop/DesktopAccountDetails';
import type { DesktopGeneralHostAccess } from '../desktop/DesktopGeneralHostPreferences';
import type { DesktopModelProviderAccess } from '../desktop/DesktopModelProviderReadiness';
import type { DesktopHostActions } from '../desktop/DesktopHostActions';
import type { DesktopPresetDefaultSync } from '../desktop/DesktopPresetDefaults';
import { DESKTOP_NATIVE_PLUGIN_SECTION, DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION, DesktopNativePluginSurface,
  reportDesktopSettingsSharedPresence } from '../desktop/DesktopNativePluginSurface';
import type { DesktopNativeDomainRegistrySlot } from '../desktop/DesktopNativePluginSurface';
import { DesktopSettingsDomainSlot, DesktopSettingsDomainRegistry, DesktopDomainRefreshGate,
  desktopDomainSectionId, desktopDomainSlotHas, desktopDomainSlotSignature }
  from '../desktop/DesktopSettingsDomainSlot';
import type { DesktopSettingsDomainRegistration } from '../desktop/DesktopSettingsDomainSlot';
import { decodeSurfaceDomainRows } from '../desktop/DesktopSurfaceCache';
import { PLUGIN_SECTION_ID_PREFIX, PLUGIN_SECTIONS_VERSION_PREFIX, desktopPluginSectionId }
  from '../desktop/DesktopPluginSections';
import { parseSettingsSurfacePoolCommand, settingsSurfacePoolOwnerToken, settingsSurfacePoolParkedForOwner,
  settingsOverlayDormantForOwner, SETTINGS_SURFACE_POOL_PARKED_KEY,
  SETTINGS_OVERLAY_DORMANT_KEY } from '../desktop/DesktopSettingsSurfacePool';
import type { DesktopSettingsSurfacePoolCommand } from '../desktop/DesktopSettingsSurfacePool';
import { SettingsPluginFields, desktopPluginFieldGroups } from './SettingsPluginFields';
import type { DesktopPluginFieldGroup } from './SettingsPluginFields';
import { DESKTOP_SETTINGS_LITE_TIMEOUT_MS, desktopSettingsLiteReason, desktopSettingsLiteUrl }
  from '../desktop/DesktopSettingsLite';
import { compatIdleTree } from '../desktop/CompatUiProtocol';
import type { CompatTree } from '../desktop/CompatUiProtocol';
import { DESKTOP_COMPAT_SHADOW_ENABLED, DesktopCompatRuntimeCoordinator,
  desktopCompatShadowArmed, desktopCompatSurfaceIdFor } from '../desktop/DesktopCompatRuntimeCoordinator';
import type { DesktopCompatCoordinatorStats, DesktopCompatPushOutcome, DesktopCompatShadowSignals } from '../desktop/DesktopCompatRuntimeCoordinator';

/** 第三方原版设置分区的一条目录项（导航镜像用）。 */
interface PluginSectionRow {
  id: string;
  label: string;
  before?: string;
}

/** 合并同一帧内多项注册表信号的窗口（毫秒）：只触发一次一次性再探测。 */
const DOMAIN_REFRESH_DEBOUNCE_MS: number = 120;
/**
 * 设置面板首帧出现后延后武装 1vp 预检面的窗口（毫秒，R25-2）。
 *
 * 【为什么延后】设置面板第一次出现那一拍，宿主侧的自举目录面（`PluginCatalogBootstrap`）
 * 已经在冷启整份 DSH WebUI；若首屏直接落在第三方分区，常驻原版正文面也从第二帧开始整页加载。
 * 预检面是第三份完整 WebUI——同一帧三连发会一起抢渲染线程与宿主响应。把预检面推迟到
 * 首帧渲染完之后再挂，面板与正文先出；500ms 远小于注册表 30s 保鲜期，不改变预检结论。
 */
const DOMAIN_REGISTRY_ARM_DELAY_MS: number = 500;
/**
 * R26-1：设置面板首帧出现后，空闲预热第三方原版设置面的延迟（毫秒）。
 *
 * 【为什么预热】真机首开第三方插件设置分区（如 DevEco Code）仍是 ~8 秒冷启动：第一次
 * 点击前原版面 WebView 还没挂载，点击那一下才开始建 WebView + 加载整份 DSH WebUI。
 * 设置面板若已从宿主镜像的真实目录（`pluginSectionRows()`）确认存在第三方原版设置分区，
 * 就在首帧 / 原生正文稳定之后把 R25-2 的常驻原版面以隐藏态提前挂载并开始加载；用户
 * 首次点击任一插件分区时只做显隐切换 + 页内 `api.select`，不再整页冷启动。
 * 【为什么延迟】设置首帧只建 chrome + 导航（见 `bodyReady`），正文下一帧才补上；预热面
 * 是整份 DSH WebUI 冷启，必须晚于原生首帧、首屏滚动 / 输入与 500ms 预检武装，避免同帧
 * 抢渲染线程与主线程。900ms 是保守起点（不影响无插件场景与立即点击：点击会取消预热
 * 定时器并同步挂载）。
 */
const PLUGIN_SURFACE_PREWARM_DELAY_MS: number = 900;
/**
 * R27-1：共享设置原版面承担域预检的收口窗口（毫秒）。
 *
 * 共享设置面（C）已挂载但超过该窗口仍未交出可用的域注册表（旧页面没有 `domainRegistry` /
 * 页面加载失败 / 卡死 / 预热被撤销），就放行独立 1vp 预检面（B）兜底，避免原生槽位迟到或缺失。
 */
const SHARED_DOMAIN_FALLBACK_MS: number = 12000;
/**
 * R32-5：插件接口分段控件单段宽度（WebUI `SegmentedControl.module.css:11-20`
 * `.control { display:inline-grid; grid-auto-columns:1fr }`：轨道按最宽标签定宽、两段等宽）。
 * 取 120 同时容纳中英文字符串「原版 Web UI」/「Original Web UI」与 0 16 内边距。
 */
const PLUGIN_SEGMENT_WIDTH: number = 120;
/** R32-5：WebUI `--dsw-elevation-soft` 选中块柔光（`0 4px 16px rgba(0,0,0,0.03)`；描边走 0.5px hairline-l4）。 */
const PLUGIN_SEGMENT_SHADOW_RADIUS: number = 16;
const PLUGIN_SEGMENT_SHADOW_OFFSET_Y: number = 4;



/** 设置面板（E108/E110/E114/E120） */
@Component
export struct SettingsPane {
  /** 宿主报告的权限组合（E124；空串=未投影，界面不显示要切换的假档位） */
  @Prop permissionCurrent: string = '';
  @Prop permissionOptions: PermissionOption[] = [];
  @Prop permissionDefaultOptions: PermissionOption[] = [];
  @Prop permissionDefaultPreset: string = '';
  @Prop permissionDefaultPresent: boolean = false;
  @Prop permissionDefaultWritable: boolean = false;
  @Prop permissionCatalogLoaded: boolean = false;
  @Prop permissionSaving: boolean = false;
  @Prop permissionError: string = '';
  onSetDefaultPermission: (preset: string) => void = () => {
  };
  onRefreshPermissionCatalog: () => void = () => {
  };

  /** 插件分区子页签（E114：配置 / 列表） */
  /** 插件清单的过滤词（只作用于「列表」子页签） */

  @Prop groups: SettingGroup[] = [];
  @Prop credentials: CredentialItem[] = [];
  @Prop @Watch('onPluginsChanged') plugins: PluginItem[] = [];
  @Prop hosts: HostRecord[] = [];
  @Prop models: ModelOption[] = [];
  @Prop selection: ModelSelection = { provider: '', modelId: '', effort: '' };
  /** pi-ai 路由（官方 Models 页的"提供方"，含自定义模型 API 建的那些） */
  @Prop piAiProviders: PiAiProviderView[] = [];
  @Prop about: AboutInfo = {
    appVersion: '', supportedUpstream: '', compatCapturedAt: '', endpointStats: ''
  };
  /** 最近一次设置写入的结果回显（由页面注入；空串表示不显示） */
  @Prop @Watch('onWriteNoteChanged') writeNote: string = '';
  /**
   * 这条回执**属于哪个分区**（E347：空串 = 判不出来 ⇒ 照常显示）。
   *
   * 【为什么必须带域】写入回执原本是一个全局字符串，而它唯一的读取点在这里。
   * 于是"在通用改了外观、切到模型"会让那条回执还挂在模型页上方——看起来像模型页
   * 刚写出来的结果（失败回执更糟：像是**这一页**的操作被拒了）。界面不该这样撒谎。
   * 域由 key 的命名空间判定（`settingsDomainOfNs`，纯函数、有 fixture）；
   * 判不出来时**宁可显示**——隐藏一条用户正需要的失败回执，比多显示一条更糟。
   */
  @Prop writeDomain: string = '';
  /** 各命名空间的写状态（仅用于诊断显示 revision） */

  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string, selection?: string) => void = () => {
  };
  /** 打开文本 / 数字设置项的编辑浮层 */
  onEditText: (item: SettingItem) => void = () => {
  };
  /** 打开结构化值（数组/对象）的整值编辑浮层 */
  onEditStruct: (item: SettingItem) => void = () => {
  };
  /**
   * 重置为**部署默认**（E114，对齐官方插件卡片的"重置"）。
   *
   * 只对"已覆盖"的项出现：没有覆盖过就没有可重置的东西，摆一个点了没反应的按钮更糟。
   * 实现走 `settings/unset`（上游语义：删掉用户层的这一项，值立刻回落到基线/默认）。
   */
  onResetSetting: (key: string) => void = () => {
  };
  /**
   * 选择**默认模型**（provider/model/effort 三个字段一起写 `agent-default-model`）。
   *
   * 【为什么是"默认"而不是"当前会话"】官方把"当前会话用哪个模型"放在会话输入区
   * （`session/selectModel`，按会话生效）；而**设置页**管的是"新会话默认用什么"，
   * 落在 `agent-default-model` 命名空间。两者都对齐官方：这里写默认，输入区切换单次会话。
   */
  onSelectModel: (provider: string, model: string, effort: string) => void = () => {
  };
  /** 凭据：发起交互式授权（D1 §7.6.3） */
  onAuthorizeCredential: (ref: string) => void = () => {
  };
  /** 编辑一个 pi-ai 路由（逐字段表单） */
  onEditProvider: (route: string) => void = () => {
  };
  /** 新建一个自定义模型 API 路由 */
  onAddProvider: () => void = () => {
  };
  /** 设备：发起配对 */
  onPairHost: () => void = () => {
  };
  /** 设备：吊销设备密钥 */
  onRevokeHost: (id: string) => void = () => {
  };
  /** 打开诊断页 */
  onOpenDiagnostics: () => void = () => {
  };

  /**
   * 当前分区（P4-1：**唯一真值在 `NavigationState.settingsSection`**，由宿主传进来）。
   *
   * 【为什么不再是视图里的 `@State tab`】设置分区是**导航状态**的一部分：从侧栏「设置」进来、
   * 从别处深链到某一分区、以及"返回"该回到哪一段，都要看它。视图自己存一份，
   * 等于让导航状态与显示内容两处各说一套。
   */
  @Prop @Watch('onSectionChanged') section: string = 'settings.general';
  @Prop desktopShortcuts: boolean = false;
  /**
   * 语言行实时目录来源（见 SettingsGeneral.localeSourceUrl）。
   * 空串 = 手机 / 设置其他分区 / 隐藏 ⇒ 语言行沿用随包八语。
   */
  @Prop localeSourceUrl: string = '';
  /**
   * R55-1：lite 同源只读语言目录路由（由 `desktopSettingsLocaleRouteUrl` 派生，无 token/query）。
   * 仅在有共享 C 的桌面设置形态（pluginCompatible && desktopShortcuts）透传给通用页；
   * 零第三方 / 插件禁用 / 无共享 C 时传空串，语言行回退既有 Provider。
   */
  @Prop localeRouteUrl: string = '';
  @Prop @Watch('onPluginSurfaceUrlChanged') desktopPluginSurfaceUrl: string = '';
  /** 插件扩展页的紧凑形态，与 `settingsCompact` 同源，原样透传给通用段。 */
  @Prop settingsCompact: boolean = false;
  desktopAccountHost?: DesktopHostActions;
  desktopRemoteFeedback?: DesktopRemoteFeedbackAccess;
  desktopGeneralHost?: DesktopGeneralHostAccess;
  desktopModelProviders?: DesktopModelProviderAccess;
  desktopAccountDetails?: DesktopAccountDetailsAccess;
  @Prop desktopAccountIdentity?: DesktopAccountSettingsIdentity = undefined;
  @Prop codingTools: DesktopCodingToolsSnapshot = emptyDesktopCodingToolsSnapshot();
  onCodingToolsChange: (enabled: boolean) => void = (_enabled: boolean): void => {};
  private desktopNavScroller: Scroller = new Scroller();
  private parsedPluginSource: string = '';
  private parsedPluginRows: PluginSectionRow[] = [];
  private parsedPluginLabels: Map<string, string> = new Map<string, string>();
  private navSourceSections?: PanelDescriptor[];
  private navSourcePlugins?: PluginSectionRow[];
  private navIds: string[] = [];
  /**
   * 右栏正文是否已经进入「第二帧」。
   *
   * 【为什么分两帧】设置面板是 bindSheet + ComponentContent，首帧要一次性把整棵子树
   * 建完才会显示：左栏 14 项导航 + 当前分区的正文（插件 / 技能 / 模型这些分区一次
   * 要建几十个卡片）。真机测得「点设置 → 面板出现」里约 100–150ms 花在这棵树的
   * 首次构建上，全压在出现动画那一帧里，用户就是「点了要等一下」。
   * 拆成两帧：第一帧只建标题 + 导航（轻），面板先出现；`onAppear` 里再把
   * `bodyReady` 置真，正文在下一帧（≈16ms 后）补上——用户看到的是「面板马上出来，
   * 内容随即到位」，而不是「点了半天没反应」。
   */
  @State private bodyReady: boolean = false;
  /**
   * 设置轨道上当前 hover 的分区 id（空串 = 无）。
   *
   * 【为什么不用系统高亮】WebUI 的设置导航格 hover 取
   * `--dsw-alias-interactive-bg-hover`（SettingsRoot.module.css:193 `.navCell:hover`），
   * 是「亮 rgba(38,49,72,0.06) / 暗 rgba(255,255,255,0.08)」的薄纱；ArkUI 的
   * `HoverEffect.Highlight` 是系统灰、深浅两档都不等于这个值。
   */
  @State private hoveredNavId: string = '';
  /**
   * 紧凑页签 chip 上当前 hover 的分区 key（空串 = 无）。
   *
   * WebUI 页签 chip 的 hover 同属 `--dsw-alias-interactive-bg-hover` 薄纱；ArkUI 系统高亮是
   * 灰、两档都对不上，所以与左栏导航格一样走这个状态 + `desktop_surface_hover`。
   * 选中态的实底是 `desktop_settings_nav_selected`（WebUI sidebar-nav-item-active 中性底）+ `font_primary` 字，
   * 未选中透明底、hover 走 `desktop_surface_hover`。
   */
  @State private hoveredChipId: string = '';
  /**
   * 插件接口分区视图分段 tab 上当前 hover 的段 key（空串 = 无）。
   *
   * WebUI SegmentedControl.module.css:60-64 `.tab:hover:not(:disabled){color:label-primary}`：
   * hover 只提升前景到 label-primary、不改轨道/指示块底色，因此走状态切字色 +
   * `HoverEffect.None`，不让系统灰底胶囊叠在分段轨道上。
   */
  @State private hoveredPluginViewTab: string = '';
  /**
   * 插件接口分区的视图选择：`true` = 原生字段，`false` = 原版 Web UI。
   *
   * 只是**用户选择**，真正的分支还要看当前是否能投影出可呈现字段：
   * 没有字段时无论这个开关是什么，都退回原版 Web UI（见 `useNativePluginFields`）。
   * 默认 native，符合"有字段就优先原生"的取向。
   */
  @State @Watch('onPluginInterfaceNativeChanged') private pluginInterfaceNative: boolean = true;
  /** R35-1：插件接口 WebUI 支当前明确选中的第三方分区 id（空 / 失效时回落到目录首分区）。 */
  @State private pluginInterfaceSectionId: string = '';
  /** F12：插件接口 Web 分区 chips 上当前 hover 的分区 id（空串 = 无），hover 走 desktop_surface_hover 薄纱。 */
  @State private hoveredWebSectionId: string = '';
  /** R35-1：嵌入 C / 插件接口 WebUI 支的手动重新载入令牌（递增触发 C.reload()）。 */
  @State private pluginReloadToken: number = 0;
  @Consume('desktopSettingsPluginReload') @Watch('onPluginReloadRequest') pluginReloadRequest: string;
  /** R51-4：lite 入口最近一次回退原因（已净化；仅防重复日志 / 诊断，不触发重绘）。 */
  private settingsLiteFallbackReason: string = '';
  /**
   * 记录已对齐的导航方向、可视长度和选中分区。
   *
   * 【为什么要这个字段】轨道原来在 `onAreaChange` 里无条件 `scrollToIndex(选中项, AUTO)`。
   * 列表溢出后用户一滑，滚动条从 Auto 显现 → 内容区宽度变化 → `onAreaChange` 再触发 →
   * 又滚回选中项，表现就是「导航滑不动、最后一项永远被面板裁掉」（真机 2026-12-07 复现，
   * 深色、sheet 高 618vp、14 项时最后一项「兼容模式」不可达）。
   * 只看滚动轴长度，忽略滚动条引起的横轴变化。横竖布局切换时新列表需重新定位。
   */
  private navAlignedFor: string = '';
  private settingsBodyScroller: Scroller = new Scroller();
  @State private modelViewport: Area | undefined = undefined;
  onOpenShortcuts: () => void = () => {};
  /** 「兼容模式」分区的两个动作：`asDefault = true` 表示把 WebUI 设为默认入口。 */
  onOpenWebCompatibility?: (asDefault: boolean) => void;
  onStartPresetCreator?: () => void;
  capturePresetDefaultSync?: () => DesktopPresetDefaultSync | undefined;
  /** 可用分区清单（注册表给；切换器按它画，顺序也由它定） */
  @Prop @Watch('onSectionListChanged') sections: PanelDescriptor[] = [];
  /**
   * 第三方原版设置分区目录（v2 编码串，含可选位置锚点）。
   *
   * 来源是插件面（`mode=settings`）读到的原版 `settings.section` 注册：原生侧没有其它
   * 查询口（宿主 `settings/describe` 只有配置命名空间）。宿主把它持久化后写进 AppStorage，
   * 这里镜像成导航条目，选中即用 `presetSection` 让原版面直接落到该分区。
   */
  @StorageProp('dshPluginSettingsSections') @Watch('onCatalogChanged') private pluginSectionsJson: string = '[]';
  /**
   * R27-1：与工作台共享的零第三方硬门禁镜像（AppStorage `dshPluginCompatible`）。
   * 已知零第三方（false）时设置壳不武装独立预检面、不预热共享设置面；翻真后恢复调度。
   */
  @StorageProp('dshPluginCompatible') @Watch('onPluginCompatChanged') private pluginCompatible: boolean = false;
  /**
   * R39-2：真实清单确认存在第三方兼容插件（预热硬门禁）。工作台 legacy fail-open 只把 pluginCompatible
   * 置真放行功能 UI，本信号保持 false ⇒ 不预热隐藏 C（真实零第三方设备 RPC 失败时不会误起整页）。
   */
  @StorageProp('dshPluginCompatibleConfirmed') @Watch('onPluginCompatibleConfirmedChanged')
  private pluginCompatibleConfirmed: boolean = false;
  /**
   * R28-1：工作台级设置保活池（DesktopSettingsSurfacePool）停放 / 选区分发信号（AppStorage 镜像）。
   * 关闭设置后暖实例由工作台持有：停放信号为真时立即停表（取消预热 / 预检 / 兜底定时器、撤销共享面在场），
   * 但保留已挂载的常驻原版面 C 与共享域注册表结论；关闭时真销毁由工作台 dispose 完成。
   * 复用重开时工作台发命令信号（带 serial 防重放），这里经 onSelectSection 驱动分区切换（不重建 IndexContent）。
   */
  @StorageProp('dshSettingsSurfacePoolParked') @Watch('onPoolSignalChanged') private poolSignal: string = '';
  @StorageProp('dshSettingsSurfacePoolCommand') @Watch('onPoolCommandChanged') private poolCommandSignal: string = '';
  /**
   * R39-2：R38 overlay 透明预热 / 停放期信号（`<owner>|1` 休眠 / `<owner>|0` 恢复）。透明态用于停域槽轮询
   * 并给整棵面板加祖先焦点 / 命中隔离（built-in 容器 focusable(false) + BLOCK_DESCENDANTS）；可见 open/closing
   * 与 bindSheet 恒为 0。
   */
  @StorageProp('dshSettingsOverlayDormant') @Watch('onOverlayDormantChanged') private overlayDormantSignal: string = '';
  @State private poolParked: boolean = false;
  @State private overlayDormant: boolean = false;
  private poolCommandAppliedSerial: number = 0;
  /** 真实槽位注册表（预检页现读 `ctx.slots.entriesOfSlot`；空 = 尚未到达 / 无注册项）。 */
  @State private domainRegistrations: DesktopSettingsDomainRegistration[] = [];
  /** 图标槽已真实就绪（READY 且非空）的分区 id；加载 / 失效 / 空态不在列内，回退原生图标。 */
  @State private domainIconReadyIds: string[] = [];
  @State private visibleChromeSlots: string[] = [];
  /**
   * 一次性再探测信号（R22-1）：插件清单 / 分区目录 / 当前分区变化、面板重新激活或
   * 可见性恢复时递增；预检面据此重挂一次读注册表，读完仍停轮询并卸载（无常驻 1Hz）。
   */
  @State private domainRefreshToken: number = 0;
  /**
   * 设置面板当前是否可见 / 活动。初始 true（挂载即做首轮预检）；onVisibleAreaChange
   * 观察到隐藏时置 false（预检面暂停并停定时器），重新可见时由 @Prop 变化触发再探测。
   */
  @State private domainPanelVisible: boolean = true;
  /** 是否已经观测到过可见：避免首帧布局前的瞬时 false 被当成“隐藏 → 恢复”。 */
  private domainPanelEverVisible: boolean = false;
  /** 信号合并定时器（-1 = 空闲）。 */
  private domainRefreshTimer: number = -1;
  /** 最近一次已处理的插件清单 / 分区清单签名，用于识别宿主注册表变化。 */
  private domainPluginsSignature: string = '';
  private domainSectionListSignature: string = '';
  /** 最近一次已处理的第三方分区目录 JSON（同值去重，避免重复触发再探测）。 */
  private domainCatalogSignature: string = '[]';
  /**
   * 按需刷新闸门（R23-7）：普通分区切换 / 可见性恢复 / 重新 onAppear 不重载整页隐藏宿主页；
   * 只有首次未确认、内容签名实际变化、上次失败重试或超过保鲜期才放行一次性再探测。
   */
  private domainGate: DesktopDomainRefreshGate = new DesktopDomainRefreshGate();
  /** 原生面板是否已经 onAppear 过：再次 onAppear（隐藏后复显）才补再探测。 */
  private domainPaneAppeared: boolean = false;
  /**
   * R25-2：1vp 预检面是否已武装。面板首帧出现后延后 `DOMAIN_REGISTRY_ARM_DELAY_MS` 才置真，
   * 错开设置首帧 / 正文 / 自举面同帧冷启整页；武装后在本面板生命周期内一直为真。
   */
  @State private domainRegistryArmed: boolean = false;
  @State private pluginNavigationWaiting: boolean = false;
  /** 预检面延后武装定时器（-1 = 空闲）；面板销毁（onDisAppear）时清掉。 */
  private domainRegistryArmTimer: number = -1;
  /**
   * R25-2：第三方原版设置面是否已进入过（惰性闩：只从 false 置 true，面板生命周期内不复位）。
   * 首次进入任一 `plugin-section:*` 才挂载；之后切到原生分区只隐藏不销毁，回来零重载。
   */
  @State private pluginSurfaceMounted: boolean = false;
  /**
   * R26-1：空闲预热的常驻原版面是否因面板隐藏 / 插件目录清空而被撤销（仅对尚未被用户
   * 选中的预热面生效）。`pluginSurfaceMounted` 仍是 R25-2 的只进不退惰性闩：撤销由本
   * 状态单独表达，恢复可见且目录仍存在时重新空闲预热；用户任何时候点进插件分区都会
   * 立即清掉撤销并挂载。
   */
  @State private pluginPrewarmSuspended: boolean = false;
  /** R26-1：空闲预热定时器（-1 = 空闲）；面板隐藏 / 关闭 / 目录清空 / 用户进入时清掉。 */
  private pluginPrewarmTimer: number = -1;
  /** R26-1：是否已经由用户 / 导航真值真正进入过第三方原版设置分区（非预热）；隐藏时只撤销未使用的预热面。 */
  private pluginSurfaceVisited: boolean = false;
  /** R27-1：共享设置面已交出可用域注册表（C 覆盖独立预检面 B）。 */
  @State private sharedDomainRegistryLive: boolean = false;
  /** R29-3 P1：C 挂载实例代次（每次挂载 / 重建 C 递增）与域注册表结论所属实例代次。 */
  private sharedProbeInstanceSerial: number = 0;
  private sharedDomainRegistrySerial: number = -1;
  /** R31-2：当前承担共享设置面的整页宿主种类（'' / 'original' / 'interface'），切换时递增实例代次。 */
  private sharedProbeHostKindActive: string = '';
  /** R27-1：共享设置面缺域注册表 / 已确认不可用 / 超时未回：放行独立预检面 B 兜底。 */
  @State private sharedDomainRegistryMissing: boolean = false;
  /**
   * R29-1（T5）：工作台按清单 rev+release 校验并写入的域注册表镜像（AppStorage 双键）。
   * covered=true 且解码成功 ⇒ 直接复用原生注册表并覆盖 B（首开 / 冷启不挂 1vp 隐藏预检整页）。
   * covered=false 或空串 ⇒ 未知，照旧走 R27-1 C 覆盖 / B 兜底。
   */
  @StorageProp('dshSurfaceDomainMirror') @Watch('onSurfaceDomainMirror') private surfaceDomainMirror: string = '';
  @StorageProp('dshSurfaceDomainMirrorCovered') @Watch('onSurfaceDomainMirror')
  private surfaceDomainMirrorCovered: boolean = false;
  /** R29-1：镜像是否已应用到原生注册表 + 应用时的内容签名（插件 / 分区 / 目录一变自动失效）。 */
  private surfaceDomainMirrorApplied: boolean = false;
  private surfaceDomainMirrorSignature: string = '';
  /** R27-1：共享设置面即时补拍信号（不重载整页；仅在 C 覆盖域预检时递增）。 */
  @State private sharedProbeRefreshToken: number = 0;
  /** R27-1：共享设置面缺域注册表的收口定时器（-1 = 空闲）。 */
  private sharedDomainFallbackTimer: number = -1;
  private prewarmRegistryExpired: boolean = false;
  /** R27-1：最近一次上报给工作台的共享设置面在场宿主与状态（去重 / 撤销用）。 */
  private sharedProbePresenceHost: string = '';
  private sharedProbePresenceActive: boolean = false;
  /** 最近一次经读屏播报的写入回执 token（分区 + 文本），避免同一条回执重复播报。 */
  private lastAnnouncedWrite: string = '';
  /**
   * R52-1：通用兼容影子承载（M2 单 surface 原型；特征开关默认开启）。
   * 协调器只做推送解析 / 协议二次校验 / 世代与回退状态；`compatShadowSurfaceId` 恒空串且
   * 开关关闭时，向 C 下发空 surfaceId / 0 世代 / 空闲树 / mirror=false ⇒ R51 行为原样。
   */
  private compatCoordinator: DesktopCompatRuntimeCoordinator = new DesktopCompatRuntimeCoordinator();
  @State private compatShadowSurfaceId: string = '';
  @State private compatShadowGeneration: number = 0;
  @State private compatShadowMirror: boolean = false;
  @State private compatShadowTree: CompatTree = compatIdleTree();
  private compatShadowSection: string = '';
  /** R53-1：有界诊断（≤160 行/通道；只输出枚举 / 计数 / 稳定 id，绝不含文案 / 用户数据 / 整树）。 */
  private compatDiagBudget: number = 160;
  private compatDiagSyncKey: string = '';
  private compatDiagOutcomeKey: string = '';
  private compatDiagPushDropKey: string = '';
  /** 选一个分区（宿主经注册表校验后写进 `settingsSection`） */
  onSelectSection: (sectionId: string) => void = () => {
  };

  /**
   * 设置窗口 chrome 的原生承接条（settings-domain）。
   *
   * 原版 `SettingsRoot` 的 header / action / close / notice / trigger 在原生壳里没有
   * 对应容器。这里只给**确实注册了这些 chrome 槽**的第三方内容留原生区域：空槽不创建
   * WebView、不占高度、不参与命中；一个 chrome 槽都没注册时整条不渲染，不留额外空隙。
   * `settings.section.icon` 已按真实映射移到 `desktopNavCell` 的每一行图标位，
   * 不再在顶部重复挂当前分区图标。
   */
  @Builder
  private settingsDomainChrome() {
    if (this.domainChromeVisible()) {
      Column() {
        if (this.domainChromeRowVisible()) {
          Row({ space: 8 }) {
            if (desktopDomainSlotHas(this.domainRegistrations, 'settings.header')) {
              DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
                active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
                domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.header'),
                domainSlot: 'settings.header', slotHeight: 32, interactive: false,
                onSlotVisible: (visible: boolean): void => { this.noteChromeSlot('settings.header', visible); } })
            }
            Blank()
            if (desktopDomainSlotHas(this.domainRegistrations, 'settings.trigger')) {
              DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
                active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
                domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.trigger'),
                domainSlot: 'settings.trigger', slotHeight: 32,
                onSlotVisible: (visible: boolean): void => { this.noteChromeSlot('settings.trigger', visible); } })
            }
            if (desktopDomainSlotHas(this.domainRegistrations, 'settings.action')) {
              DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
                active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
                domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.action'),
                domainSlot: 'settings.action', slotHeight: 32,
                onSlotVisible: (visible: boolean): void => { this.noteChromeSlot('settings.action', visible); } })
            }
            if (desktopDomainSlotHas(this.domainRegistrations, 'settings.close')) {
              DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
                active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
                domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.close'),
                domainSlot: 'settings.close', slotHeight: 32,
                onSlotVisible: (visible: boolean): void => { this.noteChromeSlot('settings.close', visible); } })
            }
          }.width('100%').height(this.chromeRowHeight())
        }
        if (desktopDomainSlotHas(this.domainRegistrations, 'settings.notice')) {
          DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
            active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
            domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.notice'),
            domainSlot: 'settings.notice',
            onSlotVisible: (visible: boolean): void => { this.noteChromeSlot('settings.notice', visible); } })
            .margin({ top: this.chromeTopGap('settings.notice') })
        }
        if (desktopDomainSlotHas(this.domainRegistrations, 'settings.onboarding')) {
          DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
            active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
            domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.onboarding'),
            domainSlot: 'settings.onboarding',
            onSlotVisible: (visible: boolean): void => { this.noteChromeSlot('settings.onboarding', visible); } })
            .margin({ top: this.chromeTopGap('settings.onboarding') })
        }
      }.width('100%').padding({ left: 16, right: 16 })
    }
  }

  /**
   * 预检页恒挂载（1vp 透明、不参与排版）；没有第三方 chrome 层时不贡献任何空隙。
   *
   * 【为什么不再用 `.overlay()`】overlay 的承载层会铺满整个设置面板（DevEco UI layout 里
   * 是压在左侧导航之上的全内容区 Stack），真机上会挡住导航按钮的点击。改为根 Column 里
   * 绝对定位的 1vp 旁挂节点：不占布局、HitTestMode.None 不进命中测试。
   */
  @Builder
  private settingsDomainRegistry() {
    // R25-2：首帧后才武装（scheduleDomainRegistryArm）；武装前不创建这份 1vp ArkWeb，
    // 避免设置首次打开那一拍与自举目录面 / 原版正文面同帧三连发整页冷启。
    if (this.domainRegistryArmed && this.desktopPluginSurfaceUrl.length > 0) {
      // R27-1：零第三方不挂载独立预检面；共享设置面（C）在场或已排队预热/已交注册表时由 C 兼任域预检，
      // C 缺席 / 缺字段 / 超时 / 预热撤销时此闸门恢复放行，B 兜底。原有武装条件与 1vp 语义不变。
      if (this.pluginCompatible && !this.sharedSettingsProbeCoversDomainRegistry()) {
      Stack() {
        DesktopSettingsDomainRegistry({ launchUrl: this.desktopPluginSurfaceUrl,
          refreshToken: this.domainRefreshToken,
          active: this.domainPanelVisible,
          onRegistrations: (rows: DesktopSettingsDomainRegistration[]): void => {
            this.applyDomainRegistrations(rows);
          },
          onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]): void => {
            this.onDomainProbeSettled(ok, rows);
          } })
      }
      .width(1)
      .height(1)
      .position({ x: 0, y: 0 })
      .hitTestBehavior(HitTestMode.None)
      .accessibilityLevel('no-hide-descendants')
      }
    }
  }

  // 注册只表示存在渲染器。插件尚在加载或确实渲染为空时，保留挂载但不挤动导航和正文。
  private noteChromeSlot(slot: string, visible: boolean): void {
    if (visible === this.visibleChromeSlots.includes(slot)) { return; }
    if (visible) {
      if (!desktopDomainSlotHas(this.domainRegistrations, slot)) { return; }
      this.visibleChromeSlots = this.visibleChromeSlots.concat(slot);
    } else {
      this.visibleChromeSlots = this.visibleChromeSlots.filter((key: string): boolean => key !== slot);
    }
  }

  private chromeRowHeight(): number {
    return this.visibleChromeSlots.some((slot: string): boolean =>
      slot === 'settings.header' || slot === 'settings.trigger' ||
      slot === 'settings.action' || slot === 'settings.close') ? 32 : 0;
  }

  private chromeTopGap(slot: string): number {
    if (!this.visibleChromeSlots.includes(slot)) { return 0; }
    return this.chromeRowHeight() > 0 ||
      (slot === 'settings.onboarding' && this.visibleChromeSlots.includes('settings.notice')) ? 4 : 0;
  }

  private domainChromeRowVisible(): boolean {
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    return desktopDomainSlotHas(this.domainRegistrations, 'settings.header') ||
      desktopDomainSlotHas(this.domainRegistrations, 'settings.trigger') ||
      desktopDomainSlotHas(this.domainRegistrations, 'settings.action') ||
      desktopDomainSlotHas(this.domainRegistrations, 'settings.close');
  }

  private domainChromeVisible(): boolean {
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    return this.domainChromeRowVisible() ||
      desktopDomainSlotHas(this.domainRegistrations, 'settings.notice') ||
      desktopDomainSlotHas(this.domainRegistrations, 'settings.onboarding');
  }

  /** 分区行是否真实注册了原版图标槽（原生 id 先换算成原版 section id 再比对）。 */
  private domainIconRegistered(id: string): boolean {
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    return desktopDomainSlotHas(this.domainRegistrations, 'settings.section.icon',
      desktopDomainSectionId(id));
  }

  /** 图标槽是否已就绪且非空：只有此时才替代原生图标，加载 / 失效 / 空态回退。 */
  private domainIconReady(id: string): boolean {
    return this.domainIconRegistered(id) && this.domainIconReadyIds.indexOf(id) >= 0;
  }

  /**
   * 写入回执是否对当前分区可见（与 options()/pluginInterfaceSection() 的渲染条件一致）。
   */
  private writeNoteVisible(): boolean {
    return this.writeNote.length > 0 &&
      (this.writeDomain.length === 0 || this.writeDomain === this.section);
  }

  /**
   * 写入回执（成功 / 冲突 / 被拒）动态插入后单次播报。
   *
   * WebUI 对字段写入/失败回执使用 `role="alert"`；ArkUI 普通动态 Text 不会主动播报，
   * 这里沿用同仓 `announceForAccessibilityNotInterrupt` 范式（不打断当前播报）。
   * 只在回执变化且当前分区真正显示它时播报；同一条回执重渲染不重复播报。
   */
  private onWriteNoteChanged(): void {
    const text: string = this.writeNote.trim();
    if (text === '' || !this.writeNoteVisible()) {
      this.lastAnnouncedWrite = '';
      return;
    }
    const token: string = this.section + '\u0000' + text;
    if (token === this.lastAnnouncedWrite) { return; }
    this.lastAnnouncedWrite = token;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private onDomainIconVisible(id: string, visible: boolean): void {
    const listed: boolean = this.domainIconReadyIds.indexOf(id) >= 0;
    if (!visible) {
      if (!listed) { return; }
      this.domainIconReadyIds = this.domainIconReadyIds.filter((row: string): boolean => row !== id);
      return;
    }
    if (listed || !this.domainIconRegistered(id)) { return; }
    const next: string[] = this.domainIconReadyIds.slice();
    next.push(id);
    this.domainIconReadyIds = next;
  }

  private applyDomainRegistrations(rows: DesktopSettingsDomainRegistration[]): void {
    this.domainRegistrations = rows;
    const chrome: string[] = this.visibleChromeSlots.filter((key: string): boolean => desktopDomainSlotHas(rows, key));
    if (chrome.length !== this.visibleChromeSlots.length) { this.visibleChromeSlots = chrome; }
    const kept: string[] = this.domainIconReadyIds.filter((id: string): boolean =>
      desktopDomainSlotHas(rows, 'settings.section.icon', desktopDomainSectionId(id)));
    if (kept.length !== this.domainIconReadyIds.length) { this.domainIconReadyIds = kept; }
  }

  /** 插件清单签名：启停 / 升级 / 激活阶段变化都会改变签名。 */
  private domainPluginsSignatureOf(): string {
    const parts: string[] = [];
    for (let i = 0; i < this.plugins.length; i++) {
      const row: PluginItem = this.plugins[i];
      parts.push(row.entryId + '\u0001' + row.moduleName + '\u0001' + (row.enabled ? '1' : '0') +
        '\u0001' + row.phase);
    }
    return parts.join('\u0002');
  }

  /** 分区清单签名：第三方分区增删（插件启停）会改变签名。 */
  private domainSectionListSignatureOf(): string {
    const parts: string[] = [];
    for (let i = 0; i < this.sections.length; i++) {
      parts.push(this.sections[i].id);
    }
    return parts.join('\u0002');
  }

  /**
   * 请求一次按需预检（不恢复常驻轮询）。
   * 同一帧内多个信号（插件清单 + 分区清单 + 目录 + 分区切换）由短定时器合并成一次；
   * 定时器到点后由 domainRefreshAction() 按内容签名 / 失败 / 保鲜期判定是否真的递增
   * domainRefreshToken —— 普通分区切换、可见性恢复不再销毁重建整页隐藏宿主页。
   * 隐藏期间不排队：脏标记保留，恢复可见由 onDomainPanelVisibility 补一次判定。
   * 组件销毁时必须清掉定时器。
   */
  private requestDomainRefresh(): void {
    // R29-1：域镜像到达（或面板重建后首次请求）先复用已校验缓存，覆盖 B 不挂隐藏探针。
    this.applySurfaceDomainMirror();
    // R25-2：分区切换（@Watch('onSectionChanged') → 这里）、可见性恢复、首屏 onAppear 都会走到这里；
    // 放在隐藏早退之前，隐藏期间换到第三方分区也能把常驻面的惰性闩置真（只置真不复位）。
    this.notePluginSectionSelected(this.section);
    // R26-1：分区变化时同步预热状态（插件接口 WebUI 支显示时跳过 / 撤销未使用的预热，
    // 避免同屏两份原版面；其余分区按空闲窗口排队预热）。保持 onSectionChanged 本体与
    // R22/R23 门禁锚点不变。
    this.syncPluginSurfacePrewarmForSection();
    if (!this.domainPanelVisible && this.domainPanelEverVisible) { return; }
    // R41-1：透明预热 / 停放 / 暖池停放期不排队域刷新（C 预热加载保留；可见恢复后由休眠同步补拍）。
    if (this.domainPanelDormantNow()) { return; }
    if (this.domainRefreshTimer >= 0) { return; }
    this.domainRefreshTimer = setTimeout((): void => {
      this.domainRefreshTimer = -1;
      if (!this.domainPanelVisible && this.domainPanelEverVisible) { return; }
      if (this.domainPanelDormantNow()) { return; }
      // R27-1：共享设置面兼任域预检时不再递增 domainRefreshToken（那会重挂独立预检页）；
      // 改为让同一份常驻面立刻补拍一次快照（不重载整页），注册表变化经 onDomainRegistry 回传。
      if (this.sharedSettingsProbeCoversDomainRegistry()) {
        this.sharedProbeRefreshToken++;
        return;
      }
      const action: string = this.domainRefreshAction();
      if (action !== 'probe') { return; }
      this.domainRefreshToken++;
    }, DOMAIN_REFRESH_DEBOUNCE_MS);
  }

  private cancelDomainRefresh(): void {
    if (this.domainRefreshTimer >= 0) {
      clearTimeout(this.domainRefreshTimer);
      this.domainRefreshTimer = -1;
    }
  }

  /** 宿主插件清单（启停 / 升级 / 阶段）变化：注册表可能随之改变，标脏并请求合并判定。 */
  private onPluginsChanged(): void {
    const next: string = this.domainPluginsSignatureOf();
    if (next === this.domainPluginsSignature) { return; }
    this.domainPluginsSignature = next;
    this.pruneHoveredNav();
    this.domainGate.markChanged();
    this.requestDomainRefresh();
  }

  /** 可用分区清单变化（插件注册 / 注销了分区）：注册表可能已变，标脏并请求合并判定。 */
  private onSectionListChanged(): void {
    this.navSourceSections = undefined;
    const next: string = this.domainSectionListSignatureOf();
    if (next === this.domainSectionListSignature) { return; }
    this.domainSectionListSignature = next;
    this.pruneHoveredNav();
    this.domainGate.markChanged();
    this.requestDomainRefresh();
  }

  /** 切换设置分区：注册表内容未必变化，经闸门判定；仅脏 / 失败 / 过期时才再探测一次。 */
  private onSectionChanged(): void {
    this.requestDomainRefresh();
  }

  /** 可见性变化：只有曾在可见后再次变为可见才补判定；首次布局前的瞬时 false 忽略。 */
  private onDomainPanelVisibility(visible: boolean): void {
    if (visible) {
      // R41-1：透明预热 / 停放 / 暖池停放期（含窗口缩放 / 旋转重发的可见回调）不得复活域槽 / 预检轮询；
      // 可见 open / bindSheet 由休眠信号解除后恢复，不依赖该回调补 true。
      if (this.domainPanelDormantNow()) { return; }
      this.domainPanelEverVisible = true;
      if (!this.domainPanelVisible) { this.domainPanelVisible = true; }
      // 隐藏期间若还没到点武装预检面（定时器空转取消），恢复可见时重新排队。
      this.scheduleDomainRegistryArm();
      // R26-1：隐藏期间被撤销的预热面在恢复可见后重新排队空闲预热（仅当未被用户使用过）。
      this.schedulePluginSurfacePrewarm();
      // 恢复可见不无条件重载：仅隐藏期间积累的脏标记 / 失败 / 过期才由闸门放行一次再探测。
      if (this.domainPaneAppeared) { this.requestDomainRefresh(); }
      this.syncSharedSettingsProbePresence();
      return;
    }
    if (this.domainPanelEverVisible && this.domainPanelVisible) {
      this.domainPanelVisible = false;
      // R26-1：面板隐藏即取消尚未到点的预热，并撤销尚未被用户选中的预热面（停止预热加载）。
      this.cancelPluginSurfacePrewarm();
      this.suspendUnusedPrewarmSurface();
      // R27-1：面板隐藏即撤销共享设置面在场标记（轮询由 hiddenPollActive 同步停表）。
      this.syncSharedSettingsProbePresence();
    }
  }

  /** 注册表内容签名：插件清单 + 分区清单 + 第三方分区目录；任一变化才可能改变注册表。 */
  private domainRegistrySignature(): string {
    return this.domainPluginsSignature + '\u0003' + this.domainSectionListSignature +
      '\u0003' + this.pluginSectionsJson;
  }

  /**
   * 合并窗口到点后的实际判定（R23-7）：
   * · probe ⇒ 记在途签名并递增 domainRefreshToken，触发一次性再探测；
   * · cache ⇒ 签名回到已确认值且缓存新鲜，直接复用已确认注册表，不重载宿主页；
   * · skip ⇒ 普通分区切换 / 可见性恢复 / 内容未变，不创建任何预检 WebView。
   */
  private domainRefreshAction(): string {
    const now: number = Date.now();
    const signature: string = this.domainRegistrySignature();
    const action: string = this.domainGate.decide(signature, now);
    if (action === 'cache') {
      const cached: DesktopSettingsDomainRegistration[] | undefined = this.domainGate.cachedRows(signature, now);
      if (cached !== undefined) { this.applyDomainRegistrations(cached); }
    } else if (action === 'probe') {
      this.domainGate.beginProbe(signature);
    }
    return action;
  }

  /** 预检收口回执：更新闸门新鲜度 / 失败态 / 已确认域缓存；在途期间的新变化合并补探一次。 */
  private onDomainProbeSettled(ok: boolean, rows: DesktopSettingsDomainRegistration[]): void {
    const now: number = Date.now();
    this.domainGate.settle(ok, rows, now);
    if (!ok) { return; }
    if (this.domainGate.needsFollowUp(this.domainRegistrySignature())) {
      this.requestDomainRefresh();
    }
  }

  /**
   * R25-2：首帧出现后延后武装 1vp 预检面（见 `DOMAIN_REGISTRY_ARM_DELAY_MS`）。
   * 隐藏期间不排队（等恢复可见再调度）；已武装 / 已排队 / 宿主链接为空都是空操作。
   */
  private scheduleDomainRegistryArm(): void {
    if (!this.pluginCompatible) { return; }
    if (this.domainRegistryArmed || this.domainRegistryArmTimer >= 0) { return; }
    if (this.desktopPluginSurfaceUrl.length === 0) { return; }
    if (!this.domainPanelVisible && this.domainPanelEverVisible) { return; }
    // R41-1：透明预热 / 停放 / 暖池停放期不武装 1vp 域预检面（含 1s 延迟武装与到点复核）。
    if (this.domainPanelDormantNow()) { return; }
    this.domainRegistryArmTimer = setTimeout((): void => {
      this.domainRegistryArmTimer = -1;
      if (!this.pluginCompatible) { return; }
      if (this.desktopPluginSurfaceUrl.length === 0) { return; }
      if (!this.domainPanelVisible && this.domainPanelEverVisible) { return; }
      if (this.domainPanelDormantNow()) { return; }
      this.domainRegistryArmed = true;
    }, DOMAIN_REGISTRY_ARM_DELAY_MS);
  }

  /** 面板销毁（onDisAppear）时清掉未到点的延后武装定时器。 */
  private cancelDomainRegistryArm(): void {
    if (this.domainRegistryArmTimer >= 0) {
      clearTimeout(this.domainRegistryArmTimer);
      this.domainRegistryArmTimer = -1;
    }
  }

  /** 当前是否停在第三方原版设置分区（`plugin-section:*`）。 */
  private pluginSectionActive(): boolean {
    return this.pluginSectionIdOf(this.section).length > 0;
  }

  /**
   * R31-2：插件接口分区的原版 WebUI 支是否生效（桌面形态 + 已确认存在第三方 + 未走原生字段）。
   * 零第三方恒 false：既不挂常驻 C，也不挂本分区自己的整页宿主。
   */
  private pluginInterfaceWebSurfaceActive(): boolean {
    if (!this.bodyReady) { return false; }
    if (!this.desktopShortcuts) { return false; }
    if (!this.pluginCompatible) { return false; }
    if (this.section !== DESKTOP_NATIVE_PLUGIN_SECTION) { return false; }
    return !this.useNativePluginFields();
  }

  private onPluginReloadRequest(): void {
    if (!this.pluginSectionActive() || !this.pluginCompatible || this.overlayDormant ||
      !this.bodyReady || !this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return; }
    const split: number = this.pluginReloadRequest.indexOf(':');
    if (split > 0 && this.pluginReloadRequest.substring(split + 1) === this.section) {
      this.pluginReloadToken++;
    }
  }

  /**
   * R36：常驻 C 当前是否承担可视正文 = 第三方插件分区 ∪ 插件接口 WebUI 支。
   * 仅用于 C 的显隐 / 焦点 / 命中 / 共享探针口径；`pluginSectionActive()` 语义保持不变
   * （仍只识别 `plugin-section:*`），不参与导航 / 普通分区切换判定。
   */
  private pluginOriginalSurfaceActive(): boolean {
    return this.pluginSectionActive() || this.pluginInterfaceWebSurfaceActive();
  }

  /**
   * R36：唯一常驻 C 的 `presetSection` 口径。
   * · 第三方插件分区：具体 `plugin-section:*` 分区 id；
   * · 插件接口 WebUI 支：未显式选 chip 时传首分区哨兵（目录到达后由 Surface 解析并选中首分区，
   *   不锁死 / 不串上次插件分区），选了 chip 时传所选分区 id；
   * · 其它原生分区：空串。
   */
  private pluginOriginalPresetSection(): string {
    if (this.pluginSectionActive()) { return this.pluginSectionIdOf(this.section); }
    if (this.pluginInterfaceWebSurfaceActive()) {
      if (this.pluginInterfaceSectionId.length === 0) { return DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION; }
      return this.pluginInterfaceSectionSelection();
    }
    return '';
  }

  /**
   * R35-1：插件接口 WebUI 支的明确分区 id。
   * 已选分区仍在目录中则沿用；否则回落目录首分区（目录未到达时为空串，等目录到达再下发），
   * 不把选择留给页面内部默认，也不锁死在不可切换的第一个。
   */
  private pluginInterfaceSectionSelection(): string {
    const rows: PluginSectionRow[] = this.pluginSectionRows();
    if (rows.length === 0) { return ''; }
    for (let index = 0; index < rows.length; index++) {
      if (rows[index].id === this.pluginInterfaceSectionId) { return this.pluginInterfaceSectionId; }
    }
    return rows[0].id;
  }

  /** R35-1：插件接口 WebUI 支分区可切换（≥2 个第三方设置分区）。 */
  private pluginInterfaceSectionSwitchable(): boolean {
    return this.pluginSectionRows().length > 1;
  }

  /** R36：当前承担共享设置面 / 域预检的常驻整页宿主种类（'' = 无，'original' = 同一份常驻 C）。 */
  private sharedProbeHostKind(): string {
    if (!this.pluginCompatible || !this.desktopShortcuts) { return ''; }
    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return 'original'; }
    return '';
  }

  /**
   * R36：常驻 C 是插件分区与插件接口 WebUI 支的唯一整页宿主；这里只跟踪 C 在场种类变化并重排共享面在场 /
   * 域预检收口。接口 WebUI ↔ 插件分区切换复用同一实例，不再替换整页、不递增 sharedProbeInstanceSerial。
   */
  private syncSharedProbeHostInstance(): void {
    const kind: string = this.sharedProbeHostKind();
    if (kind === this.sharedProbeHostKindActive) { return; }
    this.sharedProbeHostKindActive = kind;
    this.syncSharedSettingsProbePresence();
  }

  /** R36：插件接口原生 / Web UI 分段切换时让同一常驻 C 立即在场并同步共享探针生命周期。 */
  private onPluginInterfaceNativeChanged(): void {
    this.syncSharedProbeHostInstance();
    this.notePluginInterfaceWebSelected();
    if (this.domainPaneAppeared) { this.syncPluginSurfacePrewarmForSection(); }
    this.syncSharedSettingsProbePresence();
    if (this.domainPaneAppeared && this.domainPanelVisible) { this.requestDomainRefresh(); }
  }

  /**
   * R25-2：记下「已经进入过第三方原版设置分区」——惰性闩只置真、不复位。
   * 点击导航时同步调用（早于宿主回写 `section`），首次进入不会先闪一帧空白。
   */
  private notePluginSectionSelected(sectionId: string): void {
    if (!this.desktopShortcuts) { return; }
    if (!this.pluginCompatible) { return; }
    if (this.pluginSectionIdOf(sectionId).length === 0) { return; }
    // R26-1：用户 / 导航真值真正进入插件分区——停掉空闲预热定时器，清掉预热撤销；已预热
    // 过的面直接转可见并下发 presetSection（不新建第二个 surface、不重复导航）。
    this.prioritizeVisibleSettings();
    this.pluginSurfaceVisited = true;
    // R29-3 P1：撤销中 / 尚未挂载时进入插件分区会新建 C 实例，递增实例代次使旧域注册表结论失效。
    if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }
    this.cancelPluginSurfacePrewarm();
    this.clearPluginPrewarmSuspension();
    if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }
    this.syncSharedSettingsProbePresence();
  }

  /**
   * R36：进入插件接口 WebUI 支时把同一份常驻 C 立即置为「用户已使用」（同 notePluginSectionSelected 语义）：
   * 取消未到点的预热定时器、清预热撤销、置惰性闩、仅在真正新建 C 时递增实例代次。
   * 已挂载 C 在插件分区 ↔ 接口 WebUI 往返时原地复用：0 冷启 / 0 reload / serial 不递增。
   */
  private notePluginInterfaceWebSelected(): void {
    if (!this.pluginInterfaceWebSurfaceActive()) { return; }
    this.prioritizeVisibleSettings();
    this.pluginSurfaceVisited = true;
    if (this.pluginPrewarmSuspended || !this.pluginSurfaceMounted) { this.sharedProbeInstanceSerial++; }
    this.cancelPluginSurfacePrewarm();
    this.clearPluginPrewarmSuspension();
    if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }
    this.syncSharedSettingsProbePresence();
  }

  /**
   * R32-2：导航行 key 的宿主作用域令牌（R30-2 审计 P3 #10）。
   *
   * 【为什么需要】`desktopPluginSurfaceUrl` 在桌面设置里就是工作台的宿主启动链接
   * （`dshHostLaunchUrl`，含 origin + 会话 token）。把它做 32 位 FNV-1a 短哈希作为 key
   * 前缀：换宿主 / 换会话（拓扑代次变化）时作用域变化，即使新旧宿主分区 id 集合完全重合，
   * ForEach 也会销毁旧 ListItem 并新建，旧宿主的聚焦 / 悬停状态不会复用到新宿主同名行；
   * 同一宿主内插件清单 / 目录 / 图标注册表刷新不改链接，作用域不变，行仍原地复用。
   * 空链接（宿主失联 / 未投影）用固定 'none'，恢复连接时再按新宿主重建。
   */
  private desktopNavHostScope(): string {
    const raw: string = this.desktopPluginSurfaceUrl;
    if (raw.length === 0) { return 'none'; }
    let hash: number = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash ^ raw.charCodeAt(i)) >>> 0;
      // 32 位 FNV 素数 16777619 用左移展开（=== hash * 16777619 mod 2^32），避免双精度乘法丢位。
      hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
    }
    return 'h' + hash.toString(16) + '-' + raw.length;
  }

  /** R32-2：分区行类别（原生 / 第三方目录）。同 id 在 native↔plugin 目录间迁移时 key 变化，不复用错行。 */
  private desktopNavRowKind(id: string): string {
    return this.pluginSectionIdOf(id).length > 0 ? 'plugin' : 'native';
  }

  /**
   * R25-2 / R32-2：导航行稳定 key = 宿主作用域 + 行类别 + 分区 id。
   *
   * 【为什么不混入 domainIconSignature】预检注册表到达时签名 '0' → '1|hash'，
   * ForEach 会把整行 ListItem 销毁重建（焦点 / 悬停态 / 图标槽生命周期一起丢）。
   * 行内图标槽由 `if (this.domainIconRegistered(id))` 条件分支自己增删：注册表到达只换
   * 图标分支，行本体原地复用；宿主链接变化时 applyDomainRegistrations 会先清空注册表，
   * 槽照样随分支销毁重建，不靠换 key。
   * 【为什么包含 host 作用域 / 行类别】R30-2 #10：只取 id 会让换宿主（或同 id 分区在
   * native↔plugin 目录间切换）时的同名行命中同一个 ForEach key，ArkUI 复用旧 ListItem，
   * 旧焦点 / 悬停残留到新宿主行；host 作用域与行类别都只随拓扑变，不随图标 / 内容刷新变。
   */
  private desktopNavRowKey(id: string): string {
    return this.desktopNavHostScope() + '\u0000' + this.desktopNavRowKind(id) + '\u0000' + id;
  }

  // rc.4 settings.section 根据 order 排序。插件的 before 由真实目录提供，不按包名猜测。
  // 本地扩展仍保留原相对次序，包括 WebUI 不注册远程连接时的原生入口。
  private desktopNavRows(): string[] {
    const sections = this.sections;
    const plugins = this.pluginSectionRows();
    if (this.navSourceSections === sections && this.navSourcePlugins === plugins) { return this.navIds; }
    const anchors: string[] = ['account', 'general', 'models', 'agent-presets', 'remote-connection',
      'dshm-cloud-sync', 'dshm-user-extensions'];
    const remoteRegistered = plugins.some((row: PluginSectionRow): boolean => row.before === DESKTOP_REMOTE_CONNECTION);
    const official = new Map<string, string>();
    const extra: string[] = [];
    for (const section of sections) {
      const id = section.id;
      const webId = id === 'settings.skills' ? 'dshm-user-extensions' : desktopDomainSectionId(id);
      if (anchors.includes(webId) && (id !== DESKTOP_REMOTE_CONNECTION || remoteRegistered)) {
        official.set(webId, id);
      } else {
        extra.push(id);
      }
    }
    const next: string[] = [];
    let cursor: number = 0;
    for (const row of plugins) {
      const before: number = anchors.indexOf(row.before ?? '');
      const limit: number = before < 0 ? anchors.length : before;
      while (cursor < limit) {
        const id = official.get(anchors[cursor++]);
        if (id !== undefined) { next.push(id); }
      }
      next.push(PLUGIN_SECTION_ID_PREFIX + row.id);
    }
    while (cursor < anchors.length) {
      const id = official.get(anchors[cursor++]);
      if (id !== undefined) { next.push(id); }
    }
    this.navSourceSections = sections;
    this.navSourcePlugins = plugins;
    this.navIds = next.concat(extra);
    return this.navIds;
  }

  // ListItem 按宿主和 id 复用，目录重排后闭包持有的旧下标只作快速命中。
  private desktopNavRowIndex(id: string, index: number): number {
    const rows = this.desktopNavRows();
    return rows[index] === id ? index : rows.indexOf(id);
  }

  /** 分区 / 第三方目录变化后，导航行已被移除则清掉其 hover 残留，避免同名行复出时误亮。 */
  private pruneHoveredNav(): void {
    if (this.hoveredNavId.length === 0) { return; }
    if (this.desktopNavRows().indexOf(this.hoveredNavId) < 0) { this.hoveredNavId = ''; }
  }

  private desktopNavSelectedIndex(): number {
    return this.desktopNavRowIndex(this.section, -1);
  }

  /**
   * R26-1：是否满足空闲预热条件。
   * 只认真实目录（宿主镜像的 `pluginSectionRows()`）——空目录 / 旧格式目录都不预热，不凭猜测；
   * 面板已观测到隐藏、宿主链接为空、非桌面形态同样不预热。
   */
  private canPrewarmPluginSurface(): boolean {
    if (!this.desktopShortcuts) { return false; }
    if (!this.bodyReady) { return false; }
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    if (this.pluginSectionRows().length === 0) { return false; }
    if (this.settingsSurfacePoolParkingNow()) { return false; }
    if (!this.domainPanelVisible && this.domainPanelEverVisible) { return false; }
    // R36：插件接口 WebUI 支与插件分区共用同一份常驻 C，预热的就是它本身，不再跳过。
    return true;
  }

  /**
   * R26-1：首帧出现后的空闲预热（延迟 `PLUGIN_SURFACE_PREWARM_DELAY_MS`）。
   *
   * 把 R25-2 的常驻原版面提前以隐藏态挂载并开始加载整份 DSH WebUI（只置 `pluginSurfaceMounted`
   * / 清 `pluginPrewarmSuspended`，不新增第二个 surface、不换 key）；用户首次点击任一插件
   * 分区时 `notePluginSectionSelected` 会取消未到点的定时器，直接转可见 + 页内 select。
   * 已挂载且未撤销、已由用户进入、隐藏 / 无目录 / 无宿主链接、已排队都不重复排。
   */
  /** R40-1：bounded C 预热时序日志（只输出固定事件名 / 计数，不打印 URL / 凭据 / 用户数据）。 */
  private prewarmTimingLog(event: string, detail: string = ''): void {
    hilog.info(0x0D5A, 'DshSettingsPrewarm', 'R40-1 event=%{public}s %{public}s', event, detail);
  }

  private schedulePluginSurfacePrewarm(): void {
    // R27-1：零第三方硬门禁：不预热任何共享设置整页面。
    if (!this.pluginCompatible) { return; }
    if (this.pluginSurfaceVisited) { return; }
    // R39-2：预热隐藏 C 必须真实清单确认有第三方；legacy fail-open 只放行功能 UI。
    if (!this.pluginCompatibleConfirmed) { return; }
    // R36：插件接口 WebUI 支激活即复用同一常驻 C（同用户进入插件分区，立即挂载 / 清撤销 / 不新建第二份）。
    if (this.pluginInterfaceWebSurfaceActive()) {
      this.notePluginInterfaceWebSelected();
      return;
    }
    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return; }
    if (this.pluginPrewarmTimer >= 0) { return; }
    if (!this.canPrewarmSharedSettingsSurface()) {
      if (!this.canPrewarmPluginSurface()) { return; }
    }
    this.prewarmTimingLog('c.prewarm.arm', 'delay=900');
    this.pluginPrewarmTimer = setTimeout((): void => {
      this.pluginPrewarmTimer = -1;
      if (!this.pluginCompatible) { return; }
      if (!this.pluginCompatibleConfirmed) { return; }
      if (this.pluginSurfaceVisited) { return; }
      if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return; }
      // 到点再复核一次：延迟窗口内面板可能已隐藏 / 关闭 / 目录已清空 / 链接已换。
      if (!this.canPrewarmSharedSettingsSurface()) {
        if (!this.canPrewarmPluginSurface()) { return; }
      }
      // 隐藏态挂载（Visibility.None + hiddenProbeSurface + 外层命中 / 读屏隔离）：
      // 只提前开始加载，不占布局、不参与命中、不进 Tab / 读屏、不执行可见页滚动。
      // R29-3 P1：每次（重新）挂载 C 递增实例代次，复挂时据此识别 C 是否仍为原实例。
      this.sharedProbeInstanceSerial++;
      this.pluginPrewarmSuspended = false;
      if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }
      // R27-1：共享设置面挂载即向工作台登记在场；若承担域预检则开始收口计时。
      this.syncSharedSettingsProbePresence();
      this.prewarmTimingLog('c.warm.mount', 'rows=' + this.pluginSectionRows().length +
        ' shared=' + (this.pluginSectionRows().length === 0 ? 1 : 0));
    }, PLUGIN_SURFACE_PREWARM_DELAY_MS);
  }

  /** R26-1：取消尚未到点的空闲预热（关闭 / 隐藏 / 目录清空 / 用户已进入 / 换宿主）。 */
  private cancelPluginSurfacePrewarm(): void {
    if (this.pluginPrewarmTimer >= 0) {
      clearTimeout(this.pluginPrewarmTimer);
      this.pluginPrewarmTimer = -1;
    }
  }

  /**
   * R27-1：首开只冷启共享设置原版面（C）的条件判据。
   *
   * 工作台真实清单确认存在第三方插件（`pluginCompatible`），但持久化目录尚未到达（目录为空）时，
   * 仍把 R26-1 的同一个常驻原版面在空闲窗口后隐藏预热；它加载完成后会把目录 / 侧栏槽 / Forge /
   * 域注册表摘要一并回报，设置首开因此不再先起目录自举面 A 或独立预检面 B。
   */
  private canPrewarmSharedSettingsSurface(): boolean {
    if (!this.pluginCompatible) { return false; }
    if (!this.pluginCompatibleConfirmed) { return false; }
    if (!this.desktopShortcuts) { return false; }
    if (!this.bodyReady) { return false; }
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    if (this.pluginSectionRows().length > 0) { return false; }
    if (this.settingsSurfacePoolParkingNow()) { return false; }
    if (!this.domainPanelVisible && this.domainPanelEverVisible) { return false; }
    // R36：接口 WebUI 支预热的是同一份常驻 C（不再有第二份原版面），目录未到达时照常预热。
    return true;
  }

  /** R27-1：共享设置面（C）当前确实在场并承担目录 / 预检回报（面板可见、已挂载、未被撤销）。 */
  private sharedSettingsProbeServing(): boolean {
    if (!this.pluginCompatible) { return false; }
    if (!this.desktopShortcuts) { return false; }
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    // R28-1：工作台保活池停放（关闭后隐藏保活）期间停表并撤销在场；恢复由信号清除。
    if (this.poolParkedNow()) { return false; }
    if (!this.domainPanelVisible) { return false; }
    // R36：插件接口 WebUI 支与插件分区共用同一常驻 C，在场判据统一为 C 是否已挂载且未被撤销。
    if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return false; }
    return true;
  }

  /** R28-1：当前窗口在保活池信号里的归属 token（与工作台同一口径：窗口名，缺省 default）。 */
  private settingsPoolOwner(): string {
    return settingsSurfacePoolOwnerToken(this.getUIContext().getWindowName());
  }

  /** R28-1：实时读停放信号（不依赖 @Watch 在离线树上一定触发；复挂重算同样正确）。 */
  private poolParkedNow(): boolean {
    return settingsSurfacePoolParkedForOwner(this.poolSignal, this.settingsPoolOwner());
  }

  /** R29-3 P1：停放实时判据（含刚发布、@Watch 尚未送达的 AppStorage 停放信号），避免关闭保活窗口内误撤销 C。 */
  private settingsSurfacePoolParkingNow(): boolean {
    if (this.poolParkedNow()) { return true; }
    const signal: string | undefined = AppStorage.get<string>(SETTINGS_SURFACE_POOL_PARKED_KEY);
    return signal !== undefined && settingsSurfacePoolParkedForOwner(signal, this.settingsPoolOwner());
  }

  /** R39-2：设置 overlay 透明预热 / 停放期实时判据（优先 AppStorage 权威信号，避免旧真值回灌）。 */
  private overlayDormantNow(): boolean {
    const owner: string = this.settingsPoolOwner();
    const signal: string | undefined = AppStorage.get<string>(SETTINGS_OVERLAY_DORMANT_KEY);
    if (signal !== undefined) { return settingsOverlayDormantForOwner(signal, owner); }
    return settingsOverlayDormantForOwner(this.overlayDormantSignal, owner);
  }

  /** R41-1：透明预热 / 停放 / 暖池停放统一休眠判据（透明态停域槽 / 域注册表 / 预检 / 隐藏 C 轮询）。 */
  private domainPanelDormantNow(): boolean {
    return this.overlayDormantNow() || this.settingsSurfacePoolParkingNow();
  }

  /**
   * R41-1：进入透明休眠：把域槽活动信号 domainPanelVisible 置 false（全部槽 / 域注册表 active=false，
   * 隐藏 C 的 hiddenPollActive 同步停表）并清掉域刷新 / 武装 / 收口定时器；不撤销 / 不卸载 C，保留其预热加载。
   */
  private pauseDomainPollingForDormancy(): void {
    if (this.domainPanelVisible) { this.domainPanelVisible = false; }
    this.cancelDomainRefresh();
    this.cancelDomainRegistryArm();
    this.cancelSharedDomainFallback();
    this.syncSharedSettingsProbePresence();
  }

  /**
   * R41-1：退出透明休眠（可见 open / bindSheet 恢复）：恢复域槽 active，补登记共享面在场并按需补拍 / 预热调度。
   * 不依赖 domainPanelEverVisible（R40-3 #5：快开快关 / 0 尺寸首帧可能未收到可见回调）。
   */
  private resumeDomainPollingAfterDormancy(): void {
    if (this.domainPanelDormantNow()) { return; }
    const wasActive: boolean = this.domainPanelVisible;
    if (!wasActive) { this.domainPanelVisible = true; }
    this.syncSharedSettingsProbePresence();
    if (!wasActive && this.domainPaneAppeared) {
      this.scheduleDomainRegistryArm();
      this.requestDomainRefresh();
    }
    if (!wasActive) { this.schedulePluginSurfacePrewarm(); }
  }

  /** R39-2 / R41-1：预热 / 停放 / 恢复可见时同步休眠状态并贯穿域轮询闸门。 */
  private syncOverlayDormant(): void {
    const dormant: boolean = this.overlayDormantNow();
    if (dormant !== this.overlayDormant) { this.overlayDormant = dormant; }
    if (dormant) {
      this.pauseDomainPollingForDormancy();
      return;
    }
    this.resumeDomainPollingAfterDormancy();
  }

  private onOverlayDormantChanged(): void {
    this.syncOverlayDormant();
  }

  /** R28-1：同步停放状态并执行停放 / 恢复的停表与补登记。 */
  private syncSettingsPoolSignal(): void {
    const parked: boolean = this.poolParkedNow();
    if (parked === this.poolParked) { return; }
    this.poolParked = parked;
    this.onPoolParkedChanged();
  }

  private onPoolSignalChanged(): void {
    this.syncSettingsPoolSignal();
  }

  /**
   * R28-1：保活池停放 / 恢复。
   * 停放：取消合并刷新 / 延后武装 / 空闲预热 / 域预检收口定时器并撤销共享面在场（暖实例保留不销毁）；
   * 恢复：补登记在场（C 仍挂载即直接覆盖 A/B）并在可见时走一次既有闸门补拍，不重建任何 surface。
   */
  /**
   * R39-2：停放期停轮询接入点。停放信号（R28 暖池 / R38 overlay 关闭停放共用）为真时把域槽活动信号
   * domainPanelVisible 置 false ⇒ 全部槽位 / 域注册表 active=false 停 800ms 快拍 / 4s 心跳 / 1s 预检；
   * 恢复停放信号时仅按既有可见性状态恢复 true（可见态 onVisibleAreaChange 仍按 R23-4 维护）。
   */
  private onPoolParkedChanged(): void {
    if (this.poolParked) {
      // R39-2：停放期停域槽 / 域注册表 active（透明停放树不再 4s 轮询）。
      if (this.domainPanelVisible) { this.domainPanelVisible = false; }
      this.cancelDomainRefresh();
      this.cancelDomainRegistryArm();
      this.cancelPluginSurfacePrewarm();
      this.cancelSharedDomainFallback();
      this.syncSharedSettingsProbePresence();
      return;
    }
    // R39-2：恢复停放：域槽重新 active（同 C 实例不重建），按既有闸门补一次刷新。
    if (!this.domainPanelVisible && this.domainPanelEverVisible) { this.domainPanelVisible = true; }
    // R41-1 / R40-3 #5：首帧未收到可见回调时，只要 overlay 休眠已解除也直接恢复 active。
    if (!this.overlayDormantNow() && !this.domainPanelVisible) { this.domainPanelVisible = true; }
    // R41-1：暖池解除但 overlay 仍处于透明休眠时不得借旧可见态复活轮询。
    if (this.overlayDormantNow()) {
      if (this.domainPanelVisible) { this.domainPanelVisible = false; }
      this.syncSharedSettingsProbePresence();
      return;
    }
    this.syncSharedSettingsProbePresence();
    if (this.domainPanelVisible && this.domainPaneAppeared) { this.requestDomainRefresh(); }
    if (!this.settingsSurfacePoolParkingNow()) { this.schedulePluginSurfacePrewarm(); }
  }

  private onPoolCommandChanged(): void {
    this.applySettingsPoolCommand();
  }

  /** R28-1：复用暖实例重开设置时由工作台经共享命令驱动分区选择（同一 SettingsPane / IndexContent，不冷启 C）。 */
  private applySettingsPoolCommand(): void {
    const command: DesktopSettingsSurfacePoolCommand | undefined =
      parseSettingsSurfacePoolCommand(this.poolCommandSignal, this.settingsPoolOwner());
    if (command === undefined || command.serial <= this.poolCommandAppliedSerial) { return; }
    this.poolCommandAppliedSerial = command.serial;
    // 复用可能保留上次滚动位置且尺寸不变，不能等 onAreaChange 再定位。
    const target: number = this.desktopNavRowIndex(command.section, -1);
    if (target >= 0) {
      this.desktopNavScroller.scrollToIndex(target, false, ScrollAlign.AUTO);
    }
    if (command.section === this.section) { return; }
    this.notePluginSectionSelected(command.section);
    this.onSelectSection(command.section);
  }

  /** R29-1：域镜像是否已按当前内容签名应用到原生注册表（权威且未过期）。 */
  private surfaceDomainMirrorCoversDomainRegistry(): boolean {
    return this.pluginCompatible && this.surfaceDomainMirrorCovered &&
      this.surfaceDomainMirrorApplied && this.surfaceDomainMirrorSignature === this.domainRegistrySignature();
  }

  /** R29-1：镜像 @Watch（covered / 内容变化时重新应用；covered=false 只撤覆盖标记，保留已画注册表）。 */
  private onSurfaceDomainMirror(): void {
    // 内容或覆盖标记变化后重新验收，不能让同一设置分区的旧签名跳过新快照。
    this.surfaceDomainMirrorApplied = false;
    this.applySurfaceDomainMirror();
    if (!this.surfaceDomainMirrorApplied && this.sharedSettingsProbeServing()) {
      this.scheduleSharedDomainFallback();
    }
  }

  /**
   * R29-1：把工作台校验过的域注册表镜像转成原生注册表并收口闸门（与 C 回传同一口径）。
   * 幂等：同一签名已应用则跳过；镜像不可解码 / 未覆盖 / 零第三方直接返回（照旧 C/B 兜底）。
   */
  private applySurfaceDomainMirror(): void {
    if (!this.pluginCompatible || !this.surfaceDomainMirrorCovered) { return; }
    const signature: string = this.domainRegistrySignature();
    if (this.surfaceDomainMirrorApplied && this.surfaceDomainMirrorSignature === signature) { return; }
    const rows: DesktopNativeDomainRegistrySlot[] | undefined = decodeSurfaceDomainRows(this.surfaceDomainMirror);
    if (rows === undefined) { return; }
    const converted: DesktopSettingsDomainRegistration[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row: DesktopNativeDomainRegistrySlot = rows[i];
      converted.push({ slot: row.slot, count: row.count, keys: row.keys.slice() });
    }
    this.surfaceDomainMirrorApplied = true;
    this.surfaceDomainMirrorSignature = signature;
    this.sharedDomainRegistryMissing = false;
    this.cancelSharedDomainFallback();
    this.applyDomainRegistrations(converted);
    this.domainGate.beginProbe(signature);
    this.onDomainProbeSettled(true, converted);
  }

  /**
   * R27-1：共享设置面（C）能否覆盖独立域预检面（B）。
   * C 已挂载或已在空闲预热队列 / 满足预热条件时都不挂 B（首开只起一份整页）；
   * 零第三方 / C 缺字段或确认不可用 / 超时 / 预热撤销后恢复 false，让 B 兜底。
   */
  private sharedSettingsProbeCoversDomainRegistry(): boolean {
    if (!this.pluginCompatible) { return false; }
    if (!this.desktopShortcuts) { return false; }
    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }
    if (this.sharedDomainRegistryMissing) { return false; }
    // R29-1：工作台按 rev+release 校验的域镜像覆盖当前签名 ⇒ B 不挂（首开稳态隐藏整页 0）。
    if (this.surfaceDomainMirrorCoversDomainRegistry()) { return true; }
    if (this.pluginSurfaceMounted && !this.pluginPrewarmSuspended) { return true; }
    if (this.pluginPrewarmTimer >= 0 || this.canPrewarmPluginSurface() ||
      this.canPrewarmSharedSettingsSurface()) { return true; }
    return false;
  }

  /** R27-1：按宿主 / 在场状态去重向工作台登记 / 撤销共享设置面在场；在场期间排域预检收口计时。 */
  private syncSharedSettingsProbePresence(): void {
    // R52-1：开关关闭 → 空操作；开启时在每次在场 / 停放 / 可见性 / 分区 / 插件启停切换处收敛影子订阅。
    this.syncCompatShadowRuntime();
    // R29-3 P1：复挂 / 恢复服务前先核对域注册表结论是否仍属当前 C 实例。
    this.reconcileSharedDomainRegistryInstance();
    const host: string = this.desktopPluginSurfaceUrl;
    const active: boolean = this.sharedSettingsProbeServing() && host.length > 0;
    if (this.sharedProbePresenceActive && (this.sharedProbePresenceHost !== host || !active)) {
      reportDesktopSettingsSharedPresence(this.sharedProbePresenceHost, false);
      this.sharedProbePresenceActive = false;
      this.sharedProbePresenceHost = '';
    }
    if (!active) {
      this.cancelSharedDomainFallback();
      return;
    }
    if (!this.sharedProbePresenceActive || this.sharedProbePresenceHost !== host) {
      reportDesktopSettingsSharedPresence(host, true);
      this.sharedProbePresenceActive = true;
      this.sharedProbePresenceHost = host;
    }
    this.scheduleSharedDomainFallback();
  }

  /**
   * R29-3 P1：若 C 已非原实例（曾被撤销 / 卸载后新建），清 sharedDomainRegistryLive 并在 C 在场时重新 arm 12s 兜底，
   * 避免旧实例遗留的域注册表结论继续压制独立预检面 B。
   */
  private reconcileSharedDomainRegistryInstance(): void {
    if (!this.sharedDomainRegistryLive) { return; }
    if (this.sharedDomainRegistrySerial === this.sharedProbeInstanceSerial) { return; }
    this.sharedDomainRegistryLive = false;
    this.sharedDomainRegistrySerial = -1;
    this.cancelSharedDomainFallback();
  }

  private prioritizeVisibleSettings(): void {
    if (this.pluginSurfaceVisited || this.sharedDomainRegistryLive) { return; }
    // 隐藏预挂时不导航。第一次可见时让独立预检退出，按可见时刻重新计时。
    // 明确缺少注册表的旧页面仍需独立预检，不能把它当成预热超时。
    this.cancelSharedDomainFallback();
    if (this.prewarmRegistryExpired) {
      this.prewarmRegistryExpired = false;
      this.sharedDomainRegistryMissing = false;
    }
  }

  /** R27-1：共享设置面在场后开始域预检收口计时（已有可用注册表 / 已判定缺失时不重复排）。 */
  private scheduleSharedDomainFallback(): void {
    if (this.sharedDomainFallbackTimer >= 0) { return; }
    if (this.surfaceDomainMirrorCoversDomainRegistry()) { return; }
    if (this.sharedDomainRegistryLive || this.sharedDomainRegistryMissing) { return; }
    if (!this.pluginCompatible) { return; }
    this.sharedDomainFallbackTimer = setTimeout((): void => {
      this.sharedDomainFallbackTimer = -1;
      if (!this.pluginCompatible) { return; }
      if (!this.pluginSurfaceMounted || this.pluginPrewarmSuspended) { return; }
      if (this.sharedDomainRegistryLive || this.sharedDomainRegistryMissing) { return; }
      // 排队后镜像也可能变为可用。已校验的注册表不因共享页面仍在隐藏而过期。
      if (this.surfaceDomainMirrorCoversDomainRegistry()) { return; }
      // 共享设置面已挂载但超时没有交出可用的 domainRegistry（旧页面 / 加载失败 / 卡死 / 预热被撤销）：
      // 放行独立 1vp 预检面兜底，不让原生槽位迟到或永远缺失。
      this.prewarmRegistryExpired = !this.pluginSurfaceVisited;
      this.sharedDomainRegistryMissing = true;
    }, SHARED_DOMAIN_FALLBACK_MS);
  }

  /** R27-1：取消域预检收口计时。 */
  private cancelSharedDomainFallback(): void {
    if (this.sharedDomainFallbackTimer >= 0) {
      clearTimeout(this.sharedDomainFallbackTimer);
      this.sharedDomainFallbackTimer = -1;
    }
  }

  /** R27-1：关闭设置 / 组件销毁时撤销共享设置面在场标记并复位域预检兜底状态。 */
  private disposeSharedSettingsProbe(): void {
    // R52-1：关闭设置 / 组件销毁 → 释放影子订阅（C 退订停观察器；默认开关关时为空操作）。
    this.releaseCompatShadowRuntime();
    this.cancelSharedDomainFallback();
    if (this.sharedProbePresenceActive && this.sharedProbePresenceHost.length > 0) {
      reportDesktopSettingsSharedPresence(this.sharedProbePresenceHost, false);
    }
    this.sharedProbePresenceActive = false;
    this.sharedProbePresenceHost = '';
    // R28-1：保活池停放（关闭后暖实例保留）时保留 C 已给出的域注册表结论，复用重开不再等 12s 兜底；
    // 真销毁（信号未停放）照旧复位，重开走 R27-1 首开序列。
    // R29-3 P1：用实时停放判据（含 @Watch 尚未送达的停放信号）保护关闭保活路径上的同一 C 结论。
    if (!this.poolParkedNow()) {
      if (!this.settingsSurfacePoolParkingNow()) {
        this.sharedDomainRegistryLive = false;
        this.sharedDomainRegistrySerial = -1;
        this.sharedDomainRegistryMissing = false;
      }
    }
  }

  /**
   * R27-1：接收共享设置原版面（C）回传的域注册表摘要。
   * · available=false（旧页面 / 确认不可用）⇒ 标记缺失，放行独立预检面 B 兜底；
   * · available=true ⇒ 转成原生注册表结构喂给既有槽位与闸门，并收口闸门，不再挂 B。
   */
  private acceptSharedDomainRegistry(rows: DesktopNativeDomainRegistrySlot[], available: boolean): void {
    if (!this.pluginCompatible) { return; }
    this.prewarmRegistryExpired = false;
    if (!available) {
      this.sharedDomainRegistryLive = false;
      this.sharedDomainRegistryMissing = true;
      this.cancelSharedDomainFallback();
      return;
    }
    this.sharedDomainRegistryLive = true;
    this.sharedDomainRegistrySerial = this.sharedProbeInstanceSerial;
    this.sharedDomainRegistryMissing = false;
    this.cancelSharedDomainFallback();
    const converted: DesktopSettingsDomainRegistration[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row: DesktopNativeDomainRegistrySlot = rows[i];
      converted.push({ slot: row.slot, count: row.count, keys: row.keys.slice() });
    }
    this.applyDomainRegistrations(converted);
    this.domainGate.beginProbe(this.domainRegistrySignature());
    this.onDomainProbeSettled(true, converted);
  }

  /**
   * R26-1：撤销「尚未被用户选中」的预热面（面板隐藏 / 插件目录清空 / 链接清空时停止预热加载）。
   * 已由用户进入的常驻面绝不受影响（R25-2 复用语义不变）；`pluginSurfaceMounted` 仍只进不退，
   * 撤销只由 `pluginPrewarmSuspended` 表达；下次可见且目录仍在时重新空闲预热。
   */
  private suspendUnusedPrewarmSurface(): void {
    if (!this.pluginSurfaceMounted) { return; }
    if (this.pluginSurfaceVisited) { return; }
    if (this.pluginSectionActive()) { return; }
    // R36：插件接口 WebUI 支正在使用同一常驻 C，不得当作未使用的预热面撤销。
    if (this.pluginInterfaceWebSurfaceActive()) { return; }
    // R29-3 P1：工作台保活池停放（关闭保活）期间不撤销未访问的预热 C：保留同一 C / ArkWeb 实例，
    // 45s 内复用重开不再新建整页；真销毁（未停放）照旧撤销。
    if (this.settingsSurfacePoolParkingNow()) { return; }
    if (!this.pluginPrewarmSuspended) { this.pluginPrewarmSuspended = true; }
    this.syncSharedSettingsProbePresence();
  }

  /** R26-1：用户真正进入插件分区时清掉预热撤销（单列方法，避免在 R25-2 惰性闩函数里写入复位字面量）。 */
  private clearPluginPrewarmSuspension(): void {
    if (this.pluginPrewarmSuspended) { this.pluginPrewarmSuspended = false; }
    this.syncSharedSettingsProbePresence();
  }

  /** R36：分区变化时同步常驻 C —— 插件接口 WebUI 支与插件分区共用同一 C，进入即挂载不撤销；其余按空闲预热排队。 */
  private syncPluginSurfacePrewarmForSection(): void {
    // R52-1：换分区 / 进出插件接口 WebUI 支 → 影子 surfaceId / 世代收敛（开关关闭时为空操作）。
    this.syncCompatShadowRuntime();
    // R36：同一常驻 C 贯穿各分区，这里只同步在场种类与共享探针在场。
    this.syncSharedProbeHostInstance();
    if (this.pluginInterfaceWebSurfaceActive()) {
      this.notePluginInterfaceWebSelected();
    }
    this.schedulePluginSurfacePrewarm();
  }

  /** R27-1：零第三方门禁变化（工作台清单读数）：翻假撤掉预热 / 预检调度与旧注册表，翻真恢复调度。 */
  private onPluginCompatChanged(): void {
    if (!this.pluginCompatible) {
      // R32-5 #9：Web UI 段在零第三方时禁用；若此前停在 Web 段，回落到原生字段，避免正文空白。
      if (!this.pluginInterfaceNative) { this.pluginInterfaceNative = true; }
      this.syncSharedProbeHostInstance();
      this.cancelPluginSurfacePrewarm();
      this.suspendUnusedPrewarmSurface();
      this.cancelDomainRegistryArm();
      this.cancelSharedDomainFallback();
      this.sharedDomainRegistryLive = false;
      this.sharedDomainRegistryMissing = false;
      this.surfaceDomainMirrorApplied = false;
      this.surfaceDomainMirrorSignature = '';
      this.domainGate.reset();
      const empty: DesktopSettingsDomainRegistration[] = [];
      this.domainRegistrations = empty;
      this.domainIconReadyIds = [];
      this.visibleChromeSlots = [];
      this.syncSharedSettingsProbePresence();
      return;
    }
    this.notePluginSectionSelected(this.section);
    if (this.domainPaneAppeared) { this.scheduleDomainRegistryArm(); }
    this.syncSharedProbeHostInstance();
    this.schedulePluginSurfacePrewarm();
    this.syncSharedSettingsProbePresence();
  }

  /** R39-2：真实清单确认信号变化：未确认只撤未使用的预热，确认后恢复空闲预热（功能 UI 不受影响）。 */
  private onPluginCompatibleConfirmedChanged(): void {
    if (!this.pluginCompatibleConfirmed) {
      this.cancelPluginSurfacePrewarm();
      this.suspendUnusedPrewarmSurface();
      return;
    }
    if (this.pluginCompatible) { this.schedulePluginSurfacePrewarm(); }
  }

  build() {
    Column() {
      this.settingsDomainChrome()
      if (this.desktopShortcuts) {
        Flex({ direction: this.settingsCompact ? FlexDirection.Column : FlexDirection.Row, alignItems: ItemAlign.Stretch }) {
          this.desktopNavigation()
          if (this.bodyReady) {
            if (this.section === DESKTOP_NATIVE_PLUGIN_SECTION) {
              // R36：插件接口 WebUI 支由下方唯一常驻 C 所在列承接（标题分段 + chips/reload + 正文），
              // 本路由不再与 C 争同一 Flex 余宽；原生字段 / 零第三方空态仍由本分支承接。
              if (!this.pluginInterfaceWebSurfaceActive()) {
                this.pluginInterfaceSection()
              }
            } else if (!this.pluginSectionActive()) {
              this.options()
            }
          }
          // R25-2：第三方原版设置分区正文不再住在 if/else 分支里（过去切到原生分区即销毁，
          // 再进任一插件分区就是新 WebViewController + 整份 DSH WebUI 冷启）。
          // 这里固定挂在同一个 Flex 父级：`pluginSurfaceMounted` 是只进不退的惰性闩
          // （首次进入任一 plugin-section:* 才为真），分区 A↔B / A↔原生只改 presetSection
          // 与显隐，不换 key、不换实例；隐藏时 Visibility.None 不占布局，Flex 跳过不排。
          if (this.bodyReady && this.pluginSurfaceMounted) {
            this.pluginOriginalSection()
          }
        }.layoutWeight(1).width('100%')
      } else {
        this.tabBar()
        Divider().color($r('app.color.desktop_hairline_l2'))
        if (this.bodyReady) { this.options() }
      }
      this.settingsDomainRegistry()
    }.width('100%').height('100%')
      // R39-2：overlay 透明预热 / 停放期整棵面板退出命中与 Tab 焦点 —— 内置容器祖先
      // hitTestBehavior(BLOCK_DESCENDANTS) 拦全部后代触摸、focusable(false) 使全部后代不可获焦
      // （ArkUI FocusHub.IsFocusableWholePath 校验祖先），不冻结 ArkWeb / 不改 Visibility；可见或 bindSheet 恢复。
      .hitTestBehavior(this.overlayDormant ? HitTestMode.BLOCK_DESCENDANTS : HitTestMode.Default)
      .focusable(!this.overlayDormant)
      .onAppear((): void => {
        // R39-2：按当前 overlay 透明休眠信号同步（预挂首帧即生效）。
        this.syncOverlayDormant();
        // R28-1：先按当前停放信号同步（复用暖实例复挂时可能需要恢复停表状态）。
        this.syncSettingsPoolSignal();
        // 见 `bodyReady`：面板先出来，正文下一帧再建。
        if (!this.bodyReady) { this.bodyReady = true; }
        // 首屏就是第三方分区（恢复上次分区 / 冷启直达）时，惰性闩在首帧就置真。
        this.notePluginSectionSelected(this.section);
        // R25-2：预检面推迟到首帧之后武装，错开首帧 / 正文 / 自举面同帧整页冷启。
        this.scheduleDomainRegistryArm();
        // R26-1：首帧之后空闲预热第三方原版设置面（仅当真实目录存在插件分区；延迟 900ms）。
        this.schedulePluginSurfacePrewarm();
        // R28-1：复用暖实例重开时按共享命令驱动目标分区（不重建 IndexContent / 不冷启 C）。
        this.applySettingsPoolCommand();
        // R31-2：同步当前共享设置面宿主种类（常驻 C / 插件接口 WebUI 支互斥）与实例代次。
        this.syncSharedProbeHostInstance();
        // R27-1：已挂载 C 的共享面在场重登记（复用重开不再等 A 缺席兜底）。
        this.syncSharedSettingsProbePresence();
        // 再次 onAppear（隐藏后复显且组件未销毁）补一次一次性再探测；首次挂载已有首轮预检。
        if (this.domainPaneAppeared) { this.requestDomainRefresh(); }
        else { this.domainPaneAppeared = true; }
      })
      .onDisAppear((): void => {
        this.cancelDomainRefresh();
        this.cancelDomainRegistryArm();
        // R26-1：关闭 / 离开设置即取消尚未到点的空闲预热（预热面随面板整棵树一起释放）。
        this.cancelPluginSurfacePrewarm();
        // R27-1：关闭设置即撤销共享设置面在场标记并复位域预检兜底状态（重开重新走首开序列）。
        this.disposeSharedSettingsProbe();
      })
      .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, _ratio: number): void => {
        this.onDomainPanelVisibility(isVisible);
      })
  }

  aboutToAppear(): void {
    this.domainPluginsSignature = this.domainPluginsSignatureOf();
    this.domainSectionListSignature = this.domainSectionListSignatureOf();
  }

  aboutToDisappear(): void {
    this.cancelDomainRefresh();
  }

  @Builder
  private options() {
    Column() {
      // 写入结果回显：成功 / 冲突 / 被拒 / 本机偏好都走这里。
      // 不做乐观更新，所以这里是用户唯一能看到「Host 到底接受了没有」的地方。
      //
      // 【只在"这条回执属于当前分区"时显示】否则切分区会把上一段的回执带过来，
      // 看起来像当前分区刚写出来的结果（域判不出来时空串 ⇒ 照常显示，见 writeDomain）。
      if (this.writeNote.length > 0 && (this.writeDomain.length === 0 || this.writeDomain === this.section)) {
        Text(this.writeNote)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
          .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
          .backgroundColor($r('app.color.desktop_settings_panel'))
      }

      Scroll(this.settingsBodyScroller) {
        Column({ space: Sp.L }) {
          if (this.section === 'settings.about') {
            // 版本信息（2026-12-07 从侧栏底部账号菜单迁入）：复用 AboutPanel 的内容主体，
            // `embedded` 形态不画遮罩/标题栏/关闭按钮，颜色跟设置面板的深浅色走。
            AboutPanel({ embedded: true, initialTab: 'version', coreVersion: this.localCoreVersion() })
          } else if (this.section === 'settings.licenses') {
            // 开源组件声明：同一组件、同一份 OSS-NOTICES.json，只切换页签。
            AboutPanel({ embedded: true, initialTab: 'oss', coreVersion: this.localCoreVersion() })
          } else if (this.section === 'settings.compatibility') {
            this.compatibilitySection()
          } else if (this.section === 'settings.skills') {
            // 技能段归 SettingsSkills（P4-5 拆出的域组件）：它只吃清单 + 读取结论两个 prop，
            // 没有任何写入动作与组件内状态——「读不到就说读不到」的判定留在数据层（E135）。
            SettingsSkills({
              skills: this.skills,
              note: this.skillNote
            })
          } else if (this.section === 'settings.presets') {
            // 预设段归 SettingsPresets（P4-5 拆出的域组件）：两半（名单卡片 + agent-* 编辑器）、
            // 三个组件内临时态（两步确认 / 只读查看）与「查看」的中枢直读都随之搬走。
            SettingsPresets({
              desktopViewer: this.desktopShortcuts, compositionHost: this.desktopAccountHost,
              startCreator: this.onStartPresetCreator,
              capturePresetDefaultSync: this.capturePresetDefaultSync,
              presetCorrection: this.codingTools.presetCorrection, presetProblem: this.codingTools.presetProblem,
              correctingDefault: this.codingTools.presetSaving,
              presets: this.desktopShortcuts ? this.presets.filter((row: AgentPresetRow): boolean =>
                desktopPresetVisible(row.id, row.name || undefined, this.codingTools.enabled)) : this.presets,
              note: this.presetNoteText(),
              allGroups: this.allGroups,
              onCopy: (from: string, name: string) => {
                this.onPresetCopy(from, name);
              },
              onDelete: (id: string) => {
                this.onPresetDelete(id);
              },
              onToggleSetting: (key: string, value: boolean) => {
                this.onToggleSetting(key, value);
              },
              onPickChoice: (key: string, current: string) => {
                this.onPickChoice(key, current);
              },
              onEditText: (item: SettingItem) => {
                this.onEditText(item);
              },
              onEditStruct: (item: SettingItem) => {
                this.onEditStruct(item);
              },
              onResetSetting: (key: string) => {
                this.onResetSetting(key);
              }
            })
} else if (this.section === 'settings.core') {
            // 核心段归 SettingsCore（P4-6 拆出的域组件）：它包住 `CorePane` 并承载两块提示。
            // 不用 `@BuilderParam` 注入（E118：真机上点开这一分区会 JS 崩溃）——属性直传。
            SettingsCore({
              view: this.coreView,
              notice: this.coreNotice,
              pluginNotice: this.pluginNotice,
              onAction: (id: string) => {
                this.onCoreAction(id);
              },
              onSelectVersion: (version: string) => {
                this.onCoreSelectVersion(version);
              },
              onTogglePlugin: (id: string, disabled: boolean) => {
                this.onTogglePluginRow(id, disabled);
              },
              onResetPluginRows: () => {
                this.onResetPluginRowsAction();
              }
            })
          } else if (this.section === 'settings.general') {
            // 通用段归 SettingsGeneral（P4-4 拆出的域组件）
            SettingsGeneral({
              groups: this.groups,
              desktopShortcuts: this.desktopShortcuts,
              localeSourceUrl: this.localeSourceUrl,
              localeRouteUrl: this.pluginCompatible && this.desktopShortcuts ? this.localeRouteUrl : '',
              desktopPluginSurfaceUrl: this.pluginCompatible ? this.desktopPluginSurfaceUrl : '',
              desktopPluginSurfaceCompact: this.settingsCompact,
              pluginPoolParked: this.poolParkedNow() || this.overlayDormant,
              sourceOwner: this.settingsSourceOwner(),
              localCoreVersion: this.localCoreVersion(),
              settingsHost: this.desktopGeneralHost,
              codingTools: this.codingTools,
              onCodingToolsChange: this.onCodingToolsChange,
              onOpenShortcuts: this.onOpenShortcuts,
              permissionCurrent: this.permissionCurrent,
              permissionOptions: this.permissionOptions,
              permissionDefaultOptions: this.permissionDefaultOptions,
              permissionDefaultPreset: this.permissionDefaultPreset,
              permissionDefaultPresent: this.permissionDefaultPresent,
              permissionDefaultWritable: this.permissionDefaultWritable,
              permissionCatalogLoaded: this.permissionCatalogLoaded,
              permissionSaving: this.permissionSaving,
              permissionError: this.permissionError,
              onSetDefaultPermission: (preset: string) => {
                this.onSetDefaultPermission(preset);
              },
              onRefreshPermissionCatalog: () => {
                this.onRefreshPermissionCatalog();
              },
              onOpenDiagnostics: () => {
                this.onOpenDiagnostics();
              },
              onToggleSetting: (key: string, value: boolean) => {
                this.onToggleSetting(key, value);
              },
              onPickChoice: (key: string, current: string, selection?: string) => {
                this.onPickChoice(key, current, selection);
              },
              onEditText: (item: SettingItem) => {
                this.onEditText(item);
              },
              onEditStruct: (item: SettingItem) => {
                this.onEditStruct(item);
              },
              onResetSetting: (key: string) => {
                this.onResetSetting(key);
              }
            })
          } else if (this.desktopShortcuts && this.section === DESKTOP_REMOTE_CONNECTION) {
            DesktopRemoteConnection({ host: this.desktopAccountHost, feedback: this.desktopRemoteFeedback,
              launchUrl: this.desktopPluginSurfaceUrl, domainRegistrations: this.domainRegistrations })
          } else if (this.section === 'settings.models') {
            // 模型域归 SettingsModels（P4-3b 拆出的域组件）
            SettingsModels({
              allGroups: this.allGroups,
              models: this.models,
              selection: this.selection,
              credentials: this.credentials,
              piAiProviders: this.piAiProviders,
              nativeProviderAdd: this.desktopShortcuts,
              settingsHost: this.desktopAccountHost,
              launchUrl: this.desktopPluginSurfaceUrl,
              domainRegistrations: this.domainRegistrations,
              modelProviderAccess: this.desktopModelProviders,
              modelViewport: this.modelViewport,
              modelScroller: this.settingsBodyScroller,
              onEditProvider: (route: string) => {
                this.onEditProvider(route);
              },
              onAddProvider: () => {
                this.onAddProvider();
              },
              onSelectModel: (provider: string, model: string, effort: string) => {
                this.onSelectModel(provider, model, effort);
              },
              onAuthorizeCredential: (ref: string) => {
                this.onAuthorizeCredential(ref);
              },
              onToggleSetting: (key: string, value: boolean) => {
                this.onToggleSetting(key, value);
              },
              onPickChoice: (key: string, current: string) => {
                this.onPickChoice(key, current);
              },
              onEditText: (item: SettingItem) => {
                this.onEditText(item);
              },
              onEditStruct: (item: SettingItem) => {
                this.onEditStruct(item);
              },
              onResetSetting: (key: string) => {
                this.onResetSetting(key);
              }
            })
          } else if (this.section === 'account' && this.desktopShortcuts && this.desktopAccountIdentity !== undefined) {
            DesktopAccountSettings({ details: this.desktopAccountDetails, identity: this.desktopAccountIdentity,
              launchUrl: this.desktopPluginSurfaceUrl, domainRegistrations: this.domainRegistrations })
          } else if (this.section === 'dshm-cloud-sync' && this.desktopShortcuts) {
            DesktopCloudSyncSettings()
          } else if (this.section === 'settings.plugins') {
            this.pluginsTab()
          } else if (this.section === 'settings.plugin-inventory') {
            // 只读清单独立成分区（官方 `settings-plugin-inventory`）：它是"这家宿主装了什么"，
            // 与"哪些插件可以配置"是两件事（此前是插件段里的一个子页签）
            // 只读清单归 SettingsInventory（官方 settings-plugin-inventory）
            SettingsInventory({ plugins: this.plugins })
          } else {
            // 设备段归 SettingsDevice（P4-4 拆出的域组件）
            SettingsDevice({
              about: this.about,
              hosts: this.hosts,
              onPairHost: () => {
                this.onPairHost();
              },
              onRevokeHost: (id: string) => {
                this.onRevokeHost(id);
              }
            })
          }
        }
        .width('100%')
        .padding(this.desktopShortcuts ? {
          left: this.settingsCompact ? 16 : 24, right: this.settingsCompact ? 16 : 24, bottom: 24
        } : Sp.M)
      }
      .fadingEdge(!this.desktopShortcuts)
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)
      .scrollBar(BarState.Auto)
      .scrollBarWidth(this.desktopShortcuts ? 5 : undefined)
      .scrollBarColor(this.desktopShortcuts ? $r('app.color.desktop_settings_scroll_thumb') : undefined)
      .onAreaChange((_old: Area, area: Area): void => { this.modelViewport = area; })
    }
    .width('100%')
    .layoutWeight(1)
  }

  /**
   * 核心分区（E110/E118：原「核心」一级页签并入这里）。
   *
   * 【为什么不用 `@BuilderParam` 注入】原先由宿主注入一个 `@Builder`（`coreSlot`），
   * 真机上点开「核心」分区**直接 JS 崩溃**（`AppKilledReporter: reason: JsError`，
   * 23:57:10 的 `JS_ERROR…` faultlog），而只改这一处即可回避。
   * 改为把 `CorePane` 需要的 6 个属性直接传进来：数据流一眼能看完，
   * 也不再依赖"父 Builder 在子组件里被调用"这条容易踩坑的机制。
   */
  @Prop coreView: CoreViewState = emptyCoreView();
  /** 核心页顶部的一次性提示（宿主维护） */
  @Prop coreNotice: string = '';
  /** 插件行操作的结果提示（核心页里的插件分区会显示） */
  @Prop pluginNotice: string = '';
  onCoreAction: (id: string) => void = () => {
  };
  onCoreSelectVersion: (version: string) => void = () => {
  };
  onTogglePluginRow: (id: string, disabled: boolean) => void = () => {
  };
  onResetPluginRowsAction: () => void = () => {
  };

  /**
   * Host / 账号来源令牌：当前 Host 启动链接、账号态与 revision、Host 列表。
   * 任一变化都让旧的选择弹窗回调失效（链接打开方式只做 fail-closed 复核）。
   */
  private settingsSourceOwner(): string {
    const identity = this.desktopAccountIdentity;
    const ready: string = identity !== undefined && identity.ready ? '1' : '0';
    const signedIn: string = identity !== undefined && identity.signedIn ? '1' : '0';
    const revision: number = identity !== undefined ? identity.revision : 0;
    const usageUrl: string = identity !== undefined ? identity.usageUrl : '';
    const topUpUrl: string = identity !== undefined ? identity.topUpUrl : '';
    const hosts: string = this.hosts.map((host: HostRecord): string => host.authority).join(',');
    return `${this.localeSourceUrl}|${ready}|${signedIn}|${revision}|${usageUrl}|${topUpUrl}|${hosts}`;
  }

  private localCoreVersion(): string {
    if (!this.desktopShortcuts || this.desktopAccountHost?.isLoopbackHost() !== true) { return ''; }
    const selected = this.coreView.resolvedVersion ?? this.coreView.currentVersion;
    return this.coreView.versions.some((row: CoreVersionRow): boolean => row.version === selected) ? selected : '';
  }

  private sectionLabel(id: string): ResourceStr {
    const plugin: string = this.pluginSectionLabel(id);
    if (plugin.length > 0) { return plugin; }
    if (id === 'settings.general') { return $r('app.string.desktop_settings_general_title'); }
    if (id === 'settings.presets') { return $r('app.string.desktop_preset_section_title'); }
    if (id === 'settings.skills') { return $r('app.string.desktop_settings_skills_title'); }
    if (id === 'account') { return $r('app.string.desktop_account_settings_title'); }
    if (id === DESKTOP_REMOTE_CONNECTION) { return $r('app.string.desktop_remote_connection_title'); }
    if (id === DESKTOP_NATIVE_PLUGIN_SECTION) { return $r('app.string.desktop_native_plugin_surface_section'); }
    return id === 'dshm-cloud-sync' ? $r('app.string.desktop_cloud_sync_section') : settingsSectionLabelRes(id);
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  /**
   * 第三方原版设置分区：`plugin-section:<原版 id>`。
   *
   * 用前缀而不是把 id 直接塞进 `settingsSection`：导航状态是宿主的导航真值，
   * 前缀让"这是插件贡献的分区"与官方 id 一眼可分，也避免和固定映射表撞名。
   */
  private pluginSectionIdOf(sectionId: string): string {
    return desktopPluginSectionId(sectionId);
  }

  /** 目录行的显示名；不是插件分区或目录里没有时返回空串（调用方回落到官方文案）。 */
  private pluginSectionLabel(sectionId: string): string {
    const id: string = this.pluginSectionIdOf(sectionId);
    if (id.length === 0) { return ''; }
    this.pluginSectionRows();
    return this.parsedPluginLabels.get(id) || id;
  }

  /**
   * 解析宿主镜像的目录。
   *
   * 存成 `id=label[=before]` 逐字段 encodeURIComponent、以 `&` 相连的单行串：
   * ArkTS 严格子集里 `JSON.parse` 出来是 `Object`，逐字段取要绕一层；而换行 / 控制字符
   * 会让 Preferences 落盘写坏（真机出现过 `.broken`），所以只写 ASCII、读时再解码。
   */
  private pluginSectionRows(): PluginSectionRow[] {
    if (this.parsedPluginSource === this.pluginSectionsJson) { return this.parsedPluginRows; }
    const rows: PluginSectionRow[] = [];
    this.parsedPluginSource = this.pluginSectionsJson;
    this.parsedPluginRows = rows;
    this.parsedPluginLabels.clear();
    if (this.pluginSectionsJson.length === 0) { return rows; }
    // 值带版本前缀；旧格式（没有前缀）按空目录处理，等自举或插件面重新上报。
    if (this.pluginSectionsJson.indexOf(PLUGIN_SECTIONS_VERSION_PREFIX) !== 0) { return rows; }
    const body: string = this.pluginSectionsJson.substring(PLUGIN_SECTIONS_VERSION_PREFIX.length);
    const pairs: string[] = body.split('&');
    for (let index = 0; index < pairs.length; index++) {
      const pair: string = pairs[index];
      const cut: number = pair.indexOf('=');
      if (cut <= 0) { continue; }
      const id: string = this.decodePluginSectionPart(pair.substring(0, cut));
      if (id.length === 0 || this.parsedPluginLabels.has(id)) { continue; }
      const anchor = pair.indexOf('=', cut + 1);
      const label = this.decodePluginSectionPart(pair.substring(cut + 1, anchor < 0 ? pair.length : anchor));
      const before = anchor < 0 ? undefined : this.decodePluginSectionPart(pair.substring(anchor + 1));
      this.parsedPluginLabels.set(id, label);
      rows.push({ id: id, label: label, before: before });
    }
    return rows;
  }

  private decodePluginSectionPart(value: string): string {
    try {
      return decodeURIComponent(value);
    } catch (_) {
      return '';
    }
  }

  /**
   * 目录变了：正在看的第三方分区被停用（已不在目录里）就退回「插件接口」。
   *
   * 原版面自己会回落到第一条分区，但原生导航的选中项还停在已经不存在的 id 上；
   * 目录为空（还没读到）时不动，避免首次打开设置时误跳。
   */
  private onPluginSurfaceUrlChanged(): void {
    // 换了宿主 / 设置入口时旧注册表、闸门与图标就绪态不能沿用：先清空，等新预检页回报。
    this.domainGate.reset();
    const empty: DesktopSettingsDomainRegistration[] = [];
    this.domainRegistrations = empty;
    this.domainIconReadyIds = [];
    this.visibleChromeSlots = [];
    // R32-2：换宿主 / 拓扑代次时旧导航行的悬停状态一并作废（行 key 的 host 作用域同时变化，
    // ListItem 整行重建；重建后的当前分区行由既有 defaultFocus(this.section === id) 承接）。
    this.hoveredNavId = '';
    this.hoveredChipId = '';
    // R27-1：换宿主时共享设置面回传的注册表可用性一并失效（避免旧宿主结论粘到新宿主）。
    this.sharedDomainRegistryLive = false;
    this.sharedDomainRegistryMissing = false;
    this.cancelSharedDomainFallback();
    // 面板出现过之后才换到新宿主链接：首帧已出，预检面按延后窗口补排队（未出现过由 onAppear 负责）。
    if (this.domainPaneAppeared) { this.scheduleDomainRegistryArm(); }
    // R26-1：换宿主 / 清空链接时取消旧预热；新链接可用且面板已出现时重新排队空闲预热。
    this.cancelPluginSurfacePrewarm();
    if (this.desktopPluginSurfaceUrl.length === 0) {
      this.suspendUnusedPrewarmSurface();
    } else if (this.domainPaneAppeared) {
      this.schedulePluginSurfacePrewarm();
    }
    this.syncSharedSettingsProbePresence();
  }

  private onCatalogChanged(): void {
    if (this.pluginSectionsJson === this.domainCatalogSignature) { return; }
    this.domainCatalogSignature = this.pluginSectionsJson;
    this.domainGate.markChanged();
    // R26-1：真实目录清空时取消 / 撤销尚未使用的预热面；目录到达后按空闲窗口排队预热。
    if (this.pluginSectionRows().length === 0) {
      this.cancelPluginSurfacePrewarm();
      this.suspendUnusedPrewarmSurface();
    } else {
      this.schedulePluginSurfacePrewarm();
    }
    // 第三方分区目录变化往往伴随插件启停 / 升级：先请求一次合并后的再探测。
    this.requestDomainRefresh();
    this.pruneHoveredNav();
    const id: string = this.pluginSectionIdOf(this.section);
    if (id.length === 0) { return; }
    const rows: PluginSectionRow[] = this.pluginSectionRows();
    if (rows.length === 0) { return; }
    for (let index = 0; index < rows.length; index++) {
      if (rows[index].id === id) { return; }
    }
    this.onSelectSection('settings.native-plugin-interfaces');
  }

  /**
   * 预设名单的回执文案。
   *
   * 中枢（`SessionHub`）没有 UI 上下文、解析不了资源，所以「宿主没有可用预设」这条提示
   * 由中枢以**键**（`app.string.preset_note_empty`）带出，在这里换成当前语言的文本——
   * 其余回执（失败原因等）仍是中枢直接给出的原文。
   */
  private presetNoteText(): string {
    if (this.presetNote === 'app.string.preset_note_empty') {
      return this.resText($r('app.string.preset_note_empty'));
    }
    return this.presetNote;
  }

  private sectionGlyph(id: string): Resource {
    if (id === 'account') { return $r('app.media.dsh_settings_nav_account'); }
    if (id === DESKTOP_REMOTE_CONNECTION) { return $r('app.media.dsh_remote_connection_outline'); }
    if (id === DESKTOP_NATIVE_PLUGIN_SECTION) { return $r('app.media.dsh_settings_plugins'); }
    if (id === 'settings.models') { return $r('app.media.dsh_settings_data'); }
    if (id === 'settings.presets') { return $r('app.media.dsh_settings_presets'); }
    if (id === 'settings.plugins') { return $r('app.media.dsh_settings_plugins'); }
    if (id === 'settings.about') { return $r('app.media.dsh_settings_info'); }
    if (id === 'settings.licenses') { return $r('app.media.dsh_settings_licenses'); }
    if (id === 'settings.compatibility') { return $r('app.media.dsh_browser_globe_outline'); }
    return $r('app.media.dsh_settings_general');
  }

  /**
   * 「兼容模式」分区：两个动作都在设置里完成（此前是侧栏底部账号菜单里的两条）。
   * 深浅色由设置面板的 `WithTheme` 承担，这里只用系统 token，不写死颜色。
   */
  @Builder
  private compatibilitySection() {
    Column({ space: Sp.M }) {
      Text($r('app.string.settings_compatibility_intro'))
        .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
        .width('100%').textAlign(TextAlign.Start)
      Button($r('app.string.settings_compatibility_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED })
        .key('desktopSettingsOpenWebCompatibility').height(36).fontSize(Fs.SECONDARY).fontWeight(500)
        .constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .enabled(this.onOpenWebCompatibility !== undefined)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.onOpenWebCompatibility?.(false); })
      Divider().color($r('app.color.desktop_hairline_l2'))
      Text($r('app.string.settings_compatibility_default_intro'))
        .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_secondary'))
        .width('100%').textAlign(TextAlign.Start)
      Button($r('app.string.settings_compatibility_default'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopSettingsMakeWebDefault').height(36).fontSize(Fs.SECONDARY)
        .constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        .fontColor($r('sys.color.font_primary'))
        .enabled(this.onOpenWebCompatibility !== undefined)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.onOpenWebCompatibility?.(true); })
      Text($r('app.string.settings_compatibility_hint'))
        .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        .width('100%').textAlign(TextAlign.Start)
    }
    .width('100%').constraintSize({ maxWidth: 560 }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private desktopNavigation() {
    if (this.settingsCompact) {
      // 紧凑形态是一条横向胶囊导航（无标题、固定 66 高），与桌面左栏不是同一个几何。
      this.desktopNavStrip()
    } else {
      Column() {
        this.desktopNavRail()
        if (this.desktopPluginSurfaceUrl.length > 0) {
          if (desktopDomainSlotHas(this.domainRegistrations, 'settings.launcher')) {
            DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
              active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.launcher'),
              domainSlot: 'settings.launcher' })
          }
          if (desktopDomainSlotHas(this.domainRegistrations, 'settings.launcher.notifications')) {
            DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
              active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations,
                'settings.launcher.notifications'),
              domainSlot: 'settings.launcher.notifications' })
          }
        }
      }
      .width(212)
      .height('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }

  /**
   * 桌面左栏的导航轨道。
   *
   * 与 `desktopNavStrip()` 分开写而不是靠三元复用：两者的高度来源不同——
   * 这里靠 `layoutWeight(1)` 吃掉标题以下的剩余高度（父 Column 是 100% 高），
   * 横条则是固定 66。ArkTS 的声明式写法不能在一条链上按条件挂 `height` / `layoutWeight`。
   */
  @Builder
  private desktopNavRail() {
    List({ space: 4, scroller: this.desktopNavScroller,
      initialIndex: Math.max(0, this.desktopNavSelectedIndex()) }) {
      ForEach(this.desktopNavRows(), (id: string, index: number): void => {
        ListItem() { this.desktopNavCell(id, index) }
      }, (id: string): string => this.desktopNavRowKey(id))
    }.key('desktopSettingsNavRail')
      .listDirection(Axis.Vertical)
      // WebUI 的设置导航列在网格里是 212px（SettingsRoot.module.css .panel 的 grid-template-columns），
      // 轨道自身左右 12px 内边距，正好容下 40 高、12/16 内边距的导航格。
      // 标题行删掉后，列表自己补 WebUI `.nav` 的顶部 padding（`SettingsRoot.module.css:146`：10px 12px 0）。
      .width('100%')
      .layoutWeight(1)
      .padding({ left: 12, right: 12, top: 10 })
      .edgeEffect(EdgeEffect.None).scrollBar(BarState.Auto)
      .scrollBarWidth(5)
      .scrollBarColor($r('app.color.desktop_settings_scroll_thumb'))
      .onAreaChange((_old: Area, area: Area): void => { this.alignNavRail(false, Number(area.height)); })
  }

  private alignNavRail(compact: boolean, extent: number): void {
    if (compact !== this.settingsCompact || !Number.isFinite(extent) || extent <= 0) { return; }
    const selected: number = this.desktopNavSelectedIndex();
    if (selected < 0) { return; }
    const alignment: string = `${compact}:${Math.round(extent)}:${selected}:${this.section}`;
    if (this.navAlignedFor === alignment) { return; }
    this.navAlignedFor = alignment;
    this.desktopNavScroller.scrollToIndex(selected, false, ScrollAlign.AUTO);
  }

  @Builder
  private desktopNavStrip() {
    List({ space: 4, scroller: this.desktopNavScroller,
      initialIndex: Math.max(0, this.desktopNavSelectedIndex()) }) {
      ForEach(this.desktopNavRows(), (id: string, index: number): void => {
        ListItem() { this.desktopNavCell(id, index) }
      }, (id: string): string => this.desktopNavRowKey(id))
    }.key('desktopSettingsNavStrip')
      .listDirection(Axis.Horizontal)
      .width('100%').height(66)
      .padding({ top: 12, bottom: 14 })
      .contentStartOffset(16).contentEndOffset(16)
      .edgeEffect(EdgeEffect.None).scrollBar(BarState.Off)
      .scrollBarWidth(5)
      .scrollBarColor($r('app.color.desktop_settings_scroll_thumb'))
      .onAreaChange((_old: Area, area: Area): void => { this.alignNavRail(true, Number(area.width)); })
  }

  @Builder
  private desktopNavCell(id: string, index: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        /*
         * 原版 `settings.section.icon` 按导航行 `options.id` 分发（`only: row.id`）：
         * 这里原位挂 16×16 非交互图标槽。只有真实注册的行才创建 ArkWeb（未注册不建 Web），
         * 且只有槽 READY 且非空时才隐藏原生图标；加载 / 失效 / 空态继续显示原生图标。
         * 槽的 section / key 由行签名固定，切换页签不会重建，保证复用。
         */
        if (this.domainIconRegistered(id)) {
          Stack() {
            Image(this.sectionGlyph(id)).width(16).height(16).supportSvg2(true).draggable(false)
              .colorFilter($r('app.color.desktop_surface_label_primary'))
              .accessibilityLevel('no')
              .visibility(this.domainIconReady(id) ? Visibility.None : Visibility.Visible)
            DesktopSettingsDomainSlot({ launchUrl: this.desktopPluginSurfaceUrl, registered: true,
              active: this.domainPanelVisible, navigationWait: this.pluginNavigationWaiting && this.pluginOriginalSurfaceActive(),
              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations,
                'settings.section.icon', desktopDomainSectionId(id)),
              domainSlot: 'settings.section.icon', domainSection: desktopDomainSectionId(id),
              activeSection: desktopDomainSectionId(this.section),
              slotWidth: 16, slotHeight: 16, interactive: false,
              onSlotVisible: (visible: boolean): void => { this.onDomainIconVisible(id, visible); } })
          }.width(16).height(16).hitTestBehavior(HitTestMode.None)
            // R24-3：图标槽是导航 Button 内的装饰位（interactive:false），外层容器也不得成为
            // 独立焦点停靠或读屏节点；导航行的可读名称仍由同 Button 内的 Text 提供。
            .focusable(false).accessibilityLevel('no-hide-descendants')
        } else {
          Image(this.sectionGlyph(id)).width(16).height(16).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_surface_label_primary'))
            .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
        }
        // 与同排 SVG 图标共用原版 .navCell 主文字色。
        Text(this.sectionLabel(id)).fontSize(14).lineHeight(22)
          .fontColor($r('app.color.desktop_surface_label_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
      }.width(this.settingsCompact ? LayoutPolicy.wrapContent : '100%')
        // 紧凑格纯布局：内层最小宽 80 抵扣左右内距 28，外层 minWidth 108 时内容仍居中；不测量文本。
        .constraintSize({ minWidth: this.settingsCompact ? 80 : 0 })
        .justifyContent(this.settingsCompact ? FlexAlign.Center : FlexAlign.Start)
    }.width(this.settingsCompact ? LayoutPolicy.wrapContent : '100%').height(40)
      .constraintSize({ minWidth: this.settingsCompact ? 108 : 0 })
      .padding({ left: this.settingsCompact ? 14 : 12, right: this.settingsCompact ? 14 : 16 }).borderRadius(12)
      // WebUI `SettingsRoot.module.css:193` `.navCell:hover{background-color:var(--dsw-alias-interactive-bg-hover)}`。
      // 底色走精确 wash（`desktop_surface_hover` = 亮 rgba(38,49,72,0.06) / 暗 rgba(255,255,255,0.08)），
      // 并关掉 ArkUI 自带的 20% 系统灰高亮与按压态缩放——两档取值都对不上 WebUI。
      .stateEffect(false).hoverEffect(HoverEffect.None)
      // WebUI `focus.css:2-13`：2px state-business-primary 焦点环；.navCell 未改写 outline-offset → 0（外沿）。
      .focusBox(outlineFocusBox())
      .focusOnTouch(false)
      .onHover((hovered: boolean): void => {
        if (hovered) { this.hoveredNavId = id; }
        else if (this.hoveredNavId === id) { this.hoveredNavId = ''; }
      })
      .key('desktopSettingsSection-' + id).accessibilitySelected(this.section === id).defaultFocus(this.section === id)
      .backgroundColor(this.section === id ? $r('app.color.desktop_settings_nav_selected') :
        (this.hoveredNavId === id ? $r('app.color.desktop_surface_hover') : Color.Transparent))
      .onFocus((): void => { this.desktopNavScroller.scrollToIndex(this.desktopNavRowIndex(id, index), false, ScrollAlign.AUTO); })
      .onClick((): void => {
        // R25-2：点击即置惰性闩（早于宿主回写 section），首次进入常驻原版面不闪空帧。
        // 插件菜单关闭时系统恢复上一个焦点，保留点击行以免导航滚回通用。
        if (this.pluginSectionIdOf(id).length > 0) {
          try { this.getUIContext().getFocusController().requestFocus('desktopSettingsSection-' + id); } catch (_) {}
        }
        this.notePluginSectionSelected(id);
        this.onSelectSection(id);
      })
  }

  @Builder
  tabBar() {
    Scroll() {
      Row({ space: Sp.S }) {
        /*
         * 分区清单来自注册表（`settingsSections`，官方四段在前、本仓特有四项在后）。
         * 文案走 `settingsSectionLabelRes`（跟随系统语言），与侧栏入口同一套做法。
         */
        ForEach(this.sections, (d: PanelDescriptor) => {
          this.tabChip(d.id, this.sectionLabel(d.id))
        }, (d: PanelDescriptor) => d.id)
      }
      .padding({ left: Sp.M, right: Sp.M })
    }
    .fadingEdge(true)
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Off)
    .width('100%')
    .height(Sz.TOUCH_MIN)
  }

  @Builder
  tabChip(key: string, label: ResourceStr) {
    // 紧凑页签：改用原生 Button 提供按钮角色与 Enter/Space 键盘激活，视觉度量沿用原 Text 壳。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Text(label)
        .fontSize(Fs.SECONDARY)
        .fontColor(this.section === key ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
    }
      .key('desktopSettingsTab-' + key)
      .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
      .borderRadius(Radius.L)
      // 选中态走 WebUI `.navCell.active`（sidebar-nav-item-active 中性底 + label-primary 字，见 D10-05），
      // 未选中透明底、hover 走 `interactive-bg-hover` 的半透明档。
      .backgroundColor(this.section === key ? $r('app.color.desktop_settings_nav_selected') :
        (this.hoveredChipId === key ? $r('app.color.desktop_surface_hover') : Color.Transparent))
      .hoverEffect(HoverEffect.None)
      .focusBox(desktopFocusBox())
      .focusOnTouch(false)
      .accessibilityRole(AccessibilityRoleType.BUTTON)
      .accessibilitySelected(this.section === key)
      .onHover((hovered: boolean): void => {
        if (hovered) { this.hoveredChipId = key; }
        else if (this.hoveredChipId === key) { this.hoveredChipId = ''; }
      })
      .onClick(() => {
        this.onSelectSection(key);
      })
  }

  /*
   * 【曾经的 `settingRow` 薄包装已删除】P4-3 抽 `SettingRow` 组件时，宿主留了它把 5 个回调转过去
   * （当时通用段与预设段有多个调用点）。P4-5 把那两段搬进 `SettingsSkills`/`SettingsPresets` 之后，
   * **它一个调用点都没有了**——而它的文档还写着"多个调用点"，读者会以为这里还在用。
   * 由 E350 的死代码门禁查出并删除；`SettingRow` 的导入也随之摘掉。
   */
  // ───────────── 通用 ─────────────


  /** 行的显示名：有官方中文措辞就用它，否则保持 Host 原文（E120） */

  /** 行的说明：官方有 description 就用官方的（如「仅影响会话内容的字号」），否则用 Host 给的 */

  /** 选项值的显示：官方译名优先（浅色/深色/跟随系统、标准/紧凑），否则回落既有标签 */



  // ───────────── 模型 ─────────────

  /**
   * **全部**设置分区（含被「通用」策展隐藏的 `llm-*` 等）。
   *
   * 官方 Models 页的编辑卡片直接读写提供方的设置分区（`baseURL`、模型目录…），
   * 所以模型页必须能看到这些分区；「通用」页继续用策展后的 `groups`（见 E114）。
   * 预设段（`SettingsPresets`）吃的是同一份"全部"——`agent-*` 分区同样不在策展结果里。
   */
  @Prop allGroups: SettingGroup[] = [];
  /** 技能清单（E135）与读取结论：结论非空必须显示，不假装"没有技能" */
  @Prop skills: SkillRow[] = [];
  @Prop skillNote: string = '';
  /**
   * Agent 预设名单（E159/E160：`agentPresets/list` 实测形状）。
   *
   * 语义：预设 = **一个会话的 Agent 所运行的插件组装**（工具/提示词/能力）。
   * `name` / `description` 由**预设自带**（真机上就是中文），我们不自编文案；
   * `trust === 'system'` 是**随附只读**预设（官方不给复制/删除）。
   */
  @Prop presets: AgentPresetRow[] = [];
  @Prop presetNote: string = '';
  /**
   * 预设动作（E170）。**复制**是官方唯一的创建入口；**删除**只对自定义预设开放，
   * 且"随附预设不可写"由**宿主**强制（我们只是把它的原话转达给用户）。
   *
   * 三个临时态（两步确认 / 只读查看的 id 与内容）**不在本组件**：它们随预设段
   * 一起归 `SettingsPresets`（P4-5）——一次交互内的临时态不该跨段落存活。
   */
  onPresetCopy: (from: string, name: string) => void = () => {
  };
  onPresetDelete: (id: string) => void = () => {
  };

  /** 提供方 → 适配器默认凭据引用（官方派生规则 `<ROUTE>_API_KEY`，见 E106） */

  /**
   * 未被任何提供方卡片覆盖的凭据引用（E157：模型页去重的关键）。
   *
   * 提供方卡片用 `<ROUTE>_API_KEY` 这一个引用；宿主还会报告别的引用
   * （例如设置命名空间里声明的槽位）。把前者已覆盖的过滤掉，
   * 用户就不会看到"同一把密钥填两次"，同时**没有任何引用被隐藏**。
   */

  /**
   * 密钥状态点的颜色语义（官方：**只有确认已配置才是绿**，**只有确认缺失才是红**，
   * 其余一律"未知"——不把未知渲染成任一种结论）。
   */

  /** 提供方的设置分区（先试 `llm-<提供方首段>`，再退到通用 pi-ai 分区；找不到就返回 undefined，不猜） */
  /**
   * 目录里**尚未配置**的提供方（E181）。
   *
   * 【为什么读中枢快照而不是再加一个 prop】目录是"静态事实"，由进入设置页时触发读取
   * （`Index.selectTab` → `refreshProviderCatalog()`），读取后中枢通知、本组件随之重建；
   * 为它单独再穿一层 prop 只增加耦合，不会带来额外正确性。
   * 【已配置怎么判定】`providerGroups()` 是"宿主设置里已出现的提供方" ⇒ 从目录里减掉它们。
   */
  /**
   * 候选提供方（E211）：在 `providerCandidates()` 之上套一层**搜索过滤**。
   *
   * 对齐官方 `candidateSearch`（其候选区带搜索框与工具栏）。纯前端过滤、不涉端点；
   * 大小写不敏感，空词返回全部。
   */




  // 模型段的判定与呈现（提供方卡片 / 凭据派生 / 模型目录分组 / 推理强度选择）已归
  // `SettingsModels`（P4-3b）；本组件只留"这一段由谁渲染"的分派。

  // ───────────── 凭据 ─────────────


  /** 凭据项的说明文字 */

  // ───────────── 插件 ─────────────

  /**
   * 单个插件的可安装性行。
   *
   * 目前**恒为 UNKNOWN**：上游 `pluginInventory.list` 不提供"是否含原生模块"这一信息。
   * 这是**记录事实**而不是偷懒——等能读到插件包清单（package.json / 是否存在 .node）后，
   * 再把真实取值传进来即可，界面与契约都不用改。
   */

  // ───────────── 插件接口（原生字段 / 原版 Web UI） ─────────────

  /**
   * 原生字段的来源分组。
   *
   * `groups` 是「通用」的策展结果，`allGroups` 是全量命名空间：插件命名空间通常不在
   * 策展结果里（如 `better-sidebar`），所以两者按标题合并去重后交给投影。
   * 投影自己只认**已启用插件**的精确 entryId / `include:` 别名，别的分组一概丢弃。
   */
  private pluginFieldSourceGroups(): SettingGroup[] {
    const out: SettingGroup[] = [];
    for (let i = 0; i < this.groups.length; i++) {
      out.push(this.groups[i]);
    }
    for (let i = 0; i < this.allGroups.length; i++) {
      const group: SettingGroup = this.allGroups[i];
      if (!out.some((row: SettingGroup): boolean => row.title === group.title)) {
        out.push(group);
      }
    }
    return out;
  }

  private pluginFieldGroups(): DesktopPluginFieldGroup[] {
    return desktopPluginFieldGroups(this.pluginFieldSourceGroups(), this.plugins);
  }

  private nativePluginFieldsAvailable(): boolean {
    return this.pluginFieldGroups().length > 0;
  }

  /** 实际挂载的分支：用户选了原生且当前字段非空时才走原生。 */
  private useNativePluginFields(): boolean {
    return this.pluginInterfaceNative && this.nativePluginFieldsAvailable();
  }

  /**
   * WebUI SegmentedControl.tsx:27-53,96-101,111-136：`role="tablist"` 内方向键在启用分段间漫游并回绕，
   * Home/End 跳到首/末启用项；选中变化后焦点跟到新页签（roving tabindex）。
   */
  private pluginViewTabKey(nativeTab: boolean, event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    const code = event.keyCode;
    const isWalk = code === KeyCode.KEYCODE_DPAD_LEFT || code === KeyCode.KEYCODE_DPAD_RIGHT ||
      code === KeyCode.KEYCODE_DPAD_UP || code === KeyCode.KEYCODE_DPAD_DOWN ||
      code === KeyCode.KEYCODE_MOVE_HOME || code === KeyCode.KEYCODE_MOVE_END;
    if (!isWalk) { return false; }
    event.stopPropagation();
    const nativeEnabled = this.nativePluginFieldsAvailable();
    // R32-5 #9：零第三方时 Web UI 段禁用（不可聚焦 / 不可选），方向键 / Home / End 只在启用分段间漫游。
    const webEnabled = this.pluginCompatible;
    let targetNative = nativeTab;
    if (code === KeyCode.KEYCODE_MOVE_HOME) {
      if (nativeEnabled) { targetNative = true; }
      else if (webEnabled) { targetNative = false; }
    } else if (code === KeyCode.KEYCODE_MOVE_END) {
      if (webEnabled) { targetNative = false; }
      else if (nativeEnabled) { targetNative = true; }
    } else if (nativeTab) {
      if (webEnabled) { targetNative = false; }
    } else if (nativeEnabled) {
      targetNative = true;
    }
    if (targetNative !== nativeTab) {
      this.pluginInterfaceNative = targetNative;
      this.getUIContext().getFocusController().requestFocus(targetNative ?
        'desktopPluginViewNative' : 'desktopPluginViewWeb');
    }
    return true;
  }

  // ───────────── 通用 · 插件设置扩展（原位内嵌） ─────────────

  /**
   * R35-1：插件接口 WebUI 支的紧凑分区 chips + 重新载入。
   * 仅在 ≥2 个第三方分区时显示 chips 切换；不画重复的「原始插件设置」标题，
   * 与上方原生分段头同一时刻只保留一层动作条。
   */
  @Builder
  private pluginInterfaceWebToolbar() {
    Row({ space: 8 }) {
      if (this.pluginInterfaceSectionSwitchable()) {
        Flex({ direction: FlexDirection.Row, wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start }) {
          ForEach(this.pluginSectionRows(), (row: PluginSectionRow): void => {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
              Text(row.label.length > 0 ? row.label : row.id)
                // F12（R50-2）：对齐 WebUI `SettingsRoot.module.css:171-190` `.navCell`——label 14/22/400。
                .fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)
                .fontColor($r('sys.color.font_primary'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            }
              .key('desktopPluginWebSection-' + row.id)
              // F12：`.navCell` 高 40、r12、padding 9 16 9 12（左 12 右 16）；未选中透明底，hover 薄纱。
              .height(40)
              .constraintSize({ minWidth: 64, maxWidth: 220 })
              .padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)
              .backgroundColor(this.pluginInterfaceSectionSelection() === row.id ?
                $r('app.color.desktop_settings_nav_selected') :
                (this.hoveredWebSectionId === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))
              .hoverEffect(HoverEffect.None)
              .onHover((hovered: boolean): void => {
                if (hovered) { this.hoveredWebSectionId = row.id; }
                else if (this.hoveredWebSectionId === row.id) { this.hoveredWebSectionId = ''; }
              })
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .accessibilitySelected(this.pluginInterfaceSectionSelection() === row.id)
              .accessibilityText(row.label.length > 0 ? row.label : row.id)
              .onClick((): void => { this.pluginInterfaceSectionId = row.id; })
          }, (row: PluginSectionRow): string => row.id)
        }.layoutWeight(1)
      } else {
        Blank()
      }
      Button($r('app.string.desktop_native_plugin_surface_reload'),
        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopPluginWebReload')
        .height(28).fontSize(Fs.CAPTION)
        .padding({ left: 10, right: 10 }).borderRadius(Radius.M)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_native_plugin_surface_reload'))
        .onClick((): void => { this.pluginReloadToken++; })
    }
    .width('100%').alignItems(VerticalAlign.Center)
    .padding({ left: this.settingsCompact ? 16 : 24, right: this.settingsCompact ? 16 : 24, top: 6, bottom: 6 })
  }

  /**
   * 第三方原版设置分区：设置面板生命周期内常驻的一块原版面（R25-2）。
   *
   * 正文不重画——stock `settings.section.view` 的 Factory 渲染仍由插件面承担，
   * 宿主只提供外壳（标题 / 导航 / 返回）。`presetSection` 是这次的选择，
   * 页面目录到达后再下发一次（见 `DesktopNativePluginSurface.applyPresetSection`）。
   *
   * 【为什么固定挂载 + 显隐，而不是放回条件分支】切分区时分支重排会销毁整棵子树，
   * 连带销毁 ArkWeb；再进来就是新 WebViewController + `loadUrl` 整份 DSH WebUI 冷启。
   * 这里由外层惰性闩 `pluginSurfaceMounted` 决定首次挂载（只进不退），分区变化只更新：
   *   · `presetSection` —— 插件 A↔B 由页面内 `api.select` 换分区，同一实例不换 key；
   *   · 显隐三闸门（隐藏态 = 不占位、不进 Tab、不进读屏、不命中）：
   *       - `Visibility.None`：不参与布局（`Visibility.Hidden` 仍占位，会挤原生分区）；
   *       - `hiddenProbeSurface: true`：内部 ArkWeb 同步落 `focusable(false)` / `tabIndex(-1)` /
   *         `accessibilityLevel('no-hide-descendants')` / `hitTestBehavior(None)`（R24 同一机制：
   *         只摘交互与读屏，不停加载、不碰文档状态）；
   *       - 外层 Stack 同步落 `hitTestBehavior(None)` 与 `no-hide-descendants` 兜底。
   * 【不用 `.enabled(false)` 隐藏】ArkWeb 被禁用会冻结文档加载与脚本（R24 F1 真机先例）。
   * 关闭设置面板时随 SettingsPane 整棵树一起释放（沿用既有生命周期，不另做保活）。
   */
  /** R51-4：设置 C 优先使用的同源轻量入口（R52-5 默认开 → lite 地址；显式关 → 空串，沿用原地址）。 */
  private settingsLiteUrl(): string {
    return desktopSettingsLiteUrl(this.desktopPluginSurfaceUrl);
  }

  /** R51-4：记录设置 C 的 lite 回退原因（已净化），只写日志，不打断界面。 */
  private recordSettingsLiteFallback(reason: string): void {
    const clean: string = desktopSettingsLiteReason(reason);
    if (clean === this.settingsLiteFallbackReason) { return; }
    this.settingsLiteFallbackReason = clean;
    hilog.warn(0x0D5A, 'DshSettingsLite', 'settings lite entry fallback reason=%{public}s', clean);
  }

  // ───────────────────────────── R52-1：兼容影子承载协调（默认开启） ─────────────────────────────

  /** R53-1：有界诊断单行输出（tag DshCompatShadow；限长 240；预算耗尽即静默）。 */
  private compatShadowDiag(line: string): void {
    if (this.compatDiagBudget <= 0) { return; }
    this.compatDiagBudget -= 1;
    const raw: string = typeof line === 'string' ? line : '';
    let clipped: string = '';
    for (let i = 0; i < raw.length && clipped.length < 240; i++) {
      const code: number = raw.charCodeAt(i);
      clipped += code >= 32 && code < 127 ? raw.charAt(i) : '_';
    }
    hilog.info(0x0D5A, 'DshCompatShadow', '%{public}s', clipped);
  }

  /** R53-1：诊断枚举净化（只留 [a-z0-9._:/-]，限长 48）。 */
  private compatShadowDiagTag(raw: string): string {
    const input: string = typeof raw === 'string' ? raw : '';
    let out: string = '';
    for (let i = 0; i < input.length && out.length < 48; i++) {
      const ch: string = input.charAt(i);
      const code: number = input.charCodeAt(i);
      const alnum: boolean = (code >= 48 && code <= 57) || (code >= 97 && code <= 122) || (code >= 65 && code <= 90);
      const punct: boolean = ch === '.' || ch === '_' || ch === ':' || ch === '/' || ch === '-';
      out += alnum || punct ? ch : '_';
    }
    return out;
  }

  /** R53-1：pane 期望 / 信号 / 世代诊断（签名变化才打一行）。 */
  private compatShadowDiagSync(desired: string): void {
    const sig: string = `compat=${this.pluginCompatible ? 1 : 0}` +
      ` shortcuts=${this.desktopShortcuts ? 1 : 0}` +
      ` hostUrl=${this.desktopPluginSurfaceUrl.length > 0 ? 1 : 0}` +
      ` mounted=${this.pluginSurfaceMounted ? 1 : 0}` +
      ` prewarmSus=${this.pluginPrewarmSuspended ? 1 : 0}` +
      ` active=${this.pluginOriginalSurfaceActive() ? 1 : 0}` +
      ` pool=${this.poolParkedNow() || this.settingsSurfacePoolParkingNow() ? 1 : 0}` +
      ` dormant=${this.overlayDormantNow() ? 1 : 0}` +
      ` visible=${this.domainPanelVisible ? 1 : 0}` +
      ` desired=${desired.length > 0 ? this.compatShadowDiagTag(desired) : '-'}` +
      ` gen=${this.compatShadowGeneration}` +
      ` sectionActive=${this.compatShadowSection.length > 0 ? this.compatShadowDiagTag(this.compatShadowSection) : '-'}` +
      ` preset=${this.compatShadowDiagTag(this.pluginOriginalPresetSection()) || '-'}`;
    if (sig === this.compatDiagSyncKey) { return; }
    this.compatDiagSyncKey = sig;
    this.compatShadowDiag(`pane.sync ${sig} flag=${DESKTOP_COMPAT_SHADOW_ENABLED ? 1 : 0}`);
  }

  /** 影子订阅是否应存在：开关开启 + 在场闸门 + 未休眠 + C 正承担可视正文 + 具体分区 id。 */
  private compatShadowDesiredSurfaceId(): string {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return ''; }
    const signals: DesktopCompatShadowSignals = {
      pluginCompatible: this.pluginCompatible,
      desktopShortcuts: this.desktopShortcuts,
      hostUrlReady: this.desktopPluginSurfaceUrl.length > 0,
      surfaceMounted: this.pluginSurfaceMounted,
      prewarmSuspended: this.pluginPrewarmSuspended,
      surfaceActive: this.pluginOriginalSurfaceActive(),
      poolParked: this.poolParkedNow() || this.settingsSurfacePoolParkingNow(),
      overlayDormant: this.overlayDormantNow(),
      panelVisible: this.domainPanelVisible
    };
    if (!desktopCompatShadowArmed(signals)) { return ''; }
    return desktopCompatSurfaceIdFor(this.pluginOriginalPresetSection());
  }

  /**
   * 收敛影子运行时：期望 surfaceId 变化（换分区 / 进出前置 / 45s 暖池停放 / overlay 透明休眠 /
   * 后台不可见 / 插件启停 / 关闭释放）才动作：换新 surfaceId → 世代 +1（旧世代迟到推送丢弃）；
   * 不再满足 → disarm，并把空 surfaceId 下发给 C 触发退订。同值高频调用零开销。
   */
  private syncCompatShadowRuntime(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const desired: string = this.compatShadowDesiredSurfaceId();
    this.compatShadowDiagSync?.(desired);
    if (desired === this.compatShadowSection) { return; }
    this.compatShadowSection = desired;
    if (desired.length === 0) {
      this.compatCoordinator.disarm();
      this.compatShadowSurfaceId = '';
      this.compatShadowGeneration = this.compatShadowGeneration + 1;
      this.compatShadowMirror = false;
      this.compatShadowTree = compatIdleTree();
      this.compatShadowDiag?.(`pane.disarm surfaceId=- generation=${this.compatShadowGeneration}`);
      return;
    }
    const generation: number = this.compatCoordinator.armNextGeneration(desired);
    this.compatShadowSurfaceId = desired;
    this.compatShadowGeneration = generation;
    this.compatShadowMirror = false;
    this.compatShadowTree = this.compatCoordinator.currentTree();
    this.compatShadowDiag?.(`pane.arm surfaceId=${(this.compatShadowDiagTag?.(desired) || '-')}` +
      ` generation=${generation} treeStatus=${this.compatShadowTree.status}`);
  }

  /** 关闭设置 / 组件销毁：无条件释放影子运行时（清空 surfaceId 并经 C @Watch 触发退订）。 */
  private releaseCompatShadowRuntime(): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    const had: string = this.compatShadowSection;
    this.compatShadowSection = '';
    this.compatCoordinator.disarm();
    if (this.compatShadowSurfaceId.length > 0) { this.compatShadowSurfaceId = ''; }
    this.compatShadowGeneration = this.compatShadowGeneration + 1;
    this.compatShadowMirror = false;
    this.compatShadowTree = compatIdleTree();
    this.compatShadowDiag?.(`pane.release surfaceId=${had.length > 0 ? (this.compatShadowDiagTag?.(had) || '-') : '-'}` +
      ` generation=${this.compatShadowGeneration}`);
  }

  /** 页面经单一代理 `compatPush` 进入（C 已限长 + 信封浅校验）：协调器深度校验并驱动镜像。 */
  private acceptCompatShadowPush(raw: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (this.compatShadowSurfaceId.length === 0) {
      const key: string = `nosurface:${typeof raw === 'string' ? raw.length : -1}`;
      if (key !== this.compatDiagPushDropKey) {
        this.compatDiagPushDropKey = key;
        this.compatShadowDiag?.(`pane.push.drop reason=no-surface len=${typeof raw === 'string' ? raw.length : -1}`);
      }
      return;
    }
    const outcome: DesktopCompatPushOutcome = this.compatCoordinator.acceptPush(raw);
    this.applyCompatShadowOutcome(outcome);
  }

  /** 订阅被拒 / 页面 unsupported / 协议异常 / 镜像回退：整面回退可见 WebView。 */
  private acceptCompatShadowFallback(reason: string): void {
    if (!DESKTOP_COMPAT_SHADOW_ENABLED) { return; }
    if (this.compatShadowSurfaceId.length === 0) { return; }
    this.compatShadowDiag?.(`pane.fallback.request reason=${this.compatShadowDiagTag?.(reason) || '-'}`);
    const outcome: DesktopCompatPushOutcome = this.compatCoordinator.acceptSurfaceFallback(reason);
    this.applyCompatShadowOutcome(outcome);
  }

  private applyCompatShadowOutcome(outcome: DesktopCompatPushOutcome): void {
    const stats: DesktopCompatCoordinatorStats = this.compatCoordinator.stats();
    const reasonRaw: string = outcome.tree.fallbackReason ?? '';
    const reasonTag: string = reasonRaw.length > 0 ? (this.compatShadowDiagTag?.(reasonRaw) || '-') : '-';
    const codeTag: string = this.compatShadowDiagTag(outcome.code) || '-';
    const key: string = `${outcome.ok ? 1 : 0}|${codeTag}|${outcome.changed ? 1 : 0}|` +
      `${outcome.mirrored ? 1 : 0}|${outcome.tree.status}|${outcome.tree.nodes.length}|${reasonTag}|` +
      `${stats.pushCount}|${stats.dropCount}|${stats.fallbackCount}`;
    if (key !== this.compatDiagOutcomeKey) {
      this.compatDiagOutcomeKey = key;
      this.compatShadowDiag?.(`pane.outcome shouldMirror=${outcome.mirrored ? 1 : 0}` +
        ` ok=${outcome.ok ? 1 : 0} code=${codeTag} changed=${outcome.changed ? 1 : 0}` +
        ` treeStatus=${outcome.tree.status} nodes=${outcome.tree.nodes.length}` +
        ` fallbackReason=${reasonTag} pushCount=${stats.pushCount} dropCount=${stats.dropCount}` +
        ` fallbackCount=${stats.fallbackCount} ${this.compatCoordinator.diagnosticsLine()}`);
    }
    if (outcome.changed) {
      this.compatShadowTree = outcome.tree;
      this.compatShadowMirror = outcome.mirrored;
      return;
    }
    if (this.compatShadowMirror !== outcome.mirrored) { this.compatShadowMirror = outcome.mirrored; }
  }

  @Builder
  private pluginOriginalSection() {
    // R26-1：只在「用户已进入过」或「空闲预热未被撤销」时挂载常驻面。面板隐藏 / 插件目录
    // 清空撤销的只是尚未被用户选中的预热面；用户点进插件分区会立刻清掉撤销。始终只有这一处
    // 原版面 surface（不新增第二份预热副本，不换 key，不按分区条件重建）。
    if (!this.pluginPrewarmSuspended) {
    Stack() {
      // R27-1：零第三方硬门禁：已知没有任何可贡献的原版客户端插件时不挂载常驻原版面（含预热面）。
      if (this.pluginCompatible) {
      Column() {
        // R36：插件接口 WebUI 支复用同一常驻 C：标题分段 + R35 chips/reload 工具条与 C 同列，
        // 不再另挂第二份整页宿主（接口 WebUI ↔ 插件分区往返 0 冷启 / 0 reload）。
        if (this.pluginInterfaceWebSurfaceActive()) {
          this.pluginInterfaceSection()
        }
        Stack() {
      DesktopNativePluginSurface({
        launchUrl: this.desktopPluginSurfaceUrl, compact: this.settingsCompact,
        shareOriginalWebStorage: true,
        // R51-4：特征开关默认开（R52-5 真机通过）→ 同源优先走 /__dshm/settings-lite；
        // 显式关闭 → 空串（行为不变）；超时 / 401 / 404 / FAILED / 协议不兼容由 C 自行在同一实例回退原 launchUrl。
        liteSettingsUrl: this.settingsLiteUrl(),
        liteSettingsTimeoutMs: DESKTOP_SETTINGS_LITE_TIMEOUT_MS,
        onSettingsNavigationWait: (waiting: boolean): void => { this.pluginNavigationWaiting = waiting; },
        onLiteSettingsFallback: (reason: string): void => { this.recordSettingsLiteFallback(reason); },
        presetSection: this.pluginOriginalPresetSection(),
        hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),
        // R27-1：同一份常驻原版面兼任目录 / 侧栏槽 / Forge / 域注册表预检（C 覆盖 A/B），
        // 面板可见时隐藏态仍允许快照轮询；零第三方 / 预热撤销时由服务判据停表。
        sharedSettingsProbe: true,
        hiddenPollActive: this.sharedSettingsProbeServing(),
        sharedProbeRefresh: this.sharedProbeRefreshToken,
        poolParked: this.poolParkedNow(),
        onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean): void => {
          this.acceptSharedDomainRegistry(rows, available);
        },
        embeddedSettingsHost: true,
        onClose: (): void => { this.onSelectSection('settings.general'); },
        embeddedRecoveryHost: true,
        reloadToken: this.pluginReloadToken,
        // R52-1：通用兼容影子承载（开关关闭 → 空串 / 0 / 空闲树 / false，与 R51 行为完全一致）；
        // 开启后同一常驻 C 内订阅 compat，页面经单一代理 compatPush 推回，协调器校验后驱动镜像。
        compatShadowSurfaceId: this.compatShadowSurfaceId,
        compatShadowGeneration: this.compatShadowGeneration,
        compatShadowTree: this.compatShadowTree,
        compatShadowMirror: this.compatShadowMirror,
        onCompatPush: (raw: string): void => { this.acceptCompatShadowPush(raw); },
        onCompatShadowFallback: (reason: string): void => { this.acceptCompatShadowFallback(reason); }
      }).width('100%').height('100%')
        }
        .width('100%').layoutWeight(1)
      }.width('100%').height('100%')
      }
    }
    .width('100%')
    .layoutWeight(1)
    .visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)
    .hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)
    .accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')
    }
  }

  @Builder
  private pluginInterfaceSection() {
    Column() {
      Column({ space: 4 }) {
        // 写入回执（成功 / 冲突 / 被拒）：原生字段与 Web UI 共用同一套回执来源。
        // 命名空间判不出域时照常显示（宁可显示，不隐藏用户正需要的结果）。
        if (this.writeNote.length > 0 && (this.writeDomain.length === 0 || this.writeDomain === this.section)) {
          Text(this.writeNote)
            .key('desktopPluginFieldWriteNote')
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
            .width('100%')
        }
        // WebUI SegmentedControl.module.css:11-69：轨道 interactive-bg-hover（`desktop_surface_hover`）、
        // `.control` padding 4 / r12 ✓，`.tab` 高 28 / padding 0 16 / r8 ✓；
        // 选中块 bg-layer-1（`desktop_surface_layer1`）+ elevation-soft + label-primary 字、未选 label-secondary 字。
        // R32-5 #3：轨道按 WebUI `.control` inline-grid 只包住两段等宽分段（不再 width 100% 撑满整列）。
        Row({ space: 2 }) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
            // WebUI SegmentedControl.module.css:48-50 `.tab`：13/20/500。
            Text($r('app.string.desktop_plugin_fields_native'))
              .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium).maxLines(1) // token-exempt: WebUI SegmentedControl .tab 13/20
              // WebUI SegmentedControl.module.css:60-64：`:hover:not(:disabled)` 前景提升到 label-primary。
              .fontColor(this.useNativePluginFields() || this.hoveredPluginViewTab === 'native' ?
                $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
          }
            .key('desktopPluginViewNative').id('desktopPluginViewNative').height(28)
            .constraintSize({ minWidth: 72 }).padding({ left: 16, right: 16 }).borderRadius(Radius.S)
            .width(PLUGIN_SEGMENT_WIDTH)
            .enabled(this.nativePluginFieldsAvailable())
            // R32-5 #3：WebUI `SegmentedControl.module.css:66-69` `.tab:disabled { opacity: 0.4 }`。
            .opacity(this.nativePluginFieldsAvailable() ? 1 : 0.4)
            .accessibilitySelected(this.useNativePluginFields())
            .backgroundColor(this.useNativePluginFields() ? $r('app.color.desktop_surface_layer1') : Color.Transparent)
            // R32-5 #3：WebUI `.indicator`（`:22-35`）border:0 + box-shadow `--dsw-elevation-soft`：
            // 0.5px hairline-l4 描边 + 0 4px 16px rgba(0,0,0,0.03) 柔光（desktop_surface_shadow_panel = #08000000）。
            .border({ width: 0.5, color: this.useNativePluginFields() ?
              $r('app.color.desktop_hairline_l4') : Color.Transparent })
            .shadow(this.useNativePluginFields() ?
              { radius: PLUGIN_SEGMENT_SHADOW_RADIUS, color: $r('app.color.desktop_surface_shadow_panel'),
                offsetX: 0, offsetY: PLUGIN_SEGMENT_SHADOW_OFFSET_Y } : undefined)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.hoveredPluginViewTab = 'native'; }
              else if (this.hoveredPluginViewTab === 'native') { this.hoveredPluginViewTab = ''; }
            })
            .onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(true, event))
            .onClick((): void => { this.pluginInterfaceNative = true; })
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
            // WebUI SegmentedControl.module.css:48-50 `.tab`：13/20/500。
            Text($r('app.string.desktop_plugin_fields_web'))
              .fontSize(Fs.COMPACT).lineHeight(20).fontWeight(FontWeight.Medium).maxLines(1) // token-exempt: WebUI SegmentedControl .tab 13/20
              // WebUI SegmentedControl.module.css:60-64：`:hover:not(:disabled)` 前景提升到 label-primary。
              .fontColor(!this.useNativePluginFields() || this.hoveredPluginViewTab === 'web' ?
                $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
          }
            .key('desktopPluginViewWeb').id('desktopPluginViewWeb').height(28)
            .constraintSize({ minWidth: 72 }).padding({ left: 16, right: 16 }).borderRadius(Radius.S)
            .width(PLUGIN_SEGMENT_WIDTH)
            // R32-5 #9：零第三方时 Web UI 支不可用（不挂整页宿主），分段禁用并置 0.4 不透明度。
            .enabled(this.pluginCompatible)
            .opacity(this.pluginCompatible ? 1 : 0.4)
            .accessibilitySelected(this.pluginCompatible && !this.useNativePluginFields())
            .backgroundColor(!this.useNativePluginFields() ? $r('app.color.desktop_surface_layer1') : Color.Transparent)
            .border({ width: 0.5, color: !this.useNativePluginFields() && this.pluginCompatible ?
              $r('app.color.desktop_hairline_l4') : Color.Transparent })
            .shadow(!this.useNativePluginFields() && this.pluginCompatible ?
              { radius: PLUGIN_SEGMENT_SHADOW_RADIUS, color: $r('app.color.desktop_surface_shadow_panel'),
                offsetX: 0, offsetY: PLUGIN_SEGMENT_SHADOW_OFFSET_Y } : undefined)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.hoveredPluginViewTab = 'web'; }
              else if (this.hoveredPluginViewTab === 'web') { this.hoveredPluginViewTab = ''; }
            })
            .onKeyEvent((event: KeyEvent): boolean => this.pluginViewTabKey(false, event))
            .onClick((): void => { this.pluginInterfaceNative = false; })
        }.padding(4).borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_hover'))
          .accessibilityRole(AccessibilityRoleType.TAB_BAR)
          .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      // R32-5 #8：对齐 WebUI `.options` 与其余原生分区的左右 24（紧凑 16），避免切分区时内容左缘跳动。
      .padding({ left: this.settingsCompact ? 16 : 24, right: this.settingsCompact ? 16 : 24, top: 12, bottom: 12 })

      Divider().color($r('app.color.desktop_hairline_l2'))

      if (this.useNativePluginFields()) {
        this.pluginInterfaceNativeFields()
      } else if (this.pluginCompatible) {
        // R36：接口 WebUI 正文由同一常驻 C 承接（唯一挂载点在 pluginOriginalSection），
        // 本支只保留 R35-1 的 chips + reload 工具条；零第三方仍走下方空态 / 原生字段。
        this.pluginInterfaceWebToolbar()
      } else if (!this.nativePluginFieldsAvailable()) {
        // R32-5 #9：零第三方且没有可原生呈现的字段——原先只在头部挤一行小字、正文整块空白，
        // 且 Web UI 段仍可点。改为正文居中空态（与 C 的 generalExtensionsEmpty 同形态），
        // Web 段已在上方禁用 + 0.4 不透明度，不再出现“可点但无变化”的伪页签。
        Column() {
          Text($r('app.string.desktop_plugin_fields_empty'))
            .fontSize(Fs.COMPACT).lineHeight(20)
            .fontColor($r('sys.color.font_secondary'))
            .textAlign(TextAlign.Center)
            .padding({ left: 24, right: 24 })
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center)
        .hitTestBehavior(HitTestMode.None)
      } else {
        // R32-5 #9：有原生字段但此前停在已禁用的 Web 段（第三方刚被移除的过渡帧）→ 回落原生字段。
        this.pluginInterfaceNativeFields()
      }
    }
    .width('100%')
    // R36：接口 WebUI 支激活时本构建器由常驻 C 所在纵向列调用，按内容高度排布（不再争夺 Flex 余宽）；
    // 原生字段 / 零第三方空态仍作为正文路由的 Flex 子项占用余宽。
    .layoutWeight(this.pluginInterfaceWebSurfaceActive() ? 0 : 1)
  }

  /** R32-5：插件接口原生字段正文（首次进入与零第三方回落共用一份）。 */
  @Builder
  private pluginInterfaceNativeFields() {
    SettingsPluginFields({
      groups: this.pluginFieldSourceGroups(),
      plugins: this.plugins,
      onToggleSetting: (key: string, value: boolean) => {
        this.onToggleSetting(key, value);
      },
      onPickChoice: (key: string, current: string, selection?: string) => {
        this.onPickChoice(key, current, selection);
      },
      onEditText: (item: SettingItem) => {
        this.onEditText(item);
      },
      onEditStruct: (item: SettingItem) => {
        this.onEditStruct(item);
      },
      onResetSetting: (key: string) => {
        this.onResetSetting(key);
      }
    }).layoutWeight(1)
  }

  /**
   * 插件分区（E114 对齐官方：官方在这里分**配置**与**列表**两个子页签）。
   *
   * 【为什么分】两者回答的问题不同、风险也不同：
   *   - **配置**：我要改什么（启停 + 恢复部署默认）——写操作，改动会影响运行；
   *   - **列表**：这里到底有什么（只读清单 + 过滤）——查证用，152 行时不加过滤根本找不到东西。
   * 官方把只读清单单独成页，正是为了让"看一眼清单"不必冒误触的风险。
   */
  @Builder
  pluginsTab() {
    /*
     * 摘要行与卡片都归 `SettingsPlugins`。
     *
     * 【顺带修掉的一处重复】此前这里画了一行摘要、组件里又画了一行（同一句话出现两次）——
     * 抽取组件时才发现：**"这段内容到底归谁"写清楚之后，重复自己就露出来了**。
     */
    SettingsPlugins({ plugins: this.plugins, launchUrl: this.desktopPluginSurfaceUrl,
      domainRegistrations: this.domainRegistrations })
  }

  /** 只读清单 + 关键词过滤（官方"插件列表"标签页的语义） */

  /** 关键词过滤后的插件清单（空关键词 = 全部） */


  // ───────────── 设备 ─────────────


}
