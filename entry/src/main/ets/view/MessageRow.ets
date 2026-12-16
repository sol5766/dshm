/**
 * 一条消息的**行级交互**（P2-4：从 `ConversationPane` 里抽出的一整块）。
 *
 * ## 它拥有什么（此前散在父组件里的五份状态 + 三段呈现）
 *
 * 1. **悬停态**与它决定的卡片底色；
 * 2. **上下文菜单**（长按 / 右键唤起同一个菜单）与它的开关；
 * 3. **行内操作条**（复制 / 有帮助 / 没帮助 / 引用 / 重发 / 撤回评价）；
 * 4. **反馈表单**（`MessageFeedback`）与本次评价的取向；
 * 5. 手势与菜单的**语义来源**：`InputPolicy` 的三条判定（`hoverEnabled` /
 *    `contextMenuGestures` / `menuGestureHintLabel`）——原先在父组件里散着三个包装方法。
 *
 * ## 为什么"一行里的一件事"要单独成组件
 *
 * 父组件（会话正文）负责的是**过程流的分组与顺序**（回合 / 过程块 / 答案）；
 * 而"这条消息悬停时什么样、长按出什么菜单、评价怎么提交"是**行级**的事。
 * 两者混在一个 1400 行的组件里时，任何一处改动都要通读全文——
 * 这也是本轮拆分的动机（与 `ToolCard` / `DeliverableCard` 同一条规矩）。
 *
 * ## 边界：反馈的**持久化**不在这里
 *
 * 评价的读写走 `SessionHub` 的 `feedback/put` / `feedback/delete`（CAS 版本、失败原因），
 * 那是**中枢的事**；本组件只把"用户选了什么"转出去，回执（`notice`）与"成功才关面板"
 * 的提交策略由父组件决定。代价是两个 prop，收益是：行组件**不持有跨行状态**
 * （一条消息的提交结果不会影响另一条的显示）。
 *
 * ## 仍归父组件的两件事（有意为之）
 *
 * · **思考块与正文的展开态**：父组件有「展开全部 / 收起全部」，那是**跨行**的操作，
 *   所以展开集合的唯一真值在父组件（与 `ToolCard` 的 `expanded` 同理）；
 * · **菜单动作清单的判定**（要不要给"重发"、要不要给"撤回评价"）：它要读中枢的反馈记录，
 *   属于"这条消息现在能做什么"，由父组件算好传进来（`actions`）。
 */

import {
  Fs, HarmonyColor, MenuGesture, Radius, Sp, Speaker,
  TrajectoryItem, contextMenuGestures, formatDuration, formatStamp, hoverEnabled
} from 'appstate';
/** 类型单独 import type（本仓约定：值与类型分开写） */
import type { InputModality } from 'appstate';
import { dialogMaterial } from 'platform';
import { DESKTOP_MENU_RADIUS } from '../desktop/DesktopMenuOptions';
import type { NativeAction } from './NativePrimitives';
import { NativeActionBar } from './NativePrimitives';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MessageFeedback } from './MessageFeedback';

/**
 * 长按菜单的**无障碍第二入口**（审计 b1-i18n-a11y.md B3）。
 *
 * ## 为什么需要它
 *
 * 本行的菜单只有两条手势入口：触控长按、指针右键。读屏用户既没有稳定的
 * "长按"（双指长按在部分读屏下会被拦截），也没有右键；菜单里的复制 / 引用 /
 * 重发对他们等于不存在。把**同一份动作清单**映射成无障碍「自定义操作」后，
 * 读屏的操作菜单（TalkBack 的"操作"、VoiceOver 的 rotor）可以直接执行同一批动作。
 *
 * ## 为什么包成 `AttributeModifier`
 *
 * `accessibilityCustomActions` 从 API 26 才有；旧设备上在属性链里直接调用会得到
 * `undefined is not callable`（与 `view/shell/TrackResizer.ets` 同一类事故）。
 * `typeof` 探针把调用挡在能力存在之后：旧设备只是没有这条捷径，长按与朗读不受影响。
 */
class MessageRowMenuActions implements AttributeModifier<ColumnAttribute> {
  private readonly actions: AccessibilityCustomAction[];

  constructor(actions: AccessibilityCustomAction[]) {
    this.actions = actions;
  }

  applyNormalAttribute(instance: ColumnAttribute): void {
    // 没有动作（助手消息走可见操作条，见 `customActions`）时不出空节点
    if (this.actions.length === 0) {
      return;
    }
    if (typeof instance.accessibilityCustomActions !== 'function') {
      return;
    }
    // 整组节点要能被读屏命中，才轮得到它的「自定义操作」；与 TrackResizer 同一条链
    instance.accessibilityLevel('yes');
    instance.accessibilityCustomActions(this.actions);
  }
}

/** 一条消息的卡片（表头 + 正文 + 动作条 + 上下文菜单 + 反馈表单） */
@Component
export struct MessageRow {
  /** 这一行的数据 */
  @Prop item: TrajectoryItem;
  /** 无障碍文案（父组件按"去标记纯文本"生成） */
  @Prop a11yText: string = '';
  /** 两个输入模态事实（策略模型的输入） */
  @Prop hasPointer: boolean = false;
  @Prop hasKeyboard: boolean = false;
  /** 这条消息正在被评价（父组件持有：它决定"哪条开着"） */
  @Prop feedbackOpen: boolean = false;
  /** 父组件侧的反馈回执（提交结果由父组件决定，这里只显示） */
  @Prop feedbackNotice: string = '';
  /** 该条消息**宿主记录的**评价（决定菜单里要不要给"撤回评价"） */
  @Prop storedRating: string = '';
  /** 该条消息**已存**的反馈类别 / 说明（反馈面板的初值） */
  @Prop storedCategory: string = '';
  @Prop storedNote: string = '';
  /** 动作清单（判定在父组件侧，见 `messageActionsOf`） */
  @Prop actions: NativeAction[] = [];
  /** 动作点击（复制 / 评价 / 引用 / 重发 / 撤回评价 的统一出口） */
  onAction: (item: TrajectoryItem, id: string) => void = () => {
  };
  /** 打开反馈（父组件记"哪条开着"，并把本次取向传回来） */
  onOpenFeedback: (item: TrajectoryItem, rating: string) => void = () => {
  };
  /** 提交评价 */
  onSubmitFeedback: (item: TrajectoryItem, rating: string, category: string, note: string) => void =
    (item: TrajectoryItem, rating: string, category: string, note: string) => {
    };
  /** 关闭反馈面板（含清空它的回执） */
  onCloseFeedback: () => void = () => {
  };

  /** 鼠标是否停在这一行上（只有指针设备才成立——判定见 `isHovered`） */
  @State hovered: boolean = false;
  /** 上下文菜单是否已打开 */
  @State menuShown: boolean = false;

  /** 输入模态快照（策略模型的输入；本组件只做映射，不做判断） */
  private modality(): InputModality {
    return { hasKeyboard: this.hasKeyboard, hasPointer: this.hasPointer };
  }

  private speakerLabel(): string {
    if (this.item.speaker === Speaker.USER) { return this.resText($r('app.string.message_speaker_me')); }
    if (this.item.speaker === Speaker.SYSTEM) { return this.resText($r('app.string.message_speaker_system')); }
    return this.resText($r('app.string.message_speaker_assistant'));
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  /** 悬停态（只有指针设备才可能有"悬停"这个概念） */
  private isHovered(): boolean {
    return hoverEnabled(this.modality()) && this.hovered;
  }

  /** 是否支持右键唤起菜单（手势集合来自策略模型，不在视图里散落判断） */
  private rightClickEnabled(): boolean {
    return contextMenuGestures(this.modality()).indexOf(MenuGesture.RIGHT_CLICK) >= 0;
  }

  build() {
    Column({ space: Sp.XS }) {
      // ── 表头：谁 · 钟点 · 时长 · 模型 ──
      Row({ space: Sp.S }) {
        Text(this.speakerLabel())
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
        Text(formatStamp(this.item.at, Date.now()))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
        if (this.item.elapsedMs > 0) {
          // E204：钟点 + 时长并列（官方"实际时间"的信息，不额外做开关）
          Text(`${formatStamp(this.item.at, Date.now())} · ${formatDuration(this.item.elapsedMs)}`)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
        }
        Blank()
        if (this.item.model.length > 0) {
          Text(this.item.model)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
        }
      }
      .width('100%')

      // ── 正文（Markdown；流式光标跟在句尾）──
      MarkdownRenderer({ text: this.item.streaming ? this.item.body + ' ▌' : this.item.body })

      // ── 行内动作条（助手消息才有；用户消息的动作在长按菜单里）──
      if (this.item.speaker === Speaker.ASSISTANT) {
        NativeActionBar({
          actions: this.actions,
          onAction: (id: string) => {
            if (id === 'like' || id === 'dislike') {
              // 评价要开表单：取向先记在父组件（它管"哪条开着"），表单本身在这里
              this.onOpenFeedback(this.item, id === 'like' ? 'positive' : 'negative');
              return;
            }
            this.onAction(this.item, id);
          }
        })
          .width('100%')
      }

      // ── 反馈表单（开与关由父组件的 `feedbackOpen` 决定）──
      if (this.feedbackOpen) {
        MessageFeedback({
          initialCategory: this.storedCategory,
          initialNote: this.storedNote,
          notice: this.feedbackNotice,
          onSubmit: (category: string, note: string) => {
            this.onSubmitFeedback(this.item, this.storedRating, category, note);
          },
          onCancel: () => {
            this.onCloseFeedback();
          }
        })
      }
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor(this.isHovered()
      ? HarmonyColor.SURFACE_TERTIARY
      : (this.item.speaker === Speaker.USER ? HarmonyColor.SURFACE_RAISED : HarmonyColor.SURFACE))
    // 悬停反馈：只有指针设备才有"悬停"这个概念（策略模型回答，视图不自己判断）
    .onHover((isHover: boolean) => {
      if (!hoverEnabled(this.modality())) {
        return;
      }
      this.hovered = isHover;
    })
    .accessibilityText(this.a11yText)
    // 读屏第二入口：用户消息没有可见操作条，靠整组节点 + 自定义操作把长按菜单的动作暴露出来
    .accessibilityDescription(this.menuHint())
    .accessibilityGroup(this.menuEntryGrouped())
    .attributeModifier(new MessageRowMenuActions(this.customActions()))
    // 触控：长按；指针：右键。**两者唤起同一个菜单**（P3「同一套交互语义」）——
    // 手势集合由输入策略模型决定（`contextMenuGestures`），此处只做映射。
    .gesture(LongPressGesture().onAction(() => {
      this.menuShown = true;
    }))
    .onMouse((e: MouseEvent) => {
      if (this.rightClickEnabled() && e.button === MouseButton.Right) {
        this.menuShown = true;
      }
    })
    .bindContextMenu(this.menuShown, this.contextMenu(), {
      placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS,
      systemMaterial: dialogMaterial(),
      // 原生关闭（点空白/返回）时要复位，否则菜单再也打不开（与 Sheet 同一个坑）
      onDisappear: () => {
        this.menuShown = false;
      }
    })
  }

  /** 菜单项的无障碍文案：NativeAction.a11y 可以是字符串或资源，统一解析成最终文本 */
  private actionA11y(a: NativeAction): string {
    const value = a.a11y;
    if (value === undefined) {
      return a.label;
    }
    if (typeof value === 'string') {
      return value.length > 0 ? value : a.label;
    }
    const context = this.getUIContext().getHostContext();
    return context === undefined ? a.label : context.resourceManager.getStringSync(value.id);
  }

  /**
   * 是否把整行收成一个无障碍节点。
   *
   * 【只对用户消息】助手消息的行内操作条（`NativeActionBar` → `NativeChip`）本身就是
   * `Text` + `onClick` + `accessibilityText`，读屏可单独聚焦、逐个触发，已经可达；
   * 再收成整组反而会吞掉正文里的代码复制 / 文件引用等子控件。
   *
   * 【反馈表单开着时也必须放开】面板里的类别 chip 与说明输入要能被逐个聚焦，
   * 整组会把它们并进父节点，等于让表单不可填。
   */
  private menuEntryGrouped(): boolean {
    return this.item.speaker === Speaker.USER && !this.feedbackOpen;
  }

  /** 给整行读一句"更多操作在哪"，只在真正提供自定义操作的场合给，避免助手消息多读一句 */
  private menuHint(): string {
    return this.menuEntryGrouped() ? this.resText($r('app.string.a11y_message_actions_hint')) : '';
  }

  /**
   * 菜单动作 → 无障碍自定义操作（**同一份 `actions`、同一个出口**）。
   *
   * 只有用户消息需要：助手消息的同一批动作已经由可见操作条暴露（见 `menuEntryGrouped`）。
   */
  private customActions(): AccessibilityCustomAction[] {
    const out: AccessibilityCustomAction[] = [];
    if (!this.menuEntryGrouped()) {
      return out;
    }
    this.actions.forEach((a: NativeAction): void => {
      // 与菜单一致：禁用的项不给出口（MenuItem 会灰掉，自定义操作不该还能触发）
      if (a.disabled === true) {
        return;
      }
      out.push({
        // 名字必须是给人读的：沿用菜单项的 a11y 文案（已资源化，随语言切换）
        name: this.actionA11y(a),
        onAction: (): void => {
          this.runAction(a.id);
        }
      });
    });
    return out;
  }

  /** 菜单动作的统一出口（菜单点击与无障碍自定义操作都走这里） */
  private runAction(id: string): void {
    if (id === 'like' || id === 'dislike') {
      // 评价要开表单：取向先记在父组件（它管"哪条开着"），表单本身在这里
      this.onOpenFeedback(this.item, id === 'like' ? 'positive' : 'negative');
      return;
    }
    this.onAction(this.item, id);
  }

  /** 上下文菜单内容：与行内操作条同一份动作清单（不显示空气泡） */
  @Builder
  contextMenu() {
    Menu() {
      ForEach(this.actions, (a: NativeAction) => {
        MenuItem({ content: a.label })
          .selectIcon(a.active === true)
          .selected(a.active === true)
          .enabled(a.disabled !== true)
          .accessibilityText(this.actionA11y(a))
          .onClick(() => {
            this.runAction(a.id);
          })
      }, (a: NativeAction) => a.id)
    }
    .width(200)
  }
}
