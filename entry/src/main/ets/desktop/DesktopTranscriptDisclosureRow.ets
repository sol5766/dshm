import type { DesktopTranscriptDisclosure } from './DesktopTranscriptPresentation';
import { Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

@Component
export struct DesktopTranscriptDisclosureRow {
  @Prop contentMaxWidth: number = 712;
  @Prop disclosure: DesktopTranscriptDisclosure | undefined = undefined;
  @Prop fontSize: number = 14;
  onToggle: () => void = (): void => {};
  @State private hovered: boolean = false;

  private active(): boolean {
    return this.disclosure?.canToggle === true && this.hovered;
  }

  private ink(): Resource {
    return this.active() ? $r('sys.color.font_secondary') : $r('sys.color.font_tertiary');
  }

  private label(): Resource {
    if (this.disclosure?.status === 'failed') { return $r('app.string.desktop_transcript_process_failed'); }
    if (this.disclosure?.status === 'stopped') { return $r('app.string.desktop_transcript_process_stopped'); }
    const total = Math.floor((this.disclosure?.elapsedMs ?? 0) / 1000);
    if (total === 0) { return $r('app.string.desktop_transcript_process_completed'); }
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    const seconds = total % 60;
    if (hours > 0) { return $r('app.string.desktop_transcript_process_hours', hours, minutes, seconds); }
    if (minutes > 0) { return $r('app.string.desktop_transcript_process_minutes', minutes, seconds); }
    return $r('app.string.desktop_transcript_process_seconds', seconds);
  }

  @Builder
  private Status() {
    Row({ space: 4 }) {
      // WebUI 的 .label 行高 24，且悬停时 tertiary → secondary（TurnProcessNodeView.module.css:24-28/43-50）。
      Text(this.label()).fontSize(this.fontSize).lineHeight(this.fontSize + 10).maxLines(1)
        .fontColor(this.ink())
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .key(`desktopTranscriptDisclosureLabel-${this.disclosure?.turn ?? 0}`)
      if (this.disclosure?.canToggle) {
        Image(this.disclosure.open ? $r('app.media.dsh_queue_chevron_up_outline') :
          $r('app.media.dsh_queue_chevron_down_outline')).width(14).height(14)
          // 图标在 WebUI 是 color: inherit，和文案同档取色；资源自带固定描边色，用 colorFilter 覆盖。
          .supportSvg2(true).draggable(false).colorFilter(this.ink())
          .accessibilityLevel('no')
      }
    }.width('100%').justifyContent(FlexAlign.Start)
  }

  build() {
    // WebUI 的 TurnProcessNodeView 是 border-box：height 33px、padding 0 0 8px、.5px 分隔线落在 33 之内
    // （TurnProcessNodeView.module.css:7-10）；这里 bottom padding 6 → 8，折叠/展开两态取同值。
    Column() {
      if (this.disclosure?.canToggle) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          this.Status()
        }.key(`desktopTranscriptDisclosure-${this.disclosure.turn}`).width('100%')
          .height(this.fontSize + 19).padding({ left: 0, right: 0, top: 0, bottom: 8 }).borderRadius(Radius.XS)
          .accessibilityText(this.label()).accessibilitySelected(this.disclosure.open).focusBox(desktopFocusBox()).focusOnTouch(false)
          .onHover((value: boolean): void => { this.hovered = value; })
          .onClick(this.onToggle).hoverEffect(HoverEffect.None)
      } else {
        Row() { this.Status() }.key(`desktopTranscriptDisclosure-${this.disclosure?.turn ?? 0}`).width('100%')
          .height(this.fontSize + 19).padding({ left: 0, right: 0, top: 0, bottom: 8 })
      }
      // 发丝线 .5px + border-l2（TurnProcessNodeView.module.css:10）；取 WebUI 同名档位 desktop_hairline_l2
      //（亮 10% 黑 / 暗 12% 白），避免 workspace_border 在暗色偏重一档。
      Divider().width('100%').strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))
    }.width('100%').constraintSize({ maxWidth: this.contentMaxWidth }).alignItems(HorizontalAlign.Start)
  }
}
