import { composerButtonMaterial } from 'platform';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';
import { DESKTOP_ELEVATION_PANEL_OFFSET_Y, DESKTOP_ELEVATION_PANEL_RADIUS, DESKTOP_HAIRLINE_BORDER,
  DESKTOP_RADIUS_PILL } from './DesktopSurfaceTokens';

export enum DesktopChatHistoryStatus {
  HIDDEN = 'hidden',
  MORE = 'more',
  LOADING = 'loading',
  PROCESSING = 'processing',
  RETRY = 'retry',
  START = 'start'
}

/** A fully loaded conversation needs no history control unless it had earlier pages. */
export function desktopChatHistoryState(hasEarlier: boolean, wasPartial: boolean,
  loading: boolean, processing: boolean, failed: boolean): DesktopChatHistoryStatus {
  if (!hasEarlier) {
    return wasPartial ? DesktopChatHistoryStatus.START : DesktopChatHistoryStatus.HIDDEN;
  }
  if (loading) { return DesktopChatHistoryStatus.LOADING; }
  if (failed) { return DesktopChatHistoryStatus.RETRY; }
  return processing ? DesktopChatHistoryStatus.PROCESSING : DesktopChatHistoryStatus.MORE;
}

/**
 * WebUI 只在 `!hasMore` 时把按钮 disabled（ChatView.tsx:258-261），loading / processing 仍可点（点击取消并重新排队，
 * use-chat-navigation.ts:117-125）；这里只挡 START 与不渲染的 HIDDEN，旧 MORE/RETRY 判据会误灰并挡住点击。
 */
export function desktopChatCanLoadHistory(status: DesktopChatHistoryStatus): boolean {
  return status !== DesktopChatHistoryStatus.HIDDEN && status !== DesktopChatHistoryStatus.START;
}

function historyLabel(status: DesktopChatHistoryStatus): Resource {
  switch (status) {
    case DesktopChatHistoryStatus.LOADING:
      return $r('app.string.desktop_chat_history_loading');
    case DesktopChatHistoryStatus.PROCESSING:
      return $r('app.string.desktop_chat_history_processing');
    case DesktopChatHistoryStatus.RETRY:
      return $r('app.string.desktop_chat_history_retry');
    case DesktopChatHistoryStatus.START:
      return $r('app.string.desktop_chat_history_start');
    default:
      return $r('app.string.desktop_chat_history_more');
  }
}

@Component
export struct DesktopChatHistoryEdge {
  @Prop status: DesktopChatHistoryStatus = DesktopChatHistoryStatus.HIDDEN;
  onLoad: () => void = (): void => {};

  @Builder
  private Label(status: DesktopChatHistoryStatus) {
    Text(historyLabel(status)).fontSize(Fs.CAPTION).fontColor($r('sys.color.font_secondary'))
      .maxLines(1).visibility(this.status === status ? Visibility.Visible : Visibility.Hidden)
      .accessibilityLevel(this.status === status ? 'auto' : 'no')
  }

  build() {
    Row() {
      if (this.status !== DesktopChatHistoryStatus.HIDDEN) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          // Keep the button width stable while an earlier page arrives and is laid out.
          Stack() {
            this.Label(DesktopChatHistoryStatus.MORE)
            this.Label(DesktopChatHistoryStatus.LOADING)
            this.Label(DesktopChatHistoryStatus.PROCESSING)
            this.Label(DesktopChatHistoryStatus.RETRY)
            this.Label(DesktopChatHistoryStatus.START)
          }
        }
        .height(26).padding({ left: 12, right: 12 }).borderRadius(Radius.S)
        // WebUI 的 `.older button` 底色是 interactive-bg-hover-solid（ChatView.module.css:340）；
        // 原生没有该 token，取数值最接近的一档：composer_selector_fill 暗色 #353638 与它完全一致，
        // 亮色 #F5F6F7 对 #F1F3F5 只差 2。原先的 workspace_panel 在暗色下几乎和列底色同色。
        .backgroundColor($r('app.color.composer_selector_fill'))
        .focusOnTouch(false).focusBox(desktopFocusBox())
        .enabled(desktopChatCanLoadHistory(this.status))
        .opacity(desktopChatCanLoadHistory(this.status) ? 1 : 0.6)
        .accessibilityText(historyLabel(this.status))
        .key('desktopChatHistoryEdge')
        .onClick((): void => {
          if (desktopChatCanLoadHistory(this.status)) { this.onLoad(); }
        }).hoverEffect(HoverEffect.Auto)
      }
    }.width('100%').justifyContent(FlexAlign.Center)
  }
}

@Component
export struct DesktopChatReturnToTail {
  private readonly returnMaterialBase = composerButtonMaterial();
  private readonly returnMaterialHover = composerButtonMaterial($r('app.color.desktop_surface_hover_solid'));
  private returnMaterial = this.returnMaterialBase;
  @State private returnHovered: boolean = false;
  onReturn: () => void = (): void => {};

  private setReturnHovered(hovered: boolean): void {
    this.returnHovered = hovered;
    this.returnMaterial = hovered && this.returnMaterialHover !== undefined ? this.returnMaterialHover : this.returnMaterialBase;
  }

  @Builder
  private ReturnButton() {
    Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.NORMAL }) {
      Image($r('app.media.dsh_queue_chevron_down_outline')).width(16).height(16)
        .supportSvg2(true).draggable(false).accessibilityLevel('no')
    }
    .width(34).height(34).padding(0)
    .backgroundColor(this.returnMaterialBase === undefined ?
      (this.returnHovered ? $r('app.color.desktop_surface_hover_solid') : $r('app.color.desktop_surface_layer2')) : Color.Transparent)
    .systemMaterial(this.returnMaterial)
    .border({ width: DESKTOP_HAIRLINE_BORDER, radius: DESKTOP_RADIUS_PILL, color: $r('app.color.desktop_hairline_l3') })
    .shadow(this.returnMaterial === undefined ? {
      radius: DESKTOP_ELEVATION_PANEL_RADIUS, color: $r('app.color.desktop_surface_shadow_panel'),
      offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y
    } : undefined)
    .focusOnTouch(false).focusBox(desktopFocusBox())
    .key('desktopChatReturnToTail')
    .accessibilityText($r('app.string.desktop_chat_return_to_tail'))
    .onHover((hovered: boolean): void => { this.setReturnHovered(hovered); })
    .onClick(this.onReturn).hoverEffect(HoverEffect.None)
  }

  @Builder
  private ReturnTabBar() {
    Row() {
      this.ReturnButton()
    }.width(42).height(42).justifyContent(FlexAlign.Center)
  }

  build() {
    if (this.returnMaterial === undefined) {
      this.ReturnButton()
    } else {
      Tabs({ barPosition: BarPosition.End }) {
        TabContent() {
          Column().height(0)
        }.tabBar(this.ReturnTabBar)
      }
      .width(42).height(42).barHeight(42)
      .scrollable(false).divider(null).barBackgroundColor(Color.Transparent)
    }
  }
}
