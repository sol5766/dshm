/**
 * 原生恢复页（Host 未启动时的本地修复入口，三端共用）。
 *
 * 只通过 RecoveryControllerApi 读写本地文件，不连接 Host、不启动 Host。
 * 支持：失败原因 / 导出诊断 / 回滚核心 / 禁用最近插件 / 重置用户插件行 /
 *       回到 last-good / 3 个 checkpoint 槽位 / 安全模式 / 重启应用。
 */
import { common } from '@kit.AbilityKit';
import { LengthMetrics } from '@kit.ArkUI';
import { Fs, Radius, Sp, Sz } from '../ui/Tokens';
import { copyText } from '../system/Clipboard';
import { isPhoneForm } from '../system/FilePicker';
import { restartApplication } from '../system/Restart';
import {
  emptyRecoveryState,
  RecoveryActionResult,
  RecoveryCheckpointSummary,
  RecoveryControllerApi,
  RecoveryPluginRow,
  RecoveryState
} from '../recovery/RecoveryTypes';

const DOMAIN: number = 0x0000;
const TAG: string = 'platform/recovery';

@Component
export struct RecoveryView {
  controller: RecoveryControllerApi | undefined = undefined;
  @Prop initialError: string = '';
  @Prop dragHandle: boolean = false;
  @Prop solidSurface: boolean = false;
  /** 当前 Sheet 实际显示深浅（由调用方按系统外观 / WithTheme 传入），材质与文字取同一侧。 */
  @Prop themeDark: boolean = false;
  /** true = 由系统 Sheet 承载（与关于/问题反馈一致）；false = Host 未启动时的全屏强制恢复页。 */
  @Prop sheetMode: boolean = false;
  showClose: boolean = false;
  onClose: () => void = (): void => {};

  @State private state: RecoveryState = emptyRecoveryState();
  @State private busy: boolean = false;
  @State private notice: string = '';
  @State private noticeOk: boolean = true;
  @State private backupPath: string = '';
  @State private exportPath: string = '';
  @State private pendingConfirm: string = '';

  aboutToAppear(): void {
    this.refresh();
  }

  private refresh(): void {
    if (this.controller === undefined) {
      return;
    }
    try {
      this.state = this.controller.loadState();
    } catch (e) {
      this.notice = `读取恢复状态失败：${String(e)}`;
      this.noticeOk = false;
    }
  }

  private async runAction(action: string): Promise<void> {
    const c: RecoveryControllerApi | undefined = this.controller;
    if (c === undefined || this.busy) {
      return;
    }
    this.busy = true;
    this.pendingConfirm = '';
    try {
      let res: RecoveryActionResult;
      if (action === 'rollback') {
        res = await c.rollbackCore();
      } else if (action === 'disable-plugin') {
        res = await c.disableRecentPlugin();
      } else if (action === 'reset-rows') {
        res = await c.resetUserRows();
      } else if (action === 'restore-last-good') {
        res = await c.restoreLastGood();
      } else if (action.startsWith('slot:')) {
        res = await c.restoreCheckpoint(action.substring('slot:'.length));
      } else if (action === 'export') {
        res = await c.exportDiagnostics();
      } else if (action === 'enter-safe-mode') {
        res = await c.enterSafeMode();
      } else if (action === 'exit-safe-mode') {
        res = await c.exitSafeMode();
      } else {
        res = { ok: false, message: `未知恢复动作：${action}` };
      }
      this.notice = res.message;
      this.noticeOk = res.ok;
      this.backupPath = res.backupPath !== undefined ? res.backupPath : '';
      if (res.exportPath !== undefined) {
        this.exportPath = res.exportPath;
      }
    } catch (e) {
      this.notice = `恢复动作失败：${String(e)}`;
      this.noticeOk = false;
    }
    this.busy = false;
    this.refresh();
  }

  private requestAction(action: string): void {
    if (this.busy) {
      return;
    }
    const needsConfirm: boolean = action === 'reset-rows' || action === 'restore-last-good' ||
      action.startsWith('slot:') || action === 'enter-safe-mode';
    if (needsConfirm && this.pendingConfirm !== action) {
      this.pendingConfirm = action;
      this.notice = action === 'enter-safe-mode'
        ? '再次点击确认：以安全模式重启将使用隔离的空配置'
        : '再次点击确认：动作前会自动备份当前配置';
      this.noticeOk = true;
      return;
    }
    this.pendingConfirm = '';
    this.runAction(action);
  }

  private restart(): void {
    let ctx: common.UIAbilityContext | undefined = undefined;
    try {
      ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    } catch (_e) {
      ctx = undefined;
    }
    if (!restartApplication(ctx)) {
      this.notice = '无法获取应用上下文重启，请手动退出后重新打开';
      this.noticeOk = false;
    }
  }

  private copyState(): void {
    const summary: string = [
      `失败原因：${this.state.failureReason.length > 0 ? this.state.failureReason : (this.initialError.length > 0 ? this.initialError : '无记录')}`,
      `失败详情：${this.state.failureDetail.length > 0 ? this.state.failureDetail : '无'}`,
      `当前核心：${this.state.currentCore.length > 0 ? this.state.currentCore : '未激活'}；上一版本：${this.state.previousCore.length > 0 ? this.state.previousCore : '无'}`,
      `最近启用插件：${this.state.recentPluginId.length > 0 ? this.state.recentPluginId : '无'}；用户插件行：${this.state.userRows.length} 条`,
      `安全模式：${this.state.safeMode ? '是' : '否'}`,
      `上次可用配置：${this.state.lastGood.available ? this.state.lastGood.created : '无'}`
    ].join('\n');
    copyText(summary).then((ok: boolean): void => {
      this.notice = ok ? '已复制恢复摘要' : '复制失败';
      this.noticeOk = ok;
    }).catch((e: Object): void => {
      this.notice = `复制失败：${String(e)}`;
      this.noticeOk = false;
    });
  }

  private failureText(): string {
    if (this.state.failureReason.length > 0) {
      return this.state.failureReason;
    }
    return this.initialError.length > 0 ? this.initialError : '未发现上次启动失败记录';
  }

  private coreLine(): string {
    const cur: string = this.state.currentCore.length > 0 ? this.state.currentCore : '未激活';
    const prev: string = this.state.previousCore.length > 0 ? this.state.previousCore : '无';
    return `当前核心：${cur} · 上一版本：${prev}`;
  }

  private userRowsText(): string {
    return this.state.userRows.map((row: RecoveryPluginRow): string => {
      return `${row.id}${row.disabled ? '（已禁用）' : ''}`;
    }).join('、');
  }

  private safeModeCardText(): string {
    return this.state.safeMode
      ? '安全模式已启用：下次启动使用隔离的 safe-home，不会读取用户配置和插件。'
      : '安全模式：以隔离的空配置启动 Host，用于排查配置/插件导致的启动失败。';
  }

  private lastGoodText(): string {
    if (!this.state.lastGood.available) {
      return '还没有上次可用配置快照（Host 正常启动一次后生成）';
    }
    const core: string = this.state.lastGood.coreVersion.length > 0 ? this.state.lastGood.coreVersion : '未知';
    return `上次可用：核心 ${core} · ${this.state.lastGood.created}（${this.state.lastGood.fileCount} 个文件）`;
  }

  private headerTopPadding(): number {
    if (this.sheetMode) {
      return this.dragHandle ? 0 : Sp.M;
    }
    return isPhoneForm() ? Sp.L : Sp.L + Sp.XL * 2 + Sp.S;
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
        Text('恢复模式')
          .fontSize(22)
          .fontWeight(600)
          .letterSpacing(0.2)
          .fontColor($r('sys.color.font_primary'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.sheetMode ? '本地修复 · 不启动 Host · 修改后重启生效' : '不启动 Host · 仅使用本地文件修复')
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
    .padding({ left: 18, right: 18, top: this.headerTopPadding() })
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
      Column({ space: 4 }) {
        Text(this.notice)
          .fontSize(Fs.CAPTION)
          .lineHeight(18)
          .fontColor(this.noticeOk ? $r('sys.color.font_primary') : $r('sys.color.warning'))
          .width('100%')
        if (this.backupPath.length > 0) {
          Text(`备份：${this.backupPath}`)
            .fontSize(Fs.CAPTION_XS)
            .lineHeight(15)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
        if (this.exportPath.length > 0) {
          Text(`导出：${this.exportPath}`)
            .fontSize(Fs.CAPTION_XS)
            .lineHeight(15)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(16)
    .backgroundColor(this.softBg())
    .alignItems(VerticalAlign.Top)
  }

  @Builder
  private actionButton(label: string, action: string, enabled: boolean) {
    Button(label)
      .height(36)
      .padding({ left: 14, right: 14 })
      .fontSize(Fs.SECONDARY)
      .fontWeight(FontWeight.Normal)
      .fontColor('#FFFFFF')
      .backgroundColor('#1F2329')
      .borderRadius(12)
      .enabled(enabled && !this.busy && this.controller !== undefined)
      .opacity(enabled && !this.busy && this.controller !== undefined ? 1 : 0.4)
      .margin({ right: 8, bottom: 4 })
      .onClick((): void => {
        this.requestAction(action);
      })
  }

  @Builder
  private copySummaryButton() {
    Button('复制恢复摘要')
      .height(36)
      .padding({ left: 14, right: 14 })
      .fontSize(Fs.SECONDARY)
      .fontWeight(FontWeight.Normal)
      .fontColor('#FFFFFF')
      .backgroundColor('#1F2329')
      .borderRadius(12)
      .enabled(!this.busy)
      .opacity(this.busy ? 0.4 : 1)
      .margin({ right: 8, bottom: 4 })
      .onClick((): void => {
        this.copyState();
      })
  }

  @Builder
  private checkpointRestoreButton(item: RecoveryCheckpointSummary) {
    Button('恢复')
      .height(28)
      .padding({ left: 10, right: 10 })
      .fontSize(12)
      .fontWeight(FontWeight.Normal)
      .fontColor('#FFFFFF')
      .backgroundColor('#1F2329')
      .borderRadius(8)
      .enabled(!this.busy)
      .opacity(this.busy ? 0.4 : 1)
      .onClick((): void => {
        this.requestAction(`slot:${item.slotId}`);
      })
  }

  @Builder
  private primaryActionBar() {
    Row() {
      Button() {
        Row({ space: 8 }) {
          if (this.busy) {
            LoadingProgress()
              .width(16)
              .height(16)
              .color(Color.White)
          }
          Text('重启应用')
            .fontSize(Fs.SECONDARY)
            .fontWeight(FontWeight.Normal)
            .fontColor(Color.White)
        }
        .alignItems(VerticalAlign.Center)
        .justifyContent(FlexAlign.Center)
      }
      .height(36)
      .padding({ left: 14, right: 14 })
      .backgroundColor('#1F2329')
      .borderRadius(12)
      .enabled(!this.busy)
      .opacity(this.busy ? 0.4 : 1)
      .onClick((): void => {
        this.restart();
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
          if (!this.sheetMode) {
            Text(this.state.safeMode ? '安全模式已启用' : 'Host 未启动')
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_secondary'))
              .width('100%')
              .padding({ left: Sp.XS })
          }

          this.sectionTitle('启动失败原因')
          Column({ space: Sp.S }) {
            Text(this.failureText())
              .fontSize(Fs.BODY)
              .fontColor($r('sys.color.font_primary'))
              .width('100%')
            if (this.state.failureDetail.length > 0) {
              Text(this.state.failureDetail)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
            if (this.state.marker.length > 0) {
              Text(`失败标记：${this.state.marker}`)
                .fontSize(Fs.CAPTION_XS)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
            Text(this.coreLine())
              .fontSize(Fs.SECONDARY)
              .fontColor($r('sys.color.font_secondary'))
              .width('100%')
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
              this.actionButton('回滚核心版本', 'rollback', this.state.canRollback)
              this.actionButton('导出诊断', 'export', true)
            }
            .width('100%')
            if (!this.state.canRollback) {
              Text('没有可回滚的上一版本；核心升级失败时 Host 会自动回滚，这里用于手动兜底。')
                .fontSize(Fs.CAPTION_XS)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
          }
          .width('100%')
          .padding(16)
          .borderRadius(20)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
          .alignItems(HorizontalAlign.Start)

          this.sectionTitle('插件配置')
          Column({ space: Sp.S }) {
            Text(this.state.recentPluginId.length > 0
              ? `最近启用的用户插件：${this.state.recentPluginId}`
              : '未发现可禁用的用户插件行')
              .fontSize(Fs.SECONDARY)
              .fontColor($r('sys.color.font_primary'))
              .width('100%')
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
              this.actionButton('禁用最近启用的插件', 'disable-plugin', this.state.recentPluginId.length > 0)
              this.actionButton('重置用户插件行', 'reset-rows', this.state.hasUserRows)
            }
            .width('100%')
            if (this.state.userRows.length > 0) {
              Text(this.userRowsText())
                .fontSize(Fs.CAPTION_XS)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
            }
            Text('动作前会自动备份当前配置；重启应用后生效。')
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          }
          .width('100%')
          .padding(16)
          .borderRadius(20)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
          .alignItems(HorizontalAlign.Start)

          this.sectionTitle('上次可用配置 / 检查点')
          Column({ space: Sp.S }) {
            Text(this.lastGoodText())
              .fontSize(Fs.SECONDARY)
              .fontColor($r('sys.color.font_primary'))
              .width('100%')
            this.actionButton('回到上次可用配置', 'restore-last-good', this.state.lastGood.available)
            ForEach(this.state.checkpoints, (item: RecoveryCheckpointSummary): void => {
              if (item.available) {
                Row({ space: Sp.S }) {
                  Column({ space: 2 }) {
                    Text(`${item.label} · 核心 ${item.coreVersion.length > 0 ? item.coreVersion : '未知'}`)
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_primary'))
                    Text(`${item.created}（${item.fileCount} 个文件）`)
                      .fontSize(Fs.CAPTION_XS)
                      .fontColor($r('sys.color.font_tertiary'))
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                  this.checkpointRestoreButton(item)
                }
                .width('100%')
                .padding({ top: 2, bottom: 2 })
                .alignItems(VerticalAlign.Center)
              }
            }, (item: RecoveryCheckpointSummary): string => item.slotId)
            Text('保留最近 3 次健康启动配置；恢复后下次健康启动不会立即覆盖检查点。')
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          }
          .width('100%')
          .padding(16)
          .borderRadius(20)
          .backgroundColor(this.cardBg())
          .border({ width: 0.5, color: this.cardBorder() })
          .alignItems(HorizontalAlign.Start)

          this.sectionTitle('安全模式')
          Column({ space: Sp.S }) {
            Text(this.safeModeCardText())
              .fontSize(Fs.SECONDARY)
              .fontColor($r('sys.color.font_primary'))
              .width('100%')
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
              if (this.state.safeMode) {
                this.actionButton('退出安全模式并重启', 'exit-safe-mode', true)
              } else {
                this.actionButton('以安全模式启动', 'enter-safe-mode', true)
              }
              this.copySummaryButton()
            }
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
    .backgroundColor(this.solidSurface || !this.sheetMode
      ? $r('sys.color.background_primary') : Color.Transparent)
  }
}
