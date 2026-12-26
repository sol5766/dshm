import { KeyCode } from '@kit.InputKit';
import { accessibility } from '@kit.AccessibilityKit';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { controlMaterial } from 'platform';
import { Fs, Radius } from 'appstate';
import { DESKTOP_GENERAL_SWITCH_RADIUS, desktopGeneralSwitchFocusBox, desktopGeneralSwitchStyle } from './DesktopGeneralSwitch';
import { outlineFocusBox } from './DesktopFocus';

const DETAILS_BUTTON_ID: string = 'desktopRecommendationsInfo';
const DETAILS_POPUP_ID: string = 'desktopRecommendationsDetailsPopup';

interface RecommendationDetails {
  id: number;
  keyboardActive: boolean;
  returnFocus: boolean;
  buttonHandled: boolean;
}

@Component
export struct DesktopRecommendationPreference {
  @Prop divider: boolean = false;
  @Prop checked: boolean = false;
  @Prop controlAvailable: boolean = false;
  @Prop @Watch('saveErrorChanged') saveError: boolean = false;
  @Prop toggleEpoch: number = 0;
  onChoose: (next: boolean) => void = (_next: boolean): void => {};
  @State private infoHovered: boolean = false;
  @State private detailsOpen: boolean = false;
  @State private detailsPinned: boolean = false;
  private detailsTimer: number = -1;
  private detailsLifetime: number = 0;
  private details?: RecommendationDetails;
  @State private detailsPopupFocusable: boolean = false;
  private buttonFocused: boolean = false;
  private saveErrorAnnounced: boolean = false;

  aboutToDisappear(): void {
    this.detailsLifetime++;
    clearTimeout(this.detailsTimer);
    this.detailsTimer = -1;
    this.saveErrorAnnounced = false;
    const details = this.details;
    this.details = undefined;
    this.detailsPinned = false;
    this.detailsOpen = false;
    if (details !== undefined) { this.releaseKeyboard(details, false); }
  }

  /** 保存失败出现时单次动态播报；恢复后复位，避免成功时重复播报（SDK 无 live region）。 */
  private saveErrorChanged(): void {
    if (!this.saveError) { this.saveErrorAnnounced = false; return; }
    if (this.saveErrorAnnounced) { return; }
    this.saveErrorAnnounced = true;
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      event.textResourceAnnouncedForAccessibility = $r('app.string.desktop_recommendations_failed');
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private toggleErrorDescription(): string {
    if (!this.saveError) { return ''; }
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(
      $r('app.string.desktop_recommendations_failed').id) ?? '';
  }

  private hoverDetails(hovered: boolean): void {
    if (!hovered) {
      clearTimeout(this.detailsTimer);
      this.detailsTimer = -1;
      if (!this.detailsPinned) { this.detailsOpen = false; }
    } else if (!this.detailsOpen && this.detailsTimer < 0) {
      this.detailsTimer = setTimeout((): void => {
        this.detailsTimer = -1;
        this.showDetails(false);
      }, 300);
    }
  }

  private toggleDetails(): void {
    if (this.detailsPinned && this.detailsOpen) {
      this.detailsOpen = false;
      return;
    }
    clearTimeout(this.detailsTimer);
    this.detailsTimer = -1;
    this.showDetails(true);
  }

  private showDetails(pinned: boolean): void {
    if (!this.detailsOpen || this.details === undefined) {
      if (this.details !== undefined) { this.releaseKeyboard(this.details, false); }
      this.details = { id: ++this.detailsLifetime, keyboardActive: false, returnFocus: false, buttonHandled: false };
    }
    this.detailsPinned = pinned;
    if (pinned) {
      this.tryButtonFocusHandoff(this.details, 0);
    } else {
      this.detailsPopupFocusable = false;
      this.detailsOpen = true;
    }
  }

  private tryButtonFocusHandoff(details: RecommendationDetails, attempt: number): void {
    try { this.getUIContext().getFocusController().activate(true, true); } catch (_) {}
    this.requestFocus(DETAILS_BUTTON_ID);
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.details !== details || !this.detailsPinned || details.id !== this.detailsLifetime) { return; }
      if (this.buttonFocused) {
        details.buttonHandled = true;
        this.detailsPopupFocusable = false;
        this.detailsOpen = true;
        return;
      }
      if (attempt < 2) { this.tryButtonFocusHandoff(details, attempt + 1); return; }
      details.buttonHandled = false;
      this.detailsPopupFocusable = true;
      this.detailsOpen = true;
      this.acquireDetailsFocus(details, 0);
    }));
  }

  private requestFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private acquireDetailsFocus(details: RecommendationDetails, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.details !== details || !this.detailsOpen || !this.detailsPinned || details.keyboardActive || details.buttonHandled) { return; }
      if (!this.requestFocus(DETAILS_POPUP_ID)) {
        if (attempt < 2) { this.acquireDetailsFocus(details, attempt + 1); }
        return;
      }
      try {
        this.getUIContext().getFocusController().activate(true, false);
        details.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private releaseKeyboard(details: RecommendationDetails, remainActive: boolean): void {
    if (!details.keyboardActive) { return; }
    details.keyboardActive = false;
    try { this.getUIContext().getFocusController().activate(remainActive, true); } catch (_) {}
  }

  private finishDetails(details: RecommendationDetails): void {
    if (this.details !== details) { return; }
    this.details = undefined;
    this.detailsOpen = false;
    this.detailsPinned = false;
    this.releaseKeyboard(details, details.returnFocus);
    if (details.returnFocus) { this.returnFocusToTrigger(details, 0); }
  }

  private returnFocusToTrigger(details: RecommendationDetails, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (this.details !== undefined || this.detailsLifetime !== details.id) { return; }
      if (!this.requestFocus(DETAILS_BUTTON_ID) && attempt < 2) {
        this.returnFocusToTrigger(details, attempt + 1);
      }
    }));
  }

  private dismissDetailsOnEscape(event: KeyEvent): boolean {
    const details = this.details;
    if (event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_ESCAPE ||
        !this.detailsOpen || details === undefined) { return false; }
    details.returnFocus = this.detailsPinned && !details.buttonHandled;
    this.detailsOpen = false;
    event.stopPropagation();
    return true;
  }

  private detailsOptions(): CustomPopupOptions {
    const details = this.details;
    return {
      builder: (): void => { this.Details(); }, placement: Placement.Bottom, targetSpace: 8, enableArrow: false, mask: false,
      focusable: this.detailsPopupFocusable, autoCancel: true, systemMaterial: desktopMenuOptions(Placement.Bottom).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (details !== undefined && this.details === details) {
          if (action.reason === DismissReason.TOUCH_OUTSIDE) { details.returnFocus = false; }
          if (action.reason === DismissReason.PRESS_BACK && this.detailsOpen) { details.returnFocus = this.detailsPinned && !details.buttonHandled; }
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (details === undefined || this.details !== details) { return; }
        if (event.isVisible) { if (!details.buttonHandled) { this.acquireDetailsFocus(details, 0); } }
        else { this.finishDetails(details); }
      }
    };
  }

  @Builder
  private Details() {
    Column() {
      Text($r('app.string.desktop_recommendations_details')).key('desktopRecommendationsDetails')
        .fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_primary'))
    }
    .id(DETAILS_POPUP_ID).key(DETAILS_POPUP_ID).focusable(true)
    .onKeyPreIme((event: KeyEvent): boolean => this.dismissDetailsOnEscape(event))
    .constraintSize({ maxWidth: 300 }).padding(12).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private InfoButton() {
    // WebUI 信息钮为 Button size="sm"（Card.tsx:190-193；Button.module.css:28-33 radius-sm = 8）。
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.dsh_file_search_info')).width(11).height(11).supportSvg2(true)
        .draggable(false).colorFilter($r('app.color.desktop_surface_label_caption')).accessibilityLevel('no')
    }.key(DETAILS_BUTTON_ID).id(DETAILS_BUTTON_ID).width(20).height(20).padding(0).borderRadius(Radius.S)
      .accessibilityText($r('app.string.desktop_recommendations_details_label')).accessibilitySelected(this.detailsOpen)
      .focusBox(outlineFocusBox()).focusOnTouch(false)
      .backgroundColor(this.infoHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)
      .onHover((hovered: boolean): void => {
        this.infoHovered = hovered;
        this.hoverDetails(hovered);
      })
      .onFocus((): void => { this.buttonFocused = true; })
      .onBlur((): void => {
        this.buttonFocused = false;
        if (this.details?.buttonHandled === true && this.detailsOpen) { this.detailsOpen = false; }
      })
      .onClick((): void => { this.toggleDetails(); })
      .onKeyPreIme((event: KeyEvent): boolean => this.dismissDetailsOnEscape(event))
      .bindPopup(this.detailsOpen, this.detailsOptions()).hoverEffect(HoverEffect.None)
  }

  build() {
    Column() {
      Row({ space: 24 }) {
        Column({ space: 4 }) {
          Text($r('app.string.desktop_recommendations_title')).fontSize(Fs.SECONDARY).lineHeight(20)
          Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
            Text($r('app.string.desktop_recommendations_description')).fontSize(Fs.CAPTION).lineHeight(18)
              .fontColor($r('sys.color.font_secondary')).margin({ right: 4 })
            this.InfoButton()
          }.width('100%')
          if (this.saveError) {
            Text($r('app.string.desktop_recommendations_failed')).key('desktopRecommendationsSaveError')
              .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        ForEach([this.toggleEpoch], (_epoch: number): void => {
          Toggle({ type: ToggleType.Switch, isOn: this.checked }).systemMaterial(controlMaterial())
          .width(36).height(20).hoverEffect(HoverEffect.None)
          .borderRadius(DESKTOP_GENERAL_SWITCH_RADIUS)
          .selectedColor($r('app.color.desktop_action_fill')).switchStyle(desktopGeneralSwitchStyle(this.checked))
            .key('desktopRecommendationsToggle').accessibilityText($r('app.string.desktop_recommendations_title'))
            .accessibilityDescription(this.toggleErrorDescription())
            .enabled(this.controlAvailable).focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)
            .onChange((enabled: boolean): void => { this.onChoose(enabled); })
        }, (epoch: number): string => epoch.toString())
      }.width('100%').padding({ top: 16, bottom: 16 })
    }.key('desktopRecommendations').width('100%').alignItems(HorizontalAlign.Start)
      .borderWidth({ bottom: this.divider ? 0.5 : 0 }).borderColor($r('app.color.desktop_hairline_l2'))
  }
}
