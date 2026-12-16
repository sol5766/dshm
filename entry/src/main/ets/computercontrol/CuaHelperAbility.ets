/**
 * CuaHelperAbility —— 电脑控制（Computer Use）执行端独立进程宿主（process=":cua"，仅 entry / 2in1）。
 *
 * 为什么独立进程：文件桥、鼠标/键盘控制器与截屏服务归 :cua 所有，按需拉起、停止即退出，
 * 不占用主进程生命周期；主进程与 Host 只通过 <filesDir>/computer-control 文件桥交互。
 *
 * onCreate → ComputerControlService.init(ctx)；onWindowStageCreate 立即最小化窗口（不抢前台）；
 * onDestroy → dispose。支持 `aa start --ps dshm.cua.selftest <kind>` 免模型自检，只记录 hilog。
 */
import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import Want from '@ohos.app.ability.Want';
import { ComputerControlService } from './ComputerControlService';

const TAG: string = 'CuaHelperAbility';
const DOMAIN: number = 0x0000;
// 权限类自检要等窗口/Ability 就绪：onCreate 阶段尚未前台，跳转设置页或弹窗会被系统忽略。
const SELF_TEST_UI_DELAY_MS: number = 1500;

export default class CuaHelperAbility extends UIAbility {
  onCreate(want: Want): void {
    hilog.info(DOMAIN, TAG, 'onCreate');
    ComputerControlService.getInstance().init(this.context).then((): void => {
      this.runSelfTestIfRequested(want);
    }).catch((err: Error): void => {
      hilog.error(DOMAIN, TAG, 'init failed: %{public}s', err.message ?? String(err));
    });
  }

  private runSelfTestIfRequested(want: Want): void {
    const raw = want.parameters?.['dshm.cua.selftest'];
    if (typeof raw !== 'string' || raw.length === 0) {
      return;
    }
    const service = ComputerControlService.getInstance();
    hilog.info(DOMAIN, TAG, 'selftest requested: %{public}s', raw);
    if (raw === 'perm') {
      setTimeout((): void => {
        service.runPermissionSelfTest().catch((err: Error): void => {
          hilog.error(DOMAIN, TAG, 'selftest perm threw: %{public}s', err.message ?? String(err));
        });
      }, SELF_TEST_UI_DELAY_MS);
      return;
    }
    if (raw === 'control') {
      setTimeout((): void => {
        service.runControlPermissionSelfTest().catch((err: Error): void => {
          hilog.error(DOMAIN, TAG, 'selftest control threw: %{public}s', err.message ?? String(err));
        });
      }, SELF_TEST_UI_DELAY_MS);
      return;
    }
    if (raw === 'record') {
      service.runRecordSelfTest().catch((err: Error): void => {
        hilog.error(DOMAIN, TAG, 'selftest record threw: %{public}s', err.message ?? String(err));
      });
      return;
    }
    if (raw === 'screenshot') {
      service.runScreenshotSelfTest().catch((err: Error): void => {
        hilog.error(DOMAIN, TAG, 'selftest screenshot threw: %{public}s', err.message ?? String(err));
      });
      return;
    }
    if (raw.startsWith('launch:')) {
      const bundleName = raw.slice('launch:'.length);
      service.runLaunchSelfTest(bundleName).catch((err: Error): void => {
        hilog.error(DOMAIN, TAG, 'selftest launch threw: %{public}s', err.message ?? String(err));
      });
      return;
    }
    hilog.warn(DOMAIN, TAG, 'unknown selftest kind: %{public}s', raw);
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    try {
      const helperWindow = windowStage.getMainWindowSync();
      // 先抹掉起始窗/内容窗的可见元素，再最小化：避免拉起 :cua 时闪一下第二个窗口。
      try {
        helperWindow.setWindowBackgroundColor('#00000000');
      } catch (colorErr) {
        hilog.warn(DOMAIN, TAG, 'helper window transparent background failed: %{public}s',
          JSON.stringify(colorErr));
      }
      try {
        helperWindow.setWindowDecorVisible(false);
      } catch (decorErr) {
        hilog.warn(DOMAIN, TAG, 'helper window decor hide failed: %{public}s',
          JSON.stringify(decorErr));
      }
      helperWindow.minimize();
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'minimize helper window failed: %{public}s', JSON.stringify(err));
    }
  }

  onDestroy(): void {
    hilog.info(DOMAIN, TAG, 'onDestroy');
    ComputerControlService.getInstance().dispose();
  }
}
