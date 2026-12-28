import { WatchConversation } from '../remote/WatchConversation';

@ComponentV2
export struct WatchVoiceHalo {
  @Require @Param input: WatchConversation;

  private formatSeconds(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m.toString() + ':' + (s < 10 ? '0' : '') + s.toString();
  }
  build() {
    Column({ space: 6 }) {

      // 双翼倾斜弧形胶囊（参考主应用 OnlineComposer.ets 的 halo arch 动效）
      Row({ space: 18 }) {
        Row({ space: 3 }) {
          Text('×')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.input.voiceSlideAction === 'cancel' ? '#FFFFFF' : '#F87171')
          Text('取消')
            .fontSize(11)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.input.voiceSlideAction === 'cancel' ? '#FFFFFF' : '#F87171')
        }
        .width(64)
        .height(28)
        .justifyContent(FlexAlign.Center)
        .borderRadius(14)
        .backgroundColor(this.input.voiceSlideAction === 'cancel' ? '#EF4444' : '#E6141A26')
        .border({ width: 0.9, color: this.input.voiceSlideAction === 'cancel' ? '#FCA5A5' : '#44F87171' })
        .shadow({ radius: 10, color: '#88000000', offsetX: 0, offsetY: 2 })
        .rotate({ angle: -14, centerX: '50%', centerY: '50%' })
        .scale({
          x: this.input.voiceSlideAction === 'cancel' ? 1.14 : 1.0,
          y: this.input.voiceSlideAction === 'cancel' ? 1.14 : 1.0
        })

        Row({ space: 3 }) {
          Text('↑')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.input.voiceSlideAction === 'send' ? '#FFFFFF' : '#60A5FA')
          Text('发送')
            .fontSize(11)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.input.voiceSlideAction === 'send' ? '#FFFFFF' : '#60A5FA')
        }
        .width(64)
        .height(28)
        .justifyContent(FlexAlign.Center)
        .borderRadius(14)
        .backgroundColor(this.input.voiceSlideAction === 'send' ? '#059669' : '#E6141A26')
        .border({ width: 0.9, color: this.input.voiceSlideAction === 'send' ? '#6EE7B7' : '#4460A5FA' })
        .shadow({ radius: 10, color: '#88000000', offsetX: 0, offsetY: 2 })
        .rotate({ angle: 14, centerX: '50%', centerY: '50%' })
        .scale({
          x: this.input.voiceSlideAction === 'send' ? 1.14 : 1.0,
          y: this.input.voiceSlideAction === 'send' ? 1.14 : 1.0
        })
      }
      .justifyContent(FlexAlign.Center)

      Text(
        this.input.voiceSlideAction === 'cancel'
          ? '松开取消'
          : (this.input.voiceSlideAction === 'send' ? '松开发送' : '松开转文字 ' + this.formatSeconds(this.input.recordSeconds))
      )
        .fontSize(10.5)
        .fontWeight(FontWeight.Medium)
        .fontColor(
          this.input.voiceSlideAction === 'cancel'
            ? '#FCA5A5'
            : (this.input.voiceSlideAction === 'send' ? '#6EE7B7' : '#E2E8F0')
        )
        .padding({ left: 11, right: 11, top: 3, bottom: 3 })
        .borderRadius(11)
        .backgroundColor('#E6141A26')
        .border({ width: 0.6, color: '#33FFFFFF' })
    }
    .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 0.86, y: 0.86 })).animation({ duration: 180, curve: Curve.EaseOut }))
    .hitTestBehavior(HitTestMode.None)
  }
}
