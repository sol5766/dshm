/**
 * 智感握姿（HarmonyOS 多模态感知 holdingHandChanged）共享封装。
 *
 * - API 20+；仅部分设备有握持检测硬件（无“智感握姿”开关/不支持时系统返回 801）。
 * - 调用方必须容忍返回空订阅函数：PC/2in1 无 Motion syscap 时自动降级为固定侧边。
 * - 监听只在悬浮球显示期间开启，销毁时 off，避免常驻传感器功耗。
 */
import { motion } from '@kit.MultimodalAwarenessKit';
import { deviceInfo } from '@kit.BasicServicesKit';

export type GripSide = 'left' | 'right' | 'unknown';

/** 本设备/系统是否可能提供握持手感知（canIUse + API 版本双判据）。 */
export function gripHandednessSupported(): boolean {
  if (deviceInfo.sdkApiVersion < 20) {
    return false;
  }
  try {
    return canIUse('SystemCapability.MultimodalAwareness.Motion');
  } catch (e) {
    return false;
  }
}

/**
 * 订阅握持手变化；返回取消函数（失败/不支持时为空函数）。
 * 左手 → 'left'，右手 → 'right'，双手/未握持/未知 → 'unknown'（调用方保持当前侧）。
 */
export function watchGripHandedness(onChange: (side: GripSide) => void): () => void {
  if (!gripHandednessSupported()) {
    return (): void => {};
  }
  const callback = (status: motion.HoldingHandStatus): void => {
    let side: GripSide = 'unknown';
    if (status === motion.HoldingHandStatus.LEFT_HAND_HELD) {
      side = 'left';
    } else if (status === motion.HoldingHandStatus.RIGHT_HAND_HELD) {
      side = 'right';
    }
    onChange(side);
  };
  try {
    motion.on('holdingHandChanged', callback);
  } catch (e) {
    return (): void => {};
  }
  return (): void => {
    try {
      motion.off('holdingHandChanged', callback);
    } catch (e) {
      // 已取消/设备不支持：忽略
    }
  };
}
