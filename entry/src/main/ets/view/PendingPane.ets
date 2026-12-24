/**
 * 待决聚合页（D3 §3.7）。
 *
 * 排序：危险动作 > 常规审批 > 提问 > 完成通知，再按入队时间（由 appstate.sortPending 提供）。
 * 支持「就地处理」：不进入会话即可答复（审批三选 / 提问单选或多选 + 自由文本）。
 */

import {
  APPROVAL_CHOICE_ALLOW,
  APPROVAL_CHOICE_DENY,
  Fs,
  PendingChoice,
  PendingItem,
  PendingKind,
  Radius,
  RiskLevel,
  riskLabel,
  Sp,
  sortPending
} from 'appstate';
import { DESKTOP_HAIRLINE_BORDER } from '../desktop/DesktopSurfaceTokens';
import { NativeButton } from './NativePrimitives';
import { ImmersiveCheckbox } from 'platform';

@Component
export struct PendingPane {
  @Prop items: PendingItem[] = [];
  @Prop codeFamily: string = 'monospace';

  /**
   * 答复审批。`choiceId` 取值来自 `appstate` 的审批选项目契约
   * （`APPROVAL_CHOICE_ALLOW` / `APPROVAL_CHOICE_ALLOW_ALWAYS` / `APPROVAL_CHOICE_DENY`），
   * `reason` 是可选的拒绝理由（空串表示未填）。
   *
   * **重要**：`APPROVAL_CHOICE_ALLOW_ALWAYS` 不是上游 outcome——上游只有
   * `allowed-once | rejected | cancelled | unavailable`。上层收到它时应映射为
   * `allowed-once` 并只在本客户端记住「不再打扰」，**不得伪造上游不认识的词**。
   */
  onDecide: (item: PendingItem, choiceId: string, reason: string) => void = () => {
  };

  /**
   * 答复提问。`selected` 必须是**选项 label 原文**（不是 id 或下标）——
   * 上游 `AskUserQuestionAnswerItem.selected` 要的就是 label。
   * `custom` 是自由文本「其他」答案。
   */
  onAnswer: (item: PendingItem, selected: string[], custom: string) => void = () => {
  };

  /** 自由文本输入（按待决 id 保存） */
  @State freeText: string = '';
  @State freeTextFor: string = '';
  /** 多选状态（仅提问多选使用） */
  @State chosen: string[] = [];
  /** 当前展开原始请求的待决 id（空 = 全部收起） */
  @State rawExpanded: string = '';

  build() {
    Column() {
      if (this.items.length === 0) {
        Column({ space: Sp.M }) {
          Image($r('app.media.dsh_remote_feedback_check')).width(16).height(16)
            .width(40).height(40)

          Text($r('app.string.pending_empty'))
            .fontSize(Fs.BODY)
            .fontColor($r('sys.color.font_secondary'))
        }
        .width('100%')
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
      } else {
        List({ space: Sp.M }) {
          ForEach(sortPending(this.items), (item: PendingItem) => {
            ListItem() {
              this.pendingCard(item)
            }
          }, (item: PendingItem) => item.id)
        }
        .fadingEdge(true)
        .layoutWeight(1)
        .width('100%')
        .padding(Sp.M)
      }
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  pendingCard(item: PendingItem) {
    Column({ space: Sp.S }) {
      // 头部：类型 + 风险徽标
      Row({ space: Sp.S }) {
        Image(item.kind === PendingKind.APPROVAL
          ? $r('app.media.dsh_action_card_warning')
          : $r('app.media.dsh_question_outline')).width(16).height(16)
          .width(18).height(18)

        Text(item.kind === PendingKind.APPROVAL
          ? $r('app.string.pending_approval_title') : $r('app.string.pending_question_title'))
          .fontSize(Fs.SECONDARY)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
        if (item.kind === PendingKind.APPROVAL) {
          Text(riskLabel(item.risk))
            .fontSize(Fs.CAPTION)
            .fontColor(this.riskColor(item.risk))
            .padding({ left: 6, right: 6, top: 2, bottom: 2 })
            .borderRadius(Radius.XS)
            .backgroundColor($r('sys.color.background_secondary'))
        }
      }
      .width('100%')

      // 会话来源
      Text(item.sessionTitle)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')

      // 动作 / 问题正文
      Text(item.title)
        .fontSize(Fs.BODY)
        .fontWeight(FontWeight.Medium)
        .width('100%')

      if (item.detail.length > 0) {
        Text(item.detail)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_secondary'))
          .width('100%')
      }

      // 原始请求（可展开）
      if (item.raw.length > 0) {
        this.rawBlock(item)
      }

      // 选项
      if (item.multiSelect) {
        ForEach(item.choices, (choice: PendingChoice) => {
          this.multiChoiceRow(item, choice)
        }, (choice: PendingChoice) => `${item.id}-${choice.id}`)
        // 主操作按钮走原语（P1.5）：实底 + 品牌语气，禁用态也由原语统一表达
        Row() {
          NativeButton({
            label: this.resText($r('app.string.pending_submit_choice')),
            emphasis: 'solid',
            tone: 'brand',
            disabled: this.chosen.length === 0,
            a11y: this.chosen.length === 0
              ? $r('app.string.a11y_submit_choice_hint')
              : $r('app.string.a11y_submit_choice'),
            onTap: () => {
              const labels: string[] = this.labelsOf(item, this.chosen);
              this.chosen = [];
              this.onAnswer(item, labels, this.textFor(item));
            }
          })
        }
        .width('100%')
      } else {
        ForEach(item.choices, (choice: PendingChoice, index: number) => {
          this.singleChoiceRow(item, choice, index)
        }, (choice: PendingChoice) => `${item.id}-${choice.id}`)
      }

      // 自由文本（审批允许附理由 / 提问允许自定义）
      if (item.allowFreeText) {
        this.freeTextBlock(item)
      }
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.L)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  /** 取当前卡片已填的自由文本（只认属于该卡片的输入，避免串到别的卡片） */
  private textFor(item: PendingItem): string {
    return this.freeTextFor === item.id ? this.freeText : '';
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  /** 把选中的 choice id 映射成选项 label 原文（上游要 label，不要 id） */
  private labelsOf(item: PendingItem, ids: string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < item.choices.length; i++) {
      const choice: PendingChoice = item.choices[i];
      if (ids.indexOf(choice.id) >= 0) {
        out.push(choice.label);
      }
    }
    return out;
  }

  @Builder
  rawBlock(item: PendingItem) {
    Column({ space: Sp.XS }) {
      Text($r('app.string.pending_view_raw'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.brand'))
        .onClick(() => {
          this.rawExpanded = this.rawExpanded === item.id ? '' : item.id;
        })
      if (this.rawExpanded === item.id) {
        Text(item.raw)
          .fontSize(Fs.CAPTION)
          .fontFamily(this.codeFamily)
          .width('100%')
          .padding(Sp.S)
          .borderRadius(Radius.S)
          .backgroundColor($r('sys.color.background_primary'))
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  singleChoiceRow(item: PendingItem, choice: PendingChoice, index: number) {
    Column({ space: 2 }) {
      Text(choice.label)
        .fontSize(Fs.SECONDARY)
        .fontColor(this.primaryChoiceColor(item, choice, index))
        .fontWeight(this.isPrimaryChoice(item, choice, index) ? FontWeight.Bold : FontWeight.Normal)
        .width('100%')
      if (choice.detail.length > 0) {
        Text(choice.detail)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
    }
    .width('100%')
    .padding({ left: Sp.M, right: Sp.M, top: Sp.S, bottom: Sp.S })
    .borderRadius(Radius.S)
    .borderWidth(DESKTOP_HAIRLINE_BORDER)
    .borderColor(this.isPrimaryChoice(item, choice, index)
      ? $r('sys.color.brand')
      : $r('app.color.desktop_hairline_l2'))
    .margin({ top: Sp.XS })
    .onClick(() => {
      // 审批 → 交给上层的审批应答；提问 → 单选即提交（选中的是 label 原文）
      if (item.kind === PendingKind.APPROVAL) {
        this.onDecide(item, choice.id, this.textFor(item));
      } else {
        this.onAnswer(item, [choice.label], this.textFor(item));
      }
    })
  }

  @Builder
  multiChoiceRow(item: PendingItem, choice: PendingChoice) {
    Row({ space: Sp.S }) {
      ImmersiveCheckbox({
        checked: this.chosen.indexOf(choice.id) >= 0,
        onChange: (checked: boolean): void => {
          this.chosen = this.toggle(this.chosen, choice.id, checked);
        }
      })
      Column({ space: 2 }) {
        Text(choice.label)
          .fontSize(Fs.SECONDARY)
          .width('100%')
        if (choice.detail.length > 0) {
          Text(choice.detail)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_tertiary'))
            .width('100%')
        }
      }
      .layoutWeight(1)
    }
    .width('100%')
    .padding({ top: Sp.XS, bottom: Sp.XS })
  }

  @Builder
  freeTextBlock(item: PendingItem) {
    Column({ space: Sp.XS }) {
      Text(item.kind === PendingKind.APPROVAL
        ? $r('app.string.pending_deny_reason') : $r('app.string.pending_other_answer'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_tertiary'))
        .width('100%')
      TextInput({
        text: this.freeTextFor === item.id ? this.freeText : '',
        placeholder: item.kind === PendingKind.APPROVAL
          ? $r('app.string.pending_deny_placeholder') : $r('app.string.pending_answer_placeholder')
      })
        .onChange((value: string) => {
          this.freeTextFor = item.id;
          this.freeText = value;
        })
        .width('100%')
    }
    .width('100%')
  }

  private toggle(list: string[], id: string, on: boolean): string[] {
    const out: string[] = [];
    if (on) {
      for (let i = 0; i < list.length; i++) {
        out.push(list[i]);
      }
      if (out.indexOf(id) < 0) {
        out.push(id);
      }
    } else {
      for (let i = 0; i < list.length; i++) {
        if (list[i] !== id) {
          out.push(list[i]);
        }
      }
    }
    return out;
  }

  /**
   * D3 §3.4：危险动作把主按钮权重反转（视觉上「拒绝」为主）。
   * 这里用边框与文字色体现：危险动作下「拒绝」获得品牌色描边。
   *
   * **用 `appstate` 的稳定 id 契约判定，不再用字面量**：
   * 曾经视图判 `choice.id === 'once'`，而中枢产出的是 `'allow'`——
   * 桩数据下看着正常，一接真实 Host 主选样式就静默失效。
   *
   * 提问不给「推荐项」：审批的主选是**安全语义**（危险时把拒绝提为主选），
   * 而提问的选项之间没有安全优劣，替用户高亮一个会构成引导。
   * 因此提问一律不高亮（此前高亮第一项，属于无意的倾向性）。
   */
  private isPrimaryChoice(item: PendingItem, choice: PendingChoice, index: number): boolean {
    if (item.kind !== PendingKind.APPROVAL) {
      return false;
    }
    if (item.risk === RiskLevel.DANGEROUS) {
      return choice.id === APPROVAL_CHOICE_DENY;
    }
    return choice.id === APPROVAL_CHOICE_ALLOW;
  }

  private primaryChoiceColor(item: PendingItem, choice: PendingChoice,
    index: number): ResourceColor {
    if (this.isPrimaryChoice(item, choice, index)) {
      return $r('sys.color.brand');
    }
    return $r('sys.color.font_primary');
  }

  private riskColor(risk: RiskLevel): ResourceColor {
    if (risk === RiskLevel.DANGEROUS) {
      return $r('sys.color.alert');
    }
    if (risk === RiskLevel.ELEVATED) {
      return $r('app.color.desktop_state_warn_label');
    }
    return $r('sys.color.font_tertiary');
  }
}
