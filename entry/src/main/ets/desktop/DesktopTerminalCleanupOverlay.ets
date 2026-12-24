import { accessibility } from '@kit.AccessibilityKit';
import type { DesktopTerminalCloseFailure } from './DesktopTerminalClosures';
import { desktopFocusBox } from './DesktopFocus';
import { Fs, Radius } from 'appstate';

@Component
export struct DesktopTerminalCleanupOverlay {
  @Prop failures: DesktopTerminalCloseFailure[] = [];
  @Prop viewportWidth: number = 440;
  @Prop canRetry: boolean = false;
  onRetry: (sessionId: string, id: string) => void = (_sessionId: string, _id: string): void => {};

  private text(resource: Resource): string {
    try { return this.getUIContext().getHostContext()?.resourceManager.getStringSync(resource.id) ?? ''; }
    catch (_) { return ''; }
  }

  private notice(failure: DesktopTerminalCloseFailure): Resource {
    const title = failure.title || this.text($r('app.string.desktop_terminal_chrome_title'));
    const reason = failure.message || this.text(failure.saveFailed ?
      $r('app.string.desktop_terminal_cleanup_save_error') : $r('app.string.desktop_terminal_cleanup_connection_error'));
    return $r('app.string.desktop_terminal_cleanup_failed', title, reason);
  }

  private announce(failure: DesktopTerminalCloseFailure): void {
    const name = this.getUIContext().getHostContext()?.applicationInfo.name;
    if (name === undefined) { return; }
    const event: accessibility.EventInfo = new accessibility.EventInfo('announceForAccessibility', name, 'common');
    event.textResourceAnnouncedForAccessibility = this.notice(failure);
    accessibility.sendAccessibilityEvent(event).catch((): void => {});
  }

  build() {
    Column() {
      Column({ space: 8 }) {
        ForEach(this.failures, (failure: DesktopTerminalCloseFailure): void => {
          Row({ space: 12 }) {
            Text(this.notice(failure)).key('desktopTerminalCleanupMessage-' + failure.id)
              .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary')).layoutWeight(1).wordBreak(WordBreak.BREAK_ALL)
            Button($r('app.string.desktop_terminal_chrome_retry'), {
              type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL
            }).key('desktopTerminalCleanupRetry-' + failure.id).fontSize(Fs.COMPACT).borderRadius(Radius.S)
              .padding({ left: 8, right: 8, top: 4, bottom: 4 })
              .border({ width: 0.5, color: $r('app.color.workspace_border') })
              .accessibilityDescription(this.notice(failure)).enabled(this.canRetry)
              .focusBox(desktopFocusBox()).focusOnTouch(false)
              .onClick((): void => { this.onRetry(failure.sessionId, failure.id); }).hoverEffect(HoverEffect.Auto).height(28)
          }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 }).borderRadius(Radius.M)
            .border({ width: 0.5, color: $r('app.color.workspace_border') })
            .backgroundColor($r('app.color.workspace_panel'))
            .shadow({ radius: 20, color: $r('app.color.desktop_surface_shadow_prominent'), offsetX: 0, offsetY: 4 })
            .onAppear((): void => { this.announce(failure); })
        }, (failure: DesktopTerminalCloseFailure): string =>
          JSON.stringify([failure.sessionId, failure.id, failure.message, failure.saveFailed]))
      }.key('desktopTerminalCleanupOverlay').width(Math.max(1, Math.min(440, this.viewportWidth - 40)))
        .margin({ right: 20, bottom: 20 })
    }.width('100%').height('100%').alignItems(HorizontalAlign.End).justifyContent(FlexAlign.End)
      .zIndex(1).hitTestBehavior(HitTestMode.None)
  }
}
