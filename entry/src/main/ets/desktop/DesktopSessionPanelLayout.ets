const PANEL_OFFSET: number = 8;
const PANEL_CLEARANCE: number = 40;
const PANEL_MIN_WIDTH: number = 300;
const PANEL_MAX_WIDTH: number = 360;
const PANEL_RESERVE: number = PANEL_OFFSET + PANEL_CLEARANCE + PANEL_MIN_WIDTH;
const PANEL_CONTENT_CLEARANCE: number = 32;
const PANEL_OVERLAY_MAX: number = 280;

export interface DesktopSessionPanelLayout {
  dockable: boolean;
  endInset: number;
  dockedWidth: number;
  overlayWidth: number;
}

export function desktopSessionPanelLayout(columnWidth: number, contentWidth: number): DesktopSessionPanelLayout {
  const room = Math.max(0, columnWidth - contentWidth);
  const dockable = columnWidth > 0 && room >= PANEL_RESERVE + PANEL_CONTENT_CLEARANCE;
  const endInset = dockable ? Math.max(0, 2 * PANEL_RESERVE - room) : 0;
  const endGutter = (room + endInset) / 2;
  return { dockable: dockable, endInset: endInset,
    dockedWidth: Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, endGutter - PANEL_CLEARANCE - PANEL_OFFSET)),
    overlayWidth: Math.max(0, Math.min(PANEL_OVERLAY_MAX, columnWidth - 2 * PANEL_OFFSET)) };
}
