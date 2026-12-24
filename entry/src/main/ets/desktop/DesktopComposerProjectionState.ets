import { getField } from 'connection';
import { desktopReadContextBreakdown, desktopReadContextPressure } from './DesktopContextMeterModel';
import type { DesktopContextBreakdown, DesktopContextPressure } from './DesktopContextMeterModel';
import { desktopReadTodoItems } from './DesktopTodoModel';
import type { DesktopTodoItem } from './DesktopTodoModel';

/** Independent composer projection clocks keep a partial or late frame from replacing another field. */
export class DesktopComposerProjectionState {
  todos: DesktopTodoItem[] = [];
  pressure?: DesktopContextPressure;
  breakdown?: DesktopContextBreakdown;
  private todoSequence: number = -2;
  private pressureSequence: number = -2;
  private breakdownSequence: number = -2;

  clear(): void {
    this.todos = [];
    this.pressure = undefined;
    this.breakdown = undefined;
    this.todoSequence = -2;
    this.pressureSequence = -2;
    this.breakdownSequence = -2;
  }

  observe(values: Object | undefined, sequence: number): boolean {
    if (values === undefined || !Number.isSafeInteger(sequence) || sequence < -1) { return false; }
    let changed = false;
    const todos = getField(values, 'todos');
    if (todos !== undefined && sequence > this.todoSequence) {
      const items = desktopReadTodoItems(todos);
      if (items !== undefined) {
        changed = items.length > 0 || this.todos.length > 0;
        this.todoSequence = sequence;
        this.todos = items;
      }
    }
    const pressure = getField(values, 'contextPressure');
    if (pressure !== undefined && sequence > this.pressureSequence) {
      const reading = desktopReadContextPressure(pressure === null ? undefined : pressure);
      changed = changed || reading !== undefined || this.pressure !== undefined;
      this.pressureSequence = sequence;
      this.pressure = reading;
    }
    const breakdown = getField(values, 'contextBreakdown');
    if (breakdown !== undefined && sequence > this.breakdownSequence) {
      const composition = desktopReadContextBreakdown(breakdown === null ? undefined : breakdown);
      changed = changed || composition !== undefined || this.breakdown !== undefined;
      this.breakdownSequence = sequence;
      this.breakdown = composition;
    }
    return changed;
  }
}
