import { KeyCode } from '@kit.InputKit';
import { desktopMenuOptions } from './DesktopMenuOptions';
import { StartupFrameCallback } from '../common/DesktopStartup';
import { sameDesktopMarketInstallChoice } from './DesktopMarketInstallChoice';
import type { DesktopMarketInstallChoice } from './DesktopMarketInstallChoice';
import { desktopFocusBox } from './DesktopFocus';
import { Fs } from 'appstate';

interface DesktopMarketVersionSession {
  id: number;
  epoch: number;
  anchor: string;
  name: string;
  menuKey: string;
  items: DesktopMarketInstallChoice[];
  hasFocusedItem: boolean;
  keyboardActive: boolean;
  returnFocus: boolean;
  chosen: boolean;
  notified: boolean;
}

const VERSION_OPTION_PREFIX: string = 'desktopPluginMarketVersionOption-';
const VERSION_MENU_ID: string = 'desktopPluginMarketVersionMenu';
const FOCUS_RETRY_LIMIT: number = 2;

@Component
export struct DesktopMarketVersionPicker {
  @Prop choices: DesktopMarketInstallChoice[] = [];
  @Prop @Watch('anchorChanged') anchorId: string = '';
  @Prop entryName: string = '';
  // The option list this card shows now, fingerprinted by the pane. A menu that opened against an
  // older list must close instead of keeping its keys live over versions the index no longer offers.
  @Prop @Watch('menuKeyChanged') menuKey: string = '';
  @Prop @Watch('epochChanged') ownerEpoch: number = 0;
  @Prop @Watch('disabledChanged') disabled: boolean = false;
  @Prop paneWidth: number = 500;
  onChoose: (choice: DesktopMarketInstallChoice) => void = (_choice: DesktopMarketInstallChoice): void => {};
  // Resolves the options from the live index every time the menu opens. The card hosting this button
  // may have been rendered before a refresh replaced the entry, so its props are only a hint.
  resolveChoices: (name: string) => DesktopMarketInstallChoice[] =
    (_name: string): DesktopMarketInstallChoice[] => [];
  // Reads the option the market index currently offers; undefined when that exact option is gone. The
  // popup keeps the snapshot it opened with, so choosing always re-checks before confirming.
  resolveChoice: (choice: DesktopMarketInstallChoice) => DesktopMarketInstallChoice | undefined =
    (choice: DesktopMarketInstallChoice): DesktopMarketInstallChoice | undefined => choice;
  onStale: () => void = (): void => {};
  // Reports visibility so the pane can explain why an open menu had to close after an index refresh.
  onOpenChange: (name: string, open: boolean) => void = (_name: string, _open: boolean): void => {};
  // Host/source/navigation guard evaluated when a delayed focus callback actually runs.
  focusAllowed: () => boolean = (): boolean => true;
  @State private pickerOpen: boolean = false;
  private active: boolean = false;
  private sessionId: number = 0;
  private session?: DesktopMarketVersionSession;
  private reportedOpen: string = '';

  aboutToAppear(): void {
    this.active = true;
  }

  aboutToDisappear(): void {
    this.active = false;
    this.cancelPicker();
  }

  private anchorChanged(): void {
    this.cancelPicker();
  }

  private epochChanged(): void {
    this.cancelPicker();
  }

  // The index under the open list was replaced: a version moved, or the entry itself left the results.
  // Retire the snapshot so its keys cannot outlive the options on screen. The pane explains the close
  // and puts the caret back only while the same host, source and page still own the button.
  private menuKeyChanged(): void {
    const session = this.session;
    if (session === undefined || session.menuKey === this.menuKey) { return; }
    session.returnFocus = this.focusAllowed();
    this.pickerOpen = false;
  }

  private disabledChanged(): void {
    if (this.disabled) { this.cancelPicker(); }
  }

  private optionId(choice: DesktopMarketInstallChoice): string {
    return VERSION_OPTION_PREFIX + choice.version;
  }

  private freshChoices(): DesktopMarketInstallChoice[] {
    const live = this.resolveChoices(this.entryName);
    return live.length > 0 ? live.slice() : [];
  }

  private sessionLive(session: DesktopMarketVersionSession): boolean {
    return this.active && this.session === session && this.sessionId === session.id &&
      this.ownerEpoch === session.epoch && this.anchorId === session.anchor && !this.disabled;
  }

  // Open and still valid. The option list can empty out while the popup is up, which must not stop
  // Escape from closing it.
  private sessionOpen(session: DesktopMarketVersionSession): boolean {
    return this.sessionLive(session) && this.pickerOpen;
  }

  private reportOpen(name: string): void {
    if (name.length === 0 || this.reportedOpen === name) { return; }
    this.reportedOpen = name;
    this.onOpenChange(name, true);
  }

  private reportClosed(name: string): void {
    if (this.reportedOpen !== name) { return; }
    this.reportedOpen = '';
    this.onOpenChange(name, false);
  }

  private requestFocus(id: string): boolean {
    try {
      this.getUIContext().getFocusController().requestFocus(id);
      return true;
    } catch (_) {
      return false;
    }
  }

  private focusFirst(session: DesktopMarketVersionSession, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      const first = session.items[0];
      if (!this.sessionOpen(session) || session.keyboardActive || first === undefined || !this.focusAllowed()) {
        return;
      }
      if (!session.hasFocusedItem && !this.requestFocus(this.optionId(first))) {
        if (attempt < FOCUS_RETRY_LIMIT) { this.focusFirst(session, attempt + 1); }
        return;
      }
      session.hasFocusedItem = true;
      try {
        this.getUIContext().getFocusController().activate(true, false);
        session.keyboardActive = true;
      } catch (_) {}
    }));
  }

  private restoreAnchor(session: DesktopMarketVersionSession, attempt: number): void {
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (!session.returnFocus || !this.active || this.session !== undefined || this.sessionId !== session.id ||
        this.ownerEpoch !== session.epoch || this.anchorId !== session.anchor || this.disabled || !this.anchorId ||
        !this.focusAllowed()) {
        return;
      }
      if (!this.getUIContext().getFrameNodeById(this.anchorId)) {
        if (attempt < FOCUS_RETRY_LIMIT) { this.restoreAnchor(session, attempt + 1); }
        return;
      }
      if (!this.requestFocus(this.anchorId) && attempt < FOCUS_RETRY_LIMIT) {
        this.restoreAnchor(session, attempt + 1);
      }
    }));
  }

  private releaseKeyboard(session: DesktopMarketVersionSession, active: boolean): void {
    if (!session.keyboardActive) { return; }
    session.keyboardActive = false;
    try { this.getUIContext().getFocusController().activate(active, true); } catch (_) {}
  }

  private closePicker(session: DesktopMarketVersionSession, returnFocus: boolean): boolean {
    if (!this.sessionOpen(session)) { return false; }
    session.returnFocus = returnFocus;
    this.pickerOpen = false;
    return true;
  }

  private finishPicker(session: DesktopMarketVersionSession): void {
    if (this.session !== session) { return; }
    const returnFocus: boolean = session.returnFocus && this.active && this.sessionId === session.id &&
      this.ownerEpoch === session.epoch && this.anchorId === session.anchor && !this.disabled && this.focusAllowed();
    this.session = undefined;
    this.pickerOpen = false;
    this.releaseKeyboard(session, returnFocus);
    this.reportClosed(session.name);
    if (returnFocus) { this.restoreAnchor(session, 0); }
  }

  private cancelPicker(): void {
    this.sessionId++;
    const session = this.session;
    this.session = undefined;
    this.pickerOpen = false;
    if (session !== undefined) {
      session.returnFocus = false;
      this.releaseKeyboard(session, false);
      this.reportClosed(session.name);
    }
  }

  private togglePicker(keyboard: boolean): boolean {
    if (this.session !== undefined) { return this.closePicker(this.session, keyboard); }
    if (!this.active || this.disabled || !this.anchorId || this.entryName.length === 0 || !this.focusAllowed()) {
      return false;
    }
    // Resolve by name now, never from the option list this card captured when it was built.
    const items = this.freshChoices();
    if (items.length === 0) {
      this.onStale();
      return false;
    }
    const session: DesktopMarketVersionSession = {
      id: ++this.sessionId,
      epoch: this.ownerEpoch,
      anchor: this.anchorId,
      name: this.entryName,
      menuKey: this.menuKey,
      items: items,
      hasFocusedItem: false,
      keyboardActive: false,
      returnFocus: false,
      chosen: false,
      notified: false
    };
    this.session = session;
    this.pickerOpen = true;
    return true;
  }

  private chooseVersion(session: DesktopMarketVersionSession, index: number, keyboard: boolean): boolean {
    if (session.chosen || !this.sessionLive(session)) { return false; }
    const choice = session.items[index];
    if (choice === undefined) { return false; }
    const current = this.resolveChoice(choice);
    if (current === undefined || !sameDesktopMarketInstallChoice(choice, current)) {
      // The index no longer offers this exact option. Close the snapshot list and hand the focus back
      // to the version button instead of dropping the click, and say what happened.
      session.chosen = true;
      if (!this.closePicker(session, true)) { return false; }
      if (this.focusAllowed()) { this.onStale(); }
      return true;
    }
    if (!this.closePicker(session, false)) { return false; }
    session.chosen = true;
    this.getUIContext().postFrameCallback(new StartupFrameCallback((): void => {
      if (session.notified) { return; }
      session.notified = true;
      // The pane re-checks this choice against the live index before it opens any confirmation.
      if (!this.active || this.pickerOpen || this.sessionId !== session.id || this.disabled ||
        this.ownerEpoch !== session.epoch || this.anchorId !== session.anchor || !this.focusAllowed()) {
        return;
      }
      this.onChoose(current);
    }));
    return true;
  }

  private plainVersionKey(event: KeyEvent, allowShift: boolean = false): boolean {
    return event.metaKey !== 1 && event.getModifierKeyState?.(['Ctrl']) !== true &&
      event.getModifierKeyState?.(['Alt']) !== true &&
      (allowShift || event.getModifierKeyState?.(['Shift']) !== true);
  }

  private anchorKey(event: KeyEvent): boolean {
    const key = event.keyCode;
    if (key !== KeyCode.KEYCODE_ENTER && key !== KeyCode.KEYCODE_SPACE) { return false; }
    if (!this.plainVersionKey(event)) { return false; }
    // Open on Up only: the Down is swallowed and the popup is not ready to take the same key.
    event.stopPropagation();
    if (event.type === KeyType.Up) { this.togglePicker(true); }
    return true;
  }

  private versionOptionKey(event: KeyEvent, session: DesktopMarketVersionSession, index: number): boolean {
    const key = event.keyCode;
    const tab = key === KeyCode.KEYCODE_TAB;
    if (!this.plainVersionKey(event, tab) || !this.sessionOpen(session)) { return false; }
    if (key === KeyCode.KEYCODE_ENTER || key === KeyCode.KEYCODE_SPACE) {
      // Choose on Up so the key never reaches the install confirmation dialog opened afterwards.
      event.stopPropagation();
      if (event.type === KeyType.Up) { this.chooseVersion(session, index, true); }
      return true;
    }
    if (event.type !== KeyType.Down) { return false; }
    if (key === KeyCode.KEYCODE_ESCAPE || tab) {
      if (!this.closePicker(session, true)) { return false; }
      event.stopPropagation();
      return true;
    }
    const count = session.items.length;
    if (count === 0) { return false; }
    let next = index;
    if (key === KeyCode.KEYCODE_DPAD_DOWN) { next = (index + 1) % count; }
    else if (key === KeyCode.KEYCODE_DPAD_UP) { next = (index + count - 1) % count; }
    else if (key === KeyCode.KEYCODE_MOVE_HOME) { next = 0; }
    else if (key === KeyCode.KEYCODE_MOVE_END) { next = count - 1; }
    else { return false; }
    const target = session.items[next];
    if (target === undefined || !this.requestFocus(this.optionId(target))) { return false; }
    event.stopPropagation();
    return true;
  }

  private versionPopupOptions(): CustomPopupOptions {
    const session = this.session;
    const options: CustomPopupOptions = {
      builder: (): void => { this.VersionPopup(session); },
      placement: Placement.BottomLeft, targetSpace: 4, enableArrow: false, mask: false, autoCancel: true, focusable: true,
      systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
      onWillDismiss: (action: DismissPopupAction): void => {
        if (session !== undefined && this.session === session) {
          if (action.reason === DismissReason.TOUCH_OUTSIDE) { session.returnFocus = false; }
          else if (action.reason === DismissReason.PRESS_BACK && this.pickerOpen) { session.returnFocus = true; }
        }
        action.dismiss();
      },
      onStateChange: (event: PopupStateChangeParam): void => {
        if (session === undefined || this.session !== session) { return; }
        if (event.isVisible) {
          this.reportOpen(session.name);
          this.focusFirst(session, 0);
        } else {
          this.finishPicker(session);
        }
      }
    };
    return options;
  }

  @Builder
  private VersionPopup(session: DesktopMarketVersionSession | undefined) {
    Menu() {
      if (session !== undefined) {
        ForEach(session.items, (choice: DesktopMarketInstallChoice, index: number): void => {
          MenuItem({ content: choice.version })
            .key(this.optionId(choice)).id(this.optionId(choice))
            .accessibilityText(choice.version)
            .onFocus((): void => { session.hasFocusedItem = true; })
            .onKeyPreIme((event: KeyEvent): boolean => this.versionOptionKey(event, session, index))
            .onChange((): void => { this.chooseVersion(session, index, false); })
        }, (choice: DesktopMarketInstallChoice): string => this.optionId(choice))
      }
    }.id(VERSION_MENU_ID).constraintSize({ maxWidth: Math.max(64, this.paneWidth - 24) })
  }

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 5 }) {
        Text($r('app.string.desktop_plugin_discover_choose_version'))
          .fontSize(Fs.COMPACT).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
          .accessibilityLevel('no').draggable(false)
      }
    }.key(this.anchorId).id(this.anchorId)
      .height(30).padding({ left: 8, right: 8 }).borderRadius(7).focusOnTouch(false).focusBox(desktopFocusBox())
      .accessibilityText($r('app.string.desktop_plugin_discover_choose_version'))
      .accessibilitySelected(this.pickerOpen)
      .enabled(!this.disabled && this.choices.length > 0)
      .onClick((): void => { this.togglePicker(false); })
      .onKeyPreIme((event: KeyEvent): boolean => this.anchorKey(event))
      .bindPopup(this.pickerOpen, this.versionPopupOptions()).hoverEffect(HoverEffect.Auto).fontSize(Fs.CAPTION)
  }
}
