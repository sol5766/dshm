export type DesktopStopRegion = 'transcript' | 'composer';

export interface DesktopStopTarget {
  sessionId: string;
  turnSequence: number;
  region: DesktopStopRegion;
}

interface DesktopStopPress {
  target: DesktopStopTarget;
  timestamp: number;
  intervalNs: number;
}

export const DESKTOP_STOP_SHORTCUTS_NS: string = 'shortcuts';
export const DEFAULT_DESKTOP_STOP_SEQUENCE_MS: number = 500;
const MAX_STOP_SEQUENCE_MS: number = 2_147_483_646;

export function desktopStopSequenceMs(value: number | undefined): number {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= MAX_STOP_SEQUENCE_MS ?
    value : DEFAULT_DESKTOP_STOP_SEQUENCE_MS;
}

/** ArkUI repeat events have no repeat flag. A second press requires an intervening key-up. */
export class DesktopStopSequence {
  private first?: DesktopStopPress;
  private heldDevice?: number;
  private readonly modifiers = new Set<string>();

  disarm(): void { this.first = undefined; }

  reset(): void {
    this.disarm();
    this.heldDevice = undefined;
    this.modifiers.clear();
  }

  updateModifier(device: number, code: number, down: boolean): void {
    const id = `${device}:${code}`;
    if (down) { this.modifiers.add(id); this.disarm(); }
    else { this.modifiers.delete(id); }
  }

  hasModifier(): boolean { return this.modifiers.size > 0; }

  release(device: number): void {
    if (this.heldDevice === device) { this.heldDevice = undefined; }
  }

  retain(sessionId: string, turnSequence: number): void {
    const first = this.first;
    if (first !== undefined && (first.target.sessionId !== sessionId || first.target.turnSequence !== turnSequence)) {
      this.disarm();
    }
  }

  press(target: DesktopStopTarget | undefined, timestamp: number, device: number,
    intervalMs: number = DEFAULT_DESKTOP_STOP_SEQUENCE_MS): boolean {
    const repeated = this.heldDevice === device;
    this.heldDevice = device;
    const first = this.first;
    this.disarm();
    if (target === undefined || repeated || !Number.isFinite(timestamp)) { return false; }
    const age = first === undefined ? -1 : timestamp - first.timestamp;
    if (first !== undefined && age >= 0 && age <= first.intervalNs &&
      first.target.sessionId === target.sessionId && first.target.turnSequence === target.turnSequence &&
      first.target.region === target.region) { return true; }
    this.first = { target: target, timestamp: timestamp, intervalNs: intervalMs * 1_000_000 };
    return false;
  }
}
