// 间距收敛到 4 的倍数：padding / margin / space 统一取 4/8/12/16/20/24
import { pasteboard } from '@kit.BasicServicesKit';
import { LengthMetrics, curves, window } from '@kit.ArkUI';
import { inputMethod } from '@kit.IMEKit';
import { KeyCode, pointer } from '@kit.InputKit';
import { resourceManager } from '@kit.LocalizationKit';
import { dialogMaterial, openExternalUrl, motionDuration } from 'platform';
import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';
import { desktopFocusBox } from './DesktopFocus';
import { DesktopHostActions } from './DesktopHostActions';
import { DESKTOP_MENU_RADIUS, desktopMenuOptions } from './DesktopMenuOptions';
import { DesktopTerminalCloseConfirmation, DesktopTerminalGuide } from './DesktopTerminalChrome';
import { DesktopTerminalClient } from './DesktopTerminalClient';
import { desktopTerminalCursorColors } from './DesktopTerminalCursor';
import { DesktopTerminalLinkTarget, desktopTerminalLinkTarget, sameDesktopTerminalLink } from './DesktopTerminalLink';
import { desktopTerminalKeySequence, DesktopTerminalKey } from './DesktopTerminalKeys';
import { desktopFontSizeStep } from './DesktopFontShortcutKey';
import { DESKTOP_TERMINAL_SCROLLBAR_HIDE_MS, DESKTOP_TERMINAL_SCROLLBAR_WIDTH, DesktopTerminalScrollbackDrag,
  DesktopTerminalScrollbackGeometry, desktopTerminalScrollbackDrag, desktopTerminalScrollbackGeometry,
  desktopTerminalScrollbackTop } from './DesktopTerminalScrollback';
import { DesktopTerminalSelection } from './DesktopTerminalSelection';
import { DesktopTerminalShellPreference } from './DesktopTerminalShells';
import { DesktopTerminalTextContrast } from './DesktopTerminalTextContrast';
import type { DesktopTerminalSelectionSpan } from './DesktopTerminalSelection';
import type { DesktopTerminalReplacement, DesktopTerminalRetentionObserver, DesktopTerminalRosterObserver, DesktopTerminalRow,
  DesktopTerminalState } from './DesktopTerminalClient';
import type { DesktopTerminalLaunchRequest } from './DesktopTerminalShells';
import { Fs, HarmonyColor, Radius } from 'appstate';
import type { TerminalCellPaint, TerminalCursorStyle, TerminalLinkRange, TerminalMouseInput, TerminalMouseTracking,
  TerminalPaintFrame } from './terminal/TerminalEmulator';

const INSET: number = 8;
const INPUT_ID: string = 'desktopNativeTerminalInput';
const MULTI_CLICK_MS: number = 400;
const SCROLL_INTERVAL_MS: number = 70;
const DEFAULT_MOUSE_WHEEL_STEP: number = 3;
const CURSOR_BLINK_HALF_MS: number = 500;
const NO_BUTTON: number = -1;
const MOUSE_LEFT: number = 0;
const MOUSE_MIDDLE: number = 1;
const MOUSE_RIGHT: number = 2;
const MOUSE_HOVER: number = 3;
const MOUSE_WHEEL: number = 4;
const MOUSE_RELEASE: number = 0;
const MOUSE_PRESS: number = 1;
const MOUSE_MOVE: number = 32;
const ESC: string = '\x1b';
const CANVAS_FONT_FAMILIES: Set<string> = new Set(['monospace', 'sans-serif', 'serif']);
let nextTerminalInput: number = 0;

interface TerminalHit {
  column: number;
  row: number;
}

interface TerminalPointer {
  x: number;
  y: number;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

interface TerminalAxisDelivery {
  timestamp: number;
  deviceId?: number;
  source: SourceType;
  tool: SourceTool;
  vertical: number;
  horizontal: number;
  scrollStep?: number;
  historyOnly: boolean;
  point: TerminalPointer;
}

interface TerminalLinkPress {
  client: DesktopTerminalClient;
  terminalId: string;
  epoch: number;
  point: TerminalPointer;
  range: TerminalLinkRange;
  target: DesktopTerminalLinkTarget;
}

interface TerminalAltCursorPress {
  client: DesktopTerminalClient;
  terminalId: string;
  revision: number;
  epoch: number;
  startedAt: number;
  point: TerminalPointer;
}

interface TerminalCursorPaint {
  x: number;
  y: number;
  width: number;
  height: number;
  style: TerminalCursorStyle | 'outline';
  blink: boolean;
  fill: string;
  accent: string;
  cell?: TerminalCellPaint;
}

interface TerminalImeAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

function terminalImeAnchor(column: number, row: number, columns: number, rows: number, cellWidth: number,
  cellHeight: number, viewportWidth: number, viewportHeight: number, rightInset: number): TerminalImeAnchor | undefined {
  if (columns < 1 || row < 0 || row >= rows || cellWidth <= 0 || cellHeight <= 0) { return undefined; }
  const x = INSET + Math.max(0, Math.min(columns - 1, column)) * cellWidth;
  const y = INSET + row * cellHeight;
  const width = Math.min(viewportWidth - rightInset - x, columns * cellWidth + INSET - x);
  const height = Math.min(viewportHeight - INSET - y, cellHeight);
  return width > 0 && height > 0 ? { x: x, y: y, width: width, height: height } : undefined;
}

/**
 * 行级脏检查：与上一帧同一行逐字段比较像素相关字段，等价于旧的行签名字符串，
 * 但不再逐 cell 拼接/分配字符串。终端模拟器每帧为每行生成全新的 cell 数组与对象，
 * 因此保留上一帧的数组引用不会被后续帧原地改写。
 * 只比较像素相关字段，不掺入 time / revision 之类每帧都会变的输入。
 */
function terminalRowMatches(previous: TerminalCellPaint[] | undefined, cells: TerminalCellPaint[]): boolean {
  if (previous === undefined || previous.length !== cells.length) { return false; }
  for (let index = 0; index < cells.length; index++) {
    const before = previous[index];
    const after = cells[index];
    if (before === after) { continue; }
    if (before === undefined || after === undefined) { return false; }
    if (before.column !== after.column || before.cells !== after.cells || before.text !== after.text ||
      before.foreground !== after.foreground || before.background !== after.background ||
      before.foregroundRgb !== after.foregroundRgb || before.backgroundRgb !== after.backgroundRgb ||
      before.dim !== after.dim || before.glyph !== after.glyph || before.underlineStyle !== after.underlineStyle ||
      before.overline !== after.overline || before.strike !== after.strike ||
      before.foregroundIsRgb !== after.foregroundIsRgb) {
      return false;
    }
  }
  return true;
}

@Component
export struct DesktopTerminalPane {
  host?: DesktopHostActions;
  @Prop @Watch('reloadSession') sessionId: string = '';
  @Prop @Watch('visibilityChanged') shown: boolean = true;
  @Prop @Watch('scheduleFocus') focusEligible: boolean = false;
  @Prop @Watch('draw') appearance: string = 'system';
  @Prop @Watch('applyFont') cellFontSize: number = 13;
  @Prop @Watch('applyFontFamily') cellFontFamily: string = 'monospace';
  @Prop @Watch('createPendingTerminal') createRequest?: DesktopTerminalLaunchRequest = undefined;
  @Prop origin: string = '';
  @Prop pendingOccurrence: boolean = false;
  preferredTerminal: string = '';
  observeRetention?: DesktopTerminalRetentionObserver;
  observeRoster?: DesktopTerminalRosterObserver;
  openInNewTab?: (row: DesktopTerminalRow) => boolean;
  replaceInPlace?: DesktopTerminalReplacement;
  onHidePanel: () => void = (): void => {};
  onCreateShortcut: () => void = () => {};
  onRename: () => void = () => {};
  onCloseTerminal: (sessionId: string, id: string) => void = (_session: string, _id: string): void => {};
  hiddenTerminal: (sessionId: string, id: string) => boolean = (_session: string, _id: string): boolean => false;
  onTerminalSelected: (sessionId: string, terminalId: string, title: string) => void =
    (_sessionId: string, _terminalId: string, _title: string): void => {};
  onShortcut: (event: KeyEvent) => boolean = (_event: KeyEvent): boolean => false;

  @State private state?: DesktopTerminalState = undefined;
  @State private input: string = '';
  @State private inputSurface: number = 0;
  @State private imePreview: string = '';
  @State private imeAnchor?: TerminalImeAnchor = undefined;
  @State private visibleScreen: string = '';
  @State private selectionActive: boolean = false;
  @State private selectionMenu: boolean = false;
  @State private selectionMenuAnchor: Position = { x: 0, y: 0 };
  @State private scrollbackGeometry?: DesktopTerminalScrollbackGeometry = undefined;
  @State private scrollbackVisible: boolean = false;
  @State private scrollbackHover: boolean = false;
  @State private scrollbackDragging: boolean = false;
  @State private scrollbackGridPressed: boolean = false;
  @State private scrollbackLeft: number = 0;
  @State private scrollbackInk: string = '#202124';
  @State private linkCancelHover: boolean = false;
  @State private linkOpenHover: boolean = false;
  private scrollbackScreenHover: boolean = false;
  private scrollbackDrag?: DesktopTerminalScrollbackDrag;
  private scrollbackHideTimer: number = -1;
  private readonly selection: DesktopTerminalSelection = new DesktopTerminalSelection();
  private readonly inputFocusId: string = `${INPUT_ID}:${nextTerminalInput++}`;
  private readonly inputController: TextInputController = new TextInputController();
  private mouseSelecting: boolean = false;
  private reportedButton: number = NO_BUTTON;
  private localButton: number = NO_BUTTON;
  private lastPointer?: TerminalPointer;
  private dragX: number = 0;
  private dragY: number = 0;
  private dragRow: number = -1;
  private dragColumn: number = -1;
  private scrollDirection: number = 0;
  private scrollTimer: number = -1;
  private lastClickAt: number = 0;
  private lastClickRow: number = -1;
  private lastClickColumn: number = -1;
  private clickCount: number = 0;
  private canvas: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private readonly textContrast = new DesktopTerminalTextContrast();
  private readonly cursorCanvas: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private cursorSurfaceReady: boolean = false;
  private cursorPaint?: TerminalCursorPaint;
  private paintedCursor?: TerminalCursorPaint;
  private cursorBlinkTimer: number = -1;
  private cursorBlinkVisible: boolean = true;
  private client?: DesktopTerminalClient;
  private frame?: TerminalPaintFrame;
  private active: boolean = false;
  /** 行级脏检查：上一帧每行的 cell 引用与整屏重画的判据（见 draw()）。 */
  private paintedCells: TerminalCellPaint[][] = [];
  private paintedState: string = '';
  private measured: boolean = false;
  private canvasWidth: number = 0;
  private canvasHeight: number = 0;
  private charWidth: number = 8;
  @State private canvasFontFamily: string = 'monospace';
  private scrollY: number = 0;
  private lastWheelDelivery?: TerminalAxisDelivery;
  private inputFocused: boolean = false;
  private inputHasFocus: boolean = false;
  private inputWindowActive: boolean = true;
  private inputWindow?: window.Window;
  private focusTimer: number = -1;
  private readonly inputWindowEvent = (event: window.WindowEventType): void => {
    if (event === window.WindowEventType.WINDOW_INACTIVE || event === window.WindowEventType.WINDOW_HIDDEN ||
      event === window.WindowEventType.WINDOW_DESTROYED) {
      this.inputWindowActive = false;
    } else if (event === window.WindowEventType.WINDOW_ACTIVE || event === window.WindowEventType.WINDOW_SHOWN) {
      this.inputWindowActive = this.inputWindow?.isFocused() === true && this.inputWindow?.isWindowShowing() === true;
    }
    this.syncInputFocus();
  };
  private ctrlLeft: boolean = false;
  private ctrlRight: boolean = false;
  private shiftLeft: boolean = false;
  private shiftRight: boolean = false;
  private altLeft: boolean = false;
  private altRight: boolean = false;
  private composingInput: boolean = false;
  private imeResetting: boolean = false;
  private createIssued: boolean = false;
  private closeDialogId: number = -1;
  private closeDialogOpening: boolean = false;
  private closeDialogVersion: number = 0;
  private linkPointer?: TerminalPointer;
  private hoveredLink?: TerminalLinkRange;
  private linkCursor: boolean = false;
  private linkPress?: TerminalLinkPress;
  private altCursorPress?: TerminalAltCursorPress;
  private linkDialog?: TerminalLinkPress;
  private linkDialogId: number = -1;
  private terminalViewportWindow?: window.Window;
  private terminalFitTimer: number = -1;
  private terminalKeyboardOpen: boolean = false;
  private readonly keyboardBackDevices: Set<number> = new Set<number>();
  private readonly terminalAvoidChanged = (options: window.AvoidAreaOptions): void => {
    if (options.type !== window.AvoidAreaType.TYPE_KEYBOARD || this.terminalViewportWindow === undefined) { return; }
    this.terminalKeyboardOpen = options.area.bottomRect.height > 0;
    if (!this.terminalKeyboardOpen) { this.scheduleTerminalFit(); }
  };


  aboutToAppear(): void {
    this.active = true;
    this.canvasFontFamily = this.resolveCanvasFontFamily();
    this.observeTerminalViewport();
    this.reloadSession();
  }

  aboutToDisappear(): void {
    this.stopTerminalViewport();
    this.resetMouse(true);
    this.resetScrollback();
    this.resetTerminalLinks();
    this.inputFocusChanged(false);
    clearTimeout(this.focusTimer);
    this.active = false;
    this.setCursorPaint(undefined);
    this.clearSelection();
    this.dismissCloseDialog();
    this.client?.dispose();
    this.client = undefined;
  }

  private reloadSession(): void {
    clearTimeout(this.focusTimer);
    this.resetMouse(true);
    this.resetScrollback();
    this.resetTerminalLinks();
    this.clearSelection();
    this.dismissCloseDialog();
    this.replaceTerminalInput();
    this.client?.dispose();
    this.client = undefined;
    this.state = undefined;
    this.frame = undefined;
    this.visibleScreen = '';
    this.draw();
    if (this.host === undefined || !this.active || !this.shown || this.sessionId.length === 0) {
      return;
    }
    const id = this.sessionId;
    this.client = new DesktopTerminalClient(this.host, id, (state: DesktopTerminalState): void => {
      if (!this.active || this.sessionId !== id) {
        return;
      }
      const previous = this.state?.selected ?? '';
      const wasWritable = this.state?.writable === true;
      const hadScrollback = this.state?.hasScrollback ?? true;
      const previousTitle = this.selected()?.title ?? '';
      this.state = state;
      if (state.selected !== previous) {
        this.resetMouse(false);
        this.resetScrollback();
        this.resetTerminalLinks();
        this.clearSelection();
        this.replaceTerminalInput();
      } else if (!state.writable) {
        if (wasWritable) { this.resetTerminalIme(); }
        if (this.reportedButton !== NO_BUTTON) { this.resetMouse(false); }
      }
      if (state.hasScrollback !== hadScrollback) { this.fit(); }
      const title = this.selected()?.title ?? '';
      if (state.selected !== previous || title !== previousTitle) {
        this.onTerminalSelected(id, state.selected, title);
      }
      if (state.writable && (!wasWritable || state.selected !== previous)) { this.scheduleFocus(); }
      this.createPendingTerminal();
    }, (frame: TerminalPaintFrame | undefined): void => {
      if (!this.active || this.sessionId !== id) {
        return;
      }
      this.frame = frame;
      this.selectionActive = frame !== undefined && this.selection.hasSelection(frame);
      this.visibleScreen = this.client?.visibleText() ?? '';
      this.refreshTerminalLinkHover(false);
      this.draw();
    }, this.observeRetention, this.openInNewTab, this.observeRoster, this.replaceInPlace,
    new DesktopTerminalShellPreference(this.getUIContext().getHostContext(), this.origin),
    (terminalId: string): boolean => this.hiddenTerminal(id, terminalId),
    this.getUIContext().getHostContext()?.resourceManager);
    this.updateDefaultColors(this.usesDarkColors());
    this.client.setFocused(this.inputFocused);
    this.fit();
    this.client.start(this.preferredTerminal, this.pendingOccurrence);
  }

  private visibilityChanged(): void {
    if (!this.active) { return; }
    if (!this.shown) {
      this.stopTerminalViewport();
      this.resetMouse(true);
      this.resetScrollback();
      this.resetTerminalLinks();
      this.clearSelection();
      this.inputFocusChanged(false);
      clearTimeout(this.focusTimer);
      this.setCursorPaint(undefined);
    }
    if (this.shown) { this.observeTerminalViewport(); }
    if (this.shown && this.client === undefined) { this.reloadSession(); }
    else { this.client?.setShown(this.shown); }
  }

  private createPendingTerminal(): void {
    const request = this.createRequest;
    if (request === undefined) { this.createIssued = false; return; }
    if (!this.active || !this.shown || this.createIssued || request.sessionId !== this.sessionId || this.client === undefined ||
      this.state?.canCreate !== true) { return; }
    this.createIssued = true;
    this.onCreateShortcut();
    this.client.create(request.shellPath);
  }

  private selected(): DesktopTerminalRow | undefined {
    return this.state?.terminals.find((row: DesktopTerminalRow): boolean => row.id === this.state?.selected);
  }

  private createTerminal(): void {
    if (this.state?.issue === 'create') { this.client?.retryCreate(); }
    else { this.client?.create(); }
  }

  private async writeClipboard(text: string): Promise<void> {
    if (text.length > 0) {
      const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
      await pasteboard.getSystemPasteboard().setData(data);
    }
  }

  private copyScreen(): Promise<void> { return this.writeClipboard(this.client?.visibleText() ?? ''); }

  private copySelection(): void {
    const frame = this.frame;
    if (frame !== undefined) { this.writeClipboard(this.selection.text(frame)).catch((): void => {}); }
  }

  private async pasteScreen(): Promise<void> {
    const owner = this.client;
    const terminal = this.state?.selected;
    if (!this.active || !this.shown || this.state?.writable !== true || owner === undefined || !terminal) { return; }
    const data = await pasteboard.getSystemPasteboard().getData();
    if (this.active && this.shown && this.client === owner && this.state?.selected === terminal && this.state?.writable) {
      const value = data.getPrimaryText();
      if (value !== undefined) {
        this.pasteInput(value);
      }
    }
  }

  private retryTerminal(): void {
    const client = this.client;
    if (client === undefined || this.state?.busy) { return; }
    switch (this.state?.issue) {
      case 'discovery': client.start(this.preferredTerminal, this.pendingOccurrence); break;
      case 'create': client.retryCreate(); break;
      case 'attach': client.reconnect(); break;
      default: break;
    }
  }

  private offersTerminalRetry(state: DesktopTerminalState): boolean {
    if (state.connection === 'disconnected') { return true; }
    return state.issue !== 'none' && (state.outcome === undefined || state.issue !== 'create') &&
      (state.error.length > 0 || state.processError !== undefined);
  }

  @Builder
  private ReplaceTerminalButton(compact: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.EMPHASIZED }) {
      Row({ space: 4 }) {
        Image($r('app.media.dsh_reference_menu_plus_inverse')).width(15).height(15).supportSvg2(true)
          .accessibilityLevel('no')
        Text($r('app.string.desktop_terminal_chrome_new')).fontSize(Fs.COMPACT).fontColor(HarmonyColor.ON_BRAND_TEXT)
      }.justifyContent(FlexAlign.Center)
    }.key('desktopTerminalReplace').height(compact ? 28 : 36).padding({ left: 8, right: 8 })
      .accessibilityText($r('app.string.desktop_terminal_chrome_new'))
      .enabled(this.state?.canCreate === true).focusOnTouch(false).focusBox(desktopFocusBox())
      .onClick((): void => { this.client?.replace(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.S)
  }

  @Builder
  private TerminalStatus() {
    if (this.state !== undefined && (this.state.connection !== 'idle' || this.state.outcome !== undefined ||
      this.state.canTakeInput || this.offersTerminalRetry(this.state))) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center,
        space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
        if (this.state.connection === 'connecting') {
          Text($r('app.string.desktop_terminal_connecting')).key('desktopTerminalConnecting')
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
        } else if (this.state.connection === 'disconnected') {
          Text($r('app.string.desktop_terminal_disconnected')).key('desktopTerminalDisconnected')
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
        } else if (this.state.outcome === 'exited') {
          Text($r('app.string.desktop_terminal_exited', this.state.exitCode?.toString() ?? '—'))
            .key('desktopTerminalExited').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
          this.ReplaceTerminalButton(true)
        } else if (this.state.outcome === 'failed') {
          Text($r('app.string.desktop_terminal_unavailable')).key('desktopTerminalUnavailable')
            .fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
        }
        if (this.state.canTakeInput) {
          Text($r('app.string.desktop_terminal_view_readonly')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
          // WebUI terminal.tsx:64-70 用 `variant=outline size=sm`；Button.module.css:28-34 sm:
          // h28 / 12·18 / padding 0 10 / r8，:56-59 outline 为 0.5px 边 + inset 描边
          // → 补字号 12、左右内边距 10、描边 1→0.5。
          Button($r('app.string.desktop_terminal_take_input'), { type: ButtonType.Normal,
            buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTerminalTakeInput').height(28).fontSize(Fs.CAPTION).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .border({ width: 0.5, color: $r('app.color.workspace_border') })
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .onClick((): void => { this.client?.reconnect(); })
        }
        if (this.offersTerminalRetry(this.state)) {
          Button(this.state.issue === 'attach' ? $r('app.string.desktop_terminal_reconnect') :
            $r('app.string.desktop_terminal_chrome_retry'), { type: ButtonType.Normal,
            buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopTerminalRecoveryRetry').height(28).fontSize(Fs.CAPTION).padding({ left: 10, right: 10 }).borderRadius(Radius.S)
            .border({ width: 0.5, color: $r('app.color.workspace_border') }).enabled(!this.state.busy)
            .focusOnTouch(false).focusBox(desktopFocusBox())
            .onClick((): void => { this.retryTerminal(); }).hoverEffect(HoverEffect.Auto)
        }
      }.width('100%').padding({ left: 12, right: 12, top: 5, bottom: 5 })
    }
  }

  @Builder
  private TerminalDiagnostic() {
    if (this.state !== undefined && this.state.connection !== 'disconnected' &&
      (this.state.error.length > 0 || this.state.processError)) {
      Text(this.state.error || $r('app.string.desktop_terminal_process_error', this.state.processError ?? ''))
        .key('desktopTerminalProblem').fontSize(Fs.COMPACT).fontColor($r('sys.color.font_primary'))
        .width('100%').padding({ left: 12, right: 12, top: 10, bottom: 10 })
    }
  }

  @Builder
  private CloseTerminalDialog(row: DesktopTerminalRow, client: DesktopTerminalClient) {
    DesktopTerminalCloseConfirmation({ terminalName: row.title,
      onCancel: (): void => { this.dismissCloseDialog(); },
      onConfirm: (): void => {
        this.dismissCloseDialog();
        if (this.active && this.client === client) { this.onCloseTerminal(this.sessionId, row.id); }
      } })
  }

  /** WebUI Modal.module.css:14,40：卡片 `width:min(fixed,100%)`，遮罩左右各 24 → 视口 - 48。 */
  private dialogWidth(fixed: number): number {
    try {
      const ui = this.getUIContext();
      const name = ui.getWindowName();
      if (name) {
        const rect = window.findWindow(name).getWindowProperties().windowRect;
        if (rect.width > 0 && Number.isFinite(rect.width)) {
          return Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48));
        }
      }
    } catch (_) {}
    return fixed;
  }

  private async confirmClose(): Promise<void> {
    const row = this.selected();
    const client = this.client;
    if (row === undefined || client === undefined || this.closeDialogOpening || this.closeDialogId >= 0) { return; }
    const version = ++this.closeDialogVersion;
    this.closeDialogOpening = true;
    const prompt = this.getUIContext().getPromptAction();
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.CloseTerminalDialog(row, client); },
        alignment: DialogAlignment.Center, width: this.dialogWidth(380), cornerRadius: 28, isModal: true, autoCancel: true,
        systemMaterial: material, backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (version === this.closeDialogVersion) {
            this.closeDialogVersion++;
            this.closeDialogId = -1;
            this.closeDialogOpening = false;
          }
        }
      });
      if (this.active && this.client === client && version === this.closeDialogVersion) { this.closeDialogId = id; }
      else { prompt.closeCustomDialog(id); }
    } catch (_) {
      if (this.active && version === this.closeDialogVersion) {
        prompt.showToast({ message: $r('app.string.desktop_terminal_dialog_unavailable') });
      }
    } finally {
      if (version === this.closeDialogVersion) { this.closeDialogOpening = false; }
    }
  }

  private dismissCloseDialog(): void {
    const id = this.closeDialogId;
    this.closeDialogVersion++;
    this.closeDialogId = -1;
    this.closeDialogOpening = false;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private focusInput(): void {
    if (this.active && this.shown && this.state?.selected) {
      try { this.getUIContext().getFocusController().requestFocus(this.inputFocusId); } catch (_) {}
    }
  }

  private tapTerminal(event: ClickEvent): void {
    const alreadyFocused = this.inputFocused;
    this.focusInput();
    if (event.source === SourceType.TouchScreen && alreadyFocused && this.state?.writable === true) {
      // Focusing the same input again does not reopen a dismissed keyboard.
      inputMethod.getController().showTextInput(inputMethod.RequestKeyboardReason.TOUCH).catch((): void => {});
    }
  }

  private scheduleFocus(): void {
    clearTimeout(this.focusTimer);
    if (!this.active || !this.shown || !this.focusEligible || this.state?.writable !== true) { return; }
    this.focusTimer = setTimeout((): void => {
      if (this.focusEligible && this.state?.writable === true) { this.focusInput(); }
    }, 16);
  }

  private inputFocusChanged(focused: boolean): void {
    if (this.inputHasFocus === focused) { return; }
    this.inputHasFocus = focused;
    if (focused) {
      try {
        const name = this.getUIContext().getWindowName();
        if (name !== undefined) {
          const owner = window.findWindow(name);
          owner.on('windowEvent', this.inputWindowEvent);
          this.inputWindow = owner;
          this.inputWindowActive = owner.isFocused() && owner.isWindowShowing();
        }
      } catch (_) {}
    } else {
      try { this.inputWindow?.off('windowEvent', this.inputWindowEvent); } catch (_) {}
      this.inputWindow = undefined;
      this.inputWindowActive = true;
    }
    this.syncInputFocus();
  }

  private syncInputFocus(): void {
    const focused = this.active && this.shown && this.inputHasFocus && this.inputWindowActive;
    if (this.inputFocused === focused) { return; }
    this.inputFocused = focused;
    if (!focused) { this.resetInputKeys(); }
    this.client?.setFocused(focused);
    this.draw();
  }

  private resetInputKeys(): void {
    this.keyboardBackDevices.clear();
    this.ctrlLeft = false;
    this.ctrlRight = false;
    this.shiftLeft = false;
    this.shiftRight = false;
    this.altLeft = false;
    this.altRight = false;
    this.resetTerminalIme();
  }

  private replaceTerminalInput(): void {
    this.inputFocusChanged(false);
    this.resetInputKeys();
    this.inputSurface++;
  }

  private resetTerminalIme(): void {
    const composing = this.composingInput;
    this.composingInput = false;
    this.imePreview = '';
    this.input = '';
    if (composing) {
      this.imeResetting = true;
      try { this.inputController.clearPreviewText(); } catch (_) {}
      this.imeResetting = false;
    }
  }

  private terminalInputChanged(value: string, preview?: PreviewText): void {
    if (this.imeResetting || !this.inputFocused || this.state?.writable !== true) { return; }
    const uncommitted = preview?.value ?? '';
    this.composingInput = uncommitted.length > 0;
    this.imePreview = uncommitted;
    if (this.composingInput) { return; }
    const previous = this.input;
    this.input = value;
    if (!value) { return; }
    this.writeInput(value.startsWith(previous) ? value.slice(previous.length) : value);
    const surface = this.inputSurface;
    setTimeout((): void => {
      if (surface === this.inputSurface && !this.composingInput && this.input === value) { this.input = ''; }
    }, 0);
  }

  private hit(x: number, y: number): TerminalHit {
    const maximum = Math.max(0, (this.frame?.rows.length ?? 1) - 1);
    return { column: Math.max(0, Math.floor((x - INSET) / this.charWidth)),
      row: Math.max(0, Math.min(maximum, Math.floor((y - INSET) / this.lineHeight()))) };
  }

  private updateSelection(): void {
    const frame = this.frame;
    this.selectionActive = frame !== undefined && this.selection.hasSelection(frame);
    this.draw();
  }

  private clearSelection(): void {
    this.endSelectionDrag();
    this.selection.clear();
    const repaint = this.selectionActive;
    this.selectionActive = false;
    this.selectionMenu = false;
    this.clickCount = 0;
    if (repaint) { this.draw(); }
  }

  private selectionColumn(x: number, cellColumn: number, rectangular: boolean): number {
    return rectangular ? Math.ceil((x - INSET + this.charWidth / 2) / this.charWidth) - 1 : cellColumn;
  }

  private startMouseSelection(pointer: TerminalPointer): void {
    const frame = this.frame;
    if (frame === undefined) { return; }
    const point = this.hit(pointer.x, pointer.y);
    const time = Date.now();
    const repeated = time - this.lastClickAt < MULTI_CLICK_MS && point.row === this.lastClickRow &&
      point.column === this.lastClickColumn;
    this.clickCount = repeated ? this.clickCount % 3 + 1 : 1;
    this.lastClickAt = time;
    this.lastClickRow = point.row;
    this.lastClickColumn = point.column;
    const rectangular = this.selection.isRectangular();
    if (pointer.shift && this.selectionActive && (!pointer.alt || this.mouseTracking() === 'none')) {
      this.selection.extend(frame, this.selectionColumn(pointer.x, point.column, rectangular), point.row);
    } else if (this.clickCount === 2) {
      this.selection.selectWord(frame, point.column, point.row);
    } else if (this.clickCount === 3) {
      this.selection.selectLine(frame, point.column, point.row);
    } else {
      this.selection.begin(frame, this.selectionColumn(pointer.x, point.column, pointer.alt), point.row, pointer.alt);
    }
    this.mouseSelecting = true;
    this.dragRow = point.row;
    this.dragColumn = this.selectionColumn(pointer.x, point.column, this.selection.isRectangular());
    this.updateSelection();
    this.focusInput();
  }

  private moveMouseSelection(x: number, y: number): void {
    const frame = this.frame;
    if (!this.mouseSelecting || frame === undefined) { return; }
    this.dragX = x;
    this.dragY = y;
    const point = this.hit(x, y);
    const column = this.selectionColumn(x, point.column, this.selection.isRectangular());
    if (point.row !== this.dragRow || column !== this.dragColumn) {
      this.dragRow = point.row;
      this.dragColumn = column;
      this.selection.extend(frame, column, point.row);
      this.clickCount = 0;
      this.updateSelection();
    }
    const bottom = INSET + frame.rows.length * this.lineHeight();
    this.setSelectionScroll(y < INSET ? -1 : y >= bottom ? 1 : 0);
  }

  private setSelectionScroll(direction: number): void {
    if (this.scrollDirection === direction) { return; }
    clearInterval(this.scrollTimer);
    this.scrollTimer = -1;
    this.scrollDirection = direction;
    if (direction === 0) { return; }
    this.scrollTimer = setInterval((): void => {
      if (!this.active || !this.shown || !this.mouseSelecting) { this.endSelectionDrag(); return; }
      const previous = this.frame?.selection?.viewportTop;
      this.client?.scroll(direction);
      const frame = this.frame;
      if (previous === frame?.selection?.viewportTop) { this.setSelectionScroll(0); return; }
      if (frame !== undefined) {
        const point = this.hit(this.dragX, this.dragY);
        this.selection.extend(frame, this.selectionColumn(this.dragX, point.column, this.selection.isRectangular()), point.row);
        this.updateSelection();
      }
    }, SCROLL_INTERVAL_MS);
  }

  private endSelectionDrag(): void {
    this.mouseSelecting = false;
    this.setSelectionScroll(0);
  }

  private terminalMouseButton(button: MouseButton): number {
    switch (button) {
      case MouseButton.Left: return MOUSE_LEFT;
      case MouseButton.Middle: return MOUSE_MIDDLE;
      case MouseButton.Right: return MOUSE_RIGHT;
      default: return NO_BUTTON;
    }
  }

  private pointer(x: number, y: number, event: BaseEvent): TerminalPointer {
    return { x: x, y: y, ctrl: event.getModifierKeyState?.(['Ctrl']) === true,
      alt: this.altLeft || this.altRight || event.getModifierKeyState?.(['Alt']) === true,
      shift: this.shiftLeft || this.shiftRight || event.getModifierKeyState?.(['Shift']) === true };
  }

  private mouseTracking(): TerminalMouseTracking {
    return this.state?.writable === true ? this.client?.mouseModes()?.tracking ?? 'none' : 'none';
  }

  private sendPointer(point: TerminalPointer, button: number, action: number): void {
    const frame = this.frame;
    if (frame === undefined || this.state?.writable !== true) { return; }
    const hit = this.hit(point.x, point.y);
    const x = Math.min(Math.max(0, frame.selection.columns * this.charWidth - 1), Math.max(0, point.x - INSET));
    const y = Math.min(Math.max(0, frame.rows.length * this.lineHeight() - 1), Math.max(0, point.y - INSET));
    const report: TerminalMouseInput = { column: Math.min(frame.selection.columns - 1, hit.column), row: hit.row,
      x: x, y: y, button: button, action: action, ctrl: point.ctrl, alt: point.alt, shift: point.shift };
    this.client?.reportMouse(report);
  }

  private finishReportedMouse(point?: TerminalPointer): void {
    const button = this.reportedButton;
    this.reportedButton = NO_BUTTON;
    const position = point ?? this.lastPointer;
    this.lastPointer = undefined;
    if (button !== NO_BUTTON && position !== undefined) { this.sendPointer(position, button, MOUSE_RELEASE); }
  }

  private resetMouse(release: boolean): void {
    this.lastWheelDelivery = undefined;
    if (release) { this.finishReportedMouse(); }
    else {
      this.reportedButton = NO_BUTTON;
      this.lastPointer = undefined;
    }
    this.localButton = NO_BUTTON;
    this.scrollbackGridPressed = false;
    this.linkPress = undefined;
    this.altCursorPress = undefined;
    this.endSelectionDrag();
  }

  private terminalLinkAt(point: TerminalPointer): TerminalLinkRange | undefined {
    const frame = this.frame;
    if (frame === undefined || point.x < INSET || point.y < INSET ||
      point.x >= INSET + frame.selection.columns * this.charWidth ||
      point.y >= INSET + frame.rows.length * this.lineHeight()) { return undefined; }
    const hit = this.hit(point.x, point.y);
    return this.client?.linkAt(frame, hit.row, hit.column);
  }

  private terminalLinkLocal(point: TerminalPointer): boolean {
    return this.active && this.shown && !point.ctrl && !point.alt && !point.shift && this.mouseTracking() === 'none';
  }

  private setTerminalLinkHover(next: TerminalLinkRange | undefined, redraw: boolean): void {
    if (sameDesktopTerminalLink(this.hoveredLink, next)) { return; }
    this.hoveredLink = next;
    const show = next !== undefined;
    if (show !== this.linkCursor) {
      try {
        const cursor = this.getUIContext().getCursorController();
        if (show) { cursor.setCursor(pointer.PointerStyle.HAND_POINTING); }
        else { cursor.restoreDefault(); }
        this.linkCursor = show;
      } catch (_) {}
    }
    if (redraw) { this.draw(); }
  }

  private refreshTerminalLinkHover(redraw: boolean): void {
    const point = this.linkPointer;
    const range = point !== undefined && this.terminalLinkLocal(point) && this.reportedButton === NO_BUTTON &&
      this.localButton === NO_BUTTON && this.linkDialog === undefined ? this.terminalLinkAt(point) : undefined;
    if (sameDesktopTerminalLink(this.hoveredLink, range)) { return; }
    this.setTerminalLinkHover(range !== undefined && desktopTerminalLinkTarget(range.uri) !== undefined ?
      range : undefined, redraw);
  }

  private terminalLinkMouseLeave(): void {
    this.linkPointer = undefined;
    this.linkPress = undefined;
    this.altCursorPress = undefined;
    this.setTerminalLinkHover(undefined, true);
  }

  private resetTerminalLinks(): void {
    this.linkPointer = undefined;
    this.linkPress = undefined;
    this.setTerminalLinkHover(undefined, false);
    this.dismissTerminalLink();
  }

  private armTerminalLink(point: TerminalPointer): void {
    this.linkPress = undefined;
    const client = this.client;
    const frame = this.frame;
    const terminalId = this.state?.selected;
    if (client === undefined || frame === undefined || !terminalId || this.linkDialog !== undefined ||
      this.clickCount !== 1 || !this.terminalLinkLocal(point)) { return; }
    const range = this.terminalLinkAt(point);
    if (range === undefined) { return; }
    const target = desktopTerminalLinkTarget(range.uri);
    if (target !== undefined) {
      this.linkPress = { client: client, terminalId: terminalId, epoch: frame.selection.epoch,
        point: point, range: range, target: target };
    }
  }

  private linkOwnerCurrent(request: TerminalLinkPress): boolean {
    return this.active && this.shown && this.client === request.client && this.state?.selected === request.terminalId &&
      this.frame?.selection.epoch === request.epoch;
  }

  private terminalPointerDragged(origin: TerminalPointer, point: TerminalPointer): boolean {
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    return x * x + y * y >= 9;
  }

  private releaseTerminalLink(point: TerminalPointer): void {
    const request = this.linkPress;
    this.linkPress = undefined;
    if (request === undefined || this.selectionActive || !this.terminalLinkLocal(point) ||
      !this.linkOwnerCurrent(request) || this.terminalPointerDragged(request.point, point) ||
      !sameDesktopTerminalLink(request.range, this.terminalLinkAt(point))) { return; }
    this.requestTerminalLink(request);
  }

  @Builder
  private TerminalLinkDialog(request: TerminalLinkPress) {
    Column({ space: 12 }) {
      Text($r('app.string.desktop_terminal_link_title')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)
        .fontColor($r('sys.color.font_primary')).width('100%')
      Text($r('app.string.desktop_terminal_link_warning')).fontSize(Fs.SECONDARY).lineHeight(22)
        .fontColor($r('sys.color.font_secondary')).width('100%')
      Text(request.target.host).key('desktopTerminalLinkHost').fontWeight(FontWeight.Medium)
        .fontSize(Fs.SECONDARY).wordBreak(WordBreak.BREAK_ALL).width('100%')
      Scroll() {
        Text(request.target.href).key('desktopTerminalLinkTarget').fontSize(Fs.COMPACT).lineHeight(20)
          .fontColor($r('sys.color.font_secondary')).wordBreak(WordBreak.BREAK_ALL).width('100%')
      }.width('100%').constraintSize({ maxHeight: 160 }).scrollBar(BarState.Auto)
      .fadingEdge(true)
      Row({ space: 8 }) {
        // R13 V-20（低置信）：dialog 动作钮按 Button.module.css md 视觉：outline = 透明底 + 0.5 hairline-l3 +
        // label-primary 字 + hover interactive-bg-hover；primary = label-primary 实底 + foreground 字 + hover。
        Button($r('app.string.desktop_terminal_link_cancel'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopTerminalLinkCancel').height(36).borderRadius(Radius.M).defaultFocus(true)
          .padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary'))
          .backgroundColor(this.linkCancelHover ? $r('app.color.desktop_surface_hover') : Color.Transparent)
          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })
          .onHover((hovered: boolean): void => { this.linkCancelHover = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityText($r('app.string.desktop_terminal_link_cancel'))
          .onClick((): void => { this.dismissTerminalLink(); }).hoverEffect(HoverEffect.None)
        Button($r('app.string.desktop_terminal_link_open'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })
          .key('desktopTerminalLinkOpen').height(36).borderRadius(Radius.M)
          .padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.desktop_surface_label_primary_foreground'))
          .backgroundColor(this.linkOpenHover ? $r('app.color.desktop_approval_primary_hover') :
            $r('app.color.desktop_action_fill'))
          .onHover((hovered: boolean): void => { this.linkOpenHover = hovered; })
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .onClick((): void => { this.confirmTerminalLink(request); }).hoverEffect(HoverEffect.None)
      }.width('100%').justifyContent(FlexAlign.End)
    }.key('desktopTerminalLinkConfirmDialog').width('100%').padding(24).alignItems(HorizontalAlign.Start)
      .accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)
      .accessibilityText($r('app.string.desktop_terminal_link_title'))
      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))
  }

  private terminalLinkEscape(event: KeyEvent, request: TerminalLinkPress): boolean {
    return desktopDialogEscapeClose(event, (): void => {
      if (this.linkDialog !== request) { return; }
      this.dismissTerminalLink();
    });
  }

  private async requestTerminalLink(request: TerminalLinkPress): Promise<void> {
    if (this.linkDialog !== undefined || !this.linkOwnerCurrent(request) ||
      this.closeDialogOpening || this.closeDialogId >= 0) { return; }
    this.linkDialog = request;
    this.setTerminalLinkHover(undefined, true);
    const prompt = this.getUIContext().getPromptAction();
    try {
      const material = dialogMaterial();
      const id = await prompt.openCustomDialog({ builder: (): void => { this.TerminalLinkDialog(request); },
        width: this.dialogWidth(440), alignment: DialogAlignment.Center, cornerRadius: 28, isModal: true, autoCancel: true,
        systemMaterial: material, backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,
        onDidDisappear: (): void => {
          if (this.linkDialog === request) { this.linkDialog = undefined; this.linkDialogId = -1; }
        }
      });
      if (this.linkDialog === request && this.linkOwnerCurrent(request)) { this.linkDialogId = id; }
      else {
        if (this.linkDialog === request) { this.linkDialog = undefined; }
        prompt.closeCustomDialog(id);
      }
    } catch (_) {
      if (this.linkDialog === request) {
        this.linkDialog = undefined;
        prompt.showToast({ message: $r('app.string.desktop_terminal_dialog_unavailable') });
      }
    }
  }

  private dismissTerminalLink(): void {
    const id = this.linkDialogId;
    this.linkDialog = undefined;
    this.linkDialogId = -1;
    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }
  }

  private async confirmTerminalLink(request: TerminalLinkPress): Promise<void> {
    if (this.linkDialog !== request) { return; }
    const current = this.linkOwnerCurrent(request) &&
      sameDesktopTerminalLink(request.range, this.terminalLinkAt(request.point));
    this.dismissTerminalLink();
    if (!current) { return; }
    const href = request.target.href;
    const opened = await openExternalUrl(href);
    if (!opened && this.linkOwnerCurrent(request)) {
      this.getUIContext().getPromptAction().showToast({ message: $r('app.string.desktop_terminal_link_failed') });
    }
  }

  private bareAltPointer(point: TerminalPointer): boolean {
    return point.alt && !point.shift && !point.ctrl;
  }

  private armAltCursor(point: TerminalPointer): void {
    const client = this.client;
    const frame = this.frame;
    const terminalId = this.state?.selected;
    if (!this.bareAltPointer(point) || this.state?.writable !== true || client === undefined ||
      frame === undefined || !terminalId || this.clickCount !== 1 || this.selectionActive) { return; }
    this.altCursorPress = { client: client, terminalId: terminalId, revision: frame.linkRevision,
      epoch: frame.selection.epoch, startedAt: Date.now(), point: point };
  }

  private releaseAltCursor(point: TerminalPointer): void {
    const press = this.altCursorPress;
    this.altCursorPress = undefined;
    const frame = this.frame;
    if (press === undefined || frame === undefined || !this.bareAltPointer(point) ||
      this.state?.writable !== true || this.client !== press.client || this.state.selected !== press.terminalId ||
      this.mouseTracking() !== 'none' || this.selectionActive || frame.linkRevision !== press.revision ||
      frame.selection.epoch !== press.epoch || Date.now() - press.startedAt >= 500 ||
      this.terminalPointerDragged(press.point, point) || point.x < INSET || point.y < INSET ||
      point.x >= INSET + frame.selection.columns * this.charWidth ||
      point.y >= INSET + frame.rows.length * this.lineHeight()) { return; }
    const cell = this.hit(point.x, point.y);
    const keys = press.client.cursorKeysAt(frame, cell.row, cell.column);
    if (keys) { this.writeInput(keys); }
  }

  private terminalMouse(event: MouseEvent): void {
    if (!this.active || !this.shown) { return; }
    if (event.action === MouseAction.Move && !this.scrollbackScreenHover &&
      event.x >= 0 && event.x < this.canvasWidth && event.y >= 0 && event.y < this.canvasHeight) {
      this.scrollbackScreenHover = true;
      this.revealScrollback();
    }
    const button = this.terminalMouseButton(event.button);
    const point = this.pointer(event.x, event.y, event);
    this.linkPointer = point;
    if (event.action === MouseAction.Press && button !== NO_BUTTON) {
      this.scrollbackGridPressed = true;
      this.linkPress = undefined;
      this.altCursorPress = undefined;
      if (!point.shift && this.mouseTracking() !== 'none') {
        this.clearSelection();
        this.localButton = NO_BUTTON;
        this.reportedButton = button;
        this.lastPointer = point;
        this.focusInput();
        this.sendPointer(point, button, MOUSE_PRESS);
      } else {
        this.localButton = button;
        if (button === MOUSE_LEFT) {
          this.startMouseSelection(point);
          this.armTerminalLink(point);
          this.armAltCursor(point);
        }
      }
    } else if (event.action === MouseAction.Move) {
      const request = this.linkPress;
      if (request !== undefined && this.terminalPointerDragged(request.point, point)) { this.linkPress = undefined; }
      const alt = this.altCursorPress;
      if (alt !== undefined && this.terminalPointerDragged(alt.point, point)) { this.altCursorPress = undefined; }
      if (this.reportedButton !== NO_BUTTON) {
        this.lastPointer = point;
        this.sendPointer(point, this.reportedButton, MOUSE_MOVE);
      } else if (this.localButton === MOUSE_LEFT) {
        this.moveMouseSelection(event.x, event.y);
      } else if (this.localButton === NO_BUTTON && this.mouseTracking() === 'any') {
        this.sendPointer(point, MOUSE_HOVER, MOUSE_MOVE);
      }
    } else if (event.action === MouseAction.Release) {
      if (this.reportedButton !== NO_BUTTON && (button === this.reportedButton || button === NO_BUTTON)) {
        this.finishReportedMouse(point);
      } else if (button === this.localButton) {
        this.localButton = NO_BUTTON;
        if (button === MOUSE_LEFT) {
          this.moveMouseSelection(event.x, event.y);
          this.endSelectionDrag();
          this.releaseTerminalLink(point);
          this.releaseAltCursor(point);
        } else if (button === MOUSE_RIGHT) {
          this.openSelectionMenu(event.x, event.y);
        }
      }
      this.scrollbackGridPressed = this.reportedButton !== NO_BUTTON || this.localButton !== NO_BUTTON;
    }
    this.refreshTerminalLinkHover(true);
  }

  private terminalMousePan(event: GestureEvent): void {
    const point = event.fingerList[0];
    if (point === undefined) { return; }
    this.linkPress = undefined;
    this.altCursorPress = undefined;
    if (this.reportedButton === NO_BUTTON) {
      this.moveMouseSelection(point.localX, point.localY);
      return;
    }
    if (this.lastPointer !== undefined && (point.localX < 0 || point.localX >= this.canvasWidth ||
      point.localY < 0 || point.localY >= this.canvasHeight)) {
      const last = this.lastPointer;
      const current: TerminalPointer = { x: point.localX, y: point.localY, ctrl: last.ctrl,
        alt: last.alt, shift: last.shift };
      this.lastPointer = current;
      this.sendPointer(current, this.reportedButton, MOUSE_MOVE);
    }
  }

  private terminalWheel(event: AxisEvent, historyOnly: boolean = false): void {
    if (event.action !== AxisAction.UPDATE) { this.lastWheelDelivery = undefined; }
    if (event.action !== AxisAction.BEGIN && event.action !== AxisAction.UPDATE) { return; }
    if (!this.active || !this.shown || this.client === undefined) { return; }
    const vertical = event.getVerticalAxisValue();
    const horizontal = event.getHorizontalAxisValue();
    if (!Number.isFinite(vertical) || vertical === 0) { return; }
    const point = this.pointer(event.x, event.y, event);
    const previous = this.lastWheelDelivery;
    if (Number.isFinite(event.timestamp) && event.timestamp > 0) {
      // A physical detent can carry movement on BEGIN. Suppress only a repeated delivery of the same input.
      if (previous !== undefined && previous.timestamp === event.timestamp && previous.deviceId === event.deviceId &&
        previous.source === event.source && previous.tool === event.sourceTool && previous.vertical === vertical &&
        previous.horizontal === horizontal && previous.scrollStep === event.scrollStep &&
        previous.historyOnly === historyOnly && previous.point.x === point.x && previous.point.y === point.y &&
        previous.point.ctrl === point.ctrl && previous.point.alt === point.alt && previous.point.shift === point.shift) {
        return;
      }
      this.lastWheelDelivery = { timestamp: event.timestamp, deviceId: event.deviceId, source: event.source,
        tool: event.sourceTool, vertical: vertical, horizontal: horizontal, scrollStep: event.scrollStep,
        historyOnly: historyOnly, point: point };
    } else {
      this.lastWheelDelivery = undefined;
    }
    const discrete = event.sourceTool === SourceTool.MOUSE ||
      (event.sourceTool !== SourceTool.TOUCHPAD && (event.scrollStep ?? 0) > 0);
    const mouseStep = discrete ? Math.max(1, Math.min(40, event.scrollStep || DEFAULT_MOUSE_WHEEL_STEP)) : 0;
    this.routeTerminalWheel(vertical, horizontal, mouseStep, point, historyOnly);
  }

  private routeTerminalWheel(vertical: number, horizontal: number, mouseStep: number, point: TerminalPointer,
    historyOnly: boolean): void {
    const client = this.client;
    if (client === undefined || !this.shown || !Number.isFinite(vertical) || vertical === 0 || point.shift) { return; }
    const modes = client.mouseModes();
    const reportsMouse = modes !== undefined && modes.tracking !== 'none' && modes.tracking !== 'x10';
    const units = mouseStep > 0 ? Math.sign(vertical) * mouseStep : vertical;
    const mode = mouseStep > 0 ? 1 : 0;
    if (!historyOnly && (reportsMouse || modes?.alternateWheel === true)) {
      if (this.state?.writable !== true) { return; }
      const steps = client.wheelSteps(units, mode, this.lineHeight(), point.ctrl, point.alt, false);
      if (steps === 0) { return; }
      if (reportsMouse) {
        this.sendPointer(point, MOUSE_WHEEL, steps > 0 ? 1 : 0);
      } else {
        const prefix = client.applicationCursor() ? 'O' : '[';
        client.write(ESC + prefix + (steps > 0 ? 'B' : 'A'), false);
      }
      return;
    }
    if (Math.abs(horizontal) <= Math.abs(vertical)) {
      // A default Harmony scroll step is one 120-unit xterm mouse wheel detent.
      const historyUnits = mode === 1 ? units / DEFAULT_MOUSE_WHEEL_STEP : units;
      client.scrollHistoryWheel(historyUnits, mode, this.lineHeight(), point.alt);
    }
  }

  private openSelectionMenu(x: number, y: number): void {
    this.endSelectionDrag();
    this.selectionMenuAnchor = { x: Math.max(0, Math.min(this.canvasWidth - 1, x)),
      y: Math.max(0, Math.min(this.canvasHeight - 1, y)) };
    this.selectionMenu = true;
  }

  private selectFromTerminalMenu(id: string): void {
    this.selectionMenu = false;
    if (!this.active || !this.shown) { return; }
    const row = this.state?.terminals.find((item: DesktopTerminalRow): boolean => item.id === id);
    if (row !== undefined && this.openInNewTab?.(row) !== true) { this.client?.select(id); }
  }

  @Builder
  private TerminalRosterMenu() {
    Menu() {
      ForEach(this.state?.terminals ?? [], (row: DesktopTerminalRow): void => {
        MenuItem({ content: row.title }).key('desktopTerminalContextSession-' + row.id)
          .selectIcon(true).selected(row.id === this.state?.selected)
          .onChange((): void => { this.selectFromTerminalMenu(row.id); })
      }, (row: DesktopTerminalRow): string => row.id + ':' + row.title)
    }
  }

  @Builder
  private TerminalContextActions() {
    Menu() {
      MenuItem({ content: $r('app.string.desktop_terminal_chrome_new'), startIcon: $r('app.media.dsh_reference_menu_plus') })
        .key('desktopTerminalContextCreate').enabled(this.state?.canCreate === true)
        .onChange((): void => { this.selectionMenu = false; this.createTerminal(); })
      MenuItem({ content: $r('app.string.desktop_terminal_rename_action'), startIcon: $r('app.media.dsh_dock_edit') })
        .enabled(this.selected() !== undefined)
        .onChange((): void => { this.selectionMenu = false; this.onRename(); })
      MenuItem({ content: $r('app.string.desktop_terminal_reconnect'), startIcon: $r('app.media.dsh_browser_refresh_outline') })
        .key('desktopTerminalContextReconnect').enabled(this.selected() !== undefined)
        .onChange((): void => { this.selectionMenu = false; this.client?.reconnect(); })
      MenuItem({ content: $r('app.string.desktop_terminal_context_interrupt') }).enabled(this.state?.writable === true)
        .onChange((): void => { this.selectionMenu = false; this.writeInput('\x03'); })
      MenuItem({ content: $r('app.string.desktop_terminal_chrome_close'), startIcon: $r('app.media.dsh_dock_close') })
        .key('desktopTerminalContextClose').enabled(this.selected() !== undefined)
        .onChange((): void => { this.selectionMenu = false; this.confirmClose(); })
      MenuItem({ content: $r('app.string.desktop_terminal_context_collapse') })
        .onChange((): void => { this.selectionMenu = false; this.onHidePanel(); })
    }
  }

  @Builder
  private SelectionMenu() {
    Menu() {
      MenuItem({ content: $r('app.string.desktop_terminal_copy_selection') }).key('desktopTerminalCopySelection')
        .enabled(this.selectionActive).onChange((): void => { this.selectionMenu = false; this.copySelection(); })
      MenuItem({ content: $r('app.string.desktop_terminal_paste') }).key('desktopTerminalPaste')
        .enabled(this.state?.writable === true)
        .onChange((): void => { this.selectionMenu = false; this.pasteScreen().catch((): void => {}); })
      MenuItem({ content: $r('app.string.desktop_terminal_select_all') }).key('desktopTerminalSelectAll')
        .enabled(this.frame !== undefined).onChange((): void => {
          const frame = this.frame;
          this.selectionMenu = false;
          if (frame !== undefined) { this.selection.selectAll(frame); this.updateSelection(); }
          this.focusInput();
        })
      MenuItem({ content: $r('app.string.desktop_terminal_context_copy_screen') }).key('desktopTerminalContextCopyScreen')
        .enabled(this.frame !== undefined)
        .onChange((): void => { this.selectionMenu = false; this.copyScreen().catch((): void => {}); })
      if ((this.state?.terminals.length ?? 0) > 1) {
        MenuItem({ content: $r('app.string.desktop_terminal_context_switch'), builder: this.TerminalRosterMenu })
          .key('desktopTerminalContextSwitch')
      }
      MenuItem({ content: $r('app.string.desktop_terminal_context_actions'), builder: this.TerminalContextActions })
        .key('desktopTerminalContextActions')
    }
  }

  private writeInput(text: string): void {
    if (this.state?.writable !== true || !text) { return; }
    this.clearSelection();
    this.client?.scrollToBottom();
    this.client?.write(text);
  }

  private pasteInput(text: string): void {
    if (this.state?.writable !== true || !text) { return; }
    this.clearSelection();
    this.client?.scrollToBottom();
    this.client?.paste(text);
  }

  private handleTerminalKeyboardBack(event: KeyEvent): boolean {
    const device = event.deviceId ?? -1;
    if (event.type === KeyType.Up) { return this.keyboardBackDevices.delete(device); }
    if (event.type !== KeyType.Down) { return false; }
    if (this.keyboardBackDevices.has(device)) { return true; }
    if (!this.inputFocused || !this.keyboardObscuresTerminal()) { return false; }
    // Keep the whole press with the IME even though its window is hidden by key-up.
    this.keyboardBackDevices.add(device);
    inputMethod.getController().hideTextInput().catch((): void => {});
    return true;
  }

  private handleTerminalKey(event: KeyEvent): boolean {
    if (event.keyCode === KeyCode.KEYCODE_BACK) { return this.handleTerminalKeyboardBack(event); }
    const fontKey: boolean = desktopFontSizeStep(event) !== 0;
    if (fontKey) { event.stopPropagation(); }
    const code = event.keyCode;
    const down = event.type === KeyType.Down;
    if (code === KeyCode.KEYCODE_CTRL_LEFT || code === KeyCode.KEYCODE_CTRL_RIGHT) {
      if (code === KeyCode.KEYCODE_CTRL_LEFT) { this.ctrlLeft = down; }
      else { this.ctrlRight = down; }
      return false;
    }
    if (code === KeyCode.KEYCODE_SHIFT_LEFT || code === KeyCode.KEYCODE_SHIFT_RIGHT) {
      // The focused keyboard can report Shift even when a separate pointer omits it.
      if (code === KeyCode.KEYCODE_SHIFT_LEFT) { this.shiftLeft = down; }
      else { this.shiftRight = down; }
      return false;
    }
    if (code === KeyCode.KEYCODE_ALT_LEFT || code === KeyCode.KEYCODE_ALT_RIGHT) {
      if (code === KeyCode.KEYCODE_ALT_LEFT) { this.altLeft = down; }
      else { this.altRight = down; }
      return false;
    }
    if (this.composingInput) { return fontKey; }
    if (!down) {
      // 松键只交给页面级组合键作用域释放按住状态，不消费、不改路由：
      // 终端本来就不为 Up 写 PTY，字号保留键与其它按键的返回值保持原样。
      if (!fontKey && event.metaKey !== 1) { this.onShortcut(event); }
      return fontKey;
    }
    if (code === KeyCode.KEYCODE_MENU && this.active && this.shown && this.canvasWidth > 0 && this.canvasHeight > 0) {
      this.openSelectionMenu(INSET, INSET);
      return true;
    }
    const key: DesktopTerminalKey = {
      code: code, unicode: event.unicode ?? 0, meta: event.metaKey === 1,
      ctrl: this.ctrlLeft || this.ctrlRight || event.getModifierKeyState?.(['Ctrl']) === true,
      alt: this.altLeft || this.altRight || event.getModifierKeyState?.(['Alt']) === true,
      shift: this.shiftLeft || this.shiftRight || event.getModifierKeyState?.(['Shift']) === true
    };
    // AltGr can arrive as right Alt with Ctrl. Let the editor commit the platform's printable character.
    if (this.altRight && key.ctrl && key.unicode >= 33 && key.unicode <= 126) { return false; }
    if (!key.meta && this.onShortcut(event)) { return true; }
    if (key.ctrl && !key.alt && !key.meta) {
      if (key.shift && code === KeyCode.KEYCODE_C) { this.copySelection(); return true; }
      if (key.shift && code === KeyCode.KEYCODE_V) { this.pasteScreen().catch((): void => {}); return true; }
      // The quoted-insert / visual-block byte goes to the PTY only while writable.
      if (code === KeyCode.KEYCODE_V && this.state?.writable !== true) { return true; }
    }
    if (key.shift && (code === KeyCode.KEYCODE_PAGE_UP || code === KeyCode.KEYCODE_PAGE_DOWN)) {
      const lines = Math.max(1, (this.frame?.rows.length ?? 1) - 1);
      this.client?.scroll(code === KeyCode.KEYCODE_PAGE_UP ? -lines : lines);
      return true;
    }
    if (!this.state?.writable) { return fontKey; }
    const text = desktopTerminalKeySequence(key, this.client?.applicationCursor() === true);
    if (!text) { return fontKey; }
    this.writeInput(text);
    return true;
  }

  private observeTerminalViewport(): void {
    if (!this.shown || this.terminalViewportWindow !== undefined) { return; }
    try {
      const name = this.getUIContext().getWindowName();
      if (name === undefined) { return; }
      const owner = window.findWindow(name);
      owner.on('avoidAreaChange', this.terminalAvoidChanged);
      this.terminalViewportWindow = owner;
    } catch (_) {}
  }

  private stopTerminalViewport(): void {
    clearTimeout(this.terminalFitTimer);
    this.terminalFitTimer = -1;
    try { this.terminalViewportWindow?.off('avoidAreaChange', this.terminalAvoidChanged); } catch (_) {}
    this.terminalViewportWindow = undefined;
    this.terminalKeyboardOpen = false;
  }

  private scheduleTerminalFit(): void {
    if (!this.active || !this.shown || this.terminalFitTimer >= 0) { return; }
    this.terminalFitTimer = setTimeout((): void => {
      this.terminalFitTimer = -1;
      this.fit();
    }, 16);
  }

  private keyboardObscuresTerminal(): boolean {
    if (this.terminalKeyboardOpen) { return true; }
    try {
      // Layout can report the smaller viewport before avoidAreaChange has been delivered.
      return (this.terminalViewportWindow?.getWindowAvoidArea(window.AvoidAreaType.TYPE_KEYBOARD).bottomRect.height ?? 0) > 0;
    } catch (_) { return false; }
  }

  private fit(): void {
    if (!this.shown || this.keyboardObscuresTerminal()) { return; }
    const rightInset = this.state?.hasScrollback === false ? INSET : DESKTOP_TERMINAL_SCROLLBAR_WIDTH;
    if (!this.measured || this.canvasWidth <= INSET + rightInset || this.canvasHeight <= INSET * 2) {
      return;
    }
    this.canvas.font = 'normal normal ' + this.fontSpec();
    this.charWidth = this.canvas.measureText('M').width || this.charWidth;
    this.client?.resize(Math.max(2, Math.floor((this.canvasWidth - INSET - rightInset) / this.charWidth)),
      Math.max(1, Math.floor((this.canvasHeight - INSET * 2) / this.lineHeight())));
  }

  private resolveCanvasFontFamily(): string {
    for (const part of this.cellFontFamily.split(',')) {
      const family = part.trim();
      const generic = family.toLowerCase();
      if (CANVAS_FONT_FAMILIES.has(generic)) { return generic; }
      if (family) {
        try {
          const font = this.getUIContext().getFont().getFontByName(family);
          if (font?.postScriptName) { return font.postScriptName; }
        } catch (_) {
          // A font saved on another device may be unavailable here.
        }
      }
    }
    return 'monospace';
  }

  private fontSpec(): string { return `${this.cellFontSize}vp ${this.canvasFontFamily}`; }

  private lineHeight(): number { return this.cellFontSize + 6; }

  private applyFont(): void {
    this.scrollY = 0;
    this.fit();
    this.draw();
  }

  private applyFontFamily(): void {
    this.canvasFontFamily = this.resolveCanvasFontFamily();
    this.applyFont();
  }

  private usesDarkColors(): boolean {
    const systemDark = this.getUIContext().getHostContext()?.resourceManager.getConfigurationSync().colorMode ===
      resourceManager.ColorMode.DARK;
    return this.appearance === 'dark' || (this.appearance === 'system' && systemDark);
  }

  private updateDefaultColors(dark: boolean): void {
    this.client?.setDefaultColors(dark ? '#e1e2e5' : '#202124', dark ? '#151517' : '#ffffff');
  }

  private draw(): void {
    const dark = this.usesDarkColors();
    this.updateDefaultColors(dark);
    if (!this.measured) {
      return;
    }
    const canvas = this.canvas;
    const frame = this.frame;
    this.syncTerminalImeAnchor(frame);
    canvas.clearRect(0, 0, this.canvasWidth, this.canvasHeight);
    if (frame === undefined) {
      this.syncScrollback();
      this.setCursorPaint(undefined);
      this.paintedCells = [];
      this.paintedState = '';
      return;
    }
    const themeInk = dark ? '#e1e2e5' : '#202124';
    const themePaper = dark ? '#151517' : '#ffffff';
    const ink = frame.foregroundOverride || themeInk;
    const paper = frame.backgroundOverride || themePaper;
    this.syncScrollback(frame, ink);
    const inkRgb = Number.parseInt(ink.slice(1), 16);
    const paperRgb = Number.parseInt(paper.slice(1), 16);
    // DSH keeps the selection colors from the host theme even when OSC changes the screen defaults.
    const highlight = themeInk;
    const highlightRgb = Number.parseInt(highlight.slice(1), 16);
    const selectionTextRgb = Number.parseInt(themePaper.slice(1), 16);
    canvas.textBaseline = 'top';
    const lineHeight = this.lineHeight();
    const baseFont = this.fontSpec();
    const ranges: DesktopTerminalSelectionSpan[] = this.selectionActive ? this.selection.spans(frame) : [];
    const hoveredLink = this.hoveredLink;
    // 行级脏检查：每帧全量 fillText（120×30 ≈ 3600 cell）是端侧最贵的一步，而流式输出通常只改末几行。
    // 选区、链接悬停、主题/尺寸/滚动基点变化会改变整屏观感，一律整屏重画。
    const paintState: string = `${ink}|${paper}|${themeInk}|${highlight}|${lineHeight}|${this.charWidth}|` +
      `${this.canvasWidth}x${this.canvasHeight}|${frame.selection.viewportTop}|${frame.selection.epoch}|` +
      `${frame.rows.length}x${frame.selection.columns}`;
    const full: boolean = this.selectionActive || this.hoveredLink !== undefined || this.paintedState !== paintState;
    if (full) {
      canvas.fillStyle = paper;
      canvas.fillRect(0, 0, this.canvasWidth, this.canvasHeight);
    }
    const painted: TerminalCellPaint[][] = [];
    let rangeIndex = 0;
    for (let row = 0; row < frame.rows.length; row++) {
      const y = INSET + row * lineHeight;
      if (y >= this.canvasHeight) {
        break;
      }
      const cells = frame.rows[row];
      painted.push(cells);
      if (!full && terminalRowMatches(this.paintedCells[row], cells)) {
        continue;
      }
      if (!full) {
        canvas.clearRect(0, y, this.canvasWidth, lineHeight);
        canvas.fillStyle = paper;
        canvas.fillRect(0, y, this.canvasWidth, lineHeight);
      }
      let font: string = '';
      let foreground: string = '';
      const range = ranges[rangeIndex]?.row === row ? ranges[rangeIndex++] : undefined;
      const rowLink = hoveredLink?.row === row + frame.selection.viewportTop ? hoveredLink : undefined;
      if (range !== undefined) {
        canvas.fillStyle = highlight;
        canvas.fillRect(INSET + range.start * this.charWidth, y, (range.end - range.start) * this.charWidth, lineHeight);
        foreground = '';
      }
      for (const cell of frame.rows[row]) {
        const x = INSET + cell.column * this.charWidth;
        const width = cell.cells * this.charWidth;
        if (cell.background) {
          canvas.fillStyle = cell.background === 'foreground' ? ink : cell.background;
          canvas.fillRect(x, y, width, lineHeight);
          if (range !== undefined) {
            const start = Math.max(range.start, cell.column);
            const end = Math.min(range.end, cell.column + cell.cells);
            if (start < end) {
              canvas.fillStyle = highlight;
              canvas.fillRect(INSET + start * this.charWidth, y, (end - start) * this.charWidth, lineHeight);
            }
          }
          foreground = '';
        }
        const hovered = rowLink !== undefined && cell.column < rowLink.end && cell.column + cell.cells > rowLink.start;
        const decorated = cell.underlineStyle !== 0 || cell.overline || cell.strike || hovered;
        if (!cell.text && !decorated) { continue; }
        const selected = range !== undefined && cell.column >= range.start && cell.column < range.end;
        const backgroundRgb = selected ? highlightRgb : cell.backgroundRgb >= 0 ? cell.backgroundRgb :
          cell.background === 'foreground' ? inkRgb : paperRgb;
        // The browser's default-foreground contrast input is ink even for a default inverse cell.
        const foregroundRgb = selected ? selectionTextRgb : cell.foregroundRgb >= 0 ? cell.foregroundRgb : inkRgb;
        const contrast = this.textContrast.resolve(backgroundRgb, foregroundRgb, cell.dim, cell.glyph);
        const next = contrast || (selected ? themePaper : cell.foreground === 'background' ? paper : cell.foreground || ink);
        if (next !== foreground) {
          canvas.fillStyle = next;
          foreground = next;
        }
        // Default/palette dim styles use a half-alpha foreground only without an opaque inline color.
        const dimmed = cell.dim && !selected && !cell.foregroundIsRgb && !contrast;
        if (dimmed) { canvas.globalAlpha = 128 / 255; }
        if (cell.text) {
          const nextFont = this.fontFor(cell, baseFont);
          if (nextFont !== font) {
            canvas.font = nextFont;
            font = nextFont;
          }
          canvas.fillText(cell.text, x, y + 2);
        }
        if (decorated) { this.paintCellDecorations(canvas, cell, x, y, width, lineHeight, next, hovered); }
        if (dimmed) { canvas.globalAlpha = 1.0; }
      }
    }
    this.paintedCells = painted;
    this.paintedState = paintState;
    this.updateCursorPaint(frame, ranges, ink, paper, themeInk, highlight, lineHeight);
  }

  private syncTerminalImeAnchor(frame?: TerminalPaintFrame): void {
    const rightInset = this.state?.hasScrollback === false ? INSET : DESKTOP_TERMINAL_SCROLLBAR_WIDTH;
    const next = this.inputFocused && this.state?.writable === true && frame !== undefined ?
      terminalImeAnchor(frame.cursorColumn, frame.cursorRow, frame.selection.columns, frame.rows.length,
        this.charWidth, this.lineHeight(), this.canvasWidth, this.canvasHeight, rightInset) : undefined;
    const previous = this.imeAnchor;
    if (previous?.x === next?.x && previous?.y === next?.y && previous?.width === next?.width &&
      previous?.height === next?.height) { return; }
    this.imeAnchor = next;
  }

  private updateCursorPaint(frame: TerminalPaintFrame, ranges: DesktopTerminalSelectionSpan[],
    ink: string, paper: string, themeInk: string, highlight: string, lineHeight: number): void {
    if (!this.active || !this.shown || !frame.cursorVisible || this.state?.outcome !== undefined ||
      frame.cursorRow < 0 || frame.cursorRow >= frame.rows.length) {
      this.setCursorPaint(undefined);
      return;
    }
    const cell = frame.rows[frame.cursorRow].find((item: TerminalCellPaint): boolean =>
      frame.cursorColumn >= item.column && frame.cursorColumn < item.column + item.cells);
    const column = cell?.column ?? frame.cursorColumn;
    const selected = ranges.some((range: DesktopTerminalSelectionSpan): boolean =>
      range.row === frame.cursorRow && frame.cursorColumn >= range.start && frame.cursorColumn < range.end);
    const background = selected ? highlight : cell?.background === 'foreground' ? ink : (cell?.background || paper);
    const colors = desktopTerminalCursorColors(background, frame.cursorColor || themeInk);
    const focused = this.inputFocused && this.state?.writable === true;
    this.setCursorPaint({
      x: INSET + column * this.charWidth, y: INSET + frame.cursorRow * lineHeight,
      width: (cell?.cells ?? 1) * this.charWidth, height: lineHeight,
      style: focused ? frame.cursorStyle : 'outline', blink: focused && frame.cursorBlink,
      fill: colors.fill, accent: colors.accent, cell: cell
    });
  }

  private setCursorPaint(paint: TerminalCursorPaint | undefined): void {
    const previous = this.cursorPaint;
    this.cursorPaint = paint;
    if (paint === undefined || !paint.blink || previous?.x !== paint.x || previous?.y !== paint.y ||
      previous?.style !== paint.style || previous?.blink !== paint.blink) {
      this.resetCursorBlink();
    }
    this.paintCursor();
    this.scheduleCursorBlink();
  }

  private resetCursorBlink(): void {
    if (this.cursorBlinkTimer !== -1) { clearTimeout(this.cursorBlinkTimer); }
    this.cursorBlinkTimer = -1;
    this.cursorBlinkVisible = true;
  }

  private scheduleCursorBlink(): void {
    if (!this.cursorSurfaceReady || !this.active || !this.shown || this.cursorPaint?.blink !== true ||
      this.cursorBlinkTimer !== -1) { return; }
    this.cursorBlinkTimer = setTimeout((): void => {
      this.cursorBlinkTimer = -1;
      this.cursorBlinkVisible = !this.cursorBlinkVisible;
      this.paintCursor();
      this.scheduleCursorBlink();
    }, CURSOR_BLINK_HALF_MS);
  }

  private paintCursor(): void {
    if (!this.cursorSurfaceReady) { return; }
    const canvas = this.cursorCanvas;
    const previous = this.paintedCursor;
    if (previous !== undefined) {
      canvas.clearRect(previous.x - 1, previous.y - 1, previous.width + 2, previous.height + 2);
    }
    this.paintedCursor = undefined;
    const paint = this.cursorPaint;
    if (paint === undefined || !this.cursorBlinkVisible) { return; }
    this.paintedCursor = paint;
    canvas.fillStyle = paint.fill;
    if (paint.style === 'bar') {
      canvas.fillRect(paint.x, paint.y, 1, paint.height);
    } else if (paint.style === 'underline') {
      canvas.fillRect(paint.x, paint.y + paint.height - 1, paint.width, 1);
    } else if (paint.style === 'outline') {
      canvas.strokeStyle = paint.fill;
      canvas.strokeRect(paint.x + 0.5, paint.y + 0.5, paint.width - 1, paint.height - 1);
    } else {
      canvas.fillRect(paint.x, paint.y, paint.width, paint.height);
      const cell = paint.cell;
      if (cell !== undefined) {
        canvas.fillStyle = paint.accent;
        canvas.textBaseline = 'top';
        canvas.font = this.fontFor(cell, this.fontSpec());
        if (cell.text) { canvas.fillText(cell.text, paint.x, paint.y + 2); }
        this.paintCellDecorations(canvas, cell, paint.x, paint.y, paint.width, paint.height, paint.accent);
      }
    }
  }

  private paintCellDecorations(canvas: CanvasRenderingContext2D, cell: TerminalCellPaint, x: number, y: number,
    width: number, height: number, foreground: string, hovered: boolean = false): void {
    if (cell.overline) { canvas.fillRect(x, y + 2, width, 1); }
    if (cell.strike) { canvas.fillRect(x, y + Math.floor(height / 2), width, 1); }
    const style = cell.underlineStyle;
    if (style === 0 && !hovered) { return; }

    const baseline = y + height - 3;
    const underline = style === 0 ? '' : cell.underlineColor;
    if (underline) { canvas.fillStyle = underline; }
    if (style === 3) {
      this.paintCurlyUnderline(canvas, x, baseline, width, underline || foreground);
    } else if (style === 4 || style === 5) {
      const dash = style === 4 ? 1 : 3;
      const period = dash + 2;
      const end = x + width;
      for (let offset = INSET + Math.floor((x - INSET) / period) * period; offset < end; offset += period) {
        const start = Math.max(x, offset);
        const stop = Math.min(end, offset + dash);
        if (stop > start) { canvas.fillRect(start, baseline, stop - start, 1); }
      }
    } else {
      canvas.fillRect(x, baseline, width, 1);
      if (style === 2) { canvas.fillRect(x, baseline + 2, width, 1); }
    }
    if (underline) { canvas.fillStyle = foreground; }
  }

  private paintCurlyUnderline(canvas: CanvasRenderingContext2D, x: number, y: number, width: number, color: string): void {
    // Keep the wave phase tied to the terminal grid so neighboring cells join.
    const scale = Math.PI / 3;
    const start = x - INSET;
    canvas.strokeStyle = color;
    canvas.lineWidth = 1;
    canvas.beginPath();
    canvas.moveTo(x, y + Math.sin(start * scale));
    for (let offset = 1; offset < width; offset++) {
      canvas.lineTo(x + offset, y + Math.sin((start + offset) * scale));
    }
    canvas.lineTo(x + width, y + Math.sin((start + width) * scale));
    canvas.stroke();
  }

  private fontFor(cell: TerminalCellPaint, baseFont: string): string {
    return `${cell.italic ? 'italic' : 'normal'} ${cell.bold ? 'bold' : 'normal'} ${baseFont}`;
  }

  private syncScrollback(frame?: TerminalPaintFrame, ink: string = ''): void {
    const next = !this.active || !this.shown || frame === undefined ? undefined : desktopTerminalScrollbackGeometry(
      Math.min(this.canvasHeight - INSET * 2, frame.rows.length * this.lineHeight()), frame.rows.length,
      frame.selection.viewportTop, frame.scrollbackBottom);
    const previous = this.scrollbackGeometry;
    if (next === undefined) {
      if (previous !== undefined) { this.resetScrollback(); }
      return;
    }
    if (this.scrollbackInk !== ink) { this.scrollbackInk = ink; }
    const left = Math.max(0, this.canvasWidth - DESKTOP_TERMINAL_SCROLLBAR_WIDTH);
    if (this.scrollbackLeft !== left) { this.scrollbackLeft = left; }
    if (previous === undefined || previous.trackHeight !== next.trackHeight ||
      previous.viewportTop !== next.viewportTop || previous.maxTop !== next.maxTop ||
      previous.thumbHeight !== next.thumbHeight) {
      this.scrollbackGeometry = next;
      if (previous === undefined || previous.viewportTop !== next.viewportTop) { this.revealScrollback(); }
    }
  }

  private resetScrollback(): void {
    this.scrollbackGeometry = undefined;
    this.scrollbackDrag = undefined;
    this.scrollbackDragging = false;
    this.scrollbackHover = false;
    this.scrollbackScreenHover = false;
    this.scrollbackVisible = false;
    clearTimeout(this.scrollbackHideTimer);
    this.scrollbackHideTimer = -1;
  }

  private revealScrollback(): void {
    if (this.scrollbackGeometry === undefined) { return; }
    this.scrollbackVisible = true;
    this.delayScrollbackHide();
  }

  private delayScrollbackHide(): void {
    clearTimeout(this.scrollbackHideTimer);
    this.scrollbackHideTimer = -1;
    if (!this.scrollbackVisible || this.scrollbackScreenHover || this.scrollbackHover || this.scrollbackDragging) { return; }
    this.scrollbackHideTimer = setTimeout((): void => {
      this.scrollbackHideTimer = -1;
      this.scrollbackVisible = false;
    }, DESKTOP_TERMINAL_SCROLLBAR_HIDE_MS);
  }

  /** Hover paint eases over 100ms so the row highlight does not jump on pointer entry. */
  private hoverTransition(update: () => void): void {
    this.getUIContext().animateTo({ duration: motionDuration(100, this.getUIContext().getHostContext()), curve: curves.cubicBezierCurve(0.4, 0, 0.2, 1) }, update);
  }

  private beginScrollbackDrag(y: number): void {
    const geometry = this.scrollbackGeometry;
    if (geometry === undefined || !this.shown || this.scrollbackGridPressed) { return; }
    const drag = desktopTerminalScrollbackDrag(geometry, y);
    this.scrollbackDrag = drag;
    this.scrollbackDragging = true;
    this.delayScrollbackHide();
    if (drag.seekOnPress !== undefined) { this.client?.scrollToLine(drag.seekOnPress); }
  }

  private moveScrollbackDrag(y: number): void {
    const drag = this.scrollbackDrag;
    if (drag !== undefined && y !== drag.pointerY) {
      this.client?.scrollToLine(desktopTerminalScrollbackTop(drag.geometry, drag.thumbTop + y - drag.pointerY));
    }
  }

  private endScrollbackDrag(): void {
    this.scrollbackDrag = undefined;
    this.scrollbackDragging = false;
    this.delayScrollbackHide();
  }

  private scrollbackMouse(event: MouseEvent): void {
    if (event.action === MouseAction.Move) { this.moveScrollbackDrag(event.y); }
    if (event.button !== MouseButton.Left) { return; }
    if (event.action === MouseAction.Press) { this.beginScrollbackDrag(event.y); }
    if (event.action === MouseAction.Release) {
      this.moveScrollbackDrag(event.y);
      this.endScrollbackDrag();
    }
  }

  private scrollbackPanStart(event: GestureEvent): void {
    const point = event.fingerList[0];
    if (point === undefined || event.sourceTool === SourceTool.MOUSE || event.sourceTool === SourceTool.TOUCHPAD) { return; }
    this.beginScrollbackDrag(point.localY - event.offsetY);
    this.moveScrollbackDrag(point.localY);
  }

  private scrollbackPanMove(event: GestureEvent): void {
    const point = event.fingerList[0];
    if (point !== undefined) { this.moveScrollbackDrag(point.localY); }
  }

  private touchScrollbackTrack(event: GestureEvent): void {
    const point = event.fingerList[0];
    if (point === undefined) { return; }
    this.beginScrollbackDrag(point.localY);
    this.endScrollbackDrag();
  }

  @Builder
  private ScrollbackTrack() {
    Stack({ alignContent: Alignment.TopStart }) {
      Row().key('desktopTerminalScrollbackThumb')
        .width('100%').height(this.scrollbackGeometry?.thumbHeight ?? 0)
        .position({ x: 0, y: this.scrollbackGeometry?.thumbTop ?? 0 })
        .backgroundColor(this.scrollbackInk).opacity(this.scrollbackDragging ? 0.5 : this.scrollbackHover ? 0.4 : 0.2)
        .accessibilityText($r('app.string.desktop_terminal_scrollback_position',
          Math.round((this.scrollbackGeometry?.viewportTop ?? 0) * 100 / (this.scrollbackGeometry?.maxTop ?? 1))))
        .accessibilityLevel('yes')
        .hitTestBehavior(HitTestMode.None).hoverEffect(HoverEffect.None)
    }
    .key('desktopTerminalScrollbackTrack').accessibilityText($r('app.string.desktop_terminal_scrollback'))
    .accessibilityLevel('yes')
    .accessibilityRole(AccessibilityRoleType.SCROLL_BAR)
    .width(DESKTOP_TERMINAL_SCROLLBAR_WIDTH).height(this.scrollbackGeometry?.trackHeight ?? 0)
    .position({ x: this.scrollbackLeft, y: INSET })
    .hitTestBehavior(this.scrollbackGridPressed ? HitTestMode.None : HitTestMode.Block)
    .onHover((entered: boolean): void => {
      this.hoverTransition((): void => { this.scrollbackHover = entered; });
      this.delayScrollbackHide();
    })
    .onMouse((event: MouseEvent): void => { this.scrollbackMouse(event); })
    .onAxisEvent((event: AxisEvent): void => { this.terminalWheel(event, true); })
    .priorityGesture(GestureGroup(GestureMode.Exclusive,
      PanGesture({ direction: PanDirection.All, distance: 1 })
        .allowedTypes([SourceTool.MOUSE, SourceTool.TOUCHPAD, SourceTool.Finger, SourceTool.Pen])
        .onActionStart((event: GestureEvent): void => { this.scrollbackPanStart(event); })
        .onActionUpdate((event: GestureEvent): void => { this.scrollbackPanMove(event); })
        .onActionEnd((event: GestureEvent): void => {
          this.scrollbackPanMove(event);
          this.endScrollbackDrag();
        })
        .onActionCancel((): void => { this.endScrollbackDrag(); }),
      TapGesture().allowedTypes([SourceTool.Finger, SourceTool.Pen])
        .onAction((event: GestureEvent): void => { this.touchScrollbackTrack(event); }))).hoverEffect(HoverEffect.None)
  }

  @Builder
  private TerminalScreen() {
    Stack({ alignContent: Alignment.BottomStart }) {
      Canvas(this.canvas)
        .key('desktopNativeTerminalScreen')
        .width('100%').height('100%')
        .onReady((): void => {
          this.measured = true;
          this.fit();
          this.draw();
        })
        .onAreaChange((_previous: Area, area: Area): void => {
          this.canvasWidth = Number(area.width);
          this.canvasHeight = Number(area.height);
          this.scheduleTerminalFit();
          this.draw();
        })
        .key('desktopTerminalScreen').accessibilityText($r('app.string.desktop_terminal_screen'))
        .accessibilityDescription(this.visibleScreen)
        .accessibilitySelected(this.selectionActive)
        .onClick((event: ClickEvent): void => { this.tapTerminal(event); })
        .onMouse((event: MouseEvent): void => { this.terminalMouse(event); })
        .onHover((entered: boolean): void => {
          this.scrollbackScreenHover = entered;
          if (entered) { this.revealScrollback(); }
          else {
            this.terminalLinkMouseLeave();
            this.delayScrollbackHide();
          }
        })
        .onAxisEvent((event: AxisEvent): void => { this.terminalWheel(event); })
        .gesture(PanGesture({ direction: PanDirection.Vertical }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onActionStart((): void => { this.scrollY = 0; })
          .onActionUpdate((event: GestureEvent): void => {
            const lines = Math.trunc((this.scrollY - event.offsetY) / this.lineHeight());
            if (lines !== 0) {
              this.scrollY -= lines * this.lineHeight();
              this.client?.scroll(lines);
            }
          }))
        .parallelGesture(PanGesture({ direction: PanDirection.All, distance: 3 }).allowedTypes([SourceTool.MOUSE])
          .onActionUpdate((event: GestureEvent): void => { this.terminalMousePan(event); })
          .onActionEnd((): void => { this.resetMouse(true); })
          .onActionCancel((): void => { this.resetMouse(true); }))
        .parallelGesture(LongPressGesture({ duration: 450 }).allowedTypes([SourceTool.Finger, SourceTool.Pen])
          .onAction((event: GestureEvent): void => {
            const point = event.fingerList[0];
            if (point !== undefined) {
              const frame = this.frame;
              if (frame !== undefined && !this.selectionActive) {
                const hit = this.hit(point.localX, point.localY);
                this.selection.selectWord(frame, hit.column, hit.row);
                this.updateSelection();
              }
              this.openSelectionMenu(point.localX, point.localY);
            }
          }))
      // Cursor blink repaints the caret only, without invalidating the terminal grid.
      Canvas(this.cursorCanvas).width('100%').height('100%')
        .accessibilityLevel('no').hitTestBehavior(HitTestMode.None)
        .onReady((): void => {
          this.cursorSurfaceReady = true;
          this.paintCursor();
          this.scheduleCursorBlink();
        })
        .onDisAppear((): void => {
          this.cursorSurfaceReady = false;
          this.paintedCursor = undefined;
          this.resetCursorBlink();
        })
      if (this.imePreview && this.imeAnchor !== undefined) {
        Text(this.imePreview)
          .key('desktopTerminalImePreview')
          .fontSize(this.cellFontSize).fontFamily(this.canvasFontFamily).fontColor(HarmonyColor.ON_BRAND_TEXT)
          .backgroundColor(Color.Black)
          .height(this.imeAnchor.height).constraintSize({ maxWidth: this.imeAnchor.width })
          .position({ x: this.imeAnchor.x, y: this.imeAnchor.y })
          .maxLines(1).textOverflow({ overflow: TextOverflow.Clip })
          .clip(true).hitTestBehavior(HitTestMode.None)
      }
      ForEach([this.inputSurface], (surface: number) => {
        TextInput({ text: this.input, controller: this.inputController })
          .key(INPUT_ID)
          .id(this.inputFocusId)
          .position({ x: this.imeAnchor?.x ?? INSET, y: this.imeAnchor?.y ?? INSET })
          .width(this.imeAnchor?.width ?? 80).height(this.imeAnchor?.height ?? 30).padding(0)
          .fontSize(this.cellFontSize).fontFamily(this.canvasFontFamily)
          .opacity(0.01).backgroundColor(Color.Transparent)
          .caretColor(Color.Transparent).fontColor(Color.Transparent)
          .accessibilityText($r('app.string.desktop_terminal_input'))
          .focusable(this.shown)
          .enabled(this.state?.selected !== undefined)
          .enableKeyboardOnFocus(this.state?.writable === true)
          .hitTestBehavior(HitTestMode.None)
          .enterKeyType(EnterKeyType.Done)
          .onFocus((): void => { if (surface === this.inputSurface) { this.inputFocusChanged(true); } })
          .onBlur((): void => { if (surface === this.inputSurface) { this.inputFocusChanged(false); } })
          .onKeyPreIme((event: KeyEvent): boolean => surface === this.inputSurface && this.handleTerminalKey(event))
          .onSubmit((): void => {
            if (surface === this.inputSurface && !this.composingInput) { this.writeInput('\r'); }
          })
          .onPaste((value: string, event: PasteEvent): void => {
            event.preventDefault?.();
            if (surface === this.inputSurface) { this.pasteInput(value); }
          })
          .onChange((value: string, preview?: PreviewText): void => {
            if (surface === this.inputSurface) { this.terminalInputChanged(value, preview); }
          })
      }, (surface: number): string => surface.toString())
      Row().width(1).height(1).position(this.selectionMenuAnchor).hitTestBehavior(HitTestMode.None)
        .bindContextMenu(this.selectionMenu, this.SelectionMenu(), {
          placement: Placement.BottomLeft, borderRadius: DESKTOP_MENU_RADIUS,
          systemMaterial: desktopMenuOptions(Placement.BottomLeft).systemMaterial,
          onDisappear: (): void => { this.selectionMenu = false; }
        })
      if (this.scrollbackVisible && this.scrollbackGeometry !== undefined) {
        this.ScrollbackTrack();
      }
    }
    .width('100%').layoutWeight(1)
  }

  build() {
    Column() {
      if (this.state?.outcome === 'missing') {
        Column({ space: 16 }) {
          Image($r('app.media.dsh_terminal_missing')).width(36).height(36).accessibilityLevel('no')
          Text($r('app.string.desktop_terminal_missing')).key('desktopTerminalMissing')
            .fontSize(Fs.SECONDARY).lineHeight(22).fontColor($r('sys.color.font_secondary')).textAlign(TextAlign.Center)
            .constraintSize({ maxWidth: 320 })
          this.ReplaceTerminalButton(false)
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(24)
      } else if (this.state?.selected) {
        this.TerminalStatus()
        this.TerminalScreen()
        this.TerminalDiagnostic()
      } else {
        Column() {
          DesktopTerminalGuide({ host: this.host, sessionId: this.sessionId, origin: this.origin,
            canCreate: this.state?.canCreate === true, loading: this.state?.loading ?? true,
            busy: this.state?.busy === true, problem: this.state?.error ?? '',
            onCreate: (): void => { this.createTerminal(); }, onRetry: (): void => { this.retryTerminal(); },
            onShellCreate: (shellPath: string): void => { this.client?.create(shellPath); } })
        }
        .layoutWeight(1).width('100%').padding(8).justifyContent(FlexAlign.Center)
      }
    }
    .width('100%').height('100%').padding({ top: 8 }).backgroundColor($r('app.color.workspace_canvas'))
  }
}
