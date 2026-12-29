import { SmartGestureController, UIContext } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';

const TAG = 'WatchGesture';

// API 26 智慧手势（敲一敲 / 划一划）独立控制器。
// 注意：不要注册返回 GestureHandlingResolution(false) 的 monitor，否则会吞掉系统默认的敲一敲/划一划动作。
// 在组件上配合 .id(...) 和 .smartGestureShortcut({ enabled: true, selectable: true, action: GestureShortcut.PRIMARY }) 使用。
export class WatchGestures {
  private static controller?: SmartGestureController;
  private static enabled: boolean = false;

  static enable(uiContext: UIContext): boolean {
    if (WatchGestures.enabled) return true;
    try {
      const ctrl = uiContext.getSmartGestureController();
      ctrl.enableSmartTapAndSlideGestures(true);
      WatchGestures.controller = ctrl;
      WatchGestures.enabled = true;
      hilog.info(0x0000, TAG, 'smart tap & slide gestures enabled');
      return true;
    } catch (e) {
      hilog.warn(0x0000, TAG, 'smart gesture unsupported: %{public}s', (e as Error)?.message || '');
      return false;
    }
  }

  static disable(): void {
    if (!WatchGestures.controller) return;
    try {
      WatchGestures.controller.enableSmartTapAndSlideGestures(false);
    } catch (_) {}
    WatchGestures.enabled = false;
    WatchGestures.controller = undefined;
  }

  static isEnabled(): boolean {
    return WatchGestures.enabled;
  }
}
