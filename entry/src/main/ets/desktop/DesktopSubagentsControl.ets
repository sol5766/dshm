import { accessibility } from '@kit.AccessibilityKit';
import { KeyCode } from '@kit.InputKit';
import { dialogMaterial } from 'platform';
import type { SessionListItem } from 'appstate';
import { getNumber, getRecord, getString } from 'connection';
import { DesktopHostActions } from './DesktopHostActions';
import { desktopSubagentCatalog, desktopSubagentRows, desktopSubagentTokenLabel } from './DesktopSubagents';
import type { DesktopSubagentEntry, DesktopSubagentRow } from './DesktopSubagents';
import { desktopTeamBoardVisible } from './DesktopTeam';
import type { DesktopTeam, DesktopTeamTask } from './DesktopTeam';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

const FOLD_LIMIT: number = 5;
const HOVER_DELAY_MS: number = 500;
// HoverCard `.surfaceTheme` 随主题（HoverCard.module.css:66-72 bg-layer-1 / label-primary/secondary/tertiary；
// R12 D12D-03）：图标/文字取 sys.color.font_*，popupColor 取 desktop_surface_layer1（亮 #FFFFFF / 暗 #232324）。
// 侧栏 AsideTip 是 tooltip：底 desktop_tooltip_fill（亮 #2C2C2E / 暗 #43454A），字 desktop_toast_label（#FFFFFF）。

export interface DesktopSubagentPanelCounts {
  completed: number;
  active: number;
  inactive: number;
  external: number;
}

export interface DesktopTeamPanelCounts {
  completed: number;
  active: number;
  pending: number;
}

export function desktopSubagentPanelCounts(entries: DesktopSubagentEntry[],
  summaries: SessionListItem[]): DesktopSubagentPanelCounts {
  const counts: DesktopSubagentPanelCounts = { completed: 0, active: 0, inactive: 0, external: 0 };
  for (const row of desktopSubagentRows(entries, summaries)) {
    if (row.status === 'running') { counts.active++; }
    else if (row.status === 'completed') { counts.completed++; }
    else if (row.status === 'external') { counts.external++; }
    else { counts.inactive++; }
  }
  return counts;
}

export function desktopTeamPanelCounts(team?: DesktopTeam): DesktopTeamPanelCounts {
  const counts: DesktopTeamPanelCounts = { completed: 0, active: 0, pending: 0 };
  if (team?.enabled !== true) { return counts; }
  for (const task of team.tasks) {
    if (task.status === 'completed') { counts.completed++; }
    else if (task.status === 'in_progress') { counts.active++; }
    else if (task.status === 'pending') { counts.pending++; }
  }
  return counts;
}

interface DesktopSubagentBranch {
  id: string;
  state: string;
  entries: DesktopSubagentEntry[];
  projection?: Object;
  error?: string;
}

interface DesktopSubagentTreeRow {
  row: DesktopSubagentRow;
  parents: DesktopSubagentEntry[];
  reserveDisclosure: boolean;
}

function subagentPanelDuration(row: DesktopSubagentRow, now: number, exact: boolean): ResourceStr {
  if (row.settledMs === undefined) { return ''; }
  const end = row.status === 'running' ? now : row.turnThrough;
  const active = row.turnSince === undefined || end === undefined ? 0 : Math.max(0, end - row.turnSince);
  const total = Math.floor(Math.max(0, row.settledMs + active) / 1000);
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  const hours = Math.floor(total / 3600) % 24;
  const days = Math.floor(total / 86400);
  if (days > 0 && exact) {
    return $r('app.string.desktop_subagent_panel_duration_exact_days',
      String(days), String(hours).padStart(2, '0'), minutes, seconds);
  }
  if (days >= 365) {
    const years = String(Math.floor(days / 365));
    const months = Math.floor((days % 365) / 30);
    return months === 0 ? $r('app.string.desktop_subagent_panel_duration_years', years) :
      $r('app.string.desktop_subagent_panel_duration_years_months', years, String(months));
  }
  if (days >= 30) {
    const months = String(Math.floor(days / 30));
    return days % 30 === 0 ? $r('app.string.desktop_subagent_panel_duration_months', months) :
      $r('app.string.desktop_subagent_panel_duration_months_days', months, String(days % 30));
  }
  if (days > 0) {
    return hours === 0 ? $r('app.string.desktop_subagent_panel_duration_days', String(days)) :
      $r('app.string.desktop_subagent_panel_duration_days_hours', String(days), String(hours));
  }
  if (hours > 0) { return $r('app.string.desktop_subagent_panel_duration_hours', String(hours), minutes, seconds); }
  if (total >= 60) { return $r('app.string.desktop_subagent_panel_duration_minutes', String(Math.floor(total / 60)), seconds); }
  return $r('app.string.desktop_subagent_panel_duration_seconds', String(total));
}

@Component
struct DesktopSessionPanelListFold {
  @Prop rowKey: string = '';
  @Prop label: ResourceStr = '';
  @Prop accessibleLabel: Resource = $r('app.string.desktop_subagent_panel_title');
  @Prop unfolded: boolean = false;
  onToggle: () => void = (): void => {};

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        Row() {
          Image(this.unfolded ? $r('app.media.dsh_queue_chevron_up_outline') :
            $r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.width(16)
        Text(this.label).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        Blank().layoutWeight(1)
      }.width('100%')
    }.key(this.rowKey).height(28).width('100%').borderRadius(Radius.S).padding({ left: 6, right: 6 })
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(this.accessibleLabel).accessibilitySelected(this.unfolded).onClick(this.onToggle).hoverEffect(HoverEffect.Auto).fontSize(Fs.COMPACT)
  }
}

@Component
export struct DesktopSubagentsControl {
  host?: DesktopHostActions;
  @Prop @Watch('ownerChanged') sessionId: string = '';
  @Prop @Watch('syncMetricClock') entries: DesktopSubagentEntry[] = [];
  @Prop @Watch('syncMetricClock') summaries: SessionListItem[] = [];
  @Prop @Watch('panelChanged') panelVisible: boolean = false;
  onOpen: (item: DesktopSubagentEntry, parents: DesktopSubagentEntry[]) => void = (): void => {};
  onOpenAside: (item: DesktopSubagentEntry, parents: DesktopSubagentEntry[]) => void = (): void => {};
  @State private clockMs: number = 0;
  @State private unfolded: boolean = false;
  @State private expanded: string[] = [];
  @State @Watch('onBranchesChanged') private branches: DesktopSubagentBranch[] = [];
  private announcedBranchError: string = '';
  private clockTimer: number = -1;
  private mounted: boolean = false;
  private generation: number = 0;
  private readonly folds: Map<string, boolean> = new Map();
  private readonly branchLoads: Map<string, Promise<void>> = new Map();

  aboutToAppear(): void {
    this.mounted = true;
    this.ownerChanged();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.generation++;
    this.branchLoads.clear();
    this.stopMetricClock();
  }

  private stopMetricClock(): void {
    clearInterval(this.clockTimer);
    this.clockTimer = -1;
  }

  private syncMetricClock(): void {
    if (!this.mounted || !this.panelVisible ||
      !this.visibleRows().some((node: DesktopSubagentTreeRow): boolean => node.row.status === 'running')) {
      this.stopMetricClock();
      return;
    }
    if (this.clockTimer < 0) {
      this.clockMs = Date.now();
      this.clockTimer = setInterval((): void => { this.clockMs = Date.now(); }, 1000);
    }
  }

  private ownerChanged(): void {
    this.generation++;
    this.expanded = [];
    this.branchLoads.clear();
    this.branches = [];
    this.unfolded = this.folds.get(this.sessionId) === true;
    this.stopMetricClock();
    this.syncMetricClock();
  }

  private panelChanged(): void {
    if (!this.panelVisible) { this.expanded = []; }
    this.syncMetricClock();
    if (this.panelVisible) { this.onBranchesChanged(); }
  }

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

  /** 分支加载失败的动态错误只在可见时单次播报（R13 a11y #10）。 */
  private onBranchesChanged(): void {
    if (!this.panelVisible) { return; }
    for (const branch of this.branches) {
      if (branch.state !== 'error') { continue; }
      const message: ResourceStr = branch.error ? branch.error : $r('app.string.desktop_subagent_panel_load_error');
      const key = branch.id + ':' + (branch.error ?? '');
      if (key === this.announcedBranchError) { return; }
      this.announcedBranchError = key;
      this.announce(message);
      return;
    }
    this.announcedBranchError = '';
  }

  private branch(id: string): DesktopSubagentBranch | undefined {
    return this.branches.find((branch: DesktopSubagentBranch): boolean => branch.id === id);
  }

  private listedProjection(id: string): Object | undefined {
    const item = this.summaries.find((row: SessionListItem): boolean => row.id === id);
    return getRecord(item?.raw, 'projections');
  }

  private loadedProjections(): Map<string, Object> {
    const projections = new Map<string, Object>();
    for (const branch of this.branches) {
      if (branch.projection !== undefined) { projections.set(branch.id, branch.projection); }
    }
    return projections;
  }

  private children(id: string): DesktopSubagentEntry[] {
    const loaded = this.branch(id);
    const listed = this.listedProjection(id);
    const fromList = desktopSubagentCatalog(id, getRecord(listed, 'values'));
    if (fromList !== undefined && (loaded === undefined ||
      (getNumber(listed, 'asOfSeq') ?? -1) > (getNumber(loaded.projection, 'asOfSeq') ?? -1))) {
      return fromList;
    }
    return loaded?.entries ?? fromList ?? [];
  }

  private canExpand(row: DesktopSubagentRow): boolean {
    if (row.status === 'external' || row.entry.id === this.sessionId) { return false; }
    const summary = this.summaries.find((item: SessionListItem): boolean => item.id === row.entry.id);
    return getString(summary?.raw, 'formatStatus') !== 'migration-required' && this.children(row.entry.id).length > 0;
  }

  private rootRows(projections: Map<string, Object> = this.loadedProjections()): DesktopSubagentRow[] {
    return desktopSubagentRows(this.entries.filter((entry: DesktopSubagentEntry): boolean => entry.parentId === this.sessionId),
      this.summaries, projections);
  }

  private expandRows(rows: DesktopSubagentRow[], parents: DesktopSubagentEntry[], out: DesktopSubagentTreeRow[],
    projections: Map<string, Object>): void {
    const reserveDisclosure = rows.some((row: DesktopSubagentRow): boolean => this.canExpand(row));
    for (const row of rows) {
      const id = row.entry.id;
      if (id === this.sessionId || parents.some((entry: DesktopSubagentEntry): boolean => entry.id === id)) { continue; }
      out.push({ row: row, parents: parents, reserveDisclosure: reserveDisclosure });
      if (this.expanded.includes(id) && this.canExpand(row)) {
        this.expandRows(desktopSubagentRows(this.children(id), this.summaries, projections), parents.concat([row.entry]),
          out, projections);
      }
    }
  }

  private visibleRows(): DesktopSubagentTreeRow[] {
    const projections = this.loadedProjections();
    const rows = this.rootRows(projections);
    const result: DesktopSubagentTreeRow[] = [];
    this.expandRows(rows.length > FOLD_LIMIT + 1 && !this.unfolded ? rows.slice(0, FOLD_LIMIT) : rows, [], result, projections);
    return result;
  }

  private setBranch(branch: DesktopSubagentBranch): void {
    this.branches = this.branches.filter((old: DesktopSubagentBranch): boolean => old.id !== branch.id).concat([branch]);
    this.syncMetricClock();
  }

  private loadBranch(id: string): Promise<void> {
    const host = this.host;
    if (!this.mounted || !this.panelVisible || host === undefined || !id || id === this.sessionId) { return Promise.resolve(); }
    const pending = this.branchLoads.get(id);
    if (pending !== undefined) { return pending; }
    const read = this.readBranch(host, id, this.generation);
    this.branchLoads.set(id, read);
    return read;
  }

  private async readBranch(host: DesktopHostActions, id: string, generation: number): Promise<void> {
    const previous = this.branch(id);
    const entries = this.children(id);
    this.setBranch({ id: id, state: 'loading', entries: entries, projection: previous?.projection });
    const result = await host.call('session/projections', { 'sessionId': id }).catch((): undefined => undefined);
    if (!this.mounted || generation !== this.generation) { return; }
    this.branchLoads.delete(id);
    if (host !== this.host) { return; }
    const projection = result?.ok === true ? result.value : undefined;
    const rows = desktopSubagentCatalog(id, getRecord(projection, 'values'));
    this.setBranch({ id: id, state: projection !== undefined ? 'ready' : 'error',
      entries: rows ?? entries, projection: projection ?? previous?.projection, error: result?.error?.message });
  }

  private owns(node: DesktopSubagentTreeRow): boolean {
    return this.panelVisible && (node.parents[0]?.parentId ?? node.row.entry.parentId) === this.sessionId;
  }

  private toggleBranch(node: DesktopSubagentTreeRow): void {
    if (!this.owns(node) || !this.canExpand(node.row)) { return; }
    const id = node.row.entry.id;
    if (this.expanded.includes(id)) {
      this.expanded = this.expanded.filter((value: string): boolean => value !== id);
    } else {
      this.expanded = this.expanded.concat([id]);
      if (this.branch(id)?.state !== 'ready') { this.loadBranch(id); }
    }
    this.syncMetricClock();
  }

  private open(node: DesktopSubagentTreeRow, aside: boolean): void {
    if (!this.owns(node) || node.row.status === 'external') { return; }
    if (aside) { this.onOpenAside(node.row.entry, node.parents); }
    else { this.onOpen(node.row.entry, node.parents); }
  }

  private foldLabel(): Resource {
    return this.unfolded ? $r('app.string.desktop_subagent_panel_less') :
      $r('app.string.desktop_subagent_panel_more', String(this.rootRows().length - FOLD_LIMIT));
  }

  private foldName(): Resource {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    const copy = this.foldLabel();
    const label = (this.unfolded ? resources?.getStringSync(copy.id) :
      resources?.getStringSync(copy.id, String(this.rootRows().length - FOLD_LIMIT))) ?? '';
    return $r('app.string.desktop_subagent_panel_fold_name', label);
  }

  @Builder
  private BranchNotice(node: DesktopSubagentTreeRow, id: string) {
    if (this.expanded.includes(id) && this.branch(id)?.state === 'loading' && this.children(id).length === 0) {
      Text($r('app.string.desktop_subagent_panel_loading')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        .padding({ left: 6, right: 6, top: 4, bottom: 4 })
    } else if (this.branch(id)?.state === 'error') {
      // SubagentCatalog.module.css:375-394：`.error` 取 state-error-primary，`.refresh{color:inherit}` 同色。
      Row({ space: 8 }) {
        Text(this.branch(id)?.error || $r('app.string.desktop_subagent_panel_load_error')).layoutWeight(1).fontSize(Fs.CAPTION)
          .fontColor($r('app.color.desktop_state_error_primary'))
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            Image($r('app.media.dsh_browser_refresh_outline')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_state_error_primary'))
              .draggable(false).accessibilityLevel('no')
            Text($r('app.string.desktop_subagent_panel_retry')).fontSize(Fs.CAPTION)
              .fontColor($r('app.color.desktop_state_error_primary'))
          }
        }.key('desktopSubagentRetry-' + id).height(24).padding({ left: 4, right: 4 }).borderRadius(DESKTOP_RADIUS_XS)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { if (this.owns(node)) { this.loadBranch(id); } }).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ left: 6, right: 6, top: 4, bottom: 4 })
    }
  }

  @Builder
  private TreeRow(node: DesktopSubagentTreeRow) {
    Column() {
      DesktopPanelSubagentRow({ row: node.row, nowMs: this.clockMs, canExpandBranch: this.canExpand(node.row),
        branchExpanded: this.expanded.includes(node.row.entry.id), reserveDisclosure: node.reserveDisclosure,
        onExpand: (): void => { this.toggleBranch(node); }, onOpen: (): void => { this.open(node, false); },
        onAside: (): void => { this.open(node, true); } })
      this.BranchNotice(node, node.row.entry.id)
    }.width('100%').padding({ left: Math.min(8, node.parents.length) * 10 })
  }

  build() {
    if (this.panelVisible && this.rootRows().length > 0) {
      Column() {
        ForEach(this.visibleRows(), (node: DesktopSubagentTreeRow): void => { this.TreeRow(node); },
          (node: DesktopSubagentTreeRow): string =>
    node.row.entry.id + ':' + node.parents.length + ':' + node.reserveDisclosure)
        if (this.rootRows().length > FOLD_LIMIT + 1) {
          DesktopSessionPanelListFold({ rowKey: 'desktopSubagentFold', label: this.foldLabel(), accessibleLabel: this.foldName(),
            unfolded: this.unfolded, onToggle: (): void => {
              this.unfolded = !this.unfolded;
              if (this.sessionId) { this.folds.set(this.sessionId, this.unfolded); }
              this.syncMetricClock();
            } })
        }
      }.key('desktopSubagentsSection').width('100%').alignItems(HorizontalAlign.Start)
    }
  }
}

@Component
struct DesktopPanelSubagentRow {
  @Prop row: DesktopSubagentRow;
  @Prop nowMs: number = 0;
  @Prop canExpandBranch: boolean = false;
  @Prop branchExpanded: boolean = false;
  @Prop reserveDisclosure: boolean = false;
  onOpen: () => void = (): void => {};
  onExpand: () => void = (): void => {};
  onAside: () => void = (): void => {};
  @State private showDetails: boolean = false;
  @State private showAsideTip: boolean = false;
  private hovering: boolean = false;
  private asideHovering: boolean = false;
  private hoverTimer: number = -1;

  aboutToDisappear(): void { clearTimeout(this.hoverTimer); }

  private resolve(label: ResourceStr): string {
    return typeof label === 'string' ? label :
      this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
  }

  private entryName(): string {
    return (this.row.entry.mode === 'continuable' || this.row.entry.mode === 'external') ?
      this.row.entry.name || this.row.entry.id : this.row.entry.id;
  }

  private modeLabel(): Resource {
    const mode = this.row.entry.mode;
    if (mode === 'external') { return $r('app.string.desktop_subagent_panel_mode_external'); }
    if (mode === 'continuable') { return $r('app.string.desktop_subagent_panel_mode_continuable'); }
    if (mode === 'one-shot') { return $r('app.string.desktop_subagent_panel_mode_one_shot'); }
    return $r('app.string.desktop_subagent_panel_mode_unknown');
  }

  private activity(): string {
    const mode = this.resolve(this.modeLabel());
    if (this.row.status === 'external') { return mode; }
    const label = this.row.status === 'running' ? $r('app.string.desktop_subagent_panel_activity_running') :
      this.row.status === 'completed' ? $r('app.string.desktop_subagent_panel_activity_completed') :
      $r('app.string.desktop_subagent_panel_activity_inactive');
    return this.resolve(label) + ' · ' + mode;
  }

  private namedOwner(): string { return this.row.title === this.entryName() ? '' : this.entryName(); }

  private accessibleRow(): string {
    return [this.row.title, this.namedOwner(), this.activity(), desktopSubagentTokenLabel(this.row.tokens),
      this.resolve(subagentPanelDuration(this.row, this.nowMs, true))]
      .filter((item: string): boolean => item.length > 0).join(' ');
  }

  private dot(): ResourceColor {
    return this.row.status === 'running' ? $r('sys.color.font_tertiary') :
      this.row.status === 'completed' ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary');
  }

  private updateHover(): void {
    clearTimeout(this.hoverTimer);
    this.showAsideTip = false;
    this.showDetails = false;
    if (this.hovering || this.asideHovering) {
      this.hoverTimer = setTimeout((): void => {
        this.showAsideTip = this.asideHovering;
        this.showDetails = !this.asideHovering && this.hovering;
      }, HOVER_DELAY_MS);
    }
  }

  private onBranchKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || !this.canExpandBranch) { return false; }
    const expand = event.keyCode === KeyCode.KEYCODE_DPAD_RIGHT && !this.branchExpanded;
    const collapse = event.keyCode === KeyCode.KEYCODE_DPAD_LEFT && this.branchExpanded;
    if (!expand && !collapse) { return false; }
    event.stopPropagation();
    this.onExpand();
    return true;
  }

  @Builder
  private Details() {
    Column({ space: 8 }) {
      Text(this.row.title).fontSize(Fs.SECONDARY).lineHeight(20).fontColor($r('sys.color.font_primary'))
      if (this.namedOwner()) {
        Text($r('app.string.desktop_subagent_panel_owner', this.namedOwner())).fontSize(Fs.CAPTION).lineHeight(16)
          .fontColor($r('sys.color.font_secondary')).maxLines(6)
      }
      Row({ space: 8 }) {
        Circle().width(7).height(7).fill(this.dot()).accessibilityLevel('no')
        Text(this.activity()).fontSize(Fs.CAPTION).lineHeight(20).fontColor($r('sys.color.font_tertiary'))
      }
      if (this.row.tokens !== undefined || this.row.settledMs !== undefined) {
        Row({ space: 12 }) {
          if (this.row.tokens !== undefined) {
            Text(desktopSubagentTokenLabel(this.row.tokens)).fontSize(Fs.CAPTION).lineHeight(20)
              .fontColor($r('sys.color.font_tertiary'))
          }
          if (this.row.settledMs !== undefined) {
            Row({ space: 4 }) {
              Image($r('app.media.dsh_trace_duration_outline')).width(14).height(14).supportSvg2(true)
                .colorFilter($r('sys.color.font_tertiary')).draggable(false).accessibilityLevel('no')
              Text(subagentPanelDuration(this.row, this.nowMs, true)).fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
            }
          }
        }
      }
    }.padding(10).constraintSize({ maxWidth: 260 }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private AsideTip() {
    Text($r('app.string.desktop_subagent_panel_open_sidebar')).fontSize(Fs.CAPTION)
      .fontColor($r('app.color.desktop_toast_label')).padding(6)
  }

  @Builder
  private Identity() {
    Row({ space: 8 }) {
      Row() { Circle().width(7).height(7).fill(this.dot()).accessibilityLevel('no') }
        .width(16).height(20).justifyContent(FlexAlign.Center)
      Text(this.row.title).fontSize(Fs.COMPACT).lineHeight(20).layoutWeight(1).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_primary'))
      if (this.row.settledMs !== undefined) {
        Text(subagentPanelDuration(this.row, this.nowMs, false)).fontSize(Fs.CAPTION)
          .lineHeight(20).fontColor($r('sys.color.font_tertiary'))
      }
    }.width('100%')
  }

  build() {
    Row({ space: 8 }) {
      if (this.canExpandBranch) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
            .rotate({ angle: this.branchExpanded ? 90 : 0 }).draggable(false).accessibilityLevel('no')
        }.key('desktopSubagentExpand-' + this.row.entry.id).width(16).height(20).padding(0).borderRadius(DESKTOP_RADIUS_XS)
          .focusable(false).accessibilitySelected(this.branchExpanded)
          .accessibilityText(this.branchExpanded ? $r('app.string.desktop_subagent_panel_collapse', this.row.title) :
            $r('app.string.desktop_subagent_panel_expand', this.row.title)).onClick(this.onExpand).hoverEffect(HoverEffect.Auto)
      } else if (this.reserveDisclosure) { Blank().width(16) }
      if (this.row.status === 'external') {
        Row() { this.Identity() }.key('desktopSubagentOpen-' + this.row.entry.id).layoutWeight(1).height(28)
          .accessibilityGroup(true).accessibilityDescription(this.accessibleRow())
        Blank().width(16)
      } else {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Identity()
        }.key('desktopSubagentOpen-' + this.row.entry.id).layoutWeight(1).height(28).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText(this.accessibleRow()).onClick(this.onOpen)
          .onKeyPreIme((event: KeyEvent): boolean => this.onBranchKey(event)).hoverEffect(HoverEffect.Auto)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }.key('desktopSubagentAside-' + this.row.entry.id).width(16).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_subagent_panel_open_sidebar_aria', this.row.title)).onClick(this.onAside)
          .onHover((value: boolean): void => { this.asideHovering = value; this.updateHover(); })
          .bindPopup(this.showAsideTip, { builder: this.AsideTip(), placement: Placement.BottomRight, targetSpace: 4,
            popupColor: $r('app.color.desktop_tooltip_fill'), enableArrow: false, focusable: false, mask: false, autoCancel: false,
            systemMaterial: dialogMaterial() }).hoverEffect(HoverEffect.Auto)
      }
    }.width('100%').height(28).padding({ left: 6, right: 6 }).borderRadius(Radius.S)
      .onHover((value: boolean): void => { this.hovering = value; this.updateHover(); })
      .bindPopup(this.showDetails, { builder: this.Details(), placement: Placement.Left, targetSpace: 8,
        popupColor: $r('app.color.desktop_surface_layer1'), enableArrow: false, focusable: false, mask: false, autoCancel: false,
        systemMaterial: dialogMaterial() }).hoverEffect(HoverEffect.None)
  }
}

@Component
export struct DesktopSharedTasksSection {
  @Prop @Watch('ownerChanged') sessionId: string = '';
  @Prop team?: DesktopTeam = undefined;
  @Prop @Watch('panelChanged') panelVisible: boolean = false;
  @State private unfolded: boolean = false;
  @State private expandedTask: string = '';
  private readonly folds: Map<string, boolean> = new Map();

  aboutToAppear(): void { this.ownerChanged(); }

  private ownerChanged(): void {
    this.unfolded = this.folds.get(this.sessionId) === true;
    this.expandedTask = '';
  }

  private panelChanged(): void { if (!this.panelVisible) { this.expandedTask = ''; } }

  private tasks(): DesktopTeamTask[] { return this.team?.enabled === true ? this.team.tasks : []; }

  private foldLabel(): Resource {
    return this.unfolded ? $r('app.string.desktop_team_panel_less') :
      $r('app.string.desktop_team_panel_more', String(this.tasks().length - FOLD_LIMIT));
  }

  private foldName(): Resource {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    const copy = this.foldLabel();
    const label = (this.unfolded ? resources?.getStringSync(copy.id) :
      resources?.getStringSync(copy.id, String(this.tasks().length - FOLD_LIMIT))) ?? '';
    return $r('app.string.desktop_team_panel_fold_name', label);
  }

  private toggleTask(id: string): void {
    if (this.panelVisible && this.tasks().some((task: DesktopTeamTask): boolean => task.id === id)) {
      this.expandedTask = this.expandedTask === id ? '' : id;
    }
  }

  build() {
    if (this.panelVisible && desktopTeamBoardVisible(this.team)) {
      Column() {
        // TeamBoard.tsx:58-66 把失败存成 status='attention' 活动项：ActivityStatusIcon.module.css:7-9
        // 取 state-warn-primary（系统 warning），ActivitySection.module.css:28 行文本为 label-primary。
        if (this.team?.failure) {
          Row({ space: 8 }) {
            Circle().width(7).height(7).fill($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')
            Text($r('app.string.desktop_team_panel_failure', this.team?.failure ?? ''))
              .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_primary')).layoutWeight(1)
          }.key('desktopTeamFailure').width('100%').padding({ left: 6, right: 6, top: 5, bottom: 5 })
        }
        ForEach(this.tasks().length > FOLD_LIMIT + 1 && !this.unfolded ?
          this.tasks().slice(0, FOLD_LIMIT) : this.tasks(), (task: DesktopTeamTask): void => {
          DesktopPanelTeamTaskRow({ task: task, expanded: this.expandedTask === task.id,
            onToggle: (): void => { this.toggleTask(task.id); } })
        }, (task: DesktopTeamTask): string => this.sessionId + ':' + JSON.stringify(task))
        if (this.tasks().length > FOLD_LIMIT + 1) {
          DesktopSessionPanelListFold({ rowKey: 'desktopTeamFold', label: this.foldLabel(), accessibleLabel: this.foldName(),
            unfolded: this.unfolded, onToggle: (): void => {
              this.unfolded = !this.unfolded;
              if (this.sessionId) { this.folds.set(this.sessionId, this.unfolded); }
            } })
        }
      }.key('desktopSharedTasksSection').width('100%').alignItems(HorizontalAlign.Start)
    }
  }
}

@Component
struct DesktopPanelTeamTaskRow {
  @Prop task: DesktopTeamTask;
  @Prop @Watch('expansionChanged') expanded: boolean = false;
  onToggle: () => void = (): void => {};
  @State private showDetails: boolean = false;
  private hoverTimer: number = -1;

  aboutToDisappear(): void { clearTimeout(this.hoverTimer); }

  private expansionChanged(): void { this.hover(false); }

  private hover(value: boolean): void {
    clearTimeout(this.hoverTimer);
    this.showDetails = false;
    if (value && !this.expanded) { this.hoverTimer = setTimeout((): void => { this.showDetails = true; }, HOVER_DELAY_MS); }
  }

  private ownerName(): string {
    return this.task.owner || this.getUIContext().getHostContext()?.resourceManager
      .getStringSync($r('app.string.desktop_team_panel_unowned').id) || '';
  }

  private status(): Resource {
    if (this.task.blocked) { return $r('app.string.desktop_team_panel_blocked'); }
    if (this.task.status === 'in_progress') { return $r('app.string.desktop_team_panel_status_active'); }
    if (this.task.status === 'completed') { return $r('app.string.desktop_team_panel_status_completed'); }
    return $r('app.string.desktop_team_panel_status_pending');
  }

  private dot(): ResourceColor {
    if (this.task.blocked) { return $r('app.color.desktop_state_warn_primary'); }
    if (this.task.status === 'in_progress') { return $r('sys.color.font_tertiary'); }
    if (this.task.status === 'completed') { return $r('sys.color.font_primary'); }
    return $r('sys.color.font_tertiary');
  }

  @Builder
  private Details() {
    Column({ space: 8 }) {
      Text(this.task.subject).fontSize(Fs.SECONDARY).lineHeight(20).fontColor($r('sys.color.font_primary'))
      Text($r('app.string.desktop_team_panel_hover_owner', this.ownerName())).fontSize(Fs.CAPTION).lineHeight(16)
        .fontColor($r('sys.color.font_secondary')).maxLines(6)
      if (this.task.description) {
        Text(this.task.description).fontSize(Fs.CAPTION).lineHeight(16).fontColor($r('sys.color.font_secondary'))
          .maxLines(6).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      Row({ space: 8 }) {
        Circle().width(7).height(7).fill(this.dot()).accessibilityLevel('no')
        Text(this.status()).fontSize(Fs.CAPTION).lineHeight(20).fontColor($r('sys.color.font_tertiary'))
      }
    }.padding(10).constraintSize({ maxWidth: 260 }).alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 8 }) {
          Row() { Circle().width(7).height(7).fill(this.dot()).accessibilityLevel('no') }
            .width(16).height(20).justifyContent(FlexAlign.Center)
          if (this.expanded) {
            Text(this.task.subject).fontSize(Fs.COMPACT).lineHeight(20).layoutWeight(1)
              .fontColor($r('sys.color.font_primary'))
          } else {
            Text(this.task.subject).fontSize(Fs.COMPACT).lineHeight(20).layoutWeight(1).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_primary'))
          }
          Row() {
            Image(this.expanded ? $r('app.media.dsh_queue_chevron_up_outline') :
              $r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
              .draggable(false).accessibilityLevel('no')
          }.width(16).height(20).justifyContent(FlexAlign.Center)
        }.width('100%').alignItems(this.expanded ? VerticalAlign.Top : VerticalAlign.Center)
      }.key('desktopTeamTask-' + this.task.id).width('100%').constraintSize({ minHeight: 28 })
        .padding({ left: 6, right: 6, top: 4, bottom: 4 }).borderRadius(Radius.S)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.task.subject).accessibilityDescription(this.status()).accessibilitySelected(this.expanded)
        .onClick(this.onToggle).onHover((value: boolean): void => { this.hover(value); })
        .bindPopup(this.showDetails, { builder: this.Details(), placement: Placement.Left, targetSpace: 8,
          popupColor: $r('app.color.desktop_surface_layer1'), enableArrow: false, focusable: false, mask: false, autoCancel: false,
          systemMaterial: dialogMaterial() }).hoverEffect(HoverEffect.None)
      if (this.expanded) {
        Column({ space: 6 }) {
          if (this.task.description) {
            Text(this.task.description).fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_secondary')).width('100%')
          }
          Text($r('app.string.desktop_team_panel_hover_owner', this.ownerName())).key('desktopTeamTaskOwner-' + this.task.id)
            .fontSize(Fs.CAPTION).lineHeight(18).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor($r('sys.color.font_secondary')).width('100%')
        }.key('desktopTeamTaskDetail-' + this.task.id).width('100%').alignItems(HorizontalAlign.Start)
          .padding({ left: 30, right: 6, bottom: 8 })
      }
    }.width('100%')
  }
}
