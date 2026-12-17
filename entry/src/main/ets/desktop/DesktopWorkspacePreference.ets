import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { getArray, getNumber, getString, parseJson, parseTarget } from 'connection';
import type { DesktopSubagentEntry } from './DesktopSubagents';
import { encodeDesktopWorkspaceResumeSnapshot, readDesktopWorkspaceResumeSnapshot } from './DesktopWorkspaceResumeModel';
import { desktopPreferences } from './DesktopPreferencesCache';
import type { DesktopWorkspaceResumeSnapshot } from './DesktopWorkspaceResumeModel';

export const DESKTOP_WORKSPACE_PAGE: string = 'pages/DesktopWorkspace';
export const WEB_WORKSPACE_PAGE: string = 'pages/WebApp';
const PREFERENCES: string = 'dshm_desktop_workspace';
const KEY_ENABLED: string = 'enabled';
const KEY_APPEARANCE: string = 'appearance';
const KEY_CONVERSATION_WIDTH: string = 'conversationContentWidth';
const KEY_SESSION_PANEL_PINNED: string = 'sessionPanelPinned';
const KEY_SESSION_PANEL_SECTIONS: string = 'sessionPanelSectionOrder';
const KEY_LOCAL_RESUME: string = 'localSessionResumeV1';

export interface DesktopSavedChildSelection {
  workspaceId: string;
  children: DesktopSubagentEntry[];
}

export function readDesktopSavedChildSelection(value: string): DesktopSavedChildSelection | undefined {
  if (!value.startsWith('{')) { return undefined; }
  const raw = parseJson(value);
  const workspaceId = getString(raw, 'workspaceId') ?? '';
  const chain = getArray(raw, 'children');
  if (chain === undefined || chain.length === 0) { return undefined; }
  const ids = new Set<string>();
  const children: DesktopSubagentEntry[] = [];
  for (const row of chain) {
    const id = getString(row, 'id') ?? '';
    const parentId = getString(row, 'parentId') ?? '';
    const mode = getString(row, 'mode') ?? '';
    if (!id || !parentId || id === parentId || ids.has(id) || ids.has(parentId) ||
      (mode !== 'one-shot' && mode !== 'continuable' && mode !== 'unknown')) { return undefined; }
    if (children.length > 0 && children[children.length - 1].parentId !== id) { return undefined; }
    ids.add(id);
    children.push({ id: id, parentId: parentId, mode: mode, name: getString(row, 'name') || id,
      label: getString(row, 'label') ?? '', createdAt: getNumber(row, 'createdAt') ?? 0 });
  }
  return { workspaceId: workspaceId, children: children };
}

export function desktopWorkspaceEnabled(context: common.Context): boolean {
  // codex/arkts-ui 的桌面/2in1 档默认就是原生 ArkUI 工作台；只有用户在设置里主动
  // 「在 WebUI 打开」才落 false。缺失偏好或读失败时按原生档兜底，避免新装/迁移后的
  // 设备一上来掉进 WebUI（平板由 entry 产品承载时同样适用）。
  try {
    return desktopPreferences(context, PREFERENCES).getSync(KEY_ENABLED, true) !== false;
  } catch (_) {
    return true;
  }
}

export function desktopWorkspaceAppearance(context: common.Context): string {
  try {
    const value = desktopPreferences(context, PREFERENCES).getSync(KEY_APPEARANCE, 'system');
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch (_) {
    return 'system';
  }
}

export function readDesktopConversationWidth(context: common.Context): number | undefined {
  try {
    const width = desktopPreferences(context, PREFERENCES).getSync(KEY_CONVERSATION_WIDTH, 0);
    return typeof width === 'number' ? width : undefined;
  } catch (_) {
    return undefined;
  }
}

export function saveDesktopConversationWidth(context: common.Context, width: number): void {
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    prefs.putSync(KEY_CONVERSATION_WIDTH, width);
    prefs.flush().catch((): void => {});
  } catch (_) {}
}

export function readDesktopSessionPanelPinned(context: common.Context): boolean {
  try {
    return desktopPreferences(context, PREFERENCES).getSync(KEY_SESSION_PANEL_PINNED, true) !== false;
  } catch (_) {
    return true;
  }
}

export function saveDesktopSessionPanelPinned(context: common.Context, pinned: boolean): void {
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    prefs.putSync(KEY_SESSION_PANEL_PINNED, pinned);
    prefs.flush().catch((): void => {});
  } catch (_) {}
}

export function readDesktopSessionPanelSections(context: common.Context): string[] {
  try {
    const value = desktopPreferences(context, PREFERENCES).getSync(KEY_SESSION_PANEL_SECTIONS, '');
    return typeof value === 'string' && value ? value.split(',') : [];
  } catch (_) {
    return [];
  }
}

export function saveDesktopSessionPanelSections(context: common.Context, sections: string[]): void {
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    prefs.putSync(KEY_SESSION_PANEL_SECTIONS, sections.join(','));
    prefs.flush().catch((): void => {});
  } catch (_) {}
}

export async function setDesktopWorkspaceEnabled(context: common.Context, enabled: boolean,
  appearance?: string): Promise<void> {
  const prefs = await preferences.getPreferences(context, { name: PREFERENCES });
  await prefs.put(KEY_ENABLED, enabled);
  if (appearance !== undefined) {
    await prefs.put(KEY_APPEARANCE, appearance);
  }
  await prefs.flush();
}

export async function saveDesktopWorkspaceAppearance(context: common.Context, appearance: string): Promise<void> {
  const prefs = desktopPreferences(context, PREFERENCES);
  prefs.putSync(KEY_APPEARANCE, appearance);
  await prefs.flush();
}

/** A read-only viewport may hold its prior local snapshot during this exact publication. */
export const DESKTOP_WORKSPACE_LOCAL_PUBLICATION: string = 'dshDesktopWorkspaceLocalPublication';

export function desktopWorkspaceLocalPublicationKey(origin: string, scope: string): string {
  return origin + '|' + scope;
}

export function desktopWorkspaceSelectionHost(url: string): string {
  // Connection configures RPCs against this base URL. Launch tokens and paths are outside its identity.
  return parseTarget(url)?.address.baseUrl.toLowerCase() ?? '';
}

export function readDesktopWorkspaceSelection(context: common.Context, host: string): string {
  try {
    const value = desktopPreferences(context, PREFERENCES).getSync('selectedSession:' + host, '');
    return typeof value === 'string' ? value : '';
  } catch (_) {
    return '';
  }
}

export async function saveDesktopWorkspaceSelection(context: common.Context, host: string, sessionId: string): Promise<boolean> {
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    const key = 'selectedSession:' + host;
    if (sessionId) { prefs.putSync(key, sessionId); }
    else { prefs.deleteSync(key); }
    await prefs.flush();
    return true;
  } catch (_) {
    return false;
  }
}

export function readDesktopLocalWorkspaceResume(context: common.Context,
  origin: string, scope: string): DesktopWorkspaceResumeSnapshot | undefined {
  if (!origin || !scope) { return undefined; }
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    const text = prefs.getSync(KEY_LOCAL_RESUME, '');
    return typeof text === 'string' ? readDesktopWorkspaceResumeSnapshot(text, origin, scope) : undefined;
  } catch (_) { return undefined; }
}

export function saveDesktopLocalWorkspaceResume(context: common.Context, snapshot: DesktopWorkspaceResumeSnapshot): void {
  try {
    const text = encodeDesktopWorkspaceResumeSnapshot(snapshot);
    if (!text) { return; }
    const prefs = desktopPreferences(context, PREFERENCES);
    if (prefs.getSync(KEY_LOCAL_RESUME, '') === text) { return; }
    prefs.putSync(KEY_LOCAL_RESUME, text);
    prefs.flush().catch((): void => {});
  } catch (_) {}
}

export function forgetDesktopLocalWorkspaceResume(context: common.Context, origin: string, scope: string): void {
  if (!origin || !scope) { return; }
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    const stored = prefs.getSync(KEY_LOCAL_RESUME, '');
    if (typeof stored !== 'string' || readDesktopWorkspaceResumeSnapshot(stored, origin, scope) === undefined) { return; }
    prefs.deleteSync(KEY_LOCAL_RESUME);
    prefs.flush().catch((): void => {});
  } catch (_) {}
}
