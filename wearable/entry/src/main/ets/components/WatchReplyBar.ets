import { voiceGesture } from '../remote/WatchDelivery';
import { WatchConversation } from '../remote/WatchConversation';
import { WatchHaptics } from '../remote/WatchHaptics';
import { WatchDraftField } from './WatchDraftField';
import { WatchVoiceHalo } from './WatchVoiceHalo';

@ComponentV2
export struct WatchReplyBar {
  @Require @Param chat: WatchConversation;
  @Param shortcuts: boolean = true;
  @Param following: boolean = true;
  @Event onLatest: () => void = (): void => {};
  @Event focusKeyboard: () => void = (): void => {};
  private voiceStartX: number = 0;
  private voiceStartY: number = 0;
  private voiceLongPressTimer: number = -1;

  @Monitor('chat.visible', 'chat')
  resetGesture(): void {
    this.clearVoiceLongPress();
  }

  aboutToDisappear(): void {
    this.clearVoiceLongPress();
  }

  private clearVoiceLongPress(): void {
    if (this.voiceLongPressTimer >= 0) {
      clearTimeout(this.voiceLongPressTimer);
      this.voiceLongPressTimer = -1;
    }
  }
  private handleVoiceSlideMove(event: TouchEvent): void {
    if (!event.touches || event.touches.length === 0) return;
    const curX = event.touches[0].windowX;
    const curY = event.touches[0].windowY;
    const dy = this.voiceStartY - curY;
    const dx = curX - this.voiceStartX;
    const nextAction = voiceGesture(dx, dy);
    if (nextAction !== this.chat.voiceSlideAction) {
      this.getUIContext().animateTo({ duration: 150, curve: Curve.EaseOut }, () => {
        this.chat.voiceSlideAction = nextAction;
      });
      WatchHaptics.tap();
    }
  }

  private onPillTouch(event: TouchEvent): void {
    if (this.chat.transcribing || this.chat.sending) return;
    event.stopPropagation();
    if (event.type === TouchType.Down) {
      const touch = event.touches[0];
      if (!touch || this.chat.recording) return;
      this.voiceStartX = touch.windowX;
      this.voiceStartY = touch.windowY;
      this.chat.voiceSlideAction = 'none';
      this.clearVoiceLongPress();
      this.voiceLongPressTimer = setTimeout(() => {
        this.voiceLongPressTimer = -1;
        if (!this.chat.visible) return;
        if (this.chat.hasAsr) void this.chat.beginVoiceRecord();
        else this.openKeyboard();
      }, 220);
      return;
    }
    if (event.type === TouchType.Move && this.chat.recording) {
      this.handleVoiceSlideMove(event);
      return;
    }
    // Up/Cancel 的 touches 可能已经是空数组，不能在处理松手前提前退出。
    if (event.type !== TouchType.Up && event.type !== TouchType.Cancel) return;
    const tap = this.voiceLongPressTimer >= 0;
    this.clearVoiceLongPress();
    if (this.chat.recording || this.chat.starting) {
      void this.chat.finishVoiceRecord(event.type === TouchType.Cancel ? 'cancel' : this.chat.voiceSlideAction);
    } else if (tap && event.type === TouchType.Up) {
      WatchHaptics.tap();
      if (!this.chat.composerOpen && this.chat.hasAsr) {
        this.chat.composerOpen = true;

      } else this.openKeyboard();
    }
  }

  private openKeyboard(): void {
    this.chat.composerOpen = true;
    this.chat.composerEditing = true;
    this.focusKeyboard();
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      if (this.chat.composerOpen) {
        WatchDraftField({ chat: this.chat, onPillTouch: (event: TouchEvent): void => this.onPillTouch(event) })
      } else {
        // 底部操作：短按展开输入栏并预热语音；长按直接开始语音（双翼弧形左滑取消、右滑发送）
        Column({ space: 8 }) {
          if (this.chat.recording) {
            WatchVoiceHalo({ input: this.chat })
          }
          Row({ space: 5 }) {
            if (!this.following && !this.chat.recording && this.chat.feedRows.length > 0) {
              Button({ type: ButtonType.Circle }) {
                Image($r('app.media.ic_watch_latest')).width(19).height(19)
              }
                .id('watch_chat_latest').width(34).height(34).padding(0)
                .backgroundColor('#DBEAFE')
                .transition(TransitionEffect.OPACITY
                  .combine(TransitionEffect.scale({ x: 0.55, y: 0.55 }))
                  .combine(TransitionEffect.translate({ x: 9 })))
                .smartGestureShortcut({ enabled: this.shortcuts, selectable: this.shortcuts })
                .accessibilityText('回到最新消息')
                .onClick(() => {
                  WatchHaptics.tap();
                  this.onLatest();
                })
            }
            Button({ type: ButtonType.Capsule }) {
              if (this.chat.chatRunning) {
                Column()
                  .width(12)
                  .height(12)
                  .borderRadius(3)
                  .backgroundColor('#FFFFFF')
              } else if (this.chat.transcribing || this.chat.sending) {
                LoadingProgress()
                  .width(18)
                  .height(18)
                  .color('#FFFFFF')
              } else {
                Image($r('app.media.ic_send'))
                  .width(18)
                  .height(18)
              }
            }
              .id('watch_chat_primary')
              .width(this.chat.recording ? 82 : (this.following ? 72 : 44))
              .height(34)
              .padding(0)
              .backgroundColor(
                this.chat.chatRunning
                  ? '#DC2626'
                  : (this.chat.voiceSlideAction === 'cancel'
                    ? '#EF4444'
                    : (this.chat.voiceSlideAction === 'send'
                      ? '#059669'
                      : (this.chat.recording ? '#DC2626' : '#2A5CE6')))
              )
              .border({ width: this.chat.recording ? 1.2 : 0.6, color: '#55FFFFFF' })
              .scale({ x: this.chat.recording ? 1.08 : 1.0, y: this.chat.recording ? 1.08 : 1.0 })
              .smartGestureShortcut({ enabled: this.shortcuts && !this.chat.recording && !this.chat.starting &&
                !this.chat.transcribing && !this.chat.sending && !this.chat.chatRunning,
                selectable: this.shortcuts, action: GestureShortcut.PRIMARY })
              .accessibilityText(this.chat.chatRunning ? '停止任务' : '回复')
              .onTouch((event: TouchEvent) => {
                if (!this.chat.chatRunning) this.onPillTouch(event);
              })
              .onClick((event: ClickEvent) => {
                if (this.chat.chatRunning) {
                  WatchHaptics.tap();
                  void this.chat.stopCurrentChat();
                } else if (event.source !== SourceType.TouchScreen && this.shortcuts && !this.chat.recording &&
                  !this.chat.starting && !this.chat.sending && !this.chat.transcribing) {
                  this.openKeyboard();
                }
              })
          }
        }
        .alignItems(HorizontalAlign.Center)
        .margin({ bottom: 14 })
      }
    }
    .width('100%')
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
