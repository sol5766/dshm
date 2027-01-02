import { display, window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'companion-window';

/* 桌面态 / 设置页的窗口尺寸（vp）。桌面胶囊底边锚定：气泡出现时只向上长，不让胶囊跳动。 */
const COMPACT_WIDTH_VP: number = 460;
const COMPACT_MIN_WIDTH_VP: number = 320;
const COMPACT_BAR_HEIGHT_VP: number = 72;
const COMPACT_BUBBLE_HEIGHT_VP: number = 172;
const COMPACT_EXPANDED_HEIGHT_VP: number = 288;
const SCREEN_MARGIN_VP: number = 16;
const BOTTOM_INSET_VP: number = 96;
const SETTINGS_WIDTH_VP: number = 480;
const SETTINGS_MAX_HEIGHT_VP: number = 640;
const SETTINGS_MIN_HEIGHT_VP: number = 360;

interface CompanionRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 伴随悬浮条窗口句柄与几何操作（拖动、桌面高度切换、设置页展开/恢复、置顶）。
 *
 * 页面与 CompanionAbility 共享同一静态句柄；窗口坐标均为物理像素，页面只通过
 * `applyCompactMode(mode)` / `openSettingsPanel()` / `closeSettingsPanel()` 表达意图，
 * 这里统一串行执行 resize + moveWindowTo，避免快速切换气泡/设置时窗口矩形互相覆盖。
 */
export class CompanionWindowHolder {
  static host: window.Window | undefined = undefined;
  static sub: window.Window | undefined = undefined;
  static screenW: number = 0;
  static screenH: number = 0;
  static density: number = 3;
  static pinned: boolean = false;

  /** 当前期望的桌面高度档位：0 仅胶囊 / 1 气泡折叠 / 2 气泡展开。 */
  private static desiredCompactMode: number = 0;
  private static settingsOpen: boolean = false;
  private static savedLeft: number = Number.NaN;
  private static savedTop: number = Number.NaN;
  private static savedWidth: number = Number.NaN;
  private static savedHeight: number = Number.NaN;
  private static startLeft: number = 0;
  private static startTop: number = 0;
  private static startW: number = 0;
  private static startH: number = 0;
  private static interacting: boolean = false;
  private static lastX: number = Number.NaN;
  private static lastY: number = Number.NaN;
  private static layoutChain: Promise<void> = Promise.resolve();
  /** 手机/平板在主界面底部内嵌渲染，用 AppStorage 面板高度代替窗口尺寸调整。 */
  static embedded: boolean = false;

  static setEmbedded(on: boolean): void {
    CompanionWindowHolder.embedded = on;
    if (on) {
      CompanionWindowHolder.desiredCompactMode = 0;
      CompanionWindowHolder.settingsOpen = false;
      CompanionWindowHolder.applyEmbeddedHeight(0, false);
    }
  }

  private static embeddedHeightVp(mode: number, settings: boolean): number {
    if (settings) {
      let screenH: number = 800;
      try {
        const d: display.Display = display.getDefaultDisplaySync();
        const density: number = d.densityPixels > 0 ? d.densityPixels : 3;
        screenH = Math.round(d.height / density);
      } catch (_e) { /* 使用默认上限 */ }
      return Math.min(SETTINGS_MAX_HEIGHT_VP, Math.max(SETTINGS_MIN_HEIGHT_VP, screenH - 32));
    }
    if (mode >= 2) return COMPACT_EXPANDED_HEIGHT_VP;
    if (mode === 1) return COMPACT_BUBBLE_HEIGHT_VP;
    return COMPACT_BAR_HEIGHT_VP;
  }

  private static applyEmbeddedHeight(mode: number, settings: boolean): void {
    AppStorage.setOrCreate<number>('dshCompanionPanelHeight', Math.round(CompanionWindowHolder.embeddedHeightVp(mode, settings)));
  }

  static attach(host: window.Window, sub: window.Window,
    screenW: number, screenH: number, density: number): void {
    CompanionWindowHolder.host = host;
    CompanionWindowHolder.sub = sub;
    CompanionWindowHolder.screenW = screenW;
    CompanionWindowHolder.screenH = screenH;
    CompanionWindowHolder.density = density > 0 ? density : 3;
    CompanionWindowHolder.pinned = false;
    CompanionWindowHolder.desiredCompactMode = 0;
    CompanionWindowHolder.settingsOpen = false;
    CompanionWindowHolder.savedLeft = Number.NaN;
    CompanionWindowHolder.savedTop = Number.NaN;
    CompanionWindowHolder.savedWidth = Number.NaN;
    CompanionWindowHolder.savedHeight = Number.NaN;
    CompanionWindowHolder.interacting = false;
    CompanionWindowHolder.lastX = Number.NaN;
    CompanionWindowHolder.lastY = Number.NaN;
    CompanionWindowHolder.layoutChain = Promise.resolve();
  }

  static detach(): void {
    CompanionWindowHolder.host = undefined;
    CompanionWindowHolder.sub = undefined;
    CompanionWindowHolder.interacting = false;
    CompanionWindowHolder.settingsOpen = false;
    CompanionWindowHolder.pinned = false;
  }

  private static currentRect(): CompanionRect | undefined {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) {
      return undefined;
    }
    try {
      const rect: window.Rect = sub.getWindowProperties().windowRect;
      if (rect.width > 0 && rect.height > 0) {
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      }
    } catch (_e) { /* 忽略 */ }
    return undefined;
  }

  private static compactWidthPx(): number {
    const density: number = CompanionWindowHolder.density;
    const margin: number = Math.round(SCREEN_MARGIN_VP * density);
    return Math.min(Math.round(COMPACT_WIDTH_VP * density),
      Math.max(Math.round(COMPACT_MIN_WIDTH_VP * density), CompanionWindowHolder.screenW - margin * 2));
  }

  private static compactHeightPx(mode: number): number {
    const density: number = CompanionWindowHolder.density;
    const margin: number = Math.round(SCREEN_MARGIN_VP * density);
    let vp: number = COMPACT_BAR_HEIGHT_VP;
    if (mode >= 2) {
      vp = COMPACT_EXPANDED_HEIGHT_VP;
    } else if (mode === 1) {
      vp = COMPACT_BUBBLE_HEIGHT_VP;
    }
    const maxH: number = Math.max(Math.round(COMPACT_BAR_HEIGHT_VP * density),
      CompanionWindowHolder.screenH - margin * 2);
    return Math.min(Math.round(vp * density), maxH);
  }

  private static defaultCompactRect(): CompanionRect {
    const density: number = CompanionWindowHolder.density;
    const margin: number = Math.round(SCREEN_MARGIN_VP * density);
    const width: number = CompanionWindowHolder.compactWidthPx();
    const height: number = CompanionWindowHolder.compactHeightPx(0);
    const x: number = Math.max(margin, Math.round((CompanionWindowHolder.screenW - width) / 2));
    const maxY: number = Math.max(margin, CompanionWindowHolder.screenH - height - margin);
    const y: number = Math.min(maxY, Math.max(margin,
      CompanionWindowHolder.screenH - height - Math.round(BOTTOM_INSET_VP * density)));
    return { left: x, top: y, width: width, height: height };
  }

  private static clamp(value: number, min: number, max: number): number {
    if (max < min) {
      return min;
    }
    return Math.min(max, Math.max(min, value));
  }

  private static async applyRect(sub: window.Window,
    x: number, y: number, w: number, h: number): Promise<void> {
    try {
      await sub.resize(w, h);
    } catch (e) {
      const err = e as BusinessError;
      hilog.debug(DOMAIN, TAG, '窗口尺寸调整失败 code=%{public}d', err.code ?? -1);
    }
    try {
      await sub.moveWindowTo(x, y);
    } catch (e) {
      const err = e as BusinessError;
      hilog.debug(DOMAIN, TAG, '窗口移动失败 code=%{public}d', err.code ?? -1);
    }
  }

  private static enqueue(task: () => Promise<void>): void {
    const run = async (): Promise<void> => {
      try {
        await task();
      } catch (e) {
        const err = e as BusinessError;
        hilog.debug(DOMAIN, TAG, '窗口布局任务失败 code=%{public}d', err.code ?? -1);
      }
    };
    CompanionWindowHolder.layoutChain = CompanionWindowHolder.layoutChain.then(run, run);
  }

  /** CompanionAbility 首次显示前：设置桌面胶囊默认尺寸与底部居中位置。 */
  static async applyInitialLayout(): Promise<void> {
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    CompanionWindowHolder.settingsOpen = false;
    CompanionWindowHolder.desiredCompactMode = 0;
    if (CompanionWindowHolder.embedded) {
      CompanionWindowHolder.applyEmbeddedHeight(0, false);
      return;
    }
    if (sub === undefined) {
      return;
    }
    const rect: CompanionRect = CompanionWindowHolder.defaultCompactRect();
    await CompanionWindowHolder.applyRect(sub, rect.left, rect.top, rect.width, rect.height);
  }

  /**
   * 桌面态高度切换：0 仅胶囊 / 1 气泡折叠 / 2 气泡展开。
   * 底边锚定向上生长；设置页打开期间只记录档位，关闭设置页时按最新档位恢复。
   */
  static applyCompactMode(mode: number): void {
    const nextMode: number = Math.max(0, Math.min(2, Math.round(mode)));
    CompanionWindowHolder.desiredCompactMode = nextMode;
    if (CompanionWindowHolder.settingsOpen) {
      return;
    }
    if (CompanionWindowHolder.embedded) {
      CompanionWindowHolder.applyEmbeddedHeight(nextMode, false);
      return;
    }
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) {
      return;
    }
    CompanionWindowHolder.enqueue(async (): Promise<void> => {
      if (CompanionWindowHolder.settingsOpen || CompanionWindowHolder.sub !== sub) {
        return;
      }
      const rect: CompanionRect | undefined = CompanionWindowHolder.currentRect();
      if (rect === undefined) {
        return;
      }
      const density: number = CompanionWindowHolder.density;
      const margin: number = Math.round(SCREEN_MARGIN_VP * density);
      const width: number = CompanionWindowHolder.compactWidthPx();
      const height: number = CompanionWindowHolder.compactHeightPx(nextMode);
      const bottom: number = rect.top + rect.height;
      const maxX: number = Math.max(margin, CompanionWindowHolder.screenW - width - margin);
      const maxY: number = Math.max(margin, CompanionWindowHolder.screenH - height - margin);
      const x: number = CompanionWindowHolder.clamp(
        Math.round(rect.left + (rect.width - width) / 2), margin, maxX);
      const y: number = CompanionWindowHolder.clamp(bottom - height, margin, maxY);
      if (x === rect.left && y === rect.top && width === rect.width && height === rect.height) {
        return;
      }
      hilog.debug(DOMAIN, TAG, '桌面布局 mode=%{public}d %{public}dx%{public}d',
        nextMode, width, height);
      await CompanionWindowHolder.applyRect(sub, x, y, width, height);
    });
  }

  /** 打开设置页：保存桌面胶囊位置，切换到较大的居中设置面板。 */
  static openSettingsPanel(): void {
    if (CompanionWindowHolder.settingsOpen) {
      return;
    }
    CompanionWindowHolder.settingsOpen = true;
    if (CompanionWindowHolder.embedded) {
      CompanionWindowHolder.applyEmbeddedHeight(CompanionWindowHolder.desiredCompactMode, true);
      return;
    }
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) {
      return;
    }
    /* 同步快照桌面胶囊矩形：之后窗口 resize 的系统回调不会污染恢复锚点。 */
    const base: CompanionRect = CompanionWindowHolder.currentRect()
      ?? CompanionWindowHolder.defaultCompactRect();
    CompanionWindowHolder.savedLeft = base.left;
    CompanionWindowHolder.savedTop = base.top;
    CompanionWindowHolder.savedWidth = base.width;
    CompanionWindowHolder.savedHeight = base.height;
    CompanionWindowHolder.enqueue(async (): Promise<void> => {
      if (CompanionWindowHolder.sub !== sub || !CompanionWindowHolder.settingsOpen) {
        return;
      }
      const density: number = CompanionWindowHolder.density;
      const margin: number = Math.round(SCREEN_MARGIN_VP * density);
      const width: number = Math.min(Math.round(SETTINGS_WIDTH_VP * density),
        Math.max(Math.round(320 * density), CompanionWindowHolder.screenW - margin * 2));
      const height: number = Math.min(Math.round(SETTINGS_MAX_HEIGHT_VP * density),
        Math.max(Math.round(SETTINGS_MIN_HEIGHT_VP * density), CompanionWindowHolder.screenH - margin * 2));
      const maxX: number = Math.max(margin, CompanionWindowHolder.screenW - width - margin);
      const maxY: number = Math.max(margin, CompanionWindowHolder.screenH - height - margin);
      const x: number = CompanionWindowHolder.clamp(
        Math.round(base.left + (base.width - width) / 2), margin, maxX);
      const y: number = CompanionWindowHolder.clamp(
        Math.round(base.top + (base.height - height) / 2), margin, maxY);
      hilog.debug(DOMAIN, TAG, '打开 MOSS 设置 %{public}dx%{public}d', width, height);
      await CompanionWindowHolder.applyRect(sub, x, y, width, height);
    });
  }

  /** 关闭设置页：恢复桌面胶囊锚点，并按最新气泡档位重新计算高度。 */
  static closeSettingsPanel(): void {
    if (!CompanionWindowHolder.settingsOpen) {
      return;
    }
    CompanionWindowHolder.settingsOpen = false;
    if (CompanionWindowHolder.embedded) {
      CompanionWindowHolder.applyEmbeddedHeight(CompanionWindowHolder.desiredCompactMode, false);
      return;
    }
    const sub: window.Window | undefined = CompanionWindowHolder.sub;
    if (sub === undefined) {
      return;
    }
    CompanionWindowHolder.enqueue(async (): Promise<void> => {
      if (CompanionWindowHolder.sub !== sub || CompanionWindowHolder.settingsOpen) {
        return;
      }
      const density: number = CompanionWindowHolder.density;
      const margin: number = Math.round(SCREEN_MARGIN_VP * density);
      const hasSaved: boolean = !Number.isNaN(CompanionWindowHolder.savedLeft)
        && !Number.isNaN(CompanionWindowHolder.savedTop)
        && !Number.isNaN(CompanionWindowHolder.savedWidth)
        && !Number.isNaN(CompanionWindowHolder.savedHeight);
      const saved: CompanionRect = hasSaved
        ? {
          left: CompanionWindowHolder.savedLeft,
          top: CompanionWindowHolder.savedTop,
          width: CompanionWindowHolder.savedWidth,
          height: CompanionWindowHolder.savedHeight
        }
        : CompanionWindowHolder.defaultCompactRect();
      const width: number = CompanionWindowHolder.compactWidthPx();
      const height: number = CompanionWindowHolder.compactHeightPx(CompanionWindowHolder.desiredCompactMode);
      const bottom: number = saved.top + saved.height;
      const maxX: number = Math.max(margin, CompanionWindowHolder.screenW - width - margin);
      const maxY: number = Math.max(margin, CompanionWindowHolder.screenH - height - margin);
      const x: number = CompanionWindowHolder.clamp(
        Math.round(saved.left + (saved.width - width) / 2), margin, maxX);
      const y: number = CompanionWindowHolder.clamp(bottom - height, margin, maxY);
      hilog.debug(DOMAIN, TAG, '关闭 MOSS 设置，恢复桌面 %{public}dx%{public}d', width, height);
      await CompanionWindowHolder.applyRect(sub, x, y, width, height);
    });
  }

  static beginMove(): void {
    if (CompanionWindowHolder.embedded) {
      return;
    }
    const rect: CompanionRect | undefined = CompanionWindowHolder.currentRect();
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
    if (CompanionWindowHolder.embedded) {
      return;
    }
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
    if (CompanionWindowHolder.embedded) {
      return;
    }
    CompanionWindowHolder.interacting = false;
  }

  /** 切换手动置顶；失败返回当前状态。 */
  static async togglePinned(): Promise<boolean> {
    return await CompanionWindowHolder.setPinned(!CompanionWindowHolder.pinned);
  }

  static async setPinned(pinned: boolean): Promise<boolean> {
    if (CompanionWindowHolder.embedded) {
      CompanionWindowHolder.pinned = pinned;
      return pinned;
    }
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
