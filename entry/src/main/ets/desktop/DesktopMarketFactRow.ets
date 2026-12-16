import { openExternalUrl } from 'platform';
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
  @Prop codeFamily: string = 'monospace';

  build() {
    Row({ space: 16 }) {
      Text(this.factLabel).fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .facts dt 13/20
        .fontColor($r('sys.color.font_secondary')).flexShrink(0)
      if (this.link && /^https?:\/\//i.test(this.factValue)) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Text(this.factValue).width('100%').fontSize(Fs.COMPACT).lineHeight(20) // token-exempt: WebUI .facts dd 13/20
            .wordBreak(WordBreak.BREAK_ALL).textAlign(TextAlign.End)
            .fontColor($r('sys.color.font_emphasize'))
        }.key(this.factKey).layoutWeight(1).padding(0).accessibilityText(this.factValue)
          .onClick((): void => { openExternalUrl(this.factValue); }).hoverEffect(HoverEffect.Auto)
      } else if (this.mono) {
        Row() {
          Text(this.factValue).key(this.factKey).fontSize(Fs.CAPTION).lineHeight(20) // token-exempt: WebUI .facts code 12/20
            .fontFamily(this.codeFamily).fontColor($r('sys.color.font_primary'))
            .padding({ left: 6, right: 6, top: 2, bottom: 2 }).borderRadius(Radius.XS)
            .backgroundColor($r('app.color.workspace_panel'))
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