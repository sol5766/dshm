/**
 * DSHM 桌面卡片（ArkTS 动态卡片，2026-10-17，docs/178）。
 *
 * 显示：当前会话（标题/状态/第几步）+ 账户余额（可用时）+ 四档 token 用量**条形图**
 * （今天 / 近5小时 / 近7天 / 近30天）。数据由 FormExtensionAbility 从 card-state.json 读取
 * 并通过 formBindingData 注入（key 与下方 @LocalStorageProp 一一对应，见 ../CardState.ets）。
 *
 * 视觉（2026-12-09 P0-1 全量令牌化）：表面/文字/状态色走 `sys.color.*`
 * （随**系统**深浅自适应——卡片在桌面上，跟随系统 colorMode，与主应用外观无关）；
 * 品牌绿单点引用 `HarmonyColor.APP_ACCENT`（`#2FB98A` 散落引用就此终结）；
 * 字阶/圆角/间距走 HarmonyType 卡片档 / HarmonyRadius / HarmonySpacing。
 * 原 25 处裸值清零（见《DSHM-自定义功能界面鸿蒙化与UI统一规划-20261209》P0-1）。
 * 更新：form_config 关闭系统定时刷新（updateEnabled=false）——**只在 DSHM 主应用运行时**
 * 由 CardStateWatcher 推送更新；应用不运行 ⇒ 卡片保持最后一次数据、完全停止更新。
 */
import { HarmonyColor, HarmonyRadius, HarmonySpacing, HarmonyType } from 'appstate';

/** 用量条高度（药圆 = 高度一半，几何推导而非设计档位） */
const CARD_BAR_H: number = 6;
/** 字标色条宽度（药圆帽 = 宽度一半） */
const WORDMARK_BAR_W: number = 4;

let storage: LocalStorage = new LocalStorage();

@Entry(storage)
@Component
struct UsageCard {
  /* 首帧默认空串；真实文案由 CardState.buildCardBinding 按系统语言本地化后注入。 */
  @LocalStorageProp('sessionTitle') sessionTitle: string = '';
  @LocalStorageProp('sessionId') sessionId: string = '';
  @LocalStorageProp('sessionStateText') sessionStateText: string = '';
  /** 稳定运行态（布尔）：配色只看它，不比较展示文案（文案随语言变化）。 */
  @LocalStorageProp('sessionRunning') sessionRunning: boolean = false;
  @LocalStorageProp('sessionProgress') sessionProgress: string = '';
  @LocalStorageProp('useBalance') useBalance: boolean = false;
  @LocalStorageProp('balanceText') balanceText: string = '';
  @LocalStorageProp('usageToday') usageToday: string = '0';
  @LocalStorageProp('usage5h') usage5h: string = '0';
  @LocalStorageProp('usage7d') usage7d: string = '0';
  @LocalStorageProp('usage30d') usage30d: string = '0';
  @LocalStorageProp('updatedText') updatedText: string = '';

  /** 四档里的最大值（图表归一化基准；全 0 时按 1 防除零）。 */
  private usageMax(): number {
    return Math.max(this.usageNumber(this.usageToday), this.usageNumber(this.usage5h),
      this.usageNumber(this.usage7d), this.usageNumber(this.usage30d), 1);
  }

  /** 卡片数据跨进程是字符串；非法值按 0。 */
  private usageNumber(value: string): number {
    const n: number = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /** 条形宽度：至少 4% 保证有数据的档位可见。 */
  private barWidth(value: number): string {
    if (!Number.isFinite(value) || value <= 0) {
      return '0%';
    }
    const pct: number = Math.min(100, Math.max(4, Math.round(value / this.usageMax() * 100)));
    return pct + '%';
  }

  /** token 数压缩显示：1200 → 1.2K，2000000 → 2M（整数千/兆去掉末尾 .0）。 */
  private fmt(value: number): string {
    if (!Number.isFinite(value) || value <= 0) {
      return '0';
    }
    if (value >= 1000000) {
      return String(Number((value / 1000000).toFixed(1))) + 'M';
    }
    if (value >= 1000) {
      return String(Number((value / 1000).toFixed(1))) + 'K';
    }
    return String(Math.round(value));
  }

  @Builder
  usageBar(label: ResourceStr, value: number) {
    Row({ space: 6 }) {
      Text(label)
        .width(40)
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontColor(HarmonyColor.TEXT_SECONDARY)
      Stack({ alignContent: Alignment.Start }) {
        Row()
          .width('100%')
          .height(CARD_BAR_H)
          .borderRadius(CARD_BAR_H / 2)
          .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
        Row()
          .width(this.barWidth(value))
          .height(CARD_BAR_H)
          .borderRadius(CARD_BAR_H / 2)
          .backgroundColor(HarmonyColor.APP_ACCENT)
      }
      .layoutWeight(1)
      .height(CARD_BAR_H)
      Text(this.fmt(value))
        .width(40)
        .textAlign(TextAlign.End)
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontColor(HarmonyColor.TEXT_PRIMARY)
    }
    .width('100%')
    .height(14)
  }

  build() {
    Column({ space: 4 }) {
      Row() {
        Row()
          .width(WORDMARK_BAR_W)
          .height(14)
          .borderRadius(WORDMARK_BAR_W / 2)
          .backgroundColor(HarmonyColor.APP_ACCENT)
        Text('DSHM')
          .fontSize(HarmonyType.CARD_TITLE.size)
          .fontWeight(FontWeight.Bold)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .margin({ left: 6 })
        Blank()
        Text(this.sessionStateText.length > 0 ? this.sessionStateText : $r('app.string.platform_card_state_idle'))
          .fontSize(HarmonyType.CARD_CAPTION.size)
          .fontColor(this.sessionRunning ? HarmonyColor.CONFIRM : HarmonyColor.TEXT_SECONDARY)
          .backgroundColor(this.sessionRunning
            ? HarmonyColor.APP_ACCENT_TINT : HarmonyColor.SURFACE_TERTIARY)
          .borderRadius(HarmonyRadius.CONTROL)
          .padding({ left: 6, right: 6, top: 1, bottom: 1 })
      }
      .width('100%')

      Row({ space: 6 }) {
        Text(this.sessionTitle.length > 0 ? this.sessionTitle : $r('app.string.platform_card_no_session'))
          .fontSize(HarmonyType.CARD_BODY.size)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        if (this.sessionProgress.length > 0) {
          Text(this.sessionProgress)
            .fontSize(HarmonyType.CARD_MICRO.size)
            .fontColor(HarmonyColor.CONFIRM)
        }
      }
      .width('100%')

      if (this.useBalance) {
        Text(this.balanceText)
          .fontSize(HarmonyType.CARD_BODY.size)
          .fontWeight(FontWeight.Medium)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }

      /* R16（F11）：与 CardState 注释口径一致——有余额显示余额；余额取不到才显示 token 用量。 */
      if (!this.useBalance) {
        Divider().color(HarmonyColor.DIVIDER)

        this.usageBar($r('app.string.platform_card_today'), this.usageNumber(this.usageToday))
        this.usageBar($r('app.string.platform_card_5h'), this.usageNumber(this.usage5h))
        this.usageBar($r('app.string.platform_card_7d'), this.usageNumber(this.usage7d))
        this.usageBar($r('app.string.platform_card_30d'), this.usageNumber(this.usage30d))
      }

      Text(this.updatedText.length > 0 ? this.updatedText : $r('app.string.platform_card_waiting'))
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontColor(HarmonyColor.TEXT_TERTIARY)
        .width('100%')
    }
    .width('100%')
    .height('100%')
    .padding(HarmonySpacing.CONTAINER)
    .borderRadius(HarmonyRadius.PANEL)
    .backgroundColor(HarmonyColor.SURFACE_RAISED)
    .onClick(() => {
      postCardAction(this, {
        action: 'router',
        abilityName: 'EntryAbility',
        params: {
          dshAction: 'open-session',
          dshSessionId: this.sessionId,
          dshTitle: this.sessionTitle.length > 0 ? this.sessionTitle : 'DSHM'
        }
      });
    })
  }
}
