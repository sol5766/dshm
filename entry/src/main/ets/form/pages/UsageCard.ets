/**
 * DSHM 桌面卡片（ArkTS 动态卡片，2026-10-17，docs/178）。
 *
 * 内容：当前会话（标题/状态/轮次/步数）+ 账户余额 + 四档 Token 用量。
 * 数据由 FormExtensionAbility 从 card-state.json 读取并通过 formBindingData 注入
 * （key 与下方 @LocalStorageProp 一一对应，见 ../CardState.ets）。
 *
 * 视觉（2026-12-21 服务卡片重构）：
 *  · 接入沉浸光感（API 26 uiMaterial.ImmersiveMaterial）：外层卡片用 REGULAR 材质 +
 *    交互光感；API<26 或不支持沉浸材质的设备退回 sys.color 表面色，绝不因装饰能力缺席而失效。
 *  · 4×4 大卡重排为「会话 Hero + 余额/今日指标 + 四档柱状图」三层信息结构，不再把 2×2 的
 *    四行细条直接放大；2×4 走左右双栏，2×2 保持高密度摘要。
 *  · 表面/文字/状态色走 `sys.color.*`（随系统深浅自适应）；品牌绿单点引用
 *    `HarmonyColor.APP_ACCENT`；字阶/圆角/间距走本地 HarmonyType / HarmonyRadius / HarmonySpacing。
 *  · 更新（2026-12-21）：form_config 开启系统周期刷新（updateEnabled=true / updateDuration=1，
 *    即 30 分钟一档）并支持 2×2 / 2×4 / 4×4；主应用存活时仍由 CardStateWatcher 以 5s 频率即时推送，
 *    应用不运行时由 FormExtension.onUpdateForm 按系统周期回读 card-state.json。
 *
 * 【卡片专用令牌子集（2026-12-16，修复三端卡片失效）】本页面运行在独立的 Form 卡片
 * 进程，**不能 import appstate/platform**——appstate → HarmonyTheme → platform 桶导出会把
 * 整张平台能力图（NotificationCenter/WindowChrome/FloatingBallService/SecretStore/…）
 * 拖进 `ets/widgets.abc`（实测 1.43MB、95 处 platform 模块路径），三端同一份卡片代码一起失效。
 * 故此处内联最小令牌子集：数值与 `appstate/src/main/ets/ui/HarmonyTheme.ets`、
 * `platform/src/main/ets/ui/Tokens.ets` 同源，改主仓令牌时同步这里；
 * 门禁 `tools/check-usage-card.mjs` 禁止本文件再 import appstate/platform。
 */
import { uiMaterial } from '@kit.ArkUI';
import { buildCardMaterial } from '../../system/CardMaterial';

interface CardTypeRole {
  size: number;
  lineHeight: number;
  weight: number;
}

class HarmonyColor {
  static readonly TEXT_PRIMARY: Resource = $r('sys.color.font_primary');
  static readonly TEXT_SECONDARY: Resource = $r('sys.color.font_secondary');
  static readonly TEXT_TERTIARY: Resource = $r('sys.color.font_tertiary');
  static readonly SURFACE_RAISED: Resource = $r('sys.color.background_secondary');
  static readonly SURFACE_TERTIARY: Resource = $r('sys.color.comp_background_tertiary');
  static readonly DIVIDER: Resource = $r('sys.color.comp_divider');
  static readonly CONFIRM: Resource = $r('sys.color.confirm');
  static readonly APP_ACCENT: string = '#FF2FB98A';
  static readonly APP_ACCENT_LIGHT: string = '#FF7BD9B8';
  static readonly APP_ACCENT_MUTED: string = '#992FB98A';
  static readonly APP_ACCENT_TINT: string = '#262FB98A';
  static readonly APP_ACCENT_SOFT: string = '#142FB98A';
  static readonly ON_ACCENT: string = '#FFFFFFFF';
  static readonly LIGHT_EFFECT: string = '#33FFFFFF';
}

class HarmonyRadius {
  static readonly CONTROL: number = 8;
  static readonly TILE: number = 12;
  static readonly PANEL: number = 16;
}

class HarmonySpacing {
  static readonly CONTAINER: number = 12;
  static readonly CONTAINER_LARGE: number = 14;
}

class HarmonyType {
  static readonly CARD_MICRO: CardTypeRole = { size: 9, lineHeight: 9 * 1.3, weight: 400 };
  static readonly CARD_CAPTION: CardTypeRole = { size: 10, lineHeight: 10 * 1.3, weight: 500 };
  static readonly CARD_BODY: CardTypeRole = { size: 12, lineHeight: 12 * 1.5, weight: 400 };
  static readonly CARD_TITLE: CardTypeRole = { size: 13, lineHeight: 13 * 1.3, weight: 600 };
  static readonly CARD_WORDMARK: CardTypeRole = { size: 14, lineHeight: 14 * 1.3, weight: 700 };
  static readonly CARD_WORDMARK_LARGE: CardTypeRole = { size: 16, lineHeight: 16 * 1.3, weight: 700 };
  static readonly CARD_HERO: CardTypeRole = { size: 17, lineHeight: 17 * 1.3, weight: 600 };
  static readonly CARD_METRIC: CardTypeRole = { size: 22, lineHeight: 22 * 1.15, weight: 700 };
  static readonly CARD_METRIC_SMALL: CardTypeRole = { size: 16, lineHeight: 16 * 1.25, weight: 700 };
}

/** 图表条圆角（药圆 = 高度一半的几何推导，避免每个条位散落裸圆角） */
const CARD_BAR_RADIUS: number = 4;
/** 状态圆点直径 */
const DOT_SIZE: number = 6;

let storage: LocalStorage = new LocalStorage();

@Entry(storage)
@Component
struct UsageCard {
  /* 首帧默认空串；真实文案由 CardState.buildCardBinding 按系统语言本地化后注入。 */
  @LocalStorageProp('sessionTitle') sessionTitle: string = '';
  @LocalStorageProp('sessionId') sessionId: string = '';
  @LocalStorageProp('sessionState') sessionState: string = 'idle';
  @LocalStorageProp('sessionStateText') sessionStateText: string = '';
  /** 稳定运行态（布尔）：配色只看它，不比较展示文案（文案随语言变化）。 */
  @LocalStorageProp('sessionRunning') sessionRunning: boolean = false;
  @LocalStorageProp('sessionProgress') sessionProgress: string = '';
  @LocalStorageProp('sessionTurnText') sessionTurnText: string = '';
  @LocalStorageProp('useBalance') useBalance: boolean = false;
  @LocalStorageProp('balanceValue') balanceValue: string = '';
  /** 兼容旧绑定（2×2 旧字段仍是「余额 xxx」前缀），有 balanceValue 时优先用新字段。 */
  @LocalStorageProp('balanceText') balanceText: string = '';
  @LocalStorageProp('usageToday') usageToday: string = '0';
  @LocalStorageProp('usage5h') usage5h: string = '0';
  @LocalStorageProp('usage7d') usage7d: string = '0';
  @LocalStorageProp('usage30d') usage30d: string = '0';
  @LocalStorageProp('updatedText') updatedText: string = '';
  /** 尺寸档：2=2×2 / 3=2×4 / 4=4×4（FormExtension 在 onAddForm/onUpdateForm 注入）。 */
  @LocalStorageProp('formDimension') formDimension: string = '2';
  /** 材质只构造一次（参数稳定；API<26 为 undefined）。 */
  private readonly cardMaterial: uiMaterial.Material | undefined = buildCardMaterial();

  private isLarge(): boolean {
    return this.formDimension === '4' || this.formDimension === '4*4';
  }

  private isWide(): boolean {
    return this.formDimension === '3' || this.formDimension === '2*4';
  }

  private isRunning(): boolean {
    return this.sessionRunning || this.sessionState === 'running';
  }

  private isDone(): boolean {
    return this.sessionState === 'done';
  }

  private cardPadding(): number {
    return this.isLarge() ? HarmonySpacing.CONTAINER_LARGE : HarmonySpacing.CONTAINER;
  }

  /** 四档里的最大值（柱状图归一化基准；全 0 时按 1 防除零）。 */
  private usageMax(): number {
    return Math.max(this.usageNumber(this.usageToday), this.usageNumber(this.usage5h),
      this.usageNumber(this.usage7d), this.usageNumber(this.usage30d), 1);
  }

  /** 卡片数据跨进程是字符串；非法值按 0。 */
  private usageNumber(value: string): number {
    const n: number = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /** 柱高：0 必须是 0（不能伪装成有数据），正数至少 4px 保证可见。 */
  private barHeight(value: number, fullHeight: number): number {
    if (!Number.isFinite(value) || value <= 0) {
      return 0;
    }
    const max: number = this.usageMax();
    if (max <= 0) {
      return 0;
    }
    return Math.max(4, Math.round(value / max * fullHeight));
  }

  /** Token 数压缩显示：1234 → 1.2K，123456 → 123K，1234567 → 1.2M。 */
  private fmt(value: number): string {
    if (!Number.isFinite(value) || value <= 0) {
      return '0';
    }
    if (value >= 1000000000) {
      return this.compactDecimal(value / 1000000000) + 'B';
    }
    if (value >= 1000000) {
      return this.compactDecimal(value / 1000000) + 'M';
    }
    if (value >= 1000) {
      return this.compactDecimal(value / 1000) + 'K';
    }
    return String(Math.round(value));
  }

  private compactDecimal(value: number): string {
    if (value >= 10) {
      return String(Math.round(value));
    }
    return String(Math.round(value * 10) / 10);
  }

  private balanceLabel(): string {
    if (this.balanceValue.length > 0) {
      return this.balanceValue;
    }
    if (this.balanceText.indexOf('余额 ') === 0) {
      return this.balanceText.substring(3);
    }
    return this.balanceText.length > 0 ? this.balanceText : '—';
  }

  private balanceFontSize(): number {
    return this.balanceLabel().length > 12
      ? HarmonyType.CARD_METRIC_SMALL.size : HarmonyType.CARD_METRIC.size;
  }

  private progressSummary(): string {
    let out: string = '';
    if (this.sessionTurnText.length > 0) {
      out = this.sessionTurnText;
    }
    if (this.sessionProgress.length > 0) {
      out = out.length > 0 ? out + ' · ' + this.sessionProgress : this.sessionProgress;
    }
    return out;
  }

  private stateAccentColor(): ResourceColor {
    if (this.isRunning()) {
      return HarmonyColor.APP_ACCENT;
    }
    if (this.isDone()) {
      return HarmonyColor.CONFIRM;
    }
    return HarmonyColor.TEXT_TERTIARY;
  }

  private stateTextColor(): ResourceColor {
    if (this.isRunning()) {
      return HarmonyColor.APP_ACCENT;
    }
    if (this.isDone()) {
      return HarmonyColor.CONFIRM;
    }
    return HarmonyColor.TEXT_SECONDARY;
  }

  private statePillColor(): ResourceColor {
    if (this.isRunning()) {
      return HarmonyColor.APP_ACCENT_TINT;
    }
    return HarmonyColor.SURFACE_TERTIARY;
  }

  @Builder
  headerRow() {
    Row({ space: 6 }) {
      Text('D')
        .width(this.isLarge() ? 26 : 20)
        .height(this.isLarge() ? 26 : 20)
        .fontSize(this.isLarge() ? HarmonyType.CARD_WORDMARK.size : HarmonyType.CARD_BODY.size)
        .fontWeight(FontWeight.Bold)
        .fontColor(HarmonyColor.ON_ACCENT)
        .textAlign(TextAlign.Center)
        .borderRadius(HarmonyRadius.CONTROL)
        .backgroundColor(HarmonyColor.APP_ACCENT)
      Text('DSHM')
        .fontSize(this.isLarge() ? HarmonyType.CARD_WORDMARK_LARGE.size : HarmonyType.CARD_WORDMARK.size)
        .fontWeight(FontWeight.Bold)
        .fontColor(HarmonyColor.TEXT_PRIMARY)
      Blank()
      this.statePill()
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  statePill() {
    Row({ space: 4 }) {
      Row()
        .width(DOT_SIZE)
        .height(DOT_SIZE)
        .borderRadius(DOT_SIZE / 2)
        .backgroundColor(this.stateAccentColor())
      Text(this.sessionStateText)
        .fontSize(HarmonyType.CARD_CAPTION.size)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.stateTextColor())
        .maxLines(1)
    }
    .padding({ left: 7, right: 7, top: 2, bottom: 2 })
    .borderRadius(HarmonyRadius.CONTROL)
    .backgroundColor(this.statePillColor())
  }

  /** 4×4 会话 Hero：状态/进度 + 两行标题 + 打开提示。 */
  @Builder
  largeHero() {
    Column({ space: 5 }) {
      Row({ space: 5 }) {
        Row()
          .width(DOT_SIZE)
          .height(DOT_SIZE)
          .borderRadius(DOT_SIZE / 2)
          .backgroundColor(this.stateAccentColor())
        Text(this.sessionStateText.length > 0 ? this.sessionStateText : $r('app.string.platform_card_state_idle'))
          .fontSize(HarmonyType.CARD_CAPTION.size)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.stateTextColor())
          .maxLines(1)
        if (this.progressSummary().length > 0) {
          Text(this.progressSummary())
            .fontSize(HarmonyType.CARD_MICRO.size)
            .fontColor(HarmonyColor.TEXT_SECONDARY)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        } else {
          Blank()
        }
        Text('打开 ›')
          .fontSize(HarmonyType.CARD_MICRO.size)
          .fontWeight(FontWeight.Medium)
          .fontColor(HarmonyColor.APP_ACCENT)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text(this.sessionTitle)
        .fontSize(HarmonyType.CARD_HERO.size)
        .lineHeight(HarmonyType.CARD_HERO.lineHeight)
        .fontWeight(FontWeight.Medium)
        .fontColor(HarmonyColor.TEXT_PRIMARY)
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 11, right: 11, top: 9, bottom: 9 })
    .borderRadius(HarmonyRadius.TILE)
    .backgroundColor(this.isRunning() ? HarmonyColor.APP_ACCENT_TINT : HarmonyColor.SURFACE_TERTIARY)
  }

  @Builder
  metricTile(label: string, value: string, valueColor: ResourceColor, valueSize: number) {
    Column({ space: 2 }) {
      Text(label)
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontColor(HarmonyColor.TEXT_SECONDARY)
        .maxLines(1)
        .width('100%')
      Text(value)
        .fontSize(valueSize)
        .fontWeight(FontWeight.Bold)
        .fontColor(valueColor)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
        .letterSpacing(-0.2)
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 11, right: 11, top: 8, bottom: 8 })
    .borderRadius(HarmonyRadius.TILE)
    .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
  }

  /** 4×4 指标行：余额（按需）+ 今日 Token（品牌色主指标）。 */
  @Builder
  metricRow() {
    Row({ space: 6 }) {
      this.metricTile('账户余额', this.useBalance ? this.balanceLabel() : '—',
        this.useBalance ? HarmonyColor.TEXT_PRIMARY : HarmonyColor.TEXT_TERTIARY,
        this.balanceFontSize())
      this.metricTile('今日 Token', this.fmt(this.usageNumber(this.usageToday)),
        HarmonyColor.APP_ACCENT, HarmonyType.CARD_METRIC.size)
    }
    .width('100%')
  }

  /** 四档 Token 竖直柱状图（参考本地 HagPie 用量柱状图：轨道 + 品牌渐变 + 数值/标签）。 */
  @Builder
  usageColumn(label: string, raw: string, barHeight: number, highlight: boolean) {
    Column({ space: 3 }) {
      Stack({ alignContent: Alignment.Bottom }) {
        Column()
          .width('100%')
          .height(barHeight)
          .borderRadius(CARD_BAR_RADIUS)
          .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
        Column()
          .width('100%')
          .height(this.barHeight(this.usageNumber(raw), barHeight))
          .borderRadius(CARD_BAR_RADIUS)
          .linearGradient({
            angle: 180,
            colors: highlight
              ? [[HarmonyColor.APP_ACCENT_LIGHT, 0], [HarmonyColor.APP_ACCENT, 1]]
              : [[HarmonyColor.APP_ACCENT_LIGHT, 0], [HarmonyColor.APP_ACCENT_MUTED, 1]]
          })
      }
      .width('100%')
      .height(barHeight)
      Text(this.fmt(this.usageNumber(raw)))
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontWeight(FontWeight.Medium)
        .fontColor(highlight ? HarmonyColor.TEXT_PRIMARY : HarmonyColor.TEXT_SECONDARY)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
        .textAlign(TextAlign.Center)
      Text(label)
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontColor(HarmonyColor.TEXT_TERTIARY)
        .maxLines(1)
        .width('100%')
        .textAlign(TextAlign.Center)
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  usageChart(barHeight: number, withHeader: boolean) {
    Column({ space: 4 }) {
      if (withHeader) {
        Row() {
          Text('Token 用量')
            .fontSize(HarmonyType.CARD_CAPTION.size)
            .fontWeight(FontWeight.Medium)
            .fontColor(HarmonyColor.TEXT_SECONDARY)
            .maxLines(1)
          Blank()
          Text(this.updatedText)
            .fontSize(HarmonyType.CARD_MICRO.size)
            .fontColor(HarmonyColor.TEXT_TERTIARY)
            .maxLines(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
      }
      Row({ space: 5 }) {
        this.usageColumn('今日', this.usageToday, barHeight, true)
        this.usageColumn('5h', this.usage5h, barHeight, false)
        this.usageColumn('7天', this.usage7d, barHeight, false)
        this.usageColumn('30天', this.usage30d, barHeight, false)
      }
      .width('100%')
    }
    .width('100%')
  }

  @Builder
  compactMetaRow() {
    Row({ space: 6 }) {
      if (this.useBalance) {
        Text(this.balanceLabel())
          .fontSize(HarmonyType.CARD_BODY.size)
          .fontWeight(FontWeight.Medium)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
      } else {
        Text('今日 ' + this.fmt(this.usageNumber(this.usageToday)))
          .fontSize(HarmonyType.CARD_BODY.size)
          .fontWeight(FontWeight.Medium)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
      }
      Text('›')
        .fontSize(HarmonyType.CARD_BODY.size)
        .fontWeight(FontWeight.Medium)
        .fontColor(HarmonyColor.APP_ACCENT)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  compactContent() {
    Column({ space: 4 }) {
      this.headerRow()
      Row({ space: 6 }) {
        Text(this.sessionTitle.length > 0 ? this.sessionTitle : $r('app.string.platform_card_no_session'))
          .fontSize(HarmonyType.CARD_TITLE.size)
          .fontWeight(FontWeight.Medium)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        if (this.sessionProgress.length > 0) {
          Text(this.sessionProgress)
            .fontSize(HarmonyType.CARD_MICRO.size)
            .fontColor(HarmonyColor.APP_ACCENT)
            .maxLines(1)
        }
      }
      .width('100%')
      this.compactMetaRow()
      this.usageChart(22, false)
      Text(this.updatedText.length > 0 ? this.updatedText : $r('app.string.platform_card_waiting'))
        .fontSize(HarmonyType.CARD_MICRO.size)
        .fontColor(HarmonyColor.TEXT_TERTIARY)
        .width('100%')
        .textAlign(TextAlign.End)
    }
    .width('100%')
    .height('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  wideContent() {
    Row({ space: 12 }) {
      Column({ space: 5 }) {
        this.headerRow()
        Text(this.sessionTitle)
          .fontSize(HarmonyType.CARD_TITLE.size)
          .lineHeight(HarmonyType.CARD_TITLE.lineHeight)
          .fontWeight(FontWeight.Medium)
          .fontColor(HarmonyColor.TEXT_PRIMARY)
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
        if (this.progressSummary().length > 0) {
          Text(this.progressSummary())
            .fontSize(HarmonyType.CARD_MICRO.size)
            .fontColor(HarmonyColor.APP_ACCENT)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
        }
        this.compactMetaRow()
      }
      .layoutWeight(1)
      .height('100%')
      .alignItems(HorizontalAlign.Start)
      .justifyContent(FlexAlign.Center)

      Column({ space: 4 }) {
        this.usageChart(24, true)
      }
      .layoutWeight(1)
      .height('100%')
      .justifyContent(FlexAlign.Center)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  largeContent() {
    Column({ space: 6 }) {
      this.headerRow()
      this.largeHero()
      this.metricRow()
      this.usageChart(32, true)
    }
    .width('100%')
    .height('100%')
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      if (this.isLarge()) {
        this.largeContent()
      } else if (this.isWide()) {
        this.wideContent()
      } else {
        this.compactContent()
      }
    }
    .width('100%')
    .height('100%')
    .padding(this.cardPadding())
    .borderRadius(HarmonyRadius.PANEL)
    /*
     * 先写表面色再挂材质：按 SDK 口径，材质在支持设备上会覆盖 backgroundColor
     * （高/中算力清为透明、低算力用材质自带底色）；不支持或未生效时保留表面色兜底，
     * 避免「材质没生效 + 透明底」导致卡片内容失去可读性。
     */
    .backgroundColor(HarmonyColor.SURFACE_RAISED)
    .systemMaterial(this.cardMaterial)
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
