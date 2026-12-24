/**
 * 轨间拖拽把手（P0：AppFrame 的轨道之间，不属于任何一条轨道）。
 *
 * ## 为什么它是个独立组件而不是宿主的一个 builder
 *
 * 它是**两条轨道之间**的东西（左侧主内容 / 右侧栏），既不属于主区也不属于右栏——
 * 把它放在装配器里，装配器就还得知道"把手的命中区域要多宽""拖动时谁改宽度"。
 * 抽出来之后，AppFrame 的 chrome 全部各有其主（`SidebarShell` / `MainHeaderShell` /
 * `RightbarShell` / 本组件），装配器只剩"把谁放在哪"。
 *
 * ## 它的两条真实约束（都是先前踩出来的）
 *
 * 1. **视觉只有 12vp，命中区域按输入模态放宽**（触控 44 / 指针 24）：细线点不中是移动端
 *    最常见的"看起来能用、实际点不到"。`responseRegion` 只扩大命中、不改布局。
 * 2. **拖动策略不在组件里**：起点归一化、可用空间夹取、方向规则（左拖变宽）都在
 *    `LayoutController.dragDetailWidth` 的纯函数里（有断言）。组件只把 pan 偏移量交出去。
 */

import { Sz } from 'appstate';

/** 无障碍单次调整的步长（vp）：两块视觉把手宽，扫一下看得出变化，又不会一步跨过头。 */
const A11Y_RESIZE_STEP_VP: number = Sz.DRAG_GRIP * 2;

/**
 * 无障碍「调整」操作（`accessibilityCustomActions`）。
 *
 * 【为什么要单独抽一个 modifier】`accessibilityCustomActions` 从 API 26 才有；旧设备上在属性链里
 * 直接调用会得到 `undefined is not callable`（与 `WebApp.ets` 的 `WebContextMenuCompat` 同一类事故）。
 * `typeof` 探针把调用挡在能力存在之后，旧设备只是没有这条捷径，拖拽与朗读都不受影响。
 *
 * 【为什么动作名是英文常量】`IncreaseValue` / `DecreaseValue` 是系统约定的「可调值」动作名：两者之一
 * 存在时，屏幕朗读不再列自定义操作菜单，改把单指上下扫动映射成调大 / 调小。它们不是给用户看的文案
 * （朗读仍是 `a11y_track_resize`），故不做本地化。
 */
class TrackResizeAdjustActions implements AttributeModifier<ColumnAttribute> {
  private readonly stepVp: number;
  private readonly start: () => void;
  private readonly update: (deltaXVp: number) => void;
  private readonly end: () => void;

  constructor(stepVp: number, start: () => void, update: (deltaXVp: number) => void, end: () => void) {
    this.stepVp = stepVp;
    this.start = start;
    this.update = update;
    this.end = end;
  }

  /** 一次调整 = 一次完整的「起点归一化 → 按偏移量算宽度 → 落盘」，与拖拽走同一条路径。 */
  private nudge(deltaXVp: number): void {
    this.start();
    this.update(deltaXVp);
    this.end();
  }

  applyNormalAttribute(instance: ColumnAttribute): void {
    if (typeof instance.accessibilityCustomActions !== 'function') {
      return;
    }
    const actions: AccessibilityCustomAction[] = [
      // 把手在详情栏左边缘：往左拖（负偏移）是变宽。
      { name: 'IncreaseValue', onAction: (): void => { this.nudge(-this.stepVp); } },
      { name: 'DecreaseValue', onAction: (): void => { this.nudge(this.stepVp); } }
    ];
    instance.accessibilityCustomActions(actions);
  }
}

@Component
export struct TrackResizer {
  /** 视觉宽度（默认 `Sz.DRAG_GRIP`；调用方一般不需要改） */
  @Prop gripWidthVp: number = Sz.DRAG_GRIP;
  /**
   * 命中区域宽度（触控 44 / 指针 24）。
   *
   * 【为什么由宿主给】它取决于**输入模态事实**（`Sz.TOUCH_MIN` / `Sz.POINTER_MIN` 的取舍），
   * 而那是宿主的判定；组件只把它映射成 `responseRegion`。
   */
  @Prop hitWidthVp: number = Sz.TOUCH_MIN;

    /*
   * 【命名注意】不能叫 `onDragStart` / `onDragEnd`：它们是 ArkUI `CustomComponent` 基类上的
   * 保留成员名，声明成同名的回调会被判"与基类不兼容"（编译器直接报 not assignable）。
   * 这里统一用 `onGrip*`：把手（grip）的语言，也避免与基类的拖拽生命周期撞名。
   */
  onGripStart: () => void = () => {
  };
  onGripUpdate: (deltaXVp: number) => void = () => {
  };
  onGripEnd: () => void = () => {
  };

  build() {
    Column() {
      Divider()
        .vertical(true)
        .color($r('sys.color.comp_divider'))
    }
    .width(this.gripWidthVp)
    .height('100%')
    .justifyContent(FlexAlign.Center)
    // 只扩大命中，不改布局：视觉仍是一条细线
    .responseRegion({ x: -(this.hitWidthVp - this.gripWidthVp) / 2, y: 0,
      width: this.hitWidthVp, height: '100%' })
    .accessibilityText($r('app.string.a11y_track_resize'))
    // 整块把手是一个无障碍节点（内部只有装饰性 Divider），读屏直接读上面那条文案
    .accessibilityGroup(true)
    .accessibilityLevel('yes')
    // 每次渲染重建 modifier：它只持有三个回调的转发，不缓存任何可变态
    .attributeModifier(new TrackResizeAdjustActions(A11Y_RESIZE_STEP_VP,
      (): void => {
        this.onGripStart();
      },
      (deltaXVp: number): void => {
        this.onGripUpdate(deltaXVp);
      },
      (): void => {
        this.onGripEnd();
      }))
    .gesture(
      PanGesture({ direction: PanDirection.Horizontal })
        .onActionStart(() => {
          this.onGripStart();
        })
        .onActionUpdate((event: GestureEvent) => {
          this.onGripUpdate(event.offsetX);
        })
        .onActionEnd(() => {
          this.onGripEnd();
        })
    )
  }
}
