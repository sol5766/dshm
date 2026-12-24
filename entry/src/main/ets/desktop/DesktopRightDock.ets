import type { DesktopChangeLocation, DesktopChangeTarget } from './DesktopArtifacts';
import type { DesktopFileNavigation } from './DesktopFilesPane';
import { desktopFileNavigatorRelativePath } from './DesktopFileNavigatorModel';
import type { DesktopPlanDocument } from './DesktopPlan';
import type { DesktopSubagentEntry } from './DesktopSubagents';
import type { DesktopAgentTerminalBinding } from './DesktopTerminalRosters';
import { DesktopBrowserHistory, sameDesktopBrowserHistory } from './DesktopBrowserHistory';

export enum DesktopDockKind {
  FILES = 'files', TERMINAL = 'terminal', PREVIEW = 'preview', PLAN = 'plan', CHANGES = 'changes', CHAT = 'chat',
  BROWSER = 'browser', COMPACTION = 'compaction', TIMELINE = 'timeline', GUIDE = 'guide',
  /** 原始插件面板：WebUI 伴生页自带的设置 / 交互分区，跑在与宿主同源的沙箱页里。 */
  PLUGIN = 'plugin'
}

export interface DesktopDockChatTarget {
  id: string;
  subagent?: DesktopSubagentEntry;
}

export interface DesktopDockTab {
  id: string;
  kind: DesktopDockKind;
  title: string;
  file?: DesktopFileNavigation;
  plan?: DesktopPlanDocument;
  planTitleResolved?: boolean;
  changes?: DesktopChangeTarget;
  changeLocation?: DesktopChangeLocation;
  chat?: DesktopDockChatTarget;
  sourceSessionId?: string;
  browserAddress?: string;
  browserHistory?: DesktopBrowserHistory;
  restoreBrowser?: boolean;
  compactionMarkdown?: string;
  terminalId?: string;
  terminalLaunch?: boolean;
  agentControlled?: boolean;
  terminalSandbox?: string;
}

export function desktopDockChatTab(target: DesktopDockChatTarget, title: string): DesktopDockTab {
  return { id: 'chat:' + target.id, kind: DesktopDockKind.CHAT, title: title || target.id, chat: target };
}

export function desktopDockResourceId(kind: string, resource: string, sourceSessionId?: string): string {
  return kind + ':' + (sourceSessionId ? JSON.stringify([sourceSessionId, resource]) : resource);
}

export function desktopDockTerminalTab(terminalId: string, title: string,
  agentControlled: boolean = false, sandbox: string = ''): DesktopDockTab {
  return { id: desktopDockResourceId(DesktopDockKind.TERMINAL, terminalId), kind: DesktopDockKind.TERMINAL,
    title: title, terminalId: terminalId, agentControlled: agentControlled, terminalSandbox: sandbox };
}

export interface DesktopDockPane {
  id: number;
  tabs: DesktopDockTab[];
  active: string;
}

export interface DesktopDockRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopDockFloat {
  tab: DesktopDockTab;
  rect: DesktopDockRect;
}

export interface DesktopDockLayout {
  panes: DesktopDockPane[];
  focus: number;
  floats: DesktopDockFloat[];
  focusedFloat: string;
  expanded: boolean;
  fullscreen: boolean;
  width: number;
  fraction: number;
}

export function emptyDesktopDock(): DesktopDockLayout {
  return { panes: [{ id: 0, tabs: [], active: '' }], focus: 0, floats: [], focusedFloat: '', expanded: false,
    fullscreen: false, width: 0, fraction: 0.5 };
}

function copyDock(layout: DesktopDockLayout): DesktopDockLayout {
  return { panes: layout.panes.map((pane: DesktopDockPane): DesktopDockPane =>
    ({ id: pane.id, tabs: pane.tabs.slice(), active: pane.active })), focus: layout.focus, floats: layout.floats.slice(),
    focusedFloat: layout.focusedFloat, expanded: layout.expanded,
    fullscreen: layout.fullscreen, width: layout.width, fraction: layout.fraction };
}

export function desktopDockPresentation(layout: DesktopDockLayout, focus: number, expanded: boolean,
  fullscreen: boolean, focusedFloat: string = layout.focusedFloat): DesktopDockLayout {
  return { panes: layout.panes, focus: focus, expanded: expanded, fullscreen: fullscreen,
    floats: layout.floats, focusedFloat: focusedFloat, width: layout.width, fraction: layout.fraction };
}

export function desktopDockResize(layout: DesktopDockLayout, width: number, fraction: number): DesktopDockLayout {
  return { panes: layout.panes, focus: layout.focus, expanded: layout.expanded, fullscreen: layout.fullscreen,
    floats: layout.floats, focusedFloat: '', width: width, fraction: desktopDockSplitFraction(fraction) };
}

/**
 * 右坞嵌入层显式传 `minPaneFraction={0.2}`（dsh-client-ui-sidebar-right SidebarRight.tsx:366-368），
 * resize 也按 0.2 夹取（stores.ts:518 `planResizeSplit(splitId, sizes, 0.2)`）。dockkit engine 的
 * 通用 `MIN_PANE_FRACTION = 0.12`（engine/constraints.ts:13）不是右坞实际取值。
 * 两栏总份额恒为 1，镜像上限 = 1 - 下限 = 0.8。
 */
export const DESKTOP_DOCK_MIN_PANE_FRACTION: number = 0.2;
export const DESKTOP_DOCK_MAX_PANE_FRACTION: number = 1 - DESKTOP_DOCK_MIN_PANE_FRACTION;

export function desktopDockSplitFraction(fraction: number): number {
  return Number.isFinite(fraction)
    ? Math.min(DESKTOP_DOCK_MAX_PANE_FRACTION, Math.max(DESKTOP_DOCK_MIN_PANE_FRACTION, fraction))
    : 0.5;
}

export function desktopDockTab(layout: DesktopDockLayout, index: number = layout.focus): DesktopDockTab | undefined {
  const pane = layout.panes[index];
  return pane?.tabs.find((tab: DesktopDockTab): boolean => tab.id === pane.active);
}

export function desktopDockTerminalIds(layout: DesktopDockLayout): string[] {
  const ids: string[] = [];
  const remember = (tab: DesktopDockTab): void => {
    if (tab.kind === DesktopDockKind.TERMINAL && tab.terminalId) { ids.push(tab.terminalId); }
  };
  layout.panes.forEach((pane: DesktopDockPane): void => pane.tabs.forEach(remember));
  layout.floats.forEach((panel: DesktopDockFloat): void => remember(panel.tab));
  return ids;
}

export function desktopDockBindTerminal(layout: DesktopDockLayout, tabId: string, terminalId: string,
  title: string = '', previousTerminalId?: string): DesktopDockLayout {
  const match = (tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.TERMINAL && tab.id === tabId;
  const current = layout.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs).find(match) ??
    layout.floats.find((panel: DesktopDockFloat): boolean => match(panel.tab))?.tab;
  if (current === undefined || (previousTerminalId !== undefined && current.terminalId !== previousTerminalId)) {
    return layout;
  }
  const nextTitle = terminalId ? title || current.title : '终端';
  if ((current.terminalId ?? '') === terminalId && current.title === nextTitle) { return layout; }
  const next = copyDock(layout);
  const updated: DesktopDockTab = { id: current.id, kind: current.kind, title: nextTitle,
    terminalId: terminalId || undefined, agentControlled: current.terminalId === terminalId && current.agentControlled,
    terminalSandbox: current.terminalId === terminalId ? current.terminalSandbox : undefined };
  next.panes.forEach((pane: DesktopDockPane): void => {
    const index = pane.tabs.findIndex(match);
    if (index >= 0) { pane.tabs[index] = updated; }
  });
  const index = next.floats.findIndex((panel: DesktopDockFloat): boolean => match(panel.tab));
  if (index >= 0) { next.floats[index] = { tab: updated, rect: next.floats[index].rect }; }
  return next;
}

export function desktopDockProjectTerminals(layout: DesktopDockLayout, metadata: Map<string, DesktopAgentTerminalBinding>,
  ended: Set<string>): DesktopDockLayout {
  const tabProjection = (tab: DesktopDockTab): DesktopDockTab => {
    const info = tab.kind === DesktopDockKind.TERMINAL && tab.terminalId ? metadata.get(tab.terminalId) : undefined;
    const title = info?.title || tab.title;
    if (info === undefined || (title === tab.title && info.agentControlled === (tab.agentControlled ?? false) &&
      info.sandboxMode === (tab.terminalSandbox ?? ''))) { return tab; }
    return { id: tab.id, kind: tab.kind, terminalId: tab.terminalId, title: title,
      agentControlled: info.agentControlled, terminalSandbox: info.sandboxMode };
  };
  let projected = layout;
  for (let index = layout.panes.length - 1; index >= 0; index--) {
    for (const tab of layout.panes[index].tabs) {
      if (tab.kind === DesktopDockKind.TERMINAL && tab.terminalId && ended.has(tab.terminalId)) {
        projected = desktopDockCloseTab(projected, index, tab.id);
      }
    }
  }
  for (const panel of layout.floats) {
    if (panel.tab.kind === DesktopDockKind.TERMINAL && panel.tab.terminalId && ended.has(panel.tab.terminalId)) {
      projected = desktopDockCloseFloat(projected, panel.tab.id);
    }
  }
  const updates = new Map<string, DesktopDockTab>();
  const collect = (tab: DesktopDockTab): void => {
    const updated = tabProjection(tab);
    if (updated !== tab) { updates.set(tab.id, updated); }
  };
  projected.panes.forEach((pane: DesktopDockPane): void => pane.tabs.forEach(collect));
  projected.floats.forEach((panel: DesktopDockFloat): void => collect(panel.tab));
  if (updates.size === 0) { return projected; }
  const next = copyDock(projected);
  next.panes.forEach((pane: DesktopDockPane): void => {
    pane.tabs = pane.tabs.map((tab: DesktopDockTab): DesktopDockTab => updates.get(tab.id) ?? tab);
  });
  next.floats = next.floats.map((panel: DesktopDockFloat): DesktopDockFloat => {
    const tab = updates.get(panel.tab.id);
    return tab === undefined ? panel : { tab: tab, rect: panel.rect };
  });
  return next;
}

export function desktopDockOpen(layout: DesktopDockLayout, tab: DesktopDockTab, update: boolean = true,
  destination?: number): DesktopDockLayout {
  if (destination !== undefined && layout.panes[destination] !== undefined) {
    layout = desktopDockSeatFloat(layout, tab.id, destination);
    const existing = layout.panes.findIndex((pane: DesktopDockPane): boolean =>
      pane.tabs.some((item: DesktopDockTab): boolean => item.id === tab.id));
    if (existing >= 0 && existing !== destination) {
      layout = desktopDockMoveTab(layout, existing, tab.id, destination);
    }
    layout = desktopDockPresentation(layout, destination, true, layout.fullscreen, '');
  }
  const floating = layout.floats.findIndex((item: DesktopDockFloat): boolean => item.tab.id === tab.id);
  if (floating >= 0) {
    const next = copyDock(layout);
    const existing = next.floats.splice(floating, 1)[0];
    next.floats.push({ tab: update ? tab : existing.tab, rect: existing.rect });
    next.focusedFloat = tab.id;
    return next;
  }
  const next = copyDock(layout);
  const existing = next.panes.findIndex((pane: DesktopDockPane): boolean =>
    pane.tabs.some((item: DesktopDockTab): boolean => item.id === tab.id));
  if (existing >= 0) {
    const pane = next.panes[existing];
    const index = pane.tabs.findIndex((item: DesktopDockTab): boolean => item.id === tab.id);
    if (update) { pane.tabs[index] = tab; }
    pane.active = tab.id;
    next.focus = existing;
  } else {
    const pane = next.panes[next.focus];
    pane.tabs.push(tab);
    pane.active = tab.id;
  }
  next.expanded = true;
  next.focusedFloat = '';
  return next;
}

/** Update the selected file and view controls of an existing durable review tab. */
export function desktopDockUpdateChangeLocation(layout: DesktopDockLayout, pane: number, id: string,
  activeSession: string, sourceSession: string, location: DesktopChangeLocation): DesktopDockLayout {
  if (!sourceSession || !Number.isSafeInteger(location.index) || location.index < 0) { return layout; }
  const tabIndex = pane < 0 ? layout.floats.findIndex((panel: DesktopDockFloat): boolean => panel.tab.id === id) :
    layout.panes[pane]?.tabs.findIndex((candidate: DesktopDockTab): boolean => candidate.id === id) ?? -1;
  if (tabIndex < 0) { return layout; }
  const tab = pane < 0 ? layout.floats[tabIndex].tab : layout.panes[pane].tabs[tabIndex];
  const previous = tab.changeLocation;
  if (tab.kind !== DesktopDockKind.CHANGES || (tab.sourceSessionId ?? activeSession) !== sourceSession ||
    tab.changes?.summary.applied === true || previous === undefined || previous.sequence !== location.sequence) {
    return layout;
  }
  if (previous.index === location.index && previous.split === location.split && previous.wrap === location.wrap) {
    return layout;
  }
  const updated: DesktopDockTab = { id: tab.id, kind: tab.kind, title: tab.title, changes: tab.changes,
    changeLocation: location, sourceSessionId: tab.sourceSessionId };
  const next = copyDock(layout);
  if (pane < 0) { next.floats[tabIndex] = { tab: updated, rect: next.floats[tabIndex].rect }; }
  else { next.panes[pane].tabs[tabIndex] = updated; }
  return next;
}

export function desktopDockReplaceGuide(layout: DesktopDockLayout, pane: number, guide: string,
  tab: DesktopDockTab): DesktopDockLayout {
  const matches = (candidate: DesktopDockTab): boolean => candidate.id === guide && candidate.kind === DesktopDockKind.GUIDE;
  const index = pane < 0 ? layout.floats.findIndex((panel: DesktopDockFloat): boolean => matches(panel.tab)) :
    layout.panes[pane]?.tabs.findIndex(matches) ?? -1;
  if (index < 0 || tab.kind === DesktopDockKind.GUIDE ||
    layout.panes.some((owner: DesktopDockPane): boolean => owner.tabs.some((item: DesktopDockTab): boolean => item.id === tab.id)) ||
    layout.floats.some((panel: DesktopDockFloat): boolean => panel.tab.id === tab.id)) { return layout; }
  const next = copyDock(layout);
  if (pane < 0) {
    next.floats[index] = { tab: tab, rect: next.floats[index].rect };
    return desktopDockFocusFloat(next, tab.id);
  }
  next.panes[pane].tabs[index] = tab;
  next.panes[pane].active = tab.id;
  return desktopDockPresentation(next, pane, true, next.fullscreen, '');
}

export function desktopDockOpenPage(layout: DesktopDockLayout, pane: number, kind: DesktopDockKind,
  title: string, occurrence: string, guideId: string = ''): DesktopDockLayout {
  const target = layout.panes[pane];
  const guide = guideId ? (pane < 0 ? layout.floats.find((panel: DesktopDockFloat): boolean =>
    panel.tab.id === guideId)?.tab : target?.tabs.find((tab: DesktopDockTab): boolean => tab.id === guideId)) : undefined;
  if ((guideId && guide?.kind !== DesktopDockKind.GUIDE) || (!guideId && target === undefined)) { return layout; }
  const existing = target?.tabs.find((tab: DesktopDockTab): boolean => tab.kind === kind);
  if (existing !== undefined) {
    const next = desktopDockOpen(layout, existing, false, pane);
    return guideId ? desktopDockCloseTab(next, pane, guideId) : next;
  }
  const hasLegacyId = layout.panes.some((owner: DesktopDockPane): boolean => owner.tabs.some(
    (tab: DesktopDockTab): boolean => tab.id === kind)) ||
    layout.floats.some((panel: DesktopDockFloat): boolean => panel.tab.id === kind);
  const tab: DesktopDockTab = {
    id: hasLegacyId ? desktopDockResourceId(kind, occurrence) : kind, kind: kind, title: title
  };
  return guideId ? desktopDockReplaceGuide(layout, pane, guideId, tab) : desktopDockOpen(layout, tab, false, pane);
}

export function desktopDockUniquePage(kind: DesktopDockKind): boolean {
  return kind === DesktopDockKind.GUIDE || kind === DesktopDockKind.FILES || kind === DesktopDockKind.TIMELINE ||
    kind === DesktopDockKind.PLUGIN;
}

export function desktopDockResolvePlanTitle(layout: DesktopDockLayout, tabId: string, activeSession: string,
  planOwner: string, document: DesktopPlanDocument, title: string): DesktopDockLayout {
  if (!activeSession || !planOwner || !document.callId || !title) { return layout; }
  const matches = (tab: DesktopDockTab): boolean =>
    tab.id === tabId && tab.kind === DesktopDockKind.PLAN && (tab.sourceSessionId ?? activeSession) === planOwner &&
    tab.plan?.callId === document.callId && tab.plan?.sequence === document.sequence;
  const paneIndex = layout.panes.findIndex((pane: DesktopDockPane): boolean => pane.tabs.some(matches));
  const tabIndex = paneIndex >= 0 ? layout.panes[paneIndex].tabs.findIndex(matches) : -1;
  const floatIndex = paneIndex >= 0 ? -1 : layout.floats.findIndex((panel: DesktopDockFloat): boolean => matches(panel.tab));
  const tab = paneIndex >= 0 ? layout.panes[paneIndex].tabs[tabIndex] : layout.floats[floatIndex]?.tab;
  if (tab === undefined || (tab.title === title && tab.planTitleResolved === true)) { return layout; }
  const updated: DesktopDockTab = { id: tab.id, kind: tab.kind, title: title, plan: tab.plan,
    sourceSessionId: tab.sourceSessionId, planTitleResolved: true };
  const next = copyDock(layout);
  if (paneIndex >= 0) {
    next.panes[paneIndex].tabs[tabIndex] = updated;
  } else {
    next.floats[floatIndex] = { tab: updated, rect: layout.floats[floatIndex].rect };
  }
  return next;
}

export function desktopDockSelect(layout: DesktopDockLayout, pane: number, tab: string): DesktopDockLayout {
  if (!layout.panes[pane]?.tabs.some((item: DesktopDockTab): boolean => item.id === tab)) { return layout; }
  const next = copyDock(layout);
  next.focus = pane;
  next.focusedFloat = '';
  next.panes[pane].active = tab;
  return next;
}

export function desktopDockBrowserAddress(layout: DesktopDockLayout, id: string, href: string,
  title: string, history?: DesktopBrowserHistory): DesktopDockLayout {
  const next = copyDock(layout);
  const owner = next.panes.find((pane: DesktopDockPane): boolean => pane.tabs.some(
    (tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.BROWSER && tab.id === id));
  const index = owner?.tabs.findIndex((tab: DesktopDockTab): boolean => tab.id === id) ?? -1;
  const floating = next.floats.findIndex((row: DesktopDockFloat): boolean =>
    row.tab.kind === DesktopDockKind.BROWSER && row.tab.id === id);
  const tab = owner?.tabs[index] ?? next.floats[floating]?.tab;
  if (tab === undefined || (tab.browserAddress === href && tab.title === title && !tab.restoreBrowser &&
    (history === undefined || sameDesktopBrowserHistory(tab.browserHistory, history)))) { return layout; }
  const updated: DesktopDockTab = { id: id, kind: DesktopDockKind.BROWSER, title: title, browserAddress: href,
    browserHistory: history ?? (tab.browserAddress === href ? tab.browserHistory : undefined) };
  if (owner !== undefined && index >= 0) {
    owner.tabs[index] = updated;
  } else if (floating >= 0) {
    next.floats[floating] = { tab: updated, rect: next.floats[floating].rect };
  }
  return next;
}

export function desktopDockNavigatePreview(layout: DesktopDockLayout, path: string, name: string,
  sourceSessionId?: string, replaceId?: string, line?: number): DesktopDockLayout {
  if (!path) { return layout; }
  const tabs = layout.panes.flatMap((pane: DesktopDockPane): DesktopDockTab[] => pane.tabs)
    .concat(layout.floats.map((panel: DesktopDockFloat): DesktopDockTab => panel.tab));
  const existing = tabs.find((tab: DesktopDockTab): boolean => tab.kind === DesktopDockKind.PREVIEW &&
    tab.sourceSessionId === sourceSessionId && tab.file?.path === path);
  if (existing !== undefined) {
    if (existing.id === replaceId) { return layout; }
    // 同一文件带新的行号进来：保留页签身份，只把行号换成这次的目标，让面板重新定位。
    if (line === undefined || existing.file?.line === line) { return desktopDockOpen(layout, existing, false); }
    const next = copyDock(layout);
    const retarget: DesktopDockTab = { id: existing.id, kind: DesktopDockKind.PREVIEW, title: existing.title,
      file: { path: path, name: name, line: line }, sourceSessionId: existing.sourceSessionId };
    for (const pane of next.panes) {
      const index = pane.tabs.findIndex((candidate: DesktopDockTab): boolean => candidate.id === existing.id);
      if (index >= 0) { pane.tabs[index] = retarget; return next; }
    }
    const floating = next.floats.findIndex((panel: DesktopDockFloat): boolean => panel.tab.id === existing.id);
    if (floating >= 0) { next.floats[floating] = { tab: retarget, rect: next.floats[floating].rect }; }
    return next;
  }
  const replace = tabs.find((tab: DesktopDockTab): boolean =>
    tab.id === replaceId && tab.kind === DesktopDockKind.PREVIEW && tab.sourceSessionId === sourceSessionId);
  const resourceId = desktopDockResourceId('file', path, sourceSessionId);
  let id = replace?.id ?? resourceId;
  if (replace === undefined && tabs.some((tab: DesktopDockTab): boolean => tab.id === id)) {
    const used = new Set<string>(tabs.map((tab: DesktopDockTab): string => tab.id));
    let suffix = 1;
    do {
      id = 'file-slot:' + JSON.stringify([resourceId, suffix++]);
    } while (used.has(id));
  }
  const preview: DesktopDockTab = { id: id, kind: DesktopDockKind.PREVIEW, title: name || path,
    file: line === undefined ? { path: path, name: name } : { path: path, name: name, line: line },
    sourceSessionId: sourceSessionId };
  if (replace === undefined) { return desktopDockOpen(layout, preview, false); }
  const next = copyDock(layout);
  for (const pane of next.panes) {
    const index = pane.tabs.findIndex((tab: DesktopDockTab): boolean => tab.id === id);
    if (index >= 0) {
      pane.tabs[index] = preview;
      return next;
    }
  }
  const index = next.floats.findIndex((panel: DesktopDockFloat): boolean => panel.tab.id === id);
  if (index >= 0) { next.floats[index] = { tab: preview, rect: next.floats[index].rect }; }
  return next;
}

export function desktopDockOpenPreviewIn(layout: DesktopDockLayout, path: string, name: string,
  sourceSessionId: string | undefined, floating: boolean, rect: DesktopDockRect, root: string = ''): DesktopDockLayout {
  if (!path) { return layout; }
  const relative = desktopFileNavigatorRelativePath(path, root);
  const same = (tab: DesktopDockTab): boolean => {
    const existing = tab.file?.path ?? '';
    return tab.kind === DesktopDockKind.PREVIEW && tab.sourceSessionId === sourceSessionId &&
      (existing === path || (!!relative && desktopFileNavigatorRelativePath(existing, root) === relative));
  };
  const owner = layout.panes.findIndex((pane: DesktopDockPane): boolean => pane.tabs.some(same));
  const docked = layout.panes[owner]?.tabs.find(same);
  const detached = layout.floats.find((panel: DesktopDockFloat): boolean => same(panel.tab));
  if (floating) {
    if (detached !== undefined) { return desktopDockFocusFloat(layout, detached.tab.id); }
    if (docked !== undefined) { return desktopDockFloat(layout, owner, docked.id, rect); }
  } else {
    if (docked !== undefined) { return desktopDockOpen(layout, docked, false); }
    if (detached !== undefined) { return desktopDockSeatFloat(layout, detached.tab.id); }
  }
  const opened = desktopDockNavigatePreview(layout, path, name, sourceSessionId);
  if (!floating || opened === layout) { return opened; }
  const floated = desktopDockFloat(opened, opened.focus, opened.panes[opened.focus].active, rect);
  // Match the previous active tab even when the fresh resource was appended after an inactive one.
  const previous = layout.panes[layout.focus];
  const pane = floated.panes.find((candidate: DesktopDockPane): boolean => candidate.id === previous.id);
  if (pane !== undefined) { pane.active = previous.active; }
  return desktopDockPresentation(floated, floated.focus, layout.expanded, layout.fullscreen);
}

function removeTab(pane: DesktopDockPane, index: number): DesktopDockTab {
  const tab = pane.tabs.splice(index, 1)[0];
  if (pane.active === tab.id) { pane.active = pane.tabs[Math.min(index, pane.tabs.length - 1)]?.id ?? ''; }
  return tab;
}

export function desktopDockCloseTab(layout: DesktopDockLayout, pane: number, tab: string): DesktopDockLayout {
  const index = layout.panes[pane]?.tabs.findIndex((item: DesktopDockTab): boolean => item.id === tab) ?? -1;
  if (index < 0) { return layout; }
  const next = copyDock(layout);
  removeTab(next.panes[pane], index);
  settleEmptyPane(next, pane);
  return next;
}

export function desktopDockSplit(layout: DesktopDockLayout, side: number = 1): DesktopDockLayout {
  if (layout.panes.length > 1) { return layout; }
  const next = copyDock(layout);
  next.panes.splice(side, 0, { id: 1 - layout.panes[0].id, tabs: [], active: '' });
  next.focus = side;
  next.focusedFloat = '';
  next.expanded = true;
  next.fraction = 0.5;
  return next;
}

export function desktopDockMerge(layout: DesktopDockLayout, target: number): DesktopDockLayout {
  if (layout.panes.length !== 2 || target < 0 || target > 1) { return layout; }
  const next = copyDock(layout);
  const keep = next.panes[target];
  const from = next.panes[1 - target];
  keep.tabs.push(...from.tabs.filter((tab: DesktopDockTab): boolean =>
    !desktopDockUniquePage(tab.kind) || !keep.tabs.some((existing: DesktopDockTab): boolean => existing.kind === tab.kind)));
  if (!keep.active) { keep.active = from.active; }
  next.panes = [keep];
  next.focus = 0;
  next.focusedFloat = '';
  next.fraction = 0.5;
  return next;
}

export function desktopDockMoveTab(layout: DesktopDockLayout, from: number, id: string, to: number = 1 - from,
  before: string = ''): DesktopDockLayout {
  const index = layout.panes[from]?.tabs.findIndex((tab: DesktopDockTab): boolean => tab.id === id) ?? -1;
  if (index < 0 || layout.panes[to] === undefined || id === before) { return layout; }
  const kind = layout.panes[from].tabs[index].kind;
  if (from !== to && desktopDockUniquePage(kind)) {
    const existing = layout.panes[to].tabs.find((tab: DesktopDockTab): boolean => tab.kind === kind);
    if (existing !== undefined) { return desktopDockSelect(layout, to, existing.id); }
  }
  const next = copyDock(layout);
  const tab = removeTab(next.panes[from], index);
  const target = next.panes[to];
  const insertion = target.tabs.findIndex((item: DesktopDockTab): boolean => item.id === before);
  target.tabs.splice(insertion < 0 ? target.tabs.length : insertion, 0, tab);
  target.active = id;
  next.focus = to;
  next.focusedFloat = '';
  return next;
}

function settleEmptyPane(layout: DesktopDockLayout, pane: number): void {
  if (layout.panes.length > 1 && layout.panes[pane].tabs.length === 0) {
    layout.panes.splice(pane, 1);
    layout.focus = 0;
    layout.fraction = 0.5;
  }
}

export function desktopDockFloat(layout: DesktopDockLayout, pane: number, id: string,
  rect: DesktopDockRect): DesktopDockLayout {
  const index = layout.panes[pane]?.tabs.findIndex((tab: DesktopDockTab): boolean => tab.id === id) ?? -1;
  if (index < 0) { return layout; }
  const next = copyDock(layout);
  next.floats.push({ tab: removeTab(next.panes[pane], index), rect: rect });
  settleEmptyPane(next, pane);
  next.focusedFloat = id;
  return next;
}

export function desktopDockFocusFloat(layout: DesktopDockLayout, id: string): DesktopDockLayout {
  const index = layout.floats.findIndex((item: DesktopDockFloat): boolean => item.tab.id === id);
  if (index < 0 || layout.focusedFloat === id) { return layout; }
  const next = copyDock(layout);
  next.floats.push(next.floats.splice(index, 1)[0]);
  next.focusedFloat = id;
  return next;
}

export function desktopDockFloatPosition(layout: DesktopDockLayout, id: string, rect: DesktopDockRect): DesktopDockLayout {
  const index = layout.floats.findIndex((item: DesktopDockFloat): boolean => item.tab.id === id);
  if (index < 0) { return layout; }
  const next = copyDock(layout);
  next.floats[index] = { tab: next.floats[index].tab, rect: rect };
  return next;
}

export function desktopDockCloseFloat(layout: DesktopDockLayout, id: string): DesktopDockLayout {
  const index = layout.floats.findIndex((item: DesktopDockFloat): boolean => item.tab.id === id);
  if (index < 0) { return layout; }
  const next = copyDock(layout);
  next.floats.splice(index, 1);
  if (next.focusedFloat === id) { next.focusedFloat = next.floats[next.floats.length - 1]?.tab.id ?? ''; }
  return next;
}

export function desktopDockSeatFloat(layout: DesktopDockLayout, id: string, pane: number = layout.focus,
  before: string = ''): DesktopDockLayout {
  const index = layout.floats.findIndex((item: DesktopDockFloat): boolean => item.tab.id === id);
  if (index < 0 || layout.panes[pane] === undefined) { return layout; }
  const kind = layout.floats[index].tab.kind;
  if (desktopDockUniquePage(kind)) {
    const existing = layout.panes[pane].tabs.find((tab: DesktopDockTab): boolean => tab.kind === kind);
    if (existing !== undefined) { return desktopDockSelect(layout, pane, existing.id); }
  }
  const next = copyDock(layout);
  const tab = next.floats.splice(index, 1)[0].tab;
  const target = next.panes[pane];
  const insertion = target.tabs.findIndex((item: DesktopDockTab): boolean => item.id === before);
  target.tabs.splice(insertion < 0 ? target.tabs.length : insertion, 0, tab);
  target.active = id;
  next.focus = pane;
  next.focusedFloat = '';
  next.expanded = true;
  return next;
}

export function desktopDockFloatRect(rect: DesktopDockRect, width: number, height: number): DesktopDockRect {
  const maxWidth = Math.max(1, width - 12);
  const maxHeight = Math.max(1, height - 50);
  // dockkit `FLOAT_MIN_SIZE`（engine/constraints.ts:19）= 220 × 140；默认尺寸 380 × 300
  // （:16）只用于新浮板，这里只守住最小尺寸，再用视口夹住。
  const panelWidth = Math.min(maxWidth, Math.max(Math.min(220, maxWidth), rect.width));
  const panelHeight = Math.min(maxHeight, Math.max(Math.min(140, maxHeight), rect.height));
  return { x: Math.max(6, Math.min(width - panelWidth - 6, rect.x)),
    y: Math.max(44, Math.min(height - panelHeight - 6, rect.y)), width: panelWidth, height: panelHeight };
}
