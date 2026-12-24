/**
 * A still finger or pen press on a sidebar row opens its context menu when the
 * press is released, matching the WebUI contextmenu that follows pointerup.
 *
 * The press is a plain event state machine: no timer is started, nothing is
 * shown while the press is held, and each press produces at most one release.
 * A released hold also keeps the click that trails the pointerup from toggling
 * the row underneath the menu it just opened.
 */
export const SIDEBAR_HOLD_DELAY_MS: number = 500;
export const SIDEBAR_HOLD_DRIFT_VP: number = 8;
export const SIDEBAR_CLICK_WINDOW_MS: number = 500;

export class SidebarRowHold {
  readonly workspace: boolean;
  readonly id: string;
  readonly host: string;
  readonly pointerId: number;
  private readonly downAt: number;
  private readonly downX: number;
  private readonly downY: number;
  private drifted: boolean = false;
  private active: boolean = true;
  private releasedAt: number = 0;

  constructor(workspace: boolean, id: string, host: string, downAt: number, x: number, y: number, pointerId: number) {
    this.workspace = workspace;
    this.id = id;
    this.host = host;
    this.pointerId = pointerId;
    this.downAt = downAt;
    this.downX = x;
    this.downY = y;
  }

  /** A press that leaves the row's slop is no longer a still press. */
  move(x: number, y: number): void {
    if (!this.active || this.drifted) { return; }
    const dx = x - this.downX;
    const dy = y - this.downY;
    if (dx * dx + dy * dy >= SIDEBAR_HOLD_DRIFT_VP * SIDEBAR_HOLD_DRIFT_VP) {
      this.drifted = true;
    }
  }

  /** Consumes the press; true only when a still press was released after the delay. */
  release(at: number, x: number, y: number): boolean {
    if (!this.active) { return false; }
    this.move(x, y);
    this.active = false;
    if (!Number.isFinite(at) || !Number.isFinite(this.downAt)) { return false; }
    if (this.drifted || at - this.downAt < SIDEBAR_HOLD_DELAY_MS * 1000000) { return false; }
    this.releasedAt = at;
    return true;
  }

  /** True for the click or double tap that trails a successful release. */
  blocksClick(at: number): boolean {
    if (this.releasedAt <= 0 || !Number.isFinite(at)) { return false; }
    return at >= this.releasedAt && at - this.releasedAt <= SIDEBAR_CLICK_WINDOW_MS * 1000000;
  }
}
