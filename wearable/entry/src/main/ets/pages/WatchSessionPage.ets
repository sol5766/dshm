import { ArcList, ArcListItem, ComponentContent, LengthMetrics } from '@kit.ArkUI';
import { LIST_END_PADDING, TEXT_SECONDARY, ACCENT_GREEN } from '../components/WatchColors';
import { Folder, Session } from '../remote/Folder';
import { WatchHaptics } from '../remote/WatchHaptics';

interface Header {
  title: string;
  subtitle: string;
}

@Builder
function folderHeader(params: Header) {
  Column({ space: 3 }) {
    Text(params.title).width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      .fontSize(16)
      .fontWeight(FontWeight.Bold)
      .fontColor('#F8FAFC')
      .textAlign(TextAlign.Center)
    if (params.subtitle) {
      Text(params.subtitle)
        .fontSize(12.5)
        .fontWeight(FontWeight.Medium)
        .fontColor('#94A3B8')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.Center)
    }
  }
  .width('100%')
  .padding({ left: 22, right: 22, top: 32, bottom: 2 })
  .alignItems(HorizontalAlign.Center)
}

@ComponentV2
export struct WatchSessionPage {
  @Require @Param tab: Folder;
  @Param active: boolean = false;
  @Param reconnecting: boolean = false;
  @Param busy: boolean = false;
  @Event openChat: (item: Session) => void = () => {};
  @Event refresh: () => void = () => {};
  @Event order: () => void = () => {};
  @Event createChat: () => void = () => {};
  @Local refreshing: boolean = false;
  @Monitor('busy')
  refreshFinished(): void {
    if (!this.busy) this.refreshing = false;
  }

  private sessionsHeader?: ComponentContent<Header>;
  private sessionsScroller: Scroller = new Scroller();
  private restoreTimer: number = -1;
  private restoringScroll: boolean = false;
  @Param savedIndex: number = 0;
  @Event onSaveScrollIndex: (index: number) => void = () => {};

  private initialListIndex(): number {
    if (!this.active || this.tab.sessions.length === 0) return 0;
    return Math.min(Math.max(0, Math.floor(this.savedIndex)), this.tab.sessions.length - 1);
  }

  private restoreListPosition(): void {
    const target = this.initialListIndex();
    if (target <= 0) return;
    this.restoringScroll = true;
    clearTimeout(this.restoreTimer);
    this.restoreTimer = setTimeout(() => {
      this.restoreTimer = -1;
      if (this.active && this.tab.sessions.length > target) {
        try { this.sessionsScroller.scrollToIndex(target, false, ScrollAlign.CENTER); } catch (_) {}
      }
      this.restoringScroll = false;
    }, 32);
  }

  private header(): Header {
    return { title: this.tab.name, subtitle: this.reconnecting ? '正在重连…' : this.tab.sessions.length + ' 个会话' };
  }

  aboutToAppear(): void {
    this.sessionsHeader = new ComponentContent<Header>(this.getUIContext(), wrapBuilder(folderHeader), this.header());
  }
  @Monitor('tab', 'reconnecting')
  updateHeader(): void { this.sessionsHeader?.update(this.header()); }
  aboutToDisappear(): void {
    clearTimeout(this.restoreTimer);
    this.sessionsHeader?.dispose();
  }

  private sessionCaption(item: Session): string {
    const label = item.project || 'DSHM';
    if (item.running) return label + ' · 执行中';
    if (!item.updatedAt) return label;
    const date = new Date(item.updatedAt);
    return label + ' · ' + (date.getMonth()+1) + '/' + date.getDate() + ' ' +
      date.getHours() + ':' + date.getMinutes().toString().padStart(2, '0');
  }

  build() {
    Stack({ alignContent: Alignment.Top }) {
      Refresh({ refreshing: $$this.refreshing }) {
        // 使用官方 ArcList({ header })：标题直接填进 ArcList 顶部弧区，首张卡片自然紧跟在标题下方
        ArcList({
          initialIndex: this.initialListIndex(),
          scroller: this.sessionsScroller,
          header: this.sessionsHeader
        }) {
          Repeat(this.tab.sessions).each((cell: RepeatItem<Session>) => {
            ArcListItem() {
              Column({ space: 2 }) {
                Text(cell.item.title || '未命名会话')
                  .fontSize(12.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor('#F8FAFC')
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
                  .textAlign(TextAlign.Start)
                Text(this.sessionCaption(cell.item))
                  .fontSize(10)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .fontColor(cell.item.running ? ACCENT_GREEN : TEXT_SECONDARY)
                  .maxLines(1)
                  .width('100%')
                  .textAlign(TextAlign.Start)
              }
              .width('84%')
              .alignItems(HorizontalAlign.Start)
              .padding({ left: 12, right: 12, top: 8, bottom: 8 })
              .borderRadius(16)
              .backgroundColor('#141A26')
              .border({ width: 0.5, color: '#1FFFFFFF' })
              .onClick(() => {
                const idx = this.tab.sessions.indexOf(cell.item);
                if (this.active && idx >= 0) this.onSaveScrollIndex(idx);
                this.openChat(cell.item);
              })
              .smartGestureShortcut({ enabled: this.active, selectable: this.active })
            }
          }).key((chat: Session) => chat.id + '/' + chat.title + '/' + chat.project + '/' + chat.running + '/' + chat.updatedAt)

          if (this.tab.sessions.length === 0) {
            ArcListItem() {
              Text(this.busy ? '同步中…' : '暂无对话')
                .width('78%')
                .fontSize(11)
                .fontColor('#94A3B8')
                .textAlign(TextAlign.Center)
                .padding({ top: 10, bottom: 6 })
            }
          }

          ArcListItem() {
            Button('刷新')
              .height(26)
              .padding({ left: 14, right: 14 })
              .fontSize(10.5)
              .fontColor('#94A3B8')
              .backgroundColor('#111622')
              .borderRadius(13)
              .border({ width: 0.5, color: '#1AFFFFFF' })
              .onClick(() => {
                WatchHaptics.tap();
                this.refresh();
              })
          }

          ArcListItem() {
            Column().width('100%').height(LIST_END_PADDING)
          }
        }
        .id(this.active ? 'watch_sessions_arclist' : 'preview_' + this.tab.id)
        .onAppear(() => {
          if (this.active) this.restoreListPosition();
        })
        .onScrollIndex((_start: number, _end: number, center: number) => {
          if (this.active && !this.restoringScroll && center >= 0 && center < this.tab.sessions.length) {
            this.onSaveScrollIndex(center);
          }
        })
        .space(LengthMetrics.vp(6))
        .width('100%')
        .height('100%')
        .scrollBar(BarState.Off)
        .fadingEdge(false)
        .focusable(this.active)
        .focusOnTouch(this.active)
        .defaultFocus(this.active)
        .digitalCrownSensitivity(CrownSensitivity.HIGH)
      }.width('100%').height('100%')
        .refreshOffset(46)
        .pullToRefresh(this.active && !this.busy)
        .onRefreshing(() => {
          if (this.busy || !this.active) { this.refreshing = false; return; }
          WatchHaptics.tap();
          this.refresh();
        })

      if (this.tab.id !== 'overview') {
        // 顶部柔和渐变淡出层：不拦截触摸，让上滑的标题和卡片自然融入顶弧，消除硬切线
        Column()
          .width('100%')
          .height(58)
          .linearGradient({
            direction: GradientDirection.Bottom,
            colors: [['#EB000000', 0.0], ['#B3000000', 0.45], ['#00000000', 1.0]]
          })
          .hitTestBehavior(HitTestMode.None)

        // 顶部左右分裂圆角弓形按钮：左半边切换项目，右半边新建对话（不挂智慧手势焦点，避免矩形白框闪烁）
        Row() {
          Image($r('app.media.ic_arc_left_projects'))
            .id(this.active ? 'watch_projects' : 'projects_' + this.tab.id).accessibilityText('项目排序')
            .width('50%')
            .height('72px')
            .objectFit(ImageFit.Contain)
            .onClick(() => {
              this.order();
            })
          Image($r('app.media.ic_arc_right_plus_dshm'))
            .id(this.active ? 'watch_new_session' : 'new_' + this.tab.id).accessibilityText('新建对话')
            .opacity(!this.busy ? 1 : 0.5)
            .width('50%')
            .height('72px')
            .objectFit(ImageFit.Contain)
            .onClick(() => {
              this.createChat();
            })
        }
        .width('100%')
        .height('72px')
      }
    }
    .width('100%')
    .height('100%')
  }
}
