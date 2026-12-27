import { common } from '@kit.AbilityKit';
import { KeyCode } from '@kit.InputKit';
import { FeedbackRow, Fs, Radius } from 'appstate';
import { copyText, shareText, motionDuration } from 'platform';
import { desktopContentFontDelta, desktopSecondaryFontSize } from './DesktopTheme';
import { DesktopRating, DesktopRatingFailure } from './DesktopFeedback';
import { DesktopReplyMedia, desktopReplyMediaText } from './DesktopReplyMedia';
import { DesktopChatUsageTurn } from './DesktopChatUsage';
import type { DesktopChatTurnUsage } from './DesktopChatUsageModel';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { desktopMessageChromeCopy, desktopMessageClockText, observeDesktopMessageClock,
  releaseDesktopMessageClock } from './DesktopMessageChrome';

@Component
export struct DesktopReplyActions {
  @Prop bodySize: number = 14;
  @Prop contentMaxWidth: number = 712;
  @Prop @Watch('observeMedia') messageId: string = '';
  @Prop @Watch('observeMedia') scopeId: string = '';
  /** 这一行所属的轮次与尾闩结束序号：原版消息操作入口在点击时原样上报。 */
  @Prop turn: number = -1;
  @Prop endSeq: number = -1;
  /** 该行是否提供原版消息操作入口（由面板按当前会话 / 宿主 / 完成态判定）。 */
  @Prop assistantActionsAvailable: boolean = false;
  @Prop @Watch('updateMediaText') text: string = '';
  replyMedia?: DesktopReplyMedia;
  @Prop timestamp: number = 0;
  @Prop turnUsage?: DesktopChatTurnUsage = undefined;
  @Prop compactUsage: boolean = false;
  @Prop availableWidth: number = 420;
  @Prop feedbackRows: FeedbackRow[] = [];
  @Prop feedbackLoadFailed: boolean = false;
  @Prop choosing: boolean = false;
  @Prop @Watch('hideForkHint') forkAllowed: boolean = false;
  @Prop @Watch('hideForkHint') canFork: boolean = false;
  @Prop @Watch('hideForkHint') forking: boolean = false;
  @Prop revealOnHover: boolean = false;
  @Prop messageHovered: boolean = false;
  @Prop locale: string = 'en';
  onFork: () => void = (): void => {};
  onWarm: () => void = (): void => {};
  /**
   * 打开这一行对应的原版消息插件操作面。四个值都在点击时取自真实行，
   * 上层再按当前快照复核一次归属，过期点击不会打开浮层。
   */
  onAssistantActions: (sessionId: string, messageId: string, turn: number, endSeq: number) => void =
    (_sessionId: string, _messageId: string, _turn: number, _endSeq: number): void => {};
  onRating: (messageId: string, rating: DesktopRating) => Promise<DesktopRatingFailure> =
    (_messageId: string, _rating: DesktopRating): Promise<DesktopRatingFailure> => Promise.resolve(DesktopRatingFailure.NONE);
  @State private copied: boolean = false;
  @State private mediaTextAvailable: boolean = false;
  @State private reading: boolean = false;
  @State private sharing: boolean = false;
  @State private forkHintOpen: boolean = false;
  @State private ratingFailure: DesktopRatingFailure = DesktopRatingFailure.NONE;
  @State private ratingPending: boolean = false;
  @State private barHovered: boolean = false;
  @State private hoveredAction: string = '';
  @State private focusDepth: number = 0;
  @State private usageFocused: boolean = false;
  @State private now: number = Date.now();
  private plainText: string = '';
  private mounted: boolean = false;
  private resetCopy: number = -1;
  private forkHintPinned: boolean = false;
  private stopObservingMedia?: () => void;
  private ratingSeeded: boolean = false;
  private ratingGeneration: number = 0;
  private readonly refreshClock: (now: number) => void = (now: number): void => { this.now = now; };

  aboutToAppear(): void {
    this.mounted = true;
    this.now = Date.now();
    observeDesktopMessageClock(this.refreshClock);
    this.updateMediaText();
    this.observeMedia();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.usageFocused = false;
    this.resetRating();
    this.hideForkHint();
    this.stopObservingMedia?.();
    this.stopObservingMedia = undefined;
    releaseDesktopMessageClock(this.refreshClock);
    if (this.resetCopy !== -1) { clearTimeout(this.resetCopy); }
  }

  private mediaKey(): string {
    return JSON.stringify([this.scopeId, this.messageId]);
  }

  private observeMedia(): void {
    this.hideForkHint();
    this.resetRating();
    this.resetCopyFeedback();
    this.focusDepth = 0;
    this.usageFocused = false;
    this.hoveredAction = '';
    this.stopObservingMedia?.();
    this.stopObservingMedia = undefined;
    if (!this.mounted) { return; }
    this.sharing = false;
    this.reading = false;
    this.stopObservingMedia = this.replyMedia?.observe(this.mediaKey(), (reading: boolean): void => {
      this.reading = reading;
    });
  }

  private updateMediaText(): void {
    this.plainText = desktopReplyMediaText(this.text);
    this.mediaTextAvailable = this.plainText.length > 0;
  }

  private abilityContext(): common.UIAbilityContext | undefined {
    return this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
  }

  private replyTitle(): string {
    try {
      return this.getUIContext().getHostContext()?.resourceManager.getStringSync(
        $r('app.string.desktop_reply_share_title').id) ?? '';
    } catch (_) {
      return '';
    }
  }

  private toggleReading(): void {
    const media = this.replyMedia;
    if (media === undefined || (!this.mediaTextAvailable && !this.reading)) { return; }
    const ability = this.abilityContext();
    if (ability === undefined) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_reply_read_failed') });
      return;
    }
    const key = this.mediaKey();
    media.toggle(ability, key, this.plainText, this.replyTitle(), (): void => {
      if (this.mounted && this.mediaKey() === key) {
        this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_reply_read_failed') });
      }
    });
  }

  private async shareReply(): Promise<void> {
    if (!this.mediaTextAvailable || this.sharing) { return; }
    const ability = this.abilityContext();
    if (ability === undefined) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_reply_share_failed') });
      return;
    }
    const key = this.mediaKey();
    this.sharing = true;
    const opened = await shareText(ability, { content: this.plainText, title: this.replyTitle() });
    if (!this.mounted || this.mediaKey() !== key) { return; }
    this.sharing = false;
    if (!opened) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_reply_share_failed') });
    }
  }

  private selected(rating: DesktopRating): boolean {
    return this.feedbackRows.some((row: FeedbackRow): boolean => row.messageId === this.messageId && row.rating === rating);
  }

  private resetRating(): void {
    this.ratingGeneration++;
    this.ratingSeeded = false;
    this.ratingPending = false;
    this.ratingFailure = DesktopRatingFailure.NONE;
  }

  private warmRating(): void {
    if (this.ratingSeeded) { return; }
    this.ratingSeeded = true;
    this.onWarm();
  }

  private async chooseRating(rating: DesktopRating): Promise<void> {
    if (!this.mounted || this.choosing || this.ratingPending) { return; }
    this.ratingSeeded = true;
    const generation = ++this.ratingGeneration;
    this.ratingPending = true;
    this.ratingFailure = DesktopRatingFailure.NONE;
    const failure = await this.onRating(this.messageId, rating).catch((): DesktopRatingFailure => DesktopRatingFailure.SAVE);
    if (!this.mounted || generation !== this.ratingGeneration) { return; }
    this.ratingPending = false;
    this.ratingFailure = failure;
  }

  private ratingNotice(): Resource {
    if (this.ratingFailure === DesktopRatingFailure.CONFLICT) { return $r('app.string.desktop_reply_rating_conflict'); }
    if (this.ratingFailure === DesktopRatingFailure.SAVE) { return $r('app.string.desktop_reply_rating_save_failed'); }
    return $r('app.string.desktop_reply_rating_load_failed');
  }

  private clock(): string {
    return desktopMessageClockText(this.timestamp, this.now, this.locale, false);
  }

  private copyLabel(): string {
    const copy = desktopMessageChromeCopy(this.locale);
    return this.copied ? copy.copied : copy.copy;
  }

  private revealed(): boolean {
    return !this.revealOnHover || this.messageHovered || this.barHovered || this.focusDepth > 0 ||
      this.usageFocused || this.copied || this.reading;
  }

  private noteFocus(focused: boolean): void {
    if (focused) {
      this.focusDepth++;
    } else if (this.focusDepth > 0) {
      this.focusDepth--;
    }
  }

  private actionHovered(id: string): boolean {
    if (this.hoveredAction !== id) { return false; }
    if (id === 'fork') { return this.canFork && !this.forking; }
    if (id === 'read') { return this.readEnabled(); }
    if (id === 'share') { return this.shareEnabled(); }
    if (id === 'desktopReplyLike' || id === 'desktopReplyDislike') { return this.rateEnabled(); }
    return true;
  }

  private actionBackground(id: string): ResourceColor {
    return this.actionHovered(id) ? $r('app.color.desktop_surface_hover') : Color.Transparent;
  }

  private rateEnabled(): boolean {
    return !this.choosing && !this.ratingPending;
  }

  private readEnabled(): boolean {
    return this.replyMedia !== undefined && (this.mediaTextAvailable || this.reading);
  }

  private shareEnabled(): boolean {
    return this.mediaTextAvailable && !this.sharing;
  }

  /** WebUI `.action` 前景 label-tertiary，悬停升到 label-secondary；已选评分 `[data-active]` 保持 tertiary。 */
  private iconColor(actionId: string, active: boolean): ResourceColor {
    if (actionId === 'read' && this.reading && !this.actionHovered(actionId)) { return $r('app.color.desktop_state_business_primary'); }
    if (!active && this.actionHovered(actionId)) { return $r('app.color.desktop_surface_label_secondary'); }
    return $r('app.color.desktop_surface_label_tertiary');
  }

  /** 图标改为 SVG Image 后，hover 动画会让整排按钮逐帧重建并反复解码，直接切换状态。 */
  private noteActionHover(id: string, hovered: boolean): void {
    if (hovered) {
      this.hoveredAction = id;
    } else if (this.hoveredAction === id) {
      this.hoveredAction = '';
    }
  }

  private resetCopyFeedback(): void {
    if (this.resetCopy !== -1) {
      clearTimeout(this.resetCopy);
      this.resetCopy = -1;
    }
    this.copied = false;
  }

  private async copyReply(): Promise<void> {
    if (!(await copyText(this.text))) { return; }
    if (this.resetCopy !== -1) { clearTimeout(this.resetCopy); }
    this.copied = true;
    this.resetCopy = setTimeout((): void => { this.copied = false; this.resetCopy = -1; }, 1600);
  }

  private hideForkHint(): void {
    this.forkHintPinned = false;
    this.forkHintOpen = false;
  }

  private forkHintInteraction(show: boolean): void {
    if (!this.forkAllowed || this.forking) { return; }
    if (show) { this.forkHintOpen = true; }
    else if (!this.forkHintPinned) { this.hideForkHint(); }
  }

  private selectForkAction(): void {
    if (!this.mounted || !this.forkAllowed || this.forking) { return; }
    if (this.canFork) {
      this.hideForkHint();
      this.onFork();
    } else if (this.forkHintPinned) {
      this.hideForkHint();
    } else {
      this.forkHintPinned = true;
      this.forkHintOpen = true;
    }
  }

  private forkHintKey(event: KeyEvent): boolean {
    if (!this.forkHintOpen || event.type !== KeyType.Down ||
      (event.keyCode !== KeyCode.KEYCODE_ESCAPE && event.keyCode !== KeyCode.KEYCODE_TAB)) { return false; }
    this.hideForkHint();
    return event.keyCode === KeyCode.KEYCODE_ESCAPE;
  }

  private forkHintText(): Resource {
    return this.canFork ? $r('app.string.desktop_reply_fork') : $r('app.string.desktop_reply_fork_unavailable');
  }

  @Builder
  private ForkHint() {
    Text(this.forkHintText())
      .key((this.canFork ? 'desktopReplyForkHint-' : 'desktopReplyForkReason-') + this.messageId)
      // 对齐 WebUI 字号阶：12 号说明文字行高 17。
      .fontSize(Fs.CAPTION).lineHeight(17).fontColor($r('sys.color.font_primary'))
      .constraintSize({ maxWidth: 240 }).padding({ left: 9, right: 9, top: 5, bottom: 5 })
      .hitTestBehavior(HitTestMode.None).accessibilityText(this.forkHintText())
  }

  @Builder
  private Icon(resource: Resource, actionId: string, active: boolean) {
    // WebUI 的 .action 前景是 label-tertiary，悬停升到 label-secondary（MessageIconActions.module.css:63-68 / 90-93）。
    Image(resource).width(this.bodySize + 2).height(this.bodySize + 2).supportSvg2(true).draggable(false).accessibilityLevel('no')
      .colorFilter(this.iconColor(actionId, active))
  }

  @Builder
  private Rate(rating: DesktopRating, icon: Resource, activeIcon: Resource, label: Resource, keyPrefix: string) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      this.Icon(this.selected(rating) ? activeIcon : icon, keyPrefix, this.selected(rating))
    }.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false).borderRadius(Radius.S).enabled(this.rateEnabled()).focusOnTouch(false).focusBox(desktopFocusBox())
      // MessageFeedbackActions.module.css:32-35 `.action:disabled { opacity: 0.4 }`，不依赖系统默认禁用透明度。
      .opacity(this.rateEnabled() ? 1 : 0.4)
      .key(keyPrefix + (this.selected(rating) ? 'Active-' : '-') + this.messageId)
      .accessibilityText(this.selected(rating) ? $r('app.string.desktop_reply_rating_remove') : label)
      .accessibilitySelected(this.selected(rating))
      .backgroundColor(this.actionBackground(keyPrefix))
      .onFocus((): void => { this.noteFocus(true); this.warmRating(); })
      .onBlur((): void => { this.noteFocus(false); })
      .onHover((hovered: boolean): void => {
        this.noteActionHover(keyPrefix, hovered && this.rateEnabled());
        if (hovered) { this.warmRating(); }
      })
      .onClick((): void => { this.chooseRating(rating); }).hoverEffect(HoverEffect.None)
  }

  build() {
    // WebUI 的 .actions 有 margin-left:-6，让 28 的命中区与正文光学对齐（AssistantMarkdown.module.css:87-90）。
    Row({ space: 8 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        this.Icon(this.copied ? $r('app.media.dsh_dock_check') : $r('app.media.dsh_session_copy'), 'copy', false)
      }.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
        .key('desktopReplyCopy-' + this.messageId).accessibilityText(this.copyLabel())
        .backgroundColor(this.actionBackground('copy'))
        .onFocus((): void => { this.noteFocus(true); })
        .onBlur((): void => { this.noteFocus(false); })
        .onHover((hovered: boolean): void => { this.noteActionHover('copy', hovered); })
        .onClick((): void => { this.copyReply(); }).hoverEffect(HoverEffect.None)
      this.Rate(DesktopRating.POSITIVE, $r('app.media.dsh_feedback_like_outline'),
        $r('app.media.dsh_feedback_like_fill'), $r('app.string.desktop_reply_rating_good'), 'desktopReplyLike')
      this.Rate(DesktopRating.NEGATIVE, $r('app.media.dsh_feedback_dislike_outline'),
        $r('app.media.dsh_feedback_dislike_fill'), $r('app.string.desktop_reply_rating_bad'), 'desktopReplyDislike')
      if (this.ratingFailure !== DesktopRatingFailure.NONE || this.feedbackLoadFailed) {
        Text(this.ratingNotice()).key('desktopReplyRatingNotice-' + this.messageId)
          // 对齐 WebUI MessageFeedbackActions.module.css:43-48 `.failure`：13/20、左内距 4、墨色 label-tertiary。
          .fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).padding({ left: 4 })
          .fontColor($r('sys.color.font_tertiary')).maxLines(2)
      }
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        this.Icon(this.reading ? $r('app.media.dsh_cordis_stop_fill') : $r('app.media.dsh_reply_read_aloud'), 'read', false)
      }.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
        .enabled(this.readEnabled())
        .opacity(this.readEnabled() ? 1 : 0.4)
        .key('desktopReplyReadAloud-' + this.messageId)
        .backgroundColor(this.actionBackground('read'))
        .accessibilityText(this.reading ? $r('app.string.desktop_reply_stop_reading') : $r('app.string.desktop_reply_read_aloud'))
        .onFocus((): void => { this.noteFocus(true); })
        .onBlur((): void => { this.noteFocus(false); })
        .onHover((hovered: boolean): void => { this.noteActionHover('read', hovered && this.readEnabled()); })
        .onClick((): void => { this.toggleReading(); }).hoverEffect(HoverEffect.None)
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        this.Icon($r('app.media.dsh_reply_share'), 'share', false)
      }.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
        .enabled(this.shareEnabled())
        .opacity(this.shareEnabled() ? 1 : 0.4)
        .key('desktopReplyShare-' + this.messageId)
        .backgroundColor(this.actionBackground('share'))
        .accessibilityText($r('app.string.desktop_reply_share'))
        .onFocus((): void => { this.noteFocus(true); })
        .onBlur((): void => { this.noteFocus(false); })
        .onHover((hovered: boolean): void => { this.noteActionHover('share', hovered && this.shareEnabled()); })
        .onClick((): void => { this.shareReply(); }).hoverEffect(HoverEffect.None)
      if (this.assistantActionsAvailable && this.messageId !== '' && this.scopeId !== '' &&
        this.turn >= 0 && this.endSeq >= 0) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Icon($r('app.media.dsh_plugin_pinwheel_outline'), 'originalActions', false)
        }.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
          .key('desktopReplyOriginalActions-' + this.messageId)
          .backgroundColor(this.actionBackground('originalActions'))
          .accessibilityText($r('app.string.desktop_native_plugin_assistant_actions_title'))
          .onFocus((): void => { this.noteFocus(true); })
          .onBlur((): void => { this.noteFocus(false); })
          .onHover((hovered: boolean): void => { this.noteActionHover('originalActions', hovered); })
          .onClick((): void => {
            this.onAssistantActions(this.scopeId, this.messageId, this.turn, this.endSeq);
          }).hoverEffect(HoverEffect.None)
      }
      if (this.forkAllowed) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Icon($r('app.media.dsh_session_branch_outline'), 'fork', false)
        }.width(this.bodySize + 14).height(this.bodySize + 14).padding(0).stateEffect(false).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())
          .enabled(!this.forking).key('desktopReplyFork-' + this.messageId)
          .opacity(this.canFork && !this.forking ? 1 : 0.4)
          // WebUI 的 [data-unavailable]（透明度 0.4）悬停时不换底色（MessageIconActions.module.css:97）。
          .backgroundColor(this.actionBackground('fork'))
          .accessibilityText(this.forkHintText())
          .onHover((hovered: boolean): void => {
            this.noteActionHover('fork', hovered && this.canFork && !this.forking);
            this.forkHintInteraction(hovered);
          })
          .onFocus((): void => { this.noteFocus(true); this.forkHintInteraction(true); })
          .onBlur((): void => { this.noteFocus(false); this.forkHintInteraction(false); })
          .onKeyEvent((event: KeyEvent): boolean => this.forkHintKey(event))
          .onClick((): void => { this.selectForkAction(); })
          .bindPopup(this.forkHintOpen, { builder: this.ForkHint(), placement: Placement.Bottom,
            targetSpace: 8, enableArrow: false, focusable: false, mask: false, autoCancel: true,
            systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
            onStateChange: (event): void => { if (!event.isVisible) { this.hideForkHint(); } } }).hoverEffect(HoverEffect.None)
      }
      if (!this.compactUsage && this.turnUsage !== undefined) {
        // WebUI `.endInfo`（margin-left:8 + gap:8）把 usage 与时钟包成一组：前项到 usage 16、usage 到时钟 8。
        Row() {
          DesktopChatUsageTurn({ usage: this.turnUsage, compact: this.compactUsage,
            ownerKey: this.scopeId + ':' + this.messageId, availableWidth: this.availableWidth,
            narrow: this.availableWidth <= 480,
            onTriggerFocus: (focused: boolean): void => { this.usageFocused = focused; } })
        }.margin({ left: 8 })
      }
      if (this.clock() !== '') {
        Text(this.clock()).key('desktopReplyTime-' + this.messageId)
          .fontSize(desktopSecondaryFontSize(this.bodySize) - 1).lineHeight(24 + desktopContentFontDelta(this.bodySize))
          .fontColor($r('app.color.desktop_surface_label_tertiary'))
          .margin({ left: !this.compactUsage && this.turnUsage !== undefined ? 0 : 8 }).maxLines(1)
      }
    }.opacity(this.revealed() ? 1 : 0)
      .animation({ duration: this.revealOnHover ? motionDuration(80, this.getUIContext().getHostContext()) : 0,
        curve: Curve.Ease })
      .width('100%').constraintSize({ maxWidth: this.contentMaxWidth })
      .margin({ left: -6, top: 4 })
      .onHover((hovered: boolean): void => {
        this.barHovered = hovered;
      })
  }
}
