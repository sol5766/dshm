import { common } from '@kit.AbilityKit';
import { DesktopNativeDestination, readDesktopNativeDestination } from './DesktopWorkspaceHandoff';
import { desktopPreferences } from './DesktopPreferencesCache';

// Store navigation only. The live host still owns plugin and schedule data.
const LAST_PAGE_STORE: string = 'dshm_desktop_last_page';
const MAX_PAGE_SIZE: number = 4096;

function pageKey(origin: string, scope: string): string {
  return JSON.stringify([origin, scope]);
}

function navigationOnly(from: DesktopNativeDestination): DesktopNativeDestination {
  const page: DesktopNativeDestination = { host: from.host, sessionId: '', parentId: '', mode: '',
    preserveSession: true, settings: from.settings };
  if (from.plugin !== undefined) {
    page.plugin = { kind: from.plugin.kind, name: from.plugin.name, rowId: from.plugin.rowId, entryId: from.plugin.entryId };
  }
  if (from.schedule !== undefined) {
    page.schedule = { filter: from.schedule.filter, taskId: from.schedule.taskId, records: from.schedule.records };
  }
  return page;
}

export function readDesktopLastPage(context: common.Context, origin: string, scope: string): DesktopNativeDestination | undefined {
  if (!origin || !scope) { return undefined; }
  try {
    const text = desktopPreferences(context, LAST_PAGE_STORE).getSync(pageKey(origin, scope), '');
    if (typeof text !== 'string' || !text || text.length > MAX_PAGE_SIZE) { return undefined; }
    const page = readDesktopNativeDestination(text);
    if (page === undefined || page.host !== origin || page.preserveSession !== true || page.sessionId ||
      (!page.plugin && !page.schedule && !page.settings)) { return undefined; }
    return navigationOnly(page);
  } catch (_) { return undefined; }
}

export function saveDesktopLastPage(context: common.Context, page: DesktopNativeDestination, scope: string): void {
  if (!page.host || !scope) { return; }
  try {
    const store = desktopPreferences(context, LAST_PAGE_STORE);
    const route = page.plugin || page.schedule || page.settings ? JSON.stringify(navigationOnly(page)) : '';
    const text = route.length <= MAX_PAGE_SIZE ? route : '';
    const key = pageKey(page.host, scope);
    if (store.getSync(key, '') === text) { return; }
    if (text) { store.putSync(key, text); } else { store.deleteSync(key); }
    store.flush().catch((): void => {});
  } catch (_) {}
}
