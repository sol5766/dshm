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
 * 沿用 FloatingBallAbility / PetAbility 的「置顶透明宿主主窗 + 透明子窗」模式：
 * 宿主主窗 24×24 只做定位锚点；子窗承载 pages/CompanionOverlay 的原生交互条。
 * 子窗不抢焦点（setWindowFocusable(false)），用户可在其他应用前台时点击/说话操作
 * 当前屏幕；页面内所有网络请求与语音识别都在主进程内完成。
 */
export default class CompanionAbility extends UIAbility {
  private hostWin: window.Window | undefined = undefined;
  private overlaySub: window.Window | undefined = undefined;

  onCreate(_want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'CompanionAbility onCreate');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/CompanionHost', (err: BusinessError): void => {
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
    const margin: number = Math.round(16 * density);
    const maxW: number = Math.round(500 * density);
    const minW: number = Math.round(320 * density);
    const overlayW: number = Math.min(maxW, Math.max(minW, d.width - margin * 2));
    const overlayH: number = Math.round(248 * density);
    const bottomInset: number = Math.round(96 * density);
    const x: number = Math.max(margin, Math.round((d.width - overlayW) / 2));
    const maxY: number = Math.max(margin, d.height - overlayH - margin);
    const y: number = Math.min(maxY, Math.max(margin, d.height - overlayH - bottomInset));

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
    await host.resize(24, 24);
    host.setWindowDecorVisible(false);
    host.setWindowTitleButtonVisible(false, false, false);
    /* 默认不置顶；用户点悬浮条上的置顶按钮后才常驻最上层。 */
    try {
      await host.setWindowTopmost(false);
    } catch (_e) { /* 忽略 */ }
    try {
      await host.setWindowFocusable(false);
    } catch (_e) { /* 忽略 */ }

    const options: window.SubWindowOptions = {
      title: 'DshCompanion',
      decorEnabled: false,
      outlineEnabled: false
    };
    const sub: window.Window = await stage.createSubWindowWithOptions('DshCompanion', options);
    this.overlaySub = sub;
    CompanionWindowHolder.attach(host, sub, d.width, d.height, density);
    await sub.resize(overlayW, overlayH);
    await sub.moveWindowTo(x, y);
    await sub.setUIContent('pages/CompanionOverlay');
    try {
      sub.setWindowBackgroundColor('#00000000');
    } catch (_e) { /* 忽略 */ }
    try {
      await sub.setWindowCornerRadius(0);
    } catch (_e) { /* 忽略 */ }
    try {
      sub.setWindowShadowRadius(0);
    } catch (_e) { /* 忽略 */ }
    try {
      await sub.setWindowFocusable(false);
    } catch (_e) { /* 忽略 */ }

    /* 宿主主窗只做置顶父窗，放到屏幕角落，避免材质透明时从卡片背后露出锚点窗。 */
    await host.moveWindowTo(Math.max(0, d.width - 24), 0);
    await host.showWindow();
    await sub.showWindow();
    hilog.info(DOMAIN, TAG, 'companion overlay ready %{public}dx%{public}d', overlayW, overlayH);
  }

  onDestroy(): void {
    CompanionWindowHolder.detach();
    this.hostWin = undefined;
    this.overlaySub = undefined;
  }
}
