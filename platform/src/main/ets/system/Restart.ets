/**
 * 重启当前应用（恢复模式动作完成后使用）。
 * appRecovery 的开关在 AppAbilityStage.onCreate 已启用（三端一致）；
 * 若平台限流/失败，1.8s 后 terminateSelf 退回关闭窗口，由用户重新打开，
 * 避免停在“配置已改但 Host 仍按旧配置运行”的中间态。
 */
import { appRecovery, common, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const TAG: string = 'platform/restart';

export function restartApplication(context: common.UIAbilityContext | undefined): boolean {
  if (context === undefined) {
    return false;
  }
  try {
    const want: Want = {
      bundleName: context.abilityInfo.bundleName,
      moduleName: context.abilityInfo.moduleName,
      abilityName: context.abilityInfo.name
    };
    appRecovery.setRestartWant(want);
    appRecovery.restartApp();
  } catch (e) {
    hilog.warn(0x0000, TAG, 'restartApp 调用失败：%{public}s', String(e));
  }
  setTimeout((): void => {
    try {
      context.terminateSelf();
    } catch (_e) { /* ignore */ }
  }, 1800);
  return true;
}
