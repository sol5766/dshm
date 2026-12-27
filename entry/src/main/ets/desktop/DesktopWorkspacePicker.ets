import { window } from '@kit.ArkUI';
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
import { controlMaterial } from 'platform';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_TABLE_LINE } from './DesktopSurfaceTokens';

const VISIBLE_WORKSPACE_ROWS = 6;
const ROW_HEIGHT = 34;
/** HeroShell.module.css:152-177 `.workspace`：gap 4px、max-width min(100%, 360px)。 */
const WORKSPACE_PICKER_GAP = 4;
const WORKSPACE_PICKER_MAX_WIDTH = 360;
/** `.workspace { min-height: 28px }`。 */
const WORKSPACE_PICKER_MIN_HEIGHT = 28;
/** `.workspace { font-size: 13px; line-height: 20px; font-weight: 500 }`。 */
const WORKSPACE_PICKER_LINE_HEIGHT = 20;

// The landing chip and import field share a menu. Import may request a folder
// only from a direct gesture, never when the pending list resolves as empty.
@Component
export struct DesktopWorkspacePicker {
  @Prop @Watch('snapshotChanged') snapshot: DesktopWorkspacePickerSnapshot =
    { owner: '', rows: [], selectedId: '', ready: false, loading: false, disabled: false, directoryAvailable: false };
  @Prop selectedTitle: ResourceStr = '';
  // Display only. The pending workspace cannot select a row, open a directory or enable this button.
  @Prop pendingTitle: string = '';
  @Prop importField: boolean = false;
  @Prop locale: string = 'en';
  @Prop @Watch('openRequested') openRequest: DesktopWorkspacePickerRequest = { version: 0, focusSearch: false };
  onPick: (id: string) => void = (_id: string): void => {};
  onImportPick?: (id: string, path: string) => void;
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
  @State private keyboard: boolean = false;
  @State private menuSerial: number = 0;
  private entriesRevision: number = 0;
  private measuredRevision: number = -1;
  private rowWidths?: Map<string, number> = undefined;
  private readonly popupMaterial = desktopMenuOptions(Placement.BottomLeft).systemMaterial;
  private active: boolean = true;
  private openOwner: string = '';
  private focusTimer: number = -1;
  private readonly scroller: ListScroller = new ListScroller();

  aboutToAppear(): void { this.active = true; }

  aboutToDisappear(): void {
    this.active = false;
    this.close(false);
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
    if (this.snapshot.selectedId.length === 0) { return this.pendingTitle || this.labels().chooseWorkspace; }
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
    if (this.hovered && !this.canOpen()) { this.hovered = false; }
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
      else if (this.highlighted >= this.visibleRows.length && !this.addVisible()) { this.highlighted = -1; }
      return;
    }
    if (this.snapshot.ready) { this.startAdd(); return; }
    this.close(false);
  }

  private openRequested(): void {
    if (!this.importField && this.openRequest.version > 0 && !this.opened) { this.requestOpen(this.openRequest.focusSearch); }
  }

  private requestOpen(keyboard: boolean): void {
    if (!this.active || this.snapshot.disabled) { return; }
    if (this.opened) { this.close(keyboard); return; }
    const hasRows = this.snapshot.ready && this.snapshot.rows.length > 0;
    // Without directory access the menu can only show an already-settled list.
    if (!this.snapshot.directoryAvailable && !hasRows) { return; }
    clearTimeout(this.focusTimer);
    this.menuSerial++;
    this.openOwner = this.snapshot.owner;
    if (this.snapshot.ready) {
      if (this.snapshot.rows.length === 0) { this.startAdd(true); return; }
      this.keyboard = keyboard;
      this.waiting = false;
      this.opened = true;
      this.refreshEntries('');
      return;
    }
    if (!this.snapshot.loading) { return; }
    this.keyboard = keyboard;
    this.waiting = true;
    this.opened = true;
  }

  /** A confirmed empty list turns the open gesture itself into the add action. */
  private startAdd(gesture: boolean = false): void {
    if (!this.snapshot.ready || this.snapshot.rows.length > 0) { return; }
    this.close(false);
    if (this.snapshot.disabled || !this.snapshot.directoryAvailable || (this.importField && !gesture)) { return; }
    this.onAdd();
  }

  private close(restoreFocus: boolean = false): void {
    clearTimeout(this.focusTimer);
    this.opened = false;
    this.openOwner = '';
    this.entries = [];
    this.rowWidths = undefined;
    this.waiting = false;
    this.query = '';
    this.visibleRows = [];
    this.highlighted = -1;
    this.searchPending = false;
    this.searchIndex = undefined;
    this.indexEntries = undefined;
    this.searchRevision++;
    this.hoveredRow = '';
    if (restoreFocus) { this.focus(this.importField ? 'desktopImportWorkspacePicker' : 'desktopWorkspaceLandingPicker'); }
  }

  private ownsMenu(menu: number): boolean {
    return this.active && this.opened && this.menuSerial === menu && this.openOwner === this.snapshot.owner &&
      !this.snapshot.disabled;
  }

  private menuStateHandler(menu: number): (event: PopupStateChangeParam) => void {
    return (event: PopupStateChangeParam): void => {
      if (!event.isVisible && this.opened && this.menuSerial === menu) { this.close(false); }
    };
  }

  /** 弹层行与添加行的鼠标悬停 wash（Menu.module.css:226-230）。 */
  private hoverRow(key: string, hovered: boolean, menu: number): void {
    if (!this.ownsMenu(menu)) { return; }
    if (hovered) {
      this.keyboard = false;
      this.hoveredRow = key;
    } else if (this.hoveredRow === key) {
      this.hoveredRow = '';
    }
  }

  private focus(key: string): void {
    clearTimeout(this.focusTimer);
    const menu = this.menuSerial;
    const owner = this.snapshot.owner;
    const trigger = key === 'desktopImportWorkspacePicker' || key === 'desktopWorkspaceLandingPicker';
    this.focusTimer = setTimeout((): void => {
      if (!this.active || this.menuSerial !== menu || this.opened === trigger ||
        this.snapshot.owner !== owner || this.snapshot.disabled) { return; }
      try { this.getUIContext().getFocusController().requestFocus(key); } catch (_) {}
    }, 30);
  }

  private refreshEntries(query: string): void {
    this.entriesRevision++;
    this.entries = desktopWorkspacePickerEntries(this.snapshot.rows);
    this.searchIndex = undefined;
    this.indexEntries = undefined;
    this.searchRevision++;
    this.query = this.snapshot.rows.length > 1 ? query : '';
    if (!this.query) {
      this.searchPending = false;
      this.visibleRows = this.entries;
      this.highlighted = this.showSearch() ? -1 : 0;
      return;
    }
    this.resolveQuery();
  }

  private changeQuery(query: string, menu: number): void {
    if (!this.ownsMenu(menu)) { return; }
    if (this.snapshot.rows.length <= 1 || query === this.query) { return; }
    this.query = query;
    if (!query) {
      this.searchRevision++;
      this.searchPending = false;
      this.visibleRows = this.entries;
      this.highlighted = this.showSearch() ? -1 : 0;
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
      this.highlighted = this.showSearch() ? -1 : 0;
      return;
    }
    this.visibleRows = index(query).map((position: number): DesktopWorkspacePickerEntry => entries[position]);
    this.highlighted = -1;
  }

  private choose(id: string, source: DesktopWorkspacePickerEntry, menu: number): void {
    if (!this.ownsMenu(menu) || !this.snapshot.ready || this.searchPending) { return; }
    const current = this.visibleRows.find((entry: DesktopWorkspacePickerEntry): boolean => entry.row.id === id);
    if (current === undefined || source.row.id !== id || source.row.path !== current.row.path ||
      !this.snapshot.rows.some((row: DesktopWorkspacePickerRow): boolean =>
        row.id === id && row.path === current.row.path)) { return; }
    this.close(this.importField && this.keyboard);
    if (this.importField) { this.onImportPick?.(id, source.row.path); return; }
    this.onPick(id);
  }

  /**
   * Close before the parent opens the folder picker so a late baseline cannot open it twice.
   */
  private add(menu: number): void {
    if (!this.ownsMenu(menu) || !this.snapshot.directoryAvailable ||
      (!this.snapshot.ready && !this.snapshot.loading)) { return; }
    this.close();
    this.onAdd();
  }

  private activateAddFromKey(event: KeyEvent, menu: number): boolean {
    if (!this.ownsMenu(menu)) { return false; }
    if (event.keyCode !== KeyCode.KEYCODE_ENTER && event.keyCode !== KeyCode.KEYCODE_NUMPAD_ENTER &&
      event.keyCode !== KeyCode.KEYCODE_SPACE) { return false; }
    if (event.type === KeyType.Down) { this.add(menu); }
    return true;
  }

  private popupKey(event: KeyEvent, menu: number, fromSearch: boolean = false): boolean {
    if (event.type !== KeyType.Down || !this.ownsMenu(menu)) { return false; }
    if (event.keyCode === KeyCode.KEYCODE_ESCAPE) { this.close(true); return true; }
    const home = !fromSearch && event.keyCode === KeyCode.KEYCODE_MOVE_HOME;
    const end = !fromSearch && event.keyCode === KeyCode.KEYCODE_MOVE_END;
    if (home || end || event.keyCode === KeyCode.KEYCODE_DPAD_DOWN || event.keyCode === KeyCode.KEYCODE_DPAD_UP) {
      this.keyboard = true;
      this.hoveredRow = '';
      const count = this.visibleRows.length + (this.addVisible() ? 1 : 0);
      if (count === 0 || this.searchPending) { return true; }
      const down = event.keyCode === KeyCode.KEYCODE_DPAD_DOWN;
      const entering = fromSearch || this.highlighted < 0 || this.highlighted >= count;
      this.highlighted = home ? 0 : end ? count - 1 : entering ? (down ? 0 : count - 1) :
        (this.highlighted + (down ? 1 : -1) + count) % count;
      if (this.highlighted < this.visibleRows.length) {
        this.scroller.scrollToIndex(this.highlighted, false, ScrollAlign.AUTO);
      }
      this.focusHighlighted();
      return true;
    }
    return false;
  }

  // Menu.tsx forwards Enter in the search box to the first result, never the footer.
  private submit(menu: number): void {
    if (!this.ownsMenu(menu) || this.searchPending || !this.showSearch()) { return; }
    const first = this.visibleRows[0];
    if (first !== undefined) { this.choose(first.row.id, first, menu); }
  }

  private focusHighlighted(): void {
    const row = this.visibleRows[this.highlighted];
    if (row !== undefined) { this.focus('desktopWorkspacePickerRow-' + row.row.id); }
    else if (this.addVisible()) { this.focus('desktopWorkspacePickerAdd'); }
  }

  @Builder
  private WorkspaceRow(entry: DesktopWorkspacePickerEntry, menu: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 6 }) {
        Image($r('app.media.dsh_reference_folder')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
        Row({ space: 4 }) {
          Text(entry.row.title).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).fontColor($r('app.color.desktop_surface_label_primary'))
            .flexShrink(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          if (entry.suffix) {
            Text(entry.suffix).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontColor($r('app.color.desktop_surface_label_secondary')).constraintSize({ maxWidth: '75%' })
          }
        }.layoutWeight(1).alignItems(VerticalAlign.Center)
        if (entry.row.id === this.snapshot.selectedId) {
          Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
        }
      }.width('100%')
    }.key('desktopWorkspacePickerRow-' + entry.row.id).id('desktopWorkspacePickerRow-' + entry.row.id)
      .width('100%').height(ROW_HEIGHT).borderRadius(Radius.M)
      .padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.snapshot.disabled)
      .opacity(this.snapshot.disabled ? 0.4 : 1)
      .backgroundColor(!this.snapshot.disabled && (this.hoveredRow === 'row-' + entry.row.id ||
        (this.keyboard && this.visibleRows[this.highlighted]?.row.id === entry.row.id)) ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilityDescription(entry.row.path).accessibilitySelected(entry.row.id === this.snapshot.selectedId)
      .onClick((): void => { this.choose(entry.row.id, entry, menu); })
      .onHover((hovered: boolean): void => { this.hoverRow('row-' + entry.row.id, hovered, menu); })
      .hoverEffect(HoverEffect.None)
  }

  // Menu.module.css:34-35,185-190. Measure actual labels, including the trailing check and path suffix.
  private workspaceMenuWidth(): number {
    const ui = this.getUIContext();
    let cap: number = 360;
    try {
      const name = ui.getWindowName();
      if (name) {
        const viewport = ui.px2vp(window.findWindow(name).getWindowProperties().windowRect.width);
        if (Number.isFinite(viewport) && viewport > 24) { cap = Math.min(cap, viewport - 24); }
      }
    } catch (_) {
      // A detaching popup may have no owner window. ArkUI still applies its viewport constraints.
    }
    const floor = this.showSearch() ? 216 : 144;
    if (cap <= floor) { return cap; }
    if (this.rowWidths === undefined || this.measuredRevision !== this.entriesRevision) {
      this.measuredRevision = this.entriesRevision;
      this.rowWidths = new Map<string, number>();
    }
    let width: number = floor;
    try {
      const measure = ui.getMeasureUtils();
      const textWidth = (text: string): number => {
        const value = ui.px2vp(measure.measureText({ textContent: text, fontSize: Fs.COMPACT }));
        return Number.isFinite(value) ? Math.ceil(value) : 0;
      };
      // Outer padding 4×2, row padding 8×2, icon 14 + gap 6.
      if (this.addVisible()) { width = Math.max(width, 44 + textWidth(this.labels().addWorkspace)); }
      if (!this.snapshot.ready) { width = Math.max(width, 24 + textWidth(this.labels().loading)); }
      else if (this.visibleRows.length === 0 && !this.searchPending) {
        width = Math.max(width, 24 + textWidth(this.labels().noResults));
      }
      for (const entry of this.visibleRows) {
        if (width >= cap) { break; }
        let label = this.rowWidths.get(entry.row.id);
        if (label === undefined) {
          label = textWidth(entry.row.title) + (entry.suffix ? 4 + textWidth(entry.suffix) : 0);
          this.rowWidths.set(entry.row.id, label);
        }
        width = Math.max(width, 44 + label + (this.snapshot.selectedId === entry.row.id ? 20 : 0));
      }
    } catch (_) {
      return Math.min(cap, floor);
    }
    return Math.min(cap, width);
  }

  @Builder
  private Popup(menu: number) {
    Column() {
      if (this.showSearch()) {
        // WorkspacePicker does not supply SearchField.clearLabel, so no clear action is shown.
        Row({ space: 6 }) {
          Image($r('app.media.dsh_workspace_search_outline')).width(14).height(14).supportSvg2(true)
            .colorFilter($r('app.color.desktop_menu_icon')).draggable(false).accessibilityLevel('no')
          TextInput({ text: this.query, placeholder: this.labels().search })
            .key('desktopWorkspacePickerSearch').id('desktopWorkspacePickerSearch')
            .accessibilityText(this.labels().search)
            .height(ROW_HEIGHT).layoutWeight(1).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)
            .padding(0).borderRadius(0).backgroundColor(Color.Transparent) // token-exempt: SearchField 仅有下划线，清除系统输入框圆角
            .fontColor($r('app.color.desktop_surface_label_primary'))
            .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
            .hoverEffect(HoverEffect.None)
            .onChange((query: string): void => { this.changeQuery(query, menu); })
            .onKeyPreIme((event: KeyEvent): boolean => this.popupKey(event, menu, true))
            .onSubmit((): void => { this.submit(menu); })
        }.width('100%').height(ROW_HEIGHT + 3.5).alignItems(VerticalAlign.Center)
          .padding({ left: 8, right: 8, bottom: 3 }).margin({ bottom: 3 })
          .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
          .backgroundColor(Color.Transparent)
      }
      if (!this.snapshot.ready) {
        Text(this.labels().loading).key('desktopWorkspacePickerLoading').id('desktopWorkspacePickerLoading')
          .focusable(true).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).height(ROW_HEIGHT).padding({ left: 8, right: 8 })
            .fontColor($r('app.color.desktop_surface_label_secondary'))
      } else if (!this.searchPending) {
        if (this.visibleRows.length > 0) {
          List({ scroller: this.scroller }) {
            ForEach(this.visibleRows, (entry: DesktopWorkspacePickerEntry): void => {
              ListItem() { this.WorkspaceRow(entry, menu) }
            }, (entry: DesktopWorkspacePickerEntry): string => this.entriesRevision + ':' + entry.row.id)
          }.width('100%').height(Math.min(VISIBLE_WORKSPACE_ROWS, this.visibleRows.length) * ROW_HEIGHT)
          .fadingEdge(true)
            .scrollBar(BarState.Auto)
        } else if (this.snapshot.rows.length > 0) {
          Text(this.labels().noResults).key('desktopWorkspacePickerEmpty')
            .fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).height(ROW_HEIGHT).padding({ left: 8, right: 8 })
            .fontColor($r('app.color.desktop_surface_label_secondary'))
        }
      }
      if (this.addVisible()) {
        if (this.snapshot.ready) {
          // Menu.module.css:164-170 `.footer` border-top 横跨列表内容宽，无行间 `.separator` 的左右 8vp 内缩。
          Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
            .margin({ top: 3, bottom: 3 })
        }
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Image($r('app.media.dsh_reference_menu_plus')).width(14).height(14).supportSvg2(true)
              .colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
            Text(this.labels().addWorkspace).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).layoutWeight(1)
              .fontColor($r('app.color.desktop_surface_label_primary'))
          }.width('100%')
        }.key('desktopWorkspacePickerAdd').id('desktopWorkspacePickerAdd')
          .height(ROW_HEIGHT).width('100%').padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox())
          .opacity(this.snapshot.disabled ? 0.4 : 1)
          .backgroundColor(!this.snapshot.disabled && (this.hoveredRow === 'add' ||
            (this.keyboard && this.highlighted === this.visibleRows.length)) ?
            $r('app.color.desktop_surface_hover') : Color.Transparent)
          .enabled(!this.snapshot.disabled).onClick((): void => { this.add(menu); })
          .onKeyPreIme((event: KeyEvent): boolean => this.activateAddFromKey(event, menu))
          .onHover((hovered: boolean): void => { this.hoverRow('add', hovered, menu); })
          .hoverEffect(HoverEffect.None).borderRadius(Radius.M)
      }
    }.key('desktopWorkspacePickerPopup').width(this.workspaceMenuWidth()).padding(4).alignItems(HorizontalAlign.Start)
      .onAppear((): void => {
        if (!this.ownsMenu(menu) || !this.keyboard) { return; }
        if (!this.snapshot.ready) { this.focus(this.snapshot.loading ? 'desktopWorkspacePickerAdd' : 'desktopWorkspacePickerLoading'); }
        else if (this.showSearch()) { this.focus('desktopWorkspacePickerSearch'); }
        else { this.focusHighlighted(); }
      })
      .onKeyEvent((event: KeyEvent): boolean => this.popupKey(event, menu))
  }

  @Builder
  private LandingTrigger() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: WORKSPACE_PICKER_GAP }) {
        Image(this.snapshot.selectedId ? $r('app.media.dsh_sidebar_folder_open') : $r('app.media.dsh_reference_folder'))
          .width(16).height(16).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
        Text(this.caption()).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary')).flexShrink(1)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_caption'))
          .accessibilityLevel('no')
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
        if (!this.opensMenu(event)) { return this.popupKey(event, this.menuSerial); }
        this.requestOpen(true);
        return true;
      })
      .bindPopup(this.opened, { builder: this.Popup(this.menuSerial), placement: Placement.BottomLeft,
        focusable: true, mask: false, enableArrow: false, targetSpace: 4, radius: Radius.L,
        systemMaterial: this.popupMaterial,
        popupColor: this.popupMaterial === undefined ? $r('app.color.desktop_surface_menu_fill') : Color.Transparent,
        onStateChange: this.menuStateHandler(this.menuSerial) }).hoverEffect(HoverEffect.None)
  }

  private opensMenu(event: KeyEvent): boolean {
    return !this.opened && event.type === KeyType.Down && (event.keyCode === KeyCode.KEYCODE_ENTER ||
      event.keyCode === KeyCode.KEYCODE_SPACE || event.keyCode === KeyCode.KEYCODE_DPAD_DOWN);
  }

  // ImportSessions.module.css .workspaceButton uses the same elevated fill and floating hover as New Session.
  @Builder
  private ImportTrigger() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 8 }) {
        Image($r('app.media.dsh_reference_folder')).width(16).height(16).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
        Text(this.importCaption()).layoutWeight(1).textAlign(TextAlign.Start)
          .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_TABLE_LINE).fontColor($r('app.color.desktop_surface_label_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_secondary')).accessibilityLevel('no')
      }.width('100%')
    }.key('desktopImportWorkspacePicker').id('desktopImportWorkspacePicker')
      .width('100%').height(36).fontSize(Fs.SECONDARY).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
      .borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l3'))
      .systemMaterial(controlMaterial()).focusOnTouch(false).focusBox(desktopFocusBox()).stateEffect(false)
      .backgroundColor(this.hovered && this.canOpen() ?
        $r('app.color.desktop_surface_hover_solid') : $r('app.color.desktop_sidebar_new_session_fill'))
      .enabled(this.canOpen()).accessibilitySelected(this.opened)
      .accessibilityText($r('app.string.desktop_chat_import_workspace')).accessibilityDescription(this.importDescription())
      .onClick((event: ClickEvent): void => { this.requestOpen(event.source !== SourceType.TouchScreen); })
      .onHover((hovered: boolean): void => { this.hovered = hovered && this.canOpen(); })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (!this.opensMenu(event)) { return this.popupKey(event, this.menuSerial); }
        this.requestOpen(true);
        return true;
      })
      .bindPopup(this.opened, { builder: this.Popup(this.menuSerial), placement: Placement.BottomLeft,
        focusable: true, mask: false, enableArrow: false, targetSpace: 4, radius: Radius.L,
        systemMaterial: this.popupMaterial,
        popupColor: this.popupMaterial === undefined ? $r('app.color.desktop_surface_menu_fill') : Color.Transparent,
        onStateChange: this.menuStateHandler(this.menuSerial) }).hoverEffect(HoverEffect.None)
  }

  private importDescription(): string {
    const caption = this.importCaption();
    if (typeof caption === 'string') { return caption; }
    try { return this.getUIContext().getHostContext()?.resourceManager.getStringSync(caption.id) ?? this.labels().chooseWorkspace; }
    catch (_) { return this.labels().chooseWorkspace; }
  }

  private importCaption(): ResourceStr {
    return this.snapshot.selectedId && this.selectedTitle ? this.selectedTitle :
      $r('app.string.desktop_chat_import_choose_workspace');
  }

  build() {
    if (this.importField) { this.ImportTrigger() }
    else { this.LandingTrigger() }
  }
}
