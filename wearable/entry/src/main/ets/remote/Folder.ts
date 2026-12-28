export function watchDropIndex(start: number, dx: number, step: number, count: number): number {
  const delta = Math.sign(dx) * Math.floor(Math.abs(dx) / step + 0.5);
  return Math.max(0, Math.min(count - 1, start + delta));
}

// 只预览让位，松手前不改真实列表，取消时可原位恢复。
export function watchPreviewSlot(index: number, from: number, to: number): number {
  if (from < 0) return index;
  if (index === from) return to;
  if (from < index && index <= to) return index - 1;
  if (to <= index && index < from) return index + 1;
  return index;
}

export function watchBrowseIndex(center: number, dx: number, count: number, step: number): number {
  const distance = Math.abs(dx);
  const pages = distance < 14 ? 0 : Math.max(1, Math.round(distance / step));
  return Math.max(0, Math.min(count - 1, center - Math.sign(dx) * pages));
}

// 表冠上报相对角度。保留不足一格的位移，抵达边界时丢弃多余角度。
export function watchCrownPosition(position: number, degree: number, count: number): number {
  return Math.max(0, Math.min(Math.max(0, count - 1), position + degree / 12));
}

export function watchCardDepth(offset: number, step: number): number {
  const fraction = Math.min(1, Math.abs(offset) / step);
  return fraction * fraction * (3 - 2 * fraction);
}

export interface Session {
  id: string;
  title: string;
  running: boolean;
  updatedAt: number;
  project?: string;
}
export interface Folder {
  id: string;
  name: string;
  sessions: Session[];
}

export function orderedFolders(folders: Folder[], ids: string[]): Folder[] {
  const result: Folder[] = [];
  for (const id of ids) {
    const found = folders.find(f => f.id === id);
    if (found && !result.includes(found)) result.push(found);
  }
  return result.concat(folders.filter(f => !result.includes(f)));
}

export function moveFolder(folders: Folder[], id: string, delta: number): Folder[] {
  const copy = folders.slice();
  const from = copy.findIndex(f => f.id === id);
  const to = from + delta;
  if (from >= 0 && to >= 0 && to < copy.length) copy.splice(to, 0, copy.splice(from, 1)[0]);
  return copy;
}

export function allConversations(folders: Folder[]): Folder {
  const sessions: Session[] = [];
  for (const folder of folders) {
    for (const chat of folder.sessions) {
      sessions.push({ id: chat.id, title: chat.title, running: chat.running,
        updatedAt: chat.updatedAt, project: folder.name });
    }
  }
  sessions.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  return { id: 'overview', name: '全部项目', sessions };
}
