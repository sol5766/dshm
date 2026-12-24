export interface TerminalCellPaint {
  column: number;
  cells: number;
  text: string;
  foreground: string;
  background: string;
  /** Packed RGB, or -1 when the renderer should use the terminal default. */
  foregroundRgb: number;
  backgroundRgb: number;
  foregroundIsRgb: boolean;
  glyph: number;
  bold: boolean;
  italic: boolean;
  dim: boolean;
  /** SGR underline style from xterm: none, single, double, curly, dotted or dashed. */
  underlineStyle: number;
  /** Independent SGR underline color, or empty to use the rendered foreground. */
  underlineColor: string;
  overline: boolean;
  strike: boolean;
}

export interface TerminalPaintFrame {
  rows: TerminalCellPaint[][];
  cursorColumn: number;
  cursorRow: number;
  cursorVisible: boolean;
  cursorStyle: TerminalCursorStyle;
  cursorBlink: boolean;
  foregroundOverride: string;
  backgroundOverride: string;
  cursorColor: string;
  linkRevision: number;
  scrollbackBottom: number;
  selection: TerminalSelectionBuffer;
}

/** Absolute buffer row and zero-based, half-open columns. */
export interface TerminalLinkRange {
  uri: string;
  row: number;
  start: number;
  end: number;
}

export type TerminalCursorStyle = 'block' | 'underline' | 'bar';

export interface TerminalSelectionMarker {
  readonly line: number;
  readonly isDisposed: boolean;
  dispose(): void;
}

export interface TerminalSelectionCell {
  width: number;
  text: string;
}

export interface TerminalSelectionLine {
  wrapped: boolean;
  cellAt(column: number): TerminalSelectionCell | undefined;
  text(start: number, end: number): string;
}

export interface TerminalSelectionBuffer {
  epoch: number;
  columns: number;
  viewportTop: number;
  length: number;
  lineAt(row: number): TerminalSelectionLine | undefined;
  markerAt(row: number): TerminalSelectionMarker | undefined;
}

export type TerminalMouseTracking = 'none' | 'x10' | 'vt200' | 'drag' | 'any';
export type TerminalMouseEncoding = 'default' | 'sgr' | 'sgr-pixels';

export interface TerminalMouseModes {
  tracking: TerminalMouseTracking;
  encoding: TerminalMouseEncoding;
  alternateWheel: boolean;
}

export interface TerminalMouseInput {
  /** Zero-based cells and pixels from the visible terminal content origin. */
  column: number;
  row: number;
  x: number;
  y: number;
  /** Left 0, middle 1, right 2, no button 3, wheel 4. */
  button: number;
  /** Release 0, press 1, move 32. Wheel up 0, down 1, left 2, right 3. */
  action: number;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

export interface TerminalEmulator {
  write(text: string, done: () => void, initialReplay?: boolean): void;
  setDefaultColors(foreground: string, background: string): void;
  readColorOverrides(): Map<number, string>;
  restoreColorOverrides(overrides: Map<number, string>): void;
  resize(cols: number, rows: number): void;
  scroll(lines: number): void;
  scrollToLine(line: number): boolean;
  scrollToBottom(): boolean;
  viewportTop(): number;
  isApplicationCursor(): boolean;
  setFocused(focused: boolean): void;
  mouseModes(): TerminalMouseModes;
  mouse(event: TerminalMouseInput): boolean;
  /** Signed wheel units. Delta mode 0 is pixels, 1 is lines, 2 is pages. */
  wheelSteps(deltaY: number, deltaMode: number, lineHeight: number, ctrl: boolean, alt: boolean, shift: boolean): number;
  /** Local history wheel. Delta mode 0 is pixels, 1 is normalized mouse wheel units. */
  scrollHistoryWheel(deltaY: number, deltaMode: number, lineHeight: number, alt: boolean): boolean;
  paste(text: string): string;
  visibleText(): string;
  cursorKeysAt(row: number, column: number, revision: number, epoch: number): string;
  linkAt(screenRow: number, column: number, viewportTop: number, revision: number,
    epoch: number): TerminalLinkRange | undefined;
  frame(): TerminalPaintFrame;
  dispose(): void;
}

export type TerminalEmulatorFactory =
  (cols: number, rows: number, scrollback: number, onReply: (text: string) => void,
    onMouseReport?: (data: string, binary: boolean, pressed: boolean) => void) => TerminalEmulator;
export function loadTerminalEmulator(): Promise<TerminalEmulatorFactory>;
