/**
 * 手机原生界面通用构建器：空态卡、分组标题、任务页行与指标卡、默认头像和氛围背景。
 * 从 MobileShell.ets 拆出，均为不依赖页面状态的纯展示块。
 */
import { Light, RADIUS_CARD, RADIUS_TILE } from './MobileTheme';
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
export function TaskEmptyRow(icon: Resource, title: string, desc: string) {
  Row({ space: 12 }) {
    Stack({ alignContent: Alignment.Center }) {
      SymbolGlyph(icon)
        .fontSize(17)
        .fontColor([Light.TEXT_TERTIARY])
    }
    .width(36)
    .height(36)
    .borderRadius(12)
    .backgroundColor(Light.TILE_BG)
    .border({ width: 0.5, color: Light.TILE_BORDER })
    Column({ space: 2 }) {
      Text(title)
        .fontSize(13)
        .fontWeight(500)
        .fontColor(Light.TEXT)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
      Text(desc)
        .fontSize(12)
        .lineHeight(16)
        .fontColor(Light.TEXT_SECONDARY)
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
    }
    .alignItems(HorizontalAlign.Start)
    .layoutWeight(1)
  }
  .width('100%')
  .padding({ left: 12, right: 14, top: 12, bottom: 12 })
  .borderRadius(20)
  .backgroundColor(Light.SURFACE)
  .border({ width: 0.5, color: Light.BORDER })
  .shadow({ radius: 16, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 5 })
  .alignItems(VerticalAlign.Center)
}

/** 任务页顶部指标卡：图标 + 数值 + 说明，两张等宽并排。 */
@Component
export struct TaskMetricTile {
  @Prop icon: Resource = $r('sys.symbol.checkmark_circle');
  @Prop color: string = '';
  @Prop soft: string = '';
  @Prop count: number = 0;
  @Prop label: string = '';

  build() {
    Row({ space: 10 }) {
      Stack({ alignContent: Alignment.Center }) {
        SymbolGlyph(this.icon)
          .fontSize(16)
          .fontColor([this.color])
      }
      .width(34)
      .height(34)
      .borderRadius(12)
      .backgroundColor(this.soft)
      Column({ space: 1 }) {
        Text(`${this.count}`)
          .fontSize(22)
          .fontWeight(700)
          .letterSpacing(-0.3)
          .fontColor(Light.TEXT)
        Text(this.label)
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .layoutWeight(1)
    .padding({ left: 12, right: 10, top: 12, bottom: 12 })
    .borderRadius(20)
    .backgroundColor(Light.SURFACE)
    .border({ width: 0.5, color: Light.BORDER })
    .shadow({ radius: 14, color: Light.SHADOW_SOFT, offsetX: 0, offsetY: 5 })
    .alignItems(VerticalAlign.Center)
  }
}

@Builder
export function DefaultAccountAvatar(size: number) {
  Stack({ alignContent: Alignment.Center }) {
    SymbolGlyph($r('sys.symbol.person_fill'))
      .fontSize(size * 0.52)
      .fontColor([Light.AVATAR_FG])
  }
  .width(size)
  .height(size)
  .borderRadius(size / 2)
  .backgroundColor(Light.AVATAR_BG)
  .border({ width: 0.5, color: Light.TILE_BORDER })
}

/** 应用氛围背景：根页与消息页各自持有一份，消息页滑入时可完整盖住原页面，保持视觉连续。 */
@Builder
export function AmbientBackdrop() {
  Column() {
    Column()
      .width(460)
      .height(460)
      .borderRadius(230)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 230,
        colors: [[Light.CIRCLE_1, 0], [Light.CIRCLE_1_END, 1]]
      })
      .position({ x: -140, y: -150 })
    Column()
      .width(430)
      .height(430)
      .borderRadius(215)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 215,
        colors: [[Light.CIRCLE_2, 0], [Light.CIRCLE_2_END, 1]]
      })
      .position({ x: 220, y: 20 })
    Column()
      .width(420)
      .height(420)
      .borderRadius(210)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 210,
        colors: [[Light.CIRCLE_3, 0], [Light.CIRCLE_3_END, 1]]
      })
      .position({ x: 170, y: 900 })
    Column()
      .width(420)
      .height(420)
      .borderRadius(210)
      .radialGradient({
        center: ['50%', '50%'],
        radius: 210,
        colors: [[Light.CIRCLE_4, 0], [Light.CIRCLE_4_END, 1]]
      })
      .position({ x: -160, y: 1360 })
  }
  .width('100%')
  .height('100%')
  .backgroundColor(Light.BG)
  .linearGradient({
    angle: 150,
    colors: [[Light.GRAD_1, 0], [Light.GRAD_2, 0.32], [Light.GRAD_3, 0.62], [Light.GRAD_4, 1]]
  })
  .hitTestBehavior(HitTestMode.None)
}
