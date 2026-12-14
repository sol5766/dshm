/**
 * 侧栏会话标题：静止时按 WebUI 的省略号裁切，指针停在行上（或该行菜单展开）时
 * 把被裁掉的标题匀速滚到末端并停住，指针离开立刻回到起点。
 *
 * 口径来自 WebUI `dsh-client-ui-workspace/src/client/rows/Rows.tsx` 的
 * `useHoverMarquee(titleRef, { hold: menuOpen })` 与
 * `Rows.module.css:202-208` 的注释：匀速到远端 → 停住 → 离开时一步回位
 * （不是循环跑马灯，所以不用 ArkUI 的 `Marquee`，它只会无限循环）。
 *
 * 实现取「静止=Text 省略号 / 悬停=横向 Scroll 单向滚动」两条分支：
 * 静止分支保留省略号，悬停分支让 Text 拿到自身宽度再滚到 `content - viewport`。
 * Scroll 关掉交互（`enableScrollInteraction(false)`），滚轮/拖动不会抢行内点击与拖拽手势。
 *
 * 注意：这里只能滚出**标题字符串本身**的内容。宿主给的 `title` 若被截断（例如
 * 会话标题生成失败时按固定长度截断），侧栏就只会显示那段短标题——不要试图在这里补全，
 * 标题来源在 `session/list` 的 `projections.values.title`。
 */
import { motionDuration } from 'platform';
import { LengthMetrics } from '@kit.ArkUI';
import { Fs } from 'appstate';

/** WebUI 观感是匀速；这里取 36vp/s，短标题再给一个下限，避免一帧闪过去。 */
const MARQUEE_SPEED: number = 36;
const MARQUEE_MIN_MS: number = 320;

@Component
export struct DesktopSidebarMarquee {
  @Prop text: ResourceStr = '';
  @Prop @Watch('activeChanged') active: boolean = false;
  @Prop tone: ResourceColor = $r('sys.color.font_primary');
  @Prop textFamily: string = '';
  /** 标题双击（重命名）由行拥有：事件语义在行里，本组件只负责转发。 */
  onTitleDoubleTap: (event: GestureEvent) => void = (_event: GestureEvent): void => {};
  @State private contentWidth: number = 0;
  @State private viewportWidth: number = 0;
  private readonly scroller: Scroller = new Scroller();
  /** 上一次真正下发的滚动距离：可视宽度变化时据此判断要不要续跑。 */
  private applied: number = 0;

  private activeChanged(): void {
    if (!this.active) {
      // 回到静止分支：Scroll 卸载后本身就在起点，清掉测量值让下一次悬停重新起跑。
      this.applied = 0;
      this.contentWidth = 0;
      this.viewportWidth = 0;
    }
  }

  private distance(): number {
    return Math.max(0, this.contentWidth - this.viewportWidth);
  }

  private start(): void {
    // 两个宽度都量到才起跑：只拿到一半（例如内容已量到、视口还是 0）时算出的距离是错的，
    // 之后视口补齐又要按新距离重跑，肉眼就是「忽快忽慢」。等齐再跑，一次到位。
    if (!this.active || this.contentWidth <= 0 || this.viewportWidth <= 0) { return; }
    const distance = this.distance();
    if (distance <= 0) { return; }
    // 悬停后行尾动作（置顶 / 归档 / 更多）出现会挤窄标题：按**剩余**距离续跑，
    // 时长 = 剩余距离 / 速度，匀速观感不变（首跑用更长的下限，避免短标题一帧闪过去）。
    const previous = this.applied;
    const delta = Math.abs(distance - previous);
    if (previous > 0 && delta < 1) { return; }
    const floor = previous > 0 ? 120 : MARQUEE_MIN_MS;
    const duration = motionDuration(Math.max(floor, Math.round(delta / MARQUEE_SPEED * 1000)),
      this.getUIContext().getHostContext());
    this.applied = distance;
    // 减动效开启时 duration=0：直接落到末端，不再做位移动画。
    const animation: ScrollAnimationOptions = { duration: duration, curve: Curve.Linear };
    const options: ScrollOptions = { xOffset: distance, yOffset: 0, animation: animation };
    this.scroller.scrollTo(options);
  }

  build() {
    if (this.active) {
      Scroll(this.scroller) {
        Text(this.text)
          .fontSize(Fs.SECONDARY).fontFamily(this.textFamily).fontColor(this.tone)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Clip })
          .onAreaChange((_old: Area, area: Area): void => {
            this.contentWidth = Number(area.width);
            this.start();
          })
          .parallelGesture(TapGesture({ count: 2 }).onAction((event: GestureEvent): void => {
            this.onTitleDoubleTap(event);
          }))
      }
      .scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.None).enableScrollInteraction(false)
      // WebUI「跑马灯把还在藏字的左右两端渐隐」用系统能力：Scroll 自带的边缘渐隐，
      // 只在内容真的越过该边时出现（左端滚出后才淡出左缘），不需要自己画渐变。
      .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(8) })
      .width('100%').height(20).align(Alignment.Start)
      .onAreaChange((_old: Area, area: Area): void => {
        this.viewportWidth = Number(area.width);
        this.start();
      })
    } else {
      Text(this.text)
        .fontSize(Fs.SECONDARY).fontFamily(this.textFamily).fontColor(this.tone)
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
        .parallelGesture(TapGesture({ count: 2 }).onAction((event: GestureEvent): void => {
          this.onTitleDoubleTap(event);
        }))
    }
  }
}
