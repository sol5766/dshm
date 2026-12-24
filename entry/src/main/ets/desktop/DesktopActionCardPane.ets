import { window } from '@kit.ArkUI';
import { preferences } from '@kit.ArkData';
import { getBoolean, getString } from 'connection';
import { DesktopHostActions, desktopLocalizedText } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { PAGE_CARD, PLUGIN_CARD } from './DesktopActionCards';
import type { DesktopActionCard } from './DesktopActionCards';
import { desktopFoldPreview } from './DesktopActionCardFold';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { accessibility } from '@kit.AccessibilityKit';
import { desktopPreferences } from './DesktopPreferencesCache';

const PLACES: string[] = ['sidebar-right', 'page', 'sidebar-left', 'custom'];
const PAGE_RETRY: string[] = ['cancelled', 'failed', 'interrupted', 'unconfirmed'];
const PLUGIN_RETRY: string[] = ['failed', 'unconfirmed'];
const PREFS: string = 'dshm_desktop_action_cards';
const INFO_DISMISSED: string = 'creationInfoDismissed';
// WebUI 卡片字号/行高换算：
// action-cards Card.module.css:3-7（标题 16/1.5=24、正文 13/1.7=22、状态 12/1.6=19）；
// creation-recommendations Card.module.css:1,11,13,16,20（header/contentLabel/status/description 12/1.5-1.6=18-19、info 13/1.7=22）；
// plugin-recommendations Card.module.css:1,8,11,13（header/scope 12/1.5=18、description 13/1.7=22、status 12/1.6=19）。
const ACTION_TITLE_LINE: number = 24;
const ACTION_TEXT_LINE: number = 22;
const ACTION_HEADER_LINE: number = 18;
const ACTION_STATUS_LINE: number = 19;

/** Page info 段落：WebUI `<p>` 为块级段落，第二段 `<strong>` 取 500 字重。 */
interface DesktopActionInfoLine {
  text: ResourceStr;
  strong: boolean;
}

@Component
export struct DesktopActionCardPane {
  host?: DesktopHostActions;
  @Prop sessionId: string = '';
  @Prop @Watch('phaseChanged') card: DesktopActionCard;
  onPlugin: (name: string, title: string, description: string) => void = (): void => {};
  onWeb: () => void = (): void => {};
  @State private busy: string = '';
  @State @Watch('problemChanged') private problem: ResourceStr = '';
  @State private selected: string = '';
  @State private custom: string | undefined = undefined;
  @State private infoOpen: boolean = false;
  @State private briefExpanded: boolean = false;
  @State private contentExpanded: boolean = false;
  @State private lookup: string = '';
  @State private lookupNote: ResourceStr = '';
  @State private pluginTitle: string = '';
  @State private pluginDescription: string = '';
  @State private pluginEnabled: boolean = false;
  @State private detailsHovered: boolean = false;
  @State private detailsFocused: boolean = false;
  @State private hoveredAction: string = '';
  private active: boolean = false;
  private visible: boolean = false;
  private lookedUpPhase?: string;
  // 折叠预览缓存：以源文本为键，文本未变时 build 只做 O(1) 比较，不重复扫描字素。
  private briefSource: string = '';
  private briefHasPreview: boolean = false;
  private briefPreview: string = '';
  private contentSource: string = '';
  private contentHasPreview: boolean = false;
  private contentPreview: string = '';

  aboutToAppear(): void {
    this.active = true;
    if (this.isPage() && this.pageOffered()) {
      try { this.infoOpen = this.notice()?.getSync(INFO_DISMISSED, false) !== true; } catch (_) { this.infoOpen = true; }
    }
  }

  aboutToDisappear(): void { this.active = false; this.visible = false; }

  private notice(): preferences.Preferences | undefined {
    const context = this.getUIContext().getHostContext();
    return context === undefined ? undefined : desktopPreferences(context, PREFS);
  }

  private dismissInfo(): void {
    this.infoOpen = false;
    try {
      const store = this.notice();
      store?.putSync(INFO_DISMISSED, true);
      store?.flush().catch((): void => {});
    } catch (_) { }
  }

  private isPage(): boolean {
    const slot = getString(this.card.details, 'slot') ?? '';
    return this.card.action === PAGE_CARD && PLACES.indexOf(slot) >= 0 && slot !== 'custom';
  }

  private isPlugin(): boolean {
    return this.card.action === PLUGIN_CARD && !!getString(this.card.details, 'name');
  }

  private pageOffered(): boolean { return !this.card.phase || PAGE_RETRY.includes(this.card.phase); }
  private pluginOffered(): boolean {
    return !this.pluginEnabled && (!this.card.phase || PLUGIN_RETRY.includes(this.card.phase));
  }

  private savedSlot(): string {
    return getString(this.card.data, 'slot') ?? getString(this.card.details, 'slot') ?? PLACES[0];
  }

  private location(): string {
    return this.selected || (getString(this.card.data, 'customLocation') !== undefined ? 'custom' : this.savedSlot());
  }

  private customLocation(): string { return this.custom ?? getString(this.card.data, 'customLocation') ?? ''; }

  /** 位置名与说明来自随包文案，用资源渲染才能跟随应用内语言。 */
  private placeText(key: string): Resource {
    switch (PLACES.indexOf(key)) {
      case 0: return $r('app.string.desktop_action_place_right');
      case 1: return $r('app.string.desktop_action_place_page');
      case 2: return $r('app.string.desktop_action_place_left');
      default: return $r('app.string.desktop_action_place_custom');
    }
  }

  private placeHint(index: number): Resource {
    switch (index) {
      case 0: return $r('app.string.desktop_action_hint_right');
      case 1: return $r('app.string.desktop_action_hint_page');
      case 2: return $r('app.string.desktop_action_hint_left');
      default: return $r('app.string.desktop_action_hint_custom');
    }
  }

  private addToText(): Resource {
    switch (this.location()) {
      case 'sidebar-right': return $r('app.string.desktop_action_add_to_right');
      case 'page': return $r('app.string.desktop_action_add_to_page');
      case 'sidebar-left': return $r('app.string.desktop_action_add_to_left');
      default: return $r('app.string.desktop_action_add_to_custom');
    }
  }

  private pagePhaseText(phase: string): ResourceStr {
    switch (phase) {
      case 'dismissed': return $r('app.string.desktop_action_phase_dismissed');
      case 'creating': return $r('app.string.desktop_action_phase_creating');
      case 'installing': return $r('app.string.desktop_action_phase_installing');
      case 'cancelled': return $r('app.string.desktop_action_phase_cancelled');
      case 'installed': return $r('app.string.desktop_action_phase_installed');
      case 'kept': return $r('app.string.desktop_action_phase_kept');
      case 'removed': return $r('app.string.desktop_action_phase_removed');
      case 'failed': return $r('app.string.desktop_action_phase_create_failed');
      case 'interrupted': return $r('app.string.desktop_action_phase_interrupted');
      case 'unconfirmed': return $r('app.string.desktop_action_phase_unconfirmed');
      default: return '';
    }
  }

  private applyText(code: string): ResourceStr {
    switch (code) {
      case 'restart-required': return $r('app.string.desktop_action_apply_restart');
      case 'overridden': return $r('app.string.desktop_action_apply_overridden');
      case 'failed': return $r('app.string.desktop_action_apply_failed');
      case 'cancelled': return $r('app.string.desktop_action_apply_cancelled');
      default: return '';
    }
  }

  private applyTextShown(code: string): boolean {
    return code === 'restart-required' || code === 'overridden' || code === 'failed' || code === 'cancelled';
  }

  private pluginPhaseText(phase: string): ResourceStr {
    switch (phase) {
      case 'dismissed': return $r('app.string.desktop_action_phase_dismissed');
      case 'already-enabled': return $r('app.string.desktop_action_plugin_already');
      case 'enabled': return $r('app.string.desktop_action_plugin_enabled');
      case 'failed': return $r('app.string.desktop_action_plugin_failed');
      case 'unconfirmed': return $r('app.string.desktop_action_plugin_unconfirmed');
      default: return '';
    }
  }

  /** 宿主拒绝理由的文字；未知理由回落到「暂时无法执行」。 */
  private actionErrorText(reason: string): ResourceStr {
    switch (reason) {
      case 'unknown': return $r('app.string.desktop_action_error_unknown');
      case 'access-denied': return $r('app.string.desktop_action_error_access');
      case 'not-live-root': return $r('app.string.desktop_action_error_live_root');
      case 'closing': return $r('app.string.desktop_action_error_closing');
      case 'invalid-location': return $r('app.string.desktop_action_error_location');
      case 'read-only': return $r('app.string.desktop_action_error_read_only');
      case 'source-missing': return $r('app.string.desktop_action_error_source');
      default: return $r('app.string.desktop_action_error_unavailable');
    }
  }

  private pluginStateText(): ResourceStr {
    if (this.card.phase === 'enabled' && getString(this.card.data, 'application') === 'restart-required') {
      return $r('app.string.desktop_action_apply_restart');
    }
    return this.pluginPhaseText(this.card.phase || 'already-enabled');
  }

  private pluginErrorText(): ResourceStr {
    return getString(this.card.data, 'errorCode') === 'incompatible-version' ?
      $r('app.string.desktop_action_incompatible') : $r('app.string.desktop_action_enable_failed');
  }

  private foldLabel(prefilled: boolean): ResourceStr {
    if (this.expanded(prefilled)) {
      return prefilled ? $r('app.string.desktop_action_fold_collapse_content') : $r('app.string.desktop_action_fold_collapse');
    }
    return prefilled ? $r('app.string.desktop_action_fold_expand_content') : $r('app.string.desktop_action_fold_expand');
  }

  private addedTargetText(): ResourceStr {
    const custom = getString(this.card.data, 'customLocation');
    return custom !== undefined ? custom : this.placeText(this.savedSlot());
  }

  private phaseChanged(): void {
    if (this.lookedUpPhase !== this.card.phase && this.visible && this.isPlugin()) { this.describe(); }
    this.announcePhase();
  }

  private lastProblemKey: string = '';
  private lastPhaseKey: string = '';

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

  private resourceKey(value: ResourceStr): string {
    if (typeof value === 'string') { return 's:' + value; }
    const params = value.params === undefined ? '' : JSON.stringify(value.params);
    return 'r:' + String(value.id) + '|' + params;
  }

  /** Card.tsx:128/164 `role="alert"`：problem 出现/变化时单次播报。 */
  private problemChanged(): void {
    if (this.problem === '') { this.lastProblemKey = ''; return; }
    const key = this.resourceKey(this.problem);
    if (key === this.lastProblemKey) { return; }
    this.lastProblemKey = key;
    this.announce(this.problem);
  }

  /** Card.tsx:167 `role="status"`：phase 文案变化时单次播报。 */
  private announcePhase(): void {
    const phase = this.card.phase;
    const text: ResourceStr = phase === undefined || phase === '' ? '' : (this.isPlugin() ?
      this.pluginStateText() : this.pagePhaseText(phase));
    if (text === '') { this.lastPhaseKey = ''; return; }
    const key = phase + '|' + this.resourceKey(text);
    if (key === this.lastPhaseKey) { return; }
    this.lastPhaseKey = key;
    this.announce(text);
  }

  private async describe(): Promise<void> {
    const host = this.host;
    if (host === undefined || !this.sessionId || this.lookup === 'loading') { return; }
    const phase = this.card.phase;
    this.lookedUpPhase = phase;
    this.lookup = 'loading';
    const result = await host.call('pluginRecommendations/describe', { 'agentId': this.sessionId, 'cardId': this.card.id });
    if (!this.active) { return; }
    if (getString(result.value, 'status') === 'available') {
      this.pluginTitle = desktopLocalizedText(result.value, 'title');
      this.pluginDescription = desktopLocalizedText(result.value, 'description');
      this.pluginEnabled = getBoolean(result.value, 'enabled') === true;
      this.lookup = 'available';
    } else {
      const reason = getString(result.value, 'reason') ?? '';
      this.lookup = 'error';
      this.lookupNote = this.actionErrorText(reason);
    }
    if (phase !== this.card.phase) { this.describe(); }
  }

  private async act(verb: string): Promise<void> {
    const host = this.host;
    if (host === undefined || !this.canAct(verb)) { return; }
    const request: Record<string, Object> = { 'agentId': this.sessionId, 'cardId': this.card.id, 'verb': verb };
    if (this.isPage() && (verb === 'create' || verb === 'dismiss')) {
      const location = this.location();
      const payload: Record<string, Object> = { 'slot': location === 'custom' ? this.savedSlot() : location };
      if (location === 'custom') { payload['customLocation'] = this.customLocation().trim(); }
      request['payload'] = payload;
      this.dismissInfo();
    }
    this.busy = verb;
    this.problem = '';
    const result = await host.call('actionCards/act', request);
    if (!this.active) { return; }
    const status = getString(result.value, 'status');
    this.busy = '';
    if (status === 'refused' || status === 'unconfirmed') {
      this.problem = this.actionErrorText(getString(result.value, 'reason') ?? '');
    } else if (!result.ok || (status !== 'accepted' && status !== 'settled')) {
      this.problem = $r('app.string.desktop_action_problem_unconfirmed');
    }
  }

  private canAct(verb: string): boolean {
    if (!this.sessionId || this.busy) { return false; }
    if (verb === 'create') { return this.location() !== 'custom' || !!this.customLocation().trim(); }
    if (verb === 'enable') { return this.lookup === 'available'; }
    return verb !== 'dismiss' || !this.isPlugin() || (!!this.lookup && this.lookup !== 'loading');
  }

  private actionTitle(verb: string): ResourceStr {
    if (this.busy === verb) {
      if (verb === 'create') { return $r('app.string.desktop_action_busy_create'); }
      if (verb === 'cancel') { return $r('app.string.desktop_action_busy_cancel'); }
      if (verb === 'restore') { return $r('app.string.desktop_action_busy_restore'); }
      return $r('app.string.desktop_action_busy_other');
    }
    switch (verb) {
      case 'enable': return this.card.phase ? $r('app.string.desktop_action_enable_retry') : $r('app.string.desktop_action_enable');
      case 'create': return this.card.phase ? $r('app.string.desktop_action_create_retry') : $r('app.string.desktop_action_create');
      case 'cancel': return $r('app.string.desktop_action_cancel_create');
      case 'undo': return $r('app.string.desktop_action_undo');
      case 'restore': return $r('app.string.desktop_action_restore');
      default: return $r('app.string.desktop_action_not_now');
    }
  }

  private expanded(prefilled: boolean): boolean { return prefilled ? this.contentExpanded : this.briefExpanded; }

  /** Card.module.css 各组 `.controls` / `.placement` / `.status` 的 `border-top: 0.5px solid border-l1`。 */
  private topRule(): BorderOptions {
    return { width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') };
  }

  /** 源文本变化时才重算预览；文本未变直接返回缓存，避免每帧扫描字素。 */
  private ensureFold(text: string, prefilled: boolean): void {
    if (prefilled) {
      if (this.contentSource === text) { return; }
      this.contentSource = text;
      const preview: string | undefined = desktopFoldPreview(text);
      this.contentHasPreview = preview !== undefined;
      this.contentPreview = preview ?? '';
      return;
    }
    if (this.briefSource === text) { return; }
    this.briefSource = text;
    const preview: string | undefined = desktopFoldPreview(text);
    this.briefHasPreview = preview !== undefined;
    this.briefPreview = preview ?? '';
  }

  /** 折叠态显示 WebUI 同款预览串；未超预算直接显示原文。 */
  private collapsedText(text: string, prefilled: boolean): string {
    this.ensureFold(text, prefilled);
    if (prefilled) { return this.contentHasPreview ? this.contentPreview : text; }
    return this.briefHasPreview ? this.briefPreview : text;
  }

  private foldable(text: string, prefilled: boolean): boolean {
    this.ensureFold(text, prefilled);
    return prefilled ? this.contentHasPreview : this.briefHasPreview;
  }

  @Builder
  private Folded(text: string, prefilled: boolean = false) {
    // Card.module.css:4 `.text`：13px / 1.7（22）/ label-secondary，margin-top 8；
    // :5 `.toggle`：12px，margin-top 8。折叠由预览串承担，不再用 maxLines 截断。
    // if 条件直接读展开态，切换时重建 Text 分支：展开态原样输出完整原文，折叠态显示预览串。
    if (this.expanded(prefilled)) {
      Text(text).width('100%').fontSize(Fs.COMPACT).lineHeight(ACTION_TEXT_LINE).fontColor($r('sys.color.font_secondary'))
        .margin({ top: 8 })
    } else {
      Text(this.collapsedText(text, prefilled)).width('100%').fontSize(Fs.COMPACT).lineHeight(ACTION_TEXT_LINE)
        .fontColor($r('sys.color.font_secondary')).margin({ top: 8 })
    }
    if (this.foldable(text, prefilled)) {
      Button(this.foldLabel(prefilled), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .height(28).fontSize(Fs.CAPTION).margin({ top: 8 }).focusBox(desktopFocusBox()).focusOnTouch(false).onClick((): void => {
          if (prefilled) { this.contentExpanded = !this.contentExpanded; }
          else { this.briefExpanded = !this.briefExpanded; }
        }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)
    }
  }

  /** creation-recommendations Card.module.css:16 / action-cards Card.module.css:6 `.status`。 */
  @Builder
  private StatusLine(text: ResourceStr) {
    Text(text).width('100%').fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
      .fontColor($r('sys.color.font_secondary')).margin({ top: 12 })
  }

  /** plugin-recommendations Card.module.css:13 `.status`：上 16 + padding-top 12 + 上分隔 border-l1。 */
  @Builder
  private PluginStatus(text: ResourceStr) {
    Text(text).width('100%').fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
      .fontColor($r('sys.color.font_secondary'))
      .margin({ top: 16 }).padding({ top: 12 })
      .border(this.topRule())
  }

  /** creation-recommendations Card.module.css:22 `.locationMenu{width:264px;max-width:calc(100vw - 24px)}`。 */
  private locationMenuMaxWidth(): number {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (name) {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        if (rect.width > 0) { return Math.max(1, ui.px2vp(rect.width) - 24); }
      }
    } catch (_) {}
    return 264;
  }

  /**
   * creation-recommendations Card.tsx:198-202 / Card.module.css:4-7：现有资源正文按换行拆成三段，
   * 第二段 `<strong>` 500 字重；资源不可读或行数不符时回退完整原文，避免丢字。
   */
  private infoLines(): DesktopActionInfoLine[] {
    const resource = $r('app.string.desktop_action_info_body');
    try {
      const manager = this.getUIContext().getHostContext()?.resourceManager;
      const copy = manager?.getStringSync(resource.id);
      if (copy) {
        const lines: string[] = copy.split(/\r?\n/);
        if (lines.length === 3) {
          return lines.map((text: string, index: number): DesktopActionInfoLine => ({
            text: text, strong: index === 1
          }));
        }
      }
    } catch (_) {}
    return [{ text: resource, strong: false }];
  }

  @Builder
  private InfoBody() {
    ForEach(this.infoLines(), (line: DesktopActionInfoLine, index: number): void => {
      Text(line.text).key('desktopActionCardInfo-' + index).width('100%').fontSize(Fs.COMPACT)
        .lineHeight(ACTION_TEXT_LINE)
        .fontWeight(line.strong ? FontWeight.Medium : FontWeight.Normal)
        .fontColor($r('sys.color.font_primary'))
    }, (_line: DesktopActionInfoLine, index: number): string => 'desktopActionCardInfo-' + index)
  }

  @Builder
  private LocationMenu() {
    Menu() {
      ForEach(PLACES, (place: string, index: number): void => {
        MenuItem({ content: this.placeText(place), labelInfo: this.placeHint(index) })
          .key('desktopActionCardPlace-' + place).selectIcon(true).selected(this.location() === place)
          .onChange((): void => { this.selected = place; })
      }, (place: string): string => place)
    }.width(264).constraintSize({ maxWidth: this.locationMenuMaxWidth() })
  }

  /** plugin-recommendations Card.module.css:6 `.details:focus-visible`：2px inset state-business-primary ring。 */
  @Builder
  private DetailsFocusRing() {
    if (this.detailsFocused) {
      Row().width('100%').height('100%').borderRadius(Radius.S)
        .border({ width: 2, color: $r('app.color.desktop_state_business_primary') })
        .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
    }
  }

  @Builder
  private Summary() {
    // Card.module.css:3 `.title`：16px / 500 / 行高 1.5（24）。
    Text(this.card.title).fontSize(Fs.TITLE_S).lineHeight(ACTION_TITLE_LINE).fontWeight(FontWeight.Medium).width('100%')
    this.Folded(this.card.brief)
  }

  @Builder
  private Page() {
    // header：creation-recommendations Card.module.css:1-3（padding 12 20 0、12/1.5、secondary、两端对齐；heading gap 4）。
    Row() {
      Row({ space: 4 }) {
        Text($r('app.string.desktop_action_page_title')).fontSize(Fs.CAPTION).lineHeight(ACTION_HEADER_LINE)
          .fontColor($r('sys.color.font_secondary'))
        Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }.key('desktopActionCardCreationInfo').width(28).height(28).padding(0)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_action_info_label')).accessibilitySelected(this.infoOpen)
          .onClick((): void => { if (this.infoOpen) { this.dismissInfo(); } else { this.infoOpen = true; } }).hoverEffect(HoverEffect.Auto)
      }.alignItems(VerticalAlign.Center)
      if (this.card.phase) {
        // :8 `.phase`：继承 header 12/1.5，颜色 label-primary。
        Text(this.pagePhaseText(this.card.phase ?? '')).key('desktopActionCardPhase').fontSize(Fs.CAPTION)
          .lineHeight(ACTION_HEADER_LINE).fontColor($r('sys.color.font_primary'))
      }
    }.width('100%').justifyContent(FlexAlign.SpaceBetween).alignItems(VerticalAlign.Center)
      .padding({ top: 12, left: 20, right: 20, bottom: 0 })
    // info：:4-7 `.info`（margin 12 20 0、padding 12、radius-md=12、bg-module-platform=composer_selector_fill、13/1.7、段落间距 4）。
    if (this.infoOpen) {
      Column({ space: 4 }) {
        this.InfoBody()
        if (getString(this.card.data, 'bundleName')) {
          Text($r('app.string.desktop_action_info_undo')).width('100%').fontSize(Fs.COMPACT).lineHeight(ACTION_TEXT_LINE)
            .fontColor($r('sys.color.font_primary'))
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
        .margin({ top: 12, left: 20, right: 20 }).padding(12)
        .borderRadius(Radius.M).backgroundColor($r('app.color.composer_selector_fill'))
    }
    // body：Card.module.css:9 `.body`（padding 12 20 20）。
    Column() {
      this.Summary()
      if (getString(this.card.details, 'initialContent') !== undefined) {
        Column() {
          // :10-11 `.content` 上 12；`.contentLabel` 12/1.6 secondary。
          Text($r('app.string.desktop_action_prefill')).fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
            .fontColor($r('sys.color.font_secondary'))
          this.Folded(getString(this.card.details, 'initialContent') ?? '', true)
        }.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 12 })
      }
      if (this.card.phase !== 'failed' && this.applyTextShown(getString(this.card.data, 'application') ?? '')) {
        this.StatusLine(this.applyText(getString(this.card.data, 'application') ?? ''))
      }
      if (this.problem) { this.StatusLine(this.problem) }
      if (this.pageOffered()) {
        // :17-21 `.controls`：上 16 + padding-top 16 + border-l1；`.locationRow` gap 8；`.locationLabel` 12/1.6 secondary。
        Column({ space: 12 }) {
          Row({ space: 8 }) {
            Text($r('app.string.desktop_action_add_to')).fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
              .fontColor($r('sys.color.font_secondary'))
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
              Row({ space: 8 }) {
                Text(this.placeText(this.location())).fontSize(Fs.COMPACT)
                Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
              }
            }.key('desktopActionCardLocation').height(32).enabled(!this.busy)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .accessibilityText(this.addToText())
              .bindMenu(this.LocationMenu, desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.COMPACT)
          }.alignItems(VerticalAlign.Center)
          if (this.location() === 'custom') {
            // :25-28 `.customLocation` gap 6；textarea 8/10 内距、0.5 border-l4、radius-md=12、bg-layer-1、13/1.7、placeholder secondary。
            Column({ space: 6 }) {
              Text($r('app.string.desktop_action_where')).fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
                .fontColor($r('sys.color.font_secondary'))
              TextArea({ text: this.customLocation(), placeholder: $r('app.string.desktop_action_where_placeholder') })
                .key('desktopActionCardCustomLocation').width('100%').height(72).maxLength(1000).enabled(!this.busy)
                .accessibilityText($r('app.string.desktop_action_where'))
                .fontSize(Fs.COMPACT).lineHeight(ACTION_TEXT_LINE).fontColor($r('sys.color.font_primary'))
                .placeholderColor($r('sys.color.font_secondary'))
                .padding({ left: 10, right: 10, top: 8, bottom: 8 })
                .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') }).borderRadius(Radius.M)
                .backgroundColor($r('app.color.desktop_surface_layer1'))
                .onChange((value: string): void => { this.custom = value; })
            }.width('100%').alignItems(HorizontalAlign.Start)
          }
          // :14-15 `.footer` / `.actions`：右对齐、gap 8（`.controls .footer` 上边距为 0）。
          Row({ space: 8 }) {
            this.Action('dismiss')
            this.Action('create', true)
          }.width('100%').justifyContent(FlexAlign.End)
        }.width('100%').alignItems(HorizontalAlign.Start)
          .margin({ top: 16 }).padding({ top: 16 })
          .border(this.topRule())
      } else {
        // :12-13 `.placement`：上 16 + padding-top 12 + border-l1；`.description` 12/1.6 secondary、两端对齐 gap 12。
        Row({ space: 12 }) {
          Row({ space: 4 }) {
            Text($r('app.string.desktop_action_added_to')).fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
              .fontColor($r('sys.color.font_secondary'))
            Text(this.addedTargetText()).fontSize(Fs.CAPTION).lineHeight(ACTION_STATUS_LINE)
              .fontColor($r('sys.color.font_secondary'))
          }.layoutWeight(1)
          if (this.card.phase === 'creating') { this.Action('cancel') }
          if (this.card.phase === 'installed' || this.card.phase === 'kept') { this.Action('undo') }
          if (this.card.phase === 'removed') { this.Action('restore', true) }
        }.width('100%').alignItems(VerticalAlign.Center)
          .margin({ top: 16 }).padding({ top: 12 })
          .border(this.topRule())
        if (this.card.phase === 'installed' || this.card.phase === 'kept') {
          Button($r('app.string.desktop_action_view_in_web'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.COMPACT)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .margin({ top: 8 }).onClick(this.onWeb).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(28)
        }
      }
    }.width('100%').padding({ top: 12, left: 20, right: 20, bottom: 20 }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Plugin() {
    // header：plugin-recommendations Card.module.css:1-2（padding 10 20、bg-module-platform、12/1.5、secondary、两端对齐）。
    Row() {
      Text($r('app.string.desktop_action_recommended')).fontSize(Fs.CAPTION).lineHeight(ACTION_HEADER_LINE)
        .fontColor($r('sys.color.font_secondary'))
      Text($r('app.string.desktop_action_official')).fontSize(Fs.CAPTION).lineHeight(ACTION_HEADER_LINE)
        .fontColor($r('sys.color.font_secondary'))
    }.width('100%').justifyContent(FlexAlign.SpaceBetween)
      .padding({ left: 20, right: 20, top: 10, bottom: 10 })
      .backgroundColor($r('app.color.composer_selector_fill'))
    // body：Card.module.css:3 `.body`（padding 20）。
    Column() {
      // :4-8 `.details`：width calc(100%+16) / margin -8 / padding 8 / radius-sm 8；hover interactive-bg-hover。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Column({ space: 8 }) {
          Text(this.pluginTitle || this.card.title).fontSize(Fs.TITLE_S).lineHeight(ACTION_TITLE_LINE).fontWeight(FontWeight.Medium).width('100%')
          if (this.pluginDescription) {
            Text(this.pluginDescription).fontSize(Fs.COMPACT).lineHeight(ACTION_TEXT_LINE).width('100%')
              .fontColor($r('sys.color.font_secondary'))
          }
          if (!this.lookup || this.lookup === 'loading') {
            // :9 `.placeholder`：50% 宽、高 0.8em、radius-xs(4)、bg-skeleton（以既有 hairline_l1 近似）。
            Row().width('50%').height(10).borderRadius(Radius.XS).backgroundColor($r('app.color.desktop_hairline_l1'))
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
      }.key('desktopActionCardPluginDetails').width('calc(100% + 16vp)').padding(8)
        .margin({ left: -8, right: -8 }).borderRadius(Radius.S)
        .backgroundColor(this.detailsHovered || this.detailsFocused ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .overlay(this.DetailsFocusRing())
        .accessibilityText($r('app.string.desktop_action_view_details', this.pluginTitle || this.card.title))
        .onClick((): void => { this.onPlugin(getString(this.card.details, 'name') ?? '',
          this.pluginTitle || this.card.title, this.pluginDescription); })
        .onHover((active: boolean): void => { this.detailsHovered = active; })
        .onFocus((): void => { this.detailsFocused = true; })
        .onBlur((): void => { this.detailsFocused = false; })
        .focusBox(desktopFocusBox()).focusOnTouch(false).hoverEffect(HoverEffect.None)
      if (this.card.phase || this.pluginEnabled) {
        this.PluginStatus(this.pluginStateText())
      }
      if (this.card.phase === 'failed' && getString(this.card.data, 'errorCode')) {
        this.PluginStatus(this.pluginErrorText())
      }
      if (this.pluginOffered() && this.lookup && this.lookup !== 'loading' && this.lookup !== 'available') {
        this.PluginStatus(this.lookupNote)
      }
      if (this.problem) { this.PluginStatus(this.problem) }
      if (this.pluginOffered()) {
        // footer：Card.module.css:10-12（上 16 + padding-top 16 + 上分隔 border-l1；scope 12/1.5；actions gap 8）。
        Row({ space: 8 }) {
          Text($r('app.string.desktop_action_scope')).fontSize(Fs.CAPTION).lineHeight(ACTION_HEADER_LINE).layoutWeight(1)
            .fontColor($r('sys.color.font_secondary'))
          if (this.lookup && this.lookup !== 'loading' && this.lookup !== 'available') {
            Button($r('app.string.desktop_action_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopActionCardRetryLookup')
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .enabled(!this.busy).onClick((): void => { this.describe(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
          }
          this.Action('dismiss')
          if (!this.lookup || this.lookup === 'loading' || this.lookup === 'available') {
            this.Action('enable', true)
          }
        }.width('100%').alignItems(VerticalAlign.Center)
          .margin({ top: 16 }).padding({ top: 16 })
          .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l1') })
      }
    }.width('100%').padding(20).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private Action(verb: string, primary: boolean = false) {
    // R13 V-13：对齐 Button.module.css sm = 28/r8/pad 0 10/12-18/500；primary 实底 + hover button-primary-hover，
    // ghost 透明底 + hover interactive-bg-hover；禁用 opacity .4。
    Button(this.actionTitle(verb), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
      .key('desktopActionCard-' + verb).height(28).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
      .fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
      .fontColor(primary ? $r('app.color.desktop_surface_label_primary_foreground') :
        $r('app.color.desktop_surface_label_primary'))
      .backgroundColor(primary ?
        (this.hoveredAction === verb ? $r('app.color.desktop_approval_primary_hover') :
          $r('app.color.desktop_action_fill')) :
        (this.hoveredAction === verb ? $r('app.color.desktop_surface_hover') : Color.Transparent))
      .opacity(!!this.host && this.canAct(verb) ? 1 : 0.4)
      .onHover((hovered: boolean): void => {
        if (hovered) { this.hoveredAction = verb; }
        else if (this.hoveredAction === verb) { this.hoveredAction = ''; }
      })
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .enabled(!!this.host && this.canAct(verb)).onClick((): void => { this.act(verb); }).hoverEffect(HoverEffect.None)
  }

  build() {
    // 卡片本体不再统一 12 内距：插件卡走通栏顶栏 + body 20（Card.module.css:1-3），页面卡 header/info/body 三段各自内距。
    Column() {
      if (this.isPage()) {
        this.Page()
      } else if (this.isPlugin()) {
        this.Plugin()
      } else {
        Column() {
          this.Summary()
          if (this.card.phase === 'dismissed') {
            // Card.module.css:6 `.status`：12 / 1.6（19）/ label-secondary，上 12。
            this.StatusLine($r('app.string.desktop_action_phase_dismissed'))
          }
          if (this.problem) { this.StatusLine(this.problem) }
          if (!this.card.phase) {
            // Card.module.css:7 `.footer`：右对齐、gap 12、上 12。
            Row({ space: 12 }) { this.Action('dismiss') }.width('100%').justifyContent(FlexAlign.End)
              .margin({ top: 12 })
          }
        }.width('100%').padding({ top: 12, left: 20, right: 20, bottom: 20 }).alignItems(HorizontalAlign.Start)
      }
    }.key('desktopActionCard-' + this.card.id).width('100%').alignItems(HorizontalAlign.Start)
      // 外框对齐 action-cards `Card.module.css:1` `.card`：0.5px 发丝 l2 描边 + radius-lg(16) + bg-layer-1
      // + overflow:hidden（裁切插件卡顶栏的通栏底色）。
      .borderRadius(Radius.L).clip(true).border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })
      .backgroundColor($r('app.color.desktop_surface_layer1'))
      .onVisibleAreaChange([0.01], (visible: boolean): void => {
        this.visible = visible;
        if (visible && this.isPlugin() && this.lookedUpPhase !== this.card.phase) { this.describe(); }
      })
  }
}