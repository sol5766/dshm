import { curves } from '@kit.ArkUI';
import { copyText, motionDuration } from 'platform';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopUserMessageClipboardText } from './DesktopUserMessageActionsModel';
import { Fs, Radius } from 'appstate';
import { desktopMessageChromeCopy, desktopMessageClockText, observeDesktopMessageClock,
  releaseDesktopMessageClock } from './DesktopMessageChrome';

const COPY_FEEDBACK_MS: number = 1600;
const TOOLTIP_DELAY_MS: number = 350;

@Component
export struct DesktopUserMessageActions {
  @Prop messageId: string = '';
  @Prop timestamp: number = 0;
  @Prop @Watch('resetCopyState') text: string = '';
  @Prop revealOnHover: boolean = false;
  @Prop messageHovered: boolean = false;
  @Prop bodySize: number = 14;
  @Prop clockOnly: boolean = false;
  @Prop locale: string = 'en';
  /** 原版「用户消息前」插件扩展入口：布尔值由面板按权威 user 消息 id 判定后传入。 */
  @Prop showOriginalUserBefore: boolean = false;
  onOriginalUserBefore: () => void = (): void => {};

  @State private copied: boolean = false;
  @State private actionHovered: boolean = false;
  @State private actionFocused: boolean = false;
  @State private barHovered: boolean = false;
  @State private pressing: boolean = false;
  @State private tooltipVisible: boolean = false;
  @State private now: number = Date.now();
  @State private extensionHovered: boolean = false;
  @State private extensionFocused: boolean = false;

  private copyTimer: number = -1;
  private tooltipTimer: number = -1;
  private copyGeneration: number = 0;
  private readonly refreshClock: (now: number) => void = (now: number): void => { this.now = now; };

  aboutToAppear(): void {
    this.now = Date.now();
    observeDesktopMessageClock(this.refreshClock);
  }

  aboutToDisappear(): void {
    this.resetCopyState();
    this.dismissTooltip();
    releaseDesktopMessageClock(this.refreshClock);
  }

  private clock(): string {
    return desktopMessageClockText(this.timestamp, this.now, this.locale, this.clockOnly);
  }

  private actionLabel(): string {
    const copy = desktopMessageChromeCopy(this.locale);
    return this.copied ? copy.copied : copy.copy;
  }

  private revealed(): boolean {
    return !this.revealOnHover || this.messageHovered || this.barHovered || this.actionHovered ||
      this.actionFocused || this.extensionHovered || this.extensionFocused || this.pressing || this.copied;
  }

  /** Hover paint eases over 100ms so the action bar does not jump on pointer entry. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, update);
  }

  private dismissTooltip(): void {
    if (this.tooltipTimer !== -1) {
      clearTimeout(this.tooltipTimer);
      this.tooltipTimer = -1;
    }
    this.tooltipVisible = false;
  }

  private syncTooltip(): void {
    if (!this.actionHovered && !this.actionFocused) {
      this.dismissTooltip();
    } else if (!this.tooltipVisible && this.tooltipTimer === -1) {
      this.tooltipTimer = setTimeout((): void => {
        this.tooltipTimer = -1;
        this.tooltipVisible = true;
      }, TOOLTIP_DELAY_MS);
    }
  }

  private resetCopyState(): void {
    this.copyGeneration++;
    if (this.copyTimer !== -1) {
      clearTimeout(this.copyTimer);
      this.copyTimer = -1;
    }
    this.copied = false;
  }

  private async copyMessage(): Promise<void> {
    if (this.text.length === 0) { return; }
    const generation: number = ++this.copyGeneration;
    const text: string = desktopUserMessageClipboardText(this.text);
    if (!(await copyText(text)) || generation !== this.copyGeneration) { return; }
    if (this.copyTimer !== -1) { clearTimeout(this.copyTimer); }
    this.copied = true;
    this.copyTimer = setTimeout((): void => {
      this.copied = false;
      this.copyTimer = -1;
    }, COPY_FEEDBACK_MS);
  }

  @Builder
  private CopyTooltip() {
    Text(this.actionLabel()).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_primary')).padding({ left: 8, right: 8, top: 5, bottom: 5 })
      .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }

  build() {
    Row({ space: 8 }) {
      if (this.clock() !== '') {
        Text(this.clock()).key('desktopUserMessageTime-' + this.messageId)
          // WebUI 的时钟是 13/24、右内距 12（MessageIconActions.module.css:13-18）。
          .fontSize(this.bodySize - 1).lineHeight(24).fontColor($r('sys.color.font_tertiary'))
          .margin({ right: 12 }).maxLines(1)
      }
      if (this.showOriginalUserBefore) {
        Button($r('app.string.desktop_native_plugin_user_before_title'))
          .key('desktopUserPluginExtension-' + this.messageId)
          .type(ButtonType.Normal)
          .fontSize(Fs.CAPTION).height(24).padding({ left: 8, right: 8 })
          .fontColor($r('sys.color.font_tertiary'))
          .backgroundColor(this.extensionHovered ? $r('app.color.workspace_selection') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.workspace_border') })
          .borderRadius(Radius.XS)
          .focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_native_plugin_user_before_title'))
          .onHover((hovered: boolean): void => { this.extensionHovered = hovered; })
          .onFocus((): void => { this.extensionFocused = true; })
          .onBlur((): void => { this.extensionFocused = false; })
          .onClick((): void => { this.onOriginalUserBefore(); }).hoverEffect(HoverEffect.Auto)
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image(this.copied ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'))
          .key((this.copied ? 'desktopUserCopied-' : 'desktopUserCopyGlyph-') + this.messageId)
          .width(this.bodySize + 1).height(this.bodySize + 1).supportSvg2(true)
          // 图标资源已烘焙 label-tertiary；SVG 是描边型，调用点不能再 fillColor，否则会实心。
          .draggable(false).accessibilityLevel('no')
      }.key('desktopUserCopy-' + this.messageId)
        .width(this.bodySize + 14).height(this.bodySize + 14).padding(0).borderRadius(Radius.S)
        // WebUI 的 .action:hover 底色是 --dsw-alias-interactive-bg-hover（MessageIconActions.module.css:90-93）；
        // 原生没有该 token，按审计 H-2 复用同族最接近的 workspace_selection。
        .backgroundColor(this.actionHovered ? $r('app.color.workspace_selection') : Color.Transparent)
        .enabled(this.text.length > 0).focusOnTouch(false).accessibilityText(this.actionLabel())
        .onHover((hovered: boolean): void => {
          this.actionHovered = hovered;
          this.syncTooltip();
        })
        .onFocus((): void => {
          this.actionFocused = true;
          this.syncTooltip();
        })
        .onBlur((): void => {
          this.actionFocused = false;
          this.syncTooltip();
        })
        .onTouch((event: TouchEvent): void => {
          this.pressing = event.type === TouchType.Down || event.type === TouchType.Move;
        })
        .onClick((): void => { this.copyMessage(); })
        .bindPopup(this.tooltipVisible, { builder: this.CopyTooltip(), placement: Placement.Bottom,
          targetSpace: 6, enableArrow: false, focusable: false, mask: false, autoCancel: false,
          systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
          onStateChange: (event): void => { if (!event.isVisible) { this.dismissTooltip(); } } }).hoverEffect(HoverEffect.Auto)
    }.key('desktopUserMessageActions-' + this.messageId)
      .height(this.bodySize + 14).opacity(this.revealed() ? 1 : 0)
      .onHover((hovered: boolean): void => {
        this.hoverTransition((): void => { this.barHovered = hovered; });
      }).hoverEffect(HoverEffect.None)
  }
}
