import { window } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { desktopFocusBox } from './DesktopFocus';
import { LLM_DISCOVER_MODELS_ENDPOINT } from 'dshcompat';
import { dialogMaterial } from 'platform';
import type { PiAiModelRow } from 'appstate';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopAdoptDiscoveredModels, desktopInitialDiscoveredModelIds,
  desktopPiAiProbeProblem, desktopPiAiProbeRequest, readDesktopDiscoveredPiAiModels } from './DesktopPiAiDiscoveryModel';
import { loadDesktopPluginComponentSearch } from './DesktopPluginComponentSearch';
import type { DesktopPluginComponentSearch, DesktopPluginComponentSearchKeys } from './DesktopPluginComponentSearch';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopPiAiModelDiscovery {
  host?: DesktopHostActions;
  @Prop @Watch('catalogChanged') catalogProvider: string = '';
  @Prop @Watch('probeChanged') provider: string = '';
  @Prop @Watch('probeChanged') endpoint: string = '';
  @Prop @Watch('probeChanged') api: string = '';
  @Prop @Watch('probeChanged') keyReference: string = '';
  @Prop @Watch('probeChanged') keyDraft: string = '';
  @Prop models: PiAiModelRow[] = [];
  @Prop unavailable: boolean = false;
  @Prop codeFamily: string = 'monospace';
  onAdopt: (models: PiAiModelRow[]) => void = (_models: PiAiModelRow[]): void => {};
  onFetchingChange: (fetching: boolean) => void = (_fetching: boolean): void => {};
  onCatalog: (provider: string, models: PiAiModelRow[]) => void = (_provider: string, _models: PiAiModelRow[]): void => {};
  @State private probing: boolean = false;
  @State @Watch('probeErrorChanged') private probeError: ResourceStr = '';
  @State private candidates: PiAiModelRow[] = [];
  @State private visibleCandidates: PiAiModelRow[] = [];
  @State private selected: string[] = [];
  @State private query: string = '';
  @State private searchPending: boolean = false;
  @State private searchFailed: boolean = false;
  @State private closeHovered: boolean = false;
  @State private hoveredButton: string = '';

  private fetchEnabled(): boolean {
    return this.host !== undefined && !this.unavailable && !this.probing && this.blockedLabel() === '';
  }

  private applyEnabled(): boolean {
    return !this.searchPending && !this.wouldClear();
  }
  private active: boolean = false;
  private announcedProbe: string = '';
  private announcedSearch: string = '';
  private requestVersion: number = 0;
  private catalogVersion: number = 0;
  private searchVersion: number = 0;
  private searchIndex?: DesktopPluginComponentSearch;
  private dialogVersion: number = 0;
  private dialogId: number = -1;

  aboutToAppear(): void {
    this.active = true;
    this.catalogChanged();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.requestVersion++;
    this.catalogVersion++;
    this.closePicker();
  }

  private probeChanged(): void {
    if (!this.active) { return; }
    this.requestVersion++;
    this.setFetching(false);
    this.closePicker();
    this.probeError = '';
  }

  private setFetching(fetching: boolean): void {
    this.probing = fetching;
    this.onFetchingChange(fetching);
  }

  private async catalogChanged(): Promise<void> {
    const version = ++this.catalogVersion;
    const host = this.host;
    const provider = this.catalogProvider;
    if (!this.active || host === undefined || !provider) { return; }
    let models: PiAiModelRow[] = [];
    let failure: ResourceStr = '';
    try {
      const result = await host.call(LLM_DISCOVER_MODELS_ENDPOINT, desktopPiAiProbeRequest(provider, '', '', ''),
        15000, undefined, true);
      if (result.ok) { models = readDesktopDiscoveredPiAiModels(result.value); }
      else { failure = result.error?.message || $r('app.string.desktop_model_discover_failed'); }
    } catch (_) {
      failure = $r('app.string.desktop_model_discover_failed');
    }
    if (!this.active || version !== this.catalogVersion || this.host !== host || this.catalogProvider !== provider) { return; }
    this.onCatalog(provider, models);
    if (!this.probing) { this.probeError = failure; }
  }

  private blockedLabel(): ResourceStr {
    switch (desktopPiAiProbeProblem(this.provider, this.endpoint, this.api, this.keyReference, this.keyDraft)) {
      case 'needs-endpoint': return $r('app.string.desktop_model_discover_needs_url');
      case 'invalid-endpoint': return $r('app.string.desktop_model_discover_invalid_url');
      case 'required-key': return $r('app.string.desktop_model_discover_required_key');
      case 'blank-key': return $r('app.string.desktop_model_discover_blank_key');
      case 'invalid-key': return $r('app.string.desktop_model_discover_invalid_key');
      default: return '';
    }
  }

  private blockedDescription(): string {
    const label = this.blockedLabel();
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  private localized(resource: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? '';
  }

  private announce(message: ResourceStr): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
    else { event.textResourceAnnouncedForAccessibility = message; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private probeErrorText(): string {
    const value = this.probeError;
    if (typeof value === 'string') { return value; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(value.id) ?? '';
  }

  /** ModelsSection 探测错误（role=alert）：错误文本变化时播报一次，以文本为键去重。 */
  private probeErrorChanged(): void {
    if (!this.active) { this.announcedProbe = ''; return; }
    if (this.probeError === '') { this.announcedProbe = ''; return; }
    const key = this.probeErrorText();
    if (key.length === 0 || key === this.announcedProbe) { return; }
    this.announcedProbe = key;
    this.announce(this.probeError);
  }

  private searchStatusText(): string {
    if (this.searchPending) { return this.localized($r('app.string.desktop_model_discover_search_pending')); }
    if (this.searchFailed) { return this.localized($r('app.string.desktop_model_discover_search_failed')); }
    return this.localized($r('app.string.desktop_model_discover_no_matches'));
  }

  /** ModelsSection 候选空态 role=status：筛选结果状态落定后播报；同一状态/查询不重复。 */
  private announceSearchState(): void {
    if (!this.active || this.candidates.length === 0) { this.announcedSearch = ''; return; }
    if (this.visibleCandidates.length > 0) { this.announcedSearch = ''; return; }
    const kind = this.searchPending ? 'pending' : (this.searchFailed ? 'failed' : 'no-matches');
    const key = kind + ':' + (kind === 'no-matches' ? this.query : '');
    if (key === this.announcedSearch) { return; }
    this.announcedSearch = key;
    if (this.searchPending) { this.announce($r('app.string.desktop_model_discover_search_pending')); }
    else if (this.searchFailed) { this.announce($r('app.string.desktop_model_discover_search_failed')); }
    else { this.announce($r('app.string.desktop_model_discover_no_matches')); }
  }

  private probeStateDescription(): string {
    return this.probing ? this.localized($r('app.string.desktop_model_discover_loading')) : '';
  }

  private async fetchModels(): Promise<void> {
    const host = this.host;
    if (!this.active || host === undefined || this.unavailable || this.probing || this.candidates.length > 0 ||
        this.blockedLabel() !== '') { return; }
    const requestVersion = ++this.requestVersion;
    const catalogProvider = this.catalogProvider;
    this.setFetching(true);
    this.probeError = '';
    const key = this.keyDraft.trim();
    try {
      const request = desktopPiAiProbeRequest(this.provider, this.endpoint.trim(), this.api, key);
      const reply = await host.call(LLM_DISCOVER_MODELS_ENDPOINT, request, 15000, undefined, true);
      if (!this.active || requestVersion !== this.requestVersion || this.host !== host) { return; }
      if (!reply.ok) {
        const problem = reply.error?.message ?? '';
        this.probeError = (key ? problem.split(key).join('••••') : problem) ||
          $r('app.string.desktop_model_discover_failed');
        return;
      }
      const candidates = readDesktopDiscoveredPiAiModels(reply.value);
      if (catalogProvider && this.catalogProvider === catalogProvider && this.provider === catalogProvider) {
        this.catalogVersion++;
        this.onCatalog(catalogProvider, candidates);
      }
      if (candidates.length === 0) { this.probeError = $r('app.string.desktop_model_discover_empty'); return; }
      this.candidates = candidates;
      this.visibleCandidates = candidates;
      this.selected = desktopInitialDiscoveredModelIds(this.models, candidates);
      this.query = '';
      this.announceSearchState();
      await this.openPicker();
    } catch (_) {
      if (this.active && requestVersion === this.requestVersion) {
        this.probeError = $r('app.string.desktop_model_discover_failed');
      }
    } finally {
      if (this.active && requestVersion === this.requestVersion) { this.setFetching(false); }
    }
  }

  private async openPicker(): Promise<void> {
    const version = ++this.dialogVersion;
    const ui = this.getUIContext();
    const prompt = ui.getPromptAction();
    const material = dialogMaterial();
    let width = 520;
    const name = ui.getWindowName();
    if (name) {
      try { width = Math.min(width, Math.max(1, ui.px2vp(window.findWindow(name).getWindowProperties().windowRect.width) - 32)); }
      catch (_) {}
    }
    try {
      const id = await prompt.openCustomDialog({ builder: (): void => { this.Picker(); },
        alignment: DialogAlignment.Center, width: width, autoCancel: true, cornerRadius: 28, systemMaterial: material,
        backgroundColor: material === undefined ? $r('app.color.desktop_settings_surface') : undefined,
        onDidDisappear: (): void => {
          if (version === this.dialogVersion) {
            this.dialogId = -1;
            this.closePicker();
          }
        } });
      if (this.active && version === this.dialogVersion) { this.dialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (version === this.dialogVersion) {
        this.closePicker();
        this.probeError = $r('app.string.desktop_model_discover_failed');
      }
    }
  }

  private closePicker(): void {
    this.dialogVersion++;
    this.searchVersion++;
    const id = this.dialogId;
    this.dialogId = -1;
    this.candidates = [];
    this.visibleCandidates = [];
    this.selected = [];
    this.query = '';
    this.searchIndex = undefined;
    this.searchPending = false;
    this.searchFailed = false;
    this.announceSearchState();
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private queryChanged(query: string): void {
    if (query === this.query && !this.searchFailed) { return; }
    this.query = query;
    const version = ++this.searchVersion;
    this.searchFailed = false;
    if (!query.trim()) {
      this.visibleCandidates = this.candidates;
      this.searchPending = false;
    } else if (this.searchIndex !== undefined) {
      this.showMatches(this.searchIndex);
    } else {
      this.visibleCandidates = [];
      this.searchPending = true;
      this.prepareSearch(version);
    }
    this.announceSearchState();
  }

  private async prepareSearch(version: number): Promise<void> {
    try {
      const factory = await loadDesktopPluginComponentSearch();
      if (!this.active || version !== this.searchVersion) { return; }
      const keys = this.candidates.map((model: PiAiModelRow): DesktopPluginComponentSearchKeys => ({
        fuzzy: [model.id, model.name], substring: []
      }));
      const index = factory(keys);
      this.showMatches(index);
      this.searchIndex = index;
    } catch (_) {
      if (version === this.searchVersion) {
        this.searchPending = false;
        this.searchFailed = true;
        this.announceSearchState();
      }
    }
  }

  private showMatches(index: DesktopPluginComponentSearch): void {
    const rows = this.candidates;
    this.visibleCandidates = index(this.query).map((position: number): PiAiModelRow => rows[position]);
    this.searchPending = false;
    this.announceSearchState();
  }

  private allVisibleSelected(): boolean {
    const visible = this.visibleCandidates;
    return visible.length > 0 && visible.every((row: PiAiModelRow): boolean => this.selected.includes(row.id));
  }

  private selectVisible(): void {
    const visible = this.visibleCandidates;
    if (visible.length === 0) { return; }
    const checked = !this.allVisibleSelected();
    const selected = new Set<string>(this.selected);
    for (const model of visible) {
      if (checked) { selected.add(model.id); } else { selected.delete(model.id); }
    }
    this.selected = Array.from(selected);
  }

  private applySelection(): void {
    if (!this.active || this.searchPending || this.candidates.length === 0) { return; }
    const rows = desktopAdoptDiscoveredModels(this.models, this.candidates, this.selected);
    if (this.models.length > 0 && rows.length === 0) { return; }
    this.onAdopt(rows);
    this.closePicker();
  }

  private wouldClear(): boolean {
    return this.models.length > 0 && desktopAdoptDiscoveredModels(this.models, this.candidates, this.selected).length === 0;
  }

  @Builder
  private Picker() {
    // Modal.module.css:33-43,70-84,133-151：header 22/24/12，标题 16/24/500，header→正文 8，footer 上 20，底 24。
    // ModelsSection.module.css:1257-1308：candidateToolbar gap 8/margin-bottom 6，candidateList gap 2，candidateEmpty margin 24 0、13/20。
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_model_discover_title')).fontSize(Fs.TITLE_S).lineHeight(24) // token-exempt: WebUI 弹窗标题 16/24
          .fontWeight(FontWeight.Medium).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).draggable(false)
            .accessibilityLevel('no')
        }.key('desktopModelDiscoveryClose').width(28).height(28).padding(0).borderRadius(Radius.S)
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.desktop_settings_close'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.closePicker(); })
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; })
          .hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Column({ space: 12 }) {
        Text($r('app.string.desktop_model_discover_description')).fontSize(Fs.SECONDARY).lineHeight(22).width('100%')
          .fontColor($r('sys.color.font_secondary'))
        Row({ space: 8 }) {
          TextInput({ text: this.query, placeholder: $r('app.string.desktop_model_discover_search') })
            .key('desktopModelDiscoverySearch').defaultFocus(true).height(34).fontSize(Fs.SECONDARY).layoutWeight(1)
            .accessibilityText($r('app.string.desktop_model_discover_search')).onChange((text: string): void => {
              this.queryChanged(text);
            })
          Button(this.allVisibleSelected() ? $r('app.string.desktop_model_discover_deselect_all') :
            $r('app.string.desktop_model_discover_select_all'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopModelDiscoverySelectVisible').height(34).fontSize(Fs.COMPACT)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .enabled(this.visibleCandidates.length > 0).onClick((): void => { this.selectVisible(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        }.width('100%').margin({ bottom: 6 })
      }.width('100%').padding({ left: 24, right: 24, top: 8 })
      if (this.visibleCandidates.length === 0) {
        Text(this.searchPending ? $r('app.string.desktop_model_discover_search_pending') : this.searchFailed ?
          $r('app.string.desktop_model_discover_search_failed') : $r('app.string.desktop_model_discover_no_matches'))
          .key('desktopModelDiscoverySearchStatus').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI `.candidateEmpty` 13/20
          .width('100%').padding({ left: 24, right: 24 }).margin({ top: 24, bottom: 24 })
          .fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
          .accessibilityDescription(this.searchStatusText())
      } else {
        List({ space: 2 }) {
          ForEach(this.visibleCandidates, (model: PiAiModelRow): void => {
            ListItem() {
              Row({ space: 8 }) {
                Checkbox({ name: model.id, group: 'desktop-discover-models' })
                  .key('desktopModelDiscoveryOption-' + model.id).select(this.selected.includes(model.id))
                  .accessibilityText(model.id).accessibilityDescription(model.name)
                  .onChange((checked: boolean): void => { this.selectModel(model.id, checked); })
                Text(model.id).fontFamily(this.codeFamily).fontSize(Fs.COMPACT).maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
                  .onClick((): void => { this.selectModel(model.id, !this.selected.includes(model.id)); })
              }.width('100%').height(30).padding({ left: 8, right: 8 }).borderRadius(Radius.M)
            }
          }, (model: PiAiModelRow): string => model.id)
        }.width('100%').height(Math.min(320, this.visibleCandidates.length * 32)).scrollBar(BarState.Auto)
        .padding({ left: 24, right: 24 })
        .fadingEdge(true)
      }
      if (this.wouldClear()) {
        Text($r('app.string.desktop_model_discover_keep_one')).fontSize(Fs.COMPACT).width('100%')
          .padding({ left: 24, right: 24 })
          .fontColor($r('sys.color.font_secondary'))
      }
      // WebUI ModelListEditor.tsx:480-491 + Button.module.css:2-25,56-66：底部两钮均为 outline md（h36/r12/0 14/14 22/
      // 0.5 border-l3/透明底，hover interactive-bg-hover），应用钮禁用（emptiesList/searchPending）opacity .4，非主蓝实底。
      Row({ space: 8 }) {
        Button($r('app.string.desktop_model_discover_cancel'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopModelDiscoveryCancel').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.hoveredButton === 'pickerCancel' ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .onHover((isHover: boolean): void => { this.hoveredButton = isHover ? 'pickerCancel' : ''; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.closePicker(); }).hoverEffect(HoverEffect.None)
        Button($r('app.string.desktop_model_discover_apply'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopModelDiscoveryApply').enabled(this.applyEnabled()).height(36)
          .padding({ left: 14, right: 14 }).borderRadius(Radius.M)
          .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.hoveredButton === 'pickerApply' && this.applyEnabled() ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .opacity(this.applyEnabled() ? 1 : 0.4)
          .onHover((isHover: boolean): void => {
            this.hoveredButton = isHover && this.applyEnabled() ? 'pickerApply' : '';
          })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.applySelection(); }).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End).padding({ left: 24, right: 24, top: 20, bottom: 24 })
    }.key('desktopModelDiscoveryDialog').width('100%')
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_model_discover_title'))
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        event.stopPropagation();
        this.closePicker();
        return true;
      })
  }

  private selectModel(id: string, checked: boolean): void {
    const selected = new Set<string>(this.selected);
    if (checked) { selected.add(id); } else { selected.delete(id); }
    this.selected = Array.from(selected);
  }

  build() {
    Column({ space: 4 }) {
      Row() {
        // WebUI ModelListEditor.tsx:415-426 + Button.module.css:18-21,28-34,56-66：获取模型 outline sm（h28/r8/0 10/12 18/
        // 0.5 border-l3/透明底，hover interactive-bg-hover，禁用 opacity .4）。
        Button(this.probing ? $r('app.string.desktop_model_discover_loading') : $r('app.string.desktop_model_discover_fetch'),
          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopModelDiscoveryFetch').fontSize(Fs.CAPTION) // token-exempt: Button.module.css .sm 12/18
          .height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
          .fontColor($r('sys.color.font_primary'))
          .backgroundColor(this.hoveredButton === 'fetch' && this.fetchEnabled() ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .accessibilityDescription(this.blockedDescription())
          .accessibilityStateDescription(this.probeStateDescription())
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(this.fetchEnabled()).opacity(this.fetchEnabled() ? 1 : 0.4)
          .onHover((isHover: boolean): void => {
            this.hoveredButton = isHover && this.fetchEnabled() ? 'fetch' : '';
          })
          .onClick((): void => { this.fetchModels(); }).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End)
      if (this.probeError !== '') {
        Text(this.probeError).key('desktopModelDiscoveryError').fontSize(Fs.COMPACT).width('100%')
          .fontColor($r('app.color.desktop_state_error_primary'))
          .accessibilityDescription(this.probeErrorText())
      }
    }.width('100%')
  }
}
