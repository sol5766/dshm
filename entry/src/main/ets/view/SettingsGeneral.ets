/**
 * 设置 · 通用（P4-4：从 `SettingsPane` 拆出的第二个域组件）。
 *
 * ## 这一个域回答什么
 *
 * 官方 General 段的内容（矩阵 `settings-general` 行）：**用户面向的功能包设置**
 * （外观 / 语言 / 会话显示…）——由宿主按命名空间策展后传进来（白名单整组显示 +
 * "其他已修改项"归拢），以及**端侧的设备事实**（权限模式只读展示）。
 * 另外带上本地调试入口（连接诊断 + 协议往返验证，E96 合并）。
 *
 * ## 边界
 *
 *  · 设置分组与权限事实由宿主给；
 *  · 写入（改设置、恢复默认）由回调交回宿主 —— 组件不决定"写失败要不要提示"（回执由宿主统一显示）；
 *  · 行渲染复用 `SettingRow`（模型域也用同一份）。
 */

import { DesktopTranscriptPreferences, hasDesktopTranscriptPreferences }
  from '../desktop/DesktopTranscriptPreferences';
import { DesktopLanguagePreference, hasDesktopLanguagePreference, isDesktopLanguagePreference }
  from '../desktop/DesktopLanguagePreference';
import { DESKTOP_LANGUAGE_PREFERENCE_KEY, desktopLanguageResolved } from '../desktop/DesktopLanguagePreferenceModel';
import { applyDesktopAppLanguage, writeDesktopAppLanguage } from '../desktop/DesktopAppLanguage';
import { common } from '@kit.AbilityKit';
import { mediaquery } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import {
  Fs,
  GENERAL_OTHER_OVERRIDES,
  PermissionOption,
  Radius,
  SettingGroup,
  SettingItem,
  SettingKind,
  Sp,
  permissionConfirmCopy,
  permissionLabel,
  permissionLabelOf,
  permissionNeedsConfirm
} from 'appstate';
import { SettingRow } from './SettingRow';
import { SettingsUsage } from './SettingsUsage';
import { DesktopShortcutSettingsRow } from '../desktop/DesktopShortcutDialog';
import { DesktopThemeSettings } from '../desktop/DesktopThemeSettings';
import { DESKTOP_THEME_NS } from '../desktop/DesktopTheme';
import { DesktopCodingToolsSnapshot, emptyDesktopCodingToolsSnapshot } from '../desktop/DesktopCodingTools';
import { getBoolean, getString } from 'connection';
import { SETTINGS_CONFLICT, SETTINGS_DESCRIBE_ENDPOINT } from 'dshcompat';
import { controlMaterial, readAppVersionText } from 'platform';
import { DesktopPermissionDefault } from '../desktop/DesktopPermissionDefault';
import { DesktopRecommendationPreference } from '../desktop/DesktopRecommendationPreference';
import { allowsDesktopPermissionDefault, DESKTOP_FULL_ACCESS_PRESET, DESKTOP_RECOMMENDATIONS_SETTINGS_NS,
  desktopPermissionDefaultView, readDesktopGeneralHostDocuments, writeDesktopGeneralHostPreference } from '../desktop/DesktopGeneralHostPreferences';
import type { DesktopGeneralHostDocuments, DesktopPermissionDefaultView } from '../desktop/DesktopGeneralHostPreferences';
import type { DesktopGeneralHostAccess } from '../desktop/DesktopGeneralHostPreferences';
import { readDesktopPluginDocument } from '../desktop/DesktopPluginSettingsModel';
import type { DesktopPluginDocument } from '../desktop/DesktopPluginSettingsModel';
import { DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS, DesktopNativePluginSurface, desktopNativePluginTarget }
  from '../desktop/DesktopNativePluginSurface';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE, DESKTOP_TYPE_TABLE_LINE }
  from '../desktop/DesktopSurfaceTokens';
import { DESKTOP_GENERAL_SWITCH_RADIUS, desktopGeneralSwitchFocusBox, desktopGeneralSwitchStyle } from '../desktop/DesktopGeneralSwitch';
import { desktopFocusBox } from '../desktop/DesktopFocus';
import { ImmersiveCheckbox } from 'platform';

const RECOMMENDATIONS_KEY: string = DESKTOP_RECOMMENDATIONS_SETTINGS_NS + '.enabled';

@Component
export struct SettingsGeneral {

  /** 通用段的设置分组（宿主已按官方口径策展：白名单整组 + 其他已修改项） */
  @Prop groups: SettingGroup[] = [];
  /** 当前会话的权限模式（只读信息） */
  @Prop permissionCurrent: string = '';
  /** 当前会话可选权限目录（展示用） */
  @Prop permissionOptions: PermissionOption[] = [];
  /** 新会话默认权限可选项（官方 `defaultOptions`） */
  @Prop permissionDefaultOptions: PermissionOption[] = [];
  /** 新会话默认权限（settings `permission.defaultPreset`） */
  @Prop permissionDefaultPreset: string = '';
  @Prop permissionDefaultPresent: boolean = false;
  @Prop permissionDefaultWritable: boolean = false;
  @Prop permissionCatalogLoaded: boolean = false;
  @Prop permissionSaving: boolean = false;
  @Prop permissionError: string = '';
  /** 保存新会话默认权限 */
  onSetDefaultPermission: (preset: string) => void = () => {
  };
  /** 重新拉取权限目录 */
  onRefreshPermissionCatalog: () => void = () => {
  };
  @Prop desktopShortcuts: boolean = false;
  @Prop localCoreVersion: string = '';
  /** R13 a11y #10：保存失败行（WebUI DeveloperToolsRow `role="alert"`）出现时单次播报。 */
  @Prop @Watch('codingToolsChanged') codingTools: DesktopCodingToolsSnapshot = emptyDesktopCodingToolsSnapshot();
  /**
   * 语言行的实时目录来源：设置窗口在「通用」分区且已连上当前 Host 时的启动链接。
   * 空串 = 手机 / 设置其他分区 / 隐藏 ⇒ 语言行沿用随包八语（不拉 Web）。
   */
  @Prop localeSourceUrl: string = ''; @Prop localeRouteUrl: string = ''; // R55-1：lite 同源只读语言目录路由（原生 HTTP 优先，不挂第二份 WebUI）
  /**
   * 插件扩展页的启动链接：通用页末尾原位内嵌第三方按钮区。
   * 空串 / 解析不出目标 ⇒ 不渲染这一段（与其他调用方同一套校验）。
   */
  @Prop desktopPluginSurfaceUrl: string = '';
  /** 插件扩展页的紧凑形态（与设置面板的紧凑开关同源）。 */
  @Prop desktopPluginSurfaceCompact: boolean = false;
  @Prop @Watch('pluginPoolChanged') pluginPoolParked: boolean = false;
  private extensionInViewport: boolean = false;
  /**
   * Host / 账号来源令牌用于隔离不同来源的菜单和设置文档。
   * 来源变了（切 Host、换账号、Host 列表变化）旧菜单回调必须零写。
   */
  @Prop @Watch('preferenceSourceChanged') sourceOwner: string = '';
  settingsHost?: DesktopGeneralHostAccess;
  onOpenShortcuts: () => void = () => {};
  onCodingToolsChange: (enabled: boolean) => void = (_enabled: boolean): void => {};

  /** 打开本地调试（连接诊断 + 协议往返验证） */
  onOpenDiagnostics: () => void = () => {
  };
  /** 以下五个转给 `SettingRow` */
  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string, selection?: string) => void = () => {
  };
  onEditText: (item: SettingItem) => void = () => {
  };
  onEditStruct: (item: SettingItem) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  /** 待确认的风险默认权限（空串=未在确认） */
  @State pendingPreset: string = '';
  @State pendingAck: boolean = false;

  @State private writable: boolean = false;
  @State private permissionServed: boolean = false;
  @State private permissionLoading: boolean = false;
  @State private desktopPermissionSaving: boolean = false;
  @State private permissionView?: DesktopPermissionDefaultView = undefined;
  @State private permissionProblem: ResourceStr = '';
  @State private uploadDocument?: DesktopPluginDocument = undefined;
  @State private uploadSaving: boolean = false;
  @State private uploadToggleEpoch: number = 0;
  // The host confirms the import permission independently of the upload preference.
  // A revoke and immediate re-grant must not authorize a click queued for the previous row.
  @State private importVisit: number = 0;
  @State private importHovered: boolean = false;
  private importSerial: number = 0;
  private importGeneration: number = 0;
  private stopImport?: () => void;
  private readonly importMaterial = controlMaterial();
  @State private recommendationDocument?: DesktopPluginDocument = undefined;
  @State private recommendationSaving: boolean = false;
  @State private recommendationFailed: boolean = false;
  @State private recommendationToggleEpoch: number = 0;
  @State private previewDocument?: DesktopPluginDocument = undefined;
  private preferenceReloadPending: boolean = false;
  @State private previewSaving: boolean = false;
  @State private previewFailed: boolean = false;
  @State private previewToggleEpoch: number = 0;
  @State private appVersion: string = '';
  @State private generalExtensionsRequested: boolean = false;
  private generalExtensionsTimer: number = -1;
  private active: boolean = false;
  private loadEpoch: number = 0;
  private toggleReadEpoch: number = 0;
  private stopGeneralHostPreferences?: () => void;
  /** 已播报过的 coding tools 失败文本（同一失败不重复播报）。 */
  private announcedCodingToolsError: string = '';
  private permissionReloadTimer: number = -1;
  private toggleReloadTimer: number = -1;
  // 【性能】策展视图缓存：build() 里主循环 / 显示分组 / 交互分组多次调用 otherGroups()、themeItems()、
  // languageItems()，此前每次都全量 flatMap / filter。失效键：groups 引用、desktopShortcuts、
  // codingTools.available（三者任一变化重建；本组件不原地改写 groups）。
  private curatedSource?: SettingGroup[] = undefined;
  private curatedShortcuts: boolean = false;
  private curatedCodingTools: boolean = false;
  private curatedPreview: boolean = false;
  private curatedValid: boolean = false;
  private curatedBusyItems: SettingItem[] = [];
  private curatedOtherGroups: SettingGroup[] = [];
  private curatedThemeItems: SettingItem[] = [];
  private curatedLanguageItems: SettingItem[] = [];

  @State private rowGutter: number = 48;
  private widthQuery?: mediaquery.MediaQueryListener;
  private readonly onWidthChange = (result: mediaquery.MediaQueryResult): void => {
    if (this.active) { this.rowGutter = result.matches ? 16 : 48; }
  };

  aboutToAppear(): void {
    this.active = true;
    if (this.desktopShortcuts) {
      const media = this.getUIContext().getMediaQuery().matchMediaSync('(max-width: 767vp)');
      this.widthQuery = media;
      this.onWidthChange(media);
      media.on('change', this.onWidthChange);
      this.appVersion = readAppVersionText();
      this.observeImport();
      this.stopGeneralHostPreferences = this.settingsHost?.watchGeneralHostPreferences?.((togglesOnly: boolean): void => {
        if (togglesOnly) { this.queueToggleReload(); }
        else { this.queuePermissionReload(); }
      });
      this.loadHostPreferences();
    }
  }

  aboutToDisappear(): void {
    this.active = false;
    this.releaseImport();
    this.extensionVisibility(false);
    this.announcedCodingToolsError = '';
    this.loadEpoch++;
    this.toggleReadEpoch++;
    this.widthQuery?.off('change', this.onWidthChange);
    this.widthQuery = undefined;
    this.stopGeneralHostPreferences?.();
    this.stopGeneralHostPreferences = undefined;
    clearTimeout(this.permissionReloadTimer);
    this.permissionReloadTimer = -1;
    clearTimeout(this.toggleReloadTimer);
    this.toggleReloadTimer = -1;
  }

  /** R13 a11y #10：Show coding view 保存失败（WebUI `role="alert"`）单次播报，去重键为错误文本。 */
  private codingToolsChanged(): void {
    if (!this.active) { this.announcedCodingToolsError = ''; return; }
    if (this.codingTools.error.length === 0) { this.announcedCodingToolsError = ''; return; }
    if (this.codingTools.error === this.announcedCodingToolsError) { return; }
    this.announcedCodingToolsError = this.codingTools.error;
    this.announce($r('app.string.desktop_coding_tools_save_failed'));
  }

  private announce(message: ResourceStr): void {
    if (message === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  // 透明预热和关闭保活期间保留已有页面，停止测量与新建页面，重新显示时复核视口。
  private pluginPoolChanged(): void {
    this.extensionVisibility(this.extensionInViewport);
    if (this.preferenceReloadPending && !this.pluginPoolParked) { this.queuePermissionReload(); }
  }

  private extensionVisibility(visible: boolean): void {
    this.extensionInViewport = visible;
    if (this.generalExtensionsTimer >= 0) {
      clearTimeout(this.generalExtensionsTimer);
      this.generalExtensionsTimer = -1;
    }
    if (!visible || !this.active || this.generalExtensionsRequested || this.pluginPoolParked) { return; }
    // 冷启时宿主数据尚未返回，页尾会短暂进入视口。等原生行排版后再决定是否加载。
    // 目录不可用时也要让持续在屏幕内的插件可达，不能永久依赖语言行。
    if (this.languageAvailable()) {
      this.generalExtensionsRequested = true;
      return;
    }
    this.generalExtensionsTimer = setTimeout((): void => {
      this.generalExtensionsTimer = -1;
      if (this.active && !this.pluginPoolParked && this.extensionInViewport && this.desktopPluginSurfaceUrl.length > 0) {
        this.generalExtensionsRequested = true;
      }
    }, 3000);
  }

  private preferenceSourceChanged(): void {
    if (!this.active || !this.desktopShortcuts) { return; }
    // A replacement Host may start revisions again at zero. Discard the old documents before comparing revisions.
    this.loadEpoch++;
    this.toggleReadEpoch++;
    this.previewToggleEpoch++;
    this.uploadToggleEpoch++;
    this.recommendationToggleEpoch++;
    this.previewSaving = false;
    this.previewFailed = false;
    this.recommendationFailed = false;
    this.writable = false;
    this.permissionServed = false;
    this.permissionView = undefined;
    this.permissionProblem = '';
    this.uploadDocument = undefined;
    this.recommendationDocument = undefined;
    this.previewDocument = undefined;
    this.queuePermissionReload();
  }

  private queuePermissionReload(): void {
    if (this.pluginPoolParked) { this.preferenceReloadPending = true; return; }
    if (!this.active || this.permissionReloadTimer !== -1) { return; }
    this.preferenceReloadPending = false;
    this.loadEpoch++;
    this.permissionLoading = true;
    this.permissionReloadTimer = setTimeout((): void => {
      this.permissionReloadTimer = -1;
      this.loadHostPreferences();
    }, 0);
  }

  /** A toggle-only emit never touches the permission load or its authorization epoch. */
  private queueToggleReload(): void {
    if (this.pluginPoolParked) { this.preferenceReloadPending = true; return; }
    if (!this.active || this.toggleReloadTimer !== -1 || this.permissionReloadTimer !== -1) { return; }
    this.toggleReloadTimer = setTimeout((): void => {
      this.toggleReloadTimer = -1;
      this.loadTogglePreferences();
    }, 0);
  }

  private async loadTogglePreferences(): Promise<void> {
    const host = this.settingsHost;
    if (!this.active || host === undefined) { return; }
    if (this.pluginPoolParked) { this.preferenceReloadPending = true; return; }
    const owner = this.sourceOwner;
    const epoch = ++this.toggleReadEpoch;
    try {
      const described = await host.call(SETTINGS_DESCRIBE_ENDPOINT);
      if (!this.active || epoch !== this.toggleReadEpoch || owner !== this.sourceOwner || host !== this.settingsHost) { return; }
      if (!described.ok) { return; }
      const documents = readDesktopGeneralHostDocuments(described.value);
      this.writable = documents.writable;
      this.applyToggleDocuments(documents);
    } catch (_) {
      // Keep the accepted toggle state; a later notification retries.
    }
  }

  private applyToggleDocuments(documents: DesktopGeneralHostDocuments): void {
    const uploads = documents.uploads;
    if (uploads === undefined || uploads.revision >= (this.uploadDocument?.revision ?? -1)) {
      this.uploadDocument = uploads;
    }
    const recommendations = documents.recommendations;
    if (recommendations === undefined || recommendations.revision >= (this.recommendationDocument?.revision ?? -1)) {
      this.recommendationDocument = recommendations;
    }
    const preview = documents.preview;
    if (preview === undefined || preview.revision >= (this.previewDocument?.revision ?? -1)) {
      this.previewDocument = preview;
    }
  }

  private async loadHostPreferences(keepPermissionProblem: boolean = false): Promise<void> {
    const host = this.settingsHost;
    if (!this.active || host === undefined) { return; }
    if (this.pluginPoolParked) { this.preferenceReloadPending = true; return; }
    const owner = this.sourceOwner;
    const epoch = ++this.loadEpoch;
    const toggleEpoch = ++this.toggleReadEpoch;
    this.permissionLoading = true;
    try {
      const described = await host.call(SETTINGS_DESCRIBE_ENDPOINT);
      if (!this.active || epoch !== this.loadEpoch || owner !== this.sourceOwner || host !== this.settingsHost) { return; }
      if (!described.ok) {
        this.permissionProblem = described.error?.message || $r('app.string.desktop_default_permission_unavailable');
        return;
      }
      const documents = readDesktopGeneralHostDocuments(described.value);
      if (toggleEpoch === this.toggleReadEpoch) {
        this.writable = documents.writable;
        this.applyToggleDocuments(documents);
      }
      this.permissionServed = documents.permission !== undefined;
      if (documents.permission === undefined) {
        this.permissionView = undefined;
        this.permissionProblem = '';
        return;
      }
      const catalog = await host.call('permissionPresets/catalog');
      if (!this.active || epoch !== this.loadEpoch || owner !== this.sourceOwner || host !== this.settingsHost) { return; }
      const next = catalog.ok ? desktopPermissionDefaultView(documents.permission, catalog.value) : undefined;
      if (next === undefined) {
        this.permissionProblem = catalog.error?.message || $r('app.string.desktop_default_permission_unavailable');
      } else if (next.document.revision >= (this.permissionView?.document.revision ?? -1)) {
        this.permissionView = next;
        if (!keepPermissionProblem) { this.permissionProblem = ''; }
      }
    } catch (_) {
      if (this.active && epoch === this.loadEpoch) {
        this.permissionProblem = $r('app.string.desktop_default_permission_unavailable');
      }
    } finally {
      if (epoch === this.loadEpoch) { this.permissionLoading = false; }
    }
  }

  private async savePermission(id: string, acknowledged: boolean): Promise<void> {
    const host = this.settingsHost;
    const view = this.permissionView;
    if (!this.active || host === undefined || view === undefined || !this.writable || this.permissionLoading ||
        this.desktopPermissionSaving || !allowsDesktopPermissionDefault(view, id, acknowledged)) { return; }
    this.desktopPermissionSaving = true;
    this.permissionProblem = '';
    const owner = this.sourceOwner;
    const epoch = this.loadEpoch;
    try {
      if (id === DESKTOP_FULL_ACCESS_PRESET) {
        const authorization = await host.call(SETTINGS_DESCRIBE_ENDPOINT);
        if (!this.active || epoch !== this.loadEpoch || owner !== this.sourceOwner || host !== this.settingsHost) { return; }
        const current = readDesktopGeneralHostDocuments(authorization.ok ? authorization.value : undefined);
        if (!current.writable || current.permission === undefined) {
          this.writable = current.writable;
          this.permissionServed = current.permission !== undefined;
          this.permissionProblem = authorization.error?.message || $r('app.string.desktop_default_permission_unavailable');
          return;
        }
      }
      const catalog = await host.call('permissionPresets/catalog');
      if (!this.active || epoch !== this.loadEpoch || owner !== this.sourceOwner || host !== this.settingsHost || !this.writable) { return; }
      const fresh = catalog.ok ? desktopPermissionDefaultView(view.document, catalog.value) : undefined;
      if (!allowsDesktopPermissionDefault(fresh, id, acknowledged)) {
        this.permissionProblem = $r('app.string.desktop_default_permission_unavailable');
        await this.loadHostPreferences(true);
        return;
      }
      const result = await writeDesktopGeneralHostPreference(host, view.document, 'defaultPreset', id);
      if (!this.active || owner !== this.sourceOwner || host !== this.settingsHost) { return; }
      const accepted = result.ok ? readDesktopPluginDocument(result.value) : undefined;
      if (accepted?.id === view.document.id && accepted.revision >= view.document.revision &&
          getString(accepted.value, 'defaultPreset') === id) {
        if (accepted.revision >= (this.permissionView?.document.revision ?? -1)) {
          this.permissionView = desktopPermissionDefaultView(accepted, catalog.value);
        }
      } else {
        this.permissionProblem = result.error?.message || $r('app.string.desktop_general_preference_failed');
        if (result.error?.code === SETTINGS_CONFLICT || result.ok) { await this.loadHostPreferences(true); }
      }
    } catch (_) {
      if (this.active) { this.permissionProblem = $r('app.string.desktop_general_preference_failed'); }
    } finally {
      if (this.active) { this.desktopPermissionSaving = false; }
    }
  }

  private async saveUpload(enabled: boolean): Promise<void> {
    const host = this.settingsHost;
    const owner = this.sourceOwner;
    const document = this.uploadDocument;
    if (!this.active || this.pluginPoolParked || host === undefined || document === undefined || !this.writable || this.uploadSaving ||
        enabled === getBoolean(document.value, 'enabled')) { return; }
    const prompt = this.getUIContext().getPromptAction();
    this.uploadSaving = true;
    const epoch = ++this.uploadToggleEpoch;
    let accepted = false;
    try {
      const result = await writeDesktopGeneralHostPreference(host, document, 'enabled', enabled);
      if (!this.active || this.settingsHost !== host || this.sourceOwner !== owner || epoch !== this.uploadToggleEpoch) { return; }
      const saved = result.ok ? readDesktopPluginDocument(result.value) : undefined;
      if (saved?.id === document.id && saved.revision >= document.revision && getBoolean(saved.value, 'enabled') === enabled) {
        accepted = true;
        if (this.uploadDocument !== undefined && saved.revision >= this.uploadDocument.revision) { this.uploadDocument = saved; }
      } else if (this.active && (result.error?.code === SETTINGS_CONFLICT || result.ok)) {
        await this.loadHostPreferences();
      }
    } catch (_) {
      // Keep the accepted Host state and report the failed save.
    } finally {
      if (this.active) { this.uploadSaving = false; }
      if (this.active && this.settingsHost === host && this.sourceOwner === owner && epoch === this.uploadToggleEpoch) {
        try {
          prompt.showToast({ message: accepted ? $r('app.string.desktop_general_preference_saved') :
            $r('app.string.desktop_general_preference_failed') });
        } catch (_) {}
      }
    }
  }

  @Builder
  private UploadPreference() {
    // W:UploadRow.module.css:1-8 `.row{gap:24px;padding:16px 0}`（标题 14/20、说明 12/18 secondary）。
    Row({ space: 24 }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_session_log_upload_title')).fontSize(Fs.SECONDARY).lineHeight(20).width('100%')
        Text($r('app.string.desktop_session_log_upload_description')).fontSize(Fs.CAPTION).lineHeight(18).width('100%')
          .fontColor($r('sys.color.font_secondary'))
      }.layoutWeight(1)
      ForEach([this.uploadToggleEpoch], (_epoch: number): void => {
        Toggle({ type: ToggleType.Switch, isOn: getBoolean(this.uploadDocument?.value, 'enabled') === true }).systemMaterial(controlMaterial())
          .width(36).height(20).hoverEffect(HoverEffect.None)
          .borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)
          .selectedColor($r('app.color.desktop_action_fill')).switchStyle(desktopGeneralSwitchStyle(getBoolean(this.uploadDocument?.value, 'enabled') === true))
          .key('desktopSessionLogUpload').accessibilityText($r('app.string.desktop_session_log_upload_title'))
          .enabled(this.writable && !this.uploadSaving).focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
          .onChange((enabled: boolean): void => { this.saveUpload(enabled); })
      }, (epoch: number): string => epoch.toString())
    }.width('100%').padding({ top: 16, bottom: 16 })
    // 单行组自成一张卡片（见 build），卡片即外壳；末行不再画底层 0.5 分隔线（W:GeneralSection.module.css:52 末行 no border）。
  }

  private async saveRecommendations(enabled: boolean): Promise<void> {
    const host = this.settingsHost;
    const owner = this.sourceOwner;
    const document = this.recommendationDocument;
    if (!this.active || this.pluginPoolParked || host === undefined || document === undefined || !this.writable || this.recommendationSaving ||
        enabled === getBoolean(document.value, 'enabled')) { return; }
    this.recommendationSaving = true;
    this.recommendationFailed = false;
    const epoch = ++this.recommendationToggleEpoch;
    try {
      const result = await writeDesktopGeneralHostPreference(host, document, 'enabled', enabled);
      if (!this.active || this.settingsHost !== host || this.sourceOwner !== owner || epoch !== this.recommendationToggleEpoch) { return; }
      const saved = result.ok ? readDesktopPluginDocument(result.value) : undefined;
      if (saved?.id === document.id && saved.revision >= document.revision && getBoolean(saved.value, 'enabled') === enabled) {
        if (this.recommendationDocument !== undefined && saved.revision >= this.recommendationDocument.revision) {
          this.recommendationDocument = saved;
        }
      } else {
        this.recommendationFailed = true;
        if (result.error?.code === SETTINGS_CONFLICT || result.ok) { await this.loadHostPreferences(true); }
      }
    } catch (_) {
      if (this.active && epoch === this.recommendationToggleEpoch) { this.recommendationFailed = true; }
    } finally {
      if (this.active) { this.recommendationSaving = false; }
    }
  }

  private async savePreview(enabled: boolean): Promise<void> {
    const host = this.settingsHost;
    const document = this.previewDocument;
    if (!this.active || this.pluginPoolParked || host === undefined || document === undefined || !this.writable ||
      this.previewSaving || enabled === getBoolean(document.value, 'newFilePreview')) { return; }
    const owner = this.sourceOwner;
    this.previewSaving = true;
    this.previewFailed = false;
    const epoch = ++this.previewToggleEpoch;
    try {
      const result = await writeDesktopGeneralHostPreference(host, document, 'newFilePreview', enabled);
      if (!this.active || this.settingsHost !== host || owner !== this.sourceOwner || epoch !== this.previewToggleEpoch ||
        this.previewDocument === undefined) { return; }
      const saved = result.ok ? readDesktopPluginDocument(result.value) : undefined;
      if (saved?.id === document.id && saved.revision >= document.revision &&
        getBoolean(saved.value, 'newFilePreview') === enabled) {
        if (saved.revision >= this.previewDocument.revision) { this.previewDocument = saved; }
      } else {
        this.previewFailed = true;
        if (result.error?.code === SETTINGS_CONFLICT || result.ok) { await this.loadTogglePreferences(); }
      }
    } catch (_) {
      if (this.active && owner === this.sourceOwner && this.settingsHost === host && epoch === this.previewToggleEpoch) {
        this.previewFailed = true;
      }
    } finally {
      if (this.active && epoch === this.previewToggleEpoch) { this.previewSaving = false; }
    }
  }

  /** 输入（groups 引用 / desktopShortcuts / codingTools.available）未变时复用策展结果。 */
  private syncCuratedGroups(): void {
    if (this.curatedValid && this.curatedSource === this.groups &&
      this.curatedShortcuts === this.desktopShortcuts &&
      this.curatedPreview === (this.previewDocument !== undefined) &&
      this.curatedCodingTools === this.codingTools.available) {
      return;
    }
    this.curatedValid = true;
    this.curatedSource = this.groups;
    this.curatedShortcuts = this.desktopShortcuts;
    this.curatedCodingTools = this.codingTools.available;
    this.curatedPreview = this.previewDocument !== undefined;
    const shortcuts: boolean = this.desktopShortcuts;
    const codingTools: boolean = this.codingTools.available;
    this.curatedThemeItems = shortcuts ? this.groups.flatMap((group: SettingGroup): SettingItem[] =>
      group.items.filter((item: SettingItem): boolean => item.key.startsWith(DESKTOP_THEME_NS + '.'))) : [];
    this.curatedLanguageItems = shortcuts ? this.groups.flatMap((group: SettingGroup): SettingItem[] =>
      group.items.filter((item: SettingItem): boolean => isDesktopLanguagePreference(item.key))) : [];
    const hasTheme: boolean = this.curatedThemeItems.length > 0;
    const hasLanguage: boolean = hasDesktopLanguagePreference(this.curatedLanguageItems);
    this.curatedBusyItems = [];
    if (!shortcuts && !hasTheme && !codingTools) {
      // W:GeneralSection.module.css:42-47 empty group outlets are hidden.
      this.curatedOtherGroups = this.groups.every((group: SettingGroup): boolean => group.items.length > 0)
        ? this.groups
        : this.groups.filter((group: SettingGroup): boolean => group.items.length > 0);
      return;
    }
    // rc.4 的 ui-conversation 仅向交互分组注册 busyEnter。保留用户手动覆盖的内部项及重置入口。
    const overrides: SettingItem[] = [];
    const regular: SettingGroup[] = [];
    for (const group of this.groups) {
      if (shortcuts && group.title === 'ui-conversation') {
        for (const item of group.items) {
          if (item.key === 'ui-conversation.busyEnter' && item.kind === SettingKind.CHOICE) {
            this.curatedBusyItems.push(item);
          } else if (item.userSet) { overrides.push(item); }
        }
      } else {
        regular.push(group);
      }
    }
    this.curatedOtherGroups = regular.map((group: SettingGroup): SettingGroup => ({ title: group.title,
      items: group.items.filter((item: SettingItem): boolean =>
        (!hasTheme || (!item.key.startsWith(DESKTOP_THEME_NS + '.') && item.key !== 'local.themeMode')) &&
        (!hasLanguage || item.key !== DESKTOP_LANGUAGE_PREFERENCE_KEY) &&
        (!codingTools || item.key !== 'ui-settings.enabled') &&
        (!shortcuts || (item.key !== 'permission.defaultPreset' && item.key !== 'session-log-deepseek.enabled' &&
          item.key !== RECOMMENDATIONS_KEY && (item.key !== 'ui-sidebar-documentpreview.newFilePreview' ||
            this.previewDocument === undefined))))
    })).filter((group: SettingGroup): boolean => group.items.length > 0);
    if (overrides.length > 0) {
      const other = this.curatedOtherGroups.find((group: SettingGroup): boolean => group.title === GENERAL_OTHER_OVERRIDES);
      if (other === undefined) {
        this.curatedOtherGroups.push({ title: GENERAL_OTHER_OVERRIDES, items: overrides });
      } else {
        other.items.push(...overrides);
      }
    }
  }

  private busyItems(): SettingItem[] {
    this.syncCuratedGroups();
    return this.curatedBusyItems;
  }

  private themeItems(): SettingItem[] {
    this.syncCuratedGroups();
    return this.curatedThemeItems;
  }

  /** 通用页首行「语言」的候选（宿主投影出 `locale.preference` 才有） */
  private languageItems(): SettingItem[] {
    this.syncCuratedGroups();
    return this.curatedLanguageItems;
  }

  /**
   * 把用户在这里选定的语言落到端侧，并交给系统作为「本应用语言」（此前桌面壳从不写这一笔，
   * 只有平板壳在写）。
   *
   * 资源在应用启动时按这个语言加载：进程内换语言改不动已构建的 `$r` 文案（真机实测：选完
   * 中文后导航仍是 English，重启才变），所以走资源的文字下次启动生效；随包八语字典由宿主
   * 那笔 `locale.preference` 写入驱动，会当场换——这也是为什么同一次切换里两半不同步。
   */
  private applyAppLanguage(locale: string): void {
    const context: common.Context | undefined = this.getUIContext().getHostContext();
    if (context === undefined) {
      return;
    }
    const resolved: string = locale === 'system' ? 'default' : locale;
    writeDesktopAppLanguage(context, resolved);
    applyDesktopAppLanguage(context, resolved);
  }

  private languageAvailable(): boolean {
    return hasDesktopLanguagePreference(this.languageItems());
  }

  /**
   * 通用页里**跟语言走**的几段文案（快捷键入口 + 外观 / 字体段）的语言。
   *
   * 与语言行的解析同源：宿主投影出 `locale.preference` 时按它的实时值解析
   * （`system` / 空值走系统语言顺序）；语言行没被投影出来时按系统语言解析，
   * 不猜、也不去读本地 prefs 之外的东西。
   *
   * 外观 / 字体段也用它：`$r('app.string.…')` 只按系统语言配置取资源，应用内
   * 切语言后不会变，所以那一段改读随包八语字典并接收这个实时结果。
   */
  private settingsLocale(): string {
    const items: SettingItem[] = this.languageItems();
    return desktopLanguageResolved(items.length > 0 ? items[0].textValue : 'system');
  }

  /** 链接行弹窗的来源令牌：Host/账号来源 + 通用页自己的可写权限。 */
  private linkSourceOwner(): string {
    return `${this.sourceOwner}|w:${this.writable ? '1' : '0'}`;
  }

  /**
   * 分组标题：其余分组直接用宿主命名空间名（英文标识，WebUI 也这么显示），
   * 只有「其他已修改项」是端侧自造的组，标题走资源，跟随应用语言。
   */
  private groupTitle(title: string): ResourceStr {
    return title === GENERAL_OTHER_OVERRIDES ?
      $r('app.string.desktop_settings_other_overrides') : title;
  }

  private otherGroups(): SettingGroup[] {
    this.syncCuratedGroups();
    return this.curatedOtherGroups;
  }

  private usesTranscriptRows(group: SettingGroup): boolean {
    return this.desktopShortcuts && group.title === 'ui-chat' && hasDesktopTranscriptPreferences(group.items);
  }

  /**
   * `ui-chat` 组里被显示分组卡 / 交互分组卡「接手」的单行（链接打开方式 / 性能与用量）。
   *
   * 整组被 `usesTranscriptRows` 排除出通用主循环后，这两个键如果不单独取出来就完全没有
   * 渲染路径。只有主循环真的排除了整组时才返回，避免与通用循环重复渲染。
   * 取自同一份 `otherGroups()` 策展视图，和主循环的行集保持一致。
   */
  private chatPreferenceItems(key: string): SettingItem[] {
    if (!this.desktopShortcuts) { return []; }
    const group: SettingGroup | undefined = this.otherGroups().find((candidate: SettingGroup): boolean =>
      this.usesTranscriptRows(candidate));
    if (group === undefined) { return []; }
    return group.items.filter((item: SettingItem): boolean => item.key === key);
  }

  /**
   * 分组 `ForEach` 的键。
   *
   * 组标题就是宿主命名空间（唯一），足够标识一组；此前对普通组用 `JSON.stringify(group)`
   * 会在**每次 build** 把整组（含每行的选项、说明片段）序列化一遍——这是每帧热路径上的
   * 纯开销。稳定键也让值写入只更新行的 `@Prop`，不重建整组、不打断焦点。
   */
  private generalGroupKey(group: SettingGroup): string {
    return group.title;
  }

  // 【ArkUI 约束】组件的 build() 只能有一个根节点 ⇒ 多段内容包进 Column
  build() {
    // R51 F01 GeneralSection.module.css:1-31（页根 padding 8 0 / 标题 18-28-500 / 组距 28），E2 D-H1 原纪律保留。
    Column({ space: 0 }) {
          Text($r('app.string.desktop_settings_general_title')).fontSize(Fs.TITLE_M).lineHeight(28).fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary')).width('100%').margin({ bottom: 10 }) // token-exempt: WebUI GeneralSection.module.css `.title` 18/28，行高与字号成对
          this.generalBlock()
          this.displayBlock()
          // 交互分组按随包顺序显示繁忙时发送、链接打开方式和快捷键。
          this.interactionBlock()
          /* 用量统计（docs/178）：桌面卡片同源数据，应用内也能看四档 token 用量；放在通用页末尾。 */
          SettingsUsage()
          // 非桌面设置：权限模式（官方 permission-presets 语义，设置页控制新会话默认；桌面模式见上方 DesktopPermissionDefault）
          if (!this.desktopShortcuts) {
            Column({ space: Sp.XS }) {
            Row({ space: Sp.XS }) {
              Text($r('app.string.desktop_settings_general_permission_mode_title'))
                .fontSize(Fs.BODY)
              Text(this.permissionDefaultPresent ? '设置' : '未报告')
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                .borderRadius(Radius.S)
                .backgroundColor($r('app.color.desktop_settings_badge_fill'))
            }
            .width('100%')
            if (this.permissionCurrent.length > 0) {
              Text(`当前会话：${permissionLabelOf(this.permissionCurrent, this.permissionOptions)}`)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
            }
            if (!this.permissionDefaultPresent) {
              Text(this.permissionCatalogLoaded
                ? '宿主没有报告 permission 设置命名空间；当前无法设置新会话默认权限。'
                : '尚未读取权限目录或宿主未提供 permission-presets 插件。')
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
              if (!this.permissionCatalogLoaded) {
                Text('重新读取权限目录')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.brand'))
                  .onClick(() => {
                    this.onRefreshPermissionCatalog();
                  })
              }
            } else {
              Text(`新会话默认：${permissionLabelOf(this.permissionDefaultPreset, this.permissionDefaultOptions)}`)
                .fontSize(Fs.SECONDARY)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
              if (!this.permissionDefaultWritable) {
                Text('该设置当前为只读（由部署基线或环境变量提供），不能在此修改。')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
              }
              if (this.permissionSaving) {
                Text('正在保存…')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
              }
              if (this.permissionError.length > 0) {
                Text(`保存失败：${this.permissionError}`)
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.alert'))
                  .width('100%')
              }
              if (this.pendingPreset.length > 0) {
                this.defaultPermissionConfirm()
              } else {
                ForEach(this.permissionDefaultOptions, (option: PermissionOption) => {
                  Column({ space: 2 }) {
                    Row({ space: Sp.S }) {
                      Text(permissionLabel(option.value, option.name))
                        .fontSize(Fs.SECONDARY)
                        .fontColor($r('sys.color.font_primary'))
                      if (option.value === this.permissionDefaultPreset) {
                        Text('当前')
                          .fontSize(Fs.CAPTION_XS)
                          .fontColor($r('sys.color.brand'))
                      }
                    }
                    .width('100%')
                    if (option.description.length > 0) {
                      Text(option.description)
                        .fontSize(Fs.CAPTION)
                        .fontColor($r('sys.color.font_tertiary'))
                        .width('100%')
                    }
                  }
                  .width('100%')
                  .padding(Sp.S)
                  .borderRadius(Radius.S)
                  .backgroundColor(option.value === this.permissionDefaultPreset
                    ? $r('sys.color.background_primary')
                    : $r('sys.color.background_secondary'))
                  .opacity(this.permissionDefaultWritable && !this.permissionSaving ? 1 : 0.5)
                  .onClick(() => {
                    if (!this.permissionDefaultWritable || this.permissionSaving) {
                      return;
                    }
                    if (permissionNeedsConfirm(option.value)) {
                      this.pendingPreset = option.value;
                      this.pendingAck = false;
                      return;
                    }
                    this.onSetDefaultPermission(option.value);
                  })
                }, (option: PermissionOption) => option.value)
              }
              if (this.permissionDefaultOptions.length === 0) {
                Text('宿主没有给出可设置的默认权限选项。')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
              }
            }
          }
          .width('100%')
          .padding({ top: 16, bottom: 16 })
          }

          ForEach(this.otherGroups().filter((group: SettingGroup): boolean => !this.usesTranscriptRows(group)),
            (group: SettingGroup) => {
            // 分组节奏：`Column({space:10})` = 标题 + 卡片（组内 gap 10）；标题留在卡片之上。
            Column({ space: 10 }) {
              Text(this.groupTitle(group.title))
                .fontSize(Fs.COMPACT)
                .lineHeight(22) // token-exempt: 分组标题行高 22（WebUI GeneralSection.module.css:34 `.groupTitle{line-height:22px}`）
                .fontWeight(FontWeight.Medium)
                .fontColor($r('sys.color.font_primary'))
                .width('100%')
              /*
               * 卡片壳（随包 WebUI `.card`：GeneralSection.module.css:26-31）：
               * `padding:0 16px` / `0.5px` settings-card-stroke(=border-l4) / radius-xl(20) /
               * settings-card-fill(=bg-layer-2)。行分隔由 SettingRow 的 divider 决定，末行无分隔。
               *
               * 性能（R3）：本 ForEach 已用 `!usesTranscriptRows(group)` 预过滤 ⇒ 组内行就是
               * `otherGroups()` 策展后的 `group.items`；直接读它，避免每行再重算一遍。
               */
              Column() {
                ForEach(group.items, (item: SettingItem, index: number) => {
                    SettingRow({
                      item: item,
                      divider: index < group.items.length - 1,
                      desktopBusySend: this.desktopShortcuts,
                      /*
                       * 这两个键在 WebUI 里走 PreferenceRow（标题 14/22、说明 12/18、行内 16/16、
                       * 36 高选择器），不是 settings-form 的 fields 行；其余键保持原行级样式。
                       */
                      preferenceRow: item.key === 'ui-chat.linkOpening' || item.key === 'ui-chat.performanceUsage',
                      /*
                       * 应用内语言实时值：只给链接打开方式这一行，与外观段同源，
                       * 切语言后立即换文案；其余行仍走既有中文措辞（默认 zh）。
                       */
                      locale: item.key === 'ui-chat.linkOpening' ? this.settingsLocale() : 'zh',
                      sourceOwner: item.key === 'ui-chat.linkOpening' ? this.linkSourceOwner() : '',
                      onToggleSetting: (key: string, value: boolean) => {
                        this.onToggleSetting(key, value);
                      },
                      onPickChoice: (key: string, current: string, selection?: string) => {
                        this.onPickChoice(key, current, selection);
                      },
                      onEditText: (it: SettingItem) => {
                        this.onEditText(it);
                      },
                      onEditStruct: (it: SettingItem) => {
                        this.onEditStruct(it);
                      },
                      onResetSetting: (key: string) => {
                        this.onResetSetting(key);
                      }
                    })
                }, (item: SettingItem): string => item.key)
              }
              .width('100%')
              .padding({ left: 16, right: 16 })
              .borderWidth(DESKTOP_HAIRLINE_BORDER)
              .borderColor($r('app.color.desktop_hairline_l4'))
              .borderRadius(Radius.XL)
              .backgroundColor($r('app.color.desktop_surface_layer2'))
            }
            .width('100%')
            .margin({ top: 14, bottom: 14 })
          }, (group: SettingGroup): string => this.generalGroupKey(group))

          // The stock data group stays native even when no third-party extension surface is mounted.
          this.dataBlock()
          if (this.desktopShortcuts && desktopNativePluginTarget(this.desktopPluginSurfaceUrl).length > 0) {
            if (this.generalExtensionsRequested) {
              DesktopNativePluginSurface({
                launchUrl: this.desktopPluginSurfaceUrl,
                mode: DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS,
                compact: this.desktopPluginSurfaceCompact,
                poolParked: this.pluginPoolParked,
                generalInline: true
              }).width('100%')
            } else {
              // 与扩展面未测量时的 1vp 高度一致。首次进入视口才创建 Web，滚回顶部不重复加载。
              Column().width('100%').height(1).focusable(false)
                .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
                .onVisibleAreaChange([0.01], (visible: boolean): void => {
                  this.extensionVisibility(visible);
                })
            }
          }
          this.diagnosticsEntry()
          if (this.desktopShortcuts && (this.appVersion || this.localCoreVersion)) { this.VersionReadouts() }
    }
    .width('100%')
    .padding({ top: 8, bottom: 8 })
  }

  @Builder
  private VersionReadouts() {
    Column({ space: 4 }) {
      if (this.appVersion) {
        Text($r('app.string.desktop_general_app_version', this.appVersion)).key('desktopGeneralAppVersion')
          .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary')).width('100%')
      }
      if (this.localCoreVersion) {
        Text($r('app.string.desktop_general_core_version', this.localCoreVersion)).key('desktopGeneralCoreVersion')
          .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 16, bottom: 16 })
  }

  /** settings.general.item 注册顺序为语言 0、外观 10、字号 11。 */
  @Builder
  private generalBlock() {
    if (this.languageAvailable() || this.themeItems().length > 0) {
      Column({ space: 10 }) {
        Text($r('app.string.desktop_settings_general_group_title'))
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).width('100%')
        Column() {
          if (this.languageAvailable()) {
            DesktopLanguagePreference({ item: this.languageItems()[0], localeSourceUrl: this.localeSourceUrl, localeRouteUrl: this.localeRouteUrl,
              divider: this.themeItems().length > 0, rowGutter: this.rowGutter,
              onPickChoice: (key: string, current: string, selection: string): void => {
                this.onPickChoice(key, current, selection);
                if (isDesktopLanguagePreference(key) && selection.length > 0) {
                  this.applyAppLanguage(selection);
                }
              }, onResetSetting: this.onResetSetting })
          }
          if (this.themeItems().length > 0) {
            DesktopThemeSettings({ items: this.themeItems(), locale: this.settingsLocale(), rowGutter: this.rowGutter })
          }
        }
        .width('100%').padding({ left: 16, right: 16 })
        .borderWidth(DESKTOP_HAIRLINE_BORDER)
        .borderColor($r('app.color.desktop_hairline_l4'))
        .borderRadius(Radius.XL)
        .backgroundColor($r('app.color.desktop_surface_layer2'))
      }
      .width('100%').margin({ top: 14, bottom: 14 })
    }
  }

  private displayGroupVisible(): boolean {
    return (this.desktopShortcuts && this.permissionServed) || this.displayRowAfterPermission();
  }

  /**
   * 显示分组默认权限之后的可见项（工作步骤三行 / Show coding view / 性能与用量）。
   * WebUI 的空分组（`GeneralSection.module.css:42-47`）不渲染标题与卡片。
   */
  private displayRowAfterPermission(): boolean {
    if (this.otherGroups().some((group: SettingGroup): boolean => this.usesTranscriptRows(group))) { return true; }
    return this.displayRowAfterTranscript();
  }

  /** 显示分组里工作步骤三行之后是否还有行（有则工作步骤末行保留 border-l2 分隔）。 */
  private displayRowAfterTranscript(): boolean {
    return (this.desktopShortcuts && this.recommendationDocument !== undefined) || this.displayRowAfterRecommendations();
  }

  private displayRowAfterRecommendations(): boolean {
    return this.codingTools.available || this.displayRowAfterCodingTools();
  }

  /** 显示分组里 Show coding view 之后是否还有行（有则它保留 border-l2 分隔）。 */
  private displayRowAfterCodingTools(): boolean {
    return this.previewVisible() || this.chatPreferenceItems('ui-chat.performanceUsage').length > 0;
  }

  private previewVisible(): boolean {
    return this.desktopShortcuts && this.previewDocument !== undefined;
  }

  /** 会话偏好按 rc.4 注册顺序共用一张卡，末行不画底线。
   * 依次为权限 0、工作步骤 12、个性化推荐 13、开发工具 15、性能与用量 30、新版文件预览 35。
   */
  @Builder
  private displayBlock() {
    if (this.displayGroupVisible()) {
      Column() {
        Column({ space: 10 }) {
          Text($r('app.string.desktop_settings_chat_group_title'))
            .fontSize(Fs.COMPACT)
            .lineHeight(22) // token-exempt: 分组标题行高 22（WebUI GeneralSection.module.css:34 `.groupTitle{line-height:22px}`）
            .fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary'))
            .width('100%')
          Column() {
            if (this.desktopShortcuts && this.permissionServed) {
              DesktopPermissionDefault({ view: this.permissionView, writable: this.writable, loading: this.permissionLoading,
                saving: this.desktopPermissionSaving, problem: this.permissionProblem, divider: this.displayRowAfterPermission(), rowGutter: this.rowGutter,
                onSelect: (id: string, acknowledged: boolean): void => { this.savePermission(id, acknowledged); } })
            }
            ForEach(this.otherGroups().filter((group: SettingGroup): boolean => this.usesTranscriptRows(group)),
              (group: SettingGroup) => {
                /*
                 * 工作步骤三行是显示分组里的一个注册项（`transcript-view`）。注册项内部只有末行
                 * 不带底线（`DesktopTranscriptPreferences` 已按 `hasLaterControl` 处理）；当卡片里
                 * 还有后续注册项时，由外层补回这一条 0.5 `border-l2`（`GeneralSection.module.css:47-49`）。
                 */
                Column() {
                  DesktopTranscriptPreferences({ items: group.items, rowGutter: this.rowGutter, onPickChoice: this.onPickChoice })
                }
                .width('100%')
                .border({ width: { bottom: this.displayRowAfterTranscript() ? 0.5 : 0 },
                  color: $r('app.color.desktop_hairline_l2') })
              }, (group: SettingGroup): string => this.generalGroupKey(group))
            if (this.desktopShortcuts && this.recommendationDocument !== undefined) {
              DesktopRecommendationPreference({
                checked: getBoolean(this.recommendationDocument.value, 'enabled') === true,
                divider: this.displayRowAfterRecommendations(),
                controlAvailable: this.writable && !this.recommendationSaving, saveError: this.recommendationFailed,
                toggleEpoch: this.recommendationToggleEpoch, onChoose: (enabled: boolean): void => {
                  this.saveRecommendations(enabled);
                }
              })
            }
            if (this.codingTools.available) { this.codingToolsRow() }
            // 性能与用量（display order 30）排在 Show coding view（order 15）之后。
            this.chatPreferenceRow('ui-chat.performanceUsage')
            if (this.previewVisible()) { this.previewRow() }
          }
          .width('100%')
          .padding({ left: 16, right: 16 })
          .borderWidth(DESKTOP_HAIRLINE_BORDER)
          .borderColor($r('app.color.desktop_hairline_l4'))
          .borderRadius(Radius.XL)
          .backgroundColor($r('app.color.desktop_surface_layer2'))
        }
        .width('100%')
        .margin({ top: 14, bottom: 14 })
      }
      .width('100%')
    }
  }

  /** 繁忙时发送（0）、链接打开方式（10）、快捷键（20）。 */
  @Builder
  private interactionBlock() {
    if (this.chatPreferenceItems('ui-chat.linkOpening').length > 0 || this.desktopShortcuts) {
      Column({ space: 10 }) {
        Text($r('app.string.desktop_settings_interaction_group_title'))
          .fontSize(Fs.COMPACT)
          .lineHeight(22) // token-exempt: 分组标题行高 22（WebUI GeneralSection.module.css:34 `.groupTitle{line-height:22px}`）
          .fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary'))
          .width('100%')
        Column() {
          ForEach(this.busyItems(), (item: SettingItem) => {
            SettingRow({
              item: item,
              divider: true,
              desktopBusySend: true,
              sourceOwner: this.linkSourceOwner(),
              onPickChoice: (key: string, current: string, selection?: string): void => {
                this.onPickChoice(key, current, selection);
              }
            })
          }, (item: SettingItem): string => item.key)
          ForEach(this.chatPreferenceItems('ui-chat.linkOpening'), (item: SettingItem) => {
            SettingRow({
              item: item,
              divider: this.desktopShortcuts,
              desktopBusySend: this.desktopShortcuts,
              preferenceRow: true,
              locale: this.settingsLocale(),
              sourceOwner: this.linkSourceOwner(),
              onToggleSetting: (changedKey: string, value: boolean): void => {
                this.onToggleSetting(changedKey, value);
              },
              onPickChoice: (changedKey: string, current: string, selection?: string): void => {
                this.onPickChoice(changedKey, current, selection);
              },
              onEditText: (changedItem: SettingItem): void => {
                this.onEditText(changedItem);
              },
              onEditStruct: (changedItem: SettingItem): void => {
                this.onEditStruct(changedItem);
              },
              onResetSetting: (changedKey: string): void => {
                this.onResetSetting(changedKey);
              }
            })
          }, (item: SettingItem): string => item.key)
          if (this.desktopShortcuts) {
            /*
             * 快捷键行是交互卡片末行：WebUI `GeneralSection.module.css:54-57` 去掉卡内最后
             * 一行的底边，故 `divider: false`（非交互卡调用点保持组件默认 true）。
             */
            DesktopShortcutSettingsRow({ locale: this.settingsLocale(), divider: false, onOpen: this.onOpenShortcuts })
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16 })
        .borderWidth(DESKTOP_HAIRLINE_BORDER)
        .borderColor($r('app.color.desktop_hairline_l4'))
        .borderRadius(Radius.XL)
        .backgroundColor($r('app.color.desktop_surface_layer2'))
      }
      .width('100%')
      .margin({ top: 14, bottom: 14 })
    }
  }

  /**
   * `ui-chat` 组里不属于工作步骤三行、也不属于交互分组的行（性能与用量）。
   *
   * 由 `displayBlock()` 的显示分组卡片调用：WebUI 把它注册到
   * `settings.general.group.display`（order 30，`dsh-client-ui-chat/src/client/apply.ts:202-211`），
   * 与工作步骤三行、Show coding view 同属同一张 `.card`，自身不再套卡壳/标题。当后面还有新版文件预览时保留分隔线，
   * 否则不画底边（`GeneralSection.module.css:54-57`）；行级样式由 `SettingRow` 的
   * `preferenceRow` 变体落成 PreferenceRow 度量。
   */
  @Builder
  private chatPreferenceRow(key: string) {
    if (this.chatPreferenceItems(key).length > 0) {
      Column() {
        ForEach(this.chatPreferenceItems(key), (item: SettingItem) => {
          SettingRow({
            item: item,
            divider: this.previewVisible(),
            desktopBusySend: this.desktopShortcuts,
            preferenceRow: true,
            locale: key === 'ui-chat.linkOpening' ? this.settingsLocale() : 'zh',
            sourceOwner: key === 'ui-chat.linkOpening' ? this.linkSourceOwner() : '',
            onToggleSetting: (changedKey: string, value: boolean) => {
              this.onToggleSetting(changedKey, value);
            },
            onPickChoice: (changedKey: string, current: string, selection?: string) => {
              this.onPickChoice(changedKey, current, selection);
            },
            onEditText: (changedItem: SettingItem) => {
              this.onEditText(changedItem);
            },
            onEditStruct: (changedItem: SettingItem) => {
              this.onEditStruct(changedItem);
            },
            onResetSetting: (changedKey: string) => {
              this.onResetSetting(changedKey);
            }
          })
        }, (item: SettingItem): string => item.key)
      }
      .width('100%')
    }
  }

  private previewErrorDescription(): string {
    if (!this.previewFailed) { return ''; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_general_preview_error').id) ?? '';
  }

  @Builder
  private previewRow() {
    Row({ space: Sp.XL }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_general_preview_title')).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)
        if (this.previewFailed) {
          Text($r('app.string.desktop_general_preview_error')).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      ForEach([this.previewToggleEpoch], (epoch: number): void => {
        Toggle({ type: ToggleType.Switch, isOn: getBoolean(this.previewDocument?.value, 'newFilePreview') === true })
          .systemMaterial(controlMaterial())
          .width(36).height(20).hoverEffect(HoverEffect.None)
          .borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)
          .selectedColor($r('app.color.desktop_action_fill')).switchStyle(desktopGeneralSwitchStyle(getBoolean(this.previewDocument?.value, 'newFilePreview') === true))
          .key('desktopNewFilePreview').accessibilityText($r('app.string.desktop_general_preview_title'))
          .accessibilityDescription(this.previewErrorDescription())
          .enabled(this.writable && !this.previewSaving && !this.pluginPoolParked)
          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
          .onChange((enabled: boolean): void => {
            if (epoch === this.previewToggleEpoch) { this.savePreview(enabled); }
          })
      }, (epoch: number): string => epoch.toString())
    }.width('100%').padding({ top: 16, bottom: 16 })
  }

  /**
   * 显示分组内的 Show coding view 行（WebUI `settings.general.group.display.item` id
   * `developer-tools`，order 15；`DeveloperToolsRow.module.css:1-20 .row`：
   * gap 24 / padding 16 0 / 非末行 0.5 `border-l2`；标题 14/20、说明 12/18 secondary）。
   * 与工作步骤三行、性能与用量同卡：不再带独立面板底与圆角。
   */
  @Builder
  private codingToolsRow() {
    Row({ space: Sp.XL }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_coding_tools_title')).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: WebUI DeveloperToolsRow.module.css:11 `.title{line-height:20px}`
          .width('100%')
        Text($r('app.string.desktop_coding_tools_description')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI DeveloperToolsRow.module.css:17 `.description{line-height:18px}`
          .fontColor($r('sys.color.font_secondary')).width('100%')
        if (this.codingTools.error.length > 0) {
          Text($r('app.string.desktop_coding_tools_save_failed')).key('desktopCodingToolsError')
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Toggle({ type: ToggleType.Switch, isOn: this.codingTools.enabled }).systemMaterial(controlMaterial())
          .width(36).height(20).hoverEffect(HoverEffect.None)
          .borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)
          .selectedColor($r('app.color.desktop_action_fill')).switchStyle(desktopGeneralSwitchStyle(this.codingTools.enabled))
        .key('desktopCodingToolsSwitch').enabled(this.codingTools.writable && !this.codingTools.busy)
        .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_coding_tools_title'))
        .accessibilityDescription($r('app.string.desktop_coding_tools_description'))
        .onChange((enabled: boolean): void => {
          if (this.codingTools.writable && !this.codingTools.busy && enabled !== this.codingTools.enabled) {
            this.onCodingToolsChange(enabled);
          }
        })
    }.key('desktopCodingToolsRow').width('100%').padding({ top: 16, bottom: 16 })
      .border({ width: { bottom: this.displayRowAfterCodingTools() ? 0.5 : 0 },
        color: $r('app.color.desktop_hairline_l2') })
  }

  /** 风险默认权限的确认（与官方 PermissionRow 一致：勾选风险确认后才可启用） */
  @Builder
  defaultPermissionConfirm() {
    Column({ space: Sp.S }) {
      Text(permissionConfirmCopy(this.pendingPreset).title)
        .fontSize(Fs.BODY)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      Text(permissionConfirmCopy(this.pendingPreset).description)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')
      Row({ space: Sp.XS }) {
        ImmersiveCheckbox({
          checked: this.pendingAck,
          onChange: (checked: boolean): void => {
            this.pendingAck = checked;
          }
        })
        Text(permissionConfirmCopy(this.pendingPreset).ack)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
      }
      .width('100%')
      Row({ space: Sp.S }) {
        Text(permissionConfirmCopy(this.pendingPreset).cancel)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.brand'))
          .onClick(() => {
            this.pendingPreset = '';
            this.pendingAck = false;
          })
        Blank()
        Text(permissionConfirmCopy(this.pendingPreset).enable)
          .fontSize(Fs.SECONDARY)
          .fontColor(this.pendingAck ? $r('sys.color.alert') : $r('sys.color.font_tertiary'))
          .enabled(this.pendingAck)
          .onClick(() => {
            if (!this.pendingAck) {
              return;
            }
            const preset: string = this.pendingPreset;
            this.pendingPreset = '';
            this.pendingAck = false;
            this.onSetDefaultPermission(preset);
          })
      }
      .width('100%')
    }
    .width('100%')
  }

  @Builder
  diagnosticsEntry() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: Sp.S }) {
        Image($r('app.media.dsh_account_notice')).width(16).height(16)   // token-exempt: 行内图标尺寸（搬迁不改视觉）

          .accessibilityLevel('no')
        Column({ space: 2 }) {
          // 原「连接诊断」与「POC 协议验证」合并（E96）：它们都在回答"这台设备上的核心通不通"，
          // 一个给结论、一个给逐步证据；进同一个页面就能从结论下钻到证据。
          Text($r('app.string.desktop_general_diagnostics_title'))
            .fontSize(Fs.BODY)
            .width('100%')
          Text($r('app.string.desktop_general_diagnostics_description'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
        .layoutWeight(1)
        Text($r('app.string.desktop_general_diagnostics_action'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('app.color.desktop_state_business_primary'))
      }
      .width('100%')
    }
    .id('desktopGeneralDiagnostics')
    .key('desktopGeneralDiagnostics')
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('app.color.desktop_settings_panel'))
    .accessibilityText($r('app.string.desktop_general_diagnostics_title'))
    .accessibilityDescription($r('app.string.desktop_general_diagnostics_description'))
    .onClick(() => {
      this.onOpenDiagnostics();
    })
  }

  private observeImport(): void {
    const owner = this.settingsHost;
    if (!owner?.observeImport || !owner.openImport) { return; }
    const generation = ++this.importGeneration;
    const current = (): boolean => this.active && this.desktopShortcuts && this.settingsHost === owner &&
      generation === this.importGeneration;
    const stop = owner.observeImport((visible: boolean): void => {
      if (!current()) { return; }
      if (visible === true) {
        if (this.importVisit === 0) { this.importVisit = ++this.importSerial; }
      } else {
        this.importVisit = 0;
        this.importHovered = false;
      }
    });
    if (!current()) { stop(); return; }
    this.stopImport = stop;
  }

  private releaseImport(): void {
    this.importGeneration++;
    this.stopImport?.();
    this.stopImport = undefined;
    this.importVisit = 0;
    this.importHovered = false;
  }

  private importAction(visit: number, source: string): () => void {
    const owner = this.settingsHost;
    return (): void => {
      if (!this.active || !this.desktopShortcuts || !owner || owner !== this.settingsHost ||
        source !== this.sourceOwner || visit === 0 || visit !== this.importVisit) { return; }
      owner.openImport?.();
    };
  }

  // rc.4 settings.general.group.data.item orders 90 and 92. Only a non-final row has a divider.
  @Builder
  private dataBlock() {
    if (this.desktopShortcuts && (this.uploadDocument !== undefined || this.importVisit > 0)) {
      Column({ space: 10 }) {
        Text($r('app.string.desktop_settings_data_group_title'))
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary')).width('100%')
        Column() {
          if (this.uploadDocument !== undefined) {
            this.UploadPreference()
            if (this.importVisit > 0) {
              Divider().strokeWidth(DESKTOP_HAIRLINE_BORDER).color($r('app.color.desktop_hairline_l2'))
            }
          }
          if (this.importVisit > 0) { this.ImportPreference() }
        }
        .width('100%').padding({ left: 16, right: 16 })
        .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))
        .borderRadius(Radius.XL).backgroundColor($r('app.color.desktop_surface_layer2'))
      }
      .width('100%').margin({ top: 14, bottom: 14 })
    }
  }

  @Builder
  private ImportPreference() {
    Row({ space: 24 }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_session_import_title')).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).width('100%')
          .fontColor($r('app.color.desktop_surface_label_primary'))
        Text($r('app.string.desktop_session_import_description')).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).width('100%')
          .fontColor($r('sys.color.font_secondary'))
      }.layoutWeight(1)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text($r('app.string.desktop_session_import_action')).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE)
          .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
      }.id('desktopSessionImport').height(36).constraintSize({ minWidth: 58 })
        .fontSize(Fs.SECONDARY).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .systemMaterial(this.importMaterial).stateEffect(false).hoverEffect(HoverEffect.None)
        .backgroundColor(this.importHovered ? $r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill'))
        .onHover((hovered: boolean): void => { this.importHovered = hovered; })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_session_import_title'))
        .accessibilityDescription($r('app.string.desktop_session_import_description'))
        .onClick(this.importAction(this.importVisit, this.sourceOwner))
    }.width('100%').padding({ top: 16, bottom: 16 })
  }
}
