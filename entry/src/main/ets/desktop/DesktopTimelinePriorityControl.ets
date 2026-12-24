import { desktopMenuOptions } from './DesktopMenuOptions';
import { desktopFocusBox } from './DesktopFocus';
import { TIMELINE_PRIORITIES } from './DesktopTimelineActions';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopTimelinePriorityControl {
  @Prop current: string = '';
  @Prop own: string = '';
  @Prop inherited: string = '';
  @Prop allowed: boolean = false;
  @State private menuOpen: boolean = false;
  onSelect: (priority: string | null) => void = (): void => {};

  private currentLabel(): string {
    return this.current || this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_timeline_priority_none').id) || '';
  }

  private description(priority: string): Resource {
    if (priority === 'P0') { return $r('app.string.desktop_timeline_priority_p0'); }
    if (priority === 'P1') { return $r('app.string.desktop_timeline_priority_p1'); }
    if (priority === 'P2') { return $r('app.string.desktop_timeline_priority_p2'); }
    return $r('app.string.desktop_timeline_priority_p3');
  }

  private tone(): Resource {
    if (this.current === 'P0') { return $r('app.color.desktop_state_error_primary'); }
    if (this.current === 'P1') { return $r('app.color.desktop_state_warn_primary'); }
    if (this.current === 'P2') { return $r('app.color.desktop_state_business_primary'); }
    return $r('sys.color.font_secondary');
  }

  private menuOptions(): MenuOptions {
    const options = desktopMenuOptions(Placement.TopLeft);
    options.showInSubWindow = false;
    // TaskActions.tsx:193-196 aria-haspopup / aria-expanded：菜单开合同步展开态。
    options.onAppear = (): void => { this.menuOpen = true; };
    options.onDisappear = (): void => { this.menuOpen = false; };
    return options;
  }

  @Builder
  private PriorityMenu() {
    Menu() {
      ForEach(TIMELINE_PRIORITIES, (priority: string): void => {
        MenuItem({ content: priority, labelInfo: this.description(priority) })
          .key('desktopTimelinePriority-' + priority).selectIcon(true).selected(this.own === priority)
          .onChange((): void => { this.onSelect(priority); })
      }, (priority: string): string => priority)
      MenuItem({ content: this.inherited ?
        $r('app.string.desktop_timeline_priority_inherit', this.inherited) :
        $r('app.string.desktop_timeline_priority_none') })
        .key('desktopTimelinePriority-Inherit').selectIcon(true).selected(!this.own)
        .onChange((): void => { this.onSelect(null); })
    }
  }

  build() {
    Row() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 4 }) {
          Image($r('app.media.dsh_queue_queue_outline')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')
          Text($r('app.string.desktop_timeline_priority_label')).fontSize(Fs.CAPTION)
          Text(this.currentLabel()).key('desktopTimelineTaskPriorityBadge').fontSize(Fs.CAPTION).fontColor(this.tone())
          Image($r('app.media.dsh_timeline_priority_chevrons')).width(12).height(12).supportSvg2(true)
            .accessibilityLevel('no')
        }
      }.key('desktopTimelineTaskPriority').height(30).enabled(this.allowed)
        .accessibilityText($r('app.string.desktop_timeline_priority_value', this.currentLabel()))
        .accessibilityDescription($r('app.string.desktop_timeline_priority_hint'))
        .accessibilitySelected(this.menuOpen)
        .accessibilityStateDescription(this.menuOpen ?
          $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))
        .focusBox(desktopFocusBox()).focusOnTouch(false)
        .bindMenu(this.PriorityMenu, this.menuOptions()).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).fontSize(Fs.CAPTION)
    }.bindTips($r('app.string.desktop_timeline_priority_hint'), { appearingTime: 480, enableArrow: false,
      systemMaterial: desktopMenuOptions(Placement.Top).systemMaterial })
  }
}
