import { accessibility } from '@kit.AccessibilityKit';
import type { SessionListItem } from 'appstate';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopArchiveFilter } from './DesktopSessionArchive';
import { DesktopSidebarPending } from './DesktopSidebarStatus';
import type { DesktopUnreadSession } from './DesktopSessionReading';
import type { DesktopWorkspaceGroup } from './DesktopSessionOrder';
import {
  DESKTOP_WORKSPACE_SEARCH_LIMIT, DesktopWorkspaceSearchIndex, DesktopWorkspaceSearchRequest,
  desktopWorkspaceSearchMarker, desktopWorkspaceSearchQuery
} from './DesktopWorkspaceSearchModel';
import type { DesktopWorkspaceSearchMarker, DesktopWorkspaceSearchPage, DesktopWorkspaceSearchRow } from './DesktopWorkspaceSearchModel';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';

@Component
struct DesktopWorkspaceSearchResult {
  @Prop row: DesktopWorkspaceSearchRow = {
    id: '', title: '', workspace: '', snippet: '', archived: false, running: false
  };
  @Prop selected: boolean = false;
  @Prop mayRestore: boolean = false;
  @Prop restoreEnabled: boolean = true;
  @Prop pendingKind: DesktopSidebarPending | undefined = undefined;
  @Prop runningChildren: number = 0;
  @Prop unread: DesktopUnreadSession | undefined = undefined;
  onOpen: (id: string) => void = (_id: string): void => {};
  onRestore: (id: string) => void = (_id: string): void => {};

  private marker(): DesktopWorkspaceSearchMarker {
    return desktopWorkspaceSearchMarker(this.row.archived, this.pendingKind !== undefined, this.row.running,
      this.runningChildren, this.unread?.failed);
  }

  private pendingLabel(): Resource | undefined {
    switch (this.pendingKind) {
      case DesktopSidebarPending.APPROVAL: return $r('app.string.desktop_workspace_search_waiting_approval');
      case DesktopSidebarPending.QUESTION: return $r('app.string.desktop_workspace_search_waiting_answer');
      case DesktopSidebarPending.PLAN_REVIEW: return $r('app.string.desktop_workspace_search_waiting_plan');
      default: return undefined;
    }
  }

  private stateDescription(): string {
    const manager = this.getUIContext().getHostContext()?.resourceManager;
    if (manager === undefined) { return ''; }
    if (this.row.archived) { return manager.getStringSync($r('app.string.desktop_workspace_search_archived_hint').id); }
    const labels: string[] = [];
    const pending = this.pendingLabel();
    if (pending !== undefined) { labels.push(manager.getStringSync(pending.id)); }
    else if (this.row.running) { labels.push(manager.getStringSync($r('app.string.desktop_sidebar_session_running').id)); }
    if (this.runningChildren > 0) {
      labels.push(manager.getStringSync(this.runningChildren === 1 ?
        $r('app.string.desktop_workspace_search_one_child').id :
        $r('app.string.desktop_sidebar_children_running').id, this.runningChildren));
    }
    if (this.unread !== undefined) {
      labels.push(manager.getStringSync(this.unread.failed ? $r('app.string.desktop_sidebar_session_failed').id :
        $r('app.string.desktop_sidebar_session_unread').id));
    }
    return labels.join(' · ');
  }

  private markerColor(): Resource {
    if (this.marker() === 'pending') { return $r('app.color.desktop_state_warn_primary'); }
    if (this.marker() === 'failed') { return $r('app.color.desktop_state_error_primary'); }
    return $r('sys.color.font_tertiary');
  }

  build() {
    Row({ space: 2 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Column({ space: 2 }) {
          Row({ space: 6 }) {
            Row() {
              if (this.marker() === 'running') {
                LoadingProgress().width(11).height(11).color($r('sys.color.font_tertiary'))
                  .key('desktopWorkspaceSearchState-running-' + this.row.id).accessibilityLevel('no')
              } else if (this.marker()) {
                Circle().width(7).height(7).fill(this.markerColor())
                  .key('desktopWorkspaceSearchState-' + this.marker() + '-' + this.row.id).accessibilityLevel('no')
              }
            }.width(16).height(18).justifyContent(FlexAlign.Center)
            Text(this.row.title || $r('app.string.desktop_experiment_unnamed'))
              .fontSize(Fs.SECONDARY)
              .fontColor(this.row.archived ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
          }.width('100%')
          Row({ space: 6 }) {
            Text(this.row.workspace || $r('app.string.desktop_workspace_search_ungrouped'))
              .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
              .constraintSize({ maxWidth: this.row.snippet ? '40%' : '100%' })
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            if (this.row.snippet) {
              Text(this.row.snippet).key('desktopWorkspaceSearchSnippet-' + this.row.id)
                .fontSize(Fs.CAPTION)
                .fontColor(this.row.archived ? $r('sys.color.font_tertiary') : $r('sys.color.font_secondary'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
            }
          }.width('100%').padding({ left: 22 })
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
      .key('desktopWorkspaceSearchResult-' + this.row.id)
      // 结果行：Rows.module.css:32-48（min-h48、radius-lg=16、padding 4 calc(12-3)=9）。
      .layoutWeight(1).height(48).padding({ left: 9, right: 4 }).borderRadius(Radius.L)
      .backgroundColor(this.selected ? $r('app.color.workspace_selection') : Color.Transparent)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilitySelected(this.selected).accessibilityDescription(this.stateDescription())
      .onClick((): void => { this.onOpen(this.row.id); }).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
      if (this.row.archived && this.mayRestore) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_unarchive_outline')).width(14).height(14).supportSvg2(true)
            .draggable(false).accessibilityLevel('no')
        }
        .key('desktopWorkspaceSearchRestore-' + this.row.id)
        // 取消归档靶：Rows.module.css:438-448（24×24、r-xs=4、icon14）。
        .width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS)
        .focusOnTouch(false).enabled(this.restoreEnabled).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_workspace_search_restore'))
        .onClick((): void => { this.onRestore(this.row.id); }).hoverEffect(HoverEffect.Auto)
      }
    }.width('100%').alignItems(VerticalAlign.Top)
  }
}

/** Replaces the sidebar tree only while a nonblank search is active. */
@Component
export struct DesktopWorkspaceSearchResults {
  host?: DesktopHostActions;
  @Prop @Watch('queryChanged') query: string = '';
  @Prop @Watch('metadataChanged') sessions: SessionListItem[] = [];
  @Prop @Watch('metadataChanged') groups: DesktopWorkspaceGroup[] = [];
  @Prop @Watch('metadataChanged') archivedIds: string[] = [];
  @Prop @Watch('metadataChanged') archiveFilter: DesktopArchiveFilter = DesktopArchiveFilter.HIDE;
  @Prop selectedId: string = '';
  @Prop restoreEnabled: boolean = true;
  @Prop restoreAllowedIds: string[] = [];
  @Prop pendingStates: Map<string, DesktopSidebarPending> = new Map<string, DesktopSidebarPending>();
  @Prop runningChildren: Map<string, number> = new Map<string, number>();
  @Prop unreadStates: Map<string, DesktopUnreadSession> = new Map<string, DesktopUnreadSession>();
  onOpen: (id: string) => void = (_id: string): void => {};
  onRestore: (id: string) => void = (_id: string): void => {};

  @State private matches: DesktopWorkspaceSearchRow[] = [];
  @State private pending: boolean = false;
  @State private failed: boolean = false;
  @State private hasMore: boolean = false;
  private index?: DesktopWorkspaceSearchIndex;
  private remotePage?: DesktopWorkspaceSearchPage;
  private readonly request = new DesktopWorkspaceSearchRequest();
  private currentQuery: string = '';
  private metadataTimer: number = -1;
  private active: boolean = false;
  private announcedState: string = '';

  aboutToAppear(): void {
    this.active = true;
    this.prepareIndex();
    this.queryChanged();
  }

  aboutToDisappear(): void {
    this.active = false;
    this.request.cancel();
    clearTimeout(this.metadataTimer);
    this.metadataTimer = -1;
    this.currentQuery = '';
    this.announcedState = '';
  }

  private prepareIndex(): void {
    this.index = new DesktopWorkspaceSearchIndex(this.sessions, this.groups, this.archivedIds, this.archiveFilter);
  }

  private metadataChanged(): void {
    if (!this.active) { return; }
    // Archive, groups, and session summaries arrive in the same sidebar update.
    // Rebuild once after all of its props have landed.
    this.index = undefined;
    if (this.metadataTimer >= 0) { return; }
    this.metadataTimer = setTimeout((): void => {
      this.metadataTimer = -1;
      if (this.active && this.index === undefined) { this.refreshResults(); }
    }, 0);
  }

  private refreshResults(): void {
    if (this.index === undefined) { this.prepareIndex(); }
    const result = this.index?.results(this.currentQuery, this.remotePage);
    this.matches = result?.items ?? [];
    this.hasMore = result?.hasMore ?? false;
    this.syncAnnouncement();
  }

  /**
   * WorkspaceBrowser.tsx:886-919：结果树 / 等待 status / 无匹配 / 截断提示。
   * 等待与空态/上限用不打断播报（status），搜索失败立即播报（alert）；同状态不重播，换查询或清空复位。
   */
  private syncAnnouncement(): void {
    let key = '';
    let message: ResourceStr = '';
    let urgent = false;
    if (this.active && this.currentQuery.length > 0) {
      if (this.failed) {
        key = 'failed:' + this.currentQuery;
        message = $r('app.string.desktop_workspace_search_unavailable');
        urgent = true;
      } else if (this.pending) {
        key = 'pending:' + this.currentQuery;
        message = $r('app.string.desktop_workspace_search_pending');
      } else if (this.matches.length === 0) {
        key = 'empty:' + this.currentQuery;
        message = $r('app.string.desktop_workspace_search_empty');
      } else if (this.hasMore) {
        key = 'more:' + this.currentQuery + ':' + String(this.matches.length);
        message = $r('app.string.desktop_workspace_search_has_more', String(DESKTOP_WORKSPACE_SEARCH_LIMIT));
      }
    }
    if (key === this.announcedState) { return; }
    this.announcedState = key;
    if (key === '') { return; }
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

  private queryChanged(): void {
    if (!this.active) { return; }
    const normalized = desktopWorkspaceSearchQuery(this.query).trim();
    if (normalized === this.currentQuery) { return; }
    const host = this.host;
    this.currentQuery = normalized;
    this.remotePage = undefined;
    this.pending = normalized.length > 0 && host !== undefined;
    this.failed = normalized.length > 0 && host === undefined;
    this.refreshResults();
    this.request.cancel();
    if (!normalized || host === undefined) { return; }
    this.request.start(normalized, async (query: string): Promise<Object | undefined> => {
      const result = await host.call('session/search', { 'query': query }, 10000, 163840, true);
      return result.ok ? result.value : undefined;
    }, (page?: DesktopWorkspaceSearchPage): void => {
      if (!this.active || this.host !== host) { return; }
      this.remotePage = page;
      this.pending = false;
      this.failed = page === undefined;
      this.refreshResults();
    });
  }

  private rowById(id: string): DesktopWorkspaceSearchRow | undefined {
    return this.matches.find((row: DesktopWorkspaceSearchRow): boolean => row.id === id);
  }

  @Builder
  private SearchSkeleton() {
    Row({ space: 8 }) {
      Circle().width(7).height(7).fill($r('app.color.workspace_selection'))
      Column({ space: 6 }) {
        Row().width('64%').height(7).borderRadius(3).backgroundColor($r('app.color.workspace_selection'))
        Row().width('82%').height(6).borderRadius(3).backgroundColor($r('app.color.workspace_selection'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').height(36).padding({ left: 14, right: 8 }).accessibilityLevel('no')
  }

  build() {
    List({ space: 2 }) {
      ForEach(this.matches, (entry: DesktopWorkspaceSearchRow): void => {
        ListItem() {
          DesktopWorkspaceSearchResult({
            row: this.rowById(entry.id) ?? entry,
            selected: this.selectedId === entry.id,
            mayRestore: this.restoreAllowedIds.includes(entry.id),
            restoreEnabled: this.restoreEnabled,
            pendingKind: this.pendingStates.get(entry.id),
            runningChildren: this.runningChildren.get(entry.id) ?? 0,
            unread: this.unreadStates.get(entry.id),
            onOpen: this.onOpen,
            onRestore: this.onRestore
          })
        }
      }, (entry: DesktopWorkspaceSearchRow): string => entry.id)
      if (this.pending) {
        ListItem() {
          Column() {
            this.SearchSkeleton()
            if (this.matches.length === 0) { this.SearchSkeleton() }
          }.key('desktopWorkspaceSearchPending')
            .accessibilityText($r('app.string.desktop_workspace_search_pending'))
        }
      } else if (this.failed) {
        ListItem() {
          Text($r('app.string.desktop_workspace_search_unavailable'))
            .key('desktopWorkspaceSearchUnavailable').width('100%').padding({ left: 12, top: 12, right: 12, bottom: 8 })
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        }
      } else if (this.matches.length === 0) {
        ListItem() {
          Text($r('app.string.desktop_workspace_search_empty'))
            .key('desktopWorkspaceSearchEmpty').width('100%').padding({ left: 12, top: 12, right: 12, bottom: 8 })
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        }
      }
      if (this.hasMore) {
        ListItem() {
          Text($r('app.string.desktop_workspace_search_has_more', DESKTOP_WORKSPACE_SEARCH_LIMIT))
            .key('desktopWorkspaceSearchHasMore').width('100%').padding({ left: 12, top: 10, right: 12, bottom: 10 })
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        }
      }
    }.key('desktopWorkspaceSearchResults').width('100%').layoutWeight(1).scrollBar(BarState.Auto)
    .fadingEdge(true)
  }
}
