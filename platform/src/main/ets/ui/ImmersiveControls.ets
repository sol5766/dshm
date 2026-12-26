/**
 * 沉浸光感开关与勾选控件（共享单源，API 26 `uiMaterial`）。
 *
 * 【为什么自定义而不是直接用原生 Toggle / Checkbox】
 *   原生 Toggle / Checkbox 只能调 selectedColor / switchStyle 这类纯色参数，
 *   在内容区里无法和本仓的「光感胶囊 / 光感按钮」保持同一套玻璃材质层次；
 *   这里用官方 `systemMaterial(toggleMaterial(...))` 承载轨道与勾选框，
 *   开=强调色厚玻璃、关=中性薄玻璃，并带系统材质交互形变与触点光感。
 *   API < 26 或不支持材质的设备上，材质返回 undefined，自动退回纯色底 + 描边。
 *
 * 【状态约定】
 *   外部只用 `isOn` / `checked` 传当前值，变更经 `onChange` 回传；
 *   组件内保留一份镜像状态，点击当帧即完成滑块位移与材质切换，
 *   外部快照随后到达时再由 `@Watch` 对齐（与原生 Toggle 的即时反馈一致）。
 *
 * @module ImmersiveControls
 */
import { ColorMetrics, curves, LengthMetrics } from '@kit.ArkUI';
import { KeyCode } from '@kit.InputKit';
import { KEY_NATIVE_DARK } from '../system/LocalPrefs';
import { toggleMaterial } from './ImmersiveMaterialKit';

const SWITCH_WIDTH: number = 52;
const SWITCH_HEIGHT: number = 32;
const SWITCH_THUMB: number = 26;
const SWITCH_INSET: number = 3;
const CHECKBOX_SIZE: number = 24;
const CHECKBOX_RADIUS: number = 8;

let cachedSwitchFocusBox: FocusBoxStyle | undefined = undefined;

/** 默认键盘焦点环：2vp 品牌色内缩（桌面调用方可传 desktopFocusBox() 保持与设置页同款）。 */
function defaultSwitchFocusBox(): FocusBoxStyle {
  if (cachedSwitchFocusBox !== undefined) { return cachedSwitchFocusBox; }
  cachedSwitchFocusBox = {
    strokeWidth: LengthMetrics.vp(2),
    strokeColor: ColorMetrics.resourceColor($r('sys.color.brand')),
    margin: LengthMetrics.vp(-2)
  };
  return cachedSwitchFocusBox;
}

/** 沉浸光感开关（双态滑块轨）：开=强调色 THICK 材质，关=中性 THIN 材质。 */
@Component
export struct ImmersiveSwitch {
  @Prop @Watch('onIsOnChanged') isOn: boolean = false;
  @Prop isEnabled: boolean = true;
  @Prop dark: boolean = false;
  /** 可访问名（调用方先解析为当前语言文字）；非空时启用读屏名/开合状态/键盘焦点与 Enter/Space 激活（默认空保持旧呼叫方行为）。 */
  @Prop accessibilityLabel: string = '';
  /** 键盘焦点环样式；省略时用 2vp 品牌色内缩环（桌面端可传 desktopFocusBox()）。 */
  focusBoxStyle: FocusBoxStyle | undefined = undefined;
  onChange: (isOn: boolean) => void = (_isOn: boolean): void => {};
  @State private checked: boolean = false;
  /** 深浅色：调用方显式传入优先；未传时回落到原生壳写入的统一暗色信号。 */
  @StorageProp(KEY_NATIVE_DARK) private storageDark: boolean = false;

  aboutToAppear(): void {
    this.checked = this.isOn;
  }

  private isDark(): boolean {
    return this.dark || this.storageDark;
  }

  private onIsOnChanged(): void {
    this.checked = this.isOn;
  }

  /** 是否启用增强无障碍/焦点分支：调用方已解析的可访问名非空即启用。 */
  private accessibleFocus(): boolean {
    return this.accessibilityLabel.length > 0;
  }

  /** 唯一激活入口：触摸与键盘共用，禁用守卫只在这里，避免双路径重复回调。 */
  private toggle(): void {
    if (!this.isEnabled) { return; }
    this.checked = !this.checked;
    this.onChange(this.checked);
  }

  /** 键盘激活：仅 Down 触发一次，Space/Enter/小键盘 Enter 消费冒泡；Up/重复走不触发。 */
  private handleSwitchKey(event: KeyEvent): boolean {
    if (!this.isEnabled || event.type !== KeyType.Down) { return false; }
    const code = event.keyCode;
    if (code !== KeyCode.KEYCODE_SPACE && code !== KeyCode.KEYCODE_ENTER && code !== KeyCode.KEYCODE_NUMPAD_ENTER) {
      return false;
    }
    event.stopPropagation();
    this.toggle();
    return true;
  }

  private accentSolid(): string {
    return this.isDark() ? '#317AF7' : '#0A59F7';
  }

  private trackFallback(): string {
    if (this.checked) {
      return this.accentSolid();
    }
    return this.isDark() ? '#1E2028' : '#E7EBF2';
  }

  private thumbOffset(): number {
    return this.checked ? SWITCH_WIDTH - SWITCH_INSET - SWITCH_THUMB : SWITCH_INSET;
  }

  @Builder
  Thumb() {
    Circle({ width: SWITCH_THUMB, height: SWITCH_THUMB })
      .fill('#FFFFFF')
      .shadow({
        radius: 5,
        color: this.isDark() ? '#55000000' : '#24000000',
        offsetX: 0,
        offsetY: 2
      })
      .translate({ x: this.thumbOffset() })
      .animation({ duration: 260, curve: curves.springMotion(0.32, 0.86) })
  }

  build() {
    if (this.accessibleFocus()) {
      Stack({ alignContent: Alignment.Start }) {
        this.Thumb()
      }
      .width(SWITCH_WIDTH)
      .height(SWITCH_HEIGHT)
      .borderRadius(SWITCH_HEIGHT / 2)
      .backgroundColor(this.trackFallback())
      .systemMaterial(toggleMaterial(this.checked, this.isDark()))
      .opacity(this.isEnabled ? 1 : 0.45)
      .enabled(this.isEnabled)
      .responseRegion({ x: -2, y: -6, width: SWITCH_WIDTH + 4, height: 44 })
      .animation({ duration: 180, curve: Curve.EaseOut })
      .accessibilityRole(AccessibilityRoleType.SWITCH)
      .accessibilityText(this.accessibilityLabel)
      .accessibilityChecked(this.checked)
      .focusable(this.isEnabled)
      .tabIndex(this.isEnabled ? 0 : -1)
      .focusBox(this.focusBoxStyle !== undefined ? this.focusBoxStyle : defaultSwitchFocusBox())
      .focusOnTouch(false)
      .onKeyEvent((event: KeyEvent): boolean => this.handleSwitchKey(event))
      .onClick((event: ClickEvent): void => {
        if (event.source === SourceType.KEY) { return; }
        this.toggle();
      })
    } else {
      Stack({ alignContent: Alignment.Start }) {
        this.Thumb()
      }
      .width(SWITCH_WIDTH)
      .height(SWITCH_HEIGHT)
      .borderRadius(SWITCH_HEIGHT / 2)
      .backgroundColor(this.trackFallback())
      .systemMaterial(toggleMaterial(this.checked, this.isDark()))
      .opacity(this.isEnabled ? 1 : 0.45)
      .enabled(this.isEnabled)
      .responseRegion({ x: -2, y: -6, width: SWITCH_WIDTH + 4, height: 44 })
      .animation({ duration: 180, curve: Curve.EaseOut })
      .onClick(() => {
        this.toggle();
      })
    }
  }
}

/** 沉浸光感勾选框：选中=强调色 THICK 材质 + 白色对勾，未选=中性 THIN 材质方框。 */
@Component
export struct ImmersiveCheckbox {
  @Prop @Watch('onCheckedPropChanged') checked: boolean = false;
  @Prop isEnabled: boolean = true;
  @Prop dark: boolean = false;
  onChange: (checked: boolean) => void = (_checked: boolean): void => {};
  @State private current: boolean = false;
  /** 深浅色：调用方显式传入优先；未传时回落到原生壳写入的统一暗色信号。 */
  @StorageProp(KEY_NATIVE_DARK) private storageDark: boolean = false;

  aboutToAppear(): void {
    this.current = this.checked;
  }

  private isDark(): boolean {
    return this.dark || this.storageDark;
  }

  private onCheckedPropChanged(): void {
    this.current = this.checked;
  }

  private accentSolid(): string {
    return this.isDark() ? '#317AF7' : '#0A59F7';
  }

  private boxFallback(): string {
    if (this.current) {
      return this.accentSolid();
    }
    return this.isDark() ? '#1E2028' : '#F2F4F8';
  }

  private boxBorder(): string {
    if (this.current) {
      return '#00000000';
    }
    return this.isDark() ? '#3A3E4C' : '#D5DCE8';
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      if (this.current) {
        Polyline()
          .width(13)
          .height(11)
          .points([[1, 5.2], [4.8, 9], [12, 1.6]])
          .fill(Color.Transparent)
          .stroke('#FFFFFF')
          .strokeWidth(2)
          .strokeLineCap(LineCapStyle.Round)
          .strokeLineJoin(LineJoinStyle.Round)
      }
    }
    .width(CHECKBOX_SIZE)
    .height(CHECKBOX_SIZE)
    .borderRadius(CHECKBOX_RADIUS)
    .backgroundColor(this.boxFallback())
    .border({ width: 0.8, color: this.boxBorder() })
    .systemMaterial(toggleMaterial(this.current, this.isDark()))
    .opacity(this.isEnabled ? 1 : 0.45)
    .enabled(this.isEnabled)
    .responseRegion({ x: -10, y: -10, width: 44, height: 44 })
    .animation({ duration: 180, curve: Curve.EaseOut })
    .onClick(() => {
      if (!this.isEnabled) {
        return;
      }
      this.current = !this.current;
      this.onChange(this.current);
    })
  }
}
