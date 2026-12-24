export type DesktopSessionPanelSectionId = 'subagents' | 'shared-tasks' | 'background-jobs';

export interface DesktopSessionPanelSectionBounds {
  top: number;
  bottom: number;
}

export interface DesktopSessionPanelDrop {
  section: DesktopSessionPanelSectionId;
  after: boolean;
}

const DESKTOP_SESSION_PANEL_SECTIONS: DesktopSessionPanelSectionId[] = ['subagents', 'shared-tasks', 'background-jobs'];

export function desktopSessionPanelSections(preferred: string[] = []): DesktopSessionPanelSectionId[] {
  const order: DesktopSessionPanelSectionId[] = [];
  for (const entry of preferred) {
    const id = DESKTOP_SESSION_PANEL_SECTIONS.find((candidate: DesktopSessionPanelSectionId): boolean => entry === candidate);
    if (id !== undefined && !order.includes(id)) { order.push(id); }
  }
  if (order.length === 0) { return DESKTOP_SESSION_PANEL_SECTIONS.slice(); }
  let anchor: DesktopSessionPanelSectionId | undefined;
  for (const id of DESKTOP_SESSION_PANEL_SECTIONS) {
    if (!order.includes(id)) { order.splice(anchor === undefined ? 0 : order.indexOf(anchor) + 1, 0, id); }
    anchor = id;
  }
  return order;
}

export function moveDesktopSessionPanelSection(order: DesktopSessionPanelSectionId[], id: DesktopSessionPanelSectionId,
  drop: DesktopSessionPanelDrop): DesktopSessionPanelSectionId[] {
  if (id === drop.section || !order.includes(id) || !order.includes(drop.section)) { return order; }
  const moved = order.filter((candidate: DesktopSessionPanelSectionId): boolean => candidate !== id);
  moved.splice(moved.indexOf(drop.section) + (drop.after ? 1 : 0), 0, id);
  return moved.every((section: DesktopSessionPanelSectionId, index: number): boolean => section === order[index]) ?
    order : moved;
}

export function desktopSessionPanelDropAt(order: DesktopSessionPanelSectionId[], id: DesktopSessionPanelSectionId,
  bounds: Map<DesktopSessionPanelSectionId, DesktopSessionPanelSectionBounds>, position: number): DesktopSessionPanelDrop | undefined {
  if (!order.includes(id) || !Number.isFinite(position)) { return undefined; }
  let last: DesktopSessionPanelSectionId | undefined;
  for (const section of order) {
    const area = bounds.get(section);
    if (section === id || area === undefined || area.bottom <= area.top) { continue; }
    if (position < area.bottom) { return { section: section, after: position >= (area.top + area.bottom) / 2 }; }
    last = section;
  }
  return last === undefined ? undefined : { section: last, after: true };
}
