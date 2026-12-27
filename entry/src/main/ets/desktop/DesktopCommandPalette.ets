// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { ColorMetrics } from '@kit.ArkUI';
import type { DesktopReferenceCrumb } from './DesktopReferences';
import type { DesktopModelFailure } from './DesktopModelCatalog';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopPluginArtwork, desktopPluginArtworkKey } from './DesktopPluginArtwork';

/** 本文件局部排版常量：platform/appstate 无等值绝对行高与 8 号徽标 token，锁定原像素值。 */
const PALETTE_FONT_BADGE: number = 8;
const PALETTE_LINE_BADGE: number = 10;
const PALETTE_LINE_SKILL_GROUP: number = 15;
const PALETTE_LINE_POPUP_MICRO: number = 15;
const PALETTE_LINE_MICRO: number = 16;
const PALETTE_LINE_COMPACT: number = 20;
const PALETTE_LINE_CAPTION: number = 18;

/** 仅当命令菜单当前行已有明确激活底色时使用的透明焦点环；其余焦点状态必须保留可见焦点环。 */
let cachedActiveRowFocusBox: FocusBoxStyle | undefined = undefined;

function activeRowFocusBox(): FocusBoxStyle {
  if (cachedActiveRowFocusBox !== undefined) { return cachedActiveRowFocusBox; }
  const shared: FocusBoxStyle = desktopFocusBox();
  cachedActiveRowFocusBox = {
    strokeWidth: shared.strokeWidth,
    strokeColor: ColorMetrics.numeric(0x00000000),
    margin: shared.margin
  };
  return cachedActiveRowFocusBox;
}

export interface DesktopPaletteRow {
  id: string;
  title: ResourceStr;
  detail: ResourceStr;
  section: string;
  alias?: string;
  checked?: boolean;
  icon?: Resource;
  iconData?: string;
  drill?: boolean;
  userOnly?: boolean;
  groupLabel?: string;
  groupId?: string;
  badge?: ResourceStr;
  /** R205 P1.1：贡献行禁用态；禁用行不可点选、不承接高亮。 */
  disabled?: boolean;
}

@Component
export struct DesktopCommandPalette {
  @Prop @Watch('onPaletteRowsChanged') rows: DesktopPaletteRow[] = [];
  @Prop modelFailures: DesktopModelFailure[] = [];
  @Prop @Watch('onHighlightChanged') highlight: number = 0;
  /** 加号 launcher 模式标记；加号与斜杠输入已共用同一命令行，保留属性兼容外部调用。 */
  @Prop launcher: boolean = false;
  @Prop viewMode: string = '';
  @Prop @Watch('onCrumbsChanged') crumbs: DesktopReferenceCrumb[] = [];
  @Prop filter: string = '';
  @Prop loading: boolean = false;
  @Prop @Watch('syncErrorAnnouncement') error: string = '';
  @Prop @Watch('syncErrorAnnouncement') skillError: boolean = false;
  @Prop @Watch('onRiskPresetChanged') riskPreset: string = '';
  @Prop agreed: boolean = false;
  @State private riskCancelHovered: boolean = false;
  @State private riskConfirmHovered: boolean = false;
  @State private drillHovered: number = -1;
  /** 引用面包屑悬停项；原版 .crumb:hover 同时换交互底与主文字色，当前级除外。 */
  @State private crumbHovered: number = -1;
  /**
   * 宿主实测的输入卡正文宽度。ArkUI 弹层里的百分比按窗口约束解析，`width('100%')`
   * 会撑满窗口而不是贴合输入卡，所以宽度由宿主按 RichEditor 的 onAreaChange 结果传入。
   */
  @Prop hostWidth: number = 0;
  scroller: Scroller = new Scroller();
  onPick: (id: string) => void = (_id: string): void => {};
  onDrill: (id: string) => void = (_id: string): void => {};
  onCrumb: (text: string) => void = (_text: string): void => {};
  onFilter: (value: string) => void = (_value: string): void => {};
  onHighlight: (index: number) => void = (_index: number): void => {};
  onRetry: () => void = (): void => {};
  onModelsSettings: () => void = (): void => {};
  onBack: () => void = (): void => {};
  onAgree: (value: boolean) => void = (_value: boolean): void => {};
  onKey: (event: KeyEvent) => boolean = (_event: KeyEvent): boolean => false;
  private announcedError: string = '';
  private searchPreview: string = '';
  /** 面板挂载后首轮焦点调度定时器与轮次守卫：过期轮次的延时回调不得覆盖新一轮焦点。 */
  private focusTimer: number = -1;
  private focusRevision: number = 0;
  /** 方向键已交给父层，等待父层真正下发新的 highlight 后再移动焦点环。 */
  private keyboardFollowPending: boolean = false;
  /** 已钻取进入的父行 id 栈：左方向键 / Esc 返回时把焦点还原到实际打开的父行。 */
  private drillStack: string[] = [];
  private pendingRestoreRowId: string = '';
  private restoreTimer: number = -1;
  /** 最近一次主指针是触摸时为 true：行悬停高亮只响应桌面鼠标 / 触控板，触摸仅按点按触发。 */
  private pointerTouch: boolean = false;

  /** TextInput 的 previewText 表示 IME 正在组字；非空时保护候选键不被弹层消费。 */
  private onSearchChange(value: string, preview?: PreviewText): void {
    this.clearKeyboardFollow();
    const pending: string = preview !== undefined ? preview.value : '';
    this.searchPreview = pending;
    // 组字期间 value 含未定稿候选，此时回写外部 filter 会让受控 TextInput 重置文本。
    if (pending.length > 0) { return; }
    if (value !== this.filter) { this.onFilter(value); }
  }

  private searchGuard(keyCode: number): boolean {
    return keyCode === KeyCode.KEYCODE_ENTER || keyCode === KeyCode.KEYCODE_NUMPAD_ENTER ||
      keyCode === KeyCode.KEYCODE_TAB || keyCode === KeyCode.KEYCODE_ESCAPE ||
      keyCode === KeyCode.KEYCODE_DPAD_UP || keyCode === KeyCode.KEYCODE_DPAD_DOWN ||
      keyCode === KeyCode.KEYCODE_DPAD_LEFT || keyCode === KeyCode.KEYCODE_DPAD_RIGHT;
  }

  private onSearchKey(event: KeyEvent): boolean {
    if (this.searchPreview.length > 0 && this.searchGuard(event.keyCode)) { return false; }
    return this.onKey(event);
  }

  /** 行内按钮的焦点 key：与 OptionRow / ReferenceRow 上的 .key 一一对应。 */
  private rowFocusKey(index: number): string {
    if (this.viewMode === 'reference') { return 'desktopPaletteChoice-' + index; }
    const row: DesktopPaletteRow | undefined = this.rows[index];
    return row === undefined ? '' : 'desktopSlashOption-' + row.id;
  }

  /** 手持设备（手机 / 平板）：原版 PopupSelectView / ModelSelect 在移动端不自动聚焦搜索框，避免软键盘顶起。 */
  private handheldDevice(): boolean {
    const type: string = deviceInfo.deviceType;
    return type === 'phone' || type === 'tablet';
  }

  /** 子菜单初始行焦点：已勾选行优先，其次首个可用行（ModelSelect 移动端还原按钮焦点口径）。 */
  private initialRowFocusKey(): string {
    let first: string = '';
    for (let i = 0; i < this.rows.length; i++) {
      const row: DesktopPaletteRow = this.rows[i];
      if (row.disabled === true) { continue; }
      if (row.checked === true) { return this.rowFocusKey(i); }
      if (first.length === 0) { first = this.rowFocusKey(i); }
    }
    return first;
  }

  /**
   * 面板挂载或风险确认展开后的首个可聚焦控件：风险确认页落 acknowledgement 勾选框
   * （对齐原版 RiskConfirmation.tsx 的 modalAutofocus）；桌面 model/permission 落搜索框；
   * 手持设备落到已勾选 / 首行，不主动弹软键盘。
   */
  private firstFocusKey(): string {
    if (this.riskPreset) { return 'desktopPermissionRiskAck'; }
    if (this.viewMode === 'model' || this.viewMode === 'permission') {
      return this.handheldDevice() ? this.initialRowFocusKey() : 'desktopSlashSearch';
    }
    return this.rowFocusKey(0);
  }

  /** 模型 / 权限子页承载 PopupSelectView；其余视图保留原弹层与警告条口径。 */
  private popupSelectView(): boolean {
    return this.viewMode === 'model' || this.viewMode === 'permission';
  }

  /** R420 实测：PopupSelectView 11 号文案实际行盒 15，旧视图仍为 16。 */
  private microLineHeight(): number {
    return this.popupSelectView() ? PALETTE_LINE_POPUP_MICRO : PALETTE_LINE_MICRO;
  }

  private errorStripPadding(): Padding {
    if (this.popupSelectView()) {
      const popupPadding: Padding = { left: 7, right: 7, top: 5, bottom: 5 };
      return popupPadding;
    }
    const warningPadding: Padding = { left: 7, right: 7, top: 6, bottom: 6 };
    return warningPadding;
  }

  private errorStripRadius(): number {
    return this.popupSelectView() ? 0 : Radius.M;
  }

  private errorStripFill(): ResourceColor {
    return this.popupSelectView() ? Color.Transparent : $r('app.color.desktop_surface_hover_danger');
  }

  private retryHeight(): Length {
    return this.popupSelectView() ? 21 : 'auto';
  }

  private retryPadding(): Padding {
    if (this.popupSelectView()) {
      const popupPadding: Padding = { left: 7, right: 7, top: 2, bottom: 2 };
      return popupPadding;
    }
    const legacyPadding: Padding = { left: 0, right: 0, top: 0, bottom: 0 };
    return legacyPadding;
  }

  private retryFontWeight(): number {
    return this.popupSelectView() ? 400 : 600;
  }

  private retryFontColor(): ResourceColor {
    return this.popupSelectView() ? $r('app.color.desktop_surface_label_primary') :
      $r('app.color.desktop_state_error_primary');
  }

  private retryRadius(): number {
    return this.popupSelectView() ? Radius.S : Radius.M;
  }

  private retryBorder(): BorderOptions {
    if (this.popupSelectView()) {
      const popupBorder: BorderOptions = { width: 0.5, color: $r('app.color.desktop_hairline_l1') };
      return popupBorder;
    }
    const legacyBorder: BorderOptions = { width: 0 };
    return legacyBorder;
  }

  // R420 重试按钮 hover 已在错误条 Button 链显式写 HoverEffect.None（不再走条件 helper）。
  // 保留两行占位以维持后续代码行号不偏移。


  /**
   * 子菜单滚动区可用高度：MenuView(400) / PopupSelectView(320) 的卡片上限包含 4vp 内边距与
   * 搜索、面包屑、加载 / 错误等不可滚动头部，列表只拿剩余高度，总卡高不再越过设计上限。
   */
  private listMaxHeight(): number {
    const cap: number = this.viewMode === 'commands' || this.viewMode === 'reference' ? 400 : 320;
    let used: number = 8;
    if (this.viewMode === 'model' || this.viewMode === 'permission') { used += 31; }
    if (this.viewMode === 'reference' && this.crumbs.length > 0) { used += 30; }
    if (this.loading) { used += 28; }
    if (this.error || this.skillError) { used += this.popupSelectView() ? 31 : 28; }
    return Math.max(160, cap - used);
  }

  private clearFocusTimer(): void {
    if (this.focusTimer !== -1) { clearTimeout(this.focusTimer); }
    this.focusTimer = -1;
  }

  private clearRestoreTimer(): void {
    if (this.restoreTimer !== -1) { clearTimeout(this.restoreTimer); }
    this.restoreTimer = -1;
  }

  aboutToDisappear(): void {
    this.clearFocusTimer();
    this.clearRestoreTimer();
    this.pendingRestoreRowId = '';
    this.clearKeyboardFollow();
    this.crumbHovered = -1;
    this.drillHovered = -1;
  }

  /** 面包屑路径变化（含上级点击）后清掉悬停项，避免旧下标高亮新级。 */
  onCrumbsChanged(): void {
    this.clearKeyboardFollow();
    this.crumbHovered = -1;
    this.drillHovered = -1;
  }

  /** 桌面指针（鼠标 / 触控板）才允许的行悬停高亮；触摸只走点按选择。 */
  private hoverHighlightAllowed(): boolean {
    return !this.pointerTouch;
  }

  private notePaletteMouse(event: MouseEvent): void {
    if (event.source === SourceType.Mouse || event.sourceTool === SourceTool.MOUSE ||
      event.sourceTool === SourceTool.TOUCHPAD) {
      this.pointerTouch = false;
    }
  }

  /** 进入父行（文件夹 / 子菜单）：记录父行 id 供返回时还原焦点，再交给宿主切层。 */
  private drillRow(row: DesktopPaletteRow): void {
    if (row.disabled === true || row.drill !== true) { return; }
    this.clearRestoreTimer();
    this.clearKeyboardFollow();
    this.pendingRestoreRowId = '';
    this.drillHovered = -1;
    this.drillStack.push(row.id);
    this.onDrill(row.id);
  }

  /** 引用视图左方向键 / Esc 回上一级：只对真实有父级的层级生效，顶层仍交回宿主关闭。 */
  private backReferenceLevel(): void {
    if (this.viewMode !== 'reference' || this.crumbs.length < 2) { return; }
    const parentId: string = this.drillStack.length > 0 ? this.drillStack.pop() ?? '' : '';
    this.pendingRestoreRowId = parentId;
    this.onCrumb(this.crumbs[this.crumbs.length - 2].text);
    if (parentId.length > 0) { this.scheduleRestoreFocus(); }
  }

  private findRowIndex(id: string): number {
    for (let i = 0; i < this.rows.length; i++) {
      if (this.rows[i].id === id) { return i; }
    }
    return -1;
  }

  private focusPaletteRow(index: number): void {
    const target: string = this.rowFocusKey(index);
    if (target.length === 0) { return; }
    try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}
  }

  /** 返回后等父级行真正回到列表里，再把焦点放回当初打开子级的实际父行。 */
  private scheduleRestoreFocus(): void {
    const id: string = this.pendingRestoreRowId;
    if (id.length === 0) { return; }
    this.clearRestoreTimer();
    this.restoreTimer = setTimeout((): void => {
      this.restoreTimer = -1;
      if (this.pendingRestoreRowId !== id) { return; }
      this.pendingRestoreRowId = '';
      const index: number = this.findRowIndex(id);
      if (index >= 0) { this.focusPaletteRow(index); }
    }, 60);
  }

  private onPaletteRowsChanged(): void {
    this.clearKeyboardFollow();
    this.drillHovered = -1;
    if (this.pendingRestoreRowId.length === 0) { return; }
    this.scheduleRestoreFocus();
  }

  /** 风险确认展开 / 收起后重排首焦：展开落勾选框，回列表沿用原首焦口径。 */
  private onRiskPresetChanged(): void {
    this.schedulePanelFocus();
  }

  /**
   * 面板挂载 / 风险确认展开或收起后把焦点落到当前界面的首个可聚焦控件。
   * commands/reference 的筛选仍由输入卡承担，打开后保留输入卡焦点、不把焦点拉进面板；
   * model/permission 面板自带搜索框，落进搜索框；风险确认展开落 acknowledgement 勾选框。
   * 过期轮次 / 已卸载时不覆盖新一轮焦点，回列表也不保留过期确认焦点。
   */
  private schedulePanelFocus(): void {
    this.clearFocusTimer();
    this.clearKeyboardFollow();
    this.pointerTouch = false;
    const revision: number = ++this.focusRevision;
    if (!this.riskPreset && this.viewMode !== 'model' && this.viewMode !== 'permission') { return; }
    let timerId: number = -1;
    timerId = setTimeout((): void => {
      this.focusTimer = -1;
      if (this.focusRevision !== revision) { return; }
      const target: string = this.firstFocusKey();
      if (target.length === 0) { return; }
      try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}
    }, 0);
    this.focusTimer = timerId;
  }

  private clearKeyboardFollow(): void {
    this.keyboardFollowPending = false;
  }

  /**
   * 父层确认新的高亮后才移动焦点环；不在组件内按旧 highlight 推算目标。
   * 悬停、过滤、行集变化与外部聚焦会先清掉待定标记，避免把焦点抢到别处。
   */
  private onHighlightChanged(): void {
    if (!this.keyboardFollowPending) { return; }
    this.keyboardFollowPending = false;
    this.focusHighlightedRow();
  }

  /** 键盘导航后把焦点环跟随父层下发的高亮行；行不存在 / 禁用 / 非行导航视图时落空。 */
  private focusHighlightedRow(): void {
    if (this.viewMode === 'model' || this.viewMode === 'permission') { return; }
    const index: number = this.highlight;
    if (index < 0 || index >= this.rows.length) { return; }
    if (this.rows[index].disabled === true) { return; }
    const target: string = this.rowFocusKey(index);
    if (target.length === 0) { return; }
    try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}
  }

  /**
   * 容器级键盘兜底：行按钮持有焦点（或 Tab 进入面板）后，按键不再回落输入卡；
   * Tab / 方向键 / Enter / Escape 统一转交父级 paletteKey 动作，高亮与滚动仍由父级维护。
   * 组字保护沿用搜索框口径：IME 预编辑期间不消费受保护键。
   */
  private containerKey(event: KeyEvent): boolean {
    if (this.searchPreview.length > 0 && this.searchGuard(event.keyCode)) { return false; }
    if (event.type === KeyType.Down && !this.loading && this.viewMode === 'reference' &&
      this.crumbs.length >= 2 &&
      (event.keyCode === KeyCode.KEYCODE_DPAD_LEFT || event.keyCode === KeyCode.KEYCODE_ESCAPE)) {
      this.backReferenceLevel();
      return true;
    }
    if (event.type === KeyType.Down && !this.loading &&
      (this.viewMode === 'commands' || this.viewMode === 'reference')) {
      const row: DesktopPaletteRow | undefined = this.rows[this.highlight];
      const enterKey: boolean = event.keyCode === KeyCode.KEYCODE_ENTER ||
        event.keyCode === KeyCode.KEYCODE_NUMPAD_ENTER;
      const rightKey: boolean = event.keyCode === KeyCode.KEYCODE_DPAD_RIGHT;
      const forwardTabKey: boolean = event.keyCode === KeyCode.KEYCODE_TAB &&
        event.getModifierKeyState?.(['Shift']) !== true;
      if (row !== undefined && row.disabled === true && (enterKey || forwardTabKey)) { return true; }
      if (row !== undefined && row.disabled !== true) {
        // 原版参考菜单：Enter 定稿（目录按整个文件夹引用插入）；进入目录只走 Tab / 行尾箭头 / 右方向键。
        if (enterKey) {
          this.onPick(row.id);
          return true;
        }
        if (row.drill === true && rightKey) {
          this.drillRow(row);
          return true;
        }
      }
    }
    const followArrow: boolean = event.type === KeyType.Down &&
      (event.keyCode === KeyCode.KEYCODE_DPAD_UP || event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) &&
      (this.viewMode === 'commands' || this.viewMode === 'reference');
    if (followArrow) { this.keyboardFollowPending = true; }
    const consumed: boolean = this.onKey(event);
    if (!consumed) {
      if (followArrow) { this.clearKeyboardFollow(); }
      return false;
    }
    return true;
  }

  private modelFailureName(failure: DesktopModelFailure): ResourceStr {
    return failure.id === 'deepseek-account' ? $r('app.string.desktop_chat_model_account_provider') : failure.name;
  }

  private failureCache: DesktopModelFailure[] = [];
  private failureCacheInput: DesktopModelFailure[] | undefined = undefined;
  private failureCacheKey: string = '';

  private visibleModelFailures(): DesktopModelFailure[] {
    const key = this.viewMode + '|' + String(this.loading) + '|' + this.error + '|' + String(this.skillError) + '|' + this.filter;
    if (this.failureCacheInput === this.modelFailures && this.failureCacheKey === key) { return this.failureCache; }
    this.failureCacheInput = this.modelFailures;
    this.failureCacheKey = key;
    if (this.viewMode !== 'model' || this.loading || this.error || this.skillError) {
      this.failureCache = [];
      return this.failureCache;
    }
    const query = this.filter.trim().toLowerCase();
    if (query.length === 0) {
      this.failureCache = this.modelFailures;
      return this.failureCache;
    }
    this.failureCache = this.modelFailures.filter((failure: DesktopModelFailure): boolean => {
      return failure.id.toLowerCase().includes(query) || failure.name.toLowerCase().includes(query) ||
        failure.message.toLowerCase().includes(query);
    });
    return this.failureCache;
  }

  /** PopupSelectView.tsx:179 错误 `role="alert"`：面板内加载失败出现时播报一次。 */
  private syncErrorAnnouncement(): void {
    const message: ResourceStr = this.error ? this.error : this.skillError ? $r('app.string.desktop_skills_failed') : '';
    if (message === '') { this.announcedError = ''; return; }
    const key = typeof message === 'string' ? 'text:' + message : 'res:' + message.id;
    if (key === this.announcedError) { return; }
    this.announcedError = key;
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
    else { event.textResourceAnnouncedForAccessibility = message; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  /** ResourceStr 不能拼接，也不能直接判真；拼 key / 传 $r 参数前先收窄成 string。 */
  private textValue(value: ResourceStr): string {
    return typeof value === 'string' ? value : '';
  }

  /** detail 可能是 Resource（本地化说明）或 string（模型、权限、引用行）。 */
  private detailVisible(row: DesktopPaletteRow): boolean {
    const detail = row.detail;
    return typeof detail === 'string' ? detail.length > 0 : true;
  }

  /** section 只作为分组键，展示时按应用语言出词。 */
  private sectionText(section: string): ResourceStr {
    switch (section) {
      case 'session': return $r('app.string.desktop_palette_section_session');
      case 'file': return $r('app.string.desktop_palette_section_file');
      case 'add': return $r('app.string.desktop_palette_section_add');
      case 'command':
      case 'group': return $r('app.string.desktop_palette_section_command');
      case 'provider': return $r('app.string.desktop_native_plugin_surface_title');
      default: return $r('app.string.desktop_skills_label');
    }
  }

  /**
   * 命令菜单行焦点环：只有当前行已铺明确激活底色（commands 视图、当前 highlight、未禁用）才收起焦点环；
   * 焦点落在非高亮行（如悬停移走高亮）或其他视图时保留可见焦点环，避免键盘焦点不可见。
   */
  private optionFocusBox(row: DesktopPaletteRow, index: number): FocusBoxStyle {
    if (this.viewMode === 'commands' && this.highlight === index && row.disabled !== true) {
      return activeRowFocusBox();
    }
    return desktopFocusBox();
  }

  /** MenuView.module.css `.item`：命令行 34 高 / 6 8 内距；PopupSelectView.module.css `.row`：子菜单行 26 高 / 5 7 内距。 */
  private optionHeight(): number {
    return this.viewMode === 'commands' ? 34 : this.viewMode === 'model' || this.viewMode === 'permission' ? 26 : 28;
  }

  private optionPadding(): Padding {
    if (this.viewMode === 'commands') {
      const commandsPadding: Padding = { left: 8, right: 8, top: 6, bottom: 6 };
      return commandsPadding;
    }
    const menuPadding: Padding = { left: 7, right: 7, top: 5, bottom: 5 };
    return menuPadding;
  }

  /** 菜单别名紧邻标题且不带斜杠，兼容宿主旧值里的前导斜杠。 */
  private optionAlias(row: DesktopPaletteRow): string {
    const raw = row.alias;
    if (raw === undefined || raw.length === 0) { return ''; }
    return raw.startsWith('/') ? raw.substring(1) : raw;
  }

  private resourceKey(value: ResourceStr): string {
    return typeof value === 'string' ? 'text:' + value : 'res:' + value.id;
  }

  /** 可选行图标的稳定身份：加入 ForEach key，快照新增/更换图标时对应行重建，不残留旧图标。 */
  private iconKey(icon: Resource | undefined): string {
    return icon === undefined ? '' : 'icon:' + icon.moduleName + ':' + icon.id;
  }

  private badgeKey(badge: ResourceStr | undefined): string {
    if (badge === undefined) { return ''; }
    return this.resourceKey(badge);
  }

  @Builder
  private SectionHeading(section: string, index: number) {
    if (section === 'skill' || section === 'group') {
      // MenuView.module.css `.groupTitle`：padding 6px 8px、11/15、label-tertiary。
      Text(this.sectionText(section)).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_SKILL_GROUP).width('100%')
        .fontColor($r('app.color.desktop_surface_label_tertiary'))
        .padding({ left: 8, right: 8, top: 6, bottom: 6 })
    } else {
      // MenuView.module.css `.sectionTitle`：div 默认 content-box，min-height 23 + padding 5/2
      // 外盒实高 30（Edge 实测 rect 30）；11/16/500 label-tertiary；非首组 margin-top 3。
      Text(this.sectionText(section)).constraintSize({ minHeight: 30 }).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_MICRO)
        .fontWeight(500).width('100%').fontColor($r('app.color.desktop_surface_label_tertiary'))
        .padding({ left: 8, right: 8, top: 5, bottom: 2 }).margin({ top: index === 0 ? 0 : 3 })
    }
  }

  @Builder
  private ReferenceRow(row: DesktopPaletteRow, index: number) {
    Column() {
      if (index === 0 || this.rows[index - 1].section !== row.section) {
        this.SectionHeading(row.section, index)
      }
      Row() {
        // WebUI MenuView.module.css `.item`：min-height 34、padding 6px 8px、gap 6、13/20。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            if (row.icon !== undefined) {
              Image(row.icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
                .colorFilter($r('app.color.desktop_menu_icon'))
            }
            Text(row.title).fontSize(Fs.COMPACT).lineHeight(PALETTE_LINE_COMPACT)
              .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: '40%' })
            if (this.detailVisible(row)) {
              // WebUI `.itemDescription`：12/18 label-tertiary、右对齐、占余下宽度。
              Text(row.detail).fontSize(Fs.CAPTION).lineHeight(PALETTE_LINE_CAPTION)
                .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1).textAlign(TextAlign.End)
            }
            if (row.checked === true) {
              if (!this.detailVisible(row)) { Blank() }
              Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
                .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
            }
            if (row.drill === true && this.highlight === index && row.disabled !== true) {
              // MenuView.module.css `.trailing/.drillHintText/.drillHint`：激活行才显示 Tab 提示。
              if (!this.detailVisible(row)) { Blank() }
              Row({ space: 3 }) {
                Text($r('app.string.desktop_palette_drill_hint')).fontSize(Fs.CAPTION_XS).lineHeight(PALETTE_LINE_MICRO)
                  .fontColor($r('app.color.desktop_surface_label_caption')).maxLines(1)
                Text($r('app.string.desktop_palette_drill_key')).fontSize(Fs.CAPTION_XS).lineHeight(PALETTE_LINE_MICRO)
                  .fontColor($r('app.color.desktop_surface_label_caption'))
                  .padding({ left: 4, right: 4 }).borderRadius(DESKTOP_RADIUS_XS)
                  .backgroundColor($r('app.color.desktop_surface_hover'))
              }.flexShrink(0)
            }
          }.width('100%')
        }.key('desktopPaletteChoice-' + index).layoutWeight(1).height(34)
          .padding({ left: 8, right: row.drill === true ? 0 : 8, top: 6, bottom: 6 }).borderRadius(Radius.M)
          .focusOnTouch(false).focusable(true).focusBox(desktopFocusBox())
          .accessibilitySelected(this.highlight === index && row.disabled !== true)
          .hoverEffect(HoverEffect.None)
          .onHover((hovered: boolean): void => {
            if (hovered) { this.clearKeyboardFollow(); }
            if (hovered && this.hoverHighlightAllowed() && this.highlight !== index && row.disabled !== true) {
              this.onHighlight(index);
            }
          })
          // 真实焦点落到某行（Tab / 点击）时高亮跟随该行，Enter 只激活当前焦点所在行，不误伤旧高亮。
          .onFocus((): void => {
            this.clearKeyboardFollow();
            if (this.highlight !== index && row.disabled !== true) { this.onHighlight(index); }
          })
          .onClick((): void => { this.onPick(row.id); }).fontSize(Fs.SECONDARY)
        if (row.drill === true) {
          // MenuView.module.css `.drill`：18×18、radius-xs、menu-icon，悬停 interactive-bg-hover + label-primary。
          Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
              .colorFilter(this.drillHovered === index ? $r('app.color.desktop_surface_label_primary') :
                $r('app.color.desktop_menu_icon')).accessibilityLevel('no')
          }.key('desktopReferenceDrill-' + index).width(18).height(18).padding(0).margin({ left: 3, right: 8 })
            .borderRadius(DESKTOP_RADIUS_XS).focusOnTouch(false).focusBox(desktopFocusBox())
            .accessibilityText($r('app.string.desktop_palette_open_folder', this.textValue(row.title)))
            .backgroundColor(this.drillHovered === index ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => {
              if (hovered) {
                this.clearKeyboardFollow();
                if (this.hoverHighlightAllowed()) {
                  this.drillHovered = index;
                  if (this.highlight !== index) { this.onHighlight(index); }
                }
              } else if (this.drillHovered === index) {
                this.drillHovered = -1;
              }
            })
            .onClick((): void => { this.drillRow(row); })
        }
      }.width('100%').height(34).borderRadius(Radius.M)
        .backgroundColor(this.highlight === index && row.disabled !== true ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
    }.width('100%')
  }

  @Builder
  private ModelFailureRow(failure: DesktopModelFailure, index: number) {
    Column() {
      Text(this.modelFailureName(failure)).fontSize(Fs.CAPTION).lineHeight(PALETTE_LINE_CAPTION)
        .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      Text($r('app.string.desktop_palette_load_error', failure.message)).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_MICRO)
        .fontColor($r('app.color.desktop_state_error_primary')).maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }.key('desktopPaletteModelFailure-' + index).width('100%').alignItems(HorizontalAlign.Start)
      .padding({ left: 7, right: 7, top: 5, bottom: 5 })
  }

  @Builder
  private ModelFailureList() {
    Scroll() {
      Column() {
        ForEach(this.visibleModelFailures(), (failure: DesktopModelFailure, index: number): void => {
          this.ModelFailureRow(failure, index)
        }, (failure: DesktopModelFailure, index: number): string => index + ':' + failure.id + ':' +
          this.resourceKey(this.modelFailureName(failure)) + ':' + failure.message)
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.width('100%').constraintSize({ maxHeight: this.listMaxHeight() }).scrollBar(BarState.Auto)
    .fadingEdge(true)
    .align(Alignment.TopStart)
  }

  @Builder
  private OptionRow(row: DesktopPaletteRow, index: number) {
    Column() {
      if (row.section && (index === 0 || this.rows[index - 1].section !== row.section)) {
        this.SectionHeading(row.section, index)
      }
      // PopupSelectView 的 MenuGroup：分组标题与现有行同列，不额外增加可点击行。
      if (this.viewMode !== 'commands' && row.groupLabel !== undefined && row.groupLabel.length > 0 &&
        (index === 0 || this.rows[index - 1].groupLabel !== row.groupLabel ||
          this.rows[index - 1].groupId !== row.groupId)) {
        Text(row.groupLabel).fontSize(Fs.MICRO).lineHeight(PALETTE_LINE_MICRO).fontWeight(500).width('100%')
          .fontColor($r('app.color.desktop_surface_label_tertiary'))
          .padding({ left: 7, right: 7, top: 4, bottom: 2 })
          .margin({ top: index > 0 && this.rows[index - 1].groupLabel !== undefined ? 3 : 0 })
      }
      // 加号与斜杠输入共用同一命令行（MenuView.module.css `.item`）：左侧只用宿主已有的
      // row.icon（无图标的自定义行不补图标），标题后紧邻无斜杠别名，说明占余宽右对齐。
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 6 }) {
          if (this.viewMode === 'commands') {
            if (row.icon !== undefined) {
              Image(row.icon).width(14).height(14).supportSvg2(true).draggable(false)
                .colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
            } else if (row.iconData !== undefined && row.iconData.length > 0) {
              DesktopPluginArtwork({ icon: row.iconData, artworkSize: 14, allowFallback: false,
                fallbackIcon: $r('app.media.dsh_plugin_pinwheel_outline'),
                fallbackTint: $r('app.color.desktop_menu_icon') })
            }
            Text(row.title).fontSize(Fs.COMPACT).lineHeight(PALETTE_LINE_COMPACT)
              .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: '40%' })
            if (this.optionAlias(row) !== '') {
              Text(this.optionAlias(row)).fontSize(Fs.CAPTION).lineHeight(PALETTE_LINE_CAPTION)
                .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: '20%' })
            }
            if (this.detailVisible(row) || row.userOnly === true) {
              Text() {
                if (row.userOnly === true) {
                  Span($r('app.string.desktop_skills_user_only'))
                }
                if (row.userOnly === true && this.detailVisible(row)) { Span(' · ') }
                if (this.detailVisible(row)) { Span(row.detail) }
              }.fontSize(Fs.CAPTION).lineHeight(PALETTE_LINE_CAPTION)
                .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1).textAlign(TextAlign.End)
            }
            if (row.checked === true) {
              if (!this.detailVisible(row) && row.userOnly !== true) { Blank() }
              Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
                .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
            }
            if (row.drill === true) {
              Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)
                .draggable(false).colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
            }
          } else {
            // PopupSelectView.module.css `.row`：12 标签 + 徽标成组（`.label` gap 4）+ 11 说明（紧随标签、左对齐）+ 尾随 check。
            Row({ space: 4 }) {
              Text(row.title).fontSize(Fs.CAPTION)
                .lineHeight(this.viewMode === 'model' || this.viewMode === 'permission' ? PALETTE_LINE_MICRO : PALETTE_LINE_CAPTION)
                .fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
              if (row.badge !== undefined) {
                // PopupSelectView.module.css `.badge`：8/10/600、label-tertiary、上标贴近标题。
                Text(row.badge).fontSize(PALETTE_FONT_BADGE).lineHeight(PALETTE_LINE_BADGE).fontWeight(600).letterSpacing(0.2)
                  .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)
                  .alignSelf(ItemAlign.Start).margin({ top: -1 }).flexShrink(0)
              }
            }.flexShrink(1).alignItems(VerticalAlign.Center)
            if (this.detailVisible(row)) {
              Text(row.detail).fontSize(Fs.MICRO).lineHeight(this.microLineHeight())
                .fontColor($r('app.color.desktop_surface_label_tertiary')).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1).textAlign(TextAlign.Start)
            }
            if (row.checked === true) {
              if (!this.detailVisible(row)) { Blank() }
              Image($r('app.media.dsh_dock_check')).width(14).height(14).supportSvg2(true)
                .colorFilter($r('app.color.desktop_surface_label_primary')).accessibilityLevel('no')
            }
          }
        }.width('100%')
      }.key('desktopSlashOption-' + row.id).width('100%').height(this.optionHeight())
        .padding(this.optionPadding()).borderRadius(Radius.M)
        .focusBox(this.optionFocusBox(row, index)).focusOnTouch(false)
        .enabled(row.disabled !== true).focusable(row.disabled !== true)
        // R745：系统 disabled 已降低不透明度，禁止再叠乘 opacity（双重灰化）
        .accessibilitySelected(this.highlight === index && row.disabled !== true)
        .backgroundColor(this.highlight === index && row.disabled !== true ?
          $r('app.color.desktop_surface_hover') : Color.Transparent)
        .hoverEffect(HoverEffect.None)
        .onHover((hovered: boolean): void => {
          if (hovered) { this.clearKeyboardFollow(); }
          if (hovered && this.hoverHighlightAllowed() && this.highlight !== index && row.disabled !== true) {
            this.onHighlight(index);
          }
        })
        // 真实焦点落到某行（Tab / 点击）时高亮跟随该行，Enter 只激活当前焦点所在行。
        .onFocus((): void => {
          this.clearKeyboardFollow();
          if (this.highlight !== index && row.disabled !== true) { this.onHighlight(index); }
        })
        .onClick((): void => {
          if (row.disabled === true) { return; }
          if (row.drill === true) { this.drillRow(row); }
          else { this.onPick(row.id); }
        }).fontSize(Fs.SECONDARY)
    }.width('100%')
  }

  build() {
    // WebUI 卡内没有纵向 gap（MenuView.module.css `.menu` 只有 padding 4px），间距由
    // 搜索框 margin 2/3、分区标题 margin-top 3、面包屑 margin-bottom 2 各自承担。
    Column() {
      if (this.riskPreset) {
        // 危险确认段仍保持自己的 4 节奏，放进独立 gap 容器，不随根 gap 归零。
        Column({ space: 4 }) {
          Text(this.riskPreset === 'auto' ? $r('app.string.desktop_permission_auto_title') :
            $r('app.string.desktop_permission_full_title')).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
          Text(this.riskPreset === 'auto' ? $r('app.string.desktop_permission_auto_risk') :
            $r('app.string.desktop_permission_full_risk')).fontSize(Fs.COMPACT)
            .fontColor($r('sys.color.font_secondary')).width('100%')
          Row({ space: 4 }) {
            Checkbox().key('desktopPermissionRiskAck').select(this.agreed).onChange(this.onAgree)
              .accessibilityText($r('app.string.desktop_permission_risk_ack'))
              .focusBox(desktopFocusBox()).focusOnTouch(false)
            Text($r('app.string.desktop_permission_risk_ack')).fontSize(Fs.COMPACT)
          }.width('100%')
          Row({ space: 6 }) {
            Blank()
            // RiskConfirmation.tsx:54-59 + Button.module.css：cancel=outline md（h36/r12/pad 0 14/minW 72/0.5 border-l3/hover），
            // confirm=primary md（minW 136/label-primary 底/foreground 字/hover primary-hover/disabled .4）。
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
              Text($r('app.string.desktop_permission_risk_cancel')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
                .fontColor($r('app.color.desktop_surface_label_primary'))
            }
              .key('desktopPermissionRiskCancel').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })
              .borderRadius(Radius.M).constraintSize({ minWidth: 72 })
              .backgroundColor(this.riskCancelHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
              .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
              .onHover((hovered: boolean): void => { this.riskCancelHovered = hovered; })
              .onClick(this.onBack).hoverEffect(HoverEffect.None)
              .focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
            Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
              Text(this.riskPreset === 'auto' ? $r('app.string.desktop_permission_auto_enable') :
                $r('app.string.desktop_permission_full_enable')).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: Button.module.css `.button` 14/22
                .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
            }.key('desktopPermissionRiskConfirm').height(36).padding({ left: 14, right: 14, top: 0, bottom: 0 })
              .borderRadius(Radius.M).constraintSize({ minWidth: 136 })
              .backgroundColor(this.riskConfirmHovered && this.agreed ?
                $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_action_fill'))
              .enabled(this.agreed).opacity(this.agreed ? 1 : 0.4)
              .onHover((hovered: boolean): void => { this.riskConfirmHovered = hovered; })
              .onClick((): void => { this.onPick('confirm'); }).hoverEffect(HoverEffect.None)
              .focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)
          }.width('100%')
        }.width('100%').alignItems(HorizontalAlign.Start)
      } else {
        if (this.viewMode === 'reference' && this.crumbs.length > 0) {
          Scroll() {
            Row({ space: 2 }) {
              ForEach(this.crumbs, (crumb: DesktopReferenceCrumb, index: number): void => {
                if (index > 0) {
                  // MenuView.module.css `.crumbSeparator`：menu-icon 色。
                  Image($r('app.media.dsh_browser_chevron_right_outline')).width(10).height(10).supportSvg2(true)
                    .colorFilter($r('app.color.desktop_menu_icon')).accessibilityLevel('no')
                }
                Button(crumb.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(Fs.MICRO).height(20)
                  .padding({ left: 5, right: 5, top: 2, bottom: 2 }).borderRadius(Radius.S)
                  .backgroundColor(this.crumbHovered === index && index < this.crumbs.length - 1 ?
                    $r('app.color.desktop_surface_hover') : Color.Transparent)
                  .focusOnTouch(false).focusBox(desktopFocusBox()).enabled(index < this.crumbs.length - 1)
                  .hoverEffect(HoverEffect.None)
                  .onHover((hovered: boolean): void => {
                    if (hovered && index < this.crumbs.length - 1) { this.crumbHovered = index; }
                    else if (this.crumbHovered === index) { this.crumbHovered = -1; }
                  })
                  .onClick((): void => { this.crumbHovered = -1; this.onCrumb(crumb.text); })
                  // MenuView.module.css `.crumb`：上级 tertiary，当前级 label-primary 且不可点；上级 hover 换主文字色。
                  .fontColor(index < this.crumbs.length - 1 ?
                    (this.crumbHovered === index ? $r('app.color.desktop_surface_label_primary') :
                    $r('app.color.desktop_surface_label_tertiary')) : $r('app.color.desktop_surface_label_primary'))
              }, (crumb: DesktopReferenceCrumb): string => crumb.text)
            }
          }.width('100%').padding({ left: 3, right: 3, top: 3, bottom: 5 }).margin({ bottom: 2 })
          .fadingEdge(true)
          .border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })
          .scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
        }
        if (this.viewMode === 'model' || this.viewMode === 'permission') {
          // WebUI PopupSelectView.module.css `.search`：单个全宽输入框、无底色、无描边、12 号 label-primary；
          // R402 实测 26 总高 / 5 7 padding / 12 输入圆角 / margin 顶 2 底 3，搜索开销 31。
          TextInput({ text: this.filter, placeholder: this.viewMode === 'model' ? $r('app.string.desktop_palette_search_model') : $r('app.string.desktop_palette_search_permission') })
            .width('100%').height(26).fontSize(Fs.CAPTION).key('desktopSlashSearch')
            .fontColor($r('app.color.desktop_surface_label_primary'))
            .backgroundColor(Color.Transparent).borderWidth(0).borderRadius(Radius.M)
            .padding({ left: 7, right: 7, top: 5, bottom: 5 }).margin({ top: 2, bottom: 3 })
            .accessibilityText(this.viewMode === 'model' ? $r('app.string.desktop_palette_search_model') :
              $r('app.string.desktop_palette_search_permission'))
            .onChange((value: string, preview?: PreviewText): void => {
              this.onSearchChange(value, preview);
            }).onKeyPreIme((event: KeyEvent): boolean => this.onSearchKey(event))
        }
        if (this.loading) {
          LoadingProgress().key(this.viewMode === 'permission' ? 'desktopPermissionCatalogLoading' : 'desktopSlashLoading')
            .width(20).height(20).margin(4).color($r('sys.color.font_tertiary'))
        }
        if (this.error || this.skillError) {
          // 模型/权限对齐 PopupSelectView `.error/.retry`（R420：外盒 31、5/7 无底无圆角、文案 15 行盒、
          // retry 21 高 2/7、0.5 l1 描边、radius 8、primary/400、无 hover wash）；其余视图保留原警告条。
          Row({ space: 6 }) {
            Text(this.error || $r('app.string.desktop_skills_failed'))
              .key(this.viewMode === 'permission' ? 'desktopPermissionCatalogError' : 'desktopSlashLoadError')
              .fontSize(Fs.MICRO).lineHeight(this.microLineHeight())
              .fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)
            Button($r('app.string.desktop_common_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .key(this.viewMode === 'permission' ? 'desktopPermissionCatalogRetry' : 'desktopSlashRetry')
              .fontSize(Fs.MICRO).fontWeight(this.retryFontWeight()).fontColor(this.retryFontColor())
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick(this.onRetry).height(this.retryHeight()).padding(this.retryPadding())
              .hoverEffect(HoverEffect.None).borderRadius(this.retryRadius()).border(this.retryBorder())
              .backgroundColor(Color.Transparent)
          }.width('100%').padding(this.errorStripPadding()).borderRadius(this.errorStripRadius())
          .backgroundColor(this.errorStripFill())
        } else if (!this.loading && this.rows.length === 0) {
          if (this.viewMode === 'model' && this.visibleModelFailures().length > 0) {
            this.ModelFailureList()
          }
          if (this.viewMode === 'model' && !this.filter.trim()) {
            Button($r('app.string.desktop_chat_model_settings'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick(this.onModelsSettings).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
          } else if (!(this.viewMode === 'model' && this.visibleModelFailures().length > 0)) {
            // PopupSelectView.module.css `.status`：7/8 内距、12 号 tertiary；模型/权限子页行高 16（外盒 30），
            // 其余视图维持 12/18。模型搜索无结果用上游 search.empty 文案。
            Text(this.viewMode === 'reference' ? $r('app.string.desktop_palette_no_reference') :
              this.viewMode === 'model' && this.filter.trim().length > 0 ? $r('app.string.desktop_chat_model_search_empty') :
                $r('app.string.desktop_palette_no_option')).fontSize(Fs.CAPTION)
              .lineHeight(this.viewMode === 'model' || this.viewMode === 'permission' ? PALETTE_LINE_MICRO : PALETTE_LINE_CAPTION)
              .fontColor(this.viewMode === 'model' || this.viewMode === 'permission' ?
                $r('app.color.desktop_surface_label_tertiary') : $r('sys.color.font_tertiary'))
              .padding({ left: 8, right: 8, top: 7, bottom: 7 })
          }
        }
        if (this.rows.length > 0 && this.viewMode === 'reference') {
          Scroll(this.scroller) {
            Column() {
              ForEach(this.rows, (row: DesktopPaletteRow, index: number): void => {
                this.ReferenceRow(row, index)
              }, (row: DesktopPaletteRow, index: number): string => index + ':' + row.id + ':' + this.resourceKey(row.title) +
                ':' + row.section + ':' + this.textValue(row.detail) + ':' + (row.groupId ?? '') + ':' +
                this.iconKey(row.icon))
            }.width('100%')
          }.width('100%').constraintSize({ maxHeight: this.listMaxHeight() }).scrollBar(BarState.Auto)
          .fadingEdge(true)
          .align(Alignment.TopStart)
        } else if (this.rows.length > 0) {
          List({ scroller: this.scroller }) {
            ForEach(this.rows, (row: DesktopPaletteRow, index: number): void => {
              ListItem() {
                this.OptionRow(row, index)
              }
            }, (row: DesktopPaletteRow, index: number): string => index + ':' + row.id + ':' + this.resourceKey(row.title) + ':' +
              row.section + ':' + this.textValue(row.detail) + ':' + row.userOnly + ':' + (row.alias ?? '') + ':' +
              (row.checked === true ? '1' : '0') + ':' + (row.disabled === true ? '1' : '0') + ':' +
              (row.drill === true ? '1' : '0') + ':' + (row.groupLabel ?? '') + ':' + (row.groupId ?? '') + ':' +
              this.badgeKey(row.badge) + ':' + this.iconKey(row.icon) + ':' + desktopPluginArtworkKey(row.iconData) + ':' +
              (index > 0 ? (this.rows[index - 1].section + '|' + (this.rows[index - 1].groupLabel ?? '') + '|' +
                (this.rows[index - 1].groupId ?? '')) : '') + ':' +
              (this.launcher ? 'launcher' : 'slash'))
            if (this.viewMode === 'model') {
              ForEach(this.visibleModelFailures(), (failure: DesktopModelFailure, index: number): void => {
                ListItem() {
                  this.ModelFailureRow(failure, index)
                }
              }, (failure: DesktopModelFailure, index: number): string => 'failure:' + index + ':' + failure.id + ':' +
                this.resourceKey(this.modelFailureName(failure)) + ':' + failure.message)
            }
          }.width('100%').constraintSize({ maxHeight: this.listMaxHeight() }).scrollBar(BarState.Auto)
          .fadingEdge(true)
        }
      }
    }.alignItems(HorizontalAlign.Start).width(this.hostWidth > 0 ? this.hostWidth : '100%')
    // WebUI 卡宽 = 输入卡宽（MenuView.module.css `.menu` 的 left:0/right:0），下限 220、
    // 上限不越过父容器。宽度优先取宿主实测的输入卡正文宽度，未测到前退回百分比。
    .constraintSize({ minWidth: 220, maxWidth: '100%' }).padding(4)
    // 容器级键盘兜底：行按钮持有焦点或 Tab 进入面板后，Tab/方向/Enter/Escape 在面板内闭环。
    .focusable(true)
    .onAppear((): void => { this.schedulePanelFocus(); })
    .onKeyPreIme((event: KeyEvent): boolean => this.containerKey(event))
    .onKeyEvent((event: KeyEvent): boolean => this.containerKey(event))
    // 悬停高亮仅响应桌面指针；触摸输入只按点按选择 / 进入，不因触摸 hover 误改高亮。
    .onTouch((event: TouchEvent): void => {
      if (event.type === TouchType.Down) { this.pointerTouch = true; }
    })
    .onMouse((event: MouseEvent): void => { this.notePaletteMouse(event); })
  }
}
