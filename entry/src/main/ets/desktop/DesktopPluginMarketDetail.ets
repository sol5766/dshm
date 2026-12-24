import { LengthMetrics } from '@kit.ArkUI';
import { i18n } from '@kit.LocalizationKit';
import { getArray, getBoolean, getNumber, getRecord, getString, parseJson } from 'connection';
import type { PluginDetailFile, RpcCancellation, RpcResult } from 'connection';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { DesktopHostActions, desktopLocalizedText } from './DesktopHostActions';
import type { DesktopPluginDetailImageLoader } from './DesktopHostActions';
import { DesktopMarketFactRow } from './DesktopMarketFactRow';
import { DesktopPluginArtwork, desktopPluginIcon } from './DesktopPluginArtwork';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Lh, Radius } from 'appstate';

export const DESKTOP_MARKET_DETAIL_BACK_ID: string = 'desktopPluginMarketDetailBack';

interface DesktopMarketDetailVersion {
  version: string;
  spec: string;
  registry: string;
  source?: Object;
  compatible: boolean;
  exempted: boolean;
  runtime: string;
  requiredRuntime: string;
  /** Every `compatibility.requirements` value joined with a space (WebUI `incompatible` `{range}`). */
  range: string;
  update: boolean;
  publishTimestamp: number;
}

/**
 * `compatibility.requirements` values joined with a space (WebUI `incompatible` `{range}`).
 * The Host protocol currently defines this record as keyed only by `engines.dsh` (`dsh-plugin-market/src/types.ts:65`).
 */
function marketRequirementsRange(compatibility: Object | undefined): string {
  return getString(getRecord(compatibility, 'requirements'), 'engines.dsh') ?? '';
}

function marketVersions(entry?: Object): DesktopMarketDetailVersion[] {
  const versions: DesktopMarketDetailVersion[] = [];
  const seen = new Set<string>();
  for (const row of getArray(entry, 'versions') ?? []) {
    const version = getString(row, 'version') ?? '';
    if (!version || seen.has(version)) { continue; }
    seen.add(version);
    const install = getRecord(row, 'install');
    const compatibility = getRecord(row, 'compatibility');
    versions.push({ version: version, spec: getString(install, 'spec') ?? '', registry: getString(install, 'registry') ?? '',
      source: getRecord(row, 'source'), compatible: getBoolean(compatibility, 'compatible') === true,
      exempted: getBoolean(compatibility, 'exempted') === true, runtime: getString(compatibility, 'runtimeVersion') ?? '',
      requiredRuntime: getString(getRecord(compatibility, 'requirements'), 'engines.dsh') ?? '',
      range: marketRequirementsRange(compatibility),
      update: getBoolean(row, 'update') === true, publishTimestamp: getNumber(row, 'publishTimestamp') ?? 0 });
  }
  return versions;
}

function marketInstallable(version: DesktopMarketDetailVersion): boolean {
  return !!version.spec && (version.compatible || version.exempted);
}

/** WebUI `prerelease`（DiscoverSection.tsx:64-66）：去掉 build 元数据后含 `-` 即预发布。 */
function marketPrerelease(version: string): boolean {
  return version.split('+')[0].includes('-');
}

export interface DesktopMarketUpdateVersion {
  version: string;
  spec: string;
}

function marketPresentedVersion(entry: Object | undefined,
  versions: DesktopMarketDetailVersion[]): DesktopMarketDetailVersion | undefined {
  const preferred = getString(entry, 'defaultVersion');
  return versions.find((row: DesktopMarketDetailVersion): boolean => row.version === preferred) ?? versions[0];
}

function marketUpdateCandidate(row?: Object): DesktopMarketUpdateVersion | undefined {
  if (getBoolean(row, 'update') !== true) { return undefined; }
  const compatibility = getRecord(row, 'compatibility');
  if (getBoolean(compatibility, 'compatible') !== true && getBoolean(compatibility, 'exempted') !== true) { return undefined; }
  const version = getString(row, 'version');
  const spec = getString(getRecord(row, 'install'), 'spec');
  return version && spec ? { version: version, spec: spec } : undefined;
}

export function desktopMarketUpdateVersion(entry: Object | undefined, version: string): DesktopMarketUpdateVersion | undefined {
  return marketUpdateCandidate(getArray(entry, 'versions')?.find((row: Object): boolean => getString(row, 'version') === version));
}

export function desktopMarketPrimaryUpdate(entry?: Object): DesktopMarketUpdateVersion | undefined {
  const versions = getArray(entry, 'versions') ?? [];
  const preferred = getString(entry, 'defaultVersion');
  const presented = versions.find((row: Object): boolean => getString(row, 'version') === preferred) ?? versions[0];
  const target = marketUpdateCandidate(presented);
  if (target !== undefined) { return target; }
  for (const row of versions) {
    const candidate = marketUpdateCandidate(row);
    if (candidate !== undefined && !candidate.version.split('+')[0].includes('-')) { return candidate; }
  }
  return undefined;
}

export function desktopMarketInstalled(entry?: Object): boolean {
  const status = getString(getRecord(entry, 'installation'), 'status');
  return status === 'installed' || status === 'update-available' || status === 'different-version' || status === 'provided';
}

/** The version the market card shows and installs by default (WebUI DiscoverSection.tsx:86 presentedVersion). */
export function desktopMarketPresentedVersion(entry?: Object): string {
  return marketPresentedVersion(entry, marketVersions(entry))?.version ?? '';
}

// DiscoverSection.module.css 的面包屑只换前景，Button.module.css 仅 ghost 按下时切换底色。
@Observed
class MarketDetailPointer {
  private hovered: string = '';
  private pressed: string = '';

  hover(key: string, entered: boolean): void {
    if (entered) {
      this.hovered = key;
    } else {
      if (this.hovered === key) { this.hovered = ''; }
      if (this.pressed === key) { this.pressed = ''; }
    }
  }

  touch(key: string, type: TouchType): void {
    if (type === TouchType.Down) {
      this.pressed = key;
    } else if ((type === TouchType.Up || type === TouchType.Cancel) && this.pressed === key) {
      this.pressed = '';
    }
  }

  fill(key: string, enabled: boolean): ResourceColor {
    if (!enabled) { return Color.Transparent; }
    if (this.pressed === key) { return $r('app.color.desktop_surface_active'); }
    return this.hovered === key ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  crumbInk(): ResourceColor {
    return this.hovered === 'back' ? $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary');
  }
}

@Component
export struct DesktopMarketInstalledAction {
  @Prop entry?: Object = undefined;
  @Prop title: string = '';
  @Prop installedKey: string = '';
  @Prop updateKey: string = '';
  @Prop installKey: string = '';
  @Prop canOpen: boolean = false;
  @Prop canUpdate: boolean = false;
  /** 详情页头部：未安装时显示 WebUI EntryAction 的「安装」outline 按钮（卡片列表仍走版本选择器）。 */
  @Prop showInstall: boolean = false;
  @Prop installEnabled: boolean = true;
  onOpenInstalled: () => void = (): void => {};
  onUpdate: (version: string, spec: string) => void = (_version: string, _spec: string): void => {};
  onInstall: () => void = (): void => {};

  @State private pointer: MarketDetailPointer = new MarketDetailPointer();
  @State private hintOpen: boolean = false;

  private label(): Resource {
    const status = getString(getRecord(this.entry, 'installation'), 'status');
    if (status === 'provided') { return $r('app.string.desktop_plugin_discover_provided'); }
    if (status === 'update-available') { return $r('app.string.desktop_plugin_discover_update_available'); }
    return $r('app.string.desktop_plugin_versions_installed_tag');
  }

  private statusKind(): string {
    return getString(getRecord(this.entry, 'installation'), 'status') ?? 'not-installed';
  }

  private presentedVersion(): DesktopMarketDetailVersion | undefined {
    return marketPresentedVersion(this.entry, marketVersions(this.entry));
  }

  private canInstallPresented(): boolean {
    const version = this.presentedVersion();
    return version !== undefined && marketInstallable(version);
  }

  @Builder
  private BlockedHint() {
    Text($r('app.string.desktop_plugin_market_no_compatible', this.presentedVersion()?.runtime ?? ''))
      .key(this.installKey + 'Hint').fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_surface_label_primary')) // token-exempt: WebUI parity lineHeight
      .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.composer_selector_fill'))
  }

  @Builder
  private PrimaryAction(target: DesktopMarketUpdateVersion | undefined) {
    if (target !== undefined) {
      // WebUI EntryAction > UpdateAction：outline sm（DiscoverSection.tsx:107-119）。
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text($r('app.string.desktop_plugin_maintenance_update_action')).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_primary'))
      }.key(this.updateKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 }).enabled(this.canUpdate)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        .accessibilityText($r('app.string.desktop_plugin_discover_update_title', this.title, target.version))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .backgroundColor(this.pointer.fill('update', this.canUpdate))
        .opacity(this.canUpdate ? 1 : 0.4)
        .stateEffect(false).hoverEffect(HoverEffect.None)
        .onHover((entered: boolean): void => { this.pointer.hover('update', entered); })
        .onDisAppear((): void => { this.pointer.hover('update', false); })
        .onClick((): void => { if (this.canUpdate) { this.onUpdate(target.version, target.spec); } }).type(ButtonType.Normal).fontSize(Fs.CAPTION)
    } else if (this.statusKind() !== 'not-installed') {
      // WebUI EntryAction > ghost 状态钮（已安装 / 有新版本 / 随 DSH 提供）。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text(this.label()).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_primary'))
      }.key(this.installedKey).height(28).borderRadius(Radius.S).enabled(this.canOpen)
        .accessibilityText($r('app.string.desktop_plugin_discover_view_installed', this.title))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .padding({ left: 10, right: 10 })
        .backgroundColor(this.pointer.fill('installed', this.canOpen))
        .opacity(this.canOpen ? 1 : 0.4)
        .stateEffect(false).hoverEffect(HoverEffect.None)
        .onHover((entered: boolean): void => { this.pointer.hover('installed', entered); })
        .onTouch((event: TouchEvent): void => { this.pointer.touch('installed', event.type); })
        .onDisAppear((): void => { this.pointer.hover('installed', false); })
        .onClick(this.onOpenInstalled).fontSize(Fs.CAPTION)
    } else if (this.showInstall) {
      // WebUI EntryAction：未安装时显示「安装」outline；不兼容且无豁免时禁用并在无障碍名给出原因。
      if (this.canInstallPresented()) {
        Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key(this.installKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 })
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(this.installEnabled)
          .accessibilityText($r('app.string.desktop_plugin_market_entry_install_title', this.title))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .fontColor($r('app.color.desktop_surface_label_primary'))
          .backgroundColor(this.pointer.fill('install', this.installEnabled))
          .opacity(this.installEnabled ? 1 : 0.4)
          .stateEffect(false).hoverEffect(HoverEffect.None)
          .onHover((entered: boolean): void => { this.pointer.hover('install', entered); })
          .onDisAppear((): void => { this.pointer.hover('install', false); })
          .onClick((): void => { if (this.installEnabled) { this.onInstall(); } }).fontSize(Fs.CAPTION)
      } else {
        // WebUI DiscoverSection.tsx:139-147：不兼容且无豁免时 outline sm 禁用「安装」，
        // 禁用按钮不接收鼠标事件，由外层 Row 触发不兼容说明。
        Row() {
          Button($r('app.string.desktop_market_confirm_install'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key(this.installKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 })
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(false)
            .accessibilityText($r('app.string.desktop_plugin_market_no_compatible',
            this.presentedVersion()?.runtime ?? ''))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .fontColor($r('app.color.desktop_surface_label_primary')).fontSize(Fs.CAPTION)
            .opacity(0.5).backgroundColor(this.pointer.fill('blocked', true)).stateEffect(false).hoverEffect(HoverEffect.None)
        }.onHover((hovered: boolean): void => { this.hoverBlocked(hovered); })
          .onDisAppear((): void => { this.hoverBlocked(false); })
          .bindPopup(this.hintOpen, {
            builder: (): void => { this.BlockedHint(); }, placement: Placement.Bottom, enableArrow: true,
            autoCancel: false, focusable: false, mask: false
          })
      }
    }
  }

  private hintTimer: number = -1;

  private hoverBlocked(inside: boolean): void {
    this.pointer.hover('blocked', inside);
    if (this.hintTimer !== -1) { clearTimeout(this.hintTimer); this.hintTimer = -1; }
    if (!inside) { this.hintOpen = false; return; }
    // DiscoverSection 的 aria-disabled 保留悬停底色，说明延时 300ms。
    this.hintTimer = setTimeout((): void => {
      this.hintTimer = -1;
      this.hintOpen = true;
    }, 300);
  }

  build() {
    Row() {
      this.PrimaryAction(desktopMarketPrimaryUpdate(this.entry))
    }
  }
}

@Component
export struct DesktopPluginMarketDetail {
  host?: DesktopHostActions;
  @Prop @Watch('documentChanged') source: string = '';
  @Prop @Watch('documentChanged') entry?: Object = undefined;
  @Prop @Watch('documentChanged') localePreference: string = 'system';
  @Prop codeFamily: string = 'monospace';
  @Prop busy: boolean = false;
  @Prop installedVersion: string = '';
  @Prop canOpenInstalled: boolean = false;
  @Prop canUpdateInstalled: boolean = false;
  /** WebUI `EntryDetail` 的 `listing.title`（事实行「插件索引」），不是索引源的 URL。 */
  @Prop listingTitle: string = '';
  /** WebUI `listing.metadata.categories[entry.metadata.category].title`（事实行「分类」）。 */
  @Prop categoryTitle: string = '';
  /** WebUI `entry.metadata.labels` 解析后的声明标题（事实行「标签」的 Tag 列表）。 */
  @Prop labelTitles: string[] = [];
  onBack: () => void = (): void => {};
  onBackKey: (event: KeyEvent) => boolean = (_event: KeyEvent): boolean => false;
  onOpenInstalled: (name: string) => void = (_name: string): void => {};
  onInstall: (version: string) => void = (_version: string): void => {};
  onUpdate: (name: string, version: string, spec: string) => void =
    (_name: string, _version: string, _spec: string): void => {};

  @State private pointer: MarketDetailPointer = new MarketDetailPointer();
  @State private markdown: string = '';
  /** Host detail-document id (`PluginDetail.document`), needed for relative images beside the document. */
  @State private documentId: string = '';
  @State private problem: ResourceStr = '';
  @State private loading: boolean = false;
  private active: boolean = false;
  private epoch: number = 0;
  private documentKey: string = '';
  /** Stable loader identity for MarkdownRenderer; resolves the live market document id at call time. */
  private readonly detailImageLoader: DesktopPluginDetailImageLoader = (destination: string,
    cancellation?: RpcCancellation): Promise<PluginDetailFile | undefined> => {
    const host = this.host;
    const document = this.documentId;
    if (!this.active || host === undefined || !document) { return Promise.resolve(undefined); }
    return host.readMarketDetailFile(document, destination, cancellation);
  };

  aboutToAppear(): void { this.active = true; this.documentChanged(); }

  aboutToDisappear(): void {
    this.active = false;
    this.epoch++;
    this.documentKey = '';
  }

  private language(): string {
    const language = this.localePreference === 'system' || !this.localePreference ?
      i18n.System.getSystemLanguage() : this.localePreference;
    return language.replace(/_/g, '-') || 'en-US';
  }

  /**
   * WebUI `DiscoverSection.tsx:95-97` `Intl.DateTimeFormat(language, {dateStyle})`：
   * 中文 medium/long 均为 `YYYY年M月D日`，英文 medium `Mon D, YYYY` / long `Month D, YYYY`。
   */
  private marketDate(timestamp: number, long: boolean): string {
    if (!(timestamp > 0)) { return ''; }
    const date = new Date(timestamp * 1000);
    const year = date.getFullYear();
    const month = date.getMonth();
    const day = date.getDate();
    const language = this.language();
    if (language.toLowerCase().startsWith('zh')) {
      return `${year}年${month + 1}月${day}日`;
    }
    try {
      const formatter = new Intl.DateTimeFormat(language, long ?
        { year: 'numeric', month: 'long', day: 'numeric' } :
        { year: 'numeric', month: 'short', day: 'numeric' });
      return formatter.format(date);
    } catch (error) {
      // 非中文环境按语言本地化（R13 localization LOC-16）；Intl 不可用时退回英文月份表。
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fullMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
      'September', 'October', 'November', 'December'];
    const name = long ? fullMonths[month] : months[month];
    return `${name} ${day}, ${year}`;
  }

  private localized(field: string): string {
    const language = this.language();
    const map = getRecord(this.entry, field);
    return getString(this.entry, field) || getString(map, language) || getString(map, language.split('-')[0]) ||
      desktopLocalizedText(this.entry, field);
  }

  private name(): string { return getString(this.entry, 'name') ?? ''; }

  private title(): string { return this.localized('title') || this.name(); }

  private presentedVersionLabel(): string {
    return marketPresentedVersion(this.entry, marketVersions(this.entry))?.version ?? '';
  }

  private currentVersion(): string {
    return this.installedVersion || getString(getRecord(this.entry, 'installation'), 'installedVersion') || '';
  }

  private documentChanged(): void { if (this.active) { this.readDocument(false); } }

  /**
   * WebUI `market-store.ts:159-161` `detailFailure`: a `plugin-market/detail-unavailable` reason maps to its own
   * copy, every other failure reads as the generic detail error.
   */
  private detailProblem(result: RpcResult): Resource {
    if (result.error?.code === 'plugin-market/detail-unavailable') {
      const reason = getString(parseJson(result.error.details), 'reason') ?? 'other';
      if (reason === 'denied') { return $r('app.string.desktop_plugin_market_detail_denied'); }
      if (reason === 'git-unavailable') { return $r('app.string.desktop_plugin_market_detail_git_unavailable'); }
    }
    return $r('app.string.desktop_plugin_document_failed');
  }

  private async readDocument(refresh: boolean): Promise<void> {
    const name = this.name();
    const source = this.source;
    const version = marketPresentedVersion(this.entry, marketVersions(this.entry))?.version ?? '';
    const language = this.language();
    const key = JSON.stringify([source, name, version, language]);
    if (!refresh && this.documentKey === key) { return; }
    this.documentKey = key;
    const epoch = ++this.epoch;
    this.markdown = '';
    this.documentId = '';
    this.problem = '';
    this.loading = false;
    if (!this.active || !source || !name || !version) { return; }
    if (this.host === undefined) {
      this.problem = $r('app.string.desktop_plugin_market_detail_host_unavailable');
      return;
    }
    this.loading = true;
    // WebUI `market-store.ts:279-289`：仅 npm 来源版本等待最快安装源探测，npmmirror 最快时让它排在最前。
    const presented = marketPresentedVersion(this.entry, marketVersions(this.entry));
    const npmFileSources: string[] = [];
    if (presented !== undefined && getString(presented.source, 'type') === 'npm') {
      const fastest = await this.host.call('pluginRegistryProbe/fastest', {}).catch((): undefined => undefined);
      if (!this.active || epoch !== this.epoch) { return; }
      if (fastest !== undefined && fastest.ok && typeof fastest.value === 'string' &&
        fastest.value === 'https://registry.npmmirror.com/') {
        npmFileSources.push('npmmirror');
      }
    }
    const options: Record<string, Object> = {};
    if (refresh) { options['refresh'] = true; }
    if (npmFileSources.length > 0) { options['npmFileSources'] = npmFileSources; }
    const result = await this.host.call('pluginMarket/readEntryDetail', {
      'url': source, 'name': name, 'version': version, 'language': language, 'options': options
    });
    if (!this.active || epoch !== this.epoch) { return; }
    this.loading = false;
    if (!result.ok) {
      this.problem = this.detailProblem(result);
    } else if (getString(result.value, 'status') === 'found') {
      this.markdown = getString(result.value, 'markdown') ?? '';
      this.documentId = getString(result.value, 'document') ?? '';
    }
  }

  /** 版本行日期/兼容说明（WebUI VersionRow `.meta`：兼容取发布日期，否则豁免/不兼容句子）。 */
  private versionMeta(row: DesktopMarketDetailVersion): ResourceStr {
    if (row.compatible) { return this.marketDate(row.publishTimestamp, false); }
    if (row.exempted) { return $r('app.string.desktop_plugin_market_version_meta_exempted'); }
    return $r('app.string.desktop_plugin_market_version_meta_incompatible', row.runtime, row.requiredRuntime);
  }

  /** 当前展示版本不兼容时的提示文案（WebUI `.notice`，见 `Notice`）。 */
  private presentedNotice(): Resource | undefined {
    const version = marketPresentedVersion(this.entry, marketVersions(this.entry));
    if (version === undefined || version.compatible) { return undefined; }
    if (version.exempted) { return $r('app.string.desktop_plugin_market_detail_exempted'); }
    return version.runtime && version.range ?
      $r('app.string.desktop_plugin_market_detail_incompatible_detail', version.runtime, version.range) :
      $r('app.string.desktop_plugin_market_detail_incompatible');
  }

  private hasPresentedNotice(): boolean {
    return this.presentedNotice() !== undefined;
  }

  /** 详情页兼容性提示条：WebUI `DiscoverSection.module.css:84-101` `.notice`（warn 底色卡片 + 图标）。 */
  @Builder
  private Notice(label: Resource) {
    Row({ space: 8 }) {
      Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
        .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no').margin({ top: 2 })
      Text(label).key('desktopPluginMarketDetailCompatibility').fontSize(Fs.CAPTION)
        .lineHeight(Fs.CAPTION * Lh.BODY)
        .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
    }.key('desktopPluginMarketDetailNotice').width('100%').alignItems(VerticalAlign.Top)
      .padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }

  /** WebUI `Tag`（`Tag.module.css:5-52`）：11/17/500 药丸，info/success 10%、warning 12% tint 底直接取令牌。 */
  @Builder
  private VersionTag(label: Resource, tone: string) {
    Stack() {
      Column() {
      }.width('100%').height('100%').borderRadius(Radius.PILL)
        .backgroundColor(tone === 'info' ? $r('app.color.desktop_state_business_background') :
          tone === 'success' ? $r('app.color.desktop_state_success_background') :
          tone === 'warning' ? $r('app.color.desktop_surface_warn_tint') : $r('app.color.composer_selector_fill'))
      Text(label).fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17
        .fontWeight(FontWeight.Medium).padding({ left: 8, right: 8, top: 1, bottom: 1 })
        .fontColor(tone === 'info' ? $r('app.color.desktop_state_business_primary') :
          tone === 'success' ? $r('app.color.desktop_state_success_primary') :
          tone === 'warning' ? $r('app.color.desktop_state_warn_primary') : $r('sys.color.font_secondary'))
    }.alignContent(Alignment.Center)
  }

  @Builder
  private Version(row: DesktopMarketDetailVersion) {
    // WebUI `DiscoverSection.module.css:385-392` `.versionRow{display:flex;align-items:center;gap:8px;
    // padding:8px 0;border-bottom:0.5px border-l2}`，`.main{flex-direction:column;gap:2}` 内
    // `.titleRow{flex-wrap:wrap;gap:8}` 同排版本号 + 状态 Tag，下面是 `.meta`；不是圆角面板卡。
    Row({ space: 8 }) {
      Column({ space: 2 }) {
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
          space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
          Text(row.version).fontColor($r('app.color.desktop_surface_label_primary')).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: WebUI .strong 14/20/500
            .fontWeight(FontWeight.Medium)
          if (row.version === getString(this.entry, 'defaultVersion')) {
            this.VersionTag($r('app.string.desktop_plugin_market_version_recommended'), 'info')
          }
          if (marketPrerelease(row.version)) {
            this.VersionTag($r('app.string.desktop_plugin_market_version_prerelease'), 'neutral')
          }
          if (row.version === this.currentVersion()) {
            this.VersionTag($r('app.string.desktop_plugin_market_version_installed'), 'success')
          }
          if (!row.compatible) {
            this.VersionTag(row.exempted ? $r('app.string.desktop_plugin_market_version_exempted_tag') :
              $r('app.string.desktop_plugin_market_version_incompatible'), 'warning')
          }
        }.width('100%')
        if (row.compatible) {
          if (this.marketDate(row.publishTimestamp, false) !== '') {
            Text(this.marketDate(row.publishTimestamp, false)).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .meta 12/18
              .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
          }
        } else {
          Text(this.versionMeta(row)).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .meta 12/18
            .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
        }
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      if (marketInstallable(row) && row.update) {
        this.MarketVersionButton($r('app.string.desktop_plugin_maintenance_update_action'),
          'desktopPluginMarketDetailUpdate-' + row.version,
          $r('app.string.desktop_plugin_discover_update_title', this.title(), row.version),
          (): void => this.onUpdate(this.name(), row.version, row.spec))
      }
      if (marketInstallable(row) && getString(getRecord(this.entry, 'installation'), 'status') === 'not-installed') {
        this.MarketVersionButton($r('app.string.desktop_market_confirm_install'),
          'desktopPluginMarketDetailInstall-' + row.version,
          $r('app.string.desktop_plugin_market_entry_install_version_title', this.title(), row.version),
          (): void => this.onInstall(row.version))
      }
    }.key('desktopPluginMarketDetailVersion-' + row.version).width('100%')
      .padding({ top: 8, bottom: 8 }).alignItems(VerticalAlign.Center)
      .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
  }

  @Builder
  private VersionList(versions: DesktopMarketDetailVersion[]) {
    if (versions.length > 0) {
      Column({ space: 12 }) {
        Text($r('app.string.desktop_plugin_market_detail_versions')).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: .sectionTitle 14/20
          .fontWeight(FontWeight.Medium)
        Column() {
          ForEach(versions, (row: DesktopMarketDetailVersion): void => {
            this.Version(row)
          }, (row: DesktopMarketDetailVersion): string =>
            `${row.version}:${row.spec}:${row.registry}:${row.compatible}:${row.exempted}:${row.runtime}:${row.requiredRuntime}:${row.update}:${row.publishTimestamp}`)
        }.width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 16 })
        .accessibilityGroup(true)
        .accessibilityText($r('app.string.desktop_plugin_market_detail_versions_label', this.title()))
    }
  }

  @Builder
  private MarketVersionButton(label: Resource, key: string, aria: Resource, onTap: () => void) {
    Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })
      .key(key).height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
      .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_primary'))
      .enabled(!this.busy)
      .accessibilityText(aria)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .backgroundColor(this.pointer.fill(key, !this.busy))
      .opacity(!this.busy ? 1 : 0.4)
      .stateEffect(false).hoverEffect(HoverEffect.None)
      .onHover((entered: boolean): void => { this.pointer.hover(key, entered); })
      .onTouch((event: TouchEvent): void => { this.pointer.touch(key, event.type); })
      .onDisAppear((): void => { this.pointer.hover(key, false); })
      .onClick(onTap).type(ButtonType.Normal)
  }

  @Builder
  private SourceFacts(version: DesktopMarketDetailVersion | undefined) {
    if (version?.source !== undefined && getString(version.source, 'type') === 'npm') {
      DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_package'),
        factValue: this.name() + '@' + version.version, factKey: 'desktopMarketDetailFactPackage', mono: true,
        codeFamily: this.codeFamily })
      if (getString(version.source, 'registry')) {
        DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_registry'),
          factValue: getString(version.source, 'registry') ?? '', factKey: 'desktopMarketDetailFactRegistry', mono: true,
          codeFamily: this.codeFamily })
      }
    } else if (version?.source !== undefined) {
      if (getString(version.source, 'url')) {
        DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_repository'),
          factValue: getString(version.source, 'url') ?? '', factKey: 'desktopMarketDetailFactRepository', link: true })
      }
      if (getString(version.source, 'commit')) {
        DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_commit'),
          factValue: getString(version.source, 'commit') ?? '', factKey: 'desktopMarketDetailFactCommit', mono: true,
          codeFamily: this.codeFamily })
      }
      if (getString(version.source, 'path')) {
        DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_directory'),
          factValue: getString(version.source, 'path') ?? '', factKey: 'desktopMarketDetailFactDirectory', mono: true,
          codeFamily: this.codeFamily })
      }
    }
  }

  build() {
    // WebUI `DiscoverSection.module.css:242-246` `.detail{gap:16}`、:298-318 `.detailSection{gap:12;
    // margin-top:16}` 与 `.sectionTitle{14/20/500}`、:290-296 `.detailDescription{14/22;label-secondary}`。
    Column({ space: 16 }) {
      // WebUI `DiscoverSection.module.css:248-275` `.crumb`（12.5 tertiary、gap 6、箭头图标旋转 90°）。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
            .rotate({ angle: 90 }).colorFilter(this.pointer.crumbInk())
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
          Text($r('app.string.desktop_plugin_market_detail_back')).fontSize(12.5) // token-exempt: WebUI .crumb 12.5
            .fontColor(this.pointer.crumbInk())
        }
      }.key(DESKTOP_MARKET_DETAIL_BACK_ID)
        .id(DESKTOP_MARKET_DETAIL_BACK_ID)
        .height(24).padding(0).borderRadius(Radius.XS)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .backgroundColor(Color.Transparent).stateEffect(false).hoverEffect(HoverEffect.None)
        .onHover((entered: boolean): void => { this.pointer.hover('back', entered); })
        .onDisAppear((): void => { this.pointer.hover('back', false); })
        .onClick(this.onBack)
        .onKeyEvent((event: KeyEvent): boolean => this.onBackKey(event))
      // WebUI `DiscoverSection.tsx:258-268` `.detailHead`：48×48 图标框（border 0.5 border-l3、radius-lg）
      // + 标题行（20/28/500 标题 + Tag neutral 版本号，gap 8 可换行）+ meta 12/18 + EntryAction。
      Row({ space: 14 }) {
        Column() {
          DesktopPluginArtwork({ icon: desktopPluginIcon(getString(this.entry, 'icon') ?? ''),
            packageName: this.name() })
        }.width(48).height(48).justifyContent(FlexAlign.Center).borderRadius(Radius.L)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
        Column({ space: 2 }) {
          Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
            space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
            Text(this.title()).key('desktopPluginMarketDetailTitle').fontSize(Fs.TITLE_L).lineHeight(28)
              .fontWeight(FontWeight.Medium)
            if (this.presentedVersionLabel()) {
              // WebUI `Tag.module.css:5-43` neutral 药丸：11/17/500、内距 1/8、radius 999、bg-module-platform。
              Text(this.presentedVersionLabel()).key('desktopPluginMarketDetailVersionTag')
                .fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17
                .fontWeight(FontWeight.Medium)
                .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
                .backgroundColor($r('app.color.composer_selector_fill')).fontColor($r('sys.color.font_secondary'))
            }
          }.width('100%')
          if (this.title() !== this.name()) {
            Text(this.name()).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY) // token-exempt: WebUI .meta 12/18
              .fontColor($r('sys.color.font_tertiary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        DesktopMarketInstalledAction({ entry: this.entry, title: this.title(), installedKey: 'desktopPluginMarketDetailInstalled',
          updateKey: 'desktopPluginMarketDetailPrimaryUpdate', installKey: 'desktopPluginMarketDetailInstall',
          canOpen: this.canOpenInstalled, canUpdate: !this.busy && this.canUpdateInstalled,
          showInstall: true, installEnabled: !this.busy,
          onOpenInstalled: (): void => { this.onOpenInstalled(this.name()); },
          onInstall: (): void => { this.onInstall(this.presentedVersionLabel()); },
          onUpdate: (version: string, spec: string): void => {
            this.onUpdate(this.name(), version, spec);
          } })
      }.width('100%')
      if (this.localized('description')) {
        Text(this.localized('description')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: .detailDescription 14/22
          .fontColor($r('sys.color.font_secondary'))
      }
      if (this.hasPresentedNotice()) {
        this.Notice(this.presentedNotice() ?? $r('app.string.desktop_plugin_market_detail_incompatible'))
      }
      if (this.loading) {
        // WebUI `DetailDocument.tsx` loading: three skeleton bars (long, long, short), 12 高、radius-xs、
        // gap 10、`--dsw-alias-bg-skeleton`（`DetailDocument.module.css:42-63`）。
        Column({ space: 10 }) {
          ForEach([90, 90, 50], (width: number, index: number): void => {
            Text('').width(width + '%').height(12).borderRadius(Radius.XS)
              // 近似令牌：亮档 #0A0A0A0A 与 WebUI rgba(0,0,0,0.04) 一致，暗档 6% 对 8%；color.json 不在本任务授权范围。
              .backgroundColor($r('app.color.desktop_skeleton_fill'))
          }, (width: number, index: number): string => 'detailSkeleton' + index)
        }.key('desktopPluginMarketDetailSkeleton').width('100%').alignItems(HorizontalAlign.Start)
          .accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_document_loading'))
      } else if (this.problem !== '') {
        Row({ space: 10 }) {
          Row({ space: 6 }) {
            Text('').width(6).height(6).borderRadius(Radius.PILL).accessibilityLevel('no')
              .backgroundColor($r('app.color.desktop_state_error_primary'))
            Text(this.problem).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .error 13/20
              .fontColor($r('app.color.desktop_state_error_primary'))
              .key('desktopPluginMarketDetailError').layoutWeight(1)
          }.layoutWeight(1).alignItems(VerticalAlign.Center)
          Button($r('app.string.desktop_plugin_document_retry'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
            .key('desktopPluginMarketDetailRetry').height(28).padding({ left: 10, right: 10 })
            .borderRadius(Radius.S).fontSize(Fs.CAPTION)
            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.readDocument(true); })
            .fontColor($r('app.color.desktop_surface_label_primary'))
            .backgroundColor(this.pointer.fill('retry', true))
            .stateEffect(false).hoverEffect(HoverEffect.None)
            .onHover((entered: boolean): void => { this.pointer.hover('retry', entered); })
            .onDisAppear((): void => { this.pointer.hover('retry', false); })
        }.width('100%').key('desktopPluginMarketDetailProblem').alignItems(VerticalAlign.Center)
      } else if (this.markdown) {
        Column() {
          MarkdownRenderer({ text: this.markdown, detailDocumentId: this.documentId,
            detailImageLoader: this.detailImageLoader }).key('desktopPluginMarketDetailMarkdown')
        }.width('100%').accessibilityText($r('app.string.desktop_plugin_document_title'))
      }
      this.VersionList(marketVersions(this.entry))
      Column({ space: 12 }) {
        Text($r('app.string.desktop_plugin_source_title')).fontSize(Fs.SECONDARY).lineHeight(20) // token-exempt: .sectionTitle 14/20
          .fontWeight(FontWeight.Medium)
        Column() {
          if (getString(this.entry, 'author')) {
            DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_author'),
              factValue: getString(this.entry, 'author') ?? '', factKey: 'desktopMarketDetailFactAuthor' })
          }
          if (getString(this.entry, 'homepage')) {
            DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_detail_homepage'),
              factValue: getString(this.entry, 'homepage') ?? '', factKey: 'desktopMarketDetailFactHomepage', link: true })
          }
          if (getString(getRecord(this.entry, 'repository'), 'url')) {
            // WebUI DiscoverSection.tsx:304-312：源码链接后以 `<code>` 追加 repository.directory。
            DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_fact_source_code'),
              factValue: getString(getRecord(this.entry, 'repository'), 'url') ?? '',
              factKey: 'desktopMarketDetailFactSourceCode', link: true,
              linkCode: getString(getRecord(this.entry, 'repository'), 'directory') ?? '',
              codeFamily: this.codeFamily })
          }
          this.SourceFacts(marketPresentedVersion(this.entry, marketVersions(this.entry)))
          if (this.marketDate(marketPresentedVersion(this.entry, marketVersions(this.entry))?.publishTimestamp ?? 0, true)) {
            DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_fact_published'),
              factValue: this.marketDate(marketPresentedVersion(this.entry, marketVersions(this.entry))?.publishTimestamp ?? 0, true),
              factKey: 'desktopMarketDetailFactPublished' })
          }
          if (this.categoryTitle) {
            DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_fact_category'),
              factValue: this.categoryTitle, factKey: 'desktopMarketDetailFactCategory' })
          }
          if (this.labelTitles.length > 0) {
            Row({ space: 16 }) {
              Text($r('app.string.desktop_plugin_market_fact_labels')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .facts dt 13/20
                .fontColor($r('sys.color.font_secondary')).flexShrink(0)
              Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End, alignItems: ItemAlign.Center,
                space: { main: LengthMetrics.vp(4), cross: LengthMetrics.vp(4) } }) {
                ForEach(this.labelTitles, (label: string): void => {
                  Text(label).key('desktopMarketDetailFactLabel-' + label).fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17
                    .fontWeight(FontWeight.Medium).padding({ left: 8, right: 8, top: 1, bottom: 1 })
                    .borderRadius(Radius.PILL).backgroundColor(Color.Transparent)
                    .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
                    .fontColor($r('sys.color.font_tertiary'))
                }, (label: string): string => label)
              }.layoutWeight(1)
            }.key('desktopMarketDetailFactLabels').width('100%').constraintSize({ minHeight: 44 })
              .padding({ left: 2, right: 2, top: 8, bottom: 8 }).alignItems(VerticalAlign.Center)
              .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
          }
          if (this.listingTitle || this.source) {
            DesktopMarketFactRow({ factLabel: $r('app.string.desktop_plugin_market_fact_market'),
              factValue: this.listingTitle || this.source, factKey: 'desktopMarketDetailFactPluginIndex' })
          }
        }.width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 16 })
    }.key('desktopPluginMarketDetail').width('100%').alignItems(HorizontalAlign.Start)
  }
}