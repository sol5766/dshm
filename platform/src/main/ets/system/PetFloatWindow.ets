import { window, display } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { PetWindowHolder, PET_VIEW_SCALE } from './PetWindowHolder';

const DOMAIN: number = 0xD004;
const TAG: string = 'entry/pet';

/**
 * Beta 测试用：SYSTEM_FLOAT_WINDOW 全局浮窗承载 dsh-pet。
 *
 * 平板/手机没有 PC/2in1 的 setWindowTopmost 能力（平板 801 Device not support）；
 * 这里改为申请 ohos.permission.SYSTEM_FLOAT_WINDOW 后用 window.createWindow(TYPE_FLOAT)
 * 创建系统级全局浮窗，直接加载 pages/PetWeb，不依赖 UIAbility 主窗/子窗。
 * 仅 beta 构建注入该权限并走此路径；正式包不声明该权限，不进入本模式。
 */
export class PetFloatWindow {
  private static win: window.Window | undefined = undefined;
  private static opening: boolean = false;

  static isOpen(): boolean {
    return PetFloatWindow.win !== undefined;
  }

  static buildUrl(): string {
    let base: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
    let token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
    if (base.length === 0) {
      const launch: string = AppStorage.get<string>('dshHostLaunchUrl') ?? '';
      const q: number = launch.indexOf('token=');
      if (launch.length > 0) {
        token = q >= 0 ? launch.substring(q + 'token='.length) : token;
        const raw: string = q >= 0 ? launch.substring(0, q) : launch;
        const cut: number = raw.search(/[?#]/);
        base = cut >= 0 ? raw.substring(0, cut) : raw;
        while (base.endsWith('/')) {
          base = base.substring(0, base.length - 1);
        }
      }
    }
    if (base.length === 0) {
      return '';
    }
    const origin: string = base.endsWith('/') ? base.substring(0, base.length - 1) : base;
    const sep: string = token.length > 0 ? '?' : '';
    const tokenPart: string = token.length > 0 ? 'token=' + encodeURIComponent(token) : '';
    const configUrl: string = origin + '/dsh-pet-7340/config' + sep + tokenPart;
    let scale: number = PET_VIEW_SCALE;
    try {
      const d: display.Display = display.getDefaultDisplaySync();
      scale = (d.densityPixels > 0 ? d.densityPixels : 1) * PET_VIEW_SCALE;
    } catch (e) {
    }
    return origin + '/dsh-pet-native/probe.html' + sep + tokenPart
      + '&configUrl=' + encodeURIComponent(configUrl)
      + '&petIndex=0&scale=' + String(scale)
      + '&bridge=0&openTarget=web&isWindowClampedToWorkArea=1';
  }

  static async open(ctx: common.UIAbilityContext, pagePath: string): Promise<boolean> {
    if (PetFloatWindow.win !== undefined) {
      return true;
    }
    if (PetFloatWindow.opening) {
      return false;
    }
    const url: string = PetFloatWindow.buildUrl();
    if (url.length === 0) {
      hilog.warn(DOMAIN, TAG, 'PetFloatWindow: host url 未就绪');
      return false;
    }
    PetFloatWindow.opening = true;
    let win: window.Window | undefined = undefined;
    try {
      /*
       * 必须使用 UIAbilityContext：ApplicationContext 虽能建窗，但 setUIContent 加载
       * 页面会报 401 Parameter error/loadContent failed（API 26 真机实测）。
       */
      win = await window.createWindow({
        name: 'DshPetFloat',
        windowType: window.WindowType.TYPE_FLOAT,
        ctx: ctx
      });
      hilog.info(DOMAIN, TAG, 'PetFloatWindow createWindow ok');
      PetWindowHolder.resetHostTracking();
      PetWindowHolder.host = undefined;
      PetWindowHolder.sub = win;
      PetWindowHolder.hostW = 0;
      PetWindowHolder.hostH = 0;
      PetWindowHolder.relMode = false;
      PetWindowHolder.onCloseRequest = (): void => {
        void PetFloatWindow.close();
      };
      AppStorage.setOrCreate<string>('dshPetUrl', url);
      AppStorage.setOrCreate<boolean>('dshPetAlive', true);
      await win.setUIContent(pagePath);
      try {
        win.setWindowBackgroundColor('#00000000');
      } catch (e) {
        hilog.info(DOMAIN, TAG, 'PetFloatWindow setWindowBackgroundColor skipped');
      }
      try {
        win.setWindowDecorVisible(false);
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'PetFloatWindow setWindowDecorVisible skipped: %{public}d', err.code);
      }
      try {
        await win.setWindowShadowEnabled(false);
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'PetFloatWindow setWindowShadowEnabled skipped: %{public}d', err.code);
      }
      try {
        await win.setWindowFocusable(false);
        hilog.info(DOMAIN, TAG, 'PetFloatWindow setWindowFocusable ok');
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'PetFloatWindow setWindowFocusable skipped: %{public}d %{public}s', err.code, err.message);
      }
      try {
        const d: display.Display = display.getDefaultDisplaySync();
        const petSize: number = 620;
        const x: number = Math.max(0, d.width - petSize - Math.round(d.width * 0.03));
        const y: number = Math.max(0, d.height - petSize - Math.round(d.height * 0.12));
        try {
          await win.resize(petSize, petSize);
        } catch (e) {
          const err = e as BusinessError;
          hilog.info(DOMAIN, TAG, 'PetFloatWindow initial resize skipped: %{public}d', err.code);
        }
        try {
          await win.moveWindowTo(x, y);
        } catch (e) {
          const err = e as BusinessError;
          hilog.info(DOMAIN, TAG, 'PetFloatWindow initial move skipped: %{public}d', err.code);
        }
      } catch (e) {
      }
      await win.showWindow();
      PetFloatWindow.win = win;
      hilog.info(DOMAIN, TAG, 'PetFloatWindow open ok');
      return true;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'PetFloatWindow open failed: %{public}d %{public}s', err.code, err.message);
      if (win !== undefined) {
        try {
          await win.destroyWindow();
        } catch (e2) {
        }
      }
      PetFloatWindow.clear();
      return false;
    } finally {
      PetFloatWindow.opening = false;
    }
  }

  static async close(): Promise<void> {
    const win: window.Window | undefined = PetFloatWindow.win;
    PetFloatWindow.win = undefined;
    AppStorage.setOrCreate<boolean>('dshPetAlive', false);
    if (PetWindowHolder.onCloseRequest !== undefined) {
      PetWindowHolder.onCloseRequest = undefined;
    }
    if (win !== undefined) {
      try {
        await win.destroyWindow();
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'PetFloatWindow destroy skipped: %{public}d', err.code);
      }
    }
    PetFloatWindow.clear();
  }

  private static clear(): void {
    PetWindowHolder.sub = undefined;
    PetWindowHolder.host = undefined;
    PetWindowHolder.hostW = 0;
    PetWindowHolder.hostH = 0;
    PetWindowHolder.resetHostTracking();
    PetWindowHolder.onCloseRequest = undefined;
    AppStorage.setOrCreate<boolean>('dshPetAlive', false);
  }
}
