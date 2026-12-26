import { accessibility } from '@kit.AccessibilityKit';
import { settings } from '@kit.BasicServicesKit';
import { RectShape } from '@kit.ArkUI';
import type { AnimatorOptions, AnimatorResult, Theme } from '@kit.ArkUI';

const RUN_CLOCK_INTERVAL_MS: number = 1000;
// 上游 TextShimmer.module.css：1.5s / 0.3s / steps(48,end) / infinite；扫光在 0..66.6667% 走完 -100%→100%。
// 原版 CSS 前 1000ms 有 48 个子步（sweepTx = W·(j/24 - 1)），余 500ms 静止在 +W 不可见。
const SHIMMER_STEPS: number = 48;
const SHIMMER_TRAVEL_STEPS: number = 24;
const SHIMMER_DURATION: number = 1500;
const SHIMMER_DELAY: number = 300;
const SHIMMER_TRAVEL_MS: number = 1000;
const SHIMMER_ANGLE_DEG: number = 105;
const SHIMMER_SIN: number = Math.sin(SHIMMER_ANGLE_DEG * Math.PI / 180);
const SHIMMER_COS_ABS: number = Math.abs(Math.cos(SHIMMER_ANGLE_DEG * Math.PI / 180));
const SHIMMER_EDGES: number[] = [0, 0.4, 0.6, 1];
// 上游 ChatView.module.css 运行态覆盖：基色 label-deep-diving / 扫光 label-deep-diving-shimmer。
// 底层基字直接引用 desktop_chat_running_label 资源；上层高光优先解析 desktop_chat_running_shimmer，仅解析失败时兜底原静态值。
const FALLBACK_RUNNING_SHIMMER: number = 0xFF243D80;

function shimmerUnit(value: number): number { return Math.min(1, Math.max(0, value)); }

function shimmerIntensity(position: number): number {
  return shimmerUnit(Math.min(position / 0.4, (1 - position) / 0.4));
}

// CSS mask 渐变线长 L = W·sin105° + H·|cos105°|（W/H 取真实标签宽高）。
export function desktopChatRunningShimmerLength(width: number, height: number): number {
  return width * SHIMMER_SIN + height * SHIMMER_COS_ABS;
}

// 把 CSS 横向平移 band 投影到 105° 渐变停靠点轴：stop = edge + band·sin105° / L。
export function desktopChatRunningShimmerShift(band: number, width: number, height: number): number {
  const length = desktopChatRunningShimmerLength(width, height);
  return length > 0 ? band * SHIMMER_SIN / length : 0;
}

// Animator progress → CSS steps(48,end) 子步索引；前 1000ms 48 子步，余 500ms 静止不可见。
export function desktopChatRunningShimmerStep(progress: number): number {
  const clamped = shimmerUnit(progress);
  if (clamped >= SHIMMER_TRAVEL_MS / SHIMMER_DURATION) { return -1; }
  return Math.min(SHIMMER_STEPS - 1,
    Math.floor(clamped * SHIMMER_DURATION * SHIMMER_STEPS / SHIMMER_TRAVEL_MS));
}

export function desktopChatRunningShimmerBand(step: number, width: number): number {
  return width * (step / SHIMMER_TRAVEL_STEPS - 1);
}

export interface DesktopChatRunningShimmerWindow {
  left: number;
  width: number;
}

// CSS .sweep 滑动盒宽 W、横移 band，与标签 [0,W] 相交即裁剪窗口 [max(0,band), min(W,W+band)]。
// 空/非法宽度或越界 band 一律归为空窗，避免 NaN/负宽度进入 RectShape。
export function desktopChatRunningShimmerWindow(band: number, width: number): DesktopChatRunningShimmerWindow {
  if (!Number.isFinite(width) || !Number.isFinite(band) || width <= 0) { return { left: 0, width: 0 }; }
  const left = Math.max(0, band);
  const right = Math.min(width, width + band);
  if (!(right > left)) { return { left: 0, width: 0 }; }
  return { left: left, width: right - left };
}

function shimmerHighlightColor(highlight: number, intensity: number): string {
  const alpha = Math.round(255 * shimmerUnit(intensity));
  const color = ((alpha << 24) | (highlight & 0xFFFFFF)) >>> 0;
  return '#' + color.toString(16).padStart(8, '0');
}

export interface DesktopChatRunningDuration {
  hours: number;
  minutes: number;
  seconds: number;
}

export function desktopChatRunningDuration(startTime: number, now: number): DesktopChatRunningDuration {
  const elapsed: number = Math.max(1, Math.floor((now - startTime) / RUN_CLOCK_INTERVAL_MS));
  return { hours: Math.floor(elapsed / 3600), minutes: Math.floor(elapsed / 60) % 60, seconds: elapsed % 60 };
}

@Component
export struct DesktopChatRunningStatus {
  @Prop @Watch('syncStatus') startTime: number | undefined = undefined;
  @Prop @Watch('syncStatus') paused: boolean = false;
  @Prop @Watch('syncStatus') holding: boolean = false;
  @Prop showDivider: boolean = false;
  @Prop bodySize: number = 14;
  @Prop textFamily: string = '';
  @Prop reduceMotion: boolean = false;
  @StorageProp('dshAppearanceMode') @Watch('refreshShimmerAppearance') private appearance: string = 'system';

  @State private now: number = Date.now();
  @State private systemReduceMotion: boolean = false;
  @State private whaleFailed: boolean = false;
  @State private shimmerStep: number = -1;
  @State private runningHighlight: number = FALLBACK_RUNNING_SHIMMER;

  private timer: number = -1;
  private mounted: boolean = false;
  private announced: boolean = false;
  @State private visible: boolean = false;
  private reducedMotion: boolean = false;
  private observingMotion: boolean = false;
  private animator?: AnimatorResult;
  private paletteReady: boolean = false;
  @State private labelWidth: number = 0;
  @State private labelHeight: number = 0;
  private readonly motionChanged = (enabled: boolean): void => {
    this.reducedMotion = enabled;
    this.syncShimmer();
  };

  aboutToAppear(): void {
    this.mounted = true;
    this.syncStatus();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.visible = false;
    this.announced = false;
    this.stopClock();
    this.stopShimmer();
    this.releaseMotionListener();
    this.paletteReady = false;
  }

  onWillApplyTheme(_theme: Theme): void {
    if (this.mounted) { this.refreshShimmerAppearance(); }
  }

  private stopClock(): void {
    if (this.timer !== -1) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  private syncStatus(): void {
    if (!this.mounted) { return; }
    if (this.holding) {
      this.stopClock();
      this.announced = false;
      this.syncShimmer();
      return;
    }
    this.readMotionSetting();
    this.ensureMotionListener();
    if (!this.announced) {
      this.announced = true;
      this.announceRunning();
    }
    if (this.paused || this.startTime === undefined || !Number.isFinite(this.startTime)) {
      this.stopClock();
      this.syncShimmer();
      return;
    }
    this.now = Date.now();
    if (this.timer === -1) {
      this.timer = setInterval((): void => { this.now = Date.now(); }, RUN_CLOCK_INTERVAL_MS);
    }
    this.syncShimmer();
  }

  private refreshShimmerAppearance(): void {
    this.paletteReady = false;
    if (!this.mounted) { return; }
    Promise.resolve().then((): void => {
      if (this.mounted) { this.ensurePalette(); }
    });
  }

  private resolvePaletteColor(resource: Resource, fallback: number): number {
    try {
      const manager = this.getUIContext().getHostContext()?.resourceManager;
      if (manager !== undefined) {
        const raw: number = manager.getColorSync(resource.id);
        if (Number.isFinite(raw)) { return (0xFF000000 | (raw & 0xFFFFFF)) >>> 0; }
      }
    } catch (_) {}
    return fallback;
  }

  private ensurePalette(): void {
    if (this.paletteReady) { return; }
    this.paletteReady = true;
    const highlight: number = this.resolvePaletteColor($r('app.color.desktop_chat_running_shimmer'),
      FALLBACK_RUNNING_SHIMMER);
    if (this.runningHighlight !== highlight) { this.runningHighlight = highlight; }
  }

  private ensureMotionListener(): void {
    if (this.observingMotion) { return; }
    try {
      this.reducedMotion = accessibility.isAnimationReduceEnabledSync();
      accessibility.onAnimationReduceStateChange(this.motionChanged);
      this.observingMotion = true;
    } catch (_) {
      this.reducedMotion = false;
    }
  }

  private releaseMotionListener(): void {
    if (!this.observingMotion) { return; }
    try { accessibility.offAnimationReduceStateChange(this.motionChanged); } catch (_) {}
    this.observingMotion = false;
  }

  private motionAllowed(): boolean {
    if (this.reducedMotion) { return false; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return false; }
    try {
      const value = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
        settings.domainName.DEVICE_SHARED);
      return value.length === 0 || Number(value) !== 0;
    } catch (_) { return true; }
  }

  private stopShimmer(): void {
    const animator = this.animator;
    this.animator = undefined;
    if (animator !== undefined) {
      animator.onFrame = (_: number): void => {};
      animator.cancel();
    }
    if (this.shimmerStep !== -1) { this.shimmerStep = -1; }
  }

  private syncShimmer(): void {
    if (!this.mounted || this.holding) {
      this.visible = false;
      this.releaseMotionListener();
      this.stopShimmer();
      return;
    }
    this.ensurePalette();
    if (!this.visible) {
      this.stopShimmer();
      return;
    }
    this.ensureMotionListener();
    if (!this.motionAllowed()) {
      this.stopShimmer();
      return;
    }
    if (this.animator !== undefined) { return; }
    const options: AnimatorOptions = { duration: SHIMMER_DURATION, easing: 'linear', delay: SHIMMER_DELAY,
      fill: 'none', direction: 'normal', iterations: -1, begin: 0, end: 1 };
    const animator = this.getUIContext().createAnimator(options);
    this.animator = animator;
    animator.onFrame = (progress: number): void => {
      if (this.animator !== animator) { return; }
      const visibleStep = desktopChatRunningShimmerStep(progress);
      if (this.shimmerStep !== visibleStep) { this.shimmerStep = visibleStep; }
    };
    animator.play();
  }

  private sweepStart(width: number): number {
    return desktopChatRunningShimmerBand(this.shimmerStep, width);
  }

  private shimmerOverlayActive(): boolean {
    // ArkUI 仅收集本次构建实际读取的 @State：宽高须在条件短路前显式读取，尺寸变化才能刷新 overlay。
    const width: number = this.labelWidth;
    const height: number = this.labelHeight;
    if (this.holding || !this.visible || this.reducedMotion || this.reduceMotion || this.systemReduceMotion ||
      this.shimmerStep < 0) {
      return false;
    }
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) { return false; }
    return desktopChatRunningShimmerWindow(this.sweepStart(width), width).width > 0;
  }

  // 本机 SDK @ohos.arkui.shape.d.ts：RectShape(width/height:number=vp)，offset({x,y}:Position) 为相对组件布局位置的偏移；
  // onAreaChange 测得的 labelWidth/labelHeight 同为 vp。裁剪只挂上层装饰 Text，底层常驻基字不受裁剪。
  private buildShimmerClip(): RectShape {
    const bounds = desktopChatRunningShimmerWindow(this.sweepStart(this.labelWidth), this.labelWidth);
    return new RectShape({ width: bounds.width, height: this.labelHeight }).offset({ x: bounds.left, y: 0 });
  }

  private buildHighlightShader(): ShaderStyle {
    const width = this.labelWidth;
    const height = this.labelHeight;
    const band = this.sweepStart(width);
    const shift = desktopChatRunningShimmerShift(band, width, height);
    // 固定边按升序扫描，stop 随之严格递增，首尾 0/1 直接收口，无需每帧 sort。
    const positions: number[] = [0];
    for (const edge of SHIMMER_EDGES) {
      const stop = edge + shift;
      if (stop > 0 && stop < 1) { positions.push(stop); }
    }
    positions.push(1);
    const colors: Array<[ResourceColor, number]> = [];
    const highlight = this.runningHighlight;
    for (const position of positions) {
      // 停靠点已含 shift：颜色按未投影的 CSS 局部停靠位 (position - shift) 取 ramp alpha，不能把 band 再加回采样点。
      colors.push([shimmerHighlightColor(highlight, shimmerIntensity(position - shift)), position]);
    }
    const options: LinearGradientOptions = { angle: SHIMMER_ANGLE_DEG, colors: colors };
    return new LinearGradientStyle(options);
  }

  private readMotionSetting(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const scale: string = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
        settings.domainName.DEVICE_SHARED);
      this.systemReduceMotion = scale.length > 0 && Number(scale) === 0;
    } catch (_) {
      this.systemReduceMotion = false;
    }
  }

  private announceRunning(): void {
    const bundle: string | undefined = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (bundle === undefined) { return; }
    const event: accessibility.EventInfo =
      new accessibility.EventInfo('announceForAccessibilityNotInterrupt', bundle, 'common');
    event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_chat_running');
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  private label(): Resource {
    const startTime: number | undefined = this.startTime;
    if (startTime === undefined || !Number.isFinite(startTime)) { return $r('app.string.desktop_chat_running'); }
    const time: DesktopChatRunningDuration = desktopChatRunningDuration(startTime, this.now);
    if (time.hours > 0) {
      return $r('app.string.desktop_chat_running_for_hours', time.hours, time.minutes, time.seconds);
    }
    if (time.minutes > 0) {
      return $r('app.string.desktop_chat_running_for_minutes', time.minutes, time.seconds);
    }
    return $r('app.string.desktop_chat_running_for_seconds', time.seconds);
  }

  private stillWhale(): boolean {
    return this.reduceMotion || this.systemReduceMotion || this.whaleFailed;
  }

  @Builder
  private Whale() {
    if (this.stillWhale()) {
      Image($r('app.media.dsh_chat_running_whale_still')).key('desktopChatRunningWhale')
        .width(this.bodySize).height(this.bodySize).supportSvg2(true).draggable(false).accessibilityLevel('no')
    } else {
      // The WebUI alpha mask is APNG. The media variant preserves its pixels and timing as lossless animated WebP.
      Image($r('app.media.dsh_chat_running_whale')).key('desktopChatRunningWhale')
        .width(this.bodySize).height(this.bodySize).draggable(false).accessibilityLevel('no')
        .onError((): void => { this.whaleFailed = true; })
    }
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      if (this.holding) {
        Blank().key('desktopChatRunningHolding').height(this.bodySize + 18).accessibilityLevel('no')
      } else {
        if (this.showDivider) {
          Divider().key('desktopChatRunningDivider').width('100%').strokeWidth(0.5)
            .color($r('app.color.desktop_hairline_l2')).accessibilityLevel('no')
        }
        Row({ space: 6 }) {
          this.Whale()
          // WebUI RunningStatus.tsx:44 TextShimmer + ChatView.module.css:263-264：底层常驻基色 label-deep-diving + 无障碍；
          // 扫光只在上层叠同文案/字体的装饰 Text（label-deep-diving-shimmer），按滑动窗裁剪，不裁底层基字。
          Stack({ alignContent: Alignment.TopStart }) {
            Text(this.label()).key('desktopChatRunningLabel').fontSize(this.bodySize - 2).lineHeight(this.bodySize + 8)
              .fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)
              .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
                this.visible = visible && ratio > 0;
                this.syncShimmer();
              })
              .onAreaChange((_previous: Area, current: Area): void => {
                const width = Number(current.width);
                const height = Number(current.height);
                if (Math.abs(this.labelWidth - width) > 0.1) { this.labelWidth = width; }
                if (Math.abs(this.labelHeight - height) > 0.1) { this.labelHeight = height; }
              })
            if (this.shimmerOverlayActive()) {
              Text(this.label()).key('desktopChatRunningShimmerLabel')
                .fontSize(this.bodySize - 2).lineHeight(this.bodySize + 8)
                .fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_shimmer')).maxLines(1)
                .width(this.labelWidth).height(this.labelHeight)
                .shaderStyle(this.buildHighlightShader())
                .clipShape(this.buildShimmerClip())
                .hitTestBehavior(HitTestMode.None)
                .accessibilityLevel('no')
            }
          }
        }.height(this.bodySize + 14).margin({ top: 4 }).accessibilityGroup(true)
          .accessibilityText($r('app.string.desktop_chat_running'))
      }
    }.key('desktopChatRunningStatus').height(this.bodySize + 18).width('100%').hitTestBehavior(HitTestMode.None)
  }
}
