import { curves } from '@kit.ArkUI';
import { motionDuration } from 'platform';
import { HarmonyColor } from 'appstate';
import { DesktopProgressMotion, DesktopProgressSegment, DesktopProgressTimeline, StartupFrameCallback,
  desktopStartupMotion } from './DesktopStartup';

const DESKTOP_PROGRESS_HEIGHT: number = 6;

/*
 * 视觉（2026-12-09 P0-2 令牌化）：填充/轨道/扫描高光全部走系统语义色，随系统
 * colorMode 自适应——零手写深色分支（原 5 处硬编码 hex 清零，见
 * 《DSHM-自定义功能界面鸿蒙化与UI统一规划-20261209》P0-2）。`dark` 入参随之移除：
 * 启动场景属中性 UI，跟随系统而非应用外观，与 WebApp 启动页（splashDark）口径解耦。
 * 扫描高光：浅色下为白掠过深底（与原一致）；深色下为深掠过浅底（原为白上白、
 * 近乎不可见——令牌化后两模式对称可见，属有意修正）。
 */
@Component
export struct DesktopStartupProgress {
  @Prop @Watch('scheduleMotion') confirmed: number = 0;
  @Prop scan: boolean = false;
  @Prop fasterWebProgress: boolean = false;
  onFullPaint: () => void = (): void => {};
  @State private fill: number = 0;
  @State private full: boolean = false;
  private visible: boolean = false;
  private queued: boolean = false;
  private accepted: number = -1;
  private motionId: number = 0;
  private timeline: DesktopProgressTimeline = new DesktopProgressTimeline();

  private scheduleMotion(): void {
    if (!this.visible || this.queued || this.confirmed <= this.accepted) {
      return;
    }
    this.queued = true;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      this.queued = false;
      if (!this.visible || this.confirmed <= this.accepted) {
        return;
      }
      this.accepted = this.confirmed;
      if (this.accepted === 100) {
        const animation: number = ++this.motionId;
        const segment: DesktopProgressSegment = this.timeline.retarget(100, 0, Date.now(), 0, this.fasterWebProgress);
        this.getUIContext().animateTo({
          duration: segment.duration,
          curve: curves.cubicBezierCurve(1 / 3, segment.first, 2 / 3, segment.second),
          onFinish: (): void => {
            if (!this.visible || animation !== this.motionId) return;
            this.full = true;
            this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
              if (this.visible && animation === this.motionId) {
                this.onFullPaint();
              }
            }));
          }
        }, (): void => {
          this.fill = 100;
        });
      } else {
        this.startMotion(desktopStartupMotion(this.accepted, this.fasterWebProgress));
      }
    }));
  }

  private startMotion(motion: DesktopProgressMotion): void {
    const animation: number = ++this.motionId;
    const lead: DesktopProgressSegment = this.timeline.retarget(motion.lead, motion.leadMs, Date.now(),
      (motion.limit - motion.lead) / motion.tailMs, this.fasterWebProgress && !this.scan);
    this.getUIContext().animateTo({
      duration: lead.duration,
      curve: curves.cubicBezierCurve(1 / 3, lead.first, 2 / 3, lead.second),
      onFinish: (): void => {
        if (!this.visible || animation !== this.motionId ||
          this.confirmed > this.accepted) {
          return;
        }
        const tail: DesktopProgressSegment = this.timeline.retarget(motion.limit, motion.tailMs, Date.now());
        this.getUIContext().animateTo({
          duration: tail.duration,
          curve: curves.cubicBezierCurve(1 / 3, tail.first, 2 / 3, tail.second)
        }, (): void => {
          this.fill = motion.limit;
        });
      }
    }, (): void => {
      this.fill = motion.lead;
    });
  }

  build() {
    Stack({ alignContent: Alignment.Start }) {
      if (this.full) {
        Row()
          .width('100%')
          .height('100%')
          .backgroundColor(HarmonyColor.TEXT_PRIMARY)
      } else {
        Stack({ alignContent: Alignment.Start }) {
          if (this.scan) {
            DesktopStartupScan()
              .transition(TransitionEffect.opacity(0).animation({ duration: motionDuration(120, this.getUIContext().getHostContext()), curve: Curve.EaseOut }))
          }
        }
        .width('100%')
        .height('100%')
        .borderRadius(DESKTOP_PROGRESS_HEIGHT / 2)
        .clip(true)
        .backgroundColor(HarmonyColor.TEXT_PRIMARY)
        .scale({ x: this.fill / 100, centerX: 0 })
      }
    }
    .width(200)
    .height(DESKTOP_PROGRESS_HEIGHT)
    .borderRadius(DESKTOP_PROGRESS_HEIGHT / 2)
    .clip(true)
    .backgroundColor(HarmonyColor.SURFACE_TERTIARY)
    .accessibilityRole(AccessibilityRoleType.PROGRESS)
    .onAppear((): void => {
      this.visible = true;
      this.scheduleMotion();
    })
    .onDisAppear((): void => {
      this.visible = false;
      this.motionId++;
    })
  }
}

@Component
struct DesktopStartupScan {
  @State private sweepX: number = -52;

  build() {
    Row()
      .width(52)
      .height('100%')
      /*
       * 扫描高光：Color.Transparent → 表面 → Color.Transparent 的软边光带，
       * 峰值不透明度由 .opacity(0.5) 压到与原 #80FFFFFF 一致（50%）。
       * 颜色随系统深浅翻转（见文件头注释），不再手写白。
       */
      .linearGradient({
        direction: GradientDirection.Right,
        colors: [[Color.Transparent, 0], [HarmonyColor.SURFACE, 0.5], [Color.Transparent, 1]]
      })
      .opacity(0.5)
      .translate({ x: this.sweepX })
      .accessibilityLevel('no')
      .onAppear((): void => {
        this.getUIContext().animateTo({ duration: motionDuration(1350, this.getUIContext().getHostContext()), curve: Curve.Linear, iterations: -1 }, (): void => {
          this.sweepX = 200;
        });
      })
  }
}
