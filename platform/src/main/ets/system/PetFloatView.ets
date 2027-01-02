import { floatView, window } from '@kit.ArkUI';
import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { PetWindowHolder } from './PetWindowHolder';
import { PetFloatWindow } from './PetFloatWindow';

const DOMAIN: number = 0xD004;
const TAG: string = 'entry/pet';
const FLOAT_VIEW_PERMISSION: Permissions = 'ohos.permission.FLOAT_VIEW';

/**
 * Beta 测试专用：手机端通过系统「闪控窗」（floatView）承载 dsh-pet。
 *
 * 背景：手机端用 TYPE_FLOAT（SYSTEM_FLOAT_WINDOW）虽可在应用内显示，但按 Home 进入
 * 桌面后台后系统会隐藏该浮窗；系统闪控窗（FloatView，API 26）由系统托管，支持在
 * 应用主窗后台后继续显示，并可和闪控球联动。仅 beta 手机包注入 FLOAT_VIEW 并走此路径；
 * 正式包不声明该权限，不进入这里。
 */
export class PetFloatView {
  private static controller: floatView.FloatViewController | undefined = undefined;
  private static active: boolean = false;
  private static opening: boolean = false;
  private static permissionBlocked: boolean = false;
  private static stateCallback: ((info: floatView.FloatViewStateChangeInfo) => void) | undefined = undefined;

  static isOpen(): boolean {
    return PetFloatView.active && PetFloatView.controller !== undefined;
  }

  private static async ensurePermission(ctx: common.UIAbilityContext): Promise<boolean> {
    try {
      const at: abilityAccessCtrl.AtManager = abilityAccessCtrl.createAtManager();
      const status: abilityAccessCtrl.PermissionStatus = at.getSelfPermissionStatus(FLOAT_VIEW_PERMISSION);
      hilog.info(DOMAIN, TAG, 'PetFloatView permission status=%{public}d', status as number);
      if (status === abilityAccessCtrl.PermissionStatus.GRANTED) {
        return true;
      }
      if (PetFloatView.permissionBlocked) {
        return false;
      }
      const result = await at.requestPermissionsFromUser(ctx, [FLOAT_VIEW_PERMISSION]);
      const granted: boolean = result.authResults.length > 0 && result.authResults[0] === 0;
      hilog.info(DOMAIN, TAG, 'PetFloatView request permission granted=%{public}s auth=%{public}s',
        granted ? 'true' : 'false', JSON.stringify(result.authResults));
      if (!granted) {
        PetFloatView.permissionBlocked = true;
      }
      return granted;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'PetFloatView ensurePermission failed: %{public}d %{public}s',
        err.code, err.message);
      return false;
    }
  }

  private static desiredSize(): window.Size | undefined {
    try {
      const template: floatView.FloatViewTemplateType = floatView.FloatViewTemplateType.ROUNDED_RECTANGLE;
      const limits: floatView.FloatViewLimits = floatView.getFloatViewLimits(template);
      hilog.info(DOMAIN, TAG,
        'PetFloatView limits min=%{public}dx%{public}d max=%{public}dx%{public}d ratios=%{public}s',
        limits.minSize.width, limits.minSize.height, limits.maxSize.width, limits.maxSize.height,
        JSON.stringify(limits.ratioLimits));
      const minW: number = limits.minSize.width > 0 ? limits.minSize.width : 320;
      const minH: number = limits.minSize.height > 0 ? limits.minSize.height : 320;
      const maxW: number = limits.maxSize.width > 0 ? limits.maxSize.width : 900;
      const maxH: number = limits.maxSize.height > 0 ? limits.maxSize.height : 900;
      const w: number = Math.round(Math.min(Math.max(420, minW), maxW));
      const h: number = Math.round(Math.min(Math.max(520, minH), maxH));
      return { width: w, height: h };
    } catch (e) {
      const err = e as BusinessError;
      hilog.info(DOMAIN, TAG, 'PetFloatView getFloatViewLimits skipped: %{public}d', err.code);
      return undefined;
    }
  }

  static async open(ctx: common.UIAbilityContext, pagePath: string): Promise<boolean> {
    if (PetFloatView.controller !== undefined) {
      return true;
    }
    if (PetFloatView.opening) {
      return false;
    }
    if (!floatView.isFloatViewEnabled()) {
      hilog.warn(DOMAIN, TAG, 'PetFloatView: 设备不支持闪控窗');
      return false;
    }
    const url: string = PetFloatWindow.buildUrl();
    if (url.length === 0) {
      hilog.warn(DOMAIN, TAG, 'PetFloatView: host url 未就绪');
      return false;
    }
    PetFloatView.opening = true;
    let controller: floatView.FloatViewController | undefined = undefined;
    try {
      const granted: boolean = await PetFloatView.ensurePermission(ctx);
      if (!granted) {
        hilog.warn(DOMAIN, TAG, 'PetFloatView: FLOAT_VIEW 未授权');
        PetFloatView.opening = false;
        return false;
      }
      controller = await floatView.create({
        context: ctx,
        templateType: floatView.FloatViewTemplateType.ROUNDED_RECTANGLE,
        isConfirmOnClose: false
      });
      PetFloatView.controller = controller;
      PetFloatView.active = true;
      PetWindowHolder.resetHostTracking();
      PetWindowHolder.host = undefined;
      PetWindowHolder.sub = undefined;
      PetWindowHolder.hostW = 0;
      PetWindowHolder.hostH = 0;
      PetWindowHolder.relMode = false;
      PetWindowHolder.onCloseRequest = (): void => {
        void PetFloatView.close();
      };
      AppStorage.setOrCreate<string>('dshPetUrl', url);
      AppStorage.setOrCreate<boolean>('dshPetAlive', true);
      const stateCallback = (info: floatView.FloatViewStateChangeInfo): void => {
        hilog.info(DOMAIN, TAG, 'PetFloatView state=%{public}d stopReason=%{public}s',
          info.state as number, info.stopReason ?? '');
        if (info.state === floatView.FloatViewState.STOPPED) {
          PetFloatView.handleStopped();
        }
      };
      PetFloatView.stateCallback = stateCallback;
      controller.onStateChange(stateCallback);
      controller.onRectChange((info: floatView.FloatViewRectChangeInfo): void => {
        hilog.info(DOMAIN, TAG, 'PetFloatView rect=%{public}d,%{public}d %{public}dx%{public}d reason=%{public}s',
          info.windowRect.left, info.windowRect.top, info.windowRect.width, info.windowRect.height, info.reason);
      });
      await controller.setUIContext(pagePath);
      const size: window.Size | undefined = PetFloatView.desiredSize();
      if (size !== undefined) {
        try {
          await controller.setWindowSize(size);
          hilog.info(DOMAIN, TAG, 'PetFloatView setWindowSize %{public}dx%{public}d', size.width, size.height);
        } catch (e) {
          const err = e as BusinessError;
          hilog.info(DOMAIN, TAG, 'PetFloatView setWindowSize skipped: %{public}d %{public}s', err.code, err.message);
        }
      }
      await controller.start();
      hilog.info(DOMAIN, TAG, 'PetFloatView start requested');
      return true;
    } catch (e) {
      const err = e as BusinessError;
      hilog.warn(DOMAIN, TAG, 'PetFloatView open failed: %{public}d %{public}s', err.code, err.message);
      PetFloatView.cleanup();
      return false;
    } finally {
      PetFloatView.opening = false;
    }
  }

  static async close(): Promise<void> {
    const controller: floatView.FloatViewController | undefined = PetFloatView.controller;
    PetFloatView.active = false;
    if (controller !== undefined) {
      try {
        await controller.stop();
      } catch (e) {
        const err = e as BusinessError;
        hilog.info(DOMAIN, TAG, 'PetFloatView stop skipped: %{public}d %{public}s', err.code, err.message);
      }
    }
    PetFloatView.cleanup();
  }

  private static handleStopped(): void {
    PetFloatView.cleanup();
  }

  private static cleanup(): void {
    const controller: floatView.FloatViewController | undefined = PetFloatView.controller;
    if (controller !== undefined) {
      try {
        if (PetFloatView.stateCallback !== undefined) {
          controller.offStateChange(PetFloatView.stateCallback);
        }
        controller.offRectChange();
      } catch (e) {
      }
    }
    PetFloatView.controller = undefined;
    PetFloatView.stateCallback = undefined;
    PetFloatView.active = false;
    PetWindowHolder.onCloseRequest = undefined;
    AppStorage.setOrCreate<boolean>('dshPetAlive', false);
  }
}
