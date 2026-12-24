import { util } from '@kit.ArkTS';
import { DESKTOP_SOURCE_FIND_SELECTION_LIMIT } from './DesktopFileCodePreviewModel';
import { DesktopFileCodeMatch } from './DesktopFileCodePreviewModel';

const SELECT_HEADER_SIZE: number = 24;
const SELECT_MATCH_SIZE: number = 16;
const SELECT_VERSION: number = 1;
const SELECT_KIND_REPLY: number = 2;
const SELECT_FLAG_INVALID: number = 1;
const SELECT_FLAG_TRUNCATED: number = 2;
const SELECT_END_ROW_NONE: number = 0xFFFFFFFF;
const SELECT_FIELD_MAX: number = 0x7FFFFFFF;

export interface DesktopFileCodeSelectReply {
  requestId: number;
  matches: DesktopFileCodeMatch[];
  truncated: boolean;
  invalid: boolean;
  text: string;
}

function decodeSelectReply(buffer: ArrayBuffer): DesktopFileCodeSelectReply | undefined {
  if (buffer.byteLength < SELECT_HEADER_SIZE) { return undefined; }
  try {
    const view: DataView = new DataView(buffer);
    if (view.getUint8(0) !== 0x44 || view.getUint8(1) !== 0x46 ||
      view.getUint8(2) !== 0x53 || view.getUint8(3) !== 0x41) { return undefined; }
    if (view.getUint8(4) !== SELECT_VERSION || view.getUint8(5) !== SELECT_KIND_REPLY ||
      view.getUint8(7) !== 0) { return undefined; }
    const flags: number = view.getUint8(6);
    if ((flags & ~(SELECT_FLAG_INVALID | SELECT_FLAG_TRUNCATED)) !== 0) { return undefined; }
    const requestId: number = view.getFloat64(8, true);
    if (!Number.isSafeInteger(requestId) || requestId < 1) { return undefined; }
    const count: number = view.getUint32(16, true);
    const textLength: number = view.getUint32(20, true);
    if (count > DESKTOP_SOURCE_FIND_SELECTION_LIMIT) { return undefined; }
    const matchBytes: number = count * SELECT_MATCH_SIZE;
    if (SELECT_HEADER_SIZE + matchBytes + textLength !== buffer.byteLength) { return undefined; }
    const matches: DesktopFileCodeMatch[] = [];
    let offset: number = SELECT_HEADER_SIZE;
    for (let index = 0; index < count; index++) {
      const row: number = view.getUint32(offset, true);
      const start: number = view.getUint32(offset + 4, true);
      const end: number = view.getUint32(offset + 8, true);
      const endRowRaw: number = view.getUint32(offset + 12, true);
      offset += SELECT_MATCH_SIZE;
      if (row > SELECT_FIELD_MAX || start > SELECT_FIELD_MAX || end > SELECT_FIELD_MAX) {
        return undefined;
      }
      if (endRowRaw === SELECT_END_ROW_NONE) {
        if (end < start) { return undefined; }
        const match: DesktopFileCodeMatch = { row: row, start: start, end: end };
        matches.push(match);
      } else {
        if (endRowRaw > SELECT_FIELD_MAX || endRowRaw <= row) { return undefined; }
        const match: DesktopFileCodeMatch = {
          row: row, start: start, end: end, endRow: endRowRaw
        };
        matches.push(match);
      }
    }
    let text: string;
    try {
      const textBytes: Uint8Array = new Uint8Array(buffer, SELECT_HEADER_SIZE + matchBytes, textLength);
      text = util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(textBytes);
    } catch (_) {
      return undefined;
    }
    const reply: DesktopFileCodeSelectReply = {
      requestId: requestId,
      matches: matches,
      truncated: (flags & SELECT_FLAG_TRUNCATED) !== 0,
      invalid: (flags & SELECT_FLAG_INVALID) !== 0,
      text: text
    };
    return reply;
  } catch (_) {
    return undefined;
  }
}

export function decodeDesktopFileCodeSelectReply(buffer: ArrayBuffer): DesktopFileCodeSelectReply | undefined {
  return decodeSelectReply(buffer);
}

function validWireMatch(match: DesktopFileCodeMatch): boolean {
  if (!Number.isSafeInteger(match.row) || !Number.isSafeInteger(match.start) ||
    !Number.isSafeInteger(match.end) || match.row < 0 || match.start < 0 || match.end < 0 ||
    match.row > SELECT_FIELD_MAX || match.start > SELECT_FIELD_MAX || match.end > SELECT_FIELD_MAX) {
    return false;
  }
  if (match.endRow === undefined) { return match.end >= match.start; }
  return Number.isSafeInteger(match.endRow) && match.endRow > match.row &&
    match.endRow <= SELECT_FIELD_MAX;
}

export function encodeDesktopFileCodeSelectReply(requestId: number, invalid: boolean, truncated: boolean,
  rawMatches: DesktopFileCodeMatch[], rawText: string): ArrayBuffer {
  const matches: DesktopFileCodeMatch[] = invalid ? [] : rawMatches;
  if (matches.length > DESKTOP_SOURCE_FIND_SELECTION_LIMIT) {
    throw new Error('select match limit exceeded');
  }
  const cutTruncated: boolean = invalid ? false : truncated;
  const count: number = matches.length;
  const text: string = invalid ? '' : rawText;
  const textBytes: Uint8Array = new util.TextEncoder().encodeInto(text);
  const buffer: ArrayBuffer = new ArrayBuffer(SELECT_HEADER_SIZE + count * SELECT_MATCH_SIZE + textBytes.length);
  const view: DataView = new DataView(buffer);
  view.setUint8(0, 0x44);
  view.setUint8(1, 0x46);
  view.setUint8(2, 0x53);
  view.setUint8(3, 0x41);
  view.setUint8(4, SELECT_VERSION);
  view.setUint8(5, SELECT_KIND_REPLY);
  view.setUint8(6, (invalid ? SELECT_FLAG_INVALID : 0) | (cutTruncated ? SELECT_FLAG_TRUNCATED : 0));
  view.setUint8(7, 0);
  view.setFloat64(8, requestId, true);
  view.setUint32(16, count, true);
  view.setUint32(20, textBytes.length, true);
  let offset: number = SELECT_HEADER_SIZE;
  for (let index = 0; index < count; index++) {
    const item: DesktopFileCodeMatch = matches[index];
    if (!validWireMatch(item)) {
      throw new Error('invalid select match');
    }
    view.setUint32(offset, item.row, true);
    view.setUint32(offset + 4, item.start, true);
    view.setUint32(offset + 8, item.end, true);
    const endRow: number = item.endRow === undefined ? SELECT_END_ROW_NONE : item.endRow;
    view.setUint32(offset + 12, endRow, true);
    offset += SELECT_MATCH_SIZE;
  }
  if (textBytes.length > 0) {
    new Uint8Array(buffer, offset, textBytes.length).set(textBytes);
  }
  return buffer;
}
