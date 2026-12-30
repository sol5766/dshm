/**
 * 手机原生界面通用构建器：空态卡、分组标题、默认头像和氛围背景。
 * 从 MobileShell.ets 拆出，均为不依赖页面状态的纯展示块。
 */
import { isNativeDark, Light, RADIUS_CARD, RADIUS_TILE } from './MobileTheme';
import { WebUiGlyph, WebUiIcon } from './WebUiIcon';

@Builder
export function SectionTitle(title: string, hint: string) {
  Row({ space: 8 }) {
    Text(title)
      .fontSize(13)
      .fontWeight(600)
      .letterSpacing(0.6)
      .fontColor(Light.TEXT_SECONDARY)
      .layoutWeight(1)
    if (hint.length > 0) {
      Text(hint)
        .fontSize(12)
        .fontWeight(500)
        .fontColor(Light.TEXT_SECONDARY)
    }
  }
  .width('100%')
  .padding({ left: 4, right: 4 })
}

@Builder
export function EmptyCard(icon: Resource, title: string, desc: string) {
  Column({ space: 12 }) {
    Stack({ alignContent: Alignment.Center }) {
      SymbolGlyph(icon)
        .fontSize(23)
        .fontColor([Light.ICON])
    }
    .width(50)
    .height(50)
    .borderRadius(RADIUS_TILE)
    .backgroundColor(Light.TILE_BG)
    .border({ width: 0.5, color: Light.TILE_BORDER })
    Text(title)
      .fontSize(15)
      .fontWeight(500)
      .letterSpacing(0.1)
      .fontColor(Light.TEXT)
    Text(desc)
      .fontSize(12)
      .fontColor(Light.TEXT_SECONDARY)
      .textAlign(TextAlign.Center)
      .lineHeight(19)
  }
  .width('100%')
  .padding({ left: 24, right: 24, top: 28, bottom: 28 })
  .borderRadius(RADIUS_CARD)
  .backgroundColor(Light.SURFACE)
  .border({ width: 0.5, color: Light.BORDER })
  .alignItems(HorizontalAlign.Center)
}

@Builder
export function WebEmptyCard(glyph: WebUiGlyph, title: string, desc: string) {
  Column({ space: 12 }) {
    Stack({ alignContent: Alignment.Center }) {
      WebUiIcon({ glyph: glyph, iconSize: 24, color: Light.ICON, strokeWidth: 1.15 })
    }
    .width(50)
    .height(50)
    .borderRadius(RADIUS_TILE)
    .backgroundColor(Light.TILE_BG)
    .border({ width: 0.5, color: Light.TILE_BORDER })
    Text(title)
      .fontSize(15)
      .fontWeight(500)
      .letterSpacing(0.1)
      .fontColor(Light.TEXT)
    Text(desc)
      .fontSize(12)
      .fontColor(Light.TEXT_SECONDARY)
      .textAlign(TextAlign.Center)
      .lineHeight(19)
  }
  .width('100%')
  .padding({ left: 24, right: 24, top: 28, bottom: 28 })
  .borderRadius(RADIUS_CARD)
  .backgroundColor(Light.SURFACE)
  .border({ width: 0.5, color: Light.BORDER })
  .alignItems(HorizontalAlign.Center)
}

@Builder
export function DefaultAccountAvatar(size: number) {
  Image(isNativeDark() ? $r('app.media.ic_user_portrait_dark') : $r('app.media.ic_user_portrait'))
    .width(size)
    .height(size)
    .objectFit(ImageFit.Cover)
    .borderRadius(size / 2)
    .clip(true)
}

/** 应用氛围背景：铺满含状态栏与手势条的整块窗口，随明暗主题响应式重绘。 */
@Builder
export function AmbientBackdrop(dark: boolean = false) {
  Column() {
    Column()
      .width(460)
      .height(460)
      .borderRadius(230)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 230,
        colors: [[dark ? '#1E3E7DFF' : Light.CIRCLE_1, 0], [dark ? '#003E7DFF' : Light.CIRCLE_1_END, 1]]
      })
      .position({ x: -140, y: -150 })
    Column()
      .width(430)
      .height(430)
      .borderRadius(215)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 215,
        colors: [[dark ? '#14A78BFA' : Light.CIRCLE_2, 0], [dark ? '#00A78BFA' : Light.CIRCLE_2_END, 1]]
      })
      .position({ x: 220, y: 20 })
    Column()
      .width(420)
      .height(420)
      .borderRadius(210)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 210,
        colors: [[dark ? '#1200A3FF' : Light.CIRCLE_3, 0], [dark ? '#0000A3FF' : Light.CIRCLE_3_END, 1]]
      })
      .position({ x: 170, y: 900 })
    Column()
      .width(420)
      .height(420)
      .borderRadius(210)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 210,
        colors: [[dark ? '#10FF9A76' : Light.CIRCLE_4, 0], [dark ? '#00FF9A76' : Light.CIRCLE_4_END, 1]]
      })
      .position({ x: -160, y: 1360 })
  }
  .width(LayoutPolicy.matchParent)
  .height(LayoutPolicy.matchParent)
  .backgroundColor(dark ? '#000000' : Light.BG)
  .linearGradient({
    angle: 150,
    colors: [
      [dark ? '#000000' : Light.GRAD_1, 0],
      [dark ? '#000000' : Light.GRAD_2, 0.32],
      [dark ? '#000000' : Light.GRAD_3, 0.62],
      [dark ? '#000000' : Light.GRAD_4, 1]
    ]
  })
  .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  .hitTestBehavior(HitTestMode.None)
}
