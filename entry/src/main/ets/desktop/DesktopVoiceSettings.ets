import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import { accessibility } from '@kit.AccessibilityKit';
import { DesktopVoiceSettingsMicrophone } from './DesktopVoiceSettingsMicrophone';
import { DesktopVoiceSettingsPreparation } from './DesktopVoiceSettingsPreparation';
import { desktopVoiceProviderPatch, desktopVoiceSelectedProvider, readDesktopVoiceCatalog } from './DesktopVoiceSettingsModel';
import type { DesktopVoiceCatalog, DesktopVoiceProvider } from './DesktopVoiceSettingsModel';
import type { DesktopHostActions } from './DesktopHostActions';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

export { DESKTOP_VOICE_BUNDLE } from './DesktopVoiceSettingsModel';

function languageName(language: string): ResourceStr {
  switch (language) {
    case 'auto': return $r('app.string.desktop_voice_language_auto');
    case 'zh': return $r('app.string.desktop_voice_language_zh');
    case 'en': return $r('app.string.desktop_voice_language_en');
    case 'yue': return $r('app.string.desktop_voice_language_yue');
    case 'ja': return $r('app.string.desktop_voice_language_ja');
    case 'es': return $r('app.string.desktop_voice_language_es');
    case 'fr': return $r('app.string.desktop_voice_language_fr');
    case 'de': return $r('app.string.desktop_voice_language_de');
    case 'ru': return $r('app.string.desktop_voice_language_ru');
    case 'pt': return $r('app.string.desktop_voice_language_pt');
    case 'ko': return $r('app.string.desktop_voice_language_ko');
    default: return language || $r('app.string.desktop_voice_not_selected');
  }
}

@Component
export struct DesktopVoiceSettings {
  host?: DesktopHostActions;
  @State private catalog?: DesktopVoiceCatalog = undefined;
  @State private connected: boolean = false;
  @State private saving: boolean = false;
  @State private viewWidth: number = 0;
  @State @Watch('connectionProblemChanged') private connectionProblem: ResourceStr = '';
  @State @Watch('configurationProblemChanged') private configurationProblem: ResourceStr = '';
  private mounted: boolean = false;
  private lastConnectionProblem: string = '';
  private lastConfigurationProblem: string = '';
  private streamGeneration: number = 0;
  private catalogRevision: number = 0;
  private requestGeneration: number = 0;
  private retryTimer: number = -1;
  private stopFollow?: () => void;

  aboutToAppear(): void {
    this.mounted = true;
    this.connect();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    ++this.streamGeneration;
    ++this.requestGeneration;
    this.stopFollow?.();
    this.stopFollow = undefined;
    clearTimeout(this.retryTimer);
    this.retryTimer = -1;
    this.lastConnectionProblem = '';
    this.lastConfigurationProblem = '';
  }

  private problemKey(value: ResourceStr): string {
    return typeof value === 'string' ? 's:' + value : 'r:' + String(value.id);
  }

  /** 错误出现/清除时单次动态播报（SDK 无 live region，用官方 announce 事件）。 */
  private announceProblem(value: ResourceStr): void {
    if (value === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof value === 'string') { event.textAnnouncedForAccessibility = value; }
      else { event.textResourceAnnouncedForAccessibility = value; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private connectionProblemChanged(): void {
    if (this.connectionProblem === '') { this.lastConnectionProblem = ''; return; }
    const key = this.problemKey(this.connectionProblem);
    if (key === this.lastConnectionProblem) { return; }
    this.lastConnectionProblem = key;
    this.announceProblem(this.connectionProblem);
  }

  private configurationProblemChanged(): void {
    if (this.configurationProblem === '') { this.lastConfigurationProblem = ''; return; }
    const key = this.problemKey(this.configurationProblem);
    if (key === this.lastConfigurationProblem) { return; }
    this.lastConfigurationProblem = key;
    this.announceProblem(this.configurationProblem);
  }

  private connect(): void {
    if (!this.mounted) { return; }
    clearTimeout(this.retryTimer);
    this.retryTimer = -1;
    const generation = ++this.streamGeneration;
    this.stopFollow?.();
    this.stopFollow = this.host?.watch('speech/follow', {}, {
      onItem: (frame: Object): void => {
        if (generation === this.streamGeneration && this.mounted && this.acceptCatalog(frame)) {
          ++this.catalogRevision;
        }
      },
      onError: (_: string, message: string): void => { this.disconnected(generation, message); },
      onEnd: (): void => { this.disconnected(generation); }
    });
    if (this.stopFollow === undefined) { this.retry(); }
    this.refresh();
  }

  private disconnected(generation: number, message: string = ''): void {
    if (generation !== this.streamGeneration || !this.mounted) { return; }
    this.connected = false;
    this.connectionProblem = message || $r('app.string.desktop_voice_reconnecting');
    this.retry();
  }

  private retry(): void {
    if (this.retryTimer < 0 && this.host !== undefined) {
      this.retryTimer = setTimeout((): void => { this.connect(); }, 2400);
    }
  }

  private acceptCatalog(frame?: Object): boolean {
    const catalog = readDesktopVoiceCatalog(frame);
    if (catalog === undefined) { return false; }
    this.catalog = catalog;
    this.connected = true;
    this.connectionProblem = '';
    return true;
  }

  private async refresh(): Promise<void> {
    const generation = ++this.requestGeneration;
    const revision = this.catalogRevision;
    const result = await this.host?.call('speech/catalog');
    if (!this.mounted || generation !== this.requestGeneration || revision !== this.catalogRevision) { return; }
    if (result?.ok && this.acceptCatalog(result.value)) { return; }
    this.connected = false;
    this.connectionProblem = result?.error?.message || $r('app.string.desktop_voice_catalog_failed');
  }

  private async configure(patch: Record<string, Object>): Promise<void> {
    if (!this.connected || this.saving || this.host === undefined) { return; }
    this.saving = true;
    this.configurationProblem = '';
    const result = await this.host.call('speech/configure', { 'patch': patch });
    if (!this.mounted) { return; }
    this.saving = false;
    if (result.ok) { this.refresh(); }
    else { this.configurationProblem = result.error?.message || $r('app.string.desktop_voice_config_failed'); }
  }

  private providerChoices(): DesktopSettingsChoiceItem[] {
    const catalog = this.catalog;
    if (catalog === undefined) { return []; }
    return catalog.providers.map((provider: DesktopVoiceProvider): DesktopSettingsChoiceItem => ({
      key: 'desktopVoiceProvider-' + provider.id, label: provider.name,
      selected: provider.id === catalog.providerId,
      action: (): void => {
        if (provider.id !== this.catalog?.providerId) {
          this.configure(desktopVoiceProviderPatch(provider, this.catalog?.language ?? ''));
        }
      }
    }));
  }

  private languageChoices(): DesktopSettingsChoiceItem[] {
    return desktopVoiceSelectedProvider(this.catalog)?.languages.map((language: string): DesktopSettingsChoiceItem => ({
      key: 'desktopVoiceLanguage-' + language, label: languageName(language),
      selected: language === this.catalog?.language,
      action: (): void => {
        if (language !== this.catalog?.language) { this.configure({ 'language': language }); }
      }
    })) ?? [];
  }

  private providerName(): ResourceStr {
    return desktopVoiceSelectedProvider(this.catalog)?.name ?? $r('app.string.desktop_voice_not_selected');
  }

  private providerById(id: string): DesktopVoiceProvider | undefined {
    return this.catalog?.providers.find((provider: DesktopVoiceProvider): boolean => provider.id === id);
  }

  /** R56 R2-11：WebUI `VoiceInput.module.css:56-57` ≤480px 断点 `.preferences label` 降级单列 `minmax(0,1fr)` gap6。 */
  private singleColumn(): boolean {
    return this.viewWidth > 0 && this.viewWidth <= 480;
  }

  @Builder
  private SelectorValue(value: ResourceStr, narrow: boolean) {
    if (narrow) {
      Row({ space: 8 }) {
        Text(value).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary')).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
          .supportSvg2(true).accessibilityLevel('no')
      }.width('100%')
    } else {
      Row({ space: 8 }) {
        Text(value).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary')).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
          .supportSvg2(true).accessibilityLevel('no')
      }
    }
  }

  @Builder
  private SelectorButton(label: Resource, value: ResourceStr, choices: DesktopSettingsChoiceItem[], key: string,
    narrow: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
      this.SelectorValue(value, narrow)
      // R51 F17：WebUI `.preferences select` r6 / 0.5 border-l1 / transparent / padding 0 10，去 systemMaterial 覆盖。
      // R56 R2-11：`VoiceInput.module.css:34` 列 `minmax(120px, 280px)`；:56-57 ≤480 单列 `minmax(0,1fr)`。
      }.key(key).height(34).padding({ left: 10, right: 10 }).borderRadius(6) // token-exempt: WebUI select r6，Radius 无 6 档
        .backgroundColor(Color.Transparent)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
        .width(narrow ? '100%' : 'auto')
        .constraintSize(narrow ? { minWidth: 0, maxWidth: '100%' } : { minWidth: 120, maxWidth: 280 })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityDescription(label)
        .enabled(this.connected && !this.saving && choices.length > 0)
        .opacity(this.connected && !this.saving && choices.length > 0 ? 1 : 0.5)
        .bindMenu(desktopSettingsChoiceMenu(choices), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
  }

  @Builder
  private Selector(label: Resource, value: ResourceStr, choices: DesktopSettingsChoiceItem[], key: string) {
    if (this.singleColumn()) {
      Column({ space: 6 }) {
        Text(label).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
        this.SelectorButton(label, value, choices, key, true)
      }.width('100%').alignItems(HorizontalAlign.Start)
    } else {
      Row({ space: 12 }) {
        Text(label).fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary')).width(100)
        this.SelectorButton(label, value, choices, key, false)
      }.width('100%')
    }
  }

  build() {
    Column({ space: 12 }) {
      if (this.catalog !== undefined) {
        DesktopVoiceSettingsMicrophone()
        this.Selector($r('app.string.desktop_voice_recognition_provider'), this.providerName(),
          this.providerChoices(), 'desktopVoiceProvider')
        this.Selector($r('app.string.desktop_voice_recognition_language'), languageName(this.catalog.language),
          this.languageChoices(), 'desktopVoiceLanguage')
        if (desktopVoiceSelectedProvider(this.catalog)?.location === 'cloud') {
          Text($r('app.string.desktop_voice_recognition_cloud')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        } else if (desktopVoiceSelectedProvider(this.catalog)?.location === 'host-local') {
          Text($r('app.string.desktop_voice_recognition_local')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
        }
        if (this.configurationProblem !== '') {
          Text(this.configurationProblem).key('desktopVoiceConfigureError').fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_primary'))
        }
        ForEach(this.catalog.providers, (provider: DesktopVoiceProvider): void => {
          DesktopVoiceSettingsPreparation({ host: this.host, provider: this.providerById(provider.id), connected: this.connected,
            onChange: (): void => { this.refresh(); } })
        }, (provider: DesktopVoiceProvider): string => provider.id)
        if (this.catalog.providers.length === 0) {
          Text($r('app.string.desktop_voice_no_providers')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        }
      } else if (this.connectionProblem === '') {
        Row({ space: 8 }) {
          LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary'))
          Text($r('app.string.desktop_voice_preparing')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary'))
        }
      }
      if (this.connectionProblem !== '') {
        Row({ space: 8 }) {
          Text(this.connectionProblem).key('desktopVoiceCatalogError').fontSize(Fs.COMPACT).layoutWeight(1)
            .fontColor($r('sys.color.font_primary'))
          Button($r('app.string.desktop_voice_catalog_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopVoiceCatalogRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.connect(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }.width('100%')
      }
    // R51 F17：WebUI `.settingsCard` padding16 / r10 / 0.5 border-l1 / 无填充底（透明，去 workspace_panel）。
    }.width('100%').padding(16).borderRadius(10) // token-exempt: WebUI settingsCard r10，Radius 无 10 档
      .alignItems(HorizontalAlign.Start).key('desktopVoiceSettings')
      .backgroundColor(Color.Transparent)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })
      .onAreaChange((_: Area, next: Area): void => {
        const width = Number(next.width);
        if (Number.isFinite(width) && width > 0 && width !== this.viewWidth) { this.viewWidth = width; }
      })
  }
}
