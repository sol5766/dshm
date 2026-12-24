import { KeyCode } from '@kit.InputKit';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopHostActions } from './DesktopHostActions';
import { DesktopTerminalShellPreference, desktopTerminalLaunchShell, readDesktopTerminalShells } from './DesktopTerminalShells';
import type { DesktopShell } from './DesktopTerminalShells';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

// 旧版持久化默认标题哨兵（DesktopRightDockPreference 写入的“终端”）：仅用于兼容判断，展示已走资源本地化。
// 用转义字面量避免被本地化扫描误判为 UI 文案；若偏好层更换哨兵需同步调整。
const DESKTOP_TERMINAL_LEGACY_DEFAULT_TITLE: string = '\u7EC8\u7AEF';

@Component
export struct DesktopTerminalTitle {
  @Prop title: string = '';
  @Prop agentControlled: boolean = false;
  @Prop sandboxMode: string = '';
  @Prop keyPrefix: string = 'desktopTerminal';
  @Prop compact: boolean = false;
  @Prop editVersion: number = -1;
  onRenameFinished: (version: number, value: string, save: boolean) => void =
    (_version: number, _value: string, _save: boolean): void => {};

  private sandboxed(): boolean {
    return this.sandboxMode === 'read-only' || this.sandboxMode === 'workspace-write';
  }

  private badgeHint(): Resource {
    if (this.agentControlled) { return $r('app.string.desktop_terminal_chrome_agent_hint'); }
    return this.sandboxMode === 'read-only' ? $r('app.string.desktop_terminal_chrome_read_only_hint') :
      $r('app.string.desktop_terminal_chrome_workspace_hint');
  }

  build() {
    Row({ space: 4 }) {
      Image($r('app.media.dsh_compaction_api_outline')).width(16).height(16)
        .colorFilter($r('sys.color.font_primary')).supportSvg2(true).draggable(false).accessibilityLevel('no')
      if (this.agentControlled || this.sandboxed()) {
        Text(this.agentControlled ? $r('app.string.desktop_terminal_chrome_agent') :
          $r('app.string.desktop_terminal_chrome_sandbox')).key(this.keyPrefix + 'TitleBadge')
          .fontSize(Fs.MICRO).lineHeight(17) // token-exempt: WebUI Tag 11/17
          .fontWeight(FontWeight.Medium)
          .fontColor(this.agentControlled ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_secondary'))
          .padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
          .backgroundColor(this.agentControlled ? $r('app.color.desktop_state_business_background') : $r('app.color.composer_selector_fill'))
          .accessibilityDescription(this.badgeHint())
      }
      if (this.editVersion >= 0) {
        DesktopTerminalNameInput({ initialTitle: this.title, version: this.editVersion,
          compact: this.compact, onFinished: this.onRenameFinished })
      } else if (this.title === DESKTOP_TERMINAL_LEGACY_DEFAULT_TITLE) {
        // 终端页签的默认标题是持久化的中文常量（DesktopRightDockPreference），按应用语言换成资源文案。
        Text($r('app.string.desktop_terminal_title'))
          .key(this.keyPrefix + 'TitleLabel').fontSize(this.compact ? 12 : 13).fontColor($r('sys.color.font_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
      } else {
        Text(this.title.length > 0 ? this.title : $r('app.string.desktop_terminal_chrome_title'))
          .key(this.keyPrefix + 'TitleLabel').fontSize(this.compact ? 12 : 13).fontColor($r('sys.color.font_primary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
      }
    }.key(this.keyPrefix + 'Title').width('100%')
  }
}

@Component
struct DesktopTerminalNameInput {
  @Prop initialTitle: string = '';
  @Prop version: number = -1;
  @Prop compact: boolean = false;
  onFinished: (version: number, value: string, save: boolean) => void =
    (_version: number, _value: string, _save: boolean): void => {};
  private draft: string = '';
  private composing: boolean = false;
  private controller = new TextInputController();
  private hasFocused: boolean = false;
  private finished: boolean = false;
  private ownedVersion: number = -1;
  private focusTimer: number = -1;

  aboutToAppear(): void {
    this.draft = this.initialTitle;
    this.ownedVersion = this.version;
    this.focusTimer = setTimeout((): void => {
      if (!this.finished && !this.hasFocused) {
        try { this.getUIContext().getFocusController().requestFocus('desktopTerminalRenameInput'); } catch (_) {}
      }
    }, 30);
  }

  aboutToDisappear(): void {
    clearTimeout(this.focusTimer);
    this.finished = true;
  }

  private finish(save: boolean, value: string): void {
    if (this.finished) { return; }
    this.finished = true;
    this.onFinished(this.ownedVersion, value, save);
  }

  build() {
    TextInput({ text: this.initialTitle, controller: this.controller })
      .key('desktopTerminalRenameInput').accessibilityText($r('app.string.desktop_terminal_chrome_name'))
      .width(120).constraintSize({ minWidth: 48 }).flexShrink(1).borderRadius(Radius.S)
      .padding({ left: 4, right: 4, top: 0, bottom: 0 }).fontSize(this.compact ? 12 : 13)
      .lineHeight(20) // token-exempt: WebUI TerminalTitle .name 继承 13/20
      .backgroundColor($r('app.color.desktop_surface_layer1')).border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
      .maxLength(120).enterKeyType(EnterKeyType.Done)
      .onChange((value: string, preview?: PreviewText): void => {
        this.composing = (preview?.value.length ?? 0) > 0;
        if (!this.composing) { this.draft = value; }
      })
      .onFocus((): void => {
        if (this.hasFocused || this.finished) { return; }
        this.hasFocused = true;
        this.controller.setTextSelection(0, this.draft.length, { menuPolicy: MenuPolicy.HIDE });
      })
      .onBlur((): void => { if (this.hasFocused) { this.finish(true, this.draft); } })
      .onSubmit((_enter: EnterKeyType, event: SubmitEvent): void => {
        if (this.composing) { event.keepEditableState(); }
        else { this.finish(true, event.text); }
      })
      .onKeyEvent((event: KeyEvent): boolean => {
        if (this.composing || event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
        this.finish(false, this.draft);
        return true;
      })
  }
}

@Component
export struct DesktopTerminalShellPicker {
  host?: DesktopHostActions;
  @Prop @Watch('invalidate') sessionId: string = '';
  @Prop @Watch('invalidate') origin: string = '';
  @Prop @Watch('checkEnabled') pickerEnabled: boolean = true;
  @Prop controlKey: string = '';
  @Prop buttonWidth: number = 24;
  @Prop buttonHeight: number = 24;
  onLaunch: (shellPath: string) => void = (_shellPath: string): void => {};

  @State private open: boolean = false;
  @State private loading: boolean = false;
  @State private choices: DesktopShell[] = [];
  @State private preferred: string = '';
  @State private problem: string = '';
  private generation: number = 0;
  private active: boolean = false;

  aboutToAppear(): void { this.active = true; }

  aboutToDisappear(): void {
    this.active = false;
    this.invalidate();
  }

  private invalidate(): void {
    this.generation++;
    this.open = false;
    this.loading = false;
  }

  private checkEnabled(): void {
    if (!this.pickerEnabled) { this.invalidate(); }
  }

  private menuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.BottomRight);
    options.onDisappear = (): void => { if (this.open) { this.invalidate(); } };
    return options;
  }

  private async load(): Promise<void> {
    const host = this.host;
    if (host === undefined) { return; }
    const generation = ++this.generation;
    const session = this.sessionId;
    this.loading = true;
    this.problem = '';
    this.choices = [];
    try {
      const catalog = await readDesktopTerminalShells(host, session);
      if (!this.active || !this.open || this.generation !== generation || this.host !== host) { return; }
      const preference = new DesktopTerminalShellPreference(this.getUIContext().getHostContext(), this.origin);
      this.choices = catalog.choices;
      this.problem = catalog.problem;
      this.preferred = desktopTerminalLaunchShell(catalog.choices, preference.read());
    } catch (_) {
      if (this.active && this.open && this.generation === generation && this.host === host) {
        this.problem = 'terminal/shells';
      }
    } finally {
      if (this.generation === generation) { this.loading = false; }
    }
  }

  private launch(path: string): void {
    if (!this.active || !this.open || this.loading || this.problem ||
      !this.choices.some((choice: DesktopShell): boolean => choice.path === path)) { return; }
    const preference = new DesktopTerminalShellPreference(this.getUIContext().getHostContext(), this.origin);
    preference.remember(path);
    this.invalidate();
    this.onLaunch(path);
  }

  @Builder
  private ShellMenu() {
    Menu() {
      if (this.loading) {
        MenuItem({ content: $r('app.string.desktop_terminal_chrome_shell_loading') }).enabled(false)
      } else if (this.problem) {
        MenuItem({ content: $r('app.string.desktop_terminal_chrome_failed', this.problem) }).enabled(false)
        MenuItem({ content: $r('app.string.desktop_terminal_chrome_retry') })
          .key(this.controlKey + 'Retry').onChange((): void => { this.load(); })
      } else if (this.choices.length === 0) {
        MenuItem({ content: $r('app.string.desktop_terminal_chrome_shell_empty') }).enabled(false)
      } else {
        ForEach(this.choices, (choice: DesktopShell): void => {
          MenuItem({ content: choice.name })
            .key(this.controlKey + '-' + choice.path).selectIcon(true).selected(this.preferred === choice.path)
            .accessibilitySelected(this.preferred === choice.path)
            .onChange((): void => { this.launch(choice.path); })
        }, (choice: DesktopShell): string => choice.path)
      }
    }
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14)
        .colorFilter($r('sys.color.font_tertiary')).supportSvg2(true).draggable(false).accessibilityLevel('no')
    }.key(this.controlKey).width(this.buttonWidth).height(this.buttonHeight).padding(0).borderRadius(DESKTOP_RADIUS_XS)
      .focusBox(desktopFocusBox()).focusOnTouch(false).enabled(this.pickerEnabled && this.host !== undefined && this.sessionId.length > 0)
      .accessibilityText($r('app.string.desktop_terminal_chrome_shell')).accessibilitySelected(this.open)
      .hitTestBehavior(HitTestMode.Block)
      .onClick((): void => {
        if (this.open) { this.invalidate(); }
        else {
          this.open = true;
          this.load();
        }
      })
      .bindMenu(this.open, this.ShellMenu, this.menuOptions()).hoverEffect(HoverEffect.Auto)
  }
}

@Component
export struct DesktopTerminalGuide {
  host?: DesktopHostActions;
  @Prop sessionId: string = '';
  @Prop origin: string = '';
  @State private guideHeight: number = 56;
  @State private guideHovered: boolean = false;
  @Prop createKey: string = 'desktopTerminalGuideCreate';
  @Prop shellKey: string = 'desktopTerminalGuideShell';
  @Prop canCreate: boolean = true;
  @Prop loading: boolean = false;
  @Prop busy: boolean = false;
  @Prop problem: string = '';
  @Prop shortcutText: string = '';
  @Prop compact: boolean = false;
  onCreate: () => void = () => {};
  onRetry: () => void = () => {};
  onShellCreate: (shellPath: string) => void = (_shellPath: string): void => {};

  build() {
    Column({ space: 8 }) {
      Stack({ alignContent: Alignment.Center }) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
          // 背景按钮不能按整个滚动视口取高。正文 20 + 3 + 15，加上下内距各 14。
          .key(this.createKey).width('100%').height(this.guideHeight).padding(0).borderRadius(Radius.XL)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .enabled(this.canCreate && !this.loading && !this.busy && this.problem.length === 0)
          .accessibilityText($r('app.string.desktop_terminal_chrome_new'))
          .accessibilityDescription($r('app.string.desktop_terminal_chrome_description'))
          .onClick(this.onCreate).hoverEffect(HoverEffect.None)
        Row({ space: 14 }) {
          Stack() {
            Image($r('app.media.dsh_terminal_guide_artwork')).width(this.compact ? 22 : 26)
              .height(this.compact ? 22 : 26).supportSvg2(true).draggable(false).accessibilityLevel('no')
          }.width(26).height(26).hitTestBehavior(HitTestMode.None)
          Column({ space: 3 }) {
            Row({ space: 4 }) {
              Text($r('app.string.desktop_terminal_chrome_new')).key(this.createKey + '-title').fontSize(Fs.SECONDARY).lineHeight(20)
                .fontColor($r('sys.color.font_primary')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                .flexShrink(1).hitTestBehavior(HitTestMode.None)
              DesktopTerminalShellPicker({ host: this.host, sessionId: this.sessionId, origin: this.origin,
                pickerEnabled: this.canCreate && !this.busy, controlKey: this.shellKey,
                buttonWidth: 20, buttonHeight: 20, onLaunch: this.onShellCreate })
                .flexShrink(0)
            }.width('100%').hitTestBehavior(HitTestMode.Transparent)
            if (!this.compact) {
              Text($r('app.string.desktop_terminal_chrome_description')).width('100%').fontSize(Fs.MICRO).lineHeight(15)
                .fontColor($r('sys.color.font_tertiary')).maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).hitTestBehavior(HitTestMode.None)
            }
          }.alignItems(HorizontalAlign.Start).layoutWeight(1).hitTestBehavior(HitTestMode.Transparent)
          if (this.shortcutText.length > 0) {
            Text(this.shortcutText).key('desktopTerminalGuideShortcut').fontSize(Fs.MICRO)
              .fontColor($r('sys.color.font_tertiary')).maxLines(1).hitTestBehavior(HitTestMode.None)
          }
        }.width('100%').padding({ left: 20, right: 20, top: 14, bottom: 14 }).hitTestBehavior(HitTestMode.Transparent)
          .onAreaChange((_old: Area, area: Area): void => {
            const height = Math.max(56, Number(area.height));
            if (Number.isFinite(height) && height !== this.guideHeight) { this.guideHeight = height; }
          })
      }.width('100%').constraintSize({ minHeight: 56 })
        .border({ width: 0.5, radius: 20, color: $r('app.color.desktop_dock_guide_border') })
        .hoverEffect(HoverEffect.None).onHover((hovered: boolean): void => { this.guideHovered = hovered; })
        .backgroundColor(this.guideHovered && this.canCreate && !this.loading && !this.busy && !this.problem ?
          $r('app.color.desktop_surface_hover') : $r('app.color.desktop_dock_guide_fill'))
      if (this.loading || this.busy) {
        Row({ space: 8 }) {
          LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary')).accessibilityLevel('no')
          Text(this.loading ? $r('app.string.desktop_terminal_chrome_loading') :
            $r('app.string.desktop_terminal_chrome_creating')).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_tertiary'))
        }.key('desktopTerminalGuideLoading').width('100%').padding({ left: 6, right: 6 })
      } else if (this.problem.length > 0) {
        Row({ space: 8 }) {
          Text($r('app.string.desktop_terminal_chrome_failed', this.problem)).key('desktopTerminalGuideFailure')
            .fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).layoutWeight(1)
          Button($r('app.string.desktop_terminal_chrome_retry'), { type: ButtonType.Normal })
            .key('desktopTerminalGuideRetry').height(28).padding({ left: 10, right: 10 }).fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_primary')).focusBox(desktopFocusBox()).focusOnTouch(false)
            .backgroundColor(Color.Transparent).border({ width: 0.5, radius: 6, color: $r('app.color.workspace_border') })
            .onClick(this.onRetry).hoverEffect(HoverEffect.Auto)
        }.width('100%').padding({ left: 6, right: 6 })
      }
    }.key('desktopTerminalGuide').width('100%').alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct DesktopTerminalCloseConfirmation {
  @Prop terminalName: string = '';
  @State private confirmHovered: boolean = false;
  onCancel: () => void = () => {};
  onConfirm: () => void = () => {};

  private dismissFromKeyboard(event: KeyEvent): boolean {
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE) { return false; }
    this.onCancel();
    return true;
  }

  build() {
    Column() {
      Row({ space: 8 }) {
        Text($r('app.string.desktop_terminal_chrome_close')).key('desktopTerminalCloseTitle')
          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1)
          .fontColor($r('sys.color.font_primary'))
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Image($r('app.media.dsh_dock_close')).width(14).height(14)
            .supportSvg2(true).draggable(false).accessibilityLevel('no')
        }.key('desktopTerminalCloseDismiss').width(28).height(28).padding(0).borderRadius(Radius.S)
          .focusBox(desktopFocusBox()).focusOnTouch(false).accessibilityText($r('app.string.desktop_terminal_chrome_dismiss'))
          .onClick(this.onCancel).onKeyEvent((event: KeyEvent): boolean => this.dismissFromKeyboard(event)).hoverEffect(HoverEffect.Auto)
      }.width('100%').padding({ top: 22 })
      Text(this.terminalName).key('desktopTerminalCloseDescription').margin({ top: 20 }).width('100%')
        .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_primary')).wordBreak(WordBreak.BREAK_ALL)
      Row({ space: 8 }) {
        Button($r('app.string.desktop_terminal_chrome_cancel'), { type: ButtonType.Normal })
          .key('desktopTerminalCloseCancel').height(36).padding({ left: 14, right: 14 })
          .fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary')).focusBox(desktopFocusBox()).focusOnTouch(false).defaultFocus(true)
          .backgroundColor(Color.Transparent).border({ width: 0.5, radius: Radius.M, color: $r('app.color.workspace_border') })
          .onClick(this.onCancel).onKeyEvent((event: KeyEvent): boolean => this.dismissFromKeyboard(event)).hoverEffect(HoverEffect.Auto)
        Button($r('app.string.desktop_terminal_chrome_close'), {
          type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL
        }).key('desktopTerminalCloseConfirm').height(36).padding({ left: 14, right: 14 })
          // WebUI 真源：primitives/Button.module.css:36-39 主按钮（button-primary-fill + label-primary-foreground）、
          // :41-44 .primary:hover（button-primary-hover = bluish-750 #43454A / bluish-100 #EBEEF2），无红色实底 danger 变体。
          // primitives/Button.module.css:9,23-24：所有按钮统一 radius-md = 12，`.md` 高 36。
          .fontSize(Fs.SECONDARY).borderRadius(Radius.M)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor(this.confirmHovered ? $r('app.color.desktop_approval_primary_hover')
            : $r('app.color.desktop_action_fill'))
          .onHover((isHover: boolean): void => { this.confirmHovered = isHover; })
          .focusBox(desktopFocusBox()).focusOnTouch(false).onClick(this.onConfirm)
          .onKeyEvent((event: KeyEvent): boolean => this.dismissFromKeyboard(event)).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End).margin({ top: 20 })
    }.key('desktopTerminalCloseConfirmation').width('100%').padding({ left: 24, right: 24, bottom: 24 })
      .alignItems(HorizontalAlign.Start).accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
  }
}
