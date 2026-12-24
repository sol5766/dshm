import { LengthMetrics } from '@kit.ArkUI';
import { accessibility } from '@kit.AccessibilityKit';
import { controlMaterial } from 'platform';
import { StartupFrameCallback } from '../common/DesktopStartup';
import type { DesktopAccountNotice, DesktopAccountNoticeAction } from './DesktopAccountNotices';
import { Fs, Radius } from 'appstate';
import { DESKTOP_RADIUS_XS } from './DesktopSurfaceTokens';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopAccountNoticeCard {
  @Prop notice: DesktopAccountNotice;
  @Prop behind: number = 0;
  @Prop copyHeight: number = 220;
  onDisplayed: (id: string) => void = (_id: string): void => {};
  onAccount: (id: string) => void = (_id: string): void => {};
  onDismiss: (id: string) => void = (_id: string): void => {};
  private visible: boolean = false;
  private announcedId: string = '';
  @State private hoveredAction: string = '';

  aboutToDisappear(): void { this.visible = false; this.announcedId = ''; }

  /**
   * AccountNotifications.tsx:167-170 `<div role="status">` 等价语义：SDK（API 23）无 accessibilityLiveRegion 属性，
   * 用官方动态播报事件 announceForAccessibilityNotInterrupt（不打断当前播报 = polite）。
   */
  private announceNotice(): void {
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    const text = this.notice.body ? this.notice.title + ' ' + this.notice.body : this.notice.title;
    if (!text) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textAnnouncedForAccessibility = text;
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private onVisibility(shown: boolean): void {
    this.visible = shown;
    if (shown) {
      if (this.announcedId !== this.notice.id) {
        this.announcedId = this.notice.id;
        this.announceNotice();
      }
      this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
        if (this.visible) { this.onDisplayed(this.notice.id); }
      }));
    }
  }

  build() {
    Stack({ alignContent: Alignment.Top }) {
      if (this.behind >= 2) {
        Row().width('94%').height(17).borderRadius(Radius.PILL).backgroundColor($r('app.color.workspace_selection'))
          .accessibilityLevel('no')
      }
      if (this.behind >= 1) {
        Row().width('97%').height(17).borderRadius(Radius.PILL).margin({ top: this.behind >= 2 ? 4 : 0 })
          .backgroundColor($r('app.color.workspace_panel')).accessibilityLevel('no')
      }
      Column({ space: 8 }) {
        // WebUI AccountNotifications.module.css:13-14 `.title{...gap:2px;line-height:20px;font-weight:500}`。
        Row({ space: 2 }) {
          Image($r('app.media.dsh_account_notice')).width(14).height(14).supportSvg2(true)
            .accessibilityLevel('no')
          Text(this.notice.title).key('desktopAccountNoticeTitle').fontSize(Fs.SECONDARY).lineHeight(20)
            .fontWeight(500).layoutWeight(1)
        }.width('100%').alignItems(VerticalAlign.Top)
        if (this.notice.body) {
          Scroll() {
            Text(this.notice.body).key('desktopAccountNoticeBody').width('100%')
              .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_secondary'))
          }.width('100%').constraintSize({ maxHeight: this.copyHeight }).scrollBar(BarState.Auto)
          .fadingEdge(true)
        }
        if (this.notice.actions.length > 0) {
          // WebUI AccountNotifications.module.css:12 `.actions{gap:8px;margin-top:12px}` → 横纵 gap 8 + 上距 12。
          Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
            ForEach(this.notice.actions, (action: DesktopAccountNoticeAction, index: number): void => {
              // WebUI AccountNotifications.tsx:117-118 `size="sm" variant={primary ? 'primary' : 'outline'}` + Button.module.css:18-21,28-44,56-66：
              // sm 28/r8/0 10、12/18（`.action{font:inherit}` 卡片 14/22 见下）；primary = label-primary 实底 +
              // label-primary-foreground 字 + hover button-primary-hover；outline = 透明底 + 0.5 border-l3 +
              // hover interactive-bg-hover；关系统高亮。
              Button(action.label, { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
                // WebUI AccountNotifications.module.css:12 `.action{font:inherit}`（卡片 14/22）。
                .key('desktopAccountNoticeAction-' + index).fontSize(Fs.SECONDARY).constraintSize({ minHeight: 28, maxWidth: '100%' })
                .padding({ left: 10, right: 10 }).borderRadius(Radius.S)
                .backgroundColor(action.primary ?
                  (this.hoveredAction === String(index) ? $r('app.color.desktop_approval_primary_hover') :
                    $r('app.color.desktop_surface_label_primary')) :
                  (this.hoveredAction === String(index) ? $r('app.color.desktop_surface_hover') : Color.Transparent))
                .fontColor(action.primary ? $r('app.color.desktop_surface_label_primary_foreground') :
                  $r('sys.color.font_primary'))
                .borderWidth(action.primary ? 0 : 0.5).borderColor($r('app.color.desktop_hairline_l3'))
                .onHover((isHover: boolean): void => { this.hoveredAction = isHover ? String(index) : ''; })
                .focusBox(desktopFocusBox()).focusOnTouch(false)
                .onClick((): void => {
                  if (action.target === 'dismiss') { this.onDismiss(this.notice.id); }
                  else { this.onAccount(this.notice.id); }
                }).hoverEffect(HoverEffect.None)
            }, (action: DesktopAccountNoticeAction, index: number): string => index + ':' + action.target + ':' + action.label)
          }.width('100%').margin({ top: 12 })
        }
      }.key('desktopAccountNotice').width('100%').padding(20).margin({ top: Math.min(2, this.behind) * 4 })
        .borderRadius(Radius.L).shadow({ radius: 16, color: $r('app.color.desktop_surface_shadow_prominent'), offsetY: 3 })
        .backgroundColor(controlMaterial() === undefined ? $r('app.color.desktop_surface_layer2') : undefined)
        .systemMaterial(controlMaterial()).alignItems(HorizontalAlign.Start)
        .onVisibleAreaChange([0], (visible: boolean): void => { this.onVisibility(visible); })
      // WebUI AccountNotifications.module.css:15-16 `.close{position:absolute;top:6px;right:6px;width:18px;height:18px;padding:4px;border-radius:4px}`：
      // 关闭钮绝对定位在卡片内边距区（6/6），图标 10。
      Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Image($r('app.media.dsh_dock_close')).width(10).height(10).accessibilityLevel('no')
      }.key('desktopAccountNoticeClose').width(18).height(18).padding(4).borderRadius(DESKTOP_RADIUS_XS)
        .backgroundColor(Color.Transparent).position({ top: 6, right: 6 })
        .accessibilityText($r('app.string.desktop_account_notice_close'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .onClick((): void => { this.onDismiss(this.notice.id); })
    }.width('100%')
  }
}
