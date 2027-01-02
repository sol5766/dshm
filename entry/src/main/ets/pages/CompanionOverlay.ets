import { CompanionOverlay as SharedCompanionOverlay } from 'platform';

/** 2in1 独立悬浮窗路由：界面实现放在 platform，三端共用同一份 MOSS 伴随。 */
@Entry
@Component
struct CompanionOverlay {
  build() {
    Stack() {
      SharedCompanionOverlay()
    }
    .width('100%')
    .height('100%')
  }
}
