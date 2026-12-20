import { FloatingBallOverlay } from 'platform';

@Entry
@Component
struct FloatingBall {
  build() {
    Column() {
      FloatingBallOverlay()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Transparent)
  }
}
