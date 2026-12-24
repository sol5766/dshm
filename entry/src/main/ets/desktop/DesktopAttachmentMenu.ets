import { KeyCode } from '@kit.InputKit';
import { DesktopAttachmentAction, runDesktopAttachmentAction } from './DesktopAttachmentTransfer';
import type { DesktopImageReveal, DesktopImageTransferSource } from './DesktopAttachmentTransfer';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';

type DesktopAttachmentMenuAction = DesktopAttachmentAction | 'prepare-drag';

@Observed
export class DesktopAttachmentMenuState {
  anchor?: Position;
  private serial: number = 0;
  private source?: DesktopImageTransferSource;
  private action?: DesktopAttachmentMenuAction;
  private reveal?: DesktopImageReveal;

  private async open(source: DesktopImageTransferSource, anchor: Position): Promise<void> {
    this.clear();
    const serial = this.serial;
    const reveal = source.resolveReveal === undefined ? undefined :
      await source.resolveReveal().catch((): undefined => undefined);
    if (serial !== this.serial || !source.current()) { return; }
    this.source = source;
    this.reveal = reveal;
    this.anchor = anchor;
  }

  mouse(event: MouseEvent, source: DesktopImageTransferSource | undefined, height: number): void {
    if (source === undefined || event.button !== MouseButton.Right) { return; }
    if (event.action === MouseAction.Press) { event.stopPropagation(); }
    else if (event.action === MouseAction.Release) {
      event.stopPropagation();
      this.open(source, { x: event.x, y: event.y - height });
    }
  }

  keyboard(event: KeyEvent, source: DesktopImageTransferSource | undefined): boolean {
    if (source === undefined || event.type !== KeyType.Down || event.metaKey === 1 ||
      event.getModifierKeyState?.(['Ctrl']) === true || event.getModifierKeyState?.(['Alt']) === true ||
      !(event.keyCode === KeyCode.KEYCODE_MENU ||
        (event.keyCode === KeyCode.KEYCODE_F10 && event.getModifierKeyState?.(['Shift']) === true))) { return false; }
    event.stopPropagation();
    this.open(source, { x: 0, y: 0 });
    return true;
  }

  touch(event: GestureEvent, source: DesktopImageTransferSource | undefined, height: number): void {
    const point = event.fingerList[0];
    if (source !== undefined && point !== undefined) {
      this.open(source, { x: point.localX, y: point.localY - height });
    }
  }

  options(ui: UIContext): ContextMenuOptions {
    const material = desktopMenuOptions(Placement.BottomLeft).systemMaterial;
    const serial = this.serial;
    return { placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS, systemMaterial: material, offset: this.anchor,
      onDisappear: (): void => { this.finish(ui, serial); } };
  }

  select(action: DesktopAttachmentMenuAction): void { this.action = action; }

  canReveal(): boolean { return this.reveal !== undefined; }

  canPrepareDrag(): boolean { return this.source?.prepareDrag !== undefined; }

  clear(): void {
    this.serial++;
    this.anchor = undefined;
    this.action = undefined;
    this.source = undefined;
    this.reveal = undefined;
  }

  private async finish(ui: UIContext, serial: number): Promise<void> {
    if (serial !== this.serial) { return; }
    const source = this.source;
    const action = this.action;
    const reveal = this.reveal;
    this.clear();
    const context = ui.getHostContext();
    if (context === undefined || source === undefined || action === undefined || !source.current()) { return; }
    try {
      if (action === 'prepare-drag') { await source.prepareDrag?.(ui); return; }
      if (await runDesktopAttachmentAction(context, source, action, reveal) && source.current() &&
        action !== DesktopAttachmentAction.REVEAL) {
        ui.getPromptAction().showToast({ message: action === DesktopAttachmentAction.COPY ?
          $r('app.string.desktop_file_context_copied') : $r('app.string.desktop_file_context_downloaded') });
      }
    } catch (_) {
      if (source.current() && action !== 'prepare-drag') {
        ui.getPromptAction().showToast({ message: action === DesktopAttachmentAction.REVEAL ?
          $r('app.string.desktop_file_context_reveal_failed') : action === DesktopAttachmentAction.COPY ?
            $r('app.string.desktop_file_context_copy_failed') : $r('app.string.desktop_file_context_download_failed') });
      }
    }
  }
}

@Builder
export function DesktopAttachmentContextMenu(state: DesktopAttachmentMenuState) {
  Menu() {
    MenuItem({ content: $r('app.string.desktop_file_preview_copy_image'), startIcon: $r('app.media.dsh_session_copy') })
      .key('desktopImageContext-copy').onChange((_selected: boolean): void => { state.select(DesktopAttachmentAction.COPY); })
    MenuItem({ content: $r('app.string.desktop_file_context_download'), startIcon: $r('app.media.dsh_session_download') })
      .key('desktopImageContext-download').onChange((_selected: boolean): void => {
        state.select(DesktopAttachmentAction.DOWNLOAD);
      })
    if (state.canPrepareDrag()) {
      MenuItem({ content: $r('app.string.desktop_markdown_image_prepare_drag') })
        .key('desktopImageContext-prepare-drag').onChange((_selected: boolean): void => { state.select('prepare-drag'); })
    }
    MenuItem({ content: $r('app.string.desktop_file_context_reveal'),
      startIcon: $r('app.media.dsh_reference_menu_folder_open') }).key('desktopImageContext-reveal')
      .enabled(state.canReveal()).onChange((_selected: boolean): void => { state.select(DesktopAttachmentAction.REVEAL); })
  }
}
