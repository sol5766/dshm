import type { AnimatorOptions, AnimatorResult, Theme } from '@kit.ArkUI';
import { settings } from '@kit.BasicServicesKit';
import { resourceManager } from '@kit.LocalizationKit';
import { Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

const SUMMARY_FADE_WIDTH: number = 48;
const SEPARATOR_WIDTH: number = 2;
const SEPARATOR_GAP: number = 8;
const SHIMMER_STEPS: number = 48;
const SHIMMER_TRAVEL_STEPS: number = 32;
const SHIMMER_DURATION: number = 1500;
const SHIMMER_DELAY: number = 300;
// Shipped WebUI design-platform label-tertiary, label-secondary and label-caption.
const LIGHT_INK: number = 0xFF81858C;
const LIGHT_HOVER_INK: number = 0xFF61666B;
const DARK_INK: number = 0xFFADB2B8;
const DARK_HOVER_INK: number = 0xFFCFD3D6;

function unit(value: number): number { return Math.min(1, Math.max(0, value)); }

function shimmerIntensity(point: number, start: number, width: number): number {
  const position = (point - start) / width;
  return unit(Math.min(position / 0.4, (1 - position) / 0.4));
}

function mixedInk(base: number, dark: boolean, shimmer: number, fade: number): number {
  const opacity = (dark ? 0.45 : 0.30) * shimmer;
  const sourceAlpha = (base >>> 24) / 255 * (1 - opacity);
  const alpha = sourceAlpha + opacity;
  if (alpha <= 0 || fade <= 0) { return 0; }
  const reflection = dark ? opacity * 255 : 0;
  const r = Math.round(((base >>> 16 & 255) * sourceAlpha + reflection) / alpha);
  const g = Math.round(((base >>> 8 & 255) * sourceAlpha + reflection) / alpha);
  const b = Math.round(((base & 255) * sourceAlpha + reflection) / alpha);
  return ((Math.round(alpha * fade * 255) << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

/** The motion state belongs to the individual header, outside the transcript list's update loop. */
@Component
export struct DesktopReasoningHeader {
  @Prop rowKey: string = '';
  @Prop previewKey: string = '';
  @Prop preview: string = '';
  @Prop expanded: boolean = false;
  @Prop @Watch('syncAnimation') running: boolean = false;
  @Prop bodySize: number = 14;
  @Prop bodyFamily: string = '';
  @StorageProp('dshAppearanceMode') @Watch('refreshAppearance') private appearance: string = 'system';
  onToggle: () => void = (): void => {};
  @State private hovered: boolean = false;
  @State private titleWidth: number = 0;
  @State private previewWidth: number = 0;
  @State private step: number = -1;
  @State private dark: boolean = false;
  private visible: boolean = false;
  private mounted: boolean = false;
  private animator?: AnimatorResult;
  /** 闪亮逐帧刷新：输入不变时复用上一次 shader（相邻帧常落在同一个 step 上）。 */
  private titleShaderKey: string = '';
  private titleShaderStyle?: ShaderStyle;
  private previewShaderKey: string = '';
  private previewShaderStyle?: ShaderStyle;
  /** 无障碍描述只在 running 变化时读取一次字符串资源，不再逐帧 getStringSync。 */
  private descriptionRunning: boolean = false;
  private descriptionValid: boolean = false;
  private descriptionText: string = '';

  aboutToAppear(): void {
    this.mounted = true;
    this.refreshAppearance();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.visible = false;
    this.stopAnimation();
  }

  onWillApplyTheme(_theme: Theme): void {
    if (this.mounted) {
      Promise.resolve().then((): void => { if (this.mounted) { this.refreshAppearance(); } });
    }
  }

  private refreshAppearance(): void {
    this.descriptionValid = false;
    if (this.appearance === 'dark' || this.appearance === 'light') {
      this.dark = this.appearance === 'dark';
      return;
    }
    try {
      this.dark = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
        resourceManager.ColorMode.DARK;
    } catch (_) {}
  }

  private motionAllowed(): boolean {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return false; }
    try {
      const value = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '1',
        settings.domainName.DEVICE_SHARED);
      return value.length === 0 || Number(value) !== 0;
    } catch (_) { return true; }
  }

  private stopAnimation(): void {
    const animator = this.animator;
    this.animator = undefined;
    if (animator !== undefined) {
      animator.onFrame = (_: number): void => {};
      animator.cancel();
    }
    if (this.step !== -1) { this.step = -1; }
  }

  private syncAnimation(): void {
    if (!this.mounted || !this.visible || !this.running) { this.stopAnimation(); return; }
    if (this.animator !== undefined || !this.motionAllowed()) { return; }
    const options: AnimatorOptions = { duration: SHIMMER_DURATION, easing: 'linear', delay: SHIMMER_DELAY,
      fill: 'none', direction: 'normal', iterations: -1, begin: 0, end: 1 };
    const animator = this.getUIContext().createAnimator(options);
    this.animator = animator;
    animator.onFrame = (progress: number): void => {
      if (this.animator !== animator) { return; }
      const step = Math.floor(unit(progress) * SHIMMER_STEPS);
      const visibleStep = step < SHIMMER_TRAVEL_STEPS ? step : -1;
      if (this.step !== visibleStep) { this.step = visibleStep; }
    };
    animator.play();
  }

  private showPreview(): boolean { return !this.expanded && this.preview.length > 0; }

  private summaryStart(): number { return this.titleWidth + SEPARATOR_GAP * 2 + SEPARATOR_WIDTH; }

  private textGroupWidth(): number {
    return this.showPreview() ? this.summaryStart() + this.previewWidth : this.titleWidth;
  }

  private sweepStart(width: number): number { return width * (2 * this.step / SHIMMER_TRAVEL_STEPS - 1); }

  private dots(): ResourceColor {
    const width = this.textGroupWidth();
    const ink = this.dark ? LIGHT_INK : DARK_INK;
    if (!this.running || this.step < 0 || width <= 0) { return ink; }
    const x = this.titleWidth + SEPARATOR_GAP + SEPARATOR_WIDTH / 2;
    return mixedInk(ink, this.dark, shimmerIntensity(x, this.sweepStart(width), width), 1);
  }

  private ink(): number {
    if (this.dark) { return this.hovered ? DARK_HOVER_INK : DARK_INK; }
    return this.hovered ? LIGHT_HOVER_INK : LIGHT_INK;
  }

  private shader(preview: boolean): ShaderStyle {
    const key = (preview ? 'p' : 't') + '|' + (this.dark ? '1' : '0') + '|' + (this.hovered ? '1' : '0') + '|' +
      (this.running ? '1' : '0') + '|' + this.step + '|' + this.titleWidth + '|' + this.previewWidth + '|' +
      (this.showPreview() ? '1' : '0');
    if (preview) {
      if (this.previewShaderStyle !== undefined && this.previewShaderKey === key) { return this.previewShaderStyle; }
    } else if (this.titleShaderStyle !== undefined && this.titleShaderKey === key) {
      return this.titleShaderStyle;
    }
    const style = this.buildShader(preview);
    if (preview) {
      this.previewShaderStyle = style;
      this.previewShaderKey = key;
    } else {
      this.titleShaderStyle = style;
      this.titleShaderKey = key;
    }
    return style;
  }

  private buildShader(preview: boolean): ShaderStyle {
    const width = preview ? this.previewWidth : this.titleWidth;
    const moving = this.running && this.step >= 0;
    const fade = preview && this.running;
    const group = this.textGroupWidth();
    if ((!moving && !fade) || width <= 0 || group <= 0) { return new ColorShaderStyle(this.ink()); }
    const start = preview ? this.summaryStart() : 0;
    const band = this.sweepStart(group);
    const positions: number[] = [0, 1];
    if (moving) {
      for (const edge of [0, 0.4, 0.6, 1]) {
        const stop = (band + group * edge - start) / width;
        if (stop > 0 && stop < 1) { positions.push(stop); }
      }
    }
    const fadeStart = 1 - SUMMARY_FADE_WIDTH / width;
    if (fade && fadeStart > 0) { positions.push(fadeStart); }
    positions.sort((a: number, b: number): number => a - b);
    const colors: Array<[ResourceColor, number]> = [];
    const ink = this.ink();
    for (const position of positions) {
      const alpha = fade ? unit((1 - position) * width / SUMMARY_FADE_WIDTH) : 1;
      const shimmer = moving ? shimmerIntensity(start + width * position, band, group) : 0;
      const color = mixedInk(ink, this.dark, shimmer, alpha);
      colors.push(['#' + color.toString(16).padStart(8, '0'), position]);
    }
    const options: LinearGradientOptions = { angle: moving ? 105 : 90, colors: colors };
    return new LinearGradientStyle(options);
  }

  private secondarySize(): number { return this.bodySize - (this.bodySize <= 14 ? 1 : 2); }

  private runningDescription(): string {
    if (this.descriptionValid && this.descriptionRunning === this.running) { return this.descriptionText; }
    const value = this.running ? this.getUIContext().getHostContext()?.resourceManager
      .getStringSync($r('app.string.desktop_chat_running').id) ?? '' : '';
    this.descriptionRunning = this.running;
    this.descriptionText = value;
    this.descriptionValid = true;
    return value;
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 6 }) {
        // 三个图形叠放在一起、只切 opacity：悬停换图标时不再重新解码 SVG，指针进出不会闪。
        Stack() {
          Image($r('app.media.dsh_chat_think_outline')).width(this.bodySize).height(this.bodySize).supportSvg2(true)
            .draggable(false).accessibilityLevel('no').opacity(this.expanded || this.hovered ? 0 : 1)
          Image($r('app.media.dsh_queue_chevron_down_outline')).width(this.bodySize).height(this.bodySize)
            .supportSvg2(true).draggable(false).accessibilityLevel('no').opacity(this.expanded || !this.hovered ? 0 : 1)
          Image($r('app.media.dsh_queue_chevron_up_outline')).width(this.bodySize).height(this.bodySize)
            .supportSvg2(true).draggable(false).accessibilityLevel('no').opacity(this.expanded ? 1 : 0)
        }.width(this.bodySize + 2).height(this.bodySize + 2)
        Text($r('app.string.desktop_transcript_reasoning')).fontSize(this.secondarySize()).fontFamily(this.bodyFamily)
          .fontColor(this.ink()).shaderStyle(this.shader(false)).onAreaChange((_previous: Area, current: Area): void => {
            const width = Number(current.width);
            if (Math.abs(this.titleWidth - width) > 0.1) { this.titleWidth = width; }
          })
        if (this.showPreview()) {
          Circle({ width: SEPARATOR_WIDTH, height: SEPARATOR_WIDTH }).fill(this.dots())
            .margin({ left: 2, right: 2 }).accessibilityLevel('no')
          Text(this.preview).key(this.previewKey).id(this.previewKey).fontSize(this.secondarySize()).fontFamily(this.bodyFamily)
            .maxLines(1).layoutWeight(1).fontColor(this.ink()).shaderStyle(this.shader(true))
            .textOverflow({ overflow: this.running ? TextOverflow.Clip : TextOverflow.Ellipsis })
            .onAreaChange((_previous: Area, current: Area): void => {
              const width = Number(current.width);
              if (Math.abs(this.previewWidth - width) > 0.1) { this.previewWidth = width; }
            })
        }
      }.width('100%')
    }.height(this.bodySize + 10).width('100%').padding({ left: 0, right: 2 }).borderRadius(Radius.XS)
      // R27-3：展开/折叠钮只认稳定的 rowKey（消息/部件 id + 块序号），展开态与预览文案走 props/状态更新，
      // 流式进度或旧式推理展开都不换 key/id，键盘焦点与读屏选中态留在同一节点上。
      .key(this.rowKey).id(this.rowKey)
      .accessibilitySelected(this.expanded).accessibilityDescription(this.runningDescription())
      .focusBox(desktopFocusBox()).focusOnTouch(false)
      .onVisibleAreaChange([0], (visible: boolean, ratio: number): void => {
        this.visible = visible && ratio > 0;
        this.syncAnimation();
      })
      // 直接切状态：animateTo 会让整行逐帧重建，SVG 反复解码，指针进出时闪。
      .onHover((hovered: boolean): void => { this.hovered = hovered; }).onClick(this.onToggle).hoverEffect(HoverEffect.None)
  }
}
