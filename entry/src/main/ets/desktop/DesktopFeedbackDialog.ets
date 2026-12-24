import { FEEDBACK_CATEGORIES, FeedbackCategory, Fs, Radius } from 'appstate';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopFeedbackDialog {
  onClose: () => void = (): void => {};
  onSubmit: (category: string, note: string) => Promise<void> =
    (_category: string, _note: string): Promise<void> => Promise.resolve();
  @State private category: string = '';
  @State private note: string = '';
  @State private sending: boolean = false;
  @State private closeHovered: boolean = false;
  @State private chipHovered: string = '';
  @State private noteFocused: boolean = false;
  @State private submitHovered: boolean = false;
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
    // FeedbackDialog.module.css:3-7 `.dialog.dialog { gap: 24px; width: min(488px, 100%); border-radius: panel }`
    // + Modal.module.css:33-43,70-76,133-151：header 22/24/12，categories 上 8，detail 上 18，提交距 detail 24，底 24。
    Column() {
      Row({ space: 10 }) {
        Text($r('app.string.desktop_feedback_title')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
          .layoutWeight(1)
          .fontColor($r('sys.color.font_primary')).key('desktopFeedbackDialogTitle')
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .colorFilter(this.closeHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
        }.width(28).height(28).padding(0).borderRadius(Radius.S).key('desktopFeedbackClose')
          .backgroundColor(this.closeHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.a11y_close_feedback')).onClick(this.onClose)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
      }.width('100%').padding({ left: 24, right: 24, top: 22, bottom: 12 })
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(FEEDBACK_CATEGORIES, (option: FeedbackCategory) => {
          Button(option.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }).height(28)
            .key('desktopFeedbackCategory-' + option.id)
            .padding({ left: 12, right: 12 }).margin({ right: 8, bottom: 8 })
            .border({ width: 0.5, radius: Radius.S, color: this.category === option.id ? $r('app.color.desktop_action_fill') :
              $r('app.color.desktop_hairline_l4') })
            .backgroundColor(this.category === option.id ? $r('app.color.desktop_action_fill') :
              (this.chipHovered === option.id && !this.sending ? $r('app.color.desktop_surface_hover') : Color.Transparent))
            .fontColor(this.category === option.id ? $r('app.color.desktop_surface_label_primary_foreground') : $r('sys.color.font_primary'))
            .fontSize(Fs.COMPACT).enabled(!this.sending).opacity(this.sending ? 0.4 : 1)
            .accessibilitySelected(this.category === option.id)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onHover((hovered: boolean): void => {
              if (hovered) { this.chipHovered = option.id; }
              else if (this.chipHovered === option.id) { this.chipHovered = ''; }
            })
            .onClick((): void => { this.category = this.category === option.id ? '' : option.id; }).hoverEffect(HoverEffect.None)
        }, (option: FeedbackCategory): string => option.id)
      }.width('100%').padding({ left: 24, right: 24, top: 8 })
      // WebUI FeedbackDialog.tsx:104：`role="group" aria-label=分类`；不合并子芯片，容器自身作为带名节点播报。
      .accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_feedback_category'))
      Column() {
        TextArea({ text: this.note, placeholder: $r('app.string.desktop_feedback_placeholder') })
          .key('desktopFeedbackNote').accessibilityText($r('app.string.desktop_feedback_detail')).width('100%').height(116).fontSize(Fs.SECONDARY).lineHeight(22)
          .padding({ left: 14, right: 14, top: 12, bottom: 12 })
          .placeholderColor($r('app.color.desktop_surface_label_caption'))
          .border({ width: 0.5, radius: Radius.L, color: this.noteFocused ? $r('app.color.desktop_hairline_l3') :
            $r('app.color.desktop_hairline_l4') })
          .outline(this.noteFocused ? { width: 1, color: $r('app.color.desktop_state_business_primary'),
            radius: Radius.L, style: OutlineStyle.SOLID } : { width: 0 })
          .backgroundColor($r('app.color.desktop_surface_layer1')).enabled(!this.sending)
          .onChange((value: string, preview?: PreviewText): void => {
            this.composing = (preview?.value.length ?? 0) > 0;
            this.note = value;
          })
          .onFocus((): void => { this.noteFocused = true; })
          .onBlur((): void => { this.composing = false; this.noteFocused = false; })
          .onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))
      }.width('100%').padding({ left: 24, right: 24, top: 18 })
      Column() {
        // FeedbackDialog.tsx:94-100 `variant="primary"`：Button.module.css `.primary` label-primary 底 + foreground 字 +
        // hover button-primary-hover + disabled .4；尺寸 44/r16 由 FeedbackDialog.module.css:92-98 决定（DialogButton 规格）。
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Text(this.submitLabel()).fontWeight(FontWeight.Medium).fontSize(Fs.SECONDARY)
            .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
        }.width('100%').height(44).borderRadius(Radius.L)
          .backgroundColor(this.submitHovered && !this.sending ? $r('app.color.desktop_approval_primary_hover') :
            $r('app.color.desktop_action_fill'))
          .opacity(this.sending ? 0.4 : 1)
          .key('desktopFeedbackSubmit').focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(!this.sending).onClick((): void => { this.submit(); })
          .onHover((hovered: boolean): void => { this.submitHovered = hovered; }).hoverEffect(HoverEffect.None).fontSize(Fs.SECONDARY)
      }.width('100%').padding({ left: 24, right: 24, top: 24, bottom: 24 })
    }.width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r('app.string.desktop_feedback_title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
