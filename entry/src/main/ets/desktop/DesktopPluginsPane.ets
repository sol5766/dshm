import { getArray, getBoolean, getNumber, getRecord, getString, isStringArray, parseJson, toStringArray } from 'connection';
import type { PluginDetailFile, RpcCancellation, RpcResult } from 'connection';
import { i18n } from '@kit.LocalizationKit';
import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { LengthMetrics } from '@kit.ArkUI';
import { url } from '@kit.ArkTS';
import { PLUGIN_INVENTORY_ENDPOINT, SETTINGS_DESCRIBE_ENDPOINT } from 'dshcompat';
import { actionButtonMaterial, controlMaterial, dialogMaterial } from 'platform';
import { DesktopHostActions, desktopHostItems, desktopLocalizedText } from './DesktopHostActions';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_GENERAL_SWITCH_RADIUS, desktopGeneralSwitchFocusBox } from './DesktopGeneralSwitch';
import type { DesktopPluginDetailImageLoader } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import type { DesktopSettingsChoiceItem } from './DesktopMenuOptions';
import { observeDesktopHoverPointer, releaseDesktopHoverPointer } from './DesktopHoverPointer';
import { DesktopMenuRow, DesktopMenuRows } from './DesktopMenuList';
import type { DesktopMenuEntry } from './DesktopMenuList';
import { DesktopPluginSettings } from './DesktopPluginSettings';
import { AGENT_LOOP_SETTINGS, DESKTOP_AGENT_LOOP_PARALLEL_INPUT_ID, DESKTOP_FORGE_BUNDLE, DESKTOP_SETTINGS_BACK_ID,
  DESKTOP_WORKTREE_BACK_ID, DESKTOP_WORKTREE_RETAIN_INPUT_ID, desktopPluginConfigurationScopes,
  desktopWorktreeComponentSettingsId, readDesktopPluginConfiguration, SHELL_PLUGIN_SETTINGS,
  SUBAGENT_SETTINGS, WEB_PLUGIN_SETTINGS, WORKTREE_SETTINGS } from './DesktopPluginSettingsModel';
import { DesktopPluginBundleComponents, desktopPluginComponents } from './DesktopPluginBundleComponents';
import type { DesktopPluginComponent, DesktopPluginComponentView } from './DesktopPluginBundleComponents';
import { DesktopPluginEntrySwitch, desktopActivateOnEnter, desktopPluginEntryStatus } from './DesktopPluginEntrySwitch';
import { DesktopPluginBundleSource, desktopPluginSourceFacts } from './DesktopPluginBundleSource';
import type { DesktopPluginSourceFacts } from './DesktopPluginBundleSource';
import { DesktopPluginBundleDetailModel, desktopBundleDocumentLanguage, emptyDesktopBundleDocument } from './DesktopPluginBundleDetailModel';
import type { DesktopBundleDocument } from './DesktopPluginBundleDetailModel';
import { DESKTOP_VOICE_BUNDLE, DesktopVoiceSettings } from './DesktopVoiceSettings';
import { desktopVoiceNeedsInstallation, desktopVoiceSelectedProvider, readDesktopVoiceCatalog } from './DesktopVoiceSettingsModel';
import { showDesktopVoiceSetup } from './DesktopVoiceSettingsPrompt';
import { DesktopPluginInstall } from './DesktopPluginInstall';
import type { DesktopPluginCatalogTarget } from './DesktopPluginInstall';
import { DesktopPluginInstallDialog } from './DesktopPluginInstallDialog';
import { DesktopPluginAddMenu } from './DesktopPluginAddMenu';
import { DesktopPluginPageTabs } from './DesktopPluginPageTabs';
import type { DesktopPluginPageTab } from './DesktopPluginPageTabs';
import type { DesktopNativePluginManagerTab } from './DesktopNativePluginSurface';
import { desktopPluginCompatibility, desktopPluginCompatibilityError,
  DesktopPluginCompatibilityNotice } from './DesktopPluginCompatibility';
import type { DesktopPluginCompatibilityProblem } from './DesktopPluginCompatibility';
import { DesktopPluginMaintenance } from './DesktopPluginMaintenance';
import { DesktopPluginMaintenanceDialog } from './DesktopPluginMaintenanceDialog';
import { DesktopPluginItemProbeRequest, DesktopPluginManagerSlot, DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION,
  DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL, DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS,
  DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE, DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION,
  DESKTOP_PLUGIN_MANAGER_SLOT_ITEM, DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
  DESKTOP_PLUGIN_MANAGER_SLOT_TAB, desktopPluginManagerSlotTarget } from './DesktopPluginManagerSlot';
import { DesktopPluginVersionScan, emptyDesktopPluginVersionScanSnapshot } from './DesktopPluginVersionScan';
import type { DesktopPluginRegistryAttempt, DesktopPluginVersionEntry, DesktopPluginVersionIncompatible,
  DesktopPluginVersionRequirement, DesktopPluginVersionResult, DesktopPluginVersionScanSnapshot,
  DesktopPluginVersionTarget } from './DesktopPluginVersionScan';
import { DESKTOP_MARKET_DETAIL_BACK_ID, desktopMarketInstalled, DesktopMarketInstalledAction,
  desktopMarketPresentedVersion, desktopMarketPrimaryUpdate,
  desktopMarketUpdateVersion, DesktopPluginMarketDetail } from './DesktopPluginMarketDetail';
import { DesktopMarketInstallConfirm } from './DesktopMarketInstallConfirm';
import { desktopMarketInstallChoice, sameDesktopMarketInstallChoice } from './DesktopMarketInstallChoice';
import type { DesktopMarketInstallChoice } from './DesktopMarketInstallChoice';
import { DesktopMarketVersionPicker } from './DesktopMarketVersionPicker';
import { desktopMarketIndexSource, DesktopMarketSource, desktopMarketSourceLabels,
  isDesktopMarketGitSource } from './DesktopPluginMarketSource';
import { DESKTOP_MARKET_PAGE_SIZE, desktopMarketDeclaredQuery, desktopMarketQueryPayload, desktopMarketQueryWithText,
  desktopMarketUnfiltered, emptyDesktopMarketQuery, readDesktopMarketDeclarations } from './DesktopPluginMarketQuery';
import type { DesktopMarketDeclaration, DesktopMarketDeclarations, DesktopMarketQuery,
  DesktopMarketSort } from './DesktopPluginMarketQuery';
import { desktopPluginExperimental, desktopPluginList } from './DesktopPluginListModel';
import { desktopPluginHostProblem, desktopPluginTextEmpty } from './DesktopPluginHostText';
import type { DesktopPluginProblem } from './DesktopPluginHostText';
import type { DesktopPluginListInput } from './DesktopPluginListModel';
import { DesktopPluginArtwork, desktopPluginIcon } from './DesktopPluginArtwork';
import { DesktopTimelineSettings } from './DesktopTimelineSettings';
import { DesktopCotTranslationSettings } from './DesktopCotTranslationSettings';
import { DESKTOP_COT_TRANSLATION_BUNDLE, DESKTOP_COT_TRANSLATION_NS } from './DesktopCotTranslationSettingsModel';
import { DesktopCuaPermissionSettings } from './DesktopCuaPermissionSettings';
import { DESKTOP_CUA_BUNDLE, readDesktopCuaPtc, readDesktopCuaSystem } from './DesktopCuaPermissionModel';
import { DESKTOP_TIMELINE_BUNDLE, DESKTOP_TIMELINE_NS } from './DesktopTimelineSettingsModel';
import { DesktopConnectorAccounts } from './DesktopConnectorAccounts';
import type { DesktopConnectorAccount, DesktopConnectorAction, DesktopConnectorPrompt } from './DesktopConnectorAccounts';
import { DesktopConnectorAccountView, DesktopConnectorBadge, DesktopConnectorDialog } from './DesktopConnectorAccountView';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { desktopPluginDocumentText } from './DesktopPluginDocumentText';
import type { DesktopPluginLocation } from './DesktopWorkspaceHandoff';
import { Fs, Lh, Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_LG, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';

const MARKET_BUNDLE: string = '@deepseek-ai/dsh-experimental-plugin-market-bundle';
const MARKET_TEXT_DELAY_MS: number = 250;
// 动态贡献页签映射键：所有本地页签仍用 bundles/market/entries/settings/contributed，贡献 target 加前缀隔离。
const MANAGER_TAB_PAGE_PREFIX: string = 'manager-tab:';
const PLUGIN_PAGE_MENU_ID: string = 'desktopPluginPageMenu';
const PLUGIN_PAGE_MENU_WIDTH: number = 32;
const PLUGIN_PAGE_MENU_GAP: number = 8;
// 一次性目录读取槽最长存活；超时后卸载且同一 session+epoch 不再自动重试，避免变成常驻探针。
const MANAGER_TAB_READ_TIMEOUT_MS: number = 8000;
const MARKET_SOURCE_BUTTON_ID: string = 'desktopPluginDiscoverSource';
const INSTALL_TRIGGER_ID: string = 'desktopPluginOpenInstall';
const MARKET_SEARCH_ID: string = 'desktopPluginDiscoverSearch';
const MARKET_LABELS_ID: string = 'desktopPluginDiscoverLabels';
// R51-7 F07：工具条幽灵钮统一 WebUI Button `.sm`（h28 / pad 0 10 / r8 / 12-18 / 500）。
const MARKET_LABELS_FONT: Font = { size: 12, weight: FontWeight.Medium };
const MARKET_SORT_ID: string = 'desktopPluginDiscoverSort';
const MARKET_SORT_FONT: Font = { size: 12, weight: FontWeight.Medium };
const MARKET_REFRESH_ID: string = 'desktopPluginDiscoverRefresh';
const MARKET_MANAGE_ID: string = 'desktopPluginDiscoverManageSources';
const MARKET_SOURCE_TRIGGER_WIDTH: number = 210;
const MARKET_SOURCE_FONT_SIZE: number = 12;
// `.sm` 按钮：左右内距 10×2 + 内容 gap 4 + chevron 12 = 36vp 固定占位（从 max-width 预算里扣掉）。
const MARKET_SM_BUTTON_CHROME: number = 36;
const MARKET_SM_BUTTON_HEIGHT: number = 28;
// 搜索框 `.wrap`（Input.module.css:1-10）：h32 / pad 0 8 / gap 6 / r12 / 0.5 border-l4。
const MARKET_SEARCH_HEIGHT: number = 32;
const MARKET_SEARCH_PAD: number = 8;
const MARKET_SEARCH_GAP: number = 6;
const MARKET_SEARCH_ICON: number = 14;
const MARKET_SEARCH_FONT_LINE: number = 22;
const PLUGIN_HEADER_STACK_WIDTH: number = 390;
// WebUI `PluginManagerPage.module.css:1872-1913` `@container plugin-page-bar (width < 600px)`：
// 页头两枚主钮（刷新 / 添加插件）收成 32×32 纯图标，文字标签隐藏；副箭头保持 32，`.addGroup` 合计 64vp。
const PLUGIN_HEADER_COMPACT_WIDTH: number = 600;
const PLUGIN_HEADER_ICON_BUTTON: number = 32;
// WebUI 的 .page > * / .pageBody > * 都是 width:100% + max-width:960px，页面列本身居中（PluginManagerPage.module.css:38-42/87-91）。
const PLUGIN_CONTENT_MAX_WIDTH: number = 960;
// 详情列里原生节点之间的 12vp：stock 的 `Column({ space: 12 })` 在同一对相邻节点间就是这个值，
// 改成显式间距后详情列本身不用 `space`，空的第三方贡献位（动作 / 徽标 / 分区）就不会被父级间距计费。
const PLUGIN_DETAIL_NODE_GAP: number = 12;
// R26-2：详情合并探针回传的逐出口贡献掩码（与页面 `[data-slot]` 出口一一对应）。
// bit0 = `plugins.item`（官方正文），bit1 = actions，bit2 = badge，bit3 = section。
const DETAIL_MASK_ITEM: number = 1;
const DETAIL_MASK_ACTIONS: number = 2;
const DETAIL_MASK_BADGE: number = 4;
const DETAIL_MASK_SECTION: number = 8;
const DETAIL_MASK_ALL: number = 15;
/** 探针掩码归一化：缺失 / 非正 / 非法一律视为「未知」→ 15（保守放行旧的全部槽位）。 */
function desktopDetailContributionMask(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) { return DETAIL_MASK_ALL; }
  return value & DETAIL_MASK_ALL;
}
const MARKET_TOOLBAR_COMPACT_WIDTH: number = 680;
const MARKET_SEARCH_STACK_WIDTH: number = 420;
// Reserve 120vp for the editor plus the leading icon, gap and inset.
const MARKET_SEARCH_ROW_MIN_WIDTH: number = 144;
const SETTINGS_BACK_ID: string = DESKTOP_SETTINGS_BACK_ID;
const BUNDLE_CONFIG_ROWS_MAX_CHARS: number = 8192;
const BUNDLE_CONFIG_ROWS_MAX_ROWS: number = 128;
const BUNDLE_CONFIG_ROW_ID_PATTERN: RegExp = new RegExp('^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$');
const BUNDLE_DETAIL_BACK_ID: string = 'desktopPluginDetailBack';
const BUNDLE_CARD_ID_PREFIX: string = 'desktopPluginBundleCard-';
/** WebUI `PluginManagerPage.tsx:123` HIGHLIGHT_MS：安装/启用后卡片高亮持续 2400ms。 */
const BUNDLE_HIGHLIGHT_MS: number = 2400;
const PLUGIN_PAGE_SCROLL_ID: string = 'desktopPluginPageScroll';
const DESKTOP_PLUGIN_SHOW_MORE_ID: string = 'desktopPluginShowMore';
const DESKTOP_PLUGIN_MORE_BACK_ID: string = 'desktopPluginMoreBack';
// 插件页唯一的 WebUI 兼容出口。第三方包的配置页、市场 tab 与详情贡献都注册在原版 WebUI 的
// slot 面板里，原生不按包名白名单猜测「有没有前端」：列表 / 更多 / 包详情三处同一条动作，
// 位置一律由 webPluginLocation() 原样交给 onWeb（DOM 脚本已在用）。
const DESKTOP_PLUGIN_WEB_ACTION_ID: string = 'desktopPluginOpenWeb';
// 原生设置详情只承载这四个宿主基础能力分组；其余 item 位置一律交给 WebUI。
const PLUGIN_SETTINGS_SCOPES: string[] = [SUBAGENT_SETTINGS, WEB_PLUGIN_SETTINGS, AGENT_LOOP_SETTINGS, SHELL_PLUGIN_SETTINGS];

interface DesktopMarketSortRow {
  key: string;
  label: ResourceStr;
  checked: boolean;
  footer: boolean;
  choose: () => void;
}

interface DesktopPluginRow {
  id: string;
  title: string;
  description: string;
  enabled: boolean;
  toggle: boolean;
  readOnly: boolean;
  readOnlyReason: string;
  removable: boolean;
  installed: boolean;
  official: boolean;
  listedByDefault?: boolean;
  hasError: boolean;
  metadataError?: string;
  errorCode: string;
  errorDiagnostic: string;
  /** WebUI `unsupported-platform` 错误的 `platforms` 列表（Node 平台 id），用于逐平台本地化句。 */
  errorPlatforms: string[];
  errorCompatibility?: DesktopPluginCompatibilityProblem;
  beta: boolean;
  artwork: string;
  availability: string;
  unsupportedPlatform: boolean;
  version: string;
  source: string;
  sourceFacts?: DesktopPluginSourceFacts;
  update: string;
  installSpec: string;
  installVersion: string;
  catalogUpdate: boolean;
  phase: string;
  diagnostic: string;
  components: DesktopPluginComponent[];
}

interface DesktopPluginCards {
  mine: DesktopPluginRow[];
  extensions: DesktopPluginRow[];
  more: DesktopPluginRow[];
}

interface DesktopBundleCardReturn {
  host: DesktopHostActions;
  group: 'mine' | 'extensions' | 'more';
  moreOpen: boolean;
  rowId: string;
  yOffset: number;
  generation: number;
}

interface DesktopMoreReturn {
  host: DesktopHostActions;
  yOffset: number;
  generation: number;
}

interface DesktopComponentCardReturn {
  host: DesktopHostActions;
  bundle: string;
  rowId: string;
  yOffset: number;
  generation: number;
}

interface DesktopMarketCardReturn {
  host: DesktopHostActions;
  source: string;
  name: string;
  yOffset: number;
  generation: number;
}

interface DesktopMarketInstallFocusIntent {
  host: DesktopHostActions;
  source: string;
  triggerId: string;
  generation: number;
  navigation: number;
}

interface DesktopMarketUpdateRequest {
  host: DesktopHostActions;
  indexUrl: string;
  name: string;
  fromVersion: string;
  fromSource: string;
  toVersion: string;
  spec: string;
}

interface DesktopMarketSourceOption {
  url: string;
  label: string;
}

interface DesktopMarketSourcePicker {
  id: number;
  host: DesktopHostActions;
  items: DesktopMarketSourceOption[];
  hasFocusedItem: boolean;
  keyboardActive: boolean;
  returnFocus: boolean;
}

function pluginRows(result: RpcResult, bundle: boolean, locale: string = ''): DesktopPluginRow[] {
  const rows: DesktopPluginRow[] = [];
  for (const value of desktopHostItems(result)) {
      const id = getString(value, bundle ? 'name' : 'entryId') ?? '';
      const enabled = getBoolean(value, 'enabled') === true;
      const installed = getBoolean(value, 'installed') === true;
      const readOnlyReason = getString(value, 'readOnlyReason') ?? '';
      const readOnly = readOnlyReason.length > 0;
      if (id.length === 0) { continue; }
      const target = getRecord(value, 'installTarget');
      const availability = bundle ? getString(value, 'availability') ?? '' : '';
      const installSpec = getString(target, 'spec') ?? '';
      const installVersion = getString(target, 'version') ?? '';
      const error = getRecord(value, 'error');
      const errorCode = getString(error, 'code') ?? '';
      const errorPlatforms: string[] = [];
      for (const item of getArray(error, 'platforms') ?? []) {
        if (typeof item === 'string' && item.length > 0) { errorPlatforms.push(item); }
      }
      const unsupportedPlatform = bundle && errorCode === 'unsupported-platform';
      const canEnableBundle = !unsupportedPlatform && (availability === 'missing' ?
        !!installSpec && !!installVersion : error === undefined);
      const meta = getRecord(value, 'meta');
      rows.push({
        id: id,
        title: bundle ? desktopLocalizedText(meta, 'title', locale) || id : getString(value, 'moduleName') ?? id,
        description: bundle ? desktopLocalizedText(meta, 'description', locale) || getString(value, 'description') || '' :
          getString(value, 'fiberPhase') ?? getString(value, 'phase') ?? '',
        version: getString(value, 'version') ?? '',
        source: bundle ? getString(value, 'source') ?? '' : '',
        sourceFacts: bundle ? desktopPluginSourceFacts(value) : undefined,
        installed: installed,
        official: bundle && getBoolean(value, 'official') === true,
        listedByDefault: bundle ? getBoolean(value, 'listedByDefault') : undefined,
        hasError: error !== undefined,
        metadataError: bundle ? getString(meta, 'error') : undefined,
        errorCode: errorCode,
        errorDiagnostic: getString(error, 'diagnostic') ?? '',
        errorPlatforms: errorPlatforms,
        errorCompatibility: bundle ? desktopPluginCompatibilityError(error, false) : undefined,
        beta: bundle && desktopPluginExperimental(id),
        artwork: desktopPluginIcon(getString(meta, 'icon') ?? ''),
        readOnly: readOnly,
        readOnlyReason: readOnlyReason,
        availability: availability,
        unsupportedPlatform: unsupportedPlatform,
        enabled: enabled,
        toggle: !readOnly && (bundle ? enabled || canEnableBundle : !!getString(value, 'patchId')),
        removable: bundle && getBoolean(value, 'removable') === true && !readOnly,
        update: bundle ? getString(value, 'update') ?? '' : '',
        installSpec: installSpec,
        installVersion: installVersion,
        catalogUpdate: bundle && getBoolean(target, 'catalogUpdate') === true,
        phase: getString(value, 'fiberPhase') ?? (bundle ? '' : getString(value, 'phase') ?? ''),
        diagnostic: getString(value, 'diagnostic') ?? '',
        components: bundle && availability !== 'missing' ? desktopPluginComponents(value, locale) : []
      });
  }
  return rows;
}

function emptyRuntimePluginRow(): DesktopPluginRow {
  return { id: '', title: '', description: '', enabled: false, toggle: false, readOnly: true,
    readOnlyReason: '', removable: false, installed: false, official: false, hasError: false,
    errorCode: '', errorDiagnostic: '', errorPlatforms: [], beta: false, artwork: '', availability: '',
    unsupportedPlatform: false, version: '', source: '', update: '', installSpec: '',
    installVersion: '', catalogUpdate: false, phase: '', diagnostic: '', components: [] };
}

interface DesktopBundleToggleFocusIntent {
  id: string;
  host: DesktopHostActions;
  tab: string;
  moreOpen: boolean;
  detailName: string;
  name: string;
  enabled: boolean;
  generation: number;
  attempts: number;
}

@Component
struct DesktopRuntimePluginRow {
  // The catalog builder passes the live row looked up by id, so a re-render never keeps the initial snapshot.
  @Prop row: DesktopPluginRow = emptyRuntimePluginRow();
  @Prop togglable: boolean = false;
  @Prop busy: boolean = false;
  /** 父级统一持有的行悬停态（`@media (hover: hover)` 已由父级过滤）。 */
  @Prop hovered: boolean = false;
  onHoverRow: (id: string, hovered: boolean) => void = (_id: string, _hovered: boolean): void => {};
  onToggle: (id: string, enabled: boolean) => Promise<boolean | undefined> =
    (_id: string, _enabled: boolean): Promise<boolean | undefined> => Promise.resolve(undefined);

  build() {
    Row({ space: 10 }) {
      Column({ space: 4 }) {
        Text(this.row.title).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(desktopPluginEntryStatus(this.row.enabled, this.row.phase))
          .key('desktopPluginRuntimeState-' + this.row.id).fontSize(Fs.CAPTION)
          .fontColor(this.row.enabled && this.row.phase === 'failed' ?
            $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
        if (this.row.version) {
          Text(this.row.version).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        }
        if (this.row.enabled && this.row.phase === 'failed' && this.row.diagnostic) {
          Text(this.row.diagnostic).key('desktopPluginRuntimeDiagnostic-' + this.row.id)
            .width('100%').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
            .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
        }
        if (this.row.unsupportedPlatform) {
          Text($r('app.string.desktop_plugin_unsupported_platform')).key('desktopPluginUnavailable-' + this.row.id)
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        }
      }
      .alignItems(HorizontalAlign.Start).layoutWeight(1)
      if (this.row.toggle) {
        DesktopPluginEntrySwitch({
          entryId: this.row.id,
          title: this.row.title,
          controlId: 'desktopPluginRuntimeToggle-' + this.row.id,
          hostEnabled: this.row.enabled,
          togglable: this.togglable,
          busy: this.busy,
          onToggle: (entryId: string, enabled: boolean): Promise<boolean | undefined> =>
            this.onToggle(entryId, enabled)
        })
      }
    }
    .width('100%').constraintSize({ minHeight: 60 }).padding(10)
    // 列表行按 WebUI `.card` 的形态：`border-radius:var(--dsw-radius-xl)`（20）+ **无常驻底色**，
    // hover 才出 `--dsw-alias-interactive-bg-hover`（`PluginManagerPage.module.css:446-456,527-531`）。
    .borderRadius(Radius.XL)
    .backgroundColor(this.hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
    .onHover((hovered: boolean): void => { this.onHoverRow(this.row.id, hovered); }).hoverEffect(HoverEffect.None)
  }
}

@Component
export struct DesktopPluginsPane {
  host?: DesktopHostActions;
  /** Host 同源页地址：`plugins.*` 槽位的原版贡献面挂在这份页面上（空 = 宿主未就绪）。 */
  @Prop @Watch('managerSurfaceChanged') surfaceUrl: string = '';
  @Prop viewportWidth: number = 0;
  /** 工作台根区高度（vp），透传给添加菜单做限高；0 或无效值由 AddMenu 回退。 */
  @Prop viewportHeight: number = 0;
  @ObjectLink installer: DesktopPluginInstall;
  @ObjectLink maintenance: DesktopPluginMaintenance;
  @Prop @Watch('catalogLocaleChanged') localePreference: string = 'system';
  @ObjectLink connectorAccounts: DesktopConnectorAccounts;
  @Prop requestedBundle: string = '';
  @Prop @Watch('requestedLocationChanged') requestedLocation: DesktopPluginLocation = { kind: 'list', name: '', rowId: '' };
  @Prop requestedTitle: string = '';
  @Prop requestedDescription: string = '';
  @Prop codeFamily: string = 'monospace';
  onWeb: (location: DesktopPluginLocation) => void = (_location: DesktopPluginLocation): void => {};
  /** 「原版配置」：把该包交给原版插件管理器自己的 `plugins.bundle.config` 区块渲染。 */
  onStockConfig: (name: string) => void = (_name: string): void => {};
  onRouteChange: (location: DesktopPluginLocation) => void = (_location: DesktopPluginLocation): void => {};
  /**
   * R309：仅供 aboutToAppear 首次读取的恢复回调（窄窗 / 宽窗重建时取工作台最近一次回报的位置）。
   * 之后的显式路由只走 requestedLocation @Prop @Watch；回报位置在 reportRoute 里已剥掉市场查询词，
   * 也不会被写进页面恢复记录。
   */
  restoreRoute: () => DesktopPluginLocation | undefined = (): DesktopPluginLocation | undefined => undefined;
  /**
   * R339：仅供 aboutToAppear 首次读取的第三方页签恢复目标回调（同窗口同宿主重建）。
   * 目标 id 只留在工作台内存里，不进入 requestedLocation / reportRoute / 页面落盘记录或 onWeb 协议。
   */
  restoreContributedTab: (host: DesktopHostActions | undefined) => string =
    (_host: DesktopHostActions | undefined): string => '';
  /** 用户选择变化时回报当前第三方页签目标；空串表示放弃恢复意图。 */
  onContributedTabChange: (host: DesktopHostActions | undefined, target: string) => void =
    (_host: DesktopHostActions | undefined, _target: string): void => {};
  private routeTimer: number = -1;
  onCreatePlugin: () => void = (): void => {};
  @State @Watch('reportRoute') private detailName: string = '';
  private bundleFromMarket: boolean = false;
  @State private bundleDocument: DesktopBundleDocument = emptyDesktopBundleDocument();
  private bundleDetails?: DesktopPluginBundleDetailModel;
  private bundleDetailHost?: DesktopHostActions;
  // Stable so an in-flight detail read is not discarded by an unrelated pane rebuild.
  private readonly bundleDetailImageLoader: DesktopPluginDetailImageLoader = (destination: string,
    cancellation?: RpcCancellation): Promise<PluginDetailFile | undefined> =>
    this.readBundleDetailImage(destination, cancellation);
  @State @Watch('reportRoute') private tab: string = 'bundles';
  @State @Watch('reportRoute') private moreOpen: boolean = false;
  private readonly pageScroller: Scroller = new Scroller();
  /** 二级页自己的滚动器：与列表分开，滑入时是一个独立图层，且天然从顶部开始。 */
  private readonly detailScroller: Scroller = new Scroller();
  @State private settingsVisited: boolean = false;
  @State private basicScopes: string[] = [];
  @State private optionalNamespaces: string[] = [];
  @State @Watch('reportRoute') private componentDetail: boolean = false;
  @State private activeConfigRowId: string = '';
  @State private bundleConfigRows: string[] = [];
  @State private worktreeVisited: boolean = false;
  private pendingComponent: string = '';
  @State @Watch('reportRoute') private settingsDetail: string = '';
  @State private bundles: DesktopPluginRow[] = [];
  @State private plugins: DesktopPluginRow[] = [];
  /**
   * `bundles` 的按 id 索引（每次清单落地时重建）。
   *
   * 【为什么要一张表】卡片右侧开关需要的是「当前清单里这一行」，此前在 build 里用
   * `this.bundles.filter(...)` 现找：每张卡片每帧分配一个数组、再线性扫一遍全部包，
   * N 张卡片就是 O(N²)。清单刷新时已整体重建在 `acceptCatalog` 里，这里只做一次 O(N) 投影。
   */
  private bundleById: Map<string, DesktopPluginRow> = new Map<string, DesktopPluginRow>();
  /**
   * 运行条目的失败 id 集合（与 `plugins` 同一次投影）。
   *
   * 卡片状态此前对每个组件再扫一遍全部运行条目（`this.plugins.some(...)`），组件多时是
   * 「卡片 × 组件 × 条目」的三层现算；现在清单落地时一次收敛成 Set。
   */
  private failedEntryIds: Set<string> = new Set<string>();
  /**
   * `plugins` 的按 id 索引，按 `plugins` 数组身份惰性重建（`find` 首个匹配语义）。
   *
   * 【为什么缓存】运行时列表此前每行 `this.plugins.find(...)`：N 行一次构建就是 O(N²)。
   * 方法内仍然先读 `this.plugins`，保留 ArkUI 对清单状态的依赖登记——刷新后行组件拿到
   * 新的行对象，不会停在首次构建的快照。
   */
  private runtimeRowSource: DesktopPluginRow[] | undefined = undefined;
  private runtimeRowIndex: Map<string, DesktopPluginRow> = new Map<string, DesktopPluginRow>();
  /** `runtimeMatches()` 的结果按 `(plugins, runtimeFilter)` 身份缓存；一次构建里 ForEach 与空态判断各调一次。 */
  private runtimeMatchesSource: DesktopPluginRow[] | undefined = undefined;
  private runtimeMatchesFilter: string = '';
  private runtimeMatchRows: DesktopPluginRow[] = [];
  @State private runtimeFilter: string = '';
  @State private bundleCards: DesktopPluginCards = { mine: [], extensions: [], more: [] };
  /** 插件卡片（含右侧开关）整行悬停时的高亮归属：卡片与开关共用一块底色，不再各画各的。 */
  @State private hoveredBundleCard: string = '';
  @State private pressedPluginCard: string = '';
  /** 二级详情页导航栏的沉浸材质（带透明度的中性 tint，材质只在 Navigation 标题栏里出层）。 */
  private navMaterial?: SystemUiMaterial = undefined;
  @State private sources: DesktopMarketSource[] = [];
  @State private source: string = '';
  @State private marketSourcePickerOpen: boolean = false;
  private marketSourcePickerId: number = 0;
  private marketSourcePicker?: DesktopMarketSourcePicker;
  @State private marketSourceHintVisible: boolean = false;
  private marketSourceHovered: boolean = false;
  private marketSourceFocused: boolean = false;
  private marketSourceLabelWidth: number = 0;
  private marketSourceHintTimer: number = -1;
  @State private sourceInput: string = '';
  @State private sourcePath: string = '';
  @State private sourceRef: string = '';
  @State @Watch('sourceFailureChanged') private sourceFailure: ResourceStr = '';
  private marketSourceEditorComposing: boolean = false;
  private marketSourceCompositionEscapeTime: number | undefined = undefined;
  private addedSource: string = '';
  @State private editSources: boolean = false;
  @State private marketError: ResourceStr = '';
  /** True once the first `pluginMarket/listIndexes` read has settled (success or failure). */
  @State private marketSourcesLoaded: boolean = false;
  @State private marketQuery: DesktopMarketQuery = emptyDesktopMarketQuery();
  private marketSearchComposing: boolean = false;
  /** R51-7 F06：`:focus-within` 描边换 business-primary，状态必须是可观察的 @State 才会刷新边框。 */
  @State private marketSearchFocused: boolean = false;
  /** R51-7 F05：WebUI `Pill.interactive:hover`（非 active）叠 interactive-bg-hover；记录当前悬停分类 id。 */
  @State private marketCategoryHovered: string = '';
  /** 市场筛选/排序菜单独立键盘模态：仅按键进入，指针/触摸/选择/Esc 清 false；不复用二级弹层状态。 */
  @State private marketMenuKeyboard: boolean = false;
  @State private marketDeclarations: DesktopMarketDeclarations = readDesktopMarketDeclarations();
  @State private marketLoading: boolean = false;
  @State private marketMatched: boolean = false;
  @State @Watch('marketListErrorChanged') private marketListError: ResourceStr = '';
  /** WebUI `market-store.ts:166-168` listingFailure：'fetch' | 'invalid' | 'changed' | ''，供失败行与门禁判定分类。 */
  private marketListFailure: string = '';
  private marketRetryAppend: boolean = false;
  private marketRetryRefresh: boolean = false;
  private marketRetryCount: number = DESKTOP_MARKET_PAGE_SIZE;
  private marketRead: number = 0;
  private marketTextTimer: number = -1;
  private pendingMarketHandoffQuery?: string;
  private marketMetadata?: Object;
  @State private nextOffset: number = -1;
  @State private fetchedAt: number = 0;
  @State private market: Object[] = [];
  /**
   * 市场卡键里的「安装选项指纹」按条目名缓存，清单被替换时整体清空。
   *
   * 【为什么缓存】`marketCardKey` 每次渲染（以及 hover 铺底色）都会重建这个指纹，而指纹要
   * 展开该条目的全部版本、逐版做一次安装选择归一化再 JSON 序列化；一屏几十张卡就是每帧几十次
   * 全量展开。条目是整批替换的（`searchMarket` 赋值），缓存的生命周期与「同一份清单」一致，
   * 行为等价；缓存键带上当前索引源与可管理态，避免跨源 / 跨权限复用旧值。
   */
  private marketFingerprints: Map<string, string> = new Map<string, string>();
  /** 市场卡键按条目名缓存，清单整体替换 / 切源时与指纹一起清空（键里嵌了指纹与权限态）。 */
  private marketCardKeys: Map<string, string> = new Map<string, string>();
  /** 市场清单的按名索引（`find` 首个匹配语义），按 `market` 数组身份惰性重建。 */
  private marketNamedSource: Object[] | undefined = undefined;
  private marketNamedByName: Map<string, Object> = new Map<string, Object>();
  @State private marketDetail?: Object = undefined;
  @State private marketDetailSource: string = '';
  /**
   * R41-2：本次 PluginsPane 生命周期内是否进入过市场页签。
   * 首次进入且存在第三方贡献后挂载常驻 discover 槽宿主，此后切到其它页签只隐藏 / 停表不卸载；
   * 离开 PluginsPane（组件销毁）随之释放。零第三方永不挂保活宿主（0 WebView / 0 轮询）。
   */
  @State private marketSlotVisited: boolean = false;
  @State private marketDetailFocusGeneration: number = 0;
  // Entry whose version menu is currently open; used to explain a refresh that closed it.
  private marketVersionMenuOpen: string = '';
  private marketCardOrigin?: DesktopMarketCardReturn;
  private lastAnnounced: string = '';
  private marketInstallConfirmDialog: number = -1;
  private marketInstallConfirmOpening: boolean = false;
  private marketInstallFocusGeneration: number = 0;
  @State private status: ResourceStr = '';
  @State private statusDetail: string = '';
  @State private operationCompatibility?: DesktopPluginCompatibilityProblem = undefined;
  @State @Watch('catalogErrorChanged') private catalogError: ResourceStr = '';
  /** WebUI `manager-store.ts:432,1418,1541` highlight：安装成功 / 立即启用后的 2.4s 卡片高亮包名。 */
  @State private highlightName: string = '';
  /** WebUI `@keyframes dsh-plugin-highlight`：0–55% 满环，55–100% 淡出。 */
  @State private highlightFade: boolean = false;
  private highlightTimer: number = -1;
  private highlightFadeTimer: number = -1;
  /** WebUI `PluginManagerPage.tsx:1926-1930`：已有缓存列表后刷新失败，错误行改用 refreshError。 */
  @State private catalogRefreshFailed: boolean = false;
  @State private catalogLoaded: boolean = false;
  @State private catalogUnavailable: boolean = false;
  @State private catalogManageable: boolean = false;
  private catalogHost?: DesktopHostActions;
  @State @Watch('catalogBusyChanged') private catalogBusy: boolean = false;
  @State private paneWidth: number = 500;
  @State private busy: boolean = false;
  /** WebUI `EnableSwitch`：正在应用某一插件开关更改的包名（进行中圆点 + status 播报）。 */
  @State private applyingBundle: string = '';
  @State private primaryHover: string = '';
  /** 受控二级弹层：bindPopup(isShow) 由 onClick 打开，onStateChange / Esc / 选择显式收口。 */
  @State private pluginMenuOpen: boolean = false;
  /** 弹层独立键盘模态：仅按键进入，指针/触摸/关闭清 false；与鼠标 hover 分开控制填充。 */
  @State private pluginSecondaryMenuKeyboard: boolean = false;
  /** 弹层当前键盘焦点行 / 鼠标 hover 行（按稳定 row id 各自控制独立填充）。 */
  @State private pluginMenuFocusRow: string = '';
  @State private pluginMenuHoverRow: string = '';
  private pluginMenuFocusTimer: number = -1;
  private pluginMenuRevision: number = 0;
  /** Esc / PRESS_BACK 待回焦：弹层隐藏回调在下一帧把焦点还给触发钮（同本页市场来源菜单）。 */
  private pluginMenuReturnFocus: boolean = false;
  /** 作废尚未执行的下一帧回焦；指针/按键新操作、选择、重开、离开页面递增。 */
  private pluginMenuRefocusToken: number = 0;
  /** 触发器键盘激活键按下中：吞掉长按重复与 keyup 后系统合成的键盘 onClick。 */
  private pluginMenuTriggerKeyDown: boolean = false;
  /** 本轮打开后首焦落末项（触发器 ↑ 打开）；默认落首项。 */
  private pluginMenuOpenLast: boolean = false;
  @State private refreshHovered: boolean = false;
  @State private webActionHovered: boolean = false;
  @State private webActionTip: boolean = false;
  @State private infoHovered: boolean = false;
  @State private versionOwner: string = '';
  @State private versionChecking: boolean = false;
  @State private versions: DesktopPluginVersionEntry[] = [];
  @State private versionListed: boolean = false;
  @State private versionExpanded: boolean = false;
  @State private showPrereleases: boolean = false;
  @State private recommendedVersion: string = '';
  @State private versionStatus: ResourceStr = '';
  @State private versionFailureProblem: string = '';
  @State private versionFailureAttempts: DesktopPluginRegistryAttempt[] = [];
  @State private versionAttempts: DesktopPluginRegistryAttempt[] = [];
  @State private versionCheckedAt: number = 0;
  @State private pageInfoOpen: boolean = false;
  @State private versionInstalled: string = '';
  @State private versionOmitted: number = 0;
  @State private versionFallbackHintOpen: boolean = false;
  @State @Watch('versionScanStateChanged') private versionScanState: DesktopPluginVersionScanSnapshot =
    emptyDesktopPluginVersionScanSnapshot();
  private versionScan?: DesktopPluginVersionScan;
  private versionRead: number = 0;
  private versionProbe?: DesktopPluginVersionTarget;
  private versionRegistry?: string | null;
  private maintenanceDialog: number = -1;
  private maintenanceOpening: boolean = false;
  private registryUpdateTarget?: DesktopPluginRow;
  private marketUpdateTarget?: DesktopMarketUpdateRequest;
  private removalTarget?: DesktopPluginRow;
  private marketSourcesRead: number = 0;
  private marketSourcesDialog: number = -1;
  private marketSourcesOpening: boolean = false;
  private marketSourcesVersion: number = 0;
  private active: boolean = false;
  private refreshAgain: boolean = false;
  private basicRead: number = 0;
  private stopCatalog?: () => void;
  private stopAccounts?: () => void;
  private installDialog: number = -1;
  private installOpening: boolean = false;
  private installClosing: boolean = false;
  private installFocusGeneration: number = 0;
  private installRestoreFocus: boolean = false;
  private connectorDialog: number = -1;
  private connectorOpening: boolean = false;
  private connectorClosing: boolean = false;
  private activationBundle: string = '';
  /**
   * 最近一次启用成功的包：只用于 `plugins.bundle.activation` 的原版贡献面。
   * 与 `activationBundle`（原生自己的 voice / cua / connector 引导）分开 —— 原生引导
   * 每个包只弹一次就清空，而原版这个槽是"安装完成后的引导卡"，由第三方自己注册内容。
   */
  @State private slotActivationBundle: string = '';
  private activationShowing: string = '';
  private cuaActivationGeneration: number = 0;
  private voiceSetupGeneration: number = 0;
  private stopVoiceSetupFollow?: () => void;
  private voiceSetupTimer: number = -1;
  private settingsDetailFocusGeneration: number = 0;
  private settingsDetailFocusScope: string = '';
  private settingsDetailFocusReturn: boolean = false;
  private settingsDetailBackFocused: boolean = false;
  private bundleNavGeneration: number = 0;
  private bundleCardOrigin?: DesktopBundleCardReturn;
  private moreNavGeneration: number = 0;
  private moreOrigin?: DesktopMoreReturn;
  private componentFocusGeneration: number = 0;
  private componentCardOrigin?: DesktopComponentCardReturn;
  private worktreeBackFocused: boolean = false;
  private bundleToggleFocusId: string = '';
  // Explicit keyboard intent captured on the native switch before a refresh remounts it.
  private bundleToggleKeyFocusId: string = '';
  private bundleToggleFocusGeneration: number = 0;
  private pendingBundleToggleFocus?: DesktopBundleToggleFocusIntent;
  /**
   * WebUI 的 `@media (hover: hover)` 闸（原版每个列表行 hover 都套了这一层）。
   * 只有鼠标 / 触控板在场时才铺 hover 薄纱：触屏点完不会把上一次的行一直亮着。
   * 同一时刻只记一行，避免多行同时亮。
   */
  @State private hoverPointer: boolean = false;
  /**
   * 行级 hover 槽按表面分组钉住：运行时列表行 / 内置设置卡 / 发现市场卡各占一个槽。
   * 早先共用单值 `hoveredRowId`，子控件或另一表面 enter 会把当前行挤掉，快速划过时肉眼就是闪。
   * 槽只由行/卡容器自己的 onHover 写；离开整行时各自清零，子控件不参与行槽。
   */
  @State private hoveredRuntimeRow: string = '';
  @State private hoveredSettingsCard: string = '';
  @State private hoveredMarketCard: string = '';
  /**
   * R289 plugins.tab 目录状态（桥只上提同代完成态，含首次空数组）：
   * - `managerTabDirectoryEpoch < 0`：本会话尚未收到完成态目录（过渡仅暂显内置 Discover）；
   * - `>= 0`：已收到该 epoch 的完成态权威目录；`managerTabLedger` 为空即权威空目录。
   */
  @State private managerTabLedger: DesktopNativePluginManagerTab[] = [];
  @State private managerTabDirectoryEpoch: number = -1;
  /** 当前贡献页的原始 target id（映射页签键加 MANAGER_TAB_PAGE_PREFIX，避免与本地页签 id 冲突）。 */
  @State private managerTabTarget: string = '';
  /** 仅在没有可搭车 manager 槽时短暂挂载的一次性只读目录槽。 */
  @State private managerTabReadActive: boolean = false;
  private managerTabReadToken: number = 0;
  private managerTabReadTimer: number = -1;
  private managerTabReadKey: string = '';
  private managerTabSession: number = 0;
  private managerTabHost?: DesktopHostActions = undefined;
  /** R339：待恢复的第三方页签意图，仅 aboutToAppear 写入一次、由真实目录到达后消费一次；不落盘。 */
  private pendingContributedTab: string = '';
  /** R339：已上报/已知的工作台内存意图，用来避免重复空回调。 */
  private reportedContributedTab: string = '';
  private readonly onHoverPointer: (hover: boolean) => void = (hover: boolean): void => {
    // 指针在面板内移动会反复上报同一布尔值；无变化不写 @State，避免整页依赖方被标脏。
    if (this.hoverPointer !== hover) { this.hoverPointer = hover; }
  };

  aboutToAppear(): void {
    this.active = true;
    observeDesktopHoverPointer(this.onHoverPointer);
    this.navMaterial = actionButtonMaterial($r('app.color.desktop_plugin_nav_fill'));
    this.versionScanState = emptyDesktopPluginVersionScanSnapshot();
    const host = this.host;
    if (host !== undefined) {
      this.versionScan = new DesktopPluginVersionScan((name: string): Promise<RpcResult> =>
        host.call('pluginManager/listVersions', { 'name': name }), (snapshot: DesktopPluginVersionScanSnapshot): void => {
        if (this.active && this.host === host) { this.versionScanState = snapshot; }
      });
    }
    this.stopCatalog = this.installer.watchCatalog((): void => {
      this.consumeInstallHighlight();
      this.refresh();
    });
    this.stopAccounts = this.connectorAccounts.watch((): void => { this.updateActivation(); });
    this.refresh();
    this.applyRequestedLocation(this.restoreRoute() ?? this.requestedLocation);
    // R339：保留 R309 路由还原后，再首次读取一次同窗口同宿主的第三方页签意图，等真实目录到达再核对。
    this.reportedContributedTab = this.restoreContributedTab(this.host);
    this.pendingContributedTab = this.onBundleList() ? this.reportedContributedTab : '';
  }

  aboutToDisappear(): void {
    this.active = false;
    releaseDesktopHoverPointer(this.onHoverPointer);
    this.hoveredRuntimeRow = '';
    this.hoveredSettingsCard = '';
    this.hoveredMarketCard = '';
    this.hoveredBundleCard = '';
    this.pressedPluginCard = '';
    this.pendingContributedTab = '';
    this.reportedContributedTab = '';
    this.managerTabSession += 1;
    this.pluginSecondaryMenuInvalidate();
    if (this.pluginMenuOpen) { this.pluginMenuOpen = false; }
    this.stopManagerTabRead();
    this.retireBundleCardReturn();
    this.invalidateMoreReturn();
    this.invalidateMarketDetailFocus();
    clearTimeout(this.routeTimer);
    this.routeTimer = -1;
    clearTimeout(this.highlightTimer);
    this.highlightTimer = -1;
    clearTimeout(this.highlightFadeTimer);
    this.highlightFadeTimer = -1;
    this.highlightFade = false;
    this.highlightName = '';
    this.resetMarketSourceHint();
    this.cancelMarketSourcePicker();
    this.releaseMarketMenuKeyboard();
    if (this.marketInstallConfirmDialog >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.marketInstallConfirmDialog);
    }
    this.cuaActivationGeneration++;
    this.bundleDetails?.dispose();
    this.bundleDetails = undefined;
    this.bundleDetailHost = undefined;
    this.cancelMarketTextTimer();
    this.marketRead++;
    this.marketLoading = false;
    this.versionScan?.dispose();
    this.versionScan = undefined;
    this.stopCatalog?.();
    this.stopCatalog = undefined;
    this.stopAccounts?.();
    this.stopAccounts = undefined;
    this.closeInstall();
    this.closeConnectorDialog();
    this.closeMaintenance();
    this.closeMarketSources();
    this.stopVoiceSetup();
    this.pendingComponent = '';
    this.clearBundleConfigRows();
    this.activeConfigRowId = '';
    this.bundleConfigRows = [];
    this.componentDetail = false;
    this.worktreeVisited = false;
  }

  /** @Watch('requestedLocation')：后续显式路由始终按本次请求原样执行，不做“看起来已在当前页”的跳过。 */
  private requestedLocationChanged(): void {
    this.applyRequestedLocation(this.requestedLocation);
  }

  private applyRequestedLocation(location: DesktopPluginLocation): void {
    // R339：显式路由（含 aboutToAppear 后的首次装载，此时本地意图尚未读取）一律放弃待恢复的旧页签。
    this.reportContributedTab('');
    this.invalidateSettingsDetailFocus();
    this.invalidateMoreReturn();
    this.invalidateMarketDetailFocus();
    this.pendingMarketHandoffQuery = undefined;
    if (location.kind === 'package' || location.kind === 'row') {
      this.moreOpen = false;
      this.openBundle(location.name);
      if (location.kind === 'row') {
        this.pendingComponent = location.rowId;
        this.restoreRequestedComponent();
      }
      return;
    }
    this.closeBundle(false);
    this.marketDetail = undefined;
    this.moreOpen = location.kind === 'more';
    if (location.kind === 'market') {
      this.settingsDetail = '';
      this.showMarket(location.query);
      return;
    }
    this.tab = 'bundles';
    this.managerTabTarget = '';
    this.settingsDetail = location.kind === 'item' && PLUGIN_SETTINGS_SCOPES.includes(location.name) ? location.name : '';
  }

  private webPluginLocation(): DesktopPluginLocation {
    if (this.settingsDetail) { return { kind: 'item', name: this.settingsDetail, rowId: '' }; }
    if (this.detailName) {
      if (this.componentDetail) {
        const rowId = this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE ?
          WORKTREE_SETTINGS : this.activeConfigRowId;
        if (rowId.length === 0) { return { kind: 'package', name: this.detailName, rowId: '' }; }
        const bundle = this.bundles.find((item: DesktopPluginRow): boolean => item.id === this.detailName);
        const component = bundle?.components.find((item: DesktopPluginComponent): boolean => item.rowId === rowId);
        return { kind: 'row', name: this.detailName, rowId: rowId, entryId: component?.entryId };
      }
      return { kind: 'package', name: this.detailName, rowId: '' };
    }
    if (this.tab === 'market') {
      return { kind: 'market', name: '', rowId: '', query: this.marketQuery.text };
    }
    return { kind: this.moreOpen ? 'more' : 'list', name: '', rowId: '' };
  }

  /**
   * 列表 / 更多 / 包详情共用的「在 WebUI 打开」。
   * 位置由 webPluginLocation() 现算（list / more / market / package / row），原样交给 onWeb：
   * 原版插件页的 slot 注册（配置页、市场 tab、详情贡献）都挂在那条 DOM 路由上，
   * 任意未改动的第三方包都走同一个出口，原生不再按包名猜测有没有前端半区。
   */
  @Builder
  private WebActionTip() {
    Text($r('app.string.desktop_settings_open_web_label')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
      .fontColor($r('sys.color.font_primary')).padding({ left: 8, right: 8, top: 4, bottom: 4 })
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
      .borderRadius(Radius.S)
  }

  @Builder
  private WebCompatibilityAction() {
    // 原版之外的兼容动作：原位 32vp 真实图标钮（16 图标居中、圆角 md），不再占文字宽度挤掉刷新 / 添加。
    // 深浅主题用已有语义 token，hover / focus-visible 共用 surface_hover，focusBox 共享焦点环；
    // 标签移入无障碍名与 hover/focus 提示气泡，点击仍把当前位置原样交给 onWeb。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Stack() {
        Image($r('app.media.dsh_browser_globe_outline')).width(16).height(16).supportSvg2(true)
          .colorFilter(this.webActionHovered && !this.busy ? $r('app.color.desktop_surface_label_primary') :
            $r('app.color.desktop_surface_label_secondary'))
          .draggable(false).accessibilityLevel('no')
      }.width(PLUGIN_HEADER_ICON_BUTTON).height(PLUGIN_HEADER_ICON_BUTTON).alignContent(Alignment.Center)
    }
      .key(DESKTOP_PLUGIN_WEB_ACTION_ID).id(DESKTOP_PLUGIN_WEB_ACTION_ID)
      .width(PLUGIN_HEADER_ICON_BUTTON).height(PLUGIN_HEADER_ICON_BUTTON).padding(0).borderRadius(Radius.M)
      .backgroundColor(this.webActionHovered && !this.busy ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText($r('app.string.desktop_settings_open_web_label'))
      .enabled(!this.busy)
      .onHover((isHover: boolean): void => {
        this.webActionHovered = isHover && !this.busy;
        this.webActionTip = isHover && !this.busy;
      })
      .onFocus((): void => { this.webActionTip = true; })
      .onBlur((): void => { this.webActionTip = false; })
      .bindPopup(this.webActionTip && !this.busy, {
        builder: (): void => { this.WebActionTip() }, placement: Placement.Bottom, enableArrow: true, focusable: false, mask: false,
        autoCancel: true, radius: Radius.S, popupColor: $r('app.color.desktop_surface_layer2'),
        systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
        onStateChange: (event: PopupStateChangeParam): void => {
          if (!event.isVisible) { this.webActionTip = false; }
        }
      })
      .onClick((): void => { this.onWeb(this.webPluginLocation()); }).hoverEffect(HoverEffect.None)
  }

  private reportRoute(): void {
    if (this.pressedPluginCard !== '') { this.pressedPluginCard = ''; }
    if (!this.active || this.routeTimer !== -1) { return; }
    this.routeTimer = setTimeout((): void => {
      this.routeTimer = -1;
      if (this.active) {
        const location = this.webPluginLocation();
        location.query = undefined;
        this.onRouteChange(location);
      }
    }, 0);
  }

  private catalogLocaleChanged(): void {
    this.marketDeclarations = readDesktopMarketDeclarations(this.marketMetadata, this.marketLocale());
    this.syncBundleDocument();
    this.refresh();
  }

  private retireBundleCardReturn(): void {
    this.bundleNavGeneration++;
    this.componentFocusGeneration++;
    this.bundleCardOrigin = undefined;
    this.componentCardOrigin = undefined;
    this.worktreeBackFocused = false;
    this.clearBundleToggleFocusIntent();
  }

  private clearBundleToggleFocusIntent(): void {
    this.bundleToggleKeyFocusId = '';
    this.bundleToggleFocusGeneration++;
    this.pendingBundleToggleFocus = undefined;
  }

  private bundleCardId(rowId: string): string {
    return BUNDLE_CARD_ID_PREFIX + rowId;
  }

  private closeBundle(restoreMarket: boolean = true, cardOrigin?: DesktopBundleCardReturn): void {
    const origin = cardOrigin !== undefined && this.bundleCardReturnValid(cardOrigin) ? cardOrigin : undefined;
    this.retireBundleCardReturn();
    const returnToMarket = restoreMarket && this.bundleFromMarket;
    this.bundleFromMarket = false;
    if (origin !== undefined) {
      this.moreOpen = origin.moreOpen;
    } else if (!returnToMarket && !this.moreOpen &&
      this.bundleCards.more.some((row: DesktopPluginRow): boolean => row.id === this.detailName) &&
      !this.bundleCards.extensions.some((row: DesktopPluginRow): boolean => row.id === this.detailName)) {
      this.moreOpen = true;
    }
    this.bundleDetails?.close();
    this.detailName = '';
    this.bundleContributionScope = '';
    this.bundleContributionEpoch += 1;
    this.bundleContributionMask = DETAIL_MASK_ALL;
    this.bundleMaskScope = '';
    this.bundleMaskEpoch = -1;
    this.itemContributionScope = '';
    this.itemContributionEpoch += 1;
    this.itemContributionMask = DETAIL_MASK_ALL;
    this.itemMaskScope = '';
    this.itemMaskEpoch = -1;
    this.pendingComponent = '';
    this.clearBundleConfigRows();
    this.componentDetail = false;
    this.worktreeVisited = false;
    this.resetVersions();
    if (origin !== undefined) {
      this.restoreBundleCardList(origin, this.bundleNavGeneration, 0);
    } else {
      this.scrollToTop();
    }
    if (returnToMarket) { this.showMarket(); }
  }

  private openBundle(name: string, fromMarket: boolean = false): void {
    this.reportContributedTab('');
    this.invalidateMarketDetailFocus();
    this.retireBundleCardReturn();
    // 离开列表页：原版的启用引导卡不再有承载位置，收回这次激活的贡献目标。
    this.slotActivationBundle = '';
    this.invalidateSettingsDetailFocus();
    this.cuaActivationGeneration++;
    this.bundleFromMarket = fromMarket;
    this.tab = 'bundles';
    this.settingsDetail = '';
    this.itemContributionScope = '';
    this.itemContributionEpoch += 1;
    this.itemContributionMask = DETAIL_MASK_ALL;
    this.itemMaskScope = '';
    this.itemMaskEpoch = -1;
    this.bundleContributionScope = '';
    this.bundleContributionEpoch += 1;
    this.bundleContributionMask = DETAIL_MASK_ALL;
    this.bundleMaskScope = '';
    this.bundleMaskEpoch = -1;
    this.marketDetail = undefined;
    this.resetVersions();
    this.detailName = name;
    this.pendingComponent = '';
    this.clearBundleConfigRows();
    this.scrollToTop();
    this.componentDetail = false;
    this.worktreeVisited = false;
    this.syncBundleDocument();
    this.ensureDetailVersions();
  }

  private activateOnEnter(event: KeyEvent, activate: () => void): boolean {
    return desktopActivateOnEnter(event, activate);
  }

  private backFromBundleDetail(): void {
    this.closeBundle(true, this.bundleCardOrigin);
  }

  private bundlePageOffset(): number {
    try { return this.pageScroller.currentOffset().yOffset; } catch (_) { return 0; }
  }

  private bundleDetailOffset(): number {
    try { return this.detailScroller.currentOffset().yOffset; } catch (_) { return 0; }
  }

  private openBundleFromCard(row: DesktopPluginRow, group: 'mine' | 'extensions' | 'more'): void {
    const host = this.host;
    const yOffset = this.bundlePageOffset();
    const moreOpen = this.moreOpen;
    this.openBundle(row.id);
    if (!this.active || host === undefined || this.detailName !== row.id || this.bundleFromMarket) { return; }
    const generation = this.bundleNavGeneration;
    this.bundleCardOrigin = { host: host, group: group, moreOpen: moreOpen, rowId: row.id,
      yOffset: yOffset, generation: generation };
    this.requestBundleDetailBackFocus(host, row.id, generation, 0);
  }

  private requestBundleDetailBackFocus(host: DesktopHostActions, rowId: string, generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== host || this.bundleNavGeneration !== generation ||
        this.bundleCardOrigin?.generation !== generation || this.detailName !== rowId ||
        this.tab !== 'bundles' || this.componentDetail || this.bundleFromMarket) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(BUNDLE_DETAIL_BACK_ID);
      } catch (_) {
        if (attempt < 2) { this.requestBundleDetailBackFocus(host, rowId, generation, attempt + 1); }
      }
    }));
  }

  private bundleCardRowAvailable(origin: DesktopBundleCardReturn): boolean {
    const rows = origin.group === 'more' ? this.bundleCards.more :
      origin.group === 'extensions' ? this.bundleCards.extensions : this.bundleCards.mine;
    return rows.some((row: DesktopPluginRow): boolean => row.id === origin.rowId);
  }

  private bundleCardReturnValid(origin: DesktopBundleCardReturn): boolean {
    return this.active && this.host === origin.host && this.bundleNavGeneration === origin.generation &&
      this.detailName === origin.rowId && this.tab === 'bundles' && !this.componentDetail &&
      !this.bundleFromMarket && this.bundleCardRowAvailable(origin);
  }

  private restoreBundleCardList(origin: DesktopBundleCardReturn, generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== origin.host || this.bundleNavGeneration !== generation ||
        this.detailName !== '' || this.tab !== 'bundles' || this.componentDetail ||
        this.marketDetail !== undefined || this.settingsDetail !== '' ||
        this.moreOpen !== origin.moreOpen || !this.bundleCardRowAvailable(origin)) { return; }
      try {
        this.pageScroller.scrollTo({ xOffset: 0, yOffset: origin.yOffset, animation: false });
        this.getUIContext().getFocusController().requestFocus(this.bundleCardId(origin.rowId));
      } catch (_) {
        if (attempt < 2) { this.restoreBundleCardList(origin, generation, attempt + 1); }
      }
    }));
  }

  private invalidateMarketDetailFocus(): void {
    this.marketDetailFocusGeneration++;
    this.marketCardOrigin = undefined;
    this.marketVersionMenuOpen = '';
  }

  private marketDetailFocusValid(origin: DesktopMarketCardReturn, generation: number): boolean {
    return this.active && this.host === origin.host && this.marketDetailFocusGeneration === generation &&
      this.tab === 'market' && this.marketDetail !== undefined && this.marketDetailSource === origin.source &&
      getString(this.marketDetail, 'name') === origin.name;
  }

  private requestMarketDetailBackFocus(origin: DesktopMarketCardReturn, generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.marketDetailFocusValid(origin, generation)) { return; }
      if (!this.getUIContext().getFrameNodeById(DESKTOP_MARKET_DETAIL_BACK_ID)) {
        if (attempt < 2) { this.requestMarketDetailBackFocus(origin, generation, attempt + 1); }
        return;
      }
      try {
        this.getUIContext().getFocusController().requestFocus(DESKTOP_MARKET_DETAIL_BACK_ID);
      } catch (_) {
        if (attempt < 2) { this.requestMarketDetailBackFocus(origin, generation, attempt + 1); }
      }
    }));
  }

  private marketEntryAvailable(origin: DesktopMarketCardReturn): boolean {
    return this.market.some((entry: Object): boolean => getString(entry, 'name') === origin.name);
  }

  private restoreMarketCardList(origin: DesktopMarketCardReturn, generation: number, attempt: number,
    positioned: boolean = false): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== origin.host || this.marketDetailFocusGeneration !== generation ||
        this.tab !== 'market' || this.marketDetail !== undefined || this.detailName !== '' ||
        this.settingsDetail !== '' || this.source !== origin.source || !this.marketEntryAvailable(origin)) { return; }
      const id = this.marketEntryId(origin.name);
      if (!this.getUIContext().getFrameNodeById(id)) {
        if (attempt < 2) { this.restoreMarketCardList(origin, generation, attempt + 1, positioned); }
        return;
      }
      try {
        if (!positioned) {
          this.pageScroller.scrollTo({ xOffset: 0, yOffset: origin.yOffset, animation: false });
          this.restoreMarketCardList(origin, generation, 0, true);
          return;
        }
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {
        if (attempt < 2) { this.restoreMarketCardList(origin, generation, attempt + 1, positioned); }
      }
    }));
  }

  private openMarketDetail(entry: Object): void {
    const host = this.host;
    const source = this.source;
    const name = getString(entry, 'name') ?? '';
    const yOffset = this.bundlePageOffset();
    this.marketDetailFocusGeneration++;
    this.marketVersionMenuOpen = '';
    const generation = this.marketDetailFocusGeneration;
    this.marketCardOrigin = host !== undefined ?
      { host: host, source: source, name: name, yOffset: yOffset, generation: generation } : undefined;
    this.marketDetailSource = source;
    this.marketDetail = entry;
    this.scrollToTop();
    const origin = this.marketCardOrigin;
    if (origin !== undefined) { this.requestMarketDetailBackFocus(origin, generation, 0); }
  }

  private backFromMarketDetail(): void {
    const origin = this.marketCardOrigin;
    this.marketDetail = undefined;
    this.marketCardOrigin = undefined;
    if (origin !== undefined && this.active && this.host === origin.host &&
      this.marketDetailFocusGeneration === origin.generation && this.tab === 'market' &&
      this.source === origin.source) {
      this.restoreMarketCardList(origin, origin.generation, 0);
    }
  }

  private syncBundleDocument(): void {
    const host = this.host;
    if (!this.active || !this.detailName) { return; }
    if (host === undefined) {
      this.bundleDetails?.dispose();
      this.bundleDetails = undefined;
      this.bundleDetailHost = undefined;
      this.bundleDocument = emptyDesktopBundleDocument();
      return;
    }
    const row = this.bundles.find((entry: DesktopPluginRow): boolean => entry.id === this.detailName);
    if (row === undefined) { this.bundleDetails?.close(); return; }
    if (this.bundleDetails === undefined || this.bundleDetailHost !== host) {
      this.bundleDetails?.dispose();
      this.bundleDetailHost = host;
      this.bundleDetails = new DesktopPluginBundleDetailModel(
        (endpoint: string, body: Record<string, Object | null>): Promise<RpcResult> => host.call(endpoint, body),
        (document: DesktopBundleDocument): void => {
          if (this.active && this.host === host) { this.bundleDocument = document; }
        });
    }
    const language = desktopBundleDocumentLanguage(this.localePreference,
      i18n.System.getPreferredLanguageList().concat([i18n.System.getSystemLanguage()]));
    this.bundleDetails.open(row.id, row.version, language, row.availability === 'missing');
  }

  private async refresh(): Promise<boolean> {
    const host = this.host;
    if (!this.active) { return false; }
    if (host === undefined) { this.withdrawCatalog(); return false; }
    if (this.catalogBusy) { this.refreshAgain = true; return false; }
    if (this.catalogHost !== undefined && this.catalogHost !== host) {
      this.runtimeFilter = '';
      this.withdrawCatalog();
      this.catalogUnavailable = false;
    }
    this.catalogBusy = true;
    let loaded = false;
    try {
      do {
        this.refreshAgain = false;
        loaded = await this.loadCatalog(host);
      } while (this.active && this.host === host && this.refreshAgain);
    } finally {
      this.catalogBusy = false;
    }
    if (loaded && this.active && this.highlightName.length > 0) {
      // 等本次 ForEach 重建出目标卡片后再居中滚动（WebUI `scrollIntoView({block:'center'})`）。
      setTimeout((): void => { this.scrollToHighlightedCard(); }, 0);
    }
    return loaded;
  }

  private consumeInstallHighlight(): void {
    const name = this.installer.takeHighlight();
    if (name.length > 0) { this.showBundleHighlight(name); }
  }

  private showBundleHighlight(name: string): void {
    if (!this.active || name.length === 0) { return; }
    if (this.highlightTimer >= 0) { clearTimeout(this.highlightTimer); }
    if (this.highlightFadeTimer >= 0) { clearTimeout(this.highlightFadeTimer); }
    this.highlightFade = false;
    this.highlightName = name;
    // 2400ms 总时长中前 1320ms（55%）保持满环，之后 1080ms 淡出到透明。
    this.highlightFadeTimer = setTimeout((): void => {
      this.highlightFadeTimer = -1;
      if (!this.active || this.highlightName !== name) { return; }
      try {
        this.getUIContext().animateTo({ duration: 1080, curve: Curve.EaseOut }, (): void => {
          this.highlightFade = true;
        });
      } catch (_) {
        this.highlightFade = true;
      }
    }, 1320);
    this.highlightTimer = setTimeout((): void => {
      this.highlightTimer = -1;
      this.highlightName = '';
      this.highlightFade = false;
    }, BUNDLE_HIGHLIGHT_MS);
  }

  /** WebUI `PluginManagerPage.tsx:1665-1673`：高亮卡片滚到列表视口中部（行为等价，ArkUI 以 0ms 后测量矩形实现）。 */
  private scrollToHighlightedCard(): void {
    if (!this.active || this.highlightName.length === 0 || !this.onBundleList()) { return; }
    try {
      const ui = this.getUIContext();
      const components = ui.getComponentUtils();
      const viewport = components.getRectangleById(PLUGIN_PAGE_SCROLL_ID);
      const card = components.getRectangleById(this.bundleCardId(this.highlightName));
      if (viewport.size.height <= 0 || card.size.height <= 0) { return; }
      const delta = ui.px2vp(card.windowOffset.y + card.size.height / 2 -
        (viewport.windowOffset.y + viewport.size.height / 2));
      if (Math.abs(delta) < 1) { return; }
      const current = this.pageScroller.currentOffset().yOffset;
      this.pageScroller.scrollTo({ xOffset: 0, yOffset: Math.max(0, current + delta), animation: true });
    } catch (_) {}
  }

  /**
   * R20-A：刷新钮的读屏描述 / 进度文本。
   * 扫描中返回进度（与 accessibilityText 的进度同源）；读取插件阶段返回加载描述；
   * 空闲时不得再返回“刷新”，否则 accessibilityText 与 accessibilityDescription 会重复朗读。
   */
  private refreshDescription(): Resource {
    if (this.versionScanState.scanning) {
      return $r('app.string.desktop_plugin_updates_progress', String(this.versionScanState.completed),
        String(this.versionScanState.total));
    }
    return $r('app.string.desktop_plugin_loading_plugins');
  }

  private async refreshInstalledPlugins(): Promise<void> {
    const scan = this.versionScan;
    const onBundleList = this.onBundleList();
    this.connectorAccounts.reconnect();
    // 只有用户主动刷新才播报一次“正在读取插件…”，自动目录刷新 (watchCatalog) 不反复播。
    if (!this.catalogBusy && this.host !== undefined) {
      this.announceRefreshLoading = true;
      this.announce('catalog-busy', this.resourceText($r('app.string.desktop_plugin_loading_plugins')));
      this.announceRefreshLoading = false;
    }
    const loaded = await this.refresh();
    if (loaded && onBundleList && this.active && this.versionScan === scan) {
      await scan?.scan();
    }
  }

  private onBundleList(): boolean {
    return this.tab === 'bundles' && !this.moreOpen && !this.detailName && !this.settingsDetail && this.marketDetail === undefined;
  }

  /**
   * 是否有**已启用且文件可用**的第三方包可能注册 `plugins.*` 贡献。
   * 没有第三方贡献时连探测面都不挂：官方配置 / 市场全部原生即时可用，也不会常驻 WebView。
   * 停用或文件缺失（availability === 'missing'）的第三方包不会注册贡献，不能计入：
   * 否则只留停用/缺失包时每条详情仍会挂 1vp 探针空转 45s（R23-1）。
   * 有贡献才挂探测面，页面报 empty 后可选贡献位自己收起（见 DesktopPluginManagerSlot）。
   */
  private thirdPartyScanSource: DesktopPluginRow[] | undefined = undefined;
  private thirdPartyScanResult: boolean = false;

  private hasThirdPartyBundles(): boolean {
    if (this.thirdPartyScanSource === this.bundles) { return this.thirdPartyScanResult; }
    const found = this.bundles.some((row: DesktopPluginRow): boolean => !row.official && row.enabled &&
      row.availability !== 'missing');
    this.thirdPartyScanSource = this.bundles;
    this.thirdPartyScanResult = found;
    return found;
  }

  /**
   * 当前**确实探到贡献**的官方插件 item（scope）；空串 = 没有贡献，走 stock 原生层级。
   *
   * 不能再拿 `hasThirdPartyBundles()` 当开关：那只说明装了第三方包，不说明当前这一页
   * 有可见贡献。装了第三方包但本页无任何注册者时，带槽位的外层会多一层 0 高容器 /
   * 一道间距，真机标题与之后字段整块偏 -1 / -3px。只有 1vp 真实探针回报有贡献时才切换。
   */
  @State private itemContributionScope: string = '';

  /**
   * 贡献请求代次：每次切换详情 / 返回自增。
   *
   * 探针回调带着**发起请求时**的 (scope, epoch)，两者都对得上才采纳；否则迟到的旧页面
   * 报告会被当成新 item 的结论（上一版直接读 `this.settingsDetail`，正好踩这个坑）。
   */
  @State private itemContributionEpoch: number = 0;

  /**
   * 插件清单 / 贡献代号：目录签名变化（启用 / 停用 / 安装 / 升级 / 卸载）时推进。
   *
   * 透传给所有 `DesktopPluginManagerSlot` → `DesktopNativePluginSurface.pluginEpoch`：已挂载的
   * 原版槽位页面随新清单重载，贡献控件 / 引导 / 市场页签不再停留在旧状态；探针结论同时作废重探。
   */
  @State private slotPluginEpoch: number = 0;
  /** 上一次已接受的目录签名（只比较会影响槽位贡献的状态，普通刷新不抖动重载）。 */
  private slotCatalogSignature: string = '';
  /** 用户点刷新时置位：loading 播报只在手动刷新时播一次，避免自动目录刷新反复播报。 */
  private announceRefreshLoading: boolean = false;
  /** 版本扫描进度播报的节流档位（0 未播 / 1..3 四分位 / -1 复位）。 */
  private versionScanProgressBucket: number = -1;

  /**
   * R25-6：零第三方贡献时收起整页槽位的门控别名（与 R23-1 的 `hasThirdPartyBundles()` 同一口径：
   * 只认已启用且文件可用的第三方包）。供 Worktree 行配置这类「零第三方直接走原生兜底」的
   * 槽位使用；目录签名变化推进 `slotPluginEpoch` 后，页面原地重武装 / 重探。
   */
  private thirdPartySlotEnabled(): boolean {
    return this.hasThirdPartyBundles();
  }

  private itemHasContribution(scope: string): boolean {
    return scope.length > 0 && this.itemContributionScope === scope;
  }

  /**
   * R26-2：item 详情逐出口贡献掩码（bit0 item / bit1 actions / bit2 badge / bit3 section）。
   * 探针确认有贡献后由同拍快照回传；未回传 / 非法时保持 15（旧口径：四个槽位全挂）。
   * 空出口（掩码位为 0）不再拉起 1vp 空槽整页 WebView —— 旧行为要等 45s 超时才静默收起。
   */
  @State private itemContributionMask: number = DETAIL_MASK_ALL;
  /** 已收到掩码对应的探针请求（scope / epoch）；与当前请求不匹配时按 15 保守处理。 */
  private itemMaskScope: string = '';
  private itemMaskEpoch: number = -1;

  private itemSlotAllows(scope: string, bit: number): boolean {
    return this.itemHasContribution(scope) && (this.itemContributionMask & bit) !== 0;
  }

  /**
   * R26-2：item 探针掩码回报。只接受当前请求（scope / epoch 精确匹配）；先于高度回调到达，
   * 这样 `itemContributionScope` 翻转进有贡献布局时掩码已就位，不会先挂 4 个整页再收缩。
   */
  private acceptItemContributionMask(scope: string, epoch: number, mask: number): void {
    if (!this.active || scope.length === 0 || scope !== this.settingsDetail ||
      epoch !== this.itemContributionEpoch) { return; }
    const next: number = desktopDetailContributionMask(mask);
    this.itemMaskScope = scope;
    this.itemMaskEpoch = epoch;
    if (this.itemContributionMask !== next) { this.itemContributionMask = next; }
  }

  /**
   * R20-A：bundle 详情（actions / badge / section 三处贡献位）的合并探针结论。
   * 与 item 详情同一口径：先由单条 probeOnly 探针合并判定，确认有贡献后再挂三处真实槽位，
   * 探针随即卸载；切包 / 关闭详情时整轮作废（epoch 自增让迟到回报失效）。
   */
  @State private bundleContributionScope: string = '';
  @State private bundleContributionEpoch: number = 0;

  private bundleHasContribution(bundle: string): boolean {
    return bundle.length > 0 && this.bundleContributionScope === bundle;
  }

  /**
   * R26-2：bundle 详情逐出口贡献掩码（bit1 actions / bit2 badge / bit3 section）。
   * 与 item 同口径：未回传 / 非法时保持 15（旧口径：三处全挂）；空出口不再各起一份整页。
   */
  @State private bundleContributionMask: number = DETAIL_MASK_ALL;
  private bundleMaskScope: string = '';
  private bundleMaskEpoch: number = -1;

  private bundleSlotAllows(bundle: string, bit: number): boolean {
    return this.bundleHasContribution(bundle) && (this.bundleContributionMask & bit) !== 0;
  }

  private acceptBundleContributionMask(bundle: string, epoch: number, mask: number): void {
    if (!this.active || bundle.length === 0 || bundle !== this.detailName ||
      epoch !== this.bundleContributionEpoch) { return; }
    const next: number = desktopDetailContributionMask(mask);
    this.bundleMaskScope = bundle;
    this.bundleMaskEpoch = epoch;
    if (this.bundleContributionMask !== next) { this.bundleContributionMask = next; }
  }

  private bundleProbeRequest(): DesktopPluginItemProbeRequest {
    return { scope: this.detailName, epoch: this.bundleContributionEpoch };
  }

  private acceptBundleContribution(bundle: string, epoch: number, occupied: boolean): void {
    if (!this.active || bundle.length === 0 || bundle !== this.detailName ||
      epoch !== this.bundleContributionEpoch) { return; }
    if (occupied) {
      // R26-2：掩码随同拍快照先到；没收到匹配掩码（旧页面 / 未回传）时保守按 15 全挂。
      if (this.bundleMaskScope !== bundle || this.bundleMaskEpoch !== epoch) {
        this.bundleContributionMask = DETAIL_MASK_ALL;
      }
      if (this.bundleContributionScope !== bundle) { this.bundleContributionScope = bundle; }
    } else if (this.bundleContributionScope === bundle) {
      this.bundleContributionScope = '';
      this.bundleContributionMask = DETAIL_MASK_ALL;
      this.bundleMaskScope = '';
      this.bundleMaskEpoch = -1;
    }
  }

  /**
   * 通用行配置入口的当前授权：须为当前详情、第三方总门控打开、宿主可管理清单，
   * 且包确实已安装且文件可用。原版 configure 独立于 pkg.enabled（停用包仍可打开
   * 已注册的行配置），因此这里不按 bundle.enabled 拦截；Worktree 专用路径另判。
   */
  private bundleConfigRowAllowed(bundle: DesktopPluginRow): boolean {
    return this.active && this.canManageCatalog() && bundle.id === this.detailName &&
      this.hasThirdPartyBundles() && bundle.installed && bundle.availability !== 'missing';
  }

  /**
   * 统一校验原版明确注册的行 id：候选须在当前 bundle 组件里唯一出现、符合 id 形态、
   * 不是 Worktree 专用行且能生成精确的 `plugins.row.config` target。接收与渲染共用，
   * 点击时也用它按实时组件清单重新确认唯一性与当前授权。
   */
  private bundleConfigRowIds(bundle: DesktopPluginRow, candidates: string[]): string[] {
    if (candidates.length === 0) { return []; }
    const componentCounts = new Map<string, number>();
    for (const component of bundle.components) {
      const componentRowId = component.rowId;
      componentCounts.set(componentRowId, (componentCounts.get(componentRowId) ?? 0) + 1);
    }
    const next: string[] = [];
    const seen = new Set<string>();
    for (const rowId of candidates) {
      if (rowId.length === 0 || rowId === WORKTREE_SETTINGS || !BUNDLE_CONFIG_ROW_ID_PATTERN.test(rowId) ||
        seen.has(rowId)) { continue; }
      seen.add(rowId);
      if (componentCounts.get(rowId) !== 1) { continue; }
      const target: string = bundle.id + '#' + rowId;
      if (desktopPluginManagerSlotTarget(DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG, target) !== target) { continue; }
      next.push(rowId);
    }
    return next;
  }

  /** 第三方行配置清单：只接受当前详情、当前探针 epoch 与仍获授权的第三方包回报。 */
  private acceptBundleConfigRows(scope: string, epoch: number, rows: string): void {
    if (!this.active || scope.length === 0 || scope !== this.detailName ||
      epoch !== this.bundleContributionEpoch) { return; }
    const bundle = this.bundles.find((row: DesktopPluginRow): boolean => row.id === scope);
    if (bundle === undefined || !this.bundleConfigRowAllowed(bundle)) {
      this.clearBundleConfigRows();
      return;
    }
    const ids = this.parseBundleConfigRows(rows);
    if (ids === undefined) { return; }
    const next = this.bundleConfigRowIds(bundle, ids);
    if (next.length > 0 && this.pendingComponent.length > 0 && this.pendingComponent !== WORKTREE_SETTINGS &&
      !next.includes(this.pendingComponent)) {
      this.pendingComponent = '';
    }
    this.replaceBundleConfigRows(next);
    this.restoreRequestedComponent();
  }

  private parseBundleConfigRows(rows: string): string[] | undefined {
    if (rows.length === 0 || rows.length > BUNDLE_CONFIG_ROWS_MAX_CHARS) { return undefined; }
    const parsed: Object | undefined = parseJson(rows);
    if (parsed === undefined || !Array.isArray(parsed) || !isStringArray(parsed)) { return undefined; }
    const values: string[] = toStringArray(parsed);
    return values.length <= BUNDLE_CONFIG_ROWS_MAX_ROWS ? values : undefined;
  }

  private replaceBundleConfigRows(next: string[]): void {
    const current = this.bundleConfigRows;
    if (current.length === next.length) {
      let same = true;
      for (let i = 0; i < next.length; i++) {
        if (current[i] !== next[i]) { same = false; break; }
      }
      if (same) { return; }
    }
    this.bundleConfigRows = next;
    if (this.activeConfigRowId.length > 0 && !next.includes(this.activeConfigRowId)) {
      this.clearActiveBundleConfigRow();
    }
  }

  private bundleConfigRowConfigurable(bundle: DesktopPluginRow, rowId: string): boolean {
    if (rowId.length === 0 || !this.bundleConfigRowAllowed(bundle) || !this.bundleConfigRows.includes(rowId)) {
      return false;
    }
    const valid = this.bundleConfigRowIds(bundle, [rowId]);
    return valid.length === 1 && valid[0] === rowId;
  }

  private clearBundleConfigRows(): void {
    if (this.bundleConfigRows.length > 0) { this.bundleConfigRows = []; }
    this.clearActiveBundleConfigRow();
  }

  /** 只清理活动行状态并卸载其原生承载，不触发任何配置保存。 */
  private clearActiveBundleConfigRow(): void {
    if (this.activeConfigRowId.length === 0) { return; }
    this.activeConfigRowId = '';
    if (this.componentDetail && !this.worktreeVisited) {
      this.componentDetail = false;
      this.componentCardOrigin = undefined;
      this.worktreeBackFocused = false;
      this.componentFocusGeneration++;
    }
  }

  private activeConfigRowTarget(): string {
    return desktopPluginManagerSlotTarget(DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
      this.detailName + '#' + this.activeConfigRowId);
  }

  private activeConfigRowTitle(): string {
    const bundle = this.bundles.find((row: DesktopPluginRow): boolean => row.id === this.detailName);
    const component = bundle?.components.find((item: DesktopPluginComponent): boolean =>
      item.rowId === this.activeConfigRowId);
    return component === undefined || component.title.length === 0 ? this.activeConfigRowId : component.title;
  }

  /** 当前探针请求：scope 与 epoch 成对固定，作为探针 ForEach 的键。 */
  private itemProbeRequest(): DesktopPluginItemProbeRequest {
    return { scope: this.settingsDetail, epoch: this.itemContributionEpoch };
  }

  /** item 设置详情当前是否真正可见：与 build 中 BasicSettingsDetail 的挂载条件一致。 */
  private itemDetailVisible(scope: string): boolean {
    return this.active && scope.length > 0 && this.settingsDetail === scope && this.detailName === '' &&
      this.canManageCatalog();
  }

  /** bundle 详情概览当前是否真正可见：同一详情已打开且未进入组件配置子页。 */
  private bundleDetailVisible(bundle: string): boolean {
    return this.active && bundle.length > 0 && this.detailName === bundle && !this.componentDetail;
  }

  /**
   * 探针回报：按原始请求的 scope / epoch 校验，过期报告一律丢弃。
   *
   * occupied 是**当前 item 四个详情槽合并**后的结论（item / actions / badge / section 任一
   * 有真实贡献即 true），所以只注册 actions 或 badge 的包也能进入有贡献布局。
   * 进入有贡献分支后单槽（例如 section）空结果不再回调这里，其他槽的贡献不会被清掉。
   */
  private acceptItemContribution(scope: string, epoch: number, occupied: boolean): void {
    if (!this.active || scope.length === 0 || scope !== this.settingsDetail ||
      epoch !== this.itemContributionEpoch) { return; }
    if (occupied) {
      // R26-2：掩码随同拍快照先到；没收到匹配掩码（旧页面 / 未回传）时保守按 15 全挂。
      if (this.itemMaskScope !== scope || this.itemMaskEpoch !== epoch) {
        this.itemContributionMask = DETAIL_MASK_ALL;
      }
      if (this.itemContributionScope !== scope) { this.itemContributionScope = scope; }
    } else if (this.itemContributionScope === scope) {
      this.itemContributionScope = '';
      this.itemContributionMask = DETAIL_MASK_ALL;
      this.itemMaskScope = '';
      this.itemMaskEpoch = -1;
    }
  }

  /** 只把影响槽位贡献的状态计入签名：启用 / 安装 / 版本 / 可用性（不含瞬时 phase，避免启动期抖动重载）。 */
  private catalogSlotSignature(): string {
    const parts: string[] = [];
    for (const row of this.bundles) {
      parts.push('b:' + row.id + ':' + (row.enabled ? '1' : '0') + ':' + (row.installed ? '1' : '0') +
        ':' + row.version + ':' + row.availability + ':' + (row.hasError ? '1' : '0'));
    }
    for (const row of this.plugins) {
      parts.push('p:' + row.id + ':' + (row.enabled ? '1' : '0'));
    }
    return parts.join('|');
  }

  /** 插件清单变化：作废当前贡献结论并推进探针 epoch，旧页面迟到回报被 reject，探针重探。 */
  private invalidateContributionProbes(): void {
    this.itemContributionScope = '';
    this.itemContributionEpoch += 1;
    this.itemContributionMask = DETAIL_MASK_ALL;
    this.itemMaskScope = '';
    this.itemMaskEpoch = -1;
    this.bundleContributionScope = '';
    this.bundleContributionEpoch += 1;
    this.bundleContributionMask = DETAIL_MASK_ALL;
    this.bundleMaskScope = '';
    this.bundleMaskEpoch = -1;
    this.clearBundleConfigRows();
  }

  /** 目录被新清单替换且签名变化时推进槽位代号（首次装载只记录基线）。 */
  private syncSlotPluginEpoch(): void {
    const next: string = this.catalogSlotSignature();
    if (this.slotCatalogSignature.length > 0 && next !== this.slotCatalogSignature) {
      this.slotPluginEpoch += 1;
      this.invalidateManagerTabEpoch();
      this.invalidateContributionProbes();
    }
    this.slotCatalogSignature = next;
  }

  private showingMore(): boolean {
    return this.tab === 'bundles' && this.moreOpen && !this.detailName;
  }

  /**
   * R41-2：市场 discover 槽保活宿主是否挂载。
   * 仅当本次 Pane 生命周期内进入过市场且存在第三方贡献时挂载；零第三方保持原生 Discover 即时显示
   * （0 WebView / 0 轮询），不创建保活宿主。
   */
  private marketSlotKeepAlive(): boolean {
    return this.marketSlotVisited && this.hasThirdPartyBundles();
  }

  /**
   * R41-2：市场 discover 正文当前是否真正处于可见主视图（市场页签、非详情、非更深子页）。
   * 隐藏时宿主只切 Visibility / 摘焦点读屏命中并停表，绝不卸载 WebView、不写 enabled(false)。
   */
  private marketDiscoverActive(): boolean {
    return this.active && this.tab === 'market' && this.detailName.length === 0 &&
      !(this.settingsDetail.length > 0 && this.canManageCatalog()) &&
      this.marketDetail === undefined && !this.showingMore();
  }

  private invalidateMoreReturn(): void {
    this.moreNavGeneration++;
    this.moreOrigin = undefined;
  }

  private moreReturnValid(origin: DesktopMoreReturn, generation: number): boolean {
    return this.active && this.host === origin.host && this.moreNavGeneration === generation &&
      !this.moreOpen && this.tab === 'bundles' && this.detailName === '' &&
      this.settingsDetail === '' && this.marketDetail === undefined && this.bundleCards.more.length > 0;
  }

  private requestMoreBackFocus(host: DesktopHostActions, generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== host || this.moreNavGeneration !== generation ||
        !this.moreOpen || this.detailName !== '' || this.tab !== 'bundles') { return; }
      if (!this.getUIContext().getFrameNodeById(DESKTOP_PLUGIN_MORE_BACK_ID)) {
        if (attempt < 2) { this.requestMoreBackFocus(host, generation, attempt + 1); }
        return;
      }
      try {
        this.getUIContext().getFocusController().requestFocus(DESKTOP_PLUGIN_MORE_BACK_ID);
      } catch (_) {
        if (attempt < 2) { this.requestMoreBackFocus(host, generation, attempt + 1); }
      }
    }));
  }

  private restoreMoreEntry(origin: DesktopMoreReturn, generation: number, attempt: number,
    positioned: boolean = false): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.moreReturnValid(origin, generation)) { return; }
      if (!this.getUIContext().getFrameNodeById(DESKTOP_PLUGIN_SHOW_MORE_ID)) {
        if (attempt < 2) { this.restoreMoreEntry(origin, generation, attempt + 1, positioned); }
        return;
      }
      try {
        if (!positioned) {
          this.pageScroller.scrollTo({ xOffset: 0, yOffset: origin.yOffset, animation: false });
          this.restoreMoreEntry(origin, generation, 0, true);
          return;
        }
        this.getUIContext().getFocusController().requestFocus(DESKTOP_PLUGIN_SHOW_MORE_ID);
      } catch (_) {
        if (attempt < 2) { this.restoreMoreEntry(origin, generation, attempt + 1, positioned); }
      }
    }));
  }

  private showMore(open: boolean): void {
    if (!this.active || this.moreOpen === open) { return; }
    const host = this.host;
    if (open) {
      if (host !== undefined && !this.moreOpen && this.tab === 'bundles' && this.detailName === '' &&
        this.settingsDetail === '' && this.marketDetail === undefined) {
        const yOffset = this.bundlePageOffset();
        const generation = ++this.moreNavGeneration;
        this.moreOrigin = { host: host, yOffset: yOffset, generation: generation };
        this.moreOpen = true;
        this.scrollToTop();
        this.requestMoreBackFocus(host, generation, 0);
      } else {
        this.moreOpen = true;
        this.scrollToTop();
      }
      return;
    }
    const origin = this.moreOrigin;
    this.moreOrigin = undefined;
    this.moreOpen = false;
    if (origin !== undefined && this.moreReturnValid(origin, origin.generation)) {
      this.restoreMoreEntry(origin, origin.generation, 0);
    } else {
      this.scrollToTop();
    }
  }

  private scrollToTop(): void {
    // 【不要用 scrollEdge(Edge.Top)】它默认带动画：进二级页时列表会被"吸"着往上滚一段，
    // 看起来像打开后自己滚动。二级页要一打开就在顶部，所以直接无动画归零。
    try { this.pageScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false }); } catch (_) {}
  }

  private async loadBasicScopes(host: DesktopHostActions): Promise<void> {
    const read = ++this.basicRead;
    const result = await host.call(SETTINGS_DESCRIBE_ENDPOINT);
    if (this.active && this.host === host && this.canManageCatalog() && read === this.basicRead && result.ok) {
      this.basicScopes = desktopPluginConfigurationScopes(readDesktopPluginConfiguration(result.value).documents);
      this.optionalNamespaces = (getArray(result.value, 'namespaces') ?? [])
        .map((entry: Object): string => getString(entry, 'ns') ?? '')
        .filter((id: string): boolean => id === WORKTREE_SETTINGS || id === DESKTOP_TIMELINE_NS || id === DESKTOP_COT_TRANSLATION_NS);
      this.restoreRequestedComponent();
    }
  }

  private async loadCatalog(host: DesktopHostActions): Promise<boolean> {
    const market = this.loadMarketSources(host);
    try {
      const inventory = await host.call(PLUGIN_INVENTORY_ENDPOINT);
      if (!this.active || this.host !== host) { return false; }
      if (!inventory.ok) {
        this.catalogUnavailable = false;
        this.catalogError = this.problemOr(this.hostProblem(inventory), PLUGIN_INVENTORY_ENDPOINT);
        this.catalogRefreshFailed = this.catalogLoaded;
        return false;
      }
      if (getBoolean(inventory.value, 'managementAvailable') !== true) {
        this.withdrawCatalog();
        return false;
      }
      this.catalogHost = host;
      this.catalogManageable = true;
      this.catalogUnavailable = false;
      this.loadBasicScopes(host);
      const results = await Promise.all([host.call('pluginManager/listBundles'), host.call('pluginManager/listPlugins')]);
      if (!this.active || this.host !== host) { return false; }
      if (!results[0].ok || !results[1].ok) {
        const first = this.problemText(this.hostProblem(results[0]));
        this.catalogError = desktopPluginTextEmpty(first)
          ? this.problemOr(this.hostProblem(results[1]), 'pluginManager/listBundles') : first;
        this.catalogRefreshFailed = this.catalogLoaded;
        return false;
      }
      this.catalogError = '';
      this.catalogRefreshFailed = false;
      this.acceptCatalog(results[0], results[1]);
      return true;
    } finally {
      await market;
    }
  }

  private canManageCatalog(): boolean {
    return this.catalogManageable && this.host !== undefined && this.catalogHost === this.host;
  }

  private withdrawCatalog(): void {
    this.invalidateMarketDetailFocus();
    this.retireBundleCardReturn();
    this.invalidateMoreReturn();
    this.invalidateSettingsDetailFocus();
    this.catalogHost = undefined;
    this.catalogManageable = false;
    this.catalogUnavailable = true;
    this.catalogLoaded = false;
    this.catalogError = '';
    this.catalogRefreshFailed = false;
    this.basicRead++;
    this.basicScopes = [];
    this.optionalNamespaces = [];
    this.bundles = [];
    this.plugins = [];
    this.slotCatalogSignature = '';
    this.reportContributedTab('');
    this.managerTabSession += 1;
    this.resetManagerTabLedger();
    if (this.tab === 'contributed') {
      this.managerTabTarget = '';
      this.tab = 'bundles';
    }
    this.bundleById = new Map<string, DesktopPluginRow>();
    this.failedEntryIds = new Set<string>();
    this.clearBundleConfigRows();
    this.runtimeRowSource = undefined;
    this.runtimeRowIndex = new Map<string, DesktopPluginRow>();
    this.runtimeMatchesSource = undefined;
    this.runtimeMatchesFilter = '';
    this.runtimeMatchRows = [];
    this.bundleCards = { mine: [], extensions: [], more: [] };
    this.versionScan?.replaceTargets([]);
    if (this.detailName) { this.closeBundle(false); }
    this.settingsDetail = '';
    this.moreOpen = false;
    this.activationBundle = '';
    if (!this.installer.busy()) { this.closeInstall(); }
    if (this.maintenance.phase !== 'running') { this.closeMaintenance(); }
  }

  private acceptCatalog(bundles: RpcResult, plugins: RpcResult): void {
    this.catalogLoaded = true;
    const locale = this.localePreference === 'system' ? i18n.System.getSystemLanguage() : this.localePreference;
    this.bundles = pluginRows(bundles, true, locale);
    this.plugins = pluginRows(plugins, false, locale);
    this.syncSlotPluginEpoch();
    this.syncManagerTabsForCatalog();
    if (this.activeConfigRowId.length > 0) {
      const activeBundle = this.bundles.find((row: DesktopPluginRow): boolean => row.id === this.detailName);
      if (activeBundle === undefined || !this.bundleConfigRowConfigurable(activeBundle, this.activeConfigRowId)) {
        this.clearActiveBundleConfigRow();
      }
    }
    this.bundleById = new Map<string, DesktopPluginRow>();
    for (const row of this.bundles) { this.bundleById.set(row.id, row); }
    this.failedEntryIds = new Set<string>();
    for (const entry of this.plugins) {
      if (entry.phase === 'failed' && entry.id.length > 0) { this.failedEntryIds.add(entry.id); }
    }
    this.syncBundleDocument();
    this.bundleCards = this.projectBundleCards(this.bundles, this.plugins);
    this.versionScan?.replaceTargets(this.bundleCards.mine.filter((row: DesktopPluginRow): boolean => this.canCheckVersions(row))
      .map((row: DesktopPluginRow): DesktopPluginVersionTarget => ({
        name: row.id, version: row.version, update: row.update, source: row.source
      })));
    const checked = this.bundles.find((row: DesktopPluginRow): boolean => row.id === this.versionOwner);
    const cached = this.versionScan?.result(this.versionOwner);
    if (this.versionInstalled && (checked?.version !== this.versionInstalled || cached === undefined)) { this.resetVersions(); }
    this.ensureDetailVersions();
    this.restoreRequestedComponent();
    this.updateActivation();
    // mutate's refresh() can return false while a plugin-manager event holds catalogBusy,
    // so the final catalog may land here instead. Flush the toggle focus intent after render.
    const pendingToggle = this.pendingBundleToggleFocus;
    if (pendingToggle !== undefined) {
      pendingToggle.attempts = 0;
      this.restorePendingBundleToggleFocus(pendingToggle.generation);
    }
  }

  private async loadMarketSources(host: DesktopHostActions): Promise<void> {
    const version = ++this.marketSourcesRead;
    const result = await host.call('pluginMarket/listIndexes');
    if (!this.active || this.host !== host || version !== this.marketSourcesRead) { return; }
    this.marketError = this.problemText(this.hostProblem(result));
    this.marketSourcesLoaded = true;
    if (result.ok) {
      const sources: DesktopMarketSource[] = [];
      for (const item of desktopHostItems(result)) {
        const url = getString(item, 'url') ?? '';
        if (url.length > 0) {
          const hasTitle = getString(item, 'title') !== undefined || getRecord(item, 'title') !== undefined;
          sources.push({ url: url, title: hasTitle ? desktopLocalizedText(item, 'title', this.marketLocale()) : undefined,
            error: getString(item, 'error') ?? '' });
        }
      }
      this.sources = sources;
      if (this.addedSource && sources.some((row: DesktopMarketSource): boolean => row.url === this.addedSource)) {
        const added = this.addedSource;
        this.addedSource = '';
        this.selectMarketSource(added);
      } else if (!sources.some((row: DesktopMarketSource): boolean => row.url === this.source)) {
        this.selectMarketSource(sources[0]?.url ?? '');
      }
    }
  }

  private projectBundleCards(bundles: DesktopPluginRow[], plugins: DesktopPluginRow[]): DesktopPluginCards {
    const live = new Set<string>();
    for (const plugin of plugins) { if (plugin.enabled) { live.add(plugin.id); } }
    const byId = new Map<string, DesktopPluginRow>();
    const candidates: DesktopPluginListInput[] = [];
    for (const bundle of bundles) {
      if (byId.has(bundle.id)) { continue; }
      byId.set(bundle.id, bundle);
      candidates.push({ id: bundle.id, official: bundle.official, enabled: bundle.enabled, installed: bundle.installed,
        listedByDefault: bundle.listedByDefault, hasError: bundle.hasError,
        rowsRunning: bundle.components.some((component: DesktopPluginComponent): boolean => live.has(component.entryId)) });
    }
    const groups = desktopPluginList(candidates);
    return { mine: this.rowsById(groups.mine, byId), extensions: this.rowsById(groups.extensions, byId),
      more: this.rowsById(groups.more, byId) };
  }

  private rowsById(ids: string[], rows: Map<string, DesktopPluginRow>): DesktopPluginRow[] {
    const result: DesktopPluginRow[] = [];
    for (const id of ids) {
      const row = rows.get(id);
      if (row !== undefined) { result.push(row); }
    }
    return result;
  }

  private async saveSources(urls: string[], added: string = ''): Promise<void> {
    const host = this.host;
    if (host === undefined || !this.active || !this.editSources || this.busy || !desktopPluginTextEmpty(this.marketError)) { return; }
    this.busy = true;
    this.sourceFailure = '';
    try {
      const result = await host.call('pluginMarket/setIndexes', { 'urls': urls });
      if (!this.active || this.host !== host) { return; }
      if (!result.ok) {
        this.sourceFailure = this.sourceError(result, added);
        return;
      }
      if (added) {
        this.addedSource = added;
        this.sourceInput = '';
        this.sourcePath = '';
        this.sourceRef = '';
      }
      await this.loadMarketSources(host);
    } catch (_) {
      if (this.active && this.host === host) {
        this.sourceFailure = $r('app.string.desktop_plugin_discover_source_failed');
      }
    } finally {
      if (this.active && this.host === host) { this.busy = false; }
    }
  }

  private sourceError(result: RpcResult, added: string): Resource {
    switch (result.error?.code) {
      case 'plugin-market/settings-unavailable': return $r('app.string.desktop_plugin_discover_source_unavailable');
      case 'plugin-market/invalid-index-url':
        if (getString(parseJson(result.error?.details ?? ''), 'reason') === 'duplicate') {
          return $r('app.string.desktop_plugin_discover_source_duplicate');
        }
        return isDesktopMarketGitSource(this.sourceInput) && added ? $r('app.string.desktop_plugin_discover_source_invalid_git') :
          $r('app.string.desktop_plugin_discover_source_invalid');
      default: return $r('app.string.desktop_plugin_discover_source_failed');
    }
  }

  private removeSource(url: string): void {
    if (!this.sources.some((row: DesktopMarketSource): boolean => row.url === url)) { return; }
    this.saveSources(this.sources.filter((row: DesktopMarketSource): boolean => row.url !== url)
      .map((row: DesktopMarketSource): string => row.url));
  }

  private async openMarketSources(): Promise<void> {
    if (!this.active || this.tab !== 'market' || this.busy || !desktopPluginTextEmpty(this.marketError) || this.marketSourcesOpening ||
      this.marketSourcesDialog >= 0) { return; }
    const version = ++this.marketSourcesVersion;
    this.marketSourcesOpening = true;
    this.editSources = true;
    this.sourceFailure = '';
    const prompt = this.getUIContext().getPromptAction();
    let disappeared = false;
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.MarketSourcesDialog(version); },
        alignment: DialogAlignment.Center, width: Math.max(240, Math.min(480, this.paneWidth - 32)),
        isModal: true, autoCancel: true, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => {
          this.dismissMarketSources(version);
          action.dismiss();
        },
        onDidDisappear: (): void => {
          disappeared = true;
          if (version === this.marketSourcesVersion) {
            this.marketSourcesDialog = -1;
            this.dismissMarketSources(version);
          }
        } });
      if (!disappeared) {
        this.marketSourcesDialog = id;
        if (!this.active || !this.editSources) { this.closeMarketSources(); }
      }
    } catch (_) {
      this.dismissMarketSources(version);
      if (this.active) { prompt.showToast({ message: $r('app.string.desktop_plugin_discover_sources_open_failed') }); }
    } finally {
      this.marketSourcesOpening = false;
    }
  }

  private dismissMarketSources(version: number): void {
    if (version !== this.marketSourcesVersion) { return; }
    this.editSources = false;
    this.sourceFailure = '';
    this.marketSourceEditorComposing = false;
    this.marketSourceCompositionEscapeTime = undefined;
  }

  private closeMarketSources(): void {
    this.dismissMarketSources(this.marketSourcesVersion);
    if (this.marketSourcesDialog >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.marketSourcesDialog);
    }
  }

  private marketSourcesDialogEscape(event: KeyEvent, version: number): boolean {
    if (version !== this.marketSourcesVersion || !this.editSources || event.keyCode !== KeyCode.KEYCODE_ESCAPE) {
      return false;
    }
    if (!this.plainMarketSourceKey(event)) { return false; }
    // The IME can clear preview text before this same key reaches the dialog.
    if (this.marketSourceEditorComposing) { this.marketSourceCompositionEscapeTime = event.timestamp; }
    if (this.marketSourceCompositionEscapeTime === event.timestamp) { return false; }
    event.stopPropagation();
    this.closeMarketSources();
    return true;
  }

  private addSource(): void {
    if (!this.active || !this.editSources || this.busy || !desktopPluginTextEmpty(this.marketError)) { return; }
    const source = desktopMarketIndexSource(this.sourceInput, this.sourcePath, this.sourceRef);
    if (source === undefined) {
      this.sourceFailure = isDesktopMarketGitSource(this.sourceInput) || this.sourceInput.trim().startsWith('git+') ?
        $r('app.string.desktop_plugin_discover_source_invalid_git') : $r('app.string.desktop_plugin_discover_source_invalid');
      return;
    }
    if (this.sources.some((row: DesktopMarketSource): boolean => row.url === source)) {
      this.sourceFailure = $r('app.string.desktop_plugin_discover_source_duplicate');
      return;
    }
    this.saveSources([...this.sources.map((row: DesktopMarketSource): string => row.url), source], source);
  }

  private marketLocale(): string {
    return (this.localePreference === 'system' ? i18n.System.getSystemLanguage() : this.localePreference).replace(/_/g, '-');
  }

  private cancelMarketTextTimer(): void {
    if (this.marketTextTimer !== -1) { clearTimeout(this.marketTextTimer); }
    this.marketTextTimer = -1;
  }

  /** 顶部页签条显示范围：主页 / 运行中 / 配置 / 发现（含市场条目详情）/ 贡献页；更多页、包详情、设置子详情仍用各自导航。 */
  private pluginPageTabsVisible(): boolean {
    return !this.showingMore() && !this.detailName && !this.settingsDetail;
  }

  private managerTabPageId(target: string): string {
    return MANAGER_TAB_PAGE_PREFIX + target;
  }

  private managerTabTargetFromPageId(id: string): string {
    if (!id.startsWith(MANAGER_TAB_PAGE_PREFIX)) { return ''; }
    return id.substring(MANAGER_TAB_PAGE_PREFIX.length);
  }

  /**
   * 只兜底原版本地路由字 `installed` 与畸形 id；`market` / `bundles` / `entries` / `settings`
   * 都是合法贡献 id，必须放行并走 `manager-tab:` 映射命名空间，不能拿本地旧页签名误伤。
   */
  private managerTabReserved(id: string): boolean {
    return id.length === 0 || id !== id.trim() || id === 'installed';
  }

  private cleanManagerTabs(tabs: DesktopNativePluginManagerTab[]): DesktopNativePluginManagerTab[] {
    const result: DesktopNativePluginManagerTab[] = [];
    for (let index = 0; index < tabs.length && result.length < 32; index++) {
      const entry = tabs[index];
      if (entry === undefined) { continue; }
      const id: string = entry.id;
      if (this.managerTabReserved(id)) { continue; }
      if (result.some((row: DesktopNativePluginManagerTab): boolean => row.id === id)) { continue; }
      const label: string = entry.label.length > 0 ? entry.label : id;
      result.push({ id: id, label: label });
    }
    return result;
  }

  private ledgerHasTarget(tabs: DesktopNativePluginManagerTab[], target: string): boolean {
    for (let index = 0; index < tabs.length; index++) {
      if (tabs[index].id === target) { return true; }
    }
    return false;
  }

  /** 顶部分段页签的选中项：运行中 / 配置是「已安装」下的二级入口，不占原版顶层页签名额。 */
  private pluginPageSelectedId(): string {
    if (this.tab === 'market') { return 'market'; }
    if (this.tab === 'contributed' && this.managerTabTarget.length > 0 &&
      this.ledgerHasTarget(this.managerTabLedger, this.managerTabTarget)) {
      return this.managerTabPageId(this.managerTabTarget);
    }
    return 'bundles';
  }

  /**
   * 真实 contributions：
   * - 零第三方或本会话尚未拿到权威目录（初始过渡）：暂显内置 Discover（仅此原生入口用资源字）；
   * - 已拿到权威空目录：只留「已安装」，不再用资源字兜出一个已被注销的 Discover；
   * - 非空真实目录：严格按注册顺序，只有原版 id `discover` 映射本机发现；其余（含 market /
   *   bundles / entries / settings）原样走 manager-tab: 前缀与 Slot，标题只用回调里的真实 label。
   */
  private contributedPageTabs(): DesktopPluginPageTab[] {
    const tabs: DesktopPluginPageTab[] = [];
    if (!this.hasThirdPartyBundles() || this.managerTabDirectoryEpoch < 0) {
      tabs.push({ id: 'market', label: $r('app.string.desktop_plugin_list_market') });
      return tabs;
    }
    for (let index = 0; index < this.managerTabLedger.length; index++) {
      const entry = this.managerTabLedger[index];
      if (entry.id === 'discover') {
        if (!tabs.some((tab: DesktopPluginPageTab): boolean => tab.id === 'market')) {
          tabs.push({ id: 'market', label: entry.label });
        }
      } else {
        tabs.push({ id: this.managerTabPageId(entry.id), label: entry.label });
      }
    }
    return tabs;
  }

  private pluginPageTabs(): DesktopPluginPageTab[] {
    const tabs: DesktopPluginPageTab[] = [{ id: 'bundles', label: $r('app.string.desktop_plugin_list_tab') }];
    const contributed = this.contributedPageTabs();
    for (let index = 0; index < contributed.length; index++) { tabs.push(contributed[index]); }
    return tabs;
  }

  /** 原版 contributions 为空时隐藏仅剩「已安装」的单段条；运行中 / 配置二级页保留它作为返回入口。 */
  private pluginPageTabsShown(): boolean {
    return this.hasContributedPageTabs() || this.tab === 'entries' || this.tab === 'settings';
  }

  /** 是否存在真实目录贡献页签；二级「…」菜单位置与页签行尾菜单只按它决定。判定无数组分配，供每次重绘直接调用。 */
  private hasContributedPageTabs(): boolean {
    if (!this.hasThirdPartyBundles() || this.managerTabDirectoryEpoch < 0) { return true; }
    return this.managerTabLedger.length > 0;
  }

  /** 页签视口可用宽：内容列宽扣除同行幽灵更多菜单（及忙态 spinner）与间距；多页签内部自行横向滚动。 */
  private pluginPageContentWidth(): number {
    return Math.max(1, Math.min(PLUGIN_CONTENT_MAX_WIDTH, this.paneWidth - this.pageInset() * 2));
  }

  private pluginTabTrackWidth(): number {
    const contentWidth = this.pluginPageContentWidth();
    const busyWidth = this.busy ? 24 + PLUGIN_PAGE_MENU_GAP : 0;
    return Math.max(1, contentWidth - PLUGIN_PAGE_MENU_WIDTH - PLUGIN_PAGE_MENU_GAP - busyWidth);
  }

  /** 复用槽位时回调本身不会重建。保留挂载时的宿主和会话，目录代号由通过本轮校验的槽位提供。 */
  private managerTabsSink(): (tabs: DesktopNativePluginManagerTab[], epoch: number) => void {
    const host = this.host;
    const session = this.managerTabSession;
    return (tabs: DesktopNativePluginManagerTab[], epoch: number): void => {
      this.acceptManagerTabs(tabs, host, epoch, session, 0);
    };
  }

  private managerTabsReadSink(): (tabs: DesktopNativePluginManagerTab[]) => void {
    const host = this.host;
    const epoch = this.slotPluginEpoch;
    const session = this.managerTabSession;
    const token = this.managerTabReadToken;
    return (tabs: DesktopNativePluginManagerTab[]): void => {
      this.acceptManagerTabs(tabs, host, epoch, session, token);
    };
  }

  /** 当前页是否已有真实 manager 槽可顺带上提目录（不新增 WebView）。 */
  private managerTabsPiggybackActive(): boolean {
    if (!this.active || !this.hasThirdPartyBundles() || !this.canManageCatalog() ||
      this.surfaceUrl.length === 0 || !this.pluginPageTabsVisible()) { return false; }
    if (this.tab === 'bundles') {
      return this.catalogLoaded && desktopPluginTextEmpty(this.catalogError) && !this.busy;
    }
    if (this.tab === 'market') {
      return this.marketSlotKeepAlive() && this.marketDiscoverActive();
    }
    if (this.tab === 'contributed') {
      return this.managerTabTarget.length > 0;
    }
    return false;
  }

  private syncManagerTabsHostBinding(): void {
    if (this.host === undefined) {
      this.pendingContributedTab = '';
      this.reportedContributedTab = '';
      return;
    }
    if (this.managerTabHost === this.host) { return; }
    const hadHost = this.managerTabHost !== undefined;
    this.managerTabHost = this.host;
    this.managerTabSession += 1;
    this.resetManagerTabLedger();
    if (hadHost) {
      // R339：换宿主作废旧宿主的页签意图（首次绑定宿主不清本面板刚读取的恢复目标）。
      const hadIntent = this.pendingContributedTab.length > 0 || this.reportedContributedTab.length > 0;
      this.pendingContributedTab = '';
      this.reportedContributedTab = '';
      if (hadIntent) { this.onContributedTabChange(this.host, ''); }
      if (this.tab === 'contributed') { this.fallbackFromManagerTab(); }
    }
  }

  private resetManagerTabLedger(): void {
    this.stopManagerTabRead();
    this.managerTabLedger = [];
    this.managerTabDirectoryEpoch = -1;
    this.managerTabReadKey = '';
  }

  private invalidateManagerTabEpoch(): void {
    this.stopManagerTabRead();
    this.managerTabReadKey = '';
  }

  private syncManagerTabsForCatalog(): void {
    this.syncManagerTabsHostBinding();
    if (!this.hasThirdPartyBundles()) {
      // R339：真实目录撤销 / 卸载后不留恢复意图，之后重现也不得自动重开旧页签。
      this.reportContributedTab('');
      this.resetManagerTabLedger();
      if (this.tab === 'contributed') { this.fallbackFromManagerTab(); }
      return;
    }
    this.maybeStartManagerTabRead();
  }

  private stopManagerTabRead(): void {
    if (this.managerTabReadTimer !== -1) {
      clearTimeout(this.managerTabReadTimer);
      this.managerTabReadTimer = -1;
    }
    this.managerTabReadToken += 1;
    if (this.managerTabReadActive) { this.managerTabReadActive = false; }
  }

  private startManagerTabRead(): void {
    this.stopManagerTabRead();
    const token = this.managerTabReadToken;
    this.managerTabReadActive = true;
    this.managerTabReadTimer = setTimeout((): void => {
      this.managerTabReadTimer = -1;
      if (!this.managerTabReadActive || token !== this.managerTabReadToken) { return; }
      // 超时只卸一次性槽并作废迟到回调；同一 session+epoch 不再重试，避免常驻探针。
      this.managerTabReadToken += 1;
      this.managerTabReadActive = false;
    }, MANAGER_TAB_READ_TIMEOUT_MS);
  }

  private maybeStartManagerTabRead(): void {
    if (!this.active || !this.hasThirdPartyBundles() || !this.canManageCatalog() ||
      this.surfaceUrl.length === 0 || !this.pluginPageTabsVisible()) {
      if (this.managerTabReadActive) { this.stopManagerTabRead(); }
      return;
    }
    if (this.managerTabDirectoryEpoch === this.slotPluginEpoch) {
      if (this.managerTabReadActive) { this.stopManagerTabRead(); }
      return;
    }
    // bundles 页由既有 CONTROL/cards 槽搭车回报；加载/忙碌/错误期间不复用额外 WebView。
    if (this.tab === 'bundles') {
      if (this.managerTabReadActive) { this.stopManagerTabRead(); }
      return;
    }
    if (this.managerTabReadActive) {
      if (this.managerTabsPiggybackActive()) { this.stopManagerTabRead(); }
      return;
    }
    if (this.managerTabsPiggybackActive()) { return; }
    const key = this.managerTabSession + ':' + this.slotPluginEpoch;
    if (this.managerTabReadKey === key) { return; }
    this.managerTabReadKey = key;
    this.startManagerTabRead();
  }

  private managerSurfaceChanged(): void {
    if (!this.active) { return; }
    this.maybeStartManagerTabRead();
  }

  /** 桥只上提同代完成态目录（含首次空数组）：校验通过后立即替换，同一 epoch 直接刷新/清理。 */
  private acceptManagerTabs(tabs: DesktopNativePluginManagerTab[], host: DesktopHostActions | undefined,
    epoch: number, session: number, readToken: number): void {
    if (!this.active || host === undefined || this.host !== host || session !== this.managerTabSession ||
      epoch !== this.slotPluginEpoch) { return; }
    if (readToken !== 0 && (!this.managerTabReadActive || readToken !== this.managerTabReadToken)) { return; }
    if (readToken !== 0) { this.stopManagerTabRead(); }
    if (!this.hasThirdPartyBundles()) { return; }
    const clean = this.cleanManagerTabs(tabs);
    this.managerTabLedger = clean;
    this.managerTabDirectoryEpoch = epoch;
    // R339：只在通过全部同代校验后的真实目录上，一次性核对并恢复第三方页签；不经过 busy 防误切。
    const restoreTarget = this.pendingContributedTab;
    this.pendingContributedTab = '';
    if (restoreTarget.length > 0) {
      if (this.onBundleList() && this.ledgerHasTarget(clean, restoreTarget)) {
        this.showManagerTab(restoreTarget);
        return;
      }
      this.reportedContributedTab = restoreTarget;
      this.reportContributedTab('');
    }
    if ((this.tab === 'contributed' && this.managerTabTarget.length > 0 &&
      !this.ledgerHasTarget(clean, this.managerTabTarget)) ||
      (this.tab === 'market' && !this.ledgerHasTarget(clean, 'discover'))) {
      this.fallbackFromManagerTab();
    }
  }

  private fallbackFromManagerTab(): void {
    this.reportContributedTab('');
    this.marketDetail = undefined;
    this.marketDetailSource = '';
    this.invalidateMarketDetailFocus();
    this.settingsDetail = '';
    this.managerTabTarget = '';
    this.moreOpen = false;
    this.tab = 'bundles';
    this.scrollToTop();
    this.maybeStartManagerTabRead();
  }

  /**
   * 顶部分段页签切换。忙态沿用旧页签下拉的防误切；切离发现（含市场条目详情）时清掉详情，
   * 并让旧的详情回焦 generation 失效，避免迟到回调把焦点抢回已卸载的页面。
   */
  private selectPrimaryTab(id: string): void {
    if (this.busy) { return; }
    const selectedId = this.tab === 'contributed' ? this.pluginPageSelectedId() : this.tab;
    if (id === selectedId) {
      // 用户抢先点了当前已高亮的「已安装」：放弃尚未到达的目录恢复，迟到目录不得再抢回旧页签。
      if (this.pendingContributedTab.length > 0) { this.reportContributedTab(''); }
      return;
    }
    if (id === 'market') {
      this.showMarket();
      this.scrollToTop();
      return;
    }
    if (id === 'bundles') {
      this.reportContributedTab('');
      this.marketDetail = undefined;
      this.marketDetailSource = '';
      this.invalidateMarketDetailFocus();
      this.settingsDetail = '';
      this.managerTabTarget = '';
      this.tab = 'bundles';
      this.scrollToTop();
      this.maybeStartManagerTabRead();
      return;
    }
    const target = this.managerTabTargetFromPageId(id);
    if (target.length === 0 || !this.ledgerHasTarget(this.managerTabLedger, target)) { return; }
    this.showManagerTab(target);
  }

  /** R339：第三方贡献页签的共用切换入口；用户选择记意图，真实目录恢复也走这里但不被 busy 拦住。 */
  private showManagerTab(target: string): void {
    this.marketDetail = undefined;
    this.marketDetailSource = '';
    this.invalidateMarketDetailFocus();
    this.settingsDetail = '';
    this.managerTabTarget = target;
    this.tab = 'contributed';
    this.reportContributedTab(target);
    this.scrollToTop();
    this.maybeStartManagerTabRead();
  }

  /** 消费本面板待恢复目标并回报当前页签意图；目标未变化时不重复回调（含空回调）。 */
  private reportContributedTab(target: string): void {
    this.pendingContributedTab = '';
    if (target === this.reportedContributedTab) { return; }
    this.reportedContributedTab = target;
    if (this.host !== undefined) { this.onContributedTabChange(this.host, target); }
  }

  /** 运行中的插件 / 插件配置：独立二级菜单入口（不伪装成顶层贡献页签）；从发现或市场详情离开时同口径清理。 */
  private selectSecondaryPage(tab: string): void {
    if (this.busy || (tab !== 'entries' && tab !== 'settings')) { return; }
    this.reportContributedTab('');
    if (this.tab === tab) { this.scrollToTop(); return; }
    this.marketDetail = undefined;
    this.marketDetailSource = '';
    this.invalidateMarketDetailFocus();
    this.settingsDetail = '';
    this.managerTabTarget = '';
    if (tab === 'settings') { this.settingsVisited = true; }
    this.tab = tab;
    this.scrollToTop();
    this.maybeStartManagerTabRead();
  }

  private showMarket(query?: string): void {
    this.reportContributedTab('');
    this.invalidateMoreReturn();
    this.invalidateMarketDetailFocus();
    // R41-2：首次进入市场后，有第三方时 discover 槽在本 Pane 生命周期内保活（切页签只隐藏 / 停表）。
    this.marketSlotVisited = true;
    this.tab = 'market';
    this.managerTabTarget = '';
    this.maybeStartManagerTabRead();
    if (query !== undefined) {
      if (!this.source) {
        this.pendingMarketHandoffQuery = query;
        this.marketQuery = desktopMarketQueryWithText(this.marketQuery, query);
        return;
      }
      if (query !== this.marketQuery.text) {
        this.changeMarketQuery(desktopMarketQueryWithText(this.marketQuery, query));
        return;
      }
    }
    if (this.source && !this.marketMatched && !this.marketLoading && this.marketTextTimer === -1) {
      this.searchMarket(false);
    }
  }

  private selectMarketSource(source: string): void {
    if (this.source === source) { return; }
    this.invalidateMarketDetailFocus();
    this.cancelMarketTextTimer();
    this.marketRead++;
    this.source = source;
    const query = emptyDesktopMarketQuery();
    const pending = this.pendingMarketHandoffQuery;
    this.marketQuery = source && pending !== undefined ? desktopMarketQueryWithText(query, pending) : query;
    if (source) { this.pendingMarketHandoffQuery = undefined; }
    this.marketMetadata = undefined;
    this.marketDeclarations = readDesktopMarketDeclarations();
    this.market = [];
    this.marketFingerprints.clear();
    this.marketCardKeys.clear();
    this.marketMatched = false;
    this.marketLoading = false;
    this.marketListError = '';
    this.marketListFailure = '';
    this.nextOffset = -1;
    this.fetchedAt = 0;
    if (this.tab === 'market' && source) { this.searchMarket(false); }
  }

  private changeMarketQuery(query: DesktopMarketQuery, debounce: boolean = false): void {
    this.cancelMarketTextTimer();
    this.marketRead++;
    this.marketLoading = false;
    this.marketMatched = false;
    this.marketListError = '';
    this.marketListFailure = '';
    this.marketQuery = query;
    if (!debounce) { this.searchMarket(false); return; }
    this.marketTextTimer = setTimeout((): void => {
      this.marketTextTimer = -1;
      this.searchMarket(false);
    }, MARKET_TEXT_DELAY_MS);
  }

  private selectMarketCategory(category: string): void {
    const query = this.marketQuery;
    if (category !== query.category) {
      this.changeMarketQuery({ text: query.text, category: category, labels: query.labels, sort: query.sort });
    }
  }

  private toggleMarketLabel(id: string): void {
    this.releaseMarketMenuKeyboard();
    const query = this.marketQuery;
    const labels = query.labels.includes(id) ? query.labels.filter((label: string): boolean => label !== id) :
      [...query.labels, id];
    this.changeMarketQuery({ text: query.text, category: query.category, labels: labels, sort: query.sort });
  }

  private chooseMarketSort(sort: DesktopMarketSort): void {
    this.releaseMarketMenuKeyboard();
    const query = this.marketQuery;
    if (sort.kind !== query.sort.kind || sort.id !== query.sort.id || sort.direction !== query.sort.direction) {
      this.changeMarketQuery({ text: query.text, category: query.category, labels: query.labels, sort: sort });
    }
  }

  /**
   * 市场筛选/排序按钮与菜单行共用（均走 onKeyPreIme，避免输入法吞 Esc）：
   * Esc 只清本菜单键盘可见态并放行原生菜单收起；无修饰按键点亮键盘模态；组合键与抬起不处理。
   * 不复用二级弹层的 pluginSecondaryMenuKeyboard / pluginSecondaryMenuRowKey，避免跨菜单残留。
   */
  private marketMenuKey(event: KeyEvent): boolean {
    if (event.type === KeyType.Down) {
      if (event.keyCode === KeyCode.KEYCODE_ESCAPE) {
        this.releaseMarketMenuKeyboard();
      } else if (this.plainMarketSourceKey(event, true) && !this.marketMenuKeyboard) {
        this.marketMenuKeyboard = true;
      }
    }
    return false;
  }

  private releaseMarketMenuKeyboard(): void {
    if (this.marketMenuKeyboard) { this.marketMenuKeyboard = false; }
  }

  private async searchMarket(append: boolean, refresh: boolean = false,
    count: number = DESKTOP_MARKET_PAGE_SIZE): Promise<void> {
    const host = this.host;
    const source = this.source;
    if (host === undefined || !this.active || !source ||
      (append && (this.marketLoading || !this.marketMatched || this.nextOffset < 0))) {
      return;
    }
    this.cancelMarketTextTimer();
    const read = ++this.marketRead;
    const query = this.marketQuery;
    this.marketLoading = true;
    this.marketListError = '';
    this.marketListFailure = '';
    this.marketRetryAppend = append;
    this.marketRetryRefresh = refresh;
    this.marketRetryCount = count;
    let offset = append ? this.nextOffset : 0;
    let fetchedAt = append ? this.fetchedAt : 0;
    let entries: Object[] = [];
    let metadata: Object | undefined;
    let title = '';
    let restarted = false;
    try {
      while (true) {
        const limit = Math.min(DESKTOP_MARKET_PAGE_SIZE, count - entries.length);
        const result = await host.call('pluginMarket/search', { 'url': source,
          'query': desktopMarketQueryPayload(query, offset, limit, fetchedAt, refresh && !restarted && offset === 0) });
        if (!this.active || this.host !== host || read !== this.marketRead) { return; }
        if (!result.ok) {
          // WebUI `market-store.ts:166-168` listingFailure + `DiscoverSection.tsx:34-38`：invalid-index 判为格式无效，其余判为读取失败。
          this.marketListFailure = result.error?.code === 'plugin-market/invalid-index' ? 'invalid' : 'fetch';
          this.marketListError = this.marketListFailure === 'invalid' ? $r('app.string.desktop_plugin_discover_invalid') :
            $r('app.string.desktop_plugin_discover_failed');
          this.writeMarketSourceError(source, this.marketSourceErrorText(result, $r('app.string.desktop_plugin_discover_failed')));
          return;
        }
        const timestamp = getNumber(result.value, 'fetchedAt') ?? 0;
        if (offset > 0 && timestamp !== fetchedAt) {
          if (append) {
            this.searchMarket(false, false, this.market.length + DESKTOP_MARKET_PAGE_SIZE);
            return;
          }
          if (restarted) {
            this.marketListFailure = 'changed';
            this.marketListError = $r('app.string.desktop_plugin_discover_changed');
            return;
          }
          restarted = true;
          offset = 0;
          fetchedAt = 0;
          entries = [];
          continue;
        }
        entries = [...entries, ...(getArray(result.value, 'entries') ?? [])];
        metadata = getRecord(result.value, 'metadata');
        title = desktopLocalizedText(result.value, 'title', this.marketLocale());
        fetchedAt = timestamp;
        const next = getNumber(result.value, 'nextOffset') ?? -1;
        offset = next > offset ? next : -1;
        if (append || offset < 0 || entries.length >= count) { break; }
      }
      const declarations = readDesktopMarketDeclarations(metadata, this.marketLocale());
      const declared = desktopMarketDeclaredQuery(query, declarations);
      this.marketMetadata = metadata;
      this.marketDeclarations = declarations;
      if (declared !== query) {
        this.marketQuery = declared;
        this.marketMatched = false;
        this.searchMarket(false, false, count);
        return;
      }
      if (title) {
        this.sources = this.sources.map((row: DesktopMarketSource): DesktopMarketSource =>
          row.url === source && (row.title !== title || row.error) ? { url: source, title: title, error: '' } : row);
      }
      // A refresh replaces the entries under an open version menu while ForEach rebuilds the card from
      // a new key. Compare the options before and after the swap - an entry that left the results
      // counts as changed - so the retired menu is explained instead of lingering over the new list.
      const openMenu = append || this.marketVersionMenuOpen.length === 0 ? '' : this.marketVersionMenuOpen;
      const openOptions = openMenu.length > 0 ? this.marketVersionKey(this.market, openMenu) : '';
      this.marketMatched = true;
      this.market = append ? [...this.market, ...entries] : entries;
      // 清单整体替换：指纹缓存只在这份清单内有效，先清掉再比对（否则新清单会读到旧指纹）。
      this.marketFingerprints.clear();
      this.marketCardKeys.clear();
      if (openMenu.length > 0 && openOptions !== this.marketVersionKey(this.market, openMenu)) {
        this.marketVersionMenuChanged(openMenu);
      }
      if (this.marketDetail !== undefined && this.marketDetailSource === source) {
        const name = getString(this.marketDetail, 'name');
        this.marketDetail = this.market.find((entry: Object): boolean => getString(entry, 'name') === name) ?? this.marketDetail;
      }
      this.fetchedAt = fetchedAt;
      this.nextOffset = offset;
    } catch (_) {
      if (this.active && this.host === host && read === this.marketRead) {
        this.marketListFailure = 'fetch';
        this.marketListError = $r('app.string.desktop_plugin_discover_failed');
        this.writeMarketSourceError(source, this.marketText($r('app.string.desktop_plugin_discover_failed')));
      }
    } finally {
      if (this.active && this.host === host && read === this.marketRead) { this.marketLoading = false; }
    }
  }

  /** SDK 无 live region：动态错误条用官方 announce 事件单次播报（R13 a11y #10）。 */
  private announce(key: string, message: string): void {
    const text = message.trim();
    if (!this.active || text === '') { return; }
    const token = key + '\u0000' + text;
    if (token === this.lastAnnounced) { return; }
    this.lastAnnounced = token;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  /** 取无参原文并按位置替换 `%1$s` / `%2$s` …（避开带参 getStringSync 在 API 26 的抛错口径）。 */
  private announceResource(value: Resource, args: string[]): string {
    let text: string = '';
    try {
      text = this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
    } catch (_) {
      return '';
    }
    if (/%\d+\$s/.test(text)) {
      for (let i = 0; i < args.length; i++) {
        text = text.replace('%' + String(i + 1) + '$s', args[i]);
      }
    } else {
      for (let i = 0; i < args.length; i++) {
        const at: number = text.indexOf('%s');
        if (at < 0) { break; }
        text = text.slice(0, at) + args[i] + text.slice(at + 2);
      }
    }
    return text;
  }

  /**
   * 进度播报节流：8 个插件不再 0/N..N/N 逐条排进读屏队列。
   * 只在四分位（25% / 50% / 75%）各播一次；首尾与少于 4 个目标时省掉进度（结果单独播报）。
   */
  private versionScanProgressDue(completed: number, total: number): boolean {
    if (total < 4 || completed <= 0 || completed >= total) { return false; }
    const bucket: number = Math.floor((completed * 4) / total);
    if (bucket <= 0 || bucket >= 4 || bucket === this.versionScanProgressBucket) { return false; }
    this.versionScanProgressBucket = bucket;
    return true;
  }

  /** WebUI `PluginManagerPage.tsx:1841` role=status：扫描进度 / 结果用单次 announce 播报。 */
  private versionScanStateChanged(): void {
    const state: DesktopPluginVersionScanSnapshot = this.versionScanState;
    if (state.scanning) {
      if (!this.versionScanProgressDue(state.completed, state.total)) { return; }
      this.announce('version-scan-progress', this.announceResource(
        $r('app.string.desktop_plugin_updates_progress'), [String(state.completed), String(state.total)]));
      return;
    }
    this.versionScanProgressBucket = -1;
    if (!state.finished) { return; }
    if (state.available > 0) {
      this.announce('version-scan-result', this.announceResource(
        $r('app.string.desktop_plugin_updates_available'), [String(state.available)]));
    } else if (state.refused > 0) {
      this.announce('version-scan-result', this.resourceText($r('app.string.desktop_plugin_updates_failed')));
    } else {
      this.announce('version-scan-result', this.resourceText($r('app.string.desktop_plugin_updates_current')));
    }
  }

  /** WebUI 刷新期间 `loading_plugins` 进度：仅用户手动刷新时单次播报，结果仍由 versionScanStateChanged 播报。 */
  private catalogBusyChanged(): void {
    if (!this.catalogBusy || !this.announceRefreshLoading) { return; }
    this.announceRefreshLoading = false;
    this.announce('catalog-busy', this.resourceText($r('app.string.desktop_plugin_loading_plugins')));
  }

  private resourceText(value: ResourceStr): string {
    if (typeof value === 'string') { return value; }
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
    } catch (_) {
      return '';
    }
  }

  private sourceFailureChanged(): void {
    const text = this.resourceText(this.sourceFailure);
    if (text === '') { this.lastAnnounced = ''; } else { this.announce('source', text); }
  }

  private marketListErrorChanged(): void {
    const text = this.resourceText(this.marketListError);
    if (text === '') { this.lastAnnounced = ''; } else { this.announce('market', text); }
  }

  private catalogErrorChanged(): void {
    const text = this.resourceText(this.catalogError);
    if (text === '') { this.lastAnnounced = ''; } else { this.announce('catalog', text); }
  }

  private marketText(value: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
  }

  /** WebUI `presentation.ts:60-124` `sentences()`：中文句间不加空格，英文句点后补一个空格。 */
  private joinSentences(left: string, right: string): string {
    if (left === '') { return right; }
    if (right === '') { return left; }
    return left + (left.endsWith('.') ? ' ' : '') + right;
  }

  /** 取无参原文并替换 `%s`/`%1$s`（带参 getStringSync 在本机 API 26 会抛错，同 BundleComponents）。 */
  private fillMarketTemplate(value: Resource, arg: string): string {
    const raw = this.marketText(value);
    if (raw.includes('%1$s')) { return raw.replace('%1$s', arg); }
    if (raw.includes('%s')) { return raw.replace('%s', arg); }
    return raw + arg;
  }

  /** WebUI `locales.ts` `restartReason*`：Host 的 restartReason 映射到既有资源键。 */
  private restartReasonLabel(reason: string): Resource | undefined {
    switch (reason) {
      case 'no-hmr': return $r('app.string.desktop_plugin_maintenance_restart_reason_no_hmr');
      case 'package-moved': return $r('app.string.desktop_plugin_maintenance_restart_reason_package_moved');
      case 'host-module': return $r('app.string.desktop_plugin_maintenance_restart_reason_host_module');
      case 'unmanaged-plugin': return $r('app.string.desktop_plugin_maintenance_restart_reason_unmanaged_plugin');
      case 'module-comparison': return $r('app.string.desktop_plugin_maintenance_restart_reason_module_comparison');
      default: return undefined;
    }
  }

  /**
   * WebUI `presentation.ts:182-185` `restartText('restartNotice', reason, t)`：无 reason / 未知 reason
   * 也输出 `restartNotice`（占位替换为空后 trimEnd），不回退旧简化句。
   */
  private restartStatusText(reason: string): ResourceStr {
    const label = this.restartReasonLabel(reason);
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    if (resources === undefined) { return $r('app.string.desktop_plugin_maintenance_restart_notice', ''); }
    try {
      let notice = resources.getStringSync($r('app.string.desktop_plugin_maintenance_restart_notice').id);
      if (notice === '') { return $r('app.string.desktop_plugin_maintenance_restart_notice', ''); }
      const reasonText = label !== undefined ? resources.getStringSync(label.id) : '';
      if (notice.includes('%1$s')) { notice = notice.replace('%1$s', reasonText); }
      else if (notice.includes('%s')) { notice = notice.replace('%s', reasonText); }
      else if (reasonText !== '') { notice = notice + ' ' + reasonText; }
      const trimmed = notice.trimEnd();
      return trimmed !== '' ? trimmed : $r('app.string.desktop_plugin_maintenance_restart_notice', '');
    } catch (_) {
      return $r('app.string.desktop_plugin_maintenance_restart_notice', '');
    }
  }

  /** WebUI `presentation.ts:101-124` `managementText`：类型化拒绝码逐码本地化（启用/停用/行开关/卸载共用）。 */
  private managementReason(code: string, diagnostic: string, platforms: string[]): ResourceStr {
    if (code === 'unsupported-platform') {
      if (platforms.length === 0) { return $r('app.string.desktop_plugin_reason_unsupported_platform'); }
      const labels = platforms.map((name: string): string => {
        if (name === 'darwin') { return 'macOS'; }
        if (name === 'win32') { return 'Windows'; }
        if (name === 'linux') { return 'Linux'; }
        if (name === 'wsl') { return 'WSL'; }
        return name;
      });
      const joined = labels.length === 1 ? labels[0] :
        labels.slice(0, labels.length - 1).join(
          this.marketText($r('app.string.desktop_plugin_reason_platform_list_separator'))) +
        this.marketText($r('app.string.desktop_plugin_reason_platform_list_last_separator')) +
        labels[labels.length - 1];
      return this.fillMarketTemplate($r('app.string.desktop_plugin_reason_unsupported_platform_list'), joined);
    }
    if (code === 'incompatible-version') {
      return this.joinSentences(this.marketText($r('app.string.desktop_plugin_reason_incompatible_unnamed')),
        this.marketText($r('app.string.desktop_plugin_reason_incompatible_installed')));
    }
    switch (code) {
      case 'management-required': return $r('app.string.desktop_plugin_reason_management_required');
      case 'unaddressable': return $r('app.string.desktop_plugin_reason_unaddressable');
      case 'unknown-plugin': return $r('app.string.desktop_plugin_reason_unknown_plugin');
      case 'invalid-spec': return $r('app.string.desktop_plugin_reason_invalid_spec');
      case 'already-installed': return $r('app.string.desktop_plugin_reason_already_installed');
      case 'ambiguous-install': return $r('app.string.desktop_plugin_reason_ambiguous_install');
      case 'not-bundle': return $r('app.string.desktop_plugin_reason_not_bundle');
      case 'not-removable': return $r('app.string.desktop_plugin_reason_not_removable');
      case 'stop-profile': return $r('app.string.desktop_plugin_reason_stop_profile');
      case 'bundle-in-use': return $r('app.string.desktop_plugin_reason_bundle_in_use');
      case 'stale-approval': return $r('app.string.desktop_plugin_reason_stale_approval');
      case 'unexpected-package': return $r('app.string.desktop_plugin_reason_unexpected_package');
      default:
        return diagnostic !== '' ? diagnostic : $r('app.string.desktop_plugin_reason_operation_error');
    }
  }

  private errorPlatforms(error: Object | undefined): string[] {
    const raw = getArray(error, 'platforms') ?? [];
    const names: string[] = [];
    for (const item of raw) {
      if (typeof item === 'string' && item !== '') { names.push(item); }
    }
    return names;
  }

  /** 来源行写回用的错误文本：Host 的 message/code 优先，静默失败退回本地化兜底。 */
  private marketSourceErrorText(result: RpcResult, fallback: Resource): string {
    const problem = this.hostProblem(result);
    if (problem.text !== '') { return problem.text; }
    return this.marketText(fallback);
  }

  /** WebUI `market-store.ts:402-413` settle：索引读取失败时把错误写回对应来源行，成功由标题刷新清除。 */
  private writeMarketSourceError(source: string, error: string): void {
    this.sources = this.sources.map((row: DesktopMarketSource): DesktopMarketSource =>
      row.url === source ? { url: row.url, title: row.title, error: error } : row);
  }

  /** The plugin page localizes silent Host failures; the Host's own message/code still wins. */
  private hostProblem(result: RpcResult): DesktopPluginProblem {
    return desktopPluginHostProblem(result);
  }

  /** ResourceStr to show for a Host problem; empty only when the Host reported no failure. */
  private problemText(problem: DesktopPluginProblem): ResourceStr {
    if (problem.text !== '') { return problem.text; }
    if (problem.fallback !== undefined) { return problem.fallback; }
    return '';
  }

  /** First non-empty problem text, else the stable endpoint label. */
  private problemOr(problem: DesktopPluginProblem, otherwise: ResourceStr): ResourceStr {
    const text = this.problemText(problem);
    return desktopPluginTextEmpty(text) ? otherwise : text;
  }

  private marketSortLabel(): string {
    const sort = this.marketQuery.sort;
    if (sort.kind === 'relevance') { return this.marketText($r('app.string.desktop_plugin_discover_relevance')); }
    if (sort.kind === 'published') { return this.marketText($r('app.string.desktop_plugin_discover_published')); }
    const key = this.marketDeclarations.sortKeys.find((row: DesktopMarketDeclaration): boolean => row.id === sort.id);
    return key?.title || this.marketText($r('app.string.desktop_plugin_discover_index_order'));
  }

  private marketSortRows(): DesktopMarketSortRow[] {
    const sort = this.marketQuery.sort;
    const rows: DesktopMarketSortRow[] = [];
    if (this.marketQuery.text.trim()) {
      rows.push({ key: 'relevance', label: $r('app.string.desktop_plugin_discover_relevance'),
        checked: sort.kind === 'relevance', footer: false,
        choose: (): void => { this.chooseMarketSort({ kind: 'relevance' }); } });
    }
    rows.push({ key: 'index', label: $r('app.string.desktop_plugin_discover_index_order'),
      checked: sort.kind === 'index', footer: false,
      choose: (): void => { this.chooseMarketSort({ kind: 'index' }); } });
    rows.push({ key: 'published', label: $r('app.string.desktop_plugin_discover_published'),
      checked: sort.kind === 'published', footer: false,
      choose: (): void => { this.chooseMarketSort({ kind: 'published', direction: 'desc' }); } });
    for (const row of this.marketDeclarations.sortKeys) {
      rows.push({ key: 'key:' + row.id, label: row.title, checked: sort.kind === 'key' && row.id === sort.id,
        footer: false,
        choose: (): void => { this.chooseMarketSort({ kind: 'key', id: row.id, direction: row.direction }); } });
    }
    if (sort.kind === 'published' || sort.kind === 'key') {
      rows.push({ key: 'direction', label: sort.direction === 'asc' ? $r('app.string.desktop_plugin_discover_descending') :
        $r('app.string.desktop_plugin_discover_ascending'), checked: false, footer: true, choose: (): void => {
          this.chooseMarketSort({ kind: sort.kind, id: sort.id, direction: sort.direction === 'asc' ? 'desc' : 'asc' });
        } });
    }
    return rows;
  }

  private marketLabelsMenuWidth(): number {
    const labels = this.marketDeclarations.labels;
    return this.desktopMenuRowsWidth(labels.map((row: DesktopMarketDeclaration): ResourceStr => row.title),
      labels.map((row: DesktopMarketDeclaration): boolean => this.marketQuery.labels.includes(row.id)));
  }

  private marketSortMenuWidth(): number {
    const rows = this.marketSortRows();
    return this.desktopMenuRowsWidth(rows.map((row: DesktopMarketSortRow): ResourceStr => row.label),
      rows.map((row: DesktopMarketSortRow): boolean => row.checked));
  }

  /** WebUI MenuRow.tsx:48-51：过滤菜单选中态是尾随 check（Menu.module.css:335-338），不是行首 icon。 */
  @Builder
  private MarketLabelsMenu() {
    Menu() {
      ForEach(this.marketDeclarations.labels, (row: DesktopMarketDeclaration): void => {
        DesktopMenuRow({ label: row.title, checked: this.marketQuery.labels.includes(row.id),
          fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,
          rowId: 'desktopPluginDiscoverLabel-' + row.id,
          onChoose: (): void => { this.toggleMarketLabel(row.id); },
          onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })
      }, (row: DesktopMarketDeclaration): string => row.id + ':' + this.resourceText(row.title) + ':' +
        (this.marketQuery.labels.includes(row.id) ? '1' : '0'))
    }.width(this.marketLabelsMenuWidth()).padding(4)
  }

  /** WebUI DiscoverSection.tsx:718-729 + Menu.module.css:164-171：升降序切换是带顶部分隔线的 footer 行。 */
  @Builder
  private MarketSortMenu() {
    Menu() {
      ForEach(this.marketSortRows(), (row: DesktopMarketSortRow): void => {
        DesktopMenuRow({ label: row.label, checked: row.checked, separatorBefore: row.footer,
          separatorFullWidth: row.footer,
          fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,
          rowId: 'desktopPluginDiscoverSortRow-' + row.key, onChoose: row.choose,
          onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })
      }, (row: DesktopMarketSortRow): string => row.key + ':' + this.resourceText(row.label) + ':' +
        (row.checked ? '1' : '0') + ':' + (row.footer ? '1' : '0'))
    }.width(this.marketSortMenuWidth()).padding(4)
  }

  private marketEntryLabels(entry: Object): DesktopMarketDeclaration[] {
    const ids = getArray(getRecord(entry, 'metadata'), 'labels') ?? [];
    return this.marketDeclarations.labels.filter((row: DesktopMarketDeclaration): boolean =>
      ids.some((id: Object): boolean => id === row.id));
  }

  /** WebUI `locales.ts:278-282`：失败状态行按动作加前缀（`启用失败：{reason}` 等）。 */
  private failedStatus(action: string, reason: ResourceStr): ResourceStr {
    const text = typeof reason === 'string' ? reason : this.marketText(reason);
    if (action === 'enable') { return $r('app.string.desktop_plugin_failed_enable', text); }
    if (action === 'disable') { return $r('app.string.desktop_plugin_failed_disable', text); }
    if (action === 'uninstall') { return $r('app.string.desktop_plugin_failed_uninstall', text); }
    if (action === 'rowEnable') { return $r('app.string.desktop_plugin_failed_row_enable', text); }
    if (action === 'rowDisable') { return $r('app.string.desktop_plugin_failed_row_disable', text); }
    return text;
  }

  private async mutate(endpoint: string, payload: Record<string, Object>, activate: string = '',
    action: string = ''): Promise<void> {
    if (this.host === undefined || this.busy || !this.canManageCatalog()) {
      return;
    }
    this.busy = true;
    this.status = $r('app.string.desktop_plugin_maintenance_waiting');
    this.statusDetail = '';
    this.operationCompatibility = undefined;
    const result = await this.host.call(endpoint, payload, 180000);
    if (!this.active) {
      return;
    }
    this.busy = false;
    const value = getRecord(result.value, 'result') ?? result.value;
    const outcome: RpcResult = { ok: result.ok, value: value, error: result.error };
    const problem = this.hostProblem(outcome);
    const problemText = this.problemText(problem);
    const application = getString(value, 'application');
    const restartReason = getString(value, 'restartReason') ?? '';
    const errorRecord = result.ok && application === 'failed' ? getRecord(value, 'error') : undefined;
    const errorCode = getString(errorRecord, 'code') ?? '';
    const diagnostic = (getString(errorRecord, 'diagnostic') ?? '').trim();
    const platforms = this.errorPlatforms(errorRecord);
    const payloadName = getString(payload, 'name') || getString(payload, 'id') || '';
    await this.refresh();
    if (!this.active) { return; }
    this.operationCompatibility = desktopPluginCompatibility(outcome, false);
    const cancelled = result.ok && application === 'cancelled';
    const overridden = result.ok && application === 'overridden';
    const restarting = result.ok && application === 'restart-required';
    const failedApplication = result.ok && (application === 'failed' || errorRecord !== undefined);
    this.statusDetail = '';
    if (!result.ok) {
      // 请求级失败：保留 Host message，静默失败退回本地化兜底（WebUI failedNotice 同义）。
      this.status = this.failedStatus(action, desktopPluginTextEmpty(problemText) ?
        $r('app.string.desktop_plugin_reason_operation_error') : problemText);
    } else if (cancelled) {
      // WebUI `presentation.ts:193-197`：cancelled → `installCancelled` 独立句，不带失败前缀，也不激活。
      this.status = $r('app.string.desktop_plugin_host_cancelled_notice');
    } else if (overridden) {
      // WebUI `presentation.ts:193-197`：overridden → `overriddenNotice{name}`，不带失败前缀也不激活。
      this.status = this.fillMarketTemplate($r('app.string.desktop_plugin_host_overridden_named'), payloadName);
    } else if (restarting) {
      this.status = this.restartStatusText(restartReason);
    } else if (failedApplication) {
      // WebUI `presentation.ts:101-124,193-208`：类型化拒绝码逐码本地化，绝不输出裸 code。
      const reason = this.managementReason(errorCode, diagnostic, platforms);
      if (action === '') {
        this.status = $r('app.string.desktop_plugin_maintenance_failed');
        this.statusDetail = diagnostic;
      } else {
        this.status = this.failedStatus(action, reason);
      }
    } else {
      this.status = $r('app.string.desktop_plugin_maintenance_done');
    }
    if (activate && result.ok && !cancelled && !overridden && !restarting && !failedApplication) {
      this.activationBundle = activate;
      this.updateActivation();
    }
  }

  @Builder
  private InstallDialog() {
    DesktopPluginInstallDialog({ installer: this.installer, codeFamily: this.codeFamily,
      onClose: (): void => { this.dismissInstall(); },
      onHide: (): void => { this.installRestoreFocus = true; this.closeInstall(); },
      onEnable: (): void => { this.enableInstalled(); } })
  }

  // True only when this.market is the settled answer to the current source and query. While a read is
  // in flight the list on screen is still the previous one, so nothing may be confirmed or reported
  // from it; the guard fails closed exactly like the old single marketInstallCurrent check did.
  private marketVersionSettled(): boolean {
    return this.active && this.canManageCatalog() && this.tab === 'market' && !this.marketLoading && this.marketMatched;
  }

  // Re-reads the option for the live index. The version picker keeps the list it opened with, so both
  // the choose path and the confirmation compare the whole choice with the entry this.market holds now.
  private marketVersionChoice(choice: DesktopMarketInstallChoice): DesktopMarketInstallChoice | undefined {
    if (!this.marketVersionSettled() || this.source !== choice.indexUrl) { return undefined; }
    const entry = this.market.find((item: Object): boolean => getString(item, 'name') === choice.name);
    const current = desktopMarketInstallChoice(this.source, entry, choice.version, this.marketLocale());
    if (current === undefined || this.bundles.some((row: DesktopPluginRow): boolean =>
      row.id === current.name && (row.installed || row.availability === 'installation'))) { return undefined; }
    return current;
  }

  private marketInstallCurrent(choice: DesktopMarketInstallChoice): boolean {
    return sameDesktopMarketInstallChoice(choice, this.marketVersionChoice(choice));
  }

  private canOfferMarketInstall(): boolean {
    return !this.busy && !this.installOpening && this.installDialog < 0 && !this.installer.busy() &&
      this.installer.phase !== 'checking' && !this.installer.enabling && this.maintenance.phase !== 'running';
  }

  private reportStaleMarketInstall(): void {
    this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_market_confirm_stale') });
  }

  // Host/source/page guard for focus work started by the version menu. The menu belongs to one entry
  // of one index on one page: after a host change, a source switch, a navigation or another dialog it
  // must not move the caret, and it must not run when the entry no longer offers a version button.
  private marketVersionFocusAllowed(name: string, host: DesktopHostActions | undefined, source: string): boolean {
    return this.active && this.host === host && this.source === source && this.tab === 'market' &&
      this.marketDetail === undefined && this.detailName === '' && this.settingsDetail === '' &&
      this.marketInstallConfirmDialog < 0 && this.installDialog < 0 &&
      this.marketVersionChoices(name).length > 0;
  }

  private restoreMarketVersionButton(name: string): void {
    const host = this.host;
    const source = this.source;
    if (host === undefined || !this.marketVersionFocusAllowed(name, host, source)) { return; }
    // Reuse the install-focus intent so host, source and both generations are checked in the frame.
    this.restoreMarketVersionFocus({ host: host, source: source, triggerId: this.marketVersionsId(name),
      generation: this.marketInstallFocusGeneration, navigation: this.marketDetailFocusGeneration }, 0);
  }

  // The open menu listed options the index just replaced, or the entry itself left the results. Retire
  // it so no key stays bound to a vanished list, say why, and put the caret back on the version button
  // while the same host, source and page still own that card.
  private marketVersionMenuChanged(name: string): void {
    if (this.marketVersionMenuOpen === name) { this.marketVersionMenuOpen = ''; }
    const host = this.host;
    if (host === undefined || !this.active || this.tab !== 'market' || this.source.length === 0) { return; }
    this.reportStaleMarketInstall();
    this.restoreMarketVersionButton(name);
  }

  private offerMarketInstall(entry: Object | undefined, indexUrl: string, version: string): void {
    const choice = desktopMarketInstallChoice(indexUrl, entry, version, this.marketLocale());
    if (choice === undefined) {
      // The detail view listed this version before the index was re-read; say so instead of doing nothing.
      this.reportStaleMarketInstall();
      return;
    }
    this.openMarketInstallConfirm(choice);
  }

  @Builder
  private MarketInstallConfirmation(choice: DesktopMarketInstallChoice, decide: (confirmed: boolean) => void) {
    DesktopMarketInstallConfirm({ choice: choice, codeFamily: this.codeFamily,
      onCancel: (): void => { decide(false); }, onConfirm: (): void => { decide(true); } })
  }

  private restoreMarketVersionFocus(origin: DesktopMarketInstallFocusIntent, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== origin.host || this.source !== origin.source || this.tab !== 'market' ||
        this.marketDetail !== undefined || this.detailName !== '' || this.settingsDetail !== '' ||
        this.marketInstallFocusGeneration !== origin.generation || this.marketDetailFocusGeneration !== origin.navigation ||
        this.installDialog >= 0 || this.installOpening || this.marketInstallConfirmDialog >= 0) { return; }
      if (this.marketInstallConfirmOpening || !this.getUIContext().getFrameNodeById(origin.triggerId)) {
        if (attempt < 2) { this.restoreMarketVersionFocus(origin, attempt + 1); }
        return;
      }
      try {
        this.getUIContext().getFocusController().requestFocus(origin.triggerId);
      } catch (_) {
        if (attempt < 2) { this.restoreMarketVersionFocus(origin, attempt + 1); }
      }
    }));
  }

  private async openMarketInstallConfirm(choice: DesktopMarketInstallChoice, fromVersionMenu: boolean = false): Promise<void> {
    const host = this.host;
    if (host === undefined || !this.canOfferMarketInstall() || this.marketInstallConfirmOpening ||
      this.marketInstallConfirmDialog >= 0) { return; }
    if (!this.marketInstallCurrent(choice)) {
      // The version came from an older index snapshot. Say so and put the focus back on the version
      // button instead of silently dropping the request; a read still in flight is not a stale index
      // yet, so it only fails closed without blaming the option.
      if (this.marketVersionSettled() && this.source === choice.indexUrl) { this.reportStaleMarketInstall(); }
      if (fromVersionMenu) { this.restoreMarketVersionButton(choice.name); }
      return;
    }
    const generation = ++this.marketInstallFocusGeneration;
    const origin: DesktopMarketInstallFocusIntent | undefined = fromVersionMenu ? {
      host: host, source: this.source, triggerId: this.marketVersionsId(choice.name), generation: generation,
      navigation: this.marketDetailFocusGeneration
    } : undefined;
    this.marketInstallConfirmOpening = true;
    const prompt = this.getUIContext().getPromptAction();
    let confirmed = false;
    let closing = false;
    let disappeared = false;
    const decide = (accept: boolean): void => {
      if (closing || !this.active || this.host !== host) { return; }
      closing = true;
      confirmed = accept;
      if (this.marketInstallConfirmDialog >= 0) { prompt.closeCustomDialog(this.marketInstallConfirmDialog); }
    };
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.MarketInstallConfirmation(choice, decide); },
        // WebUI 市场确认弹层是 `DiscoverSection.module.css:366-368` `.dialog{width:min(480px,
        // calc(100vw - 32px))}`；弹层圆角取 `Modal.module.css:31-41` 的 `radius-panel(28)`。
        alignment: DialogAlignment.Center, width: Math.max(240, Math.min(480, this.paneWidth - 32)),
        isModal: true, autoCancel: true, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => { closing = true; action.dismiss(); },
        onDidDisappear: (): void => {
          disappeared = true;
          this.marketInstallConfirmDialog = -1;
          if (confirmed && this.active && this.host === host) {
            if (this.canOfferMarketInstall() && this.marketInstallCurrent(choice)) {
              this.openInstall(choice.spec, choice.registry, undefined, choice);
            } else { this.reportStaleMarketInstall(); }
          } else if (!confirmed && origin !== undefined) {
            this.restoreMarketVersionFocus(origin, 0);
          }
        }
      });
      if (!disappeared) {
        if (this.active && this.host === host) { this.marketInstallConfirmDialog = id; }
        if (closing || !this.active || this.host !== host) { prompt.closeCustomDialog(id); }
      }
    } catch (_) {
      if (this.active) { prompt.showToast({ message: $r('app.string.desktop_plugin_install_open_failed') }); }
    } finally {
      this.marketInstallConfirmOpening = false;
    }
  }

  private async runConfirmedMarketInstall(choice: DesktopMarketInstallChoice, dialog: number): Promise<void> {
    if (!this.marketInstallCurrent(choice) || String(this.installer.phase) !== 'idle' || this.installer.spec !== choice.spec ||
      (choice.registry && this.installer.registry !== choice.registry)) { this.reportStaleMarketInstall(); return; }
    await this.installer.inspect();
    if (!this.active || this.installClosing || this.installDialog !== dialog || this.installer.phase !== 'review') { return; }
    const name = this.installer.name;
    const version = this.installer.version;
    // Git inspection may have no manifest. Its requested spec already contains the confirmed commit.
    const matches = choice.sourceType === 'git' ? (!name || name === choice.name) && (!version || version === choice.version) :
      name === choice.name && version === choice.version;
    const registryMatches = !choice.registry || (this.installer.registry === choice.registry &&
      (choice.sourceType === 'git' || this.installer.source === choice.registry));
    if (!matches || this.installer.spec !== choice.spec || !registryMatches || !this.marketInstallCurrent(choice)) {
      this.installer.edit();
      this.installer.problem = 'stale-approval';
      this.installer.problemFallback = undefined;
      return;
    }
    this.installer.start();
  }

  private async openInstall(spec: string = '', registry: string = '', target?: DesktopPluginCatalogTarget,
    market?: DesktopMarketInstallChoice): Promise<void> {
    if (!this.active || !this.canManageCatalog() || this.installOpening || this.installDialog >= 0 ||
      (!this.catalogLoaded && this.catalogBusy) || this.maintenance.phase === 'running') { return; }
    const focusGeneration = ++this.installFocusGeneration;
    const focusHost = this.host;
    this.installRestoreFocus = false;
    this.installOpening = true;
    if (target === undefined) { this.installer.offer(spec, registry); }
    else { this.installer.installCatalogTarget(target); }
    const prompt = this.getUIContext().getPromptAction();
    let disappeared = false;
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.InstallDialog(); },
        // WebUI 安装向导是 `PluginManagerPage.module.css:790-792` `.installDialog{width:min(560px,
        // 100%)}`（Modal 自身左右各 24 的遮罩内距），圆角取 `radius-panel(28)`。
        alignment: DialogAlignment.Center, width: Math.max(240, Math.min(560, this.paneWidth - 48)),
        isModal: true, autoCancel: true, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => {
          if (this.active && !this.installClosing) {
            this.installRestoreFocus = true;
            this.installer.cancel();
          }
          this.installClosing = true;
          action.dismiss();
        },
        onDidDisappear: (): void => {
          disappeared = true;
          this.installDialog = -1;
          this.installClosing = false;
          this.installer.closeInspection();
          this.updateActivation();
          this.restoreInstallTrigger(focusGeneration, focusHost);
        }
      });
      if (!disappeared) {
        if (this.active && this.canManageCatalog()) {
          this.installDialog = id;
          if (market !== undefined) { this.runConfirmedMarketInstall(market, id); }
        }
        else { prompt.closeCustomDialog(id); }
      }
    } catch (_) {
      if (this.active) { prompt.showToast({ message: $r('app.string.desktop_plugin_install_open_failed') }); }
    } finally {
      this.installOpening = false;
      this.updateActivation();
    }
  }

  private closeInstall(): void {
    if (this.installDialog < 0 || this.installClosing) { return; }
    this.installClosing = true;
    this.getUIContext().getPromptAction().closeCustomDialog(this.installDialog);
  }

  private dismissInstall(): void {
    if (!this.active || this.installDialog < 0 || this.installClosing) { return; }
    this.installRestoreFocus = true;
    this.installer.cancel();
    this.closeInstall();
  }

  private requestInstallTriggerFocus(generation: number, host: DesktopHostActions, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== host || this.installFocusGeneration !== generation ||
        !this.installRestoreFocus || this.installDialog >= 0 || this.installOpening) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(INSTALL_TRIGGER_ID);
        this.installRestoreFocus = false;
      } catch (_) {
        if (attempt < 2) { this.requestInstallTriggerFocus(generation, host, attempt + 1); }
      }
    }));
  }

  private restoreInstallTrigger(generation: number, host: DesktopHostActions | undefined): void {
    if (!this.installRestoreFocus || host === undefined || !this.active || this.host !== host ||
      this.installFocusGeneration !== generation || this.installer.phase === 'review' ||
      this.installDialog >= 0 || this.installOpening) { return; }
    this.requestInstallTriggerFocus(generation, host, 0);
  }

  private async enableInstalled(): Promise<void> {
    if (!this.canManageCatalog()) { return; }
    const name = await this.installer.enable();
    if (this.active && name) {
      this.activationBundle = name;
      this.showBundleHighlight(name);
      this.updateActivation();
    }
  }

  private stopVoiceSetup(): void {
    ++this.voiceSetupGeneration;
    this.stopVoiceSetupFollow?.();
    this.stopVoiceSetupFollow = undefined;
    clearTimeout(this.voiceSetupTimer);
    this.voiceSetupTimer = -1;
  }

  private openVoiceActivation(): void {
    this.stopVoiceSetup();
    const generation = this.voiceSetupGeneration;
    this.voiceSetupTimer = setTimeout((): void => { this.stopVoiceSetup(); }, 30000);
    const stop = this.host?.watch('speech/follow', {}, {
      onItem: (frame: Object): void => {
        if (!this.active || generation !== this.voiceSetupGeneration) { return; }
        const provider = desktopVoiceSelectedProvider(readDesktopVoiceCatalog(frame));
        if (provider === undefined || provider.preparation.phase === 'checking') { return; }
        this.stopVoiceSetup();
        if (desktopVoiceNeedsInstallation(provider)) {
          showDesktopVoiceSetup(this.getUIContext(), true, (): void => { this.openBundle(DESKTOP_VOICE_BUNDLE); });
        }
      },
      onError: (_code: string, _message: string): void => {
        if (generation === this.voiceSetupGeneration) { this.stopVoiceSetup(); }
      },
      onEnd: (): void => {
        if (generation === this.voiceSetupGeneration) { this.stopVoiceSetup(); }
      }
    });
    if (generation === this.voiceSetupGeneration) { this.stopVoiceSetupFollow = stop; }
    else { stop?.(); }
  }

  private async openCuaActivation(): Promise<void> {
    const host = this.host;
    if (host === undefined || this.tab !== 'bundles') { return; }
    const generation = ++this.cuaActivationGeneration;
    const current = (): boolean => this.active && this.host === host && this.cuaActivationGeneration === generation &&
      this.tab === 'bundles' && this.bundles.some((row: DesktopPluginRow): boolean => row.id === DESKTOP_CUA_BUNDLE && row.enabled);
    const replies = await Promise.all([
      host.call('cuaAccess/systemStatus', {}, 15000, undefined, true),
      host.call('cuaAccess/ptcConfiguration', {}, 15000, undefined, true)
    ]);
    if (!current()) { return; }
    const system = replies[0].ok ? readDesktopCuaSystem(replies[0].value) : undefined;
    const runtime = replies[1].ok ? readDesktopCuaPtc(replies[1].value) : undefined;
    if ((system === undefined && runtime === undefined) ||
      (system?.platform === 'darwin' && system.accessibility && system.screenRecording) ||
      (system?.platform === 'windows' && system.sessionLocked === false && system.captureAvailable)) { return; }
    let message: Resource = $r('app.string.desktop_cua_setup_mac_body');
    if (system === undefined) { message = $r('app.string.desktop_cua_setup_query_failed'); }
    else if (system.platform === 'windows') {
      message = system.sessionLocked === undefined ? $r('app.string.desktop_cua_setup_windows_unknown') :
        (system.sessionLocked ? $r('app.string.desktop_cua_setup_windows_locked') :
          $r('app.string.desktop_cua_setup_windows_capture'));
    }
    this.getUIContext().showAlertDialog({
      title: system?.platform === 'windows' ? $r('app.string.desktop_cua_setup_windows_title') :
        $r('app.string.desktop_cua_setup_mac_title'),
      message: message, systemMaterial: dialogMaterial(), autoCancel: true,
      primaryButton: { value: $r('app.string.desktop_cua_setup_later'), action: (): void => {} },
      secondaryButton: { value: $r('app.string.desktop_cua_setup_open'),
        action: (): void => { if (current()) { this.openBundle(DESKTOP_CUA_BUNDLE); } } }
    });
  }

  private updateActivation(): void {
    if (!this.active) { return; }
    const catalog = this.installer.takeCatalogActivation();
    if (catalog) {
      this.activationBundle = catalog;
      // 原版 `plugins.bundle.activation` 与原生引导同源：同一个"刚启用"的包。
      this.slotActivationBundle = catalog;
    }
    // 包被停用 / 卸载后原版不会再渲染该槽：跟着收回，避免留一张过期贡献卡。
    // 目录还没读到（bundles 为空）时不清，否则安装完成那一拍会把目标误清掉。
    if (this.slotActivationBundle.length > 0 && this.bundles.length > 0 &&
      !this.bundles.some((row: DesktopPluginRow): boolean => row.id === this.slotActivationBundle && row.enabled)) {
      this.slotActivationBundle = '';
    }
    if (this.activationShowing && (this.activationShowing !== this.activationBundle ||
      (this.connectorAccounts.linked &&
        this.connectorAccounts.byBundle(this.activationShowing)?.phase !== 'disconnected'))) {
      this.closeConnectorDialog();
    }
    if (this.installOpening) { return; }
    if (this.activationBundle === DESKTOP_VOICE_BUNDLE) {
      if (!this.bundles.some((row: DesktopPluginRow): boolean => row.id === DESKTOP_VOICE_BUNDLE && row.enabled)) { return; }
      if (this.installDialog >= 0) { this.closeInstall(); return; }
      this.activationBundle = '';
      this.openVoiceActivation();
      return;
    }
    if (this.activationBundle === DESKTOP_CUA_BUNDLE) {
      if (!this.bundles.some((row: DesktopPluginRow): boolean => row.id === DESKTOP_CUA_BUNDLE && row.enabled)) { return; }
      if (this.installDialog >= 0) { this.closeInstall(); return; }
      this.activationBundle = '';
      this.openCuaActivation().catch((): void => {});
      return;
    }
    if (!this.connectorAccounts.linked) { return; }
    if (!this.activationBundle ||
      !this.bundles.some((row: DesktopPluginRow): boolean => row.id === this.activationBundle && row.enabled)) { return; }
    const account = this.connectorAccounts.byBundle(this.activationBundle);
    if (account === undefined) { return; }
    if (account.phase === 'connected' || account.phase === 'unavailable') { this.activationBundle = ''; return; }
    const prompt = account.activation;
    if (this.connectorOpening || this.connectorDialog >= 0 ||
      account.phase !== 'disconnected' || prompt === undefined) { return; }
    if (this.installDialog >= 0) { this.closeInstall(); return; }
    this.showConnectorDialog(account, prompt, true, (): void => {
      const latest = this.connectorAccounts.byBundle(account.packageName);
      if (latest?.key !== account.key || latest.phase !== 'disconnected') { return; }
      this.openBundle(account.packageName);
      if (latest.connect !== undefined) { this.connectorAccounts.run(latest, latest.connect, true); }
    });
  }

  private accountAction(account: DesktopConnectorAccount, action: DesktopConnectorAction): void {
    if (action.confirm === undefined) {
      this.connectorAccounts.run(account, action);
    } else {
      this.showConnectorDialog(account, action.confirm, false, (): void => { this.connectorAccounts.run(account, action); });
    }
  }

  @Builder
  private ConnectorDialog(accountKey: string, data: DesktopConnectorPrompt, activation: boolean, action: () => void) {
    DesktopConnectorDialog({ accounts: this.connectorAccounts, prompt: data, accountKey: accountKey, activation: activation,
      onDismiss: (): void => { this.dismissConnectorDialog(); },
      onConfirm: (): void => { if (this.active && this.connectorAccounts.linked && !this.connectorClosing &&
        this.connectorDialog >= 0) { this.dismissConnectorDialog(); action(); } } })
  }

  private async showConnectorDialog(account: DesktopConnectorAccount, data: DesktopConnectorPrompt, activation: boolean,
    action: () => void): Promise<void> {
    if (!this.active || this.connectorOpening || this.connectorDialog >= 0) { return; }
    this.connectorOpening = true;
    this.activationShowing = activation ? account.packageName : '';
    const prompt = this.getUIContext().getPromptAction();
    let disappeared = false;
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({
        builder: (): void => { this.ConnectorDialog(account.key, data, activation, action); },
        alignment: DialogAlignment.Center, width: Math.max(240, Math.min(442, this.paneWidth - 28)),
        isModal: true, autoCancel: true, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (dismiss): void => {
          if (!this.connectorClosing) { this.forgetConnectorActivation(); }
          this.connectorClosing = true;
          dismiss.dismiss();
        },
        onDidDisappear: (): void => {
          disappeared = true;
          if (!this.connectorClosing) { this.forgetConnectorActivation(); }
          this.connectorDialog = -1;
          this.connectorClosing = false;
          this.activationShowing = '';
          this.updateActivation();
        }
      });
      if (!disappeared) {
        this.connectorDialog = id;
        if (!this.active) { this.closeConnectorDialog(); }
      }
    } catch (_) {
      this.forgetConnectorActivation();
      this.activationShowing = '';
      if (this.active) { prompt.showToast({ message: $r('app.string.desktop_connector_failed') }); }
    } finally {
      this.connectorOpening = false;
      this.updateActivation();
    }
  }

  private forgetConnectorActivation(): void {
    if (this.activationShowing === this.activationBundle) { this.activationBundle = ''; }
  }

  private dismissConnectorDialog(): void {
    if (this.connectorDialog < 0 || this.connectorClosing) { return; }
    this.forgetConnectorActivation();
    this.closeConnectorDialog();
  }

  private closeConnectorDialog(): void {
    if (this.connectorDialog < 0 || this.connectorClosing) { return; }
    this.connectorClosing = true;
    this.getUIContext().getPromptAction().closeCustomDialog(this.connectorDialog);
  }

  private resetVersions(): void {
    this.versionRead++;
    this.versionProbe = undefined;
    this.versionChecking = false;
    this.versionOwner = '';
    this.versionInstalled = '';
    this.versions = [];
    this.versionListed = false;
    this.versionExpanded = false;
    this.showPrereleases = false;
    this.recommendedVersion = '';
    this.versionStatus = '';
    this.versionFailureProblem = '';
    this.versionFailureAttempts = [];
    this.versionAttempts = [];
    this.versionCheckedAt = 0;
    this.versionRegistry = undefined;
    this.versionOmitted = 0;
    this.versionFallbackHintOpen = false;
  }

  private canCheckVersions(row: DesktopPluginRow): boolean {
    return row.update === 'registry' && row.installed && row.removable && !row.unsupportedPlatform &&
      row.availability !== 'installation' && row.availability !== 'missing';
  }

  private hasAvailableUpdate(row: DesktopPluginRow): boolean {
    if (this.hasCatalogUpdate(row)) { return true; }
    return this.canCheckVersions(row) && this.versionScanState.results.some((result: DesktopPluginVersionResult): boolean =>
      result.name === row.id && result.installed === row.version && result.recommendedVersion.length > 0);
  }

  private hasCatalogUpdate(row: DesktopPluginRow): boolean {
    return row.catalogUpdate && row.installed && row.removable && row.availability === 'profile' &&
      !!row.source && !!row.version && !!row.installSpec && !!row.installVersion &&
      (row.version !== row.installVersion || ((row.source.startsWith('link:') || row.installSpec.startsWith('link:')) &&
        row.source !== row.installSpec));
  }

  private showVersionResult(result: DesktopPluginVersionResult, expanded: boolean = false): void {
    this.resetVersions();
    this.versionOwner = result.name;
    this.versionInstalled = result.installed;
    this.versionRegistry = result.registry;
    this.versions = result.versions;
    this.versionListed = result.status === 'listed';
    this.recommendedVersion = result.recommendedVersion;
    this.versionOmitted = result.omitted;
    this.versionAttempts = result.attempts ?? [];
    this.versionCheckedAt = Date.now();
    if (result.status === 'refused') {
      this.versionStatus = result.reason;
      this.versionFailureProblem = result.problem ?? '';
      this.versionFailureAttempts = result.attempts ?? [];
    } else if (!result.versions.some((entry: DesktopPluginVersionEntry): boolean => entry.installable)) {
      this.versionStatus = $r('app.string.desktop_plugin_versions_none_installable');
    }
    this.versionExpanded = expanded && (this.versions.length > 0 || this.versionFailureAttempts.length > 0);
  }

  private visibleVersions(): DesktopPluginVersionEntry[] {
    return this.showPrereleases ? this.versions : this.versions.filter((entry: DesktopPluginVersionEntry): boolean => !entry.prerelease);
  }

  private toggleVersionList(): void {
    if (this.versionListed ? this.versions.length === 0 : this.versionFailureAttempts.length === 0) { return; }
    this.versionExpanded = !this.versionExpanded;
    if (!this.versionExpanded) { this.showPrereleases = false; }
  }

  private ensureDetailVersions(): void {
    if (!this.active || !this.detailName || !this.canManageCatalog()) { return; }
    const row = this.bundles.find((item: DesktopPluginRow): boolean => item.id === this.detailName);
    if (row === undefined || !this.canCheckVersions(row)) { return; }
    const cached = this.versionScan?.result(row.id);
    if (cached === undefined) { this.listVersions(row); }
    else if (this.versionOwner !== row.id || this.versionInstalled !== row.version) { this.showVersionResult(cached); }
  }

  private async listVersions(row: DesktopPluginRow, retry: boolean = false): Promise<void> {
    const scan = this.versionScan;
    const probe = this.versionProbe;
    if (!this.active || !this.canManageCatalog() || this.detailName !== row.id || scan === undefined ||
      !this.canCheckVersions(row) || this.busy || this.maintenance.phase === 'running' ||
      (probe?.name === row.id && probe.version === row.version && probe.source === row.source)) { return; }
    const expanded = this.versionOwner === row.id && this.versionInstalled === row.version && this.versionExpanded;
    this.resetVersions();
    const read = this.versionRead;
    this.versionProbe = { name: row.id, version: row.version, update: row.update, source: row.source };
    this.versionChecking = true;
    try {
      const result = await scan.check(row.id, retry);
      const current = this.bundles.find((item: DesktopPluginRow): boolean => item.id === row.id);
      if (this.active && read === this.versionRead && this.versionScan === scan && this.detailName === row.id &&
        this.canManageCatalog() && current !== undefined && current.version === row.version &&
        current.source === row.source && result !== undefined) {
        this.showVersionResult(result, expanded);
      }
    } finally {
      if (read === this.versionRead) {
        this.versionProbe = undefined;
        this.versionChecking = false;
      }
    }
  }

  private offerRegistryUpdate(row: DesktopPluginRow, version: string, recommendedOnly: boolean = false): void {
    const current = this.bundles.find((item: DesktopPluginRow): boolean => item.id === row.id);
    if ((recommendedOnly ? version !== this.recommendedVersion : !this.versionExpanded) ||
      !this.canManageCatalog() || this.detailName !== row.id || this.maintenanceOpening || this.maintenanceDialog >= 0 ||
      this.installer.busy() || this.busy || current === undefined || current.readOnly ||
      !this.canCheckVersions(current) || current.source !== row.source || current.version !== row.version ||
      this.versionOwner !== row.id || this.versionInstalled !== row.version ||
      !this.visibleVersions().some((info: DesktopPluginVersionEntry): boolean => info.version === version && info.installable)) { return; }
    if (this.maintenance.offerUpdate(row.id, row.title, this.versionInstalled, version, this.versionRegistry)) {
      this.registryUpdateTarget = current;
      this.openMaintenance();
    }
  }

  private offerRemove(row: DesktopPluginRow): void {
    const current = this.bundles.find((item: DesktopPluginRow): boolean => item.id === row.id);
    if (!this.canManageCatalog() || !this.matchesRemovalTarget(current, row) || this.maintenanceOpening || this.maintenanceDialog >= 0 ||
      this.installer.busy() || this.busy) { return; }
    if (this.maintenance.offerRemove(row.id, current?.title ?? row.title)) {
      this.removalTarget = current;
      this.openMaintenance();
    }
  }

  private matchesRemovalTarget(current: DesktopPluginRow | undefined, target: DesktopPluginRow | undefined): boolean {
    return current !== undefined && target !== undefined && current.removable && !current.readOnly &&
      current.id === target.id && current.version === target.version && current.source === target.source;
  }

  private offerCatalogUpdate(row: DesktopPluginRow): void {
    const current = this.bundles.find((item: DesktopPluginRow): boolean => item.id === row.id);
    if (!this.canManageCatalog() || current === undefined || !this.hasCatalogUpdate(current) || current.version !== row.version ||
      current.source !== row.source || current.installSpec !== row.installSpec || current.installVersion !== row.installVersion ||
      this.maintenanceOpening || this.maintenanceDialog >= 0 || this.installer.busy() || this.busy) { return; }
    if (this.maintenance.offerCatalogUpdate(row.id, row.title, row.installVersion,
      { fromVersion: row.version, fromSource: row.source, targetSpec: row.installSpec })) {
      this.openMaintenance();
    }
  }

  @Builder
  private MaintenanceDialog() {
    DesktopPluginMaintenanceDialog({ model: this.maintenance, codeFamily: this.codeFamily,
      sourceName: this.maintenanceSourceName(),
      onClose: (): void => { this.closeMaintenance(); },
      onConfirm: (): void => { this.confirmMaintenance(); },
      onApproveBuilds: (): void => { this.approveMaintenanceBuilds(); } })
  }

  private updateSourceSpecLabel(spec: string): string {
    return spec.replace(/^git\+/i, '').replace(/#.*$/s, '').replace(/^[a-z]+:\/\//i, '').replace(/\.git$/i, '');
  }

  /** WebUI versions.tsx:48-51 sourceName: registry name, or a pinned Git spec's repository. */
  private maintenanceSourceName(): string {
    if (this.maintenance.catalog !== undefined) {
      return this.updateSourceSpecLabel(this.maintenance.catalog.targetSpec || this.maintenance.catalog.fromSource);
    }
    if (this.marketUpdateTarget !== undefined) {
      return this.updateSourceSpecLabel(this.marketUpdateTarget.spec);
    }
    if (this.versionOwner.length > 0 && this.versionOwner === this.maintenance.name) {
      return this.versionRegistryName(this.versionRegistry ?? null);
    }
    return '';
  }

  private checkedTimeLabel(): string {
    const time = new Date(this.versionCheckedAt);
    const pad = (value: number): string => value < 10 ? '0' + String(value) : String(value);
    return pad(time.getHours()) + ':' + pad(time.getMinutes());
  }

  private async openMaintenance(): Promise<void> {
    this.maintenanceOpening = true;
    const prompt = this.getUIContext().getPromptAction();
    const removal = this.maintenance.action === 'remove';
    let disappeared = false;
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.MaintenanceDialog(); },
        // WebUI 更新弹层是 `PluginManagerPage.module.css:2214-2216` `.updateDialog{width:min(460px,
        // 100%)}`，卸载确认走默认 `Modal{width:min(380px,100%)}`（`Modal.module.css:36-41`）。
        alignment: DialogAlignment.Center,
        width: Math.max(240, Math.min(removal ? 380 : 460, this.paneWidth - (removal ? 24 : 48))),
        isModal: true, autoCancel: removal, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onWillDismiss: (action): void => {
          if (removal) { this.removalTarget = undefined; }
          if (this.registryUpdateTarget !== undefined || this.marketUpdateTarget !== undefined) { this.maintenance.close(); }
          if (removal || this.maintenance.phase !== 'running') { action.dismiss(); }
        },
        onDidDisappear: (): void => {
          disappeared = true;
          this.maintenanceDialog = -1;
          this.registryUpdateTarget = undefined;
          this.marketUpdateTarget = undefined;
          this.removalTarget = undefined;
          this.maintenance.close();
        }
      });
      if (!disappeared) {
        if (this.active) { this.maintenanceDialog = id; }
        else { prompt.closeCustomDialog(id); }
      }
    } catch (_) {
      this.maintenance.close();
      this.registryUpdateTarget = undefined;
      this.marketUpdateTarget = undefined;
      this.removalTarget = undefined;
      if (this.active) { prompt.showToast({ message: $r('app.string.desktop_plugin_install_open_failed') }); }
    } finally {
      this.maintenanceOpening = false;
    }
  }

  private closeMaintenance(): void {
    if (this.maintenance.action === 'remove') { this.removalTarget = undefined; }
    if (this.registryUpdateTarget !== undefined || this.marketUpdateTarget !== undefined) { this.maintenance.close(); }
    if (this.maintenanceDialog >= 0) {
      this.getUIContext().getPromptAction().closeCustomDialog(this.maintenanceDialog);
    }
  }

  private async confirmMaintenance(): Promise<void> {
    if (!this.canManageCatalog() || this.maintenance.phase !== 'confirm') { return; }
    const name = this.maintenance.name;
    const current = this.bundles.find((row: DesktopPluginRow): boolean => row.id === name);
    if (this.maintenance.action === 'remove') {
      await this.confirmRemoval(name, current);
      return;
    }
    const catalog = this.maintenance.catalog;
    const registry = catalog === undefined && current !== undefined && this.canCheckVersions(current);
    const catalogChanged = catalog !== undefined && (current === undefined || !this.hasCatalogUpdate(current) ||
      current.version !== catalog.fromVersion || current.source !== catalog.fromSource ||
      current.installSpec !== catalog.targetSpec || current.installVersion !== this.maintenance.toVersion);
    const target = this.registryUpdateTarget;
    const registryChanged = target !== undefined && (!registry || current === undefined || current.readOnly ||
      this.detailName !== target.id || current.id !== target.id || current.source !== target.source ||
      current.version !== target.version || this.versionOwner !== name || this.versionInstalled !== target.version ||
      !this.versions.some((entry: DesktopPluginVersionEntry): boolean =>
        entry.installable && entry.version === this.maintenance.toVersion));
    const marketTarget = this.marketUpdateTarget;
    const marketChanged = marketTarget !== undefined && !this.marketUpdateCurrent(marketTarget, current);
    if (catalogChanged || registryChanged || marketChanged) {
      this.closeMaintenance();
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_plugin_updates_stale') });
      return;
    }
    if (!await this.maintenance.confirm() || !this.active) { return; }
    if (this.versionOwner === name &&
      (this.maintenance.application === 'applied' || this.maintenance.application === 'restart-required')) {
      this.resetVersions();
    }
    const loaded = await this.refresh();
    if (!this.active) { return; }
    if (loaded && registry && !this.maintenance.connectionLost) {
      const row = this.bundles.find((item: DesktopPluginRow): boolean => item.id === name);
      if (row !== undefined) { await this.listVersions(row); }
    }
    if (this.tab === 'market') { this.searchMarket(false); }
  }

  /** WebUI `UpdateDialog.onApproveBuilds`: allow the failed target's install scripts and rerun the update. */
  private async approveMaintenanceBuilds(): Promise<void> {
    if (!this.canManageCatalog() || this.maintenance.phase !== 'done' ||
      this.maintenance.pendingBuilds.length === 0) { return; }
    const name = this.maintenance.name;
    if (!await this.maintenance.approveBuilds() || !this.active) { return; }
    if (this.versionOwner === name &&
      (this.maintenance.application === 'applied' || this.maintenance.application === 'restart-required')) {
      this.resetVersions();
    }
    await this.refresh();
    if (!this.active) { return; }
    if (this.tab === 'market') { this.searchMarket(false); }
  }

  private async confirmRemoval(name: string, current: DesktopPluginRow | undefined): Promise<void> {
    if (this.busy || this.maintenance.phase !== 'confirm' || this.maintenanceDialog < 0 ||
      this.removalTarget === undefined) { return; }
    if (this.detailName !== name || !this.matchesRemovalTarget(current, this.removalTarget)) {
      this.closeMaintenance();
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_plugin_remove_stale') });
      return;
    }
    this.busy = true;
    try {
      if (!await this.maintenance.confirm((): void => {
        this.operationCompatibility = undefined;
        this.status = '';
        this.statusDetail = '';
        this.closeMaintenance();
      }) || !this.active) { return; }
      const removed = this.maintenance.application === 'applied';
      this.operationCompatibility = this.maintenance.compatibility;
      const failure: Resource = this.maintenance.connectionLost ?
        $r('app.string.desktop_plugin_maintenance_unknown') : $r('app.string.desktop_plugin_maintenance_failed');
      if (removed) {
        this.status = '';
        this.statusDetail = '';
      } else if (this.maintenance.application === 'restart-required') {
        this.status = this.restartStatusText(this.maintenance.restartReason);
        this.statusDetail = '';
      } else if (this.maintenance.problemHasError) {
        // WebUI `presentation.ts:101-124`：类型化拒绝码逐码本地化；operation-error/无码只认 diagnostic，
        // 空则本地化兜底，绝不透出 Host 的裸 code / 原始 error.message。
        const code = this.maintenance.problemCode === 'operation-error' ? '' : this.maintenance.problemCode;
        this.status = this.failedStatus('uninstall',
          this.managementReason(code, this.maintenance.problemDiagnostic, this.maintenance.problemPlatforms));
        this.statusDetail = '';
      } else if (this.maintenance.problem !== '') {
        this.status = this.failedStatus('uninstall', this.maintenance.problem);
        this.statusDetail = '';
      } else if (this.maintenance.problemFallback !== undefined) {
        this.status = this.failedStatus('uninstall', this.maintenance.problemFallback ?? '');
        this.statusDetail = '';
      } else {
        this.status = this.failedStatus('uninstall', failure);
        this.statusDetail = '';
      }
      await this.refresh();
      if (!this.active) { return; }
      if (removed && this.detailName === name && desktopPluginTextEmpty(this.catalogError) &&
        !this.bundles.some((row: DesktopPluginRow): boolean => row.id === name && row.installed)) {
        this.closeBundle();
      }
      if (this.tab === 'market') { this.searchMarket(false); }
    } finally {
      this.busy = false;
    }
  }

  private bundleToggleId(name: string, detail: boolean): string {
    return (detail ? 'desktopPluginDetailToggle-' : 'desktopPluginToggle-') + name;
  }

  private restorePendingBundleToggleFocus(generation: number): void {
    const intent = this.pendingBundleToggleFocus;
    if (intent === undefined || intent.generation !== generation) { return; }
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      const current = this.pendingBundleToggleFocus;
      if (current === undefined || current.generation !== generation) { return; }
      // Only restore on the same live host/tab/bundle; bail if the user navigated away
      // or focus legitimately moved to another control.
      if (!this.active || this.host !== current.host || this.tab !== current.tab ||
        this.moreOpen !== current.moreOpen || this.detailName !== current.detailName ||
        !this.canManageCatalog() ||
        current.id !== this.bundleToggleId(current.name, current.detailName === current.name) ||
        (this.bundleToggleFocusId.length > 0 && this.bundleToggleFocusId !== current.id)) {
        this.clearBundleToggleFocusIntent();
        return;
      }
      const row = this.bundles.find((item: DesktopPluginRow): boolean => item.id === current.name);
      // Retry while the row still shows the old value or the remounted/disabled switch is absent.
      if (row === undefined || row.enabled !== current.enabled || !this.bundleSwitchEnabled(row) ||
        !this.getUIContext().getFrameNodeById(current.id)) {
        if (current.attempts < 6) {
          current.attempts++;
          this.restorePendingBundleToggleFocus(generation);
        } else if (!this.catalogBusy) {
          this.clearBundleToggleFocusIntent();
        }
        return;
      }
      try {
        this.getUIContext().getFocusController().requestFocus(current.id);
        this.bundleToggleFocusId = current.id;
        this.pendingBundleToggleFocus = undefined;
      } catch (_) {
        if (current.attempts < 6) {
          current.attempts++;
          this.restorePendingBundleToggleFocus(generation);
        }
      }
    }));
  }

  private primaryFill(key: string, active: boolean = true): Resource {
    return active && this.primaryHover === key ?
      $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_surface_label_primary');
  }

  private setPrimaryHover(key: string, isHover: boolean): void {
    if (isHover) { this.primaryHover = key; } else if (this.primaryHover === key) { this.primaryHover = ''; }
  }

  private async toggleBundle(name: string, enabled: boolean): Promise<void> {
    const host = this.host;
    const row = this.bundles.find((item: DesktopPluginRow): boolean => item.id === name);
    if (!this.active || host === undefined || row === undefined ||
      !this.bundleSwitchEnabled(row) || row.enabled === enabled) { return; }
    if (enabled && row.availability === 'missing') {
      this.openInstall('', '', { name: row.id, version: row.installVersion, spec: row.installSpec,
        description: row.description });
      return;
    }
    if (!enabled && this.activationBundle === row.id) { this.activationBundle = ''; }
    if (!enabled && row.id === DESKTOP_CUA_BUNDLE) { this.cuaActivationGeneration++; }
    if (!enabled && row.id === DESKTOP_VOICE_BUNDLE) { this.stopVoiceSetup(); }
    // Capture explicit intent before the host refresh remounts the native switch. The keyboard
    // intent survives a blur that may otherwise occur before onChange is dispatched.
    const focusedToggle = this.bundleToggleKeyFocusId || this.bundleToggleFocusId;
    this.bundleToggleKeyFocusId = '';
    const generation = ++this.bundleToggleFocusGeneration;
    this.pendingBundleToggleFocus = undefined;
    const tab = this.tab;
    const moreOpen = this.moreOpen;
    const detailName = this.detailName;
    // 开关立刻动：先本地把这一行的值换掉，宿主目录刷新回来后再以宿主为准覆盖。
    // （此前只在 mutate 的整轮刷新之后才变，肉眼就是「点了要等一会」。）
    row.enabled = enabled;
    this.bundles = this.bundles.slice();
    this.clearBundleConfigRows();
    this.applyingBundle = row.id;
    await this.mutate('pluginManager/setBundleEnabled', { 'name': row.id, 'enabled': enabled }, enabled ? row.id : '',
      enabled ? 'enable' : 'disable');
    // mutate 的门禁可能在 busy 时提前返回：不论结果都清掉应用态。
    if (this.applyingBundle === row.id) { this.applyingBundle = ''; }
    if (!this.active || generation !== this.bundleToggleFocusGeneration || focusedToggle.length === 0) { return; }
    // Do not restore here unconditionally: mutate awaits refresh(), which returns false immediately
    // when a concurrent plugin-manager event holds catalogBusy. Hold the intent and flush it once the
    // final catalog is accepted and rendered (acceptCatalog), or immediately when no refresh was skipped.
    this.pendingBundleToggleFocus = { id: focusedToggle, host: host, tab: tab, moreOpen: moreOpen,
      detailName: detailName, name: name, enabled: enabled, generation: generation, attempts: 0 };
    this.restorePendingBundleToggleFocus(generation);
  }

  private runtimeHostEnabled(id: string): boolean {
    const current = this.plugins.find((item: DesktopPluginRow): boolean => item.id === id);
    return current?.enabled ?? false;
  }

  private async toggleRuntime(id: string, enabled: boolean): Promise<boolean | undefined> {
    if (this.tab !== 'entries' || this.busy || !this.canManageCatalog()) { return this.runtimeHostEnabled(id); }
    const current = this.plugins.find((item: DesktopPluginRow): boolean => item.id === id);
    if (current === undefined || !current.toggle || current.enabled === enabled) {
      return this.runtimeHostEnabled(id);
    }
    const host = this.host;
    await this.mutate('pluginManager/setPluginEnabled', { 'id': id, 'enabled': enabled }, '',
      enabled ? 'rowEnable' : 'rowDisable');
    // mutate() awaited this host's mutate and refresh; echo the value the same host now reports.
    if (!this.active || this.host !== host || this.tab !== 'entries') { return undefined; }
    return this.runtimeHostEnabled(id);
  }

  // WebUI primitives Menu row（Menu.module.css:205-220、:284-298）：行自带 14 图标，文案仍取原键。
  private rowActions(row: DesktopPluginRow): DesktopMenuEntry[] {
    const result: DesktopMenuEntry[] = [];
    if (row.installSpec.length > 0 && !row.unsupportedPlatform && !row.readOnly) {
      result.push({ value: $r('app.string.desktop_market_confirm_install'), icon: $r('app.media.dsh_reference_menu_plus'),
        action: (): void => {
          const current = this.bundles.find((item: DesktopPluginRow): boolean => item.id === row.id);
          if (current?.installSpec === row.installSpec && !current.unsupportedPlatform && !current.readOnly) {
            this.openInstall(row.installSpec);
          }
        } });
    }
    return result;
  }

  @Builder
  private RowMenu(row: DesktopPluginRow) {
    Menu() {
      DesktopMenuRows(this.rowActions(row), 'desktopPluginRowMenu-', (index: number): void => {
        this.rowActions(row)[index]?.action();
      })
    }
    .width(Math.min(240, Math.max(144, this.paneWidth - 24)))
  }

  private marketInstallChoices(entry: Object): DesktopMarketInstallChoice[] {
    if (!this.canManageCatalog() || getString(getRecord(entry, 'installation'), 'status') !== 'not-installed') { return []; }
    const source = this.source;
    return (getArray(entry, 'versions') ?? []).flatMap((row: Object): DesktopMarketInstallChoice[] => {
      const version = getString(row, 'version') ?? '';
      const choice = desktopMarketInstallChoice(source, entry, version, this.marketLocale());
      return choice === undefined ? [] : [choice];
    });
  }

  // The live options for an entry, re-read by name whenever the menu opens. A card may have been
  // rendered before a refresh replaced the entry, so the entry it captured must not decide the list.
  private marketVersionChoices(name: string): DesktopMarketInstallChoice[] {
    if (!this.active || this.tab !== 'market' || !this.canManageCatalog() || name.length === 0) { return []; }
    const entry = this.marketNamedEntry(name);
    return entry === undefined ? [] : this.marketInstallChoices(entry);
  }

  // Everything the menu lists and the confirmation shows. A refresh that moves a version to another
  // registry, spec or commit changes this even though the card status stays "not-installed".
  private marketVersionFingerprint(entry: Object): string {
    const name = getString(entry, 'name') ?? '';
    if (name.length === 0) { return this.computeMarketVersionFingerprint(entry); }
    const cacheKey = this.source + '\u0000' + (this.canManageCatalog() ? '1' : '0') + '\u0000' + name;
    const cached = this.marketFingerprints.get(cacheKey);
    if (cached !== undefined) { return cached; }
    const fingerprint = this.computeMarketVersionFingerprint(entry);
    this.marketFingerprints.set(cacheKey, fingerprint);
    return fingerprint;
  }

  private computeMarketVersionFingerprint(entry: Object): string {
    return JSON.stringify(this.marketInstallChoices(entry).map((choice: DesktopMarketInstallChoice): string =>
      JSON.stringify([choice.version, choice.spec, choice.registry, choice.sourceType, choice.sourceRegistry,
        choice.repository, choice.commit, choice.directory, choice.exempted])));
  }

  /**
   * 卡片上是否要出「版本」按钮：等价于 `marketInstallChoices(entry).length > 0`。
   *
   * 直接判缓存里的指纹是 `'[]'`，省掉每张卡每帧一次全量版本归一化 + 数组分配
   * （指纹本就是同一份选择的 JSON，两者一一对应）。
   */
  private marketEntryOffersInstall(entry: Object): boolean {
    if (!this.active || this.tab !== 'market' || !this.canManageCatalog()) { return false; }
    return this.marketVersionFingerprint(entry) !== '[]';
  }

  // The same fingerprint for a list snapshot; an entry that left the results has no options at all.
  private marketVersionKey(list: Object[], name: string): string {
    const entry = list === this.market ? this.marketNamedEntry(name) :
      list.find((item: Object): boolean => getString(item, 'name') === name);
    return entry === undefined ? '' : this.marketVersionFingerprint(entry);
  }

  private marketNamedEntry(name: string): Object | undefined {
    const list = this.market;
    if (this.marketNamedSource !== list) {
      const index = new Map<string, Object>();
      for (const item of list) {
        const entryName = getString(item, 'name');
        if (entryName !== undefined && !index.has(entryName)) { index.set(entryName, item); }
      }
      this.marketNamedByName = index;
      this.marketNamedSource = list;
    }
    return this.marketNamedByName.get(name);
  }

  @Builder
  private MarketVersionButton(name: string, source: string, host: DesktopHostActions | undefined) {
    DesktopMarketVersionPicker({
      choices: this.marketVersionChoices(name),
      entryName: name,
      menuKey: this.marketVersionKey(this.market, name),
      anchorId: this.marketVersionsId(name),
      ownerEpoch: this.marketDetailFocusGeneration,
      disabled: this.busy,
      paneWidth: this.paneWidth,
      resolveChoices: (entryName: string): DesktopMarketInstallChoice[] => this.marketVersionChoices(entryName),
      resolveChoice: (choice: DesktopMarketInstallChoice): DesktopMarketInstallChoice | undefined =>
        this.marketVersionChoice(choice),
      focusAllowed: (): boolean => this.marketVersionFocusAllowed(name, host, source),
      onOpenChange: (openName: string, open: boolean): void => {
        if (open) { this.marketVersionMenuOpen = openName; }
        else if (this.marketVersionMenuOpen === openName) { this.marketVersionMenuOpen = ''; }
      },
      onChoose: (choice: DesktopMarketInstallChoice): void => { this.openMarketInstallConfirm(choice, true); },
      onStale: (): void => {
        // A read still in flight only fails closed; the retried list says whether the option is gone.
        if (this.marketVersionSettled()) { this.reportStaleMarketInstall(); }
      }
    })
  }

  private marketVersionsId(name: string): string {
    return 'desktopPluginMarketVersions-' + name;
  }

  private marketEntryId(name: string): string {
    return 'desktopPluginMarketEntry-' + name;
  }

  /** 键字段编码：长度前缀分隔，字段里含任意分隔符/引号/换行都不会串键，且不再 JSON.stringify。 */
  private marketKeyPart(value: string | undefined): string {
    const text = value ?? '';
    return text.length + ':' + text;
  }

  private computeMarketCardKey(entry: Object, name: string | undefined): string {
    const target = desktopMarketPrimaryUpdate(entry);
    return this.marketKeyPart(this.source) + this.marketKeyPart(name) +
      this.marketKeyPart(getString(getRecord(entry, 'installation'), 'status')) +
      this.marketKeyPart(target?.version) + this.marketKeyPart(target?.spec) +
      this.marketKeyPart(this.marketVersionFingerprint(entry));
  }

  private marketCardKey(entry: Object): string {
    // The install options belong in the key: a not-installed entry keeps the same status and update
    // target while the index can move a version to another registry, spec or commit. ForEach would
    // reuse the card, and its version button would keep the entry it was first built from.
    const name = getString(entry, 'name');
    if (name === undefined || name.length === 0) { return this.computeMarketCardKey(entry, name); }
    const cacheKey = this.source + '\u0000' + (this.canManageCatalog() ? '1' : '0') + '\u0000' + name;
    const cached = this.marketCardKeys.get(cacheKey);
    if (cached !== undefined) { return cached; }
    const key = this.computeMarketCardKey(entry, name);
    this.marketCardKeys.set(cacheKey, key);
    return key;
  }

  @Builder
  private CardTag(label: Resource, color: Resource, info: boolean) {
    // WebUI `Tag`（`Tag.module.css:5-43`）+ 标题行 `.statusTag`（`PluginManagerPage.module.css:399-404`：10/18、18 高、左右 7）；
    // info 档底为 state-business-primary 10% tint，neutral 档为 bg-module-platform。
    // 缺失/未安装调用点按 WebUI 默认 Tag tone=outline：透明底 + l4 描边 + tertiary。
    Text(label).fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE)
      .fontWeight(FontWeight.Medium).fontColor(info ? color : $r('sys.color.font_tertiary'))
      .height(18).padding({ left: 7, right: 7 })
      .borderRadius(Radius.PILL)
      .backgroundColor(info ? $r('app.color.desktop_state_business_background') : Color.Transparent)
      .border({ width: info ? 0 : 0.5, color: info ? Color.Transparent : $r('app.color.desktop_hairline_l4') })
      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
  }

  private bundleRuntimeProblem(row: DesktopPluginRow): boolean {
    return row.hasError || (row.enabled && row.components.some((part: DesktopPluginComponent): boolean =>
      part.entryId !== '' && this.failedEntryIds.has(part.entryId)));
  }

  /** WebUI `PluginManagerPage.tsx:635-637`：卡片原因行仅在 not-running（已启用但无运行条目）或平台不支持时显示。 */
  private cardReasonVisible(row: DesktopPluginRow): boolean {
    const notRunning = row.enabled &&
      row.components.every((part: DesktopPluginComponent): boolean => !part.entryId);
    return row.hasError && (notRunning || row.errorCode === 'unsupported-platform');
  }

  private cardReasonText(row: DesktopPluginRow): ResourceStr {
    return $r('app.string.desktop_plugin_bundle_error_reason', this.bundleErrorReason(row));
  }

  @Builder
  private BundleStatus(row: DesktopPluginRow, detail: boolean) {
    if (this.bundleRuntimeProblem(row)) {
      // WebUI `statusTag`（PluginManagerPage.module.css:339）的形状 + Tag danger 语义色。
      Text(row.hasError && row.enabled && row.components.every((part: DesktopPluginComponent): boolean => !part.entryId) ?
        $r('app.string.desktop_plugin_list_not_running') : $r('app.string.desktop_plugin_list_problem'))
        .key((detail ? 'desktopPluginDetailStatus-' : 'desktopPluginCardStatus-') + row.id)
        .fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.desktop_state_error_primary')).backgroundColor($r('app.color.desktop_state_error_background_strong'))
        .height(18).padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
    }
  }

  /** WebUI `presentation.ts:54-123` `managementText`：Host 拒绝码逐码本地化；仅 `operation-error` 用 Host 原始 diagnostic。 */
  private bundleErrorReason(row: DesktopPluginRow): string {
    if (row.errorCode === 'unsupported-platform') {
      if (row.errorPlatforms.length === 0) {
        return this.marketText($r('app.string.desktop_plugin_reason_unsupported_platform'));
      }
      const labels = row.errorPlatforms.map((name: string): string => {
        if (name === 'darwin') { return 'macOS'; }
        if (name === 'win32') { return 'Windows'; }
        if (name === 'linux') { return 'Linux'; }
        if (name === 'wsl') { return 'WSL'; }
        return name;
      });
      const joined = labels.length === 1 ? labels[0] :
        labels.slice(0, labels.length - 1).join(this.marketText($r('app.string.desktop_plugin_reason_platform_list_separator'))) +
        this.marketText($r('app.string.desktop_plugin_reason_platform_list_last_separator')) + labels[labels.length - 1];
      return this.fillMarketTemplate($r('app.string.desktop_plugin_reason_unsupported_platform_list'), joined);
    }
    if (row.errorCode === 'incompatible-version') {
      return this.joinSentences(this.marketText($r('app.string.desktop_plugin_reason_incompatible_unnamed')),
        this.marketText($r('app.string.desktop_plugin_reason_incompatible_installed')));
    }
    if (row.errorCode === 'operation-error' || row.errorCode === '') {
      return row.errorDiagnostic || this.marketText($r('app.string.desktop_plugin_reason_operation_error'));
    }
    switch (row.errorCode) {
      case 'management-required': return this.marketText($r('app.string.desktop_plugin_reason_management_required'));
      case 'unaddressable': return this.marketText($r('app.string.desktop_plugin_reason_unaddressable'));
      case 'unknown-plugin': return this.marketText($r('app.string.desktop_plugin_reason_unknown_plugin'));
      case 'invalid-spec': return this.marketText($r('app.string.desktop_plugin_reason_invalid_spec'));
      case 'already-installed': return this.marketText($r('app.string.desktop_plugin_reason_already_installed'));
      case 'ambiguous-install': return this.marketText($r('app.string.desktop_plugin_reason_ambiguous_install'));
      case 'not-bundle': return this.marketText($r('app.string.desktop_plugin_reason_not_bundle'));
      case 'not-removable': return this.marketText($r('app.string.desktop_plugin_reason_not_removable'));
      case 'stop-profile': return this.marketText($r('app.string.desktop_plugin_reason_stop_profile'));
      case 'bundle-in-use': return this.marketText($r('app.string.desktop_plugin_reason_bundle_in_use'));
      case 'stale-approval': return this.marketText($r('app.string.desktop_plugin_reason_stale_approval'));
      case 'unexpected-package': return this.marketText($r('app.string.desktop_plugin_reason_unexpected_package'));
      default: return row.errorDiagnostic || this.marketText($r('app.string.desktop_plugin_reason_operation_error'));
    }
  }

  @Builder
  private BundleDiagnostics(row: DesktopPluginRow) {
    if (row.metadataError !== undefined) {
      Text($r('app.string.desktop_plugin_bundle_error_metadata', row.metadataError))
        .key('desktopPluginBundleMetadataError').width('100%').fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
        .fontColor($r('app.color.desktop_state_error_primary')).copyOption(CopyOptions.LocalDevice)
    }
    if (row.hasError) {
      if (row.errorCompatibility !== undefined) {
        Text($r('app.string.desktop_plugin_bundle_reason_label')).key('desktopPluginBundleHostError')
          .width('100%').fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_state_error_primary'))
        DesktopPluginCompatibilityNotice({ problem: row.errorCompatibility })
      } else {
        Text($r('app.string.desktop_plugin_bundle_error_reason', this.bundleErrorReason(row)))
          .key('desktopPluginBundleHostError').width('100%').fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)
          .fontColor($r('app.color.desktop_state_error_primary')).copyOption(CopyOptions.LocalDevice)
      }
    }
  }

  private bundleSwitchEnabled(row: DesktopPluginRow): boolean {
    return row.toggle && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running' &&
      this.applyingBundle !== row.id;
  }

  private bundleReadOnlyLabel(reason: string): Resource {
    if (reason === 'management-required') { return $r('app.string.desktop_plugin_list_management_required'); }
    if (reason === 'unaddressable') { return $r('app.string.desktop_plugin_list_unaddressable'); }
    return $r('app.string.desktop_plugin_list_read_only');
  }

  private bundleSwitchDescription(row: DesktopPluginRow): string {
    if (this.applyingBundle === row.id) {
      const raw = this.getUIContext().getHostContext()?.resourceManager
        .getStringSync($r('app.string.desktop_plugin_applying_change').id) ?? '';
      return raw.replace('%s', row.title).replace('%1$s', row.title);
    }
    return row.readOnly ? this.getUIContext().getHostContext()?.resourceManager
      .getStringSync(this.bundleReadOnlyLabel(row.readOnlyReason).id) ?? '' : '';
  }

  /** 当前清单里的这一行（0 或 1 个），供开关按 id 取最新状态。 */
  private latestBundleRows(id: string): DesktopPluginRow[] {
    const current = this.bundleById.get(id);
    return current === undefined ? [] : [current];
  }

  @Builder
  private BundleEnableSwitch(row: DesktopPluginRow, detail: boolean) {
    // Use the latest catalog in both the list and the already mounted detail header.
    // 按 id 直接取（`bundleById` 每次清单落地重建），不再在 build 里 filter 全表。
    ForEach(this.latestBundleRows(row.id),
      (current: DesktopPluginRow): void => {
        this.BundleEnableToggle(current, detail)
      }, (current: DesktopPluginRow): string => current.id + (current.enabled ? ':on' : ':off'))
  }

  @Builder
  private BundleEnableToggle(row: DesktopPluginRow, detail: boolean) {
    // WebUI dsh-client-ui-primitives/src/Switch.module.css:5-17 `.switch{width:36;height:20;padding:2}`、
    // :33-41 `.thumb{16×16}`；原生 36×22 的轨道高改 20（缩略块由系统实现，需真机复核视觉）。
    // WebUI `.bundleToggle{gap:8}` + `.toggleProgress{14×14}` 常驻占位，busy 才显示进行中圆点。
    Row({ space: 8 }) {
      Row() {
        if (this.applyingBundle === row.id) {
          Text('').key('desktopPluginApplyingDot-' + row.id).width(6).height(6).borderRadius(3)
            .backgroundColor($r('app.color.desktop_state_business_primary')).accessibilityLevel('no')
        }
      }.width(14).height(14).justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
        .accessibilityLevel('no')
      Toggle({ type: ToggleType.Switch, isOn: row.enabled }).systemMaterial(controlMaterial()).width(36).height(20)
        .borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS).hoverEffect(HoverEffect.None)
        .key(this.bundleToggleId(row.id, detail))
        .id(this.bundleToggleId(row.id, detail))
        .accessibilityText($r('app.string.desktop_plugin_list_toggle', row.title))
        .accessibilityDescription(this.bundleSwitchDescription(row))
        .enabled(this.bundleSwitchEnabled(row))
        .opacity(this.bundleSwitchEnabled(row) ? 1 : 0.5)
        .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
        .onFocus((): void => { this.bundleToggleFocusId = this.bundleToggleId(row.id, detail); })
        .onBlur((): void => {
          if (this.bundleToggleFocusId === this.bundleToggleId(row.id, detail)) { this.bundleToggleFocusId = ''; }
        })
        .onChange((enabled: boolean): void => { this.toggleBundle(row.id, enabled); })
        .onKeyEvent((event: KeyEvent): boolean => {
          const key = event.keyCode;
          const plain = event.type === KeyType.Down && event.metaKey !== 1 &&
            event.getModifierKeyState?.(['Ctrl']) !== true && event.getModifierKeyState?.(['Alt']) !== true;
          if (plain && (key === KeyCode.KEYCODE_SPACE || key === KeyCode.KEYCODE_ENTER ||
            key === KeyCode.KEYCODE_NUMPAD_ENTER)) {
            const id = this.bundleToggleId(row.id, detail);
            // Record focus intent now; a blur may land before onChange once the refresh rebuilds the row.
            this.bundleToggleFocusId = id;
            this.bundleToggleKeyFocusId = id;
          }
          // The native Toggle owns the Space/Enter submit; do not consume or submit here.
          return false;
        })
    }.alignItems(VerticalAlign.Center)
  }

  /**
   * 插件行的业务键：bundle id + 这一行真正会显示出来的标量字段。
   * 旧写法 `JSON.stringify(row)` 每次 build 都把整行序列化一遍（含 components 数组与图标 data url），
   * 任何一个与界面无关的字段（如新组件的 entryId）变化都会换 key，把图标解码、Toggle、
   * 上下文菜单整棵子树重建。这里只拼接标量：显示内容变了才换 key，和原来的重建时机一致。
   */
  private bundleRowKey(row: DesktopPluginRow): string {
    return row.id + (row.enabled ? ':on' : ':off') + (row.toggle ? ':toggle' : '') +
      (row.installed ? ':installed' : '') + (row.removable ? ':removable' : '') + (row.readOnly ? ':readonly' : '') +
      ':' + row.readOnlyReason + (row.beta ? ':beta' : '') + (row.unsupportedPlatform ? ':unsupported' : '') +
      (row.hasError ? ':error' : '') + (row.catalogUpdate ? ':catalog' : '') +
      ':' + row.availability + ':' + row.update + ':' + row.phase + ':' + row.version + ':' + row.installVersion +
      ':' + row.installSpec + ':' + row.source + ':' + row.errorCode + ':' + row.errorDiagnostic + ':' + row.errorPlatforms.join(',') + ':' + row.diagnostic +
      ':' + (row.metadataError ?? '') + (row.errorCompatibility === undefined ? '' : ':compat') +
      ':' + row.title + ':' + row.description + ':' + row.artwork +
      ':' + (row.sourceFacts?.source ?? '') + ':' + (row.sourceFacts?.version ?? '')
  }

  /** 不占布局的高亮环（overlay 层）；淡出由 highlightFade 驱动。 */
  @Builder
  private HighlightRing(id: string) {
    if (this.highlightName === id) {
      Column().width('100%').height('100%').borderRadius(Radius.XL)
        .border({ width: 2, color: $r('app.color.desktop_state_business_border') })
        .opacity(this.highlightFade ? 0 : 1).hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no')
    }
  }

  @Builder
  private BundleCard(row: DesktopPluginRow, group: 'mine' | 'extensions' | 'more') {
    // WebUI PluginManagerPage.module.css:446-463 `.card`（无行内间距）与 `.cardHead{padding:8px;gap:14px}`。
    Column() {
      Row({ space: 14 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 14 }) {
            Column() {
              DesktopPluginArtwork({ icon: row.artwork, packageName: row.id })
            }.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)
              .key('desktopPluginBundleArtwork-' + row.id)
              .border({ width: 0.5, radius: Radius.L, color: $r('app.color.desktop_hairline_l3') })
            Column({ space: 4 }) {
              // WebUI PluginManagerPage.module.css:495-501 `.titleRow{gap:8px;flex-wrap:wrap}`；原版窄宽时标签换行。
              Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
                space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
                Text(row.title).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
                  .fontColor($r('sys.color.font_primary'))
                  .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
                if (row.beta) {
                  // WebUI 列表实验标签 = `Tag tone="info"`（`PluginManagerPage.tsx` → `Tag.module.css`）。
                  this.CardTag($r('app.string.desktop_plugin_list_experimental_tag'),
                    $r('app.color.desktop_state_business_primary'), true)
                }
                this.BundleStatus(row, false)
                if (row.availability === 'missing') {
                  this.CardTag(row.installed ? $r('app.string.desktop_plugin_list_missing_files') :
                    $r('app.string.desktop_plugin_list_not_installed'), $r('sys.color.font_secondary'), false)
                }
                if (this.hasAvailableUpdate(row)) {
                  Text($r('app.string.desktop_plugin_updates_badge')).fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE)
                    .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_state_business_primary')).height(18)
                    .padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
                    .backgroundColor($r('app.color.desktop_state_business_background'))
                    .key('desktopPluginAvailableUpdate-' + row.id)
                }
              }.width('100%')
              if (row.description) {
                // WebUI 的插件卡片描述用三级色（dsh-client-ui-plugin-manager/src/client/
                // PluginManagerPage.module.css:504 的 .cardDesc：13/18 + label-tertiary）；
                // 此前用 secondary，和标题、开关说明糊在同一层灰里。
                Text(row.description).fontSize(Fs.COMPACT).lineHeight(18).fontColor($r('sys.color.font_tertiary'))
                  .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              }
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }.width('100%')
        }.padding({ top: 8, bottom: 8 }).borderRadius(Radius.XL).layoutWeight(1).key('desktopPluginBundle-' + row.id)
          .id(this.bundleCardId(row.id)).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onTouch((event: TouchEvent): void => { this.trackPluginCardTouch('bundle:' + row.id, event); })
          // 悬停 / 按压底色由外层卡片统一承担（连右侧开关一起），这里关掉按钮自带的那一层。
          .hoverEffect(HoverEffect.None)
          .onClick((): void => { this.openBundleFromCard(row, group); })
          .onDisAppear((): void => { this.releasePluginCardPress('bundle:' + row.id); })
          .onKeyEvent((event: KeyEvent): boolean =>
            this.activateOnEnter(event, (): void => { this.openBundleFromCard(row, group); }))
        this.BundleEnableSwitch(row, false)
      }.width('100%').padding({ right: 8 })
      if (row.metadataError !== undefined) {
        Text($r('app.string.desktop_plugin_bundle_error_metadata', row.metadataError))
          .key('desktopPluginCardMetadataError-' + row.id).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
          .fontColor($r('app.color.desktop_state_error_primary'))
          .margin({ left: 62, right: 8, bottom: 8 }).copyOption(CopyOptions.LocalDevice)
      }
      if (this.cardReasonVisible(row)) {
        // WebUI `PluginManagerPage.tsx:635-637`：卡片原因行只在 not-running 或 unsupported-platform 时出现一行，
        // unsupported-platform 直接显示平台句（不再叠加下面独立的「宿主平台不支持」重复行）。
        Text(this.cardReasonText(row))
          .key('desktopPluginCardReason-' + row.id).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
          .fontColor($r('app.color.desktop_state_error_primary')).margin({ left: 62, right: 8, bottom: 8 })
          .copyOption(CopyOptions.LocalDevice)
      }
    }.key('desktopPluginCard-' + row.id).width('100%').alignItems(HorizontalAlign.Start)
      .borderRadius(Radius.XL)
      // WebUI `PluginManagerPage.module.css:407-427` `.card[data-plugin-highlight]`：box-shadow 外扩 2px 环，
      // 不占布局；用 overlay 描边代替 border，避免未高亮时也内缩 4px；2400ms 内后 1080ms 淡出。
      .overlay(this.HighlightRing(row.id), { align: Alignment.Center })
      // 整行（左侧图标 / 标题 / 右侧开关）共用一块悬停底色：开关不再像浮在外面。
      .backgroundColor(this.pluginCardFill(this.hoveredBundleCard, row.id, 'bundle:' + row.id))
      .onHover((hovered: boolean): void => { this.bundleCardHover(row.id, hovered); })
      .hoverEffect(HoverEffect.None)
  }

  @Builder
  private BundleCards(group: 'mine' | 'extensions' | 'more') {
    Column({ space: 2 }) {
      ForEach(group === 'more' ? this.bundleCards.more :
        group === 'extensions' ? this.bundleCards.extensions : this.bundleCards.mine, (row: DesktopPluginRow): void => {
        this.BundleCard(row, group)
      }, (row: DesktopPluginRow): string => this.bundleRowKey(row))
    }.width('100%').alignItems(HorizontalAlign.Start)
      // WebUI 用 `margin:0 -8px` 让卡片悬停面向外扩 8；ArkUI 这边外层是 Scroll，负外边距会被裁掉
      // （真机表现：卡片左侧连同图标被切一条）。改为卡片贴齐内容区、不设左右内距，
      // 高亮采用 Scroll 可见宽度，整行（图标 / 标题 / 右侧开关）是一块完整的悬停面，左右都不再被裁。
  }

  @Builder
  private InstalledBundleGroups() {
    // 启用引导单独一层：空槽不占位，内容出现时由槽位自己的 spacingBelow 给出 32。
    Column() {
      // 原版页面根的启用引导层：装在列表之上，未注册 0 高不占位。
      this.BundleActivationSlot()
      // Retain the native settings cards and forms. A single optional surface hosts
      // the official live controls and their own exact ItemDetail navigation.
      // acceptCatalog 已确认当前 Host 的清单。市场索引仍可能在读取，不能等它结束才挂载。
      // R25-6：`plugins.item.control` 只可能来自第三方贡献；零第三方时不创建控制卡整页
      // （旧实现每次进列表都拉起一整份 WebUI，量不到卡片还要驻留到 45s 超时）。
      if (this.hasThirdPartyBundles()) {
        if (this.active && this.tab === 'bundles' && this.canManageCatalog() && this.catalogLoaded &&
          desktopPluginTextEmpty(this.catalogError)) {
          DesktopPluginManagerSlot({
            slot: DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL,
            target: 'cards',
            launchUrl: this.surfaceUrl,
            pluginEpoch: this.slotPluginEpoch,
            compact: this.paneWidth < 640,
            slotEnabled: !this.busy,
            optional: true,
            // 异步注册或卡片与详情交接时可能短暂为空，继续等待同一页面的高度回报。
            fallbackOnEmpty: false,
            spacingBelow: 12,
            onManagerTabs: this.managerTabsSink()
          })
        }
      }
      Column({ space: 32 }) {
      if (this.basicScopes.length > 0) { this.BasicSettingsCards() }
      if (this.bundleCards.more.length > 0) {
        Column({ space: 8 }) {
          Row({ space: 8 }) {
            Text($r('app.string.desktop_plugin_list_experimental')).fontSize(Fs.SECONDARY).lineHeight(22)
              .fontWeight(FontWeight.Medium).layoutWeight(1)
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Row({ space: 4 }) {
                Text($r('app.string.desktop_plugin_list_more')).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_secondary'))
                Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14)
                  .supportSvg2(true).draggable(false).accessibilityLevel('no')
              }
            }.key(DESKTOP_PLUGIN_SHOW_MORE_ID).id(DESKTOP_PLUGIN_SHOW_MORE_ID)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.showMore(true); })
              .onKeyEvent((event: KeyEvent): boolean =>
                this.activateOnEnter(event, (): void => { this.showMore(true); })).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
          }.width('100%')
          if (this.bundleCards.extensions.length > 0) { this.BundleCards('extensions') }
        }.key('desktopPluginGroupExtensions').width('100%').alignItems(HorizontalAlign.Start)
      }
      if (this.bundleCards.mine.length > 0) {
        Column({ space: 8 }) {
          Text($r('app.string.desktop_plugin_list_installed')).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium)
          this.BundleCards('mine')
        }.key('desktopPluginGroupInstalled').width('100%').alignItems(HorizontalAlign.Start)
      }
      if (this.canManageCatalog() && !this.catalogBusy && !this.catalogUnavailable && desktopPluginTextEmpty(this.catalogError) &&
        this.basicScopes.length === 0 && this.bundleCards.more.length === 0 &&
        this.bundleCards.mine.length === 0) {
        Text($r('app.string.desktop_plugin_list_empty')).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontColor($r('sys.color.font_tertiary'))
      }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private MoreHeader() {
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
      space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
      Row({ space: 8 }) {
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_browser_chevron_left_outline')).width(20).height(20).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key(DESKTOP_PLUGIN_MORE_BACK_ID).id(DESKTOP_PLUGIN_MORE_BACK_ID)
          .width(32).height(32).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_plugin_list_back'))
          .onClick((): void => { this.showMore(false); })
          .onKeyEvent((event: KeyEvent): boolean =>
            this.activateOnEnter(event, (): void => { this.showMore(false); })).hoverEffect(HoverEffect.Auto)
        Text($r('app.string.desktop_plugin_list_experimental')).key('desktopPluginMoreTitle')
          .fontSize(this.paneWidth < PLUGIN_HEADER_STACK_WIDTH ? 22 : 26)
          .fontWeight(FontWeight.Medium)
      }.width(this.paneWidth < PLUGIN_HEADER_STACK_WIDTH ? '100%' : 'auto')
        .flexGrow(this.paneWidth < PLUGIN_HEADER_STACK_WIDTH ? 0 : 1).flexShrink(0)
      this.WebCompatibilityAction()
    }.width('100%')
  }

  @Builder
  private PluginManageMenu(row: DesktopPluginRow) {
    if (this.rowActions(row).length > 0) {
      Button($r('app.string.desktop_plugin_list_more'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key('desktopPluginManage-' + row.id).accessibilityText($r('app.string.desktop_plugin_detail_manage', row.title))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .enabled(!this.busy).bindMenu(this.RowMenu(row), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
    }
  }

  private runtimeRow(rowId: string): DesktopPluginRow {
    const rows = this.plugins;
    if (this.runtimeRowSource !== rows) {
      const index = new Map<string, DesktopPluginRow>();
      for (const row of rows) {
        if (!index.has(row.id)) { index.set(row.id, row); }
      }
      this.runtimeRowIndex = index;
      this.runtimeRowSource = rows;
    }
    return this.runtimeRowIndex.get(rowId) ?? emptyRuntimePluginRow();
  }

  /**
   * 列表行的 hover 口径（PEND-04）：WebUI 的插件管理页里，列表行**没有常驻底色**，
   * 只有 hover 才出薄纱 —— `PluginManagerPage.module.css:434-456` `.cards{gap:2px}` +
   * `.card{margin:0 -8px;border-radius:var(--dsw-radius-xl)}`（无 background），
   * `:527-531` `.cardLink:hover{background:var(--dsw-alias-interactive-bg-hover)}`；
   * 发现页同形 `DiscoverSection.module.css:112-126`。原生此前每一行自带
   * `workspace_panel`（亮 `#F4F5F6` / 暗 `#2C2C2E`）实底，属于形态偏离。
   * 负外边距在原生侧会被外层 Scroll 裁掉左缘（见发现页 `:4285` 的记录），所以只做
   * 「透明行 + hover 薄纱」，不复制 `margin: 0 -8px`。
   */
  private runtimeRowHover(id: string, hovered: boolean): void {
    if (!this.hoverPointer) { return; }
    if (!hovered && this.hoveredRuntimeRow !== id) { return; }
    if (hovered && this.hoveredRuntimeRow === id) { return; }
    this.hoveredRuntimeRow = hovered ? id : '';
  }

  private settingsCardHover(id: string, hovered: boolean): void {
    if (!this.hoverPointer) { return; }
    if (!hovered && this.hoveredSettingsCard !== id) { return; }
    if (hovered && this.hoveredSettingsCard === id) { return; }
    this.hoveredSettingsCard = hovered ? id : '';
  }

  private marketCardHover(id: string, hovered: boolean): void {
    if (!this.hoverPointer) { return; }
    if (!hovered && this.hoveredMarketCard !== id) { return; }
    if (hovered && this.hoveredMarketCard === id) { return; }
    this.hoveredMarketCard = hovered ? id : '';
  }

  /**
   * 插件包卡片的行级 hover：与运行时行 / 内置设置卡 / 市场卡同一套口径。
   *
   * WebUI 的卡片 hover 只在 `@media (hover: hover)` 下铺 `--dsw-alias-interactive-bg-hover`
   * （`PluginManagerPage.module.css:446-456`），原生对应令牌是 `desktop_surface_hover`；
   * 此前这里用常驻实底的 `workspace_selection`，且不判指针，触摸端会留下粘住的整块底色。
   */
  private bundleCardHover(id: string, hovered: boolean): void {
    if (!this.hoverPointer) { return; }
    if (!hovered && this.hoveredBundleCard !== id) { return; }
    if (hovered && this.hoveredBundleCard === id) { return; }
    this.hoveredBundleCard = hovered ? id : '';
  }

  /** `--dsw-alias-interactive-bg-hover`：亮 rgba(38,49,72,0.06) / 暗 rgba(255,255,255,0.08)。 */
  private rowHoverFill(current: string, id: string): ResourceColor {
    return this.hoverPointer && current === id ?
      $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  private trackPluginCardTouch(id: string, event: TouchEvent): void {
    if (event.type === TouchType.Down && !this.busy) {
      this.pressedPluginCard = id;
      return;
    }
    if (this.pressedPluginCard === id && (event.type === TouchType.Up || event.type === TouchType.Cancel)) {
      this.pressedPluginCard = '';
    }
  }

  private releasePluginCardPress(id: string): void {
    if (this.pressedPluginCard === id) { this.pressedPluginCard = ''; }
  }

  private pluginCardFill(hovered: string, id: string, pressId: string): ResourceColor {
    if (this.hoverPointer && hovered === id) {
      return this.rowHoverFill(hovered, id);
    }
    if (pressId === this.pressedPluginCard && !this.busy) {
      return $r('app.color.desktop_surface_active');
    }
    return this.rowHoverFill(hovered, id);
  }

  @Builder
  private RuntimeRowItem(rowId: string) {
    DesktopRuntimePluginRow({
      row: this.runtimeRow(rowId),
      togglable: this.canManageCatalog(),
      busy: this.busy,
      hovered: this.hoverPointer && this.hoveredRuntimeRow === rowId,
      onHoverRow: (id: string, hovered: boolean): void => { this.runtimeRowHover(id, hovered); },
      onToggle: (id: string, enabled: boolean): Promise<boolean | undefined> => this.toggleRuntime(id, enabled)
    })
  }

  private runtimeMatches(): DesktopPluginRow[] {
    const rows = this.plugins;
    const filter = this.runtimeFilter;
    if (this.runtimeMatchesSource === rows && this.runtimeMatchesFilter === filter) {
      return this.runtimeMatchRows;
    }
    const query = filter.trim().toLowerCase();
    const matched = !query ? rows : rows.filter((row: DesktopPluginRow): boolean =>
      row.id.toLowerCase().includes(query) || row.title.toLowerCase().includes(query));
    this.runtimeMatchesSource = rows;
    this.runtimeMatchesFilter = filter;
    this.runtimeMatchRows = matched;
    return matched;
  }

  @Builder
  private RuntimeRows() {
    Column({ space: 8 }) {
      if (this.plugins.length > 10 || this.runtimeFilter.length > 0) {
        TextInput({ text: this.runtimeFilter, placeholder: $r('app.string.desktop_plugin_runtime_filter') })
          .key('desktopPluginRuntimeFilter').width('100%')
          .accessibilityText($r('app.string.desktop_plugin_runtime_filter'))
          .onChange((value: string): void => {
            if (this.runtimeFilter !== value) { this.runtimeFilter = value; }
          })
      }
      ForEach(this.runtimeMatches(), (row: DesktopPluginRow): void => {
        this.RuntimeRowItem(row.id)
      }, (row: DesktopPluginRow): string => row.id)
      if (this.canManageCatalog() && desktopPluginTextEmpty(this.catalogError) && !this.busy && !this.catalogBusy) {
        if (this.plugins.length === 0) {
          Text($r('app.string.desktop_plugin_list_no_plugins')).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
            .fontColor($r('sys.color.font_tertiary'))
        } else if (this.runtimeMatches().length === 0) {
          Text($r('app.string.desktop_plugin_runtime_no_matches')).key('desktopPluginRuntimeNoMatches')
            .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('sys.color.font_tertiary'))
        }
      }
    }.key('desktopPluginRuntimeRows').width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private BundleDetailActions(row: DesktopPluginRow) {
    // WebUI `.detailActions`（PluginManagerPage.module.css:717-722）gap:16；窄屏保留换行（cross 8）避免动作溢出。
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.End,
      space: { main: LengthMetrics.vp(16), cross: LengthMetrics.vp(8) } }) {
      // 原版配置：第三方插件把自己的配置项注册在 `plugins.bundle.config` 上，只有原版插件管理器
      // 能渲染它（槽位授权按注册者判定）。这里只负责把"哪个包"交出去。
      if (row.installed) {
        // 原版配置是 WebUI outline 按钮（Button.module.css:56-66）：透明常态 + 0.5 细描边 +
        // 文字主色；hover 用原生按钮反馈（desktop_surface_hover），保留 28 高 / key / 无障碍。
        Button($r('app.string.desktop_plugin_detail_stock_config'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginStockConfig-' + row.id).height(28).padding({ left: 10, right: 10 }).fontSize(Fs.COMPACT).borderRadius(Radius.S)
          .opacity(this.busy ? 0.4 : 1).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.primaryHover === 'stockConfig-' + row.id && !this.busy ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.S, color: $r('app.color.desktop_hairline_l3') })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.busy)
          .accessibilityText($r('app.string.desktop_plugin_detail_stock_config'))
          .onHover((isHover: boolean): void => { this.setPrimaryHover('stockConfig-' + row.id, isHover && this.hoverPointer && !this.busy); })
          .onClick((): void => { this.onStockConfig(row.id); }).hoverEffect(HoverEffect.None)
      }
      this.PluginManageMenu(row)
      if (this.hasCatalogUpdate(row)) {
        // WebUI `PluginManagerPage.tsx:849-854`：outline sm（透明底 + 0.5 hairline-l3 描边 + 13px 刷新图标，
        // hover 走 desktop_surface_hover），28 高、Radius.S。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)
              .colorFilter($r('sys.color.font_primary')).draggable(false).accessibilityLevel('no')
            Text($r('app.string.desktop_plugin_maintenance_update_action')).fontSize(Fs.COMPACT)
              .fontColor($r('sys.color.font_primary'))
          }
        }.border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .key('desktopPluginCatalogUpdate-' + row.id).height(28).borderRadius(Radius.S)
          .padding({ left: 10, right: 10 })
          .backgroundColor(this.primaryHover === 'catalogUpdate-' + row.id &&
            !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running' ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_plugin_maintenance_update_action'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.busy && !this.installer.busy() && this.maintenance.phase !== 'running')
          .opacity(!this.busy && !this.installer.busy() && this.maintenance.phase !== 'running' ? 1 : 0.4)
          .onHover((isHover: boolean): void => {
            this.setPrimaryHover('catalogUpdate-' + row.id, isHover && !this.busy && !this.installer.busy() &&
              this.maintenance.phase !== 'running' && this.hoverPointer);
          })
          .onClick((): void => { this.offerCatalogUpdate(row); }).hoverEffect(HoverEffect.None)
      }
      if (this.versionOwner === row.id && this.versionInstalled === row.version && this.recommendedVersion) {
        this.RecommendedVersionAction(row, this.recommendedVersion)
      }
      if (this.canCheckVersions(row) && (this.versionOwner !== row.id || this.versionListed)) {
        Button($r('app.string.desktop_plugin_maintenance_check'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginCheckVersions-' + row.id).enabled(!this.busy && !this.versionChecking &&
            this.maintenance.phase !== 'running').focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.listVersions(row); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }
      if (row.installed || row.removable) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL, role: ButtonRole.ERROR }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_dock_trash_danger')).width(13).height(13).supportSvg2(true).draggable(false)
              .accessibilityLevel('no')
            Text($r('app.string.desktop_plugin_maintenance_remove_action')).fontSize(Fs.COMPACT)
              .fontColor($r('app.color.desktop_state_error_primary'))
          }
        }.key('desktopPluginRemove-' + row.id).height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .opacity(row.removable && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running' ? 1 : 0.4)
          .backgroundColor(this.primaryHover === 'remove-' + row.id &&
            row.removable && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running' ?
            $r('app.color.desktop_plugin_remove_hover') : Color.Transparent)
          .border({ width: 0.5, radius: Radius.S, color: $r('app.color.desktop_plugin_remove_border') })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_plugin_remove_label', row.title))
          .enabled(row.removable && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running')
          .onHover((isHover: boolean): void => {
            this.setPrimaryHover('remove-' + row.id, isHover && this.hoverPointer && row.removable && !this.busy &&
              !this.installer.busy() && this.maintenance.phase !== 'running');
          })
          .onClick((): void => { this.offerRemove(row); }).hoverEffect(HoverEffect.None)
      }
      this.BundleEnableSwitch(row, true)
    }.key('desktopPluginDetailActions').layoutWeight(1)
  }

  @Builder
  private VersionPill(label: ResourceStr, outlined: boolean, warn: boolean) {
    Text(label).fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontWeight(FontWeight.Medium)
      .height(18).padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
      .fontColor(warn ? $r('app.color.desktop_state_warn_label') :
        (outlined ? $r('sys.color.font_tertiary') : $r('sys.color.font_secondary')))
      .backgroundColor(warn ? $r('app.color.desktop_surface_warn_tint') :
        (outlined ? Color.Transparent : $r('app.color.composer_selector_fill')))
      .border({ width: outlined ? 0.5 : 0, color: $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private VersionSectionHead(row: DesktopPluginRow) {
    // WebUI versions.tsx:270-279 `<h4>版本</h4>` + spacer + ghost sm `重新检查`（refused 时隐藏）。
    Row({ space: 8 }) {
      Text($r('app.string.desktop_plugin_versions_title')).key('desktopPluginVersionSectionTitle')
        .fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium) // token-exempt: WebUI parity lineHeight
      Blank()
      if (!(this.versionOwner === row.id && !this.versionListed)) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)
              .draggable(false).accessibilityLevel('no')
            Text($r('app.string.desktop_plugin_versions_recheck')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
          }
        }.key('desktopPluginVersionRecheck').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .accessibilityText($r('app.string.desktop_plugin_versions_recheck'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(this.versionOwner === row.id && this.versionListed && !this.versionChecking && !this.busy &&
            this.maintenance.phase !== 'running')
          .onClick((): void => { this.listVersions(row, true); }).hoverEffect(HoverEffect.Auto)
      }
    }.width('100%').alignItems(VerticalAlign.Center)
  }

  @Builder
  private BundleVersionSection(row: DesktopPluginRow) {
    if (this.canCheckVersions(row)) { this.VersionSectionHead(row) }
    if (this.canCheckVersions(row) && (this.versionSummaryChecking() || this.versionOwner === row.id)) {
      if (this.versionOwner === row.id && !this.versionListed) {
        this.VersionFailure(row)
      } else {
        // WebUI `versions.tsx:270-320`：checking / 最新 / 可更新 / 不可安装全部包在同一个
        // `.versionPanel`（0.5 border-l4、radius-xl 20、bg-layer-2、clip）。
        Column() {
          if (this.versionOwner === row.id && this.versionListed && this.versions.length > 0) {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { this.VersionSummary() }
              .key('desktopPluginVersionSummaryToggle').width('100%').padding(0).borderRadius(0)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .backgroundColor(this.versionExpanded ? $r('app.color.composer_selector_fill') : Color.Transparent)
              .accessibilitySelected(this.versionExpanded)
              .onClick((): void => { if (this.versions.length > 0) { this.toggleVersionList(); } })
              .hoverEffect(HoverEffect.Auto)
          } else {
            this.VersionSummary()
          }
          if (this.versionOwner === row.id && this.versionListed && this.versions.length > 0 && this.versionExpanded) {
            this.VersionRows(row)
          }
        }.width('100%').borderRadius(Radius.XL).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
          // WebUI `.versionPanel` 的 `settings-card-fill` / `settings-card-stroke`
          // （`base.css:32-33`）就是 `bg-layer-2` / `border-l4`，不是 `workspace_panel`（亮 #F4F5F6）
          // 配 `workspace_border`。续七十四的亮色实测也正是「亮档卡面 #FFFFFF + 1 设备像素描边」。
          .backgroundColor($r('app.color.desktop_surface_layer2')).clip(true)
      }
    }
  }

  private versionRegistryName(registry: string | null): string {
    if (registry === null) { return this.marketText($r('app.string.desktop_plugin_registry_default')); }
    let host = registry;
    try { host = url.URL.parseURL(registry).host; } catch (_) {}
    if (host === 'registry.npmjs.org') { return this.marketText($r('app.string.desktop_plugin_registry_official')); }
    if (host === 'registry.npmmirror.com') { return this.marketText($r('app.string.desktop_plugin_registry_mirror')); }
    return host;
  }

  private versionAttemptProblem(problem: string): Resource {
    if (problem === 'network') { return $r('app.string.desktop_plugin_versions_unreachable'); }
    if (problem === 'not-found') { return $r('app.string.desktop_plugin_versions_not_found'); }
    return $r('app.string.desktop_plugin_versions_failed');
  }

  private versionFailureSubtitle(): ResourceStr {
    const last = this.versionFailureAttempts[this.versionFailureAttempts.length - 1];
    return last?.problem ? this.versionRegistryName(last.registry) + ' ' + this.marketText(this.versionAttemptProblem(last.problem)) :
      this.versionStatus;
  }

  @Builder
  private VersionFailure(row: DesktopPluginRow) {
    Column() {
      Row({ space: 12 }) {
        Stack() {
          Image($r('app.media.dsh_dock_close_danger')).width(14).height(14).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_state_error_primary')).accessibilityLevel('no')
        }.width(32).height(32).borderRadius(Radius.PILL).backgroundColor($r('app.color.desktop_state_error_background_strong'))
        Column({ space: 2 }) {
          Text(this.versionFailureProblem === 'network' ? $r('app.string.desktop_plugin_versions_failed_network') :
            $r('app.string.desktop_plugin_versions_failed_other')).key('desktopPluginVersionFailureTitle')
            .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
          if (!desktopPluginTextEmpty(this.versionFailureSubtitle())) {
            Text(this.versionFailureSubtitle()).key('desktopPluginVersionFailureSubtitle')
              .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_secondary')) // token-exempt: WebUI parity lineHeight
          }
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        if (this.versionFailureAttempts.length > 0) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Text($r('app.string.desktop_plugin_versions_details')).fontSize(Fs.CAPTION)
              Image(this.versionExpanded ? $r('app.media.dsh_queue_chevron_up_outline') : $r('app.media.dsh_queue_chevron_down_outline'))
                .width(13).height(13).supportSvg2(true).draggable(false).accessibilityLevel('no')
            }
          }.key('desktopPluginVersionFailureDetails').accessibilitySelected(this.versionExpanded)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.toggleVersionList(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        }
        // WebUI versions.tsx:302 `.versionSummaryEnd` 里的 outline sm「重试」。
        Button($r('app.string.desktop_plugin_authority_retry'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginVersionFailureRetry').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .enabled(!this.busy && !this.versionChecking && this.maintenance.phase !== 'running')
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.listVersions(row, true); }).hoverEffect(HoverEffect.Auto)
      }.width('100%').constraintSize({ minHeight: 64 }).padding({ left: 16, right: 16, top: 12, bottom: 12 })
      if (this.versionExpanded) {
        ForEach(this.versionFailureAttempts, (attempt: DesktopPluginRegistryAttempt, index: number): void => {
          Column({ space: 4 }) {
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
              space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(4) } }) {
              Text(this.versionRegistryName(attempt.registry)).key('desktopPluginVersionAttemptRegistry-' + index).fontSize(Fs.SECONDARY)
              this.VersionPill(index === 0 ? $r('app.string.desktop_plugin_versions_primary') :
                $r('app.string.desktop_plugin_versions_fallback'), true, false)
              if (attempt.problem) {
                Text(this.versionAttemptProblem(attempt.problem)).key('desktopPluginVersionAttemptProblem-' + index)
                  .fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).height(18).padding({ left: 7, right: 7 })
                  .borderRadius(Radius.PILL).fontColor($r('app.color.desktop_state_error_primary'))
                  .backgroundColor($r('app.color.desktop_state_error_background_strong'))
              }
            }.width('100%')
            if (attempt.reason !== undefined) {
              Text(attempt.reason).key('desktopPluginVersionAttemptReason-' + index).fontSize(Fs.CAPTION).fontFamily(this.codeFamily)
                .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
            }
          }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 16, right: 16, top: 12, bottom: 12 })
        }, (_attempt: DesktopPluginRegistryAttempt, index: number): string => String(index))
      }
    }.width('100%').borderRadius(Radius.XL).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
      // 同 `:2859` 的版本面板：`settings-card-fill`/`-stroke` = `bg-layer-2`/`border-l4`。
      .backgroundColor($r('app.color.desktop_surface_layer2')).clip(true)
  }

  @Builder
  private RecommendedVersionAction(row: DesktopPluginRow, version: string) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
      Row({ space: 5 }) {
        Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))
          .draggable(false).accessibilityLevel('no')
        Text($r('app.string.desktop_plugin_maintenance_update_to', version)).fontSize(Fs.COMPACT)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
      }
    }.key('desktopPluginRecommendedUpdate-' + row.id).height(28).borderRadius(Radius.S)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText($r('app.string.desktop_plugin_maintenance_update_to', version))
      .backgroundColor(this.primaryFill('recommended-' + row.id))
      .enabled(!row.readOnly && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running')
      .opacity(!row.readOnly && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running' ? 1 : 0.4)
      .onHover((isHover: boolean): void => { this.setPrimaryHover('recommended-' + row.id, isHover); })
      .onClick((): void => { this.offerRegistryUpdate(row, version, true); }).hoverEffect(HoverEffect.None)
  }

  /** WebUI `versions.tsx` `publishedDate`: local-calendar `YYYY-MM-DD` from the Host ISO timestamp. */
  private publishedDate(value: string | undefined): string {
    if (value === undefined || value.length === 0) { return ''; }
    const day = new Date(value);
    if (Number.isNaN(day.getTime())) { return ''; }
    const pad = (number: number): string => number < 10 ? '0' + String(number) : String(number);
    return String(day.getFullYear()) + '-' + pad(day.getMonth() + 1) + '-' + pad(day.getDate());
  }

  private versionByNumber(version: string): DesktopPluginVersionEntry | undefined {
    return this.versions.find((entry: DesktopPluginVersionEntry): boolean => entry.version === version);
  }

  private versionPeers(incompatible: DesktopPluginVersionIncompatible): string {
    return incompatible.requirements.map((item: DesktopPluginVersionRequirement): string =>
      item.range.length > 0 ? item.name + ' ' + item.range : item.name).join(', ');
  }

  /** WebUI `versions.tsx` `needsDsh`: peers map rendered as `name range`, joined by comma. */
  private versionIncompatibleNote(version: DesktopPluginVersionEntry): ResourceStr {
    const incompatible = version.incompatible;
    if (incompatible === undefined) { return ''; }
    const peers = this.versionPeers(incompatible);
    if (peers === '') { return $r('app.string.desktop_plugin_maintenance_incompatible'); }
    return incompatible.runtimeVersion !== '' ?
      $r('app.string.desktop_plugin_market_detail_compatibility', peers, incompatible.runtimeVersion) :
      peers;
  }

  /** WebUI `versions.tsx` `note`: incompatible → not-bundle → deprecated, in that order. */
  private versionNote(version: DesktopPluginVersionEntry): ResourceStr {
    if (version.incompatible !== undefined) { return this.versionIncompatibleNote(version); }
    if (!version.bundle) { return $r('app.string.desktop_plugin_bundle_error_not_bundle'); }
    if (version.deprecated !== undefined) {
      return version.deprecated.length > 0 ? version.deprecated : $r('app.string.desktop_plugin_maintenance_deprecated');
    }
    return '';
  }

  private versionNoteWarn(version: DesktopPluginVersionEntry): boolean {
    return version.installable && version.deprecated !== undefined;
  }

  private versionSummaryBlocked(): DesktopPluginVersionEntry | undefined {
    return this.versions.find((entry: DesktopPluginVersionEntry): boolean =>
      !entry.prerelease && entry.incompatible !== undefined);
  }

  private versionFallbackHint(): ResourceStr {
    const first = this.versionAttempts.length > 1 ? this.versionAttempts[0] : undefined;
    return first === undefined ? '' :
      $r('app.string.desktop_plugin_versions_fallback_hint', this.versionRegistryName(first.registry));
  }

  @Builder
  private VersionFallbackHint() {
    Text(this.versionFallbackHint()).key('desktopPluginVersionFallbackHint')
      .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_primary')) // token-exempt: WebUI parity lineHeight
      .constraintSize({ maxWidth: 260 }).padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
      // R56-3（R2-14）：底由旧 workspace_panel 改走 popupColor=layer2 回退 + 菜单/提示材质 + 0.5 hairline_l4 描边。
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
  }

  private versionSummaryChecking(): boolean {
    return this.versionChecking || this.versionOwner !== this.detailName;
  }

  @Builder
  private VersionSummary() {
    Row({ space: 12 }) {
      if (this.versionSummaryChecking()) {
        // WebUI `versions.tsx:271-274` checking 态：32 圆内 ongoing dot +「正在检查版本」，无副文案。
        Stack() {
          LoadingProgress().width(14).height(14).color($r('sys.color.font_secondary')).accessibilityLevel('no')
        }.width(32).height(32).borderRadius(Radius.PILL).backgroundColor($r('app.color.composer_selector_fill'))
          .key('desktopPluginVersionsChecking')
      } else {
        Stack() {
          if (this.recommendedVersion) {
            Image($r('app.media.dsh_session_download')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_state_business_primary')).draggable(false).accessibilityLevel('no')
          } else if (this.versions.length === 0) {
            Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_state_success_primary')).draggable(false).accessibilityLevel('no')
          } else {
            Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no')
          }
          // WebUI `versions.tsx:64-65` + `PluginManagerPage.module.css:2011-2039`：`versionGlyph` 是
          // 32×32 圆形（`border-radius:50%`），底色 / 图标随 tone 走语义色：info / success 10% tint、
          // warn 12% tint。
        }.width(32).height(32).borderRadius(Radius.PILL).backgroundColor(this.recommendedVersion ?
          $r('app.color.desktop_state_business_background') : this.versions.length === 0 ?
            $r('app.color.desktop_state_success_background') : $r('app.color.desktop_surface_warn_tint'))
      }
      Column({ space: 2 }) {
        Text(this.versionSummaryTitle())
          .fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium).width('100%') // token-exempt: WebUI parity lineHeight
          .fontColor($r('sys.color.font_primary'))
        if (!desktopPluginTextEmpty(this.versionSummarySub())) {
          Text(this.versionSummarySub()).key('desktopPluginVersionSummarySub')
            .fontSize(12.5).lineHeight(18).fontColor($r('sys.color.font_tertiary')).width('100%') // token-exempt: WebUI .versionSummarySub 12.5/18
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (!this.versionSummaryChecking() && this.versions.length > 0) {
        Row({ space: 8 }) {
          Text(this.versionExpanded ? $r('app.string.desktop_plugin_versions_collapse') :
            $r('app.string.desktop_plugin_versions_newer_count', String(this.versions.length)))
            .key('desktopPluginVersionSummaryLabel').fontSize(12.5).lineHeight(18) // token-exempt: WebUI .versionSummaryEnd 12.5/18
            .fontColor($r('sys.color.font_secondary'))
          Image(this.versionExpanded ? $r('app.media.dsh_queue_chevron_up_outline') : $r('app.media.dsh_queue_chevron_down_outline'))
            .width(13).height(13).supportSvg2(true).draggable(false).accessibilityLevel('no')
        }.alignItems(VerticalAlign.Center)
      }
    }.width('100%').constraintSize({ minHeight: 64 }).padding({ left: 16, right: 16, top: 12, bottom: 12 })
  }

  private versionSummaryTitle(): ResourceStr {
    if (this.versionSummaryChecking()) { return $r('app.string.desktop_plugin_versions_checking'); }
    if (this.recommendedVersion) {
      return $r('app.string.desktop_plugin_versions_available', this.recommendedVersion);
    }
    if (this.versions.length === 0) { return $r('app.string.desktop_plugin_versions_latest'); }
    if (this.versionSummaryBlocked() !== undefined) {
      return $r('app.string.desktop_plugin_maintenance_incompatible');
    }
    return $r('app.string.desktop_plugin_versions_none_installable');
  }

  private versionSummarySub(): ResourceStr {
    if (this.versionSummaryChecking()) { return ''; }
    if (this.recommendedVersion) {
      const date = this.publishedDate(this.versionByNumber(this.recommendedVersion)?.publishedAt);
      return date === '' ? '' : this.marketText($r('app.string.desktop_plugin_market_fact_published')) + ' ' + date;
    }
    if (this.versions.length === 0) {
      return this.versionCheckedAt > 0 ?
        $r('app.string.desktop_plugin_versions_checked_at', this.checkedTimeLabel()) : '';
    }
    const blocked = this.versionSummaryBlocked();
    if (blocked !== undefined) { return this.versionIncompatibleNote(blocked); }
    return $r('app.string.desktop_plugin_versions_none_installable_detail');
  }

  @Builder
  private VersionRows(row: DesktopPluginRow) {
    Column() {
      ForEach(this.visibleVersions(), (version: DesktopPluginVersionEntry, index: number): void => {
        // WebUI `PluginManagerPage.module.css:2087-2154` `.versionRow` grid：main / date / action(56)，
        // gap 16、padding 12 0、min-height 28、border-bottom 0.5 border-l2。
        Row({ space: 16 }) {
          Column({ space: 2 }) {
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
              space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(4) } }) {
              Text(version.version).key('desktopPluginListedVersion-' + version.version).fontSize(Fs.COMPACT)
                .lineHeight(20).fontWeight(FontWeight.Medium).fontFamily(this.codeFamily) // token-exempt: WebUI .versionNumber 13/20 等宽
                .fontColor(version.installable ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
              ForEach(version.tags, (tag: string): void => {
                // WebUI `versions.tsx` 把 dist-tag 渲染为 `Tag tone="outline"`（`Tag.module.css:18-21`）。
                Text(tag).key('desktopPluginVersionTag-' + version.version + '-' + tag)
                  .fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17
                  .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_tertiary'))
                  .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
                  .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
              }, (tag: string): string => tag)
              if (version.prerelease) {
                this.VersionPill($r('app.string.desktop_plugin_versions_prerelease_tag'), true, false)
              }
              if (version.deprecated !== undefined) {
                // WebUI：弃用药丸固定为「已弃用」warning Tag，弃用说明单独落在 versionNote。
                this.VersionPill($r('app.string.desktop_plugin_versions_deprecated_tag'), false, true)
              }
              if (version.incompatible !== undefined) {
                this.VersionPill($r('app.string.desktop_plugin_maintenance_incompatible'), false, true)
              }
            }.width('100%')
            if (!desktopPluginTextEmpty(this.versionNote(version))) {
              Text(this.versionNote(version)).key('desktopPluginVersionNote-' + version.version)
                .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI .versionNote 12/18
                .fontColor(this.versionNoteWarn(version) ? $r('app.color.desktop_state_warn_label') :
                  $r('sys.color.font_secondary'))
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          if (this.publishedDate(version.publishedAt) !== '') {
            // WebUI `PluginManagerPage.module.css:2141-2147` `.versionDate{12.5/18;label-tertiary}`。
            Text(this.publishedDate(version.publishedAt)).key('desktopPluginListedVersionDate-' + version.version)
              .fontSize(12.5).lineHeight(18).fontColor($r('sys.color.font_tertiary')) // token-exempt: WebUI .versionDate 12.5/18
              .flexShrink(0)
          }
          Row() {
            if (version.installable && version.version !== this.versionInstalled) {
              // WebUI versions.tsx:366-372：outline sm「更新」（更新到 version），ghost sm 仅留给
              // `update.compatibility.exempted`（原生无豁免态）。此前推荐版本是 primary，其余是
              // 无边框文本 + 动态文案「更新到 X / 更新」。
              if (version.prerelease || version.deprecated !== undefined) {
                Button($r('app.string.desktop_plugin_versions_update'),
                  { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                  .key('desktopPluginUpdateVersion-' + version.version)
                  .height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
                  .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
                  .accessibilityText($r('app.string.desktop_plugin_versions_update_label', version.version))
                  .focusBox(desktopFocusBox()).focusOnTouch(false)
                  .enabled(!row.readOnly && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running')
                  .onClick((): void => { this.offerRegistryUpdate(row, version.version); }).hoverEffect(HoverEffect.Auto)
              } else {
                Button($r('app.string.desktop_plugin_versions_update'),
                  { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
                  .key('desktopPluginUpdateVersion-' + version.version)
                  .height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
                  .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
                  .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
                  .accessibilityText($r('app.string.desktop_plugin_versions_update_label', version.version))
                  .focusBox(desktopFocusBox()).focusOnTouch(false)
                  .enabled(!row.readOnly && !this.busy && !this.installer.busy() && this.maintenance.phase !== 'running')
                  .onClick((): void => { this.offerRegistryUpdate(row, version.version); }).hoverEffect(HoverEffect.Auto)
              }
            }
          }.width(56).flexShrink(0).justifyContent(FlexAlign.End)
        }.width('100%').constraintSize({ minHeight: 28 }).padding({ top: 12, bottom: 12 })
          .border({ width: { bottom: index < this.visibleVersions().length - 1 ? 0.5 : 0 },
            color: $r('app.color.desktop_hairline_l2') })
      }, (version: DesktopPluginVersionEntry): string => version.version)
      if (this.versionListed) {
        // 已安装版本行与上面的版本行同属 `.versionRow` 族（PluginManagerPage.module.css:2003-2011：
        // padding 12px 0 / gap 16）；它排在列表末位，不再补分隔线。
        Row({ space: 16 }) {
          Text(this.versionInstalled).key('desktopPluginInstalledVersion').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .versionNumber 13/20
            .fontWeight(FontWeight.Medium).fontFamily(this.codeFamily)
          // 状态标签按 WebUI 的 .statusTag 定形（PluginManagerPage.module.css:339：
          // height 18 / padding 0 7 / font-size 10），圆角取通用 Tag 的药丸 999；
          // 此前 12 号 + 上下 3 + 圆角 6，是方角小签，和下面的版本行不在一个尺度上。
          Text($r('app.string.desktop_plugin_versions_installed_tag')).fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE)
            .fontColor($r('sys.color.font_secondary')).backgroundColor($r('app.color.composer_selector_fill'))
            .height(18).padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
        }.width('100%').padding({ top: 12, bottom: 12 })
      }
      if (this.versionOmitted > 0) {
        Text($r('app.string.desktop_plugin_updates_omitted', String(this.versionOmitted)))
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      }
      if (this.versionListed) {
        // WebUI versions.tsx:377-390 `.versionMeta`：安装源 + 检查时间 + 备选源标签，右侧留给预发布开关。
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
          space: { main: LengthMetrics.vp(24), cross: LengthMetrics.vp(8) } }) {
          Row({ space: 4 }) {
            Text($r('app.string.desktop_plugin_versions_registry')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
              .fontColor($r('sys.color.font_tertiary'))
            Text(this.versionRegistryName(this.versionRegistry ?? null)).key('desktopPluginVersionRegistry')
              .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_secondary')) // token-exempt: WebUI parity lineHeight
              .copyOption(CopyOptions.LocalDevice)
          }
          if (this.versionAttempts.length > 1) {
            // WebUI `<Tag title={fallbackHint}>`：首个 registry 失败改走备选源；悬停用轻量 popup 近似 tooltip。
            Row() {
              this.VersionPill($r('app.string.desktop_plugin_versions_fallback_tag'), true, true)
            }.onHover((hovered: boolean): void => { this.versionFallbackHintOpen = hovered; })
              .bindPopup(this.versionFallbackHintOpen, {
                builder: (): void => { this.VersionFallbackHint(); }, placement: Placement.Bottom,
                enableArrow: true, autoCancel: false, focusable: false, mask: false,
                radius: Radius.M, popupColor: $r('app.color.desktop_surface_layer2'),
                systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial
              })
          }
          if (this.versionCheckedAt > 0) {
            Row({ space: 4 }) {
              Text($r('app.string.desktop_plugin_versions_checked_at_label')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
                .fontColor($r('sys.color.font_tertiary'))
              Text(this.checkedTimeLabel()).key('desktopPluginVersionCheckedAt').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
                .fontColor($r('sys.color.font_secondary'))
            }
          }
          Blank()
          if (this.versions.some((entry: DesktopPluginVersionEntry): boolean => entry.prerelease)) {
            Row({ space: 4 }) {
              Checkbox({ name: 'prereleases', group: 'plugin-versions-' + row.id })
                .key('desktopPluginShowPrereleases').select(this.showPrereleases)
                .accessibilityText($r('app.string.desktop_plugin_versions_show_prereleases'))
                .onChange((shown: boolean): void => { this.showPrereleases = shown; })
              Text($r('app.string.desktop_plugin_versions_show_prereleases')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
                .onClick((): void => { this.showPrereleases = !this.showPrereleases; })
            }.flexGrow(1).justifyContent(FlexAlign.End).alignItems(VerticalAlign.Center)
          } else {
            Blank().flexGrow(1)
          }
        }.width('100%').padding({ top: 12, bottom: 12 })
          .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
      }
    }.width('100%').padding({ left: 16, right: 16 }).alignItems(HorizontalAlign.Start)
      .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
  }

  private settingsBasicCardId(scope: string): string {
    return 'desktopPluginBasic-' + scope;
  }

  private invalidateSettingsDetailFocus(): void {
    this.settingsDetailFocusGeneration++;
    this.settingsDetailFocusScope = '';
    this.settingsDetailFocusReturn = false;
    this.settingsDetailBackFocused = false;
  }

  private settingsDetailFieldFocus(): FocusMovement | undefined {
    if (!this.active || this.settingsDetail !== AGENT_LOOP_SETTINGS ||
      !this.basicScopes.includes(this.settingsDetail) || !this.canManageCatalog()) { return undefined; }
    // Leave the backward edge unspecified so native traversal stays in place.
    return { forward: DESKTOP_AGENT_LOOP_PARALLEL_INPUT_ID, backward: undefined };
  }

  private settingsDetailBackTabKey(event: KeyEvent): boolean {
    const target = this.settingsDetailFieldFocus()?.forward;
    if (!target || !this.settingsDetailBackFocused || event.keyCode !== KeyCode.KEYCODE_TAB ||
      !this.plainMarketSourceKey(event, false) || !this.getUIContext().getFrameNodeById(target)) { return false; }
    const host = this.host;
    const generation = this.settingsDetailFocusGeneration;
    // Transfer focus after pre-IME dispatch, which can otherwise keep the Back button focused.
    setTimeout((): void => {
      if (!this.settingsDetailBackFocused || this.host !== host || this.settingsDetailFocusGeneration !== generation ||
        this.settingsDetailFieldFocus()?.forward !== target) { return; }
      if (!this.requestMarketSourceFocus(target)) {
        this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
          if (this.settingsDetailBackFocused && this.host === host && this.settingsDetailFocusGeneration === generation &&
            this.settingsDetailFieldFocus()?.forward === target) {
            this.requestMarketSourceFocus(target);
          }
        }));
      }
    }, 0);
    event.stopPropagation();
    return true;
  }

  private requestSettingsDetailFocus(id: string, detail: string, host: DesktopHostActions, generation: number,
    attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== host || this.settingsDetailFocusGeneration !== generation ||
        this.settingsDetail !== detail || !this.canManageCatalog()) { return; }
      if (detail.length > 0 ? !this.basicScopes.includes(detail) : !this.settingsDetailFocusReturn) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {
        if (attempt < 2) { this.requestSettingsDetailFocus(id, detail, host, generation, attempt + 1); }
      }
    }));
  }

  private openSettingsDetail(scope: string): void {
    const host = this.host;
    const generation = ++this.settingsDetailFocusGeneration;
    this.settingsDetail = scope;
    this.hoveredSettingsCard = '';
    // 切换 scope：上一页的贡献结论整轮作废（代次自增让迟到回报失效），恢复 stock 原生层级。
    this.itemContributionScope = '';
    this.itemContributionEpoch += 1;
    this.itemContributionMask = DETAIL_MASK_ALL;
    this.itemMaskScope = '';
    this.itemMaskEpoch = -1;
    if (!this.active || host === undefined || !this.canManageCatalog() || !this.basicScopes.includes(scope)) { return; }
    this.settingsDetailFocusScope = scope;
    this.settingsDetailFocusReturn = false;
    this.requestSettingsDetailFocus(SETTINGS_BACK_ID, scope, host, generation, 0);
  }

  private backFromSettingsDetail(): void {
    const scope = this.settingsDetail === this.settingsDetailFocusScope &&
      this.basicScopes.includes(this.settingsDetail) ? this.settingsDetail : '';
    const host = this.host;
    const generation = ++this.settingsDetailFocusGeneration;
    this.settingsDetail = '';
    this.hoveredSettingsCard = '';
    this.itemContributionScope = '';
    this.itemContributionEpoch += 1;
    this.itemContributionMask = DETAIL_MASK_ALL;
    this.itemMaskScope = '';
    this.itemMaskEpoch = -1;
    if (!this.active || host === undefined || !scope) { return; }
    this.settingsDetailFocusReturn = true;
    this.requestSettingsDetailFocus(this.settingsBasicCardId(scope), '', host, generation, 0);
  }

  private basicTitle(scope: string): Resource {
    switch (scope) {
      case SUBAGENT_SETTINGS: return $r('app.string.desktop_plugin_basic_subagent');
      case WEB_PLUGIN_SETTINGS: return $r('app.string.desktop_plugin_basic_web');
      case SHELL_PLUGIN_SETTINGS: return $r('app.string.desktop_plugin_basic_shell');
      default: return $r('app.string.desktop_plugin_basic_loop');
    }
  }

  private basicSummary(scope: string): Resource {
    switch (scope) {
      case SUBAGENT_SETTINGS: return $r('app.string.desktop_plugin_basic_subagent_summary');
      case WEB_PLUGIN_SETTINGS: return $r('app.string.desktop_plugin_basic_web_summary');
      case SHELL_PLUGIN_SETTINGS: return $r('app.string.desktop_plugin_basic_shell_summary');
      default: return $r('app.string.desktop_plugin_basic_loop_summary');
    }
  }

  private basicArtwork(scope: string): Resource {
    switch (scope) {
      case SUBAGENT_SETTINGS: return $r('app.media.dsh_plugin_artwork_subagent');
      case WEB_PLUGIN_SETTINGS: return $r('app.media.dsh_plugin_artwork_web');
      case SHELL_PLUGIN_SETTINGS: return $r('app.media.dsh_plugin_artwork_shell');
      default: return $r('app.media.dsh_plugin_artwork_loop');
    }
  }

  @Builder
  private BasicSettingsCards() {
    Column({ space: 8 }) {
      Text($r('app.string.desktop_plugin_list_built_in')).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium)
      Column({ space: 2 }) {
        ForEach(this.basicScopes, (scope: string): void => {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 14 }) {
              // WebUI `.cardIcon`：48vp 盒 + 0.5 细边框 + Radius.L（lg），原 logo 居中。
              Column() {
                Image(this.basicArtwork(scope)).width(36).height(36).supportSvg2(true).draggable(false)
                  .accessibilityLevel('no')
              }.width(48).height(48).justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
                .borderRadius(Radius.L).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
              Column({ space: 4 }) {
                Text(this.basicTitle(scope)).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.desktop_surface_label_primary'))
                  .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(this.basicSummary(scope)).fontSize(Fs.COMPACT).lineHeight(18)
                  .fontColor($r('app.color.desktop_surface_label_tertiary'))
                  .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            }.width('100%').height(48).alignItems(VerticalAlign.Center)
          }.width('100%').height(64).padding({ top: 8, bottom: 8 }).borderRadius(Radius.XL)
            // WebUI `.card` / `.cardHead`：行高 64、上下内距 8、圆角 20，默认透明，悬停或按下时铺底；
            // 不设负外边距避免在 Scroll 内被裁；高亮采用 Scroll 可见宽度，左右内距为 0 使图标左缘与页标题列齐平。
            .backgroundColor(this.busy ? Color.Transparent :
              this.pluginCardFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope), 'basic:' + scope))
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (this.busy) {
                this.settingsCardHover(this.settingsBasicCardId(scope), false);
                return;
              }
              this.settingsCardHover(this.settingsBasicCardId(scope), hovered);
            })
            .key(this.settingsBasicCardId(scope))
            .id(this.settingsBasicCardId(scope))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .accessibilityText(this.basicTitle(scope)).accessibilityDescription(this.basicSummary(scope)).enabled(!this.busy)
            .onClick((): void => { this.openSettingsDetail(scope); })
            .onTouch((event: TouchEvent): void => { this.trackPluginCardTouch('basic:' + scope, event); })
            .onDisAppear((): void => { this.releasePluginCardPress('basic:' + scope); })
        }, (scope: string): string => scope)
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.key('desktopPluginBasicSettings').width('100%').alignItems(HorizontalAlign.Start)
  }

  /**
   * 安装完成后的原版启用引导（`plugins.bundle.activation`）。
   *
   * 原版把它渲染在插件页根的子层、列表之上；原生对应位置就是列表页顶部这一条。
   * 目标钉到 `bundle:<包名>`，页面只放行该槽出口里的第三方内容；没有注册者时
   * 0 高不占位，原生自己的 voice / cua / connector 引导仍走 ArkUI 弹层 ——
   * 官方能力原生保留，第三方贡献按真实注册单独挂载，互不覆盖。
   */
  @Builder
  private BundleActivationSlot() {
    // R23-1：没有已启用的第三方贡献时整块不挂（不建槽位 → 不拉起整页 WebView / 空探针）。
    if (this.slotActivationBundle.length > 0 && this.hasThirdPartyBundles()) {
      Column() {
        DesktopPluginManagerSlot({
          slot: DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION,
          target: 'bundle:' + this.slotActivationBundle,
          launchUrl: this.surfaceUrl,
          pluginEpoch: this.slotPluginEpoch,
          compact: this.paneWidth < 640,
          // 纯第三方引导：没有贡献就整块收起，间距也只在实际内容出现后才给。
          optional: true,
          spacingBelow: 32
        })
      }.width('100%')
    }
  }

  /** bundle 详情头的第三方贡献动作（`plugins.detail.actions`），出口锚点精确切出。 */
  @Builder
  private BundleContributionActions(bundle: string) {
    Column() {
      // R20-A：合并探针确认本包确有贡献后才挂真实槽位；确认前不并行起 3 条探测 WebView。
      // R26-2：探针同拍掩码标明本出口是否真有内容 —— 空出口不再为它单独起一份整页 WebView。
      if (this.bundleHasContribution(bundle)) {
        if (this.bundleSlotAllows(bundle, DETAIL_MASK_ACTIONS)) {
          DesktopPluginManagerSlot({
            slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS,
            target: 'bundle:' + bundle,
            launchUrl: this.surfaceUrl,
            pluginEpoch: this.slotPluginEpoch,
            compact: this.paneWidth < 640,
            slotEnabled: this.hasThirdPartyBundles(),
            optional: true,
            spacingAbove: 8
          })
        }
      }
    }.width('100%')
  }

  /** bundle 详情标题区的第三方贡献标签（`plugins.detail.badge`），不带 stock 版本 / 状态标签；由标题行 Flex 承载。 */
  @Builder
  private BundleContributionBadges(bundle: string) {
    Column() {
      if (this.bundleHasContribution(bundle)) {
        if (this.bundleSlotAllows(bundle, DETAIL_MASK_BADGE)) {
          DesktopPluginManagerSlot({
            slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE,
            target: 'bundle:' + bundle,
            launchUrl: this.surfaceUrl,
            pluginEpoch: this.slotPluginEpoch,
            compact: this.paneWidth < 640,
            slotEnabled: this.hasThirdPartyBundles(),
            optional: true
          })
        }
      }
    }.width('100%')
  }

  /** bundle 详情正文之后的第三方贡献分区（`plugins.detail.section`），不带 stock 版本 / 来源段。 */
  @Builder
  private BundleContributionSections(bundle: string) {
    Column() {
      if (this.bundleHasContribution(bundle)) {
        if (this.bundleSlotAllows(bundle, DETAIL_MASK_SECTION)) {
          DesktopPluginManagerSlot({
            slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION,
            target: 'bundle:' + bundle,
            launchUrl: this.surfaceUrl,
            pluginEpoch: this.slotPluginEpoch,
            compact: this.paneWidth < 640,
            slotEnabled: this.hasThirdPartyBundles(),
            optional: true,
            spacingAbove: 12
          })
        }
      }
    }.width('100%')
  }

  /** 官方插件详情的第三方贡献动作：与 bundle 级同口径，目标钉到 `item:<官方插件 id>`。 */
  @Builder
  private ItemContributionActions(scope: string) {
    if (this.itemSlotAllows(scope, DETAIL_MASK_ACTIONS)) {
      DesktopPluginManagerSlot({
        slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_ACTIONS,
        target: 'item:' + scope,
        launchUrl: this.surfaceUrl,
        pluginEpoch: this.slotPluginEpoch,
        compact: this.paneWidth < 640,
        optional: true,
        spacingAbove: 12
      })
    }
  }

  /** 官方插件详情的第三方贡献标签：没有第三方时完全不出现；空时 0 高，不占位、不出间距。 */
  @Builder
  private ItemContributionBadges(scope: string) {
    if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {
      DesktopPluginManagerSlot({
        slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_BADGE,
        target: 'item:' + scope,
        launchUrl: this.surfaceUrl,
        pluginEpoch: this.slotPluginEpoch,
        compact: this.paneWidth < 640,
        optional: true
      })
    }
  }

  /**
   * `plugins.item`：官方插件详情正文。
   *
   * 正文必须**占原位**：没有第三方时直接就是原生 `DesktopPluginSettings`，中间不夹任何
   * 容器（多一层 0 高容器就足以让标题整块上移 1px）；有第三方时同一个节点换成
   * `plugins.item` 槽位，探测期先渲染原生配置（官方能力不等 45s），量到 stock 正文后原位替换。
   * 摘要到正文的 12vp 在两条分支里各给**一次**（stock 同一对节点的 `space` 也是 12）：
   *   · 有第三方：由槽位自己的 `spacingAbove` 给出 —— 自定义组件带尾闭包时其后**不能**再链
   *     `.margin`（ArkTS 报 `';' expected` / `Cannot find name margin`）；
   *   · 无第三方：直接就是原生 `DesktopPluginSettings`，由组件自身的 `.margin` 给出同一 12vp。
   * 两处都不叠第二道 gap（叠起来就是 24vp），也不为统一写法多包一层容器。
   */
  @Builder
  private ItemOfficialBody(scope: string) {
    DesktopPluginManagerSlot({
      slot: DESKTOP_PLUGIN_MANAGER_SLOT_ITEM,
      target: 'item:' + scope,
      launchUrl: this.surfaceUrl,
      pluginEpoch: this.slotPluginEpoch,
      compact: this.paneWidth < 640,
      slotEnabled: this.itemSlotAllows(scope, DETAIL_MASK_ITEM),
      fallbackProvided: true,
      fallbackOnEmpty: true,
      fallbackWhileProbing: true,
      spacingAbove: PLUGIN_DETAIL_NODE_GAP
    }) {
      DesktopPluginSettings({ host: this.host, scope: scope, localePreference: this.localePreference })
    }
  }

  /** 官方插件详情正文之后的第三方分区。 */
  @Builder
  private ItemContributionSections(scope: string) {
    // R26-2：掩码位为 0 时 slotEnabled=false，槽位不渲染表面（仍保留原缩进锚点）。
    DesktopPluginManagerSlot({
      slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION,
      target: 'item:' + scope,
      launchUrl: this.surfaceUrl,
      pluginEpoch: this.slotPluginEpoch,
      compact: this.paneWidth < 640,
      slotEnabled: this.itemSlotAllows(scope, DETAIL_MASK_SECTION),
      optional: true,
      spacingAbove: 12
      // 单槽空结果**不再回调**贡献判定：进入有贡献分支后，section 为空不代表 actions / badge
      // 没贡献。整页是否有贡献只由上面那条合并探针决定，避免槽位互相清空 / 反复重挂。
    })
  }

  /**
   * 官方设置页头：标题行（标题 + 贡献徽标）+ 摘要。
   *
   * 徽标跟随标题同行（原版 `plugins.detail.badge` 紧跟标题，位于摘要与正文之前）；
   * 仅 badge 掩码允许时挂载，徽标空时槽位自身 0 高，不产生额外间距。
   * 两行都是详情列的直接子项；摘要的 12vp 由它自己给出（stock 的 `Column({ space: 12 })`
   * 在「摘要紧随标题」这一对上等价于显式 12vp）。这样详情列不需要 `space`，空的贡献位
   * 就不会被父级间距计费，也不会为了挂贡献位多包一层容器。
   */
  @Builder
  private ItemOfficialHead(scope: string) {
    Row({ space: 8 }) {
      Image(this.basicArtwork(scope)).width(36).height(36).supportSvg2(true).draggable(false)
        .margin({ right: 4 }).flexShrink(0)
        .accessibilityLevel('no')
      Text(this.basicTitle(scope)).fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
        .flexShrink(0)
      if (this.itemSlotAllows(scope, DETAIL_MASK_BADGE)) {
        Row() {
          this.ItemContributionBadges(scope)
        }.layoutWeight(1)
      }
    }.width('100%')
    Text(this.basicSummary(scope)).fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_secondary'))
      .width('100%').margin({ top: PLUGIN_DETAIL_NODE_GAP })
  }

  /**
   * 官方插件设置页。
   *
   * 【一条树，不再按"有没有第三方包"分叉】
   * `hasThirdPartyBundles()` 只说明**装了**第三方包，不说明**当前这一页**有可见贡献：
   * 装了第三方包、但详情页没有任何注册者时，旧实现仍走"带槽位外层"的分支，多出的一层
   * 0 高容器让标题及之后全部字段上移 1px（原树 Row258，现树 Column258→Column257→Row257）。
   * 因此现在的层级与"有没有第三方"彻底解耦，ForEach 的唯一子节点就是一个无间距
   * `Column()`，它的直接子项依次是：
   *   · 贡献动作（`plugins.detail.actions`，空时 0 高、1vp 探测面绝对定位、不占位）；
   *   · 原生标题行（标题右侧带贡献徽标）+ 原生摘要（`ItemOfficialHead`，摘要自带 stock 的 12vp）；
   *   · 原生正文（`ItemOfficialBody`，占原位；无第三方时就是原生 `DesktopPluginSettings`，
   *     有第三方时同一位置换成 `plugins.item` 槽位，探测期先渲染原生配置）；
   *   · 贡献分区（空时同样 0 高、绝对定位探测，不占位、不出间距）。
   * 间距改由各原生节点显式给出（stock 在同一对相邻节点上就是 12vp）：列本身没有 `space`，
   * 所以空的贡献位不会像以前那样各插一道 24vp 假间距，也不存在为挂槽位而多包的容器层。
   * 探测与展示仍然是同一条 `DesktopNativePluginSurface`，没有新增 WebView、没有强制 Web 层。
   */
  @Builder
  private BasicSettingsDetail() {
    Column({ space: 12 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(13).height(13).rotate({ angle: 90 })
            .colorFilter(this.hoverPointer && this.hoveredSettingsCard === SETTINGS_BACK_ID ?
              $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
          Text($r('app.string.desktop_plugin_detail_crumb')).fontSize(12.5)
            .fontColor(this.hoverPointer && this.hoveredSettingsCard === SETTINGS_BACK_ID ?
              $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary'))
        }
      }.height(40).padding({ left: 0, right: 0 }).backgroundColor(Color.Transparent)
        .key(SETTINGS_BACK_ID).id(SETTINGS_BACK_ID).focusBox(desktopFocusBox()).focusOnTouch(false)
        .nextFocus(this.settingsDetailFieldFocus())
        .onFocus((): void => { this.settingsDetailBackFocused = true; })
        .onBlur((): void => { this.settingsDetailBackFocused = false; })
        .onKeyPreIme((event: KeyEvent): boolean => this.settingsDetailBackTabKey(event))
        .onHover((hovered: boolean): void => { this.settingsCardHover(SETTINGS_BACK_ID, hovered); })
        .hoverEffect(HoverEffect.None).borderRadius(Radius.M)
        .accessibilityText($r('app.string.desktop_plugin_basic_back'))
        .onClick((): void => { this.backFromSettingsDetail(); })
      ForEach([this.settingsDetail], (scope: string): void => {
        if (this.itemHasContribution(scope)) {
          // 仅当 1vp 探针确认**当前 item** 确有贡献时，才切到带第三方的布局。
          Column() {
            this.ItemContributionActions(scope)
            this.ItemOfficialHead(scope)
            this.ItemOfficialBody(scope)
            this.ItemContributionSections(scope)
          }.width('100%').alignItems(HorizontalAlign.Start)
        } else {
          // 无贡献：严格复用 stock 原始层级（ForEach 内 Column({ space: 12 })，
          // DesktopPluginSettings 直接挂在该列里），一个节点都不多、间距一处都不改。
          Column({ space: 12 }) {
            Row({ space: 12 }) {
              Image(this.basicArtwork(scope)).width(36).height(36).supportSvg2(true).draggable(false)
                .accessibilityLevel('no')
              Text(this.basicTitle(scope)).fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
            }.width('100%')
            Text(this.basicSummary(scope)).fontSize(Fs.SECONDARY).lineHeight(22)
              .fontColor($r('sys.color.font_secondary')).width('100%')
            DesktopPluginSettings({ host: this.host, scope: scope, localePreference: this.localePreference })
          }.width('100%').alignItems(HorizontalAlign.Start)
        }
      }, (scope: string): string => scope)
      // 真实探针：尺寸固定 1vp、绝对定位（不参与流式布局），也不进任何父级 space 流；
      // 只有它回报当前 item 有贡献时才切换布局，贡献取消后立即回到上面的原始层级。
      // 【一条页面、四个槽合并判定】探针请求按 `plugins.detail.*` 形态上报 probe，页面在同一次
      // 真实 DOM 读取里合并 item / actions / badge / section 四个出口 —— 只注册 actions 或 badge
      // 的包也能被认出，不需要四个常驻 WebView。
      // 【scope / epoch 随请求固定】ForEach 的键就是发起请求时的元组：回调回报的是这一对，
      // 而不是回调时刻的 `this.settingsDetail`，切页后的迟到报告会被 reject。
      ForEach([this.itemProbeRequest()], (request: DesktopPluginItemProbeRequest): void => {
        // R20-A：确认有贡献后立即卸载 1vp 探针 WebView（不再与真实贡献槽位同时常驻）；
        // 没有第三方包时连探针都不挂。
        if (!this.itemHasContribution(request.scope)) {
          Stack({ alignContent: Alignment.TopStart }) {
            DesktopPluginManagerSlot({
              slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION,
              target: 'item:' + request.scope,
              launchUrl: this.surfaceUrl,
              pluginEpoch: this.slotPluginEpoch,
              compact: this.paneWidth < 640,
              slotEnabled: this.hasThirdPartyBundles(),
              slotVisible: this.itemDetailVisible(request.scope),
              optional: true,
              probeOnly: true,
              fallbackOnEmpty: true,
              onContributionProbe: (occupied: boolean): void => {
                this.acceptItemContribution(request.scope, request.epoch, occupied);
              },
              onContributionMask: (mask: number): void => {
                this.acceptItemContributionMask(request.scope, request.epoch, mask);
              }
            })
          }.width(1).height(1).position({ x: 0, y: 0 }).hitTestBehavior(HitTestMode.None)
            // R20-A：1vp 探针只用于测量，不得留在 Tab / 读屏树；外层只包探针，不阻断真实槽位。
            .accessibilityLevel('no-hide-descendants').focusable(false)
        }
      }, (request: DesktopPluginItemProbeRequest): string => request.scope + '#' + request.epoch)
    }.key('desktopPluginBasicDetail-' + this.settingsDetail).width('100%').alignItems(HorizontalAlign.Start)
  }

  // P-20：refresh 总是替换 bundles/plugins/optionalNamespaces 引用，行视图按三者引用缓存，
  // 避免每次 build/点击都重建整个数组并重复 getStringSync（lockedReason）。
  private componentViewCacheBundle?: DesktopPluginRow;
  private componentViewCacheDetail: string = '';
  private componentViewCacheActive: boolean = false;
  private componentViewCacheBundles?: DesktopPluginRow[];
  private componentViewCachePlugins?: DesktopPluginRow[];
  private componentViewCacheOptional?: string[];
  private componentViewCacheConfigRows?: string[];
  private componentViewCacheConfigAllowed: boolean = false;
  private componentViewCache: DesktopPluginComponentView[] = [];

  private bundleComponentState(bundle: DesktopPluginRow): DesktopPluginComponentView[] {
    const configAllowed = this.bundleConfigRowAllowed(bundle);
    if (this.componentViewCacheBundle === bundle && this.componentViewCacheDetail === this.detailName &&
      this.componentViewCacheActive === this.active && this.componentViewCacheBundles === this.bundles &&
      this.componentViewCachePlugins === this.plugins &&
      this.componentViewCacheOptional === this.optionalNamespaces &&
      this.componentViewCacheConfigRows === this.bundleConfigRows &&
      this.componentViewCacheConfigAllowed === configAllowed) {
      return this.componentViewCache;
    }
    const configurableIds = new Set<string>();
    if (configAllowed) {
      for (const rowId of this.bundleConfigRowIds(bundle, this.bundleConfigRows)) {
        configurableIds.add(rowId);
      }
    }
    const liveById = new Map<string, DesktopPluginRow>();
    const liveCounts = new Map<string, number>();
    for (const plugin of this.plugins) {
      if (plugin.id.length === 0) { continue; }
      liveCounts.set(plugin.id, (liveCounts.get(plugin.id) ?? 0) + 1);
      if (!liveById.has(plugin.id)) { liveById.set(plugin.id, plugin); }
    }
    const entryCounts = new Map<string, number>();
    for (const component of bundle.components) {
      if (component.entryId.length === 0) { continue; }
      entryCounts.set(component.entryId, (entryCounts.get(component.entryId) ?? 0) + 1);
    }
    const worktreeBundle = bundle.enabled && bundle.id === DESKTOP_FORGE_BUNDLE &&
      this.optionalNamespaces.includes(WORKTREE_SETTINGS);
    const rows: DesktopPluginComponentView[] = bundle.components.map(
      (component: DesktopPluginComponent): DesktopPluginComponentView => {
        const entryId = component.entryId;
        const live = entryId.length > 0 ? liveById.get(entryId) : undefined;
        const ambiguous = entryId.length > 0 &&
          ((entryCounts.get(entryId) ?? 0) > 1 || (liveCounts.get(entryId) ?? 0) > 1);
        const readOnly = live !== undefined && (live.readOnly || live.readOnlyReason !== '');
        // 启用包每行始终渲染开关；空 entryId / 无 live / 只读 / 歧义只禁用开关，不影响独立设置入口。
        const worktreeSettings = worktreeBundle && component.rowId === WORKTREE_SETTINGS &&
          component.module === '@deepseek-ai/dsh-experimental-worktree';
        return { component: component, showToggle: bundle.enabled,
          toggle: bundle.enabled && !ambiguous && !readOnly && entryId.length > 0 &&
            live !== undefined && live.toggle === true,
          settings: worktreeSettings || configurableIds.has(component.rowId),
          enabled: bundle.enabled && live?.enabled === true,
          phase: bundle.enabled ? live?.phase ?? '' : '', diagnostic: bundle.enabled ? live?.diagnostic ?? '' : '',
          lockedReason: readOnly && live !== undefined ?
            this.marketText(this.bundleReadOnlyLabel(live.readOnlyReason)) : '' };
      });
    this.componentViewCacheBundle = bundle;
    this.componentViewCacheDetail = this.detailName;
    this.componentViewCacheActive = this.active;
    this.componentViewCacheBundles = this.bundles;
    this.componentViewCachePlugins = this.plugins;
    this.componentViewCacheOptional = this.optionalNamespaces;
    this.componentViewCacheConfigRows = this.bundleConfigRows;
    this.componentViewCacheConfigAllowed = configAllowed;
    this.componentViewCache = rows;
    return rows;
  }

  private openComponentSettings(rowId: string, explicit: boolean = false): void {
    if (!this.active || !this.canManageCatalog()) { return; }
    const host = this.host;
    const bundle = this.bundles.find((item: DesktopPluginRow): boolean => item.id === this.detailName);
    if (bundle === undefined) { return; }
    const worktree = rowId === WORKTREE_SETTINGS && bundle.enabled && bundle.id === DESKTOP_FORGE_BUNDLE &&
      this.optionalNamespaces.includes(WORKTREE_SETTINGS) &&
      bundle.components.some((component: DesktopPluginComponent): boolean =>
        component.rowId === WORKTREE_SETTINGS && component.module === '@deepseek-ai/dsh-experimental-worktree');
    const configRow = !worktree && this.bundleConfigRowConfigurable(bundle, rowId);
    if (!worktree && !configRow) { return; }
    this.pendingComponent = '';
    const generation = ++this.componentFocusGeneration;
    // An explicit Configure activation (click or keyboard) owns the focus handoff. An incoming
    // Web handoff restores the same card but must not steal focus from wherever the user was.
    if (explicit && this.active && host !== undefined) {
      this.componentCardOrigin = { host: host, bundle: bundle.id, rowId: rowId,
        yOffset: this.bundleDetailOffset(), generation: generation };
    } else {
      this.componentCardOrigin = undefined;
    }
    this.worktreeVisited = worktree;
    this.activeConfigRowId = configRow ? rowId : '';
    this.componentDetail = true;
    this.scrollToTop();
    if (explicit && host !== undefined) {
      this.requestWorktreeBackFocus(host, bundle.id, rowId, generation, 0);
    }
  }

  private restoreRequestedComponent(): void {
    if (!this.active || this.tab !== 'bundles' || this.detailName.length === 0 ||
      this.componentDetail || this.settingsDetail !== '' || this.marketDetail !== undefined ||
      this.pendingComponent.length === 0) { return; }
    if (this.pendingComponent !== WORKTREE_SETTINGS && this.bundleConfigRows.length > 0 &&
      !this.bundleConfigRows.includes(this.pendingComponent)) {
      this.pendingComponent = '';
      return;
    }
    this.openComponentSettings(this.pendingComponent);
  }

  private requestWorktreeBackFocus(host: DesktopHostActions, bundle: string, rowId: string,
    generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== host || this.componentFocusGeneration !== generation ||
        this.detailName !== bundle || this.tab !== 'bundles' || !this.componentDetail ||
        !(this.worktreeVisited || this.activeConfigRowId.length > 0) || this.settingsDetail !== '' ||
        this.marketDetail !== undefined ||
        this.componentCardOrigin?.generation !== generation || this.componentCardOrigin?.rowId !== rowId) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(DESKTOP_WORKTREE_BACK_ID);
      } catch (_) {
        if (attempt < 2) { this.requestWorktreeBackFocus(host, bundle, rowId, generation, attempt + 1); }
      }
    }));
  }

  private worktreeFieldFocus(): FocusMovement | undefined {
    if (!this.active || !this.componentDetail || !this.worktreeVisited ||
      this.detailName !== DESKTOP_FORGE_BUNDLE || this.settingsDetail !== '' ||
      !this.canManageCatalog()) { return undefined; }
    // Leave the backward edge unspecified so native traversal stays in place.
    return { forward: DESKTOP_WORKTREE_RETAIN_INPUT_ID, backward: undefined };
  }

  private worktreeBackTabKey(event: KeyEvent): boolean {
    const target = this.worktreeFieldFocus()?.forward;
    if (!target || !this.worktreeBackFocused || event.keyCode !== KeyCode.KEYCODE_TAB ||
      !this.plainMarketSourceKey(event, false) || !this.getUIContext().getFrameNodeById(target)) { return false; }
    const host = this.host;
    const generation = this.componentFocusGeneration;
    // Transfer focus after pre-IME dispatch, which can otherwise keep the Back button focused.
    setTimeout((): void => {
      if (!this.worktreeBackFocused || this.host !== host || this.componentFocusGeneration !== generation ||
        this.worktreeFieldFocus()?.forward !== target) { return; }
      if (!this.requestMarketSourceFocus(target)) {
        this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
          if (this.worktreeBackFocused && this.host === host && this.componentFocusGeneration === generation &&
            this.worktreeFieldFocus()?.forward === target) {
            this.requestMarketSourceFocus(target);
          }
        }));
      }
    }, 0);
    event.stopPropagation();
    return true;
  }

  private bundleComponentRowAvailable(origin: DesktopComponentCardReturn): boolean {
    const bundle = this.bundles.find((row: DesktopPluginRow): boolean => row.id === origin.bundle);
    return bundle !== undefined && this.bundleComponentState(bundle).some((row: DesktopPluginComponentView): boolean =>
      row.settings && row.component.rowId === origin.rowId);
  }

  private backFromWorktreeDetail(): void {
    const origin = this.componentCardOrigin;
    const host = this.host;
    const bundle = this.detailName;
    const generation = ++this.componentFocusGeneration;
    this.componentDetail = false;
    this.activeConfigRowId = '';
    this.worktreeVisited = false;
    this.worktreeBackFocused = false;
    this.componentCardOrigin = undefined;
    if (origin === undefined || !this.active || host === undefined || origin.host !== host ||
      origin.bundle !== bundle || origin.generation !== generation - 1) { return; }
    this.restoreWorktreeConfigureTrigger(origin, generation, 0);
  }

  private restoreWorktreeConfigureTrigger(origin: DesktopComponentCardReturn, generation: number, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.active || this.host !== origin.host || this.componentFocusGeneration !== generation ||
        this.detailName !== origin.bundle || this.componentDetail || this.settingsDetail !== '' ||
        this.tab !== 'bundles' || !this.bundleComponentRowAvailable(origin)) { return; }
      try {
        this.detailScroller.scrollTo({ xOffset: 0, yOffset: origin.yOffset, animation: false });
        this.getUIContext().getFocusController().requestFocus(desktopWorktreeComponentSettingsId(origin.rowId));
      } catch (_) {
        if (attempt < 2) { this.restoreWorktreeConfigureTrigger(origin, generation, attempt + 1); }
      }
    }));
  }

  private bundleComponentToggleRow(bundle: DesktopPluginRow, entryId: string): DesktopPluginComponentView | undefined {
    if (entryId.length === 0) { return undefined; }
    let match: DesktopPluginComponentView | undefined = undefined;
    let matches = 0;
    for (const item of this.bundleComponentState(bundle)) {
      if (item.component.entryId === entryId) {
        match = item;
        matches++;
      }
    }
    return matches === 1 ? match : undefined;
  }

  private async toggleBundleComponent(bundleId: string, entryId: string, enabled: boolean): Promise<boolean | undefined> {
    const host = this.host;
    if (!this.active || host === undefined || this.tab !== 'bundles' || this.componentDetail ||
      this.detailName !== bundleId || !this.canManageCatalog() || entryId.length === 0) { return undefined; }
    const currentBundles = this.bundles.filter((row: DesktopPluginRow): boolean => row.id === bundleId);
    if (currentBundles.length !== 1 || !currentBundles[0].enabled) { return undefined; }
    const row = this.bundleComponentToggleRow(currentBundles[0], entryId);
    if (row === undefined) { return undefined; }
    if (!row.toggle || row.enabled === enabled || this.busy || this.catalogBusy || this.installer.busy() ||
      this.maintenance.phase === 'running') { return row.enabled; }
    const rowId = row.component.rowId;
    const module = row.component.module;
    await this.mutate('pluginManager/setPluginEnabled', { 'id': entryId, 'enabled': enabled }, '',
      enabled ? 'rowEnable' : 'rowDisable');
    if (!this.active || this.host !== host || this.tab !== 'bundles' || this.componentDetail ||
      this.detailName !== bundleId || !this.canManageCatalog()) { return undefined; }
    const nextBundles = this.bundles.filter((item: DesktopPluginRow): boolean => item.id === bundleId);
    if (nextBundles.length !== 1 || !nextBundles[0].enabled) { return undefined; }
    const nextRow = this.bundleComponentToggleRow(nextBundles[0], entryId);
    if (nextRow === undefined || !nextRow.toggle || nextRow.component.rowId !== rowId ||
      nextRow.component.module !== module) { return undefined; }
    return nextRow.enabled;
  }

  @Builder
  private WorktreeDetail() {
    Column({ space: 12 }) {
      Button($r('app.string.desktop_plugin_component_back'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key(DESKTOP_WORKTREE_BACK_ID).id(DESKTOP_WORKTREE_BACK_ID).focusBox(desktopFocusBox()).focusOnTouch(false)
        .nextFocus(this.worktreeFieldFocus())
        .onFocus((): void => { this.worktreeBackFocused = true; })
        .onBlur((): void => { this.worktreeBackFocused = false; })
        .onKeyPreIme((event: KeyEvent): boolean => this.worktreeBackTabKey(event))
        .onKeyEvent((event: KeyEvent): boolean =>
          this.activateOnEnter(event, (): void => { this.backFromWorktreeDetail(); }))
        .onClick((): void => { this.backFromWorktreeDetail(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      Text($r('app.string.desktop_worktree_configuration')).fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
      Text('@deepseek-ai/dsh-experimental-worktree').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
      // 行内配置：stock 行详情里 `plugins.row.config` 的 `page` 视图（`[data-plugin-config]` 首子）。
      // 目标必须精确到 `<包名>#<行 id>`；原生表单先立即渲染，页面量到外部视图后再替换。
      Column() {
        DesktopPluginManagerSlot({
          slot: DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
          target: DESKTOP_FORGE_BUNDLE + '#' + WORKTREE_SETTINGS,
          launchUrl: this.surfaceUrl,
          pluginEpoch: this.slotPluginEpoch,
          compact: this.paneWidth < 640,
          // R25-6：零第三方贡献时整槽不建整页 WebView（mounted() 为假 → 直接渲染下面的原生配置）；
          // 有第三方时才挂原版行配置，探测期仍先显示原生兜底。
          slotEnabled: this.thirdPartySlotEnabled(),
          fallbackProvided: true,
          fallbackOnEmpty: true,
          fallbackWhileProbing: true
        }) {
          DesktopPluginSettings({ host: this.host, scope: WORKTREE_SETTINGS, localePreference: this.localePreference,
            tabActive: this.componentDetail })
        }
      }.width('100%')
    }.key('desktopPluginComponentDetail').width('100%').alignItems(HorizontalAlign.Start)
      .visibility(this.componentDetail ? Visibility.Visible : Visibility.None)
      // 隐藏时摘出焦点链与读屏树（R13 a11y #5/#6）：Visibility.None 单独不阻止子控件被 Tab 聚焦。
      .enabled(this.componentDetail)
      .accessibilityLevel(this.componentDetail ? 'auto' : 'no-hide-descendants')
  }

  @Builder
  private ConfigRowDetail() {
    Column({ space: 12 }) {
      Button($r('app.string.desktop_plugin_component_back'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key(DESKTOP_WORKTREE_BACK_ID).id(DESKTOP_WORKTREE_BACK_ID).focusBox(desktopFocusBox()).focusOnTouch(false)
        .onFocus((): void => { this.worktreeBackFocused = true; })
        .onBlur((): void => { this.worktreeBackFocused = false; })
        .onKeyEvent((event: KeyEvent): boolean =>
          this.activateOnEnter(event, (): void => { this.backFromWorktreeDetail(); }))
        .onClick((): void => { this.backFromWorktreeDetail(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      Text($r('app.string.desktop_plugin_component_configure_row', this.activeConfigRowTitle()))
        .fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
      Text(this.detailName).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
      DesktopPluginManagerSlot({
        slot: DESKTOP_PLUGIN_MANAGER_SLOT_ROW_CONFIG,
        target: this.activeConfigRowTarget(),
        launchUrl: this.surfaceUrl,
        pluginEpoch: this.slotPluginEpoch,
        compact: this.paneWidth < 640,
        slotEnabled: this.hasThirdPartyBundles() && this.activeConfigRowTarget().length > 0,
        fallbackOnEmpty: true
      })
    }.key('desktopPluginConfigRowDetail').width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private BundleDetail() {
    Column({ space: 12 }) {
      if (!this.componentDetail) { this.BundleOverview() }
      // R25-6：Worktree 组件配置在概览页里是隐藏态（`visibility(None)`）。旧实现仍把整棵
      // 子树挂在树上 → 返回概览后行配置 WebView 继续存活，与概览的探针 / 贡献槽叠加。
      // 只在真正处于组件配置时挂载：返回概览即卸载旧 target，重新进入再按需重建。
      if (this.componentDetail && this.worktreeVisited && this.detailName === DESKTOP_FORGE_BUNDLE) {
        this.WorktreeDetail()
      } else if (this.componentDetail && !this.worktreeVisited && this.detailName.length > 0 &&
        this.activeConfigRowId.length > 0) {
        this.ConfigRowDetail()
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private bundleDescription(row: DesktopPluginRow | undefined): string {
    if (this.detailName === this.requestedBundle && this.requestedDescription) { return this.requestedDescription; }
    return row?.description ?? '';
  }

  private bundleDetailImageId(): string {
    const document = this.bundleDocument;
    if (document.status !== 'found' || !document.bundle || !document.document) { return ''; }
    return document.bundle + '\u0001' + document.document + '\u0001' + document.sources.join('\u0002');
  }

  private readBundleDetailImage(destination: string,
    cancellation?: RpcCancellation): Promise<PluginDetailFile | undefined> {
    const host = this.bundleDetailHost;
    const document = this.bundleDocument;
    if (!this.active || host === undefined || this.host !== host || document.status !== 'found' ||
      !document.bundle || !document.document) { return Promise.resolve(undefined); }
    return host.readPluginDetailFile(document.bundle, document.document, destination, document.sources, cancellation);
  }

  private documentFailureLabel(): Resource {
    switch (this.bundleDocument.failure) {
      case 'too-large': return $r('app.string.desktop_plugin_document_too_large');
      case 'network': return $r('app.string.desktop_plugin_document_network');
      case 'invalid': return $r('app.string.desktop_plugin_document_invalid');
      default: return $r('app.string.desktop_plugin_document_failed');
    }
  }

  @Builder
  private BundleDocument() {
    if (this.bundleDocument.status !== 'none') {
      Column({ space: 12 }) {
        Text($r('app.string.desktop_plugin_document_title')).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
        if (this.bundleDocument.status === 'loading') {
          // WebUI `DetailDocument.tsx:92-108`（与市场详情共用）：3 条骨架 90/90/50、高 12、gap 10、radius-xs、bg-skeleton。
          Column({ space: 10 }) {
            ForEach([90, 90, 50], (width: number, index: number): void => {
              Text('').width(width + '%').height(12).borderRadius(Radius.XS)
                .backgroundColor($r('app.color.desktop_skeleton_fill'))
            }, (width: number, index: number): string => 'bundleSkeleton' + index)
          }.key('desktopPluginBundleDocumentSkeleton').width('100%').alignItems(HorizontalAlign.Start)
            .accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_document_loading'))
        } else if (this.bundleDocument.status === 'error') {
          // WebUI `DetailDocument.tsx:92-108` error：error 圆点 + 文案（role=alert）+ 28 高 outline sm 重试。
          Row({ space: 8 }) {
            Row({ space: 6 }) {
              Text('').width(6).height(6).borderRadius(Radius.PILL).accessibilityLevel('no')
                .backgroundColor($r('app.color.desktop_state_error_primary'))
              Text(this.documentFailureLabel()).key('desktopPluginBundleDocumentError')
                .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .error 13/20
                .fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1).accessibilityLevel('yes')
            }.layoutWeight(1).alignItems(VerticalAlign.Center)
            Button($r('app.string.desktop_plugin_document_retry'),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopPluginBundleDocumentRetry').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
              .fontSize(Fs.CAPTION).border({ width: 0.5, radius: Radius.S, color: $r('app.color.desktop_hairline_l3') })
              .focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
                if (this.active && this.host === this.bundleDetailHost) { this.bundleDetails?.retry(); }
              }).hoverEffect(HoverEffect.Auto)
          }.width('100%').alignItems(VerticalAlign.Center)
        } else {
          Column() {
            MarkdownRenderer({ text: desktopPluginDocumentText(this.bundleDocument.markdown),
              detailDocumentId: this.bundleDetailImageId(), detailImageLoader: this.bundleDetailImageLoader })
          }.width('100%').accessibilityText($r('app.string.desktop_plugin_document_title'))
        }
      }.key('desktopPluginBundleDocument').width('100%').alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  private BundleDetailHeader(row: DesktopPluginRow | undefined) {
    // 不用 `Column({ space: 8 })`：actions / badge 是可选贡献位，空槽也会吃两道间距。
    // 头行与标题之间原本是 8(space)+12(margin)，这里收到标题自身的 20；actions 贡献位出现时
    // 由它自己的 spacingAbove 补 8，前后视觉与原来一致。
    Column() {
      // 返回按钮已经上移到二级页自己的导航栏（DetailPageHeader，带沉浸材质），
      // 这里只留图标 / 操作 / 标题。
      Row({ space: 12 }) {
        Column() {
          DesktopPluginArtwork({ icon: row?.artwork ?? '', packageName: this.detailName })
        }
          // WebUI 的卡片图标是 48×48 + radius-lg(16)（PluginManagerPage.module.css 的 .cardIcon）；
          // 详情头此前是 12，与列表卡片头（已 16）不是同一个圆角。
          .width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)
          .border({ width: 0.5, radius: Radius.L, color: $r('app.color.desktop_hairline_l3') }).key('desktopPluginDetailArtwork-' + this.detailName)
        if (row !== undefined) { this.BundleDetailActions(row) }
      }.key('desktopPluginDetailHead').width('100%')
      // 详情头的第三方动作：stock 动作行里混有更新 / 卸载 / 开关，这里只放行该槽出口。
      this.BundleContributionActions(this.detailName)
      // WebUI `.titleRow`：标题与状态标签同一 wrap Flex，横纵 gap 均 8；第三方 badge 作为最后一个子项。
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
        space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
        Text((this.detailName === this.requestedBundle ? this.requestedTitle : '') || row?.title || this.detailName)
          .key('desktopPluginDetailTitle').fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
          .constraintSize({ maxWidth: '100%' }).wordBreak(WordBreak.BREAK_ALL).flexShrink(0)
        if (row !== undefined) {
          if (row.version) {
            // WebUI Tag neutral（Tag.module.css:4-14 + .neutral）：11/17/500、内距 1/8、胶囊；版本标签不参与伸缩。
            Text($r('app.string.desktop_plugin_detail_version', row.version)).key('desktopPluginDetailVersion')
              .fontSize(Fs.MICRO).lineHeight(17).fontWeight(FontWeight.Medium) // token-exempt: WebUI Tag 11/17
              .fontColor($r('sys.color.font_secondary')).backgroundColor($r('app.color.composer_selector_fill'))
              .height(19).padding({ top: 1, bottom: 1, left: 8, right: 8 }).borderRadius(Radius.PILL)
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: '100%' })
              .flexShrink(0)
          }
          if (row.beta) {
            // WebUI `PluginManagerPage.tsx:881`：详情标题行 `Tag className={css.statusTag} tone="info"`（10/18、18 高、左右 7、10% tint）。
            Text($r('app.string.desktop_plugin_list_experimental_tag')).key('desktopPluginDetailBeta')
              .fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.desktop_state_business_primary'))
              .backgroundColor($r('app.color.desktop_state_business_background'))
              .height(18).padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
          }
          this.BundleStatus(row, true)
          if (row.availability === 'missing') {
            Text(row.installed ? $r('app.string.desktop_plugin_list_missing_files') : $r('app.string.desktop_plugin_list_not_installed'))
              .key('desktopPluginDetailMissing').fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_tertiary')).backgroundColor(Color.Transparent)
              .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
              .height(18).padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
          }
          if (this.hasAvailableUpdate(row)) {
            // WebUI `PluginManagerPage.tsx:884`：`Tag className={css.statusTag} tone="info"`（10/18、18 高、左右 7）。
            Text($r('app.string.desktop_plugin_updates_badge')).key('desktopPluginDetailAvailableUpdate')
              .fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.desktop_state_business_primary'))
              .backgroundColor($r('app.color.desktop_state_business_background'))
              .height(18).padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
          }
        }
        if (row?.enabled === true && this.connectorAccounts.byBundle(this.detailName)?.badge) {
          DesktopConnectorBadge({ text: this.connectorAccounts.byBundle(this.detailName)?.badge ?? '',
            phase: this.connectorAccounts.byBundle(this.detailName)?.phase ?? '' })
        }
        // 第三方标签紧贴标题行末尾：仅掩码允许且确有第三方时才挂容器，避免空槽在换行时多占 8vp；
        // 96vp 基础宽 + flexGrow 1 在宽时吃掉剩余空间、窄时自动换行，不挤压标题。
        if (this.bundleSlotAllows(this.detailName, DETAIL_MASK_BADGE) && this.hasThirdPartyBundles()) {
          Row() {
            this.BundleContributionBadges(this.detailName)
          }.flexGrow(1).flexBasis(96).flexShrink(0)
        }
      }.key('desktopPluginDetailTitleRow').width('100%').margin({ top: 20 })
      Text(this.detailName).key('desktopPluginBundleIdentity').fontSize(Fs.CAPTION).fontFamily(this.codeFamily)
        .lineHeight(18).fontColor($r('sys.color.font_tertiary')).copyOption(CopyOptions.LocalDevice)
        .wordBreak(WordBreak.BREAK_ALL).margin({ top: 8 })
      if (this.bundleDescription(row)) {
        Text(this.bundleDescription(row)).key('desktopPluginBundleDescription').fontSize(Fs.SECONDARY).lineHeight(22)
          .fontColor($r('sys.color.font_secondary')).margin({ top: 8 })
      }
      if (row !== undefined && row.readOnly) {
        // WebUI `PluginManagerPage.tsx:892`：readOnlyReason 以 `role="status"` 常驻描述下方。
        Text(this.bundleReadOnlyLabel(row.readOnlyReason)).key('desktopPluginDetailReadOnly-' + row.id)
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_state_error_primary'))
          .width('100%').margin({ top: 8 })
          .accessibilityText(this.bundleReadOnlyLabel(row.readOnlyReason))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private liveBundleComponents(bundleId: string): DesktopPluginComponentView[] {
    const bundle = this.bundles.find((row: DesktopPluginRow): boolean => row.id === bundleId);
    return bundle === undefined ? [] : this.bundleComponentState(bundle);
  }

  @Builder
  private BundleComponents(bundleId: string) {
    DesktopPluginBundleComponents({
      rows: this.liveBundleComponents(bundleId),
      busy: this.busy || this.catalogBusy || this.installer.busy() || this.maintenance.phase === 'running',
      onSettings: (rowId: string): void => { this.openComponentSettings(rowId, true); },
      onToggle: (entryId: string, enabled: boolean): Promise<boolean | undefined> =>
        this.toggleBundleComponent(bundleId, entryId, enabled)
    })
  }

  /**
   * R20-A：bundle 详情的合并贡献探针（1vp，只用于量高）。
   *
   * 旧实现为 actions / badge / section 各挂一条可选槽 WebView 并行探测且确认后不卸载；
   * 现在共用一条 probeOnly 探针合并判定，确认后卸载探针，三处真实贡献槽位才挂载。
   */
  @Builder
  private BundleContributionProbe() {
    ForEach([this.bundleProbeRequest()], (request: DesktopPluginItemProbeRequest): void => {
      if (!this.bundleHasContribution(request.scope)) {
        Stack({ alignContent: Alignment.TopStart }) {
          DesktopPluginManagerSlot({
            slot: DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION,
            target: 'bundle:' + request.scope,
            launchUrl: this.surfaceUrl,
            pluginEpoch: this.slotPluginEpoch,
            compact: this.paneWidth < 640,
            slotEnabled: this.hasThirdPartyBundles(),
            slotVisible: this.bundleDetailVisible(request.scope),
            probeOnly: true,
            fallbackOnEmpty: true,
            onContributionProbe: (occupied: boolean): void => {
              this.acceptBundleContribution(request.scope, request.epoch, occupied);
            },
            onContributionMask: (mask: number): void => {
              this.acceptBundleContributionMask(request.scope, request.epoch, mask);
            },
            onConfigRows: (rows: string): void => {
              this.acceptBundleConfigRows(request.scope, request.epoch, rows);
            }
          })
        }.width(1).height(1).position({ x: 0, y: 0 }).hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no-hide-descendants').focusable(false)
      }
    }, (request: DesktopPluginItemProbeRequest): string => 'bundle#' + request.scope + '#' + request.epoch)
  }

  @Builder
  private BundleOverview() {
    // 贡献分区放在内层间距列之外：0 贡献时不再由父级 `space` 白送一道 12vp。
    Column() {
      Column({ space: 12 }) {
        this.BundleDetailHeader(this.bundles.find((row: DesktopPluginRow): boolean => row.id === this.detailName))
      ForEach(this.bundles.filter((row: DesktopPluginRow): boolean => row.id === this.detailName), (row: DesktopPluginRow): void => {
        Column({ space: 8 }) {
          this.BundleDiagnostics(row)
          this.BundleDocument()
        }.width('100%').alignItems(HorizontalAlign.Start)
      }, (row: DesktopPluginRow): string => this.bundleRowKey(row))
      ForEach(this.bundles.filter((row: DesktopPluginRow): boolean =>
        row.id === this.detailName && row.availability !== 'missing' && !(row.hasError && row.components.length === 0)),
        (bundle: DesktopPluginRow): void => {
          this.BundleComponents(bundle.id)
        }, (bundle: DesktopPluginRow): string => bundle.id)
      DesktopConnectorAccountView({ account: this.connectorAccounts.byBundle(this.detailName),
        actionsEnabled: this.connectorAccounts.linked &&
          !this.connectorAccounts.pending.includes(this.connectorAccounts.byBundle(this.detailName)?.key ?? ''),
        onAction: (account: DesktopConnectorAccount, action: DesktopConnectorAction): void => {
          this.accountAction(account, action);
        } })
      if (this.detailName === DESKTOP_VOICE_BUNDLE &&
        this.bundles.some((row: DesktopPluginRow): boolean => row.id === this.detailName && row.enabled)) {
        DesktopVoiceSettings({ host: this.host })
      }
      if (this.detailName === DESKTOP_TIMELINE_BUNDLE && this.optionalNamespaces.includes(DESKTOP_TIMELINE_NS) &&
        this.bundles.some((bundle: DesktopPluginRow): boolean => bundle.id === this.detailName && bundle.enabled)) {
        DesktopTimelineSettings({ host: this.host })
      }
      if (this.detailName === DESKTOP_COT_TRANSLATION_BUNDLE && this.optionalNamespaces.includes(DESKTOP_COT_TRANSLATION_NS) &&
        this.bundles.some((bundle: DesktopPluginRow): boolean => bundle.id === this.detailName && bundle.enabled)) {
        DesktopCotTranslationSettings({ host: this.host })
      }
      if (this.detailName === DESKTOP_CUA_BUNDLE &&
        this.bundles.some((bundle: DesktopPluginRow): boolean => bundle.id === this.detailName && bundle.enabled)) {
        DesktopCuaPermissionSettings({ host: this.host, bundleId: this.detailName, bundleEnabled: true,
          managing: this.busy || this.catalogBusy || this.installer.busy() || this.maintenance.phase === 'running',
          localePreference: this.localePreference })
      }
      // WebUI `PluginManagerPage.tsx` 详情顺序：介绍/配置/组件行之后依次是版本区、来源区
      // （`versions` → `source`）；原生此前版本在上、来源压在组件与设置块之后。
      ForEach(this.bundles.filter((row: DesktopPluginRow): boolean => row.id === this.detailName), (row: DesktopPluginRow): void => {
        Column({ space: 8 }) {
          this.BundleVersionSection(row)
          DesktopPluginBundleSource({ facts: row.sourceFacts })
        }.width('100%').alignItems(HorizontalAlign.Start)
      }, (row: DesktopPluginRow): string => 'detail-tail-' + this.bundleRowKey(row))
      }.width('100%').alignItems(HorizontalAlign.Start)
      // 详情正文之后的第三方分区：只有真的注册且量到高度才出现。
      this.BundleContributionSections(this.detailName)
      // R20-A：1vp 合并探针（不占排版）；确认后卸载探针、挂上面的三处真实贡献槽位。
      this.BundleContributionProbe()
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private canEnableMarket(): boolean {
    return this.bundles.some((row: DesktopPluginRow): boolean =>
      row.id === MARKET_BUNDLE && row.toggle && !row.enabled);
  }

  private marketBundle(name: string): DesktopPluginRow | undefined {
    return this.bundles.find((row: DesktopPluginRow): boolean => row.id === name);
  }

  private marketEntry(name: string, indexUrl: string): Object | undefined {
    if (!this.active || this.tab !== 'market' || !indexUrl || this.source !== indexUrl ||
      !this.marketMatched || this.marketLoading || !desktopPluginTextEmpty(this.marketListError)) { return undefined; }
    return this.market.find((item: Object): boolean => getString(item, 'name') === name);
  }

  private openMarketBundle(name: string, indexUrl: string): void {
    if (this.marketBundle(name) !== undefined && desktopMarketInstalled(this.marketEntry(name, indexUrl))) {
      this.openBundle(name, true);
    }
  }

  private canUpdateMarketBundle(row?: DesktopPluginRow): boolean {
    return this.canManageCatalog() && row !== undefined && row.installed && row.update === 'git' &&
      !!row.version && !row.readOnly && !row.unsupportedPlatform && !this.installer.busy() && !this.busy;
  }

  private marketUpdateCurrent(target: DesktopMarketUpdateRequest, current: DesktopPluginRow | undefined): boolean {
    const entry = this.marketEntry(target.name, target.indexUrl);
    return this.host === target.host && current !== undefined && this.canUpdateMarketBundle(current) && current.id === target.name &&
      current.version === target.fromVersion && current.source === target.fromSource &&
      desktopMarketUpdateVersion(entry, target.toVersion)?.spec === target.spec;
  }

  private offerMarketUpdate(name: string, indexUrl: string, to: string, spec: string): void {
    const host = this.host;
    const installed = this.marketBundle(name);
    if (host === undefined || installed === undefined || this.maintenanceOpening || this.maintenanceDialog >= 0) { return; }
    const target: DesktopMarketUpdateRequest = { host: host, indexUrl: indexUrl, name: name,
      fromVersion: installed.version, fromSource: installed.source, toVersion: to, spec: spec };
    if (this.marketUpdateCurrent(target, installed) &&
      this.maintenance.offerUpdate(name, installed.title, target.fromVersion, to, undefined, spec)) {
      this.marketUpdateTarget = target;
      this.openMaintenance();
    }
  }

  private marketDetailListingTitle(): string {
    const found = this.sources.find((row: DesktopMarketSource): boolean => row.url === this.marketDetailSource);
    return found === undefined ? '' : (found.title ?? '');
  }

  private marketDetailCategoryTitle(): string {
    const id = getString(getRecord(this.marketDetail, 'metadata'), 'category') ?? '';
    if (id === '') { return ''; }
    const row = this.marketDeclarations.categories.find((item: DesktopMarketDeclaration): boolean => item.id === id);
    return row === undefined ? '' : row.title;
  }

  private marketDetailLabelTitles(): string[] {
    const entry = this.marketDetail;
    return entry === undefined ? [] :
      this.marketEntryLabels(entry).map((row: DesktopMarketDeclaration): string => row.title);
  }

  private marketEntryMeta(entry: Object): string {
    const name = getString(entry, 'name') ?? '';
    const version = desktopMarketPresentedVersion(entry);
    const date = this.marketDateMedium(this.marketPresentedTimestamp(entry));
    const author = getString(entry, 'author') ?? '';
    if (version && author && date) {
      return this.marketText($r('app.string.desktop_plugin_market_entry_meta_author', version, author, date));
    }
    if (version && date) {
      return this.marketText($r('app.string.desktop_plugin_market_entry_meta', version, date));
    }
    return name;
  }

  private marketPresentedTimestamp(entry: Object): number {
    const versions = getArray(entry, 'versions') ?? [];
    const preferred = getString(entry, 'defaultVersion');
    const presented = versions.find((row: Object): boolean => getString(row, 'version') === preferred) ?? versions[0];
    return getNumber(presented, 'publishTimestamp') ?? 0;
  }

  private marketDateMedium(timestamp: number): string {
    if (!(timestamp > 0)) { return ''; }
    const locale = this.marketLocale();
    const date = new Date(timestamp * 1000);
    if (locale.toLowerCase().startsWith('zh')) {
      return date.getFullYear() + '\u5e74' + (date.getMonth() + 1) + '\u6708' + date.getDate() + '\u65e5';
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  }

  @Builder
  private MarketDetail() {
    DesktopPluginMarketDetail({ host: this.host, source: this.marketDetailSource, entry: this.marketDetail,
      localePreference: this.localePreference, codeFamily: this.codeFamily,
      listingTitle: this.marketDetailListingTitle(),
      categoryTitle: this.marketDetailCategoryTitle(),
      labelTitles: this.marketDetailLabelTitles(),
      installedVersion: this.marketBundle(getString(this.marketDetail, 'name') ?? '')?.version ?? '',
      canOpenInstalled: this.marketBundle(getString(this.marketDetail, 'name') ?? '') !== undefined,
      canUpdateInstalled: this.canUpdateMarketBundle(this.marketBundle(getString(this.marketDetail, 'name') ?? '')),
      busy: !this.canManageCatalog() || this.busy || this.maintenance.phase === 'running',
      onBack: (): void => { this.backFromMarketDetail(); },
      onBackKey: (event: KeyEvent): boolean =>
        this.activateOnEnter(event, (): void => { this.backFromMarketDetail(); }),
      onOpenInstalled: (name: string): void => { this.openMarketBundle(name, this.marketDetailSource); },
      onInstall: (version: string): void => { this.offerMarketInstall(this.marketDetail, this.marketDetailSource, version); },
      onUpdate: (name: string, version: string, spec: string): void => {
        this.offerMarketUpdate(name, this.marketDetailSource, version, spec);
      } })
  }

  @Builder
  private MarketInstalledCardAction(entry: Object, name: string, indexUrl: string) {
    // WebUI `EntryAction`（DiscoverSection.tsx:121-149）：四种状态一个按钮 —— 更新 outline sm /
    // 已安装·有新版本·随 DSH 提供 ghost sm / 不兼容禁用 outline sm / 未安装 outline sm 安装。
    DesktopMarketInstalledAction({ entry: entry, title: desktopLocalizedText(entry, 'title', this.marketLocale()) || name,
      installedKey: 'desktopPluginMarketInstalled-' + name, updateKey: 'desktopPluginMarketUpdate-' + name,
      installKey: 'desktopPluginMarketInstall-' + name,
      canOpen: this.marketBundle(name) !== undefined,
      canUpdate: this.canUpdateMarketBundle(this.marketBundle(name)) && this.maintenance.phase !== 'running',
      showInstall: true,
      installEnabled: this.canManageCatalog() && !this.busy && this.maintenance.phase !== 'running',
      onOpenInstalled: (): void => { this.openMarketBundle(name, indexUrl); },
      onInstall: (): void => {
        const version = desktopMarketPresentedVersion(entry);
        if (version) { this.offerMarketInstall(entry, indexUrl, version); }
      },
      onUpdate: (version: string, spec: string): void => { this.offerMarketUpdate(name, indexUrl, version, spec); } })
  }

  private selectedMarketSourceName(): string | undefined {
    const selected = this.sources.findIndex((row: DesktopMarketSource): boolean => row.url === this.source);
    return selected < 0 ? undefined : desktopMarketSourceLabels(this.sources)[selected];
  }

  private marketSourceLabel(): ResourceStr {
    return this.selectedMarketSourceName() ?? $r('app.string.desktop_plugin_discover_source');
  }

  private hideMarketSourceHint(): void {
    clearTimeout(this.marketSourceHintTimer);
    this.marketSourceHintTimer = -1;
    this.marketSourceHintVisible = false;
  }

  private resetMarketSourceHint(): void {
    this.marketSourceHovered = false;
    this.marketSourceFocused = false;
    this.marketSourceLabelWidth = 0;
    this.hideMarketSourceHint();
  }

  private marketSourceHintAvailable(): boolean {
    return this.marketSourcePickerAvailable() && this.host !== undefined && this.source.length > 0 && !this.marketSourcePickerOpen &&
      this.marketSourceLabelWidth > 0 && (this.marketSourceHovered || this.marketSourceFocused);
  }

  private syncMarketSourceHint(): void {
    if (!this.marketSourceHintAvailable()) { this.hideMarketSourceHint(); return; }
    if (this.marketSourceHintVisible || this.marketSourceHintTimer !== -1) { return; }
    const source = this.source;
    const host = this.host;
    this.marketSourceHintTimer = setTimeout((): void => {
      this.marketSourceHintTimer = -1;
      if (this.host !== host || this.source !== source || !this.marketSourceHintAvailable()) { return; }
      const label = this.selectedMarketSourceName();
      if (label === undefined) { return; }
      const context = this.getUIContext();
      const width = context.getMeasureUtils().measureText({ textContent: label, fontSize: MARKET_SOURCE_FONT_SIZE });
      this.marketSourceHintVisible = width > context.vp2px(this.marketSourceLabelWidth) + 1;
    }, 400);
  }

  private resizeMarketSourceLabel(width: number): void {
    if (!Number.isFinite(width) || width === this.marketSourceLabelWidth) { return; }
    this.marketSourceLabelWidth = width;
    this.hideMarketSourceHint();
    this.syncMarketSourceHint();
  }

  private marketSourcePickerAvailable(): boolean {
    return this.active && this.tab === 'market' && this.marketDetail === undefined && !this.busy && this.sources.length > 0;
  }

  private toggleMarketSourcePicker(keyboard: boolean): boolean {
    const picker = this.marketSourcePicker;
    if (picker !== undefined) { return this.closeMarketSourcePicker(picker, keyboard); }
    const host = this.host;
    if (host === undefined || !this.marketSourcePickerAvailable()) { return false; }
    this.hideMarketSourceHint();
    const labels = desktopMarketSourceLabels(this.sources);
    const items = this.sources.map((row: DesktopMarketSource, index: number): DesktopMarketSourceOption => {
      return { url: row.url, label: labels[index] ?? '' };
    });
    this.marketSourcePicker = { id: ++this.marketSourcePickerId, host, items, hasFocusedItem: false,
      keyboardActive: false, returnFocus: false };
    this.marketSourcePickerOpen = true;
    return true;
  }

  private isMarketSourcePickerCurrent(picker: DesktopMarketSourcePicker): boolean {
    return this.marketSourcePicker === picker && this.marketSourcePickerOpen && this.host === picker.host &&
      this.marketSourcePickerAvailable();
  }

  private marketSourceOptionId(picker: DesktopMarketSourcePicker, index: number): string {
    return 'desktopPluginMarketSourceOption-' + picker.id + '-' + index;
  }

  private requestMarketSourceFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private focusFirstMarketSource(picker: DesktopMarketSourcePicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      const first = picker.items[0];
      if (!this.isMarketSourcePickerCurrent(picker) || picker.keyboardActive || first === undefined ||
        this.sources[0]?.url !== first.url) { return; }
      if (!picker.hasFocusedItem && !this.requestMarketSourceFocus(this.marketSourceOptionId(picker, 0))) {
        if (attempt < 2) { this.focusFirstMarketSource(picker, attempt + 1); }
        return;
      }
      picker.hasFocusedItem = true;
      // Keep ArkUI from using the first direction key only to activate the focus scope.
      try {
        this.getUIContext().getFocusController().activate(true, false);
        picker.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private restoreMarketSourceButton(picker: DesktopMarketSourcePicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!picker.returnFocus || this.marketSourcePickerId !== picker.id || this.marketSourcePicker !== undefined ||
        this.host !== picker.host || !this.marketSourcePickerAvailable()) { return; }
      if (!this.requestMarketSourceFocus(MARKET_SOURCE_BUTTON_ID) && attempt < 2) {
        this.restoreMarketSourceButton(picker, attempt + 1);
      }
    }));
  }

  private releaseMarketSourceKeyboard(picker: DesktopMarketSourcePicker, active: boolean): void {
    if (!picker.keyboardActive) { return; }
    picker.keyboardActive = false;
    try { this.getUIContext().getFocusController().activate(active, true); } catch (_) {}
  }

  private closeMarketSourcePicker(picker: DesktopMarketSourcePicker, returnFocus: boolean): boolean {
    if (!this.isMarketSourcePickerCurrent(picker)) { return false; }
    picker.returnFocus = returnFocus;
    this.marketSourcePickerOpen = false;
    return true;
  }

  private finishMarketSourcePicker(picker: DesktopMarketSourcePicker): void {
    if (this.marketSourcePicker !== picker) { return; }
    const returnFocus = picker.returnFocus && this.host === picker.host && this.marketSourcePickerAvailable();
    this.marketSourcePicker = undefined;
    this.marketSourcePickerOpen = false;
    this.releaseMarketSourceKeyboard(picker, returnFocus);
    if (returnFocus) { this.restoreMarketSourceButton(picker, 0); }
  }

  private cancelMarketSourcePicker(): void {
    this.marketSourcePickerId++;
    const picker = this.marketSourcePicker;
    this.marketSourcePicker = undefined;
    this.marketSourcePickerOpen = false;
    if (picker !== undefined) { this.releaseMarketSourceKeyboard(picker, false); }
  }

  private chooseMarketSourceOption(picker: DesktopMarketSourcePicker, index: number, keyboard: boolean): boolean {
    const item = picker.items[index];
    if (item === undefined || !this.sources.some((row: DesktopMarketSource): boolean => row.url === item.url) ||
      !this.closeMarketSourcePicker(picker, keyboard)) { return false; }
    this.addedSource = '';
    this.selectMarketSource(item.url);
    return true;
  }

  private plainMarketSourceKey(event: KeyEvent, allowShift: boolean = false): boolean {
    return event.type === KeyType.Down && event.metaKey !== 1 && event.getModifierKeyState?.(['Ctrl']) !== true &&
      event.getModifierKeyState?.(['Alt']) !== true && (allowShift || event.getModifierKeyState?.(['Shift']) !== true);
  }

  private marketSourceButtonKey(event: KeyEvent): boolean {
    if (!this.plainMarketSourceKey(event) ||
      (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_SPACE) ||
      !this.toggleMarketSourcePicker(true)) { return false; }
    event.stopPropagation();
    return true;
  }

  private marketSourceOptionKey(event: KeyEvent, picker: DesktopMarketSourcePicker, index: number): boolean {
    const key = event.keyCode;
    const tab = key === KeyCode.KEYCODE_TAB;
    if (!this.plainMarketSourceKey(event, tab) || !this.isMarketSourcePickerCurrent(picker)) { return false; }
    if (key === KeyCode.KEYCODE_ESCAPE || (tab && event.getModifierKeyState?.(['Shift']) === true)) {
      if (!this.closeMarketSourcePicker(picker, true)) { return false; }
    } else if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_SPACE || tab) {
      if (!this.chooseMarketSourceOption(picker, index, true)) { return false; }
    } else {
      const count = picker.items.length;
      let next = index;
      if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % count; }
      else if (key === KeyCode.KEYCODE_DPAD_UP) { next = (index + count - 1) % count; }
      else if (key === KeyCode.KEYCODE_MOVE_HOME) { next = 0; }
      else if (key === KeyCode.KEYCODE_MOVE_END) { next = count - 1; }
      else { return false; }
      if (!this.requestMarketSourceFocus(this.marketSourceOptionId(picker, next))) { return false; }
    }
    event.stopPropagation();
    return true;
  }

  private marketSourcePickerOptions(): CustomPopupOptions {
    const picker = this.marketSourcePicker;
    const options: CustomPopupOptions = {
      builder: (): void => { this.MarketSourcePopup(picker); },
      placement: Placement.BottomLeft, targetSpace: 4, enableArrow: false, mask: false, autoCancel: true, focusable: true,
      systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (picker !== undefined && this.marketSourcePicker === picker) {
          if (action.reason === DismissReason.TOUCH_OUTSIDE) { picker.returnFocus = false; }
          else if (action.reason === DismissReason.PRESS_BACK && this.marketSourcePickerOpen) { picker.returnFocus = true; }
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (picker === undefined || this.marketSourcePicker !== picker) { return; }
        if (event.isVisible) { this.focusFirstMarketSource(picker, 0); }
        else { this.finishMarketSourcePicker(picker); }
      }
    };
    return options;
  }

  @Builder
  private MarketSourcePopup(picker: DesktopMarketSourcePicker | undefined) {
    Menu() {
      if (picker !== undefined) {
        ForEach(picker.items, (item: DesktopMarketSourceOption, index: number): void => {
          MenuItem({ content: item.label }).id(this.marketSourceOptionId(picker, index))
            .accessibilityText(item.label).selected(item.url === this.source).selectIcon($r('app.media.dsh_dock_check'))
            .onFocus((): void => { picker.hasFocusedItem = true; })
            .onKeyPreIme((event: KeyEvent): boolean => this.marketSourceOptionKey(event, picker, index))
            .onChange((): void => { this.chooseMarketSourceOption(picker, index, false); })
        }, (item: DesktopMarketSourceOption): string => item.url)
        // WebUI `DiscoverSection.tsx:474-478`：索引源管理入口在来源选择弹层的 footer，
        // 不在工具栏占一个独立按钮。
        MenuItem({ content: $r('app.string.desktop_plugin_discover_manage_sources') })
          .key(MARKET_MANAGE_ID).id(MARKET_MANAGE_ID)
          .accessibilityText($r('app.string.desktop_plugin_discover_manage_sources'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(desktopPluginTextEmpty(this.marketError) && !this.busy)
          .onFocus((): void => { picker.hasFocusedItem = true; })
          .onChange((): void => {
            if (!this.closeMarketSourcePicker(picker, false)) { return; }
            this.openMarketSources();
          })
      }
    }.id('desktopPluginMarketSourceMenu').constraintSize({ maxWidth: Math.max(64, this.paneWidth - 24) })
  }

  @Builder
  private MarketSourceHint() {
    Text(this.selectedMarketSourceName() ?? '').key('desktopPluginDiscoverSourceFullName')
      .fontSize(MARKET_SOURCE_FONT_SIZE).fontColor($r('sys.color.font_primary')).wordBreak(WordBreak.BREAK_WORD)
      .constraintSize({ maxWidth: Math.max(1, Math.min(480, this.paneWidth - 32)) })
      .padding({ left: 10, right: 10, top: 4, bottom: 4 })
      .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  /** R51-7 F07：源选择 sm 钮的 max-width；窄栏（<680）夹到页内宽，避免换行后溢出内容区。 */
  private marketSourceButtonMaxWidth(): number {
    if (this.paneWidth < MARKET_TOOLBAR_COMPACT_WIDTH) {
      return Math.max(1, Math.min(MARKET_SOURCE_TRIGGER_WIDTH, this.paneWidth - 40));
    }
    return MARKET_SOURCE_TRIGGER_WIDTH;
  }

  /**
   * R51-7 F05：WebUI `Pill.module.css:1-38`。
   * 未选 bg-layer-2（desktop_surface_layer2）；hover 叠 interactive-bg-hover（desktop_surface_hover）；
   * 选中 button-ghost-active-fill —— 与既有 desktop_settings_nav_selected 同值（亮 #EBEEF2 / 暗 #43454A）。
   */
  private marketCategoryFill(id: string): ResourceColor {
    if (this.marketQuery.category === id) { return $r('app.color.desktop_settings_nav_selected'); }
    if (!this.busy && this.marketCategoryHovered === id) { return $r('app.color.desktop_surface_hover'); }
    return $r('app.color.desktop_surface_layer2');
  }

  /**
   * R51-7 F05：选中 1px inset border（box-shadow inset 0 0 0 1px ghost-active-border）。
   * 本轮资源冻结、仓库没有与 ghost-active-border 完全同值的描边令牌；取最接近的
   * desktop_surface_label_caption（亮 #ADB2B8/暗 #81858C vs WebUI 亮 #979DA6/暗 #81858C，暗色精确）。
   */
  private marketCategoryStroke(id: string): ResourceColor {
    return this.marketQuery.category === id ? $r('app.color.desktop_surface_label_caption') : Color.Transparent;
  }

  @Builder
  private MarketSourceButton() {
    Row() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        // WebUI `Button.module.css:1-16,28-34` `.button`（gap 4）+ `.sm`（h28 / pad 0 10 / r8 / 12-18）+
        // `DiscoverSection.module.css:17-27` `.marketButton`（weight 500、`.marketName` 单行省略）。
        Row({ space: 4 }) {
          Text(this.marketSourceLabel()).key('desktopPluginDiscoverSourceLabel')
            .fontSize(MARKET_SOURCE_FONT_SIZE).lineHeight(18).fontWeight(FontWeight.Medium) // token-exempt: WebUI sm 12/18 weight 500
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
            // Keep padding(10×2), gap(4) and chevron(12) inside the sm width budget.
            .constraintSize({ maxWidth: Math.max(1, this.marketSourceButtonMaxWidth() - MARKET_SM_BUTTON_CHROME) })
            .onSizeChange((_previous: SizeOptions, current: SizeOptions): void => {
              this.resizeMarketSourceLabel(Number(current.width));
            })
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
            .accessibilityLevel('no').draggable(false)
        }
      }.key(MARKET_SOURCE_BUTTON_ID).id(MARKET_SOURCE_BUTTON_ID)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .nextFocus(this.marketToolbarFocus(MARKET_SOURCE_BUTTON_ID))
        .constraintSize({ maxWidth: this.marketSourceButtonMaxWidth() }).height(MARKET_SM_BUTTON_HEIGHT)
        .padding({ left: 10, right: 10 })
        .opacity(!this.busy && this.sources.length > 0 ? 1 : 0.4)
        .accessibilityText($r('app.string.desktop_plugin_discover_market_menu', this.selectedMarketSourceName() ?? ''))
        .accessibilityDescription(this.selectedMarketSourceName() ?? '')
        .enabled(!this.busy && this.sources.length > 0)
        .onFocus((): void => { this.marketSourceFocused = true; this.syncMarketSourceHint(); })
        .onBlur((): void => { this.marketSourceFocused = false; this.syncMarketSourceHint(); })
        .onClick((): void => { this.toggleMarketSourcePicker(false); })
        .onKeyPreIme((event: KeyEvent): boolean => this.marketSourceButtonKey(event))
        .backgroundColor(this.primaryHover === 'ghost:' + MARKET_SOURCE_BUTTON_ID && !this.busy && this.sources.length > 0 ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .onHover((hovered: boolean): void => {
          this.setPrimaryHover('ghost:' + MARKET_SOURCE_BUTTON_ID, hovered && !this.busy && this.sources.length > 0);
        })
        .bindPopup(this.marketSourcePickerOpen, this.marketSourcePickerOptions()).hoverEffect(HoverEffect.None).borderRadius(Radius.S)
    }.constraintSize({ maxWidth: this.marketSourceButtonMaxWidth() }).margin({ left: -8 })
      .onHover((hovered: boolean): void => { this.marketSourceHovered = hovered; this.syncMarketSourceHint(); })
      .onDisAppear((): void => { this.resetMarketSourceHint(); this.cancelMarketSourcePicker(); })
      .bindPopup(this.marketSourceHintVisible && !this.marketSourcePickerOpen, {
        builder: this.MarketSourceHint(), placement: Placement.TopLeft, targetSpace: 4, focusable: false, mask: false,
        enableArrow: false, autoCancel: false, systemMaterial: desktopMenuOptions(Placement.TopLeft).systemMaterial,
        onStateChange: (event: PopupStateChangeParam): void => {
          if (!event.isVisible) { this.marketSourceHintVisible = false; }
        }
      }).hoverEffect(HoverEffect.None)
  }

  private marketToolbarFocusOrder(): string[] {
    const order: string[] = [];
    if (!this.active || this.tab !== 'market' || this.detailName || this.marketDetail !== undefined ||
      this.showingMore() || (this.settingsDetail && this.canManageCatalog())) {
      return order;
    }
    if (!this.busy && this.sources.length > 0) { order.push(MARKET_SOURCE_BUTTON_ID); }
    if (this.source.length > 0) { order.push(MARKET_SEARCH_ID); }
    if (!this.busy && this.marketDeclarations.labels.length > 0) { order.push(MARKET_LABELS_ID); }
    if (!this.busy && this.source.length > 0) {
      order.push(MARKET_SORT_ID);
      if (!this.marketLoading) { order.push(MARKET_REFRESH_ID); }
    }
    return order;
  }

  private marketToolbarFocus(id: string): FocusMovement | undefined {
    const order = this.marketToolbarFocusOrder();
    const index = order.indexOf(id);
    if (index < 0) { return undefined; }
    // Unspecified edges leave the toolbar using native focus traversal.
    return {
      forward: index + 1 < order.length ? order[index + 1] : undefined,
      backward: index > 0 ? order[index - 1] : undefined
    };
  }

  private marketSearchTabKey(event: KeyEvent): boolean {
    if (event.keyCode !== KeyCode.KEYCODE_TAB || !this.marketSearchFocused || this.marketSearchComposing ||
      !this.plainMarketSourceKey(event, true)) {
      return false;
    }
    const backwards = event.getModifierKeyState?.(['Shift']) === true;
    const movement = this.marketToolbarFocus(MARKET_SEARCH_ID);
    const target = backwards ? movement?.backward : movement?.forward;
    if (!target) { return false; }
    const host = this.host;
    const source = this.source;
    const current = (): boolean => {
      if (!this.marketSearchFocused || this.marketSearchComposing || this.host !== host || this.source !== source) {
        return false;
      }
      const next = this.marketToolbarFocus(MARKET_SEARCH_ID);
      return (backwards ? next?.backward : next?.forward) === target;
    };
    // Transfer focus after pre-IME dispatch, which can otherwise keep the TextInput focused.
    setTimeout((): void => {
      if (!current()) { return; }
      if (!this.requestMarketSourceFocus(target)) {
        this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
          if (current()) { this.requestMarketSourceFocus(target); }
        }));
      }
    }, 0);
    event.stopPropagation();
    return true;
  }

  @Builder
  private MarketSearchFields() {
    this.MarketSourceButton()
    // R51-7 F06：WebUI `Input.module.css:1-38` `.wrap`：h32 / pad 0 8 / gap 6 / r12 / 0.5 border-l4 / bg-layer-1；
    // `.icon` 16 label-tertiary；`.input` 14/22 去底；`:focus-within` 描边换 state-business-primary。
    Row({ space: MARKET_SEARCH_GAP }) {
      Image($r('app.media.dsh_workspace_search_outline')).width(MARKET_SEARCH_ICON).height(MARKET_SEARCH_ICON)
        .colorFilter($r('sys.color.font_tertiary')).supportSvg2(true)
        .accessibilityLevel('no').draggable(false)
      TextInput({ text: this.marketQuery.text, placeholder: $r('app.string.desktop_plugin_discover_search') })
        .key(MARKET_SEARCH_ID).id(MARKET_SEARCH_ID).nextFocus(this.marketToolbarFocus(MARKET_SEARCH_ID))
        .accessibilityText($r('app.string.desktop_plugin_discover_search'))
        .fontSize(Fs.SECONDARY).lineHeight(MARKET_SEARCH_FONT_LINE) // token-exempt: WebUI Input.module.css 14/22
        .fontColor($r('sys.color.font_primary')).placeholderColor($r('sys.color.font_tertiary'))
        .padding(0).layoutWeight(1).height(MARKET_SEARCH_HEIGHT).backgroundColor(Color.Transparent)
        .enabled(this.source.length > 0)
        .onChange((value: string, preview?: PreviewText): void => {
          this.marketSearchComposing = (preview?.value.length ?? 0) > 0;
          if (value !== this.marketQuery.text) {
            this.changeMarketQuery(desktopMarketQueryWithText(this.marketQuery, value), true);
          }
        })
        .onFocus((): void => { this.marketSearchFocused = true; })
        .onBlur((): void => {
          this.marketSearchFocused = false;
          this.marketSearchComposing = false;
        })
        .onKeyPreIme((event: KeyEvent): boolean => this.marketSearchTabKey(event))
        .onSubmit((): void => { this.searchMarket(false); })
    }.height(MARKET_SEARCH_HEIGHT).padding({ left: MARKET_SEARCH_PAD, right: MARKET_SEARCH_PAD })
      .width(this.paneWidth < MARKET_SEARCH_STACK_WIDTH ? '100%' : MARKET_SEARCH_ROW_MIN_WIDTH)
      .flexGrow(1).flexShrink(0)
      .constraintSize({ minWidth: this.paneWidth < MARKET_SEARCH_STACK_WIDTH ? 0 : MARKET_SEARCH_ROW_MIN_WIDTH })
      .backgroundColor($r('app.color.desktop_surface_layer1')).borderRadius(Radius.M)
      .border({ width: 0.5, color: this.marketSearchFocused ?
        $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
  }

  @Builder
  private MarketControls() {
    if (this.marketDeclarations.labels.length > 0) {
      Stack({ alignContent: Alignment.Start }) {
        Button(this.marketQuery.labels.length > 0 ?
          $r('app.string.desktop_plugin_discover_label_count', String(this.marketQuery.labels.length)) :
          $r('app.string.desktop_plugin_discover_labels'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(MARKET_LABELS_ID).id(MARKET_LABELS_ID).nextFocus(this.marketToolbarFocus(MARKET_LABELS_ID))
          .focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)
          .constraintSize({ maxWidth: Math.max(1, this.paneWidth - 40) })
          // R51-7 F07：ghost sm（h28 / r8 / 12-18 / 500）；左侧留 10 + 图标 13 + gap 4 = 27，右侧 10。
          .height(MARKET_SM_BUTTON_HEIGHT)
          .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1, font: MARKET_LABELS_FONT })
          .opacity(!this.busy ? 1 : 0.4)
          .padding({ left: 27, right: 10 }).enabled(!this.busy)
          .backgroundColor(this.primaryHover === 'ghost:' + MARKET_LABELS_ID && !this.busy ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => {
            if (hovered) { this.releaseMarketMenuKeyboard(); }
            this.setPrimaryHover('ghost:' + MARKET_LABELS_ID, hovered && !this.busy);
          })
          .onTouch((event: TouchEvent): void => {
            if (event.type === TouchType.Down) { this.releaseMarketMenuKeyboard(); }
          })
          .onKeyPreIme((event: KeyEvent): boolean => this.marketMenuKey(event))
          .bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)
        Image($r('app.media.dsh_session_sliders_two_outline')).width(13).height(13)
          .margin({ left: 10 }).supportSvg2(true).focusable(false).hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no').draggable(false)
      }
    }
    if (this.source) {
      Stack({ alignContent: Alignment.End }) {
        Button($r('app.string.desktop_plugin_discover_sort', this.marketSortLabel()),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(MARKET_SORT_ID).id(MARKET_SORT_ID).nextFocus(this.marketToolbarFocus(MARKET_SORT_ID))
          .focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)
          .constraintSize({ maxWidth: Math.max(1, Math.min(220, this.paneWidth - 40)) })
          // 左侧 10；右侧留 10 + chevron 12 + gap 4 = 26。
          .height(MARKET_SM_BUTTON_HEIGHT)
          .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1, font: MARKET_SORT_FONT })
          .opacity(!this.busy ? 1 : 0.4)
          .padding({ left: 10, right: 26 }).enabled(!this.busy)
          .backgroundColor(this.primaryHover === 'ghost:' + MARKET_SORT_ID && !this.busy ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => {
            if (hovered) { this.releaseMarketMenuKeyboard(); }
            this.setPrimaryHover('ghost:' + MARKET_SORT_ID, hovered && !this.busy);
          })
          .onTouch((event: TouchEvent): void => {
            if (event.type === TouchType.Down) { this.releaseMarketMenuKeyboard(); }
          })
          .onKeyPreIme((event: KeyEvent): boolean => this.marketMenuKey(event))
          .bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None).borderRadius(Radius.S)
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
          .margin({ right: 10 }).supportSvg2(true).focusable(false).hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no').draggable(false)
      }
      Stack({ alignContent: Alignment.Center }) {
        Button($r('app.string.desktop_plugin_discover_refresh'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(MARKET_REFRESH_ID).id(MARKET_REFRESH_ID).nextFocus(this.marketToolbarFocus(MARKET_REFRESH_ID))
          .focusable(true).tabIndex(0).focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_plugin_discover_refresh')).fontColor(Color.Transparent)
          // WebUI 纯图标 sm 幽灵钮：28×28 / r8，图标 16（Button.module.css `.sm` + `.icon{16×16}`）。
          .width(MARKET_SM_BUTTON_HEIGHT).height(MARKET_SM_BUTTON_HEIGHT)
          .opacity(!this.busy && !this.marketLoading ? 1 : 0.4)
          .padding(0).enabled(!this.busy && !this.marketLoading)
          .backgroundColor(this.primaryHover === 'ghost:' + MARKET_REFRESH_ID && !this.busy && !this.marketLoading ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .onHover((hovered: boolean): void => {
            this.setPrimaryHover('ghost:' + MARKET_REFRESH_ID, hovered && !this.busy && !this.marketLoading);
          })
          .onClick((): void => { this.searchMarket(false, true); }).hoverEffect(HoverEffect.None).borderRadius(Radius.S)
        // WebUI `DiscoverSection.tsx`：`busy = listing.status === 'loading' && value !== null`：
        // 首次加载/无缓存保持静态 refresh 图标（按钮禁用），已有结果重载时才转进行中圆点。
        if (this.marketLoading && this.market.length > 0) {
          LoadingProgress().width(13).height(13)
            // WebUI `PluginManagerPage.tsx:1845` / `DiscoverSection.tsx:732` busy = StateDot ongoing → StateDot.module.css:53-57 label-tertiary。
            .color($r('sys.color.font_tertiary'))
            .focusable(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
        } else {
          Image($r('app.media.dsh_browser_refresh_outline')).width(16).height(16).supportSvg2(true)
            .colorFilter($r('sys.color.font_primary'))
            .focusable(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no').draggable(false)
        }
      }
    }
  }

  @Builder
  private MarketCategory(id: string, title: ResourceStr) {
    // R51-7 F05：WebUI `Pill.module.css:1-38` —— 所有项 h24 / pad 0 8 / r999 / 12-18 / label-secondary / bg-layer-2；
    // 选中 label-primary + ghost-active-fill + inset 1px border；非选中 hover 叠 interactive-bg-hover。
    // 注：`.border` 在 ArkUI 盒内绘制，不会把 24 高撑开。
    Button(title, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .key('desktopPluginDiscoverCategory-' + id)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilitySelected(this.marketQuery.category === id)
      .fontSize(Fs.CAPTION)
      .fontColor(this.marketQuery.category === id ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
      .height(24).padding({ left: 8, right: 8 }).borderRadius(Radius.PILL)
      .backgroundColor(this.marketCategoryFill(id))
      .border({ width: 1, color: this.marketCategoryStroke(id) })
      .enabled(!this.busy)
      .onClick((): void => { this.selectMarketCategory(id); })
      .onHover((hovered: boolean): void => {
        if (hovered) {
          if (!this.busy && this.marketQuery.category !== id && this.marketCategoryHovered !== id) {
            this.marketCategoryHovered = id;
          }
        } else if (this.marketCategoryHovered === id) {
          this.marketCategoryHovered = '';
        }
      })
      .hoverEffect(HoverEffect.None)
  }

  @Builder
  private MarketSourceEditor(version: number) {
    Column({ space: 8 }) {
      Text($r('app.string.desktop_plugin_discover_source_address')).fontSize(Fs.CAPTION)
      TextInput({ text: this.sourceInput, placeholder: isDesktopMarketGitSource(this.sourceInput) ?
        $r('app.string.desktop_plugin_discover_repository_placeholder') :
        $r('app.string.desktop_plugin_discover_source_placeholder') }).key('desktopPluginMarketSourceAddress').width('100%')
        .defaultFocus(true).enableAutoFill(false)
        .accessibilityText($r('app.string.desktop_plugin_discover_source_address')).enabled(!this.busy)
        .onChange((value: string, preview?: PreviewText): void => {
          this.marketSourceEditorComposing = (preview?.value.length ?? 0) > 0;
          this.sourceInput = value;
          this.sourceFailure = '';
        })
        .onBlur((): void => { this.marketSourceEditorComposing = false; })
        .onKeyPreIme((event: KeyEvent): boolean => this.marketSourcesDialogEscape(event, version))
        .onSubmit((): void => { if (!this.busy && this.sourceInput.trim()) { this.addSource(); } })
      if (isDesktopMarketGitSource(this.sourceInput)) {
        Row({ space: 8 }) {
          Column({ space: 4 }) {
            Text($r('app.string.desktop_plugin_discover_source_path')).fontSize(Fs.CAPTION)
            TextInput({ text: this.sourcePath, placeholder: $r('app.string.desktop_plugin_discover_source_path_default') })
              .key('desktopPluginMarketSourcePath').width('100%').enabled(!this.busy)
              .accessibilityText($r('app.string.desktop_plugin_discover_source_path'))
              .onChange((value: string, preview?: PreviewText): void => {
                this.marketSourceEditorComposing = (preview?.value.length ?? 0) > 0;
                this.sourcePath = value;
                this.sourceFailure = '';
              })
              .onBlur((): void => { this.marketSourceEditorComposing = false; })
              .onKeyPreIme((event: KeyEvent): boolean => this.marketSourcesDialogEscape(event, version))
              .onSubmit((): void => { if (!this.busy) { this.addSource(); } })
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Column({ space: 4 }) {
            Text($r('app.string.desktop_plugin_discover_source_ref')).fontSize(Fs.CAPTION)
            TextInput({ text: this.sourceRef, placeholder: $r('app.string.desktop_plugin_discover_source_ref_default') })
              .key('desktopPluginMarketSourceRef').width('100%').enabled(!this.busy)
              .accessibilityText($r('app.string.desktop_plugin_discover_source_ref'))
              .onChange((value: string, preview?: PreviewText): void => {
                this.marketSourceEditorComposing = (preview?.value.length ?? 0) > 0;
                this.sourceRef = value;
                this.sourceFailure = '';
              })
              .onBlur((): void => { this.marketSourceEditorComposing = false; })
              .onKeyPreIme((event: KeyEvent): boolean => this.marketSourcesDialogEscape(event, version))
              .onSubmit((): void => { if (!this.busy) { this.addSource(); } })
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%')
      }
      Row() {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Row({ space: 5 }) {
            Image($r('app.media.dsh_reference_menu_plus')).width(13).height(13).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))
              .draggable(false).accessibilityLevel('no')
            Text($r('app.string.desktop_plugin_discover_source_add')).fontSize(Fs.COMPACT)
              .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          }
        }.key('desktopPluginMarketSourceAdd').height(32).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .backgroundColor(this.primaryFill('sourceAdd', !this.busy && this.sourceInput.trim().length > 0))
          .accessibilityText($r('app.string.desktop_plugin_discover_source_add'))
          .enabled(!this.busy && this.sourceInput.trim().length > 0)
          .opacity(!this.busy && this.sourceInput.trim().length > 0 ? 1 : 0.4)
          .onHover((isHover: boolean): void => {
            this.setPrimaryHover('sourceAdd', isHover && !this.busy && this.sourceInput.trim().length > 0);
          })
          .onClick((): void => { this.addSource(); }).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End)
      if (!desktopPluginTextEmpty(this.sourceFailure)) {
        Text(this.sourceFailure).key('desktopPluginMarketSourceError').fontSize(Fs.COMPACT)
          .fontColor($r('app.color.desktop_state_error_primary')).width('100%').accessibilityLevel('yes')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private MarketSourceRow(row: DesktopMarketSource) {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        Column({ space: 3 }) {
          Text(row.title || row.url).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium).width('100%')
          Text(row.url).key('desktopPluginMarketSourceUrl-' + row.url).fontSize(Fs.CAPTION).width('100%')
            .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.LocalDevice)
          if (row.error) {
            Text(row.error).key('desktopPluginMarketSourceReadError-' + row.url).fontSize(Fs.CAPTION).width('100%')
              .fontColor($r('app.color.desktop_state_error_primary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_trash')).width(13).height(13).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopPluginMarketSourceRemove-' + row.url).width(32).height(30).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_plugin_discover_source_remove', row.url))
          .enabled(!this.busy && desktopPluginTextEmpty(this.marketError)).onClick((): void => { this.removeSource(row.url); }).hoverEffect(HoverEffect.Auto)
      }.width('100%')
      Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l3'))
    }.width('100%').padding({ bottom: 8 })
  }

  /** 索引源管理的信任提示：WebUI `DiscoverSection.module.css:84-101` `.notice` 同档卡片。 */
  @Builder
  private MarketSourceTrustNotice() {
    Row({ space: 8 }) {
      Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
        .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no').margin({ top: 2 })
      Text($r('app.string.desktop_plugin_discover_sources_trust')).fontSize(Fs.CAPTION).lineHeight(18)
        .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
    }.key('desktopPluginMarketSourceTrust').width('100%').padding({ left: 12, right: 12, top: 10, bottom: 10 })
      .borderRadius(Radius.M).alignItems(VerticalAlign.Top)
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  @Builder
  private MarketSourcesDialog(version: number) {
    // WebUI `SourcesDialog` 走标准 `Modal`（Modal.module.css:33-151：header 22/24/12、标题 16/24/500、
    // 关闭 28×28 radius-sm、description 14/22、正文 margin-top 8 + 左右 24）；
    // DiscoverSection.tsx:409-430 顺序为：已配置索引源列表 → 添加地址 → 信任提示。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_plugin_discover_sources_title')).key('desktopPluginMarketSourceTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1) // token-exempt: WebUI parity lineHeight
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopPluginMarketSourceClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.a11y_close_market_sources')).onClick((): void => { this.closeMarketSources(); }).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Text($r('app.string.desktop_plugin_discover_sources_description')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI parity lineHeight
        .fontColor($r('sys.color.font_primary')).width('100%').padding({ left: 24, right: 24 })
      Scroll() {
        Column({ space: 12 }) {
          if (this.sources.length > 0) {
            Column() {
              ForEach(this.sources, (row: DesktopMarketSource): void => { this.MarketSourceRow(row); },
                (row: DesktopMarketSource): string => JSON.stringify(row))
            }.key('desktopPluginMarketSourceList').width('100%')
              .accessibilityText($r('app.string.desktop_plugin_discover_sources_label'))
          }
          this.MarketSourceEditor(version)
          this.MarketSourceTrustNotice()
        }.width('100%').padding({ right: 14 })
      }.width('100%').constraintSize({ maxHeight: 460 }).scrollBar(BarState.Auto)
      .fadingEdge(true).padding({ left: 24, right: 24 }).margin({ top: 8 })
    }.key('desktopPluginMarketSourcesDialog').width('100%').padding({ bottom: 24 }).alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_plugin_discover_sources_title'))
      .focusable(true)
      .onKeyEvent((event: KeyEvent): boolean => this.marketSourcesDialogEscape(event, version))
  }

  /**
   * 市场页：原版 `plugins.tab` 的 `discover` 页签正文按精确页签面板挂进原生市场位置。
   * 页面给出的是 stock `DiscoverSection` 自己渲染的列表 / 搜索 / 安装控件；不可隔离
   * （管理器未启用、页签未注册、面板缺失）时退回下面的原生市场页（同一份数据口径）。
   */
  /** WebUI `ListSkeleton`（`DiscoverSection.tsx:425-441`）：4 张占位卡，48 图标 + 12 高标题/描述条。 */
  @Builder
  private DiscoverSkeleton(label: Resource, key: string) {
    Column({ space: 2 }) {
      ForEach([0, 1, 2, 3], (index: number): void => {
        Row({ space: 14 }) {
          Text('').width(48).height(48).borderRadius(Radius.L).accessibilityLevel('no')
            // 近似令牌见详情骨架注释（`--dsw-alias-bg-skeleton`）。
            .backgroundColor($r('app.color.desktop_skeleton_fill'))
          Column({ space: 4 }) {
            Text('').width('60%').constraintSize({ maxWidth: 144 }).height(12).borderRadius(Radius.XS)
              .backgroundColor($r('app.color.desktop_skeleton_fill'))
            Text('').width('85%').constraintSize({ maxWidth: 280 }).height(12).borderRadius(Radius.XS)
              .backgroundColor($r('app.color.desktop_skeleton_fill'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%').padding({ top: 8, bottom: 8, right: 8 })
      }, (index: number): string => key + '-' + index)
    }.key(key).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityLevel('yes').accessibilityText(label)
  }

  /** 真实第三贡献页签正文：原 id 逐字作为 plugins.tab target，沿用同一 manager 槽与失败卡语义。 */
  @Builder
  private ContributedManagerTab() {
    if (this.hasThirdPartyBundles() && this.canManageCatalog() && this.managerTabTarget.length > 0) {
      Column() {
        DesktopPluginManagerSlot({
          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,
          target: this.managerTabTarget,
          launchUrl: this.surfaceUrl,
          pluginEpoch: this.slotPluginEpoch,
          compact: this.paneWidth < 640,
          slotEnabled: this.hasThirdPartyBundles() && this.canManageCatalog(),
          slotVisible: this.active && this.tab === 'contributed' && this.pluginPageTabsVisible(),
          onManagerTabs: this.managerTabsSink()
        })
      }.width('100%')
    }
  }

  @Builder
  private StockDiscover() {
    Column() {
      // R25-6：零第三方贡献时直接用原生 Discover（不创建 manager-slot → 不拉起整页
      // WebView，切到市场页签即原生可用）；有第三方贡献时才挂原版 `plugins.tab` 面板，
      // 探测期仍先由原生 Discover 兜底，量到 stock 面板后原位替换。
      if (this.hasThirdPartyBundles()) {
        DesktopPluginManagerSlot({
          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,
          target: 'discover',
          launchUrl: this.surfaceUrl,
          pluginEpoch: this.slotPluginEpoch,
          compact: this.paneWidth < 640,
          fallbackProvided: true,
          fallbackOnEmpty: true,
          // 官方市场即时可用：探测期先显示原生 Discover，stock 面板量到后再原位替换。
          fallbackWhileProbing: true,
          // R41-2：仅当前真正显示市场主视图时为可见；隐藏保活期只停表 / 摘焦点读屏，不卸载。
          slotVisible: this.marketDiscoverActive(),
          onManagerTabs: this.managerTabsSink()
        }) {
          this.Discover()
        }
      } else {
        this.Discover()
      }
    }.width('100%')
  }

  /**
   * R41-2：市场 discover 槽保活宿主（仅第三方存在且进入过市场时挂载）。
   * 切到列表 / 设置 / 运行 / 详情子页时仅切 Visibility 与停表（Slot → Surface 既有隐藏探针 + 停放闸），
   * 不销毁 WebView / 不重建滚动 / 不恢复占位替换；离开 Pane 随组件树一起释放。
   * 不写 `.enabled(false)`：会连带冻结 ArkWeb 文档加载 / 脚本。
   */
  @Builder
  private MarketSlotHost() {
    Column() {
      this.StockDiscover()
    }
    .width('100%')
    .visibility(this.marketDiscoverActive() ? Visibility.Visible : Visibility.None)
    .hitTestBehavior(this.marketDiscoverActive() ? HitTestMode.Default : HitTestMode.None)
    .accessibilityLevel(this.marketDiscoverActive() ? 'auto' : 'no-hide-descendants')
  }

  @Builder
  private Discover() {
    // WebUI dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:4-8 `.section{gap:16}`：
    // 工具栏、分类、状态条、条目列表、更多按钮之间统一 16；条目之间由 :103-110 `.cards{gap:2}` 负责。
    // 原先整套是滚动列的直接子项（space 8），工具栏到列表、列表到“更多”都只有 8。
    Column({ space: 16 }) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
        space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
        this.MarketSearchFields()
        this.MarketControls()
      }.width('100%')
      if (this.marketDeclarations.categories.length > 0) {
        Scroll() {
          Row({ space: 6 }) {
            this.MarketCategory('', $r('app.string.desktop_plugin_discover_all'))
            ForEach(this.marketDeclarations.categories, (row: DesktopMarketDeclaration): void => {
              this.MarketCategory(row.id, row.title)
            }, (row: DesktopMarketDeclaration): string => row.id)
          }.accessibilityGroup(true).accessibilityText($r('app.string.desktop_plugin_discover_categories_label'))
        }.key('desktopPluginDiscoverCategories').width('100%').scrollable(ScrollDirection.Horizontal)
        .fadingEdge(true)
          .scrollBar(BarState.Off).align(Alignment.Start)
      }
      if (!desktopPluginTextEmpty(this.marketError)) {
        if (this.canEnableMarket()) {
          Row({ space: 8 }) {
            Text($r('app.string.desktop_plugin_discover_market_disabled')).fontColor($r('sys.color.font_secondary')).layoutWeight(1)
            Button($r('app.string.desktop_plugin_discover_enable_market'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).enabled(!this.busy)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => {
                this.toggleBundle(MARKET_BUNDLE, true);
              }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
          }
          .width('100%')
        } else {
          // WebUI `DiscoverSection.tsx:765-771`：索引源读取失败与市场禁用是两种状态，失败给 error 圆点 + outline 重试。
          Row({ space: 8 }) {
            Row({ space: 6 }) {
              Text('').width(6).height(6).borderRadius(3).accessibilityLevel('no')
                .backgroundColor($r('app.color.desktop_state_error_primary'))
              Text($r('app.string.desktop_plugin_discover_sources_failed')).key('desktopPluginDiscoverSourcesFailed')
                .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .error 13/20
                .fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)
            }.layoutWeight(1).alignItems(VerticalAlign.Center)
            Button($r('app.string.desktop_plugin_discover_retry'),
              { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopPluginDiscoverSourcesRetry').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
              .fontSize(Fs.CAPTION).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
              .enabled(!this.busy)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { if (this.host !== undefined) { this.loadMarketSources(this.host); } })
              .hoverEffect(HoverEffect.Auto)
          }.width('100%').alignItems(VerticalAlign.Center)
        }
      } else if (!this.marketSourcesLoaded) {
        this.DiscoverSkeleton($r('app.string.desktop_plugin_discover_loading'), 'desktopPluginDiscoverSourcesSkeleton')
      } else if (this.sources.length === 0) {
        // WebUI `DiscoverSection.tsx:786-794`：还没有索引源时的空态（图标 + 标题 + 说明 + 主按钮添加）。
        Column({ space: 8 }) {
          Column() {
            DesktopPluginArtwork({ icon: '', packageName: '' })
          }.width(48).height(48).accessibilityLevel('no')
          Text($r('app.string.desktop_plugin_discover_empty_title')).key('desktopPluginDiscoverEmptyTitle')
            .fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: WebUI .emptyTitle 14/20
            .fontWeight(FontWeight.Medium).margin({ top: 8 })
          Text($r('app.string.desktop_plugin_discover_empty_description')).key('desktopPluginDiscoverEmptyDescription')
            .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .muted 13/20
            .fontColor($r('sys.color.font_tertiary')).textAlign(TextAlign.Center)
          Button($r('app.string.desktop_plugin_discover_add_source'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginDiscoverAddSource').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .fontSize(Fs.CAPTION).margin({ top: 8 }).enabled(!this.busy)
            .backgroundColor(this.primaryFill('emptyAddSource', !this.busy))
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            .opacity(this.busy ? 0.4 : 1)
            .onHover((isHover: boolean): void => { this.setPrimaryHover('emptyAddSource', isHover && !this.busy); })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.openMarketSources(); }).hoverEffect(HoverEffect.None)
        }.key('desktopPluginDiscoverEmptyState').width('100%').alignItems(HorizontalAlign.Center)
          .padding({ top: 64, bottom: 64 })
      }
      if (!desktopPluginTextEmpty(this.marketListError)) {
        // WebUI `DiscoverSection.module.css:220-240` `.error`：error 色正文 + outline sm 重试。
        Row({ space: 8 }) {
          Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('app.color.desktop_state_error_primary')).draggable(false).accessibilityLevel('no')
          Text(this.marketListError).key('desktopPluginDiscoverError').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI parity lineHeight
            .fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1).accessibilityLevel('yes')
          Button($r('app.string.desktop_plugin_discover_retry'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginDiscoverRetry').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .fontSize(Fs.CAPTION).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            .enabled(!this.marketLoading)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.searchMarket(this.marketRetryAppend, this.marketRetryRefresh, this.marketRetryCount); }).hoverEffect(HoverEffect.Auto)
        }.width('100%').alignItems(VerticalAlign.Center)
      } else if (this.marketMatched && !this.marketLoading && this.market.length === 0) {
        Text(desktopMarketUnfiltered(this.marketQuery) ? $r('app.string.desktop_plugin_discover_empty') :
          $r('app.string.desktop_plugin_discover_no_matches')).key('desktopPluginDiscoverEmpty')
          .fontColor($r('sys.color.font_secondary'))
      } else if (this.marketSourcesLoaded && this.sources.length > 0 && desktopPluginTextEmpty(this.marketListError) &&
        this.marketLoading && this.market.length === 0) {
        // WebUI `NoResults`（`DiscoverSection.tsx:485-500`）：首次读取尚未返回时显示索引骨架。
        this.DiscoverSkeleton($r('app.string.desktop_plugin_discover_loading'), 'desktopPluginDiscoverSkeleton')
      }
      // 同 DiscoverSection.module.css:103-110 `.cards{gap:2}`：条目是 2 间距的列表，不是区段。
      Column({ space: 2 }) {
        ForEach(this.market, (entry: Object) => {
          // WebUI DiscoverSection.module.css:112-126 `.card{gap:14px;margin:0 -8px;padding:8px;
          // border-radius:xl(20)}`（底色只在 :122-126 `:hover` 给）；:128-138 `.icon{48×48;
          // border:0.5px border-l3;border-radius:lg(16)}`。
          // 行悬停自本轮起有基建（`rowHover` / `rowHoverFill`，与列表行同一套），常驻底色已去掉。
          Row({ space: 14 }) {
            Column() {
              DesktopPluginArtwork({ icon: desktopPluginIcon(getString(entry, 'icon') ?? ''),
                packageName: getString(entry, 'name') ?? '' })
            }.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)
              .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            // WebUI DiscoverSection.module.css:144-150 `.main{gap:2}`；原 4 → 2。
            Column({ space: 2 }) {
              // WebUI DiscoverSection.module.css:152-158 `.titleRow{gap:8px;flex-wrap:wrap;align-items:center}`。
              Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
                space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
                // `.cardOpen`：14/20 500 label-primary、单行省略、max-width 100%；保留原 Button 标签构造形态与无障碍名。
                Button(desktopLocalizedText(entry, 'title', this.marketLocale()) || getString(entry, 'name') || '',
                  { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                  .key(this.marketEntryId(getString(entry, 'name') ?? ''))
                  .id(this.marketEntryId(getString(entry, 'name') ?? ''))
                  .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.desktop_surface_label_primary'))
                  .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })
                  .height(DESKTOP_TYPE_SMALL_LINE).padding(0)
                  .constraintSize({ maxWidth: '100%' })
                  .accessibilityText($r('app.string.desktop_plugin_discover_open_entry',
                    desktopLocalizedText(entry, 'title', this.marketLocale()) || getString(entry, 'name') || ''))
                  .focusBox(desktopFocusBox()).focusOnTouch(false)
                  .onClick((): void => { this.openMarketDetail(entry); })
                  .onKeyEvent((event: KeyEvent): boolean =>
                    this.activateOnEnter(event, (): void => { this.openMarketDetail(entry); })).hoverEffect(HoverEffect.None).borderRadius(Radius.M)
                ForEach(this.marketEntryLabels(entry), (row: DesktopMarketDeclaration): void => {
                  // 声明标签与插件状态标签同一套形状（.statusTag：18 高 / 左右 7 / 10 号）
                  // + 通用 Tag 的药丸圆角 999；此前 11 号 + 上下 3 + 圆角 6。
                  Text(row.title).fontSize(Fs.CAPTION_XS).lineHeight(DESKTOP_TYPE_BADGE_LINE).height(18)
                    .padding({ left: 7, right: 7 }).borderRadius(Radius.PILL)
                    .fontColor($r('sys.color.font_tertiary')).backgroundColor(Color.Transparent)
                    .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
                }, (row: DesktopMarketDeclaration): string => row.id)
              }
              // WebUI DiscoverSection.module.css:194-202 `.description{13/18;label-tertiary;
              // -webkit-line-clamp:1}`；原版无描述时整行不渲染。
              if (desktopLocalizedText(entry, 'description', this.marketLocale()) !== '') {
                Text(desktopLocalizedText(entry, 'description', this.marketLocale())).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE)
                  .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              // WebUI DiscoverSection.tsx:170-177 `.meta`（12/18 label-tertiary，overflow-wrap:anywhere）：
              // `{version} · {date}`，有作者时 `{version} · {author} · {date}`；长作者名正常换行不省略。
              Text(this.marketEntryMeta(entry)).key('desktopPluginMarketEntryMeta-' + (getString(entry, 'name') ?? ''))
                .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)
                .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
                .wordBreak(WordBreak.BREAK_WORD)
            }
            .layoutWeight(1).alignItems(HorizontalAlign.Start)
            if (desktopMarketPresentedVersion(entry) !== '' || desktopMarketInstalled(entry) ||
              desktopMarketPrimaryUpdate(entry) !== undefined) {
              this.MarketInstalledCardAction(entry, getString(entry, 'name') ?? '', this.source)
            } else if (this.marketEntryOffersInstall(entry)) {
              this.MarketVersionButton(getString(entry, 'name') ?? '', this.source, this.host)
            }
          }
          .width('100%').padding({ top: 8, bottom: 8, right: 8 }).borderRadius(Radius.XL)
            // 同上面插件卡片：外层是 Scroll，负外边距会被裁掉一条左缘，改为贴齐内容区、
            // 用零左内边距保持图标左缘仍在页头 x=48 上。
            // 底色按 `DiscoverSection.module.css:112-126` 的 `.card`：无 background，只有
            // `:hover{background:var(--dsw-alias-interactive-bg-hover)}` ⇒ 透明行 + hover 薄纱。
            .backgroundColor(this.rowHoverFill(this.hoveredMarketCard, this.marketCardKey(entry)))
            .onHover((hovered: boolean): void => { this.marketCardHover(this.marketCardKey(entry), hovered); })
        }, (entry: Object): string => this.marketCardKey(entry))
      }.width('100%').alignItems(HorizontalAlign.Start)
      if (this.nextOffset >= 0 && this.marketMatched) {
        // WebUI `DiscoverSection.module.css` `.more`：outline sm、min-width 120、在区段内居中。
        Row() {
          Button($r('app.string.desktop_plugin_discover_more'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginDiscoverMore').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .fontSize(Fs.CAPTION).constraintSize({ minWidth: 120 })
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            .enabled(!this.busy && !this.marketLoading)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.searchMarket(true); }).hoverEffect(HoverEffect.Auto)
        }.width('100%').justifyContent(FlexAlign.Center)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private CatalogState() {
    if (this.catalogBusy && !this.catalogLoaded) {
      // WebUI `PluginManagerPage.tsx:501-527,1907` ListSkeleton：分组标题条 + 4 张占位卡。
      Column({ space: 8 }) {
        Text('').width(144).height(12).borderRadius(Radius.XS).backgroundColor($r('app.color.desktop_skeleton_fill'))
          .margin({ top: 4, bottom: 4 }).accessibilityLevel('no')
        ForEach([0, 1, 2, 3], (index: number): void => {
          Row({ space: 12 }) {
            Text('').width(32).height(32).borderRadius(Radius.M).accessibilityLevel('no')
              .backgroundColor($r('app.color.desktop_skeleton_fill'))
            Column({ space: 4 }) {
              Text('').width('40%').constraintSize({ maxWidth: 144 }).height(12).borderRadius(Radius.XS)
                .backgroundColor($r('app.color.desktop_skeleton_fill'))
              Text('').width('80%').constraintSize({ maxWidth: 280 }).height(12).borderRadius(Radius.XS)
                .backgroundColor($r('app.color.desktop_skeleton_fill'))
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }.width('100%').padding({ top: 10, bottom: 10, left: 10, right: 10 }).borderRadius(Radius.M)
        }, (index: number): string => 'installedSkeleton-' + index)
      }.key('desktopPluginCatalogLoading').width('100%').alignItems(HorizontalAlign.Start)
        .accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_authority_loading'))
    } else if (this.catalogUnavailable) {
      Row({ space: 6 }) {
        Text('').width(6).height(6).borderRadius(3).accessibilityLevel('no')
          .backgroundColor($r('app.color.desktop_surface_label_tertiary'))
        Text($r('app.string.desktop_plugin_authority_unavailable')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .status 13/20
          .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
      }.width('100%').padding(8).alignItems(VerticalAlign.Center).key('desktopPluginCatalogUnavailable')
        .accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_authority_unavailable'))
    } else if (!desktopPluginTextEmpty(this.catalogError) && !this.catalogBusy) {
      // WebUI `PluginManagerPage.tsx:1926-1930,1997-2003` + `FailureNotice.tsx:24`：错误行 error 圆点 + role="alert"，
      // 已有缓存列表时刷新失败改用 `refreshError`。
      Row({ space: 8 }) {
        Row({ space: 6 }) {
          Text('').width(6).height(6).borderRadius(Radius.PILL).accessibilityLevel('no')
            .backgroundColor($r('app.color.desktop_state_error_primary'))
          Text(this.catalogRefreshFailed ? $r('app.string.desktop_plugin_refresh_error') :
            $r('app.string.desktop_plugin_authority_error')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI parity lineHeight
            .fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1).accessibilityLevel('yes')
        }.layoutWeight(1).alignItems(VerticalAlign.Center)
        Button($r('app.string.desktop_plugin_authority_retry'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopPluginCatalogRetry').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .fontSize(Fs.CAPTION).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .enabled(!this.busy)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.refreshInstalledPlugins(); }).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding(8).key('desktopPluginCatalogError').alignItems(VerticalAlign.Center)
    }
  }

  // WebUI 的 `.page` 左右内边距是 clamp(24px, 4vw, 48px)，<768 断点为 20；原生按面板宽度换算同一档。
  private pageInset(): number {
    // WebUI `PluginManagerPage.module.css:11-35`：`--plugin-page-inset: clamp(24px, 4vw, 48px)`，
    // `@media (max-width:767px)` 时 20px。此前原生 ≥640 就固定 48，768–1199 区间比 WebUI 宽。
    if (this.paneWidth < 768) { return 20; }
    return Math.round(Math.min(48, Math.max(24, this.paneWidth * 0.04)));
  }

  /** WebUI `PluginManagerPage.tsx:571-584`：只有存在 `update === 'registry'` 的已安装包才显示更新提示。 */
  private hasRegistryUpdateTargets(): boolean {
    return this.bundles.some((row: DesktopPluginRow): boolean => row.installed && row.update === 'registry');
  }

  /** WebUI PluginManagerPage.tsx:1842-1849 outline sm 刷新钮可用条件（Button.module.css:18-21 禁用 opacity 0.4）。 */
  private refreshEnabled(): boolean {
    return !this.busy && !this.catalogBusy && !this.catalogUnavailable && !this.versionScanState.scanning;
  }

  /** WebUI `@container plugin-page-bar (width < 600px)`：页头进入紧凑模式（两枚主钮 32×32 纯图标）。 */
  private headerCompact(): boolean {
    // 原版 .pageBar 容器断点按内容列宽（plugin-page-bar inline-size）计，不是整块面板宽。
    return this.pluginPageContentWidth() < PLUGIN_HEADER_COMPACT_WIDTH;
  }

  /**
   * WebUI `PluginManagerPage.tsx:1705,1840` + `PluginManagerPage.module.css:1803`：`.toolbar` 只在「已安装」
   * 上下文显示（hidden={!onInstalled} 为 display:none）；市场 / 贡献页签整组不渲染，不占位、不留焦点与读屏。
   * 原生「运行中 / 插件配置」是已安装下的二级入口，仍归已安装上下文。
   */
  private installedToolbarShown(): boolean {
    return this.tab !== 'market' && this.tab !== 'contributed';
  }

  /** WebUI `.updatesNote`：版本检查提示；宽版在工具栏内，窄版独占说明下方一行，不挤占主控。 */
  @Builder
  private VersionScanNote() {
    if (this.installedToolbarShown() && this.onBundleList() && this.versionScanState.finished &&
      !this.versionScanState.scanning && !this.catalogBusy && this.hasRegistryUpdateTargets()) {
      // WebUI `PluginManagerPage.tsx:571-584` + `.updatesNote[data-tone]`：没有任何 registry 来源插件时不显示；
      // 有更新为 info（business-primary），有被拒检查为 error，全部最新为无 tone 的次要文字色。
      Text(this.versionScanState.available > 0 ?
        $r('app.string.desktop_plugin_updates_available', String(this.versionScanState.available)) :
        (this.versionScanState.refused > 0 ? $r('app.string.desktop_plugin_updates_failed') :
          $r('app.string.desktop_plugin_updates_current')))
        .key('desktopPluginVersionScanStatus').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI .updatesNote 12/18
        .fontColor(this.versionScanState.available > 0 ? $r('app.color.desktop_state_business_primary') :
          (this.versionScanState.refused > 0 ? $r('app.color.desktop_state_error_primary') :
            $r('app.color.desktop_surface_label_secondary')))
        .maxLines(this.headerCompact() ? 2 : 1).textOverflow({ overflow: TextOverflow.Ellipsis })
    }
  }

  @Builder
  private PageHeader() {
    // WebUI `.pageHead` + `@container (width < 600px)`：44vp 标题栏只放单行内容（标题 + 工具栏），
    // 不再 Flex 换行导致溢出裁切；说明行在标题栏外紧贴，视觉间距 4vp。
    Row({ space: 8 }) {
      // WebUI 的 PluginManagerPage.module.css：.pageTitle 为 20/28、字重 500。
      Text($r('app.string.desktop_plugin_detail_crumb')).key('desktopPluginPageTitle')
        .fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
      Row({ space: 16 }) {
        if (!this.headerCompact()) {
          this.VersionScanNote()
        }
        // WebUI `PluginManagerPage.tsx:1705,1840` + CSS:1803：工具栏（版本提示 / 刷新 / 进度 / 安装任务）只在已安装上下文渲染；
        // 市场 / 贡献页签整组不渲染（非 1vp 隐藏），不占位、不留焦点与读屏。
        if (this.installedToolbarShown()) {
          // WebUI `PluginManagerPage.tsx:1842-1849` + `PluginManagerPage.module.css:674-683,1894-1899`：
          // 宽版 outline 32 高 / padding 0 12 / 13 字 20 行高 / radius-md(12)；<600 收成 32×32 纯图标。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              // WebUI `PluginManagerPage.tsx:1842-1849`：目录读取/版本检查期间（refreshing）切 13px 进行中圆点；
              // 空闲时为 13px refresh 图标（13 居中于 16 槽）。文字只在宽版 registry 检查阶段显示 `{current}/{total}`。
              Stack() {
                if (this.catalogBusy || this.versionScanState.scanning) {
                  LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))
                    .draggable(false).accessibilityLevel('no')
                } else {
                  Image($r('app.media.dsh_browser_refresh_outline')).width(13).height(13).supportSvg2(true)
                    .colorFilter($r('app.color.desktop_surface_label_primary')).draggable(false).accessibilityLevel('no')
                }
              }.width(16).height(16).alignContent(Alignment.Center)
              if (!this.headerCompact()) {
                Text(this.versionScanState.scanning && this.versionScanState.total > 0 ?
                  $r('app.string.desktop_plugin_refresh_count', String(this.versionScanState.completed),
                    String(this.versionScanState.total)) : $r('app.string.desktop_plugin_updates_refresh'))
                  .fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .addButton 13/20
                  .fontColor($r('app.color.desktop_surface_label_primary'))
              }
            }.alignItems(VerticalAlign.Center).justifyContent(FlexAlign.Center)
          }.key('desktopPluginRefresh').height(32).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).borderRadius(Radius.M)
            .constraintSize(this.headerCompact() ? { minWidth: PLUGIN_HEADER_ICON_BUTTON, maxWidth: PLUGIN_HEADER_ICON_BUTTON } :
              { minWidth: 0, maxWidth: PLUGIN_CONTENT_MAX_WIDTH })
            .backgroundColor(this.refreshHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontColor($r('app.color.desktop_surface_label_primary'))
            .accessibilityText(this.versionScanState.scanning ?
              this.refreshDescription() : $r('app.string.desktop_plugin_updates_refresh'))
            // R20-A：空闲时不设描述（旧实现文本与描述都是“刷新”，读屏重复）；仅读取插件阶段补进度描述。
            .accessibilityDescription(this.catalogBusy && !this.versionScanState.scanning ?
              this.resourceText(this.refreshDescription()) : '')
            .enabled(this.refreshEnabled())
          .opacity(this.refreshEnabled() ? 1 : 0.4)
            .onHover((isHover: boolean): void => { this.refreshHovered = isHover && this.refreshEnabled(); })
            .onClick((): void => { this.refreshInstalledPlugins(); }).hoverEffect(HoverEffect.None)
          if (this.catalogBusy || this.versionScanState.scanning) {
            // WebUI `PluginManagerPage.tsx:571-584,1841` role=status 进度播报：刷新期间可被读屏实时读到。
            Text(this.versionScanState.scanning ?
              $r('app.string.desktop_plugin_updates_progress', String(this.versionScanState.completed),
                String(this.versionScanState.total)) : $r('app.string.desktop_plugin_loading_plugins'))
              .key('desktopPluginRefreshProgress').fontSize(1).width(1).height(1).opacity(0.01)
              .accessibilityLevel('yes')
          }
          // WebUI 的 PluginManagerPage.module.css：添加插件属于页头 .headerActions，与标题同一行。
          if (this.canManageCatalog() && this.installer.phase !== 'idle') {
            // WebUI `:1857-1862` primary sm + plus 图标；显式 label-primary / _foreground + hover + 禁用 0.4。
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
              Row({ space: 4 }) {
                Stack() {
                  Image($r('app.media.dsh_reference_menu_plus')).width(13).height(13).supportSvg2(true)
                    .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))
                    .draggable(false).accessibilityLevel('no')
                }.width(16).height(16).alignContent(Alignment.Center)
                if (!this.headerCompact()) {
                  Text($r('app.string.desktop_plugin_install_task')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .addButton 13/20
                    .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
                }
              }.alignItems(VerticalAlign.Center).justifyContent(FlexAlign.Center)
            }.height(32).borderRadius(Radius.M).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).key(INSTALL_TRIGGER_ID).id(INSTALL_TRIGGER_ID)
              .constraintSize(this.headerCompact() ? { minWidth: PLUGIN_HEADER_ICON_BUTTON, maxWidth: PLUGIN_HEADER_ICON_BUTTON } :
                { minWidth: 0, maxWidth: PLUGIN_CONTENT_MAX_WIDTH })
              .backgroundColor(this.primaryFill('installTask', !this.catalogBusy || this.catalogLoaded))
              .accessibilityText($r('app.string.desktop_plugin_install_task'))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .enabled(!this.catalogBusy || this.catalogLoaded)
              .opacity(!this.catalogBusy || this.catalogLoaded ? 1 : 0.4)
              .onHover((isHover: boolean): void => {
                this.setPrimaryHover('installTask', isHover && (!this.catalogBusy || this.catalogLoaded));
              })
              .onClick((): void => { this.openInstall(); }).hoverEffect(HoverEffect.None)
          } else if (this.canManageCatalog() && this.tab === 'bundles') {
            DesktopPluginAddMenu({ host: this.host, surfaceUrl: this.surfaceUrl,
              viewportWidth: this.viewportWidth,
              viewportHeight: this.viewportHeight,
              catalogEpoch: this.slotPluginEpoch,
              contributionsEnabled: this.hasThirdPartyBundles(),
              compact: this.headerCompact(),
              canAdd: !this.catalogBusy || this.catalogLoaded,
              onInstall: (): void => { this.openInstall(); }, onCreate: (): void => { this.onCreatePlugin(); } })
          }
        }
        this.WebCompatibilityAction()
        // 无贡献页签（含 entries/settings 仅保留「已安装」返回时）二级「…」菜单只在页头工具栏显示，页签行不再重复渲染。
        if (!this.hasContributedPageTabs()) {
          this.PluginSecondaryMenu()
          if (this.busy) {
            // WebUI 插件页忙态 ongoing spinner = label-tertiary（StateDot.module.css:53-57；design-platform.css:265,420）。
            LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))
          }
        }
      }.alignItems(VerticalAlign.Center).flexShrink(0)
    }
    .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH })
    .height(44).alignItems(VerticalAlign.Center)
    .padding({ left: 0, right: this.pageInset() })
  }

  /** 二级详情页导航栏的标题：Host 指定名优先，其次插件列表里的标题，最后退回 id。 */
  private detailBarTitle(): string {
    if (this.detailName === this.requestedBundle && this.requestedTitle.length > 0) { return this.requestedTitle; }
    const row: DesktopPluginRow | undefined =
      this.bundles.find((item: DesktopPluginRow): boolean => item.id === this.detailName);
    return row === undefined || row.title.length === 0 ? this.detailName : row.title;
  }

  /**
   * 二级详情页的导航栏：返回（‹ 插件）+ 插件名。
   * 整条挂在 Navigation 的标题栏里并带沉浸材质 —— 材质只在系统表面出层（真机实测），
   * 内容区自己画一条是出不了光感的。
   */
  @Builder
  private DetailPageHeader() {
    Row({ space: 10 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          // WebUI `.crumb`：width gap 6、字号 12.5，常态 label-tertiary，hover 切 label-primary（图标与文字同色）。
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(13).height(13).rotate({ angle: 90 })
            .colorFilter(this.primaryHover === 'detailBack' ?
              $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
          Text(this.moreOpen ? $r('app.string.desktop_plugin_list_experimental') : $r('app.string.desktop_plugin_detail_crumb'))
            .fontSize(12.5)
            // token-exempt: WebUI .crumb 12.5
            .fontColor(this.primaryHover === 'detailBack' ?
              $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
        }
      }.key(BUNDLE_DETAIL_BACK_ID).id(BUNDLE_DETAIL_BACK_ID)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .height(32).padding({ left: 10, right: 12 }).borderRadius(Radius.L)
        // 沉浸光感只给返回按钮：材质不能与 backgroundColor 同点设置，取到材质时底色让位。
        .backgroundColor(Color.Transparent)
        .systemMaterial(this.navMaterial)
        .hoverEffect(HoverEffect.None)
        .onHover((isHover: boolean): void => { this.setPrimaryHover('detailBack', isHover); })
        .accessibilityText(this.moreOpen ? $r('app.string.desktop_plugin_list_back_more') : $r('app.string.desktop_plugin_detail_back'))
        .onClick((): void => { this.backFromBundleDetail(); })
        .onKeyEvent((event: KeyEvent): boolean =>
          this.activateOnEnter(event, (): void => { this.backFromBundleDetail(); }))
      Text(this.detailBarTitle()).fontSize(Fs.TITLE_S).lineHeight(22).fontWeight(FontWeight.Medium)
        .fontColor($r('sys.color.font_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      this.WebCompatibilityAction()
    }
    .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH })
    // 条带本身不挂材质（用户要求只让返回按钮有光感），保持页面底色。
    .padding({ left: 0, right: this.pageInset(), top: 4, bottom: 4 })
  }

  private pluginSecondaryMenuItems(): DesktopSettingsChoiceItem[] {
    // DSHM 扩展二级入口：保留两个稳定 key/选择回调，不计入页签，也不改添加方式。
    return [
      { key: 'desktopPluginSecondaryEntries', label: $r('app.string.desktop_plugin_list_running'),
        selected: this.tab === 'entries',
        action: (): void => { this.selectSecondaryPage('entries'); } },
      { key: 'desktopPluginSecondarySettings', label: $r('app.string.desktop_plugin_settings_plugin_configuration'),
        selected: this.tab === 'settings',
        action: (): void => { this.selectSecondaryPage('settings'); } }
    ];
  }

  private pluginMenuInk(): ResourceColor {
    const active = this.tab === 'entries' || this.tab === 'settings';
    const hovered = this.hoverPointer && !this.busy && this.primaryHover === 'pluginPageMenu';
    return active || hovered ? $r('app.color.desktop_surface_label_primary') :
      $r('app.color.desktop_surface_label_secondary');
  }

  /** 原版之外的运行中 / 插件配置二级入口：收拢为页签行尾幽灵菜单按钮，避免显眼文字钮混进原版分段条。 */
  @Builder
  private PluginSecondaryMenu() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Stack() {
        Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).draggable(false)
          .colorFilter(this.pluginMenuInk()).accessibilityLevel('no')
      }.width(PLUGIN_PAGE_MENU_WIDTH).height(30).alignContent(Alignment.Center)
    }
    .key(PLUGIN_PAGE_MENU_ID).id(PLUGIN_PAGE_MENU_ID)
    .width(PLUGIN_PAGE_MENU_WIDTH).height(30).padding(0).borderRadius(Radius.M)
    // token-exempt: 页签同行幽灵图标钮高 30（对齐 sm 分段条内钮）、宽 32；圆角 12 对齐原版控件。
    .backgroundColor(this.hoverPointer && !this.busy && this.primaryHover === 'pluginPageMenu' ?
      $r('app.color.desktop_surface_hover') : Color.Transparent)
    .enabled(!this.busy)
    // WebUI `PluginManagerPage.module.css:669-672` `.iconButton:disabled{opacity:.5}`。
    .opacity(this.busy ? 0.5 : 1)
    .focusBox(desktopFocusBox()).focusOnTouch(false)
    .hoverEffect(HoverEffect.None)
    .accessibilityText($r('app.string.desktop_plugin_page_more_menu'))
    // 原版 Menu 触发器键盘激活：无修饰 Enter/小键盘 Enter/Space 打开，↑/↓ 打开并聚焦末/首项；
    // 键盘合成的 onClick（source KEY）忽略，避免与显式键处理重复切换；指针/触摸与无障碍点击照常走 onClick。
    .onClick((event: ClickEvent): void => {
      if (event.source !== SourceType.KEY) { this.togglePluginSecondaryMenu(); }
    })
    // bindPopup：打开前先 requestFocus 触发钮，关闭时官方默认回焦才有确定目标（不落回 ContainerModalStack）；
    // Esc/PRESS_BACK 由弹层 onKeyPreIme + onWillDismiss 收口，隐藏回调下一帧回焦触发钮；
    // 外点/选择只关不抢焦；保留原生沉浸材质与 r16。
    .bindPopup(this.pluginMenuOpen, { builder: this.PluginSecondaryMenuPopup(), placement: Placement.BottomRight,
      targetSpace: 4, focusable: true, mask: false, enableArrow: false, radius: DESKTOP_RADIUS_LG,
      systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,
      onWillDismiss: this.pluginSecondaryMenuWillDismiss(this.pluginMenuRevision),
      onStateChange: (event: PopupStateChangeParam): void => {
        if (!event.isVisible) { this.pluginSecondaryMenuDisappeared(); }
      } })
    .onHover((isHover: boolean): void => {
      if (isHover && !this.busy) {
        this.releasePluginMenuKeyboard();
        this.primaryHover = 'pluginPageMenu';
      } else if (this.primaryHover === 'pluginPageMenu') { this.primaryHover = ''; }
    })
    .onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuTriggerKey(event))
    .onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuTriggerKey(event))
    .onTouch((event: TouchEvent): void => {
      if (event.type === TouchType.Down) { this.releasePluginMenuKeyboard(); }
    })
  }

  private pluginSecondaryMenuTextWidth(text: string): number {
    if (text.length === 0) { return 0; }
    try {
      const ui = this.getUIContext();
      const width: number = ui.px2vp(ui.getMeasureUtils().measureText({ textContent: text,
        fontSize: Fs.COMPACT, fontWeight: 400 }));
      return Number.isFinite(width) && width > 0 ? width : 0;
    } catch (_) { return 0; }
  }

  /** 三个自绘菜单共用：按最宽文案 + 尾勾槽量宽，钳在 144..360 并随面板可用宽收窄。 */
  private desktopMenuRowsWidth(labels: ResourceStr[], checked: boolean[]): number {
    const available: number = Math.max(1, this.paneWidth - 24);
    const minimum: number = Math.min(144, available);
    const maximum: number = Math.max(minimum, Math.min(360, available));
    let width: number = minimum;
    for (let i = 0; i < labels.length; i++) {
      const rowWidth: number = 24 + this.pluginSecondaryMenuTextWidth(this.resourceText(labels[i])) +
        (checked[i] === true ? 20 : 0);
      width = Math.max(width, rowWidth);
    }
    return Math.min(maximum, Math.max(minimum, Math.ceil(width)));
  }

  /** 通用菜单行 34/14/r12：按最宽文案 + 尾勾槽量宽，钳在 144..360 并随面板收窄。 */
  private pluginSecondaryMenuWidth(): number {
    const items = this.pluginSecondaryMenuItems();
    return this.desktopMenuRowsWidth(items.map((item: DesktopSettingsChoiceItem): ResourceStr => item.label),
      items.map((item: DesktopSettingsChoiceItem): boolean => item.selected === true));
  }

  /** 锚点/市场菜单按键：按入进入键盘模态；Esc 若本弹层仍开则显式关闭并吞键（市场菜单未受控，Esc 放行系统）。 */
  private pluginSecondaryMenuRowKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) {
      if (!this.pluginMenuOpen) { return false; }
      event.stopPropagation?.();
      this.dismissPluginSecondaryMenuByEscape();
      return true;
    }
    this.cancelPluginSecondaryMenuRefocus();
    if (!this.pluginSecondaryMenuKeyboard) { this.pluginSecondaryMenuKeyboard = true; }
    return false;
  }

  /** 触发器按键（IME 之前 + 普通键）：无修饰 Enter/小键盘 Enter/Space 显式打开，↑/↓ 打开并落末/首项；
   *  keyup 清按下态并吞掉合成点击；其它键沿用锚点行键（Esc 收口 / 键盘模态）。 */
  private pluginSecondaryMenuTriggerKey(event: KeyEvent): boolean {
    const key: number = event.keyCode;
    const activation: boolean = key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_NUMPAD_ENTER ||
      key === KeyCode.KEYCODE_SPACE;
    const arrow: boolean = key === KeyCode.KEYCODE_DPAD_UP || key === KeyCode.KEYCODE_DPAD_DOWN;
    if (!activation && !arrow) { return this.pluginSecondaryMenuRowKey(event); }
    if (event.type === KeyType.Up) {
      this.pluginMenuTriggerKeyDown = false;
      return true;
    }
    if (event.type !== KeyType.Down) { return false; }
    if (!this.plainMarketSourceKey(event)) { return false; }
    event.stopPropagation?.();
    this.cancelPluginSecondaryMenuRefocus();
    if (!this.pluginSecondaryMenuKeyboard) { this.pluginSecondaryMenuKeyboard = true; }
    if (this.busy || this.pluginMenuOpen || this.pluginMenuTriggerKeyDown) { return true; }
    this.pluginMenuTriggerKeyDown = true;
    this.togglePluginSecondaryMenu(arrow && key === KeyCode.KEYCODE_DPAD_UP);
    return true;
  }

  /** 弹层按键（IME 之前）：Esc 自己关并按真实 onFocus 确认回焦；方向键/Home/End 在可用行间环绕；其它按键点亮键盘模态。 */
  private pluginSecondaryMenuPopupKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE) {
      if (!this.pluginMenuOpen) { return false; }
      event.stopPropagation?.();
      this.dismissPluginSecondaryMenuByEscape();
      return true;
    }
    if (!this.pluginMenuOpen) { return false; }
    if (!this.pluginSecondaryMenuKeyboard) { this.pluginSecondaryMenuKeyboard = true; }
    if (key === KeyCode.KEYCODE_DPAD_DOWN || key === KeyCode.KEYCODE_DPAD_UP ||
      key === KeyCode.KEYCODE_MOVE_HOME || key === KeyCode.KEYCODE_MOVE_END) {
      return this.movePluginSecondaryMenuFocus(key);
    }
    return false;
  }

  /** 作废尚未执行的下一帧 Esc 回焦：任何新的指针/触摸/按键、选择、重开、离开页面都调用。 */
  private cancelPluginSecondaryMenuRefocus(): void {
    this.pluginMenuReturnFocus = false;
    this.pluginMenuRefocusToken++;
  }

  /** 触摸/鼠标操作只退出残留键盘可见态，不得反向点亮；同时取消已收起的 Esc 回焦。 */
  private releasePluginMenuKeyboard(): void {
    this.cancelPluginSecondaryMenuRefocus();
    if (this.pluginSecondaryMenuKeyboard) { this.pluginSecondaryMenuKeyboard = false; }
  }

  /** 清空二级弹层行态（键盘焦点行、鼠标 hover 行）。 */
  private resetPluginMenuRows(): void {
    if (this.pluginMenuFocusRow !== '') { this.pluginMenuFocusRow = ''; }
    if (this.pluginMenuHoverRow !== '') { this.pluginMenuHoverRow = ''; }
  }

  /** 清空二级弹层自身行态：键盘模态、键盘焦点行、鼠标 hover 行。 */
  private resetPluginMenuKeyboard(): void {
    if (this.pluginSecondaryMenuKeyboard) { this.pluginSecondaryMenuKeyboard = false; }
    this.pluginMenuTriggerKeyDown = false;
    this.resetPluginMenuRows();
  }

  /** 当前二级菜单可聚焦行（按显示顺序，跳过禁用行）：供首项聚焦与 ↑↓ 环绕。 */
  private pluginSecondaryMenuRowIds(): string[] {
    const ids: string[] = [];
    for (const item of this.pluginSecondaryMenuItems()) {
      if (item.enabled !== false) { ids.push(item.key); }
    }
    return ids;
  }

  /** ↑↓/Home/End 在当前可用行间移动焦点并首尾环绕；焦点不在行内时 ↓/Home 进首行、↑/End 进末行。 */
  private movePluginSecondaryMenuFocus(key: number): boolean {
    const ids: string[] = this.pluginSecondaryMenuRowIds();
    const count: number = ids.length;
    if (count === 0) { return false; }
    const current: number = ids.indexOf(this.pluginMenuFocusRow);
    let next: number = 0;
    if (current < 0) {
      next = key === KeyCode.KEYCODE_DPAD_UP || key === KeyCode.KEYCODE_MOVE_END ? count - 1 : 0;
    } else if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (current + 1) % count; }
    else if (key === KeyCode.KEYCODE_DPAD_UP) { next = (current + count - 1) % count; }
    else if (key === KeyCode.KEYCODE_MOVE_HOME) { next = 0; }
    else { next = count - 1; }
    if (next === current) { return true; }
    try {
      this.getUIContext().getFocusController().requestFocus(ids[next]);
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 行底独立填充：hover 与键盘焦点各自判定，禁用行不亮（同 `Menu.module.css` `.item:hover/:focus-visible`）。 */
  private pluginSecondaryMenuRowFill(rowId: string, enabled: boolean): ResourceColor {
    if (!enabled) { return Color.Transparent; }
    return this.pluginMenuHoverRow === rowId ||
      (this.pluginSecondaryMenuKeyboard && this.pluginMenuFocusRow === rowId) ?
      $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  /** 触发钮点击/键激活：打开前先 requestFocus 触发钮，让官方默认回焦有确定目标；再次点击只收起，不抢锚点焦点。 */
  private togglePluginSecondaryMenu(openLast: boolean = false): void {
    if (this.busy) { return; }
    this.pluginMenuRevision++;
    this.cancelPluginSecondaryMenuRefocus();
    this.pluginSecondaryMenuCancelFocus();
    if (this.pluginMenuOpen) {
      this.pluginMenuOpen = false;
      this.resetPluginMenuKeyboard();
      return;
    }
    this.pluginMenuOpenLast = openLast;
    this.resetPluginMenuRows();
    try {
      this.getUIContext().getFocusController().requestFocus(PLUGIN_PAGE_MENU_ID);
    } catch (_) {}
    this.pluginMenuOpen = true;
  }

  /** 弹层出现：延迟把焦点落到首个可用行（指针打开不点亮键盘填充）。 */
  private pluginSecondaryMenuAppeared(): void {
    this.schedulePluginSecondaryMenuFocus(0);
  }

  /** 作废尚未触发的首项聚焦 / 回焦 timer。 */
  private pluginSecondaryMenuCancelFocus(): void {
    if (this.pluginMenuFocusTimer !== -1) { clearTimeout(this.pluginMenuFocusTimer); this.pluginMenuFocusTimer = -1; }
  }

  /** 离开页面：作废聚焦 timer 与轮次并清空弹层行态。 */
  private pluginSecondaryMenuInvalidate(): void {
    this.pluginMenuRevision++;
    this.cancelPluginSecondaryMenuRefocus();
    this.pluginSecondaryMenuCancelFocus();
    this.pluginMenuOpenLast = false;
    this.resetPluginMenuKeyboard();
  }

  /** 弹层收起（Esc/PRESS_BACK/外点/系统关闭）：收口仍受控的展开态并清行态；仅 Esc/PRESS_BACK 标记的轮次在下一帧回焦触发钮。 */
  private pluginSecondaryMenuDisappeared(): void {
    if (this.pluginMenuOpen) {
      this.pluginMenuOpen = false;
      this.pluginMenuRevision++;
      this.pluginSecondaryMenuCancelFocus();
      this.resetPluginMenuKeyboard();
    }
    if (!this.pluginMenuReturnFocus) { return; }
    this.pluginMenuReturnFocus = false;
    this.refocusPluginSecondaryMenuTrigger(this.pluginMenuRevision);
  }

  /** Esc 按键与系统 PRESS_BACK 共用：标记回焦、收起受控弹层并清行态；实际回焦在弹层隐藏回调里下一帧完成。 */
  private dismissPluginSecondaryMenuByEscape(): void {
    if (!this.pluginMenuOpen) { return; }
    this.cancelPluginSecondaryMenuRefocus();
    this.pluginMenuReturnFocus = true;
    this.pluginMenuOpen = false;
    this.pluginMenuRevision++;
    this.pluginSecondaryMenuCancelFocus();
    this.resetPluginMenuKeyboard();
  }

  /** bindPopup onWillDismiss：仅本轮 PRESS_BACK 复用 Esc 收口并按真实 onFocus 回焦；外点/过期轮次只关不抢焦。 */
  private pluginSecondaryMenuWillDismiss(round: number): (action: DismissPopupAction) => void {
    return (action: DismissPopupAction): void => {
      if (this.pluginMenuOpen && this.pluginMenuRevision === round) {
        if (action.reason === DismissReason.PRESS_BACK) { this.dismissPluginSecondaryMenuByEscape(); }
        else { this.pluginSecondaryMenuDisappeared(); }
      }
      action.dismiss();
    };
  }

  /**
   * 弹层隐藏后下一帧把焦点还给触发钮（与本页市场来源菜单同一方式：隐藏回调里 postFrameCallback）：
   * 此时弹层仍在收尾，稳定 id requestFocus 能送达；等容器销毁后焦点已落到 ContainerModalStack，再请求会静默失效。
   * 过期轮次 / 已重开 / 已离开 / 用户新操作（token 变化）不抢焦。
   */
  private refocusPluginSecondaryMenuTrigger(revision: number): void {
    const token: number = this.pluginMenuRefocusToken;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (token !== this.pluginMenuRefocusToken || this.pluginMenuOpen ||
        this.pluginMenuRevision !== revision || !this.active) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(PLUGIN_PAGE_MENU_ID);
      } catch (_) {}
    }));
  }

  /** 延迟把焦点落到首个可用行；过期轮次/已关闭/已重开不得覆盖新轮，挂载未就绪时补两次。 */
  private schedulePluginSecondaryMenuFocus(attempt: number): void {
    this.pluginSecondaryMenuCancelFocus();
    if (!this.pluginMenuOpen) { return; }
    const ids: string[] = this.pluginSecondaryMenuRowIds();
    if (ids.length === 0) { return; }
    const target: string = this.pluginMenuOpenLast === true ? ids[ids.length - 1] : ids[0];
    const revision: number = this.pluginMenuRevision;
    let timerId: number = -1;
    timerId = setTimeout((): void => {
      if (this.pluginMenuFocusTimer !== timerId || !this.pluginMenuOpen ||
        this.pluginMenuRevision !== revision) { return; }
      this.pluginMenuFocusTimer = -1;
      try {
        this.getUIContext().getFocusController().requestFocus(target);
      } catch (_) {
        if (attempt < 2) { this.schedulePluginSecondaryMenuFocus(attempt + 1); }
      }
    }, 30);
    this.pluginMenuFocusTimer = timerId;
  }

  /** 点击菜单行：收起受控弹层并作废回焦（选择条目不回焦锚点），再执行原二级页切换动作。 */
  private choosePluginSecondaryMenuItem(item: DesktopSettingsChoiceItem): void {
    this.pluginMenuRevision++;
    this.cancelPluginSecondaryMenuRefocus();
    this.pluginSecondaryMenuCancelFocus();
    this.pluginMenuOpenLast = false;
    if (this.pluginMenuOpen) { this.pluginMenuOpen = false; }
    this.resetPluginMenuKeyboard();
    item.action();
  }

  /** 弹层行：Column 内自定义 Button（非 MenuItem，不能脱离 Menu）；度量与 DesktopMenuRow 普通行一致。 */
  @Builder
  private PluginSecondaryMenuRow(item: DesktopSettingsChoiceItem) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 6 }) {
        Text(item.label).flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(400)
          .fontColor($r('sys.color.font_primary'))
        if (item.selected === true) {
          Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true).draggable(false)
            .colorFilter($r('app.color.desktop_surface_label_primary'))
            .accessibilityLevel('no')
        }
      }.width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)
        .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
        .backgroundColor(this.pluginSecondaryMenuRowFill(item.key, item.enabled !== false))
    }
    .key(item.key).id(item.key).width('100%').padding(0).borderRadius(Radius.M)
    .enabled(item.enabled !== false)
    // WebUI `Menu.module.css` `.item:disabled{opacity:.4}`：禁用行整行半透明。
    .opacity(item.enabled !== false ? 1 : 0.4)
    // WebUI `:focus-visible` 无描边，只用行底填充；关掉系统焦点环、按压反馈与悬停灰底。
    .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)
    .stateEffect(false).hoverEffect(HoverEffect.None)
    .accessibilityText(this.resourceText(item.label)).accessibilitySelected(item.selected === true)
    .onFocus((): void => { this.pluginMenuFocusRow = item.key; })
    .onBlur((): void => { if (this.pluginMenuFocusRow === item.key) { this.pluginMenuFocusRow = ''; } })
    .onHover((hovered: boolean): void => {
      if (hovered && item.enabled !== false) { this.pluginMenuHoverRow = item.key; }
      else if (this.pluginMenuHoverRow === item.key) { this.pluginMenuHoverRow = ''; }
    })
    .onClick((): void => { this.choosePluginSecondaryMenuItem(item); })
    .onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))
    .onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))
  }

  @Builder
  private PluginSecondaryMenuPopup() {
    Column() {
      ForEach(this.pluginSecondaryMenuItems(), (item: DesktopSettingsChoiceItem): void => {
        this.PluginSecondaryMenuRow(item)
      }, (item: DesktopSettingsChoiceItem): string => item.key + ':' + this.resourceText(item.label) + ':' +
        (item.selected ? '1' : '0') + ':' + (item.enabled !== false ? '1' : '0'))
    }.key('desktopPluginSecondaryPopup').width(this.pluginSecondaryMenuWidth()).padding(4)
      .onAppear((): void => { this.pluginSecondaryMenuAppeared(); })
      .onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))
      .onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))
  }

  /** 无搭车槽时的一次性只读目录承载：1vp 覆盖在页签行内，回调/超时/离开页面即卸载。 */
  @Builder
  private ManagerTabDirectoryRead() {
    if (this.managerTabReadActive && this.active && this.hasThirdPartyBundles() && this.canManageCatalog()) {
      Stack({ alignContent: Alignment.TopStart }) {
        DesktopPluginManagerSlot({
          slot: DESKTOP_PLUGIN_MANAGER_SLOT_TAB,
          target: '',
          launchUrl: this.surfaceUrl,
          pluginEpoch: this.slotPluginEpoch,
          compact: this.paneWidth < 640,
          slotEnabled: this.hasThirdPartyBundles() && this.canManageCatalog() && this.surfaceUrl.length > 0,
          slotVisible: this.active && this.managerTabReadActive && this.pluginPageTabsVisible(),
          managerTabsOnly: true,
          probeOnly: true,
          optional: true,
          onManagerTabs: this.managerTabsReadSink()
        })
      }.width(1).height(1).hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no-hide-descendants').focusable(false)
    }
  }

  /** 插件页顶栏：原版语义的分段页签（已安装 + 真实目录贡献项）+ 幽灵二级菜单；市场详情期间仍保留在顶部可切走。 */
  @Builder
  private PluginPageNavigation() {
    if (this.pluginPageTabsVisible()) {
      // 仅在需要页签行时渲染：有贡献页签，或 entries/settings 二级页保留「已安装」返回入口。
      // 无贡献页签时二级「…」菜单只在页头 PageHeader 显示，这里整行不渲染，不留空行也不产生 14vp 间距。
      if (this.pluginPageTabsShown()) {
        Stack({ alignContent: Alignment.TopStart }) {
          Row({ space: PLUGIN_PAGE_MENU_GAP }) {
            DesktopPluginPageTabs({
              tabs: this.pluginPageTabs(),
              selectedId: this.pluginPageSelectedId(),
              tabsEnabled: !this.busy,
              hoverPointer: this.hoverPointer,
              trackWidth: this.pluginTabTrackWidth(),
              containerWidth: this.pluginPageContentWidth(),
              onSelect: (id: string): void => { this.selectPrimaryTab(id); }
            })
            // 有贡献页签时二级菜单放在页签行尾；无贡献时由页头工具栏承载，不重复渲染。
            if (this.hasContributedPageTabs()) {
              this.PluginSecondaryMenu()
              if (this.busy) {
                // WebUI 插件页忙态 ongoing spinner = label-tertiary（StateDot.module.css:53-57；design-platform.css:265,420）。
                LoadingProgress().width(24).height(24).color($r('app.color.desktop_surface_label_tertiary'))
              }
            }
          }.width('100%').alignItems(VerticalAlign.Center)
        }
        .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH })
      }
    }
  }

  build() {
    Column({ space: 14 }) {
      if (this.showingMore()) { this.MoreHeader() }
      else if (this.detailName) {
        // 二级页自己的导航栏（返回 + 插件名）：同样放进 Navigation 标题栏，
        // 这样它和列表页页头一样是「系统表面」，能吃到沉浸材质。
        Navigation() {
          Column() {}
        }
        .title(this.DetailPageHeader())
        .titleMode(NavigationTitleMode.Mini)
        .hideBackButton(true)
        .hideTitleBar(false)
        .mode(NavigationMode.Stack)
        .width('100%').height(44)
      } else if (this.settingsDetail || this.marketDetail !== undefined) {
        // 组件配置 / 市场条目：页面自带返回与标题，这里什么都不加。
      } else {
        // 页头（标题 / 刷新 / 添加插件）挪进 Navigation 标题栏：沉浸材质只在系统表面出层
        // （真机实测：内容区挂 systemMaterial 完全不出层，导航标题栏里立刻有材质）。
        // Navigation 只当标题条用，内容区留空，正文仍由外层 Column 承担。
        //
        // 进入某个插件的详情 / 组件配置 / 市场条目后，详情页自带返回钮与标题，
        // 这一条页头（含「插件」文字、刷新、添加插件）就整条收起，不再压在详情上方。
        if (!this.detailName && !this.settingsDetail && this.marketDetail === undefined) {
          // 标题栏与说明行放进同一个零间距 Column：外层 Column 的 14vp 间距不再叠加进标题与说明之间。
          Column() {
            Navigation() {
              Column() {}
            }
            .title(this.PageHeader())
            .titleMode(NavigationTitleMode.Mini)
            .hideBackButton(true)
            .hideTitleBar(false)
            .mode(NavigationMode.Stack)
            .width('100%').height(44)
            // WebUI 的 .pageIntro：13/20 次级文字色，与标题间距 4（.pageIntro 的 margin-top），说明与 info 间距 4；
            // 标题 28 行高在 44vp 标题栏内上下各余 8vp，说明行上提 4vp 后视觉间距恰为 4vp。
            Row({ space: 4 }) {
              Text($r('app.string.desktop_plugin_page_intro')).key('desktopPluginPageIntro')
                .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('app.color.desktop_surface_label_secondary')).flexShrink(1) // token-exempt: WebUI parity lineHeight
              Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
                Image($r('app.media.dsh_settings_info')).width(11).height(11).supportSvg2(true)
                  .colorFilter($r('app.color.desktop_surface_label_caption')).draggable(false).accessibilityLevel('no')
              }.key('desktopPluginPageInfo').width(20).height(20).padding(0).borderRadius(Radius.S)
                // WebUI Button variant=ghost size=sm（PluginManagerPage.tsx:1832 `.infoButton` 不覆写圆角）→ Button.module.css:28-33 radius-sm 8px。
                // hover 只叠 interactive-bg-hover（desktop_surface_hover），由自身状态控制，不再叠系统默认按钮反馈。
                .backgroundColor(this.infoHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
                .onHover((isHover: boolean): void => { this.infoHovered = isHover; })
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .accessibilityText($r('app.string.desktop_plugin_info_label'))
                .onClick((): void => { this.pageInfoOpen = !this.pageInfoOpen; })
                .bindPopup(this.pageInfoOpen, {
                  builder: (): void => {
                    // R56-3（R2-14）：气泡底走 popupColor=layer2 回退 + 菜单材质，0.5 hairline_l4 描边（去旧 workspace_panel）。
                    Text($r('app.string.desktop_plugin_info_description')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI parity lineHeight
                      .fontColor($r('sys.color.font_primary')).padding({ left: 10, right: 10, top: 8, bottom: 8 })
                      .constraintSize({ maxWidth: 300 })
                      .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })
                      .borderRadius(Radius.M)
                  }, placement: Placement.Bottom, enableArrow: true, focusable: false, mask: false,
                  autoCancel: true, radius: Radius.M, popupColor: $r('app.color.desktop_surface_layer2'),
                  systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
                  onStateChange: (event: PopupStateChangeParam): void => {
                    if (!event.isVisible) { this.pageInfoOpen = false; }
                  }
                }).hoverEffect(HoverEffect.None)
            }.width('100%').alignItems(VerticalAlign.Center).margin({ top: -4 })
            if (this.headerCompact()) {
              // 窄版版本检查提示独占说明下方一行，最多两行，不挤占标题栏主控。
              this.VersionScanNote()
            }
          }.width('100%').alignItems(HorizontalAlign.Start)
        }
      }
      this.PluginPageNavigation()
      if (this.operationCompatibility !== undefined) {
        DesktopPluginCompatibilityNotice({ problem: this.operationCompatibility })
      } else if (!desktopPluginTextEmpty(this.status)) {
        Column({ space: 2 }) {
          Text(this.status).key('desktopPluginOperationStatus').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
            .width('100%').maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
            .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
          if (this.statusDetail !== '') {
            Text(this.statusDetail).key('desktopPluginOperationDetail').fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary')).width('100%').maxLines(4)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
          }
        }.width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH }).alignItems(HorizontalAlign.Start)
      }
      if (this.detailName) {
        // 二级页放在**自己的 Scroll** 里，滑入 / 滑出套在这个 Scroll 节点上：
        // 动画只搬运一整层，不会在滚动视口里按条带重绘（图标「百叶窗」的根因），
        // 同时新的 Scroll 天然从顶部开始，进入二级页就是页首。
        Scroll(this.detailScroller) {
          Column({ space: 8 }) {
            this.BundleDetail()
            if (this.tab !== 'market') { this.CatalogState() }
          }.width('100%').alignItems(HorizontalAlign.Start)
        }
        .fadingEdge(true)
        .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH }).layoutWeight(1).align(Alignment.TopStart)
        .margin({ top: 18 })
        .transition(TransitionEffect.asymmetric(
          TransitionEffect.translate({ x: '100%' }).animation({ duration: 240, curve: Curve.FastOutSlowIn }),
          TransitionEffect.translate({ x: '100%' }).animation({ duration: 200, curve: Curve.FastOutSlowIn })))
      }
      // R41-2：主 Scroll 在 Pane 生命周期内保持挂载（进入二级详情时只隐藏、不销毁），
      // 其中的市场 discover 槽保活宿主因此不会在切页签 / 进详情 / 返回时被卸载重建。
      // Visibility.None 不参与布局，其余分支与旧实现一致；不写 enabled(false)（会冻结 ArkWeb）。
      Scroll(this.pageScroller) {
        Column({ space: 8 }) {
          if (this.marketSlotKeepAlive()) {
            this.MarketSlotHost()
          }
          if (!this.detailName) {
            if (this.settingsDetail && this.canManageCatalog()) {
              this.BasicSettingsDetail()
            } else if (this.marketDetail !== undefined) {
              this.MarketDetail()
            } else if (this.showingMore()) {
              Column() {
                this.BundleCards('more')
              }.key('desktopPluginMorePage').width('100%').alignItems(HorizontalAlign.Start)
            } else {
              if (this.settingsVisited && this.canManageCatalog()) {
                // 隐藏的「设置」页签不参与焦点链与读屏（R13 a11y #5）：Visibility.None 单独仍可被 Tab 聚焦。
                Column() {
                  DesktopPluginSettings({ host: this.host, localePreference: this.localePreference,
                    tabActive: this.tab === 'settings' })
                }.width('100%')
                  .visibility(this.tab === 'settings' ? Visibility.Visible : Visibility.None)
                  .enabled(this.tab === 'settings')
                  .accessibilityLevel(this.tab === 'settings' ? 'auto' : 'no-hide-descendants')
              }
              if (this.tab === 'market') {
                // 有第三方且已进入过市场：市场正文由保活宿主承载（避免重复挂第二份 discover）；
                // 零第三方：保持原生 Discover 即时显示，0 WebView / 0 轮询。
                if (!this.marketSlotKeepAlive()) {
                  this.StockDiscover()
                }
              } else if (this.tab === 'contributed') {
                this.ContributedManagerTab()
              } else if (this.tab === 'bundles') {
                this.InstalledBundleGroups()
              } else if (this.tab === 'entries') {
                this.RuntimeRows()
              }
            }
            if (this.tab !== 'market' && this.tab !== 'contributed') { this.CatalogState() }
          }
        }
        .width('100%').alignItems(HorizontalAlign.Start)
      }
      .id(PLUGIN_PAGE_SCROLL_ID)
      .fadingEdge(true)
      // WebUI 的 .page > :not(.pageBody) + .pageBody 给正文 32px 的上间距（PluginManagerPage.module.css:83-85）；
      // 根 Column 的 space 是 14，这里补 18 凑成 32。
      .width('100%').constraintSize({ maxWidth: PLUGIN_CONTENT_MAX_WIDTH }).layoutWeight(1).align(Alignment.TopStart)
      .margin({ top: 18 })
      .visibility(this.detailName ? Visibility.None : Visibility.Visible)
    }
    // PluginManagerPage.module.css 的页面内边距是 clamp(24px,4vw,48px)，顶 28（--plugin-page-top-inset）、
    // 底 48（.pageBody padding-bottom），标题行 gap 16（.pageHead）。*
    .padding({ left: this.pageInset(), right: this.pageInset(), top: 28, bottom: 48 })
    .height('100%').layoutWeight(1).alignItems(HorizontalAlign.Center)
    // 一次性只读目录承载挂在根布局 overlay：不占布局高度/间距，也不因无贡献页签隐藏页签行而卸载。
    .overlay(this.ManagerTabDirectoryRead(), { align: Alignment.TopStart })
    .onAreaChange((_previous: Area, current: Area): void => {
      const width = Number(current.width);
      if (width !== this.paneWidth) { this.paneWidth = width; }
    })
  }
}
