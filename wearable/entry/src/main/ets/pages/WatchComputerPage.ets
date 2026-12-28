import { LIST_END_PADDING, CARD_BG, TEXT_SECONDARY, ACCENT_GREEN, ACCENT_AMBER } from '../components/WatchColors';
import { ArcList, ArcListItem, ComponentContent, LengthMetrics } from '@kit.ArkUI';
import { buildWatchSettingsHeader } from '../components/WatchHeaders';

export interface WatchHostRecord {
  id: number;
  name: string;
  status: string;
  online: boolean;
  current: boolean;
}

@ComponentV2
export struct WatchComputerPage {
  @Require @Param hosts: WatchHostRecord[];
  @Param activeHostId: number = 0;
  @Param connected: boolean = false;
  @Param selected: boolean = false;
  @Param pairBusy: boolean = false;
  @Event switchHost: (id: number) => void = (): void => {};
  @Event openOrder: () => void = (): void => {};
  @Event openShare: () => void = (): void => {};
  @Event removeCurrent: () => void = (): void => {};
  @Local private confirmRemoval: boolean = false;
  private settingsHeader?: ComponentContent<Object>;

  aboutToAppear(): void {
    this.settingsHeader = new ComponentContent(this.getUIContext(), wrapBuilder(buildWatchSettingsHeader));
  }

  aboutToDisappear(): void {
    this.settingsHeader?.dispose();
  }

  @Monitor('selected', 'activeHostId')
  resetConfirmation(): void {
    this.confirmRemoval = false;
  }

  build() {
    // 使用官方 ArcList({ header })：标题直接填进 ArcList 顶部弧区，避免与外层顶栏叠出双倍留白
    ArcList({ initialIndex: 0, header: this.settingsHeader }) {
      ArcListItem() {
        Text('已配对设备')
          .fontSize(10.5)
          .fontColor('#94A3B8')
          .width('82%')
          .textAlign(TextAlign.Start)
          .padding({ left: 6, top: 2 })
      }

      Repeat(this.hosts).each((cell: RepeatItem<WatchHostRecord>) => {
        ArcListItem() {
          Row({ space: 7 }) {
            if (cell.item.current) {
              SymbolGlyph($r('sys.symbol.checkmark_circle_fill')).fontSize(17).fontColor(['#65B3FF'])
                .accessibilityText('当前设备')
            } else {
              Circle({ width: 6, height: 6 }).fill(cell.item.online ? ACCENT_GREEN : ACCENT_AMBER)
            }
            Column({ space: 2 }) {
              Text(cell.item.name)
                .fontSize(12)
                .fontWeight(cell.item.current ? FontWeight.Medium : FontWeight.Normal)
                .fontColor(cell.item.current ? '#F8FAFC' : '#CBD5E1')
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              Text(cell.item.status)
                .fontSize(11)
                .fontColor(cell.item.online ? ACCENT_GREEN : ACCENT_AMBER)
            }
            .layoutWeight(1)
            .alignItems(HorizontalAlign.Start)
          }
          .width('84%')
          .padding({ left: 12, right: 12, top: 8, bottom: 8 })
          .borderRadius(16)
          .backgroundColor(cell.item.current ? '#102D50' : '#141A26')
          .border({
            width: cell.item.current ? 1.5 : 0.5,
            color: cell.item.current ? '#54A7FF' : '#1FFFFFFF'
          })
          .onClick(() => {
            void this.switchHost(cell.item.id);
          })
        }
      }).key((h: WatchHostRecord) => h.id + '/' + h.current + '/' + h.name + '/' + h.status)

      ArcListItem() {
        Button('项目排序').width('84%').height(32).fontSize(12).backgroundColor(CARD_BG)
          .enabled(this.connected && !this.pairBusy)
          .onClick(() => this.openOrder())
      }
      ArcListItem() {
        Button('显示配对码')
          .id('watch_share_more').enabled(this.hosts.length < 8)
          .width('84%').height(34).fontSize(12)
          .fontColor('#93C5FD').backgroundColor('#13203B')
          .onClick(() => { this.openShare(); })
      }
      ArcListItem() {
        Button('重新连接')
          .width('84%').height(32).fontSize(12)
          .fontColor(TEXT_SECONDARY).backgroundColor('#111622')
          .enabled(!this.pairBusy)
          .onClick(() => { void this.switchHost(this.activeHostId); })
      }
      ArcListItem() {
        if (this.confirmRemoval) {
          Row({ space: 5 }) {
            Button('取消').height(30).fontSize(11).backgroundColor(CARD_BG)
              .onClick(() => { this.confirmRemoval = false; })
            Button('确认移除').height(30).fontSize(11).backgroundColor('#8B2638')
              .onClick(() => { void this.removeCurrent(); })
          }
        } else {
          Button('移除当前配对').id('watch_remove_pair').width('84%').height(32)
            .fontSize(11).backgroundColor('#111622').fontColor('#FCA5A5')
            .onClick(() => { this.confirmRemoval = true; })
        }
      }

      ArcListItem() {
        Column().width('100%').height(LIST_END_PADDING)
      }
    }
    .id('watch_settings_arclist')
    .space(LengthMetrics.vp(6))
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Off)
    .fadingEdge(false)
    .focusable(this.selected)
    .focusOnTouch(true)
    .digitalCrownSensitivity(CrownSensitivity.HIGH)
  }
}
