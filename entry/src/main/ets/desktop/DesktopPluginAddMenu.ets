import { KeyCode } from '@kit.InputKit';
import { LengthMetrics } from '@kit.ArkUI';
import { desktopCreatorAvailability } from './DesktopAgentPresetPicker';
import { desktopFocusBox } from './DesktopFocus';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DESKTOP_RADIUS_LG } from './DesktopSurfaceTokens';
import { actionButtonMaterial } from 'platform';
import { Fs, Radius } from 'appstate';
import { DesktopPluginManagerSlot, DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS } from './DesktopPluginManagerSlot';
import {
  DESKTOP_MANAGER_SLOT_HANDOFF_LAST, DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE,
  DesktopManagerSlotFocusBridge
} from './DesktopNativePluginSurface';

enum DesktopPluginCreatorState {
  CHECKING,
  AVAILABLE,
  UNAVAILABLE,
  MISSING
}

/**
 * 原版菜单外沿安全边距（vp）：`Menu.module.css` `.scrollable{max-height:calc(100vh - 12px -
 * max(12px, var(--dsh-frame-overlay-top,12px)))}`，overlay-top 缺省 12 ⇒ 上下共留 24vp。
 */
const ADD_MENU_VIEWPORT_INSET: number = 24;
/** 外框内边距：原版 `.list{padding:4px}`，上下共 8vp。 */
const ADD_MENU_PADDING_HEIGHT: number = 8;
/** 两条原生固定行高度：原版 `.addMenuItem{min-height:72px}`，两行共 144vp。 */
const ADD_MENU_FIXED_ROWS_HEIGHT: number = 144;
/** 限高下限：至少容纳一条 72vp 贡献行 + 上下内框。 */
const ADD_MENU_MIN_HEIGHT: number = 80;
/**
 * 未测到工作台高度时的回退上限（vp）。原版 CSS 以视口高度为基准、不给固定数值；
 * 这里沿用工作台根 `workbenchHeight` 的状态默认值 640，已测量路径仍按原版 24vp 内扣。
 */
const ADD_MENU_MAX_HEIGHT_FALLBACK: number = 640;

@Component
export struct DesktopPluginAddMenu {
  host?: DesktopHostActions;
  /** Host 同源页地址：添加菜单里的 `plugins.add.actions` 贡献项挂在这份页面上。 */
  @Prop surfaceUrl: string = '';
  /**
   * R23-1：目录代号（来自 `DesktopPluginsPane.slotPluginEpoch`，随启用/安装/升级/卸载签名推进）。
   * 透传给 `plugins.add.actions` 槽位，菜单保持打开且后台清单变化时贡献项随之重探 / 重载。
   */
  @Prop catalogEpoch: number = 0;
  /** 没有任何第三方包时连探测面都不挂：菜单只保留原生两项。 */
  @Prop contributionsEnabled: boolean = true;
  /** 工作台根区宽度（vp），用于弹层宽度自适应；0 或无效值沿用 320。 */
  @Prop viewportWidth: number = 0;
  /** 工作台根区高度（vp），用于弹层限高；0 或无效值沿用 ADD_MENU_MAX_HEIGHT_FALLBACK。 */
  @Prop viewportHeight: number = 0;
  /** 可用宽度不足 600 vp 时，添加按钮和下拉按钮都用 32 vp 的图标。 */
  @Prop compact: boolean = false;
  @Prop @Watch('availabilityChanged') canAdd: boolean = false;
  onInstall: () => void = (): void => {};
  onCreate: () => void = (): void => {};
  @State private open: boolean = false;
  @State private hovered: boolean = false;
  @State private moreHovered: boolean = false;
  /** R21-2：弹层行（WebUI `Menu.module.css` `.item:hover`）自绘 hover 的归属行 key。 */
  @State private hoverRow: string = '';
  /** 键盘焦点行（仅键盘模态可见，对齐 WebUI `.item:focus-visible`）与 hover 共用同一层 `desktop_surface_hover` wash。 */
  @State private focusRow: string = '';
  /** 真实测到的第三方贡献内容高度 > 0：决定方向键边界是环绕还是在原生行与贡献区之间放行。 */
  @State private hasContributions: boolean = false;
  @State private creator: DesktopPluginCreatorState = DesktopPluginCreatorState.CHECKING;
  private revision: number = 0;
  private focusTimer: number = -1;
  private keyboard: boolean = false;
  /** 当前持有焦点的行；鼠标打开时弹层自动聚焦不显示焦点 wash，按下任意键后才转为键盘可见。 */
  private focusedRowKey: string = '';
  /** 贡献项内部滚动容器：长列表在限高内滚动，焦点移入 / 移出时由容器保持可见。 */
  private addMenuScroller: Scroller = new Scroller();
  /** 系统材质会覆盖按钮底色。两段分别缓存常态和悬停材质。 */
  private addMaterial?: SystemUiMaterial = undefined;
  private moreMaterial?: SystemUiMaterial = undefined;
  private addHoverMaterial?: SystemUiMaterial = undefined;
  private moreHoverMaterial?: SystemUiMaterial = undefined;
  /** R445：原生行方向键到边界时，经此桥把焦点交给可见贡献区首 / 末项；R453 同时接收贡献区边界归还。 */
  private readonly contributionFocusBridge: DesktopManagerSlotFocusBridge = new DesktopManagerSlotFocusBridge();
  /** R453：进入贡献区前 / 当前所在的原生行，用于贡献区无可聚焦项时退回，不把焦点晾在 Web 外壳。 */
  private lastNativeRowKey: string = '';

  aboutToAppear(): void {
    this.addMaterial = actionButtonMaterial($r('app.color.desktop_action_fill'));
    this.moreMaterial = actionButtonMaterial($r('app.color.desktop_action_fill'));
    this.addHoverMaterial = actionButtonMaterial($r('app.color.desktop_approval_primary_hover'));
    this.moreHoverMaterial = actionButtonMaterial($r('app.color.desktop_approval_primary_hover'));
    this.contributionFocusBridge.bindHandoff(this, (edge: number): boolean => this.focusNativeRowFromContribution(edge));
  }

  aboutToDisappear(): void {
    this.close();
    this.contributionFocusBridge.unbindHandoff(this);
  }

  private close(): void {
    if (this.focusTimer !== -1) { clearTimeout(this.focusTimer); this.focusTimer = -1; }
    this.open = false;
    this.revision++;
    this.hoverRow = '';
    this.focusRow = '';
    this.focusedRowKey = '';
    this.lastNativeRowKey = '';
    this.hasContributions = false;
    this.keyboard = false;
  }

  /** 弹层内任意按键按下即进入键盘模态：若焦点已在某行，补亮该行的键盘焦点 wash。 */
  private noteKeyboardNavigation(): void {
    if (this.keyboard) { return; }
    this.keyboard = true;
    if (this.focusedRowKey !== '') { this.focusRow = this.focusedRowKey; }
  }

  /** 行获得焦点：仅键盘模态显示焦点 wash（WebUI `.item:focus-visible`）；鼠标打开时弹层自动聚焦不点亮。 */
  private focusRowEnter(id: string, enabled: boolean): void {
    if (!enabled) { return; }
    this.focusedRowKey = id;
    this.lastNativeRowKey = id;
    if (this.keyboard) { this.focusRow = id; }
  }

  private focusRowLeave(id: string): void {
    if (this.focusedRowKey === id) { this.focusedRowKey = ''; }
    if (this.focusRow === id) { this.focusRow = ''; }
  }

  /** 当前可聚焦的原生行（按菜单顺序；禁用的创作者行跳过；第三方贡献行由系统焦点链承接）。 */
  private nativeRowIds(): string[] {
    const ids: string[] = [];
    if (!this.canAdd) { return ids; }
    ids.push('desktopPluginAddInstall');
    if (this.creator === DesktopPluginCreatorState.AVAILABLE) { ids.push('desktopPluginAddCreator'); }
    return ids;
  }

  private requestRowFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  /** 当前是否真有可聚焦的第三方贡献内容（开关打开且已测得内容高度 > 0）。 */
  private contributionsPresent(): boolean {
    return this.contributionsEnabled && this.hasContributions;
  }

  /**
   * 方向键在整张菜单内移动（R453 统一循环）：原生行按菜单顺序上下移动并跳过禁用项；
   * 原生首 / 末行越界时交给可见贡献区末 / 首项（DOM 内继续项间移动，到边界再归还原生首 / 末行）；
   * 没有有效第三方贡献时在原生行首尾环绕；焦点不在原生行且已有贡献时原样放行。
   */
  private moveNativeRowFocus(step: number): boolean {
    if (!this.open || !this.canAdd) { return false; }
    const ids: string[] = this.nativeRowIds();
    if (ids.length === 0) { return false; }
    this.noteKeyboardNavigation();
    const contributed: boolean = this.contributionsPresent();
    const current: number = ids.indexOf(this.focusedRowKey);
    if (current < 0) {
      // 焦点不在原生行：有贡献时可能已在 ArkWeb 内，不抢方向键；否则进入首 / 末行。
      if (contributed) { return false; }
      const edgeTarget: string = step > 0 ? ids[0] : ids[ids.length - 1];
      const entered: boolean = this.requestRowFocus(edgeTarget);
      if (entered) { this.lastNativeRowKey = edgeTarget; }
      return entered;
    }
    const next: number = current + step;
    if (next < 0 || next >= ids.length) {
      if (contributed) {
        this.lastNativeRowKey = ids[current];
        return this.contributionFocusBridge.focus(step);
      }
      const wrapped: string = ids[next < 0 ? ids.length - 1 : 0];
      const focused: boolean = this.requestRowFocus(wrapped);
      if (focused) { this.lastNativeRowKey = wrapped; }
      return focused;
    }
    const target: string = ids[next];
    const moved: boolean = this.requestRowFocus(target);
    if (moved) { this.lastNativeRowKey = target; }
    return moved;
  }

  /** Home / End 到整张菜单的全局首 / 末项：Home 恒回原生首行；End 有贡献时落贡献区末项（DOM 内定位）。 */
  private moveNativeRowFocusEdge(toLast: boolean): boolean {
    if (!this.open || !this.canAdd) { return false; }
    const ids: string[] = this.nativeRowIds();
    if (ids.length === 0) { return false; }
    this.noteKeyboardNavigation();
    if (this.focusedRowKey === '' && this.contributionsPresent()) { return false; }
    if (toLast) {
      if (this.contributionsPresent()) {
        this.lastNativeRowKey = ids[ids.length - 1];
        if (this.contributionFocusBridge.focus(-1)) { return true; }
      }
      const lastTarget: string = ids[ids.length - 1];
      const lastFocused: boolean = this.requestRowFocus(lastTarget);
      if (lastFocused) { this.lastNativeRowKey = lastTarget; }
      return lastFocused;
    }
    const firstTarget: string = ids[0];
    const firstFocused: boolean = this.requestRowFocus(firstTarget);
    if (firstFocused) { this.lastNativeRowKey = firstTarget; }
    return firstFocused;
  }

  /**
   * R453：贡献区 DOM 判定到菜单边界（或进入贡献区失败）时把焦点交还原生行。
   * FIRST = 全局首行（install）；LAST = 原生末个可用行（creator 可用则 creator，否则 install）；
   * RESTORE = 退回进入贡献区前的原生行。菜单已关闭或不可用时拒绝，避免过期回焦。
   */
  private focusNativeRowFromContribution(edge: number): boolean {
    if (!this.open || !this.canAdd) { return false; }
    const ids: string[] = this.nativeRowIds();
    if (ids.length === 0) { return false; }
    this.noteKeyboardNavigation();
    let target: string = edge === DESKTOP_MANAGER_SLOT_HANDOFF_LAST ? ids[ids.length - 1] : ids[0];
    if (edge === DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE) {
      target = this.lastNativeRowKey !== '' && ids.indexOf(this.lastNativeRowKey) >= 0 ?
        this.lastNativeRowKey : ids[0];
    }
    const focused: boolean = this.requestRowFocus(target);
    if (focused) { this.lastNativeRowKey = target; }
    return focused;
  }

  /** 弹层按键（IME 之前）：ESC 关闭回焦；方向键 / Home / End 移动原生行焦点；Tab 等未消费事件原样放行。 */
  private popupKey(event: KeyEvent): boolean {
    if (!this.open || event.type !== KeyType.Down) { return false; }
    const key: number = event.keyCode;
    if (key === KeyCode.KEYCODE_ESCAPE) {
      this.close();
      this.refocusTrigger(this.revision);
      return true;
    }
    this.noteKeyboardNavigation();
    if (key === KeyCode.KEYCODE_DPAD_UP || key === KeyCode.KEYCODE_DPAD_DOWN) {
      return this.moveNativeRowFocus(key === KeyCode.KEYCODE_DPAD_UP ? -1 : 1);
    }
    if (key === KeyCode.KEYCODE_MOVE_HOME || key === KeyCode.KEYCODE_MOVE_END) {
      return this.moveNativeRowFocusEdge(key === KeyCode.KEYCODE_MOVE_END);
    }
    return false;
  }

  /** 打开菜单后延迟把焦点落到首行（指针/键盘打开都聚焦首项；指针模态不点亮键盘 wash）；过期轮次/已关闭不得覆盖新轮。 */
  private scheduleMenuFocus(): void {
    if (!this.open || !this.canAdd) { return; }
    if (this.focusTimer !== -1) { clearTimeout(this.focusTimer); this.focusTimer = -1; }
    const revision = this.revision;
    let timerId = -1;
    timerId = setTimeout((): void => {
      if (this.focusTimer !== timerId || !this.open || !this.canAdd ||
        this.revision !== revision) { return; }
      this.focusTimer = -1;
      try { this.getUIContext().getFocusController().requestFocus('desktopPluginAddInstall'); } catch (_) {}
    }, 30);
    this.focusTimer = timerId;
  }

  /** R196-P0.1：第三方贡献明确关闭外层菜单：关闭弹层并把焦点还给触发器。 */
  private dismissFromContribution(): void {
    if (!this.open) { return; }
    this.close();
    const revision: number = this.revision;
    this.refocusTrigger(revision);
  }

  /** 关闭后延迟把焦点还给触发器；过期轮次 / 已重新打开不得覆盖新轮。 */
  private refocusTrigger(revision: number): void {
    if (this.focusTimer !== -1) { clearTimeout(this.focusTimer); this.focusTimer = -1; }
    let timerId = -1;
    timerId = setTimeout((): void => {
      if (this.focusTimer !== timerId || this.open || this.revision !== revision) { return; }
      this.focusTimer = -1;
      try { this.getUIContext().getFocusController().requestFocus('desktopPluginAddMore'); } catch (_) {}
    }, 0);
    this.focusTimer = timerId;
  }

  private availabilityChanged(): void { if (!this.canAdd) { this.close(); } }

  private async toggle(keyboard: boolean = false): Promise<void> {
    const host = this.host;
    if (!this.canAdd || host === undefined) { return; }
    if (this.open) { this.close(); return; }
    this.keyboard = keyboard;
    const revision = ++this.revision;
    this.creator = DesktopPluginCreatorState.CHECKING;
    this.open = true;
    const available = await desktopCreatorAvailability(host);
    if (!this.open || this.revision !== revision || this.host !== host) { return; }
    this.creator = available === undefined ? DesktopPluginCreatorState.UNAVAILABLE :
      available ? DesktopPluginCreatorState.AVAILABLE : DesktopPluginCreatorState.MISSING;
  }

  private install(): void {
    if (!this.canAdd) { return; }
    this.close();
    this.onInstall();
  }

  private create(): void {
    if (!this.canAdd || this.creator !== DesktopPluginCreatorState.AVAILABLE) { return; }
    this.close();
    this.onCreate();
  }

  private actionDescription(creatorRow: boolean, state: DesktopPluginCreatorState): Resource {
    if (!creatorRow) { return $r('app.string.desktop_plugin_add_install_description'); }
    switch (state) {
      case DesktopPluginCreatorState.AVAILABLE: return $r('app.string.desktop_plugin_add_creator_description');
      case DesktopPluginCreatorState.UNAVAILABLE: return $r('app.string.desktop_plugin_add_creator_unavailable');
      case DesktopPluginCreatorState.MISSING: return $r('app.string.desktop_plugin_add_creator_missing');
      default: return $r('app.string.desktop_plugin_add_creator_checking');
    }
  }

  private rowEnabled(creatorRow: boolean): boolean {
    return this.canAdd && (!creatorRow || this.creator === DesktopPluginCreatorState.AVAILABLE);
  }

  @Builder
  private MenuRow(id: string, title: Resource, icon: Resource, creatorRow: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 10 }) {
        // WebUI `Menu.module.css` `.itemIcon{color:var(--dsw-alias-menu-icon)}`：已有 desktop_menu_icon。
        Image(icon).width(14).height(14).supportSvg2(true).draggable(false).accessibilityLevel('no')
          .colorFilter($r('app.color.desktop_menu_icon'))
        Column({ space: 2 }) {
          Text(title).fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('app.color.desktop_surface_label_primary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          // WebUI `PluginManagerPage.module.css` `.addMenuDescription{overflow-wrap:anywhere}`：长无空格串同样折行，最多两行。
          Text(this.actionDescription(creatorRow, this.creator)).fontSize(Fs.CAPTION).lineHeight(18)
            .fontColor($r('app.color.desktop_surface_label_secondary')).wordBreak(WordBreak.BREAK_WORD)
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%')
    }.key(id).id(id).width('100%').height(72).padding({ left: 12, right: 12, top: 6, bottom: 6 }).borderRadius(Radius.M)
      .enabled(this.rowEnabled(creatorRow))
      // WebUI `Menu.module.css:282-286` `.item:disabled{opacity:.4}`：禁用行整行（图标/标题/说明）半透明。
      .opacity(this.rowEnabled(creatorRow) ? 1 : 0.4)
      // WebUI `Menu.module.css` `.item:hover/:focus-visible`：hover 与键盘焦点共用同一层 desktop_surface_hover；
      // 关闭系统 hover 灰底（HoverEffect.None），禁用行不亮。
      .backgroundColor((this.hoverRow === id || this.focusRow === id) && this.rowEnabled(creatorRow) ?
        $r('app.color.desktop_surface_hover') : Color.Transparent)
      .accessibilityText(title).accessibilityDescription(this.actionDescription(creatorRow, this.creator))
      // R400：WebUI `:focus-visible` 行无任何 outline/蓝环，仅用 hover/focus 填充表示焦点；去掉系统焦点环。
      .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)
      .onFocus((): void => {
        this.focusRowEnter(id, this.rowEnabled(creatorRow));
      })
      .onBlur((): void => {
        this.focusRowLeave(id);
      })
      .onClick((): void => {
        if (creatorRow) { this.create(); }
        else { this.install(); }
      }).hoverEffect(HoverEffect.None).stateEffect(false)
      .onHover((hovered: boolean): void => {
        if (hovered && this.rowEnabled(creatorRow)) { this.hoverRow = id; }
        else if (this.hoverRow === id) { this.hoverRow = ''; }
      })
  }

  private popupWidth(): number {
    if (!Number.isFinite(this.viewportWidth) || this.viewportWidth <= 0) { return 320; }
    return Math.max(1, Math.min(320, this.viewportWidth - 48));
  }

  /** 弹层限高：按工作台实测高度扣原版 24vp 内边距；未测量回退保守上限。 */
  private popupMaxHeight(): number {
    if (!Number.isFinite(this.viewportHeight) || this.viewportHeight <= 0) {
      return ADD_MENU_MAX_HEIGHT_FALLBACK;
    }
    return Math.max(ADD_MENU_MIN_HEIGHT, Math.floor(this.viewportHeight - ADD_MENU_VIEWPORT_INSET));
  }

  /** 贡献滚动区上限：弹层限高减去两条固定原生行与外框内边距。 */
  private contributionMaxHeight(): number {
    return Math.max(ADD_MENU_MIN_HEIGHT,
      this.popupMaxHeight() - ADD_MENU_FIXED_ROWS_HEIGHT - ADD_MENU_PADDING_HEIGHT);
  }

  @Builder
  private Popup() {
    Column() {
      this.MenuRow('desktopPluginAddInstall', $r('app.string.desktop_plugin_add_install'),
        $r('app.media.dsh_session_download'), false)
      this.MenuRow('desktopPluginAddCreator', $r('app.string.desktop_plugin_add_creator'),
        $r('app.media.dsh_agent_preset_outline'), true)
      // `plugins.add.actions`：stock「添加插件」菜单里 stock 自有项之后的贡献项，按原版行高
      // （72）与菜单顺序内嵌；没有贡献 / 菜单未打开时不占位，原生两项仍是唯一可见入口。
      // `optional`：没有内容时不留间距，超时后连探测面一起收起，不在菜单尾部留 1vp。
      // R196-P0.2：长列表在限高内部滚动，两条固定原生行不随滚动移出；焦点移入 / 移出滚动区时
      // 由滚动容器保持可见，Esc 仍由外层 KeyEvent 关闭。
      Scroll(this.addMenuScroller) {
        Column() {
          DesktopPluginManagerSlot({
            slot: DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS,
            target: 'add',
            launchUrl: this.surfaceUrl,
            pluginEpoch: this.catalogEpoch,
            compact: true,
            slotEnabled: this.contributionsEnabled,
            optional: true,
            focusBridge: this.contributionFocusBridge,
            onManagerSlotClose: (): void => { this.dismissFromContribution(); }
          })
        }.width('100%').onAreaChange((_old: Area, area: Area): void => {
          const occupied: boolean = Number(area.height) > 0;
          if (this.hasContributions !== occupied) { this.hasContributions = occupied; }
        })
      }.width('100%').constraintSize({ maxHeight: this.contributionMaxHeight() })
        .scrollBar(BarState.Auto).fadingEdge(true)
    }.key('desktopPluginAddPopup').width(this.popupWidth()).padding(4)
      .constraintSize({ maxHeight: this.popupMaxHeight() })
      .onAppear((): void => {
        this.scheduleMenuFocus();
      })
      .onKeyPreIme((event: KeyEvent): boolean => this.popupKey(event))
      // 物理 Esc / 方向键在部分设备只走 onKeyEvent 或只走 pre-IME（同 DesktopNativePluginSurface.commandCloseRow），两条路径都接住。
      .onKeyEvent((event: KeyEvent): boolean => this.popupKey(event))
  }

  build() {
    // WebUI `PluginManagerPage.tsx:93-118` + `PluginManagerPage.module.css:674-702`：`.addGroup` 内是
    // 左主按钮 `.addPrimary` + 右 32×32 箭头钮 `.addMore`（两段都 `variant="primary"`）。
    // 左主钮：`.addButton` 覆写 32 高 / padding 0 12 / 13 字 20 行高 / 左上+左下 radius-md(12)、右内角 0；
    // 右箭头钮：32×32 / padding 0 / 左内角 0、右上+右下 radius-md(12)，左侧 0.5px
    // `color-mix(label-primary-foreground 30%, transparent)` 分隔线（画在按钮主色底上，token + opacity 合成）。
    // 点击分区由两段 Button 自然承担：左段直接安装，右段开「添加方式」弹层；两段各自保留沉浸材质。
    Row({ space: 0 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        // WebUI Button.module.css：icon 在 16×16 槽内居中、按钮 gap 4；窄版（compact）隐藏文字标签只剩 13 加号。
        Row({ space: 4 }) {
          Stack() {
            Image($r('app.media.dsh_reference_menu_plus_inverse')).width(13).height(13).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))
              .draggable(false).accessibilityLevel('no')
          }.width(16).height(16).alignContent(Alignment.Center)
          if (!this.compact) {
            Text($r('app.string.desktop_plugin_install_add')).fontSize(Fs.COMPACT).lineHeight(20)
              .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          }
        }.alignItems(VerticalAlign.Center).justifyContent(FlexAlign.Center)
      }.key('desktopPluginOpenInstall').id('desktopPluginOpenInstall').height(32).padding(this.compact ? 0 : { left: 12, right: 12 })
        .constraintSize(this.compact ? { minWidth: 32, maxWidth: 32 } : { minWidth: 0 })
        .borderRadius({ topLeft: Radius.M, bottomLeft: Radius.M, topRight: 0, bottomRight: 0 })
        // WebUI primary（Button.module.css:36-39）：亮 #0F1115/#FFFFFF/悬停 #43454A，暗 #F9FAFB/#0F1115/悬停 #EBEEF2。
        // 底色兜底 + 沉浸材质（材质只在 Navigation 标题栏这类系统表面出层）。
        .backgroundColor(this.hovered && this.canAdd ? $r('app.color.desktop_approval_primary_hover')
          : $r('app.color.desktop_action_fill'))
        .onHover((isHover: boolean): void => { this.hovered = isHover; })
        .systemMaterial(this.hovered && this.canAdd ? this.addHoverMaterial : this.addMaterial)
        .enabled(this.canAdd)
        // WebUI `Button.module.css:18-21` `.button:disabled{opacity:.4}`。
        .opacity(this.canAdd ? 1 : 0.4)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_plugin_install_add'))
        .onClick((): void => { this.install(); })
        .hoverEffect(HoverEffect.None).fontSize(Fs.COMPACT)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row() {
          Row().width(0.5).height(32).backgroundColor($r('app.color.desktop_surface_label_primary_foreground'))
            .opacity(0.3).accessibilityLevel('no')
          Stack() {
            Image($r('app.media.dsh_queue_chevron_down_outline_inverse')).width(12).height(12).supportSvg2(true)
              .colorFilter($r('app.color.desktop_surface_label_primary_foreground'))
              .draggable(false).accessibilityLevel('no')
          }.layoutWeight(1).height(32).alignContent(Alignment.Center)
        }.width('100%').height(32)
      }.key('desktopPluginAddMore').id('desktopPluginAddMore').width(32).height(32).padding(0)
        .borderRadius({ topLeft: 0, bottomLeft: 0, topRight: Radius.M, bottomRight: Radius.M })
        .backgroundColor(this.moreHovered && this.canAdd ? $r('app.color.desktop_approval_primary_hover')
          : $r('app.color.desktop_action_fill'))
        .onHover((isHover: boolean): void => { this.moreHovered = isHover; })
        .systemMaterial(this.moreHovered && this.canAdd ? this.moreHoverMaterial : this.moreMaterial)
        .enabled(this.canAdd)
        // WebUI `Button.module.css:18-21` `.button:disabled{opacity:.4}`。
        .opacity(this.canAdd ? 1 : 0.4)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_plugin_add_method')).accessibilitySelected(this.open)
        // WebUI `PluginManagerPage.tsx:93`：aria-haspopup="menu" + aria-expanded={open}。
        // 当前 SDK（common.d.ts AccessibilityRoleType 无弹出菜单触发器角色，通用属性表无
        // accessibilityHasPopup / accessibilityExpanded）无法直接表达 aria-haspopup；
        // 保留 accessibilitySelected(this.open) 近似 aria-expanded，并用 stateDescription 补展开/收起状态朗读
        //（同 DesktopTimelinePriorityControl 先例）。不写不存在的伪 API。
        .accessibilityStateDescription(this.open ?
          $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))
        .onClick((): void => { this.toggle(); })
        .hoverEffect(HoverEffect.None)
        .onKeyEvent((event: KeyEvent): boolean => {
          if (event.type !== KeyType.Down) { return false; }
          if (!this.open && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {
            this.toggle(true);
            return true;
          }
          return false;
        })
        .bindPopup(this.open, { builder: this.Popup(), placement: Placement.BottomRight, targetSpace: 4,
          focusable: true, mask: false, enableArrow: false, radius: DESKTOP_RADIUS_LG,
          systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,
          onStateChange: (event): void => { if (!event.isVisible && this.open) { this.close(); } } })
    }.alignItems(VerticalAlign.Center)
      .constraintSize(this.compact ? { minWidth: 64, maxWidth: 64 } : { minWidth: 0 })
      // WebUI `PluginManagerPage.tsx:83`：`.addGroup role="group" aria-label={t('addPlugin')}`。
      // ArkUI 无 GROUP role；沿用 DesktopFeedbackDialog 先例：accessibilityGroup(false)（不合并左右两段，
      // 子按钮仍各自可聚焦）+ accessibilityLevel('yes') + accessibilityText，容器自身作为带名分组节点播报。
      .accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_install_add'))
  }
}
