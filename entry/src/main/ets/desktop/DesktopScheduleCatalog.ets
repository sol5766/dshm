import { getRecord, getString } from 'connection';
import { common } from '@kit.AbilityKit';
import { OPEN_LINK_CTX_KEY } from 'platform';
import { DesktopHostActions, desktopHostItems, desktopHostProblem } from './DesktopHostActions';
import type { DesktopPluginComponentSearchKeys } from './DesktopPluginComponentSearch';

export interface DesktopScheduleCatalogSnapshot {
  tasks: Object[];
  ready: boolean;
  loading: boolean;
  error: string;
}

type CatalogListener = (snapshot: DesktopScheduleCatalogSnapshot) => void;

/** R15 LOC15-06：模型层经 AppStorage 应用上下文取任务资源文案（跟随语言）；取不到返回空串。 */
function desktopScheduleCatalogText(key: Resource): string {
  try {
    const stored = AppStorage.get<common.Context>(OPEN_LINK_CTX_KEY);
    const context: common.Context | undefined = stored ?? getContext() as common.Context;
    if (context !== undefined) {
      const value = context.resourceManager.getStringSync(key.id);
      if (value.length > 0) { return value; }
    }
  } catch (_) {}
  return '';
}

export class DesktopScheduleCatalog {
  private readonly listeners = new Set<CatalogListener>();
  private generation: number = 0;
  private queued: boolean = false;
  private reader?: Promise<boolean>;
  private snapshot: DesktopScheduleCatalogSnapshot = { tasks: [], ready: false, loading: false, error: '' };

  private readonly host: DesktopHostActions;

  constructor(host: DesktopHostActions) { this.host = host; }

  watch(listener: CatalogListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    if (this.listeners.size === 1) { this.refresh(); }
    return (): void => {
      if (!this.listeners.delete(listener) || this.listeners.size > 0) { return; }
      this.generation++;
      this.reader = undefined;
      this.queued = false;
    };
  }

  refresh(): Promise<boolean> {
    if (this.listeners.size === 0) { return Promise.resolve(false); }
    this.queued = true;
    if (this.reader !== undefined) { return this.reader; }
    const generation = this.generation;
    const current = this.read(generation);
    this.reader = current;
    return current;
  }

  private publish(snapshot: DesktopScheduleCatalogSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) { listener(snapshot); }
  }

  private async read(generation: number): Promise<boolean> {
    this.publish({ tasks: this.snapshot.tasks, ready: false, loading: true, error: '' });
    let confirmed = false;
    try {
      while (generation === this.generation && this.queued) {
        this.queued = false;
        const result = await this.host.call('schedule/catalog');
        if (generation !== this.generation) { return false; }
        if (this.queued) { continue; }
        const error = desktopHostProblem(result);
        confirmed = error.length === 0;
        this.publish({ tasks: confirmed ? desktopHostItems(result) : this.snapshot.tasks, ready: confirmed,
          loading: false, error: error });
      }
    } catch (_) {
      if (generation === this.generation) {
        this.publish({ tasks: this.snapshot.tasks, ready: false, loading: false,
          error: desktopScheduleCatalogText($r('app.string.desktop_workspace_r16_schedule_read_failed')) });
      }
      return false;
    } finally {
      if (generation === this.generation) { this.reader = undefined; }
    }
    return confirmed;
  }
}

export function desktopScheduleNextTime(row: Object): string {
  const scheduled = getString(row, 'scheduledAt') ?? '';
  const floor = getString(row, 'deliveryFloorEndsAt') ?? '';
  return Date.parse(floor) > Date.parse(scheduled) ? floor : scheduled;
}

export function desktopScheduleShowsRecommendations(ready: boolean, rows: number, search: string, filter: string): boolean {
  return ready && rows === 0 && !search.trim() && (filter === 'active' || filter === 'all');
}

function linkedSession(row: Object): string {
  const target = getRecord(row, 'target');
  return (getString(target, 'kind') === 'new' ? getString(getRecord(row, 'lastDelivery'), 'targetSessionId') :
    getString(target, 'sessionId')) ?? '';
}

export function desktopScheduleSearchKeys(row: Object): DesktopPluginComponentSearchKeys {
  return { fuzzy: [getString(row, 'title') ?? ''], substring: [linkedSession(row), getString(row, 'prompt') ?? ''] };
}

export function desktopScheduleRows(tasks: Object[], filter: string): Object[] {
  return tasks.filter((row: Object): boolean => filter === 'all' || getString(row, 'status') === filter)
    .sort((left: Object, right: Object): number => {
      const earlier = Date.parse(desktopScheduleNextTime(left));
      const later = Date.parse(desktopScheduleNextTime(right));
      return (Number.isFinite(earlier) ? earlier : Number.MAX_SAFE_INTEGER) -
        (Number.isFinite(later) ? later : Number.MAX_SAFE_INTEGER);
    });
}

/**
 * 自动化任务目录的「归属会话」：`target.kind === 'new'`（每次新开会话、无固定归属）
 * 一律返回空串，与 WebUI `selectSessionScheduleFacts`（session-schedule-state.ts:37-45）一致。
 */
export function desktopScheduleTargetSession(row: Object): string {
  const target = getRecord(row, 'target');
  if (getString(target, 'kind') === 'new') { return ''; }
  return getString(target, 'sessionId') ?? '';
}

function desktopScheduleActiveRows(tasks: Object[]): Object[] {
  const rows: Object[] = tasks.filter((row: Object): boolean => getString(row, 'status') === 'active');
  rows.sort((left: Object, right: Object): number => {
    const earlier = Date.parse(desktopScheduleNextTime(left));
    const later = Date.parse(desktopScheduleNextTime(right));
    return (Number.isFinite(earlier) ? earlier : Number.MAX_SAFE_INTEGER) -
      (Number.isFinite(later) ? later : Number.MAX_SAFE_INTEGER);
  });
  return rows;
}

/** 目录里所有 active 任务的 id，按「下次运行」升序（WebUI 任务列表同序）。 */
export function desktopScheduleOrderedIds(tasks: Object[]): string[] {
  const ids: string[] = [];
  desktopScheduleActiveRows(tasks).forEach((row: Object): void => {
    const id = getString(row, 'id') ?? '';
    if (id.length > 0 && ids.indexOf(id) < 0) { ids.push(id); }
  });
  return ids;
}

/** 某个会话名下的 active 任务 id（下一次运行最早的排最前）。 */
export function desktopScheduleSessionTaskIds(tasks: Object[], sessionId: string): string[] {
  if (sessionId.length === 0) { return []; }
  const ids: string[] = [];
  desktopScheduleActiveRows(tasks).forEach((row: Object): void => {
    if (desktopScheduleTargetSession(row) !== sessionId) { return; }
    const id = getString(row, 'id') ?? '';
    if (id.length > 0 && ids.indexOf(id) < 0) { ids.push(id); }
  });
  return ids;
}

/** 「会话 id → 名下 active 任务条数」，供侧栏行描述投影。 */
export function desktopScheduleSessionTaskCounts(tasks: Object[]): Map<string, number> {
  const counts: Map<string, number> = new Map<string, number>();
  desktopScheduleActiveRows(tasks).forEach((row: Object): void => {
    const session = desktopScheduleTargetSession(row);
    if (session.length === 0) { return; }
    counts.set(session, (counts.get(session) ?? 0) + 1);
  });
  return counts;
}

/** 两份条数表是否等值（等值时不重建、不触发刷新）。 */
export function desktopScheduleTaskCountsEqual(left: Map<string, number>, right: Map<string, number>): boolean {
  if (left.size !== right.size) { return false; }
  let equal = true;
  left.forEach((count: number, session: string): void => {
    if (right.get(session) !== count) { equal = false; }
  });
  return equal;
}

