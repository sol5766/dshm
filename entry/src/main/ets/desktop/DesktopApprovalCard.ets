import { KeyCode } from '@kit.InputKit';
import { LengthMetrics, curves, window } from '@kit.ArkUI';
import { desktopFocusBox } from './DesktopFocus';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopApprovalKeyFenced, desktopApprovalKeyWindow, fenceDesktopApprovalKey,
  observeDesktopApprovalKeyRelease } from './DesktopApprovalKeyFence';
import type { DesktopApplicationApproval } from './DesktopInteractions';
import { motionDuration } from 'platform';
import { Fs, Radius } from 'appstate';

type DesktopApprovalFocus = 'detail' | 'reject' | 'allow' | 'always';
let nextRiskFocusInstance: number = 1;
/** Tag.module.css:4-14 行高 17px（11/17/500 的警告胶囊）。 */
const APPROVAL_RISK_TAG_LINE: number = 17;

interface ApprovalRiskParagraph {
  text: ResourceStr;
  last: boolean;
}

@Component
export struct DesktopApprovalCard {
  @Prop contentMaxWidth: number = 712;
  @Prop @Watch('cancelApprovalKey') requestId: string = '';
  @Prop tool: string = '';
  @Prop reason: string = '';
  @Prop commandText: string = '';
  @Prop codeFamily: string = 'monospace';
  @Prop application?: DesktopApplicationApproval = undefined;
  @Prop applicationDetail: string = '';
  @Prop applicationAllowLabel: string = '';
  @Prop applicationError: ResourceStr = '';
  @Prop @Watch('cancelApprovalKey') submitting: boolean = false;
  onDecision: (id: string, allow: boolean) => void = (_id: string, _allow: boolean): void => {};
  onAlways: (id: string) => void = (_id: string): void => {};
  @State private riskVisible: boolean = false;
  @State private riskPinned: boolean = false;
  @State private riskHovered: boolean = false;
  @State private riskPressed: boolean = false;
  @State private rejectHovered: boolean = false;
  @State private allowHovered: boolean = false;
  @State private alwaysHovered: boolean = false;
  @State private riskViewportWidth: number = 0;
  @State private riskViewportHeight: number = 420;

  private armedKey: number = -1;
  private armedDevice: number = -1;
  private armedWindow: number = -1;
  private armedRequest: string = '';
  private armedFocus?: DesktopApprovalFocus;
  private riskDismissTimer: number = -1;
  private riskBlurTimer: number = -1;
  private riskRestoreTimer: number = -1;
  private riskFocused: boolean = false;
  private riskNoticeFocused: boolean = false;
  private riskReturningFocus: boolean = false;
  private riskWindow?: window.Window;
  private readonly riskFocusId: string = 'desktopCuaApprovalRisk:' + nextRiskFocusInstance++;
  private readonly riskWindowEvent = (event: window.WindowEventType): void => {
    if (event === window.WindowEventType.WINDOW_INACTIVE || event === window.WindowEventType.WINDOW_HIDDEN ||
      event === window.WindowEventType.WINDOW_DESTROYED) { this.closeRisk(); }
  };
  private readonly riskWindowSizeChanged = (): void => { this.readRiskViewport(); };

  aboutToDisappear(): void {
    this.cancelApprovalKey();
    clearTimeout(this.riskRestoreTimer);
    this.riskReturningFocus = false;
    this.closeRisk();
  }

  private canAnswer(): boolean {
    return this.requestId.length > 0 && !this.submitting;
  }

  /** Button.module.css:18-21 .button:disabled { opacity: 0.4 }。 */
  private answerOpacity(): number {
    return this.canAnswer() ? 1 : 0.4;
  }

  private rejectHoverActive(): boolean {
    return this.rejectHovered && this.canAnswer();
  }

  /** Hover paint changes ease over 100ms so the card does not flash on pointer entry. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, update);
  }

  private allowPrimary(): boolean {
    return !this.application?.always;
  }

  private approveFill(primary: boolean, hovered: boolean): ResourceColor {
    const active = hovered && this.canAnswer();
    if (primary) {
      return active ? $r('app.color.desktop_approval_primary_hover') : $r('app.color.desktop_approval_primary_fill');
    }
    return active ? $r('app.color.desktop_approval_outline_hover') : Color.Transparent;
  }

  private decide(choice: DesktopApprovalFocus): void {
    if (!this.canAnswer()) { return; }
    if (choice === 'always' && this.application?.always) { this.onAlways(this.requestId); }
    else if (choice !== 'always') { this.onDecision(this.requestId, choice !== 'reject'); }
  }

  private handleApprovalClick(event: ClickEvent, choice: DesktopApprovalFocus): void {
    // Native keyboard activation also emits onClick. Key handlers above the button own those decisions.
    if (event.source !== SourceType.KEY) { this.decide(choice); }
  }

  private plainKey(event: KeyEvent): boolean {
    if (event.metaKey !== 0 || event.getModifierKeyState === undefined) { return false; }
    try {
      return !event.getModifierKeyState(['Ctrl']) && !event.getModifierKeyState(['Alt']) &&
        !event.getModifierKeyState(['Shift']);
    } catch (_) {
      return false;
    }
  }

  private resetApprovalKey(): void {
    this.armedKey = -1;
    this.armedDevice = -1;
    this.armedWindow = -1;
    this.armedRequest = '';
    this.armedFocus = undefined;
  }

  private cancelApprovalKey(): void {
    if (this.armedKey >= 0) { fenceDesktopApprovalKey(this.armedWindow, this.armedDevice, this.armedKey); }
    this.resetApprovalKey();
  }

  private handleApprovalKey(event: KeyEvent, focus: DesktopApprovalFocus): boolean {
    const code: number = event.keyCode;
    const escape: boolean = code === KeyCode.KEYCODE_ESCAPE;
    const enter: boolean = code === KeyCode.KEYCODE_ENTER || code === KeyCode.KEYCODE_NUMPAD_ENTER;
    const space: boolean = code === KeyCode.KEYCODE_SPACE;
    if (!escape && !enter && !space) { return false; }
    const context = this.getUIContext();
    const windowId = desktopApprovalKeyWindow(context);
    const sameKey = this.armedKey === code && this.armedDevice === event.deviceId;
    if (desktopApprovalKeyFenced(windowId, event.deviceId, code)) {
      observeDesktopApprovalKeyRelease(context, event);
      if (sameKey && event.type === KeyType.Up) { this.resetApprovalKey(); }
      return true;
    }
    if (event.type === KeyType.CANCEL) {
      if (sameKey) { this.cancelApprovalKey(); }
      return true;
    }
    if (space && focus === 'detail' && !sameKey) { return false; }
    if (escape && this.riskVisible && this.plainKey(event)) {
      this.closeRisk();
      if (sameKey && event.type === KeyType.Up) { this.resetApprovalKey(); }
      if (event.type === KeyType.Down) {
        this.cancelApprovalKey();
        fenceDesktopApprovalKey(windowId, event.deviceId, code);
      }
      return true;
    }

    if (event.type === KeyType.Down) {
      if (this.armedKey === -1) {
        if (this.canAnswer() && this.plainKey(event)) {
          this.armedKey = code;
          this.armedDevice = event.deviceId;
          this.armedWindow = windowId;
          this.armedRequest = this.requestId;
          this.armedFocus = focus;
        } else {
          fenceDesktopApprovalKey(windowId, event.deviceId, code);
        }
      } else if (!sameKey || !this.plainKey(event)) {
        this.cancelApprovalKey();
        fenceDesktopApprovalKey(windowId, event.deviceId, code);
      }
    } else if (event.type === KeyType.Up && sameKey) {
      const accepted: boolean = this.armedWindow === windowId && this.armedFocus === focus &&
        this.armedRequest === this.requestId && this.canAnswer() && this.plainKey(event);
      this.resetApprovalKey();
      if (accepted) { this.decide(escape ? 'reject' : focus); }
    }
    return true;
  }

  private riskHover(hovered: boolean): void {
    clearTimeout(this.riskDismissTimer);
    if (hovered) {
      if (!this.riskVisible) { this.watchRiskWindow(); }
      this.riskVisible = true;
    }
    else {
      this.riskDismissTimer = setTimeout((): void => {
        if (!this.riskFocused && !this.riskNoticeFocused && !this.riskPinned) { this.closeRisk(); }
      }, 180);
    }
  }

  private pinRisk(): void {
    this.riskPinned = true;
    this.riskHover(true);
  }

  private watchRiskWindow(): void {
    try {
      const name = this.getUIContext().getWindowName();
      if (name === undefined) { return; }
      const owner = window.findWindow(name);
      owner.on('windowEvent', this.riskWindowEvent);
      this.riskWindow = owner;
      this.readRiskViewport();
      owner.on('windowSizeChange', this.riskWindowSizeChanged);
    } catch (_) {}
  }

  private readRiskViewport(): void {
    try {
      const rect = this.riskWindow?.getWindowProperties().windowRect;
      if (rect === undefined) { return; }
      const ui = this.getUIContext();
      this.riskViewportWidth = Math.max(1, ui.px2vp(rect.width) - 24);
      this.riskViewportHeight = Math.max(1, ui.px2vp(rect.height) - 24);
    } catch (_) {}
  }

  private riskFocusChanged(notice: boolean, focused: boolean): void {
    if (notice) { this.riskNoticeFocused = focused; }
    else { this.riskFocused = focused; }
    clearTimeout(this.riskBlurTimer);
    if (focused) {
      if (!notice && !this.riskReturningFocus) { this.riskHover(true); }
      else { clearTimeout(this.riskDismissTimer); }
    } else if (this.riskVisible) {
      // Focus notification on the other part of the popup may follow this blur.
      this.riskBlurTimer = setTimeout((): void => {
        if (!this.riskFocused && !this.riskNoticeFocused) { this.closeRisk(); }
      }, 30);
    }
  }

  private closeRisk(restoreFocus: boolean = false): void {
    clearTimeout(this.riskDismissTimer);
    clearTimeout(this.riskBlurTimer);
    const owner = this.riskWindow;
    const shouldRestore = restoreFocus && this.riskVisible;
    try { owner?.off('windowEvent', this.riskWindowEvent); } catch (_) {}
    try { owner?.off('windowSizeChange', this.riskWindowSizeChanged); } catch (_) {}
    this.riskWindow = undefined;
    if (shouldRestore) { this.riskReturningFocus = true; }
    this.riskPinned = false;
    this.riskNoticeFocused = false;
    this.riskPressed = false;
    this.riskVisible = false;
    if (shouldRestore) {
      const id = this.requestId;
      clearTimeout(this.riskRestoreTimer);
      this.riskRestoreTimer = setTimeout((): void => {
        if (id === this.requestId && !this.riskVisible) {
          try {
            if (owner?.isFocused() !== false) { this.getUIContext().getFocusController().requestFocus(this.riskFocusId); }
          } catch (_) {}
        }
        this.riskReturningFocus = false;
      }, 30);
    }
  }

  private riskParagraphs(): ApprovalRiskParagraph[] {
    const resource = $r('app.string.desktop_cua_approval_risk_notice');
    try {
      const manager = this.getUIContext().getHostContext()?.resourceManager;
      const copy = manager?.getStringSync(resource.id);
      if (copy) {
        const paragraphs = copy.split('\n\n');
        return paragraphs.map((text: string, index: number): ApprovalRiskParagraph => ({
          text: text, last: index > 0 && index === paragraphs.length - 1
        }));
      }
    } catch (_) {}
    return [{ text: resource, last: false }];
  }

  private riskKey(event: KeyEvent, notice: boolean = false): boolean {
    const code = event.keyCode;
    if (code !== KeyCode.KEYCODE_ENTER && code !== KeyCode.KEYCODE_NUMPAD_ENTER && code !== KeyCode.KEYCODE_SPACE &&
      code !== KeyCode.KEYCODE_ESCAPE) { return false; }
    const context = this.getUIContext();
    const windowId = desktopApprovalKeyWindow(context);
    if (event.type === KeyType.Up) {
      observeDesktopApprovalKeyRelease(context, event);
    } else if (event.type === KeyType.Down) {
      const alreadyHeld = desktopApprovalKeyFenced(windowId, event.deviceId, code);
      fenceDesktopApprovalKey(windowId, event.deviceId, code);
      if (!alreadyHeld && this.plainKey(event)) {
        if (code === KeyCode.KEYCODE_ESCAPE) { this.closeRisk(notice); }
        else { this.pinRisk(); }
      }
    }
    event.stopPropagation();
    return true;
  }

  @Builder
  private RiskNotice() {
    Column() {
      Scroll() {
        Column({ space: 16 }) {
          Text($r('app.string.desktop_cua_approval_risk_title')).key('desktopCuaApprovalRiskTitle')
            .width('100%').fontSize(Fs.SUBHEAD).lineHeight(24)
            .fontWeight(FontWeight.Medium).fontColor($r('sys.color.font_primary'))
          ForEach(this.riskParagraphs(), (paragraph: ApprovalRiskParagraph, index: number): void => {
            Column({ space: 16 }) {
              if (paragraph.last) {
                Divider().key('desktopCuaApprovalRiskDivider').strokeWidth(0.5)
                  .color($r('app.color.desktop_hairline_l2')).accessibilityLevel('no')
              }
              Text(paragraph.text).key('desktopCuaApprovalRiskParagraph-' + index).width('100%').fontSize(Fs.COMPACT).lineHeight(20)
                .fontWeight(paragraph.last ? FontWeight.Medium : FontWeight.Normal)
                .fontColor(paragraph.last ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
                .copyOption(CopyOptions.InApp)
            }.width('100%').alignItems(HorizontalAlign.Start)
          }, (_paragraph: ApprovalRiskParagraph, index: number): string => String(index))
        }.width('100%').padding(24).alignItems(HorizontalAlign.Start)
      }.key('desktopCuaApprovalRiskScroll').width('100%').constraintSize({ maxHeight: this.riskViewportHeight })
      .fadingEdge(true)
        .scrollBar(BarState.Auto).focusable(false)
    }.key('desktopCuaApprovalRiskNotice')
      .width(Math.max(1, Math.min(420, this.riskViewportWidth || this.contentMaxWidth - 24)))
      .alignItems(HorizontalAlign.Start).focusable(true).onHover((hovered: boolean): void => { this.riskHover(hovered); })
      .onFocus((): void => { this.riskFocusChanged(true, true); })
      .onBlur((): void => { this.riskFocusChanged(true, false); })
      .onKeyEvent((event: KeyEvent): boolean => this.riskKey(event, true)).hoverEffect(HoverEffect.None)
  }

  /** ApprovalPanel.module.css:60-74：警告 Tag 静止 12%、hover 18%、按压 22% 的 warn-primary 底。 */
  private riskTagFill(): ResourceColor {
    if (this.riskPressed) { return $r('app.color.desktop_surface_warn_tint_active'); }
    if (this.riskHovered) { return $r('app.color.desktop_surface_warn_tint_hover'); }
    return $r('app.color.desktop_surface_warn_tint');
  }

  @Builder
  private RiskTrigger() {
    Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
      // Tag.module.css:4-14,49-52（warning tone）：999 胶囊、padding 1/8、11/17/500、warn-primary 字与 12% 底。
      Row({ space: 4 }) {
        Image($r('app.media.dsh_quota_warning_outline')).width(12).height(12).supportSvg2(true)
          .colorFilter($r('app.color.desktop_state_warn_primary')).accessibilityLevel('no')
        Text($r('app.string.desktop_cua_approval_risks')).fontSize(Fs.MICRO).lineHeight(APPROVAL_RISK_TAG_LINE)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.desktop_state_warn_primary'))
      }.padding({ left: 8, right: 8, top: 1, bottom: 1 }).borderRadius(Radius.PILL)
        .backgroundColor(this.riskTagFill()).alignItems(VerticalAlign.Center)
    }.key('desktopCuaApprovalRisk').id(this.riskFocusId).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false).height(28)
      .accessibilityText($r('app.string.desktop_cua_approval_risks'))
      .onHover((hovered: boolean): void => {
        this.riskHovered = hovered;
        if (!hovered) { this.riskPressed = false; }
        this.riskHover(hovered);
      })
      .onTouch((event: TouchEvent): void => {
        this.riskPressed = event.type === TouchType.Down;
      })
      .onFocus((): void => { this.riskFocusChanged(false, true); })
      .onBlur((): void => { this.riskFocusChanged(false, false); })
      .onClick((): void => { this.pinRisk(); })
      .onKeyEvent((event: KeyEvent): boolean => this.riskKey(event))
      .bindPopup(this.riskVisible, {
        builder: this.RiskNotice(), placement: Placement.TopRight, targetSpace: 8, enableArrow: false, mask: false,
        focusable: false, autoCancel: true,
        systemMaterial: desktopMenuOptions(Placement.TopRight).systemMaterial,
        onStateChange: (event): void => {
          if (!event.isVisible) { this.closeRisk(); }
        }
      }).hoverEffect(HoverEffect.None)
  }

  @Builder
  private Status() {
    Row({ space: 8 }) {
      if (this.submitting) {
        LoadingProgress().key('desktopApprovalSending').width(14).height(14)
          .color($r('app.color.desktop_approval_status_activity')).accessibilityLevel('no')
      } else {
        Stack({ alignContent: Alignment.Center }) {
          Circle({ width: 6, height: 6 }).fill($r('app.color.desktop_approval_status_ink')).accessibilityLevel('no')
        }.width(10).height(10).accessibilityLevel('no')
      }
      Text($r('app.string.desktop_approval_pending')).fontSize(Fs.COMPACT).lineHeight(18)
        .fontColor($r('app.color.desktop_approval_status_ink'))
    }.key('desktopApprovalStatus').width('100%').padding({ left: 16, right: 16, top: 10, bottom: 10 })
      .backgroundColor($r('app.color.desktop_approval_status_background'))
      .accessibilityStateDescription(this.submitting ? $r('app.string.desktop_approval_submitting') : undefined)
  }

  @Builder
  private Details() {
    Scroll() {
      Column({ space: 6 }) {
        if (this.application?.subject) {
          Row({ space: 12 }) {
            if (this.application?.icon) {
              Image(this.application?.icon ?? '').key('desktopCuaApprovalIcon').width(40).height(40)
                .objectFit(ImageFit.Contain).draggable(false).accessibilityLevel('no')
            }
            Text(this.application?.subject ?? '').key('desktopCuaApprovalSubject').fontSize(Fs.TITLE_S)
              .fontWeight(FontWeight.Bold).fontColor($r('sys.color.font_primary'))
          }.width('100%')
        }
        // ApprovalPanel.module.css:48-53 .heading：align-items center、flex-wrap wrap、gap 4px 8px，Tag 紧随标题。
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
          space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(4) } }) {
          Text(this.reason || $r('app.string.desktop_approval_tool', this.tool))
            .key('desktopApprovalReason').flexShrink(1).fontSize(Fs.SUBHEAD).lineHeight(24).fontWeight(FontWeight.Medium)
            .fontColor($r('sys.color.font_primary')).copyOption(CopyOptions.InApp)
          if (this.application?.warns) { this.RiskTrigger() }
        }.width('100%')
        if (this.applicationDetail) {
          Text(this.applicationDetail).key('desktopCuaApprovalDetail').width('100%').fontSize(Fs.COMPACT).lineHeight(20)
            .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.InApp)
        }
        if (this.commandText.length > 0) {
          Text(this.commandText).key('desktopApprovalCommand').width('100%').fontSize(Fs.COMPACT).lineHeight(20)
            .fontFamily(this.codeFamily).fontColor($r('sys.color.font_tertiary')).wordBreak(WordBreak.BREAK_ALL)
            .copyOption(CopyOptions.InApp)
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.key('desktopApprovalDetails').width('100%').constraintSize({ maxHeight: 336 })
    .fadingEdge(true)
      .padding({ left: 16, right: 16, top: 12 }).align(Alignment.TopStart)
      .focusable(true).accessibilityDescription($r('app.string.desktop_approval_details'))
      .onBlur((): void => { this.cancelApprovalKey(); })
      .onKeyEvent((event: KeyEvent): boolean => this.handleApprovalKey(event, 'detail'))
  }

  @Builder
  private Actions() {
    Flex({ wrap: this.application?.subject ? FlexWrap.Wrap : FlexWrap.NoWrap,
      justifyContent: FlexAlign.End, space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
      Button($r('app.string.desktop_approval_reject'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
        .key(this.application === undefined ? 'desktopApprovalReject' : 'desktopCuaApprovalReject')
        .height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).borderRadius(Radius.M).constraintSize({ maxWidth: '100%' })
        .fontColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_ink') : $r('sys.color.font_primary'))
        .backgroundColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_background') : Color.Transparent)
        // WebUI 的 Button 统一 --dsw-radius-md = 12（Button.module.css .button），描边分支同圆角。
        .border({ width: 0.5, radius: 12, color: this.rejectHoverActive() ? Color.Transparent : $r('app.color.desktop_hairline_l3') })
        .enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)
        .hoverEffect(HoverEffect.None)
        .opacity(this.answerOpacity())
        .onHover((hovered: boolean): void => {
          this.hoverTransition((): void => { this.rejectHovered = hovered; });
        })
        .onBlur((): void => { this.cancelApprovalKey(); })
        .onKeyEvent((event: KeyEvent): boolean => this.handleApprovalKey(event, 'reject'))
        .onClick((event: ClickEvent): void => { this.handleApprovalClick(event, 'reject'); })
      Button(this.applicationAllowLabel || $r('app.string.desktop_approval_allow'), {
        type: ButtonType.Normal, buttonStyle: this.allowPrimary() ? ButtonStyleMode.EMPHASIZED : ButtonStyleMode.TEXTUAL
      }).key(this.application === undefined ? 'desktopApprovalAllow' : 'desktopCuaApprovalAllow')
        .height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).borderRadius(Radius.M).constraintSize({ maxWidth: '100%' })
        .fontColor(this.allowPrimary() ? $r('app.color.desktop_approval_primary_ink') : $r('app.color.desktop_approval_primary_fill'))
        .backgroundColor(this.approveFill(this.allowPrimary(), this.allowHovered))
        .border({ width: this.allowPrimary() ? 0 : 0.5, radius: 12, color: $r('app.color.desktop_approval_outline_border') })
        .enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)
        .hoverEffect(HoverEffect.None).opacity(this.answerOpacity()).onHover((hovered: boolean): void => {
          this.hoverTransition((): void => { this.allowHovered = hovered; });
        })
        .onBlur((): void => { this.cancelApprovalKey(); })
        .onKeyEvent((event: KeyEvent): boolean => this.handleApprovalKey(event, 'allow'))
        .onClick((event: ClickEvent): void => { this.handleApprovalClick(event, 'allow'); })
      if (this.application?.always) {
        Button($r('app.string.desktop_cua_approval_always'), {
          type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED
        }).key('desktopCuaApprovalAlways').height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).borderRadius(Radius.M)
          .constraintSize({ maxWidth: '100%' })
          .fontColor($r('app.color.desktop_approval_primary_ink')).backgroundColor(this.approveFill(true, this.alwaysHovered))
          .enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)
          .hoverEffect(HoverEffect.None).opacity(this.answerOpacity()).onHover((hovered: boolean): void => {
            this.hoverTransition((): void => { this.alwaysHovered = hovered; });
          })
          .onBlur((): void => { this.cancelApprovalKey(); })
          .onKeyEvent((event: KeyEvent): boolean => this.handleApprovalKey(event, 'always'))
          .onClick((event: ClickEvent): void => { this.handleApprovalClick(event, 'always'); })
      }
    }.key('desktopApprovalActions').width('100%').padding({ left: 16, right: 16, top: 14, bottom: 14 })
  }

  build() {
    Column() {
      this.Status()
      this.Details()
      if (this.application !== undefined && this.applicationError) {
        Text(this.applicationError).key('desktopCuaApprovalError').width('100%')
          .padding({ left: 16, right: 16, top: 8 })
          .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
      }
      this.Actions()
    }.key(this.application === undefined ? 'desktopApprovalCard' : 'desktopCuaApprovalCard')
      .width('100%').constraintSize({ maxWidth: this.contentMaxWidth })
      // ApprovalPanel.module.css:14 卡片底色 specific-input-major（= desktop_surface_layer2，亮 #FFFFFF / 暗 #2C2C2E）。
      .alignItems(HorizontalAlign.Start).backgroundColor($r('app.color.desktop_surface_layer2'))
      .border({ width: 1, radius: 20, color: $r('app.color.desktop_approval_status_border') })
      // ApprovalPanel.module.css:8-18 的 box-shadow: lv2；沿用 TodoDock 的 OUTER_DEFAULT_MD，写在 clip 之前。
      .shadow(ShadowStyle.OUTER_DEFAULT_MD).clip(true)
  }
}
