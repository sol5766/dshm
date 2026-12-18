import { getArray, getBoolean, getString } from 'connection';
import { SETTINGS_CONFLICT, SETTINGS_DESCRIBE_ENDPOINT, SETTINGS_MUTATE_ENDPOINT } from 'dshcompat';
import { desktopPluginPathOps, readDesktopPluginDocument } from './DesktopPluginSettingsModel';
import type { DesktopPluginDocument, DesktopPluginEdit } from './DesktopPluginSettingsModel';
import type { DesktopHostActions } from './DesktopHostActions';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import { COT_TRANSLATION_LIMITS_ENDPOINT, DESKTOP_COT_TRANSLATION_NS, desktopCotTranslationLanguage,
  readDesktopCotTranslationLimits } from './DesktopCotTranslationSettingsModel';
import type { DesktopCotTranslationProvider, DesktopCotTranslationSnapshot } from './DesktopCotTranslationSettingsModel';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';

type TranslationField = 'provider' | 'targetLanguage';

@Component
export struct DesktopCotTranslationSettings {
  host?: DesktopHostActions;
  @State private document?: DesktopPluginDocument = undefined;
  @State private limits?: DesktopCotTranslationSnapshot = undefined;
  @State private edits: DesktopPluginEdit[] = [];
  @State private writable: boolean = false;
  @State private reading: boolean = false;
  @State private saving: boolean = false;
  @State @Watch('feedbackChanged') private saveFailed: boolean = false;
  private active: boolean = false;
  private visit: number = 0;
  private stopProviders?: () => void;
  private lastFeedback: string = '';

  /** 错误/不可用单次动态播报（SDK 无 live region，用官方 announce 事件，与 TimelineSettings 同范式）。 */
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

  private announceFeedback(key: string, message: ResourceStr): void {
    if (message === '') { this.lastFeedback = ''; return; }
    if (key === this.lastFeedback) { return; }
    this.lastFeedback = key;
    this.announce(message);
  }

  private feedbackChanged(): void {
    if (this.saveFailed) {
      this.announceFeedback('save', $r('app.string.desktop_cot_translation_save_failed'));
      return;
    }
    if (this.document !== undefined && !desktopCotTranslationLanguage(this.text('targetLanguage'))) {
      this.announceFeedback('lang', $r('app.string.desktop_cot_translation_invalid_language'));
      return;
    }
    this.lastFeedback = '';
  }

  aboutToAppear(): void {
    this.active = true;
    this.visit++;
    this.saveFailed = false;
    this.stopProviders = this.host?.watchModelProviders((): void => { if (!this.saving) { this.load(true); } });
    this.load(false);
  }

  aboutToDisappear(): void {
    this.active = false;
    this.visit++;
    this.stopProviders?.();
    this.stopProviders = undefined;
    this.reading = false;
    this.saving = false;
    this.lastFeedback = '';
  }

  private async load(keepDraft: boolean): Promise<void> {
    const host = this.host;
    if (!this.active || host === undefined || this.reading) { return; }
    const visit = this.visit;
    this.reading = true;
    const results = await Promise.all([host.call(SETTINGS_DESCRIBE_ENDPOINT), host.call(COT_TRANSLATION_LIMITS_ENDPOINT)]);
    if (this.visit !== visit) { return; }
    this.reading = false;
    const described = results[0];
    const raw = described.ok ? (getArray(described.value, 'namespaces') ?? []).find((row: Object): boolean =>
      getString(row, 'ns') === DESKTOP_COT_TRANSLATION_NS) : undefined;
    this.document = readDesktopPluginDocument(raw);
    this.writable = described.ok && getBoolean(described.value, 'writable') === true;
    this.limits = results[1].ok ? readDesktopCotTranslationLimits(results[1].value) : undefined;
    if (!keepDraft) { this.discard(); }
    if (this.document === undefined || this.limits === undefined) {
      this.announceFeedback('unavailable', $r('app.string.desktop_cot_translation_unavailable'));
    }
  }

  private canEdit(): boolean {
    return this.active && this.document !== undefined && this.limits !== undefined && this.writable && !this.reading && !this.saving;
  }

  private inherited(field: TranslationField): string {
    return getString(this.document?.base, field) ?? (field === 'provider' ? 'bing' : 'auto');
  }

  private accepted(field: TranslationField): string {
    return getString(this.document?.value, field) ?? (field === 'provider' ? this.limits?.provider : this.limits?.targetLanguage) ??
      this.inherited(field);
  }

  private fieldEdit(field: TranslationField): DesktopPluginEdit | undefined {
    return this.edits.find((edit: DesktopPluginEdit): boolean => edit.field === field);
  }

  private text(field: TranslationField): string {
    const edit = this.fieldEdit(field);
    if (edit === undefined) { return this.accepted(field); }
    return edit.value === undefined ? this.inherited(field) : String(edit.value);
  }

  private overridden(field: TranslationField): boolean {
    const edit = this.fieldEdit(field);
    return edit === undefined ? getString(this.document?.user, field) !== undefined : edit.value !== undefined;
  }

  private available(provider: string): boolean {
    return this.limits?.availableProviders.some((value: DesktopCotTranslationProvider): boolean => value === provider) === true;
  }

  private edit(field: TranslationField, value: string): void {
    if (!this.canEdit() || value === this.text(field) || (field === 'provider' && !this.available(value))) { return; }
    const next = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.field !== field);
    if (value !== this.accepted(field)) { next.push({ namespace: DESKTOP_COT_TRANSLATION_NS, field: field, value: value }); }
    this.edits = next;
    this.saveFailed = false;
    this.feedbackChanged();
  }

  private reset(field: TranslationField): void {
    if (!this.canEdit() || !this.overridden(field)) { return; }
    const next = this.edits.filter((edit: DesktopPluginEdit): boolean => edit.field !== field);
    if (getString(this.document?.user, field) !== undefined) {
      next.push({ namespace: DESKTOP_COT_TRANSLATION_NS, field: field });
    }
    this.edits = next;
    this.saveFailed = false;
    this.feedbackChanged();
  }

  private discard(): void {
    if (!this.saving) { this.edits = []; this.saveFailed = false; }
  }

  private canSave(): boolean {
    const provider = this.fieldEdit('provider')?.value;
    return this.canEdit() && this.edits.length > 0 && desktopCotTranslationLanguage(this.text('targetLanguage')) &&
      (provider === undefined || this.available(String(provider)));
  }

  private async save(): Promise<void> {
    const host = this.host;
    const document = this.document;
    if (host === undefined || document === undefined || !this.canSave()) { return; }
    const visit = this.visit;
    this.saving = true;
    this.saveFailed = false;
    const selectedProvider = this.fieldEdit('provider')?.value;
    if (selectedProvider !== undefined) {
      const current = await host.call(COT_TRANSLATION_LIMITS_ENDPOINT);
      if (this.visit !== visit) { return; }
      this.limits = current.ok ? readDesktopCotTranslationLimits(current.value) : undefined;
      if (!this.available(String(selectedProvider))) {
        this.saving = false;
        this.saveFailed = true;
        return;
      }
    }
    const edits = this.edits.map((edit: DesktopPluginEdit): DesktopPluginEdit => ({
      namespace: edit.namespace, field: edit.field, value: edit.value === undefined ? undefined : String(edit.value).trim()
    }));
    const result = await host.call(SETTINGS_MUTATE_ENDPOINT, { 'ns': DESKTOP_COT_TRANSLATION_NS,
      'expectedRevision': document.revision, 'ops': desktopPluginPathOps(edits, DESKTOP_COT_TRANSLATION_NS) });
    if (this.visit !== visit) { return; }
    this.saving = false;
    const saved = result.ok ? readDesktopPluginDocument(result.value) : undefined;
    if (saved?.id === DESKTOP_COT_TRANSLATION_NS && saved.revision > document.revision &&
        edits.every((edit: DesktopPluginEdit): boolean => edit.value === undefined ?
          getString(saved.user, edit.field) === undefined : getString(saved.value, edit.field) === edit.value)) {
      this.document = saved;
      this.discard();
    } else {
      this.saveFailed = true;
      if (result.error?.code === SETTINGS_CONFLICT || result.ok) { await this.load(true); }
    }
  }

  private providerLabel(provider: string): ResourceStr {
    switch (provider) {
      case 'bing': return $r('app.string.desktop_cot_translation_bing');
      case 'google': return $r('app.string.desktop_cot_translation_google');
      case 'deepseek-account': return $r('app.string.desktop_cot_translation_account');
      case 'deepseek-official': return $r('app.string.desktop_cot_translation_official');
      default: return provider;
    }
  }

  private providerCaption(): string {
    const provider = this.text('provider');
    const label = this.providerLabel(provider);
    const resolved = typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? provider;
    if (this.limits === undefined || this.available(provider)) { return resolved; }
    // PITFALLS：带位置化占位符的模板不用 getStringSync(res, args)（API 26 会崩），取原文后自行替换。
    const template = this.getUIContext().getHostContext()?.resourceManager
      .getStringSync($r('app.string.desktop_cot_translation_unavailable_provider').id) ?? '';
    return template.replace('%1$s', resolved);
  }

  private providerItems(): DesktopSettingsChoiceItem[] {
    return (this.limits?.availableProviders ?? []).map((provider: DesktopCotTranslationProvider): DesktopSettingsChoiceItem =>
      ({ key: 'desktopCotTranslationProvider-' + provider, label: this.providerLabel(provider),
        selected: this.text('provider') === provider,
        action: (): void => { this.edit('provider', provider); } }));
  }

  private paidProvider(): boolean {
    const provider = this.text('provider');
    return provider === 'deepseek-account' || provider === 'deepseek-official';
  }

  @Builder
  private FieldHeader(field: TranslationField, label: Resource) {
    Row({ space: 6 }) {
      Text(label).fontSize(Fs.COMPACT).layoutWeight(1)
      if (this.overridden(field)) {
        Text($r('app.string.desktop_cot_translation_overridden')).fontSize(Fs.MICRO).fontColor($r('sys.color.font_secondary'))
        Button($r('app.string.desktop_cot_translation_reset'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopCotTranslationReset-' + field).enabled(this.canEdit())
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.reset(field); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }
    }.width('100%').constraintSize({ minHeight: 32 })
  }

  @Builder
  private Note(copy: Resource, key: string) {
    Text(copy).key(key).width('100%').fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_secondary'))
  }

  build() {
    Column({ space: 8 }) {
      /*
       * 注意：原生**会**渲染译文（DesktopReasoningBody 调 cotTranslation/translate，
       * 带译文/原文切换、加载与失败重试），所以这里不能写"仅 WebUI 生效"之类的说明——
       * 那样反而误导用户。
       */
      this.Note($r('app.string.desktop_cot_translation_privacy'), 'desktopCotTranslationPrivacy')
      this.Note(this.paidProvider() ? $r('app.string.desktop_cot_translation_paid') :
        $r('app.string.desktop_cot_translation_anonymous'), 'desktopCotTranslationProviderNotice')
      if (this.reading) {
        // WebUI ongoing spinner = label-tertiary（StateDot.module.css:53-57；design-platform.css:265,420）。
        LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
      } else if (this.document === undefined || this.limits === undefined) {
        this.Note($r('app.string.desktop_cot_translation_unavailable'), 'desktopCotTranslationUnavailable')
        Button($r('app.string.desktop_plugin_authority_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopCotTranslationRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.load(true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
      }
      if (this.document !== undefined) {
        if (!this.writable) { this.Note($r('app.string.desktop_cot_translation_read_only'), 'desktopCotTranslationReadOnly') }
        this.FieldHeader('provider', $r('app.string.desktop_cot_translation_provider'))
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Row({ space: 6 }) {
            Text(this.providerCaption()).fontSize(Fs.COMPACT).layoutWeight(1)
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(13).height(13).supportSvg2(true)
              .draggable(false).accessibilityLevel('no')
          }.width('100%')
        }.key('desktopCotTranslationProvider').width('100%').height(32).borderRadius(Radius.M)
          // R51 F10：`.field select` r12 / 0.5 border-l4 / bg-base（workspace_canvas）/ padding 0 8，去 systemMaterial 覆盖。
          .backgroundColor($r('app.color.workspace_canvas'))
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
          .padding({ left: 8, right: 8 })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_cot_translation_provider'))
          .accessibilityDescription(this.providerCaption())
          .enabled(this.canEdit() && (this.limits?.availableProviders.length ?? 0) > 0)
          .bindMenu(desktopSettingsChoiceMenu(this.providerItems()), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
        if (this.limits !== undefined && !this.available(this.text('provider'))) {
          this.Note($r('app.string.desktop_cot_translation_unavailable_provider_note'), 'desktopCotTranslationProviderUnavailable')
        }
        this.FieldHeader('targetLanguage', $r('app.string.desktop_cot_translation_language'))
        TextInput({ text: this.text('targetLanguage') }).key('desktopCotTranslationLanguage').width('100%').height(32)
          // R51 F10：r12 / 0.5 border-l4 / bg-base / padding 0 8（保持高度 32 与输入/校验逻辑）。
          .fontSize(Fs.COMPACT).borderRadius(Radius.M).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
          .backgroundColor($r('app.color.workspace_canvas')).padding({ left: 8, right: 8 })
          .enabled(this.canEdit()).accessibilityText($r('app.string.desktop_cot_translation_language'))
          .accessibilityDescription(desktopCotTranslationLanguage(this.text('targetLanguage')) ? '' :
            this.getUIContext().getHostContext()?.resourceManager.getStringSync($r('app.string.desktop_cot_translation_invalid_language').id) ?? '')
          .onChange((value: string): void => { this.edit('targetLanguage', value); })
        this.Note($r('app.string.desktop_cot_translation_language_hint'), 'desktopCotTranslationLanguageHint')
        if (!desktopCotTranslationLanguage(this.text('targetLanguage'))) {
          this.Note($r('app.string.desktop_cot_translation_invalid_language'), 'desktopCotTranslationInvalidLanguage')
        }
        if (this.saveFailed) { this.Note($r('app.string.desktop_cot_translation_save_failed'), 'desktopCotTranslationSaveFailed') }
        // R13 V-16：删除 WebUI 不存在的"放弃"按钮（SettingsForm.tsx:50-74 无 discard 控件，与 R12 PluginSettings 同口径）；
        // 保留占位 Blank 让保存钮保持右对齐。
        Row({ space: 8 }) {
          Blank().layoutWeight(1)
          // WebUI SettingsForm.tsx:63-70 + SettingsForm.module.css:32-48 `.save`：label-primary 底、bg-layer-3 字、
// radius-md 12、padding 5 14、13/1.5、无 hover 换底、禁用 opacity .4（不设字重，继承 normal）。
          Button(this.saving ? $r('app.string.desktop_cot_translation_saving') : $r('app.string.desktop_cot_translation_save'),
            { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key('desktopCotTranslationSave')
            .height(32).padding({ left: 14, right: 14, top: 5, bottom: 5 }).borderRadius(Radius.M)
            .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_layer3'))
            .backgroundColor($r('app.color.desktop_surface_label_primary'))
            .enabled(this.canSave()).opacity(this.canSave() ? 1 : 0.4)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.save(); }).hoverEffect(HoverEffect.None)
        }.width('100%')
      }
    }.key('desktopCotTranslationSettings').width('100%').alignItems(HorizontalAlign.Start)
  }
}
