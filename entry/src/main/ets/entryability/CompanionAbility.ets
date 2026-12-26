import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window, display } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { CompanionWindowHolder } from '../pages/CompanionWindowHolder';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'companion-ability';

/**
 * 语音/屏幕伴随悬浮条（PC / 2in1，方案 B 第一版）。
 *
 * 单窗口透明悬浮条直接承载 pages/CompanionOverlay：桌面态是紧凑胶囊（气泡出现时
 * 底边锚定向上展开），点击设置后同窗口切换为较大的 MOSS 设置面板。
 * 窗口不抢焦点（setWindowFocusable(false)），用户可在其他应用前台时点击/说话操作
 * 当前屏幕；页面内所有网络请求与语音识别都在主进程内完成。
 */
export default class CompanionAbility extends UIAbility {
  private hostWin: window.Window | undefined = undefined;

  onCreate(_want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'CompanionAbility onCreate');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/CompanionOverlay', (err: BusinessError): void => {
      if (err.code !== 0) {
        hilog.error(DOMAIN, TAG, 'loadContent failed: %{public}d', err.code);
        return;
      }
      windowStage.getMainWindow().then((win: window.Window): void => {
        this.setup(windowStage, win).catch((e: BusinessError): void => {
          hilog.error(DOMAIN, TAG, 'setup failed: %{public}d %{public}s', e.code, e.message);
          try {
            this.context.terminateSelf().catch((_err: Object): void => {});
          } catch (_e) { /* ignore */ }
        });
      }).catch((e: BusinessError): void => {
        hilog.error(DOMAIN, TAG, 'getMainWindow failed: %{public}d', e.code);
      });
    });
  }

  private async setup(stage: window.WindowStage, host: window.Window): Promise<void> {
    const d: display.Display = display.getDefaultDisplaySync();
    const density: number = d.densityPixels > 0 ? d.densityPixels : 3;

    this.hostWin = host;
    try {
      host.setWindowBackgroundColor('#00000000');
    } catch (_e) { /* 旧版本忽略 */ }
    try {
      await host.setWindowShadowEnabled(false);
    } catch (_e) { /* 忽略 */ }
    try {
      host.setWindowContainerColor('#00000000', '#00000000');
    } catch (_e) { /* 忽略 */ }
    try {
      await host.setWindowLimits({ minWidth: 40, minHeight: 40 }, true);
    } catch (_e) { /* 忽略 */ }
    host.setWindowDecorVisible(false);
    host.setWindowTitleButtonVisible(false, false, false);
    /* 默认不置顶；用户点悬浮条上的置顶按钮后才常驻最上层。 */
    try {
      await host.setWindowTopmost(false);
    } catch (_e) { /* 忽略 */ }
    try {
      await host.setWindowFocusable(false);
    } catch (_e) { /* 忽略 */ }

    /*
     * 单窗口形态：主窗直接承载悬浮条，不再额外创建「24×24 锚点主窗 + 子窗」。
     * 依据 2026-12-23 真机反馈：多出来的透明/空白窗来自锚点主窗，Alt+Tab 里会多一张卡片。
     */
    CompanionWindowHolder.attach(host, host, d.width, d.height, density);
    await CompanionWindowHolder.applyInitialLayout();
    try {
      await host.setWindowCornerRadius(Math.round(24 * density));
    } catch (_e) { /* 忽略 */ }
    try {
      host.setWindowShadowRadius(0);
    } catch (_e) { /* 忽略 */ }
    try {
      await host.setWindowTitle('DSHM MOSS');
    } catch (_e) { /* 忽略 */ }
    try {
      /* P1-3：防截屏隐私模式——实时视觉/CUA 截图不包含MOSS悬浮条本身，避免模型点到自己的浮窗。 */
      await host.setWindowPrivacyMode(true);
    } catch (_e) { /* 系统不支持时静默回退 */ }
    await host.showWindow();
    hilog.info(DOMAIN, TAG, 'companion overlay ready');
  }

  onDestroy(): void {
    CompanionWindowHolder.detach();
    this.hostWin = undefined;
  }
}
