import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';

/**
 * 桌面偏好获取层（R14 P-06）：按 store name 缓存 Preferences 实例。
 *
 * 启动与常规路径会在主线程同步读同一份偏好（workspace / last_page / dock 等），
 * 逐函数重复 `preferences.getPreferencesSync(context, { name })` 每次都要分配参数
 * 对象并走框架查找。这里按 name 缓存首次打开成功的实例，后续读写直接复用；
 * 打开失败不写入缓存（继续抛给调用方原有的 try/catch 兜底），读写与刷盘语义不变。
 */
const DESKTOP_PREFERENCES: Map<string, preferences.Preferences> = new Map<string, preferences.Preferences>();

export function desktopPreferences(context: common.Context, name: string): preferences.Preferences {
  const cached: preferences.Preferences | undefined = DESKTOP_PREFERENCES.get(name);
  if (cached !== undefined) { return cached; }
  const opened: preferences.Preferences = preferences.getPreferencesSync(context, { name: name });
  DESKTOP_PREFERENCES.set(name, opened);
  return opened;
}