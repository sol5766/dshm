/**
 * 设置项的一行（P4-3：从 `SettingsPane` 抽出的**共用**呈现）。
 *
 * ## 为什么抽出来
 *
 * 它是设置页里最忙的一块：一行里可能带开关、单选、文本编辑、结构编辑、恢复默认，
 * 还要显示**当前值 + 来源（Host / 本机）**与"为什么改不了"的提示。
 * 通用段、预设段、以及（下一步要拆的）模型域的提供方卡片都用它 ⇒ 抄三份必然走样。
 *
 * ## 边界
 *
 * 行**不认识中枢**：能改什么、改了会怎样，全由宿主经 5 个回调决定；
 * 文案（标签 / 提示 / 当前值）由行自己算——它们只服务于这一行的显示。
 * `ui-chat.linkOpening` 的标题 / 说明 / 选项走随包 WebUI 的八语字典（跟随应用内
 * 语言实时切换）；其余项保持既有的官方中文措辞表。链接行另用可主动关闭的
 * native popup：行销毁 / Host 账号切换 / 权限撤回 / 语言或选项变化时旧回调零写，
 * 键盘取消恢复按钮焦点，触摸关闭不抢焦点。
 */

import { Fs, SettingChoice, SettingItem, SettingKind, SettingOrigin, Sp, splitSettingKey, Radius } from 'appstate';
import { mediaquery } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from '../desktop/DesktopMenuOptions';
import { DesktopChatLinkCopy, desktopChatLinkCopy, desktopChatLinkValueLabel } from '../desktop/DesktopChatLinkCopy';
import { controlMaterial, ImmersiveSwitch } from 'platform';
import { desktopFocusBox } from '../desktop/DesktopFocus';

const LINK_OPENING_KEY: string = 'ui-chat.linkOpening';
const LINK_BUTTON_ID: string = 'desktopLinkOpening';

/**
 * `ui-chat.linkOpening` 的选择弹窗快照。
 *
 * 为什么不能只存一个布尔：弹窗异步关闭（bindPopup 的 onStateChange）以及
 * postFrame 回调可能在**行销毁 / Host 切换 / 权限撤回 / 语言切换**之后才到。
 * 快照里带上行实例世代、设置键/当前值、选项、语言与来源所有者；回调落盘前
 * 逐项对**当前**行复核，任一项变了就零写。
 */
interface DesktopChatLinkPicker {
  id: number;
  key: string;
  value: string;
  choices: string[];
  sourceOwner: string;
  locale: string;
  /** 打开时来自键盘（Escape / Enter / Space）；触摸打开为 false，关闭时不抢焦点。 */
  keyboardOpened: boolean;
  /** 触摸打开后用户又用了方向键 / Tab：关闭时按键盘路径恢复焦点。 */
  keyboardNavigated: boolean;
  keyboardActive: boolean;
  focusRequest: string;
  returnFocus: boolean;
  selection: string;
}

/** 官方设置优先取本地资源，未覆盖的键保留 Host 原文。 */
@Component
export struct SettingRow {
  /** 要显示（并可能被修改）的设置项 */
  @Prop @Watch('onLinkItemChanged') item: SettingItem;
  @Prop desktopBusySend: boolean = false;
  /** 组内最后一行由调用侧传 false，避免重复分隔线。 */
  divider: boolean = true;
  /**
   * 按 WebUI `PreferenceRow` 度量呈现（`dsh-client-ui-chat/src/client/settings/PreferenceRow.module.css`）：
   * 行内 gap 8 / 上下 16、标题 14/22/400 primary、说明 12/18/400 tertiary、
   * 选择器 36 高 / 左右 14 / radius-md(12) / bg-module-platform。
   * 只给 `ui-chat.linkOpening` 与 `ui-chat.performanceUsage` 用；其余行保持 fields 行度量。
   */
  @Prop preferenceRow: boolean = false;
  /**
   * 应用内语言（`SettingsGeneral` 用 `locale.preference` 实时解析的结果）。
   * 只有 `ui-chat.linkOpening` 消费它；通用页之外的调用点保持 `zh`，不改变既有中文措辞。
   */
  @Prop @Watch('onLinkLocaleChanged') locale: string = 'zh';

  /**
   * Host / 账号来源令牌（由 SettingsGeneral 传入；其他调用点为空）。
   * 只给链接打开方式的选择弹窗做 fail-closed 复核。
   */
  @Prop @Watch('onLinkSourceChanged') sourceOwner: string = '';
  @State private selectorHovered: boolean = false;
  @State private narrowSelector: boolean = false;
  private selectorMedia?: mediaquery.MediaQueryListener;
  @State private linkPickerOpen: boolean = false;
  @State private linkItemsFocusable: boolean = false;
  private readonly rowMaterial = controlMaterial();
  private readonly onSelectorWidth = (result: mediaquery.MediaQueryResult): void => {
    if (this.active && this.narrowSelector !== result.matches) { this.narrowSelector = result.matches; }
  };
  private active: boolean = false;
  private linkPickerId: number = 0;
  private linkPicker?: DesktopChatLinkPicker;

  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string, selection?: string) => void = () => {
  };
  onEditText: (item: SettingItem) => void = () => {
  };
  onEditStruct: (item: SettingItem) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  aboutToAppear(): void {
    this.active = true;
    this.watchSelectorWidth();
  }

  aboutToDisappear(): void {
    this.active = false;
    if (this.item.key === LINK_OPENING_KEY) { this.cancelLinkPicker(); }
    this.selectorHovered = false;
    this.selectorMedia?.off('change', this.onSelectorWidth);
    this.selectorMedia = undefined;
  }

  private onLinkItemChanged(): void {
    if (this.selectorHovered && !this.selectorWritable()) { this.selectorHovered = false; }
    this.dismissLinkPickerForContextChange();
  }

  private onLinkLocaleChanged(): void {
    this.dismissLinkPickerForContextChange();
  }

  private onLinkSourceChanged(): void {
    this.dismissLinkPickerForContextChange();
  }

  /** 语言 / 来源 / 选项 / 权限在弹窗打开期间变了：主动关旧菜单，不让它继续可点。 */
  private dismissLinkPickerForContextChange(): void {
    if (this.item.key !== LINK_OPENING_KEY) { return; }
    const picker = this.linkPicker;
    if (picker !== undefined && this.linkPickerOpen && !this.linkPickerMatches(picker)) {
      this.dismissLinkPicker(picker, this.linkReturnsFocus(picker));
    }
  }

  /** 是否应按键盘路径把焦点还给按钮；触摸打开且未用键盘时为 false。 */
  private linkReturnsFocus(picker: DesktopChatLinkPicker): boolean {
    return picker.keyboardOpened || picker.keyboardNavigated;
  }

  private linkCopy(): DesktopChatLinkCopy {
    return desktopChatLinkCopy(this.locale);
  }

  private inlineChoices(): DesktopSettingsChoiceItem[] {
    const key: string = this.item.key;
    const parts = splitSettingKey(this.item.key);
    return this.item.choices.map((choice: SettingChoice): DesktopSettingsChoiceItem => {
      const label = (parts === undefined ? '' : this.officialSettingValue(parts.ns, parts.fieldPath, choice.value)) || choice.label;
      return { key: choice.value, label: label, selected: choice.value === this.item.textValue,
        action: (): void => {
          if (this.active && this.item.key === key && this.choiceWritable(choice.value)) { this.onPickChoice(key, this.item.textValue, choice.value); }
        } };
    });
  }

  private linkWritable(): boolean {
    return this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0;
  }

  private linkChoices(): string[] {
    return this.item.choices.map((choice: SettingChoice): string => choice.value);
  }

  private linkValueLabel(): string {
    const localized: string = desktopChatLinkValueLabel(this.locale, this.item.textValue);
    return localized.length > 0 ? localized : this.choiceLabel(this.item);
  }

  private linkOptionLabel(value: string): string {
    const localized: string = desktopChatLinkValueLabel(this.locale, value);
    if (localized.length > 0) { return localized; }
    for (let i = 0; i < this.item.choices.length; i++) {
      if (this.item.choices[i].value === value) { return this.item.choices[i].label; }
    }
    return value;
  }

  /**
   * 弹窗打开时的完整上下文是否仍然成立。
   *
   * 这是落盘前的最后一道门：行还活着、Host 仍可写、仍是同一个键/当前值、
   * 来源所有者与语言没换、选项目录没变。任何一项变化都返回 false，
   * `writeLinkSelection` 就不会调用 `onPickChoice`。
   */
  private linkPickerMatches(picker: DesktopChatLinkPicker): boolean {
    if (!this.active || !this.linkWritable() || picker.id !== this.linkPickerId ||
      this.item.key !== picker.key || this.item.textValue !== picker.value ||
      this.sourceOwner !== picker.sourceOwner || this.locale !== picker.locale) { return false; }
    const choices = this.linkChoices();
    if (choices.length !== picker.choices.length) { return false; }
    for (let i = 0; i < choices.length; i++) {
      if (choices[i] !== picker.choices[i]) { return false; }
    }
    return true;
  }

  private currentLinkPicker(picker: DesktopChatLinkPicker): boolean {
    return this.linkPicker === picker && this.linkPickerOpen && this.linkPickerMatches(picker);
  }

  private toggleLinkPicker(keyboard: boolean): boolean {
    if (!this.active) { return false; }
    const picker = this.linkPicker;
    if (picker !== undefined) {
      if (this.linkPickerOpen) { return this.closeLinkPicker(picker, keyboard); }
      /*
       * 弹窗已在收起、但 onStateChange 还没到：若没有待写选择，直接丢弃旧世代，
       * 允许用户马上重开；有选择则等 finish 落盘，避免把用户的选择吞掉。
       */
      if (picker.selection.length > 0) { return false; }
      this.cancelLinkPicker();
    }
    if (!this.linkWritable()) { return false; }
    this.linkPicker = {
      id: ++this.linkPickerId, key: this.item.key, value: this.item.textValue,
      choices: this.linkChoices(), sourceOwner: this.sourceOwner, locale: this.locale,
      keyboardOpened: keyboard, keyboardNavigated: false, keyboardActive: false,
      focusRequest: '', returnFocus: false, selection: ''
    };
    this.linkItemsFocusable = false;
    this.linkPickerOpen = true;
    return true;
  }

  private closeLinkPicker(picker: DesktopChatLinkPicker, returnFocus: boolean): boolean {
    if (!this.currentLinkPicker(picker)) { return false; }
    picker.returnFocus = returnFocus;
    this.linkPickerOpen = false;
    return true;
  }

  /**
   * 外部上下文变化时主动收起弹窗。它**故意不复核** `linkPickerMatches`：
   * 语言/来源变化本来就会让快照失配，这里要的是「先关掉旧菜单」。
   */
  private dismissLinkPicker(picker: DesktopChatLinkPicker, returnFocus: boolean): boolean {
    if (this.linkPicker !== picker || !this.linkPickerOpen) { return false; }
    picker.returnFocus = returnFocus;
    this.linkPickerOpen = false;
    return true;
  }

  private releaseLinkKeyboard(picker: DesktopChatLinkPicker, remainActive: boolean): void {
    if (!picker.keyboardActive) { return; }
    picker.keyboardActive = false;
    try { this.getUIContext().getFocusController().activate(remainActive, true); } catch (_) {}
  }

  private cancelLinkPicker(): void {
    this.linkPickerId++;
    const picker = this.linkPicker;
    this.linkPicker = undefined;
    this.linkPickerOpen = false;
    this.linkItemsFocusable = false;
    if (picker !== undefined) { this.releaseLinkKeyboard(picker, false); }
  }

  private finishLinkPicker(picker: DesktopChatLinkPicker): void {
    if (this.linkPicker !== picker) { return; }
    const returnFocus: boolean = picker.returnFocus && this.active;
    this.linkPicker = undefined;
    this.linkPickerOpen = false;
    this.linkItemsFocusable = false;
    this.releaseLinkKeyboard(picker, returnFocus);
    if (returnFocus) { this.restoreLinkButton(picker, 0); }
    if (picker.selection.length > 0) { this.writeLinkSelection(picker); }
  }

  private requestLinkFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private linkEntryId(): string {
    return LINK_BUTTON_ID + '-entry';
  }

  private linkOptionId(value: string): string {
    return LINK_BUTTON_ID + '-' + value;
  }

  private restoreLinkButton(picker: DesktopChatLinkPicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (picker.id !== this.linkPickerId || this.linkPicker !== undefined ||
        !this.active || !this.linkWritable()) { return; }
      if (!this.requestLinkFocus(LINK_BUTTON_ID) && attempt < 2) { this.restoreLinkButton(picker, attempt + 1); }
    }));
  }

  private focusLinkEntry(picker: DesktopChatLinkPicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentLinkPicker(picker) || this.linkItemsFocusable) { return; }
      if (!this.requestLinkFocus(this.linkEntryId()) && attempt < 2) {
        this.focusLinkEntry(picker, attempt + 1);
        return;
      }
      try {
        this.getUIContext().getFocusController().activate(true, false);
        picker.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private focusLinkOption(picker: DesktopChatLinkPicker, value: string, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentLinkPicker(picker) || picker.focusRequest !== value) { return; }
      if (!this.requestLinkFocus(this.linkOptionId(value)) && attempt < 2) {
        this.focusLinkOption(picker, value, attempt + 1);
      }
    }));
  }

  private chooseLinkOption(picker: DesktopChatLinkPicker, value: string): boolean {
    if (!this.currentLinkPicker(picker)) { return false; }
    let live: boolean = false;
    for (let i = 0; i < picker.choices.length; i++) {
      if (picker.choices[i] === value) { live = true; }
    }
    if (!live) { return false; }
    picker.selection = value;
    return this.closeLinkPicker(picker, this.linkReturnsFocus(picker));
  }

  /**
   * 唯一实际写 Host 的地方。postFrame 到达时再全套复核；行已销毁、Host/账号
   * 已换、权限已撤回、语言/选项已变、或旧 picker 已被新 picker 取代 ⇒ 零写。
   */
  private writeLinkSelection(picker: DesktopChatLinkPicker): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (picker.id !== this.linkPickerId || this.linkPicker !== undefined ||
        !this.active || !this.linkPickerMatches(picker)) { return; }
      const selection: string = picker.selection;
      picker.selection = '';
      if (selection.length === 0) { return; }
      const current: string = this.item.textValue;
      if (selection !== current) { this.onPickChoice(picker.key, current, selection); }
    }));
  }

  private plainLinkKey(event: KeyEvent, allowShift: boolean = false): boolean {
    return event.type === KeyType.Down && event.metaKey !== 1 && event.getModifierKeyState?.(['Ctrl']) !== true &&
      event.getModifierKeyState?.(['Alt']) !== true && (allowShift || event.getModifierKeyState?.(['Shift']) !== true);
  }

  private linkButtonKey(event: KeyEvent): boolean {
    const picker = this.linkPicker;
    if (picker !== undefined) { return this.linkPickerKey(event, picker, ''); }
    if (!this.plainLinkKey(event) || (event.keyCode !== KeyCode.KEYCODE_ENTER &&
      event.keyCode !== KeyCode.KEYCODE_SPACE) || !this.toggleLinkPicker(true)) { return false; }
    event.stopPropagation();
    return true;
  }

  private linkPickerKey(event: KeyEvent, picker: DesktopChatLinkPicker, value: string): boolean {
    const key = event.keyCode;
    const tab = key === KeyCode.KEYCODE_TAB;
    if (!this.plainLinkKey(event, tab) || !this.currentLinkPicker(picker)) { return false; }
    picker.keyboardNavigated = true;
    if (key === KeyCode.KEYCODE_ESCAPE || (tab && event.getModifierKeyState?.(['Shift']) === true)) {
      if (!this.closeLinkPicker(picker, true)) { return false; }
    } else if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_SPACE || (tab && value.length > 0)) {
      if (value.length === 0 ? !this.closeLinkPicker(picker, true) : !this.chooseLinkOption(picker, value)) {
        return false;
      }
    } else {
      const count: number = picker.choices.length;
      if (count === 0) { return false; }
      let index: number = -1;
      for (let i = 0; i < count; i++) {
        if (picker.choices[i] === value) { index = i; }
      }
      let next: number = 0;
      if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % count; }
      else if (key === KeyCode.KEYCODE_DPAD_UP) { next = index < 0 ? count - 1 : (index + count - 1) % count; }
      else if (key === KeyCode.KEYCODE_MOVE_END) { next = count - 1; }
      else if (key !== KeyCode.KEYCODE_MOVE_HOME && !tab) { return false; }
      const nextValue: string = picker.choices[next];
      picker.focusRequest = nextValue;
      this.linkItemsFocusable = true;
      this.focusLinkOption(picker, nextValue, 0);
    }
    event.stopPropagation();
    return true;
  }

  private linkPopupOptions(): CustomPopupOptions {
    const picker = this.linkPicker;
    const options: CustomPopupOptions = {
      builder: (): void => { this.LinkOpeningMenu(picker); },
      placement: this.preferenceRow ? Placement.BottomRight : Placement.BottomLeft, targetSpace: 4, focusable: true, mask: false,
      enableArrow: false, autoCancel: true,
      systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (picker !== undefined && this.linkPicker === picker) {
          if (action.reason === DismissReason.TOUCH_OUTSIDE) { picker.returnFocus = false; }
          else if (action.reason === DismissReason.PRESS_BACK && this.linkPickerOpen) { picker.returnFocus = true; }
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (picker === undefined || this.linkPicker !== picker) { return; }
        if (event.isVisible) { this.focusLinkEntry(picker, 0); }
        else { this.finishLinkPicker(picker); }
      }
    };
    return options;
  }

  @Builder
  private LinkOpeningMenu(picker: DesktopChatLinkPicker | undefined) {
    Stack({ alignContent: Alignment.TopStart }) {
      if (picker !== undefined) {
        Text('').id(this.linkEntryId()).width(1).height(1).position({ x: 0, y: 0 })
          .focusable(true).defaultFocus(true).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
          .onKeyPreIme((event: KeyEvent): boolean => this.linkPickerKey(event, picker, ''))
        Menu() {
          ForEach(this.item.choices, (choice: SettingChoice): void => {
            MenuItem({ content: this.linkOptionLabel(choice.value),
              endIcon: this.item.textValue === choice.value ? $r('app.media.dsh_dock_check') : undefined })
              .key(this.linkOptionId(choice.value)).id(this.linkOptionId(choice.value))
              .focusable(this.linkItemsFocusable)
              .onKeyPreIme((event: KeyEvent): boolean => this.linkPickerKey(event, picker, choice.value))
              .onChange((): void => { this.chooseLinkOption(picker, choice.value); })
          }, (choice: SettingChoice): string =>
            choice.value + '|' + this.linkOptionLabel(choice.value) + '|' +
              (this.item.textValue === choice.value ? '1' : '0'))
        }.id(LINK_BUTTON_ID + '-menu')
      }
    }
  }

  private busySendValue(): string {
    return this.item.textValue === 'steer' ? 'steer' : 'queue';
  }

  private busySendLabel(value: string): Resource {
    return value === 'steer' ? $r('app.string.desktop_busy_send_steer') : $r('app.string.desktop_busy_send_queue');
  }

  private busySendChoices(): string[] {
    return ['queue', 'steer'].filter((value: string): boolean =>
      this.item.choices.some((choice: SettingChoice): boolean => choice.value === value));
  }

  private busySendRows(): DesktopSettingsChoiceItem[] {
    const owner = this.sourceOwner;
    const selected = this.item.textValue;
    return this.busySendChoices().map((value: string): DesktopSettingsChoiceItem => ({
      key: 'desktopBusySendBehavior-' + value, label: this.busySendLabel(value),
      selected: this.busySendValue() === value,
      enabled: this.item.hostWritable && !this.item.readOnly && this.busySendValue() !== value,
      action: (): void => {
        const current: string = this.busySendValue();
        if (this.active && owner === this.sourceOwner && selected === this.item.textValue &&
          this.item.key === 'ui-conversation.busyEnter' && current !== value && this.choiceWritable(value)) {
          this.onPickChoice(this.item.key, current, value);
        }
      }
    }));
  }

  @Builder
  private BusySendMenu() {
    desktopSettingsChoiceMenu(this.busySendRows())
  }

  @Builder
  private BusySendSetting() {
    Row({ space: 8 }) {
      Column({ space: 4 }) {
        Text($r('app.string.desktop_busy_send_title')).fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary')).width('100%')
        Text($r('app.string.desktop_busy_send_description')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: PreferenceRow `.desc` 12/18（W:PreferenceRow.module.css:35-40）
          .fontColor($r('sys.color.font_tertiary')).width('100%')
      }.layoutWeight(1).padding({ right: this.selectorGutter() })
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
        Row({ space: 12 }) {
          Text(this.busySendLabel(this.busySendValue())).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: `.selector` 14/22（W:PreferenceRow.module.css:42-56）
            .fontColor($r('sys.color.font_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
        }
      }.key('desktopBusySendBehavior').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)
        .systemMaterial(this.rowMaterial)
        .backgroundColor(this.selectorFill())
        .hoverEffect(HoverEffect.None).stateEffect(false)
        .onHover((hovered: boolean): void => { this.selectorHover(hovered); })
        .constraintSize({ maxWidth: '48%' })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText($r('app.string.desktop_busy_send_title'))
        .accessibilityDescription(this.busySendLabel(this.busySendValue()))
        .enabled(this.selectorWritable())
        .bindMenu(this.BusySendMenu, desktopMenuOptions(Placement.BottomRight)).fontSize(Fs.SECONDARY)
    }.key('desktopBusySendPreference').width('100%').padding({ top: 16, bottom: 16 }) // W:PreferenceRow.module.css:3-9 `.row{padding:16px 0}`
      .borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('app.color.desktop_hairline_l2'))
  }

  @Builder
  private LinkOpeningButton() {
    // 上下文失效时必须主动关闭链接弹窗。
    // 非偏好行保留原有 fields 标题、徽标和重置入口。
    Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.TEXTUAL })
      .key(LINK_BUTTON_ID).id(LINK_BUTTON_ID)
      .fontSize(Fs.COMPACT).fontWeight(FontWeight.Normal)
      .fontColor(this.linkWritable() ? $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
      .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })
      .height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
      .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
      .backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined)
      .systemMaterial(this.rowMaterial).opacity(1)
      .enabled(this.linkWritable()).focusable(true).tabIndex(0)
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .accessibilityText(this.labelOf(this.item))
      .accessibilityDescription(this.linkValueLabel())
      .accessibilitySelected(this.linkPickerOpen)
      .onClick((): void => { this.toggleLinkPicker(false); })
      .onKeyPreIme((event: KeyEvent): boolean => this.linkButtonKey(event))
      .bindPopup(this.linkPickerOpen, this.linkPopupOptions()).type(ButtonType.Normal).hoverEffect(HoverEffect.None)
  }

  /** PreferenceRow 的 12 号箭头和左右 14 内边距。可主动关闭的链接弹窗独立于菜单。 */

  @Builder
  private LinkOpeningSelector() {
    Stack({ alignContent: Alignment.End }) {
      Button(this.linkValueLabel(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key(LINK_BUTTON_ID).id(LINK_BUTTON_ID)
        .height(36).padding({ left: 14, right: 38 }).borderRadius(Radius.M)
        .backgroundColor(this.selectorFill()).stateEffect(false)
        .onHover((hovered: boolean): void => { this.selectorHover(hovered); })
        .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal).fontColor($r('sys.color.font_primary'))
        .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.labelOf(this.item))
        .accessibilityDescription(this.linkValueLabel())
        .accessibilitySelected(this.linkPickerOpen)
        .enabled(this.linkWritable()).focusable(true).tabIndex(0)
        .onClick((): void => { this.toggleLinkPicker(false); })
        .onKeyPreIme((event: KeyEvent): boolean => this.linkButtonKey(event))
        .bindPopup(this.linkPickerOpen, this.linkPopupOptions()).hoverEffect(HoverEffect.None)
      Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
        .margin({ right: 14 }).supportSvg2(true).focusable(false).hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no')
    }.constraintSize({ maxWidth: '48%' })
  }

  /** 性能与用量的 PreferenceRow 选择器：与 `.selector` 同度量。 */
  @Builder
  private PerformanceUsageSelector() {
    Stack({ alignContent: Alignment.End }) {
      Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
        .key('desktopPerformanceUsage').id('desktopPerformanceUsage')
        .height(36).padding({ left: 14, right: 38 }).borderRadius(Radius.M)
        .backgroundColor(this.selectorFill()).stateEffect(false)
        .onHover((hovered: boolean): void => { this.selectorHover(hovered); })
        .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal).fontColor($r('sys.color.font_primary'))
        .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .accessibilityText(this.labelOf(this.item))
        .accessibilityDescription(this.valueLabelOf(this.item))
        .enabled(this.selectorWritable())
        .bindMenu(desktopSettingsChoiceMenu(this.inlineChoices()), desktopMenuOptions(Placement.BottomRight))
        .hoverEffect(HoverEffect.None)
      Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
        .margin({ right: 14 }).supportSvg2(true).focusable(false).hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no')
    }.constraintSize({ maxWidth: '48%' })
  }

  build() {
    if (this.desktopBusySend && this.item.key === 'ui-conversation.busyEnter' && this.item.kind === SettingKind.CHOICE) {
      this.BusySendSetting()
    } else {
      this.GeneralSetting()
    }
  }

  @Builder
  private GeneralSetting() {
    Row({ space: this.preferenceRow ? 8 : Sp.M }) {
      Column({ space: this.preferenceRow ? 4 : 6 }) {
        // A2-S3（D:/Temp/dshm-alignment/a2-settings.md:38-42）：WebUI 的 `.head{display:flex;gap:8px}`
        // （dsh-client-ui-primitives/src/settings-form/fields.module.css:20-28 的 .head/.badges）
        // 是 label 组与徽标之间 8px；原生此前用 Sp.XS=4（platform/src/main/ets/ui/Tokens.ets:10），
        // 两个药丸徽标贴得太近，和行内 12px 节奏也不成比例。这里只调这一层间距，不动徽标本身。
        Row({ space: Sp.S }) {
          // WebUI 的表单字段标签是 13/1.5、字重 500（settings-form/fields.module.css 的 .label）；
          // 原生此前是 14/22 的常规体，与下面的说明文字只差 2px，主次分不出来。
          Text(this.labelOf(this.item))
            .fontSize(this.preferenceRow ? Fs.SECONDARY : Fs.COMPACT)
            .lineHeight(this.preferenceRow ? 22 : 19.5) // token-exempt: PreferenceRow `.title` 14/22 与 fields `.label` 13/1.5 两档
            .fontWeight(this.preferenceRow ? FontWeight.Normal : FontWeight.Medium)
          /*
           * 两个徽标都是 WebUI 的通用 Tag（dsh-client-ui-primitives/src/Tag.module.css:4）：
           * `radius 999px / padding 1px 8px / 11px / line-height 17px / weight 500`，
           * 且 fields.tsx 里 overridden 用的是 `tone="neutral"`（同文件 :26——
           * label-secondary 文字 + bg-module-platform 底），**不是品牌色**。
           * 原生此前是 12 号、左右 6、圆角 6 的方角小签，底色又是页面底色，
           * 于是既不成药丸、也和背景糊在一起。
           */
          // 【来源标记是必需信息，不是装饰】本客户端的通知 / 离线缓存等偏好
          // 在上游根本没有对应命名空间；不标出来，用户会以为改它也会影响 Host。
          // fields 专属装饰：WebUI PreferenceRow 只输出标题/说明 + 选择器，没有徽标/重置/重启提示/只读原因
          // （W:PreferenceRow.tsx:41-58），preferenceRow 行一律不渲染这些 fields 装饰。
          if (!this.preferenceRow && this.item.origin === SettingOrigin.LOCAL) {
            Text($r('app.string.settings_machine_local'))
              .fontSize(Fs.MICRO)
              .lineHeight(17)
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_secondary'))
              .padding({ left: 8, right: 8, top: 1, bottom: 1 })
              .borderRadius(Radius.PILL)
              .backgroundColor($r('app.color.desktop_settings_panel'))
          }
          // 实测 value 是「默认 → 基线 → 用户层」三层合并的结果，
          // 只看 value 无法区分「继承默认」与「用户设成了同一个值」。
          // E114 对齐官方：官方在这一行标明"用户覆盖过哪些值"，并允许**重置为部署默认**。
          if (!this.preferenceRow && this.item.userSet) {
            Text($r('app.string.badge_overridden'))
              .fontSize(Fs.MICRO)
              .lineHeight(17)
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_secondary'))
              .padding({ left: 8, right: 8, top: 1, bottom: 1 })
              .borderRadius(Radius.PILL)
              .backgroundColor($r('app.color.desktop_settings_panel'))
          }
          // 「默认」徽标不再渲染：WebUI 的设置行只在用户覆盖过时给一个 Tag（fields.module.css 的
          // .badges），未覆盖的行头上什么都没有。每行挂一个灰药丸会把标题挤窄，也和「这里可以改」的语义相反。
        }
        .width('100%')

        // 说明文字取 WebUI 的 `.help { 12px / 1.6 }`（settings-form/fields.module.css:73-78）；
        // 不写行高时多行说明会按西文默认比例挤在一起。
        Text(this.hintOf(this.item))
          .fontSize(Fs.CAPTION).lineHeight(this.preferenceRow ? 18 : 19)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')

        // `applies: 'restart'` 的命名空间改完需要重启 Host 才生效。
        // 不提示就是骗用户「已经生效了」。
        if (!this.preferenceRow && !this.item.appliesLive) {
          Text($r('app.string.settings_restart_host_hint'))
            .fontSize(Fs.CAPTION).lineHeight(18)
            .fontColor($r('app.color.desktop_state_warn_label'))
            .width('100%')
        }

        // 不可编辑的原因必须说清楚，而且**两种原因文案不同**：
        //   - Host 不接受写 → 是权限/来源问题，用户无从改变；
        //   - 本客户端还没做该形态的编辑器 → 是我们的功能缺口，不是 Host 的限制。
        // 把后者写成前者会误导用户去 Host 上找权限开关。
        if (!this.preferenceRow && this.item.readOnly) {
          Text(this.readOnlyReasonText())
            .fontSize(Fs.CAPTION).lineHeight(18)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
      }
      .layoutWeight(1)
      .padding({ right: this.preferenceRow ? this.selectorGutter() : 0 })

      // 重置为部署默认（只对"已覆盖"的项出现，见 `onResetSetting` 的说明；fields 专属，PreferenceRow 无重置入口）
      if (!this.preferenceRow && this.item.userSet && this.item.hostWritable && !this.item.readOnly) {
        // WebUI 的复位按钮是纯文字链、用次要文字色（settings-form/fields.module.css:94 的 .reset：
        // font-size 12px / color label-secondary / 无底色无边框）；此前常驻品牌色，
        // 让「复位」看起来像主操作，抢了下面真正的主控件。改为 Button 以获得键盘可达与焦点环。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text($r('app.string.action_reset'))
            .fontSize(Fs.CAPTION).lineHeight(18)
            .fontColor($r('sys.color.font_secondary'))
        }
        .padding(0)
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick(() => {
          this.onResetSetting(this.item.key);
        })
      }

      if (this.item.kind === SettingKind.TOGGLE) {
        ImmersiveSwitch({
          isOn: this.item.boolValue,
          isEnabled: !this.item.readOnly,
          accessibilityLabel: this.labelOf(this.item),
          focusBoxStyle: desktopFocusBox(),
          onChange: (on: boolean): void => {
            // 同值回调来自宿主回显，跳过它以免复位后再写入用户覆盖。
            if (on === this.item.boolValue) { return; }
            this.onToggleSetting(this.item.key, on);
          }
        })
      } else if (this.item.kind === SettingKind.CHOICE) {
        if (this.item.key === LINK_OPENING_KEY && (this.preferenceRow || (!this.item.readOnly && this.item.choices.length > 0))) {
          if (this.preferenceRow) { this.LinkOpeningSelector() } else { this.LinkOpeningButton() }
        } else if (this.item.key === 'ui-chat.performanceUsage' &&
          (this.preferenceRow || (!this.item.readOnly && this.item.choices.length > 0))) {
          if (this.preferenceRow) {
            this.PerformanceUsageSelector()
          } else {
            Button(this.valueLabelOf(this.item), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
              .key('desktopPerformanceUsage')
              .fontSize(Fs.COMPACT)
              .height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)
              .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
              .backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined)
              .systemMaterial(this.rowMaterial)
              .fontColor(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0 ?
                $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
              .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 }).opacity(1)
              .enabled(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0)
              .hoverEffect(HoverEffect.None)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .accessibilityText(this.labelOf(this.item))
              .accessibilityDescription(this.valueLabelOf(this.item))
              .bindMenu(desktopSettingsChoiceMenu(this.inlineChoices()), desktopMenuOptions(Placement.BottomLeft))
          }
        } else {
          // WebUI 的设置表单把值画成 34 高、0.5 描边的输入盒（fields.module.css:115-125 .input：
          // height 34 / padding 0 12 / border 0.5 l4 / radius md / 13 号），选择项右侧还有 12 的箭头。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 4 }) {
              Text(this.valueLabelOf(this.item)).fontSize(Fs.COMPACT).lineHeight(20)
                .fontColor(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0 ?
                  $r('sys.color.font_primary') : $r('sys.color.font_tertiary'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
              if (!this.item.readOnly) {
                Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
                  .accessibilityLevel('no')
              }
            }.width('100%')
          }
          .constraintSize({ minWidth: 96, maxWidth: 240, minHeight: 34 })
          .padding({ left: 12, right: 12 })
          .borderRadius(Radius.M)
          // R56 R2-04：fields `.input` border-l4 / bg-layer-3；材质可用走 systemMaterial，缺失时显式 layer3 回退。
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
          .backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined).systemMaterial(this.rowMaterial)
          // WebUI 的 CHOICE 是贴着值框展开的 select；原生此前走居中 Sheet，离控件很远且层级突兀。
          .bindMenu(desktopSettingsChoiceMenu(this.inlineChoices()), desktopMenuOptions(Placement.BottomLeft))
          // 只读/不可写/无可选项时与 Toggle 一致地禁用：不进 Tab 序列、不弹无效菜单（fields.tsx:86,104 disabled）。
          .enabled(this.item.hostWritable && !this.item.readOnly && this.item.choices.length > 0)
          // 键盘可达：Button 默认带按钮角色与 Enter/Space 触发；读屏顺序对齐 WebUI 的 `<label for>` + 值：
          // 先字段名、后当前值（fields.tsx:68,95-104；R13 a11y #14）。
          // R12-12 为消除"可聚焦死按钮"改真禁用；Button 禁用态默认 0.4 会叠加手动的 font_tertiary，
          // 而 WebUI `.input:disabled` 只换字色、背景/描边不变（fields.module.css:132-135）⇒ 显式还原整钮不透明度。
          .opacity(1)
          .accessibilityText(this.labelOf(this.item))
          .accessibilityDescription(this.valueLabelOf(this.item))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
        }
      } else if (this.item.kind === SettingKind.STRUCT) {
        // 结构化值（数组 / 嵌套对象 / 复杂 union）：整值编辑。
        // 与 TEXT 一样**必须可点**——不可点的控件等于没有这个功能。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text(this.structValueText(this.item))
            .fontSize(Fs.COMPACT).lineHeight(20)
            .fontColor(this.item.readOnly ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .constraintSize({ maxWidth: 216, minHeight: 34 })
        .padding({ left: 12, right: 12 })
        .borderRadius(Radius.M)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
        .backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined).systemMaterial(this.rowMaterial)
        // R13 R-03：Button 禁用态默认 0.4 会叠加手动 font_tertiary；WebUI `.input:disabled` 只换字色（fields.module.css:132-135）。
        .opacity(1)
        // 只读项禁用（不退化为可聚焦死按钮）；字段名/当前值语义与 CHOICE 同口径（fields.tsx:68,95-104）。
        .enabled(!this.item.readOnly)
        .accessibilityText(this.labelOf(this.item))
        .accessibilityDescription(this.structValueText(this.item))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick(() => {
          if (!this.item.readOnly) {
            this.onEditStruct(this.item);
          }
        })
      } else {
        // TEXT（字符串 / 数字）：**必须可点**才有编辑入口。
        // 曾经这里只是一个带 `.maxLines(1)` 的静态 `Text`——数据与 kind 都对，
        // 但没有任何点击处理，于是「文本/数字项可编辑」这件事**只存在于代码里**，
        // 界面上看不出可以点（UI 导出里该节点没有 clickable 标记）。
        // 一个不可点的控件等于没有这个功能。改为 Button 以获得键盘可达与焦点环。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text(this.item.textValue.length > 0 ? this.item.textValue : this.resText($r('app.string.settings_not_set')))
            .fontSize(Fs.COMPACT).lineHeight(20)
            .fontColor(this.item.readOnly ? $r('sys.color.font_tertiary') : $r('sys.color.font_primary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .constraintSize({ maxWidth: 216, minHeight: 34 })
        .padding({ left: 12, right: 12 })
        .borderRadius(Radius.M)
        .border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })
        .backgroundColor(this.rowMaterial === undefined ? $r('app.color.desktop_surface_layer3') : undefined).systemMaterial(this.rowMaterial)
        // R13 R-03：同 STRUCT，显式不透明以对齐 WebUI 禁用只换字色。
        .opacity(1)
        // 只读项禁用；补字段名与当前值语义（fields.tsx:68,95-104）。
        .enabled(!this.item.readOnly)
        .accessibilityText(this.labelOf(this.item))
        .accessibilityDescription(this.item.textValue.length > 0 ? this.item.textValue :
          this.resText($r('app.string.settings_not_set')))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick(() => {
          if (!this.item.readOnly) {
            this.onEditText(this.item);
          }
        })
      }
    }
    .width('100%')
    .padding({ top: this.preferenceRow ? 16 : 12, bottom: this.preferenceRow ? 16 : 12 })
    .border({ width: { bottom: this.divider ? 0.5 : 0 }, color: $r('app.color.desktop_hairline_l2') })
    .accessibilityText(this.accessibilityLabel())
  }

  private accessibilityLabel(): string {
    if (this.item.key === 'ui-chat.linkOpening') {
      const copy: DesktopChatLinkCopy = this.linkCopy();
      return `${copy.title}。${copy.description}`;
    }
    return `${this.item.label}。${this.localHintText(this.item)}`;
  }

  private watchSelectorWidth(): void {
    if (!this.preferenceRow && !(this.desktopBusySend && this.item.key === 'ui-conversation.busyEnter')) { return; }
    const media = this.getUIContext().getMediaQuery().matchMediaSync('(max-width: 767vp)');
    this.selectorMedia = media;
    this.onSelectorWidth(media);
    media.on('change', this.onSelectorWidth);
  }

  private choiceWritable(value: string): boolean {
    return this.item.hostWritable && !this.item.readOnly &&
      this.item.choices.some((option: SettingChoice): boolean => option.value === value);
  }

  private selectorGutter(): number {
    return this.narrowSelector ? 16 : 48;
  }

  private selectorWritable(): boolean {
    if (!this.item.hostWritable || this.item.readOnly) { return false; }
    if (this.item.key === 'ui-conversation.busyEnter') {
      return this.item.choices.some((choice: SettingChoice): boolean => choice.value === 'queue' || choice.value === 'steer');
    }
    return this.item.choices.length > 0;
  }

  private selectorHover(hovered: boolean): void {
    this.selectorHovered = hovered && this.selectorWritable();
  }

  private selectorFill(): ResourceColor {
    if (this.selectorHovered && this.selectorWritable()) { return $r('app.color.desktop_surface_hover'); }
    return $r('app.color.composer_selector_fill');
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  /**
   * 结构化项的"当前值"摘要（只用于显示；真值在 `rawJson`，编辑浮层也从 `rawJson` 预填）。
   *
   * 摘要不是设置值，因此模型层不再把它塞进 `textValue`（那里必须是能参与比较与写回的原值）。
   */
  private structValueText(item: SettingItem): string {
    if (item.rawJson.length === 0) {
      return this.resText($r('app.string.settings_not_set'));
    }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.settings_struct_value_summary').id, item.structType, `${item.rawJson.length}`) ?? '';
  }

  /**
   * 设置的说明文字：上游 `description` 原文 + 模型带出的本地化片段。
   *
   * 片段是「句子 → 片段」两级结构（见 `SettingItem.hintParts`）：句子内片段用空格、
   * 句子之间用 `settings_hint_sentence_sep`。模型层没有 UI 上下文，解析不了 `Resource`，
   * 也无法把多个 `Resource` 拼成字符串，所以这一步只能在视图里做。
   */
  private localHintText(item: SettingItem): string {
    const sentences: ResourceStr[][] = item.hintParts === undefined ? [] : item.hintParts;
    const separator: string = this.resText($r('app.string.settings_hint_sentence_sep'));
    let out: string = item.hint;
    for (let i = 0; i < sentences.length; i++) {
      const tokens: ResourceStr[] = sentences[i];
      if ((this.preferenceRow || item.key === 'ui-settings-general.welcomeNoticeVersion' || item.key === 'ui-onboarding.welcomeNoticeVersion' ||
        item.key === 'ui-conversation.maxConcurrentFileUploads') && tokens.length === 2 &&
        tokens[1] === item.key && typeof tokens[0] !== 'string' && tokens[0].id === $r('app.string.settings_hint_host_key').id) {
        continue;
      }
      let sentence: string = '';
      for (let j = 0; j < tokens.length; j++) {
        const token: ResourceStr = tokens[j];
        const text: string = typeof token === 'string' ? token : this.resText(token);
        if (text.length === 0) { continue; }
        sentence = sentence.length === 0 ? text : sentence + ' ' + text;
      }
      if (sentence.length === 0) { continue; }
      out = out.length === 0 ? sentence : out + separator + sentence;
    }
    return out;
  }

  private readOnlyReasonText(): string {
    return this.item.hostWritable
      ? this.resText($r('app.string.settings_read_only_form_unsupported'))
      : this.resText($r('app.string.settings_host_write_rejected'));
  }

  /**
   * 选择项的显示文案：优先用选项自带的显示名，找不到就回退到取值本身。
   *
   * 上游实测**没有**枚举显示名（`const.value` 就是取值），所以 `label` 与
   * `value` 目前相同；但契约里两者是分开的，界面按「优先 label」渲染，
   * 将来上游补上显示名时不需要改这里。
   */
  private choiceLabel(item: SettingItem): string {
    for (let i = 0; i < item.choices.length; i++) {
      if (item.choices[i].value === item.textValue) {
        return item.choices[i].label;
      }
    }
    return item.textValue.length > 0 ? item.textValue : this.resText($r('app.string.settings_not_set'));
  }

  private officialSettingLabel(ns: string, key: string): string {
    if (ns === 'ui-chat' && key === 'performanceUsage') { return this.resText($r('app.string.settings_ui_chat_performance_usage')); }
    if (ns === 'ui-theme' && key === 'preference') {
      return this.resText($r('app.string.settings_ui_theme_preference'));
    }
    if (ns === 'ui-theme' && key === 'fontSize') {
      return this.resText($r('app.string.settings_ui_theme_font_size'));
    }
    if (ns === 'locale' && key === 'preference') {
      return this.resText($r('app.string.settings_locale_preference'));
    }
    if (ns === 'ui-chat' && key === 'transcriptView') {
      return this.resText($r('app.string.settings_ui_chat_transcript_view'));
    }
    if (ns === 'ui-conversation' && key === 'maxConcurrentFileUploads') {
      return this.resText($r('app.string.desktop_general_max_uploads'));
    }
    if (ns === 'ui-conversation' && key === 'busyEnter') {
      return this.resText($r('app.string.settings_ui_conversation_busy_enter'));
    }
    if ((ns === 'ui-onboarding' || ns === 'ui-settings-general') && key === 'welcomeNoticeVersion') {
      return this.resText($r('app.string.settings_ui_onboarding_welcome_notice_version'));
    }
    // 个性化推荐开关：官方给的是「个性化推荐」而不是 schema 里的 `enabled`。
    if (ns === 'action-cards' && key === 'enabled') {
      return this.resText($r('app.string.settings_action_cards_enabled'));
    }
    /*
     * E155（用户反馈③）：**预设分区**此前直接显示宿主给的英文键，中文界面里很突兀。
     * 键名取自真机截图（`agent-default-model` / `agent-loop` / `agent-presets`）。
     */
    if (ns === 'agent-default-model' && key === 'provider') {
      return this.resText($r('app.string.settings_agent_default_model_provider'));
    }
    if (ns === 'agent-default-model' && key === 'model') {
      return this.resText($r('app.string.settings_agent_default_model_model'));
    }
    if (ns === 'agent-default-model' && key === 'reasoningEffort') {
      return this.resText($r('app.string.settings_agent_default_model_reasoning_effort'));
    }
    if (ns === 'agent-loop' && key === 'maxParallelToolCalls') {
      return this.resText($r('app.string.settings_agent_loop_max_parallel_tool_calls'));
    }
    if (ns === 'agent-presets' && key === 'default') {
      return this.resText($r('app.string.settings_agent_presets_default'));
    }
    if (ns === 'subagent-model-selection' && key === 'enabled') {
      return this.resText($r('app.string.settings_subagent_model_enabled'));
    }
    if (ns === 'subagent-model-selection' && key === 'allowedModels') {
      return this.resText($r('app.string.settings_subagent_allowed_models'));
    }
    return '';
  }

  /** 官方对**选项值**的措辞（取不到就返回空串，由调用方回落原值） */
  private officialSettingValue(ns: string, key: string, value: string): string {
    if (ns === 'ui-chat' && key === 'performanceUsage') {
      if (value === 'compact') { return this.resText($r('app.string.settings_performance_compact')); }
      if (value === 'detailed') { return this.resText($r('app.string.settings_performance_detailed')); }
    }
    if (ns === 'ui-theme' && key === 'preference') {
      if (value === 'light') {
        return this.resText($r('app.string.settings_theme_light'));
      }
      if (value === 'dark') {
        return this.resText($r('app.string.settings_theme_dark'));
      }
      if (value === 'system') {
        return this.resText($r('app.string.settings_theme_system'));
      }
    }
    if (ns === 'ui-chat' && key === 'transcriptView') {
      if (value === 'normal') {
        return this.resText($r('app.string.settings_transcript_normal'));
      }
      if (value === 'compact') {
        return this.resText($r('app.string.settings_transcript_compact'));
      }
    }
    return '';
  }

  /** 官方对**说明文字**的措辞（同上，取不到返回空串） */
  private officialSettingHint(ns: string, key: string): string {
    if (ns === 'ui-chat' && key === 'performanceUsage') { return this.resText($r('app.string.settings_performance_hint')); }
    if (ns === 'ui-theme' && key === 'fontSize') {
      return this.resText($r('app.string.settings_font_size_hint'));
    }
    if (ns === 'ui-chat' && key === 'transcriptView') {
      return this.resText($r('app.string.settings_transcript_hint'));
    }
    return '';
  }

  private labelOf(item: SettingItem): string {
    if (item.key === 'ui-chat.linkOpening') { return this.linkCopy().title; }
    const parts = splitSettingKey(item.key);
    if (parts === undefined) {
      return item.label;
    }
    const official: string = this.officialSettingLabel(parts.ns, parts.fieldPath);
    return official.length > 0 ? official : item.label;
  }

  private hintOf(item: SettingItem): string {
    if (item.key === 'ui-chat.linkOpening') { return this.linkCopy().description; }
    const local: string = this.localHintText(item);
    const parts = splitSettingKey(item.key);
    if (parts !== undefined) {
      const official: string = this.officialSettingHint(parts.ns, parts.fieldPath);
      if (official.length > 0) {
        return local.length > 0 ? `${official} · ${local}` : official;
      }
    }
    return local;
  }

  private valueLabelOf(item: SettingItem): string {
    if (item.key === 'ui-chat.linkOpening') {
      const localized: string = desktopChatLinkValueLabel(this.locale, item.textValue);
      if (localized.length > 0) { return localized; }
      return this.choiceLabel(item);
    }
    const parts = splitSettingKey(item.key);
    if (parts !== undefined) {
      const official: string = this.officialSettingValue(parts.ns, parts.fieldPath, item.textValue);
      if (official.length > 0) {
        return official;
      }
    }
    return this.choiceLabel(item);
  }
}
