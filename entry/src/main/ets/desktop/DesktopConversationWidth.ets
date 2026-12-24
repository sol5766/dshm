const DEFAULT_MIN = 680;
const DEFAULT_MAX = 880;
const DEFAULT_RATIO = 0.64;
const DRAG_MIN = 640;
const EDGE_BUDGET = 176;
const HANDLE_GAP = 24;
const HANDLE_EDGE_CLEARANCE = 24;
const HANDLE_MAX_WIDTH = 10;

export type DesktopConversationWidthSide = 'left' | 'right';

export interface DesktopConversationWidthGeometry {
  idealWidth: number;
  renderedWidth: number;
  contentLeft: number;
  contentRight: number;
  leftHandleX: number;
  leftHandleWidth: number;
  rightHandleX: number;
  rightHandleWidth: number;
}

export interface DesktopConversationWidthDrag {
  side: DesktopConversationWidthSide;
  originX: number;
  appliedX: number;
  /** Unclamped so reversing direction takes up any pointer travel beyond a limit. */
  width: number;
}

function nonnegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Validate a persisted preference before using it. A live drag can go below zero. */
export function desktopConversationWidthPreference(raw: number): number | undefined {
  return Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

/** The WebUI width axis, before the available content box clips it. */
export function desktopConversationIdealWidth(columnWidth: number, preference?: number): number {
  const column = nonnegative(columnWidth);
  if (preference === undefined || !Number.isFinite(preference)) {
    return Math.max(DEFAULT_MIN, Math.min(column * DEFAULT_RATIO, DEFAULT_MAX));
  }
  return Math.min(Math.max(preference, DRAG_MIN), Math.max(DRAG_MIN, column - EDGE_BUDGET));
}

/** Coordinates are relative to the conversation body. contentInset is the padding on each side. */
export function desktopConversationWidthGeometry(
  columnWidth: number, preference?: number, endInset: number = 0, contentInset: number = 0
): DesktopConversationWidthGeometry {
  const column = nonnegative(columnWidth);
  const end = Math.min(column, nonnegative(endInset));
  const idealWidth = desktopConversationIdealWidth(column, preference);
  const available = Math.max(0, column - end - nonnegative(contentInset) * 2);
  const renderedWidth = Math.min(idealWidth, available);
  const contentLeft = (column - end - renderedWidth) / 2;
  const leftGutter = (column - end - idealWidth) / 2;
  const rightGutter = (column + end - idealWidth) / 2;
  const leftHandleWidth = Math.max(0, Math.min(HANDLE_MAX_WIDTH, leftGutter - HANDLE_GAP - HANDLE_EDGE_CLEARANCE));
  const rightHandleWidth = Math.max(0, Math.min(HANDLE_MAX_WIDTH, rightGutter - HANDLE_GAP - HANDLE_EDGE_CLEARANCE));
  return {
    idealWidth: idealWidth,
    renderedWidth: renderedWidth,
    contentLeft: contentLeft,
    contentRight: contentLeft + renderedWidth,
    leftHandleX: Math.max(0, leftGutter - HANDLE_GAP - leftHandleWidth),
    leftHandleWidth: leftHandleWidth,
    rightHandleX: Math.min(column, column - rightGutter + HANDLE_GAP),
    rightHandleWidth: rightHandleWidth
  };
}

export function beginDesktopConversationWidthDrag(
  columnWidth: number, preference: number | undefined, side: DesktopConversationWidthSide, pointerX: number
): DesktopConversationWidthDrag {
  return {
    side: side, originX: pointerX, appliedX: pointerX, width: desktopConversationIdealWidth(columnWidth, preference)
  };
}

export function advanceDesktopConversationWidthDrag(
  drag: DesktopConversationWidthDrag, pointerX: number, endInset: number = 0
): DesktopConversationWidthDrag {
  if (drag.appliedX === pointerX) { return drag; }
  const delta = pointerX - drag.appliedX;
  const outward = drag.side === 'right' ? delta : -delta;
  // With an end reserve only the start edge travels. The usual column grows around its center.
  const scale = endInset > 0 ? 1 : 2;
  return { side: drag.side, originX: drag.originX, appliedX: pointerX, width: drag.width + outward * scale };
}

/** Keep the saved preference on a click or canceled gesture. Canceling simply discards the drag. */
export function commitDesktopConversationWidthDrag(
  drag: DesktopConversationWidthDrag, pointerX: number, columnWidth: number, endInset: number = 0
): number | undefined {
  if (pointerX === drag.originX) { return undefined; }
  return desktopConversationIdealWidth(columnWidth, advanceDesktopConversationWidthDrag(drag, pointerX, endInset).width);
}
