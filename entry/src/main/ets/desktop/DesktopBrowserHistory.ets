import { desktopBrowserAddress } from './DesktopBrowserAddress';

export interface DesktopBrowserHistory {
  entries: string[];
  index: number;
}

const MAX_ENTRIES: number = 100;
const MAX_URL_CHARACTERS: number = 65536;

function bounded(entries: string[], index: number): DesktopBrowserHistory {
  let first = Math.max(0, Math.min(index, entries.length - MAX_ENTRIES));
  let end = Math.min(entries.length, first + MAX_ENTRIES);
  let size = 0;
  for (let position = first; position < end; position++) { size += entries[position].length; }
  while (size > MAX_URL_CHARACTERS && end - first > 1) {
    if (index - first >= end - index - 1) { size -= entries[first++].length; }
    else { size -= entries[--end].length; }
  }
  return { entries: entries.slice(first, end), index: index - first };
}

export function desktopBrowserHistory(entries: Object[] | undefined, index: number | undefined,
  address: string, origin: string): DesktopBrowserHistory {
  const fallback = desktopBrowserAddress(address, origin, false).href;
  if (entries !== undefined && entries.length <= MAX_ENTRIES && index !== undefined && Number.isSafeInteger(index) &&
    index >= 0 && index < entries.length) {
    const urls: string[] = [];
    let selected = -1;
    entries.forEach((value: Object, position: number): void => {
      const href = typeof value === 'string' ? desktopBrowserAddress(value, origin, false).href : '';
      if (!href) { return; }
      if (position === index) { selected = urls.length; }
      urls.push(href);
    });
    if (selected >= 0 && (!fallback || urls[selected] === fallback)) { return bounded(urls, selected); }
  }
  return fallback ? { entries: [fallback], index: 0 } : { entries: [], index: -1 };
}

export function visitDesktopBrowserHistory(history: DesktopBrowserHistory, href: string): DesktopBrowserHistory {
  if (history.entries[history.index] === href) { return history; }
  const entries = history.entries.slice(0, history.index + 1);
  entries.push(href);
  return bounded(entries, entries.length - 1);
}

export function selectDesktopBrowserHistory(history: DesktopBrowserHistory, index: number): DesktopBrowserHistory {
  if (index === history.index || index < 0 || index >= history.entries.length) { return history; }
  return { entries: history.entries, index: index };
}

export function settleDesktopBrowserHistory(history: DesktopBrowserHistory, href: string): DesktopBrowserHistory {
  if (history.index < 0) { return visitDesktopBrowserHistory(history, href); }
  if (history.entries[history.index] === href) { return history; }
  const entries = history.entries.slice();
  entries[history.index] = href;
  return bounded(entries, history.index);
}

export function sameDesktopBrowserHistory(a?: DesktopBrowserHistory, b?: DesktopBrowserHistory): boolean {
  return a === b || (a !== undefined && b !== undefined && a.index === b.index &&
    a.entries.length === b.entries.length && a.entries.every((entry: string, index: number): boolean => entry === b.entries[index]));
}
