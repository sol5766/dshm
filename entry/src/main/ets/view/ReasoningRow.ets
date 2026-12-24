/**
 * 过程流里的**思考块**（P2-6 第二刀：从"回合渲染"里抽出的共用呈现）。
 *
 * ## 为什么单独成组件
 *
 * 思考块在**两处**出现，形状必须一致：
 *   · **轨迹视图**：思考是一条独立条目（`TrajectoryKind.REASONING`），直接列在时间线上；
 *   · **对话视图**：思考挂在回合的"过程分组"里（分组展开时才可见）。
 *
 * 抽出来之前，轨迹视图那条只能用宿主的一个 `@Builder` 画，而对话视图那条画在 `TurnView` 里
 * —— 两处各写一份必然走样（本仓反复出现的教训：`ToolCard` / `DeliverableCard` / `FileTreePane`
 * 都是同一个理由抽出来的）。现在两处**共用这一份**。
 *
 * ## 两条保留的语义
 *
 * 1. **折叠默认收起**：思考是"可看可不看"的过程信息，默认展开会把答案挤下去；
 * 2. **流式时标题变"思考中…"**：这是"模型正在想"的唯一界面信号（此时正文还没到）。
 *    已结束则给"已思考 N 秒"（`formatDuration`），拿不到时长就退回"思考过程"——
 *    不编一个看起来像读数的时间。
 *
 * ## 展开态是入参
 *
 * 与 `ToolCard` 同一条规矩：主区有「展开全部 / 收起全部」，那是**跨行**操作 ⇒
 * 展开集合的唯一真值在宿主（`TurnView` 或轨迹列表），本组件只吃 `expanded` 并上报 `onToggle`。
 */

import { Fs, Radius, Sp, TrajectoryItem, formatDuration } from 'appstate';
import { Border } from 'appstate';
import { MarkdownRenderer } from './MarkdownRenderer';

/** 思考块（默认收起；流式时标题为"思考中…"） */
@Component
export struct ReasoningRow {
  /** 要显示的思考条目 */
  @Prop item: TrajectoryItem;
  /** 是否已展开（唯一真值在宿主） */
  @Prop expanded: boolean = false;
  /** 点整块或标题都能开合 */
  onToggle: () => void = () => {
  };

  /** 标题：流式 > 有耗时 > 通用措辞（不编读数） */
  private title(): string {
    if (this.item.streaming) {
      return this.res($r('app.string.desktop_reasoning_streaming'));
    }
    if (this.item.elapsedMs > 0) {
      return this.res1($r('app.string.desktop_reasoning_elapsed'), formatDuration(this.item.elapsedMs));
    }
    return this.res($r('app.string.desktop_transcript_reasoning'));
  }

  /** 资源文案 → 字符串（标题是纯文本拼装，先落成当前语言文本） */
  private res(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private res1(res: Resource, a: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a) ?? '';
  }

  build() {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.S }) {
        Image($r('app.media.dsh_chat_think_outline')).width(16).height(16)
          .width(14).height(14)   // token-exempt: 行内图标尺寸（搬迁不改视觉；与 Fs.CAPTION 同值但语义不同）

          .accessibilityLevel('no')
        Text(this.title())
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .layoutWeight(1)
        Text(this.expanded
          ? $r('app.string.desktop_action_fold_collapse')
          : $r('app.string.desktop_action_fold_expand'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.brand'))
      }
      .width('100%')

      if (this.expanded) {
        MarkdownRenderer({ text: this.item.body, muted: true })
      }
    }
    .width('100%')
    .padding(Sp.S)
    .borderRadius(Radius.S)
    .borderWidth(Border.HAIRLINE)
    .borderColor($r('sys.color.comp_divider'))
    .accessibilityText($r('app.string.a11y_thinking_toggle'))
    .onClick(() => {
      this.onToggle();
    })
  }
}
