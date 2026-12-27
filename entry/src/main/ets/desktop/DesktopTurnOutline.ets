import { LengthMetrics } from '@kit.ArkUI';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { desktopMenuOptions, DESKTOP_PANEL_RADIUS } from './DesktopMenuOptions';
import { DesktopTurnOutlineItem, desktopTurnOutlineFocusAfterReload, desktopTurnOutlineMarkKey,
  desktopTurnOutlinePreview } from './DesktopTurnOutlineModel';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Lh, Radius } from 'appstate';

const MARK_PITCH: number = 10;
const RAIL_WIDTH: number = 28;
const FADE_LENGTH: number = 24;
const PREVIEW_PROMPT_LINE: number = 20;

class DesktopTurnRailSource implements IDataSource {
  private marks: DesktopTurnOutlineItem[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.marks.length; }
  getData(index: number): DesktopTurnOutlineItem { return this.marks[index]; }
  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.push(listener); }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((item: DataChangeListener): boolean => item !== listener);
  }

  reset(items: DesktopTurnOutlineItem[]): void {
    this.marks = items;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }
}

/** A left-edge navigation rail over the chat scrollport. The transcript owns paging and jumping. */
@Component
export struct DesktopTurnOutline {
  @Prop @Watch('turnRowsChanged') items: DesktopTurnOutlineItem[] = [];
  @Prop @Watch('scheduleRailFollow') activeTurn: number = -1;
  @Prop busyTurn: number = -1;
  @Prop @Watch('scheduleRailFollow') transcriptHeight: number = 0;
  onNavigate: (item: DesktopTurnOutlineItem) => void = (_item: DesktopTurnOutlineItem): void => {};

  @State private previewTurn: number = -1;
  @State private previewPrompt: string = '';
  @State private previewResponse: string = '';
  private readonly marks: DesktopTurnRailSource = new DesktopTurnRailSource();
  private readonly railScroller: Scroller = new Scroller();
  private railMounted: boolean = false;
  private railFollowQueued: boolean = false;
  private pointerInside: boolean = false;
  private hoverTurn: number = -1;
  @State private focusTurn: number = -1;
  private firstMark: number = -1;
  private lastMark: number = -1;
  private previousItems: DesktopTurnOutlineItem[] = [];
  private previewedItem?: DesktopTurnOutlineItem;

  aboutToAppear(): void {
    this.railMounted = true;
    this.turnRowsChanged();
  }

  aboutToDisappear(): void {
    this.railMounted = false;
    this.pointerInside = false;
    this.hoverTurn = -1;
    this.focusTurn = -1;
    this.previewTurn = -1;
    this.previewedItem = undefined;
  }

  private lengthVp(): number {
    return this.items.length < 2 ? 0 :
      Math.min(420, Math.max(0, this.transcriptHeight - 64), this.items.length * MARK_PITCH + 2);
  }

  private turnIndex(turn: number): number {
    let start = 0;
    let end = this.items.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (this.items[middle].turn < turn) { start = middle + 1; }
      else { end = middle; }
    }
    return this.items[start]?.turn === turn ? start : -1;
  }

  private currentItem(turn: number): DesktopTurnOutlineItem | undefined {
    return this.items[this.turnIndex(turn)];
  }

  private turnRowsChanged(): void {
    const previous = this.previousItems;
    const next = this.items;
    this.previousItems = next;
    if (this.hoverTurn >= 0 && this.currentItem(this.hoverTurn) === undefined) { this.hoverTurn = -1; }
    this.focusTurn = desktopTurnOutlineFocusAfterReload(previous, next, this.focusTurn);
    this.marks.reset(next);
    this.updatePreview();
    this.scheduleRailFollow();
  }

  private scheduleRailFollow(): void {
    if (!this.railMounted || this.railFollowQueued || this.pointerInside) { return; }
    this.railFollowQueued = true;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      this.railFollowQueued = false;
      if (!this.railMounted || this.pointerInside || this.lengthVp() >= this.items.length * MARK_PITCH + 2) { return; }
      const index = this.turnIndex(this.activeTurn);
      const edge = Math.ceil(FADE_LENGTH / MARK_PITCH) - 1;
      if (index >= 0 && (index < this.firstMark + edge || index > this.lastMark - edge)) {
        this.railScroller.scrollToIndex(index, false, ScrollAlign.CENTER);
      }
    }));
  }

  private hovering(turn: number, entered: boolean): void {
    if (entered) { this.hoverTurn = turn; }
    else if (this.hoverTurn === turn) { this.hoverTurn = -1; }
    this.updatePreview();
  }

  private focusing(turn: number, entered: boolean): void {
    if (entered) { this.focusTurn = turn; }
    else if (this.focusTurn === turn) { this.focusTurn = -1; }
    this.updatePreview();
  }

  private updatePreview(): void {
    const turn = this.hoverTurn >= 0 ? this.hoverTurn : this.focusTurn;
    const item = turn < 0 ? undefined : this.currentItem(turn);
    if (item === undefined) {
      this.previewTurn = -1;
      this.previewedItem = undefined;
    } else if (item !== this.previewedItem) {
      this.previewedItem = item;
      this.previewPrompt = desktopTurnOutlinePreview(item.prompt, true, item.promptFromOutline);
      this.previewResponse = desktopTurnOutlinePreview(item.response, false, item.responseFromOutline);
      this.previewTurn = turn;
    }
  }

  private markerUnloaded(row: DesktopTurnOutlineItem): boolean {
    return row.anchorIndex < 0;
  }

  private markerFocused(row: DesktopTurnOutlineItem): boolean {
    return this.focusTurn === row.turn;
  }

  private markerLength(row: DesktopTurnOutlineItem): number {
    if (this.markerFocused(row) || this.activeTurn === row.turn) { return 20; }
    if (this.previewTurn === row.turn) { return 18; }
    return this.markerUnloaded(row) ? 8 : 12;
  }

  private markerColor(row: DesktopTurnOutlineItem): Resource {
    if (this.markerFocused(row)) { return $r('app.color.desktop_state_business_primary'); }
    if (this.activeTurn === row.turn) { return $r('app.color.desktop_surface_label_primary'); }
    if (this.previewTurn === row.turn) { return $r('app.color.desktop_surface_label_tertiary'); }
    return $r('app.color.desktop_hairline_l4');
  }

  private markerLabel(row: DesktopTurnOutlineItem): Resource {
    if (!this.markerUnloaded(row)) {
      return $r('app.string.desktop_turn_outline_jump', row.turn);
    }
    return $r('app.string.desktop_turn_outline_load', row.turn);
  }

  private go(turn: number): void {
    const item = this.currentItem(turn);
    if (item !== undefined && this.busyTurn !== turn) { this.onNavigate(item); }
  }

  @Builder
  private Preview(turn: number) {
    Column({ space: 4 }) {
      Text(this.previewPrompt || $r('app.string.desktop_turn_outline_number', turn))
        .fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).lineHeight(PREVIEW_PROMPT_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
      if (this.previewResponse) {
        // 对齐 TurnNavigator.module.css：prompt 13/20 label-primary，response 12/18 label-caption。
        Text(this.previewResponse).fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY).fontColor($r('app.color.desktop_surface_label_caption'))
          .maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
      }
    }.key('desktopTurnOutlinePreview-' + turn).width(300).constraintSize({ maxHeight: 100 })
      .padding({ left: 12, right: 12, top: 10, bottom: 10 }).alignItems(HorizontalAlign.Start)
      .hitTestBehavior(HitTestMode.None)
  }

  @Builder
  private Mark(row: DesktopTurnOutlineItem) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row() {
        Blank().width(this.markerLength(row)).height(2).borderRadius(2)
          .backgroundColor(this.markerColor(row))
          .opacity(this.busyTurn === row.turn ? 0.45 : this.markerUnloaded(row) ? 0.6 : 1)
      }.width('100%').justifyContent(FlexAlign.Start)
    }.key('desktopTurnOutlineMark-' + row.turn).width(RAIL_WIDTH).height(MARK_PITCH)
      .padding(0).borderRadius(Radius.S).stateEffect(false).backgroundColor(Color.Transparent).focusOnTouch(false)
      .focusBox(desktopFocusBox())
      .accessibilityText(this.markerLabel(row)).accessibilitySelected(this.activeTurn === row.turn)
      .onHover((entered: boolean): void => { this.hovering(row.turn, entered); })
      .onFocus((): void => { this.focusing(row.turn, true); })
      .onBlur((): void => { this.focusing(row.turn, false); })
      .onClick((): void => { this.go(row.turn); })
      .bindPopup(this.previewTurn === row.turn, {
        builder: this.Preview(row.turn), placement: Placement.Right, targetSpace: 10, enableArrow: false, focusable: false,
        mask: false, autoCancel: false, radius: DESKTOP_PANEL_RADIUS,
        systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial
      }).hoverEffect(HoverEffect.None)
  }

  build() {
    List({ scroller: this.railScroller }) {
      LazyForEach(this.marks, (row: DesktopTurnOutlineItem): void => {
        ListItem() { this.Mark(row) }.height(MARK_PITCH)
      }, (row: DesktopTurnOutlineItem): string => desktopTurnOutlineMarkKey(row))
    }.key('desktopTurnOutline').accessibilityText($r('app.string.desktop_turn_outline_label'))
    .fadingEdge(true)
      .width(RAIL_WIDTH).height(this.lengthVp()).padding({ top: 1, bottom: 1 })
      .scrollBar(BarState.Off).edgeEffect(EdgeEffect.None).cachedCount(3)
      .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(FADE_LENGTH) })
      .onHover((inside: boolean): void => {
        this.pointerInside = inside;
        if (!inside) {
          this.hoverTurn = -1;
          this.updatePreview();
          this.scheduleRailFollow();
        }
      }).onScrollIndex((first: number, last: number): void => {
        this.firstMark = first;
        this.lastMark = last;
        if (this.hoverTurn >= 0) {
          const index = this.turnIndex(this.hoverTurn);
          if (index < first || index > last) { this.hovering(this.hoverTurn, false); }
        }
      }).hoverEffect(HoverEffect.None)
  }
}