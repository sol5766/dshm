import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { getArray, getBoolean, getNumber, getRecord, getString, parseJson } from 'connection';
import { desktopDockChatTab, desktopDockResourceId, desktopDockSplitFraction, desktopDockTerminalIds, desktopDockTerminalTab,
  desktopDockUniquePage,
  DesktopDockKind, emptyDesktopDock } from './DesktopRightDock';
import type { DesktopDockChatTarget, DesktopDockFloat, DesktopDockLayout, DesktopDockPane, DesktopDockRect, DesktopDockTab } from './DesktopRightDock';
import { desktopBrowserAddress } from './DesktopBrowserAddress';
import { desktopBrowserHistory, DesktopBrowserHistory } from './DesktopBrowserHistory';
import { desktopPreferences } from './DesktopPreferencesCache';

const PREFS: string = 'dshm_desktop_dock';

interface SavedDockTab {
  kind: string;
  path: string;
  title: string;
  sequence?: number;
  callId?: string;
  index?: number;
  split?: boolean;
  wrap?: boolean;
  chat?: DesktopDockChatTarget;
  sourceSessionId?: string;
  browserId?: string;
  browserAddress?: string;
  browserHistory?: DesktopBrowserHistory;
  compactionId?: string;
  terminalId?: string;
  terminalTabId?: string;
  guideId?: string;
  filesTabId?: string;
  timelineTabId?: string;
}

interface SavedDockPane {
  tabs: SavedDockTab[];
  active: string;
}

interface SavedDockFloat {
  tab: SavedDockTab;
  rect: DesktopDockRect;
}

interface SavedTerminalCloseTitle {
  id: string;
  title: string;
}

interface SavedDock {
  version: number;
  panes: SavedDockPane[];
  focus: number;
  floats: SavedDockFloat[];
  focusedFloat: string;
  expanded: boolean;
  fullscreen: boolean;
  width: number;
  fraction: number;
  pendingTerminalCloses?: string[];
  pendingTerminalCloseTitles?: SavedTerminalCloseTitle[];
}

export interface DesktopSavedDockTerminals {
  holds: Map<string, string[]>;
  closes: Map<string, string[]>;
  closeTitles: Map<string, Map<string, string>>;
}

const TERMINAL_ID: RegExp = new RegExp('^[a-zA-Z0-9_-]{1,128}$');

function pendingTerminalCloses(state?: Object): string[] {
  if (getNumber(state, 'version') !== 1) { return []; }
  return (getArray(state, 'pendingTerminalCloses') ?? [])
    .filter((id: Object): boolean => typeof id === 'string' && TERMINAL_ID.test(String(id)))
    .map((id: Object): string => String(id));
}

function pendingTerminalCloseTitles(state: Object | undefined, ids: string[]): Map<string, string> {
  const titles = new Map<string, string>();
  for (const row of getArray(state, 'pendingTerminalCloseTitles') ?? []) {
    const id = getString(row, 'id');
    const title = getString(row, 'title')?.trim().slice(0, 120);
    if (id && title && ids.includes(id)) { titles.set(id, title); }
  }
  return titles;
}

function restorable(tab: DesktopDockTab): boolean {
  return tab.kind === DesktopDockKind.GUIDE || tab.kind === DesktopDockKind.FILES ||
    (tab.kind === DesktopDockKind.TERMINAL && tab.terminalLaunch !== true) ||
    tab.file !== undefined ||
    (tab.kind === DesktopDockKind.PLAN && !!tab.plan?.callId) || tab.changeLocation !== undefined || tab.chat !== undefined ||
    tab.kind === DesktopDockKind.BROWSER || tab.kind === DesktopDockKind.COMPACTION ||
    tab.kind === DesktopDockKind.TIMELINE || tab.kind === DesktopDockKind.PLUGIN;
}

function saveTab(tab: DesktopDockTab): SavedDockTab {
  return { kind: tab.kind, path: tab.file?.path ?? '', title: tab.title,
    sequence: tab.plan?.sequence ?? tab.changeLocation?.sequence, callId: tab.plan?.callId,
    index: tab.changeLocation?.index, split: tab.changeLocation?.split, wrap: tab.changeLocation?.wrap, chat: tab.chat,
    sourceSessionId: tab.sourceSessionId,
    browserId: tab.kind === DesktopDockKind.BROWSER ? tab.id : undefined, browserAddress: tab.browserAddress,
    browserHistory: tab.browserHistory,
    compactionId: tab.kind === DesktopDockKind.COMPACTION ? tab.id : undefined, terminalId: tab.terminalId,
    terminalTabId: tab.kind === DesktopDockKind.TERMINAL && tab.id !== DesktopDockKind.TERMINAL ? tab.id : undefined,
    guideId: tab.kind === DesktopDockKind.GUIDE ? tab.id : undefined,
    filesTabId: tab.kind === DesktopDockKind.FILES && tab.id !== DesktopDockKind.FILES ? tab.id : undefined,
    timelineTabId: tab.kind === DesktopDockKind.TIMELINE && tab.id !== DesktopDockKind.TIMELINE ? tab.id : undefined };
}

function savedTabId(tab: DesktopDockTab | undefined): string {
  if (tab?.kind === DesktopDockKind.PREVIEW && tab.file !== undefined) {
    return desktopDockResourceId('file', tab.file.path, tab.sourceSessionId);
  }
  return tab?.id ?? '';
}

export function encodeDesktopDock(layout: DesktopDockLayout, closes: string[] = [],
  closeTitles?: Map<string, string>): string {
  const panes: SavedDockPane[] = [];
  let focus = 0;
  layout.panes.forEach((pane: DesktopDockPane, index: number): void => {
    const saved = pane.tabs.filter((tab: DesktopDockTab): boolean =>
      restorable(tab) && !closes.includes(tab.terminalId ?? ''));
    if (saved.length === 0 && pane.tabs.length > 0) { return; }
    if (index === layout.focus) { focus = panes.length; }
    panes.push({ tabs: saved.map(saveTab),
      active: savedTabId(saved.find((tab: DesktopDockTab): boolean => tab.id === pane.active) ?? saved[0]) });
  });
  const layoutSurvives = panes.length > 0;
  const floats = layout.floats.filter((panel: DesktopDockFloat): boolean =>
    restorable(panel.tab) && !closes.includes(panel.tab.terminalId ?? ''))
    .map((panel: DesktopDockFloat): SavedDockFloat => ({ tab: saveTab(panel.tab), rect: panel.rect }));
  const focused = layout.floats.find((panel: DesktopDockFloat): boolean => panel.tab.id === layout.focusedFloat);
  const titleRows: SavedTerminalCloseTitle[] = [];
  if (closeTitles !== undefined) {
    closes.forEach((id: string): void => {
      const title = closeTitles.get(id);
      if (title) { titleRows.push({ id: id, title: title }); }
    });
  }
  const stored: SavedDock = { version: 1, panes: panes, focus: focus, floats: floats, focusedFloat: savedTabId(focused?.tab),
    expanded: layoutSurvives && layout.expanded,
    fullscreen: layoutSurvives && layout.fullscreen, width: layout.width, fraction: panes.length === 2 ? layout.fraction : 0.5,
    pendingTerminalCloses: closes.length > 0 ? closes : undefined,
    pendingTerminalCloseTitles: titleRows.length > 0 ? titleRows : undefined };
  return JSON.stringify(stored);
}

export interface DesktopDockDefaultTitles {
  files: string;
  timeline: string;
  terminal: string;
  browser: string;
  plan: string;
  changes: string;
}

/** LOC-20：恢复持久化 Dock 时标题缺省值跟随系统资源，不再固定落中文。 */
const DESKTOP_DOCK_FALLBACK_TITLES: DesktopDockDefaultTitles = {
  files: '工作区文件', timeline: '时间线', terminal: '终端', browser: '浏览器', plan: '计划预览', changes: '改动审阅'
};

function dockDefaultTitle(context: common.Context | undefined, name: string, fallback: string): string {
  if (context === undefined) { return fallback; }
  try {
    const value: string = context.resourceManager.getStringByNameSync(name);
    return value.length > 0 ? value : fallback;
  } catch (_) {
    return fallback;
  }
}

function dockDefaultTitles(context: common.Context | undefined): DesktopDockDefaultTitles {
  if (context === undefined) { return DESKTOP_DOCK_FALLBACK_TITLES; }
  return {
    files: dockDefaultTitle(context, 'desktop_dock_guide_files', DESKTOP_DOCK_FALLBACK_TITLES.files),
    timeline: dockDefaultTitle(context, 'desktop_timeline_title', DESKTOP_DOCK_FALLBACK_TITLES.timeline),
    terminal: dockDefaultTitle(context, 'desktop_terminal_chrome_title', DESKTOP_DOCK_FALLBACK_TITLES.terminal),
    browser: dockDefaultTitle(context, 'desktop_browser_title', DESKTOP_DOCK_FALLBACK_TITLES.browser),
    plan: dockDefaultTitle(context, 'desktop_plan_preview_title', DESKTOP_DOCK_FALLBACK_TITLES.plan),
    changes: dockDefaultTitle(context, 'desktop_frame_dock_changes_tab', DESKTOP_DOCK_FALLBACK_TITLES.changes)
  };
}

function restoreTab(row: Object | undefined, titles: DesktopDockDefaultTitles): DesktopDockTab | undefined {
  const kind = getString(row, 'kind');
  if (kind === DesktopDockKind.GUIDE) {
    const id = getString(row, 'guideId') ?? '';
    return new RegExp('^guide:[a-zA-Z0-9-]{1,80}$').test(id) ? { id: id, kind: kind, title: '' } : undefined;
  }
  if (kind === DesktopDockKind.FILES) {
    const id = getString(row, 'filesTabId') ?? kind;
    return id === kind || new RegExp('^files:[a-zA-Z0-9-]{1,80}$').test(id) ?
      { id: id, kind: kind, title: titles.files } : undefined;
  }
  if (kind === DesktopDockKind.PLUGIN) {
    return { id: kind, kind: kind, title: '' };
  }
  if (kind === DesktopDockKind.TIMELINE) {
    const id = getString(row, 'timelineTabId') ?? kind;
    return id === kind || new RegExp('^timeline:[a-zA-Z0-9-]{1,80}$').test(id) ?
      { id: id, kind: kind, title: getString(row, 'title') || titles.timeline } : undefined;
  }
  if (kind === DesktopDockKind.TERMINAL) {
    const id = getString(row, 'terminalId');
    if (id && getString(row, 'terminalTabId')) { return desktopDockTerminalTab(id, getString(row, 'title') || titles.terminal); }
    return { id: kind, kind: kind, title: id ? getString(row, 'title') || titles.terminal : titles.terminal, terminalId: id };
  }
  if (kind === DesktopDockKind.COMPACTION) {
    const id = getString(row, 'compactionId') ?? '';
    return id.startsWith('compaction:') ? { id: id, kind: kind, title: getString(row, 'title') ?? '' } : undefined;
  }
  if (kind === DesktopDockKind.BROWSER) {
    const id = getString(row, 'browserId') ?? '';
    if (!new RegExp('^browser:[0-9]+:[0-9]+$').test(id)) { return undefined; }
    const stored = getRecord(row, 'browserHistory');
    const history = desktopBrowserHistory(getArray(stored, 'entries'), getNumber(stored, 'index'),
      getString(row, 'browserAddress') ?? '', '');
    const page = desktopBrowserAddress(history.entries[history.index] ?? '', '', false);
    return { id: id, kind: DesktopDockKind.BROWSER, title: page.title || titles.browser,
      browserAddress: page.href, browserHistory: page.href ? history : undefined, restoreBrowser: !!page.href };
  }
  if (kind === DesktopDockKind.CHAT) {
    const chat = getRecord(row, 'chat');
    const id = getString(chat, 'id') ?? '';
    if (!id) { return undefined; }
    const title = getString(row, 'title') || id;
    const child = getRecord(chat, 'subagent');
    if (child === undefined) { return desktopDockChatTab({ id: id }, title); }
    const parentId = getString(child, 'parentId') ?? '';
    const mode = getString(child, 'mode');
    if (!parentId || parentId === id || getString(child, 'id') !== id ||
      (mode !== 'continuable' && mode !== 'one-shot' && mode !== 'unknown')) { return undefined; }
    return desktopDockChatTab({ id: id, subagent: { id: id, parentId: parentId, mode: mode,
      name: getString(child, 'name') || id, label: getString(child, 'label') || '',
      createdAt: getNumber(child, 'createdAt') ?? 0 } }, title);
  }
  const path = getString(row, 'path') ?? '';
  const source = getString(row, 'sourceSessionId');
  if (kind === DesktopDockKind.PREVIEW && path) {
    const name = getString(row, 'title') || path;
    return { id: desktopDockResourceId('file', path, source), kind: kind, title: name,
      file: { path: path, name: name }, sourceSessionId: source };
  }
  const sequence = getNumber(row, 'sequence');
  if (kind === DesktopDockKind.PLAN) {
    const callId = getString(row, 'callId') ?? '';
    if (!callId || (sequence !== undefined && (!Number.isSafeInteger(sequence) || sequence < 0))) { return undefined; }
    const title = getString(row, 'title') || titles.plan;
    return { id: desktopDockResourceId('plan', callId, source), kind: kind, title: title,
      plan: { sequence: sequence, callId: callId, title: title, markdown: '' }, sourceSessionId: source };
  }
  if (sequence === undefined || !Number.isSafeInteger(sequence) || sequence < 0) { return undefined; }
  if (kind === DesktopDockKind.CHANGES) {
    const index = getNumber(row, 'index') ?? 0;
    return { id: desktopDockResourceId('changes', String(sequence), source), kind: kind, title: titles.changes, sourceSessionId: source,
      changeLocation: { sequence: sequence,
      index: Number.isSafeInteger(index) && index >= 0 ? index : 0, split: getBoolean(row, 'split'),
      wrap: getBoolean(row, 'wrap') } };
  }
  return undefined;
}

function restoreFloat(row: Object, titles: DesktopDockDefaultTitles): DesktopDockFloat | undefined {
  const tab = restoreTab(getRecord(row, 'tab'), titles);
  const rect = getRecord(row, 'rect');
  const x = getNumber(rect, 'x') ?? NaN;
  const y = getNumber(rect, 'y') ?? NaN;
  const width = getNumber(rect, 'width') ?? 0;
  const height = getNumber(rect, 'height') ?? 0;
  if (tab === undefined || !Number.isFinite(x) || !Number.isFinite(y) ||
    !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) { return undefined; }
  return { tab: tab, rect: { x: x, y: y, width: width, height: height } };
}

export function decodeDesktopDock(text: string, titles: DesktopDockDefaultTitles = DESKTOP_DOCK_FALLBACK_TITLES): DesktopDockLayout {
  const state = parseJson(text);
  if (getNumber(state, 'version') !== 1) { return emptyDesktopDock(); }
  const closes = pendingTerminalCloses(state);
  const rows = getArray(state, 'panes') ?? [];
  const seen = new Set<string>();
  const layout = emptyDesktopDock();
  if (rows.length > 2) { return layout; }
  if (rows.length > 0) {
    layout.panes = rows.map((row: Object, index: number): DesktopDockPane => {
      const tabs: DesktopDockTab[] = [];
      for (const saved of getArray(row, 'tabs') ?? []) {
        const tab = restoreTab(saved, titles);
        if (tab !== undefined && !seen.has(tab.id) && !closes.includes(tab.terminalId ?? '') &&
          (!desktopDockUniquePage(tab.kind) ||
            !tabs.some((other: DesktopDockTab): boolean => other.kind === tab.kind))) {
          tabs.push(tab);
          seen.add(tab.id);
        }
      }
      const active = getString(row, 'active') ?? '';
      return { id: index, tabs: tabs, active: tabs.some((tab: DesktopDockTab): boolean => tab.id === active) ?
        active : tabs[0]?.id ?? '' };
    });
    layout.focus = rows.length === 2 && getNumber(state, 'focus') === 1 ? 1 : 0;
    layout.expanded = getBoolean(state, 'expanded') === true;
    layout.fullscreen = layout.expanded && getBoolean(state, 'fullscreen') === true;
    layout.fraction = rows.length === 2 ? desktopDockSplitFraction(getNumber(state, 'fraction') ?? 0.5) : 0.5;
  }
  for (const row of getArray(state, 'floats') ?? []) {
    const panel = restoreFloat(row, titles);
    if (panel !== undefined && !seen.has(panel.tab.id) && !closes.includes(panel.tab.terminalId ?? '')) {
      seen.add(panel.tab.id);
      layout.floats.push(panel);
    }
  }
  const focusedFloat = getString(state, 'focusedFloat') ?? '';
  if (layout.floats.some((panel: DesktopDockFloat): boolean => panel.tab.id === focusedFloat)) {
    layout.focusedFloat = focusedFloat;
  }
  const width = getNumber(state, 'width') ?? 0;
  layout.width = Number.isFinite(width) ? Math.max(0, width) : 0;
  return layout;
}

function hostDockPrefix(host: string): string {
  return `host:${encodeURIComponent(host)}:`;
}

export function readDesktopDock(context: common.Context | undefined, host: string, session: string): DesktopDockLayout {
  if (context !== undefined && host && session) {
    try {
      const prefs = desktopPreferences(context, PREFS);
      const scoped = prefs.getSync(hostDockPrefix(host) + session, '');
      const raw = scoped || prefs.getSync(session, '');
      if (typeof raw === 'string' && raw) { return decodeDesktopDock(raw, dockDefaultTitles(context)); }
    } catch (_) {}
  }
  return emptyDesktopDock();
}

export async function readDesktopDockTerminals(context: common.Context | undefined, host: string,
  legacySessions: Set<string>): Promise<DesktopSavedDockTerminals> {
  const retained = new Map<string, string[]>();
  const closes = new Map<string, string[]>();
  const closeTitles = new Map<string, Map<string, string>>();
  if (context !== undefined && host) {
    try {
      const prefs = await preferences.getPreferences(context, { name: PREFS });
      const all = await prefs.getAll();
      const prefix = hostDockPrefix(host);
      // R16 F-15: resolve the six localized default titles once per scan, not once per stored session.
      let titles: DesktopDockDefaultTitles | undefined;
      for (const key of Object.keys(all)) {
        const scoped = key.startsWith(prefix);
        if (!scoped && (!legacySessions.has(key) || getString(all, prefix + key) !== undefined)) { continue; }
        const session = scoped ? key.slice(prefix.length) : key;
        if (!session) { continue; }
        const raw = getString(all, key);
        if (scoped && raw?.includes('"pendingTerminalCloses"')) {
          const state = parseJson(raw);
          const pending = pendingTerminalCloses(state);
          if (pending.length > 0) {
            closes.set(session, pending);
            const pendingTitles = pendingTerminalCloseTitles(state, pending);
            if (pendingTitles.size > 0) { closeTitles.set(session, pendingTitles); }
          }
        }
        if (!raw?.includes('"terminalId"')) { continue; }
        if (titles === undefined) { titles = dockDefaultTitles(context); }
        const ids = desktopDockTerminalIds(decodeDesktopDock(raw, titles));
        if (ids.length > 0) { retained.set(session, ids); }
      }
    } catch (_) {}
  }
  return { holds: retained, closes: closes, closeTitles: closeTitles };
}

/** Save the close intent and dock as one record so a removed tab cannot return after a restart. */
export async function stageDesktopDockTerminalClose(context: common.Context | undefined, host: string, session: string,
  id: string, layout: DesktopDockLayout, title: string = ''): Promise<boolean> {
  if (context === undefined || !host || !session || !TERMINAL_ID.test(id)) { return false; }
  try {
    const prefs = desktopPreferences(context, PREFS);
    const key = hostDockPrefix(host) + session;
    const raw = prefs.getSync(key, '');
    const state = typeof raw === 'string' && raw.includes('"pendingTerminalCloses"') ? parseJson(raw) : undefined;
    const closes = pendingTerminalCloses(state);
    const titles = pendingTerminalCloseTitles(state, closes);
    if (title) { titles.set(id, title); }
    const next = closes.includes(id) ? closes : [...closes, id];
    const staged = encodeDesktopDock(layout, next, titles);
    prefs.putSync(key, staged);
    try {
      await prefs.flush();
      return true;
    } catch (_) {
      if (prefs.getSync(key, '') === staged) {
        if (typeof raw === 'string' && raw) { prefs.putSync(key, raw); }
        else { prefs.deleteSync(key); }
      }
      return false;
    }
  } catch (_) { return false; }
}

export async function finishDesktopDockTerminalClose(context: common.Context | undefined, host: string, session: string,
  id: string): Promise<boolean> {
  if (context === undefined || !host || !session) { return false; }
  try {
    const prefs = desktopPreferences(context, PREFS);
    const key = hostDockPrefix(host) + session;
    const raw = prefs.getSync(key, '');
    if (typeof raw !== 'string' || !raw) { return true; }
    const state = parseJson(raw);
    const closes = pendingTerminalCloses(state);
    if (!closes.includes(id)) { return true; }
    const remaining = closes.filter((pending: string): boolean => pending !== id);
    const completed = encodeDesktopDock(decodeDesktopDock(raw, dockDefaultTitles(context)), remaining, pendingTerminalCloseTitles(state, remaining));
    prefs.putSync(key, completed);
    try {
      await prefs.flush();
      return true;
    } catch (_) {
      if (prefs.getSync(key, '') === completed) { prefs.putSync(key, raw); }
      return false;
    }
  } catch (_) { return false; }
}

export async function saveDesktopDock(context: common.Context | undefined, host: string, session: string,
  layout: DesktopDockLayout): Promise<void> {
  if (context === undefined || !host || !session) { return; }
  try {
    const prefs = desktopPreferences(context, PREFS);
    const key = hostDockPrefix(host) + session;
    const raw = prefs.getSync(key, '');
    const state = typeof raw === 'string' && raw.includes('"pendingTerminalCloses"') ? parseJson(raw) : undefined;
    const closes = pendingTerminalCloses(state);
    const titles = closes.length > 0 ? pendingTerminalCloseTitles(state, closes) : undefined;
    const saved = encodeDesktopDock(layout, closes, titles);
    if (raw !== saved) {
      prefs.putSync(key, saved);
      await prefs.flush();
    }
  } catch (_) {}
}
