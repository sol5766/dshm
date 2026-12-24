import { window } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { DESKTOP_PANEL_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { desktopCompactContextTokens, desktopContextOccupancy, desktopContextSegments } from './DesktopContextMeterModel';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';
import type { DesktopContextBreakdown, DesktopContextOccupancy, DesktopContextPressure,
  DesktopContextSegment } from './DesktopContextMeterModel';

const METER_SIZE: number = 14;
const METER_RADIUS: number = 5.5;
const PANEL_MAX_WIDTH: number = 264;
const PANEL_SCREEN_INSET: number = 24;
const READING_MARK: string = '{context-occupancy-reading}';

@Component
export struct DesktopContextMeter {
  @Prop @Watch('pressureChanged') pressure?: DesktopContextPressure = undefined;
  @Prop breakdown?: DesktopContextBreakdown = undefined;
  @Prop @Watch('ownerChanged') sessionId: string = '';
  @Prop @Watch('drawRing') appearance: string = 'system';
  @State private detailsOpen: boolean = false;
  @State private readingTip: boolean = false;
  @State private hovered: boolean = false;
  @State private panelWidth: number = PANEL_MAX_WIDTH;
  @State private panelHeightLimit: number = 300;
  private readonly ring: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private ringReady: boolean = false;
  private tipTimer: number = -1;

  aboutToDisappear(): void { this.ownerChanged(); }

  private occupancy(): DesktopContextOccupancy | undefined {
    return desktopContextOccupancy(this.pressure);
  }

  private dark(): boolean {
    return this.appearance === 'dark' || (this.appearance === 'system' &&
      this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode === resourceManager.ColorMode.DARK);
  }

  private mutedInk(): string { return this.dark() ? '#ADB2B8' : '#81858C'; }

  private trackFill(): ResourceColor { return $r('app.color.desktop_surface_hover'); }

  private popupFallback(placement: Placement): ResourceColor | undefined {
    return desktopMenuOptions(placement).systemMaterial === undefined ?
      (this.dark() ? '#F0303136' : '#F0F8F9FA') : undefined;
  }

  private pressureChanged(): void {
    if (this.occupancy() === undefined) {
      this.detailsOpen = false;
      this.ringReady = false;
      this.hideTip();
    } else { this.drawRing(); }
  }

  private ownerChanged(): void {
    this.detailsOpen = false;
    this.hovered = false;
    this.hideTip();
    this.drawRing();
  }

  private hideTip(): void {
    clearTimeout(this.tipTimer);
    this.tipTimer = -1;
    this.readingTip = false;
  }

  private hoverChanged(hovered: boolean): void {
    this.hovered = hovered;
    this.hideTip();
    if (hovered && !this.detailsOpen && this.occupancy() !== undefined) {
      this.tipTimer = setTimeout((): void => {
        this.tipTimer = -1;
        this.readingTip = true;
      }, 200);
    }
  }

  private updatePanelBounds(): void {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (!name) { return; }
      const bounds = window.findWindow(name).getWindowProperties().windowRect;
      this.panelWidth = Math.max(1, Math.min(PANEL_MAX_WIDTH, ui.px2vp(bounds.width) - PANEL_SCREEN_INSET));
      this.panelHeightLimit = Math.max(1, ui.px2vp(bounds.height) - PANEL_SCREEN_INSET);
    } catch (_) {}
  }

  private toggleDetails(): void {
    this.hideTip();
    if (this.occupancy() === undefined) { return; }
    if (!this.detailsOpen) { this.updatePanelBounds(); }
    this.detailsOpen = !this.detailsOpen;
  }

  private dismissKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE || !this.detailsOpen) { return false; }
    this.detailsOpen = false;
    event.stopPropagation();
    return true;
  }

  private drawRing(): void {
    if (!this.ringReady) { return; }
    const reading = this.occupancy();
    const center = METER_SIZE / 2;
    const start = -Math.PI / 2;
    this.ring.clearRect(0, 0, METER_SIZE, METER_SIZE);
    this.ring.lineWidth = 2;
    this.ring.lineCap = 'butt';
    this.ring.strokeStyle = this.dark() ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)';
    this.ring.beginPath();
    this.ring.arc(center, center, METER_RADIUS, 0, 2 * Math.PI);
    this.ring.stroke();
    if (reading === undefined || reading.percent <= 0) { return; }
    this.ring.lineCap = 'round';
    this.ring.strokeStyle = this.mutedInk();
    this.ring.beginPath();
    this.ring.arc(center, center, METER_RADIUS, start, start + 2 * Math.PI * reading.percent / 100);
    this.ring.stroke();
  }

  private reading(): string { return String(this.occupancy()?.percent ?? 0) + '%'; }

  private accessibilityLabel(): Resource { return $r('app.string.desktop_context_meter_aria', this.reading()); }

  private headline(before: boolean): string {
    const rendered = this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_context_meter_aria').id, READING_MARK) ?? '';
    const marker = rendered.indexOf(READING_MARK);
    if (marker < 0) { return ''; }
    return (before ? rendered.slice(0, marker) : rendered.slice(marker + READING_MARK.length)).trim();
  }

  private figures(): string {
    const reading = this.occupancy();
    return reading === undefined ? '' : '~' + desktopCompactContextTokens(reading.usedTokens) +
      ' / ' + desktopCompactContextTokens(reading.contextWindow);
  }

  private segments(): DesktopContextSegment[] {
    return desktopContextSegments(this.occupancy()?.percent ?? 0, this.breakdown);
  }

  private tint(id: string): string {
    if (id === 'system') { return '#ADB2B8'; }
    if (id === 'tools') { return '#A78BFA'; }
    if (id === 'messages') { return '#4D93F8'; }
    return this.mutedInk();
  }

  @Builder
  private ReadingTip() {
    Text(this.accessibilityLabel()).fontSize(Fs.CAPTION).padding({ left: 8, right: 8, top: 4, bottom: 4 })
  }

  private legendTokens(id: string): number {
    if (id === 'system') { return this.breakdown?.systemTokens ?? 0; }
    if (id === 'tools') { return this.breakdown?.toolsTokens ?? 0; }
    return this.breakdown?.messageTokens ?? 0;
  }

  @Builder
  private LegendRow(id: string, label: Resource) {
    Row({ space: 12 }) {
      Row({ space: 6 }) {
        Column().width(8).height(8).borderRadius(2).backgroundColor(this.tint(id)).accessibilityLevel('no')
        Text(label).fontSize(Fs.CAPTION).lineHeight(20).fontColor($r('sys.color.font_secondary'))
      }.layoutWeight(1)
      Text('~' + desktopCompactContextTokens(this.legendTokens(id))).fontSize(Fs.CAPTION).lineHeight(20).fontColor($r('sys.color.font_primary'))
    }.key('desktopContextMeterBreakdown-' + id).width('100%').padding({ top: 2, bottom: 2 })
  }

  @Builder
  private DetailPanel() {
    Scroll() {
      Column() {
        Row({ space: 6 }) {
          Row({ space: 6 }) {
            if (this.headline(true)) {
              Text(this.headline(true)).fontSize(Fs.CAPTION).lineHeight(20).maxLines(1).fontColor(this.mutedInk())
            }
            Text(this.reading()).fontSize(Fs.CAPTION).lineHeight(20).fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_primary'))
            if (this.headline(false)) {
              Text(this.headline(false)).fontSize(Fs.CAPTION).lineHeight(20).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor(this.mutedInk())
            }
          }.key('desktopContextMeterHeadline').layoutWeight(1)
          Text(this.figures()).key('desktopContextMeterFigures').fontSize(Fs.CAPTION).lineHeight(20)
            .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary')).flexShrink(0)
        }.width('100%')
        Row({ space: 1 }) {
          ForEach(this.segments(), (part: DesktopContextSegment): void => {
            Column().key('desktopContextMeterSegment-' + part.id).width(part.width + '%').height(4)
              .constraintSize({ minWidth: 2 }).borderRadius(1).backgroundColor(this.tint(part.id))
          }, (part: DesktopContextSegment): string => part.id + ':' + part.width)
        }.key('desktopContextMeterBar').width('100%').height(4).backgroundColor(this.trackFill())
          .borderRadius(2).clip(true).margin({ top: 10, bottom: 12 })
        if (this.breakdown !== undefined) {
          Column() {
            this.LegendRow('system', $r('app.string.desktop_context_meter_system'))
            this.LegendRow('tools', $r('app.string.desktop_context_meter_tools'))
            this.LegendRow('messages', $r('app.string.desktop_context_meter_messages'))
          }.width('100%').margin({ top: 6 })
        }
      }.width('100%').padding(12).alignItems(HorizontalAlign.Start)
    }.key('desktopContextMeterPopup').width(this.panelWidth).constraintSize({ maxHeight: this.panelHeightLimit })
    .fadingEdge(true)
      .scrollBar(BarState.Auto).edgeEffect(EdgeEffect.None).borderRadius(Radius.L).align(Alignment.TopStart)
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityDescription($r('app.string.desktop_context_meter_used'))
      .focusable(true).defaultFocus(true).onKeyPreIme((event: KeyEvent): boolean => this.dismissKey(event))
  }

  build() {
    if (this.occupancy() !== undefined) {
      Row() {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Canvas(this.ring).key('desktopContextMeterRing').width(METER_SIZE).height(METER_SIZE)
              .onReady((): void => { this.ringReady = true; this.drawRing(); })
              .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
            Text(this.reading()).key('desktopContextMeterReading').fontSize(Fs.CAPTION).lineHeight(20)
              .fontColor(this.detailsOpen || this.hovered ? $r('sys.color.font_secondary') : this.mutedInk())
          }
        // `.trigger` 竖向 padding 1px、行高 20（ContextMeter.module.css:14,23）；盒高 22 = 20 + 1 + 1。
        }.key('desktopContextMeter').id('desktopContextMeter').height(22)
          .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText(this.accessibilityLabel()).accessibilitySelected(this.detailsOpen)
          .backgroundColor(this.detailsOpen || this.hovered ? this.trackFill() : Color.Transparent)
          .onClick((): void => { this.toggleDetails(); }).onHover((value: boolean): void => { this.hoverChanged(value); })
          .onKeyPreIme((event: KeyEvent): boolean => this.dismissKey(event))
          .bindPopup(this.readingTip && !this.detailsOpen, { builder: this.ReadingTip(), placement: Placement.Top,
            targetSpace: 8, enableArrow: false, focusable: false, mask: false, autoCancel: false,
            systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial, popupColor: this.popupFallback(Placement.Top),
            onStateChange: (event): void => { if (!event.isVisible) { this.readingTip = false; } } }).hoverEffect(HoverEffect.None)
      }.flexShrink(0)
        .bindPopup(this.detailsOpen, { builder: this.DetailPanel(), placement: Placement.TopLeft, targetSpace: 8,
          enableArrow: false, focusable: true, mask: false, autoCancel: true, radius: DESKTOP_PANEL_RADIUS,
          systemMaterial: desktopMenuOptions(Placement.TopLeft).systemMaterial, popupColor: this.popupFallback(Placement.TopLeft),
          onStateChange: (event): void => { if (!event.isVisible) { this.detailsOpen = false; } } })
    }
  }
}
