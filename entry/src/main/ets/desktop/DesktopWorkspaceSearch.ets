import { accessibility } from '@kit.AccessibilityKit';
import type { SessionListItem } from 'appstate';
import type { RpcCancellation } from 'connection';
import { sessionSearchIndexDisabled } from 'dshcompat';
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
import { DESKTOP_RADIUS_XS, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';

const SEARCH_METADATA_LINE: number = 17;
// Rows.module.css .searchResultRow: radius-lg 16 减去 3 的 inline paint inset。
const SEARCH_ROW_RADIUS: number = 13;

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
    return this.marker() === 'unread' ? $r('app.color.desktop_state_success_primary') :
      $r('app.color.desktop_surface_label_tertiary');
  }

  @Prop @Watch('resetPointer') hoverPointer: boolean = false;
  @Prop keyboardModality: boolean = false;
  @Prop @Watch('resetPointer') queryRevision: number = 0;
  @State private hovered: boolean = false;
  @State private restoreHovered: boolean = false;
  @State private restoreFocused: boolean = false;

  private resetPointer(): void {
    this.hovered = false;
    this.restoreHovered = false;
  }

  private rowHover(inside: boolean): void {
    this.hovered = this.hoverPointer && inside;
    if (!this.hovered) { this.restoreHovered = false; }
  }

  private rowFill(): ResourceColor {
    return this.selected || (this.hoverPointer && this.hovered) ?
      $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  private showRestore(): boolean {
    return this.row.archived && this.mayRestore &&
      (!this.hoverPointer || this.hovered || this.keyboardModality || this.restoreFocused);
  }

  private restoreInk(): ResourceColor {
    return this.restoreEnabled && this.hoverPointer && this.restoreHovered ?
      $r('app.color.desktop_surface_label_primary') : $r('app.color.desktop_surface_label_tertiary');
  }

  private rowInk(normal: Resource): Resource {
    return this.row.archived ? $r('app.color.desktop_surface_label_caption') : normal;
  }

  build() {
    // Rows.module.css 的整行背景覆盖标题、片段和归档入口；两个按钮各自管理焦点。
    Stack({ alignContent: Alignment.TopEnd }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Column() {
          Row({ space: 6 }) {
            Row() {
              if (this.marker() === 'running') {
                LoadingProgress().width(14).height(14).color($r('app.color.desktop_surface_label_tertiary'))
                  .key('desktopWorkspaceSearchState-running-' + this.row.id).accessibilityLevel('no')
              } else if (this.marker()) {
                Stack() {
                  Circle().width(6).height(6).fill(this.markerColor())
                }.width(10).height(10)
                  .key('desktopWorkspaceSearchState-' + this.marker() + '-' + this.row.id).accessibilityLevel('no')
              }
            }.width(16).height(20).justifyContent(FlexAlign.Center)
            Text(this.row.title || $r('app.string.desktop_sidebar_session_untitled'))
              .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Normal)
              .fontColor(this.rowInk($r('app.color.desktop_surface_label_primary')))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
          }.width('100%').padding({ right: this.showRestore() ? 22 : 6 })
          Row({ space: 6 }) {
            Text(this.row.workspace || $r('app.string.desktop_workspace_search_ungrouped'))
              .fontSize(Fs.CAPTION).lineHeight(SEARCH_METADATA_LINE).fontWeight(FontWeight.Normal)
              .fontColor(this.rowInk($r('app.color.desktop_surface_label_tertiary')))
              .constraintSize({ maxWidth: this.row.snippet ? '40%' : '100%' })
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            if (this.row.snippet) {
              Text(this.row.snippet).key('desktopWorkspaceSearchSnippet-' + this.row.id)
                .fontSize(Fs.CAPTION).lineHeight(SEARCH_METADATA_LINE).fontWeight(FontWeight.Normal)
                .fontColor(this.rowInk($r('app.color.desktop_surface_label_secondary')))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
            }
          }.width('100%').padding({ left: 22 })
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
      .key('desktopWorkspaceSearchResult-' + this.row.id)
      .width('100%').height(48).padding({ left: 9, right: 9, top: 4, bottom: 4 }).borderRadius(Radius.L)
      .align(Alignment.TopStart).backgroundColor(Color.Transparent).stateEffect(false)
      .focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilitySelected(this.selected).accessibilityDescription(this.stateDescription())
      .onClick((): void => { this.onOpen(this.row.id); }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      if (this.showRestore()) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_session_unarchive_outline')).width(14).height(14).supportSvg2(true)
            .colorFilter(this.restoreInk()).draggable(false).accessibilityLevel('no')
        }
        .key('desktopWorkspaceSearchRestore-' + this.row.id)
        // 24 的命中区与 20 的标题同行，右侧 9 内距扣除 4 的补偿边距。
        .width(24).height(24).padding(0).borderRadius(DESKTOP_RADIUS_XS).margin({ top: 2, right: 5 })
        .backgroundColor(Color.Transparent).stateEffect(false).hoverEffect(HoverEffect.None)
        .focusOnTouch(false).enabled(this.restoreEnabled).focusBox(desktopFocusBox())
        .accessibilityText($r('app.string.desktop_workspace_search_restore'))
        .onHover((inside: boolean): void => { this.restoreHovered = this.hoverPointer && inside; })
        .onFocus((): void => { this.restoreFocused = true; })
        .onBlur((): void => { this.restoreFocused = false; })
        .onDisAppear((): void => { this.restoreHovered = false; this.restoreFocused = false; })
        .onClick((): void => { this.onRestore(this.row.id); })
      }
    }.width('calc(100% - 6vp)').margin({ left: 3, right: 3 }).borderRadius(SEARCH_ROW_RADIUS)
      .backgroundColor(this.rowFill()).hoverEffect(HoverEffect.None)
      .onHover((inside: boolean): void => { this.rowHover(inside); })
      .onDisAppear((): void => { this.resetPointer(); })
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
  @Prop hoverPointer: boolean = false;
  @Prop keyboardModality: boolean = false;
  @State private queryRevision: number = 0;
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
    const next: DesktopWorkspaceSearchRow[] = result?.items ?? [];
    // 同一查询的远端结果也可能重排已有项。保留键盘焦点，只撤销原位置上的悬停。
    if (next.length !== this.matches.length || next.some((item: DesktopWorkspaceSearchRow, index: number): boolean =>
      item.id !== this.matches[index].id)) {
      this.queryRevision++;
    }
    this.matches = next;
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
    this.queryRevision++;
    this.remotePage = undefined;
    this.pending = normalized.length > 0 && host !== undefined;
    this.failed = normalized.length > 0 && host === undefined;
    this.refreshResults();
    if (!normalized || host === undefined) { this.request.cancel(); return; }
    this.request.start(normalized, async (query: string, cancel: RpcCancellation): Promise<Object | undefined> => {
      const result = await host.call('session/search', { 'query': query }, 10000, 163840, true, cancel);
      if (result.ok) { return result.value; }
      if (result.error && sessionSearchIndexDisabled(result.error.code, result.error.message)) {
        // Metadata results remain authoritative when the optional message-content index is off.
        const metadataOnly: DesktopWorkspaceSearchPage = { items: [], hasMore: false };
        return metadataOnly;
      }
      return undefined;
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
    Row({ space: 6 }) {
      Circle().width(16).height(16).fill($r('app.color.desktop_skeleton_fill'))
      Column({ space: 6 }) {
        Row().width('65%').height(16).borderRadius(DESKTOP_RADIUS_XS).backgroundColor($r('app.color.desktop_skeleton_fill'))
        Row().width('90%').height(13).borderRadius(DESKTOP_RADIUS_XS).backgroundColor($r('app.color.desktop_skeleton_fill'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').height(48).padding({ left: 12, right: 12, top: 6, bottom: 7 })
      .alignItems(VerticalAlign.Top).accessibilityLevel('no')
  }

  build() {
    List({ space: 0 }) {
      ForEach(this.matches, (entry: DesktopWorkspaceSearchRow, index: number): void => {
        ListItem() {
          DesktopWorkspaceSearchResult({
            row: this.rowById(entry.id) ?? entry,
            selected: this.selectedId === entry.id,
            queryRevision: this.queryRevision, hoverPointer: this.hoverPointer, keyboardModality: this.keyboardModality,
            mayRestore: this.restoreAllowedIds.includes(entry.id),
            restoreEnabled: this.restoreEnabled,
            pendingKind: this.pendingStates.get(entry.id),
            runningChildren: this.runningChildren.get(entry.id) ?? 0,
            unread: this.unreadStates.get(entry.id),
            onOpen: this.onOpen,
            onRestore: this.onRestore
          })
        }.margin({ top: index === 0 ? 0 : 2 })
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
            .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_surface_label_tertiary'))
        }
      } else if (this.matches.length === 0) {
        ListItem() {
          Text($r('app.string.desktop_workspace_search_empty'))
            .key('desktopWorkspaceSearchEmpty').width('100%').padding({ left: 12, top: 16, right: 12, bottom: 16 })
            .fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_label_tertiary'))
        }
      }
      if (this.hasMore) {
        ListItem() {
          Text($r('app.string.desktop_workspace_search_has_more', DESKTOP_WORKSPACE_SEARCH_LIMIT))
            .key('desktopWorkspaceSearchHasMore').width('100%').padding({ left: 12, top: 10, right: 12, bottom: 10 })
            .fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_surface_label_tertiary'))
        }
      }
    }.key('desktopWorkspaceSearchResults').layoutWeight(1).scrollBar(BarState.Auto)
    // 与会话列表同口径的右侧 +5vp 补偿（WorkspaceBrowser.module.css 的负边距与滚动条槽），
    // 让行底色右缘落在内容边 +2vp；父层不裁剪，5vp 仍在侧栏 8vp 右内距内。
    .width('calc(100% + 5vp)').margin({ right: -5 })
    .fadingEdge(true)
  }
}
