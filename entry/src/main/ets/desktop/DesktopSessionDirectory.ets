import { getArray, getField, getNumber, getString } from 'connection';

const WINDOWS_DRIVE = new RegExp('^[A-Za-z]:[/\\\\]');
const DIRECTORY_ROOT = new RegExp('^(?:[/\\\\]|[A-Za-z]:[/\\\\])$');
const TRAILING_SEPARATORS = new RegExp('[/\\\\]+$');
const TRAILING_POSIX_SEPARATORS = new RegExp('/+$');

export interface DesktopSessionDirectory {
  path: string;
  shown: string;
  name: string;
  parent: string;
}

function isWindowsPath(path: string): boolean {
  return WINDOWS_DRIVE.test(path) || path.startsWith('\\\\');
}

function displayPath(path: string, home: string): string {
  if (!home || isWindowsPath(path) || isWindowsPath(home)) { return path; }
  const root = home.replace(TRAILING_POSIX_SEPARATORS, '');
  if (!root) { return path; }
  if (path.replace(TRAILING_POSIX_SEPARATORS, '') === root) { return '~'; }
  return path.startsWith(root + '/') ? '~' + path.slice(root.length) : path;
}

/** The action path keeps the Host spelling, while the row abbreviates a POSIX home for display. */
export function desktopSessionDirectory(
  workingDirectory: string, createdDirectory: string, workspaceDirectory: string, home: string
): DesktopSessionDirectory {
  const path = workingDirectory || createdDirectory || workspaceDirectory;
  const shown = displayPath(path, home);
  const trimmed = shown.replace(TRAILING_SEPARATORS, '');
  if (!trimmed) { return { path: path, shown: shown, name: shown, parent: '' }; }
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1;
  const directory = trimmed.slice(0, cut);
  return {
    path: path, shown: shown, name: trimmed.slice(cut),
    parent: DIRECTORY_ROOT.test(directory) ? directory : directory.replace(TRAILING_SEPARATORS, '')
  };
}

/** One session's directory projection. An absent field leaves the value and cursor alone. */
export class DesktopSessionDirectoryProjection {
  private directory?: string;
  private sequence: number = -2;

  value(): string | undefined { return this.directory; }

  clear(): void {
    this.directory = undefined;
    this.sequence = -2;
  }

  observe(values: Object | undefined, sequence: number): boolean {
    return this.accept(getField(values, 'workingDirectory'), sequence);
  }

  observeDelta(frame: Object): boolean {
    const sequence = getNumber(frame, 'seq') ?? -2;
    if (sequence < 0) { return false; }
    for (const change of getArray(frame, 'changes') ?? []) {
      if (getString(change, 'key') === 'workingDirectory') { return this.accept(getField(change, 'val'), sequence); }
    }
    return false;
  }

  private accept(value: Object | null | undefined, sequence: number): boolean {
    if (!Number.isSafeInteger(sequence) || sequence < -1 || sequence <= this.sequence) { return false; }
    if (typeof value !== 'string' && value !== null) { return false; }
    const next = typeof value === 'string' && value ? value : undefined;
    const changed = this.directory !== next;
    this.sequence = sequence;
    this.directory = next;
    return changed;
  }
}
