import { getArray, getRecord, getString } from 'connection';
import { desktopLocalizedText } from './DesktopHostActions';
import { DesktopPluginArtwork, desktopPluginIcon } from './DesktopPluginArtwork';
import { desktopWorktreeComponentSettingsId } from './DesktopPluginSettingsModel';
import { loadDesktopPluginComponentSearch } from './DesktopPluginComponentSearch';
import type { DesktopPluginComponentSearch, DesktopPluginComponentSearchKeys } from './DesktopPluginComponentSearch';
import { DesktopPluginEntrySwitch, desktopPluginEntryStatus } from './DesktopPluginEntrySwitch';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { Fs, Radius } from 'appstate';
import resourceManager from '@ohos.resourceManager';

export interface DesktopPluginComponent {
  rowId: string;
  entryId: string;
  module: string;
  title: string;
  description: string;
  artwork: string;
  searchTitles?: string[];
  searchDescriptions?: string[];
  /** Host metadata diagnostic (`meta.error`), shown without changing management permissions. */
  metaError?: string;
}

export interface DesktopPluginComponentView {
  component: DesktopPluginComponent;
  /** WebUI `RowsSection`：外层 `pkg.enabled` 时每行都渲染开关（含被 Host 锁定的条目）。 */
  showToggle: boolean;
  /** WebUI `RowSwitch.locked`：`row.readOnlyReason !== undefined || row.entryId === undefined`；这里映射为可切换态。 */
  toggle: boolean;
  settings: boolean;
  enabled: boolean;
  phase: string;
  diagnostic: string;
  /** WebUI `RowSwitch` `title`：所在包被 Host 锁定时的本地化原因，空串表示未锁定。 */
  lockedReason: string;
}

function componentTextVariants(meta: Object | undefined, field: string): string[] {
  const literal = getString(meta, field);
  if (literal !== undefined) { return literal ? [literal] : []; }
  const message = getRecord(meta, field);
  if (message === undefined) { return []; }
  return Object.keys(message).map((locale: string): string => getString(message, locale) ?? '')
    .filter((text: string): boolean => text.length > 0);
}

export function desktopPluginComponents(value: Object, locale: string = ''): DesktopPluginComponent[] {
  const rows: DesktopPluginComponent[] = [];
  const seen = new Set<string>();
  for (const row of getArray(value, 'rows') ?? []) {
    const rowId = getString(row, 'rowId') ?? '';
    if (!rowId || seen.has(rowId)) { continue; }
    seen.add(rowId);
    const meta = getRecord(row, 'meta');
    rows.push({ rowId: rowId, entryId: getString(row, 'entryId') ?? '', module: getString(row, 'moduleName') ?? '',
      title: desktopLocalizedText(meta, 'title', locale) || rowId,
      description: desktopLocalizedText(meta, 'description', locale),
      artwork: desktopPluginIcon(getString(meta, 'icon') ?? ''),
      searchTitles: componentTextVariants(meta, 'title'), searchDescriptions: componentTextVariants(meta, 'description'),
      metaError: getString(meta, 'error') ?? '' });
  }
  return rows;
}

function emptyComponentView(): DesktopPluginComponentView {
  return { component: { rowId: '', entryId: '', module: '', title: '', description: '', artwork: '' },
    showToggle: false, toggle: false, settings: false, enabled: false, phase: '', diagnostic: '', lockedReason: '' };
}

@Component
struct DesktopPluginBundleComponentRow {
  // The parent passes the live row looked up by id, so a keyed re-render never keeps the initial snapshot.
  @Prop @Watch('rowChanged') row: DesktopPluginComponentView = emptyComponentView();
  @Prop busy: boolean = false;
  /** WebUI `.row:last-child{border-bottom:none}`：最后一行不画发丝底边。 */
  @Prop last: boolean = false;
  @State private titleHovered: boolean = false;
  /** P-20：状态点与状态文案随行输入缓存，build 不再逐行重算。 */
  private rowDot: string = 'idle';
  private rowStatus: Resource = $r('app.string.desktop_plugin_runtime_idle');
  onSettings: (rowId: string) => void = (_rowId: string): void => {};
  onToggle: (entryId: string, enabled: boolean) => Promise<boolean | undefined> =
    (_entryId: string, _enabled: boolean): Promise<boolean | undefined> => Promise.resolve(undefined);

  aboutToAppear(): void {
    this.rowChanged();
  }

  private rowChanged(): void {
    this.rowDot = this.dotState();
    this.rowStatus = desktopPluginEntryStatus(this.row.enabled, this.row.phase);
  }

  /** WebUI `.rowId` / `.row[data-state='off'] .rowId`：primary，关闭态 secondary；data-state=failed 优先于 off。 */
  private titleColor(): Resource {
    if (this.row.phase === 'failed') { return $r('app.color.desktop_surface_label_primary'); }
    return this.row.enabled ? $r('app.color.desktop_surface_label_primary') :
      $r('app.color.desktop_surface_label_secondary');
  }

  /** WebUI `RowSwitch.locked`：空 entryId、只读/锁定或无 live（toggle=false）时开关禁用；不影响配置入口。 */
  private toggleAllowed(): boolean {
    return this.row.toggle && this.row.component.entryId !== '' && this.row.lockedReason === '';
  }

  /** 可写开关沿用 entryId 兼容旧 id；空/重复 entryId 等禁用态用独立前缀拼唯一 rowId，避免 controlId 冲突。 */
  private toggleControlId(): string {
    if (this.toggleAllowed()) { return 'desktopPluginEntryToggle-' + this.row.component.entryId; }
    return 'desktopPluginEntryToggleDisabled-' + this.row.component.rowId;
  }

  /** Fills one `%s` / `%1$s` placeholder from a raw string resource (see `countLabel`). */
  private fillTemplate(res: Resource, value: string): string {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    let raw: string = '';
    try {
      if (resources !== undefined) { raw = resources.getStringSync(res.id); }
    } catch (error) {
      return value;
    }
    if (raw.includes('%1$s')) { return raw.replace('%1$s', value); }
    if (raw.includes('%s')) { return raw.replace('%s', value); }
    return raw + value;
  }

  /**
   * WebUI `PluginManagerPage.tsx:183-189,281-284` `PHASE_STATES` / `rowDotState`：
   * 未启用或阶段空 → idle；active → done；failed → error；loading/unloading → ongoing；pending → idle。
   */
  private dotState(): string {
    if (!this.row.enabled || this.row.phase === '') { return 'idle'; }
    switch (this.row.phase) {
      case 'active': return 'done';
      case 'failed': return 'error';
      case 'loading':
      case 'unloading': return 'ongoing';
      default: return 'idle';
    }
  }

  /** WebUI `StateDot.tsx` + `StateDot.module.css:17-31`：done=success(10px 槽/6px 芯)、error=error、idle=state-idle(neutral)、ongoing=14px 进行中环。 */
  @Builder
  private StateDot() {
    if (this.rowDot === 'ongoing') {
      LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
    } else {
      Stack() {
        Circle().width(6).height(6).fill(this.rowDot === 'done' ?
          $r('app.color.desktop_state_success_primary') : this.rowDot === 'error' ?
            $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_todo_idle'))
      }.width(10).height(10).accessibilityLevel('no')
    }
  }

  build() {
    // WebUI `PluginManagerPage.tsx:342-376` + `PluginManagerPage.module.css:1691-1795`：
    // `.row{padding:12px 2px;border-bottom:0.5px border-l2}` 无底色；行内 gap 16；图标 40 描边盒；
    // 主列 gap 2（13.5/20/500 标题、11.5/16 tertiary 等宽 id/module）；状态在右侧 12.5/18；reason 在行下 4/0/0/56。
    Column() {
      Row({ space: 16 }) {
        Stack() {
          DesktopPluginArtwork({ icon: this.row.component.artwork, packageName: this.row.component.module, component: true,
            artworkSize: 30 })
        }.width(40).height(40).borderRadius(Radius.M)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .alignContent(Alignment.Center)
        Column({ space: 2 }) {
          // WebUI `PluginManagerPage.tsx:348-375` + `.rowOpen/.rowId/.rowOpenIcon`：有配置页时标题本身是入口
          // （标题 + 14px 右 chevron，gap 2；hover 标题下划线、chevron 由 tertiary 变 primary），不再有独立「配置」按钮。
          if (this.row.settings) {
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
              Row({ space: 2 }) {
                Text(this.row.component.title).fontSize(13.5).lineHeight(20) // token-exempt: WebUI .rowId 13.5/20
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.titleColor())
                  .decoration({ type: this.titleHovered ? TextDecorationType.Underline : TextDecorationType.None,
                    color: this.titleColor() })
                Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)
                  .colorFilter(this.titleHovered ? $r('app.color.desktop_surface_label_primary') :
                    $r('app.color.desktop_surface_label_tertiary'))
                  .draggable(false).accessibilityLevel('no')
              }.alignItems(VerticalAlign.Center)
            }.key(desktopWorktreeComponentSettingsId(this.row.component.rowId))
              .id(desktopWorktreeComponentSettingsId(this.row.component.rowId))
              .height(20).padding(0)
              // WebUI `PluginManagerPage.tsx:353`：`aria-label` = `configureRow`「配置 {name}」；配置入口独立于开关禁用。
              .accessibilityText($r('app.string.desktop_plugin_component_configure_row', this.row.component.title))
              .onHover((hovered: boolean): void => { this.titleHovered = hovered; })
              .onClick((): void => { this.onSettings(this.row.component.rowId); }).hoverEffect(HoverEffect.None)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
          } else {
            Text(this.row.component.title).fontSize(13.5).lineHeight(20) // token-exempt: WebUI .rowId 13.5/20
              .fontWeight(FontWeight.Medium)
              .fontColor(this.titleColor())
          }
          if (this.row.component.description !== '') {
            // WebUI `RowSection` 的 description 复用 `.rowModule`：11.5/16 等宽 tertiary。
            Text(this.row.component.description).key('desktopPluginComponentDescription-' + this.row.component.rowId)
              .fontSize(11.5).lineHeight(16).fontColor($r('app.color.desktop_surface_label_tertiary')) // token-exempt: WebUI .rowModule 11.5/16
              .fontFamily('monospace')
          }
          if (this.row.component.title !== this.row.component.rowId && this.row.component.rowId !== '') {
            Text(this.row.component.rowId).key('desktopPluginComponentRowId-' + this.row.component.rowId)
              .fontSize(11.5).lineHeight(16).fontColor($r('app.color.desktop_surface_label_tertiary')) // token-exempt: WebUI .rowModule 11.5/16 等宽
              .fontFamily('monospace')
          }
          if (this.row.component.module !== '' && this.row.component.title !== this.row.component.module) {
            Text(this.row.component.module).key('desktopPluginComponentModule-' + this.row.component.rowId)
              .fontSize(11.5).lineHeight(16).fontColor($r('app.color.desktop_surface_label_tertiary')) // token-exempt: WebUI .rowModule 11.5/16 等宽
              .fontFamily('monospace')
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        // WebUI `.rowState{display:inline-flex;gap:6px;font-size:12.5px;line-height:18px}` + StateDot。
        Row({ space: 6 }) {
          this.StateDot()
          Text(this.rowStatus)
            .key('desktopPluginComponentState-' + this.row.component.rowId).fontSize(12.5).lineHeight(18) // token-exempt: WebUI .rowState 12.5/18
            .fontColor(this.row.phase === 'failed' ?
              $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_surface_label_secondary'))
        }.alignItems(VerticalAlign.Center).flexShrink(0)
        if (this.row.showToggle) {
          DesktopPluginEntrySwitch({
            entryId: this.row.component.entryId,
            title: this.row.component.title,
            controlId: this.toggleControlId(),
            hostEnabled: this.row.enabled,
            togglable: this.toggleAllowed(),
            busy: this.busy,
            lockedReason: this.row.lockedReason,
            onToggle: (id: string, enabled: boolean): Promise<boolean | undefined> =>
              this.toggleAllowed() ? this.onToggle(id, enabled) : Promise.resolve(undefined)
          })
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      if ((this.row.component.metaError ?? '') !== '') {
        // WebUI `.reason{margin:4px 0 0 56px;font-size:12px;line-height:18px;color:state-error-primary}`。
        Text(this.fillTemplate($r('app.string.desktop_plugin_component_metadata_error'), this.row.component.metaError ?? ''))
          .key('desktopPluginComponentMetaError-' + this.row.component.rowId).width('100%')
          .fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_state_error_primary')) // token-exempt: WebUI .reason 12/18
          .margin({ left: 56, top: 4 })
          .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
      }
      if (this.row.diagnostic !== '') {
        Text(this.fillTemplate($r('app.string.desktop_plugin_component_runtime_error'), this.row.diagnostic))
          .key('desktopPluginComponentDiagnostic-' + this.row.component.rowId)
          .width('100%').fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('app.color.desktop_state_error_primary')) // token-exempt: WebUI .reason 12/18
          .margin({ left: 56, top: 4 })
          .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
      }
    }.key('desktopPluginComponent-' + this.row.component.rowId).width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: 2, right: 2, top: 12, bottom: 12 })
      .border({ width: { bottom: this.last ? 0 : 0.5 }, color: $r('app.color.desktop_hairline_l2') })
  }
}

@Component
export struct DesktopPluginBundleComponents {
  @Prop @Watch('indexChanged') rows: DesktopPluginComponentView[] = [];
  @Prop busy: boolean = false;
  onSettings: (rowId: string) => void = (_rowId: string): void => {};
  onToggle: (entryId: string, enabled: boolean) => Promise<boolean | undefined> =
    (_entryId: string, _enabled: boolean): Promise<boolean | undefined> => Promise.resolve(undefined);
  @State private query: string = '';
  @State private searchFocused: boolean = false;
  @State private shownRows: DesktopPluginComponentView[] = [];
  @State private searchPending: boolean = false;
  @State private searchFailed: boolean = false;
  private searchIndex?: DesktopPluginComponentSearch;
  private searchRevision: number = 0;
  private searchSignature: string = '';

  aboutToAppear(): void { this.indexChanged(); }
  aboutToDisappear(): void {
    this.searchRevision++;
    this.searchIndex = undefined;
    this.searchSignature = '';
  }

  // Only the ordered row ids and searchable fields change index membership or order. Runtime state
  // (enabled/phase/diagnostic/toggle/settings) is read live by the row child, so it needs no rebuild.
  private searchKeys(): DesktopPluginComponentSearchKeys[] {
    return this.rows.map((row: DesktopPluginComponentView): DesktopPluginComponentSearchKeys => ({
      fuzzy: [row.component.rowId, row.component.module, ...(row.component.searchTitles ?? [row.component.title])],
      substring: row.component.searchDescriptions ?? [row.component.description]
    }));
  }

  private indexChanged(): void {
    const key = JSON.stringify(this.searchKeys());
    if (key === this.searchSignature) { return; }
    this.searchSignature = key;
    this.searchIndex = undefined;
    this.updateSearch();
  }

  private queryChanged(value: string): void {
    if (this.query === value) { return; }
    this.query = value;
    this.updateSearch();
  }

  private updateSearch(): void {
    const revision = ++this.searchRevision;
    this.searchFailed = false;
    if (!this.query.trim()) {
      this.shownRows = this.rows;
      this.searchPending = false;
    } else if (this.searchIndex !== undefined) {
      this.showMatches(this.searchIndex);
    } else {
      this.shownRows = [];
      this.searchPending = true;
      this.prepareSearch(revision);
    }
  }

  private async prepareSearch(revision: number): Promise<void> {
    try {
      const factory = await loadDesktopPluginComponentSearch();
      if (revision !== this.searchRevision) { return; }
      const index = factory(this.searchKeys());
      this.searchIndex = index;
      this.showMatches(index);
    } catch (_) {
      if (revision === this.searchRevision) {
        this.searchPending = false;
        this.searchFailed = true;
      }
    }
  }

  private showMatches(index: DesktopPluginComponentSearch): void {
    const rows = this.rows;
    this.shownRows = index(this.query).map((position: number): DesktopPluginComponentView => rows[position]);
    this.searchPending = false;
  }

  // The ForEach only carries identity; always pass the newest row looked up by id to the stable child.
  private componentRow(rowId: string): DesktopPluginComponentView {
    return this.rows.find((item: DesktopPluginComponentView): boolean => item.component.rowId === rowId) ??
      emptyComponentView();
  }

  @Builder
  private ComponentRowItem(rowId: string, last: boolean) {
    DesktopPluginBundleComponentRow({
      row: this.componentRow(rowId), busy: this.busy, last: last,
      onSettings: (id: string): void => { this.onSettings(id); },
      onToggle: (entryId: string, enabled: boolean): Promise<boolean | undefined> => this.onToggle(entryId, enabled)
    })
  }

  // 计数文案模板带位置化占位（`%1$s`）。带参 getStringSync 在本机 API 26 上会走
  // ResourceManagerNapiCore::GetResource 抛错并把 UI 线程带走（实测进程 4s 内退出），
  // 所以这里只取无参原文，自己替换占位。
  private countLabel(resources: resourceManager.ResourceManager, res: Resource, value: number): string {
    let raw: string = '';
    try {
      raw = resources.getStringSync(res.id);
    } catch (error) {
      return '';
    }
    if (raw.includes('%1$s')) { return raw.replace('%1$s', String(value)); }
    if (raw.includes('%s')) { return raw.replace('%s', String(value)); }
    return raw;
  }

  private partsSummary(): string {
    const resources = this.getUIContext().getHostContext()?.resourceManager;
    if (resources === undefined) { return ''; }
    const running = this.rows.filter((row: DesktopPluginComponentView): boolean => row.enabled && row.phase === 'active').length;
    const off = this.rows.filter((row: DesktopPluginComponentView): boolean => !row.enabled).length;
    const failed = this.rows.filter((row: DesktopPluginComponentView): boolean => row.phase === 'failed').length;
    const labels: string[] = [];
    const add = (text: string): void => {
      if (text.length > 0) { labels.push(text); }
    };
    add(this.countLabel(resources, $r('app.string.desktop_plugin_component_count_total'), this.rows.length));
    if (running > 0) {
      add(this.countLabel(resources, $r('app.string.desktop_plugin_component_count_running'), running));
    }
    if (off > 0) { add(this.countLabel(resources, $r('app.string.desktop_plugin_component_count_off'), off)); }
    if (failed > 0) {
      add(this.countLabel(resources, $r('app.string.desktop_plugin_component_count_failed'), failed));
    }
    return labels.join(' · ');
  }

  build() {
    // WebUI `PluginManagerPage.tsx:302-382` + `PluginManagerPage.module.css:1611-1801`：
    // `.detailSection` gap 12；`.sectionHead` gap 10，标题 14/20/500，计数 12/18 secondary 紧随标题；
    // `.status` 13/20 tertiary；`.partsFilter` 200 宽、32 高（Input 原子）；`.rows` 行间无 gap，行内 hairline 分隔。
    Column() {
      Row({ space: 10 }) {
        Text($r('app.string.desktop_plugin_component_search_title')).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_surface_label_primary'))
        if (this.rows.length > 0) {
          Text(this.partsSummary()).key('desktopPluginComponentCounts').fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)
            .fontColor($r('app.color.desktop_surface_label_secondary'))
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      if (this.rows.length === 0) {
        Text($r('app.string.desktop_plugin_component_search_empty')).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontColor($r('app.color.desktop_surface_label_tertiary')).margin({ top: 12 })
      }
      if (this.rows.length > 10) {
        TextInput({ text: this.query, placeholder: $r('app.string.desktop_plugin_component_search_filter') })
          .key('desktopPluginComponentsFilter').width(200).height(32).padding({ left: 8, right: 8 })
          .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer1'))
          .fontSize(Fs.SECONDARY).fontColor($r('app.color.desktop_surface_label_primary'))
          .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
          .border({ width: 0.5, color: this.searchFocused ? $r('app.color.desktop_state_business_primary') :
            $r('app.color.desktop_hairline_l4') })
          .margin({ top: 12 })
          .accessibilityText($r('app.string.desktop_plugin_component_search_filter'))
          .onFocus((): void => { this.searchFocused = true; })
          .onBlur((): void => { this.searchFocused = false; })
          .onChange((value: string): void => { this.queryChanged(value); })
      }
      if (this.rows.length > 0 && this.searchFailed) {
        Text($r('app.string.desktop_plugin_component_search_error')).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontColor($r('app.color.desktop_surface_label_tertiary')).margin({ top: 12 })
      } else if (this.rows.length > 0 && !this.searchPending && this.shownRows.length === 0) {
        Text($r('app.string.desktop_plugin_component_search_no_matches')).key('desktopPluginComponentsNoMatches')
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)
          .fontColor($r('app.color.desktop_surface_label_tertiary')).margin({ top: 12 })
      }
      if (this.shownRows.length > 0) {
        Column() {
          ForEach(this.shownRows, (row: DesktopPluginComponentView, index: number): void => {
            this.ComponentRowItem(row.component.rowId, index === this.shownRows.length - 1)
          }, (row: DesktopPluginComponentView): string => row.component.rowId)
        }.width('100%').margin({ top: 12 })
      }
    }.key('desktopPluginBundleComponents').width('100%').alignItems(HorizontalAlign.Start)
  }
}
