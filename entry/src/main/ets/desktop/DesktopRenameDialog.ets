import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { desktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import type { DesktopWorkspaceDialogLabels } from './DesktopWorkspaceDialogLabels';
import { desktopWorkspaceActionName, desktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import type { DesktopWorkspaceMenuLabels } from './DesktopWorkspaceMenuLabels';
import { DesktopDialogButton, DesktopDialogButtonVariant } from './DesktopDialogButton';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopRenameDialog {
  @Prop workspace: boolean = false;
  @Prop locale: string = 'en';
  titleKey: string = '';
  initialTitle: string = '';
  storedTitle?: string;
  @Prop @Watch('syncAnnouncement') takenTitles: string[] = [];
  @Prop pending: boolean = false;
  @Prop @Watch('syncAnnouncement') problem: ResourceStr = '';
  onCancel: () => void = (): void => {};
  onChangeTitle: () => void = (): void => {};
  onConfirm: (title: string) => void = (_title: string): void => {};
  @State @Watch('syncAnnouncement') private draft: string = '';
  @State private composing: boolean = false;
  @State private closeHovered: boolean = false;
  private controller: TextInputController = new TextInputController();
  private compositionEnter: number = 0;
  /** 最近一次已播报的冲突 / 失败文案，避免同一文案重复播报。 */
  private announcedConflict: string = '';
  private announcedProblem: string = '';

  aboutToAppear(): void {
    this.draft = this.initialTitle;
  }

  private conflictText(): string {
    if (!this.duplicate()) { return ''; }
    return desktopWorkspaceActionName(this.labels().duplicate, this.draft.trim());
  }

  private problemText(): string {
    const problem = this.problem;
    if (problem === '') { return ''; }
    if (typeof problem === 'string') { return problem; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(problem.id) ?? '';
  }

  /** WorkspaceDialogs.tsx:110-112 / RenameSession.tsx:92 `role="alert"`：冲突与失败出现时立即播报一次。 */
  private syncAnnouncement(): void {
    const conflict = this.conflictText();
    if (conflict !== this.announcedConflict) {
      this.announcedConflict = conflict;
      if (conflict !== '') { this.announce(conflict); }
    }
    const problem = this.problemText();
    if (problem !== this.announcedProblem) {
      this.announcedProblem = problem;
      if (problem !== '') { this.announce(problem); }
    }
  }

  private announce(message: string): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibility',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = message;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  /** 输入框关联的当前错误（aria-describedby）：冲突优先，其次保存失败；无错误返回空串。 */
  private inputDescription(): string {
    const conflict = this.conflictText();
    return conflict !== '' ? conflict : this.problemText();
  }

  private labels(): DesktopWorkspaceDialogLabels {
    return desktopWorkspaceDialogLabels(this.locale);
  }

  private menuLabels(): DesktopWorkspaceMenuLabels {
    return desktopWorkspaceMenuLabels(this.locale);
  }

  private dialogTitle(): string {
    const labels = this.labels();
    return this.workspace ? labels.renameWorkspaceTitle : labels.renameSessionTitle;
  }

  private nameField(): string {
    const labels = this.labels();
    return this.workspace ? labels.workspaceName : labels.sessionName;
  }

  private duplicate(): boolean {
    const title = this.draft.trim();
    return !!title && this.takenTitles.includes(title);
  }

  private ready(): boolean {
    const title = this.draft.trim();
    return !this.pending && !this.composing && !!title && title !== this.storedTitle && !this.duplicate();
  }

  private submit(): void {
    if (this.ready()) { this.onConfirm(this.draft.trim()); }
  }

  /** WebUI `.renameInput`：静止 label-primary（亮 #0F1115 / 暗 #F9FAFB），禁用 label-dimmed（亮 #E1E5EE / 暗 #43454A）。 */
  private inputTextColor(): ResourceColor {
    if (!this.pending) { return $r('app.color.desktop_surface_label_primary'); }
    return $r('app.color.desktop_rename_input_dimmed');
  }

  // 输入框聚焦时 Escape 可能被输入法吞掉，因此 onKeyPreIme 与根节点共用同一关闭入口。
  private dialogEscape(event: KeyEvent): boolean {
    if (this.composing) { return false; }
    return desktopDialogEscapeClose(event, (): void => {
      if (!this.pending) { this.onCancel(); }
    });
  }

  private beforeInputMethod(event: KeyEvent): boolean {
    if (this.dialogEscape(event)) { return true; }
    const key = event.keyCode;
    if (key !== KeyCode.KEYCODE_ENTER && key !== KeyCode.KEYCODE_NUMPAD_ENTER) { return false; }
    if (event.type === KeyType.Up && key === this.compositionEnter) { this.compositionEnter = 0; }
    if (event.type !== KeyType.Down) { return false; }
    if (this.composing) { this.compositionEnter = key; }
    if (this.compositionEnter !== 0 || !this.ready()) { return false; }
    this.submit();
    return true;
  }

  build() {
    Column({ space: 20 }) {
      Row({ space: 8 }) {
        Text(this.dialogTitle()).key(this.titleKey)
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14).supportSvg2(true).accessibilityLevel('no')
            .colorFilter($r('app.color.desktop_surface_label_secondary'))
        }.width(28).height(28).padding(0).borderRadius(Radius.S).enabled(!this.pending)
          .backgroundColor(this.closeHovered && !this.pending ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText(this.labels().close).onClick(this.onCancel)
          .onHover((hovered: boolean): void => { this.closeHovered = hovered; }).hoverEffect(HoverEffect.None)
      }.width('100%')
      // WebUI WorkspaceBrowser.module.css `.renameInput`：高 44、padding 7px 14px、
      // 0.5 描边（border-l4）、radius 16、14/22、透明底；`.renameError` 距输入 8。
      Column({ space: 8 }) {
        TextInput({ text: this.draft, controller: this.controller })
          .key('desktopWorkspaceRenameInput').defaultFocus(true).enabled(!this.pending)
          .height(44).fontSize(Fs.SECONDARY)
          .lineHeight(22) // token-exempt: WebUI WorkspaceBrowser.module.css `.renameInput` line-height: 22px
          .fontWeight(FontWeight.Regular).fontColor(this.inputTextColor())
          .padding({ left: 14, right: 14, top: 7, bottom: 7 })
          .backgroundColor(Color.Transparent).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4'), radius: 16 })
          .accessibilityText(this.nameField()).accessibilityDescription(this.inputDescription()).enterKeyType(EnterKeyType.Done)
          .onFocus((): void => {
            this.controller.setTextSelection(0, this.draft.length, { menuPolicy: MenuPolicy.HIDE });
          })
          .onChange((value: string, preview?: PreviewText): void => {
            this.composing = (preview?.value.length ?? 0) > 0;
            if (!this.composing && this.draft !== value) {
              this.draft = value;
              this.onChangeTitle();
            }
          })
          .onKeyPreIme((event: KeyEvent): boolean => this.beforeInputMethod(event))
          .onSubmit((_enter: EnterKeyType, event: SubmitEvent): void => {
            if (this.compositionEnter === 0 && this.ready()) { this.submit(); }
            else { event.keepEditableState(); }
          })
        if (this.duplicate()) {
          Text(desktopWorkspaceActionName(this.labels().duplicate, this.draft.trim()))
            .key('desktopWorkspaceRenameDuplicate').fontSize(Fs.CAPTION).lineHeight(18).width('100%')
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
        if (this.problem) {
          Text(this.problem).key('desktopWorkspaceRenameProblem').fontSize(Fs.CAPTION).lineHeight(18).width('100%')
            .fontColor($r('app.color.desktop_state_error_primary'))
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
      Row({ space: 8 }) {
        DesktopDialogButton({
          label: this.labels().cancel, variant: DesktopDialogButtonVariant.OUTLINE,
          isDisabled: this.pending, buttonKey: 'desktopWorkspaceRenameCancel', activate: this.onCancel
        })
        DesktopDialogButton({
          label: this.menuLabels().rename, variant: DesktopDialogButtonVariant.PRIMARY,
          isDisabled: !this.ready(), buttonKey: 'desktopWorkspaceRenameConfirm',
          activate: (): void => { this.submit(); }
        })
      }.width('100%').justifyContent(FlexAlign.End)
    }.padding({ left: 24, right: 24, top: 22, bottom: 24 }).width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.dialogTitle())
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))
  }
}
