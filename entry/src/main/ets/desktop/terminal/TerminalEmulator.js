let selectionEpoch = 0;

export async function loadTerminalEmulator() {
  const { Terminal } = await import('./xterm-headless.js');
  return (cols, rows, scrollback, onReply, onMouseReport) =>
    new TerminalEmulator(Terminal, cols, rows, scrollback, onReply, onMouseReport);
}

// DEFAULT_ANSI_COLORS in the bundled sidebar terminal's browser xterm chunk.
const ANSI = [
  0x2e3436, 0xcc0000, 0x4e9a06, 0xc4a000, 0x3465a4, 0x75507b, 0x06989a, 0xd3d7cf,
  0x555753, 0xef2929, 0x8ae234, 0xfce94f, 0x729fcf, 0xad7fa8, 0x34e2e2, 0xeeeeec,
];
const CUBE = [0, 95, 135, 175, 215, 255];
const TRUECOLOR = 3 << 24;
const FOREGROUND = 256;
const BACKGROUND = 257;
const CURSOR = 258;
const HEX_COLOR = /^#[\da-f]{6}$/i;

function rgb(value) {
  return '#' + value.toString(16).padStart(6, '0');
}

function paletteRgb(index) {
  if (index < ANSI.length) return ANSI[index];
  if (index >= 232) {
    const shade = 8 + (index - 232) * 10;
    return shade * 0x010101;
  }
  const cube = index - 16;
  return CUBE[Math.floor(cube / 36)] * 0x010000 + CUBE[Math.floor(cube / 6) % 6] * 0x0100 + CUBE[cube % 6];
}

function paintColor(value) {
  return { css: rgb(value), packed: value };
}

const PALETTE = Array.from({ length: 256 }, (_entry, index) => paintColor(paletteRgb(index)));

function colors(cell, overrides) {
  const inverse = cell.isInverse();
  const foregroundMode = inverse ? cell.getBgColorMode() : cell.getFgColorMode();
  const backgroundMode = inverse ? cell.getFgColorMode() : cell.getBgColorMode();
  const foregroundIsRgb = foregroundMode === TRUECOLOR;
  const backgroundIsRgb = backgroundMode === TRUECOLOR;
  let foregroundValue = inverse ? cell.getBgColor() : cell.getFgColor();
  const backgroundValue = inverse ? cell.getFgColor() : cell.getBgColor();
  const foregroundIndexed = foregroundMode !== 0 && !foregroundIsRgb;
  if (foregroundIndexed && foregroundValue < 8 && cell.isBold()) {
    // The browser promotes the final foreground index, after swapping inverse attributes.
    foregroundValue += 8;
  }
  const foregroundEntry = foregroundIndexed ? overrides.get(foregroundValue) ?? PALETTE[foregroundValue] : undefined;
  const backgroundEntry = backgroundMode !== 0 && !backgroundIsRgb ?
    overrides.get(backgroundValue) ?? PALETTE[backgroundValue] : undefined;
  const foreground = foregroundIsRgb ? rgb(foregroundValue) : foregroundEntry?.css ?? (inverse ? 'background' : '');
  const background = backgroundIsRgb ? rgb(backgroundValue) : backgroundEntry?.css ?? (inverse ? 'foreground' : '');
  return [foreground, background, foregroundIsRgb ? foregroundValue : foregroundEntry?.packed ?? -1,
    backgroundIsRgb ? backgroundValue : backgroundEntry?.packed ?? -1, foregroundIsRgb];
}

function underlineColor(cell, overrides) {
  if (cell.isUnderlineColorDefault()) return '';
  let value = cell.getUnderlineColor();
  if (cell.isUnderlineColorRGB()) return rgb(value);
  if (value < 8 && cell.isBold()) value += 8;
  return (overrides.get(value) ?? PALETTE[value])?.css ?? '';
}

function reportOscColor(index, color) {
  const command = index < FOREGROUND ? '4;' + index : String(10 + index - FOREGROUND);
  const channels = [color.slice(1, 3), color.slice(3, 5), color.slice(5, 7)];
  return '\x1b]' + command + ';rgb:' + channels.map(channel => channel + channel).join('/') + '\x1b\\';
}

function repeatCursorKey(direction, count, application) {
  return ('\x1b' + (application ? 'O' : '[') + direction).repeat(Math.max(0, Math.floor(count)));
}

function continuationRows(buffer, row, rows) {
  let count = 0;
  while (row >= 0 && row < rows && buffer.lines.get(row)?.isWrapped) {
    count++;
    row--;
  }
  return count;
}

function verticalCursorSteps(buffer, fromRow, toRow, rows) {
  const from = fromRow - continuationRows(buffer, fromRow, rows);
  const to = toRow - continuationRows(buffer, toRow, rows);
  const distance = Math.abs(from - to);
  const direction = fromRow > toRow ? -1 : 1;
  let count = distance;
  for (let step = 0; step < distance; step++) {
    if (buffer.lines.get(from + direction * step)?.isWrapped) count--;
  }
  return count;
}

function cursorTextDistance(buffer, cols, fromColumn, fromRow, toColumn, toRow, forward) {
  let column = fromColumn;
  let row = fromRow;
  let start = fromColumn;
  let distance = 0;
  const step = forward ? 1 : -1;
  while ((column !== toColumn || row !== toRow) && row >= 0 && row < buffer.lines.length) {
    column += step;
    if (forward && column >= cols) {
      distance += buffer.translateBufferLineToString(row, false, start, column).length;
      row++;
      start = column = 0;
    } else if (!forward && column < 0) {
      distance += buffer.translateBufferLineToString(row, false, 0, start + 1).length;
      row--;
      start = column = cols - 1;
    }
  }
  return distance + buffer.translateBufferLineToString(row, false, start, column).length;
}

function cursorMoveKeys(buffer, cols, rows, column, row, application) {
  const fromColumn = buffer.x;
  const fromRow = buffer.y;
  if (buffer.hasScrollback) {
    const from = fromRow * cols + fromColumn;
    const to = row * cols + column;
    return repeatCursorKey(from > to ? 'D' : 'C', Math.abs(from - to), application);
  }

  // Alternate-screen xterm first walks logical rows, then counts text cells
  // across the wrapped rows. Keep the packaged xterm's direction heuristic.
  const vertical = verticalCursorSteps(buffer, fromRow, row, rows);
  const firstTargetRow = row - continuationRows(buffer, row, rows);
  const returnLeft = vertical > 0 ? cursorTextDistance(buffer, cols, fromColumn, fromRow,
    fromColumn, fromRow - continuationRows(buffer, fromRow, rows), false) : 0;
  const horizontalStart = vertical > 0 ? firstTargetRow : fromRow;
  const directionStart = verticalCursorSteps(buffer, column, row, rows) > 0 ? firstTargetRow : fromRow;
  const forward = fromColumn < column && directionStart <= row || fromColumn >= column && directionStart < row;
  const horizontal = cursorTextDistance(buffer, cols, fromColumn, horizontalStart, column, row, forward);
  return repeatCursorKey('D', returnLeft, application) +
    repeatCursorKey(fromRow > row ? 'A' : 'B', vertical, application) +
    repeatCursorKey(forward ? 'C' : 'D', horizontal, application);
}

class TerminalEmulator {
  constructor(Terminal, cols, rows, scrollback, onReply, onMouseReport) {
    this.terminal = new Terminal({ cols, rows, scrollback, cursorBlink: true, allowProposedApi: true });
    // Headless xterm uses the same mouse service as the browser but exposes no DOM event adapter.
    this.mouseService = this.terminal._core.coreMouseService;
    this.reportingMouse = undefined;
    this.partialWheel = 0;
    this.historyWheel = undefined;
    this.focused = false;
    this.replaying = false;
    this.reportFocus = () => onReply(this.focused ? '\x1b[I' : '\x1b[O');
    // Browser xterm also answers the parser's immediate focus request on DECSET 1004.
    this.terminal._core._inputHandler.onRequestSendFocus(() => { if (!this.replaying) this.reportFocus(); });
    this.terminal.onData(data => {
      if (this.reportingMouse) onMouseReport?.(data, false,
        this.reportingMouse.button < 4 && this.reportingMouse.action === 1);
      else if (!this.replaying) onReply(data);
    });
    this.terminal.onBinary(data => {
      if (this.reportingMouse) onMouseReport?.(data, true,
        this.reportingMouse.button < 4 && this.reportingMouse.action === 1);
    });
    this.selectionEpoch = ++selectionEpoch;
    this.selectionActive = true;
    this.linkRevision = 0;
    this.pendingWrites = 0;
    this.terminal.buffer.onBufferChange(() => {
      this.selectionEpoch = ++selectionEpoch;
      this.historyWheel = undefined;
    });
    this.terminal.parser.registerEscHandler({ final: 'c' }, () => {
      this.partialWheel = 0;
      this.historyWheel = undefined;
      return false;
    });
    this.colorOverrides = new Map();
    this.defaultForeground = '#202124';
    this.defaultBackground = '#ffffff';
    this.terminal._core._inputHandler.onColor(changes => {
      for (const change of changes) {
        if (change.type === 2 && change.index === undefined) {
          // OSC 104 without parameters resets ANSI entries, leaving OSC 10/11/12 alone.
          for (const index of this.colorOverrides.keys()) {
            if (index < FOREGROUND) this.colorOverrides.delete(index);
          }
          continue;
        }
        const index = change.index;
        if (!Number.isInteger(index) || index < 0 || index > CURSOR) continue;
        if (change.type === 0 && !this.replaying) {
          onReply(reportOscColor(index, this.colorAt(index)));
        } else if (change.type === 1) {
          const [red, green, blue] = change.color;
          this.colorOverrides.set(index, paintColor(red * 0x10000 + green * 0x100 + blue));
        } else if (change.type === 2) {
          this.colorOverrides.delete(index);
        }
      }
    });
  }

  colorAt(index) {
    return this.colorOverrides.get(index)?.css ??
      (index < FOREGROUND ? PALETTE[index].css : index === BACKGROUND ? this.defaultBackground : this.defaultForeground);
  }

  setDefaultColors(foreground, background) {
    if (HEX_COLOR.test(foreground)) this.defaultForeground = foreground.toLowerCase();
    if (HEX_COLOR.test(background)) this.defaultBackground = background.toLowerCase();
  }

  readColorOverrides() {
    return new Map(Array.from(this.colorOverrides, ([index, color]) => [index, color.css]));
  }

  restoreColorOverrides(overrides) {
    this.colorOverrides.clear();
    for (const [index, value] of overrides) {
      this.colorOverrides.set(index, paintColor(Number.parseInt(value.slice(1), 16)));
    }
  }

  write(data, done, initialReplay = false) {
    // Parse the snapshot into the screen, but do not turn its restored state into PTY input.
    if (initialReplay) this.replaying = true;
    this.pendingWrites++;
    this.terminal.write(data, () => {
      this.pendingWrites--;
      this.linkRevision++;
      if (initialReplay) this.replaying = false;
      if (this.historyWheel !== undefined) {
        const buffer = this.terminal.buffer.active;
        if (buffer.baseY === 0 || buffer.viewportY !== this.historyWheel.row) this.historyWheel = undefined;
      }
      // xterm only registers stable markers on its normal buffer.
      if (this.terminal.buffer.active.type === 'alternate') this.selectionEpoch = ++selectionEpoch;
      done();
    });
  }

  resize(cols, rows) {
    if (cols !== this.terminal.cols || rows !== this.terminal.rows) {
      this.linkRevision++;
      this.historyWheel = undefined;
    }
    if (cols !== this.terminal.cols ||
        (rows !== this.terminal.rows && this.terminal.buffer.active.type === 'alternate')) {
      this.selectionEpoch = ++selectionEpoch;
    }
    this.terminal.resize(cols, rows);
  }

  scroll(lines) {
    this.historyWheel = undefined;
    this.terminal.scrollLines(lines);
  }

  scrollToLine(line) {
    this.historyWheel = undefined;
    const buffer = this.terminal.buffer.active;
    const top = Math.max(0, Math.min(buffer.baseY, Math.round(line)));
    if (!Number.isFinite(top) || top === buffer.viewportY) return false;
    this.terminal.scrollToLine(top);
    return true;
  }

  scrollToBottom() {
    this.historyWheel = undefined;
    const buffer = this.terminal.buffer.active;
    if (buffer.viewportY === buffer.baseY) return false;
    this.terminal.scrollToBottom();
    return true;
  }

  viewportTop() { return this.terminal.buffer.active.viewportY; }

  isApplicationCursor() {
    return this.terminal.modes.applicationCursorKeysMode;
  }

  setFocused(focused) {
    if (this.focused === focused) return;
    this.focused = focused;
    if (this.terminal.modes.sendFocusMode) this.reportFocus();
  }

  mouseModes() {
    const encoding = this.mouseService.activeEncoding;
    return {
      tracking: this.terminal.modes.mouseTrackingMode,
      encoding: encoding === 'SGR' ? 'sgr' : encoding === 'SGR_PIXELS' ? 'sgr-pixels' : 'default',
      alternateWheel: !this.terminal._core.buffer.hasScrollback,
    };
  }

  mouse(event) {
    if (!Number.isInteger(event.column) || !Number.isInteger(event.row) ||
        !Number.isFinite(event.x) || !Number.isFinite(event.y) ||
        !Number.isInteger(event.button) || event.button < 0 || event.button > 4 ||
        ![0, 1, 2, 3, 32].includes(event.action)) return false;
    const reporting = this.reportingMouse;
    this.reportingMouse = event;
    try {
      return this.mouseService.triggerMouseEvent({
        col: event.column,
        row: event.row,
        x: Math.max(0, Math.floor(event.x)),
        y: Math.max(0, Math.floor(event.y)),
        button: event.button,
        action: event.action,
        ctrl: event.ctrl === true,
        alt: event.alt === true,
        shift: event.shift === true,
      });
    } finally {
      this.reportingMouse = reporting;
    }
  }

  wheelSteps(deltaY, deltaMode, lineHeight, ctrl, alt, shift) {
    if (!Number.isFinite(deltaY) || deltaY === 0 || shift) return 0;
    const options = this.terminal.options;
    const amount = deltaY * options.scrollSensitivity * (ctrl || alt ? options.fastScrollSensitivity : 1);
    if (deltaMode === 1) return amount;
    if (deltaMode === 2) return amount * this.terminal.rows;
    if (deltaMode !== 0 || !Number.isFinite(lineHeight) || lineHeight <= 0) return 0;
    // Mirror consumeWheelEvent without its DOM WheelEvent constants in this headless runtime.
    this.partialWheel += (amount / lineHeight) * (Math.abs(deltaY) < 50 ? 0.3 : 1);
    const steps = Math.trunc(this.partialWheel);
    this.partialWheel %= 1;
    return steps;
  }

  scrollHistoryWheel(deltaY, deltaMode, lineHeight, alt) {
    const buffer = this.terminal.buffer.active;
    if (buffer.baseY === 0 || (deltaMode !== 0 && deltaMode !== 1) || !Number.isFinite(deltaY) || deltaY === 0 ||
        !Number.isFinite(lineHeight) || lineHeight <= 0) return false;

    // The bundled browser viewport scales StandardWheelEvent units by 50 CSS px.
    // Retain that pixel position separately from the row displayed by the headless buffer.
    const options = this.terminal.options;
    const normalized = deltaMode === 1 ? deltaY : deltaY / 40;
    const delta = normalized * 50 * options.scrollSensitivity * (alt ? options.fastScrollSensitivity : 1);
    const previous = this.historyWheel;
    const start = previous?.row === buffer.viewportY && previous.lineHeight === lineHeight ?
      previous.offset : buffer.viewportY * lineHeight;
    const offset = Math.max(0, Math.min(buffer.baseY * lineHeight, start + Math.sign(delta) * Math.ceil(Math.abs(delta))));
    const row = Math.round(offset / lineHeight);
    const changed = row !== buffer.viewportY;
    if (changed) this.terminal.scrollToLine(row);
    this.historyWheel = { row, lineHeight, offset };
    return changed;
  }

  paste(value) {
    const input = value.replace(/\r?\n/g, '\r');
    return this.terminal.modes.bracketedPasteMode ? '\x1b[200~' + input + '\x1b[201~' : input;
  }

  visibleText() {
    const buffer = this.terminal.buffer.active;
    const lines = [];
    for (let y = 0; y < this.terminal.rows; y++) {
      lines.push(buffer.getLine(buffer.viewportY + y)?.translateToString(true) ?? '');
    }
    return lines.join('\n').trimEnd();
  }

  cursorKeysAt(row, column, revision, epoch) {
    if (this.pendingWrites || revision !== this.linkRevision || epoch !== this.selectionEpoch ||
      !Number.isInteger(row) || row < 0 || row >= this.terminal.rows ||
      !Number.isInteger(column) || column < 0 || column >= this.terminal.cols) return '';
    const buffer = this.terminal._core._bufferService.buffer;
    if (buffer.ydisp !== buffer.ybase) return '';
    return cursorMoveKeys(buffer, this.terminal.cols, this.terminal.rows, column, row, this.isApplicationCursor());
  }

  linkAt(screenRow, column, viewportTop, revision, epoch) {
    const terminal = this.terminal;
    const buffer = terminal.buffer.active;
    if (!this.selectionActive || this.pendingWrites || epoch !== this.selectionEpoch ||
        revision !== this.linkRevision || viewportTop !== buffer.viewportY ||
        screenRow < 0 || screenRow >= terminal.rows || column < 0 || column >= terminal.cols) return undefined;
    const row = viewportTop + screenRow;
    const line = terminal._core.buffer.lines.get(row);
    if (!line) return undefined;
    const cell = buffer.getNullCell();
    let start = -1;
    let id = 0;
    const end = line.getTrimmedLength();
    for (let index = 0; index < end; index++) {
      if (start < 0 && !line.hasContent(index)) continue;
      line.loadCell(index, cell);
      const nextId = cell.hasExtendedAttrs() ? cell.extended.urlId : 0;
      if (start < 0 && nextId) {
        start = index;
        id = nextId;
        continue;
      }
      const changed = start >= 0 && id !== nextId;
      if (changed || (start >= 0 && index === end - 1)) {
        // Match the delivered OSC provider's one-physical-row range and trimmed boundary.
        const stop = changed ? index : index + 1;
        if (column >= start && column < stop) {
          const uri = terminal._core._oscLinkService.getLinkData(id)?.uri;
          return uri ? { uri, row, start, end: stop } : undefined;
        }
        start = nextId ? index : -1;
        id = nextId;
      }
    }
    return undefined;
  }

  frame() {
    const terminal = this.terminal;
    const cursor = terminal._core.coreService;
    const buffer = terminal.buffer.active;
    const cell = buffer.getNullCell();
    const lines = terminal._core.buffer.lines;
    let lastForeground;
    let lastBackground;
    let paintColors;
    const rows = [];
    for (let y = 0; y < terminal.rows; y++) {
      const line = lines.get(buffer.viewportY + y);
      const runs = [];
      if (line) {
        const columns = Math.min(terminal.cols, line.length);
        for (let column = 0; column < columns; column++) {
          // An untouched cell already inherits the canvas background.
          if (!line.hasContent(column) && line.getFg(column) === 0 && line.getBg(column) === 0) continue;
          line.loadCell(column, cell);
          const width = cell.getWidth();
          if (width === 0) continue;
          const text = cell.isInvisible() ? '' : cell.getChars();
          const underlineStyle = cell.getUnderlineStyle() || (cell.isUnderline() ? 1 : 0);
          const overline = cell.isOverline() !== 0;
          const strike = cell.isStrikethrough() !== 0;
          // Untouched cells inherit the canvas background. Inverse, colored and decorated blanks still paint.
          if (!text && !underlineStyle && !overline && !strike && !cell.isInverse() && cell.isBgDefault()) continue;
          // The packed foreground and background contain all the inputs used by colors().
          // Keep the reuse within this frame because OSC commands can change the palette.
          if (cell.fg !== lastForeground || cell.bg !== lastBackground) {
            lastForeground = cell.fg;
            lastBackground = cell.bg;
            paintColors = colors(cell, this.colorOverrides);
          }
          const [foreground, background, foregroundRgb, backgroundRgb, foregroundIsRgb] = paintColors;
          runs.push({ column, cells: width, text, foreground, background, foregroundRgb, backgroundRgb,
            foregroundIsRgb, glyph: cell.getCode(), underlineStyle, overline, strike,
            underlineColor: underlineStyle ? underlineColor(cell, this.colorOverrides) : '',
            bold: cell.isBold() !== 0, italic: cell.isItalic() !== 0, dim: cell.isDim() !== 0 });
        }
      }
      rows.push(runs);
    }
    return {
      rows,
      cursorColumn: Math.min(terminal.cols - 1, buffer.cursorX),
      cursorRow: buffer.baseY - buffer.viewportY + buffer.cursorY,
      cursorVisible: !cursor.isCursorHidden && buffer.viewportY === buffer.baseY,
      cursorStyle: cursor.decPrivateModes.cursorStyle ?? terminal.options.cursorStyle,
      cursorBlink: cursor.decPrivateModes.cursorBlink ?? terminal.options.cursorBlink,
      foregroundOverride: this.colorOverrides.get(FOREGROUND)?.css ?? '',
      backgroundOverride: this.colorOverrides.get(BACKGROUND)?.css ?? '',
      cursorColor: this.colorOverrides.get(CURSOR)?.css ?? '',
      linkRevision: this.linkRevision,
      scrollbackBottom: buffer.baseY,
      selection: this.selectionBuffer(buffer),
    };
  }

  selectionBuffer(buffer) {
    const terminal = this.terminal;
    const epoch = this.selectionEpoch;
    const current = () => this.selectionActive && this.selectionEpoch === epoch;
    const scratch = buffer.getNullCell();
    return {
      epoch,
      columns: terminal.cols,
      viewportTop: buffer.viewportY,
      length: buffer.length,
      lineAt(row) {
        if (!current() || row < 0 || row >= buffer.length) return undefined;
        const line = buffer.getLine(row);
        if (!line) return undefined;
        return {
          wrapped: line.isWrapped,
          cellAt(column) {
            const cell = line.getCell(column, scratch);
            return cell ? { width: cell.getWidth(), text: cell.getChars() } : undefined;
          },
          text(start, end) {
            return line.translateToString(true, start, end);
          },
        };
      },
      markerAt(row) {
        if (!current() || !Number.isInteger(row) || row < 0 || row >= buffer.length) return undefined;
        if (buffer.type === 'normal') return terminal.registerMarker(row - buffer.baseY - buffer.cursorY);
        let disposed = false;
        return {
          get line() { return disposed || !current() ? -1 : row; },
          get isDisposed() { return disposed || !current(); },
          dispose() { disposed = true; },
        };
      },
    };
  }

  dispose() {
    this.selectionActive = false;
    this.terminal.dispose();
  }
}
