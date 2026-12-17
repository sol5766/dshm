import { common } from '@kit.AbilityKit';
import { fileIo } from '@kit.CoreFileKit';
import { randomUuid } from 'connection';
import { OPEN_LINK_CTX_KEY, saveCachedDownload } from 'platform';

/** 模型层无 UI 上下文：经 EntryAbility 存入 AppStorage 的应用上下文读取任务文案资源（跟随应用语言）。 */
function desktopLogExportText(key: Resource, fallback: string): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return fallback;
}

export enum DesktopLogStage {
  PREPARING,
  CHOOSING,
  SAVED,
  FAILED
}

export interface DesktopLogSaveResult {
  saved: boolean;
  error: string;
}

type DesktopLogSave = (current: () => boolean) => Promise<string>;
export type DesktopLogSaveQueue = (save: DesktopLogSave) => Promise<string>;
type DesktopLogWork = (save: DesktopLogSaveQueue) => Promise<DesktopLogSaveResult>;

export interface DesktopLogEntry {
  sessionId: string;
  stage: DesktopLogStage;
  problem: string;
  active: boolean;
  open: boolean;
}

export interface DesktopLogView {
  current?: DesktopLogEntry;
  active: string[];
}

/** Independent session downloads share one modal and one system save picker. */
export class DesktopLogExports {
  private readonly entries = new Map<string, DesktopLogEntry>();
  private readonly update: (view: DesktopLogView) => void;
  private pickerTail: Promise<void> = Promise.resolve();

  constructor(update: (view: DesktopLogView) => void) { this.update = update; }

  start(sessionId: string, work: DesktopLogWork): void {
    if (!sessionId || this.entries.get(sessionId)?.active === true) { return; }
    const entry: DesktopLogEntry = { sessionId: sessionId, stage: DesktopLogStage.PREPARING,
      problem: '', active: true, open: true };
    this.entries.delete(sessionId);
    this.entries.set(sessionId, entry);
    this.publish();
    this.run(entry, work);
  }

  dismiss(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (entry?.open !== true) { return; }
    entry.open = false;
    if (!entry.active) { this.entries.delete(sessionId); }
    this.publish();
  }

  reset(): void {
    if (this.entries.size === 0) { return; }
    this.entries.clear();
    this.publish();
  }

  private current(entry: DesktopLogEntry): boolean { return this.entries.get(entry.sessionId) === entry; }

  private async run(entry: DesktopLogEntry, work: DesktopLogWork): Promise<void> {
    let result: DesktopLogSaveResult;
    try {
      result = await work((save: DesktopLogSave): Promise<string> => this.queueSave(entry, save));
    } catch (_) {
      result = { saved: false, error: desktopLogExportText(
        $r('app.string.desktop_files_r16_log_save_failed'), 'Unable to save the session log') };
    }
    if (!this.current(entry)) { return; }
    entry.active = false;
    if (!entry.open || (!result.saved && !result.error)) {
      this.entries.delete(entry.sessionId);
    } else {
      entry.problem = result.error;
      entry.stage = result.saved ? DesktopLogStage.SAVED : DesktopLogStage.FAILED;
    }
    this.publish();
  }

  private queueSave(entry: DesktopLogEntry, save: DesktopLogSave): Promise<string> {
    const pick = this.pickerTail.then(async (): Promise<string> => {
      if (!this.current(entry)) { return ''; }
      entry.stage = DesktopLogStage.CHOOSING;
      this.publish();
      return await save((): boolean => this.current(entry));
    });
    this.pickerTail = pick.then((): void => {}, (): void => {});
    return pick;
  }

  private publish(): void {
    const active: string[] = [];
    let visible: DesktopLogEntry | undefined;
    for (const entry of this.entries.values()) {
      if (entry.active) { active.push(entry.sessionId); }
      if (entry.open && visible === undefined) {
        visible = { sessionId: entry.sessionId, stage: entry.stage, problem: entry.problem,
          active: entry.active, open: true };
      }
    }
    this.update({ current: visible, active: active });
  }
}

export async function exportDesktopLog(context: common.Context, sessionId: string,
  download: (onData: (chunk: ArrayBuffer) => void) => Promise<string>,
  chooseLocation: DesktopLogSaveQueue): Promise<DesktopLogSaveResult> {
  const path = `${context.cacheDir}/session-export-${randomUuid()}.zip`;
  const name = `dsh-session-${sessionId.replace(new RegExp('[^A-Za-z0-9_-]', 'g'), '_')}.zip`;
  try {
    const file = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC);
    let bytes = 0;
    let signature = 0;
    let problem: string;
    try {
      problem = await download((chunk: ArrayBuffer): void => {
        if (bytes < 2) {
          const prefix = new Uint8Array(chunk);
          for (let at = 0; at < prefix.length && bytes + at < 2; at++) {
            signature = signature * 256 + prefix[at];
          }
        }
        const written = fileIo.writeSync(file.fd, chunk);
        if (written !== chunk.byteLength) { throw new Error('short write'); }
        bytes += written;
      });
    } finally {
      fileIo.closeSync(file);
    }
    if (problem) { return { saved: false, error: problem }; }
    if (bytes < 22 || signature !== 0x504b) {
      return { saved: false, error: desktopLogExportText(
        $r('app.string.desktop_files_r16_log_zip_incomplete'), 'The host did not return a complete ZIP log') };
    }
    const location = await chooseLocation((current: () => boolean): Promise<string> =>
      saveCachedDownload(context, path, name, current));
    return { saved: location.length > 0, error: '' };
  } catch (_) {
    return { saved: false, error: desktopLogExportText(
      $r('app.string.desktop_files_r16_log_save_failed'), 'Unable to save the session log') };
  } finally {
    try { fileIo.unlinkSync(path); } catch (_) { }
  }
}
