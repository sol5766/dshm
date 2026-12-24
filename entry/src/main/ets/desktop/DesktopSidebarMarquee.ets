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
import { DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';

// rc.4 Marquee.tsx 的 8px 容差和 0.03px/ms 对应到工作台的逻辑尺寸。
const MIN_REVEAL: number = 8;
const VP_PER_MS: number = 0.03;

@Component
export struct DesktopSidebarMarquee {
  @Prop text: ResourceStr = '';
  @Prop @Watch('activeChanged') active: boolean = false;
  @Prop tone: ResourceColor = $r('sys.color.font_primary');
  @Prop textFamily: string = '';
  /** 标题双击（重命名）由行拥有：事件语义在行里，本组件只负责转发。 */
  onTitleDoubleTap: (event: GestureEvent) => void = (_event: GestureEvent): void => {};
  @State private travelling: boolean = false;
  private contentWidth: number = 0;
  private viewportWidth: number = 0;
  private readonly scroller: Scroller = new Scroller();
  /** 上一次真正下发的滚动距离：可视宽度变化时据此判断要不要续跑。 */
  private applied: number = 0;

  private activeChanged(): void {
    if (!this.active) {
      // 回到静止分支：Scroll 卸载后本身就在起点，清掉测量值让下一次悬停重新起跑。
      this.travelling = false;
      this.applied = 0;
      this.contentWidth = 0;
      this.viewportWidth = 0;
    }
  }

  private start(): void {
    if (!this.active || this.contentWidth <= 0 || this.viewportWidth <= 0) { return; }
    const distance: number = this.contentWidth - this.viewportWidth;
    if (distance <= MIN_REVEAL) {
      if (this.travelling) {
        this.travelling = false;
        this.applied = 0;
        this.scroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false });
      }
      return;
    }
    if (this.travelling && Math.abs(distance - this.applied) < 1) { return; }
    // 视口在动画中变化时从可见位置重新计算剩余时长，避免按旧目标位置估算。
    const offset: number = this.travelling ? this.scroller.currentOffset().xOffset : 0;
    const duration: number = motionDuration(Math.round(Math.abs(distance - offset) / VP_PER_MS),
      this.getUIContext().getHostContext());
    this.applied = distance;
    this.travelling = true;
    const animation: ScrollAnimationOptions = { duration: duration, curve: Curve.Linear };
    const options: ScrollOptions = { xOffset: distance, yOffset: 0, animation: animation };
    this.scroller.scrollTo(options);
  }

  @Builder
  private RestingTitle() {
    Text(this.text)
      .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontFamily(this.textFamily).fontColor(this.tone)
      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
      .parallelGesture(TapGesture({ count: 2 }).onAction(this.onTitleDoubleTap))
  }

  build() {
    if (this.active) {
      Stack({ alignContent: Alignment.Start }) {
        Scroll(this.scroller) {
          Text(this.text)
            .fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontFamily(this.textFamily).fontColor(this.tone)
            .maxLines(1).textOverflow({ overflow: TextOverflow.Clip })
            .onAreaChange((_old: Area, area: Area): void => {
              if (!this.active || this.contentWidth === Number(area.width)) { return; }
              this.contentWidth = Number(area.width);
              this.start();
            })
        }
        .scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.None).enableScrollInteraction(false)
        .fadingEdge(true, { fadingEdgeLength: LengthMetrics.vp(12) })
        .width('100%').height(DESKTOP_TYPE_SMALL_LINE).align(Alignment.Start)
        // 保留布局测量。未达到滚动阈值时仍由省略号文本负责呈现和读屏。
        .visibility(this.travelling ? Visibility.Visible : Visibility.Hidden)
        .onAreaChange((_old: Area, area: Area): void => {
          if (!this.active || this.viewportWidth === Number(area.width)) { return; }
          this.viewportWidth = Number(area.width);
          this.start();
        })
        .parallelGesture(TapGesture({ count: 2 }).onAction(this.onTitleDoubleTap))
        if (!this.travelling) {
          this.RestingTitle()
        }
      }.width('100%').height(DESKTOP_TYPE_SMALL_LINE)
    } else {
      this.RestingTitle()
    }
  }
}
