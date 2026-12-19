import { SettingChoice, SettingItem, Fs, Radius } from 'appstate';
import { KeyCode } from '@kit.InputKit';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopFocusBox } from './DesktopFocus';
import {
  DESKTOP_COLLAPSE_TIMING_KEY, DESKTOP_FOLDED_REPLIES_KEY, DESKTOP_TRANSCRIPT_VIEW_KEY,
  desktopTranscriptPreferenceValue, showDesktopFoldedReplies
} from './DesktopTranscriptPreferencesModel';

export { hasDesktopTranscriptPreferences, isDesktopTranscriptPreference } from './DesktopTranscriptPreferencesModel';

interface DesktopTranscriptChoice {
  value: string;
  label: Resource;
}

interface DesktopTranscriptControl {
  settingKey: string;
  controlKey: string;
  title: Resource;
  hint: Resource;
  choices: DesktopTranscriptChoice[];
}

interface DesktopTranscriptPicker {
  id: number;
  key: string;
  value: string;
  choices: DesktopTranscriptChoice[];
  focusRequest: string;
  keyboardActive: boolean;
  returnFocus: boolean;
  selection: string;
}

const VIEW_CONTROL: DesktopTranscriptControl = {
  settingKey: DESKTOP_TRANSCRIPT_VIEW_KEY,
  controlKey: 'desktopTranscriptView',
  title: $r('app.string.desktop_transcript_work_details'),
  hint: $r('app.string.desktop_transcript_work_details_hint'),
  choices: [
    { value: 'compact', label: $r('app.string.desktop_transcript_view_compact') },
    { value: 'standard', label: $r('app.string.desktop_transcript_view_standard') },
    { value: 'detailed', label: $r('app.string.desktop_transcript_view_detailed') },
    { value: 'verbose', label: $r('app.string.desktop_transcript_view_verbose') }
  ]
};
const TIMING_CONTROL: DesktopTranscriptControl = {
  settingKey: DESKTOP_COLLAPSE_TIMING_KEY,
  controlKey: 'desktopCollapseTiming',
  title: $r('app.string.desktop_transcript_collapse_timing'),
  hint: $r('app.string.desktop_transcript_collapse_timing_hint'),
  choices: [
    { value: 'completion', label: $r('app.string.desktop_transcript_collapse_completion') },
    { value: 'next-input', label: $r('app.string.desktop_transcript_collapse_next_input') }
  ]
};
const REPLIES_CONTROL: DesktopTranscriptControl = {
  settingKey: DESKTOP_FOLDED_REPLIES_KEY,
  controlKey: 'desktopFoldedReplies',
  title: $r('app.string.desktop_transcript_folded_replies'),
  hint: $r('app.string.desktop_transcript_folded_replies_hint'),
  choices: [
    { value: 'all', label: $r('app.string.desktop_transcript_folded_all') },
    { value: 'final', label: $r('app.string.desktop_transcript_folded_final') }
  ]
};

@Component
struct DesktopTranscriptPreferenceRow {
  @Prop @Watch('itemChanged') item: SettingItem;
  @Prop control: DesktopTranscriptControl = VIEW_CONTROL;
  /**
   * 是否画行底 0.5 分隔线。WebUI 的 PreferenceRow 行自带 `border-bottom`，但
   * `GeneralSection.module.css:54-57` 去掉**最后一个兄弟**的底边——卡片里末行不能多一条线。
   * 行自己不知道后面还有没有可见行，所以由 `DesktopTranscriptPreferences` 传。
   */
  @Prop divider: boolean = true;
  onPickChoice: (key: string, current: string, selection: string) => void = () => {
  };
  @Prop rowGutter: number = 48;
  @State private hovered: boolean = false;
  @State private pickerOpen: boolean = false;
  @State private itemsFocusable: boolean = false;
  private active: boolean = false;
  private pickerId: number = 0;
  private picker?: DesktopTranscriptPicker;

  aboutToAppear(): void { this.active = true; }

  aboutToDisappear(): void {
    this.active = false;
    this.hovered = false;
    this.cancelPicker();
  }

  private value(): string {
    return desktopTranscriptPreferenceValue(this.item.key, this.item.textValue);
  }

  private valueLabel(): Resource {
    const current: string = this.value();
    return this.control.choices.find((choice: DesktopTranscriptChoice): boolean => choice.value === current)?.label ??
      this.control.choices[0].label;
  }

  private choices(): DesktopTranscriptChoice[] {
    return this.control.choices.filter((choice: DesktopTranscriptChoice): boolean =>
      this.item.choices.some((hostChoice: SettingChoice): boolean => hostChoice.value === choice.value));
  }

  private writable(): boolean {
    return this.item.hostWritable && !this.item.readOnly && this.control.choices.some((choice: DesktopTranscriptChoice): boolean =>
      this.item.choices.some((available: SettingChoice): boolean => available.value === choice.value));
  }

  private selectorFill(): ResourceColor {
    return this.hovered && this.writable() ? $r('app.color.desktop_surface_hover') : $r('app.color.composer_selector_fill');
  }

  private pickerMatchesItem(picker: DesktopTranscriptPicker): boolean {
    if (!this.active || !this.item.hostWritable || this.item.readOnly || this.item.key !== picker.key ||
      this.item.textValue !== picker.value) { return false; }
    const choices = this.choices();
    return choices.length === picker.choices.length && choices.every((choice: DesktopTranscriptChoice, index: number): boolean =>
      choice.value === picker.choices[index].value);
  }

  private itemChanged(): void {
    if (this.hovered && !this.writable()) { this.hovered = false; }
    const picker = this.picker;
    if (picker !== undefined && !this.pickerMatchesItem(picker)) { this.cancelPicker(); }
  }

  private currentPicker(picker: DesktopTranscriptPicker): boolean {
    return this.picker === picker && this.pickerOpen && this.pickerMatchesItem(picker);
  }

  private togglePicker(keyboard: boolean): boolean {
    const picker = this.picker;
    if (picker !== undefined) { return this.closePicker(picker, keyboard); }
    if (!this.active || !this.writable()) { return false; }
    this.picker = { id: ++this.pickerId, key: this.item.key, value: this.item.textValue, choices: this.choices(),
      focusRequest: '', keyboardActive: false, returnFocus: false, selection: '' };
    this.itemsFocusable = false;
    this.pickerOpen = true;
    return true;
  }

  private closePicker(picker: DesktopTranscriptPicker, returnFocus: boolean): boolean {
    if (!this.currentPicker(picker)) { return false; }
    picker.returnFocus = returnFocus;
    this.pickerOpen = false;
    return true;
  }

  private releaseKeyboard(picker: DesktopTranscriptPicker, remainActive: boolean): void {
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

  private finishPicker(picker: DesktopTranscriptPicker): void {
    if (this.picker !== picker) { return; }
    this.picker = undefined;
    this.pickerOpen = false;
    this.itemsFocusable = false;
    this.releaseKeyboard(picker, picker.returnFocus && this.pickerMatchesItem(picker));
    if (picker.returnFocus || picker.selection) { this.completePicker(picker, 0); }
  }

  private requestFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private completePicker(picker: DesktopTranscriptPicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (picker.id !== this.pickerId || this.picker !== undefined || !this.pickerMatchesItem(picker)) { return; }
      // Restore the selector before publishing a new value, as the bundled row does.
      if (picker.returnFocus && !this.requestFocus(this.control.controlKey) && attempt < 2) {
        this.completePicker(picker, attempt + 1);
        return;
      }
      const selection = picker.selection;
      picker.selection = '';
      const current = this.value();
      if (selection && selection !== current) { this.onPickChoice(picker.key, current, selection); }
    }));
  }

  private entryId(): string { return this.control.controlKey + '-entry'; }

  private optionId(value: string): string { return this.control.controlKey + '-' + value; }

  private focusEntry(picker: DesktopTranscriptPicker, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentPicker(picker) || this.itemsFocusable || picker.keyboardActive) { return; }
      if (!this.requestFocus(this.entryId())) {
        if (attempt < 2) { this.focusEntry(picker, attempt + 1); }
        return;
      }
      try {
        this.getUIContext().getFocusController().activate(true, false);
        picker.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private focusOption(picker: DesktopTranscriptPicker, value: string, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!this.currentPicker(picker) || picker.focusRequest !== value) { return; }
      if (!this.requestFocus(this.optionId(value)) && attempt < 2) { this.focusOption(picker, value, attempt + 1); }
    }));
  }

  private chooseOption(picker: DesktopTranscriptPicker, value: string): boolean {
    if (!this.currentPicker(picker) ||
      !picker.choices.some((choice: DesktopTranscriptChoice): boolean => choice.value === value)) { return false; }
    picker.selection = value;
    return this.closePicker(picker, true);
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

  private pickerKey(event: KeyEvent, picker: DesktopTranscriptPicker, value: string): boolean {
    const key = event.keyCode;
    const tab = key === KeyCode.KEYCODE_TAB;
    if (!this.plainKey(event, tab) || !this.currentPicker(picker)) { return false; }
    if (key === KeyCode.KEYCODE_ESCAPE || (tab && event.getModifierKeyState?.(['Shift']) === true)) {
      if (!this.closePicker(picker, true)) { return false; }
    } else if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_SPACE || (tab && value.length > 0)) {
      if (value.length === 0 ? !this.closePicker(picker, true) : !this.chooseOption(picker, value)) { return false; }
    } else {
      const count = picker.choices.length;
      const index = picker.choices.findIndex((choice: DesktopTranscriptChoice): boolean => choice.value === value);
      let next = 0;
      if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % count; }
      else if (key === KeyCode.KEYCODE_DPAD_UP) { next = index < 0 ? count - 1 : (index + count - 1) % count; }
      else if (key === KeyCode.KEYCODE_MOVE_END) { next = count - 1; }
      else if (key !== KeyCode.KEYCODE_MOVE_HOME && !tab) { return false; }
      const nextValue = picker.choices[next].value;
      picker.focusRequest = nextValue;
      this.itemsFocusable = true;
      this.focusOption(picker, nextValue, 0);
    }
    event.stopPropagation();
    return true;
  }

  private popupOptions(): CustomPopupOptions {
    const picker = this.picker;
    return {
      builder: (): void => { this.ChoiceMenu(picker); }, placement: Placement.BottomRight, targetSpace: 4,
      focusable: true, mask: false, enableArrow: false, autoCancel: true,
      systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,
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
  }

  @Builder
  private ChoiceMenu(picker: DesktopTranscriptPicker | undefined) {
    Stack({ alignContent: Alignment.TopStart }) {
      if (picker !== undefined) {
        Text('').id(this.entryId()).width(1).height(1).position({ x: 0, y: 0 })
          .focusable(true).defaultFocus(true).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
          .onKeyPreIme((event: KeyEvent): boolean => this.pickerKey(event, picker, ''))
        Menu() {
          ForEach(picker.choices, (choice: DesktopTranscriptChoice): void => {
            MenuItem({ content: choice.label }).key(this.optionId(choice.value)).id(this.optionId(choice.value))
              .focusable(this.itemsFocusable).selectIcon(true).selected(this.value() === choice.value)
              .onKeyPreIme((event: KeyEvent): boolean => this.pickerKey(event, picker, choice.value))
              .onChange((): void => { this.chooseOption(picker, choice.value); })
          }, (choice: DesktopTranscriptChoice): string => choice.value)
        }.id(this.control.controlKey + '-menu')
      }
    }
  }

  build() {
    /*
     * WebUI `PreferenceRow.module.css:3-9 .row`：`gap:8px; padding:16px 0;
     * border-bottom:0.5px border-l2`；标题 `:28-33` 14/22/400 primary、
     * 说明 `:35-40` 12/18/400 tertiary。选择器 `:42-56 .selector` 36 高 / `0 14px` /
     * radius-md(12) / bg-module-platform（原生同值令牌 `composer_selector_fill`）。
     */
    Row({ space: 8 }) {
      Column({ space: 4 }) {
        Text(this.control.title).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 行标题 14/22（W:PreferenceRow.module.css:28-33 .title）
          .fontColor($r('app.color.desktop_surface_label_primary')).width('100%')
        Text(this.control.hint).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: WebUI 行说明 12/18（W:PreferenceRow.module.css:35-40 .desc）
          .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
        if (!this.item.hostWritable) {
          Text($r('app.string.desktop_transcript_readonly')).fontSize(Fs.CAPTION).lineHeight(18) // token-exempt: 同上说明行 12/18
            .fontColor($r('app.color.desktop_surface_label_tertiary')).width('100%')
        }
      }.layoutWeight(1).padding({ right: this.rowGutter })
      Stack({ alignContent: Alignment.End }) {
        Button(this.valueLabel(), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key(this.control.controlKey).id(this.control.controlKey).height(36).padding({ left: 14, right: 38 }).borderRadius(Radius.M)
          .backgroundColor(this.selectorFill()).stateEffect(false)
          .onHover((inside: boolean): void => { this.hovered = inside && this.writable(); })
          .fontSize(Fs.SECONDARY).fontWeight(FontWeight.Normal).fontColor($r('app.color.desktop_surface_label_primary'))
          .labelStyle({ overflow: TextOverflow.Ellipsis, maxLines: 1 })
          .accessibilityText(this.control.title).accessibilityDescription(this.valueLabel())
          .accessibilitySelected(this.pickerOpen)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(this.writable()).focusable(true).tabIndex(0)
          .onClick((): void => { this.togglePicker(false); })
          .onKeyPreIme((event: KeyEvent): boolean => this.buttonKey(event))
          .bindPopup(this.pickerOpen, this.popupOptions()).hoverEffect(HoverEffect.None)
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)
          .margin({ right: 14 }).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).focusable(false).hitTestBehavior(HitTestMode.None)
          .accessibilityLevel('no')
      }.constraintSize({ maxWidth: '48%' })
    }.width('100%').padding({ top: 16, bottom: 16 })
      .borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('app.color.desktop_hairline_l2'))
  }
}

@Component
export struct DesktopTranscriptPreferences {
  @Prop items: SettingItem[] = [];
  onPickChoice: (key: string, current: string, selection: string) => void = () => {
  };

  @Prop rowGutter: number = 48;

  private itemFor(control: DesktopTranscriptControl): SettingItem | undefined {
    return this.items.find((item: SettingItem): boolean => item.key === control.settingKey);
  }

  /** 这一行当前是否可见。折叠后回复只在非 verbose 下出现（与 WebUI `TranscriptViewRow.tsx:88` 一致）。 */
  private visible(control: DesktopTranscriptControl): boolean {
    if (control === REPLIES_CONTROL && !showDesktopFoldedReplies(this.items)) { return false; }
    return this.itemFor(control) !== undefined;
  }

  /** 该行后面是否还有可见行：末行不画行底分隔（`GeneralSection.module.css:54-57`）。 */
  private hasLaterControl(control: DesktopTranscriptControl): boolean {
    if (control === VIEW_CONTROL) { return this.visible(TIMING_CONTROL) || this.visible(REPLIES_CONTROL); }
    if (control === TIMING_CONTROL) { return this.visible(REPLIES_CONTROL); }
    return false;
  }

  @Builder
  private Preference(control: DesktopTranscriptControl, item: SettingItem | undefined = this.itemFor(control)) {
    if (item !== undefined && (control !== REPLIES_CONTROL || showDesktopFoldedReplies(this.items))) {
      DesktopTranscriptPreferenceRow({ item: item, control: control, rowGutter: this.rowGutter,
        divider: this.hasLaterControl(control), onPickChoice: this.onPickChoice })
    }
  }

  build() {
    Column() {
      this.Preference(VIEW_CONTROL)
      this.Preference(TIMING_CONTROL)
      this.Preference(REPLIES_CONTROL)
    }.width('100%')
  }
}
