/**
 * 应用自绘悬浮球（PC / 平板）：两行文案（会话标题 + 任务状态）+ API 26 沉浸光感材质。
 * 由 FloatingBallAbility 的透明子窗承载；状态轮询 Host /dshm-floating/api/status，
 * 与手机/系统闪控球使用同一数据源，保证三端文案同步。
 */
import { common, ConfigurationConstant, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { fetchFloatingStatus } from '../system/FloatingBall';
import { KEY_THEME_MODE } from '../system/LocalPrefs';
import { tintedMaterial } from '../ui/ImmersiveMaterialKit';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/floating-overlay';

function originOfUrl(raw: string): string {
  const trimmed: string = raw.trim();
  const match: RegExpMatchArray | null = trimmed.match(/^https?:\/\/[^/]+/);
  return match === null ? '' : match[0];
}

@Component
export struct FloatingBallOverlay {
  @StorageProp(KEY_THEME_MODE) @Watch('onThemeSettingChanged') private themeSetting: string = 'system';
  @State private title: string = '空闲';
  @State private content: string = '--:--';
  @State private dark: boolean = false;
  private timer: number = -1;
  private tickBusy: boolean = false;
  private closed: boolean = false;

  aboutToAppear(): void {
    this.resolveDark();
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

  private onThemeSettingChanged(): void {
    this.resolveDark();
  }

  private resolveDark(): void {
    if (this.themeSetting === 'dark') {
      this.dark = true;
      return;
    }
    if (this.themeSetting === 'light') {
      this.dark = false;
      return;
    }
    try {
      const ctx = getContext(this) as common.UIAbilityContext;
      this.dark = ctx.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
    } catch (e) {
      this.dark = false;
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
      ctx.startAbility(want).catch((_err: Object): void => {});
      setTimeout((): void => {
        try {
          ctx.terminateSelf().catch((_err: Object): void => {});
        } catch (e) { /* ignore */ }
      }, 180);
    } catch (e) { /* ignore */ }
  }

  build() {
    WithTheme({ colorMode: this.dark ? ThemeColorMode.DARK : ThemeColorMode.LIGHT }) {
      Stack({ alignContent: Alignment.Center }) {
        Column({ space: 2 }) {
          Text(this.title)
            .fontSize(14)
            .fontWeight(600)
            .fontColor(this.dark ? '#F5F5F7' : '#182431')
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
          Text(this.content)
            .fontSize(11)
            .fontColor(this.dark ? '#A8A8AE' : '#66707A')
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
      .backgroundColor(this.dark ? '#CC101012' : '#CCFFFFFF')
      .systemMaterial(tintedMaterial('regular', true, '', true))
      .clip(true)
      .onClick(() => {
        this.openMain();
      })
    }
  }
}
