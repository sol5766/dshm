import { i18n } from '@kit.LocalizationKit';
import { getArray, getBoolean, getRecord, getString } from 'connection';
import { openExternalUrl } from 'platform';
import { MarkdownRenderer } from '../view/MarkdownRenderer';
import { DesktopHostActions, desktopLocalizedText } from './DesktopHostActions';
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
  update: boolean;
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
      update: getBoolean(row, 'update') === true });
  }
  return versions;
}

function marketInstallable(version: DesktopMarketDetailVersion): boolean {
  return !!version.spec && (version.compatible || version.exempted);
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

@Component
export struct DesktopMarketInstalledAction {
  @Prop entry?: Object = undefined;
  @Prop title: string = '';
  @Prop installedKey: string = '';
  @Prop updateKey: string = '';
  @Prop canOpen: boolean = false;
  @Prop canUpdate: boolean = false;
  onOpenInstalled: () => void = (): void => {};
  onUpdate: (version: string, spec: string) => void = (_version: string, _spec: string): void => {};

  private label(): Resource {
    const status = getString(getRecord(this.entry, 'installation'), 'status');
    if (status === 'provided') { return $r('app.string.desktop_plugin_discover_provided'); }
    if (status === 'update-available') { return $r('app.string.desktop_plugin_discover_update_available'); }
    return $r('app.string.desktop_plugin_versions_installed_tag');
  }

  @Builder
  private PrimaryAction(target: DesktopMarketUpdateVersion | undefined) {
    if (target !== undefined) {
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text($r('app.string.desktop_plugin_maintenance_update_action')).fontSize(Fs.COMPACT)
      }.key(this.updateKey).height(30).borderRadius(Radius.S).enabled(this.canUpdate)
        .border({ width: 0.5, color: $r('app.color.workspace_border') })
        .accessibilityText($r('app.string.desktop_plugin_discover_update_title', this.title, target.version))
        .onClick((): void => { if (this.canUpdate) { this.onUpdate(target.version, target.spec); } }).hoverEffect(HoverEffect.Auto)
    } else if (desktopMarketInstalled(this.entry)) {
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text(this.label()).fontSize(Fs.COMPACT)
      }.key(this.installedKey).height(30).borderRadius(Radius.S).enabled(this.canOpen)
        .accessibilityText($r('app.string.desktop_plugin_discover_view_installed', this.title))
        .onClick(this.onOpenInstalled).hoverEffect(HoverEffect.Auto)
    }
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
  @Prop busy: boolean = false;
  @Prop installed: boolean = false;
  @Prop installedVersion: string = '';
  @Prop canOpenInstalled: boolean = false;
  @Prop canUpdateInstalled: boolean = false;
  onBack: () => void = (): void => {};
  onBackKey: (event: KeyEvent) => boolean = (_event: KeyEvent): boolean => false;
  onOpenInstalled: (name: string) => void = (_name: string): void => {};
  onInstall: (version: string) => void = (_version: string): void => {};
  onUpdate: (name: string, version: string, spec: string) => void =
    (_name: string, _version: string, _spec: string): void => {};

  @State private markdown: string = '';
  @State private problem: ResourceStr = '';
  @State private loading: boolean = false;
  private active: boolean = false;
  private epoch: number = 0;
  private documentKey: string = '';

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

  private localized(field: string): string {
    const language = this.language();
    const map = getRecord(this.entry, field);
    return getString(this.entry, field) || getString(map, language) || getString(map, language.split('-')[0]) ||
      desktopLocalizedText(this.entry, field);
  }

  private name(): string { return getString(this.entry, 'name') ?? ''; }

  private title(): string { return this.localized('title') || this.name(); }

  private isInstalled(): boolean {
    return this.installed || desktopMarketInstalled(this.entry);
  }

  private currentVersion(): string {
    return this.installedVersion || getString(getRecord(this.entry, 'installation'), 'installedVersion') || '';
  }

  private documentChanged(): void { if (this.active) { this.readDocument(false); } }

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
    this.problem = '';
    this.loading = false;
    if (!this.active || !source || !name || !version) { return; }
    if (this.host === undefined) {
      this.problem = $r('app.string.desktop_plugin_market_detail_host_unavailable');
      return;
    }
    this.loading = true;
    const options: Record<string, Object> = refresh ? { 'refresh': true } : {};
    const result = await this.host.call('pluginMarket/readEntryDetail', {
      'url': source, 'name': name, 'version': version, 'language': language, 'options': options
    });
    if (!this.active || epoch !== this.epoch) { return; }
    this.loading = false;
    if (!result.ok) {
      this.problem = result.error?.message || $r('app.string.desktop_plugin_document_failed');
    } else if (getString(result.value, 'status') === 'found') {
      this.markdown = getString(result.value, 'markdown') ?? '';
    }
  }

  private updateAllowed(version: DesktopMarketDetailVersion): boolean {
    return this.isInstalled() && !!this.currentVersion() && version.version !== this.currentVersion() &&
      version.update && marketInstallable(version);
  }

  private versionNotes(row: DesktopMarketDetailVersion): Resource[] {
    const notes: Resource[] = [];
    if (row.version === getString(this.entry, 'defaultVersion')) {
      notes.push($r('app.string.desktop_plugin_market_detail_default_version'));
    }
    if (row.version === this.currentVersion()) {
      notes.push($r('app.string.desktop_plugin_versions_installed_tag'));
    }
    if (!row.compatible) {
      if (row.exempted) {
        notes.push($r('app.string.desktop_plugin_market_detail_exempted'));
      } else if (row.requiredRuntime && row.runtime) {
        notes.push($r('app.string.desktop_plugin_market_detail_compatibility', row.requiredRuntime, row.runtime));
      } else {
        notes.push($r('app.string.desktop_plugin_market_detail_incompatible'));
      }
    }
    return notes;
  }

  /** 当前展示版本不兼容时的提示文案（WebUI `.notice`，见 `Notice`）。 */
  private presentedNotice(): Resource | undefined {
    const version = marketPresentedVersion(this.entry, marketVersions(this.entry));
    if (version === undefined || version.compatible) { return undefined; }
    if (version.exempted) { return $r('app.string.desktop_plugin_market_detail_exempted'); }
    return version.requiredRuntime && version.runtime ?
      $r('app.string.desktop_plugin_market_detail_compatibility', version.requiredRuntime, version.runtime) :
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
        .fillColor($r('sys.color.warning')).draggable(false).accessibilityLevel('no').margin({ top: 2 })
      Text(label).key('desktopPluginMarketDetailCompatibility').fontSize(Fs.CAPTION)
        .lineHeight(Fs.CAPTION * Lh.BODY)
        .fontColor($r('sys.color.font_secondary')).layoutWeight(1)
    }.key('desktopPluginMarketDetailNotice').width('100%').alignItems(VerticalAlign.Top)
      .padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_approval_warning_background'))
  }

  @Builder
  private VersionNotes(notes: Resource[]) {
    if (notes.length > 0) {
      Text() {
        Span(notes[0])
        if (notes.length > 1) {
          Span(' · ')
          Span(notes[1])
        }
        if (notes.length > 2) {
          Span(' · ')
          Span(notes[2])
        }
      }.fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).width('100%')
    }
  }

  @Builder
  private Version(row: DesktopMarketDetailVersion) {
    Row({ space: 8 }) {
      Column({ space: 4 }) {
        Text(row.version).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
        this.VersionNotes(this.versionNotes(row))
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      if (this.updateAllowed(row)) {
        Button($r('app.string.desktop_plugin_maintenance_update_action'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginMarketDetailUpdate-' + row.version)
          .enabled(!this.busy && this.canUpdateInstalled)
          .onClick((): void => this.onUpdate(this.name(), row.version, row.spec)).hoverEffect(HoverEffect.Auto)
      } else if (!this.isInstalled() && marketInstallable(row)) {
        Button($r('app.string.desktop_market_confirm_install'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginMarketDetailInstall-' + row.version)
          .enabled(!this.busy).onClick((): void => this.onInstall(row.version)).hoverEffect(HoverEffect.Auto)
      }
    }.key('desktopPluginMarketDetailVersion-' + row.version).width('100%').padding(10).borderRadius(Radius.M)
      .backgroundColor($r('app.color.workspace_panel'))
  }

  @Builder
  private Fact(label: Resource, value: string, link: boolean = false) {
    if (value) {
      Row({ space: 8 }) {
        Text(label).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary')).constraintSize({ maxWidth: '35%' })
        if (link && /^https?:\/\//i.test(value)) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text(value).width('100%').fontSize(Fs.CAPTION).wordBreak(WordBreak.BREAK_ALL)
              .fontColor($r('sys.color.font_emphasize'))
          }.layoutWeight(1).padding(0).accessibilityText(value)
            .onClick((): void => { openExternalUrl(value); }).hoverEffect(HoverEffect.Auto)
        } else {
          Text(value).fontSize(Fs.CAPTION).layoutWeight(1).copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
        }
      }.width('100%').alignItems(VerticalAlign.Top)
    }
  }

  @Builder
  private SourceFacts(version: DesktopMarketDetailVersion | undefined) {
    if (version?.source !== undefined && getString(version.source, 'type') === 'npm') {
      this.Fact($r('app.string.desktop_plugin_market_detail_package'), this.name() + '@' + version.version)
      this.Fact($r('app.string.desktop_plugin_market_detail_registry'), getString(version.source, 'registry') ?? '')
    } else if (version?.source !== undefined) {
      this.Fact($r('app.string.desktop_plugin_market_detail_repository'), getString(version.source, 'url') ?? '', true)
      this.Fact($r('app.string.desktop_plugin_market_detail_commit'), getString(version.source, 'commit') ?? '')
      this.Fact($r('app.string.desktop_plugin_market_detail_directory'), getString(version.source, 'path') ?? '')
    }
  }

  build() {
    Column({ space: 12 }) {
      Button($r('app.string.desktop_plugin_market_detail_back'), { buttonStyle: ButtonStyleMode.TEXTUAL })
        .key(DESKTOP_MARKET_DETAIL_BACK_ID)
        .id(DESKTOP_MARKET_DETAIL_BACK_ID)
        .onClick(this.onBack)
        .onKeyEvent((event: KeyEvent): boolean => this.onBackKey(event)).hoverEffect(HoverEffect.Auto)
      Row({ space: 8 }) {
        Column({ space: 4 }) {
          Text(this.title()).key('desktopPluginMarketDetailTitle').fontSize(Fs.TITLE_L).lineHeight(28)
            .fontWeight(FontWeight.Medium)
          if (this.title() !== this.name()) {
            Text(this.name()).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (desktopMarketInstalled(this.entry) || desktopMarketPrimaryUpdate(this.entry) !== undefined) {
          DesktopMarketInstalledAction({ entry: this.entry, title: this.title(), installedKey: 'desktopPluginMarketDetailInstalled',
            updateKey: 'desktopPluginMarketDetailPrimaryUpdate', canOpen: this.canOpenInstalled,
            canUpdate: !this.busy && this.canUpdateInstalled,
            onOpenInstalled: (): void => { this.onOpenInstalled(this.name()); },
            onUpdate: (version: string, spec: string): void => {
              this.onUpdate(this.name(), version, spec);
            } })
        }
      }.width('100%')
      if (this.localized('description')) { Text(this.localized('description')).fontSize(Fs.SECONDARY) }
      if (this.hasPresentedNotice()) {
        this.Notice(this.presentedNotice() ?? $r('app.string.desktop_plugin_market_detail_incompatible'))
      }
      if (this.loading) {
        LoadingProgress().key('desktopPluginMarketDetailLoading').width(22).height(22)
      } else if (this.problem !== '') {
        Text(this.problem).fontSize(Fs.COMPACT).fontColor($r('app.color.workspace_status_error'))
          .key('desktopPluginMarketDetailError')
        Button($r('app.string.desktop_plugin_discover_retry'), { buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopPluginMarketDetailRetry')
          .onClick((): void => { this.readDocument(true); }).hoverEffect(HoverEffect.Auto)
      } else if (this.markdown) {
        MarkdownRenderer({ text: this.markdown }).key('desktopPluginMarketDetailMarkdown')
      }
      if (marketVersions(this.entry).length > 0) {
        Text($r('app.string.desktop_plugin_market_detail_versions')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
        ForEach(marketVersions(this.entry), (row: DesktopMarketDetailVersion): void => {
          this.Version(row)
        }, (row: DesktopMarketDetailVersion): string =>
          `${row.version}:${row.spec}:${row.registry}:${row.compatible}:${row.exempted}:${row.runtime}:${row.requiredRuntime}:${row.update}`)
      }
      Text($r('app.string.desktop_plugin_source_title')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
      this.Fact($r('app.string.desktop_plugin_market_detail_author'), getString(this.entry, 'author') ?? '')
      this.Fact($r('app.string.desktop_plugin_market_detail_homepage'), getString(this.entry, 'homepage') ?? '', true)
      this.Fact($r('app.string.desktop_plugin_market_detail_source_code'),
        getString(getRecord(this.entry, 'repository'), 'url') ?? '', true)
      this.SourceFacts(marketPresentedVersion(this.entry, marketVersions(this.entry)))
      this.Fact($r('app.string.desktop_plugin_market_detail_plugin_index'), this.source)
    }.key('desktopPluginMarketDetail').width('100%').alignItems(HorizontalAlign.Start)
  }
}
