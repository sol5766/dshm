/**
 * 系统栏显隐（真沉浸）控制器。
 *
 * 与「只做避让」区分：本控制器调用 `setWindowSystemBarEnable()` 真正隐藏
 * 状态栏 / 三键导航，用于网页全屏视频、图片灯箱这类"内容即全部"的场景。
 *
 * 纪律：
 *   · **引用计数**：多个全屏入口叠加时只在最外层隐藏、最外层退出时恢复；
 *   · **幂等**：重复 enter/exit 不会反复打系统接口；
 *   · **失败静默**：老系统/受限窗口不支持时只记日志，页面布局不受影响；
 *   · 退出恢复 `['status','navigation']`，与 EntryAbility 的全屏布局互补。
 */
import { window } from '@kit.ArkUI';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A3;
const TAG: string = 'platform/immersive-bars';

/** 2in1 / PC 没有可隐藏的状态栏/三键导航，`setWindowSystemBarEnable` 在该形态不可用。 */
function barsSupported(): boolean {
  return deviceInfo.deviceType !== '2in1' && deviceInfo.deviceType !== 'pc';
}

export class ImmersiveBars {
  private static depth: number = 0;
  private static target: window.Window | undefined = undefined;

  /** 进入真沉浸：隐藏状态栏与导航条（引用计数 +1）。 */
  static async enter(win: window.Window | undefined): Promise<void> {
    ImmersiveBars.depth += 1;
    if (ImmersiveBars.depth > 1) {
      return;
    }
    if (win === undefined) {
      return;
    }
    ImmersiveBars.target = win;
    if (!barsSupported()) {
      return;
    }
    try {
      await win.setWindowSystemBarEnable([]);
      hilog.info(DOMAIN, TAG, 'system bars hidden');
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'hide system bars failed code=%{public}d', err.code);
    }
  }

  /** 退出真沉浸：引用计数归零时恢复状态栏与导航条。 */
  static async exit(): Promise<void> {
    if (ImmersiveBars.depth > 0) {
      ImmersiveBars.depth -= 1;
    }
    if (ImmersiveBars.depth > 0) {
      return;
    }
    const win: window.Window | undefined = ImmersiveBars.target;
    ImmersiveBars.target = undefined;
    if (win === undefined || !barsSupported()) {
      return;
    }
    try {
      await win.setWindowSystemBarEnable(['status', 'navigation']);
      hilog.info(DOMAIN, TAG, 'system bars restored');
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'restore system bars failed code=%{public}d', err.code);
    }
  }

  /** 当前是否处于真沉浸（供预览页决定返回手势行为）。 */
  static isActive(): boolean {
    return ImmersiveBars.depth > 0;
  }
}
