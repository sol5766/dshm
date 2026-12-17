import { accessibility } from '@kit.AccessibilityKit';
import { CREDENTIALS_SET_ENDPOINT } from 'dshcompat';
import { readDesktopDeepSeekKeyTarget } from './DesktopDeepSeekKeySetup';
import type { DesktopDeepSeekKeyTarget } from './DesktopDeepSeekKeySetup';
import { deepSeekApiKeyProblem } from './DesktopDeepSeekProviderModel';
import type { DesktopHostActions } from './DesktopHostActions';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopDeepSeekKeyDialog {
  host?: DesktopHostActions;
  initialTarget?: DesktopDeepSeekKeyTarget;
  @Prop compact: boolean = false;
  @Prop availableHeight: number = 480;
  onLater: () => void = (): void => {};

  @State private target?: DesktopDeepSeekKeyTarget = undefined;
  @State private draft: string = '';
  @State private revealed: boolean = false;
  @State private busy: boolean = false;
  @State private inputFocused: boolean = false;
  @State private revealHovered: boolean = false;
  @State private helpOpen: boolean = false;
  @State private failure: ResourceStr = '';
  private active: boolean = false;
  private refreshVersion: number = 0;
  private refreshTimer: number = -1;
  private stopProviderWatch?: () => void;
  private announcedFeedback: string = '';

  aboutToAppear(): void {
    this.active = true;
    this.target = this.initialTarget;
    const host = this.host;
    if (host !== undefined) {
      this.stopProviderWatch = host.watchModelProviders((): void => { this.scheduleTargetRefresh(host); });
    }
  }

  aboutToDisappear(): void {
    this.active = false;
    this.refreshVersion++;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = -1;
    this.stopProviderWatch?.();
    this.stopProviderWatch = undefined;
    this.draft = '';
    this.revealed = false;
  }

  private validation(): ResourceStr {
    const issue = deepSeekApiKeyProblem(this.draft);
    if (issue === 'blank') { return $r('app.string.desktop_deepseek_setup_key_required'); }
    return issue === 'format' ? $r('app.string.desktop_deepseek_setup_key_invalid') : '';
  }

  private canSave(): boolean {
    return this.target !== undefined && !this.busy && this.draft.trim().length > 0 && this.validation() === '';
  }

  /** WebUI ModelsSection.tsx:495 错误 `role="alert"`：字段校验/保存失败出现时播报一次，清空时复位。 */
  private feedback(): ResourceStr {
    const validation = this.validation();
    return validation !== '' ? validation : this.failure;
  }

  /** aria-invalid/aria-describedby 等价物：错误/当前失败原因随输入框重读时一并告知。 */
  private feedbackDescription(): string {
    const message = this.feedback();
    if (message === '') { return ''; }
    if (typeof message === 'string') { return message; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(message.id) ?? '';
  }

  private syncFeedbackAnnouncement(): void {
    const message = this.feedback();
    if (message === '') { this.announcedFeedback = ''; return; }
    const key = typeof message === 'string' ? message : 'res:' + message.id;
    if (key === this.announcedFeedback) { return; }
    this.announcedFeedback = key;
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    if (typeof message === 'string') { event.textAnnouncedForAccessibility = message; }
    else { event.textResourceAnnouncedForAccessibility = message; }
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  /** Modal.tsx:32-33,60-68 + useModalLayer.ts:73-80：无修饰 Escape 关闭且不保存；保存中忽略。 */
  private dialogEscape(event: KeyEvent): boolean {
    if (this.busy) { return false; }
    return desktopDialogEscapeClose(event, (): void => { this.helpOpen = false; this.onLater(); });
  }

  private scheduleTargetRefresh(host: DesktopHostActions): void {
    if (!this.active || this.refreshTimer >= 0) { return; }
    this.refreshTimer = setTimeout((): void => {
      this.refreshTimer = -1;
      this.refreshTarget(host);
    }, 80);
  }

  private async refreshTarget(host: DesktopHostActions): Promise<void> {
    const version = ++this.refreshVersion;
    try {
      const target = await readDesktopDeepSeekKeyTarget(host);
      if (!this.active || version !== this.refreshVersion) { return; }
      if (target === undefined) { this.onLater(); }
      else { this.target = target; }
    } catch (_) {}
  }

  private async save(): Promise<void> {
    const host = this.host;
    const target = this.target;
    if (host === undefined || target === undefined || !this.active || !this.canSave()) { return; }
    const value = this.draft.trim();
    this.busy = true;
    this.failure = '';
    this.revealed = false;
    this.helpOpen = false;
    try {
      const reply = await host.call(CREDENTIALS_SET_ENDPOINT, { 'ref': target.reference, 'value': value },
        15000, undefined, true);
      if (!this.active) { return; }
      if (!reply.ok) {
        const message = reply.error?.message ?? '';
        this.failure = message && !message.includes(value) ? message : $r('app.string.desktop_deepseek_save_failed');
        this.syncFeedbackAnnouncement();
        return;
      }
      this.draft = '';
      host.modelCatalogChanged();
    } catch (_) {
      if (this.active) {
        this.failure = $r('app.string.desktop_deepseek_save_failed');
        this.syncFeedbackAnnouncement();
      }
    } finally {
      if (this.active) { this.busy = false; }
    }
  }

  @Builder
  private Help() {
    Text($r('app.string.desktop_deepseek_setup_key_help', this.target?.helpReference ?? ''))
      .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).padding(12).constraintSize({ maxWidth: 310 })
  }

  @Builder
  private FieldLabel() {
    Row({ space: 10 }) {
      Text($r('app.string.desktop_deepseek_key_label')).fontSize(Fs.CAPTION).fontWeight(FontWeight.Medium)
        .fontColor($r('sys.color.font_secondary')).lineHeight(18)
      if (this.target?.helpReference) {
        Button('?', { type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }).key('desktopDeepSeekKeyHelp')
          .width(16).height(16).padding(0).fontSize(Fs.MICRO).fontColor($r('sys.color.font_tertiary'))
          // R15 dark D15-07：圆形帮助钮描边取 border-l2 发丝线（原系统 comp_divider）。
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })
          .accessibilityText($r('app.string.desktop_deepseek_setup_auth_help'))
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.helpOpen = true; })
          .onHover((inside: boolean): void => { this.helpOpen = inside; })
          .onFocus((): void => { this.helpOpen = true; }).onBlur((): void => { this.helpOpen = false; })
          .bindPopup(this.helpOpen, { builder: this.Help(), placement: Placement.Right, enableArrow: false,
            systemMaterial: desktopMenuOptions(Placement.Right).systemMaterial,
            onStateChange: (event): void => { if (!event.isVisible) { this.helpOpen = false; } } }).hoverEffect(HoverEffect.None)
      }
    }.width('100%').height(18)
  }

  @Builder
  private Field() {
    Column({ space: 6 }) {
      this.FieldLabel()
      Stack({ alignContent: Alignment.End }) {
        TextInput({ text: this.draft, placeholder: $r('app.string.desktop_deepseek_setup_key_placeholder') })
          .key('desktopDeepSeekKeyInput').type(this.revealed ? InputType.Normal : InputType.Password)
          .showPasswordIcon(false).enableAutoFill(false).defaultFocus(true).enabled(!this.busy)
          .width('100%').height(32).fontSize(Fs.SECONDARY).backgroundColor($r('app.color.desktop_surface_layer1'))
          .placeholderColor($r('app.color.desktop_surface_label_tertiary'))
          // ModelsSection.module.css:1065-1089 `.input`：0.5px border-l4 / radius-md(12) / bg-layer-1；:focus 换 state-business-primary。
          .border({ width: 0.5, color: this.inputFocused ? $r('app.color.desktop_state_business_primary') :
            $r('app.color.desktop_hairline_l4') })
          .borderRadius(Radius.M).onFocus((): void => { this.inputFocused = true; })
          .onBlur((): void => { this.inputFocused = false; })
          .padding({ left: 10, right: this.draft.length > 0 && !this.busy ? 40 : 10 })
          .accessibilityText($r('app.string.desktop_deepseek_key_label'))
          .accessibilityDescription(this.feedbackDescription())
          .onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))
          .onChange((value: string): void => {
            if (value === this.draft) { return; }
            this.draft = value;
            this.revealed = false;
            this.failure = '';
            this.syncFeedbackAnnouncement();
          })
        if (this.draft.length > 0 && !this.busy) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Image(this.revealed ? $r('app.media.dsh_secret_eye_off') : $r('app.media.dsh_secret_eye'))
              .width(16).height(16).supportSvg2(true).draggable(false).accessibilityLevel('no')
              .colorFilter(this.revealHovered ? $r('app.color.desktop_surface_label_primary') :
                $r('app.color.desktop_surface_label_secondary'))
          }.key('desktopDeepSeekKeyReveal').width(32).height(32).padding(0).borderRadius(Radius.M)
            // ModelsSection.module.css:1136-1155 `.keyToggle`：32 宽 / radius-md(12) / label-secondary，hover 换 label-primary。
            .backgroundColor(this.revealHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
            .accessibilityText(this.revealed ? $r('app.string.desktop_deepseek_setup_key_hide') :
              $r('app.string.desktop_deepseek_setup_key_reveal')).accessibilitySelected(this.revealed)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onHover((hovered: boolean): void => { this.revealHovered = hovered; })
            .onClick((): void => { this.revealed = !this.revealed; }).hoverEffect(HoverEffect.None)
        }
      }.width('100%')
      if (this.validation() !== '' || this.failure !== '') {
        Text(this.validation() !== '' ? this.validation() : this.failure).key('desktopDeepSeekKeyFeedback')
          .width('100%').fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    Scroll() {
      Column() {
        Text($r('app.string.desktop_deepseek_setup_title')).fontSize(Fs.TITLE_L).lineHeight(28).fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary'))
        Text($r('app.string.desktop_deepseek_setup_description')).fontSize(Fs.SECONDARY).lineHeight(24).margin({ top: 8 })
          .fontColor($r('sys.color.font_secondary'))
        Column() { this.Field() }.width('100%').margin({ top: this.compact ? 20 : 24 })
        Row({ space: 8 }) {
          // WebUI EditorFooter.tsx:60-75 + ModelsSection.module.css:157-199：secondaryButton / primaryButton 同 md 尺寸。
          DesktopDialogButton({
            label: $r('app.string.desktop_deepseek_setup_later'), variant: DesktopDialogButtonVariant.SECONDARY,
            isDisabled: this.busy, buttonKey: 'desktopDeepSeekKeyLater',
            activate: (): void => { if (!this.busy) { this.onLater(); } }
          })
          DesktopDialogButton({
            label: this.busy ? $r('app.string.desktop_deepseek_setup_saving') : $r('app.string.desktop_deepseek_setup_save'),
            variant: DesktopDialogButtonVariant.PRIMARY, isDisabled: !this.canSave(),
            buttonKey: 'desktopDeepSeekKeySave', activate: (): void => { this.save(); }
          })
        }.width('100%').justifyContent(FlexAlign.End).margin({ top: 24 })
      }.width('100%').alignItems(HorizontalAlign.Start).padding(this.compact ? 24 : 28)
    }.key('desktopDeepSeekKeyDialog').width('100%').align(Alignment.TopStart)
    .fadingEdge(true)
      .scrollBar(BarState.Auto).constraintSize({ maxHeight: this.availableHeight })
      .accessibilityRole(AccessibilityRoleType.DIALOG)
      .accessibilityText($r('app.string.desktop_deepseek_setup_title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
