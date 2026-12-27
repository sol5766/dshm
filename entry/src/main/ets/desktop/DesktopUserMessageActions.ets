import { curves } from '@kit.ArkUI';
import { copyText, motionDuration } from 'platform';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopUserMessageClipboardText } from './DesktopUserMessageActionsModel';
import { desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import { DESKTOP_TYPE_BODY_LINE } from './DesktopSurfaceTokens';
import { Fs, Radius, Sp } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { desktopMessageChromeCopy, desktopMessageClockText, observeDesktopMessageClock,
  releaseDesktopMessageClock } from './DesktopMessageChrome';
import { DesktopNativePluginSurface, DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS, DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT, DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE } from './DesktopNativePluginSurface';

const COPY_FEEDBACK_MS: number = 1600;
const TOOLTIP_DELAY_MS: number = 350;
const ACTION_BAR_GAP: number = 8;
const ACTION_PROBE_SIDE: number = 1;
const ACTION_MAX_HEIGHT: number = 120;
/** QuestionReplyView.module.css：actions 高 28、复制钮 28×28、图标 15。 */
const QUESTION_REPLY_ACTION_SIDE: number = 28;
const QUESTION_REPLY_GLYPH_SIDE: number = 15;

/**
 * 四个用户子槽动作的**唯一来源**：顺序、模式与标题都只在这里定义一次。
 * 每一行是否出现只由该模式自己的注册读数决定（面板逐槽精确门禁），
 * 表里没有的模式永远不会长出一行——空态不增加入口。
 */
const DESKTOP_USER_SLOT_MODES: string[] = [
  DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES, DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT,
  DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT, DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE
];

/** 模式 → 该行标题资源；未列出的模式返回 undefined，调用点据此直接跳过（fail closed）。 */
function desktopUserSlotMenuTitle(mode: string): Resource | undefined {
  if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) {
    return $r('app.string.desktop_native_plugin_user_images_title');
  }
  if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) {
    return $r('app.string.desktop_native_plugin_user_content_title');
  }
  if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT) {
    return $r('app.string.desktop_native_plugin_user_text_title');
  }
  if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE) {
    return $r('app.string.desktop_native_plugin_user_text_node_title');
  }
  return undefined;
}

/**
 * 用户消息子槽的宿主锚点 id：四模式按**真实气泡矩形**定位时，Workspace 用同一套 id
 * 经 `getRectangleById` 读取节点 key 的当前矩形。文本族取气泡本体，图片族取图片网格。
 * 前缀固定、只拼接消息 id，保证打开浮层与滚动重读时指向同一节点。
 */
export function desktopUserSlotBubbleNodeId(messageId: string): string {
  return 'desktopUserSlotBubble-' + messageId;
}

export function desktopUserSlotImagesNodeId(messageId: string): string {
  return 'desktopUserSlotImages-' + messageId;
}

@Component
export struct DesktopUserMessageActions {
  @Prop messageId: string = '';
  @Prop @Watch('resetActionSize') actionTarget: string = '';
  @Prop @Watch('resetActionSize') actionSourceId: string = '';
  @Prop @Watch('resetActionSize') actionSession: string = '';
  @Prop @Watch('resetActionSize') actionLaunch: string = '';
  @Prop @Watch('resetActionSize') actionEpoch: number = 0;
  @State private actionOnScreen: boolean = false;
  @State private pluginActionHeld: boolean = false;
  @State private slotWidth: number = 0;
  @State private slotHeight: number = 0;

  private resetActionSize(): void {
    this.pluginActionHeld = false;
    this.slotWidth = 0;
    this.slotHeight = 0;
  }

  private acceptActionSize(session: string, mode: string, id: string, w: number, h: number): void {
    if (mode !== DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS || session !== this.actionSession ||
      id !== this.actionSourceId || !this.actionOnScreen || this.actionTarget.length === 0) { return; }
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) { this.resetActionSize(); return; }
    // 页面按固有宽度测量。Row 只压缩插件这一项，超宽或超高的内容在自己的页面内滚动。
    this.slotWidth = Math.min(900, Math.ceil(w));
    this.slotHeight = Math.min(ACTION_MAX_HEIGHT, Math.ceil(h));
  }
  @Prop timestamp: number = 0;
  @Prop @Watch('resetCopyState') text: string = '';
  @Prop revealOnHover: boolean = false;
  @Prop messageHovered: boolean = false;
  @Prop bodySize: number = 14;
  @Prop clockOnly: boolean = false;
  @Prop questionReplyStyle: boolean = false;
  @Prop locale: string = 'en';
  /**
   * 用户节点四个子槽的逐行可用性：由面板按「当前会话真实外部注册 + 这条消息的内容」判定。
   * 默认 false ⇒ 没有注册（或还没拿到注册读数）时这一行根本不存在，
   * 与当前版本「原版未注册不渲染」一致；不因为缺读数就整块删掉已有入口。
   */
  @Prop showUserSlotImages: boolean = false;
  @Prop showUserSlotContent: boolean = false;
  @Prop showUserSlotText: boolean = false;
  @Prop showUserSlotTextNode: boolean = false;
  /** 用户节点子槽（images / content / text / text-node）：每个子槽一个原生挂载点。 */
  onOriginalUserSlot: (mode: string) => void = (_mode: string): void => {};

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

  private clockFontSize(): number {
    return this.questionReplyStyle ? Fs.COMPACT : desktopSecondaryFontSize(this.bodySize);
  }

  private clockLineHeight(): number {
    return this.questionReplyStyle ? DESKTOP_TYPE_BODY_LINE : 24 + desktopContentFontDelta(this.bodySize);
  }

  private clockMarginRight(): number {
    return this.questionReplyStyle ? Sp.XS : Sp.M;
  }

  private actionSide(): number {
    return this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14;
  }

  private glyphSide(): number {
    return this.questionReplyStyle ? QUESTION_REPLY_GLYPH_SIDE : this.bodySize + 1;
  }

  private actionLabel(): string {
    const copy = desktopMessageChromeCopy(this.locale);
    return this.copied ? copy.copied : copy.copy;
  }

  private revealed(): boolean {
    return !this.revealOnHover || this.messageHovered || this.barHovered || this.actionHovered ||
      this.actionFocused || this.extensionHovered || this.extensionFocused || this.pressing || this.copied ||
      this.pluginActionHeld;
  }

  /** MessageIconActions.module.css uses an 80ms ease for earlier rows. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(80, this.getUIContext().getHostContext()),
      curve: curves.cubicBezierCurve(0.25, 0.1, 0.25, 1) }, update);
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

  /**
   * 菜单是否还有至少一行：四个子槽任一真实可用。前置链在气泡上方自动呈现。
   * 全都没有时连「插件扩展」按钮都不出现——原版未注册时也不渲染这个入口。
   */
  private hasExtensionRows(): boolean {
    for (let i = 0; i < DESKTOP_USER_SLOT_MODES.length; i++) {
      if (this.userSlotEnabled(DESKTOP_USER_SLOT_MODES[i])) { return true; }
    }
    return false;
  }

  /** 单个子槽**自己**的注册读数：未知模式一律 false，绝不因为别的子槽可用而连带放行。 */
  private userSlotEnabled(mode: string): boolean {
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_IMAGES) { return this.showUserSlotImages; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_CONTENT) { return this.showUserSlotContent; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT) { return this.showUserSlotText; }
    if (mode === DESKTOP_NATIVE_PLUGIN_MODE_USER_TEXT_NODE) { return this.showUserSlotTextNode; }
    return false;
  }

  /**
   * 用户节点插件菜单：四个子槽各占一行，每行只交回自己的精确模式。
   *
   * 每行都是**按真实注册与消息内容**条件加入：面板保证子槽只有在当前会话确有外部注册、
   * 且这条消息确有对应内容（图片 / 内容栈 / 文本）时才为真；未知 / 未注册 / 换会话 /
   * 插件停用都会让该行消失，而不是留下一个点了没反应的失效入口。
   * 仍在点击后由页面报 `user-slot-unregistered` 兜底：原生浮层不点亮，气泡保持原样。
   */
  private extensionMenuRows(): MenuElement[] {
    const rows: MenuElement[] = [];
    // 四个子槽按同一张表逐个判定：表顺序、标题与模式来自同一处，行与动作不会错位；
    // 未注册 / 未知模式的行直接跳过，不存在"点了没反应"的空入口。
    for (let i = 0; i < DESKTOP_USER_SLOT_MODES.length; i++) {
      const mode: string = DESKTOP_USER_SLOT_MODES[i];
      if (!this.userSlotEnabled(mode)) { continue; }
      const title: Resource | undefined = desktopUserSlotMenuTitle(mode);
      if (title === undefined) { continue; }
      rows.push({
        value: title,
        action: (): void => { this.onOriginalUserSlot(mode); },
      });
    }
    return rows;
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
    Row({ space: ACTION_BAR_GAP }) {
      if (this.clock() !== '') {
        Text(this.clock()).key('desktopUserMessageTime-' + this.messageId)
          .fontSize(this.clockFontSize())
          .lineHeight(this.clockLineHeight())
          .fontColor($r('app.color.desktop_surface_label_tertiary'))
          .margin({ right: this.clockMarginRight() }).maxLines(1)
      }
      if (this.hasExtensionRows()) {
        Button($r('app.string.desktop_native_plugin_user_before_title'))
          .key('desktopUserPluginExtension-' + this.messageId)
          .type(ButtonType.Normal)
          .fontSize(Fs.CAPTION).height(24).padding({ left: 8, right: 8 })
          .fontColor($r('sys.color.font_tertiary'))
          .backgroundColor(this.extensionHovered ? $r('app.color.workspace_selection') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.workspace_border') })
          .borderRadius(Radius.XS)
          .focusOnTouch(false).focusBox(desktopFocusBox())
          .accessibilityText($r('app.string.desktop_native_plugin_user_before_title'))
          .onHover((hovered: boolean): void => { this.extensionHovered = hovered; })
          .onFocus((): void => { this.extensionFocused = true; })
          .onBlur((): void => { this.extensionFocused = false; })
          .bindMenu(this.extensionMenuRows()).hoverEffect(HoverEffect.Auto)
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image(this.copied ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'))
          .key((this.copied ? 'desktopUserCopied-' : 'desktopUserCopyGlyph-') + this.messageId)
          .width(this.glyphSide()).height(this.glyphSide()).supportSvg2(true)
          // 保留 SVG 描边与透明孔，随主题切换原版图标前景。
          .colorFilter(this.actionHovered ? $r('app.color.desktop_surface_label_secondary') :
            $r('app.color.desktop_surface_label_tertiary'))
          .draggable(false).accessibilityLevel('no')
      }.key('desktopUserCopy-' + this.messageId)
        .width(this.actionSide()).height(this.actionSide()).padding(0).borderRadius(Radius.S)
        .backgroundColor(this.actionHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
        .stateEffect(false).enabled(this.text.length > 0).focusOnTouch(false).focusBox(desktopFocusBox()).accessibilityText(this.actionLabel())
        .opacity(this.text.length > 0 ? 1 : 0.4)
        .onHover((hovered: boolean): void => {
          this.actionHovered = hovered && this.text.length > 0;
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
          onStateChange: (event): void => { if (!event.isVisible) { this.dismissTooltip(); } } }).hoverEffect(HoverEffect.None)
      // 复制按钮由原生保留。选中消息的插件只占据后侧的实测矩形，初测时不可点击。
      if (this.actionTarget.length > 0 && this.actionSourceId.length > 0 &&
        this.actionSession.length > 0 && this.actionLaunch.length > 0 && this.actionOnScreen && this.revealed()) {
        Stack({ alignContent: Alignment.Start }) {
          DesktopNativePluginSurface({ launchUrl: this.actionLaunch, sessionId: this.actionSession,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_USER_ACTIONS, menuTarget: this.actionTarget,
            pluginEpoch: this.actionEpoch, compact: true,
            onClose: (): void => { this.resetActionSize(); },
            onUserActionHold: (session: string, id: string, held: boolean): void => {
              if (this.actionOnScreen && session === this.actionSession && id === this.actionSourceId) {
                this.pluginActionHeld = held && this.slotWidth > 0;
              }
            },
            onUserSlotSize: (session: string, mode: string, id: string, w: number, h: number): void => {
              this.acceptActionSize(session, mode, id, w, h);
            }
          }).width('100%').height('100%')
        }.width(Math.max(ACTION_PROBE_SIDE, this.slotWidth)).height(Math.max(ACTION_PROBE_SIDE, this.slotHeight))
          .flexShrink(1).clip(true)
          .margin({ left: this.slotWidth > 0 ? 0 : -(ACTION_BAR_GAP + ACTION_PROBE_SIDE) })
          .opacity(this.slotWidth > 0 ? 1 : 0)
          .hitTestBehavior(this.slotWidth > 0 ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel(this.slotWidth > 0 ? 'auto' : 'no-hide-descendants')
          // 按下或键盘进入时先保留已测量的操作行，下一次同目标快照接管焦点与进行中状态。
          .onTouch((event: TouchEvent): void => {
            if (event.type === TouchType.Down && this.slotWidth > 0) { this.pluginActionHeld = true; }
          })
          .onMouse((event: MouseEvent): void => {
            if (event.action === MouseAction.Press && this.slotWidth > 0) { this.pluginActionHeld = true; }
          })
          .onFocus((): void => { this.pluginActionHeld = this.slotWidth > 0; })
          .onDisAppear((): void => { this.resetActionSize(); })
      }
    }.key('desktopUserMessageActions-' + this.messageId)
      .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
        this.actionOnScreen = visible && ratio > 0;
        if (!this.actionOnScreen) { this.resetActionSize(); }
      })
      .height(Math.max(this.questionReplyStyle ? QUESTION_REPLY_ACTION_SIDE : this.bodySize + 14, this.slotHeight))
      .padding({ right: this.questionReplyStyle ? Sp.XS : 0 }).opacity(this.revealed() ? 1 : 0)
      .onHover((hovered: boolean): void => {
        this.hoverTransition((): void => { this.barHovered = hovered; });
      }).hoverEffect(HoverEffect.None)
  }
}
