/**
 * 应用自绘悬浮球（PC / 平板）：两行文案（会话标题 + 任务状态）。
 *
 * 【为什么不用 systemMaterial】2026-12-21 真机复核：FloatingBallOverlay 同时设了
 * backgroundColor + systemMaterial(interactive=true)，SDK 明确不建议混用；在透明子窗里
 * 材质还会把背景重置为透明，把背后 24×24 的宿主主窗透出来形成白方块。桌面悬浮球改用
 * Host 下发的 bgColor/fgColor/opacity 纯色胶囊（与手机系统闪控球一致），不再挂材质；
 * 沉浸光感仍保留在顶栏/弹窗/原生控件等已验证场景。
 *
 * 【前台隐藏】主应用在前台时不应显示悬浮球：EntryAbility 通过 AppStorage 的
 * FLOATING_MAIN_FOREGROUND_KEY 通知；前台时自行结束，后台由 FloatingBallService 重新拉起。
 */
import { common, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { FLOATING_MAIN_FOREGROUND_KEY, fetchFloatingStatus } from '../system/FloatingBall';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/floating-overlay';
const HEX_RE: RegExp = /^#[0-9a-fA-F]{6}$/;

function originOfUrl(raw: string): string {
  const trimmed: string = raw.trim();
  const match: RegExpMatchArray | null = trimmed.match(/^https?:\/\/[^/]+/);
  return match === null ? '' : match[0];
}

@Component
export struct FloatingBallOverlay {
  @StorageProp(FLOATING_MAIN_FOREGROUND_KEY) @Watch('onMainForegroundChanged')
  private mainForeground: boolean = false;
  @State private title: string = '空闲';
  @State private content: string = '--:--';
  @State private bgColor: string = '#1769df';
  @State private fgColor: string = '#ffffff';
  @State private cardOpacity: number = 100;
  private timer: number = -1;
  private tickBusy: boolean = false;
  private closed: boolean = false;

  aboutToAppear(): void {
    if (this.mainForeground) {
      this.closeSelf();
      return;
    }
    this.tick().catch((_err: Object) => {});
    this.timer = setInterval((): void => {
      this.tick().catch((_err: Object) => {});
    }, 2000);
  }

  aboutToDisappear(): void {
    this.closed = true;
    if (this.timer >= 0) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  private onMainForegroundChanged(): void {
    if (this.mainForeground) {
      this.closeSelf();
    }
  }

  private async tick(): Promise<void> {
    if (this.closed || this.tickBusy) {
      return;
    }
    this.tickBusy = true;
    try {
      const raw: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
      const origin: string = originOfUrl(raw);
      if (origin.length === 0) {
        return;
      }
      const status = await fetchFloatingStatus(origin);
      if (this.closed || status === null) {
        return;
      }
      if (status.enabled !== true) {
        this.closeSelf();
        return;
      }
      this.title = status.title !== undefined && status.title.length > 0 ? status.title : '空闲';
      this.content = status.content !== undefined ? status.content : '';
      if (status.bgColor !== undefined && HEX_RE.test(status.bgColor)) {
        this.bgColor = status.bgColor;
      }
      if (status.fgColor !== undefined && HEX_RE.test(status.fgColor)) {
        this.fgColor = status.fgColor;
      }
      if (typeof status.opacity === 'number' && Number.isFinite(status.opacity)) {
        this.cardOpacity = Math.min(100, Math.max(10, Math.round(status.opacity)));
      }
    } catch (e) {
      hilog.debug(DOMAIN, TAG, '悬浮球状态轮询失败');
    } finally {
      this.tickBusy = false;
    }
  }

  private closeSelf(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      ctx.terminateSelf().catch((_err: Object): void => {});
    } catch (e) { /* 已销毁 */ }
  }

  private openMain(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      const want: Want = {
        bundleName: ctx.abilityInfo.bundleName,
        abilityName: 'EntryAbility',
        moduleName: ctx.abilityInfo.moduleName
      };
      /* 先置前台标志：防止主进程的 FloatingBallService 在终止竞态里把球重新拉起。 */
      AppStorage.setOrCreate<boolean>(FLOATING_MAIN_FOREGROUND_KEY, true);
      ctx.startAbility(want).catch((_err: Object): void => {});
      setTimeout((): void => {
        try {
          ctx.terminateSelf().catch((_err: Object): void => {});
        } catch (e) { /* ignore */ }
      }, 180);
    } catch (e) { /* ignore */ }
  }

  private cardBackground(): string {
    const alpha: string = Math.round(this.cardOpacity * 2.55).toString(16).padStart(2, '0').toUpperCase();
    return '#' + alpha + this.bgColor.slice(1).toUpperCase();
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Column({ space: 2 }) {
        Text(this.title)
          .fontSize(14)
          .fontWeight(600)
          .fontColor(this.fgColor)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
        Text(this.content)
          .fontSize(11)
          .fontColor(this.fgColor)
          .opacity(0.82)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      .width('100%')
      .height('100%')
      .padding({ left: 18, right: 18, top: 10, bottom: 10 })
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .height('100%')
    .borderRadius(24)
    .backgroundColor(this.cardBackground())
    .clip(true)
    .onClick(() => {
      this.openMain();
    })
  }
}
