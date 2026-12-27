import { RealtimeBall } from '../view/RealtimeBall';

@Entry
@Component
struct FloatingBall {
  build() {
    Stack() {
      RealtimeBall()
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Transparent)
  }
}
