/**
 * 系统「减弱动效」统一入口。
 *
 * WebUI 在 42 个样式文件里写 `@media (prefers-reduced-motion: reduce)`，
 * 端侧此前只有运行状态 / 推理头 / 技能行三个组件各自读一次系统开关，
 * 其余 100ms–300ms 的状态过渡照常播 —— 同一台设备上「减弱动效」只对三处生效。
 *
 * 【为什么集中在这里】读系统设置是同步 IPC：逐帧读会拖慢过渡，每个组件各读一份又会
 * 在同一个界面上给出不同答案。这里读一次、缓存一次，动效消费点只调 `motionDuration`。
 * 缓存的失效时机是进程存活期内的显示设置变更（罕见），需要时调 `forgetMotionPreference`。
 *
 * 【系数语义】系统「动画时长缩放」为 0 即视为减弱动效：时长归零而不是把动画删掉，
 * 消费点仍按原结构更新状态，只是不再有可见过渡。
 */
import { settings } from '@kit.BasicServicesKit';
import type { common } from '@kit.AbilityKit';

let cachedReduceMotion: boolean | undefined = undefined;

/** 丢掉缓存（例如用户在设置里改了减弱动效后回到应用）。 */
export function forgetMotionPreference(): void {
  cachedReduceMotion = undefined;
}

/** 系统是否要求减弱动效；读不到设置时按「否」。 */
export function systemReduceMotion(context?: common.Context): boolean {
  if (cachedReduceMotion !== undefined) {
    return cachedReduceMotion;
  }
  if (context === undefined) {
    return false;
  }
  try {
    const scale: string = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
      settings.domainName.DEVICE_SHARED);
    cachedReduceMotion = scale.length > 0 && Number(scale) === 0;
  } catch (_) {
    cachedReduceMotion = false;
  }
  return cachedReduceMotion;
}

/** 把设计令牌里的时长换成实际播放时长：减弱动效时为 0。 */
export function motionDuration(ms: number, context?: common.Context): number {
  return systemReduceMotion(context) ? 0 : ms;
}
