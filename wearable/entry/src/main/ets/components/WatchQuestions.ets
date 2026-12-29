import { CARD_BG, TEXT_PRIMARY, TEXT_SECONDARY, ACCENT_GREEN } from './WatchColors';
import { WatchHaptics } from '../remote/WatchHaptics';

interface Option {
  label: string;
  description?: string;
}

export interface Question {
  id: string;
  header?: string;
  question: string;
  detail?: string;
  options?: Option[];
  multiSelect?: boolean;
}

export interface Answer {
  id: string;
  selected: string[];
  custom?: string;
}

@ComponentV2
export struct WatchQuestions {
  @Require @Param questions: Question[];
  @Require @Param busy: boolean;
  @Param error: string = '';
  @Event submit: (answers: Answer[]) => void = () => {};
  @Event dismiss: () => void = () => {};
  @Local private index: number = 0;
  @Local private checked: string[] = [];
  @Local private text: string = '';
  private answers: Answer[] = [];
  private scroll: Scroller = new Scroller();

  private pick(label: string): void {
    if (this.busy) return;
    WatchHaptics.tap();
    if (this.checked.includes(label)) this.checked = this.checked.filter(v => v !== label);
    else this.checked = this.questions[this.index].multiSelect ? this.checked.concat([label]) : [label];
  }

  private move(step: number): void {
    if (this.busy) return;
    const answer: Answer = { id: this.questions[this.index].id, selected: this.checked.slice() };
    if (this.text.trim()) answer.custom = this.text.trim();
    this.answers[this.index] = answer;
    if (this.index + step === this.questions.length) {
      this.submit(this.answers);
      return;
    }
    this.index += step;
    this.checked = this.answers[this.index]?.selected || [];
    this.text = this.answers[this.index]?.custom || '';
    this.scroll.scrollEdge(Edge.Top);
  }

  build() {
    Scroll(this.scroll) {
      Column({ space: 6 }) {
        Text((this.questions[this.index].header || '请你选择') + '  ' + (this.index + 1) + '/' + this.questions.length)
          .fontSize(11).fontColor(TEXT_SECONDARY).textAlign(TextAlign.Center).width('80%')
        Text(this.questions[this.index].question).fontSize(14).fontWeight(700).fontColor(TEXT_PRIMARY)
          .textAlign(TextAlign.Center).width('94%')
        if (this.questions[this.index].detail) {
          Text(this.questions[this.index].detail).fontSize(11).fontColor(TEXT_SECONDARY).width('92%')
        }
        if (this.questions[this.index].multiSelect) {
          Text('可多选').fontSize(10).fontColor(ACCENT_GREEN)
        }
        ForEach(this.questions[this.index].options || [], (option: Option) => {
          Column({ space: 2 }) {
            Text((this.checked.includes(option.label) ? '✓ ' : '') + option.label)
              .fontSize(13).fontWeight(600).textAlign(TextAlign.Center)
              .fontColor(this.checked.includes(option.label) ? ACCENT_GREEN : TEXT_PRIMARY)
            if (option.description) {
              Text(option.description).fontSize(10.5).fontColor(TEXT_SECONDARY).textAlign(TextAlign.Center)
            }
          }.padding(9).width('100%').borderRadius(18)
            .backgroundColor(this.checked.includes(option.label) ? '#14262E' : CARD_BG)
            .id('watch_option_' + this.index + '_' + option.label)
            .smartGestureShortcut({ enabled: !this.busy, selectable: !this.busy })
            .onClick(() => this.pick(option.label))
        }, (option: Option) => this.questions[this.index].id + ':' + option.label)
        TextInput({ text: this.text, placeholder: '输入其他回答' }).height(35).fontSize(12)
          .backgroundColor(CARD_BG).fontColor(TEXT_PRIMARY).onChange(v => { this.text = v; })
        if (this.error) { Text(this.error).fontSize(11).fontColor('#FCA5A5') }
        Button(this.index + 1 === this.questions.length ? '提交回答' : '下一题')
          .enabled(!this.busy && (!!this.text.trim() || this.checked.length > 0))
          .width('94%').height(35).fontSize(13).onClick(() => this.move(1))
        if (this.index > 0) {
          Button('上一题').height(30).fontSize(12).backgroundColor(CARD_BG).onClick(() => this.move(-1))
        }
        Button('稍后回答').height(30).fontSize(12).backgroundColor(CARD_BG).onClick(() => this.dismiss())
      }.width('78%').padding({ top: 30, bottom: 38 })
    }.id('watch_questions').width('100%').height('100%').backgroundColor(Color.Black)
      .focusable(true).focusOnTouch(true).defaultFocus(true).scrollBar(BarState.Off).digitalCrownSensitivity(CrownSensitivity.HIGH)
  }
}
