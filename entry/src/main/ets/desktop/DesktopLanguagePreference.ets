import { Fs, Radius } from 'appstate';
import { KeyCode } from '@kit.InputKit';
import type { SettingItem } from 'appstate';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { desktopFocusBox } from './DesktopFocus';
import { desktopMenuOptions } from './DesktopMenuOptions';
import {
  DESKTOP_LANGUAGE_OPTIONS,
  desktopLanguagePreferenceChanged, desktopLanguageView, desktopLocaleReportAccepted
} from './DesktopLanguagePreferenceModel';
import type { DesktopLanguageOption, DesktopLanguageView } from './DesktopLanguagePreferenceModel';
import type { DesktopLocaleCatalog } from './DesktopLocaleCatalog';
import { DesktopLocaleProvider } from './DesktopLocaleProvider';
import { DesktopLocaleRouteSource } from './DesktopLocaleRouteSource';

export { hasDesktopLanguagePreference, isDesktopLanguagePreference } from './DesktopLanguagePreferenceModel';

const LANGUAGE_BUTTON_ID: string = 'desktopLanguagePreference';
const LANGUAGE_ENTRY_ID: string = 'desktopLanguagePreferencePopupEntry';

interface DesktopLanguagePicker {
  id: number;
  /** 打开菜单时的来源世代（只跟 Host 地址走；偏好变化不影响已打开的菜单与焦点回收） */
  sourceEpoch: number;
  focusRequest: string;
  keyboardActive: boolean;
  returnFocus: boolean;
}

/**
 * 通用页的「语言」行：一次点击打开原生沉浸菜单。
 *
 * 两种目录来源，按优先级：
 *   1. 设置窗口在「通用」分区且已连上当前 Host 时，宿主传入 `localeSourceUrl`。
 *      R55-1 起优先把 `localeRouteUrl`（lite 同源只读目录路由）交给原生 HTTP
 *      `DesktopLocaleRouteSource`（无 WebView、5s 原生轮询）；该路由 401/404/失败时
 *      在同一世代内单次回退到 `DesktopLocaleProvider` 的 1×1 探针（old full WebUI），
 *      避免双载/轮询失控。两者都收到目录后标题 / 当前值 / 选项全部改用权威目录
 *      （支持 Web 运行时 `addLanguage` 扩展出来的语言），删除当前语言时依实时 `active` 回退。
 *   2. 未收到实时目录（手机 / 设置其他分区 / URL 为空 / 仍在加载）时，回落到随包
 *      八语的母语名列表——这是既有行为，保持手机与其他分区的观感不变。
 *
 * 【权威性的时效】目录只对"读它时的那个偏好值"负责（`catalogPreference`）。偏好
 * 一变（重置成功 / 写入落地 / 别的客户端改值），旧目录立即降级为字典并重挂探针，
 * 等新目录回来再接管；显示规则见 `desktopLanguageView`。否则就会复现真机那条
 * 「重置后设置已是中文、语言行仍显示 English」。
 *
 * 写入仍只走 `onPickChoice`：不新增任何写接口；同值提交、修订冲突与状态回执
 * 都由它原来的宿主路径处理。点击在当前目录里已经不存在（已失效）的项不写。
 */
@Component
export struct DesktopLanguagePreference {
  @Prop @Watch('onItemChanged') item: SettingItem;
  @Prop divider: boolean = true;
  @Prop rowGutter: number = 48;
  /** 来源地址为空时沿用随包语言目录。 */

  @Prop @Watch('onLocaleSourceUrlChanged') localeSourceUrl: string = '';
  /**
   * R55-1：lite 同源只读语言目录路由地址（空串 = lite 关闭 / 无共享 C / 非通用分区）。
   * 非空时优先用原生 HTTP 取目录，不走第二份 WebUI。
   */
  @Prop @Watch('onLocaleRouteUrlChanged') localeRouteUrl: string = '';
  onPickChoice: (key: string, current: string, selection: string) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  /** 实时目录（`undefined` = 还没收到，用随包八语兜底） */
  @State private catalog?: DesktopLocaleCatalog = undefined;
  /**
   * 只读 route 失败后本次来源固定回退 `DesktopLocaleProvider`（同一来源不反复切回，
   * 避免 401/404 时原生请求与全量页来回抖动；换来源 / 换 Host 时复位重试 lite）。
   */
  @State private routeFallback: boolean = false;
  /**
   * 采纳上面这份目录时的**设置项原值**。
   * 它与当前 `item.textValue` 不一致 ⇒ 这份目录是偏好变更之前的快照，不能再用它的
   * `active` 当结论（真机：重置后设置已是中文、语言行还停在 English）。
   */
  @State private catalogPreference: string = '';
  /**
   * 目录世代：URL 一变、或偏好值真的变了就递增。
   * Provider 用 keyed mount 重建、回调再核对世代，避免旧 Host / 重置前的迟到目录串进来。
   */
  @State private generation: number = 0;
  /**
   * 菜单世代：只在换 Host 来源时递增。
   *
   * 与 `generation` 分开的原因：偏好变化（含用户自己刚选完）也会推进目录世代，但那时
   * 菜单内容并没有变，不能借机作废已关闭/待回收焦点的 picker——否则用户选完语言后
   * 焦点不会被还回按钮（`finishPicker` 按 picker 的来源世代核对）。换 Host 时两者一起
   * 推进，旧菜单照旧立即作废。
   */
  private sourceEpoch: number = 0;
  @State private pickerOpen: boolean = false;
  @State private itemsFocusable: boolean = false;
  /** WebUI `.selector:hover`（LanguageRow.module.css:53-57）：interactive-bg-hover 铺底。 */
  @State private hovered: boolean = false;
  /** 重置动作 hover（settings-form/fields.module.css:105-109 `.reset:hover`：label-primary）。 */
  @State private resetHovered: boolean = false;
  private picker?: DesktopLanguagePicker;
  private pickerId: number = 0;
  /** 上一次见到的偏好原值（非状态：只用于判"真的变了"，对象重建不会触发重建探针）。 */
  private lastPreference: string = '';
  private preferenceKnown: boolean = false;

  aboutToAppear(): void {
    // 首帧不重建：挂载时这份目录（如果有）本来就是对着当前偏好读出来的。
    this.lastPreference = this.item.textValue;
    this.preferenceKnown = true;
  }

  aboutToDisappear(): void {
    this.cancelPicker();
  }

  private onLocaleSourceUrlChanged(): void {
    this.cancelPicker();
    this.sourceEpoch++;
    this.generation++;
    this.catalog = undefined;
    this.catalogPreference = '';
    this.routeFallback = false;
  }

  /** R55-1：lite 只读路由变化（开关 / 共享 C 可用性 / Host）时重新允许原生优先。 */
  private onLocaleRouteUrlChanged(): void {
    this.routeFallback = false;
  }

  /**
   * 偏好值真的变了（成功重置 / 写入落地 / 别的客户端改了它）。
   *
   * 旧目录随即失去权威性（`desktopLanguageView` 按 `catalogPreference` 判），并重挂
   * 探针去读**变更之后**的目录：隐藏页面里的语言运行时不一定就地跟着 unset 走，
   * 只有重新装载的页面读到的才是最终生效值（真机：关掉再打开设置就是中文）。
   * 旧目录保留，只当字典给新值取母语名，因此重建期间不会出现「先中文再英文」的闪动。
   * 失败与冲突回滚不改变这里：它们不会把 `item.textValue` 改成新值。
   */
  private onItemChanged(): void {
    const next: string = this.item.textValue;
    if (!this.preferenceKnown) {
      this.preferenceKnown = true;
      this.lastPreference = next;
      return;
    }
    if (!desktopLanguagePreferenceChanged(this.lastPreference, next)) {
      this.lastPreference = next;
      return;
    }
    this.lastPreference = next;
    this.reseedCatalog();
  }

  private reseedCatalog(): void {
    if (this.localeSourceUrl.length === 0) {
      // 没有目录来源（手机 / 其他分区）：本来就只按偏好解析，无需重建任何东西。
      return;
    }
    // 只推进目录世代；已打开/待回收焦点的菜单不动（菜单内容没变，见 sourceEpoch）。
    this.generation++;
  }

  private acceptCatalog(catalog: DesktopLocaleCatalog | undefined, reported: number): void {
    if (!desktopLocaleReportAccepted(reported, this.generation, this.localeSourceUrl.length > 0)) { return; }
    this.catalog = catalog;
    this.catalogPreference = catalog === undefined ? '' : this.item.textValue;
  }

  /**
   * 原生只读 route 不可用（401/404/网络/解析）：本世代单次切到 DesktopLocaleProvider 回退。
   * 路由组件在回调前已停表且随条件分支卸载；旧目录保留作字典，等 Provider 交回新目录。
   */
  private rejectRoute(reported: number): void {
    if (reported !== this.generation || this.localeRouteUrl.length === 0) { return; }
    if (this.routeFallback) { return; }
    this.routeFallback = true;
  }

  /** 菜单选项：收到实时目录就用它，否则回落到随包八语 */
  private menuOptions(): DesktopLanguageOption[] {
    const catalog = this.catalog;
    if (catalog === undefined) { return DESKTOP_LANGUAGE_OPTIONS; }
    const rows: DesktopLanguageOption[] = [];
    for (const option of catalog.options) {
      const row: DesktopLanguageOption = { id: option.id, label: option.label };
      rows.push(row);
    }
    return rows;
  }

  /** 值 / 母语名 / 标题的单一投影来源（见 DesktopLanguagePreferenceModel） */
  private view(): DesktopLanguageView {
    return desktopLanguageView(this.item.textValue, this.catalog, this.catalogPreference);
  }

  private locale(): string {
    return this.view().locale;
  }

  private title(): string {
    return this.view().title;
  }

  private valueLabel(): string {
    return this.view().label;
  }

  private writable(): boolean {
    return this.item.hostWritable && !this.item.readOnly;
  }

  /** 以**当前**目录核对：菜单打开期间目录变了，已失效的项就不许写 */
  private isLiveOption(id: string): boolean {
    for (const option of this.menuOptions()) {
      if (option.id === id) { return true; }
    }
    return false;
  }

  private togglePicker(returnFocus: boolean): boolean {
    const picker = this.picker;
    if (picker !== undefined) { return this.closePicker(picker, returnFocus); }
    if (!this.writable()) { return false; }
    const next: DesktopLanguagePicker = {
      id: ++this.pickerId, sourceEpoch: this.sourceEpoch, focusRequest: '',
      keyboardActive: false, returnFocus: false
    };
    this.picker = next;
    this.itemsFocusable = false;
    this.pickerOpen = true;
    return true;
  }

  private currentPicker(picker: DesktopLanguagePicker): boolean {
    return this.picker === picker && this.pickerOpen && picker.sourceEpoch === this.sourceEpoch && this.writable();
  }

  private closePicker(picker: DesktopLanguagePicker, returnFocus: boolean): boolean {
    if (!this.currentPicker(picker)) { return false; }
    picker.returnFocus = returnFocus;
    this.pickerOpen = false;
    return true;
  }

  private releaseKeyboard(picker: DesktopLanguagePicker, remainActive: boolean): void {
    if (!picker.keyboardActive) { return; }
    picker.keyboardActive = false;
    try { this.getUIContext().getFocusController().activate(remainActive, true); } catch (_) {}
  }

  private cancelPicker(): void {
    this.pickerId++;
    const picker = this.picker;
    this.picker = undefined;
    this.pickerOpen = false;
    this.itemsFocusable = false;
    if (picker !== undefined) { this.releaseKeyboard(picker, false); }
  }

  private finishPicker(picker: DesktopLanguagePicker): void {
    if (this.picker !== picker) { return; }
    const returnFocus = picker.returnFocus && picker.sourceEpoch === this.sourceEpoch && this.writable();
    this.picker = undefined;
    this.pickerOpen = false;
    this.itemsFocusable = false;
    this.releaseKeyboard(picker, returnFocus);
    if (returnFocus) { this.restoreButton(picker, 0); }
  }

  private requestFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private restoreButton(picker: DesktopLanguagePicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (picker.id !== this.pickerId || this.picker !== undefined ||
        picker.sourceEpoch !== this.sourceEpoch || !this.writable()) { return; }
      if (!this.requestFocus(LANGUAGE_BUTTON_ID) && attempt < 2) { this.restoreButton(picker, attempt + 1); }
    }));
  }

  private focusEntry(picker: DesktopLanguagePicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentPicker(picker) || this.itemsFocusable) { return; }
      if (!this.requestFocus(LANGUAGE_ENTRY_ID) && attempt < 2) {
        this.focusEntry(picker, attempt + 1);
        return;
      }
      try {
        this.getUIContext().getFocusController().activate(true, false);
        picker.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private optionId(id: string): string {
    return LANGUAGE_BUTTON_ID + '-' + id;
  }

  private focusOption(picker: DesktopLanguagePicker, id: string, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentPicker(picker) || picker.focusRequest !== id || !this.isLiveOption(id)) { return; }
      if (!this.requestFocus(this.optionId(id)) && attempt < 2) { this.focusOption(picker, id, attempt + 1); }
    }));
  }

  private chooseOption(picker: DesktopLanguagePicker, id: string): boolean {
    // Live updates can remove an option between a focus event and selection.
    if (!this.isLiveOption(id) || !this.closePicker(picker, true)) { return false; }
    this.onPickChoice(this.item.key, this.locale(), id);
    return true;
  }

  private plainKey(event: KeyEvent, allowShift: boolean = false): boolean {
    return event.type === KeyType.Down && event.metaKey !== 1 && event.getModifierKeyState?.(['Ctrl']) !== true &&
      event.getModifierKeyState?.(['Alt']) !== true && (allowShift || event.getModifierKeyState?.(['Shift']) !== true);
  }

  private buttonKey(event: KeyEvent): boolean {
    const picker = this.picker;
    if (picker !== undefined) { return this.pickerKey(event, picker, ''); }
    if (!this.plainKey(event) || (event.keyCode !== KeyCode.KEYCODE_ENTER &&
      event.keyCode !== KeyCode.KEYCODE_SPACE) || !this.togglePicker(true)) { return false; }
    event.stopPropagation();
    return true;
  }

  private pickerKey(event: KeyEvent, picker: DesktopLanguagePicker, id: string): boolean {
    const key = event.keyCode;
    const tab = key === KeyCode.KEYCODE_TAB;
    if (!this.plainKey(event, tab) || !this.currentPicker(picker)) { return false; }
    if (key === KeyCode.KEYCODE_ESCAPE || (tab && event.getModifierKeyState?.(['Shift']) === true)) {
      if (!this.closePicker(picker, true)) { return false; }
    } else if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_SPACE || (tab && id.length > 0)) {
      if (id.length === 0 ? !this.closePicker(picker, true) : !this.chooseOption(picker, id)) { return false; }
    } else {
      const options = this.menuOptions();
      const count = options.length;
      if (count === 0) { return false; }
      const index = options.findIndex((option: DesktopLanguageOption): boolean => option.id === id);
      let next = 0;
      if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % count; }
      else if (key === KeyCode.KEYCODE_DPAD_UP) { next = index < 0 ? count - 1 : (index + count - 1) % count; }
      else if (key === KeyCode.KEYCODE_MOVE_END) { next = count - 1; }
      else if (key !== KeyCode.KEYCODE_MOVE_HOME && !tab) { return false; }
      const nextId = options[next].id;
      picker.focusRequest = nextId;
      this.itemsFocusable = true;
      this.focusOption(picker, nextId, 0);
    }
    event.stopPropagation();
    return true;
  }

  private popupOptions(): CustomPopupOptions {
    const picker = this.picker;
    const options: CustomPopupOptions = {
      builder: (): void => { this.LanguageMenu(picker); },
      placement: Placement.BottomLeft, targetSpace: 4, focusable: true, mask: false,
      enableArrow: false, autoCancel: true, systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (picker !== undefined && this.picker === picker) {
          if (action.reason === DismissReason.TOUCH_OUTSIDE) { picker.returnFocus = false; }
          else if (action.reason === DismissReason.PRESS_BACK && this.pickerOpen) { picker.returnFocus = true; }
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (picker === undefined || this.picker !== picker) { return; }
        if (event.isVisible) { this.focusEntry(picker, 0); }
        else { this.finishPicker(picker); }
      }
    };
    return options;
  }

  @Builder
  private LanguageMenu(picker: DesktopLanguagePicker | undefined) {
    Stack({ alignContent: Alignment.TopStart }) {
      if (picker !== undefined) {
        // The open list has no focused option until a navigation key reaches the popup.
        Text('').id(LANGUAGE_ENTRY_ID).width(1).height(1).position({ x: 0, y: 0 })
          .focusable(true).defaultFocus(true).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
          .onKeyPreIme((event: KeyEvent): boolean => this.pickerKey(event, picker, ''))
        Menu() {
          ForEach(this.menuOptions(), (option: DesktopLanguageOption): void => {
            MenuItem({ content: option.label,
              endIcon: this.locale() === option.id ? $r('app.media.dsh_dock_check') : undefined })
              .key(this.optionId(option.id)).id(this.optionId(option.id))
              .focusable(this.itemsFocusable)
              .accessibilitySelected(this.locale() === option.id)
              .onKeyPreIme((event: KeyEvent): boolean => this.pickerKey(event, picker, option.id))
              .onChange((): void => { this.chooseOption(picker, option.id); })
          }, (option: DesktopLanguageOption): string =>
            option.id + '|' + option.label + '|' + (this.locale() === option.id ? '1' : '0'))
        }.id('desktopLanguagePreferenceMenu')
      }
    }
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Row({ space: 8 }) {
        Column({ space: 4 }) {
          Text(this.title()).key('desktopLanguagePreferenceTitle').fontSize(Fs.SECONDARY)
            .lineHeight(22) // token-exempt: LanguageRow.module.css:29-34 `.title` 14/22
            .fontColor($r('sys.color.font_primary')).width('100%')
          if (!this.writable()) {
            Text($r('app.string.desktop_transcript_readonly')).fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary')).width('100%')
          }
        }.layoutWeight(1).padding({ right: this.rowGutter })
        if (this.item.userSet && this.writable()) {
          // 保留为清空 `locale.preference`、回到自动跟随系统语言的唯一入口：
          // Host 字段可缺省（dsh-client-locale/src/locale-settings.ts:8-9,24-27），WebUI `setLocale`
          // 只会写入语言 id、从不删除（dsh-client-locale/src/client/index.ts:256-262），LanguageRow 本身无重置。
          // WebUI 重置动作是 `<button>`（可 Tab 聚焦、Enter/Space 激活），外观对齐设置表单 `.reset`
          // （settings-form/fields.module.css:94-113）：12/18、label-secondary、hover label-primary、无底色无边框，
          // 与 SettingRow.ets:666-673 同口径（不再用系统品牌蓝抢主操作）；命中区 28。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text($r('app.string.action_reset')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 动作文字 12/18，行高与字号成对
              .fontColor(this.resetHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
          }
            .height(28).padding({ left: 0, right: 0 }).borderRadius(Radius.S)
            .hoverEffect(HoverEffect.None)
            .accessibilityText($r('app.string.action_reset'))
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onHover((hovered: boolean): void => { this.resetHovered = hovered; })
            .onClick((): void => {
              this.onResetSetting(this.item.key);
            }).fontSize(Fs.COMPACT)
        }
        Stack({ alignContent: Alignment.End }) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
            Text(this.valueLabel()).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI `.selector` 14/22，行高与字号成对
              .fontWeight(FontWeight.Normal).fontColor($r('sys.color.font_primary'))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          }
            .key(LANGUAGE_BUTTON_ID).id(LANGUAGE_BUTTON_ID).height(36).padding({ left: 14, right: 40 }).borderRadius(Radius.M)
            // WebUI `.selector`（LanguageRow.module.css:37-57）：radius-md(12)、bg-module-platform、
            // 14/22 label-primary；hover 切 interactive-bg-hover。
            .backgroundColor(this.hovered && this.writable() ?
              $r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill'))
            .accessibilityText(this.title()).accessibilityDescription(this.valueLabel())
            .accessibilityStateDescription(this.pickerOpen ?
              $r('app.string.desktop_a11y_workspace_row_expanded') : $r('app.string.desktop_a11y_workspace_row_collapsed'))
            .enabled(this.writable()).focusable(true).tabIndex(0)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.togglePicker(false); })
            .onKeyPreIme((event: KeyEvent): boolean => this.buttonKey(event))
            .bindPopup(this.pickerOpen, this.popupOptions())
            .hoverEffect(HoverEffect.None)
            .onHover((hovered: boolean): void => { this.hovered = hovered; }).fontSize(Fs.SECONDARY)
          // LanguageRow.tsx 的默认箭头为 14，右侧预留间隔 12、箭头 14、内距 14。
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14)
            .colorFilter($r('app.color.desktop_surface_label_primary'))
            .margin({ right: 14 }).supportSvg2(true).focusable(false).hitTestBehavior(HitTestMode.None)
            .accessibilityLevel('no')
        }.constraintSize({ maxWidth: '48%' })
      }.width('100%').padding({ top: 16, bottom: 16 })
        .borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('app.color.desktop_hairline_l2'))
      /*
       * 实时目录的拉取器：1×1 叠在行上，不占版面。
       * URL 为空（手机 / 其他分区 / 隐藏）时不渲染 ⇒ 本窗口设置模块卸载或隐藏时**不拉目录**。
       * R55-1：lite 可用（localeRouteUrl 非空）时先用原生 HTTP `DesktopLocaleRouteSource`
       * （无第二份 WebUI、5s 原生轮询）；route 失败（401/404/网络/解析）在该世代单次回退
       * `DesktopLocaleProvider`（唯一回退路径，路由组件卸载后不残留计时器）。
       * ForEach 以世代为 key ⇒ URL 变化、或偏好值真的变了（重置 / 写入落地）时重建数据源：
       * 前者避免旧 Host 的目录滞留，后者让**重置之后**的目录由重新读取/装载拿到，而不是
       * 一直沿用重置前的快照（真机那条 English 就是快照没换）。
       */
      if (this.localeSourceUrl.length > 0) {
        if (this.localeRouteUrl.length > 0 && !this.routeFallback) {
          ForEach([this.generation], (generation: number): void => {
            Column() {
              DesktopLocaleRouteSource({
                routeUrl: this.localeRouteUrl,
                launchGeneration: generation,
                onCatalog: (catalog: DesktopLocaleCatalog | undefined, reported: number): void => {
                  this.acceptCatalog(catalog, reported);
                },
                onUnavailable: (reported: number): void => {
                  this.rejectRoute(reported);
                }
              })
            }.width(1).height(1).accessibilityLevel('no')
          }, (generation: number): string => 'route-' + generation.toString())
        } else {
          ForEach([this.generation], (generation: number): void => {
            Column() {
              DesktopLocaleProvider({
                launchUrl: this.localeSourceUrl,
                launchGeneration: generation,
                onCatalog: (catalog: DesktopLocaleCatalog | undefined, reported: number): void => {
                  this.acceptCatalog(catalog, reported);
                }
              })
            }.width(1).height(1).accessibilityLevel('no')
          }, (generation: number): string => generation.toString())
        }
      }
    }.width('100%')
  }
}
