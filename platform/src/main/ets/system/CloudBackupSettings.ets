/**
 * 系统云备份开关直达。
 *
 * 用户要开启 DSHM 的端云同步，除了应用内登录/开关，还必须在系统
 * 「设置 → 华为账号 → 云空间 → 云同步 → DSHM」里打开对应开关。
 * 本模块只负责把用户送到该页面：
 *
 *   1. 首选拉起 `com.huawei.hmos.clouddrive` 的 MainAbility 并携带
 *      `pushParams` 参数：真机验证（MateBook 14 / HarmonyOS 6）会直接进入
 *      “云同步”应用列表页（含 DSHM 开关）；与系统设置里的同一份页面同源。
 *   2. 云空间应用不可用时，兜底打开系统设置的华为账号页（`hms_account_home_settings`），
 *      用户可在其中进入「云空间 → 云同步」。
 *
 * 不修改任何系统设置，只做界面跳转。
 */
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/cloud-backup';

/**
 * 打开系统「云空间 → 云同步」应用开关列表。
 * @param ctx UIAbility 上下文。
 * @returns 是否至少有一种跳转方式被系统受理。
 */
export async function openCloudBackupSettings(ctx: common.UIAbilityContext): Promise<boolean> {
  try {
    await ctx.startAbility({
      bundleName: 'com.huawei.hmos.clouddrive',
      abilityName: 'MainAbility',
      uri: 'hicloud://cloudDrive',
      parameters: { pushParams: 'cloudSync' },
    });
    return true;
  } catch (err) {
    const e = err as BusinessError;
    hilog.warn(DOMAIN, TAG, '打开云空间云同步页失败：%{public}s', e?.message ?? String(err));
  }
  try {
    await ctx.startAbility({
      bundleName: 'com.huawei.hmos.settings',
      abilityName: 'com.huawei.hmos.settings.MainAbility',
      uri: 'hms_account_home_settings',
    });
    return true;
  } catch (err2) {
    const e2 = err2 as BusinessError;
    hilog.warn(DOMAIN, TAG, '打开系统设置账号页失败：%{public}s', e2?.message ?? String(err2));
    return false;
  }
}
