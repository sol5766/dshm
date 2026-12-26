import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD004;
const TAG: string = 'entry/pet';

/**
 * 桌宠整体显示缩放：在插件配置尺寸基础上统一缩小窗口与渲染（不改插件配置，
 * 由宿主传给 probe.html 的 scale 与 ArkWeb 页面 zoom 同源缩放，几何换算保持一致）。
 */
export const PET_VIEW_SCALE: number = 0.78;

/**
 * dsh-pet 子窗句柄与最近一次宠物本体包围盒（物理像素）：PetAbility 据此把宿主主窗藏到宠物身下。
 *
 * 宿主主窗只负责「置顶 + 让子窗跟随」，本身必须完全不可见（透明背景、无内容）。
 * 它必须和子窗同帧、同目标跟随。
 */
export class PetWindowHolder {
  static sub: window.Window | undefined = undefined;
  /** 宿主主窗句柄：PetWeb 每次窗口落位同帧移动它，不再等 100ms 定时器追赶。 */
  static host: window.Window | undefined = undefined;
  /** 宿主主窗当前尺寸（物理像素）：移动宿主时按中心对齐宠物本体包围盒。 */
  static hostW: number = 24;
  static hostH: number = 24;
  /** 最近一次向宿主下发的中心坐标：相同目标不重复调用窗口系统；NaN = 未知（由兜底定时器校准）。 */
  static hostCx: number = Number.NaN;
  static hostCy: number = Number.NaN;
  static boxX: number = -1;
  static boxY: number = -1;
  static boxSize: number = 0;
  /** 宠物脚底垫高（物理像素）：舞台（宠物可见区）从 boxY + boxPad 开始。 */
  static boxPad: number = 0;
  /** 最近一次向子窗下发的目标窗口原点（物理像素）：用来把「目标坐标」换算成「已渲染坐标」。 */
  static subWinX: number = Number.NaN;
  static subWinY: number = Number.NaN;
  /** 子窗尺寸变更落地后的回调：让 PetAbility 立即重挂边框掩码，100ms 定时器只作兜底。 */
  static onSubRectChanged: (() => void) | undefined = undefined;
  /** 子窗掩码已被主动清除（resize 前）：让 PetAbility 下次重挂时忘掉旧尺寸。 */
  static maskCleared: boolean = false;
  /** 子窗正在 resize：期间不挂掩码（旧掩码会裁剪新窗口），落地后由 onSubRectChanged 立即重挂。 */
  static subResizing: boolean = false;
  /** 子窗已启用「相对父窗固定位置」：子窗由宿主主窗带着走，不再单独 moveWindowTo。 */
  static relMode: boolean = false;
  static relOffX: number = Number.NaN;
  static relOffY: number = Number.NaN;
  /** PetWeb 首次窗口摆位落地：PetAbility 据此把最小化宿主窗/子窗一起露出，避免白块。 */
  static onPetReady: (() => void) | undefined = undefined;
  static petReady: boolean = false;

  /**
   * 把宿主主窗跟到指定中心（物理像素）。
   *
   * 宿主主窗只负责让子窗跟随与置顶，本身必须看不见；
   * 由 PetWeb 在与子窗同一帧、同一组包围盒上调用，定时器只作兜底校准。
   * 与上次目标相差 ≤1px 不下发；在途时合并为最新目标，落地后再发。
   */
  static followCenter(cx: number, cy: number): void {
    const host: window.Window | undefined = PetWindowHolder.host;
    if (host === undefined || !Number.isFinite(cx) || !Number.isFinite(cy)) {
      return;
    }
    PetWindowHolder.sendHost(host, cx, cy);
  }

  /** 兜底校准：系统可能挪动过宿主，忽略「目标相同」的去重，强制重发一次。 */
  static resyncHost(cx: number, cy: number): void {
    PetWindowHolder.hostCx = Number.NaN;
    PetWindowHolder.hostCy = Number.NaN;
    PetWindowHolder.followCenter(cx, cy);
  }

  private static sendHost(host: window.Window, cx: number, cy: number): void {
    if (!Number.isNaN(PetWindowHolder.hostCx) && !Number.isNaN(PetWindowHolder.hostCy)
      && Math.abs(cx - PetWindowHolder.hostCx) <= 1 && Math.abs(cy - PetWindowHolder.hostCy) <= 1) {
      return;
    }
    const x: number = Math.round(cx - PetWindowHolder.hostW / 2);
    const y: number = Math.round(cy - PetWindowHolder.hostH / 2);
    PetWindowHolder.hostCx = cx;
    PetWindowHolder.hostCy = cy;
    // 与子窗同帧直接下发（不 await、不排队）：宿主必须紧跟宠物本体。
    try {
      const r: Promise<void> = host.moveWindowTo(x, y);
      if (r !== undefined && r !== null && typeof r.catch === 'function') {
        r.catch((e: BusinessError): void => {
          hilog.info(DOMAIN, TAG, 'host move rejected: %{public}d', e.code);
          PetWindowHolder.hostCx = Number.NaN;
          PetWindowHolder.hostCy = Number.NaN;
        });
      }
    } catch (e) {
      hilog.info(DOMAIN, TAG, 'host move threw: %{public}d', (e as BusinessError).code);
      PetWindowHolder.hostCx = Number.NaN;
      PetWindowHolder.hostCy = Number.NaN;
    }
  }

  /** PetWeb 首次 setBounds 落地后通知一次（只触发一次，重拉时 resetHostTracking 复位）。 */
  static notifyPetReady(): void {
    if (PetWindowHolder.petReady) {
      return;
    }
    PetWindowHolder.petReady = true;
    const cb: (() => void) | undefined = PetWindowHolder.onPetReady;
    if (cb !== undefined) {
      cb();
    }
  }

  /** PetAbility 销毁/重建窗口时重置宿主移动状态。 */
  static resetHostTracking(): void {
    PetWindowHolder.hostCx = Number.NaN;
    PetWindowHolder.hostCy = Number.NaN;
    PetWindowHolder.subWinX = Number.NaN;
    PetWindowHolder.subWinY = Number.NaN;
    PetWindowHolder.subResizing = false;
    PetWindowHolder.maskCleared = false;
    PetWindowHolder.relMode = false;
    PetWindowHolder.relOffX = Number.NaN;
    PetWindowHolder.relOffY = Number.NaN;
    PetWindowHolder.petReady = false;
    PetWindowHolder.onPetReady = undefined;
  }
}
