import { WatchConversation } from '../remote/WatchConversation';
import { WatchHaptics } from '../remote/WatchHaptics';
import { WatchVoiceHalo } from './WatchVoiceHalo';

@ComponentV2
export struct WatchDraftField {
  @Require @Param chat: WatchConversation;
  @Event onPillTouch: (event: TouchEvent) => void = (): void => {};

  build() {
    // 悬浮式底部发送栏：输入框集成长按语音输入，右侧圆形关闭键，减少遮挡正文
    Column({ space: 6 }) {
      if (this.chat.recording) {
        WatchVoiceHalo({ input: this.chat })
      }

      // 单排：默认是可长按语音的仿输入框胶囊（不挂载 TextInput，避免长按右上滑发送后误弹全键盘）；点击才切入 TextInput 弹键盘
      Row({ space: 6 }) {
        if (this.chat.composerEditing && !this.chat.recording && !this.chat.transcribing) {
          TextInput({ placeholder: '输入消息…', text: this.chat.draftText })
            .id('watch_composer_input')
            .layoutWeight(1)
            .height(34)
            .padding({ left: 12, right: 12, top: 0, bottom: 0 })
            .fontSize(11)
            .placeholderFont({ size: 10.5, weight: FontWeight.Normal })
            .fontColor('#F8FAFC')
            .placeholderColor('#94A3B8')
            .backgroundColor('#1F2A3E')
            .borderRadius(17)
            .border({ width: 0.9, color: '#8860A5FA' })
            .shadow({ radius: 8, color: '#99000000', offsetX: 0, offsetY: 3 })
            .onChange((value: string) => { this.chat.draftText = value; })
            .onEditChange((isEditing: boolean) => {
              if (!isEditing) {
                this.chat.composerEditing = false;
              }
            })
            .onSubmit(() => {
              this.chat.composerEditing = false;
            })
        } else {
          Row() {
            if (this.chat.recording || this.chat.transcribing) {
              Text(
                this.chat.transcribing
                  ? '识别中…'
                  : (this.chat.voiceSlideAction === 'cancel'
                    ? '松开取消'
                    : (this.chat.voiceSlideAction === 'send' ? '松开发送' : '松开转文字'))
              )
                .fontSize(12)
                .fontWeight(FontWeight.Medium)
                .fontColor('#FFFFFF')
                .maxLines(1)
            } else {
              Text(this.chat.draftText.trim() ? this.chat.draftText : (this.chat.hasAsr ? '长按语音输入' : '输入消息…'))
                .fontSize(this.chat.draftText.trim() ? 11 : 10.5)
                .fontColor(this.chat.draftText.trim() ? '#F8FAFC' : '#94A3B8')
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .width('100%')
                .textAlign(TextAlign.Start)
            }
          }
          .layoutWeight(1)
          .height(34)
          .padding({ left: 12, right: 12 })
          .justifyContent((this.chat.recording || this.chat.transcribing) ? FlexAlign.Center : FlexAlign.Start)
          .alignItems(VerticalAlign.Center)
          .backgroundColor(
            this.chat.recording
              ? (this.chat.voiceSlideAction === 'cancel'
                ? '#475569'
                : (this.chat.voiceSlideAction === 'send' ? '#059669' : '#DC2626'))
              : (this.chat.transcribing ? '#334155' : '#1F2A3E')
          )
          .borderRadius(17)
          .border({
            width: this.chat.recording ? 1.5 : 0.7,
            color: this.chat.voiceSlideAction === 'send'
              ? '#AA34D399'
              : (this.chat.recording ? '#AAEF4444' : '#44FFFFFF')
          })
          .shadow({ radius: 8, color: '#99000000', offsetX: 0, offsetY: 3 })
          .onTouch((event: TouchEvent) => { this.onPillTouch(event); })
        }

        Button({ type: ButtonType.Circle }) {
          Text('×')
            .fontSize(16)
            .fontColor('#E2E8F0')
            .textAlign(TextAlign.Center)
        }
          .width(34)
          .height(34)
          .padding(0)
          .backgroundColor('#1F2A3E')
          .border({ width: 0.7, color: '#44FFFFFF' })
          .shadow({ radius: 8, color: '#99000000', offsetX: 0, offsetY: 3 })
          .onClick(() => {
            WatchHaptics.tap();
            this.chat.closeComposer();
          })
      }
      .width('82%')

      // 底弧：悬浮圆角弓形纸飞机发送按钮（语音识别/发送中显示转环）
      Stack({ alignContent: Alignment.Center }) {
        Image($r('app.media.ic_arc_send_dshm'))
          .width('100%')
          .height('72px')
          .objectFit(ImageFit.Contain)
          .opacity((this.chat.transcribing || this.chat.sending) ? 0.45 : 1)
        if (this.chat.transcribing || this.chat.sending) {
          LoadingProgress()
            .width(20)
            .height(20)
            .color('#FFFFFF')
        }
      }
      .width('100%')
      .height('72px')
      .onClick(() => {
        if (this.chat.transcribing || this.chat.sending) return;
        this.chat.composerEditing = false;
        void this.chat.sendText(this.chat.draftText);
      })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
    .padding({ bottom: 0 })
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
