import type { DesktopPluginComponentSearchKeys } from './DesktopPluginComponentSearch';

export interface DesktopWorkspacePickerRow {
  id: string;
  title: string;
  path: string;
}

export interface DesktopWorkspacePickerEntry {
  row: DesktopWorkspacePickerRow;
  suffix: string;
}

export interface DesktopWorkspacePickerRequest {
  version: number;
  focusSearch: boolean;
}

/**
 * One same-pass projection of everything the picker needs. Keeping the rows and
 * the ready/loading/disabled flags together is what stops independent @Prop
 * arrivals from mistaking a pending list for a confirmed empty one.
 */
export interface DesktopWorkspacePickerSnapshot {
  /** Host identity; a change cancels any open request raised for the old host. */
  owner: string;
  rows: DesktopWorkspacePickerRow[];
  selectedId: string;
  /** The workspace and session lists are both authoritative. */
  ready: boolean;
  /** The initial snapshot is still being fetched; never implies an empty list. */
  loading: boolean;
  /** A directory pick or a session/workspace creation is in flight. */
  disabled: boolean;
  /** The host currently grants the global directoryPicker/pick action. */
  directoryAvailable: boolean;
}

function trailingPath(parts: string[], count: number): string {
  return parts.slice(-(2 * count - 1)).join('');
}

export function desktopWorkspacePickerEntries(rows: DesktopWorkspacePickerRow[]): DesktopWorkspacePickerEntry[] {
  const separator = new RegExp('([\\\\/])');
  const byTitle = new Map<string, DesktopWorkspacePickerRow[]>();
  for (const row of rows) {
    const peers = byTitle.get(row.title) ?? [];
    peers.push(row);
    byTitle.set(row.title, peers);
  }
  return rows.map((row: DesktopWorkspacePickerRow): DesktopWorkspacePickerEntry => {
    const peers = (byTitle.get(row.title) ?? []).filter((other: DesktopWorkspacePickerRow): boolean =>
      other.id !== row.id).map((other: DesktopWorkspacePickerRow): string[] => other.path.split(separator));
    if (peers.length === 0) { return { row: row, suffix: '' }; }
    const parts = row.path.split(separator);
    let count = 1;
    let suffix = trailingPath(parts, count);
    while (2 * count - 1 < parts.length && (!suffix || peers.some((other: string[]): boolean =>
      trailingPath(other, count) === suffix))) {
      suffix = trailingPath(parts, ++count);
    }
    return { row: row, suffix: suffix };
  });
}

/** The bundled index's field split, identical to the WebUI picker: title fuzzy, path substring. */
export function desktopWorkspacePickerSearchKeys(entry: DesktopWorkspacePickerEntry):
  DesktopPluginComponentSearchKeys {
  return { fuzzy: [entry.row.title], substring: [entry.row.path] };
}
