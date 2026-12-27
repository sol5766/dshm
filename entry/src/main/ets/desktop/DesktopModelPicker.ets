// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { curves, window } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import type { ModelOption, ModelSelection } from 'appstate';
import { desktopLocalizedText } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopFilterModelGroups, desktopModelEffort, desktopModelMatches } from './DesktopModelCatalog';
import type { DesktopModelCatalog, DesktopModelFailure, DesktopModelGroup } from './DesktopModelCatalog';
import { controlMaterial, motionDuration } from 'platform';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_LG, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

const MODEL_PICKER_META_LINE: number = 16;
const MODEL_PICKER_BADGE_LINE: number = 17;
const MODEL_PICKER_ROOT_WIDTH: number = 240;
const MODEL_PICKER_PANE_WIDTH: number = 420;
const MODEL_PICKER_VIEWPORT_INSET: number = 24;

@Component
export struct DesktopModelPicker {
  @Prop @Watch('sessionChanged') sessionId: string = '';
  @Prop @Watch('catalogChanged') catalog: DesktopModelCatalog | undefined = undefined;
  @Prop selection: ModelSelection | undefined = undefined;
  @Prop @Watch('syncAnnouncement') loading: boolean = false;
  @Prop @Watch('syncAnnouncement') problem: ResourceStr = '';
  @Prop busy: boolean = false;
  @Prop availableTriggerWidth: number = -1;
  @Prop placement: Placement = Placement.TopLeft;
  @Prop hasTeam: boolean = false;
  @Prop teamEnabled: boolean = false;
  @Prop teamReady: boolean = false;
  @Prop teamUsed: boolean = false;
  @Prop teamSaving: boolean = false;
  @Prop @Watch('syncAnnouncement') teamProblem: ResourceStr = '';
  onLoad: (refresh: boolean) => void = (): void => {};
  onSettings: () => void = (): void => {};
  onTeamMode: (enabled: boolean) => void = (): void => {};
  onSelect: (selection: ModelSelection) => Promise<string> = (): Promise<string> => Promise.resolve('');

  @State private opened: boolean = false;
  @State private pane: string = 'root';
  @State private query: string = '';
  @State private groups: DesktopModelGroup[] = [];
  @State private highlighted: number = -1;
  @State private hoverKey: string = '';
  @State private focusKey: string = '';
  @State private triggerHovered: boolean = false;
  @State private saving: boolean = false;
  @State private viewportWidth: number = 0;
  private rows: ModelOption[] = [];
  private chooseVersion: number = 0;
  private keyboard: boolean = false;
  private focusTimer: number = -1;
  private focusToken: number = 0;
  private viewportWindow?: window.Window;
  private readonly viewportChanged = (): void => { this.readPopupViewport(); };
  private readonly scroller: ListScroller = new ListScroller();
  /** 最近一次已播报的列表状态（空态 / 目录问题 / 团队失败），避免同一文案重复播报。 */
  private announcedState: string = '';

  aboutToDisappear(): void {
    this.chooseVersion++;
    this.cancelFocusPending();
    this.releasePopupViewport();
  }

  private cancelFocusPending(): void {
    this.focusToken++;
    if (this.focusTimer !== -1) {
      clearTimeout(this.focusTimer);
      this.focusTimer = -1;
    }
  }

  private captionText(res: ResourceStr): string {
    if (res === '') { return ''; }
    if (typeof res === 'string') { return res; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  /**
   * ModelSelect.tsx:682 空列表 role="status"（不打断）；目录问题 / 团队保存失败 role="alert"（立即播报）。
   * 只在模型列表 / 团队面板可见时播报，避免关闭状态下的旧文案重复朗读。
   */
  private syncAnnouncement(): void {
    let message: ResourceStr = '';
    let key = '';
    let urgent = false;
    if (this.opened && this.pane === 'models' && !this.loading) {
      if (this.problem !== '') {
        message = this.problem;
        key = 'p:' + this.captionText(this.problem);
        urgent = true;
      } else if (this.groups.length === 0) {
        message = this.query ? $r('app.string.desktop_chat_model_search_empty') : $r('app.string.desktop_chat_model_empty');
        key = 'e:' + this.query;
      }
    } else if (this.opened && this.pane === 'team' && this.teamProblem !== '') {
      message = this.teamProblem;
      key = 't:' + this.captionText(this.teamProblem);
      urgent = true;
    }
    if (key === '') {
      this.announcedState = '';
      return;
    }
    if (key === this.announcedState) { return; }
    this.announcedState = key;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo(
        urgent ? 'announceForAccessibility' : 'announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
      else { event.textResourceAnnouncedForAccessibility = message; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private pickerKey(part: string): string { return 'desktopModelPicker-' + part + '-' + this.sessionId; }

  private sessionChanged(): void {
    this.chooseVersion++;
    this.saving = false;
    this.cancelFocusPending();
    this.close();
  }

  private selectedModel(): ModelOption | undefined {
    const selected = this.selection;
    return selected === undefined ? undefined : this.catalog?.byProvider.get(selected.provider)?.get(selected.modelId);
  }

  private supportsEffort(): boolean { return this.selectedModel()?.supportsReasoning === true; }

  private effortName(id: string): string {
    const model = this.selectedModel();
    return model === undefined ? id : desktopModelEffort(model, id);
  }

  private effortCaption(): ResourceStr {
    const model = this.selectedModel();
    if (model === undefined) { return ''; }
    const id = this.selection?.effort || model.defaultEffort;
    return id ? desktopModelEffort(model, id) : $r('app.string.desktop_chat_effort_default');
  }

  private modelCaption(): ResourceStr {
    return this.selectedModel()?.modelName || (this.loading ? $r('app.string.desktop_chat_model_loading') :
      $r('app.string.desktop_chat_select_model'));
  }

  private triggerEffortCaption(): ResourceStr {
    if (this.supportsEffort()) { return this.effortCaption(); }
    return this.selectedModel() === undefined ? '' : this.selection?.effort ?? '';
  }

  private triggerTextWidth(text: ResourceStr, fontSize: number): number {
    const ui = this.getUIContext();
    return ui.px2vp(ui.getMeasureUtils().measureText({ textContent: text, fontSize: fontSize }));
  }

  private compactTrigger(): boolean {
    if (this.availableTriggerWidth < 0) { return false; }
    // Use the expanded contents even while rendering only the icon.
    const badge = desktopLocalizedText(this.selectedModel()?.badge, 'text');
    const effort = this.triggerEffortCaption();
    const width = 16 + (this.saving ? 13 : 12) + 13 + 10 +
      Math.min(360, this.triggerTextWidth(this.modelCaption(), 13)) +
      (badge ? 15 + this.triggerTextWidth(badge, 10) : 0) +
      (effort ? 5 + this.triggerTextWidth(effort, 12) : 0);
    return Math.ceil(width) > this.availableTriggerWidth;
  }

  private triggerSize(): SizeOptions {
    // ModelSelect.module.css:20,69-85：高恒 28；InputBar.module.css:288-291 窄态只隐藏文字，
    // 仍保留 16 图标 + 4 间距 + 12 箭头，加内距 8/4 得 44。
    return this.compactTrigger() ? { width: 44, height: 28 } : { height: 28 };
  }

  private triggerAccessibilityText(): string {
    // R18-1：走 captionText（数值 id 重载）。直接把 Resource 变量交给 getStringSync 会命中
    // `getStringSync(resource: Resource)` 重载，按 Resource 里编进的 bundleName/moduleName 找 HAP
    // 资源管理器；身份切换后缓存产物里的 bundleName 仍是旧值 → resMgr 为空 → 同步抛 9001002 并
    // 在 build 阶段带走进程。无选中/加载中/已选中（string）三种状态都由 captionText 统一收口。
    return this.captionText(this.modelCaption());
  }

  private canSearch(): boolean { return (this.catalog?.models.length ?? 0) > 4; }

  private providerName(id: string, name: string): ResourceStr {
    return id === 'deepseek-account' ? $r('app.string.desktop_chat_model_account_provider') : name;
  }

  private catalogChanged(): void {
    if (this.opened && this.pane === 'models') { this.updateResults(this.query); }
  }

  private updateResults(query: string): void {
    this.clearRowFeedback();
    this.query = this.canSearch() ? query : '';
    this.groups = desktopFilterModelGroups(this.catalog?.groups ?? [], this.query);
    this.rows = this.groups.flatMap((group: DesktopModelGroup): ModelOption[] => group.models);
    const selected = this.rows.findIndex((row: ModelOption): boolean => desktopModelMatches(row, this.selection));
    this.highlighted = this.rows.length === 0 ? -1 : (!this.query && selected >= 0 ? selected : 0);
    this.syncAnnouncement();
  }

  private show(keyboard: boolean): void {
    if (this.opened) { this.close(keyboard); return; }
    this.cancelFocusPending();
    this.clearRowFeedback();
    this.keyboard = keyboard;
    this.pane = this.selectedModel() === undefined ? 'models' : 'root';
    if (this.pane === 'models') { this.updateResults(''); }
    this.watchPopupViewport();
    this.opened = true;
    this.syncAnnouncement();
    this.onLoad(false);
  }

  private close(restoreFocus: boolean = false): void {
    const wasOpened = this.opened;
    this.clearRowFeedback();
    this.opened = false;
    this.releasePopupViewport();
    this.syncAnnouncement();
    if (!wasOpened) { return; }
    this.cancelFocusPending();
    if (restoreFocus) { this.focusAfterRender('trigger', true); }
  }

  private focusAfterRender(part: string, restoreTrigger: boolean = false): void {
    this.cancelFocusPending();
    const token = this.focusToken;
    const session = this.sessionId;
    const pane = this.pane;
    const opened = this.opened;
    const id = this.pickerKey(part);
    this.focusTimer = setTimeout((): void => {
      this.focusTimer = -1;
      if (token !== this.focusToken) { return; }
      if (this.sessionId !== session) { return; }
      if (this.opened !== opened) { return; }
      if (restoreTrigger ? opened : this.pane !== pane) { return; }
      try {
        this.getUIContext().getFocusController().requestFocus(id);
      } catch (_) {}
    }, 30);
  }

  private drill(pane: string): void {
    this.clearRowFeedback();
    this.pane = pane;
    if (pane === 'models') { this.updateResults(''); }
    this.syncAnnouncement();
    if (this.keyboard) { this.focusCurrentPane(); }
  }

  private focusCurrentPane(): void {
    const part = this.pane === 'models' ? (this.canSearch() ? 'search' : this.rowPart(this.rows[this.highlighted])) :
      this.pane === 'effort' ? 'effort-' + (this.selection?.effort || this.selectedModel()?.defaultEffort || 'default') :
        this.pane === 'team' ? 'team-switch' : 'models-entry';
    this.focusAfterRender(part);
  }

  private rowPart(row?: ModelOption): string {
    return row === undefined ? 'back' :
      `row-${row.provider.length}-${row.provider}-${row.modelId.length}-${row.modelId}`;
  }

  private indexOfRow(row: ModelOption): number {
    return this.rows.findIndex((candidate: ModelOption): boolean =>
      candidate.provider === row.provider && candidate.modelId === row.modelId);
  }

  private isHighlighted(row: ModelOption): boolean {
    const active = this.rows[this.highlighted];
    return active !== undefined && active.provider === row.provider && active.modelId === row.modelId;
  }

  private clearRowFeedback(): void {
    this.hoverKey = '';
    this.focusKey = '';
  }

  private rowActive(key: string): boolean {
    if (this.saving || this.busy) { return false; }
    return this.hoverKey === key || this.focusKey === key;
  }

  private updateHover(key: string, hovered: boolean): void {
    if (this.saving || this.busy) { return; }
    if (hovered) {
      this.hoverTransition((): void => { this.hoverKey = key; });
    } else if (this.hoverKey === key) {
      this.hoverTransition((): void => { this.hoverKey = ''; });
    }
  }

  private updateFocus(key: string, focused: boolean): void {
    if (focused) { this.focusKey = key; }
    else if (this.focusKey === key) { this.focusKey = ''; }
  }

  private effortKey(id: string): string { return 'effort-' + (id || 'default'); }

  /** Hover paint eases over 100ms so the row highlight does not jump on pointer entry. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, update);
  }

  private groupModels(id: string): ModelOption[] {
    return this.groups.find((group: DesktopModelGroup): boolean => group.id === id)?.models ?? [];
  }

  private back(): void {
    if (this.pane !== 'root' && (this.selectedModel() !== undefined || this.hasTeam)) {
      const from = this.pane;
      this.pane = 'root';
      if (this.keyboard) { this.focusAfterRender(from + '-entry'); }
    } else { this.close(this.keyboard); }
  }

  private moveModel(step: number): void {
    if (this.rows.length === 0) { return; }
    this.highlighted = (this.highlighted + this.rows.length + step) % this.rows.length;
    let at = this.highlighted;
    for (let group = 0; group < this.groups.length; group++) {
      const count = this.groups[group].models.length;
      if (at < count) {
        this.scroller.scrollToItemInGroup(group, at, false, ScrollAlign.AUTO);
        break;
      }
      at -= count;
    }
    if (!this.canSearch()) { this.focusAfterRender(this.rowPart(this.rows[this.highlighted])); }
  }

  private popupKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || !this.opened) { return false; }
    this.keyboard = true;
    const key = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE || (key === KeyCode.KEYCODE_TAB && event.getModifierKeyState?.(['Shift']))) {
      this.back();
      return true;
    }
    if (this.pane !== 'models' || this.saving) { return false; }
    if (key === KeyCode.KEYCODE_DPAD_UP || key === KeyCode.KEYCODE_DPAD_DOWN) {
      this.moveModel(key === KeyCode.KEYCODE_DPAD_UP ? -1 : 1);
      return true;
    }
    if ((key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_TAB) && this.highlighted >= 0) {
      this.chooseModel(this.rows[this.highlighted]);
      return true;
    }
    return false;
  }

  private chooseModel(model?: ModelOption): void {
    if (model === undefined) { return; }
    if (desktopModelMatches(model, this.selection)) { this.close(this.keyboard); return; }
    this.submit({ provider: model.provider, modelId: model.modelId, effort: '' });
  }

  private chooseEffort(id: string): void {
    const selection = this.selection;
    if (selection === undefined) { return; }
    if ((selection.effort || this.selectedModel()?.defaultEffort || '') === id) { this.close(this.keyboard); return; }
    this.submit({ provider: selection.provider, modelId: selection.modelId, effort: id });
  }

  private async submit(selection: ModelSelection): Promise<void> {
    if (this.saving || this.busy) { return; }
    const version = ++this.chooseVersion;
    this.saving = true;
    // R13 LOC-16：失败兜底文案资源化（此前硬编码中文，en_US 下仍显示中文）。
    let problem: ResourceStr;
    try { problem = await this.onSelect(selection); } catch (_) { problem = $r('app.string.desktop_settings_r14_model_picker_switch_failed'); }
    if (version !== this.chooseVersion) { return; }
    this.saving = false;
    if (!problem) { this.close(this.keyboard); }
    else { this.getUIContext().getPromptAction().showToast({ message: problem }); }
  }

  @Builder
  private Badge(model?: ModelOption) {
    if (desktopLocalizedText(model?.badge, 'text')) {
      Text(desktopLocalizedText(model?.badge, 'text')).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_BADGE_LINE).fontWeight(FontWeight.Medium)
        .padding({ left: 8, right: 8, top: 1, bottom: 1 }).maxLines(1).borderRadius(Radius.PILL)
        .backgroundColor($r('app.color.composer_selector_fill')).fontColor($r('app.color.desktop_surface_label_secondary'))
    }
  }

  @Builder
  private DrillRow(id: string, label: ResourceStr, value: ResourceStr) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // 二级入口行：ModelSelect.module.css:344-362 `.cell`（h34、r12、gap6、13/20、pad 0 8）。
      Row({ space: 6 }) {
        Text(label).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
        Text(value).fontSize(Fs.COMPACT).layoutWeight(1).maxLines(1).textAlign(TextAlign.End)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.desktop_surface_label_tertiary'))
        Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
      }.width('100%')
    }.key(this.pickerKey(id + '-entry')).width('100%').height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)
      .backgroundColor(this.rowActive('drill-' + id) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .focusable(true).defaultFocus(id === 'models').enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())
      .onClick((): void => { this.drill(id); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      .onHover((hovered: boolean): void => { this.updateHover('drill-' + id, hovered); })
      .onFocus((): void => { this.updateFocus('drill-' + id, true); })
      .onBlur((): void => { this.updateFocus('drill-' + id, false); })
  }

  @Builder
  private PaneTitle(title: ResourceStr) {
    if (this.selectedModel() !== undefined || this.hasTeam) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          Image($r('app.media.dsh_browser_chevron_left_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
          Text(title).fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium)
        }.width('100%')
      }.key(this.pickerKey('back')).width('100%').height(30).padding({ left: 6, right: 6 })
        .accessibilityText($r('app.string.desktop_chat_model_back')).focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.back(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.CAPTION)
    }
  }

  @Builder
  private ProviderHeading(group: DesktopModelGroup) {
    // WebUI 的分组标题不带底色：MenuGroup.module.css:19-29 .heading padding 4 7 2 / 11-16-500 / tertiary。
    Text(this.providerName(group.id, group.name)).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE).width('100%')
      .padding({ left: 7, right: 7, top: 4, bottom: 2 }).fontWeight(FontWeight.Medium)
      .fontColor($r('app.color.desktop_surface_label_tertiary'))
  }

  @Builder
  private ModelRow(row: ModelOption) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 6 }) {
        Row({ space: 4 }) {
          Text(row.modelName).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE)
            .fontColor(this.saving || this.busy ? $r('app.color.desktop_surface_label_dimmed') : $r('app.color.desktop_surface_label_primary')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          this.Badge(row)
        }
        Blank()
        Stack() {
          if (desktopModelMatches(row, this.selection)) {
            Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
          }
        }.width(14).height(14)
      }.width('100%')
    }.key(this.pickerKey(this.rowPart(row))).width('100%').height(34).borderRadius(Radius.M).padding({ left: 7, right: 7, top: 5, bottom: 5 })
      .backgroundColor(!this.saving && !this.busy && this.isHighlighted(row) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilitySelected(desktopModelMatches(row, this.selection)).enabled(!this.saving && !this.busy)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .onHover((hovered: boolean): void => {
        if (!hovered || this.saving || this.busy) { return; }
        this.highlighted = this.indexOfRow(row);
      })
      .onFocus((): void => {
        if (this.saving || this.busy) { return; }
        this.highlighted = this.indexOfRow(row);
      })
      .onClick((): void => { this.chooseModel(row); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
  }

  @Builder
  private CatalogIssue(name: ResourceStr, message: ResourceStr, warning: boolean) {
    Row({ space: 6 }) {
      Column({ space: 3 }) {
        Text(name).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE)
          .fontColor(warning ? $r('app.color.desktop_state_warn_label') : $r('app.color.desktop_state_error_primary'))
        Text(message).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          .fontColor(warning ? $r('app.color.desktop_state_warn_label') : $r('app.color.desktop_state_error_primary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Button($r('app.string.desktop_chat_model_reload'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .height(16).padding(0).enabled(!this.loading && !this.saving).focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.onLoad(true); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        .fontSize(Fs.MICRO).fontWeight(600)
        .fontColor(warning ? $r('app.color.desktop_state_warn_label') : $r('app.color.desktop_state_error_primary'))
    }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 7, right: 7, top: 6, bottom: 6 }).borderRadius(Radius.M)
      .margin({ bottom: 3 })
      .backgroundColor(warning ? $r('app.color.composer_selector_fill') : $r('app.color.desktop_surface_hover_danger'))
  }

  @Builder
  private ModelList() {
    this.PaneTitle($r('app.string.desktop_chat_model'))
    if (this.canSearch()) {
      Row({ space: 4 }) {
        TextInput({ text: this.query, placeholder: $r('app.string.desktop_chat_model_search') })
          .key(this.pickerKey('search')).height(26).layoutWeight(1).fontSize(Fs.CAPTION).lineHeight(MODEL_PICKER_META_LINE).enabled(!this.saving)
          .padding({ left: 7, right: 7 }).borderRadius(Radius.M).backgroundColor(Color.Transparent)
          .placeholderColor($r('app.color.desktop_surface_label_caption'))
          .accessibilityText($r('app.string.desktop_chat_model_search'))
          .onChange((query: string): void => { this.updateResults(query); })
          .onKeyPreIme((event: KeyEvent): boolean => this.popupKey(event))
        if (this.query) {
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_dock_close')).width(12).height(12)
              .colorFilter($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('no')
          }.key(this.pickerKey('clear')).width(24).height(24).padding(0).borderRadius(Radius.PILL)
            .backgroundColor(this.rowActive('search-clear') ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .enabled(!this.saving && !this.busy)
            .accessibilityText($r('app.string.desktop_chat_model_search_clear'))
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .onClick((): void => { this.updateResults(''); this.focusAfterRender('search'); }).hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.updateHover('search-clear', hovered); })
            .onFocus((): void => { this.updateFocus('search-clear', true); })
            .onBlur((): void => { this.updateFocus('search-clear', false); })
        }
      }.width('100%').margin({ top: 2, bottom: 3 })
    }
    if (this.loading) {
      Text($r('app.string.desktop_chat_model_loading')).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).padding(8)
        .fontColor($r('app.color.desktop_surface_label_tertiary'))
    }
    if (this.problem) { this.CatalogIssue($r('app.string.desktop_chat_model_unavailable'), this.problem, false) }
    if (this.groups.length > 0) {
      List({ scroller: this.scroller }) {
        ForEach(this.groups, (group: DesktopModelGroup, index: number): void => {
          ListItemGroup({ header: this.ProviderHeading(group) }) {
            ForEach(this.groupModels(group.id), (row: ModelOption): void => { ListItem() { this.ModelRow(row) } },
              (row: ModelOption): string => row.modelId + ':' + row.modelName + ':' + desktopLocalizedText(row.badge, 'text'))
          }.margin({ top: index > 0 ? 3 : 0 })
        }, (group: DesktopModelGroup): string => group.id + ':' + group.name)
      }.width('100%').constraintSize({ maxHeight: 360 })
      .fadingEdge(true)
        .sticky(StickyStyle.Header).scrollBar(BarState.Auto)
    } else if (!this.loading) {
      Text(this.query ? $r('app.string.desktop_chat_model_search_empty') : $r('app.string.desktop_chat_model_empty'))
        .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).padding(8).fontColor($r('app.color.desktop_surface_label_tertiary'))
    }
    if ((this.catalog?.failures.length ?? 0) > 0) {
      Scroll() {
        Column({ space: 4 }) {
          ForEach(this.catalog?.failures ?? [], (entry: DesktopModelFailure): void => {
            this.CatalogIssue(this.providerName(entry.id, entry.name), entry.message, true)
          }, (entry: DesktopModelFailure): string => entry.id + entry.message)
        }.width('100%')
      }.width('100%').constraintSize({ maxHeight: 104 }).scrollBar(BarState.Auto)
      .fadingEdge(true)
    }
    if (!this.catalog?.models.length) {
      Button($r('app.string.desktop_chat_model_settings'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key(this.pickerKey('settings')).focusOnTouch(false).focusBox(desktopFocusBox())
        .onClick((): void => { this.close(); this.onSettings(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
    }
  }

  @Builder
  private EffortRow(id: string, label: ResourceStr) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // 推理强度行：ModelSelect.module.css:251-261（min-h34、r12、pad 5 7、gap6）+ `:295-306`（13/18）。
      Row({ space: 6 }) {
        Text(label).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE).layoutWeight(1)
          .fontColor(this.saving || this.busy ? $r('app.color.desktop_surface_label_dimmed') : $r('app.color.desktop_surface_label_primary'))
        Stack() {
          if ((this.selection?.effort || this.selectedModel()?.defaultEffort || '') === id) {
            Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
          }
        }.width(14).height(14)
      }.width('100%')
    }.key(this.pickerKey('effort-' + (id || 'default'))).width('100%').height(34).borderRadius(Radius.M)
      .padding({ left: 7, right: 7, top: 5, bottom: 5 })
      .backgroundColor(this.rowActive(this.effortKey(id)) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilitySelected((this.selection?.effort || this.selectedModel()?.defaultEffort || '') === id)
      .enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())
      .onClick((): void => { this.chooseEffort(id); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      .onHover((hovered: boolean): void => { this.updateHover(this.effortKey(id), hovered); })
      .onFocus((): void => { this.updateFocus(this.effortKey(id), true); })
      .onBlur((): void => { this.updateFocus(this.effortKey(id), false); })
  }

  @Builder
  private TeamPane() {
    // 标题走资源（ModelSelect.tsx:544-578 全部 t()），不再写死中文。
    this.PaneTitle($r('app.string.desktop_model_team'))
    Row({ space: 8 }) {
      Text($r('app.string.desktop_model_team')).fontSize(Fs.SECONDARY).layoutWeight(1)
      Toggle({ type: ToggleType.Switch, isOn: this.teamEnabled }).systemMaterial(controlMaterial()).key(this.pickerKey('team-switch'))
        .accessibilityText($r('app.string.desktop_model_team')).enabled(this.teamReady && !this.busy && !this.teamSaving)
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .onChange((enabled: boolean): void => {
          if (!enabled && this.teamUsed) { this.close(); }
          this.onTeamMode(enabled);
        })
    }.width('100%').padding(6)
    Text($r('app.string.desktop_model_team_hint'))
      .fontSize(Fs.COMPACT).padding(6).fontColor($r('app.color.desktop_surface_label_secondary'))
    if (this.teamProblem) { this.TeamProblemRow() }
  }

  /**
   * R597：弹层根容器必须显式定宽（constraintSize 只是上限，子项 width('100%') 会撑出外框）。
   * root/team 240；models/effort 上限 420，窄窗按视口减 24 收窄。视口宽仅在打开时读取一次并订阅
   * windowSizeChange（同 DesktopInteractionPane），渲染期只读 @State，不再同步查窗口。
   */
  private popupWidth(): number {
    const target = this.pane === 'root' || this.pane === 'team' ? MODEL_PICKER_ROOT_WIDTH : MODEL_PICKER_PANE_WIDTH;
    const viewport = this.viewportWidth;
    if (!Number.isFinite(viewport) || viewport <= 0) { return target; }
    return Math.max(1, Math.min(target, Math.floor(viewport - MODEL_PICKER_VIEWPORT_INSET)));
  }

  private readPopupViewport(): void {
    const owner = this.viewportWindow;
    if (owner === undefined) { return; }
    try {
      const viewport = this.getUIContext().px2vp(owner.getWindowProperties().windowRect.width);
      if (Number.isFinite(viewport) && viewport > 0) { this.viewportWidth = viewport; }
    } catch (_) {}
  }

  private watchPopupViewport(): void {
    if (this.viewportWindow !== undefined) { return; }
    try {
      const name = this.getUIContext().getWindowName();
      if (!name) { return; }
      const owner = window.findWindow(name);
      this.viewportWindow = owner;
      this.readPopupViewport();
      owner.on('windowSizeChange', this.viewportChanged);
    } catch (_) {
      this.releasePopupViewport();
    }
  }

  private releasePopupViewport(): void {
    const owner = this.viewportWindow;
    this.viewportWindow = undefined;
    this.viewportWidth = 0;
    if (owner === undefined) { return; }
    try { owner.off('windowSizeChange', this.viewportChanged); } catch (_) {}
  }

  @Builder
  private Popup() {
    Column() {
      if (this.pane === 'root') {
        this.DrillRow('models', $r('app.string.desktop_chat_model'), this.modelCaption())
        if (this.supportsEffort()) {
          this.DrillRow('effort', $r('app.string.desktop_chat_effort'), this.effortCaption())
        }
        // R13 LOC-22：入口名与开/关态走资源（此前硬编码中文，en_US 漏译）。
        if (this.hasTeam) {
          this.DrillRow('team', $r('app.string.desktop_settings_r14_model_picker_team_entry'),
            this.teamEnabled ? $r('app.string.desktop_settings_r14_model_picker_team_on') :
              $r('app.string.desktop_settings_r14_model_picker_team_off'))
        }
      } else if (this.pane === 'models') {
        this.ModelList()
      } else if (this.pane === 'effort') {
        this.PaneTitle($r('app.string.desktop_chat_effort'))
        if (!this.selectedModel()?.defaultEffort) { this.EffortRow('', $r('app.string.desktop_chat_effort_default')) }
        ForEach(this.selectedModel()?.efforts ?? [], (id: string): void => {
          this.EffortRow(id, this.effortName(id))
        }, (id: string): string => id)
      } else {
        this.TeamPane()
      }
    }.key(this.pickerKey('popup')).width(this.popupWidth()).padding(4).alignItems(HorizontalAlign.Start)
      .onAppear((): void => { if (this.keyboard) { this.focusCurrentPane(); } })
      .onKeyEvent((event: KeyEvent): boolean => this.popupKey(event))
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        if (this.compactTrigger()) {
          // R534 窄态：16 数据图标 + 4 间距 + 12 尾部槽（箭头/saving 进度），加内距 8/4 恰为 44；静态 UI 不加动画。
          Image($r('app.media.dsh_model_data_outline')).width(16).height(16).supportSvg2(true)
            .colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')
          if (this.saving) { LoadingProgress().width(12).height(12).color($r('app.color.desktop_surface_label_tertiary')) }
          else {
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_caption'))
              .rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')
          }
        } else {
          // 宽态只显示文字：WebUI 的 .triggerIcon 默认 display:none，只有放不下文字时才用图标替换
          // （ModelSelect.module.css:69-80）。原先宽态也挂了一枚常驻的数据图标，比参考多一个元素。
          this.Badge(this.selectedModel())
          // `.trigger` 行高 20px（ModelSelect.module.css:29），13/20/400。
          Text(this.modelCaption()).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor(!this.busy || this.opened ? $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_dimmed')).constraintSize({ maxWidth: 360 })
          if (this.triggerEffortCaption()) {
            Text(this.triggerEffortCaption()).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
              .maxLines(1).fontColor($r('app.color.desktop_surface_label_caption'))
          }
          if (this.saving) { LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_tertiary')) }
          else {
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_caption'))
              .rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')
              .animation({ duration: motionDuration(120, this.getUIContext().getHostContext()), curve: Curve.Ease })
          }
        }
      }
    }.key(this.pickerKey('trigger')).size(this.triggerSize())
      .padding({ left: 8, right: 4 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilityText(this.triggerAccessibilityText())
      .backgroundColor(this.triggerHovered && (!this.busy || this.opened) ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .enabled(!this.busy || this.opened).accessibilitySelected(this.opened)
      .onHover((hovered: boolean): void => { this.triggerHovered = hovered && (!this.busy || this.opened); })
      .onClick((): void => { this.show(false); })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type === KeyType.Down && (event.keyCode === KeyCode.KEYCODE_ENTER ||
          event.keyCode === KeyCode.KEYCODE_SPACE || event.keyCode === KeyCode.KEYCODE_DPAD_DOWN)) {
          this.show(true);
          return true;
        }
        return false;
      })
      .bindPopup(this.opened, { builder: this.Popup(), placement: this.placement, focusable: true, mask: false,
        enableArrow: false, radius: DESKTOP_RADIUS_LG,
        systemMaterial: desktopMenuOptions(this.placement).systemMaterial,
        onStateChange: (event): void => { if (!event.isVisible && this.opened) { this.close(); } } }).hoverEffect(HoverEffect.None)
  }

  /** ModelSelect.module.css:144-154 `.error`：gap6 / margin-bottom 3 / pad 6 7 / r12 / interactive-bg-hover-danger 底 / 11-16。 */
  @Builder
  private TeamProblemRow() {
    Row({ space: 6 }) {
      Text(this.teamProblem).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE).layoutWeight(1).fontColor($r('app.color.desktop_state_error_primary')) // token-exempt: ModelSelect.module.css:153 .error line-height 16px
    }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 7, right: 7, top: 6, bottom: 6 })
      .borderRadius(Radius.M).margin({ bottom: 3 }).backgroundColor($r('app.color.desktop_surface_hover_danger'))
  }
}
