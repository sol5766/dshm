import { KeyCode } from '@kit.InputKit';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopWorkspacePickerEntries, desktopWorkspacePickerSearchKeys } from './DesktopWorkspacePickerModel';
import type {
  DesktopWorkspacePickerEntry, DesktopWorkspacePickerRequest, DesktopWorkspacePickerRow, DesktopWorkspacePickerSnapshot
} from './DesktopWorkspacePickerModel';
import { desktopWorkspacePickerLabels } from './DesktopWorkspacePickerLabels';
import type { DesktopWorkspacePickerLabels } from './DesktopWorkspacePickerLabels';
import { loadDesktopPluginComponentSearch } from './DesktopPluginComponentSearch';
import type {
  DesktopPluginComponentSearch, DesktopPluginComponentSearchFactory, DesktopPluginComponentSearchKeys
} from './DesktopPluginComponentSearch';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

const VISIBLE_WORKSPACE_ROWS = 6;
const ROW_HEIGHT = 36;
/** HeroShell.module.css:152-177 `.workspace`：gap 4px、max-width min(100%, 360px)。 */
const WORKSPACE_PICKER_GAP = 4;
const WORKSPACE_PICKER_MAX_WIDTH = 360;
/** `.workspace { min-height: 28px }`。 */
const WORKSPACE_PICKER_MIN_HEIGHT = 28;
/** `.workspace { font-size: 13px; line-height: 20px; font-weight: 500 }`。 */
const WORKSPACE_PICKER_LINE_HEIGHT = 20;

/**
 * Landing workspace chip and its pick menu. The flow mirrors the WebUI
 * WorkspacePickFlow: a confirmed empty list makes the explicit open gesture the
 * add action itself, a pending baseline shows the waiting status next to the
 * same add entry so a real gesture can pick a folder before the first list
 * arrives, and a non-empty list opens the searchable list. All input for the
 * decision arrives in one typed snapshot so rows and ready/loading/disabled
 * cannot disagree across frames.
 */
@Component
export struct DesktopWorkspacePicker {
  @Prop @Watch('snapshotChanged') snapshot: DesktopWorkspacePickerSnapshot =
    { owner: '', rows: [], selectedId: '', ready: false, loading: false, disabled: false, directoryAvailable: false };
  @Prop selectedTitle: ResourceStr = '';
  @Prop locale: string = 'en';
  @Prop @Watch('openRequested') openRequest: DesktopWorkspacePickerRequest = { version: 0, focusSearch: false };
  onPick: (id: string) => void = (_id: string): void => {};
  onAdd: () => void = (): void => {};

  @State private opened: boolean = false;
  @State private hovered: boolean = false;
  @State private hoveredRow: string = '';
  @State private query: string = '';
  @State private visibleRows: DesktopWorkspacePickerEntry[] = [];
  @State private highlighted: number = -1;
  @State private searchPending: boolean = false;
  private entries: DesktopWorkspacePickerEntry[] = [];
  private searchIndex?: DesktopPluginComponentSearch = undefined;
  private indexEntries?: DesktopWorkspacePickerEntry[] = undefined;
  private searchRevision: number = 0;
  private waiting: boolean = false;
  private keyboard: boolean = false;
  private active: boolean = true;
  private openOwner: string = '';
  private focusTimer: number = -1;
  private readonly scroller: ListScroller = new ListScroller();

  aboutToAppear(): void { this.active = true; }

  aboutToDisappear(): void {
    this.active = false;
    clearTimeout(this.focusTimer);
  }

  private labels(): DesktopWorkspacePickerLabels {
    return desktopWorkspacePickerLabels(this.locale);
  }

  private canOpen(): boolean {
    if (this.snapshot.disabled) { return false; }
    if (this.snapshot.ready) { return this.snapshot.rows.length > 0 || this.snapshot.directoryAvailable; }
    return this.snapshot.loading && this.snapshot.directoryAvailable;
  }

  private showSearch(): boolean {
    return this.snapshot.ready && this.snapshot.rows.length > 1;
  }

  /** One add entry serves both the settled non-empty list and the pending baseline. */
  private addVisible(): boolean {
    if (!this.snapshot.directoryAvailable) { return false; }
    return this.snapshot.ready ? this.snapshot.rows.length > 0 : this.snapshot.loading;
  }

  private caption(): ResourceStr {
    if (this.snapshot.selectedId.length === 0) { return this.labels().chooseWorkspace; }
    const title = this.selectedTitle;
    if (typeof title === 'string' && title.length === 0) { return this.labels().chooseWorkspace; }
    return title;
  }

  private sameRows(): boolean {
    return this.snapshot.rows.length === this.entries.length && this.snapshot.rows.every(
      (row: DesktopWorkspacePickerRow, position: number): boolean => {
        const current = this.entries[position].row;
        return row.id === current.id && row.title === current.title && row.path === current.path;
      });
  }

  private snapshotChanged(): void {
    if (!this.opened) { return; }
    if (this.openOwner !== this.snapshot.owner || this.snapshot.disabled) { this.close(false); return; }
    if (this.waiting) {
      if (!this.snapshot.directoryAvailable) { this.close(false); return; }
      if (this.snapshot.ready) {
        if (this.snapshot.rows.length === 0) { this.startAdd(); return; }
        this.waiting = false;
        this.refreshEntries('');
        if (this.keyboard) {
          if (this.showSearch()) { this.focus('desktopWorkspacePickerSearch'); }
          else { this.focusHighlighted(); }
        }
      } else if (!this.snapshot.loading) {
        this.close(this.keyboard);
      }
      return;
    }
    if (this.snapshot.ready && this.snapshot.rows.length > 0) {
      if (!this.sameRows()) { this.refreshEntries(this.query); }
      return;
    }
    if (this.snapshot.ready) { this.startAdd(); return; }
    this.close(false);
  }

  private openRequested(): void {
    if (this.openRequest.version > 0 && !this.opened) { this.requestOpen(this.openRequest.focusSearch); }
  }

  private requestOpen(keyboard: boolean): void {
    if (this.snapshot.disabled) { return; }
    if (this.opened) { this.close(keyboard); return; }
    const hasRows = this.snapshot.ready && this.snapshot.rows.length > 0;
    // Without directory access the menu can only show an already-settled list.
    if (!this.snapshot.directoryAvailable && !hasRows) { return; }
    this.openOwner = this.snapshot.owner;
    if (this.snapshot.ready) {
      if (this.snapshot.rows.length === 0) { this.startAdd(); return; }
      this.keyboard = keyboard;
      this.waiting = false;
      this.opened = true;
      this.refreshEntries('');
      return;
    }
    if (!this.snapshot.loading) { return; }
    this.keyboard = keyboard;
    this.waiting = true;
    this.entries = [];
    this.visibleRows = [];
    this.highlighted = -1;
    this.query = '';
    this.searchPending = false;
    this.searchIndex = undefined;
    this.indexEntries = undefined;
    this.searchRevision++;
    this.opened = true;
  }

  /** A confirmed empty list turns the open gesture itself into the add action. */
  private startAdd(): void {
    if (!this.snapshot.ready || this.snapshot.rows.length > 0) { return; }
    this.close(false);
    if (this.snapshot.disabled || !this.snapshot.directoryAvailable) { return; }
    this.onAdd();
  }

  private close(restoreFocus: boolean = false): void {
    clearTimeout(this.focusTimer);
    this.opened = false;
    this.waiting = false;
    this.query = '';
    this.visibleRows = [];
    this.highlighted = -1;
    this.searchPending = false;
    this.searchIndex = undefined;
    this.indexEntries = undefined;
    this.searchRevision++;
    this.hoveredRow = '';
    if (restoreFocus) { this.focus('desktopWorkspaceLandingPicker'); }
  }

  /** 弹层行与添加行的鼠标悬停 wash（Menu.module.css:226-230）。 */
  private hoverRow(key: string, hovered: boolean): void {
    if (hovered) {
      this.hoveredRow = key;
    } else if (this.hoveredRow === key) {
      this.hoveredRow = '';
    }
  }

  private focus(key: string): void {
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout((): void => { this.getUIContext().getFocusController().requestFocus(key); }, 30);
  }

  private refreshEntries(query: string): void {
    this.entries = desktopWorkspacePickerEntries(this.snapshot.rows);
    this.searchIndex = undefined;
    this.indexEntries = undefined;
    this.searchRevision++;
    this.query = this.snapshot.rows.length > 1 ? query : '';
    if (!this.query) {
      this.searchPending = false;
      this.visibleRows = this.entries;
      this.highlighted = this.initialHighlight();
      return;
    }
    this.resolveQuery();
  }

  private initialHighlight(): number {
    if (this.visibleRows.length === 0) { return -1; }
    if (!this.query) {
      const selected = this.visibleRows.findIndex((item: DesktopWorkspacePickerEntry): boolean =>
        item.row.id === this.snapshot.selectedId);
      if (selected >= 0) { return selected; }
    }
    return 0;
  }

  private changeQuery(query: string): void {
    if (this.snapshot.rows.length <= 1 || query === this.query) { return; }
    this.query = query;
    if (!query) {
      this.searchRevision++;
      this.searchPending = false;
      this.visibleRows = this.entries;
      this.highlighted = this.initialHighlight();
      return;
    }
    this.resolveQuery();
  }

  /**
   * Wait for the bundled index instead of filtering with a second algorithm.
   * Empty rows and a -1 highlight mean Enter cannot act on stale matches while
   * the load is still in flight.
   */
  private resolveQuery(): void {
    const revision = ++this.searchRevision;
    const entries = this.entries;
    const query = this.query;
    if (this.searchIndex !== undefined && this.indexEntries === entries) {
      this.applyMatches(this.searchIndex, entries, query);
      return;
    }
    this.visibleRows = [];
    this.highlighted = -1;
    this.searchPending = true;
    loadDesktopPluginComponentSearch().then((create: DesktopPluginComponentSearchFactory): void => {
      if (!this.active || !this.opened || revision !== this.searchRevision || entries !== this.entries) { return; }
      const index = create(entries.map((entry: DesktopWorkspacePickerEntry): DesktopPluginComponentSearchKeys =>
        desktopWorkspacePickerSearchKeys(entry)));
      this.searchIndex = index;
      this.indexEntries = entries;
      this.applyMatches(index, entries, this.query);
    }).catch((): void => {
      if (!this.active || !this.opened || revision !== this.searchRevision) { return; }
      this.searchPending = false;
      this.visibleRows = [];
      this.highlighted = -1;
    });
  }

  private applyMatches(index: DesktopPluginComponentSearch, entries: DesktopWorkspacePickerEntry[],
    query: string): void {
    this.searchPending = false;
    if (!query.trim()) {
      this.visibleRows = entries;
      this.highlighted = this.initialHighlight();
      return;
    }
    this.visibleRows = index(query).map((position: number): DesktopWorkspacePickerEntry => entries[position]);
    this.highlighted = this.visibleRows.length > 0 ? 0 : -1;
  }

  private choose(id: string): void {
    if (this.snapshot.disabled || !this.snapshot.ready ||
      !this.snapshot.rows.some((row: DesktopWorkspacePickerRow): boolean => row.id === id)) { return; }
    this.close();
    this.onPick(id);
  }

  /**
   * Only a real gesture reaches here: the settled add entry or the pending one.
   * The menu closes before the parent opens the system folder picker, so a late
   * baseline cannot reopen the same request through the implicit empty-list path.
   */
  private add(): void {
    if (!this.opened || this.snapshot.disabled || !this.snapshot.directoryAvailable ||
      (!this.snapshot.ready && !this.snapshot.loading)) { return; }
    this.close();
    this.onAdd();
  }

  private activateAddFromKey(event: KeyEvent): boolean {
    if (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_NUMPAD_ENTER &&
      event.keyCode !== KeyCode.KEYCODE_SPACE) { return false; }
    if (event.type === KeyType.Down) { this.add(); }
    return true;
  }

  private popupKey(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || !this.opened) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) { this.close(this.keyboard); return true; }
    if (event.keyCode === KeyCode.KEYCODE_DPAD_DOWN || event.keyCode === KeyCode.KEYCODE_DPAD_UP) {
      this.keyboard = true;
      const next = this.highlighted + (event.keyCode === KeyCode.KEYCODE_DPAD_DOWN ? 1 : -1);
      const count = this.visibleRows.length + 1;
      this.highlighted = (next + count) % count;
      if (this.highlighted < this.visibleRows.length) {
        this.scroller.scrollToIndex(this.highlighted, false, ScrollAlign.AUTO);
      }
      if (!this.showSearch()) { this.focusHighlighted(); }
      return true;
    }
    return false;
  }

  private submit(): void {
    if (this.highlighted < 0) { return; }
    const row = this.visibleRows[this.highlighted];
    if (row === undefined) { this.add(); }
    else { this.choose(row.row.id); }
  }

  private focusHighlighted(): void {
    const row = this.visibleRows[this.highlighted];
    this.focus(row === undefined ? 'desktopWorkspacePickerAdd' : 'desktopWorkspacePickerRow-' + row.row.id);
  }

  @Builder
  private WorkspaceRow(entry: DesktopWorkspacePickerEntry, index: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 6 }) {
        Image($r('app.media.dsh_reference_folder')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
        Row({ space: 4 }) { Text(entry.row.title).fontSize(Fs.SECONDARY).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          if (entry.suffix) {
            Text(entry.suffix).fontSize(Fs.CAPTION).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontColor($r('sys.color.font_secondary')).constraintSize({ maxWidth: 130 })
          } }.layoutWeight(1).alignItems(VerticalAlign.Center)
        if (entry.row.id === this.snapshot.selectedId) {
          Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
        }
      }.width('100%')
    }.key('desktopWorkspacePickerRow-' + entry.row.id).id('desktopWorkspacePickerRow-' + entry.row.id)
      .width('100%').height(ROW_HEIGHT).borderRadius(Radius.S)
      .padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.snapshot.disabled)
      .backgroundColor(this.keyboard && this.highlighted === index ? $r('app.color.workspace_selection') :
        (this.hoveredRow === 'row-' + entry.row.id && !this.snapshot.disabled ?
          $r('app.color.desktop_surface_hover') : Color.Transparent))
      .accessibilityDescription(entry.row.path).accessibilitySelected(entry.row.id === this.snapshot.selectedId)
      .onClick((): void => { this.choose(entry.row.id); })
      .onHover((hovered: boolean): void => { this.hoverRow('row-' + entry.row.id, hovered); })
      .hoverEffect(HoverEffect.None)
  }

  @Builder
  private Popup() {
    Column({ space: 4 }) {
      if (this.showSearch()) {
        TextInput({ text: this.query, placeholder: this.labels().search })
          .key('desktopWorkspacePickerSearch').id('desktopWorkspacePickerSearch').height(32).width('100%').fontSize(Fs.COMPACT)
          .accessibilityText(this.labels().search)
          .onChange((query: string): void => { this.changeQuery(query); })
          .onKeyPreIme((event: KeyEvent): boolean => this.popupKey(event))
          .onSubmit((): void => { this.submit(); })
      }
      if (!this.snapshot.ready) {
        Text(this.labels().loading).key('desktopWorkspacePickerLoading').id('desktopWorkspacePickerLoading')
          .focusable(true).fontSize(Fs.COMPACT).padding(8).fontColor($r('sys.color.font_secondary'))
      } else if (!this.searchPending) {
        if (this.visibleRows.length > 0) {
          List({ scroller: this.scroller }) {
            ForEach(this.visibleRows, (entry: DesktopWorkspacePickerEntry, index: number): void => {
              ListItem() { this.WorkspaceRow(entry, index) }
            }, (entry: DesktopWorkspacePickerEntry): string => entry.row.id + '|' + entry.row.title + '|' + entry.suffix)
          }.width('100%').height(Math.min(VISIBLE_WORKSPACE_ROWS, this.visibleRows.length) * ROW_HEIGHT)
          .fadingEdge(true)
            .scrollBar(BarState.Auto)
        } else if (this.snapshot.rows.length > 0) {
          Text(this.labels().noResults).key('desktopWorkspacePickerEmpty')
            .fontSize(Fs.COMPACT).padding(8).fontColor($r('sys.color.font_secondary'))
        }
      }
      if (this.addVisible()) {
        if (this.snapshot.ready) { Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2')) } // Menu.module.css:381-385 .separator 0.5 border-l2
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Image($r('app.media.dsh_reference_menu_plus')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
            Text(this.labels().addWorkspace).fontSize(Fs.SECONDARY).layoutWeight(1)
          }.width('100%')
        }.key('desktopWorkspacePickerAdd').id('desktopWorkspacePickerAdd')
          .height(ROW_HEIGHT).width('100%').padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox())
          .backgroundColor(this.keyboard && this.highlighted === this.visibleRows.length ?
            $r('app.color.workspace_selection') : (this.hoveredRow === 'add' && !this.snapshot.disabled ?
              $r('app.color.desktop_surface_hover') : Color.Transparent))
          .enabled(!this.snapshot.disabled).onClick((): void => { this.add(); })
          .onKeyPreIme((event: KeyEvent): boolean => this.activateAddFromKey(event))
          .onHover((hovered: boolean): void => { this.hoverRow('add', hovered); })
          .hoverEffect(HoverEffect.None).borderRadius(Radius.S)
      }
    }.key('desktopWorkspacePickerPopup').width(312).padding(6).alignItems(HorizontalAlign.Start)
      .onAppear((): void => {
        if (!this.keyboard) { return; }
        if (!this.snapshot.ready) {
          this.focus(this.snapshot.loading ? 'desktopWorkspacePickerAdd' : 'desktopWorkspacePickerLoading');
        } else if (this.showSearch()) { this.focus('desktopWorkspacePickerSearch'); }
        else { this.focusHighlighted(); }
      })
      .onKeyEvent((event: KeyEvent): boolean => this.popupKey(event))
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: WORKSPACE_PICKER_GAP }) {
        Image(this.snapshot.selectedId ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_reference_folder'))
          .width(16).height(16).supportSvg2(true).accessibilityLevel('no')
        Text(this.caption()).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)
          .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_caption'))
          .rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')
      }
    }.key('desktopWorkspaceLandingPicker').id('desktopWorkspaceLandingPicker')
      .constraintSize({ minHeight: WORKSPACE_PICKER_MIN_HEIGHT, maxWidth: WORKSPACE_PICKER_MAX_WIDTH })
      .padding({ left: 8, right: 8 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
      .backgroundColor(this.opened || (this.hovered && this.canOpen()) ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      .enabled(this.canOpen()).accessibilitySelected(this.opened)
      .onClick((event: ClickEvent): void => { this.requestOpen(event.source !== SourceType.TouchScreen); })
      .onHover((hovered: boolean): void => { this.hovered = hovered && this.canOpen(); })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down) { return false; }
        if (this.opened && event.keyCode === KeyCode.KEYCODE_ESCAPE) {
          this.close(this.keyboard);
          return true;
        }
        if (event.keyCode === KeyCode.KEYCODE_ENTER || event.keyCode === KeyCode.KEYCODE_SPACE ||
          event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {
          this.requestOpen(true);
          return true;
        }
        return false;
      })
      .bindPopup(this.opened, { builder: this.Popup(), placement: Placement.BottomLeft,
        focusable: true, mask: false, enableArrow: false, systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
        onStateChange: (event): void => { if (!event.isVisible) { this.close(false); } } }).hoverEffect(HoverEffect.None)
  }
}
