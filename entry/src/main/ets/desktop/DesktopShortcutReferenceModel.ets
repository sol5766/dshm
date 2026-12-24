/**
 * Shortcut-reference ordering and search input, mirroring the bundled WebUI
 * `dsh-client-ui-shortcuts/src/client/Reference.tsx`.
 *
 * The Web dialog builds one flat list (editable catalog rows + fixed rows),
 * sorts it by three keys — `response.stop` last, then `coreActionOrder`, then
 * id lexicographic — and feeds `{ fuzzy: [label, ...names] }` into
 * `TextSearchIndex`. Rendering then filters the ranked matches by group while
 * preserving that rank inside each group, so an empty query restores the
 * canonical order.
 *
 * This model keeps the same contract without owning any UI state: it only
 * projects the native rows (plus the fixed font-size rows and the fixed
 * input/menus/approval rows) into one ordered entry list and gives each entry
 * its fuzzy fields.
 */
import type { DesktopShortcutRow } from './DesktopShortcuts';
import { desktopShortcutIsChord, desktopShortcutLabels } from './DesktopShortcuts';
import { desktopFontShortcutRows } from './DesktopFontShortcutKey';
import type { DesktopFontShortcutFixed } from './DesktopFontShortcutKey';
import { desktopShortcutDisplayLabel, desktopShortcutReferenceAliases, desktopShortcutText }
  from './DesktopShortcutReferenceCopy';
import type { DesktopPluginComponentSearchKeys } from './DesktopPluginComponentSearch';

export const DESKTOP_SHORTCUT_GROUP_APPLICATION: string = 'application';
export const DESKTOP_SHORTCUT_GROUP_INPUT: string = 'input';
export const DESKTOP_SHORTCUT_GROUP_MENUS: string = 'menus';
export const DESKTOP_SHORTCUT_GROUP_APPROVAL: string = 'approval';

/** Render order of the groups; the application group shows no heading. */
export const DESKTOP_SHORTCUT_GROUP_ORDER: string[] = [
  DESKTOP_SHORTCUT_GROUP_APPLICATION, DESKTOP_SHORTCUT_GROUP_INPUT,
  DESKTOP_SHORTCUT_GROUP_MENUS, DESKTOP_SHORTCUT_GROUP_APPROVAL
];

/** Core reference positions, independent of labels and native command order. */
const CORE_ACTION_ORDER: string[] = [
  'shortcuts.open', 'session.new', 'sidebar.left.toggle', 'session.search', 'workspace.add', 'session.rename',
  'session.fork', 'session.archive', 'settings.open', 'fontSize.increase', 'fontSize.decrease', 'workspace.openLocal',
  'sidebar.right.toggle', 'workspace.files', 'browser.new', 'terminal.new', 'pane.split', 'pane.fullscreen.toggle',
  'page.refresh', 'page.close'
];

const STOP_ID: string = 'response.stop';
const SETTINGS_ID: string = 'settings.open';
const FONT_IDS: string[] = ['fontSize.increase', 'fontSize.decrease'];

/**
 * One rendered line. Application rows carry their live command row (so the
 * dialog can keep editing them); fixed rows leave it undefined. `names` holds
 * the extra fuzzy fields that are not part of the visible label.
 */
export interface DesktopShortcutReferenceEntry {
  id: string;
  group: string;
  label: string;
  keys: string[];
  combine: boolean;
  /** 双主键：最后两枚主键贴在一起渲染，只有修饰键之间保留 `+`。 */
  pair: boolean;
  names: string[];
  row?: DesktopShortcutRow;
}

interface DesktopShortcutFixedDefinition {
  id: string;
  labelKey: string;
  keys: string[];
  combine: boolean;
}

/**
 * Fixed input rows, ordered exactly as the Web sort leaves them: id
 * lexicographic with `response.stop` forced after the other input actions.
 */
const FIXED_INPUT: DesktopShortcutFixedDefinition[] = [
  { id: 'fixed.complementary', labelKey: 'fixed.complementary', keys: ['Ctrl', 'Enter'], combine: true },
  { id: 'fixed.mention', labelKey: 'fixed.mention', keys: ['@'], combine: true },
  { id: 'fixed.newline', labelKey: 'fixed.newline', keys: ['Shift', 'Enter'], combine: true },
  { id: 'fixed.send', labelKey: 'fixed.send', keys: ['Enter'], combine: true },
  { id: 'fixed.slash', labelKey: 'fixed.slash', keys: ['/'], combine: true },
  { id: STOP_ID, labelKey: STOP_ID, keys: ['Esc', 'Esc'], combine: false }
];

/** Menus: same id-lexicographic order as the Web (`dismiss`, `move`, `select`). */
const FIXED_MENUS: DesktopShortcutFixedDefinition[] = [
  { id: 'fixed.dismiss', labelKey: 'dismiss', keys: ['Esc'], combine: true },
  { id: 'fixed.move', labelKey: 'move', keys: ['↑', '↓'], combine: false },
  { id: 'fixed.select', labelKey: 'select', keys: ['Enter'], combine: true }
];

const FIXED_APPROVAL: DesktopShortcutFixedDefinition[] = [
  { id: 'approval.allow', labelKey: 'approval.allow', keys: ['Enter'], combine: true },
  { id: 'approval.reject', labelKey: 'approval.reject', keys: ['Esc'], combine: true }
];

function coreIndex(id: string): number {
  const position = CORE_ACTION_ORDER.indexOf(id);
  return position < 0 ? CORE_ACTION_ORDER.length : position;
}

/** `response.stop` last, then core action position, then id lexicographic. */
function compareRows(left: DesktopShortcutRow, right: DesktopShortcutRow): number {
  const stopLeft = left.id === STOP_ID ? 1 : 0;
  const stopRight = right.id === STOP_ID ? 1 : 0;
  if (stopLeft !== stopRight) { return stopLeft - stopRight; }
  const order = coreIndex(left.id) - coreIndex(right.id);
  if (order !== 0) { return order; }
  if (left.id === right.id) { return 0; }
  return left.id > right.id ? 1 : -1;
}

function applicationEntry(row: DesktopShortcutRow, locale: string): DesktopShortcutReferenceEntry {
  const keys: string[] = row.occupiedBy ? [] : desktopShortcutLabels(row.binding);
  const pair: boolean = row.occupiedBy ? false : desktopShortcutIsChord(row.binding);
  const names = desktopShortcutReferenceAliases(row.id, row.alias);
  if (keys.length > 0) {
    const chord = keys.join('+');
    names.push(chord, keys.join(''), chord.startsWith('Ctrl+') ? 'Control+' + chord.slice(5) : chord);
    if (pair && keys.length > 1) {
      // 双主键的"贴在一起"写法也可搜到（Ctrl+AB），且不产生单键 ARIA。
      const head: string = keys.slice(0, keys.length - 1).join('+');
      names.push(head + keys[keys.length - 1]);
    }
  }
  return { id: row.id, group: DESKTOP_SHORTCUT_GROUP_APPLICATION,
    label: desktopShortcutDisplayLabel(locale, row.id, row.label), keys: keys, combine: true, pair: pair, names: names,
    row: row };
}

function fontEntry(id: string, row: DesktopFontShortcutFixed): DesktopShortcutReferenceEntry {
  const names: string[] = [id, row.keys.join(' ')];
  return { id: id, group: DESKTOP_SHORTCUT_GROUP_APPLICATION, label: row.label, keys: row.keys,
    combine: true, pair: false, names: names };
}

function fixedEntry(definition: DesktopShortcutFixedDefinition, group: string,
  locale: string): DesktopShortcutReferenceEntry {
  const names: string[] = [definition.id];
  if (definition.keys.length > 0) { names.push(definition.keys.join(' ')); }
  return { id: definition.id, group: group, label: desktopShortcutText(locale, definition.labelKey),
    keys: definition.keys, combine: definition.combine, pair: false, names: names };
}

function pushFontEntries(entries: DesktopShortcutReferenceEntry[], locale: string): void {
  const rows = desktopFontShortcutRows(locale);
  for (let index = 0; index < rows.length; index++) {
    entries.push(fontEntry(FONT_IDS[index], rows[index]));
  }
}

/**
 * Project the live native rows into the canonical Web order. The font-size rows
 * are fixed (they can never be recorded) but sit inline right after
 * `settings.open`, before `sidebar.right.toggle`.
 */
export function desktopShortcutReferenceEntries(rows: DesktopShortcutRow[],
  locale: string): DesktopShortcutReferenceEntry[] {
  const ordered = rows.slice();
  ordered.sort(compareRows);
  const entries: DesktopShortcutReferenceEntry[] = [];
  const fontPosition = coreIndex(SETTINGS_ID) + 1;
  let fontInserted = false;
  for (const row of ordered) {
    if (!fontInserted && coreIndex(row.id) >= fontPosition) {
      pushFontEntries(entries, locale);
      fontInserted = true;
    }
    entries.push(applicationEntry(row, locale));
  }
  if (!fontInserted) { pushFontEntries(entries, locale); }
  for (const definition of FIXED_INPUT) {
    entries.push(fixedEntry(definition, DESKTOP_SHORTCUT_GROUP_INPUT, locale));
  }
  for (const definition of FIXED_MENUS) {
    entries.push(fixedEntry(definition, DESKTOP_SHORTCUT_GROUP_MENUS, locale));
  }
  for (const definition of FIXED_APPROVAL) {
    entries.push(fixedEntry(definition, DESKTOP_SHORTCUT_GROUP_APPROVAL, locale));
  }
  return entries;
}

/** Fuzzy fields for the bundled index; the native dialog uses no substring fields. */
export function desktopShortcutReferenceSearchKeys(entry: DesktopShortcutReferenceEntry):
  DesktopPluginComponentSearchKeys {
  const fuzzy: string[] = [entry.label];
  for (const name of entry.names) {
    if (name.length > 0) { fuzzy.push(name); }
  }
  return { fuzzy: fuzzy, substring: [] };
}
