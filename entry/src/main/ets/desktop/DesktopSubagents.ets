import type { SessionListItem } from 'appstate';
import { getArray, getBoolean, getNumber, getRecord, getString } from 'connection';

export interface DesktopSubagentEntry {
  parentId: string;
  id: string;
  mode: string;
  name: string;
  label: string;
  createdAt: number;
}

export interface DesktopSubagentRow {
  entry: DesktopSubagentEntry;
  title: string;
  status: string;
  activeAt: number;
  tokens?: number;
  settledMs?: number;
  turnSince?: number;
  turnThrough?: number;
}

export function desktopSubagentMode(mode?: string): string {
  return mode === 'continuable' || mode === 'one-shot' || mode === 'external' ? mode : 'unknown';
}

export function desktopSubagentCatalog(parentId: string, values?: Object): DesktopSubagentEntry[] | undefined {
  const catalog = getArray(values, 'subagentCatalog');
  if (catalog === undefined) { return undefined; }
  const children: DesktopSubagentEntry[] = [];
  const seen = new Set<string>();
  for (const item of catalog) {
    const id = getString(item, 'id') ?? '';
    if (!id || id === parentId || seen.has(id)) { continue; }
    seen.add(id);
    children.push({ id: id, parentId: parentId, mode: desktopSubagentMode(getString(item, 'mode')),
      name: getString(item, 'name') || id, label: getString(item, 'label') ?? '', createdAt: getNumber(item, 'createdAt') ?? 0 });
  }
  return children;
}

export function desktopSubagentFromSummary(item: SessionListItem): DesktopSubagentEntry | undefined {
  const parentId = getString(item.raw, 'parentSessionId') ?? '';
  if (!parentId || parentId === item.id || getString(item.raw, 'origin') !== 'subagent') { return undefined; }
  const values = getRecord(getRecord(item.raw, 'projections'), 'values');
  const child = getRecord(values, 'subagent');
  const mode = desktopSubagentMode(getString(child, 'mode'));
  return { parentId: parentId, id: item.id, mode: mode === 'external' ? 'unknown' : mode,
    label: getString(child, 'label') || item.title, name: item.id, createdAt: item.createdAt };
}

export function desktopSubagentRows(entries: DesktopSubagentEntry[], summaries: SessionListItem[],
  loadedProjections?: Map<string, Object>): DesktopSubagentRow[] {
  const byId = new Map<string, SessionListItem>();
  summaries.forEach((summary: SessionListItem): void => { byId.set(summary.id, summary); });
  return entries.map((entry: DesktopSubagentEntry): DesktopSubagentRow => {
    const summary = byId.get(entry.id);
    const listed = getRecord(summary?.raw, 'projections');
    const loaded = loadedProjections?.get(entry.id);
    const latest = (getNumber(loaded, 'asOfSeq') ?? -1) > (getNumber(listed, 'asOfSeq') ?? -1) ? loaded : listed ?? loaded;
    const values = getRecord(latest, 'values');
    const timing = getRecord(values, 'subagentTiming');
    const turn = getRecord(timing, 'active');
    const turnSince = getNumber(turn, 'since');
    const usage = getRecord(values, 'tokenUsage');
    const external = entry.mode === 'external';
    const running = !external && summary?.running === true;
    const status = external ? 'external' : running ? 'running' :
      getBoolean(timing, 'lastTurnCompleted') === true ? 'completed' : 'inactive';
    const activeAt = running ? turnSince ?? entry.createdAt : Math.max(summary?.updatedAt ?? 0, entry.createdAt);
    return { entry: entry, title: entry.label || summary?.title || entry.name, status: status, activeAt: activeAt,
      tokens: desktopSubagentTokenTotal(usage), settledMs: getNumber(timing, 'settledMs'),
      turnSince: turnSince, turnThrough: getNumber(turn, 'through') };
  }).sort((a: DesktopSubagentRow, b: DesktopSubagentRow): number =>
    Number(b.status === 'running') - Number(a.status === 'running') || b.activeAt - a.activeAt);
}

function desktopSubagentTokenTotal(usage?: Object): number | undefined {
  const input = getNumber(usage, 'uncachedInputTokens');
  const output = getNumber(usage, 'outputTokens');
  const read = getNumber(usage, 'cacheReadTokens');
  const written = getNumber(usage, 'cacheWriteTokens');
  if (input === undefined || output === undefined || read === undefined || written === undefined) { return undefined; }
  return input + output + read + written;
}

export function desktopSubagentTokenLabel(count?: number): string {
  if (count === undefined) { return ''; }
  if (count < 1000) { return `${count} tok`; }
  const millions = count >= 1000000;
  const scaled = count / (millions ? 1000000 : 1000);
  const rounded = scaled >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
  return `${rounded}${millions ? 'M' : 'K'} tok`;
}

interface DesktopSubagentDurationCopy {
  approx: string;
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  gap: string;
}

interface DesktopSubagentModeCopy {
  continuable: string;
  oneShot: string;
  external: string;
  unknown: string;
}

// 8 语言（zh/en/ja/es/fr/de/ru/pt）与 DesktopCommandLocale / WebUI locale 语言 id 一致；未知语言回落 en。
const SUBAGENT_DURATION_COPY: Record<string, DesktopSubagentDurationCopy> = {
  'zh': { approx: '约', year: '年', month: '个月', day: '天', hour: '小时', minute: '分', second: '秒', gap: '' },
  'en': { approx: '~', year: 'y', month: 'mo', day: 'd', hour: 'h', minute: 'm', second: 's', gap: ' ' },
  'ja': { approx: '約', year: '年', month: 'か月', day: '日', hour: '時間', minute: '分', second: '秒', gap: '' },
  'es': { approx: '~', year: 'a', month: 'mes', day: 'd', hour: 'h', minute: 'min', second: 's', gap: ' ' },
  'fr': { approx: '~', year: 'ans', month: 'mois', day: 'j', hour: 'h', minute: 'min', second: 's', gap: ' ' },
  'de': { approx: '~', year: 'J', month: 'Mon.', day: 'T', hour: 'Std.', minute: 'Min.', second: 'Sek.', gap: ' ' },
  'ru': { approx: '~', year: 'г', month: 'мес', day: 'д', hour: 'ч', minute: 'мин', second: 'с', gap: ' ' },
  'pt': { approx: '~', year: 'a', month: 'mês', day: 'd', hour: 'h', minute: 'min', second: 's', gap: ' ' }
};

const SUBAGENT_MODE_COPY: Record<string, DesktopSubagentModeCopy> = {
  'zh': { continuable: '可继续', oneShot: '一次性', external: '外部任务', unknown: '模式未知' },
  'en': { continuable: 'Continuable', oneShot: 'One-shot', external: 'External task', unknown: 'Unknown mode' },
  'ja': { continuable: '継続可能', oneShot: '単発', external: '外部タスク', unknown: 'モード不明' },
  'es': { continuable: 'Continuable', oneShot: 'Único', external: 'Tarea externa', unknown: 'Modo desconocido' },
  'fr': { continuable: 'Continuable', oneShot: 'Unique', external: 'Tâche externe', unknown: 'Mode inconnu' },
  'de': { continuable: 'Fortsetzbar', oneShot: 'Einmalig', external: 'Externe Aufgabe', unknown: 'Unbekannter Modus' },
  'ru': { continuable: 'Продолжаемый', oneShot: 'Однократный', external: 'Внешняя задача', unknown: 'Неизвестный режим' },
  'pt': { continuable: 'Continuável', oneShot: 'Único', external: 'Tarefa externa', unknown: 'Modo desconhecido' }
};

function desktopSubagentLocaleKey(locale: string): string {
  const key = locale.slice(0, 2).toLowerCase();
  return SUBAGENT_DURATION_COPY[key] === undefined ? 'en' : key;
}

export function desktopSubagentDurationLabel(row: DesktopSubagentRow, now: number, exact: boolean = false,
  locale: string = 'zh'): string {
  if (row.settledMs === undefined) { return ''; }
  const end = row.status === 'running' ? now : row.turnThrough;
  const activeMs = row.turnSince === undefined || end === undefined ? 0 : Math.max(0, end - row.turnSince);
  const totalSeconds = Math.floor(Math.max(0, row.settledMs + activeMs) / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600) % 24;
  const days = Math.floor(totalSeconds / 86400);
  const minutePart = String(minutes).padStart(2, '0');
  const secondPart = String(seconds).padStart(2, '0');
  const copy = SUBAGENT_DURATION_COPY[desktopSubagentLocaleKey(locale)];
  const gap = copy.gap;
  if (days >= 1 && exact) {
    return `${days}${copy.day}${gap}${String(hours).padStart(2, '0')}${copy.hour}${gap}${minutePart}${copy.minute}` +
      `${gap}${secondPart}${copy.second}`;
  }
  if (days >= 365) {
    const months = Math.floor((days % 365) / 30);
    return `${copy.approx}${Math.floor(days / 365)}${copy.year}` +
      (months > 0 ? `${gap}${months}${copy.month}` : '');
  }
  if (days >= 30) {
    return `${copy.approx}${Math.floor(days / 30)}${copy.month}` +
      (days % 30 > 0 ? `${gap}${days % 30}${copy.day}` : '');
  }
  if (days > 0) { return `${days}${copy.day}` + (hours > 0 ? `${gap}${hours}${copy.hour}` : ''); }
  if (hours > 0) {
    return `${hours}${copy.hour}${gap}${minutePart}${copy.minute}${gap}${secondPart}${copy.second}`;
  }
  if (minutes > 0) { return `${minutes}${copy.minute}${gap}${secondPart}${copy.second}`; }
  return `${seconds}${copy.second}`;
}

export function desktopSubagentModeLabel(mode: string, locale: string = 'zh'): string {
  const copy = SUBAGENT_MODE_COPY[desktopSubagentLocaleKey(locale)];
  if (mode === 'continuable') { return copy.continuable; }
  if (mode === 'one-shot') { return copy.oneShot; }
  if (mode === 'external') { return copy.external; }
  return copy.unknown;
}
