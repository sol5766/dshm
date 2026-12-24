import { LengthMetrics } from '@kit.ArkUI';
import { openExternalUrl } from 'platform';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

/**
 * 市场确认弹层与详情页共用的事实行。WebUI 真源：
 * `dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:324-357`
 * `.facts div{align-items:center;justify-content:space-between;gap:16px;min-height:44px;padding:8px 2px;
 * border-bottom:0.5px solid border-l2}`、`dt{flex:none;13/20;label-secondary}`、`dd{min-width:0;13/20;
 * text-align:end;overflow-wrap:anywhere}`、`code{padding:2px 6px;border-radius:4px;background:bg-module-platform;
 * font-family:code;font-size:12px}`。
 */
@Component
export struct DesktopMarketFactRow {
  @Prop factLabel: ResourceStr = '';
  @Prop factValue: string = '';
  @Prop factKey: string = '';
  @Prop link: boolean = false;
  @Prop mono: boolean = false;
  /** 链接值后的等宽代码后缀（WebUI `entry.repository.directory` 的 `<code>`，见 DiscoverSection.tsx:308-309）。 */
  @Prop linkCode: string = '';
  @Prop codeFamily: string = 'monospace';
  @State private linkHovered: boolean = false;

  build() {
    Row({ space: 16 }) {
      Text(this.factLabel).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .facts dt 13/20
        .fontColor($r('sys.color.font_secondary')).flexShrink(0)
      if (this.link && /^https?:\/\//i.test(this.factValue)) {
        // WebUI `.facts dd`：链接 + 可选 `<code>directory</code>` 同一 dd 内右对齐，可换行。
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End, alignItems: ItemAlign.Center,
          space: { main: LengthMetrics.vp(4), cross: LengthMetrics.vp(2) } }) {
          // WebUI `DiscoverSection.module.css:456-466` `.link{color:var(--dsw-alias-link);text-decoration:none}
          // .link:hover{text-decoration:underline}`：link = state-business-primary（#4176E6/#7AAAFF），hover 仅下划线不铺底。
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Text(this.factValue).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .facts dd 13/20
              .wordBreak(WordBreak.BREAK_ALL).textAlign(TextAlign.End)
              .fontColor($r('app.color.desktop_state_business_primary'))
              .decoration({ type: this.linkHovered ? TextDecorationType.Underline : TextDecorationType.None })
              .constraintSize({ maxWidth: '100%' })
          }.key(this.factKey).padding(0).backgroundColor(Color.Transparent).accessibilityText(this.factValue)
            .focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { openExternalUrl(this.factValue); })
            .onHover((hovered: boolean): void => { this.linkHovered = hovered; })
            .hoverEffect(HoverEffect.None)
          if (this.linkCode) {
            Text(this.linkCode).key(this.factKey + 'Code').fontSize(Fs.CAPTION).lineHeight(20) // token-exempt: WebUI .facts code 12/20
              .fontFamily(this.codeFamily).fontColor($r('sys.color.font_primary'))
              .padding({ left: 6, right: 6, top: 2, bottom: 2 }).borderRadius(DESKTOP_RADIUS_XS)
              .backgroundColor($r('app.color.composer_selector_fill'))
              .constraintSize({ maxWidth: '100%' }).wordBreak(WordBreak.BREAK_ALL)
              .copyOption(CopyOptions.LocalDevice)
          }
        }.layoutWeight(1)
      } else if (this.mono) {
        Row() {
          Text(this.factValue).key(this.factKey).fontSize(Fs.CAPTION).lineHeight(20) // token-exempt: WebUI .facts code 12/20
            .fontFamily(this.codeFamily).fontColor($r('sys.color.font_primary'))
            .padding({ left: 6, right: 6, top: 2, bottom: 2 }).borderRadius(Radius.XS)
            .backgroundColor($r('app.color.composer_selector_fill'))
            .constraintSize({ maxWidth: '100%' }).wordBreak(WordBreak.BREAK_ALL)
            .copyOption(CopyOptions.LocalDevice)
        }.layoutWeight(1).justifyContent(FlexAlign.End)
      } else {
        Text(this.factValue).key(this.factKey).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .facts dd 13/20
          .layoutWeight(1).textAlign(TextAlign.End).wordBreak(WordBreak.BREAK_ALL)
          .copyOption(CopyOptions.LocalDevice)
      }
    }.width('100%').constraintSize({ minHeight: 44 })
      .padding({ left: 2, right: 2, top: 8, bottom: 8 }).alignItems(VerticalAlign.Center)
      .justifyContent(FlexAlign.SpaceBetween)
      .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })
  }
}