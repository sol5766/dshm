import { PendingChoice, PendingItem } from 'appstate';
import { Light, PRESS_SCALE_ROW, RADIUS_PILL } from './MobileTheme';

@Observed
export class MobileQuestionDraft {
  selected: string[] = [];
  custom: string = '';
  submitting: boolean = false;
  failed: boolean = false;

  toggle(id: string, multi: boolean): void {
    if (this.submitting) {
      return;
    }
    if (this.selected.indexOf(id) >= 0) {
      this.selected = this.selected.filter((other: string): boolean => other !== id);
    } else {
      this.selected = multi ? this.selected.concat([id]) : [id];
    }
  }

  canSubmit(): boolean {
    return !this.submitting && (this.selected.length > 0 || this.custom.trim().length > 0);
  }

  async submit(send: (selected: string[], custom: string) => Promise<boolean>): Promise<void> {
    if (!this.canSubmit()) {
      return;
    }
    this.submitting = true;
    this.failed = false;
    try {
      if (await send(this.selected.slice(), this.custom.trim())) {
        // 中枢收到成功结果后才会移除卡片，下一帧到达前继续锁住提交。
        return;
      }
    } catch (err) {
      // 与中枢返回 false 一样保留选择与输入，允许原地重试。
    }
    this.failed = true;
    this.submitting = false;
  }
}

// 列表行滚出懒加载区后再挂载时复用草稿，待答对象释放后不保留答复内容。
const questionDrafts: WeakMap<PendingItem, MobileQuestionDraft> = new WeakMap<PendingItem, MobileQuestionDraft>();

export function questionDraftFor(item: PendingItem): MobileQuestionDraft {
  const cached: MobileQuestionDraft | undefined = questionDrafts.get(item);
  if (cached !== undefined) {
    return cached;
  }
  const draft: MobileQuestionDraft = new MobileQuestionDraft();
  questionDrafts.set(item, draft);
  return draft;
}

@Component
export struct MobileQuestionCard {
  @State draft: MobileQuestionDraft = new MobileQuestionDraft();
  @Prop choices: PendingChoice[] = [];
  @Prop multiSelect: boolean = false;
  @Prop allowFreeText: boolean = false;
  sendAnswer: (selected: string[], custom: string) => Promise<boolean> =
    (_selected: string[], _custom: string): Promise<boolean> => Promise.resolve(false);

  build() {
    Column({ space: 8 }) {
      if (this.choices.length > 0) {
        Text(this.multiSelect ? $r('app.string.mobile_question_multi') : $r('app.string.mobile_question_single'))
          .fontSize(12)
          .fontColor(Light.TEXT_SECONDARY)
        ForEach(this.choices, (choice: PendingChoice) => {
          Row({ space: 10 }) {
            Column({ space: 3 }) {
              Text(choice.label)
                .fontSize(14)
                .fontWeight(500)
                .fontColor(Light.TEXT)
              if (choice.detail.length > 0) {
                Text(choice.detail)
                  .fontSize(12)
                  .fontColor(Light.TEXT_SECONDARY)
              }
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)
            if (this.draft.selected.indexOf(choice.id) >= 0) {
              SymbolGlyph($r('sys.symbol.checkmark_circle'))
                .fontSize(20)
                .fontColor([Light.ACCENT])
            } else {
              Column()
                .width(18)
                .height(18)
                .borderRadius(this.multiSelect ? 5 : 9)
                .border({ width: 1, color: Light.CONTROL_BORDER })
            }
          }
          .width('100%')
          .constraintSize({ minHeight: 44 })
          .padding({ left: 12, right: 12, top: 10, bottom: 10 })
          .borderRadius(RADIUS_PILL)
          .backgroundColor(this.draft.selected.indexOf(choice.id) >= 0 ? Light.ACCENT_SOFT : Light.SURFACE_ALT)
          .accessibilityGroup(true)
          .accessibilitySelected(this.draft.selected.indexOf(choice.id) >= 0)
          .enabled(!this.draft.submitting)
          .clickEffect({ level: ClickEffectLevel.LIGHT, scale: PRESS_SCALE_ROW })
          .onClick((): void => {
            this.draft.toggle(choice.id, this.multiSelect);
          })
        }, (choice: PendingChoice, index: number): string => `${choice.id}:${index}`)
      }
      if (this.allowFreeText) {
        TextArea({
          text: this.draft.custom,
          placeholder: this.choices.length > 0 ? $r('app.string.mobile_question_extra') : $r('app.string.mobile_question_input')
        })
          .width('100%')
          .constraintSize({ minHeight: 52, maxHeight: 144 })
          .fontSize(14)
          .fontColor(Light.TEXT)
          .backgroundColor(Light.FIELD_BG)
          .borderRadius(RADIUS_PILL)
          .enabled(!this.draft.submitting)
          .onChange((text: string): void => {
            this.draft.custom = text;
          })
      }
      if (this.draft.failed) {
        Text($r('app.string.mobile_question_failed'))
          .fontSize(12)
          .fontColor(Light.DANGER)
      }
      Button(this.draft.submitting ? $r('app.string.mobile_question_sending') : $r('app.string.mobile_question_submit'))
        .width('100%')
        .constraintSize({ minHeight: 44 })
        .fontSize(14)
        .fontWeight(500)
        .backgroundColor(Light.ACCENT)
        .fontColor(Light.ON_ACCENT)
        .enabled(this.draft.canSubmit())
        .onClick((): void => {
          this.draft.submit(this.sendAnswer);
        })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }
}
