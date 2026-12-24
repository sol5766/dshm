import { sessionListStoredTitle } from 'appstate';
import type { SessionListItem } from 'appstate';

export interface DesktopFlatSessionRow {
  key: string;
  session: SessionListItem;
  archived: boolean;
  pinned: boolean;
}

export class DesktopFlatSessionsSource implements IDataSource {
  private rows: DesktopFlatSessionRow[] = [];
  private byId = new Map<string, DesktopFlatSessionRow>();
  private readonly listeners = new Set<DataChangeListener>();
  private revision: number = 0;

  totalCount(): number { return this.rows.length; }
  getData(index: number): DesktopFlatSessionRow { return this.rows[index]; }
  registerDataChangeListener(listener: DataChangeListener): void { this.listeners.add(listener); }
  unregisterDataChangeListener(listener: DataChangeListener): void { this.listeners.delete(listener); }

  clear(): void {
    if (this.rows.length === 0) { return; }
    this.rows = [];
    this.byId.clear();
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }

  replace(sessions: SessionListItem[], pinned: Set<string>, archived: Set<string>): void {
    if (sessions.length === 0 && this.rows.length === 0) { return; }
    const next: DesktopFlatSessionRow[] = [];
    const byId = new Map<string, DesktopFlatSessionRow>();
    let changed = sessions.length !== this.rows.length;
    sessions.forEach((session: SessionListItem, index: number): void => {
      const old = this.byId.get(session.id);
      const isArchived = archived.has(session.id);
      const isPinned = pinned.has(session.id);
      const row: DesktopFlatSessionRow = old !== undefined && old.archived === isArchived && old.pinned === isPinned &&
        this.sameSession(old.session, session) ? old : { key: session.id + ':' + String(++this.revision),
        session: session, archived: isArchived, pinned: isPinned };
      next.push(row);
      byId.set(session.id, row);
      if (row !== this.rows[index]) { changed = true; }
    });
    if (!changed) { return; }
    this.rows = next;
    this.byId = byId;
    this.listeners.forEach((listener: DataChangeListener): void => { listener.onDataReloaded(); });
  }

  private sameSession(left: SessionListItem, right: SessionListItem): boolean {
    return left === right || (left.title === right.title && left.cwd === right.cwd &&
      left.createdAt === right.createdAt && left.updatedAt === right.updatedAt &&
      left.running === right.running && left.blank === right.blank &&
      sessionListStoredTitle(left) === sessionListStoredTitle(right));
  }
}
