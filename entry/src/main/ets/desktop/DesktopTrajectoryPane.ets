import { formatDuration, Fs, Radius } from 'appstate';
import { accessibility } from '@kit.AccessibilityKit';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DesktopHostActions } from './DesktopHostActions';
import { DesktopTrajectoryInspector } from './DesktopTrajectoryInspector';
import { desktopFocusBox } from './DesktopFocus';
import type { DesktopTraceRow } from './DesktopTrajectoryLog';

interface TraceLabelRow {
  id: string;
  turn: number;
  event?: DesktopTraceRow;
  dimmed?: boolean;
}

/** 时间轴投影：三泳道，横轴是序号（时长关闭）或压缩空闲后的时间（时长打开）。 */
interface TraceDomain {
  start: number;
  end: number;
}

interface TraceSpan {
  id: string;
  kind: string;
  start: number;
  end: number;
  lane: number;
  failed: boolean;
  turn: number;
  row: DesktopTraceRow;
}

interface TraceSpanView {
  key: string;
  x: number;
  width: number;
  y: number;
  color: ResourceColor;
  active: boolean;
  matched: boolean;
}

interface TraceRect {
  x: number;
  width: number;
}

const TIMELINE_LANE_HEIGHT: number = 14;
const TIMELINE_BAR_HEIGHT: number = 8;
const TIMELINE_TOP: number = 7;
const TIMELINE_MAX_SPANS: number = 600;

class TraceListSource implements IDataSource {
  private rows: TraceLabelRow[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.rows.length; }
  getData(index: number): TraceLabelRow { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.push(listener); }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((item: DataChangeListener): boolean => item !== listener);
  }
  reset(rows: TraceLabelRow[]): void {
    this.rows = rows;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }
  indexOf(event: string): number {
    return this.rows.findIndex((item: TraceLabelRow): boolean => item.event?.id === event);
  }
}

@Component
export struct DesktopTrajectoryPane {
  host?: DesktopHostActions;
  readRecords?: () => DesktopTraceRow[];
  @Prop @Watch('reload') revision: number = 0;
  @Prop @Watch('reset') sessionId: string = '';
  @Prop @Watch('inspectRequested') inspectCall: string = '';
  @Prop hasEarlier: boolean = false;
  @Prop historyIncomplete: boolean = false;
  @Prop loading: boolean = false;
  @Prop codeFamily: string = '';
  @Prop codeSize: number = 12;
  onEarlier: () => void = (): void => {};
  @State private rows: DesktopTraceRow[] = [];
  @State private query: string = '';
  @State private actualDuration: boolean = false;
  @State private actualTime: boolean = false;
  @State private closedTurns: Set<number> = new Set();
  @State private callsCollapsed: boolean = false;
  @State private subcallsCollapsed: boolean = false;
  @State private selected: string = '';
  @State private wide: boolean = true;
  @State private focused: string = '';
  @State private matchesView: DesktopTraceRow[] = [];
  // 时间轴视口与范围选择（WebUI TrajectoryTimeline.tsx:355-386 的滚轮缩放 / :432-569 的拖选）。
  @State private zoom: number = 1;
  @State private zoomCenter: number = 0.5;
  @State private rangeStart: number = -1;
  @State private rangeEnd: number = -1;
  @State private dragAnchor: number = -1;
  @State private dragPoint: number = -1;
  @State private hoverAt: number = -1;
  @State private trackWidth: number = 0;
  private announcedTrace: string = '';
  private dragOriginX: number = -1;
  private dragMoved: boolean = false;
  private readonly ledger: TraceListSource = new TraceListSource();
  private readonly scroller: Scroller = new Scroller();
  private inspectedCall: string = '';

  aboutToAppear(): void { this.reload(); }

  private reset(): void {
    this.query = '';
    this.closedTurns = new Set();
    this.callsCollapsed = false;
    this.subcallsCollapsed = false;
    this.selected = '';
    this.inspectedCall = '';
    this.focused = '';
    this.zoom = 1;
    this.zoomCenter = 0.5;
    this.rangeStart = -1;
    this.rangeEnd = -1;
    this.dragAnchor = -1;
    this.dragPoint = -1;
    this.hoverAt = -1;
    this.reload();
  }

  private reload(): void {
    this.rows = this.readRecords?.() ?? [];
    this.applySearch();
    this.inspectRequested();
  }

  private inspectRequested(): void {
    const call = this.inspectCall;
    if (!call || this.inspectedCall === call) { return; }
    const id = 'tool-' + call;
    if (this.rows.some((row: DesktopTraceRow): boolean => row.id === id)) {
      this.inspectedCall = call;
      this.openRelated(id);
    }
  }

  private matches(row: DesktopTraceRow, query: string): boolean {
    return query.length === 0 || [row.title, row.content, row.reasoning, row.argumentsText, row.request?.provider ?? '']
      .some((value: string): boolean => value.toLowerCase().includes(query)) ||
      (row.detail !== undefined && (JSON.stringify(row.detail) ?? '').toLowerCase().includes(query));
  }

  private applySearch(): void {
    const query = this.query.trim().toLowerCase();
    this.matchesView = query ?
      this.rows.filter((row: DesktopTraceRow): boolean => this.matches(row, query)) : this.rows;
    this.updateLedger();
    this.announceTraceState();
  }

  /** TrajectoryView.tsx:126-135 空态/无匹配是 `role="status"`：状态变化时播报一次，重复状态不重播。 */
  private announceTraceState(): void {
    let key = '';
    let message: Resource | undefined = undefined;
    if (this.rows.length === 0 && !this.loading) {
      key = 'empty';
      message = $r('app.string.desktop_trace_empty');
    } else if (this.query.trim().length > 0 && this.matchesView.length === 0) {
      key = 'none:' + this.query;
      message = $r('app.string.desktop_trace_no_matches');
    }
    if (key === this.announcedTrace) { return; }
    this.announcedTrace = key;
    if (message === undefined) { return; }
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textResourceAnnouncedForAccessibility = message;
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private turnsCollapsed(): boolean {
    if (this.rows.length === 0) { return false; }
    const all = new Set(this.rows.map((row: DesktopTraceRow): number => row.turn));
    return all.size > 0 && this.closedTurns.size === all.size;
  }

  private updateLedger(): void {
    const result: TraceLabelRow[] = [];
    let previous = -1;
    const searching = this.query.trim().length > 0;
    // WebUI 的选区不移除列表行，只把选区外行降到 0.24 透明度，保留上下文。
    const focus = this.inRangeIds();
    for (const row of this.matchesView) {
      if (!searching && this.hiddenCall(row)) { continue; }
      if (row.turn !== previous) {
        result.push({ id: 'turn-' + row.id, turn: row.turn });
        previous = row.turn;
      }
      if (searching || !this.closedTurns.has(row.turn)) {
        result.push({ id: row.id + ':' + row.revision, turn: row.turn, event: row,
          dimmed: focus !== undefined && !focus.has(row.id) });
      }
    }
    this.ledger.reset(result);
  }

  /** WebUI 的时间轴用全量投影，搜索只做命中高亮/降透明，不重排时间轴。 */
  private timeline(): DesktopTraceRow[] {
    return this.rows.length > TIMELINE_MAX_SPANS ? this.rows.slice(-TIMELINE_MAX_SPANS) : this.rows;
  }

  /** WebUI timeline.ts:51 的泳道归属：工具 / 模型输出 / 其余（用户与系统输入）。 */
  private laneOf(kind: string): number {
    if (kind === 'tool' || kind === 'subtool') { return 2; }
    if (kind === 'assistant' || kind === 'compaction') { return 1; }
    return 0;
  }

  private traceSpans(): TraceSpan[] {
    const rows = this.timeline();
    const spans: TraceSpan[] = [];
    if (this.actualDuration) {
      for (const row of rows) {
        if (row.started <= 0) { continue; }
        spans.push({ id: row.id, kind: row.kind, start: row.started, end: row.started + Math.max(0, row.duration),
          lane: this.laneOf(row.kind), failed: row.failed, turn: row.turn, row: row });
      }
      if (spans.length > 0) {
        // WebUI deriveTimedTimeline 的 compressIdle：把没有记录的空闲段压掉，只留真实占用的时间。
        let covered = -1;
        let removed = 0;
        for (const span of spans.slice().sort((left: TraceSpan, right: TraceSpan): number => left.start - right.start)) {
          const start = span.start;
          const end = span.end;
          if (covered >= 0 && start > covered) { removed += start - covered; }
          span.start = start - removed;
          span.end = Math.max(span.start, end - removed);
          if (end > covered) { covered = end; }
        }
        return spans;
      }
    }
    rows.forEach((row: DesktopTraceRow, index: number): void => {
      spans.push({ id: row.id, kind: row.kind, start: index, end: index + 1, lane: this.laneOf(row.kind),
        failed: row.failed, turn: row.turn, row: row });
    });
    return spans;
  }

  private fullDomain(spans: TraceSpan[]): TraceDomain {
    if (spans.length === 0) { return { start: 0, end: 1 }; }
    let start = spans[0].start;
    let end = spans[0].end;
    for (const span of spans) {
      if (span.start < start) { start = span.start; }
      if (span.end > end) { end = span.end; }
    }
    return { start: start, end: end > start ? end : start + 1 };
  }

  private visibleDomain(full: TraceDomain): TraceDomain {
    const width = (full.end - full.start) / Math.max(1, this.zoom);
    const center = full.start + this.zoomCenter * (full.end - full.start);
    const start = Math.min(Math.max(center - width / 2, full.start), Math.max(full.start, full.end - width));
    return { start: start, end: start + width };
  }

  private spanColor(span: TraceSpan): ResourceColor {
    return span.failed ? $r('app.color.desktop_state_error_primary') : this.color(span.row);
  }

  private spanViews(domain: TraceDomain): TraceSpanView[] {
    const width = this.trackWidth;
    if (width <= 0) { return []; }
    const span = Math.max(0.0001, domain.end - domain.start);
    const views: TraceSpanView[] = [];
    const query = this.query.trim().toLowerCase();
    for (const item of this.traceSpans()) {
      if (item.end < domain.start || item.start > domain.end) { continue; }
      const x = (item.start - domain.start) / span * width;
      const w = Math.max(2, (item.end - item.start) / span * width - 1);
      views.push({ key: item.id, x: x, width: w, y: item.lane * TIMELINE_LANE_HEIGHT,
        color: this.spanColor(item),
        active: this.rangeStart >= 0 && item.start <= this.rangeEnd && item.end >= this.rangeStart,
        matched: this.matches(item.row, query) });
    }
    return views;
  }

  /** 轮次分隔线：每轮第一条记录的位置。 */
  private boundaryViews(domain: TraceDomain): number[] {
    const width = this.trackWidth;
    if (width <= 0) { return []; }
    const span = Math.max(0.0001, domain.end - domain.start);
    const seen = new Set<number>();
    const lines: number[] = [];
    for (const item of this.traceSpans()) {
      if (seen.has(item.turn)) { continue; }
      seen.add(item.turn);
      if (item.start <= domain.start || item.start > domain.end) { continue; }
      lines.push((item.start - domain.start) / span * width);
    }
    return lines;
  }

  private fractionX(x: number): number {
    return this.trackWidth <= 0 ? 0 : Math.min(1, Math.max(0, x / this.trackWidth));
  }

  private valueAt(x: number): number {
    const domain = this.visibleDomain(this.fullDomain(this.traceSpans()));
    return domain.start + this.fractionX(x) * (domain.end - domain.start);
  }

  /** 点击：选中离该点最近的记录（落在条内优先），与 WebUI onPointerEnd 的 click 分支一致。 */
  private pickAt(value: number): void {
    let best: TraceSpan | undefined;
    let bestDistance = Number.MAX_VALUE;
    for (const item of this.traceSpans()) {
      const distance = value < item.start ? item.start - value : value > item.end ? value - item.end : 0;
      if (distance < bestDistance) { bestDistance = distance; best = item; }
    }
    if (best === undefined) { return; }
    this.rangeStart = -1;
    this.rangeEnd = -1;
    this.focus(best.row);
  }

  private clearRange(): void {
    if (this.rangeStart < 0 && this.rangeEnd < 0) { return; }
    this.rangeStart = -1;
    this.rangeEnd = -1;
    this.updateLedger();
  }

  private inRangeIds(): Set<string> | undefined {
    if (this.rangeStart < 0 || this.rangeEnd < 0) { return undefined; }
    const ids = new Set<string>();
    for (const item of this.traceSpans()) {
      if (item.start <= this.rangeEnd && item.end >= this.rangeStart) { ids.add(item.id); }
    }
    return ids;
  }

  private onTrackTouch(event: TouchEvent): void {
    if (this.trackWidth <= 0) { return; }
    const x = event.touches.length > 0 ? event.touches[0].x : this.dragOriginX;
    if (event.type === TouchType.Down) {
      this.dragOriginX = x;
      this.dragMoved = false;
      this.dragAnchor = this.valueAt(x);
      this.dragPoint = this.dragAnchor;
      this.hoverAt = this.fractionX(x);
      return;
    }
    if (event.type === TouchType.Move) {
      this.hoverAt = this.fractionX(x);
      if (this.dragAnchor < 0) { return; }
      if (Math.abs(x - this.dragOriginX) > 4) { this.dragMoved = true; }
      this.dragPoint = this.valueAt(x);
      return;
    }
    if (event.type !== TouchType.Up && event.type !== TouchType.Cancel) { return; }
    const anchor = this.dragAnchor;
    const point = this.dragPoint;
    this.dragAnchor = -1;
    this.dragPoint = -1;
    this.hoverAt = event.type === TouchType.Up ? this.fractionX(x) : -1;
    if (anchor < 0 || point < 0) { return; }
    if (!this.dragMoved) { this.pickAt(anchor); return; }
    const start = Math.min(anchor, point);
    const end = Math.max(anchor, point);
    const span = this.fullDomain(this.traceSpans());
    if (end - start < (span.end - span.start) / Math.max(1, this.traceSpans().length)) {
      this.pickAt(start);
      return;
    }
    this.rangeStart = start;
    this.rangeEnd = end;
    this.updateLedger();
  }

  /** 滚轮缩放：以指针位置为锚点，等同 WebUI TrajectoryTimeline.tsx:358-383。 */
  private onTrackAxis(event: AxisEvent): void {
    if (event.action !== AxisAction.UPDATE || this.trackWidth <= 0) { return; }
    const delta = event.axisVertical ?? 0;
    if (delta === 0) { return; }
    const full = this.fullDomain(this.traceSpans());
    const fullWidth = full.end - full.start;
    const fraction = this.fractionX(event.x);
    const current = this.visibleDomain(full);
    const anchor = current.start + fraction * (current.end - current.start);
    const nextZoom = Math.min(60, Math.max(1, this.zoom * Math.exp(delta * 0.08)));
    const nextWidth = fullWidth / nextZoom;
    const nextStart = anchor - fraction * nextWidth;
    this.zoom = nextZoom;
    this.zoomCenter = nextZoom <= 1.001 ? 0.5 :
      Math.min(1, Math.max(0, (nextStart + nextWidth / 2 - full.start) / fullWidth));
  }

  private hiddenCall(row: DesktopTraceRow): boolean {
    if (row.kind === 'subtool') { return this.callsCollapsed || this.subcallsCollapsed; }
    return this.callsCollapsed && row.kind === 'tool' && row.step > 0;
  }

  private focus(row: DesktopTraceRow): void {
    const focusIds = this.inRangeIds();
    if (focusIds !== undefined && !focusIds.has(row.id)) { this.clearRange(); }
    if (this.hiddenCall(row)) { this.callsCollapsed = false; this.subcallsCollapsed = false; }
    const closed = new Set(this.closedTurns);
    closed.delete(row.turn);
    this.closedTurns = closed;
    this.focused = row.id;
    this.updateLedger();
    const index = this.ledger.indexOf(row.id);
    if (index >= 0) {
      this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
        if (this.focused === row.id) { this.scroller.scrollToIndex(index, false, ScrollAlign.START); }
      }));
    }
  }

  private toggleTurn(turn: number): void {
    const next = new Set(this.closedTurns);
    if (!next.delete(turn)) { next.add(turn); }
    this.closedTurns = next;
    this.updateLedger();
  }

  private toggleTurns(): void {
    const all = new Set(this.rows.map((row: DesktopTraceRow): number => row.turn));
    this.closedTurns = this.closedTurns.size === all.size ? new Set() : all;
    this.updateLedger();
  }

  private selectedRow(): DesktopTraceRow | undefined {
    if (!this.selected) { return undefined; }
    return this.rows.find((row: DesktopTraceRow): boolean => row.id === this.selected);
  }

  private openRelated(id: string): void {
    const row = this.rows.find((candidate: DesktopTraceRow): boolean => candidate.id === id);
    if (row === undefined) { return; }
    if (!this.matches(row, this.query.trim().toLowerCase())) {
      this.query = '';
      this.applySearch();
    }
    this.selected = id;
    this.focus(row);
  }

  private toggleCalls(kind: string): void {
    if (kind === 'tool') { this.callsCollapsed = !this.callsCollapsed; }
    else { this.subcallsCollapsed = !this.subcallsCollapsed; }
    this.updateLedger();
  }

  private label(kind: string): Resource {
    switch (kind) {
      case 'user': return $r('app.string.desktop_trace_user');
      case 'assistant': return $r('app.string.desktop_trace_assistant');
      case 'request': return $r('app.string.desktop_trace_request');
      case 'tool': return $r('app.string.desktop_trace_tool');
      case 'subtool': return $r('app.string.desktop_trace_subtool');
      case 'system': return $r('app.string.desktop_trace_system');
      case 'compaction': return $r('app.string.desktop_trace_compaction');
      case 'boundary': return $r('app.string.desktop_trace_boundary');
      default: return $r('app.string.desktop_trace_context');
    }
  }

  // WebUI TrajectoryTimeline.module.css:174-220：user=state-business-primary、context=68% success+label-secondary、
  // message=60% brand-primary-new+state-error-secondary、tool/subtool=state-warn-label、默认=label-secondary。
  // 亮暗两档由 base/dark color.json 预乘令牌自动分档（R12 D12D-01）。
  private color(row: DesktopTraceRow): ResourceColor {
    if (row.failed) { return $r('app.color.desktop_state_error_primary'); }
    switch (row.kind) {
      case 'user': return $r('app.color.desktop_state_business_primary');
      case 'assistant': return $r('app.color.desktop_trajectory_message');
      case 'request': return $r('app.color.desktop_trajectory_context');
      case 'tool': return $r('app.color.desktop_state_warn_label');
      case 'subtool': return $r('app.color.desktop_state_warn_label');
      default: return $r('app.color.desktop_surface_label_secondary');
    }
  }

  private stamp(row: DesktopTraceRow): string {
    if (this.actualTime) { return row.started > 0 ? new Date(row.started).toLocaleTimeString() : ''; }
    return row.duration > 0 ? formatDuration(row.duration) : '';
  }

  @Builder
  private LaneLabels() {
    Stack({ alignContent: Alignment.TopEnd }) {
      // TrajectoryTimeline.module.css:25 `.labels{color:var(--dsw-alias-label-caption)}`（亮 #ADB2B8 / 暗 #81858C）。
      Text($r('app.string.desktop_trace_lane_input')).fontSize(Fs.CAPTION_XS).height(TIMELINE_BAR_HEIGHT)
        .fontColor($r('app.color.desktop_surface_label_caption')).position({ x: 0, y: TIMELINE_TOP })
      Text($r('app.string.desktop_trace_lane_model')).fontSize(Fs.CAPTION_XS).height(TIMELINE_BAR_HEIGHT)
        .fontColor($r('app.color.desktop_surface_label_caption')).position({ x: 0, y: TIMELINE_TOP + TIMELINE_LANE_HEIGHT })
      Text($r('app.string.desktop_trace_lane_tools')).fontSize(Fs.CAPTION_XS).height(TIMELINE_BAR_HEIGHT)
        .fontColor($r('app.color.desktop_surface_label_caption')).position({ x: 0, y: TIMELINE_TOP + TIMELINE_LANE_HEIGHT * 2 })
    }.width(40).height(50).padding({ right: 3 })
      // WebUI TrajectoryTimeline.module.css:32-35 `.labels{border-right:0.5px solid var(--dsw-alias-border-l1)}`
      .border({ width: { right: 0.5 }, color: $r('app.color.workspace_border') })
  }

  @Builder
  private TimelineTrack() {
    Stack({ alignContent: Alignment.TopStart }) {
      if (this.traceSpans().length === 0) {
        Text($r('app.string.desktop_trace_empty')).fontSize(Fs.MICRO).fontColor($r('app.color.desktop_surface_label_caption'))
          .width('100%').height(50).textAlign(TextAlign.Center)
      } else {
        // 已提交的选区（拖选过程中跟着手指走）。
        if (this.rangeStart >= 0 && this.rangeEnd >= 0) {
          Row()
            .width(this.selectionX(this.rangeStart, this.rangeEnd).width)
            .height(42).position({ x: this.selectionX(this.rangeStart, this.rangeEnd).x, y: 4 })
            // TrajectoryTimeline.module.css:263-267：state-business-primary 12%（亮 #1F4176E6 / 暗 #1F7AAAFF）。
            .backgroundColor($r('app.color.desktop_trajectory_selection')).borderRadius(2)
            .hitTestBehavior(HitTestMode.None)
        }
        if (this.dragAnchor >= 0 && this.dragPoint >= 0) {
          Row()
            .width(this.selectionX(Math.min(this.dragAnchor, this.dragPoint),
              Math.max(this.dragAnchor, this.dragPoint)).width)
            .height(42).position({ x: this.selectionX(Math.min(this.dragAnchor, this.dragPoint),
              Math.max(this.dragAnchor, this.dragPoint)).x, y: 4 })
            // TrajectoryTimeline.module.css:323-327：拖拽中 state-business-primary 18%（亮 #2E4176E6 / 暗 #2E7AAAFF）。
            .backgroundColor($r('app.color.desktop_trajectory_selection_drag')).borderRadius(2)
            .hitTestBehavior(HitTestMode.None)
        }
        // 轮次分隔线。
        ForEach(this.boundaryViews(this.visibleDomain(this.fullDomain(this.traceSpans()))),
          (x: number, index: number): void => {
            Row().width(0.5).height(50).position({ x: x, y: 0 })
              .backgroundColor($r('app.color.workspace_border')).hitTestBehavior(HitTestMode.None)
          }, (x: number, index: number): string => 'turn-line-' + index.toString())
        // 三泳道记录条：14 一条泳道，条高 8。
        ForEach(this.spanViews(this.visibleDomain(this.fullDomain(this.traceSpans()))),
          (span: TraceSpanView): void => {
            Column().width(span.width).height(TIMELINE_BAR_HEIGHT)
              .position({ x: span.x, y: TIMELINE_TOP + span.y })
              .backgroundColor(span.color).opacity(!span.matched ? 0.14 : (span.active ? 1 : 0.78)).borderRadius(1)
              .hitTestBehavior(HitTestMode.None)
          }, (span: TraceSpanView): string => span.key)
        // 悬停指示线（拖动时不画，和 WebUI 一致）。
        if (this.hoverAt >= 0 && this.dragAnchor < 0) {
          // TrajectoryTimeline.module.css:285-298：state-business-primary 全值不透明度。
          Row().width(0.5).height(50).position({ x: this.hoverAt * this.trackWidth, y: 0 })
            .backgroundColor($r('app.color.desktop_state_business_primary')).opacity(1).hitTestBehavior(HitTestMode.None)
        }
      }
    }.width('100%').height(50)
      .onAreaChange((_previous: Area, next: Area): void => { this.trackWidth = Number(next.width); })
      // 滚轮只在获得焦点的组件上派发（先例：DesktopTimelineRuler.ets 的 rulerWheel），
      // 这里让时间轴可聚焦，否则滚轮会被下方记录列表吃掉。
      .focusable(true).focusOnTouch(true)
      .onTouch((event: TouchEvent): void => { this.onTrackTouch(event); })
      .onAxisEvent((event: AxisEvent): void => { this.onTrackAxis(event); })
      .gesture(TapGesture({ count: 2 }).onAction((): void => { this.clearRange(); }))
  }

  /** 选区在像素上的位置与宽度。 */
  private selectionX(start: number, end: number): TraceRect {
    const domain = this.visibleDomain(this.fullDomain(this.traceSpans()));
    const width = Math.max(0.0001, domain.end - domain.start);
    const left = Math.max(0, (start - domain.start) / width * this.trackWidth);
    const right = Math.min(this.trackWidth, (end - domain.start) / width * this.trackWidth);
    return { x: left, width: Math.max(1, right - left) };
  }

  @Builder
  private Overview() {
    Row() {
      this.LaneLabels()
      this.TimelineTrack()
    }.width('100%').height(50)
      .border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })
  }

  @Builder
  private Toolbar() {
    Scroll() {
      Row({ space: 4 }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_trace_duration_outline')).width(14).height(14).supportSvg2(true)
              .accessibilityLevel('no')
            Text($r('app.string.desktop_trace_duration')).fontSize(Fs.CAPTION)
          }
        }
          .key('desktopTraceDuration').height(30).fontSize(Fs.CAPTION).accessibilitySelected(this.actualDuration)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_trace_duration'))
          .backgroundColor(this.actualDuration ? $r('app.color.workspace_selection') : Color.Transparent)
          .onClick((): void => { this.actualDuration = !this.actualDuration; }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        Button($r('app.string.desktop_trace_turns'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopTraceToggleTurns').height(30).fontSize(Fs.CAPTION)
          .accessibilitySelected(this.turnsCollapsed()).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.toggleTurns(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        Button($r('app.string.desktop_trace_calls'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopTraceToggleCalls').height(30).fontSize(Fs.CAPTION).accessibilitySelected(this.callsCollapsed)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.toggleCalls('tool'); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        Button($r('app.string.desktop_trace_subcalls'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopTraceToggleSubcalls').height(30).fontSize(Fs.CAPTION).accessibilitySelected(this.subcallsCollapsed)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.toggleCalls('subtool'); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        if (this.rangeStart >= 0 && this.rangeEnd >= 0) {
          Button($r('app.string.desktop_trace_range_clear'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTraceClearRange').height(30).fontSize(Fs.CAPTION)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .backgroundColor($r('app.color.workspace_selection'))
            .onClick((): void => { this.clearRange(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
        }
      }.height(34)
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).align(Alignment.Start)
    .fadingEdge(true)
      .constraintSize({ minWidth: 96 }).layoutWeight(1)
  }

  @Builder
  private EventRow(row: DesktopTraceRow, dimmed: boolean = false) {
    Column({ space: 3 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(13).height(13).supportSvg2(true)
            .rotate({ angle: -90 }).accessibilityLevel('no')
          Text(row.request === undefined ? this.label(row.kind) :
            $r('app.string.desktop_trace_request_number', row.request.number)).fontSize(Fs.CAPTION).fontColor(this.color(row))
          if (row.step > 0) {
            Text($r('app.string.desktop_trace_step', row.step)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary'))
          }
          Text(row.title || row.content).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).layoutWeight(1)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.stamp(row)).fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary'))
        }.width('100%').padding({ left: 7 + Math.min(row.depth, 8) * 11, right: 7 })
      }.key('desktopTraceRow-' + row.id).width('100%').height(33).padding(0).borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilitySelected(this.selected === row.id)
        .backgroundColor(this.selected === row.id || this.focused === row.id ?
          $r('app.color.workspace_selection') : Color.Transparent)
        .onClick((): void => { this.selected = row.id; }).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
    }.width('100%').opacity(dimmed ? 0.24 : 1)
      .border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })
  }

  build() {
    Column({ space: 4 }) {
      Row({ space: 6 }) {
        this.Toolbar()
        TextInput({ text: this.query, placeholder: $r('app.string.desktop_trace_search') })
          .key('desktopTraceSearch').height(30).fontSize(Fs.CAPTION).constraintSize({ minWidth: 100, maxWidth: 186 })
          .accessibilityText($r('app.string.desktop_trace_search'))
          .onChange((value: string): void => { this.query = value; this.applySearch(); })
      }.width('100%')
      this.Overview()
      if (this.hasEarlier) {
        Button($r('app.string.desktop_chat_earlier'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          .key('desktopTraceEarlier').height(30).fontSize(Fs.CAPTION).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick(this.onEarlier).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
      }
      if (this.rows.length === 0 && !this.loading) {
        Text($r('app.string.desktop_trace_empty')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_secondary')).padding(12)
      } else if (this.query && this.matchesView.length === 0) {
        Text($r('app.string.desktop_trace_no_matches')).fontSize(Fs.COMPACT)
          .fontColor($r('sys.color.font_secondary')).padding(12)
      }
      Flex({ direction: this.wide ? FlexDirection.Row : FlexDirection.Column }) {
        List({ scroller: this.scroller }) {
          LazyForEach(this.ledger, (item: TraceLabelRow): void => {
            ListItem() {
              if (item.event !== undefined) {
                this.EventRow(item.event, item.dimmed === true)
              } else {
                Button(item.turn > 0 ? $r('app.string.desktop_trace_turn', item.turn) :
                  $r('app.string.desktop_trace_between'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
                  .key('desktopTraceTurn-' + item.turn).height(34).width('100%').align(Alignment.Start)
                  .fontSize(Fs.COMPACT).fontWeight(FontWeight.Medium).accessibilitySelected(!this.closedTurns.has(item.turn))
                  .focusBox(desktopFocusBox()).focusOnTouch(false)
                  .onClick((): void => { this.toggleTurn(item.turn); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M)
              }
            }
          }, (item: TraceLabelRow): string => item.id)
        }.key('desktopTraceLedger').layoutWeight(1).scrollBar(BarState.Auto)
        .fadingEdge(true)
        if (this.selectedRow() !== undefined) {
          DesktopTrajectoryInspector({ host: this.host, row: this.selectedRow(), sessionId: this.sessionId,
            historyIncomplete: this.historyIncomplete,
            codeFamily: this.codeFamily, codeSize: this.codeSize, onClose: (): void => { this.selected = ''; },
            onRecord: (id: string): void => { this.openRelated(id); } })
            .width(this.wide ? 352 : '100%').height(this.wide ? '100%' : '52%')
        }
      }.width('100%').layoutWeight(1)
    }.key('desktopTrajectoryView').width('100%').padding({ left: 20, right: 20, top: 6, bottom: 8 }).layoutWeight(1)
      .onAreaChange((_previous: Area, next: Area): void => { this.wide = Number(next.width) >= 660; })
  }
}
