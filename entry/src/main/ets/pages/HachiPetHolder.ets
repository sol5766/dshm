import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';

/**
 * HachiPet POC 的窗口句柄与主窗跟随：
 *  - host：EntryAbility 的主窗（缩成 24×24，inactive 白底）——藏到宠物身子后面，避免白点；
 *  - sub：EntryAbility 创建的透明子窗（承载 HachiPet 页面），拖拽时移动它；
 *  - lastCx/lastCy：宠物页 postMessage('hit') 发回来的命中区中心（页面 CSS px）。
 */
export class HachiPetHolder {
  static sub: window.Window | undefined = undefined;
  static host: window.Window | undefined = undefined;
  static lastCx: number = NaN;
  static lastCy: number = NaN;

  static placeHost(): void {
    const sub: window.Window | undefined = HachiPetHolder.sub;
    if (sub === undefined) {
      return;
    }
    try {
      const r: window.Rect = sub.getWindowProperties().windowRect;
      HachiPetHolder.placeHostAt(r.left, r.top);
    } catch (e) { /* ignore */ }
  }

  static placeHostAt(subLeft: number, subTop: number): void {
    const host: window.Window | undefined = HachiPetHolder.host;
    if (host === undefined || Number.isNaN(HachiPetHolder.lastCx)) {
      return;
    }
    try {
      const hr: window.Rect = host.getWindowProperties().windowRect;
      const x: number = Math.round(subLeft + vp2px(HachiPetHolder.lastCx) - hr.width / 2);
      const y: number = Math.round(subTop + vp2px(HachiPetHolder.lastCy) - hr.height / 2);
      host.moveWindowTo(x, y).catch((_e: BusinessError): void => {});
    } catch (e) { /* ignore */ }
  }
}
