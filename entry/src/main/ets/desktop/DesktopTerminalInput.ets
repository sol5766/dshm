export interface DesktopTerminalInput {
  type: 'write' | 'resize';
  sequence: number;
  payload: Record<string, Object>;
  inputBytes: number;
  frameBytes: number;
  focusOut: boolean;
}

export const DESKTOP_TERMINAL_FOCUS_OUT: string = '\x1b[O';

function codePointBytes(code: number): number {
  return code > 0xFFFF ? 4 : code > 0x7FF ? 3 : code > 0x7F ? 2 : 1;
}

export function desktopTerminalUtf8Bytes(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length;) {
    const code = text.codePointAt(index) ?? 0;
    bytes += codePointBytes(code);
    index += code > 0xFFFF ? 2 : 1;
  }
  return bytes;
}

function jsonStringCodePointBytes(code: number, raw: number): number {
  if (code === 34 || code === 92 || code === 8 || code === 9 || code === 10 || code === 12 || code === 13) {
    return 2;
  }
  // JSON encodes remaining controls and unpaired UTF-16 surrogates as \uXXXX.
  return code < 32 || (code >= 0xD800 && code <= 0xDFFF) ? 6 : raw;
}

function frameBytes(payload: Record<string, Object>, overhead: number): number {
  return desktopTerminalUtf8Bytes(JSON.stringify(payload)) + overhead;
}

function writePayload(sequence: number, data: string, typed: boolean): Record<string, Object> {
  const payload: Record<string, Object> = { 'type': 'write', 'sequence': sequence, 'data': data };
  if (typed) { payload['typed'] = true; }
  return payload;
}

export function desktopTerminalWriteInput(sequence: number, data: string, typed: boolean,
  overhead: number): DesktopTerminalInput {
  const payload = writePayload(sequence, data, typed);
  return { type: 'write', sequence: sequence, payload: payload, inputBytes: desktopTerminalUtf8Bytes(data),
    frameBytes: frameBytes(payload, overhead), focusOut: !typed && data === DESKTOP_TERMINAL_FOCUS_OUT };
}

export function desktopTerminalResizeInput(sequence: number, cols: number, rows: number,
  overhead: number): DesktopTerminalInput {
  const payload: Record<string, Object> = { 'type': 'resize', 'sequence': sequence, 'cols': cols, 'rows': rows };
  return { type: 'resize', sequence: sequence, payload: payload, inputBytes: 0,
    frameBytes: frameBytes(payload, overhead), focusOut: false };
}

export function desktopTerminalInputChunks(text: string, typed: boolean, firstSequence: number,
  maxInput: number, maxFrame: number, overhead: number): DesktopTerminalInput[] | undefined {
  const chunks: DesktopTerminalInput[] = [];
  let from = 0;
  while (from < text.length) {
    const sequence = firstSequence + chunks.length;
    const available = maxFrame - frameBytes(writePayload(sequence, '', typed), overhead);
    let end = from;
    let inputBytes = 0;
    let encoded = 0;
    while (end < text.length) {
      const code = text.codePointAt(end) ?? 0;
      const raw = codePointBytes(code);
      const cost = jsonStringCodePointBytes(code, raw);
      if (inputBytes + raw > maxInput || encoded + cost > available) { break; }
      inputBytes += raw;
      encoded += cost;
      end += code > 0xFFFF ? 2 : 1;
    }
    if (end === from) { return undefined; }
    chunks.push(desktopTerminalWriteInput(sequence, text.slice(from, end), typed, overhead));
    from = end;
  }
  return chunks;
}
