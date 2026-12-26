import { KeyCode } from '@kit.InputKit';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_HAIRLINE_BORDER, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { Fs, Radius } from 'appstate';

/** 插件管理主页的顶层页签：id 是调用方映射后的本地键，label 走多语资源或 R289 目录标题。 */
export interface DesktopPluginPageTab {
  id: string;
  label: ResourceStr;
}

/** 顶部分段条 `size="sm"` 的原版几何：轨道高 34（2 + 30 + 2）、外圆角 calc(md 12 + inset 2)=14。 */
const PAGE_TAB_TRACK_HEIGHT: number = 34; // token-exempt: WebUI SegmentedTabs.module.css:12-13,54（sm 高 30 + 内距 2*2）
const PAGE_TAB_HEIGHT: number = 30; // token-exempt: WebUI SegmentedTabs.module.css:57（sm 高 30）
const PAGE_TAB_INSET: number = 2; // token-exempt: WebUI SegmentedTabs.module.css:52（sm 内距 2）
const PAGE_TAB_TRACK_RADIUS: number = 14; // token-exempt: WebUI SegmentedTabs.module.css:54（calc(radius-md 12 + inset 2)）
const PAGE_TAB_PADDING_X: number = 12; // token-exempt: WebUI SegmentedTabs.module.css:26（左右 12）
/** 原版 `.pageTabList{width:fit-content;min-width:240px}` 的最小轨道宽。 */
const PAGE_TAB_MIN_WIDTH: number = 240; // token-exempt: PluginManagerPage.module.css:1867-1870（min-width:240）
/** 原版容器断点 `@container plugin-page-bar (width < 372px)`：低于它取消 240 最小宽。 */
const PAGE_TAB_MIN_WIDTH_BREAKPOINT: number = 372; // token-exempt: PluginManagerPage.module.css:1915-1919

/**
 * 插件管理主页原版 `SegmentedTabs size="sm"` 的原生同构实现。
 *
 * - 单层按钮即选中块：直接读取 `isSelected(tab.id)` 决定选中背景 / 0.5 描边 / 字重与 tabIndex，
 *   不把 `selected` 布尔快照传进 ForEach 缓存，也不另起重复的 indicator 节点。
 * - 精确主题色：轨道 `composer_selector_fill`；选中块 `desktop_surface_layer3` + `desktop_hairline_l3`；
 *   选中与静态 hover 只把文字切到 `desktop_surface_label_primary`，常态 `desktop_surface_label_secondary`。
 * - 宽度按原版 `width:fit-content` 量标签内容（等宽列），容器 ≥372 时保底 240、<372 时保底 0；
 *   内容自然宽超过同行可用宽时由轨道内横向 Scroll 承载，长标签不压缩成空字。
 * - ForEach key 同时含 id 与当前标签文本，目录改名或切换语言后重建对应项；roving tabIndex 按 id 回查。
 */
@Component
export struct DesktopPluginPageTabs {
  @Prop @Watch('tabsChanged') tabs: DesktopPluginPageTab[] = [];
  @Prop @Watch('selectedIdChanged') selectedId: string = '';
  @Prop @Watch('tabsEnabledChanged') tabsEnabled: boolean = true;
  @Prop hoverPointer: boolean = false;
  /** 调用方给出的页签视口可用宽（已扣除同行菜单与间距）。 */
  @Prop @Watch('trackWidthChanged') trackWidth: number = PAGE_TAB_MIN_WIDTH;
  /** 原版 `plugin-page-bar` 容器宽，只用于 372px 的 min-width 断点；变化会改变轨道内容宽，需要重对齐。 */
  @Prop @Watch('containerWidthChanged') containerWidth: number = PAGE_TAB_MIN_WIDTH_BREAKPOINT;
  onSelect: (id: string) => void = (_id: string): void => {};
  @State private hoveredId: string = '';
  private readonly tabScroller: Scroller = new Scroller();
  private readonly labelWidths: Map<string, number> = new Map<string, number>();
  private tabsSigLast: string = '';

  aboutToDisappear(): void {
    this.hoveredId = '';
  }

  /** 忙态 / 禁用切换时清掉可能残留的 hover（禁用期间指针移开不一定再派发 onHover(false)）。 */
  private tabsEnabledChanged(): void {
    if (!this.tabsEnabled && this.hoveredId.length > 0) { this.hoveredId = ''; }
  }

  private tabKey(id: string): string {
    return 'desktopPluginPageTab-' + id;
  }

  private labelText(label: ResourceStr): string {
    if (typeof label === 'string') { return label; }
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(label.id) ?? '';
    } catch (_) {
      return '';
    }
  }

  /** 量当前字体下的标签宽；缓存按最终文本，目录改名 / 切语言自然换 key。 */
  private labelWidth(label: ResourceStr): number {
    const text = this.labelText(label);
    if (text.length === 0) { return 0; }
    const cached = this.labelWidths.get(text);
    if (cached !== undefined) { return cached; }
    let width = 0;
    try {
      const ui = this.getUIContext();
      width = ui.px2vp(ui.getMeasureUtils().measureText({
        textContent: text, fontSize: Fs.SECONDARY, fontWeight: 500
      }));
      if (!Number.isFinite(width) || width < 0) { width = 0; }
    } catch (_) {
      width = 0;
    }
    if (width === 0) { width = text.length * Fs.SECONDARY; }
    if (this.labelWidths.size < 128) { this.labelWidths.set(text, width); }
    return width;
  }

  /** 原版 grid `repeat(n,minmax(0,1fr))` + `width:fit-content`：每列取最宽标签，所有页签等宽。 */
  private preferredWidth(): number {
    const count = this.tabs.length;
    if (count <= 0) { return PAGE_TAB_MIN_WIDTH; }
    let widest = 0;
    for (let index = 0; index < count; index++) {
      widest = Math.max(widest, this.labelWidth(this.tabs[index].label));
    }
    const natural = Math.ceil(widest * count) + PAGE_TAB_PADDING_X * 2 * count + PAGE_TAB_INSET * 2;
    const minimum = this.containerWidth >= PAGE_TAB_MIN_WIDTH_BREAKPOINT ? PAGE_TAB_MIN_WIDTH : 0;
    return Math.max(minimum, natural);
  }

  private contentWidth(): number {
    return Math.max(1, this.preferredWidth());
  }

  private indexOfTab(id: string): number {
    for (let index = 0; index < this.tabs.length; index++) {
      if (this.tabs[index].id === id) { return index; }
    }
    return -1;
  }

  private isSelected(id: string): boolean {
    return id === this.selectedId;
  }

  private viewportWidth(): number {
    return Math.max(1, Math.min(this.trackWidth, this.contentWidth()));
  }

  private wrapIndex(index: number): number {
    const count = this.tabs.length;
    if (count <= 0) { return -1; }
    return ((index % count) + count) % count;
  }

  private labelColor(id: string): ResourceColor {
    const selected = this.isSelected(id);
    const hovered = this.hoverPointer && this.tabsEnabled && this.hoveredId === id;
    return selected || hovered ? $r('app.color.desktop_surface_label_primary') :
      $r('app.color.desktop_surface_label_secondary');
  }

  /** index 必须是已解析好的合法索引；负值 / 空表直接拒绝，绝不交给 wrapIndex 误选末项。 */
  private selectIndex(index: number): void {
    if (!this.tabsEnabled || this.tabs.length === 0 || index < 0 || index >= this.tabs.length) { return; }
    const target = this.tabs[index];
    if (target === undefined) { return; }
    this.onSelect(target.id);
  }

  /** 只接受当前真实存在的页签 id；未知 / 已移除 id（indexOfTab === -1）精确拒绝。 */
  private selectTabId(id: string): void {
    if (!this.tabsEnabled) { return; }
    const index = this.indexOfTab(id);
    if (index < 0) { return; }
    this.selectIndex(index);
  }

  /** 仅键盘切换回焦目标页签；指针点击走 selectTabId，不主动抢焦点、不画键盘环。 */
  private moveSelectionByKey(index: number): void {
    if (!this.tabsEnabled || this.tabs.length === 0) { return; }
    const next = this.wrapIndex(index);
    if (next < 0) { return; }
    this.selectIndex(next);
    const target = this.tabs[next];
    if (target === undefined) { return; }
    try {
      this.getUIContext().getFocusController().requestFocus(this.tabKey(target.id));
    } catch (_) {}
  }

  private onTabKey(event: KeyEvent, id: string): boolean {
    if (!this.tabsEnabled || event.type !== KeyType.Down) { return false; }
    const index = this.indexOfTab(id);
    if (index < 0) { return false; }
    const key = event.keyCode;
    if (key === KeyCode.KEYCODE_DPAD_LEFT) {
      event.stopPropagation();
      this.moveSelectionByKey(index - 1);
      return true;
    }
    if (key === KeyCode.KEYCODE_DPAD_RIGHT) {
      event.stopPropagation();
      this.moveSelectionByKey(index + 1);
      return true;
    }
    if (key === KeyCode.KEYCODE_MOVE_HOME) {
      event.stopPropagation();
      this.moveSelectionByKey(0);
      return true;
    }
    if (key === KeyCode.KEYCODE_MOVE_END) {
      event.stopPropagation();
      this.moveSelectionByKey(this.tabs.length - 1);
      return true;
    }
    return false;
  }

  private selectedIdChanged(): void {
    this.scrollSelectedIntoView();
  }

  private trackWidthChanged(): void {
    this.scrollSelectedIntoView();
  }

  private containerWidthChanged(): void {
    this.scrollSelectedIntoView();
  }

  private tabItemKey(tab: DesktopPluginPageTab): string {
    // ForEach 只在 key 变化时重建项：把已解析标签并入 key，目录改名 / 语言切换才会刷新文字。
    const label = this.labelText(tab.label);
    return String(tab.id.length) + ':' + tab.id + ':' + label;
  }

  private tabsSignature(): string {
    let signature = '';
    for (let index = 0; index < this.tabs.length; index++) {
      signature += this.tabItemKey(this.tabs[index]) + '\u0000';
    }
    return signature;
  }

  private tabsChanged(): void {
    // 父组件每次重渲染都会传入新的 tabs 数组（内容常未变）；仅在页签或标签文本真正变化时重对齐滚动。
    const signature = this.tabsSignature();
    if (signature === this.tabsSigLast) { return; }
    this.tabsSigLast = signature;
    if (this.indexOfTab(this.selectedId) < 0) {
      try {
        this.tabScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false });
      } catch (_) {}
      return;
    }
    this.scrollSelectedIntoView();
  }

  private currentScrollX(): number {
    try {
      const x: number = this.tabScroller.currentOffset().xOffset;
      if (Number.isFinite(x)) { return Math.max(0, x); }
    } catch (_) {}
    return 0;
  }

  /**
   * 单个页签槽位的无动效对齐目标（纯几何，门禁直接抽取回放）：
   * 已完整可见时保持当前偏移；被裁切时只做最小位移——偏左贴齐页签起点，偏右贴齐页签终点；
   * 页签比视口宽（长标签）时贴齐起点，其余部分仍可由轨道横向滚动到达；结果夹在 [0, maxOffset]。
   */
  private tabScrollOffset(index: number, count: number, content: number, viewport: number, current: number): number {
    const maxOffset = Math.max(0, content - viewport);
    const kept = Math.max(0, Math.min(maxOffset, current));
    if (count <= 0 || index < 0 || index >= count) { return kept; }
    const slot = content / count;
    const start = index * slot;
    const end = start + slot;
    let target = current;
    if (end - start >= viewport || start < current) {
      target = start;
    } else if (end > current + viewport) {
      target = end - viewport;
    }
    return Math.max(0, Math.min(maxOffset, target));
  }

  /** 选中 / 宽度 / 首次出现时无动效对齐：已完整可见不跳动，被裁切才最小位移。 */
  private scrollSelectedIntoView(): void {
    const count = this.tabs.length;
    if (count <= 0) { return; }
    const index = this.indexOfTab(this.selectedId);
    if (index < 0) { return; }
    const contentFull = this.contentWidth();
    const content = contentFull - PAGE_TAB_INSET * 2;
    const viewport = Math.max(1, Math.min(this.trackWidth, contentFull) - PAGE_TAB_INSET * 2);
    const current = this.currentScrollX();
    const offset = this.tabScrollOffset(index, count, content, viewport, current);
    if (Math.abs(offset - current) < 0.5) { return; }
    try {
      this.tabScroller.scrollTo({ xOffset: offset, yOffset: 0, animation: false });
    } catch (_) {}
  }

  @Builder
  private TabButton(tab: DesktopPluginPageTab) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Text(tab.label).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)
        .fontWeight(this.isSelected(tab.id) ? FontWeight.Medium : FontWeight.Normal)
        .fontColor(this.labelColor(tab.id)).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .key(this.tabKey(tab.id)).id(this.tabKey(tab.id))
    .layoutWeight(1).height(PAGE_TAB_HEIGHT).padding({ left: PAGE_TAB_PADDING_X, right: PAGE_TAB_PADDING_X })
    .fontSize(Fs.SECONDARY)
    // WebUI `.tab[aria-selected=true]` 透明底 + `.indicator` 的 layer3/0.5 border-l3：单层选中块，随状态直接刷新。
    .backgroundColor(this.isSelected(tab.id) ? $r('app.color.desktop_surface_layer3') : Color.Transparent)
    .border({
      width: this.isSelected(tab.id) ? DESKTOP_HAIRLINE_BORDER : 0,
      color: this.isSelected(tab.id) ? $r('app.color.desktop_hairline_l3') : Color.Transparent,
      radius: Radius.M
    })
    .enabled(this.tabsEnabled)
    .focusable(this.tabsEnabled).tabIndex(this.tabsEnabled && this.isSelected(tab.id) ? 0 : -1)
    .focusBox(desktopFocusBox()).focusOnTouch(false)
    .stateEffect(false).hoverEffect(HoverEffect.None)
    .accessibilitySelected(this.isSelected(tab.id))
    .onHover((isHover: boolean): void => {
      if (!this.tabsEnabled) {
        if (this.hoveredId === tab.id) { this.hoveredId = ''; }
        return;
      }
      if (isHover) { this.hoveredId = tab.id; }
      else if (this.hoveredId === tab.id) { this.hoveredId = ''; }
    })
    .onKeyEvent((event: KeyEvent): boolean => this.onTabKey(event, tab.id))
    .onClick((): void => { this.selectTabId(tab.id); })
  }

  build() {
    Column() {
      Scroll(this.tabScroller) {
        Row() {
          ForEach(this.tabs, (tab: DesktopPluginPageTab): void => {
            this.TabButton(tab)
          }, (tab: DesktopPluginPageTab): string => this.tabItemKey(tab))
        }
        .width(this.contentWidth() - PAGE_TAB_INSET * 2).height(PAGE_TAB_HEIGHT)
        .alignItems(VerticalAlign.Center)
        .onSizeChange((previous: SizeOptions, size: SizeOptions): void => {
          if (size.width !== previous.width) { this.scrollSelectedIntoView(); }
        })
      }
      .width('100%').height('100%')
      .scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).edgeEffect(EdgeEffect.None)
      .onSizeChange((previous: SizeOptions, size: SizeOptions): void => {
        if (size.width !== previous.width) { this.scrollSelectedIntoView(); }
      })
      .onAppear((): void => { this.scrollSelectedIntoView(); })
    }
    .key('desktopPluginPageTabs').id('desktopPluginPageTabs')
    .width(this.viewportWidth()).height(PAGE_TAB_TRACK_HEIGHT).padding(PAGE_TAB_INSET)
    .borderRadius(PAGE_TAB_TRACK_RADIUS)
    .backgroundColor($r('app.color.composer_selector_fill'))
    .accessibilityRole(AccessibilityRoleType.TAB_BAR)
    .accessibilityDescription($r('app.string.desktop_plugin_tabs_label'))
  }
}
