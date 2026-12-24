import type { DesktopAccountNotices } from './DesktopAccountNotices';
import type { DesktopAccountDetailsAccess } from './DesktopAccountDetails';
import type { DesktopGeneralHostAccess } from './DesktopGeneralHostPreferences';
import type { DesktopModelProviderAccess } from './DesktopModelProviderReadiness';
import type { DesktopCodingToolsSnapshot } from './DesktopCodingTools';
import type { DesktopHostActions } from './DesktopHostActions';
import type { DesktopPresetDefaultSync } from './DesktopPresetDefaults';
import type { DesktopRemoteFeedbackAccess } from './DesktopRemoteFeedback';
import { DesktopRemoteFeedbackSheetToast } from './DesktopRemoteFeedbackToast';
import { image } from '@kit.ImageKit';
import { motionDuration } from 'platform';
import { subscribeDesktopAppearance, takeSettingsFadeSnapshot } from './DesktopAppearance';
import lazy { IndexContent } from '../pages/IndexContent';

export interface DesktopSettingsSize {
  compact: boolean;
  width: number;
  height: number;
}

export function desktopSettingsSize(width: number, height: number): DesktopSettingsSize {
  const compact = width < 768;
  // 随包 WebUI 的设置面板是固定的 824×800（SettingsRoot.module.css 的 .panel：width 824、
  // height min(800, 100vh - 2*24)、max-width 100vw - 48），原生按同一对尺寸居中。
  return { compact: compact, width: Math.max(1, compact ? width : Math.min(824, width - 48)),
    height: Math.max(1, compact ? height : Math.min(800, height - 48)) };
}

export interface DesktopSettingsSurfaceParams {
  compact: boolean;
  mode: ThemeColorMode;
  ownerEpoch: number;
  section: string;
  /** 宿主启动链接（已认证）。「原始插件接口」分区用它做同源沙箱页的地址。 */
  launchUrl: string;
  accountNotices?: DesktopAccountNotices;
  accountDetails?: DesktopAccountDetailsAccess;
  host?: DesktopHostActions;
  remoteFeedback?: DesktopRemoteFeedbackAccess;
  generalHost?: DesktopGeneralHostAccess;
  modelProviders?: DesktopModelProviderAccess;
  codingTools: DesktopCodingToolsSnapshot;
  changeCodingTools: (enabled: boolean) => void;
  close: () => void;
  startCreator: () => void;
  capturePresetDefaultSync: () => DesktopPresetDefaultSync | undefined;
  fontSizeKey: (event: KeyEvent) => boolean;
  selectSection: (section: string) => void;
  openWebSection: (section: string) => void;
  /** 「兼容模式」分区：`asDefault` 为真 = 把 WebUI 设为默认入口。 */
  openWebCompatibility: (asDefault: boolean) => void;
  openPlugins: () => void;
}

/**
 * 设置面板自己的深浅色过渡遮罩。
 *
 * 【为什么不在工作台页面做】设置是 bindSheet：它盖在页面最上层，且面板打开
 * 期间底下页面不重绘（真机实测：页面颜色要等面板关闭才更新）。页面级的窗口
 * 快照被面板挡住，用户根本看不到。唯一可见的表面是面板本身，所以由
 * DesktopThemeSettings 在点选项时先截面板、再发布外观；这里把旧面板截图
 * 盖回面板上淡出，视觉上就是面板自己化开到新主题。
 */
@Component
struct DesktopSettingsThemeFade {
  @State private pixel?: image.PixelMap = undefined;
  @State private fadeOpacity: number = 0;
  private unsubscribe?: () => void;
  private fadeEpoch: number = 0;

  aboutToAppear(): void {
    // 换主题会让设置面板整块重建，旧遮罩与它的像素一起销毁。先取走暂存的面板截图，
    // 让**新的**遮罩从第一帧就盖着旧样子淡出；否则重建那一帧没有任何东西遮挡，面板黑一下。
    const pending: image.PixelMap | undefined = takeSettingsFadeSnapshot();
    if (pending !== undefined) { this.play(pending); }
    this.unsubscribe = subscribeDesktopAppearance(
      (_value: string, snapshot?: image.PixelMap): void => {
        if (snapshot === undefined) { return; }
        this.play(snapshot);
      });
  }

  aboutToDisappear(): void {
    if (this.unsubscribe !== undefined) {
      this.unsubscribe();
      this.unsubscribe = undefined;
    }
    this.fadeEpoch++;
    this.release();
  }

  private play(snapshot: image.PixelMap): void {
    this.release();
    this.fadeEpoch++;
    this.pixel = snapshot;
    this.fadeOpacity = 1;
    const epoch: number = this.fadeEpoch;
    this.getUIContext().animateTo({
      // 跟随系统「减弱动效」：为 0 时直接落到新主题，不做淡出。
      duration: motionDuration(260, this.getUIContext().getHostContext()),
      curve: Curve.FastOutSlowIn,
      onFinish: (): void => {
        if (epoch !== this.fadeEpoch) { return; }
        this.release();
      }
    }, (): void => {
      this.fadeOpacity = 0;
    });
  }

  private release(): void {
    const pixel: image.PixelMap | undefined = this.pixel;
    this.pixel = undefined;
    this.fadeOpacity = 0;
    if (pixel !== undefined) {
      pixel.release().catch((): void => {});
    }
  }

  build() {
    if (this.pixel !== undefined) {
      Image(this.pixel)
        .width('100%').height('100%')
        .objectFit(ImageFit.Fill)
        .interpolation(ImageInterpolation.Medium)
        .opacity(this.fadeOpacity)
        .hitTestBehavior(HitTestMode.None)
        .accessibilityLevel('no-hide-descendants')
    }
  }
}

@Builder
export function buildDesktopSettingsSurface(params: DesktopSettingsSurfaceParams) {
  // The retained sheet needs an explicit palette even when the preference follows the system.
  WithTheme({ colorMode: params.mode }) {
    Stack() {
      // Host handles are mount-only on the settings page and its descendants.
      ForEach([params.ownerEpoch], (_epoch: number): void => {
        IndexContent({ desktopSection: params.section, desktopSettingsCompact: params.compact,
          desktopLaunchUrl: params.launchUrl,
          desktopAccountNotices: params.accountNotices, desktopAccountDetails: params.accountDetails,
          desktopAccountHost: params.host, desktopGeneralHost: params.generalHost, desktopModelProviders: params.modelProviders,
          desktopRemoteFeedback: params.remoteFeedback, desktopCodingTools: params.codingTools,
          onDesktopCodingToolsChange: params.changeCodingTools, onCloseSettings: params.close, onStartPresetCreator: params.startCreator,
          capturePresetDefaultSync: params.capturePresetDefaultSync,
          onDesktopFontSizeKey: params.fontSizeKey,
          onSettingsSection: params.selectSection, onOpenWebSettingsSection: params.openWebSection,
          onOpenWebCompatibility: params.openWebCompatibility,
          onOpenPlugins: params.openPlugins })
        if (params.remoteFeedback !== undefined) {
          DesktopRemoteFeedbackSheetToast({ feedback: params.remoteFeedback })
        }
      }, (epoch: number): string => epoch.toString())
      // 外观切换时旧面板截图盖在最上面；DesktopThemeSettings 截图靠这个 id。
      DesktopSettingsThemeFade()
    }.width('100%').height('100%').id('desktopSettingsSurfaceRoot')
  }
}
