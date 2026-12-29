import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window, display } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { FloatingBallService, watchGripHandedness } from 'platform';

const DOMAIN: number = 0xD5A2;
const TAG: string = 'floating-ball-ability';

/**
 * PC / 平板应用自绘悬浮球 Ability（透明子窗 + 沉浸光感材质 + 智感握姿）。
 *
 * 与系统 floatingBall 模板不同：系统模板没有材质/位置/握姿接口，因此这里沿用桌宠
 * PetAbility 的「置顶隐藏宿主窗 + 透明子窗」模式自绘两行悬浮球：
 *   · 上面 = 会话标题，下面 = 任务状态（数据源同 Host /dshm-floating/api/status）；
 *   · 材质 = API 26 systemMaterial（浮动页内部声明）；
 *   · 握姿 = motion.holdingHandChanged（不支持/无传感器时固定右侧，自动降级）。
 * 页面在 Host 关闭悬浮球后自行 terminateSelf；异常时主进程可回退系统闪控球。
 */
export default class FloatingBallAbility extends UIAbility {
  private hostWin: window.Window | undefined = undefined;
  private ballSub: window.Window | undefined = undefined;
  private stopGrip: (() => void) | undefined = undefined;
  private side: string = 'right';
  private ballW: number = 0;
  private ballH: number = 0;
  private screenW: number = 0;
  private screenH: number = 0;
  private margin: number = 0;

  onCreate(_want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'FloatingBallAbility onCreate');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/FloatingBallHost', (err: BusinessError): void => {
      if (err.code !== 0) {
        hilog.error(DOMAIN, TAG, 'loadContent failed: %{public}d', err.code);
        return;
      }
      windowStage.getMainWindow().then((win: window.Window): void => {
        this.setup(windowStage, win).catch((e: BusinessError): void => {
          hilog.error(DOMAIN, TAG, 'setup failed: %{public}d %{public}s', e.code, e.message);
        });
      }).catch((e: BusinessError): void => {
        hilog.error(DOMAIN, TAG, 'getMainWindow failed: %{public}d', e.code);
      });
    });
  }

  private async setup(stage: window.WindowStage, host: window.Window): Promise<void> {
    try {
      const d: display.Display = display.getDefaultDisplaySync();
      const density: number = d.densityPixels > 0 ? d.densityPixels : 3;
      this.screenW = d.width;
      this.screenH = d.height;
      this.ballW = Math.round(288 * density);
      this.ballH = Math.round(76 * density);
      this.margin = Math.round(20 * density);

      this.hostWin = host;
      /*
       * 宿主主窗只作「置顶父窗 + 子窗跟随」的定位锚点，绝不能露出底色。
       * FloatingBallHost 页面本身透明，但窗口默认背景仍是系统 #FFF0F0F0（深色 #FF1A1A1A）；
       * 不抹掉的话会从半透明悬浮球中心透出一块白方块（PC 实测复现）。桌宠 PetAbility
       * 已踩过同款坑：宿主要同时清窗口背景、容器色、阴影，启动窗图标也要用透明资源。
       */
      try {
        host.setWindowBackgroundColor('#00000000');
      } catch (e) { /* 旧版本忽略 */ }
      try {
        await host.setWindowShadowEnabled(false);
      } catch (e) { /* 忽略 */ }
      try {
        host.setWindowContainerColor('#00000000', '#00000000');
      } catch (e) { /* 忽略 */ }
      try {
        await host.setWindowLimits({ minWidth: 40, minHeight: 40 }, true);
      } catch (e) { /* 部分形态不支持缩限：忽略 */ }
      await host.resize(24, 24);
      host.setWindowDecorVisible(false);
      host.setWindowTitleButtonVisible(false, false, false);
      await host.setWindowTopmost(true);
      try {
        await host.setWindowFocusable(false);
        await host.setWindowTouchable(false);
      } catch (e) { /* 忽略 */ }

      const options: window.SubWindowOptions = {
        title: 'DshFloatingBall',
        decorEnabled: false,
        outlineEnabled: false
      };
      const sub: window.Window = await stage.createSubWindowWithOptions('DshFloatingBall', options);
      this.ballSub = sub;
      const x: number = this.xFor(this.side);
      const y: number = this.yFor();
      await sub.resize(this.ballW, this.ballH);
      await sub.moveWindowTo(x, y);
      if (!FloatingBallService.claimCustomBall()) {
        await this.context.terminateSelf();
        return;
      }
      await sub.setUIContent('pages/FloatingBall');
      try {
        sub.setWindowBackgroundColor('#00000000');
      } catch (e) { /* 忽略 */ }
      /* 圆角/阴影由卡片自身绘制，关掉系统窗口装饰，避免与半透明卡片叠出白边。 */
      try {
        await sub.setWindowCornerRadius(0);
      } catch (e) { /* 忽略 */ }
      try {
        sub.setWindowShadowRadius(0);
      } catch (e) { /* 忽略 */ }
      try {
        await sub.setWindowFocusable(false);
      } catch (e) { /* 忽略 */ }

      await host.moveWindowTo(Math.round(x + (this.ballW - 24) / 2), Math.round(y + (this.ballH - 24) / 2));
      await host.showWindow();
      FloatingBallService.setMoveHandler((): void => {
        this.side = this.side === 'left' ? 'right' : 'left';
        this.place(this.side);
      });
      await sub.showWindow();
      this.stopGrip = watchGripHandedness((side): void => {
        if (side === 'left' || side === 'right') {
          this.side = side;
          this.place(side);
        }
      });
      hilog.info(DOMAIN, TAG, 'floating ball subwindow ready');
    } catch (e) {
      AppStorage.setOrCreate<boolean>('dshFloatingCustomAlive', false);
      hilog.error(DOMAIN, TAG, 'floating ball setup failed: %{public}s',
        (e as BusinessError).message ?? String(e));
      try {
        this.context.terminateSelf().catch((_err: Object): void => {});
      } catch (err) { /* ignore */ }
    }
  }

  private xFor(side: string): number {
    if (side === 'left') {
      return this.margin;
    }
    return Math.max(this.margin, this.screenW - this.ballW - this.margin);
  }

  private yFor(): number {
    return Math.max(this.margin, Math.round(this.screenH * 0.62 - this.ballH / 2));
  }

  private place(side: string): void {
    const sub: window.Window | undefined = this.ballSub;
    if (sub === undefined) {
      return;
    }
    const x: number = this.xFor(side);
    const y: number = this.yFor();
    sub.moveWindowTo(x, y).then((): void => {
      const host: window.Window | undefined = this.hostWin;
      if (host !== undefined) {
        host.moveWindowTo(Math.round(x + (this.ballW - 24) / 2),
          Math.round(y + (this.ballH - 24) / 2)).catch((_e: Object): void => {});
      }
    }).catch((_e: Object): void => {});
  }

  onDestroy(): void {
    FloatingBallService.setMoveHandler();
    AppStorage.setOrCreate<boolean>('dshFloatingCustomAlive', false);
    if (this.stopGrip !== undefined) {
      this.stopGrip();
      this.stopGrip = undefined;
    }
    this.hostWin = undefined;
    this.ballSub = undefined;
  }
}
