/**
 * 连接诊断页（D1 G7 / §7.8）。
 *
 * 五项判定：端点 / TLS / 认证 / 协议 / Host，另加两项**兼容面自检**：
 *   - 版本判定结论（来自 dshcompat.checkVersion 的三态）
 *   - 当前注入的接口面（用于立刻发现「漏注入 dshcompat」这类装配故障）
 *
 * 每项失败都必须给出**可执行建议**（D3 §4 文案纪律）。
 */

import {
  DiagEntry,
  DiagReport,
  formatClock,
  Fs,
  Lh,
  Radius,
  Sp,
  Sz
} from 'appstate';
import { controlMaterial } from 'platform';

@Component
export struct DiagnosticsPane {
  @Prop desktopSettings: boolean = false;
  @Prop report: DiagReport = {
    entries: [], healthy: false, generatedAt: 0, versionVerdict: '',
    versionMessage: '', versionAdvice: '', tableStats: '', surface: ''
  };
  @Prop running: boolean = false;
  /**
   * 判定项由宿主按**模式**裁剪后传入（D7 §3 第 4 项）。
   *
   * 为什么不直接用 `report.entries`：本地核心模式下 TLS 与 cookie 认证**不适用**
   * （回环 + `--skip-auth`），把它们列出来只会给诊断页添噪音。
   * 裁剪判据是 appstate 的纯函数 `filterDiagEntries`，本组件不自己判断。
   */
  @Prop entries: DiagEntry[] = [];
  /** 模式化标题与说明（本地核心 / 远程 Host / 未接线） */
  @Prop modeTitle: string = '';
  @Prop modeHint: string = '';
  /** 是否允许展示协议旁路日志（默认关闭，D1 §7.8.3） */
  @Prop traceEnabled: boolean = false;
  @Prop traceLines: string[] = [];
  @Prop codeFamily: string = 'monospace';

  onRerun: () => void = () => {
  };
  onToggleTrace: (on: boolean) => void = () => {
  };
  onExportLog: () => void = () => {
  };
  onClearCache: () => void = () => {
  };
  /**
   * 打开**协议往返验证（POC-1）**（E96）。
   *
   * 【为什么放在这里】用户要求把「连接诊断」与「POC」整合成一个"本地调试"入口：
   * 诊断页给的是**结论**（哪一项没过），POC 给的是**逐步证据**（token→cookie→/api→WS）。
   * 从结论页一键下钻到证据页，才叫整合；否则用户还是要在两个入口之间来回走。
   */
  onOpenPoc: () => void = () => {
  };
  onBack: () => void = () => {
  };

  build() {
    Column() {
      Row({ space: Sp.S }) {
        Button() {
          Image($r('app.media.dsh_browser_chevron_left_outline')).width(18).height(18)
            .accessibilityLevel('no')
        }
        .buttonStyle(ButtonStyleMode.TEXTUAL)
        .id('desktopDiagnosticsBack').key('desktopDiagnosticsBack')
        .constraintSize({ minWidth: this.desktopSettings ? 36 : undefined })
        .accessibilityText($r('app.string.desktop_general_diagnostics_back'))
        .onClick(() => {
          this.onBack();
        })
        Text(this.modeTitle.length > 0 ? this.modeTitle : this.resText($r('app.string.diagnostics_title')))
          .fontSize(Fs.TITLE_S)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
        Button(this.running ? $r('app.string.diagnostics_running') : $r('app.string.diagnostics_rerun'))
          .buttonStyle(ButtonStyleMode.NORMAL)
          .fontSize(Fs.CAPTION)
          .enabled(!this.running)
          .onClick(() => {
            this.onRerun();
          })
          .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
      }
      .width('100%')
      .height(Sz.TOUCH_MIN + 8)
      .padding({ left: Sp.S, right: Sp.M })

      Divider().color($r('app.color.desktop_hairline_l2'))

      Scroll() {
        Column({ space: Sp.M }) {
          this.summaryCard()
          this.entriesCard()
          this.compatCard()
          this.traceCard()
          this.actionsCard()
        }
        .width('100%')
        .padding(Sp.M)
      }
      .fadingEdge(true)
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.TopStart)
      .scrollBar(BarState.Auto)
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  summaryCard() {
    Row({ space: Sp.M }) {
      Image(this.report.healthy ? $r('app.media.dsh_remote_feedback_check') : $r('app.media.dsh_action_card_warning')).width(16).height(16)
        .width(28).height(28)

      Column({ space: 2 }) {
        Text(this.report.healthy ? $r('app.string.diagnostics_healthy') : $r('app.string.diagnostics_unhealthy'))
          .fontSize(Fs.BODY)
          .fontWeight(FontWeight.Medium)
          .width('100%')
        Text(this.report.generatedAt > 0
          ? $r('app.string.diagnostics_generated_at', formatClock(this.report.generatedAt))
          : $r('app.string.diagnostics_not_run'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
      .layoutWeight(1)
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  entriesCard() {
    Column({ space: Sp.S }) {
      ForEach(this.entries, (entry: DiagEntry) => {
        Column({ space: Sp.XS }) {
          Row({ space: Sp.S }) {
            Image(entry.passed ? $r('app.media.dsh_remote_feedback_check') : $r('app.media.dsh_plan_mode_close')).width(16).height(16)
              .width(16).height(16)

            Text(entry.name)
              .fontSize(Fs.SECONDARY)
              .fontWeight(FontWeight.Medium)
              .layoutWeight(1)
            Text(entry.passed ? $r('app.string.diagnostics_passed') : $r('app.string.diagnostics_failed'))
              .fontSize(Fs.CAPTION)
              .fontColor(entry.passed ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_state_error_primary'))
          }
          .width('100%')

          Text(entry.detail)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_secondary'))
            .width('100%')

          if (!entry.passed && entry.advice.length > 0) {
            Row({ space: Sp.XS }) {
              Text($r('app.string.diagnostics_advice'))
                .fontSize(Fs.CAPTION)
                .fontColor($r('app.color.desktop_state_business_primary'))
              Text(entry.advice)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
                .layoutWeight(1)
            }
            .width('100%')
            .padding(Sp.S)
            .borderRadius(Radius.S)
            .backgroundColor($r('app.color.desktop_surface_layer1'))
          }
        }
        .width('100%')
        .padding(Sp.M)
        .borderRadius(Radius.M)
        .backgroundColor($r('app.color.desktop_surface_layer2'))
      }, (entry: DiagEntry) => entry.name)

      if (this.entries.length === 0) {
        Text(this.modeHint.length > 0 ? this.modeHint : this.resText($r('app.string.diagnostics_start_hint')))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
          .padding(Sp.M)
      }
    }
    .width('100%')
  }

  /** 兼容面自检（回答「上游升级是否影响了我们」） */
  @Builder
  compatCard() {
    Column({ space: Sp.XS }) {
      Text($r('app.string.diagnostics_compat_title'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      Row({ space: Sp.S }) {
        Text($r('app.string.diagnostics_version_verdict'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
        Text(this.verdictLabel())
          .fontSize(Fs.CAPTION)
          .fontColor(this.verdictColor())
      }
      .width('100%')

      Text(this.report.versionMessage)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')

      if (this.report.versionAdvice.length > 0) {
        Text(this.report.versionAdvice)
          .fontSize(Fs.CAPTION)
          .fontColor($r('app.color.desktop_state_warn_label'))
          .width('100%')
      }

      Divider().color($r('app.color.desktop_hairline_l2'))

      Row({ space: Sp.S }) {
        Text($r('app.string.diagnostics_surface'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
        Text(this.report.surface)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .maxLines(1)
      }
      .width('100%')

      Row({ space: Sp.S }) {
        Text($r('app.string.diagnostics_table'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
        Text(this.report.tableStats)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
      }
      .width('100%')
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  private verdictLabel(): string {
    if (this.report.versionVerdict === 'supported') {
      return this.resText($r('app.string.diagnostics_verdict_supported'));
    }
    if (this.report.versionVerdict === 'unverified') {
      return this.resText($r('app.string.diagnostics_verdict_unverified'));
    }
    if (this.report.versionVerdict === 'incompatible') {
      return this.resText($r('app.string.diagnostics_verdict_incompatible'));
    }
    return this.resText($r('app.string.diagnostics_verdict_unknown'));
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private verdictColor(): ResourceColor {
    if (this.report.versionVerdict === 'supported') {
      return $r('app.color.desktop_state_success_primary');
    }
    if (this.report.versionVerdict === 'unverified') {
      return $r('app.color.desktop_state_warn_label');
    }
    if (this.report.versionVerdict === 'incompatible') {
      return $r('app.color.desktop_state_error_primary');
    }
    return $r('sys.color.font_tertiary');
  }

  /** 协议旁路日志（默认关闭；只记录方法名与耗时，不含内容，D1 §7.8.3） */
  @Builder
  traceCard() {
    Column({ space: Sp.S }) {
      Row({ space: Sp.S }) {
        Column({ space: 2 }) {
          Text($r('app.string.diagnostics_trace_title'))
            .fontSize(Fs.SECONDARY)
            .width('100%')
          Text($r('app.string.diagnostics_trace_hint'))
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
        .layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.traceEnabled }).systemMaterial(controlMaterial())
          .onChange((on: boolean) => {
            this.onToggleTrace(on);
          })
      }
      .width('100%')

      if (this.traceEnabled) {
        Column({ space: 2 }) {
          if (this.traceLines.length === 0) {
            Text($r('app.string.diagnostics_trace_empty'))
              .fontSize(Fs.CAPTION)
              .fontColor($r('sys.color.font_tertiary'))
              .width('100%')
          } else {
            ForEach(this.traceLines, (line: string, index: number) => {
              Text(line)
                .fontSize(Fs.CAPTION_XS)
                .fontFamily(this.codeFamily)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
            }, (line: string, index: number) => `trace-${index}`)
          }
        }
        .width('100%')
        .padding(Sp.S)
        .borderRadius(Radius.S)
        .backgroundColor($r('app.color.desktop_surface_layer1'))
        .constraintSize({ maxHeight: 200 })
      }
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('app.color.desktop_surface_layer2'))
  }

  @Builder
  actionsCard() {
    Column({ space: Sp.S }) {
      Row({ space: Sp.S }) {
        Button($r('app.string.diagnostics_export'))
          .buttonStyle(ButtonStyleMode.NORMAL)
          .fontSize(Fs.CAPTION)
          .layoutWeight(1)
          .onClick(() => {
            this.onExportLog();
          })
          .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
        Button($r('app.string.diagnostics_clear_cache'))
          .buttonStyle(ButtonStyleMode.NORMAL)
          .fontSize(Fs.CAPTION)
          .layoutWeight(1)
          .onClick(() => {
            this.onClearCache();
          })
          .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
        // 本地调试第二步：从"哪一项没过"下钻到"哪一步错了"（token→cookie→/api→WS 逐步证据）
        Button($r('app.string.diagnostics_roundtrip'))
          .buttonStyle(ButtonStyleMode.NORMAL)
          .fontSize(Fs.CAPTION)
          .layoutWeight(1)
          .onClick(() => {
            this.onOpenPoc();
          })
          .type(ButtonType.Normal).borderRadius(Radius.M).height(36)
      }
      .width('100%')

      // R15 回归 R15-REG-03：两句长说明会折行，显式行高与其它说明行一致（12/18）。
      Text($r('app.string.diagnostics_export_note'))
        .fontSize(Fs.CAPTION)
        .lineHeight(Fs.CAPTION * Lh.BODY)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')

      Text($r('app.string.desktop_settings_r14_diagnostics_note'))
        .fontSize(Fs.CAPTION)
        .lineHeight(Fs.CAPTION * Lh.BODY)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('app.color.desktop_surface_layer2'))
  }
}
