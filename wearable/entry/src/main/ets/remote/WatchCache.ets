import { fileIo as fs } from '@kit.CoreFileKit';
import { Folder } from './Folder';
import { WatchMessage } from './WatchDelivery';

// Like Remote, separate paired hosts, lazily decode only the opened chat and skip
// identical writes. Keep large histories out of the preferences file.
export class WatchCache {
  private root: string = '';
  private current: string = '';
  private messages: WatchMessage[] = [];

  constructor(filesDir: string = '') {
    if (filesDir) this.root = filesDir + '/watch-cache-';
  }

  private read(path: string): string {
    if (!this.root) return '';
    try { return fs.readTextSync(path); } catch (_) { return ''; }
  }

  private write(slot: number, path: string, value: string): void {
    if (!this.root) return;
    const dir = this.root + slot;
    try {
      if (!fs.accessSync(dir)) fs.mkdirSync(dir);
      const file = fs.openSync(path + '.new', fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC);
      try { fs.writeSync(file.fd, value); } finally { fs.closeSync(file); }
      fs.renameSync(path + '.new', path);
    } catch (_) { console.warn('[WatchCache] write unavailable'); }
  }

  directory(slot: number): Folder[] {
    try {
      const folders = JSON.parse(this.read(this.root + slot + '/folders')) as Folder[];
      if (Array.isArray(folders) && folders.every(f => typeof f.id === 'string' &&
        typeof f.name === 'string' && Array.isArray(f.sessions) &&
        f.sessions.every(s => typeof s.id === 'string' && typeof s.title === 'string'))) return folders;
    } catch (_) {}
    return [];
  }

  saveDirectory(slot: number, folders: Folder[]): void {
    const path = this.root + slot + '/folders';
    const raw = JSON.stringify(folders);
    if (raw !== this.read(path)) this.write(slot, path, raw);
  }

  history(slot: number, id: string): WatchMessage[] {
    const path = this.root + slot + '/chat-' + encodeURIComponent(id);
    if (path === this.current) return this.messages;
    this.current = path;
    this.messages = [];
    try {
      const items = JSON.parse(this.read(path)) as WatchMessage[];
      if (Array.isArray(items) && items.every(m => typeof m.id === 'string' &&
        typeof m.text === 'string' && typeof m.title === 'string')) this.messages = items;
    } catch (_) {}
    return this.messages;
  }

  merge(slot: number, id: string, items: WatchMessage[]): WatchMessage[] {
    const old = this.history(slot, id);
    const byId = new Map<string, WatchMessage>();
    for (const m of old) byId.set(m.id, m);
    let changed = false;
    for (const m of items) {
      if (JSON.stringify(byId.get(m.id)) !== JSON.stringify(m)) changed = true;
      byId.set(m.id, m);
    }
    if (!changed) return old;
    this.messages = Array.from(byId.values()).sort((a, b) => Number(a.id) - Number(b.id));
    this.write(slot, this.current, JSON.stringify(this.messages));
    return this.messages;
  }

  clear(slot: number): void {
    this.current = '';
    this.messages = [];
    if (!this.root) return;
    const dir = this.root + slot;
    try { if (fs.accessSync(dir)) fs.rmdirSync(dir); } catch (_) { console.warn('[WatchCache] clear failed'); }
  }
}
