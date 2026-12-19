import { KeyCode } from '@kit.InputKit';
import { Fs, Radius, Sp } from 'appstate';
import { getArray, getBoolean, getString, isRecord, RpcCancellation } from 'connection';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_PANEL, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';

interface RemoteFolder {
  name: string;
  path: string;
  hidden: boolean;
}

interface RemoteListing {
  path: string;
  home: string;
  crumbs: RemoteFolder[];
  entries: RemoteFolder[];
  truncated: boolean;
}

// Keep the remote platform's spelling. Never use local path resolution or a local filesystem API.
function remoteAbsolute(path: string): boolean {
  return path.length > 0 && path.length <= 8192 && !path.includes('\u0000') &&
    (path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(path));
}

function remoteFolderName(name: string): boolean {
  return name.trim().length > 0 && name !== '.' && name !== '..' &&
    !name.includes('/') && !name.includes('\\') && !name.includes('\u0000');
}

function remoteFolderRows(raw: Object, key: string): RemoteFolder[] | undefined {
  const items = getArray(raw, key);
  if (items === undefined) { return undefined; }
  const rows: RemoteFolder[] = [];
  for (const item of items) {
    const path = getString(item, 'path');
    const name = getString(item, 'name');
    const hidden = getBoolean(item, 'hidden');
    if (path === undefined || !remoteAbsolute(path) || name === undefined || !name || hidden === undefined) {
      return undefined;
    }
    rows.push({ name: name, path: path, hidden: hidden });
  }
  return rows;
}

function remoteListing(raw: Object | undefined): RemoteListing | undefined {
  if (raw === undefined || !isRecord(raw)) { return undefined; }
  const path = getString(raw, 'path');
  const home = getString(raw, 'home');
  const truncated = getBoolean(raw, 'truncated');
  if (path === undefined || home === undefined || !remoteAbsolute(path) || !remoteAbsolute(home) ||
    truncated === undefined) { return undefined; }
  const crumbs = remoteFolderRows(raw, 'crumbs');
  const entries = remoteFolderRows(raw, 'entries');
  if (entries === undefined || crumbs === undefined || !crumbs.length || crumbs[crumbs.length - 1].path !== path) {
    return undefined;
  }
  return { path: path, home: home, crumbs: crumbs, entries: entries, truncated: truncated };
}

/**
 * Mounted only by the landing picker's Add gesture on an explicit external owner connection.
 * directoryPicker/list is capability-checked by the Host. Only a successful listing can be adopted.
 */
@Component
export struct DesktopRemoteWorkspacePicker {
  host?: DesktopHostActions;
  current: () => boolean = (): boolean => false;
  close: () => void = (): void => {};
  adopt: (path: string) => Promise<boolean> = (): Promise<boolean> => Promise.resolve(false);
  private alive: boolean = false;
  private cancelRead?: RpcCancellation;
  private serial: number = 0;
  private readonly scroller: Scroller = new Scroller();
  @State private listing?: RemoteListing = undefined;
  @State private address: string = '';
  @State private busy: boolean = false;
  @State private problem?: Resource = undefined;
  @State private showHidden: boolean = false;
  @State private creating: boolean = false;
  @State private folder: string = '';
  @State private hovered: string = '';

  aboutToAppear(): void {
    this.alive = true;
    this.load();
  }

  aboutToDisappear(): void {
    this.retire();
  }

  private retire(): void {
    if (!this.alive) { return; }
    this.alive = false;
    this.serial++;
    this.cancelRead?.cancel();
    this.cancelRead = undefined;
    this.listing = undefined;
    this.address = '';
    this.folder = '';
    this.creating = false;
    this.busy = false;
    this.hovered = '';
    this.problem = undefined;
  }

  private dismiss(): void {
    this.retire();
    this.close();
  }

  private live(token: number): boolean {
    if (!this.alive || token !== this.serial) { return false; }
    if (this.current()) { return true; }
    this.dismiss();
    return false;
  }

  private async load(path?: string): Promise<void> {
    const host = this.host;
    if (this.busy || !this.live(this.serial) || host === undefined) { return; }
    if (path !== undefined && !remoteAbsolute(path)) {
      this.problem = $r('app.string.remote_workspace_bad_path');
      return;
    }
    const token: number = ++this.serial;
    this.hovered = '';
    this.busy = true;
    this.problem = undefined;
    const cancel = new RpcCancellation();
    this.cancelRead = cancel;
    try {
      const args: Record<string, Object | null> = path === undefined ? {} : { 'path': path };
      const result = await host.call('directoryPicker/list', args, 15000, 4 * 1024 * 1024, true, cancel);
      if (!this.live(token)) { return; }
      const listing = result.ok ? remoteListing(result.value) : undefined;
      if (listing === undefined) {
        this.problem = $r('app.string.remote_workspace_unavailable');
        return;
      }
      this.listing = listing;
      this.address = listing.path;
      this.hovered = '';
      this.scroller.scrollEdge(Edge.Top);
    } catch (_) {
      if (this.live(token)) { this.problem = $r('app.string.remote_workspace_unavailable'); }
    } finally {
      if (this.live(token)) { this.busy = false; this.cancelRead = undefined; }
    }
  }

  private canUseDirectory(): boolean {
    return !this.busy && this.listing !== undefined && this.address === this.listing.path;
  }

  private async createFolder(): Promise<void> {
    const host = this.host;
    const listing = this.listing;
    if (host === undefined || listing === undefined || !this.creating || !this.live(this.serial) ||
      !this.canUseDirectory() || !remoteFolderName(this.folder)) { return; }
    this.hovered = '';
    this.busy = true;
    this.problem = undefined;
    const token: number = ++this.serial;
    try {
      const args: Record<string, Object | null> = { 'path': listing.path, 'name': this.folder };
      const result = await host.call('directoryPicker/createDirectory', args, 15000, 65536, true);
      if (!this.live(token)) { return; }
      if (result.ok && typeof result.value === 'string' && remoteAbsolute(result.value)) {
        this.creating = false;
        this.busy = false;
        this.folder = '';
        this.address = result.value;
        await this.load(result.value);
      } else {
        this.problem = $r('app.string.remote_workspace_create_failed');
      }
    } catch (_) {
      if (this.live(token)) { this.problem = $r('app.string.remote_workspace_create_failed'); }
    } finally {
      if (this.live(token)) { this.busy = false; }
    }
  }

  private async open(): Promise<void> {
    const listing = this.listing;
    if (!this.live(this.serial) || !this.canUseDirectory() || this.creating || listing === undefined) { return; }
    const token: number = ++this.serial;
    this.hovered = '';
    this.busy = true;
    this.problem = undefined;
    try {
      const accepted = await this.adopt(listing.path);
      if (this.live(token) && !accepted) { this.problem = $r('app.string.remote_workspace_open_failed'); }
    } catch (_) {
      if (this.live(token)) { this.problem = $r('app.string.remote_workspace_open_failed'); }
    } finally {
      if (this.live(token)) { this.busy = false; }
    }
  }

  private hover(key: string, over: boolean): void {
    if (over) { this.hovered = key; }
    else if (this.hovered === key) { this.hovered = ''; }
  }

  private actionEnabled(key: string): boolean {
    if (key === 'remoteCancel') { return true; }
    if (this.busy) { return false; }
    if (key === 'remoteRetry') { return this.listing === undefined && this.problem !== undefined; }
    if (this.listing === undefined) { return false; }
    if (this.creating) {
      return key === 'remoteAbortCreate' ||
        (key === 'remoteCreate' && this.canUseDirectory() && remoteFolderName(this.folder));
    }
    if (key === 'remoteParent') { return this.listing.crumbs.length > 1; }
    if (key === 'remoteGo') { return this.address.length > 0; }
    if (key === 'remoteNew' || key === 'remoteOpen') { return this.canUseDirectory(); }
    return key === 'remoteHome' || key === 'remoteHidden';
  }

  private actionLabel(key: string): Resource {
    switch (key) {
      case 'remoteHidden':
        return this.showHidden ? $r('app.string.remote_workspace_hide') : $r('app.string.remote_workspace_show');
      case 'remoteOpen': return $r('app.string.remote_workspace_open');
      case 'remoteNew': return $r('app.string.remote_workspace_new');
      case 'remoteCreate': return $r('app.string.remote_workspace_create');
      case 'remoteRetry': return $r('app.string.desktop_common_retry');
      case 'remoteGo': return $r('app.string.remote_workspace_go');
      case 'remoteHome': return $r('app.string.remote_workspace_home');
      case 'remoteParent': return $r('app.string.remote_workspace_parent');
      default: return $r('app.string.remote_workspace_cancel');
    }
  }

  private actionPrimary(key: string): boolean {
    return key === 'remoteOpen' || key === 'remoteCreate';
  }

  private actionFill(key: string): ResourceColor {
    const hovered = this.hovered === key && this.actionEnabled(key);
    if (this.actionPrimary(key)) {
      return hovered ? $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill');
    }
    return hovered ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  // Only the stable action key crosses the Builder boundary. All mutable state is read here.
  @Builder
  private Action(key: string, run: () => void) {
    Button(this.actionLabel(key), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
      .id(key).height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY)
      .fontColor(this.actionPrimary(key) ? $r('app.color.desktop_surface_label_primary_foreground') :
        $r('app.color.desktop_surface_label_primary'))
      .border({ width: DESKTOP_HAIRLINE_BORDER, color: key === 'remoteNew' || key === 'remoteCancel' ||
        key === 'remoteAbortCreate' ? $r('app.color.desktop_hairline_l3') : Color.Transparent })
      .borderRadius(Radius.M).backgroundColor(this.actionFill(key))
      .opacity(this.actionEnabled(key) ? 1 : 0.4)
      .hoverEffect(HoverEffect.None).stateEffect(false).enabled(this.actionEnabled(key))
      .onHover((over: boolean): void => { this.hover(key, over && this.actionEnabled(key)); })
      .focusBox(desktopFocusBox()).focusOnTouch(false).defaultFocus(key === 'remoteCancel')
      .accessibilityText(this.actionLabel(key)).onClick((): void => {
        if (this.actionEnabled(key) && (key === 'remoteCancel' || this.live(this.serial))) { run(); }
      })
  }

  @Builder
  private FolderRow(row: RemoteFolder, index: number) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: Sp.XS }) {
        Image($r('app.media.dsh_file_folder')).width(16).height(16).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_secondary')).draggable(false).accessibilityLevel('no')
        Text(row.name).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('app.color.desktop_surface_label_tertiary')).draggable(false).accessibilityLevel('no')
      }.width('100%')
    }.width('100%').height(28).padding(Sp.XS).borderRadius(Radius.S).fontSize(Fs.COMPACT)
    .backgroundColor(!this.busy && !this.creating && this.hovered === 'dir' + index ? $r('app.color.desktop_surface_hover') : Color.Transparent)
    .hoverEffect(HoverEffect.None).stateEffect(false).enabled(!this.busy && !this.creating)
    .onHover((over: boolean): void => { this.hover('dir' + index, over); })
    .accessibilityText(row.name).focusBox(desktopFocusBox()).focusOnTouch(false)
    .onClick((): void => {
      if (!this.creating && this.listing?.entries[index]?.path === row.path) { this.load(row.path); }
    })
  }

  build() {
    Stack() {
      Column({ space: Sp.S }) {
        Row() {
          Text($r('app.string.remote_workspace_title')).fontSize(Fs.TITLE_S).fontWeight(FontWeight.Medium)
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          this.Action('remoteCancel', (): void => { this.dismiss(); })
        }.width('100%')
        if (this.listing !== undefined) {
          Row({ space: Sp.XS }) {
            this.Action('remoteHome', (): void => { this.load(this.listing?.home); })
            this.Action('remoteParent', (): void => {
                const crumbs = this.listing?.crumbs;
                if (crumbs !== undefined && crumbs.length > 1) { this.load(crumbs[crumbs.length - 2].path); }
              })
            TextInput({ text: this.address }).layoutWeight(1).height(36).enabled(!this.creating && !this.busy)
              .fontSize(Fs.COMPACT).borderRadius(Radius.M).enableAutoFill(false)
              .accessibilityText($r('app.string.remote_workspace_address'))
              .onChange((value: string): void => { this.address = value; })
              .onSubmit((): void => { this.load(this.address); })
            this.Action('remoteGo', (): void => { this.load(this.address); })
          }.width('100%')
        }
        if (this.problem !== undefined) {
          Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')).width('100%')
          if (this.listing === undefined && !this.busy) {
            this.Action('remoteRetry', (): void => { this.load(); })
          }
        }
        if (this.busy) {
          Text($r('app.string.desktop_experiment_loading')).fontSize(Fs.CAPTION).width('100%')
        }
        List({ scroller: this.scroller }) {
          if (this.listing !== undefined) {
            ForEach(this.listing.entries, (row: RemoteFolder, index: number) => {
              if (this.showHidden || !row.hidden) {
                ListItem() { this.FolderRow(row, index) }
              }
            }, (_row: RemoteFolder, index: number): string => this.serial + '-' + index)
          }
        }.layoutWeight(1).width('100%').scrollBar(BarState.Auto)
        if (this.creating) {
          Row({ space: Sp.XS }) {
            TextInput({ text: this.folder, placeholder: $r('app.string.remote_workspace_name') })
              .layoutWeight(1).height(36).enabled(!this.busy).enableAutoFill(false)
              .accessibilityText($r('app.string.remote_workspace_name'))
              .onChange((value: string): void => { this.folder = value; })
            this.Action('remoteAbortCreate', (): void => {
              this.creating = false; this.folder = ''; this.problem = undefined;
            })
            this.Action('remoteCreate', (): void => { this.createFolder(); })
          }.width('100%')
        } else if (this.listing !== undefined) {
          if (this.listing.truncated) {
            Text($r('app.string.remote_workspace_truncated')).width('100%').fontSize(Fs.CAPTION)
          }
          Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.End }) {
            this.Action('remoteHidden', (): void => { this.showHidden = !this.showHidden; })
            this.Action('remoteNew', (): void => {
              this.creating = true; this.problem = undefined;
            })
            this.Action('remoteOpen', (): void => { this.open(); })
          }.width('100%')
        }
      }.width('100%').height('100%').constraintSize({ maxWidth: 680, maxHeight: 500 })
      .padding({ left: 24, right: 14, top: 16, bottom: 16 }).borderRadius(DESKTOP_RADIUS_PANEL)
      .backgroundColor($r('app.color.desktop_surface_layer2'))
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r('app.string.remote_workspace_title'))
      .onKeyEvent((event: KeyEvent): boolean => {
        if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        if (this.creating && !this.busy) { this.creating = false; this.folder = ''; this.problem = undefined; }
        else { this.dismiss(); }
        event.stopPropagation();
        return true;
      })
    }.width('100%').height('100%').padding(16).backgroundColor($r('app.color.desktop_settings_mask'))
      .hitTestBehavior(HitTestMode.Default)
  }
}
