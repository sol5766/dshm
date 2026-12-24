export const DESKTOP_TERMINAL_SCROLLBAR_WIDTH: number = 14;
export const DESKTOP_TERMINAL_SCROLLBAR_HIDE_MS: number = 500;
const MIN_THUMB_HEIGHT: number = 20;

export interface DesktopTerminalScrollbackGeometry {
  trackHeight: number;
  thumbHeight: number;
  thumbTop: number;
  viewportTop: number;
  maxTop: number;
}

export interface DesktopTerminalScrollbackDrag {
  geometry: DesktopTerminalScrollbackGeometry;
  pointerY: number;
  thumbTop: number;
  seekOnPress?: number;
}

/** The packaged xterm viewport uses a proportional thumb and a 20 px minimum. */
export function desktopTerminalScrollbackGeometry(trackHeight: number, rows: number, viewportTop: number,
  maxTop: number): DesktopTerminalScrollbackGeometry | undefined {
  const track = Math.round(trackHeight);
  if (track <= MIN_THUMB_HEIGHT || rows <= 0 || maxTop <= 0) { return undefined; }
  const top = Math.max(0, Math.min(maxTop, viewportTop));
  const thumb = Math.min(track - 1, Math.max(MIN_THUMB_HEIGHT, Math.floor(track * rows / (rows + maxTop))));
  return { trackHeight: track, thumbHeight: thumb, thumbTop: Math.round((track - thumb) * top / maxTop),
    viewportTop: top, maxTop: maxTop };
}

export function desktopTerminalScrollbackTop(geometry: DesktopTerminalScrollbackGeometry, thumbTop: number): number {
  const travel = geometry.trackHeight - geometry.thumbHeight;
  return Math.max(0, Math.min(geometry.maxTop, Math.round(thumbTop * geometry.maxTop / travel)));
}

export function desktopTerminalScrollbackDrag(geometry: DesktopTerminalScrollbackGeometry,
  pointerY: number): DesktopTerminalScrollbackDrag {
  if (pointerY >= geometry.thumbTop && pointerY < geometry.thumbTop + geometry.thumbHeight) {
    return { geometry: geometry, pointerY: pointerY, thumbTop: geometry.thumbTop };
  }
  const travel = geometry.trackHeight - geometry.thumbHeight;
  const centered = pointerY - geometry.thumbHeight / 2;
  const target = desktopTerminalScrollbackTop(geometry, centered);
  return { geometry: geometry, pointerY: pointerY, thumbTop: Math.round(travel * target / geometry.maxTop),
    seekOnPress: target };
}
