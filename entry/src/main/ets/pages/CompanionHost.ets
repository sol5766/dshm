@Entry
@Component
struct CompanionHost {
  build() {
    Column() {
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#00000000') // token-exempt: 伴随悬浮条宿主窗口需完全透明，纯透明无主题语义
  }
}
