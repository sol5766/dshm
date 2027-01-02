/**
 * 应用自绘悬浮球（PC / 平板）：两行文案（会话标题 + 任务状态）。
 *
 * 【为什么不用 systemMaterial】2026-12-21 真机复核：FloatingBallOverlay 同时设了
 * backgroundColor + systemMaterial(interactive=true)，SDK 明确不建议混用；在透明子窗里
 * 材质还会把背景重置为透明，把背后 24×24 的宿主主窗透出来形成白方块。桌面悬浮球改用
 * Host 下发的 bgColor/fgColor/opacity 纯色胶囊（与手机系统闪控球一致），不再挂材质；
 * 沉浸光感仍保留在顶栏/弹窗/原生控件等已验证场景。
 *
 * 平板语音球在主窗前台先创建，避免从后台启动 Ability。常听状态在切换窗口时保持可见。
 */
import { common, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { FLOATING_MAIN_FOREGROUND_KEY, FloatingBallService, FloatingStatus, fetchFloatingStatus } from '../system/FloatingBall';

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
  voiceControl: boolean = false;
  embedded: boolean = false;
  @Prop micNote: string = '';
  @Prop micActive: boolean = false;
  @Prop hearing: boolean = false;
  @Prop caption: string = '';
  onVoiceTarget: (key: string) => void = (_key: string): void => {};
  onStopTask: () => void = (): void => {};
  onExitMode: () => void = (): void => {};
  @State private running: boolean = false;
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
    if (this.embedded) {
      // 主界面复用 FloatingBallService 的轮询，不再启动第二个定时器。
      FloatingBallService.setInlineHandler((status: FloatingStatus | null): string => {
        if (!status || this.closed) {
          this.onVoiceTarget('');
          return '';
        }
        this.acceptStatus(status);
        return this.voiceLine();
      }, this.onExitMode);
      return;
    }
    if (this.mainForeground && !this.voiceControl) {
      this.closeSelf();
      return;
    }
    this.tick().catch((_err: Object) => {});
    this.timer = setInterval((): void => {
      this.tick().catch((_err: Object) => {});
    }, this.voiceControl ? 400 : 2000);
  }

  aboutToDisappear(): void {
    this.closed = true;
    if (this.embedded) FloatingBallService.setInlineHandler();
    this.onVoiceTarget('');
    if (this.timer >= 0) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  private onMainForegroundChanged(): void {
    if (this.voiceControl) return;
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
        this.onVoiceTarget('');
        return;
      }
      const status = await fetchFloatingStatus(origin, this.voiceControl);
      if (this.closed) return;
      if (status === null) {
        this.onVoiceTarget('');
        return;
      }
      if (this.voiceControl ? status.realtime !== true || AppStorage.get<boolean>('dshRealtimeInline') === true :
        status.enabled !== true) {
        this.closeSelf();
        return;
      }
      this.acceptStatus(status);
      if (status.moveAside === true && this.voiceControl) {
        FloatingBallService.moveAside();
      }
      if (this.voiceControl) return;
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

  private acceptStatus(status: FloatingStatus): void {
    const switching: boolean = this.embedded && AppStorage.get<boolean>('dshFloatingCustomAlive') === true;
    this.onVoiceTarget(switching ? '' : (status.voiceTarget ?? ''));
    this.running = status.deviceRunning === true;
    this.title = status.deviceIntent || status.title || '空闲';
    this.content = status.deviceHint || status.content || '';
  }

  private voiceLine(): string {
    return this.caption || this.micNote || (this.micActive ? '常听中 · ' : '') + this.content;
  }

  private closeSelf(): void {
    if (this.closed || this.embedded) {
      return;
    }
    this.closed = true;
    this.onVoiceTarget('');
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      ctx.terminateSelf().catch((_err: Object): void => {});
    } catch (e) { /* 已销毁 */ }
  }

  private openMain(): void {
    if (this.closed || this.embedded) {
      return;
    }
    if (this.voiceControl) {
      const ctx = getContext(this) as common.UIAbilityContext;
      ctx.startAbility({ bundleName: ctx.abilityInfo.bundleName, moduleName: ctx.abilityInfo.moduleName,
        abilityName: 'EntryAbility' }).catch((_e: Object): void => {});
      return;
    }
    this.closed = true;
    this.onVoiceTarget('');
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

  @Builder
  soundBar(h: number) {
    Column()
      .width(3)
      .height(this.micActive ? (this.hearing ? h : Math.ceil(h * 0.52)) : 3)
      .borderRadius(2)
      .backgroundColor(this.fgColor)
      .opacity(this.micActive ? 1 : 0.45)
      .animation({ duration: 160 })
  }

  build() {
    Row({ space: 8 }) {
      if (this.voiceControl) {
        Row({ space: 3 }) {
          this.soundBar(12)
          this.soundBar(22)
          this.soundBar(31)
          this.soundBar(19)
          this.soundBar(11)
        }
        .margin({ right: 4 })
        .accessibilityText(this.micActive ? '正在收音' : '未收音')
      }
      Column({ space: 2 }) {
        Text(this.title)
          .fontSize(14)
          .fontWeight(600)
          .fontColor(this.fgColor)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
        Text(this.voiceLine())
          .fontSize(this.caption.length > 0 ? 13 : 11)
          .fontColor(this.fgColor)
          .opacity(this.caption.length > 0 ? 1 : 0.82)
          .maxLines(this.caption.length > 0 ? 2 : 1)
          .ellipsisMode(this.caption.length > 0 ? EllipsisMode.START : EllipsisMode.END)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')
      }
      .layoutWeight(1)
      .height('100%')
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Start)
      .onClick((): void => { this.openMain(); })
      if (this.voiceControl && this.running) {
        Button({ type: ButtonType.Circle }) {
          Column().width(14).height(14).borderRadius(3).backgroundColor(this.fgColor)
        }
          .backgroundColor('#30FFFFFF')
          .width(40)
          .height(40)
          .accessibilityText('停止当前任务')
          .onClick((): void => { this.onStopTask(); })
      }
      if (this.voiceControl) {
        Button('×', { type: ButtonType.Circle })
          .fontColor(this.fgColor)
          .fontSize(24)
          .backgroundColor('#30FFFFFF')
          .width(40)
          .height(40)
          .accessibilityText('退出MOSS伴随')
          .onClick((): void => { this.onExitMode(); })
      }
    }
    .width('100%')
    .height('100%')
    .padding({ left: 18, right: 14, top: 10, bottom: 10 })
    .borderRadius(24)
    .backgroundColor(this.cardBackground())
    .clip(true)
  }
}
