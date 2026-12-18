import { checkBaseURL, Radius, SessionHub, SettingsWriteOutcome, Sp, Fs } from 'appstate';
import type { CredentialItem, PiAiModelRow } from 'appstate';
import { getBoolean } from 'connection';
import { accessibility } from '@kit.AccessibilityKit';
import { desktopHostProblem } from '../desktop/DesktopHostActions';
import { desktopMenuOptions } from '../desktop/DesktopMenuOptions';
import { desktopFocusBox } from '../desktop/DesktopFocus';
import { DesktopRetryPolicy } from '../desktop/DesktopRetryPolicy';
import { readDesktopRetryDocument } from '../desktop/DesktopRetryPolicyModel';
import type { DesktopRetryChange, DesktopRetryDocument } from '../desktop/DesktopRetryPolicyModel';
import { desktopDeepSeekCatalogProblem } from '../desktop/DesktopDeepSeekCatalog';
import { DEEPSEEK_SETTINGS_NS, deepSeekApiKeyProblem, deepSeekCatalogEqual, deepSeekProviderOperations,
  readDesktopDeepSeekCredential, readDesktopDeepSeekProvider } from '../desktop/DesktopDeepSeekProviderModel';
import type { DesktopDeepSeekCredential, DesktopDeepSeekProviderDocument } from '../desktop/DesktopDeepSeekProviderModel';
import { DesktopDeepSeekModelsEditor } from './DesktopDeepSeekModelsEditor';
import { DesktopProviderSecret } from './DesktopProviderSecret';
import { desktopModelProviderBadge, DesktopModelProviderRowHead } from './DesktopModelProviderRowHead';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import type { DesktopModelProviderReadinessRow } from '../desktop/DesktopModelProviderReadiness';

const RETRY_PATH: string[] = ['retryPolicy'];

@Component
export struct DesktopDeepSeekProvider {
  @Prop credentials: CredentialItem[] = [];
  @Prop @Watch('setupChanged') desktopPage: boolean = false;
  @Prop @Watch('setupChanged') setupRequested: boolean = false;
  @Prop @Watch('setupChanged') setupDescription: Object | undefined = undefined;
  @Prop @Watch('setupCredentialChanged') setupCredential: DesktopDeepSeekCredential | undefined = undefined;
  @Prop adapterError: string = '';
  @Prop nativeRow: DesktopModelProviderReadinessRow | undefined = undefined;
  @Prop @Watch('nativeEditChanged') nativeEditing: boolean = false;
  onToggleEdit: () => void = (): void => {};
  onBusy: (busy: boolean) => void = (): void => {};
  onFinished: (changed: boolean, wasSetup: boolean) => void = (): void => {};
  @State private isOpen: boolean = false;
  @State private automaticSetup: boolean = false;
  @State private setupWritable: boolean = false;
  @State private loading: boolean = false;
  @State private busy: boolean = false;
  @State private conflict: boolean = false;
  @State @Watch('noticeChanged') private notice: ResourceStr = '';
  @State private advanced: boolean = false;
  @State private original: DesktopDeepSeekProviderDocument | undefined = undefined;
  @State private credential: DesktopDeepSeekCredential | undefined = undefined;
  @State @Watch('keyDraftChanged') private keyDraft: string = '';
  @State @Watch('keyStatusChanged') private keyClearPending: boolean = false;
  @State @Watch('keyStatusChanged') private keyClearApplied: boolean = false;
  @State private endpoint: string = '';
  @State private models: PiAiModelRow[] = [];
  @State private modelsOverridden: boolean = false;
  @State private draftVersion: number = 0;
  @State private retryDocument: DesktopRetryDocument | undefined = undefined;
  @State private retryChange: DesktopRetryChange = { operations: [], problem: '', problemField: '' };
  @State private authHelp: boolean = false;
  @State private helpHovered: boolean = false;
  @State private helpFocused: boolean = false;
  @State private endpointFocused: boolean = false;
  @State private advancedHovered: boolean = false;
  /** R13 V-05：EditorFooter 两个动作的 hover 底（secondary→hover-solid / primary→primary-hover）。 */
  @State private cancelHovered: boolean = false;
  @State private saveHovered: boolean = false;
  @State private editHovered: boolean = false;
  private generation: number = 0;
  private setupDismissed: boolean = false;
  /** 最近一次已播报的密钥错误码 / 状态文案键，避免同一状态重复播报。 */
  private lastKeyProblem: string = '';
  private lastNotice: string = '';
  private lastKeyStatus: string = '';

  aboutToAppear(): void { this.setupChanged(); this.nativeEditChanged(); }

  aboutToDisappear(): void { this.closeEditor(); }

  /** 动态播报（SDK 无 live region，用官方 announce 事件，不打断当前播报）。 */
  private announce(value: ResourceStr): void {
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

  private noticeKey(value: ResourceStr): string {
    return typeof value === 'string' ? 's:' + value : 'r:' + String(value.id);
  }

  private keyDraftChanged(): void {
    const problem = deepSeekApiKeyProblem(this.keyDraft);
    if (problem === '') { this.lastKeyProblem = ''; return; }
    if (problem === this.lastKeyProblem) { return; }
    this.lastKeyProblem = problem;
    this.announce(this.keyProblem());
  }

  private noticeChanged(): void {
    if (this.notice === '') { this.lastNotice = ''; return; }
    const key = this.noticeKey(this.notice);
    if (key === this.lastNotice) { return; }
    this.lastNotice = key;
    this.announce(this.notice);
  }

  /** 凭据移除/替换状态文案（WebUI 提示文字 12/18）变化时单次播报。 */
  private keyStatusChanged(): void {
    if (!(this.credential?.source === 'file' && this.credential?.configured === true &&
        this.credential?.writable === true)) {
      this.lastKeyStatus = '';
      return;
    }
    const status: ResourceStr = this.keyClearApplied ? $r('app.string.desktop_deepseek_key_removed') :
      this.keyClearPending ? $r('app.string.desktop_deepseek_key_queued') :
        this.keyDraft.length > 0 ? $r('app.string.desktop_deepseek_key_replace') :
          $r('app.string.desktop_deepseek_key_saved');
    const key = this.noticeKey(status);
    if (key === this.lastKeyStatus) { return; }
    this.lastKeyStatus = key;
    this.announce(status);
  }

  private setupChanged(): void {
    if (!this.desktopPage || !this.setupRequested) {
      if (this.automaticSetup && !this.busy) { this.closeEditor(); }
      return;
    }
    const description = this.setupDescription;
    if (description === undefined || this.setupDismissed) { return; }
    if (this.automaticSetup) {
      // Authorization is live. The editor still owns the revision and draft it started with.
      this.setupWritable = getBoolean(description, 'writable') === true;
      return;
    }
    if (this.isOpen) { return; }
    const document = readDesktopDeepSeekProvider(description);
    if (document === undefined) { return; }
    this.isOpen = true;
    this.automaticSetup = true;
    this.setupWritable = document.writable;
    this.credential = this.setupCredential;
    this.initializeEditor(document, description);
  }

  private setupCredentialChanged(): void {
    if (this.automaticSetup && !this.busy) { this.credential = this.setupCredential; }
  }

  private nativeEditChanged(): void {
    if (!this.desktopPage || this.automaticSetup || this.busy) { return; }
    if (this.nativeEditing && !this.isOpen) { this.openEditor(); }
    if (!this.nativeEditing && this.isOpen) { this.closeEditor(); }
  }

  private finishEditor(changed: boolean): void {
    const wasSetup = this.automaticSetup;
    if (wasSetup) { this.setupDismissed = true; }
    this.closeEditor();
    this.onFinished(changed, wasSetup);
    if (!wasSetup) { this.setupChanged(); }
  }

  private closeEditor(): void {
    this.generation++;
    this.keyDraft = '';
    this.keyClearPending = false;
    this.keyClearApplied = false;
    this.authHelp = false;
    this.isOpen = false;
    this.automaticSetup = false;
    this.setupWritable = false;
    this.loading = false;
    if (this.busy) { this.busy = false; this.onBusy(false); }
    this.advanced = false;
    this.conflict = false;
    this.notice = '';
    this.original = undefined;
    this.credential = undefined;
    this.retryDocument = undefined;
    this.retryChange = { operations: [], problem: '', problemField: '' };
  }

  private initializeEditor(document: DesktopDeepSeekProviderDocument, description: Object | undefined): void {
    this.endpoint = document.userEndpoint;
    this.models = (document.userModels ?? document.inheritedModels).slice();
    this.modelsOverridden = document.userModels !== undefined;
    this.draftVersion++;
    this.retryDocument = readDesktopRetryDocument(description, DEEPSEEK_SETTINGS_NS, RETRY_PATH);
    this.original = document;
  }

  private async openEditor(): Promise<void> {
    this.closeEditor();
    if (this.desktopPage && this.setupDescription !== undefined) {
      const document = readDesktopDeepSeekProvider(this.setupDescription);
      this.isOpen = true;
      if (document === undefined) { this.notice = $r('app.string.desktop_deepseek_unavailable'); return; }
      this.credential = this.setupCredential;
      this.initializeEditor(document, this.setupDescription);
      return;
    }
    const generation = this.generation;
    this.isOpen = true;
    this.loading = true;
    const hub = SessionHub.shared();
    try {
      const reply = await hub.readSettingsDescription();
      if (generation !== this.generation) { return; }
      const document = reply.ok ? readDesktopDeepSeekProvider(reply.value) : undefined;
      if (document === undefined) {
        this.notice = reply.ok ? $r('app.string.desktop_deepseek_unavailable') : desktopHostProblem(reply);
        return;
      }
      const credential = await hub.readCredentialDescription(document.credentialRef);
      if (generation !== this.generation) { return; }
      this.credential = credential.ok ? readDesktopDeepSeekCredential(credential.value, document.credentialRef) : undefined;
      this.initializeEditor(document, reply.value);
    } catch (_) {
      if (generation === this.generation) { this.notice = $r('app.string.desktop_deepseek_unavailable'); }
    } finally {
      if (generation === this.generation) { this.loading = false; }
    }
  }

  private canEdit(): boolean {
    const original = this.original;
    if (original === undefined) { return false; }
    const writable = this.automaticSetup ? this.setupWritable : this.desktopPage && this.setupDescription !== undefined ?
      getBoolean(this.setupDescription, 'writable') === true : original.writable;
    return writable && !this.loading && !this.busy && !this.conflict;
  }

  private changeModels(models: PiAiModelRow[]): void {
    if (!this.canEdit()) { return; }
    if (deepSeekCatalogEqual(this.models, models) && desktopDeepSeekCatalogProblem(models) === '') { return; }
    this.models = models;
    this.modelsOverridden = true;
  }

  private restoreModels(): void {
    if (!this.canEdit() || this.original === undefined) { return; }
    this.models = this.original.inheritedModels.slice();
    this.modelsOverridden = false;
    this.draftVersion++;
  }

  private keyProblem(): ResourceStr {
    const problem = deepSeekApiKeyProblem(this.keyDraft);
    if (problem === 'blank') { return $r('app.string.desktop_deepseek_key_blank'); }
    return problem ? $r('app.string.desktop_deepseek_key_format') : '';
  }

  private credentialRef(): string { return this.original?.credentialRef ?? ''; }

  private keyPlaceholder(): ResourceStr {
    if (this.credential?.configured === true && this.credential.source === 'file' && !this.keyClearPending) {
      return this.credential.masked || '••••••••';
    }
    return $r('app.string.desktop_deepseek_key_placeholder', this.credentialRef());
  }

  private endpointPlaceholder(): ResourceStr {
    return this.original?.inheritedEndpoint || $r('app.string.desktop_deepseek_endpoint_placeholder');
  }

  /** ProviderEditor.tsx:635-642：端点输入 aria-label={baseUrl} + aria-describedby 指向提示/验证错误。 */
  private endpointDescription(): Resource {
    const original = this.original;
    if (original === undefined) { return $r('app.string.desktop_deepseek_endpoint_hint'); }
    const endpoint = this.endpoint === original.userEndpoint ? this.endpoint : this.endpoint.trim();
    if (endpoint && endpoint !== original.userEndpoint && !checkBaseURL(endpoint).ok) {
      return $r('app.string.desktop_deepseek_endpoint_invalid');
    }
    return $r('app.string.desktop_deepseek_endpoint_hint');
  }

  private async save(): Promise<void> {
    const original = this.original;
    if (!this.canEdit() || original === undefined) { return; }
    this.notice = '';
    if (this.modelsOverridden && desktopDeepSeekCatalogProblem(this.models) !== '') {
      return;
    }
    const endpoint = this.endpoint === original.userEndpoint ? this.endpoint : this.endpoint.trim();
    if (endpoint && endpoint !== original.userEndpoint && !checkBaseURL(endpoint).ok) {
      this.advanced = true;
      this.notice = $r('app.string.desktop_deepseek_endpoint_invalid');
      return;
    }
    if (this.keyProblem() !== '' || this.retryChange.problem) { return; }
    const operations = deepSeekProviderOperations(original, endpoint, this.modelsOverridden, this.models,
      this.retryChange.operations);
    const generation = this.generation;
    const hub = SessionHub.shared();
    this.busy = true;
    this.onBusy(true);
    try {
      if (this.keyClearPending && !this.keyClearApplied) {
        const cleared = await hub.unsetCredential(original.credentialRef);
        if (generation !== this.generation) { return; }
        if (!cleared.ok) { this.notice = cleared.message; return; }
        this.keyClearApplied = true;
      }
      if (operations.length > 0) {
        const write = await hub.mutateSettingPaths(DEEPSEEK_SETTINGS_NS, operations, original.revision);
        if (generation !== this.generation) { return; }
        if (write.outcome !== SettingsWriteOutcome.OK) {
          this.conflict = write.outcome === SettingsWriteOutcome.CONFLICT;
          this.notice = write.message;
          return;
        }
        this.original = { revision: write.actualRevision, writable: original.writable,
          credentialRef: original.credentialRef, userEndpoint: endpoint, inheritedEndpoint: original.inheritedEndpoint,
          contextCapacity: original.contextCapacity, outputCapacity: original.outputCapacity,
          inheritedModels: original.inheritedModels, userModels: this.modelsOverridden ? this.models.slice() : undefined };
        this.retryChange = { operations: [], problem: '', problemField: '' };
      }
      const key = this.keyDraft.trim();
      if (key.length > 0) {
        const credential = await hub.setCredential(original.credentialRef, key);
        if (generation !== this.generation) { return; }
        if (!credential.ok) {
          this.notice = operations.length > 0 ? $r('app.string.desktop_deepseek_key_after_settings', credential.message) :
            credential.message;
          if (operations.length > 0 && this.retryDocument !== undefined) {
            const current = await hub.readSettingsDescription();
            if (generation === this.generation && current.ok) {
              const document = readDesktopRetryDocument(current.value, DEEPSEEK_SETTINGS_NS, RETRY_PATH);
              if (document?.revision === this.original?.revision) { this.retryDocument = document; }
            }
          }
          return;
        }
      }
      this.finishEditor(true);
    } catch (_) {
      if (generation === this.generation) { this.notice = $r('app.string.desktop_deepseek_save_failed'); }
    } finally {
      if (generation === this.generation) {
        this.busy = false;
        this.onBusy(false);
        this.setupChanged();
      }
    }
  }

  @Builder
  private CredentialHelp() {
    Text($r('app.string.desktop_deepseek_key_help', this.credentialRef())).fontSize(Fs.CAPTION)
      .padding(12).constraintSize({ maxWidth: 300 }).fontColor($r('sys.color.font_primary'))
  }

  @Builder
  private Credential() {
    // WebUI ProviderEditor `.field`（ModelsSection.module.css:300-305）：gap 6；
    // `.fieldLabel`（:563-571）：12/18、500、label-secondary；`.helpButton`（:600-612）：16×16、
    // 0.5 l3 发丝、11/15 tertiary。
    Column({ space: 6 }) {
      Row({ space: 10 }) {
        Text($r('app.string.desktop_deepseek_key_label')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI .fieldLabel 12/18（W:ModelsSection.module.css:563）
          .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary'))
        Button('?', { buttonStyle: ButtonStyleMode.TEXTUAL }).width(16).height(16).padding(0)
          .fontSize(Fs.MICRO).fontColor(this.helpHovered || this.helpFocused ?
            $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
          .borderRadius(Radius.PILL)
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.helpHovered || this.helpFocused ?
            $r('sys.color.font_tertiary') : $r('app.color.desktop_hairline_l3') })
          .backgroundColor(Color.Transparent).focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_deepseek_auth_help'))
          .accessibilitySelected(this.authHelp)
          .onHover((hovered: boolean): void => { this.helpHovered = hovered; })
          .onFocus((): void => { this.helpFocused = true; })
          .onBlur((): void => { this.helpFocused = false; })
          .onClick((): void => { this.authHelp = !this.authHelp; })
          .bindPopup(this.authHelp, { builder: this.CredentialHelp(), placement: Placement.Right, enableArrow: false,
            systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
            onStateChange: (event): void => { if (!event.isVisible) { this.authHelp = false; } } })
      }.width('100%').alignItems(VerticalAlign.Center)
      DesktopProviderSecret({ draft: this.keyDraft, placeholder: this.keyPlaceholder(), fieldKey: 'desktopDeepSeekProviderKey',
        errorText: this.keyProblem(),
        invalid: this.keyProblem() !== '',
        accessibleLabel: $r('app.string.desktop_deepseek_key_label'), editable: this.canEdit() && !this.keyClearApplied &&
          (this.desktopPage || this.credential?.writable !== false),
        onEdit: (value: string): void => {
          if (value === this.keyDraft) { return; }
          this.keyDraft = value;
          this.keyClearPending = false;
        } })
      if (this.keyProblem() !== '') {
        Text(this.keyProblem()).key('desktopDeepSeekProviderKeyError').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1186）
          .fontColor($r('app.color.desktop_state_error_primary')).width('100%')
      }
      if (this.credential?.source === 'file' && this.credential?.configured === true && this.credential?.writable === true) {
        if (this.keyDraft.length === 0 && !this.keyClearApplied) {
          Button(this.keyClearPending ? $r('app.string.desktop_deepseek_key_keep') :
            $r('app.string.desktop_deepseek_key_clear'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopDeepSeekProviderKeyClear').enabled(this.canEdit())
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.keyClearPending = !this.keyClearPending; }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }
        Text(this.keyClearApplied ? $r('app.string.desktop_deepseek_key_removed') : this.keyClearPending ?
          $r('app.string.desktop_deepseek_key_queued') : this.keyDraft.length > 0 ?
          $r('app.string.desktop_deepseek_key_replace') : $r('app.string.desktop_deepseek_key_saved'))
          .fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 提示文字 12/18（W:ModelsSection.module.css:22-41）
          .fontColor($r('sys.color.font_secondary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Editor() {
    // WebUI `.editor`（ModelsSection.module.css:253-258）：gap 14。
    Column({ space: 14 }) {
      if (this.automaticSetup) {
        Flex({ alignItems: ItemAlign.Baseline }) {
          Text($r('app.string.desktop_deepseek_provider')).fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Medium)
          Text($r('app.string.desktop_deepseek_route')).fontSize(Fs.CAPTION).lineHeight(18).margin({ left: 8 })
            .fontColor($r('sys.color.font_tertiary'))
        }.key('desktopDeepSeekSetupTitle').width('100%')
      }
      this.Credential()
      // WebUI ProviderEditor（ProviderEditor.tsx:568-597）顺序：凭据字段 → 模型折叠区 →
      // 高级设置折叠区。DeepSeekModelsEditor 自身是 FoldSection `.fold`（ModelsSection.module.css:537-543）。
      DesktopDeepSeekModelsEditor({ models: this.models, overridden: this.modelsOverridden, disabled: !this.canEdit(),
        draftVersion: this.draftVersion, defaultContextWindow: this.original?.contextCapacity ?? 0,
        defaultMaxTokens: this.original?.outputCapacity ?? 0,
        onChange: (models: PiAiModelRow[]): void => { this.changeModels(models); },
        onReset: (): void => { this.restoreModels(); } })
      // WebUI FoldSection「高级设置」（ProviderEditor.tsx:597 / FoldSection.tsx:20-44）：
      // `.fold`（ModelsSection.module.css:537-543）：gap 12、padding-top 12、border-top 0.5 l2；
      // `.foldHead`（:545-551）：min-height 28、align center、gap 4 8；`.foldToggle`（:554-579）：
      // 13/20/500 label-primary、chevron 在标题后、gap 2、padding 2 2 2 4、margin-left -4、
      // radius-sm、hover interactive-bg-hover。
      Column({ space: Sp.M }) {
        Row({ space: Sp.S }) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 2 }) {
              Text($r('app.string.desktop_deepseek_advanced')).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI `.foldToggle` 13/20（W:ModelsSection.module.css:554-561）
                .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
              Image(this.advanced ? $r('app.media.dsh_queue_chevron_down_outline') :
                $r('app.media.dsh_browser_chevron_right_outline')).width(16).height(16).supportSvg2(true)
                .draggable(false).accessibilityLevel('no')
            }
          }.key('desktopDeepSeekProviderAdvanced').accessibilitySelected(this.advanced)
            .padding({ left: 4, right: 2, top: 2, bottom: 2 }).margin({ left: -4 })
            .borderRadius(Radius.S)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .backgroundColor(this.advancedHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            // R13 a11y #17：补展开/收起状态描述（R12-9 无障碍键）。
            .accessibilityStateDescription(this.advanced ?
              $r('app.string.desktop_a11y_section_expanded') : $r('app.string.desktop_a11y_section_collapsed'))
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.advancedHovered = hovered; })
            .onClick((): void => { this.advanced = !this.advanced; })
        }.width('100%').constraintSize({ minHeight: 28 }).alignItems(VerticalAlign.Center)
        Column({ space: Sp.M }) {
          // WebUI `.field`（ModelsSection.module.css:310-314）：gap 6；`.input`（:1065-1103）：32 高、
          // 0 10 内距、0.5 l4 发丝、radius-md(12)、14/22 label-primary、bg-layer-1、placeholder tertiary、
          // `:focus`（:1086-1089）描边 state-business-primary；`:disabled`（:1100-1103）opacity 0.6。
          Column({ space: 6 }) {
            Text($r('app.string.desktop_deepseek_endpoint')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI .fieldLabel 12/18（W:ModelsSection.module.css:316-324）
              .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_secondary')).width('100%')
            TextInput({ text: this.endpoint, placeholder: this.endpointPlaceholder() })
              .key('desktopDeepSeekProviderEndpoint').enabled(this.canEdit()).onChange((value: string): void => {
                this.endpoint = value;
              })
              .accessibilityText($r('app.string.desktop_deepseek_endpoint'))
              .accessibilityDescription(this.endpointDescription())
              .height(32).fontSize(Fs.SECONDARY).borderRadius(Radius.M)
              .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.endpointFocused ?
                $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
              .backgroundColor($r('app.color.desktop_surface_layer1'))
              .fontColor($r('sys.color.font_primary'))
              .padding({ left: 10, right: 10 })
              .placeholderColor($r('sys.color.font_tertiary'))
              .opacity(this.canEdit() ? 1 : 0.6)
              .onFocus((): void => { this.endpointFocused = true; })
              .onBlur((): void => { this.endpointFocused = false; })
            // WebUI `.advancedHint`（ModelsSection.module.css:376-381）：12/18 tertiary。
            Text($r('app.string.desktop_deepseek_endpoint_hint')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI .advancedHint 12/18（W:ModelsSection.module.css:376-381）
              .width('100%').fontColor($r('sys.color.font_tertiary'))
          }.width('100%').alignItems(HorizontalAlign.Start)
          if (this.retryDocument !== undefined) {
            DesktopRetryPolicy({ namespace: DEEPSEEK_SETTINGS_NS, path: RETRY_PATH, suppliedDocument: this.retryDocument,
              draftOnly: true, parentBusy: !this.canEdit(), onOperations: (change: DesktopRetryChange): void => {
                this.retryChange = change;
              } })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).visibility(this.advanced ? Visibility.Visible : Visibility.None)
          // R13 a11y #6：隐藏分支移出 Tab 序与读屏树（WebUI FoldSection 不渲染隐藏内容）。
          .enabled(this.advanced)
          .accessibilityLevel(this.advanced ? 'auto' : 'no-hide-descendants')
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 12 })
        .borderWidth({ top: DESKTOP_HAIRLINE_BORDER }).borderColor($r('app.color.desktop_hairline_l2'))
      if (this.notice !== '') {
        Text(this.notice).key('desktopDeepSeekProviderError').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1181-1186）
          .width('100%').fontColor($r('app.color.desktop_state_error_primary'))
      }
      // R13 V-05：EditorFooter 两动作（ModelsSection.module.css:157-202）：
      // secondaryButton h36/pad 0 14/r12/14-22/label-primary + 0.5 border-l3 + hover hover-solid；
      // primaryButton h36/pad 0 14/r12/14-22/button-primary-fill/foreground + hover primary-hover；disabled 走 Button .4。
      Row({ space: 8 }) {
        Blank()
        Button($r('app.string.desktop_deepseek_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopDeepSeekProviderCancel').enabled(!this.busy)
          .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal).fontColor($r('sys.color.font_primary'))
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .backgroundColor(this.cancelHovered && !this.busy ? $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.cancelHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.finishEditor(false); })
        Button($r('app.string.desktop_deepseek_save'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopDeepSeekProviderSave').enabled(this.canEdit() && this.keyProblem() === '' &&
            !this.retryChange.problem && (!this.modelsOverridden || desktopDeepSeekCatalogProblem(this.models) === ''))
          .height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor(this.saveHovered && this.canEdit() ? $r('app.color.desktop_approval_primary_hover') :
            $r('app.color.desktop_action_fill'))
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.saveHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.save(); })
      }.width('100%')
    }.key('desktopDeepSeekProviderEditor').width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private ProviderRow() {
    // WebUI `.rowHead`（ModelsSection.module.css:72-77）：gap 10、min-height 28；
    // `.rowName`（:87-92）：14/22/500 label-primary；`.editorRoute`（:304-308）：12/18 tertiary，
    // 仅编辑态展示；`.rowActions .secondaryButton`（:228-235）：28 高、0 10 内距、radius-sm(8)、
    // 12/18、0.5 l3 描边、hover interactive-bg-hover-solid。
    Row({ space: 10 }) {
      Column({ space: 2 }) {
        Text($r('app.string.desktop_deepseek_provider')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI `.rowName` 14/22（W:ModelsSection.module.css:87-92）
          .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
        if (this.isOpen) {
          Text($r('app.string.desktop_deepseek_route')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.editorRoute` 12/18（W:ModelsSection.module.css:304-308）
            .fontColor($r('sys.color.font_tertiary'))
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (!this.isOpen) {
        if (this.credentials.some((entry: CredentialItem): boolean => entry.namespace === DEEPSEEK_SETTINGS_NS &&
            entry.configured)) {
          Text($r('app.string.desktop_deepseek_key_configured')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 行状态说明 12/18（W:ModelsSection.module.css:127-135）
            .fontColor($r('sys.color.font_secondary'))
        }
        Button($r('app.string.desktop_deepseek_edit'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopDeepSeekProviderEdit').height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary'))
          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l3') })
          .backgroundColor(this.editHovered ? $r('app.color.desktop_surface_hover_solid') : Color.Transparent)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => { this.editHovered = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.openEditor(); })
      }
    }.width('100%').constraintSize({ minHeight: 28 }).alignItems(VerticalAlign.Center)
  }

  build() {
    // WebUI：`.setupCard`（ModelsSection.module.css:506-516）gap 14 / radius-xl(20) / bg-module-platform /
    // padding 14/16、无描边；`.rowCard`（:53-61）gap 16 / padding 12/14 / settings-card-fill(layer2) /
    // border-l4；`.rowCardOpen`（:63-70）bg-module-platform / padding 14/16 / 发丝清透明。
    Column({ space: this.automaticSetup ? 14 : Sp.L }) {
      if (!this.automaticSetup) {
        if (this.desktopPage && this.nativeRow !== undefined) {
          DesktopModelProviderRowHead({ rowKey: this.nativeRow.provider, label: this.nativeRow.displayName,
            credential: desktopModelProviderBadge(false, this.nativeRow.credentialRef, this.nativeRow.credential?.configured),
            declared: this.nativeRow.declared, editable: true, editing: this.nativeEditing, onEdit: this.onToggleEdit })
        } else { this.ProviderRow() }
      }
      if (this.adapterError) {
        Text(this.adapterError).key('desktopDeepSeekProviderAdapterError').fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1186）
          .width('100%').fontColor($r('app.color.desktop_state_error_primary'))
      }
      if (this.loading) {
        // R13D-06：系统品牌色在暗色漏网 → 语义 tertiary（= WebUI 加载态灰）。
        LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary'))
      } else if (this.original !== undefined) {
        this.Editor()
      } else if (this.isOpen) {
        Text(this.notice).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI `.error` 12/18（W:ModelsSection.module.css:1186）
          .width('100%').fontColor($r('app.color.desktop_state_error_primary'))
        Row({ space: Sp.S }) {
          Button($r('app.string.desktop_deepseek_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopDeepSeekProviderCancel').focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.finishEditor(false); }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          Button($r('app.string.desktop_deepseek_reload'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.openEditor(); }).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }.width('100%')
      }
    }.key(this.automaticSetup ? 'desktopDeepSeekSetupCard' : 'desktopDeepSeekProviderCard')
      .width('100%').alignItems(HorizontalAlign.Start)
      .padding({ top: this.automaticSetup || this.isOpen ? 14 : 12, bottom: this.automaticSetup || this.isOpen ? 14 : 12,
        left: this.automaticSetup || this.isOpen ? 16 : 14, right: this.automaticSetup || this.isOpen ? 16 : 14 })
      .borderRadius(Radius.XL)
      .backgroundColor(this.automaticSetup || this.isOpen ? $r('app.color.composer_selector_fill') :
        $r('app.color.desktop_surface_layer2'))
      .border({ width: this.automaticSetup ? 0 : DESKTOP_HAIRLINE_BORDER,
        color: this.isOpen ? Color.Transparent : $r('app.color.desktop_hairline_l4') })
  }
}
