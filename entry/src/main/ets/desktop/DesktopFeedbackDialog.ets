import { FEEDBACK_CATEGORIES, FeedbackCategory, Fs, Radius } from 'appstate';
import { DESKTOP_ON_ACCENT } from './DesktopSurfaceTokens';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';

@Component
export struct DesktopFeedbackDialog {
  onClose: () => void = (): void => {};
  onSubmit: (category: string, note: string) => Promise<void> =
    (_category: string, _note: string): Promise<void> => Promise.resolve();
  @State private category: string = '';
  @State private note: string = '';
  @State private sending: boolean = false;
  @State private closeHovered: boolean = false;
  private composing: boolean = false;

  // WebUI FeedbackDialog.tsx:87-91 + useModalLayer.ts:73-80：Escape 与关闭钮同义，组合输入时先交给输入法。
  private dialogEscape(event: KeyEvent): boolean {
    if (this.composing) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.onClose(); });
  }

  private async submit(): Promise<void> {
    if (this.sending) { return; }
    this.sending = true;
    try {
      await this.onSubmit(this.category, this.note);
    } finally {
      this.sending = false;
    }
  }

  /** Button takes string or Resource, not the ResourceStr union a ternary produces. */
  private submitLabel(): Resource {
    return this.sending ? $r('app.string.desktop_feedback_submitting') : $r('app.string.desktop_feedback_submit');
  }

  build() {
    Column({ space: 18 }) {
      Row({ space: 10 }) {
        Text($r('app.string.desktop_feedback_title')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
          .layoutWeight(1)
          .fontColor($r('sys.color.font_primary')).key('desktopFeedbackDialogTitle')
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .fillColor(this.closeHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.width(28).height(28).padding(0).borderRadius(Radius.S).key('desktopFeedbackClose')
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .accessibilityText($r('app.string.a11y_close_feedback')).onClick(this.onClose)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
      }.width('100%')
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(FEEDBACK_CATEGORIES, (option: FeedbackCategory) => {
          Button(option.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).height(28)
            .key('desktopFeedbackCategory-' + option.id)
            .padding({ left: 12, right: 12 }).margin({ right: 8, bottom: 8 })
            .border({ width: 0.5, radius: 8, color: this.category === option.id ? $r('sys.color.brand') :
              $r('app.color.workspace_border') })
            .backgroundColor(this.category === option.id ? $r('sys.color.brand') : Color.Transparent)
            .fontColor(this.category === option.id ? DESKTOP_ON_ACCENT : $r('sys.color.font_primary'))
            .fontSize(Fs.COMPACT).enabled(!this.sending)
            .accessibilitySelected(this.category === option.id)
            .onClick((): void => { this.category = this.category === option.id ? '' : option.id; }).hoverEffect(HoverEffect.Auto)
        }, (option: FeedbackCategory): string => option.id)
      }.width('100%').accessibilityGroup(false).accessibilityText($r('app.string.desktop_feedback_category'))
      TextArea({ text: this.note, placeholder: $r('app.string.desktop_feedback_placeholder') })
        .key('desktopFeedbackNote').accessibilityText($r('app.string.desktop_feedback_detail')).width('100%').height(116).fontSize(Fs.SECONDARY).lineHeight(22)
        .padding({ left: 14, right: 14, top: 12, bottom: 12 })
        .border({ width: 0.5, radius: 16, color: $r('app.color.workspace_border') })
        .backgroundColor($r('app.color.workspace_panel')).enabled(!this.sending)
        .onChange((value: string, preview?: PreviewText): void => {
          this.composing = (preview?.value.length ?? 0) > 0;
          this.note = value;
        })
        .onBlur((): void => { this.composing = false; })
        .onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))
      Button(this.submitLabel(), { type: ButtonType.Normal }).width('100%').height(44)
        .fontWeight(FontWeight.Medium).fontSize(Fs.SECONDARY).borderRadius(Radius.L)
        .key('desktopFeedbackSubmit').enabled(!this.sending).onClick((): void => { this.submit(); }).hoverEffect(HoverEffect.Auto)
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r('app.string.desktop_feedback_title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
