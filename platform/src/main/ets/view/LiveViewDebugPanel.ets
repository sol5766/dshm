/**
 * 实况窗调试面板（进度类型）。
 *
 * 放在「连接诊断 / 本地调试」页里，只做三件事：
 *   1. 取证：实况窗开关状态、Push Token（调测设备白名单要用）；
 *   2. 走完生命周期：创建 → 更新 → 完成/结束，全部按 PROGRESS 场景参数；
 *   3. 失败原因原样展示，便于对照 Live View Kit 错误码定位（1003500004 / 1003500005 …）。
 *
 * 不承担产品逻辑：真实业务接入时由会话后台任务的进度驱动同一个 LiveViewDebug。
 */

import { common } from '@kit.AbilityKit';
import { LiveViewDebug, LiveViewDebugFacts } from '../notify/LiveViewDebug';
import { copyText } from '../system/Clipboard';

@Component
export struct LiveViewDebugPanel {
  @State private statusLine: string = '未查询';
  @State private tokenLine: string = '未获取';
  @State private tokenReady: boolean = false;
  @State private noteLine: string = '';
  @State private busy: boolean = false;
  @State private step: number = 30;

  aboutToAppear(): void {
    const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
    LiveViewDebug.attach(ctx);
    const facts: LiveViewDebugFacts = LiveViewDebug.facts();
    this.statusLine = facts.supported ? '设备支持实况窗（Phone / Tablet）' : '当前设备不支持实况窗';
    this.refreshEnabled();
  }

  private refreshEnabled(): void {
    LiveViewDebug.enabled().then((on: boolean) => {
      const facts: LiveViewDebugFacts = LiveViewDebug.facts();
      this.statusLine = facts.supported
        ? (on ? '开关已打开，可以创建' : '开关已关闭：设置 > 应用和元服务 > 应用名 > 实况窗')
        : '当前设备不支持实况窗';
      /* enabled() 成功会清空 lastError；不能把 token/创建的失败提示顺带冲掉。 */
      if (facts.lastError.length > 0) {
        this.noteLine = facts.lastError;
      }
    }).catch((_err: Object) => {
    });
  }

  private run(action: () => Promise<string>): void {
    if (this.busy) {
      return;
    }
    this.busy = true;
    action().then((message: string) => {
      const facts: LiveViewDebugFacts = LiveViewDebug.facts();
      this.noteLine = message;
      this.statusLine = `活动 id=${facts.activeId} · sequence=${facts.sequence}`;
      this.busy = false;
    }).catch((_err: Object) => {
      this.busy = false;
    });
  }

  build() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text('实况窗调试（进度类型）')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
        Text(this.busy ? '执行中…' : 'PROGRESS')
          .fontSize(11)
          .fontColor($r('sys.color.font_tertiary'))
      }
      .width('100%')

      Text(this.statusLine)
        .fontSize(12)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')

      Row({ space: 8 }) {
        Text(`Push Token：${this.tokenLine}`)
          .fontSize(11)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
          .maxLines(5)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.tokenReady) {
          Button('复制')
            .fontSize(11)
            .height(28)
            .onClick(() => {
              copyText(this.tokenLine).then((ok: boolean) => {
                this.noteLine = ok ? 'Push Token 已复制' : 'Push Token 复制失败';
              });
            })
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.noteLine.length > 0) {
        Text(this.noteLine)
          .fontSize(11)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }

      Row({ space: 8 }) {
        Button('查询开关')
          .fontSize(12)
          .layoutWeight(1)
          .enabled(!this.busy)
          .onClick(() => {
            this.refreshEnabled();
          })
        Button('获取 Push Token')
          .fontSize(12)
          .layoutWeight(1)
          .enabled(!this.busy)
          .onClick(() => {
            this.busy = true;
            LiveViewDebug.requestPushToken().then((token: string) => {
              this.tokenReady = token.length > 0;
              this.tokenLine = token.length > 0 ? token : '获取失败';
              const facts: LiveViewDebugFacts = LiveViewDebug.facts();
              this.noteLine = token.length > 0 ? facts.lastResult : facts.lastError;
              this.busy = false;
            }).catch((_err: Object) => {
              this.busy = false;
            });
          })
      }
      .width('100%')

      Row({ space: 8 }) {
        Button('创建（30%）')
          .fontSize(12)
          .layoutWeight(1)
          .enabled(!this.busy)
          .onClick(() => {
            this.step = 30;
            this.run(() => LiveViewDebug.start(this.step, 'AI 会话运行中', `进行中 ${this.step}%`));
          })
        Button('更新（60%）')
          .fontSize(12)
          .layoutWeight(1)
          .enabled(!this.busy)
          .onClick(() => {
            this.step = 60;
            this.run(() => LiveViewDebug.update(this.step, 'AI 会话运行中', `进行中 ${this.step}%`, true));
          })
      }
      .width('100%')

      Row({ space: 8 }) {
        Button('完成（强提醒）')
          .fontSize(12)
          .layoutWeight(1)
          .enabled(!this.busy)
          .onClick(() => {
            this.run(() => LiveViewDebug.finish());
          })
        Button('立即结束')
          .fontSize(12)
          .layoutWeight(1)
          .enabled(!this.busy)
          .onClick(() => {
            this.run(() => LiveViewDebug.stop());
          })
      }
      .width('100%')

      Text('联调顺序：获取 Push Token → AGC 加入调测设备（24 小时生效）→ 创建/更新/完成 → 截图取证。')
        .fontSize(11)
        .lineHeight(16)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
    }
    .width('100%')
    .padding(14)
    .borderRadius(12)
    .backgroundColor($r('sys.color.background_secondary'))
  }
}
