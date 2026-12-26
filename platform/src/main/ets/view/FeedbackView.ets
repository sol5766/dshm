/**
 * DSHM 问题反馈原生面板（三端共用，由系统 Sheet 承载，视觉对齐「设备与连接」原生 Sheet）。
 *
 * 面板只做两件事：
 *   1. 由宿主在本机抓取脱敏日志（版本 / 系统信息 / 环境与工具 / 插件情况 / 最近日志）；
 *   2. 打开飞书反馈表单，由用户自行填写问题描述、设备机型、系统版本并上传日志文件。
 */
import { common } from '@kit.AbilityKit';
import { LengthMetrics } from '@kit.ArkUI';
import { Fs, Radius, Sp, Sz } from '../ui/Tokens';
import { copyText } from '../system/Clipboard';
import { openExternalUrl } from '../system/OpenLink';
import {
  emptyFeedbackPreview,
  FeedbackControllerApi,
  FeedbackReportPreview
} from '../feedback/FeedbackTypes';

@Component
export struct FeedbackView {
  controller: FeedbackControllerApi | undefined = undefined;
  /** 底部半模态形态：顶部自画拖拽指示条，与 AboutPanel 一致。 */
  @Prop dragHandle: boolean = false;
  /** Sheet 材质不可用时的实底兜底。 */
  @Prop solidSurface: boolean = false;
  /** 当前 Sheet 实际显示深浅（由调用方按系统外观 / WithTheme 传入），材质与文字取同一侧。 */
  @Prop themeDark: boolean = false;
  showClose: boolean = true;
  onClose: () => void = (): void => {};

  @State private preview: FeedbackReportPreview = emptyFeedbackPreview();
  @State private capturing: boolean = false;
  @State private notice: string = '';
  @State private noticeOk: boolean = true;

  aboutToAppear(): void {
    void this.captureLogs();
  }

  private async captureLogs(): Promise<void> {
    const c: FeedbackControllerApi | undefined = this.controller;
    if (c === undefined || this.capturing) {
      return;
    }
    this.capturing = true;
    this.notice = '';
    this.noticeOk = true;
    try {
      const result: FeedbackReportPreview = await c.prepareReport();
      this.preview = result;
      if (!result.ok) {
        this.notice = result.message.length > 0 ? result.message : '抓取本地日志失败';
        this.noticeOk = false;
      }
    } catch (e) {
      this.notice = `抓取本地日志失败：${String(e)}`;
      this.noticeOk = false;
    }
    this.capturing = false;
  }

  private async openForm(): Promise<void> {
    const c: FeedbackControllerApi | undefined = this.controller;
    if (c === undefined) {
      return;
    }
    let ctx: common.UIAbilityContext | undefined = undefined;
    try {
      ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    } catch (_e) {
      ctx = undefined;
    }
    const ok: boolean = await openExternalUrl(c.formUrl(), ctx);
    this.notice = ok
      ? '已打开飞书反馈表单，请自行填写并上传本机日志文件'
      : `无法打开飞书表单，请手动访问：${c.formUrl()}`;
    this.noticeOk = ok;
  }

  private async copyPath(): Promise<void> {
    const path: string = this.preview.localPath;
    if (path.length === 0) {
      return;
    }
    const ok: boolean = await copyText(path);
    this.notice = ok ? '已复制日志文件路径' : '复制日志路径失败';
    this.noticeOk = ok;
  }

  private formatSize(bytes: number): string {
    if (bytes <= 0) {
      return '0 B';
    }
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  private sectionsText(): string {
    if (this.preview.sections.length === 0) {
      return '版本、系统信息、环境与工具、插件情况、最近日志';
    }
    return this.preview.sections.join(' · ');
  }

  private previewStateText(): string {
    if (this.capturing) {
      return '正在抓取本地日志…';
    }
    if (this.preview.ok) {
      return `已抓取：${this.preview.name}（${this.formatSize(this.preview.sizeBytes)}）`;
    }
    return this.preview.message.length > 0 ? this.preview.message : '尚未抓取本地日志';
  }

  private cardBg(): string {
    return this.themeDark ? '#181A21' : '#FFFFFF';
  }

  private softBg(): string {
    return this.themeDark ? '#1F2129' : '#F5F7FB';
  }

  private cardBorder(): string {
    return this.themeDark ? '#2B2E3A' : '#E7EBF2';
  }

  private tileBg(): string {
    return this.themeDark ? '#1E2028' : '#F2F4F8';
  }

  private shadowSoft(): string {
    return this.themeDark ? '#26000000' : '#0A0F172A';
  }

  private primaryText(): string {
    return this.themeDark ? '#FFFFFF' : '#1F2937';
  }

  @Builder
  private sheetHeader() {
    Row({ space: Sp.S }) {
      Column({ space: 3 }) {
        Text('问题反馈')
          .fontSize(22)
          .fontWeight(600)
          .letterSpacing(0.2)
          .fontColor($r('sys.color.font_primary'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text('抓取本地日志 · 打开飞书表单自行填写')
          .fontSize(12)
          .lineHeight(17)
          .fontColor($r('sys.color.font_secondary'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      if (this.showClose) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.xmark'))
            .fontSize(14)
            .fontColor([$r('sys.color.font_primary')])
        }
        .width(34)
        .constraintSize({ minHeight: 44 })
        .backgroundColor(this.tileBg())
        .border({ width: 0.5, color: this.cardBorder() })
        .accessibilityText('关闭')
        .responseRegion({ x: -5, y: -5, width: 44, height: 44 })
        .clickEffect({ level: ClickEffectLevel.LIGHT, scale: 0.94 })
        .onClick((): void => {
          this.onClose();
        })
      }
    }
    .width('100%')
    .padding({ left: 18, right: 18, top: this.dragHandle ? 0 : Sp.M })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  private sectionTitle(title: string) {
    Text(title)
      .fontSize(13)
      .fontWeight(FontWeight.Medium)
      .fontColor($r('sys.color.font_primary'))
      .width('100%')
      .padding({ left: Sp.XS })
  }

  @Builder
  private noticeCard() {
    Row({ space: 8 }) {
      SymbolGlyph($r('sys.symbol.lightbulb'))
        .fontSize(15)
        .fontColor([$r('sys.color.brand')])
      Text(this.notice)
        .fontSize(Fs.CAPTION)
        .lineHeight(18)
        .fontColor(this.noticeOk ? $r('sys.color.font_primary') : $r('sys.color.warning'))
        .layoutWeight(1)
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(16)
    .backgroundColor(this.softBg())
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  private webButton(label: string, enabled: boolean, onTap: () => void) {
    Button(label)
      .height(36)
      .padding({ left: 14, right: 14 })
      .fontSize(Fs.SECONDARY)
      .fontWeight(FontWeight.Normal)
      .fontColor('#FFFFFF')
      .backgroundColor('#1F2329')
      .borderRadius(12)
      .enabled(enabled)
      .opacity(enabled ? 1 : 0.4)
      .margin({ right: 8, bottom: 4 })
      .onClick((): void => {
        onTap();
      })
  }

  @Builder
  private primaryActionBar() {
    Row() {
      Button() {
        Text('打开飞书反馈表单')
          .fontSize(Fs.SECONDARY)
          .fontWeight(FontWeight.Normal)
          .fontColor('#FFFFFF')
      }
      .height(36)
      .padding({ left: 14, right: 14 })
      .backgroundColor('#1F2329')
      .borderRadius(12)
      .enabled(this.controller !== undefined)
      .opacity(this.controller !== undefined ? 1 : 0.4)
      .onClick((): void => {
        void this.openForm();
      })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 12 })
    .justifyContent(FlexAlign.Start)
  }

  build() {
    Column() {
      if (this.dragHandle) {
        Row()
          .width(36)
          .height(Sp.XS)
          .borderRadius(Radius.XS)
          .backgroundColor($r('sys.color.font_tertiary'))
          .margin({ top: Sp.S })
      }
      this.sheetHeader()

      if (this.notice.length > 0) {
        Column() {
          this.noticeCard()
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 10 })
      }

      Scroll() {
        Column({ space: Sp.S }) {
          this.sectionTitle('本地日志')
          Column({ space: Sp.S }) {
            Text(this.previewStateText())
              .fontSize(Fs.BODY)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.preview.ok ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))
              .width('100%')
            Text(`包含内容：${this.sectionsText()}`)
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
            if (this.preview.ok && this.preview.localPath.length > 0) {
              Text(`保存位置：${this.preview.localPath}`)
                .fontSize(Fs.CAPTION_XS)
                .lineHeight(15)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
              this.webButton(this.capturing ? '抓取中…' : (this.preview.ok ? '重新抓取日志' : '抓取日志'),
                !this.capturing && this.controller !== undefined,
                (): void => { void this.captureLogs(); })
              this.webButton('复制日志路径',
                this.preview.ok && this.preview.localPath.length > 0 && !this.capturing,
                (): void => { void this.copyPath(); })
            }
            .width('100%')
            Column() {
              Text('日志已做脱敏处理：不含 token、cookie、密码、设备密钥与会话消息正文；只包含版本、系统信息、环境与工具、插件情况以及最近运行日志尾部。')
                .fontSize(Fs.CAPTION_XS)
                .lineHeight(16)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
            .width('100%')
            .padding(Sp.M)
            .borderRadius(16)
            .backgroundColor(this.softBg())
            .alignItems(HorizontalAlign.Start)
          }
          .width('100%')
          .padding(16)
          .borderRadius(20)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
          .alignItems(HorizontalAlign.Start)

          this.sectionTitle('反馈表单')
          Column({ space: Sp.S }) {
            Text('打开飞书反馈表单')
              .fontSize(Fs.BODY)
              .fontWeight(FontWeight.Medium)
              .fontColor($r('sys.color.font_primary'))
              .width('100%')
            Text('在飞书表单中自行填写问题描述、设备机型、系统版本，并上传上一步抓取的本地日志文件。')
              .fontSize(Fs.CAPTION)
              .lineHeight(19)
              .fontColor($r('sys.color.font_secondary'))
              .width('100%')
          }
          .width('100%')
          .padding(16)
          .borderRadius(20)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: Sp.S, bottom: 16 })
        .alignItems(HorizontalAlign.Start)
      }
      .align(Alignment.TopStart)
      .layoutWeight(1)
      .width('100%')
      .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(28) })
      .scrollBar(BarState.Off)

      this.primaryActionBar()
    }
    .width('100%')
    .height('100%')
    .padding({ bottom: 4 })
    .backgroundColor(this.solidSurface ? $r('sys.color.background_primary') : Color.Transparent)
  }
}
