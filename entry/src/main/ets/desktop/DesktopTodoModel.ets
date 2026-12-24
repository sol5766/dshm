import { getArray, getString } from 'connection';

export type DesktopTodoStatus = 'completed' | 'in_progress' | 'pending';

export interface DesktopTodoItem {
  content: string;
  status: DesktopTodoStatus;
}

export interface DesktopTodoCounts {
  completed: number;
  active: number;
  pending: number;
}

/** The Host replaces the whole list. An absent or invalid field does not replace it. */
export function desktopReadTodoItems(value: Object | null | undefined): DesktopTodoItem[] | undefined {
  if (value === null) { return []; }
  if (value === undefined) { return undefined; }
  const wrapper: Record<string, Object> = { 'todos': value };
  const items = getArray(wrapper, 'todos');
  if (items === undefined) { return undefined; }
  const parsed: DesktopTodoItem[] = [];
  for (const item of items) {
    const content = getString(item, 'content');
    const status = getString(item, 'status');
    if (content === undefined || (status !== 'completed' && status !== 'in_progress' && status !== 'pending')) {
      return undefined;
    }
    parsed.push({ content: content, status: status });
  }
  return parsed;
}

export function desktopTodoCounts(items: DesktopTodoItem[]): DesktopTodoCounts {
  let completed = 0;
  let active = 0;
  for (const item of items) {
    if (item.status === 'completed') { completed++; }
    else if (item.status === 'in_progress') { active++; }
  }
  return { completed: completed, active: active, pending: items.length - completed - active };
}
