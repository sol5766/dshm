import { accessibility } from '@kit.AccessibilityKit';
import { settings } from '@kit.BasicServicesKit';
import type { AnimatorOptions, AnimatorResult, Theme } from '@kit.ArkUI';

const RUN_CLOCK_INTERVAL_MS: number = 1000;
// 上游 TextShimmer.module.css：1.5s / 0.3s / steps(48,end) / infinite；扫光在 0..66.6667% 走完 -100%→100%。
const SHIMMER_STEPS: number = 48;
const SHIMMER_TRAVEL_STEPS: number = 32;
const SHIMMER_DURATION: number = 1500;
const SHIMMER_DELAY: number = 300;
// 上游 ChatView.module.css 运行态覆盖：基色 label-deep-diving / 扫光 label-deep-diving-shimmer。
// 优先读取浅深资源 desktop_chat_running_label / desktop_chat_running_shimmer，仅解析失败时兜底原静态值。
const FALLBACK_RUNNING_INK: number = 0xFF345EBA;
const FALLBACK_RUNNING_SHIMMER: number = 0xFF243D80;

function shimmerUnit(value: number): number { return Math.min(1, Math.max(0, value)); }

function shimmerIntensity(point: number, start: number, width: number): number {
  const position = (point - start) / width;
  return shimmerUnit(Math.min(position / 0.4, (1 - position) / 0.4));
}

function shimmerColor(base: number, highlight: number, intensity: number): string {
  const amount = shimmerUnit(intensity);
  const r = Math.round(((base >>> 16 & 255) * (1 - amount)) + ((highlight >>> 16 & 255) * amount));
  const g = Math.round(((base >>> 8 & 255) * (1 - amount)) + ((highlight >>> 8 & 255) * amount));
  const b = Math.round(((base & 255) * (1 - amount)) + ((highlight & 255) * amount));
  const color = ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0;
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
  @State private runningInk: number = FALLBACK_RUNNING_INK;
  @State private runningHighlight: number = FALLBACK_RUNNING_SHIMMER;

  private timer: number = -1;
  private mounted: boolean = false;
  private announced: boolean = false;
  private visible: boolean = false;
  private reducedMotion: boolean = false;
  private observingMotion: boolean = false;
  private animator?: AnimatorResult;
  private paletteReady: boolean = false;
  private labelWidth: number = 0;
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
    const ink: number = this.resolvePaletteColor($r('app.color.desktop_chat_running_label'), FALLBACK_RUNNING_INK);
    const highlight: number = this.resolvePaletteColor($r('app.color.desktop_chat_running_shimmer'),
      FALLBACK_RUNNING_SHIMMER);
    if (this.runningInk !== ink) { this.runningInk = ink; }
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
      const step = Math.floor(shimmerUnit(progress) * SHIMMER_STEPS);
      const visibleStep = step < SHIMMER_TRAVEL_STEPS ? step : -1;
      if (this.shimmerStep !== visibleStep) { this.shimmerStep = visibleStep; }
    };
    animator.play();
  }

  private sweepStart(width: number): number {
    return width * (2 * this.shimmerStep / SHIMMER_TRAVEL_STEPS - 1);
  }

  private buildShader(): ShaderStyle {
    const base = this.runningInk;
    const moving = !this.holding && this.shimmerStep >= 0;
    const width = this.labelWidth;
    if (!moving || width <= 0) { return new ColorShaderStyle(base); }
    const band = this.sweepStart(width);
    const positions: number[] = [0, 1];
    for (const edge of [0, 0.4, 0.6, 1]) {
      const stop = (band + width * edge) / width;
      if (stop > 0 && stop < 1) { positions.push(stop); }
    }
    positions.sort((a: number, b: number): number => a - b);
    const colors: Array<[ResourceColor, number]> = [];
    const highlight = this.runningHighlight;
    for (const position of positions) {
      // 遮罩条随 sweep 平移：屏幕坐标 position 对应条内偏移 (position*width - band)，不能把 band 再加到采样点上。
      const shimmer = shimmerIntensity(width * position, band, width);
      colors.push([shimmerColor(base, highlight, shimmer), position]);
    }
    const options: LinearGradientOptions = { angle: 105, colors: colors };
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
          // WebUI RunningStatus.tsx:44 TextShimmer + ChatView.module.css:263-264：基色 label-deep-diving，
          // 扫光采样 label-deep-diving-shimmer（令牌 desktop_chat_running_shimmer，亮 #243D80 / 暗 #8ABCFE）。
          Text(this.label()).key('desktopChatRunningLabel').fontSize(this.bodySize - 2).lineHeight(this.bodySize + 8)
            .fontFamily(this.textFamily).fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)
            .shaderStyle(this.buildShader())
            .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
              this.visible = visible && ratio > 0;
              this.syncShimmer();
            })
            .onAreaChange((_previous: Area, current: Area): void => {
              const width = Number(current.width);
              if (Math.abs(this.labelWidth - width) > 0.1) { this.labelWidth = width; }
            })
        }.height(this.bodySize + 14).margin({ top: 4 }).accessibilityGroup(true)
          .accessibilityText($r('app.string.desktop_chat_running'))
      }
    }.key('desktopChatRunningStatus').height(this.bodySize + 18).width('100%').hitTestBehavior(HitTestMode.None)
  }
}
