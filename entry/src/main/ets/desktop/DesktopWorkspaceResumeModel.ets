import { getArray, getBoolean, getNumber, getString, parseJson } from 'connection';

export const DESKTOP_RESUME_GROUP_LIMIT: number = 5;
export const DESKTOP_RESUME_SESSION_LIMIT: number = 12;
export const DESKTOP_RESUME_MESSAGE_LIMIT: number = 6;
export const DESKTOP_RESUME_MESSAGE_CHARS: number = 640;
export const DESKTOP_RESUME_TITLE_CHARS: number = 120;
const RESUME_ID_LIMIT: number = 192;
const RESUME_JSON_LIMIT: number = 16384;

export interface DesktopWorkspaceResumeSession {
  id: string;
  title: string;
}

export interface DesktopWorkspaceResumeGroup {
  id: string;
  title: string;
  sessions: DesktopWorkspaceResumeSession[];
}

export interface DesktopWorkspaceResumeMessage {
  id: string;
  user: boolean;
  text: string;
}

/** App-private presentation only. These records never become live session models or authorization. */
export interface DesktopWorkspaceResumeSnapshot {
  version: number;
  origin: string;
  scope: string;
  workspaceId: string;
  sessionId: string;
  groups: DesktopWorkspaceResumeGroup[];
  messages: DesktopWorkspaceResumeMessage[];
}

export function desktopWorkspaceResumeText(text: string, limit: number): string {
  const body = text.trim();
  if (limit <= 0) { return ''; }
  if (body.length <= limit) { return body; }
  const clipped = body.slice(0, limit - 1);
  const last = clipped.charCodeAt(clipped.length - 1);
  const prefix = last >= 0xD800 && last <= 0xDBFF ? clipped.slice(0, -1) : clipped;
  return prefix + '…';
}

export function desktopWorkspaceResumeSession(preview: DesktopWorkspaceResumeSnapshot,
  id: string): DesktopWorkspaceResumeSession | undefined {
  for (const group of preview.groups) {
    const item = group.sessions.find((row: DesktopWorkspaceResumeSession): boolean => row.id === id);
    if (item !== undefined) { return item; }
  }
  return undefined;
}

export function readDesktopWorkspaceResumeSnapshot(raw: string, origin: string,
  scope: string): DesktopWorkspaceResumeSnapshot | undefined {
  if (!origin || !scope || scope.length > 1024 || raw.length === 0 || raw.length > RESUME_JSON_LIMIT) { return undefined; }
  const value = parseJson(raw);
  if (getNumber(value, 'version') !== 2 || getString(value, 'origin') !== origin ||
    getString(value, 'scope') !== scope) { return undefined; }
  const workspaceId = getString(value, 'workspaceId');
  const sessionId = getString(value, 'sessionId') ?? '';
  const groupRows = getArray(value, 'groups');
  const messageRows = getArray(value, 'messages');
  if (workspaceId === undefined || workspaceId.length > RESUME_ID_LIMIT ||
    sessionId.length > RESUME_ID_LIMIT || groupRows === undefined || groupRows.length === 0 ||
    groupRows.length > DESKTOP_RESUME_GROUP_LIMIT || messageRows === undefined ||
    messageRows.length > DESKTOP_RESUME_MESSAGE_LIMIT || (!sessionId && messageRows.length > 0)) { return undefined; }
  const groups: DesktopWorkspaceResumeGroup[] = [];
  const knownGroups = new Set<string>();
  const knownSessions = new Set<string>();
  let hasSelected = false;
  for (const row of groupRows) {
    const id = getString(row, 'id');
    const title = getString(row, 'title') ?? '';
    const sessionRows = getArray(row, 'sessions');
    if (id === undefined || id.length > RESUME_ID_LIMIT || !title || title.length > DESKTOP_RESUME_TITLE_CHARS ||
      knownGroups.has(id) || sessionRows === undefined) { return undefined; }
    knownGroups.add(id);
    const sessions: DesktopWorkspaceResumeSession[] = [];
    for (const item of sessionRows) {
      const key = getString(item, 'id') ?? '';
      const label = getString(item, 'title') ?? '';
      if (!key || key.length > RESUME_ID_LIMIT || !label || label.length > DESKTOP_RESUME_TITLE_CHARS ||
        knownSessions.has(key) || knownSessions.size >= DESKTOP_RESUME_SESSION_LIMIT) { return undefined; }
      knownSessions.add(key);
      sessions.push({ id: key, title: label });
      if (key === sessionId && id === workspaceId) { hasSelected = true; }
    }
    groups.push({ id: id, title: title, sessions: sessions });
  }
  if (sessionId && !hasSelected) { return undefined; }
  const messages: DesktopWorkspaceResumeMessage[] = [];
  for (const row of messageRows) {
    const id = getString(row, 'id') ?? '';
    const body = getString(row, 'text') ?? '';
    const user = getBoolean(row, 'user');
    if (!id || id.length > RESUME_ID_LIMIT || !body || body.length > DESKTOP_RESUME_MESSAGE_CHARS || user === undefined ||
      messages.some((message: DesktopWorkspaceResumeMessage): boolean => message.id === id)) { return undefined; }
    messages.push({ id: id, user: user, text: body });
  }
  return { version: 2, origin: origin, scope: scope, workspaceId: workspaceId, sessionId: sessionId,
    groups: groups, messages: messages };
}

export function encodeDesktopWorkspaceResumeSnapshot(value: DesktopWorkspaceResumeSnapshot): string {
  const json = JSON.stringify(value);
  return readDesktopWorkspaceResumeSnapshot(json, value.origin, value.scope) === undefined ? '' : json;
}
