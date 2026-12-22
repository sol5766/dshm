import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'companion-window';

/**
 * 伴随悬浮条子窗句柄与窗口几何操作（拖动、缩放、置顶）。
 *
 * 页面与 CompanionAbility 共享同一静态句柄；窗口坐标均为物理像素，手势偏移为 vp，
 * 由持有者统一按 densityPixels 换算并限制在屏幕范围内。
 */
export class CompanionWindowHolder {
  static host: window.Window | undefined = undefined;
  static sub: window.Window | undefined = undefined;
  static screenW: number = 0;
  static screenH: number = 0;
  static density: number = 3;
  static pinned: boolean = false;

  private static startLeft: number = 0;
  private static startTop: number = 0;
  private static startW: number = 0;
  private static startH: number = 0;
  private static interacting: boolean = false;
  private static lastX: number = Number.NaN;
  private static lastY: number = Number.NaN;
  private static lastW: number = Number.NaN;
  private static lastH: number = Number.NaN;
  private static lassoActive: boolean = false;
  private static lassoLeft: number = 0;
  private static lassoTop: number = 0;
  private static lassoW: number = 0;
  private static lassoH: number = 0;

  static attach(host: window.Window, sub: window.Window,
    screenW: number, screenH: number, density: number): void {
    CompanionWindowHolder.host = host;
    CompanionWindowHolder.sub = sub;
    CompanionWindowHolder.screenW = screenW;
    CompanionWindowHolder.screenH = screenH;
    CompanionWindowHolder.density = density > 0 ? density : 3;
    CompanionWindowHolder.pinned = false;
    CompanionWindowHolder.interacting = false;
    CompanionWindowHolder.lastX = Number.NaN;
    CompanionWindowHolder.lastY = Number.NaN;
    CompanionWindowHolder.lastW = Number.NaN;
    CompanionWindowHolder.lastH = Number.NaN;
    CompanionWindowHolder.lassoActive = false;
  }

  static detach(): void {
    CompanionWindowHolder.host = undefined;
    CompanionWindowHolder.sub = undefined;
    CompanionWindowHolder.interacting = false;
    CompanionWindowHolder.pinned = false;
    CompanionWindowHolder.lassoActive = false;
  }

  private static currentRect(): window.Rect | undefined {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) {
      return undefined;
    }
    try {
      const rect: window.Rect = sub.getWindowProperties().windowRect;
      if (rect.width > 0 && rect.height > 0) {
        return rect;
      }
    } catch (_e) { /* 忽略 */ }
    return undefined;
  }

  static beginMove(): void {
    const rect: window.Rect | undefined = CompanionWindowHolder.currentRect();
    if (rect === undefined) {
      return;
    }
    CompanionWindowHolder.startLeft = rect.left;
    CompanionWindowHolder.startTop = rect.top;
    CompanionWindowHolder.startW = rect.width;
    CompanionWindowHolder.startH = rect.height;
    CompanionWindowHolder.lastX = rect.left;
    CompanionWindowHolder.lastY = rect.top;
    CompanionWindowHolder.interacting = true;
  }

  static updateMove(dxVp: number, dyVp: number): void {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (!CompanionWindowHolder.interacting || sub === undefined) {
      return;
    }
    const density: number = CompanionWindowHolder.density;
    const maxX: number = Math.max(0, CompanionWindowHolder.screenW - CompanionWindowHolder.startW);
    const maxY: number = Math.max(0, CompanionWindowHolder.screenH - CompanionWindowHolder.startH);
    const x: number = Math.min(maxX, Math.max(0,
      CompanionWindowHolder.startLeft + Math.round(dxVp * density)));
    const y: number = Math.min(maxY, Math.max(0,
      CompanionWindowHolder.startTop + Math.round(dyVp * density)));
    if (x === CompanionWindowHolder.lastX && y === CompanionWindowHolder.lastY) {
      return;
    }
    CompanionWindowHolder.lastX = x;
    CompanionWindowHolder.lastY = y;
    try {
      const moving: Promise<void> = sub.moveWindowTo(x, y);
      if (moving !== undefined && moving !== null && typeof moving.catch === 'function') {
        moving.catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, '拖动移动被拒绝 code=%{public}d', e.code);
        });
      }
    } catch (e) {
      hilog.debug(DOMAIN, TAG, '拖动移动异常：%{public}s', (e as BusinessError).message);
    }
  }

  static endMove(): void {
    CompanionWindowHolder.interacting = false;
  }

  static beginResize(): void {
    const rect: window.Rect | undefined = CompanionWindowHolder.currentRect();
    if (rect === undefined) {
      return;
    }
    CompanionWindowHolder.startLeft = rect.left;
    CompanionWindowHolder.startTop = rect.top;
    CompanionWindowHolder.startW = rect.width;
    CompanionWindowHolder.startH = rect.height;
    CompanionWindowHolder.lastW = rect.width;
    CompanionWindowHolder.lastH = rect.height;
    CompanionWindowHolder.interacting = true;
  }

  static updateResize(dwVp: number, dhVp: number): void {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (!CompanionWindowHolder.interacting || sub === undefined) {
      return;
    }
    const density: number = CompanionWindowHolder.density;
    const minW: number = Math.round(420 * density);
    const minH: number = Math.round(230 * density);
    const maxW: number = Math.max(minW, CompanionWindowHolder.screenW - CompanionWindowHolder.startLeft);
    const maxH: number = Math.max(minH, CompanionWindowHolder.screenH - CompanionWindowHolder.startTop);
    const w: number = Math.min(maxW, Math.max(minW,
      CompanionWindowHolder.startW + Math.round(dwVp * density)));
    const h: number = Math.min(maxH, Math.max(minH,
      CompanionWindowHolder.startH + Math.round(dhVp * density)));
    if (w === CompanionWindowHolder.lastW && h === CompanionWindowHolder.lastH) {
      return;
    }
    CompanionWindowHolder.lastW = w;
    CompanionWindowHolder.lastH = h;
    try {
      const resizing: Promise<void> = sub.resize(w, h);
      if (resizing !== undefined && resizing !== null && typeof resizing.catch === 'function') {
        resizing.catch((e: BusinessError): void => {
          hilog.debug(DOMAIN, TAG, '缩放被拒绝 code=%{public}d', e.code);
        });
      }
    } catch (e) {
      hilog.debug(DOMAIN, TAG, '缩放异常：%{public}s', (e as BusinessError).message);
    }
  }

  static endResize(): void {
    CompanionWindowHolder.interacting = false;
  }

  /** 进入圈选：记住原悬浮条位置，把子窗铺满整屏承载透明圈选层。 */
  static async enterLasso(): Promise<boolean> {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    const rect: window.Rect | undefined = CompanionWindowHolder.currentRect();
    if (sub === undefined || rect === undefined || CompanionWindowHolder.screenW <= 0 || CompanionWindowHolder.screenH <= 0) {
      return false;
    }
    CompanionWindowHolder.lassoLeft = rect.left;
    CompanionWindowHolder.lassoTop = rect.top;
    CompanionWindowHolder.lassoW = rect.width;
    CompanionWindowHolder.lassoH = rect.height;
    try {
      await sub.resize(CompanionWindowHolder.screenW, CompanionWindowHolder.screenH);
      await sub.moveWindowTo(0, 0);
      CompanionWindowHolder.lassoActive = true;
      return true;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, '进入圈选失败 code=%{public}d %{public}s', err.code, err.message);
      return false;
    }
  }

  /** 截屏前把子窗缩成右下角 8x8 透明块，避免把圈选 UI 拍进截图。 */
  static async shrinkForCapture(): Promise<boolean> {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) return false;
    try {
      await sub.resize(8, 8);
      await sub.moveWindowTo(Math.max(0, CompanionWindowHolder.screenW - 8),
        Math.max(0, CompanionWindowHolder.screenH - 8));
      return true;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, '圈选缩窗失败 code=%{public}d %{public}s', err.code, err.message);
      return false;
    }
  }

  /** 结束圈选/截屏后恢复悬浮条原来的位置与大小。 */
  static async restoreLasso(): Promise<void> {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) return;
    try {
      if (CompanionWindowHolder.lassoW > 0 && CompanionWindowHolder.lassoH > 0) {
        await sub.resize(CompanionWindowHolder.lassoW, CompanionWindowHolder.lassoH);
        await sub.moveWindowTo(CompanionWindowHolder.lassoLeft, CompanionWindowHolder.lassoTop);
      }
      await sub.showWindow();
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, '恢复悬浮条失败 code=%{public}d %{public}s', err.code, err.message);
    } finally {
      CompanionWindowHolder.lassoActive = false;
    }
  }

  /** 切换手动置顶；失败返回当前状态。 */
  static async togglePinned(): Promise<boolean> {
    return await CompanionWindowHolder.setPinned(!CompanionWindowHolder.pinned);
  }

  static async setPinned(pinned: boolean): Promise<boolean> {
    const host: window.Window | undefined = CompanionWindowHolder.host;
    if (host === undefined) {
      return CompanionWindowHolder.pinned;
    }
    try {
      await host.setWindowTopmost(pinned);
      CompanionWindowHolder.pinned = pinned;
      hilog.info(DOMAIN, TAG, '伴随悬浮条置顶=%{public}s', String(pinned));
      return pinned;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, '切换置顶失败 code=%{public}d %{public}s', err.code, err.message);
      return CompanionWindowHolder.pinned;
    }
  }
}
