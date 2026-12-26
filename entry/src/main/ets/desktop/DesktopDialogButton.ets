import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

/**
 * 无主通用对话框的共享操作按钮。
 * WebUI 真源：`dsh-client-ui-primitives/src/client/Button.module.css`
 * `.button`（14/22、padding 0 14、radius-md 12、disabled opacity 0.4）、`:23-25` `.md`（height 36）、
 * `:36-39` `.primary`（button-primary-fill = brand-primary，label-primary-foreground）、
 * `:56-60` `.outline`（0.5 border-l3 内描边、透明底）、`:46-53` `.ghost`（透明底，hover/active wash）；
 * secondaries 另对齐 `dsh-client-ui-settings-models/ModelsSection.module.css:157-199`
 * `.secondaryButton`（同尺寸 outline + hover-solid）。
 */
export enum DesktopDialogButtonVariant {
  PRIMARY = 'primary',
  OUTLINE = 'outline',
  GHOST = 'ghost',
  SECONDARY = 'secondary'
}

@Component
export struct DesktopDialogButton {
  @Prop label: ResourceStr = '';
  @Prop variant: DesktopDialogButtonVariant = DesktopDialogButtonVariant.OUTLINE;
  @Prop isDisabled: boolean = false;
  /** WebUI `.deleteAction` / `.timeline-delete`：仅可用态文字取 state-error-primary。 */
  @Prop dangerText: boolean = false;
  @Prop buttonKey: string = '';
  @Prop takeDefaultFocus: boolean = false;
  activate: () => void = (): void => {};
  @State private hovered: boolean = false;
  @State private pressed: boolean = false;

  private filled(): boolean {
    return this.variant === DesktopDialogButtonVariant.PRIMARY;
  }

  private bordered(): boolean {
    return this.variant === DesktopDialogButtonVariant.OUTLINE ||
      this.variant === DesktopDialogButtonVariant.SECONDARY;
  }

  private labelColor(): ResourceColor {
    if (this.filled()) { return $r('app.color.desktop_surface_label_primary_foreground'); }
    if (this.dangerText && !this.isDisabled) { return $r('app.color.desktop_state_error_primary'); }
    return $r('app.color.desktop_surface_label_primary');
  }

  private fillColor(): ResourceColor {
    if (this.filled()) {
      return this.hovered && !this.isDisabled
        ? $r('app.color.desktop_approval_primary_hover')
        : $r('app.color.desktop_surface_label_primary');
    }
    if (this.isDisabled) { return Color.Transparent; }
    if (this.variant === DesktopDialogButtonVariant.GHOST && this.pressed) {
      return $r('app.color.desktop_surface_active');
    }
    if (this.hovered) {
      return this.variant === DesktopDialogButtonVariant.SECONDARY
        ? $r('app.color.desktop_surface_hover_solid')
        : $r('app.color.desktop_surface_hover');
    }
    return Color.Transparent;
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
      Text(this.label)
        .fontSize(Fs.SECONDARY)
        .lineHeight(22) // token-exempt: WebUI Button.module.css `.button` line-height: 22px
        .fontWeight(FontWeight.Regular)
        .fontColor(this.labelColor())
    }
    .key(this.buttonKey)
    .height(36)
    // WebUI `.button` padding: 0 14px。
    .padding({ left: 14, right: 14, top: 0, bottom: 0 })
    .borderRadius(Radius.M)
    .backgroundColor(this.fillColor())
    .border({
      width: this.bordered() ? 0.5 : 0,
      radius: Radius.M,
      color: $r('app.color.desktop_hairline_l3')
    })
    .enabled(!this.isDisabled)
    .opacity(this.isDisabled ? 0.4 : 1)
    .defaultFocus(this.takeDefaultFocus)
    // WebUI `focus.css:2-13`：2px state-business-primary 内缩焦点环；焦点环只在键盘导航出现。
    .focusBox(desktopFocusBox())
    .focusOnTouch(false)
    .onHover((isHover: boolean): void => {
      this.hovered = isHover;
      if (!isHover) { this.pressed = false; }
    })
    .onTouch((event: TouchEvent): void => {
      if (event.type === TouchType.Down) { this.pressed = true; }
      else if (event.type === TouchType.Up || event.type === TouchType.Cancel) { this.pressed = false; }
    })
    .onClick((): void => { this.activate(); })
    .hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
  }
}