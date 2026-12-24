/** Cooperative cancellation: cannot undo a system request already submitted. */
import { t } from '../system/Strings';

export class SyncTask {
  private valid: boolean = true;

  cancel(): void {
    this.valid = false;
  }

  isCurrent(): boolean {
    return this.valid;
  }

  check(): void {
    if (!this.valid) {
      throw new Error(t(undefined, $r('app.string.platform_sync_task_cancelled_error'), "Sync task cancelled; submitted system operations cannot be rolled back"));
    }
  }
}
