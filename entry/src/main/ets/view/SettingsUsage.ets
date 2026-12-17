/**
 * 设置 · 用量统计（docs/178 配套）：把桌面卡片用的同一份
 * `<filesDir>/dsh/home/card-state.json` 里的四档 token 用量显示在应用内。
 *
 * 为什么读文件而不是再发 RPC：卡片的数据源就是宿主写出的这份文件（Host 已按
 * session/event 的 assistant/message.usage 聚合好 today/last5h/last7d/last30d），
 * 应用内再走一条 RPC 只会多一条需要维护的通道。刷新按钮只重读文件，不发网络请求。
 */
import { common } from '@kit.AbilityKit';
import { KeyCode } from '@kit.InputKit';
import { Fs, Radius, Sp } from 'appstate';
import { CardState, emptyCardState, readCardState } from '../form/CardState';
import { desktopFocusBox } from '../desktop/DesktopFocus';

/** token 数压缩显示：1200 → 1.2K，2000000 → 2M（整数千/兆去掉末尾 .0）。 */
function fmtTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) {
    return '0';
  }
  if (n >= 1000000) {
    return String(Number((n / 1000000).toFixed(1))) + 'M';
  }
  if (n >= 1000) {
    return String(Number((n / 1000).toFixed(1))) + 'K';
  }
  return String(Math.round(n));
}

@Component
export struct SettingsUsage {
  @State state: CardState = emptyCardState();

  aboutToAppear(): void {
    this.load();
  }

  private load(): void {
    try {
      const ctx = getContext() as common.UIAbilityContext;
      this.state = readCardState(ctx.filesDir);
    } catch (e) {
      this.state = emptyCardState();
    }
  }

  @Builder
  private usageRow(label: Resource, value: number) {
    Row() {
      Text(label)
        .fontSize(Fs.BODY)
        .fontColor($r('sys.color.font_primary'))
      Blank()
      Text(fmtTokens(value) + ' tokens')
        .fontSize(Fs.BODY)
        .fontColor($r('sys.color.font_secondary'))
    }
    .width('100%')
    .padding({ top: Sp.XS, bottom: Sp.XS })
  }

  build() {
    Column({ space: Sp.XS }) {
      Row() {
        Text($r('app.string.desktop_usage_title'))
          .fontSize(Fs.BODY)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('sys.color.font_primary'))
        Blank()
        Text($r('app.string.desktop_usage_refresh'))
          .key('desktopUsageRefresh')
          .fontSize(Fs.CAPTION)
          .fontColor($r('app.color.desktop_state_business_primary'))
          .onClick((): void => this.load())
          .focusable(true)
          .focusBox(desktopFocusBox())
          .focusOnTouch(false)
          .accessibilityRole(AccessibilityRoleType.BUTTON)
          .accessibilityText($r('app.string.desktop_usage_refresh'))
          .onKeyEvent((event: KeyEvent): boolean => {
            if (event.type === KeyType.Down &&
              (event.keyCode === KeyCode.KEYCODE_ENTER || event.keyCode === KeyCode.KEYCODE_SPACE)) {
              this.load();
              return true;
            }
            return false;
          })
      }
      .width('100%')

      Text($r('app.string.desktop_usage_description'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      this.usageRow($r('app.string.desktop_usage_today'), this.state.usage.today)
      this.usageRow($r('app.string.desktop_usage_last5h'), this.state.usage.last5h)
      this.usageRow($r('app.string.desktop_usage_last7d'), this.state.usage.last7d)
      this.usageRow($r('app.string.desktop_usage_last30d'), this.state.usage.last30d)
    }
    .width('100%')
    .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.comp_background_list_card'))
  }
}
