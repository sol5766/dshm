import { vibrator } from '@kit.SensorServiceKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const TAG = 'WatchHaptics';

// 轻触感反馈封装：在不支持或权限受限时静默降级，不打断主流程。
export class WatchHaptics {
  static tap(): void {
    WatchHaptics.pulse(20);
  }

  static success(): void {
    WatchHaptics.pulse(45);
  }

  static error(): void {
    WatchHaptics.pulse(90);
  }

  static pulse(durationMs: number): void {
    try {
      vibrator.startVibration(
        { type: 'time', duration: durationMs },
        { id: 0, usage: 'unknown' }
      ).catch((err: Error) => {
        hilog.debug(0x0000, TAG, 'vibrate rejected: %{public}s', err?.message || '');
      });
    } catch (e) {
      hilog.debug(0x0000, TAG, 'vibrate unavailable: %{public}s', (e as Error)?.message || '');
    }
  }
}
