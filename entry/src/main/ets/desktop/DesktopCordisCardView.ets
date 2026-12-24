import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { copyText } from 'platform';
import { desktopCordisCardIcon, desktopCordisCardStatus, desktopCordisCardTitle, desktopCordisOwner }
  from './DesktopCordisCards';
import type { DesktopCordisCard } from './DesktopCordisCards';
import type { DesktopCordisPackage, DesktopCordisRuntime, DesktopCordisSnapshot } from './DesktopCordisRuntime';
import type { DesktopCordisWebLocation } from './DesktopWorkspaceHandoff';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopCordisCardView {
  @Prop contentMaxWidth: number = 712;
  runtime?: DesktopCordisRuntime;
  @Prop @Watch('updateCard') card: DesktopCordisCard | undefined = undefined;
  @Prop @Watch('updateReading') sessionId: string = '';
  @Prop codeSize: number = 12;
  @Prop codeFamily: string = 'monospace';
  @Prop inspectAvailable: boolean = true;
  onInspect: (call: string) => void = (_call: string): void => {};
  onWeb: (location: DesktopCordisWebLocation) => void = (): void => {};
  @State private expanded: boolean = false;
  @State private clientSource: boolean = false;
  @State private wrap: boolean = true;
  @State private reading: string = '';
  @State private webRequired: boolean = false;
  @State private inspectHovered: boolean = false;
  @State @Watch('runProblemChanged') private runProblem: string = '';
  private snapshot?: DesktopCordisSnapshot;
  private unwatch?: () => void;
  private active: boolean = true;
  private lastAnnounced: string = '';

  private announce(message: string): void {
    const text = message.trim();
    if (!this.active || text === '') { return; }
    const token = 'run-problem\u0000' + text;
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

  private runProblemChanged(): void {
    const text = this.runProblem.trim();
    if (text === '') { this.lastAnnounced = ''; return; }
    this.announce(text);
  }

  aboutToAppear(): void {
    this.active = true;
    this.updateCard();
    this.unwatch = this.runtime?.watch((snapshot: DesktopCordisSnapshot): void => {
      this.snapshot = snapshot;
      this.updateReading();
    });
  }

  aboutToDisappear(): void { this.active = false; this.unwatch?.(); }

  private openWeb(): void {
    const card = this.card;
    if (card === undefined || !card.plugin) { return; }
    const snapshot = this.snapshot;
    const row = snapshot === undefined ? undefined : desktopCordisOwner(snapshot, this.sessionId, card.plugin);
    this.onWeb({ pluginId: card.plugin, packageId: card.packageId,
      requestId: row?.target === card.packageId ? row.approval : '' });
  }

  private updateCard(): void {
    this.clientSource = !!this.card?.clientCode;
    this.updateReading();
  }

  private updateReading(): void {
    const card = this.card;
    const snapshot = this.snapshot;
    if (card === undefined) { return; }
    const owner = snapshot === undefined ? undefined : desktopCordisOwner(snapshot, this.sessionId, card.plugin);
    this.reading = desktopCordisCardStatus(card, owner, !!snapshot?.removed.has(card.plugin));
    this.webRequired = (this.reading === 'approval' || this.reading === 'client') && card.action === 'run' &&
      owner?.packages.some((pkg: DesktopCordisPackage): boolean => pkg.id === card.packageId && pkg.hasClient) === true;
    this.runProblem = this.reading === 'failed' && owner?.target === card.packageId ? owner?.problem ?? '' : '';
  }

  private shownStatus(): boolean {
    return this.card?.action !== 'define' || !!this.card?.plugin || this.card?.state !== 'completed';
  }

  private status(): Resource {
    switch (this.reading) {
      case 'removed': return $r('app.string.desktop_cordis_card_removed');
      case 'superseded': return $r('app.string.desktop_cordis_card_superseded');
      case 'client': return $r('app.string.desktop_cordis_client_pending');
      case 'approval': return $r('app.string.desktop_cordis_card_approval');
      case 'failed': return $r('app.string.desktop_cordis_failed');
      case 'interrupted': return $r('app.string.desktop_trace_interrupted');
      case 'completed': return $r('app.string.desktop_trace_completed');
      case 'active': return $r('app.string.desktop_cordis_running');
      case 'running': return $r('app.string.desktop_trace_running');
      default: return $r('app.string.desktop_cordis_card_idle');
    }
  }

  private color(): ResourceColor {
    if (this.reading === 'client' || this.reading === 'approval') {
      return $r('app.color.desktop_state_warn_label');
    }
    if (this.reading === 'failed') {
      return $r('app.color.desktop_state_error_primary');
    }
    return this.reading === 'active' ? $r('app.color.desktop_state_success_primary') :
      $r('sys.color.font_tertiary');
  }

  private summary(): string {
    if (this.card?.error) { return this.card.error; }
    if (this.card?.action === 'define') { return this.card.name || this.card.id; }
    return this.card?.plugin ? this.card.plugin + (this.card.packageId ? ' · ' + this.card.packageId : '') :
      this.card?.id ?? '';
  }

  private expandable(): boolean { return !!(this.card?.hostCode || this.card?.clientCode || this.card?.output); }

  /** WAI-ARIA tabs（SegmentedControl.tsx:31-52）：方向键/Home/End 在可用项间漫游，焦点跟到新页签。 */
  private sourceTabKey(clientTab: boolean, event: KeyEvent): boolean {
    if (event.type !== KeyType.Down) { return false; }
    const code = event.keyCode;
    const home = code === KeyCode.KEYCODE_MOVE_HOME;
    const end = code === KeyCode.KEYCODE_MOVE_END;
    const next = code === KeyCode.KEYCODE_DPAD_RIGHT || code === KeyCode.KEYCODE_DPAD_DOWN;
    const previous = code === KeyCode.KEYCODE_DPAD_LEFT || code === KeyCode.KEYCODE_DPAD_UP;
    if (!home && !end && !next && !previous) { return false; }
    event.stopPropagation();
    const hasClient = !!this.card?.clientCode;
    const hasHost = !!this.card?.hostCode;
    if (!hasClient && !hasHost) { return true; }
    let targetClient = false;
    if (home) { targetClient = hasClient; }
    else if (end) { targetClient = !hasHost; }
    else { targetClient = !clientTab; }
    if (targetClient && !hasClient) { targetClient = false; }
    if (!targetClient && !hasHost) { targetClient = true; }
    if (targetClient === clientTab) { return true; }
    this.clientSource = targetClient;
    this.getUIContext().getFocusController().requestFocus((targetClient ? 'desktopCordisSourceClient-' :
      'desktopCordisSourceHost-') + (this.card?.id ?? ''));
    return true;
  }

  private source(): string {
    return this.clientSource ? this.card?.clientCode ?? '' : this.card?.hostCode ?? '';
  }

  @Builder
  private InspectCircle() {
    // 运行卡头：WebUI `CordisRunRow.module.css:84-99` `.inspect` = 24×24、999 圆钮、label-tertiary；
    // 触屏无 hover 时保持常显（同 `@media (hover: none)` opacity:1）。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.dsh_cordis_inspect_outline')).width(14).height(14).supportSvg2(true)
        .colorFilter($r('sys.color.font_tertiary')).accessibilityLevel('no')
    }.key('desktopCordisInspect-' + this.card?.id).width(24).height(24).padding(0).borderRadius(Radius.PILL)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .backgroundColor(this.inspectHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .hoverEffect(HoverEffect.None)
      .onHover((hovered: boolean): void => { this.inspectHovered = hovered; })
      .accessibilityText($r('app.string.desktop_cordis_card_inspect'))
      .onClick((): void => { if (this.card !== undefined) { this.onInspect(this.card.id); } })
  }

  @Builder
  private InspectPill() {
    // 定义卡展开体：WebUI `InspectButton.module.css:4-27` = padding 2 8、0.5px border-l3、999 胶囊、
    // bg-base、11/16、label-secondary，含「查看」文字与图标；hover 实底 + label-primary。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 4 }) {
        Image($r('app.media.dsh_cordis_inspect_outline')).width(14).height(14).supportSvg2(true)
          .colorFilter(this.inspectHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
          .accessibilityLevel('no')
        Text($r('app.string.desktop_cordis_card_inspect')).fontSize(Fs.MICRO).lineHeight(16) // token-exempt: WebUI InspectButton 11/16
          .fontColor(this.inspectHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
      }
    }.key('desktopCordisInspect-' + this.card?.id).padding({ top: 2, bottom: 2, left: 8, right: 8 })
      .borderRadius(Radius.PILL).focusBox(desktopFocusBox()).focusOnTouch(false)
      .backgroundColor(this.inspectHovered ? $r('app.color.desktop_surface_hover_solid') : $r('app.color.workspace_canvas'))
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
      .hoverEffect(HoverEffect.None)
      .onHover((hovered: boolean): void => { this.inspectHovered = hovered; })
      .accessibilityText($r('app.string.desktop_cordis_card_inspect'))
      .onClick((): void => { if (this.card !== undefined) { this.onInspect(this.card.id); } })
  }

  @Builder
  private Reading() {
    Text(this.status()).key('desktopCordisCardStatus-' + this.card?.id).fontSize(Fs.CAPTION).fontColor(this.color())
      .maxLines(1)
  }

  @Builder
  private Title() {
    Image(desktopCordisCardIcon(this.card?.action ?? '')).width(14).height(14)
      .supportSvg2(true).accessibilityLevel('no')
    // WebUI `CordisRunRow.module.css:18-25`：卡片标题与分隔点为 state-business-primary。
    Text(desktopCordisCardTitle(this.card?.action ?? '', this.card?.mode ?? '')).fontSize(Fs.SECONDARY)
      .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_state_business_primary')).maxLines(1)
  }

  @Builder
  private Summary(isDefine: boolean) {
    Circle().width(2).height(2).fill($r('app.color.desktop_state_business_primary'))
    // WebUI `CordisDefineRow.module.css:36-45` `.name` 14/24；运行卡 `CordisRunRow.module.css:49-62` `.summary` 13/24。
    Text(this.summary()).fontSize(isDefine ? Fs.SECONDARY : Fs.COMPACT).lineHeight(24) // token-exempt: WebUI CordisDefineRow .name / CordisRunRow .summary 行高 24
      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      .fontColor(this.card?.error ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
      .constraintSize({ maxWidth: isDefine && !this.card?.error ? '42%' : '100%' }).layoutWeight(1)
    // WebUI `CordisDefineRow.tsx:106-108`：用途无条件渲染，缺省用 `purpose.missing`「（未填写用途）」。
    if (isDefine && !this.card?.error) {
      // WebUI `CordisDefineRow.module.css:49-58` `.purpose` 13/24、label-tertiary。
      Text(this.card?.purpose || $r('app.string.desktop_cordis_purpose_missing'))
        .fontSize(Fs.COMPACT).lineHeight(24).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }) // token-exempt: WebUI CordisDefineRow .purpose 13/24
        .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
    }
  }

  @Builder
  private SourceTabs() {
    Row({ space: 3 }) {
      Row({ space: 3 }) {
      Button('Client', { buttonStyle: ButtonStyleMode.TEXTUAL }).height(28).fontSize(Fs.CAPTION)
        .key('desktopCordisSourceClient-' + this.card?.id).id('desktopCordisSourceClient-' + this.card?.id)
        .enabled(!!this.card?.clientCode).accessibilitySelected(this.clientSource)
        .backgroundColor(this.clientSource ? $r('app.color.workspace_selection') : Color.Transparent)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onKeyEvent((event: KeyEvent): boolean => this.sourceTabKey(true, event))
        .onClick((): void => { this.clientSource = true; }).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal).borderRadius(Radius.S)
      Button('Host', { buttonStyle: ButtonStyleMode.TEXTUAL }).height(28).fontSize(Fs.CAPTION)
        .key('desktopCordisSourceHost-' + this.card?.id).id('desktopCordisSourceHost-' + this.card?.id)
        .enabled(!!this.card?.hostCode).accessibilitySelected(!this.clientSource)
        .backgroundColor(this.clientSource ? Color.Transparent : $r('app.color.workspace_selection'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onKeyEvent((event: KeyEvent): boolean => this.sourceTabKey(false, event))
        .onClick((): void => { this.clientSource = false; }).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal).borderRadius(Radius.S)
      }.accessibilityRole(AccessibilityRoleType.TAB_BAR)
      Blank()
      Button($r('app.string.desktop_cordis_card_wrap'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .height(28).fontSize(Fs.MICRO).accessibilitySelected(this.wrap)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.wrap = !this.wrap; }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_session_copy')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
      }.width(30).height(28).padding(0).accessibilityText($r('app.string.desktop_trace_copy'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { copyText(this.source()); }).hoverEffect(HoverEffect.Auto)
    }.width('100%')
  }

  @Builder
  private Source() {
    Column({ space: 4 }) {
      this.SourceTabs()
      if (this.wrap) {
        Text(this.source()).key('desktopCordisSourceText-' + this.card?.id).fontSize(this.codeSize)
          .fontFamily(this.codeFamily).width('100%').copyOption(CopyOptions.LocalDevice).padding(6)
      } else {
        Scroll() {
          Text(this.source()).key('desktopCordisSourceText-' + this.card?.id).fontSize(this.codeSize)
            .fontFamily(this.codeFamily).copyOption(CopyOptions.LocalDevice).padding(6)
        }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto).align(Alignment.Start)
        .fadingEdge(true)
      }
    }.width('100%').padding(6).borderRadius(Radius.S).backgroundColor($r('app.color.workspace_panel'))
  }

  @Builder
  private Output() {
    if (this.card?.output) {
      Text(this.card?.output ?? '').key('desktopCordisCardOutput-' + this.card?.id).fontSize(this.codeSize)
        .fontFamily(this.codeFamily).fontColor(this.card?.error ? $r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))
        .width('100%').copyOption(CopyOptions.LocalDevice)
    }
  }

  @Builder
  private Definition() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // WebUI `DisclosureRow.module.css:30-40` / `CordisDefineRow.module.css:27-34`：分隔点 margin 0 8。
      Row({ space: 8 }) {
        this.Title()
        this.Summary(true)
        if (this.shownStatus()) { this.Reading() }
        if (this.expandable()) {
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
            .rotate({ angle: this.expanded ? 0 : -90 }).accessibilityLevel('no')
        }
      }.width('100%')
    }.key('desktopCordisDefinitionToggle-' + this.card?.id).width('100%').height(24)
      // WebUI `DisclosureRow.module.css:30-49`：行高 24、无灰底胶囊，hover 不叠底色。
      .padding({ left: 6, right: 6 }).accessibilitySelected(this.expanded)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText($r('app.string.desktop_a11y_cordis_definition_toggle'))
      .onClick((): void => { if (this.expandable()) { this.expanded = !this.expanded; } }).hoverEffect(HoverEffect.None)
    if (this.expanded) {
      Column({ space: 6 }) {
        if (this.card?.hostCode || this.card?.clientCode) { this.Source() }
        if (this.card?.output) {
          Text($r('app.string.desktop_trace_result')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
          this.Output()
        }
        Row({ space: 6 }) {
          if (this.card?.plugin) {
            Text($r('app.string.desktop_cordis_card_hint')).fontSize(Fs.MICRO)
              .fontColor($r('sys.color.font_tertiary')).layoutWeight(1)
          } else {
            Blank()
          }
          if (this.inspectAvailable) { this.InspectPill() }
        }.width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 8, right: 8 })
    }
  }

  @Builder
  private ActionCard() {
    Row({ space: 8 }) {
      this.Title()
      this.Summary(false)
      this.Reading()
      if (this.inspectAvailable) { this.InspectCircle() }
    }.height(32).width('100%').padding({ left: 6 })
    Column({ space: 4 }) {
      if (this.reading === 'removed' || this.reading === 'superseded') {
        Text(this.reading === 'removed' ? $r('app.string.desktop_cordis_card_missing') :
          $r('app.string.desktop_cordis_card_newer')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      } else {
        if (this.runProblem && this.runProblem !== this.card?.error) {
          Text(this.runProblem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
        }
        this.Output()
      }
      if (this.webRequired) {
        // 客户端半包待激活 ⇒ 主区直接承载它自己的客户端页（原生面板），不必整窗跌回 WebUI；
        // 需要人工审批那条仍写「在 WebUI 中打开」，审批语义只在原版页面里完整。
        Button(this.reading === 'client' ? $r('app.string.desktop_cordis_open_panel') :
          $r('app.string.desktop_cordis_open_web'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopCordisCardOpenWeb-' + this.card?.id).height(30).fontSize(Fs.CAPTION)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.openWeb(); }).borderRadius(Radius.M)
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 8, right: 8 })
  }

  build() {
    Column({ space: 3 }) {
      if (this.card?.action === 'define') { this.Definition() }
      else { this.ActionCard() }
    }.key('desktopCordisCard-' + this.card?.id).alignItems(HorizontalAlign.Start)
      .width('100%').constraintSize({ maxWidth: this.contentMaxWidth })
  }
}
