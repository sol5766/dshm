/**
 * POC 宿主主窗的空透明页：HachiPet 桌宠实际画在 EntryAbility 创建的透明子窗
 * （setUIContent('pages/HachiPetTest')）里；主窗只作父窗、缩成 24×24 藏在桌宠下面。
 * 这样避免主窗失焦（inactive）时系统要求的白色容器底色露出。
 */
@Entry
@Component
struct HachiPetHost {
  build() {
    Stack() {
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Transparent)
  }
}
