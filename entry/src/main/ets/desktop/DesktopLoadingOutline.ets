import { accessibility } from '@kit.AccessibilityKit';

/**
 * 加载指示器：直接用系统 LoadingProgress（原生环形动画，支持 .color(tint)）。
 * 不再自绘 SVG 旋转弧——ArkUI 只能改 SVG 的填充色，描边弧会被 fillColor 填成实心扇形；
 * 这里两端用色不同（品牌按钮反白、正文行内用正文色），只能走系统组件。
 * 系统“减弱动态效果”开启时用 enableLoading(false) 停在静态帧。
 */
@Component
export struct DesktopLoadingOutline {
  @Prop iconEdge: number = 16;
  @Prop tint: ResourceColor = Color.White;
  @State private spinning: boolean = true;
  private observingMotion: boolean = false;
  private readonly motionChanged = (enabled: boolean): void => {
    this.spinning = !enabled;
  };

  aboutToAppear(): void {
    try {
      this.spinning = !accessibility.isAnimationReduceEnabledSync();
      accessibility.onAnimationReduceStateChange(this.motionChanged);
      this.observingMotion = true;
    } catch (_) {
      this.spinning = false;
    }
  }

  aboutToDisappear(): void {
    if (this.observingMotion) {
      try { accessibility.offAnimationReduceStateChange(this.motionChanged); } catch (_) {}
      this.observingMotion = false;
    }
  }

  build() {
    LoadingProgress().width(this.iconEdge).height(this.iconEdge).color(this.tint)
      .enableLoading(this.spinning).accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
  }
}
