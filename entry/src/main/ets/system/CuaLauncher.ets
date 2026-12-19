/**
 * :cua 启动器（ArkTS 主进程侧）—— Host 写 `computer-control/start.request`，本模块轮询并拉起
 * CuaHelperAbility（process=":cua"）。
 *
 * 为什么用文件轮询：Host 运行在 Node 线程，调不到 UIAbility 的 startAbility；沿用本仓
 * OpenLinkBridge / HmsSpeechBridge 的文件队列范式。300ms 轮询只做一次 accessSync，文件不存在即返回，
 * 冷启动与空闲成本可忽略；冷启动不写 start.request，因此不会自动拉起 :cua / 不弹任何授权框。
 */
import { common, Want } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'platform/cua-launcher';
const POLL_MS: number = 300;
const HELPER_ABILITY: string = 'CuaHelperAbility';

let launcherStarted: boolean = false;

/**
 * 启动 start.request 轮询（幂等：模块级只挂一个）。
 * @param filesDir 应用 context.filesDir（真机 = .../haps/entry/files）
 * @param abilityCtx UIAbilityContext（startAbility 必须用它）
 */
export function startCuaLauncher(filesDir: string, abilityCtx: common.UIAbilityContext): () => void {
  if (launcherStarted) {
    return (): void => void 0;
  }
  launcherStarted = true;
  const bridgeDir: string = `${filesDir}/computer-control`;
  const requestPath: string = `${bridgeDir}/start.request`;
  hilog.info(DOMAIN, TAG, '电脑控制启动器就绪，桥目录=%{public}s', bridgeDir);

  let launching: boolean = false;
  const timer: number = setInterval((): void => {
    if (launching) {
      return;
    }
    try {
      if (!fs.accessSync(requestPath)) {
        return;
      }
      fs.unlinkSync(requestPath);
    } catch (e) {
      return;
    }
    launching = true;
    const want: Want = {
      bundleName: abilityCtx.applicationInfo.name,
      abilityName: HELPER_ABILITY,
    };
    abilityCtx.startAbility(want).then((): void => {
      hilog.info(DOMAIN, TAG, ':cua 已按需拉起');
      launching = false;
    }).catch((err: Error): void => {
      hilog.warn(DOMAIN, TAG, ':cua 拉起失败：%{public}s', err.message ?? String(err));
      launching = false;
    });
  }, POLL_MS);

  if (timer < 0) {
    hilog.error(DOMAIN, TAG, '启动器轮询未能启动');
  }
  return (): void => {
    clearInterval(timer);
    launcherStarted = false;
  };
}
