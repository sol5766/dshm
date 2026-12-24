import { Radius } from 'appstate';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { desktopFocusBox } from '../desktop/DesktopFocus';

/** WebUI `.keyToggle:focus-visible`（ModelsSection.module.css:1157-1160）：2px focus-ring 内描边。 */
const SECRET_FOCUS_RING_WIDTH: number = 2;

/** A saved credential is only a placeholder. Reveal applies to the current editable draft. */
@Component
export struct DesktopProviderSecret {
  @Prop @Watch('draftChanged') draft: string = '';
  @Prop placeholder: ResourceStr = '';
  @Prop accessibleLabel: Resource = $r('app.string.desktop_model_provider_editor_key');
  @Prop fieldKey: string = '';
  @Prop editable: boolean = true;
  /** WebUI `.input` 固定 32 高（ModelsSection.module.css:1065-1077），壳高不再由调用方覆盖。 */
  @Prop fieldFontSize: number = 14;
  /** WebUI `.input[aria-invalid='true']`（ModelsSection.module.css:1092-1094）。 */
  @Prop invalid: boolean = false;
  /** 与 invalid 关联的错误说明（输入校验失败时由读屏随字段播报）。 */
  @Prop errorText: ResourceStr = '';
  onEdit: (value: string) => void = (_value: string): void => {};
  onKey: (event: KeyEvent) => boolean = (_event: KeyEvent): boolean => false;
  @State private revealed: boolean = false;
  @State private focused: boolean = false;
  @State private toggleFocused: boolean = false;

  private draftChanged(): void { this.revealed = false; }

  private canReveal(): boolean { return this.editable && this.draft.length > 0; }

  private edit(value: string): void {
    if (!this.editable || value === this.draft) { return; }
    this.revealed = false;
    this.onEdit(value);
  }

  private toggleReveal(): void {
    if (this.canReveal()) { this.revealed = !this.revealed; }
  }

  private errorAssociation(): string {
    if (!this.invalid) { return ''; }
    if (typeof this.errorText === 'string') { return this.errorText; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(this.errorText.id) ?? '';
  }

  build() {
    Stack({ alignContent: Alignment.End }) {
      TextInput({ text: this.draft, placeholder: this.placeholder })
        .key(this.fieldKey).width('100%').height(32).fontSize(this.fieldFontSize)
        .type(InputType.Password).showPasswordIcon(false).showPassword(this.canReveal() && this.revealed)
        .enableAutoFill(false).copyOption(this.draft.length > 0 ? CopyOptions.LocalDevice : CopyOptions.None)
        // WebUI `.input`（ModelsSection.module.css:1065-1103）：32 高、0 10 内距（有眼睛钮时右 40）、
        // 0.5 border-l4、radius-md(12)、bg-layer-1、14/22 label-primary、placeholder tertiary；
        // `:focus`（:1086-1089）描边 state-business-primary；`[aria-invalid]`（:1092-1094）描边
        // state-error-primary；`:disabled`（:1100-1103）opacity 0.6。
        .fontColor($r('sys.color.font_primary'))
        .borderRadius(Radius.M).backgroundColor($r('app.color.desktop_surface_layer1'))
        .border({ width: DESKTOP_HAIRLINE_BORDER, color: this.invalid ?
          $r('app.color.desktop_state_error_primary') : this.focused ?
          $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4') })
        .padding({ left: 10, right: this.canReveal() ? 40 : 10 })
        .placeholderColor($r('sys.color.font_tertiary'))
        .opacity(this.editable ? 1 : 0.6)
        .accessibilityText(this.getUIContext().getHostContext()?.resourceManager.getStringSync(this.accessibleLabel.id) ?? '')
        .accessibilityDescription(this.errorAssociation())
        .enabled(this.editable)
        .onFocus((): void => { this.focused = true; })
        .onBlur((): void => { this.focused = false; })
        .onChange((value: string): void => { this.edit(value); })
        .onKeyPreIme((event: KeyEvent): boolean => this.onKey(event))
      if (this.canReveal()) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image(this.revealed ? $r('app.media.dsh_secret_eye_off') : $r('app.media.dsh_secret_eye'))
            .width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')
        }.key(this.fieldKey + 'Reveal').width(32).height(30).padding(0).margin({ right: 1 }).borderRadius(Radius.M)
          // WebUI `.keyToggle`（ModelsSection.module.css:1136-1165）：32 宽、inset 1px、radius-md(12)、
          // 透明底；`:focus-visible`（:1157-1160）2px focus-ring 内描边。
          .border({ width: this.toggleFocused ? SECRET_FOCUS_RING_WIDTH : 0,
            color: $r('app.color.desktop_surface_focus_ring') })
          .backgroundColor(Color.Transparent).hoverEffect(HoverEffect.None)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText(this.revealed ? $r('app.string.desktop_deepseek_setup_key_hide') :
            $r('app.string.desktop_deepseek_setup_key_reveal')).accessibilitySelected(this.revealed)
          .onFocus((): void => { this.toggleFocused = true; })
          .onBlur((): void => { this.toggleFocused = false; })
          .onClick((): void => { this.toggleReveal(); })
      }
    }.width('100%').height(32)
  }
}