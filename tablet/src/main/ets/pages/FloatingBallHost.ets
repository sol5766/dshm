@Entry
@Component
struct FloatingBallHost {
  build() {
    Column() {
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#00000000') // token-exempt: 悬浮球宿主窗口需完全透明，纯透明无主题语义
  }
}
