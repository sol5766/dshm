import { BG_BLACK, CARD_BG, TEXT_PRIMARY, TEXT_SECONDARY, ACCENT_GREEN } from '../components/WatchColors';
import { ArcList, ArcListItem, ComponentContent, LengthMetrics } from '@kit.ArkUI';
import { WatchConversation } from '../remote/WatchConversation';
import { DshrcModelOption, DshrcEffortOption } from '../remote/WatchConversation';
import { buildWatchChatMenuHeader, WatchChatMenuHeaderParams } from './WatchHeaders';

@ComponentV2
export struct WatchChatMenu {
  @Require @Param chat: WatchConversation;
  @Event closeChat: () => void = (): void => {};
  private chatHeader?: ComponentContent<WatchChatMenuHeaderParams>;

  aboutToAppear(): void {
    this.chatHeader = new ComponentContent<WatchChatMenuHeaderParams>(this.getUIContext(),
      wrapBuilder(buildWatchChatMenuHeader), { title: this.chat.title, subtitle: this.chat.modelLabel() });
  }

  private menuScroller: Scroller = new Scroller();

  @Monitor('chat.pendingModel')
  resetStage(): void {
    this.updateHeader();
    this.menuScroller.scrollEdge(Edge.Top);
  }

  @Monitor('chat.activeModel', 'chat.activeProvider', 'chat.title', 'chat.modelChoices')
  updateHeader(): void {
    const pending = this.chat.pendingModel;
    this.chatHeader?.update({ title: pending ? '思考强度' : this.chat.title,
      subtitle: pending ? pending.name || pending.model : this.chat.modelLabel() });
  }

  aboutToDisappear(): void {
    this.chatHeader?.dispose();
  }

  build() {
    ArcList({ scroller: this.menuScroller, initialIndex: 0, header: this.chatHeader }) {
      if (this.chat.pendingModel) {
        Repeat(this.chat.pendingModel.efforts ?? []).each((effort: RepeatItem<DshrcEffortOption>) => {
          ArcListItem() {
            Button((this.chat.chosen(effort.item.id) ? '✓  ' : '') + (effort.item.name || effort.item.id))
              .width('84%').height(35).fontSize(12.5)
              .backgroundColor(this.chat.chosen(effort.item.id) ? '#14262E' : CARD_BG)
              .fontColor(this.chat.chosen(effort.item.id) ? ACCENT_GREEN : TEXT_PRIMARY)
              .enabled(!this.chat.selectingModel)
              .onClick(() => {
                if (this.chat.pendingModel) void this.chat.switchModel(this.chat.pendingModel, effort.item.id);
              })
          }
        }).key((e: DshrcEffortOption) => e.id)
      } else {
        ArcListItem() {
          Button('返回对话列表').width('84%').height(34).fontSize(12)
            .backgroundColor('#13203B').fontColor('#93C5FD')
            .onClick(() => { this.closeChat(); })
        }
        if (this.chat.currentModel()?.efforts?.length) {
          ArcListItem() {
            Button('思考强度 · ' + this.chat.effortLabel() + '  ›')
              .id('watch_effort').width('84%').height(35).fontSize(12.5)
              .backgroundColor('#14262E').fontColor(ACCENT_GREEN)
              .enabled(!this.chat.selectingModel)
              .onClick(() => this.chat.openEfforts())
          }
        }
        ArcListItem() {
          Button('刷新对话').width('84%').height(32).fontSize(12)
            .backgroundColor(CARD_BG).fontColor(TEXT_PRIMARY)
            .onClick(() => {
              this.chat.reload();
            })
        }
        if (this.chat.modelChoices.length) {
          ArcListItem() {
            Text('切换模型').fontSize(11).fontColor(TEXT_SECONDARY)
          }
          Repeat(this.chat.modelChoices).each((choice: RepeatItem<DshrcModelOption>) => {
            ArcListItem() {
              Button(choice.item.name || choice.item.model)
                .width('84%').height(35).fontSize(12)
                .backgroundColor(this.chat.isActive(choice.item) ? '#14262E' : CARD_BG)
                .fontColor(this.chat.isActive(choice.item) ? ACCENT_GREEN : TEXT_PRIMARY)
                .enabled(!this.chat.selectingModel && !choice.item.unavailable)
                .onClick(() => { void this.chat.switchModel(choice.item); })
            }
          }).key((m: DshrcModelOption) => m.id)
        }
      }
      ArcListItem() {
        Button('返回').height(30).fontSize(11.5)
          .backgroundColor('#111622').fontColor(TEXT_SECONDARY)
          .onClick(() => { this.chat.back(); })
      }
    }
    .id('watch_menu_arclist')
    .space(LengthMetrics.vp(6)).scrollBar(BarState.Off)
    .width('100%').height('100%').backgroundColor(BG_BLACK)
    .focusable(true).focusOnTouch(true).defaultFocus(true)
    .digitalCrownSensitivity(CrownSensitivity.HIGH)
  }
}
