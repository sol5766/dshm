import { getArray, getBoolean, getField, getNumber, getRecord, getString, parseJson } from 'connection';
import { desktopPluginSectionId } from './DesktopPluginSections';

export interface DesktopHandoffSubagent {
  parentSessionId: string;
  childSessionId: string;
  mode: string;
}

export interface DesktopPluginLocation {
  kind: 'list' | 'more' | 'item' | 'package' | 'row' | 'market';
  name: string;
  rowId: string;
  entryId?: string;
  query?: string;
}

export type DesktopCordisApproval = 'version' | 'plugin';

export interface DesktopCordisWebLocation {
  pluginId: string;
  packageId: string;
  requestId: string;
  approval?: DesktopCordisApproval;
}

export interface DesktopCordisNativeRow {
  pluginId: string;
  packageId?: string;
}

export interface DesktopCordisNativeLocation {
  rows: DesktopCordisNativeRow[];
}

export interface DesktopScheduleLocation {
  filter?: string;
  query?: string;
  taskId?: string;
  records?: boolean;
}

const SCHEDULE_FILTERS: string[] = ['active', 'paused', 'ended', 'all'];
const TERMINAL_SHELL_KEY: string = 'dsh.terminal.shell';
const TERMINAL_SHELL_CONTROL: RegExp = new RegExp('[\\x00-\\x1f\\x7f]');

export function desktopTerminalShellHint(path?: string): string | undefined {
  return path !== undefined && path.length <= 4096 && path.trim().length > 0 &&
    !TERMINAL_SHELL_CONTROL.test(path) ? path : undefined;
}

export function buildDesktopTerminalShellScript(path: string): string {
  const shell = desktopTerminalShellHint(path);
  if (shell === undefined) { return 'false'; }
  const key = JSON.stringify(TERMINAL_SHELL_KEY);
  const value = JSON.stringify(shell);
  return '(function () { try { if (localStorage.getItem(' + key + ') !== ' + value +
    ') localStorage.setItem(' + key + ', ' + value + '); return true; } catch (_) { return false; } })()';
}

function readScheduleLocation(value?: Object): DesktopScheduleLocation | undefined {
  if (value === undefined) { return undefined; }
  const filter = getString(value, 'filter');
  const taskId = getString(value, 'taskId') || undefined;
  return { filter: filter !== undefined && SCHEDULE_FILTERS.includes(filter) ? filter : undefined,
    query: getString(value, 'query'), taskId: taskId,
    records: taskId ? getBoolean(value, 'records') : undefined };
}

export interface DesktopWebDestination {
  host: string;
  sessionId: string;
  workspaceId: string;
  action: string;
  bundle: string;
  /** 输入框里已提交的文字；切换后由 WebUI 恢复成该会话的草稿。 */
  draft?: string;
  /** 会话列表的滚动位置（0–1）：首个可见条目的相对位置，切换后按比例还原。 */
  scrollRatio?: number;
  terminalShell?: string;
  plugin?: DesktopPluginLocation;
  cordis?: DesktopCordisWebLocation;
  settings?: string;
  schedule?: DesktopScheduleLocation;
  subagent?: DesktopHandoffSubagent;
}

export interface DesktopNativeDestination {
  host: string;
  sessionId: string;
  parentId: string;
  mode: string;
  /** WebUI 输入框里的文字；回到原生后落进该会话的草稿库。 */
  draft?: string;
  /** WebUI 会话列表的滚动位置（0–1）；回到原生后按比例还原。 */
  scrollRatio?: number;
  terminalShell?: string;
  plugin?: DesktopPluginLocation;
  cordis?: DesktopCordisNativeLocation;
  settings?: string;
  schedule?: DesktopScheduleLocation;
  preserveSession?: boolean;
  ancestors?: DesktopHandoffSubagent[];
}

interface DesktopSettingsSectionPair {
  web: string;
  native: string;
}

const DESKTOP_SETTINGS_SECTIONS: DesktopSettingsSectionPair[] = [
  { web: 'general', native: 'settings.general' },
  { web: 'models', native: 'settings.models' },
  { web: 'agent-presets', native: 'settings.presets' },
  { web: 'plugins', native: 'settings.plugins' },
  { web: 'account', native: 'account' },
  { web: 'remote-connection', native: 'remote-connection' },
  { web: 'dshm-cloud-sync', native: 'dshm-cloud-sync' }
];

export function desktopWebSettingsSection(section: string): string {
  return DESKTOP_SETTINGS_SECTIONS.find((pair: DesktopSettingsSectionPair): boolean => pair.native === section)?.web ?? '';
}

// The WebUI remote connection plugin omits its settings panel when dshDesktop is present.
export function desktopCompatibilitySettingsSection(section: string): string {
  const web: string = desktopWebSettingsSection(section);
  return web === 'remote-connection' ? '' : web;
}

function desktopNativeSettingsSection(section: string): string {
  return DESKTOP_SETTINGS_SECTIONS.find((pair: DesktopSettingsSectionPair): boolean => pair.web === section)?.native ?? '';
}

function readCordisLocation(value?: Object): DesktopCordisNativeLocation | undefined {
  const rows: DesktopCordisNativeRow[] = [];
  for (const raw of getArray(value, 'rows') ?? []) {
    const pluginId = getString(raw, 'pluginId');
    if (pluginId) { rows.push({ pluginId: pluginId, packageId: getString(raw, 'packageId') || undefined }); }
  }
  return rows.length > 0 ? { rows: rows } : undefined;
}

export interface DesktopWebContext {
  appearance: string;
  destination?: DesktopNativeDestination;
  hasDraft?: boolean;
  /** WebUI 当前会话输入框里的文字（可带回原生）。 */
  draft?: string;
  /** 该草稿里的引用条数；引用无法跨端还原，据此决定是否需要提示。 */
  draftReferences?: number;
}

function readPluginLocation(value?: Object): DesktopPluginLocation | undefined {
  const kind = getString(value, 'kind');
  if (kind === 'list' || kind === 'more') { return { kind: kind, name: '', rowId: '' }; }
  if (kind === 'market') {
    const location: DesktopPluginLocation = { kind: kind, name: '', rowId: '' };
    const query = getString(value, 'query');
    if (query !== undefined) { location.query = query; }
    return location;
  }
  const name = getString(value, 'name') ?? '';
  if (!name) { return undefined; }
  if (kind === 'item' || kind === 'package') { return { kind: kind, name: name, rowId: '' }; }
  const rowId = getString(value, 'rowId') ?? '';
  if (kind !== 'row' || !rowId) { return undefined; }
  return { kind: kind, name: name, rowId: rowId, entryId: getString(value, 'entryId') };
}

function readHandoffSubagent(value: Object | undefined, sessionId: string): DesktopHandoffSubagent | undefined {
  const parentId = getString(value, 'parentSessionId') ?? '';
  const mode = getString(value, 'mode') ?? '';
  if (!parentId || !sessionId || parentId === sessionId || getString(value, 'childSessionId') !== sessionId ||
    (mode !== 'one-shot' && mode !== 'continuable' && mode !== 'unknown')) { return undefined; }
  return { parentSessionId: parentId, childSessionId: sessionId, mode: mode };
}

function readHandoffAncestors(values: Object[] | undefined, childId: string, parentId: string): DesktopHandoffSubagent[] {
  const ancestors: DesktopHandoffSubagent[] = [];
  const visited = new Set<string>([childId, parentId]);
  let id = parentId;
  for (const value of values ?? []) {
    const ancestor = readHandoffSubagent(value, id);
    if (ancestor === undefined || visited.has(ancestor.parentSessionId)) { return []; }
    ancestors.push(ancestor);
    id = ancestor.parentSessionId;
    visited.add(id);
  }
  return ancestors;
}

const HANDOFF_DRAFT_LIMIT: number = 200000;

function readHandoffDraft(value: string | undefined): string | undefined {
  return value !== undefined && value.trim().length > 0 && value.length <= HANDOFF_DRAFT_LIMIT ? value : undefined;
}

function readHandoffScrollRatio(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

export function readDesktopWebDestination(value: string): DesktopWebDestination | undefined {
  if (!value) { return undefined; }
  const raw = parseJson(value);
  const host = getString(raw, 'host');
  if (!host) { return undefined; }
  const destination: DesktopWebDestination = { host: host, sessionId: getString(raw, 'sessionId') ?? '',
    workspaceId: getString(raw, 'workspaceId') ?? '', action: getString(raw, 'action') ?? '',
    bundle: getString(raw, 'bundle') ?? '' };
  const draft = readHandoffDraft(getString(raw, 'draft'));
  if (draft !== undefined) { destination.draft = draft; }
  const ratio = readHandoffScrollRatio(getNumber(raw, 'scrollRatio'));
  if (ratio !== undefined) { destination.scrollRatio = ratio; }
  const terminalShell = desktopTerminalShellHint(getString(raw, 'terminalShell'));
  if (terminalShell !== undefined) { destination.terminalShell = terminalShell; }
  const plugin = readPluginLocation(getRecord(raw, 'plugin'));
  if (plugin !== undefined) { destination.plugin = plugin; }
  if (destination.action === 'settings') {
    const settings = getString(raw, 'settings') ?? '';
    if (!desktopNativeSettingsSection(settings)) { return undefined; }
    destination.settings = settings;
  }
  if (destination.action === 'schedule') {
    destination.schedule = readScheduleLocation(getRecord(raw, 'schedule')) ?? {};
  }
  if (destination.action === 'cordis') {
    const cordis = getRecord(raw, 'cordis');
    const pluginId = getString(cordis, 'pluginId');
    if (!pluginId || !destination.sessionId) { return undefined; }
    const location: DesktopCordisWebLocation = { pluginId: pluginId, packageId: getString(cordis, 'packageId') ?? '',
      requestId: getString(cordis, 'requestId') ?? '' };
    if (getField(cordis, 'approval') !== undefined) {
      const approval = getString(cordis, 'approval');
      if ((approval !== 'version' && approval !== 'plugin') || !location.requestId || !location.packageId) {
        return undefined;
      }
      location.approval = approval;
    }
    destination.cordis = location;
  }
  if (getField(raw, 'subagent') !== undefined) {
    const child = readHandoffSubagent(getRecord(raw, 'subagent'), destination.sessionId);
    if (child === undefined) { return undefined; }
    destination.subagent = child;
  }
  return destination;
}

export function readDesktopNativeDestination(value: string): DesktopNativeDestination | undefined {
  if (!value) { return undefined; }
  const raw = parseJson(value);
  const host = getString(raw, 'host');
  const sessionId = getString(raw, 'sessionId');
  if (!host || sessionId === undefined) { return undefined; }
  const destination: DesktopNativeDestination = { host: host, sessionId: sessionId,
    parentId: getString(raw, 'parentId') ?? '', mode: getString(raw, 'mode') ?? '' };
  const draft = readHandoffDraft(getString(raw, 'draft'));
  if (draft !== undefined) { destination.draft = draft; }
  const ratio = readHandoffScrollRatio(getNumber(raw, 'scrollRatio'));
  if (ratio !== undefined) { destination.scrollRatio = ratio; }
  const terminalShell = desktopTerminalShellHint(getString(raw, 'terminalShell'));
  if (terminalShell !== undefined) { destination.terminalShell = terminalShell; }
  const plugin = readPluginLocation(getRecord(raw, 'plugin'));
  if (plugin !== undefined) { destination.plugin = plugin; }
  const cordis = readCordisLocation(getRecord(raw, 'cordis'));
  if (cordis !== undefined) { destination.cordis = cordis; }
  const settings = getString(raw, 'settings') ?? '';
  // 第三方原版分区（`plugin-section:<id>`）也要能读回来：上次停在「费用」这类分区，
  // 冷启/深链接才会回到同一页；只认固定映射表会把这一页静默丢掉、退回工作台。
  if (desktopWebSettingsSection(settings) || desktopPluginSectionId(settings).length > 0) {
    destination.settings = settings;
  }
  const schedule = readScheduleLocation(getRecord(raw, 'schedule'));
  if (schedule !== undefined) { destination.schedule = schedule; }
  if (getBoolean(raw, 'preserveSession') === true) { destination.preserveSession = true; }
  if (destination.parentId) {
    if (!sessionId || destination.parentId === sessionId ||
      (destination.mode !== 'one-shot' && destination.mode !== 'continuable' && destination.mode !== 'unknown')) {
      return undefined;
    }
    const ancestors = readHandoffAncestors(getArray(raw, 'ancestors'), sessionId, destination.parentId);
    if (ancestors.length > 0) { destination.ancestors = ancestors; }
  }
  return destination;
}

export function readDesktopWebContext(value: string, host: string): DesktopWebContext {
  const decoded = parseJson(value);
  const raw = typeof decoded === 'string' ? parseJson(decoded) : decoded;
  const draftFlag = getField(raw, 'hasDraft');
  const hasDraft = typeof draftFlag === 'boolean' ? draftFlag : undefined;
  const draft = readHandoffDraft(getString(raw, 'draft'));
  const scrollRatio = readHandoffScrollRatio(getNumber(raw, 'scrollRatio'));
  const referenceCount = getNumber(raw, 'draftReferences');
  const draftReferences = referenceCount !== undefined && Number.isSafeInteger(referenceCount) && referenceCount >= 0 ?
    referenceCount : undefined;
  const preference = getString(raw, 'appearance');
  const appearance = preference === 'light' || preference === 'dark' ? preference : 'system';
  const plugin = readPluginLocation(getRecord(raw, 'plugin'));
  const cordis = readCordisLocation(getRecord(raw, 'cordis'));
  const settings = desktopNativeSettingsSection(getString(raw, 'settings') ?? '');
  const schedule = readScheduleLocation(getRecord(raw, 'schedule'));
  const fallback: DesktopWebContext = { appearance: appearance, hasDraft: hasDraft, draft: draft,
    draftReferences: draftReferences };
  const terminalShell = desktopTerminalShellHint(getString(raw, 'terminalShell'));
  if (plugin !== undefined || cordis !== undefined || settings || schedule !== undefined || terminalShell !== undefined) {
    fallback.destination = { host: host, sessionId: '', parentId: '', mode: '', plugin: plugin, cordis: cordis,
      settings: settings || undefined, schedule: schedule, preserveSession: true };
    if (terminalShell !== undefined) { fallback.destination.terminalShell = terminalShell; }
    if (scrollRatio !== undefined) { fallback.destination.scrollRatio = scrollRatio; }
  }
  const selection = getRecord(raw, 'selection');
  if (selection === undefined) { return fallback; }
  const sessionId = getString(selection, 'sessionId') ?? '';
  const child = getRecord(selection, 'subagentAddress');
  if ((getField(selection, 'sessionId') !== undefined && !sessionId) ||
    (getField(selection, 'subagentAddress') !== undefined && child === undefined)) {
    return fallback;
  }
  const destination: DesktopNativeDestination = { host: host, sessionId: sessionId, parentId: '', mode: '' };
  if (draft !== undefined) { destination.draft = draft; }
  if (scrollRatio !== undefined) { destination.scrollRatio = scrollRatio; }
  if (terminalShell !== undefined) { destination.terminalShell = terminalShell; }
  if (child !== undefined) {
    const address = readHandoffSubagent(child, sessionId);
    if (address === undefined) { return fallback; }
    destination.parentId = address.parentSessionId;
    destination.mode = address.mode;
    const ancestors = readHandoffAncestors(getArray(raw, 'ancestors'), sessionId, address.parentSessionId);
    if (ancestors.length > 0) { destination.ancestors = ancestors; }
  }
  if (plugin !== undefined) { destination.plugin = plugin; }
  if (cordis !== undefined) { destination.cordis = cordis; }
  if (settings) { destination.settings = settings; }
  if (schedule !== undefined) { destination.schedule = schedule; }
  return { appearance: appearance, destination: destination, hasDraft: hasDraft, draft: draft,
    draftReferences: draftReferences };
}

export function buildDesktopWebContextScript(page: string): string {
  return "(function () {\n" +
    "  if (window !== window.top || location.origin + location.pathname !== " + JSON.stringify(page) + ") return null;\n" +
    "  var selection = null;\n" +
    "  var terminalShell;\n" +
    "  try { terminalShell = localStorage.getItem(" + JSON.stringify(TERMINAL_SHELL_KEY) + "); } catch (_) {}\n" +
    "  try { selection = JSON.parse(localStorage.getItem('dsh.sessions.current')); } catch (_) {}\n" +
    "  var plugin, panel = document.querySelector('[data-plugin-panel]');\n" +
    "  if (panel && panel.getClientRects().length) {\n" +
    "    var loc = function (key) {\n" +
    "      var el = panel.querySelector('[' + key + ']');\n" +
    "      return el && el.getClientRects().length ? el.getAttribute(key) : '';\n" +
    "    };\n" +
    "    var market = panel.querySelector('[data-plugin-tab=discover]');\n" +
    "    var search = market?.querySelector('[data-discover-toolbar] input[type=search]');\n" +
    "    var row = loc('data-plugin-row-detail'), item = loc('data-plugin-item-detail'), name = loc('data-plugin-detail');\n" +
    "    var split = row ? row.indexOf('#') : -1;\n" +
    "    if (market && market.getClientRects().length) {\n" +
    "      plugin = {kind:'market'};\n" +
    "      if (search && search.getClientRects().length) plugin.query = search.value;\n" +
    "    } else if (split > 0) plugin = {kind:'row',name:row.slice(0,split),rowId:row.slice(split+1)};\n" +
    "    else if (item) plugin = {kind:'item',name:item};\n" +
    "    else if (name) plugin = {kind:'package',name};\n" +
    "    else plugin = {kind:panel.querySelector('[data-plugin-group=more]') ? 'more' : 'list'};\n" +
    "  }\n" +
    "  var cordis, cordisPanel = document.querySelector('[data-cordis-panel]');\n" +
    "  if (cordisPanel && cordisPanel.getClientRects().length) {\n" +
    "    var rows = [];\n" +
    "    for (var el of cordisPanel.querySelectorAll('[data-cordis-row]')) {\n" +
    "      var pluginId = el.getAttribute('data-cordis-row');\n" +
    "      if (!pluginId || !el.getClientRects().length) continue;\n" +
    "      var rowHint = { pluginId: pluginId };\n" +
    "      var versions = el.querySelector('select');\n" +
    "      var option = versions?.selectedOptions[0];\n" +
    "      if (versions && versions.getClientRects().length && option?.value && !option.disabled) {\n" +
    "        rowHint.packageId = option.value;\n" +
    "      }\n" +
    "      rows.push(rowHint);\n" +
    "    }\n" +
    "    if (rows.length) cordis = { rows: rows };\n" +
    "  }\n" +
    "  var readAncestors = globalThis.__DSHM_READ_WORKSPACE_SUBAGENT_ANCESTORS__;\n" +
    "  var ancestors;\n" +
    "  if (selection?.subagentAddress && typeof readAncestors === 'function') {\n" +
    "    try { ancestors = readAncestors(selection.subagentAddress); } catch (_) {}\n" +
    "  }\n" +
    "  var settings = " + desktopWebSettingsMarkerScript() + ";\n" +
    "  var schedule = " + desktopWebScheduleLocationScript() + ";\n" +
    "  var visible = el => !!el && el.getClientRects().length > 0;\n" +
    "  var hasAttachment = seat => {\n" +
    "    return Array.from(seat.querySelectorAll('[role=group]')).some(rail => {\n" +
    "      if (!visible(rail) || !rail.hasAttribute('aria-label')) return false;\n" +
    "      var token = Array.from(rail.classList).find(c => /_rail$/i.test(c));\n" +
    "      if (!token) return false;\n" +
    "      var prefix = token.slice(0, token.lastIndexOf('_'));\n" +
    "      return Array.from(rail.children).some(item => visible(item) &&\n" +
    "        Array.from(item.classList).some(c => c === prefix + '_item'));\n" +
    "    });\n" +
    "  };\n" +
    "  var hasDraft = Array.from(document.querySelectorAll('[data-composer-seat]')).some(seat => {\n" +
    "    if (!visible(seat)) return false;\n" +
    "    var input = seat.querySelector('[data-composer-input]');\n" +
    "    if (visible(input) &&\n" +
    "        (input.textContent.replace(/[\\u200B\\uFEFF]/g, '').trim().length > 0 ||\n" +
    "         !!input.querySelector('[data-composer-chip],[data-composer-quote],[data-composer-text-ref]'))) return true;\n" +
    "    return visible(input) && hasAttachment(seat);\n" +
    "  });\n" +
    "  var draft, draftReferences;\n" +
    "  try {\n" +
    "    if (selection?.sessionId) {\n" +
    "      var stored = JSON.parse(localStorage.getItem('dsh.conversation.' + selection.sessionId) || 'null');\n" +
    "      var saved = stored && stored.draft;\n" +
    "      if (typeof saved === 'string') draft = saved;\n" +
    "      else if (saved && typeof saved.text === 'string') {\n" +
    "        draft = saved.text;\n" +
    "        draftReferences = Array.isArray(saved.references) ? saved.references.length : 0;\n" +
    "      }\n" +
    "    }\n" +
    "  } catch (_) {}\n" +
    "  var scrollRatio;\n" +
    "  (function () {\n" +
    "    var best = null, extra = 0;\n" +
    "    var nodes = document.querySelectorAll('div');\n" +
    "    for (var i = 0; i < nodes.length; i++) {\n" +
    "      var el = nodes[i];\n" +
    "      var style = window.getComputedStyle(el);\n" +
    "      if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue;\n" +
    "      var room = el.scrollHeight - el.clientHeight;\n" +
    "      if (room < 200) continue;\n" +
    "      var rect = el.getBoundingClientRect();\n" +
    "      if (rect.left < 360 || rect.width < 400 || rect.height < 240) continue;\n" +
    "      if (room > extra) { extra = room; best = el; }\n" +
    "    }\n" +
    "    if (best) scrollRatio = Math.min(1, Math.max(0, best.scrollTop / (best.scrollHeight - best.clientHeight)));\n" +
    "  })();\n" +
    "  return JSON.stringify({ appearance: document.documentElement.getAttribute('data-ds-theme-source'), " +
    "hasDraft, draft, draftReferences, scrollRatio, selection, plugin, cordis, ancestors, settings, schedule, terminalShell });\n" +
    "})()";
}

function desktopWebScheduleControls(): string {
  return `
    var root = document.querySelector('[data-testid="task-manager-page"]');
    var visible = function (el) { return el && el.getClientRects().length > 0; };
    if (!visible(root)) return undefined;
    var filters = ${JSON.stringify(SCHEDULE_FILTERS)};
    var groups = Array.from(root.querySelectorAll('[role="group"]')).map(group =>
      Array.from(group.querySelectorAll(':scope > button[aria-pressed]')))
      .filter(group => group.length === filters.length);
    var controls = groups.length === 1 ? groups[0] : [];
    var pressed = controls.filter(button => button.getAttribute('aria-pressed') === 'true');
    var searches = Array.from(root.querySelectorAll('input[type=search]')).filter(visible);
    var search = searches.length === 1 ? searches[0] : undefined;
    var rows = Array.from(root.querySelectorAll('li > button[aria-describedby][aria-expanded]')).filter(visible);
    var taskId = function (button) {
      var description = button.getAttribute('aria-describedby');
      var cut = description.indexOf('-metadata-');
      return cut > 0 && button.contains(document.getElementById(description)) ?
        description.slice(cut + '-metadata-'.length) : '';
    };
    var expanded = rows.filter(button => button.getAttribute('aria-expanded') === 'true' &&
      button.hasAttribute('aria-controls') && taskId(button));
    var current = expanded.length === 1 ? expanded[0] : undefined;
    var detail = current && document.getElementById(current.getAttribute('aria-controls'));
    if (!visible(detail) || !root.contains(detail)) { current = undefined; detail = undefined; }
  `;
}

function desktopWebScheduleLocationScript(): string {
  return `(function () {
    ${desktopWebScheduleControls()}
    var records = detail && document.getElementById(detail.id + '-records-tab');
    return { filter: pressed.length === 1 ? filters[controls.indexOf(pressed[0])] : undefined,
      query: search?.value, taskId: current ? taskId(current) : undefined,
      records: visible(records) && detail.contains(records) ? records.getAttribute('aria-selected') === 'true' : undefined };
  })()`;
}

export function buildDesktopScheduleViewScript(location: DesktopScheduleLocation, openPageScript: string): string {
  return `(function () {
    var wanted = ${JSON.stringify(location)};
    var scene = (function () {
      ${desktopWebScheduleControls()}
      if (wanted.filter) {
        var filter = controls[filters.indexOf(wanted.filter)];
        if (!visible(filter) || filter.disabled) return false;
        if (filter.getAttribute('aria-pressed') !== 'true') { filter.click(); return false; }
      }
      if (typeof wanted.query === 'string') {
        if (!search || search.disabled) return false;
        if (search.value !== wanted.query) {
          var value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          if (!value?.set) return false;
          value.set.call(search, wanted.query);
          search.dispatchEvent(new Event('input', { bubbles: true }));
          return false;
        }
      }
      if (!wanted.taskId) return true;
      if (!current || taskId(current) !== wanted.taskId) {
        var match = rows.filter(button => taskId(button) === wanted.taskId);
        if (match.length === 1 && !match[0].disabled) match[0].click();
        return false;
      }
      if (typeof wanted.records !== 'boolean') return true;
      var tab = document.getElementById(detail.id + (wanted.records ? '-records-tab' : '-rule-tab'));
      if (!visible(tab) || !detail.contains(tab) || tab.disabled) return false;
      if (tab.getAttribute('aria-selected') === 'true') return true;
      tab.click();
      return false;
    })();
    if (scene === undefined) { (${openPageScript}); return false; }
    return scene;
  })()`;
}

function desktopWebSettingsMarkerScript(): string {
  return `(function () {
    var panel = document.querySelector('[data-shortcut-modal="settings"]');
    if (!panel || !panel.getClientRects().length) return undefined;
    var active = panel.querySelectorAll(':scope > nav button[data-dsh-settings-section][aria-current="true"]');
    return active.length === 1 && active[0].getClientRects().length ?
      active[0].getAttribute('data-dsh-settings-section') : undefined;
  })()`;
}

export function buildDesktopSettingsViewScript(section: string): string {
  return `(function () {
    var id = ${JSON.stringify(section)};
    if (${desktopWebSettingsMarkerScript()} === id) return true;
    var open = globalThis.__DSHM_OPEN_WORKSPACE_SETTINGS__;
    if (typeof open === 'function') open(id);
    return false;
  })()`;
}

export function buildDesktopWorkspaceSessionCheckScript(target: DesktopWebDestination): string {
  return `(function () {
    var id = ${JSON.stringify(target.sessionId)};
    var child = ${target.subagent === undefined ? 'null' : JSON.stringify(target.subagent)};
    if (!id) return false;
    try {
      var selected = JSON.parse(localStorage.getItem('dsh.sessions.current'));
      var address = selected?.subagentAddress;
      return selected?.sessionId === id && (!child ||
        (address?.parentSessionId === child.parentSessionId && address.childSessionId === id &&
         address.mode === child.mode));
    } catch (_) { return false; }
  })()`;
}

export function buildDesktopWorkspaceRowScript(target: DesktopWebDestination): string {
  return `(function () {
    var id = ${JSON.stringify(target.sessionId)};
    if (!id) return false;
    var row = document.querySelector('[data-row-key="session:' + CSS.escape(id) + '"]');
    if (!row) return false;
    if (row.getAttribute('aria-selected') === 'true') return true;
    row.click();
    return false;
  })()`;
}

export function buildDesktopWorkspaceDiagScript(target: DesktopWebDestination): string {
  return `(function () {
    var id = ${JSON.stringify(target.sessionId)};
    var row = id ? document.querySelector('[data-row-key="session:' + CSS.escape(id) + '"]') : null;
    if (!row) return false;
    return row.getAttribute('aria-selected') === 'true';
  })()`;
}

export function buildDesktopWorkspaceSessionScript(target: DesktopWebDestination): string {
  return `(function () {
    var id = ${JSON.stringify(target.sessionId)};
    var workspace = ${JSON.stringify(target.workspaceId)};
    var child = ${target.subagent === undefined ? 'null' : JSON.stringify(target.subagent)};
    var exactRow = function (key) {
      return document.querySelector('[data-row-key="' + CSS.escape(key) + '"]');
    };
    if (typeof globalThis.__DSHM_OPEN_WORKSPACE_SESSION__ === 'function') {
      if (!globalThis.__DSHM_OPEN_WORKSPACE_SESSION__(child || id)) return false;
      try {
        var selected = JSON.parse(localStorage.getItem('dsh.sessions.current'));
        var address = selected?.subagentAddress;
        return selected?.sessionId === id && (!child ||
          (address?.parentSessionId === child.parentSessionId && address.childSessionId === id &&
           address.mode === child.mode));
      } catch (_) { return false; }
    }
    if (child) return false;
    var row = exactRow('session:' + id);
    if (row) {
      if (row.getAttribute('aria-selected') === 'true') return true;
      row.click();
      return false;
    }
    var sidebar = globalThis.__DSHM_SIDEBAR__;
    if (sidebar && sidebar.state() === 'collapsed') {
      sidebar.toggle();
      return false;
    }
    var group = exactRow('workspace:' + workspace);
    if (group && group.getAttribute('aria-expanded') === 'false') {
      group.click();
      return false;
    }
    var more = exactRow('overflow:' + workspace);
    if (more && more.getAttribute('aria-expanded') === 'false') more.click();
    return false;
  })()`;
}

/**
 * 切换前把原生输入框里的文字写进 WebUI 该会话的持久草稿。
 * WebUI 的输入框挂载时从 localStorage 的 dsh.conversation.<session> 读回草稿，
 * 所以必须在会话打开之前写入；只带文字，引用/附件无法跨端还原。
 */
export function buildDesktopConversationDraftScript(sessionId: string, text: string): string {
  if (!sessionId || !text) { return 'false'; }
  const key = JSON.stringify('dsh.conversation.' + sessionId);
  const value = JSON.stringify(text);
  return '(function () { try {' +
    ' var key = ' + key + ';' +
    ' var raw = localStorage.getItem(key);' +
    ' var store = null;' +
    ' try { store = raw ? JSON.parse(raw) : null; } catch (_) { store = null; }' +
    ' if (!store || typeof store !== "object") store = {};' +
    ' store.draft = { text: ' + value + ', references: [] };' +
    ' localStorage.setItem(key, JSON.stringify(store));' +
    ' return true; } catch (_) { return false; } })()';
}

/**
 * 按比例把 WebUI 的会话列表滚到相近位置。
 * 原生与 WebUI 的消息粒度不同（原生按 transcript 块、WebUI 按 DOM 行），只能按
 * 「首个可见条目的相对位置」对齐。WebUI 自己也会恢复上次的滚动位置，所以这里
 * 在 0 / 600 / 1500ms 各试一次，用最后一次把还原值盖掉；找不到可滚动容器时
 * 视为未生效（外层会重试），不抛错。
 */
export function buildDesktopTranscriptScrollScript(ratio: number): string {
  if (!Number.isFinite(ratio)) { return 'false'; }
  const value = Math.min(1, Math.max(0, ratio)).toFixed(4);
  return '(function () { try {' +
    ' var ratio = ' + value + ';' +
    ' var apply = function () {' +
    '  var best = null, extra = 0;' +
    '  var nodes = document.querySelectorAll("div");' +
    '  for (var i = 0; i < nodes.length; i++) {' +
    '   var el = nodes[i];' +
    '   var style = window.getComputedStyle(el);' +
    '   if (style.overflowY !== "auto" && style.overflowY !== "scroll") continue;' +
    '   var room = el.scrollHeight - el.clientHeight;' +
    '   if (room < 200) continue;' +
    '   var rect = el.getBoundingClientRect();' +
    '   if (rect.left < 360 || rect.width < 400 || rect.height < 240) continue;' +
    '   if (room > extra) { extra = room; best = el; }' +
    '  }' +
    '  if (!best) return false;' +
    '  best.scrollTop = Math.round(ratio * (best.scrollHeight - best.clientHeight));' +
    '  return true;' +
    ' };' +
    ' apply();' +
    ' window.setTimeout(apply, 600);' +
    ' window.setTimeout(apply, 1500);' +
    ' return true; } catch (_) { return false; } })()';
}

export function buildDesktopPluginDetailScript(bundle: string): string {
  return buildDesktopPluginViewScript({ kind: 'package', name: bundle, rowId: '' });
}

/** Reveal the same stock row and dispatch an explicit user approval through its matching WebUI button. */
export function buildDesktopCordisPanelScript(location: DesktopCordisWebLocation, sessionId: string): string {
  return `(function () {
    var target = ${JSON.stringify(location)};
    var session = ${JSON.stringify(sessionId)};
    var selected;
    try { selected = JSON.parse(localStorage.getItem('dsh.sessions.current')); } catch (_) {}
    if (selected && selected.sessionId !== session) return false;
    if (!selected && !document.querySelector('[data-row-key="' + CSS.escape('session:' + session) +
      '"][aria-selected="true"]')) return false;
    if (target.approval && globalThis.__DSHM_CORDIS_APPROVALS__?.has(target.requestId)) return true;
    var visible = function (el) { return el && el.getClientRects().length > 0; };
    var panel = document.querySelector('[data-cordis-panel]');
    if (!visible(panel)) {
      var trigger = document.querySelector('button[data-cordis-badge][aria-expanded="false"]');
      if (visible(trigger) && !trigger.disabled) trigger.click();
      return false;
    }
    var rows = Array.from(panel.querySelectorAll('[data-cordis-row]')).filter(function (el) {
      return visible(el) && el.getAttribute('data-cordis-row') === target.pluginId;
    });
    if (rows.length !== 1) return false;
    var row = rows[0];
    if (target.approval) {
      if (!target.requestId || !target.packageId || !row.hasAttribute('data-cordis-awaiting')) return false;
      var attribute = target.approval === 'version' ? 'data-cordis-approve' : 'data-cordis-approve-plugin';
      var actions = Array.from(row.querySelectorAll('button[' + attribute + ']')).filter(function (el) {
        return visible(el) && el.getAttribute(attribute) === target.requestId;
      });
      if (actions.length !== 1 || actions[0].disabled) return false;
      // The host-issued request identifies the immutable package. A displayed version can differ.
      var dispatched = globalThis.__DSHM_CORDIS_APPROVALS__ ||= new Set();
      dispatched.add(target.requestId);
      actions[0].click();
      return true;
    }
    if (target.requestId) {
      var approval = Array.from(row.querySelectorAll('[data-cordis-approve]')).find(function (el) {
        return visible(el) && el.getAttribute('data-cordis-approve') === target.requestId;
      });
      if (!approval) return false;
    }
    var versions = row.querySelector('select');
    if (target.packageId && versions && versions.value !== target.packageId) {
      if (versions.disabled || !Array.from(versions.options).some(function (item) {
        return item.value === target.packageId && !item.disabled;
      })) return false;
      versions.value = target.packageId;
      versions.dispatchEvent(new Event('change', { bubbles: true }));
      return false;
    }
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  })()`;
}

/** WebUI `dsh-client-ui-plugin-manager/src/client/locales.ts` panel/title 8 语言真源（R14 LOC-19）。 */
const DESKTOP_PLUGIN_ENTRY_LABELS: string[] = [
  '插件', 'Plugins', 'プラグイン', 'Complementos', 'Плагины', 'Plug-ins'
];

export function buildDesktopPluginViewScript(location: DesktopPluginLocation): string {
  return "(function () {\n" +
    "  var target = " + JSON.stringify(location) + ";\n" +
    "  var labels = " + JSON.stringify(DESKTOP_PLUGIN_ENTRY_LABELS) + ";\n" +
    "  var visible = function (el) { return el && el.getClientRects().length > 0; };\n" +
    "  var click = function (el) { if (visible(el) && !el.disabled) el.click(); return false; };\n" +
    "  var panel = document.querySelector('[data-plugin-panel]');\n" +
    "  if (!visible(panel)) {\n" +
    "    var tab = Array.from(document.querySelectorAll('nav button[aria-label]')).find(function (el) {\n" +
    "      return visible(el) && labels.includes(el.getAttribute('aria-label'));\n" +
    "    });\n" +
    "    if (tab) return click(tab);\n" +
    "    var sidebar = globalThis.__DSHM_SIDEBAR__;\n" +
    "    if (sidebar && sidebar.state() === 'collapsed') { sidebar.toggle(); return false; }\n" +
    "    var menuItem = Array.from(document.querySelectorAll('[role=menuitem]')).find(function (el) {\n" +
    "      return visible(el) && labels.includes((el.textContent || '').trim());\n" +
    "    });\n" +
    "    if (menuItem) return click(menuItem);\n" +
    "    return click(document.querySelector('nav button[aria-haspopup=menu][aria-expanded=false]'));\n" +
    "  }\n" +
    "  var rowDetail = panel.querySelector('[data-plugin-row-detail]');\n" +
    "  var itemDetail = panel.querySelector('[data-plugin-item-detail]');\n" +
    "  var detail = panel.querySelector('[data-plugin-detail]');\n" +
    "  var back = function (el) { return click(el.querySelector(':scope > div[data-window-drag] > button[type=button]')); };\n" +
    "  if (visible(rowDetail)) {\n" +
    "    if (target.kind === 'row' && rowDetail.getAttribute('data-plugin-row-detail') === target.name + '#' + target.rowId) return true;\n" +
    "    return back(rowDetail);\n" +
    "  }\n" +
    "  if (visible(itemDetail)) {\n" +
    "    if (target.kind === 'item' && itemDetail.getAttribute('data-plugin-item-detail') === target.name) return true;\n" +
    "    return back(itemDetail);\n" +
    "  }\n" +
    "  if (visible(detail)) {\n" +
    "    var same = detail.getAttribute('data-plugin-detail') === target.name &&\n" +
    "      detail.querySelector('[data-plugin-name]')?.textContent === target.name;\n" +
    "    if (same && target.kind === 'package') return true;\n" +
    "    if (same && target.kind === 'row') {\n" +
    "      var rows = Array.from(detail.querySelectorAll('li[data-plugin-row]'));\n" +
    "      var row = rows.find(function (el) {\n" +
    "        return visible(el) && el.getAttribute('data-plugin-row') === (target.entryId || target.rowId);\n" +
    "      }) || rows.find(function (el) {\n" +
    "        return visible(el) && Array.from(el.querySelectorAll('code')).some(function (code) { return code.textContent === target.rowId; });\n" +
    "      });\n" +
    "      return row ? click(row.querySelector(':scope > div:first-child > div:first-of-type > button[type=button]')) : false;\n" +
    "    }\n" +
    "    return back(detail);\n" +
    "  }\n" +
    "  if (target.kind === 'market') {\n" +
    "    var discover = panel.querySelector('[role=tab][id$=\"-discover\"][aria-selected=\"false\"]');\n" +
    "    if (visible(discover)) return click(discover);\n" +
    "    var market = panel.querySelector('[data-plugin-tab=discover]');\n" +
    "    if (!visible(market)) return false;\n" +
    "    if (typeof target.query !== 'string') return true;\n" +
    "    var entry = market.querySelector('[data-market-detail]');\n" +
    "    if (visible(entry)) return click(entry.querySelector(':scope > button[type=button]'));\n" +
    "    var search = market.querySelector('[data-discover-toolbar] input[type=search]');\n" +
    "    if (!visible(search)) return target.query === '';\n" +
    "    if (search.value === target.query) return true;\n" +
    "    var value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');\n" +
    "    if (!value?.set) return false;\n" +
    "    value.set.call(search, target.query);\n" +
    "    search.dispatchEvent(new Event('input', { bubbles: true }));\n" +
    "    return false;\n" +
    "  }\n" +
    "  var installed = panel.querySelector('[role=tab][id$=\"-installed\"][aria-selected=\"false\"]');\n" +
    "  if (visible(installed)) return click(installed);\n" +
    "  var more = visible(panel.querySelector('[data-plugin-group=more]'));\n" +
    "  if (target.kind === 'list' || target.kind === 'item') {\n" +
    "    if (more) return click(panel.querySelector(':scope > header[data-window-drag] > button[type=button]'));\n" +
    "    if (target.kind === 'list') return panel.getAttribute('aria-busy') === 'false';\n" +
    "  }\n" +
    "  if (more && target.kind === 'more') return true;\n" +
    "  var attribute = target.kind === 'item' ? 'data-plugin-item' : 'data-plugin-package';\n" +
    "  var card = Array.from(panel.querySelectorAll('li[' + attribute + ']')).find(function (el) {\n" +
    "    return visible(el) && el.getAttribute(attribute) === target.name;\n" +
    "  });\n" +
    "  if (card) return click(card.querySelector(':scope > div:first-child > div:first-of-type > div:first-child > button[type=\"button\"]'));\n" +
    "  if (target.kind !== 'item' && !more && panel.getAttribute('aria-busy') === 'false') {\n" +
    "    return click(panel.querySelector('[data-plugin-group=\"extensions\"] > div:first-child > button'));\n" +
    "  }\n" +
    "  return false;\n" +
    "})()";
}
