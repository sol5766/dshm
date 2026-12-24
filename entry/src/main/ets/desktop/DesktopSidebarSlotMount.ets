/**
 * 侧栏槽位投影的 ArkUI 挂载件。
 *
 * 原版 renderer 在每个 `sidebar.*` 槽位的真实渲染点都打了稳定锚点
 * `[data-slot="<slotId>"]`（含第三方组件、owner props、上下文与交互）。本组件把那一个
 * 真实锚点挂进同源 ArkWeb，并按内容实测高度撑开；**不重画槽位、不模拟主面板 props、
 * 不调用 `renderSlot`**。
 *
 * 【只给命中的槽位挂】槽位是否真有第三方注册，由既有常驻设置自举面一次性预检
 * （`snapshot().sidebarSlots`）；宿主只对本清单里的槽位创建本组件。清单为空时侧栏
 * 连一个 ArkWeb 都不起。
 *
 * 【为什么独立成件】`DesktopNativePluginSurface` 的 props 面很大（会话、文件、输入区等），
 * 侧栏槽位只需要 `launchUrl + slotId + 条宽`；把这一层收窄，侧栏视图就不必知道插件面的细节。
 */
import {
  DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT,
  DesktopNativePluginSurface,
  desktopSidebarPanelFactorySlot,
  desktopSidebarPanelId,
  desktopSidebarSlotId
} from './DesktopNativePluginSurface';

@Component
export struct DesktopSidebarSlotMount {
  onPickWorkspaceDirectory?: () => Promise<string>;
  /** 宿主页地址（空串 = 不挂载；侧栏在没有 Host 时不显示任何插槽内容）。 */
  @Prop launchUrl: string = '';
  /** 已由宿主校验过的 `sidebar.*` 槽位 id（空串 = 不挂载）。 */
  @Prop slotId: string = '';
  /** 收窄呈现（rail / 单栏）时只给最小宽度，内容仍由原版自行决定。 */
  @Prop compact: boolean = false;
  /**
   * 逐会话行槽位绑定的真实会话 id（空串 = 面板级槽位，不按会话绑定）。
   * 槽位锚点在原版页面上每行一份，只有带上这一行的 sessionId 才能取到唯一锚点。
   */
  @Prop slotSessionId: string = '';
  /**
   * 面板行工厂槽的目标**面板 id**（`sidebar.panel.icon` / `sidebar.panel.trailing` 专用）。
   * 这两个工厂在原版每个面板行都渲染一份包装，面板 id 是唯一能锁到"本行"的身份；
   * 非面板行工厂槽传空串，面板行工厂槽传空串则整块不起（不猜行）。
   */
  @Prop slotPanelId: string = '';
  /** 固定条宽（vp，0 = 撑满父宽）：会话行里的动作条只需一小格，不能吃掉整行宽度。 */
  @Prop widthVp: number = 0;
  /**
   * 宿主是否把本件放进**与稳定节点同一个无间距容器**（`Column({ space: 0 })`）。
   * 这种落点上父容器不再给 2vp 行距，所以要由本件在**实测到内容之后**补出下边 2vp；
   * 未就绪时补 0，空槽位对布局零贡献（不硬减像素、也不留空档）。
   */
  @Prop flowSpacing: boolean = false;
  /**
   * 就绪回调：根槽宿主据此决定是否用本投影替代原生侧栏。
   * 只有实测到真实正高度才算就绪；失败 / 未注册恒为 false，原生侧栏继续承接。
   */
  onSlotReady: (ready: boolean) => void = (_ready: boolean): void => {};
  /**
   * 槽位实测高度（0 = 未就绪 / 没有第三方注册）。外层只留 1vp 探测条让 ArkWeb 保持存活，
   * 拿到高度后才按真实内容撑开；这样未注册时侧栏布局与现在逐像素一致。
   */
  @State private slotHeight: number = 0;
  /** 当前侧栏条宽：原版锚点按它钉到左上角，避免整窗宽把内容拉横。 */
  @State private stripWidth: number = 0;

  /**
   * 两道闸门同时成立才起 ArkWeb：
   *   · 宿主页地址非空（没有 Host 时侧栏不挂任何投影面）；
   *   · 槽位 id 在**宿主 / ArkUI 同源白名单**里（`desktopSidebarSlotId`，与 client.js 的
   *     `SIDEBAR_SLOT_OWNERS` 逐字一致）——白名单外一律返回空串，本面保持 0 高度。
   * 【为什么再校验一次】页面已用预检命中过滤，但本组件仍是独立可复用件：任何调用点传入
   * 拼错 / 硬塞的 id 都不该悄悄创建一块同源 ArkWeb。这里不是第二套白名单，是同一个函数。
   */
  private slotReady(): boolean {
    const slotId: string = desktopSidebarSlotId(this.slotId);
    if (this.launchUrl.length === 0 || this.stripWidth <= 0 || slotId.length === 0) { return false; }
    // 面板行工厂槽：没有合法面板 id 就不起（页面会报 panel-unknown，这里先不浪费一块 ArkWeb）。
    if (desktopSidebarPanelFactorySlot(slotId)) { return desktopSidebarPanelId(this.slotPanelId).length > 0; }
    return true;
  }

  /** 条宽：会话行里按 `widthVp` 收成一格，其余位置撑满父宽（与既有侧栏布局一致）。 */
  private mountWidth(): Length {
    return this.widthVp > 0 ? this.widthVp : '100%';
  }

  @BuilderParam nativeFallback: () => void = this.emptyFallback;

  @Builder
  emptyFallback() {
  }

  @Builder
  private Projection() {
    // 【为什么根是 Stack 而不是 Column】探测期的 1vp 探测条不能参与父容器的 `Column(space: 2)` 布局：
    // 根高度在未测得内容时恒为 0，ArkWeb 仍以 1vp 存活（透明绘制、不裁剪、不拦截命中），
    // 于是"已注册但内容为空"的槽位对侧栏布局零贡献，和没有这块投影时逐像素一致；
    // 实测到正高度后才把根撑到真实高度并显露（父容器的 2vp 行距随之自然恢复）。
    Stack({ alignContent: Alignment.TopStart }) {
      if (this.slotReady()) {
        Column() {
          DesktopNativePluginSurface({
            launchUrl: this.launchUrl,
            mode: DESKTOP_NATIVE_PLUGIN_MODE_SIDEBAR_SLOT,
            onPickWorkspaceDirectory: this.onPickWorkspaceDirectory,
            presetSidebarSlotId: desktopSidebarSlotId(this.slotId),
            presetSidebarSlotSessionId: this.slotSessionId,
            presetSidebarSlotPanelId: desktopSidebarPanelId(this.slotPanelId),
            compact: this.compact,
            sidebarFooterWidth: this.stripWidth,
            onSlotHeight: (height: number): void => {
              const next: number = height > 0 ? Math.floor(height) : 0;
              if (this.slotHeight !== next) { this.slotHeight = next; this.onSlotReady(next > 0); }
            }
          })
        }
        .width(this.mountWidth())
        .height(this.slotHeight > 0 ? this.slotHeight : 1)
      }
    }
    .width(this.mountWidth())
    .height(this.slotHeight > 0 ? this.slotHeight : 0)
    // 只有露出真实内容时才裁剪 / 不透明；空态不裁剪（1vp 探测条照常绘制与测量）、完全透明。
    .clip(this.slotHeight > 0)
    .opacity(this.slotHeight > 0 ? 1 : 0)
    // 落在无间距容器里时，实测到内容后才补出与上一行之间的 2vp（空态补 0）。
    .margin({ top: 0, bottom: this.flowSpacing && this.slotHeight > 0 ? 2 : 0 })
    .hitTestBehavior(this.slotHeight > 0 ? HitTestMode.Default : HitTestMode.None)
    .accessibilityLevel(this.slotHeight > 0 ? 'yes' : 'no-hide-descendants')
    .onAreaChange((_old: Area, area: Area): void => {
      const next: number = Number(area.width);
      const rounded: number = Number.isFinite(next) && next > 0 ? Math.floor(next) : 0;
      if (this.stripWidth !== rounded) { this.stripWidth = rounded; }
    })
  }

  build() {
    if (this.slotId === 'sidebar.workspaces') {
      // 浏览区独占剩余高度。原版内容超过可见高度时仍能滚动到末尾。
      Stack({ alignContent: Alignment.TopStart }) {
        Scroll() {
          this.Projection()
        }.width('100%').height('100%').scrollBar(BarState.Auto)
          .hitTestBehavior(this.slotHeight > 0 ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel(this.slotHeight > 0 ? 'yes' : 'no-hide-descendants')
        if (this.slotHeight <= 0) {
          this.nativeFallback()
        }
      }.width('100%').height('100%')
    } else if (this.slotId === 'sidebar.session.action' || this.slotId === 'sidebar.settings') {
      // 注册只说明需要探测。保留可操作的原生节点，实测到非零高度才在同次布局中替换。
      // 投影一直留在第一项，回退节点的增删不会重建 Web 或重新发起探测。
      Column({ space: 0 }) {
        this.Projection()
        if (this.slotHeight <= 0) {
          this.nativeFallback()
        }
      }.width('100%')
    } else {
      this.Projection()
    }
  }
}
