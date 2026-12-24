/**
 * 设置写入的**宿主世代感知串行队列**。
 *
 * 【它解决什么】`DesktopThemeSettings` 原先把整个面板用一个 `writing` 字段锁住：
 * 任意一次 `writeSettingPath` 还没回来，外观、字号、字体输入全部 disabled。
 * 真机复现（12 秒延迟 + 抑制真实写入）里，点另一个外观后，其它外观和正文字体输入
 * 都变成 disabled —— 用户连续意图被界面自己吞掉了。
 *
 * 【为什么锁不能解决问题】同一个 `ui-theme` 命名空间的所有写共用**一个 revision**。
 * 并发写必然让后来者带着过期 revision 撞 `settings/conflict`；而把界面锁死又会让
 * 第二次点击根本发不出去。正确做法不是"并发"或"锁死"，而是：
 *   · 同一命名空间、同一宿主世代内**一次只发一条** `settings/mutate`；
 *   · 同字段的排队意图只保留**最后一个绝对值**（界面已按 pending 值累加；
 *     合并的是绝对值，所以不会丢连续步进）；
 *   · 每一条真正下发前重新读取当前 revision（由执行器负责）；
 *   · 宿主/账号切换（世代 +1）后，旧世代排队项一律不重放；
 *   · 版本冲突只停本命名空间，载体失败只停本道；跨命名空间由
 *     `SettingsWriteLanes` 分道，真实原因始终交回界面，
 *     绝不继续在未知 revision 上写，也不把没写成的值当成成功。
 *
 * 这个类不碰 ArkUI、不碰连接层：执行器和围栏都由 `SessionHub` 注入，
 * 因此可以在离线回放里用真实方法覆盖快速连续、反向、跨字段、失败与宿主切换。
 */

import { SettingsWriteOutcome } from '../model/Settings';
import type { SettingsWriteResult } from '../model/Settings';

/** 一次写入所绑定的宿主世代。authority 与 epoch 任一变化都视为过期。 */
export interface SettingsWriteFence {
  epoch: number;
  authority: string;
}

/** 真正执行一条 `set` 的回调（由 SessionHub 提供 revision/refresh 语义）。 */
export type SettingsWriteExecutor = (ns: string, path: string[], value: Object,
  fence: SettingsWriteFence) => Promise<SettingsWriteResult>;

/** 读取当前宿主世代。 */
export type SettingsWriteFenceReader = () => SettingsWriteFence;

interface SettingsWriteQueueWaiter {
  resolve: (result: SettingsWriteResult) => void;
}

interface SettingsWriteQueueEntry {
  ns: string;
  path: string[];
  value: Object;
  fence: SettingsWriteFence;
  waiters: SettingsWriteQueueWaiter[];
}

export class SettingsWriteQueue {
  private pending: SettingsWriteQueueEntry[] = [];
  private draining: boolean = false;
  private idleWaiters: Array<() => void> = [];
  private executor: SettingsWriteExecutor;
  private fenceReader: SettingsWriteFenceReader;

  constructor(executor: SettingsWriteExecutor, fenceReader: SettingsWriteFenceReader) {
    this.executor = executor;
    this.fenceReader = fenceReader;
  }

  /**
   * 排入一条写入意图。
   *
   * 同一条路径在**尚未下发**的队列里只保留最后一个值：界面传的是绝对值
   * （例如字号从 pending 的 14 算到 15），所以合并不会把连续步进吃掉；
   * 已经在飞的那一条不会被替换，后续值会在它回来后再下发。
   */
  enqueue(ns: string, path: string[], value: Object): Promise<SettingsWriteResult> {
    const fence: SettingsWriteFence = this.fenceReader();
    // 只合并**队尾**的同路径意图：连续点同一字段时这是相邻的；如果中间
    // 还夹着别的字段，就不再合并，以免把跨字段的用户顺序打乱。
    if (this.pending.length > 0) {
      const candidate: SettingsWriteQueueEntry = this.pending[this.pending.length - 1];
      if (candidate.ns === ns && this.samePath(candidate.path, path) &&
        this.sameFence(candidate.fence, fence)) {
        candidate.value = value;
        return new Promise<SettingsWriteResult>((resolve: (result: SettingsWriteResult) => void): void => {
          const waiter: SettingsWriteQueueWaiter = { resolve: resolve };
          candidate.waiters.push(waiter);
        });
      }
    }
    return new Promise<SettingsWriteResult>((resolve: (result: SettingsWriteResult) => void): void => {
      const waiter: SettingsWriteQueueWaiter = { resolve: resolve };
      const entry: SettingsWriteQueueEntry = { ns: ns, path: path.slice(), value: value, fence: fence,
        waiters: [waiter] };
      this.pending.push(entry);
      this.drain();
    });
  }

  /** 队列空且没有在飞写入时 resolve；供离线回放与诊断使用。 */
  whenIdle(): Promise<void> {
    if (!this.draining && this.pending.length === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve: () => void): void => {
      this.idleWaiters.push(resolve);
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) {
      return;
    }
    this.draining = true;
    try {
      while (this.pending.length > 0) {
        const entry: SettingsWriteQueueEntry | undefined = this.pending.shift();
        if (entry === undefined) {
          continue;
        }
        const current: SettingsWriteFence = this.fenceReader();
        if (!this.sameFence(entry.fence, current)) {
          this.settle(entry, this.hostChangedResult());
          continue;
        }
        let result: SettingsWriteResult;
        try {
          const operation: Promise<SettingsWriteResult> = this.executor(entry.ns, entry.path, entry.value, entry.fence);
          result = await operation;
        } catch (_) {
          result = this.failedResult('写入时发生内部错误，改动未确认。请重试。');
        }
        const after: SettingsWriteFence = this.fenceReader();
        if (!this.sameFence(entry.fence, after)) {
          this.settle(entry, this.hostChangedResult());
          this.failPendingForFence(entry.fence, this.hostChangedMessage());
          continue;
        }
        this.settle(entry, result);
        if (result.confirmed === false) {
          // Host 可能收下了这一条，但随后的回读失败 ⇒ 本地 revision 已经不可信。
          // 继续在未知 revision 上写同一命名空间，只会制造冲突或静默覆盖，故暂停。
          this.failPendingNamespace(entry.ns,
            '上一条改动的结果未能重新读取确认，无法确认最新版本。为避免在未知版本上继续写，后面的改动已暂停；请稍后重试或重新打开设置。');
        } else if (result.outcome === SettingsWriteOutcome.CONFLICT) {
          this.failPendingNamespace(entry.ns,
            '同一命名空间的版本已变化。为避免覆盖其他客户端的改动，后面的改动已停止提交；请确认最新值后再操作。');
        } else if (result.outcome === SettingsWriteOutcome.FAILED) {
          this.failPendingAll(`前一项改动没有生效，后续改动已暂停：${result.message}`);
        }
      }
    } finally {
      this.draining = false;
      if (this.pending.length === 0) {
        const waiters: Array<() => void> = this.idleWaiters;
        this.idleWaiters = [];
        for (let i = 0; i < waiters.length; i++) {
          waiters[i]();
        }
      }
    }
  }

  private settle(entry: SettingsWriteQueueEntry, result: SettingsWriteResult): void {
    const waiters: SettingsWriteQueueWaiter[] = entry.waiters;
    entry.waiters = [];
    for (let i = 0; i < waiters.length; i++) {
      waiters[i].resolve(result);
    }
  }

  private failPendingNamespace(ns: string, message: string): void {
    const keep: SettingsWriteQueueEntry[] = [];
    for (let i = 0; i < this.pending.length; i++) {
      const entry: SettingsWriteQueueEntry = this.pending[i];
      if (entry.ns === ns) {
        this.settle(entry, this.failedResult(message));
      } else {
        keep.push(entry);
      }
    }
    this.pending = keep;
  }

  private failPendingForFence(fence: SettingsWriteFence, message: string): void {
    const keep: SettingsWriteQueueEntry[] = [];
    for (let i = 0; i < this.pending.length; i++) {
      const entry: SettingsWriteQueueEntry = this.pending[i];
      if (this.sameFence(entry.fence, fence)) {
        this.settle(entry, this.failedResult(message));
      } else {
        keep.push(entry);
      }
    }
    this.pending = keep;
  }

  private failPendingAll(message: string): void {
    const entries: SettingsWriteQueueEntry[] = this.pending;
    this.pending = [];
    for (let i = 0; i < entries.length; i++) {
      this.settle(entries[i], this.failedResult(message));
    }
  }

  private samePath(left: string[], right: string[]): boolean {
    if (left.length !== right.length) {
      return false;
    }
    for (let i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) {
        return false;
      }
    }
    return true;
  }

  private sameFence(left: SettingsWriteFence, right: SettingsWriteFence): boolean {
    return left.epoch === right.epoch && left.authority === right.authority;
  }

  private hostChangedMessage(): string {
    return '宿主或账号已切换，这次改动没有提交到当前宿主/账号。请在新宿主或新账号上重新确认这项设置。';
  }

  private hostChangedResult(): SettingsWriteResult {
    return {
      outcome: SettingsWriteOutcome.FAILED, actualRevision: -1,
      message: this.hostChangedMessage()
    };
  }

  private failedResult(message: string): SettingsWriteResult {
    return { outcome: SettingsWriteOutcome.FAILED, actualRevision: -1, message: message };
  }
}

/** 一次 `settings/describe` 读取的本地顺序令牌。 */
export interface SettingsDescribeToken {
  /** 发起读取时分配的单调时钟；只用于本地先后，不是 Host 的全局版本。 */
  clock: number;
  /** 发起读取时的宿主/账号世代。 */
  fence: SettingsWriteFence;
}

/** 合并后的完整快照；`writable` 是从当前仍有效的全球快照里取出的。 */
export interface SettingsDescribeMerge {
  value: Object;
  changed: boolean;
}

function snapshotField(source: Object | undefined, key: string): Object | undefined {
  if (source === undefined) {
    return undefined;
  }
  return (source as Record<string, Object>)[key];
}

function snapshotNumber(source: Object | undefined, key: string): number | undefined {
  const value: Object | undefined = snapshotField(source, key);
  return typeof value === 'number' ? value as number : undefined;
}

function snapshotString(source: Object | undefined, key: string): string | undefined {
  const value: Object | undefined = snapshotField(source, key);
  return typeof value === 'string' ? value as string : undefined;
}

function snapshotBoolean(source: Object | undefined, key: string): boolean {
  return snapshotField(source, key) === true;
}

function snapshotNamespaces(source: Object | undefined): Object[] | undefined {
  const value: Object | undefined = snapshotField(source, 'namespaces');
  return Array.isArray(value) ? value as Object[] : undefined;
}

/**
 * `settings/describe` 的并发快照合并器。
 *
 * 【语义】Host 没有全局 revision，只有每个命名空间自己的 `revision`：
 *   · revision 来自原始元组 `[fiber.uid, schema.toJSON(), options.config]`，只有这个
 *     元组变化才 +1；它**不等价于整块描述符**。`autoGenerate` 来自 presentations，
 *     `value`/`base` 来自 effectiveConfig / inheritedConfig，三者都可能在同一
 *     revision 下变化（bundled `dsh-settings/src/index.ts` 会照常发
 *     `settings/document-updated`）。因此同 revision 仍需按快照的本地获取顺序裁决，
 *     不能把“revision 相等”当成“视图完全相等”。
 *   · 同一命名空间的 revision 单调递增；不同命名空间的 revision 互不可比，
 *     不能拿 A 的 2 和 B 的 3 判断整张快照谁更新；
 *   · 两个全量 describe 的回复也没有总序。仅靠回包先后必然会把旧快照覆盖到新值上。
 *
 * 因此本类同时维护三样东西：
 *   1. **每命名空间 revision 下限**：低于本地已知 revision 的命名空间视图一律不应用；
 *   2. **本地发起顺序**：只有比已应用快照更晚发起的快照才允许删除缺失的命名空间/更新
 *      `writable`；迟到的旧快照只能补充更高 revision 的命名空间，不能回滚全球字段；
 *   3. **写意图/回包时钟**：快照发起之后才完成的写（或仍在飞的写）对应的命名空间，
 *      不因该快照缺失而被删除；写成功后 Host 回的 revision 立即成为同一命名空间下次
 *      写的下限，即使随后 describe 失败也不回退。
 *
 * 缺失的命名空间只在“更晚发起的完整快照”里才被当作删除，并留下 tombstone；
 * 更早发起、更晚回包的快照不能把它复活。这样目录、权限（`writable`）与
 * credential refs（由合并后的命名空间重算）都不会被旧快照回滚。
 */
export class SettingsDescribeOrder {
  private clock: number = 0;
  private issuedClock: number = 0;
  private newestApplied: number = -1;
  private writableClock: number = -1;
  private writable: boolean = false;
  private names: string[] = [];
  private views = new Map<string, Object>();
  private revisions = new Map<string, number>();
  private viewRevisions = new Map<string, number>();
  private viewClocks = new Map<string, number>();
  private writeMarks = new Map<string, number>();
  private uncertain = new Set<string>();
  private tombstones = new Map<string, number>();

  /** 一次 describe 真正下发前调用；令牌绑定当时的宿主/账号世代。 */
  begin(fence: SettingsWriteFence): SettingsDescribeToken {
    this.clock += 1;
    this.issuedClock = this.clock;
    return { clock: this.clock, fence: fence };
  }

  /** Host/账号换代：旧令牌的 fence 会先失败；这里把顺序与下限一起换空。 */
  reset(): void {
    this.clock = 0;
    this.issuedClock = 0;
    this.newestApplied = -1;
    this.writableClock = -1;
    this.writable = false;
    this.names = [];
    this.views = new Map<string, Object>();
    this.revisions = new Map<string, number>();
    this.viewRevisions = new Map<string, number>();
    this.viewClocks = new Map<string, number>();
    this.writeMarks = new Map<string, number>();
    this.uncertain = new Set<string>();
    this.tombstones = new Map<string, number>();
  }

  /** 排队/下发一条写之前调用：保护该命名空间不被一个更早发起的快照删除。 */
  markWriteIntent(ns: string): void {
    this.clock += 1;
    this.writeMarks.set(ns, this.clock);
  }

  /**
   * 记录一次写结果里 Host 返回的 revision。
   *
   * 有 revision 时它比任何随后失败的回读都可靠：立即抬高下限，保证同命名空间的
   * 下一次写带的是 Host 已接受后的版本。没有 revision 时标成“待回读确认”，
   * 在真正拿到该写之后的快照前拒绝继续写同一命名空间（fail closed）。
   */
  noteWriteRevision(ns: string, revision: number | undefined): void {
    this.clock += 1;
    this.writeMarks.set(ns, this.clock);
    if (revision === undefined || revision < 0) {
      this.uncertain.add(ns);
      return;
    }
    const current: number | undefined = this.revisions.get(ns);
    if (current === undefined || revision > current) {
      this.revisions.set(ns, revision);
    }
    this.uncertain.delete(ns);
  }

  /** 写结果没有 revision 且回读失败时，后续同命名空间写必须等一次成功回读。 */
  needsRefresh(ns: string): boolean {
    return this.uncertain.has(ns);
  }

  /** 本地已知的写状态下限（下一次 `expectedRevision` 不得低于它）。 */
  revisionOf(ns: string): number | undefined {
    return this.revisions.get(ns);
  }

  /** 最近一次真正被接受的命名空间视图 revision（用来判写后回读是否确认了这次写）。 */
  snapshotRevision(ns: string): number | undefined {
    if (!this.views.has(ns)) {
      return undefined;
    }
    return this.viewRevisions.get(ns);
  }

  /**
   * 合并一次 describe 回复。
   *
   * 返回值是“当前所有仍有效命名空间”构造出的完整快照。调用方应把这份快照交给
   * `projectSettingsEntries` / `projectCredentialRefs` / pi-ai 投影，而不是直接使用
   * 原始回包——原始回包可能只代表某个命名空间的旧版本。
   */
  apply(token: SettingsDescribeToken, value: Object | undefined): SettingsDescribeMerge | undefined {
    const incoming: Object[] | undefined = snapshotNamespaces(value);
    if (incoming === undefined) {
      return undefined;
    }
    const present: string[] = [];
    let changed: boolean = false;
    for (let i = 0; i < incoming.length; i++) {
      const view: Object = incoming[i];
      const name: string = snapshotString(view, 'ns') ?? snapshotString(view, 'name') ?? '';
      if (name.length === 0) {
        continue;
      }
      present.push(name);
      const revision: number = snapshotNumber(view, 'revision') ?? 0;
      const tombstone: number | undefined = this.tombstones.get(name);
      if (tombstone !== undefined && token.clock < tombstone) {
        // 更晚发起的快照已经说这个命名空间不存在；迟到的旧回包不能复活它。
        continue;
      }
      const floor: number | undefined = this.revisions.get(name);
      if (floor !== undefined && revision < floor) {
        // 同一命名空间的旧 revision：整块视图（值/schema/secrets/applies）都不能用。
        continue;
      }
      const viewClock: number | undefined = this.viewClocks.get(name);
      const viewRevision: number | undefined = this.viewRevisions.get(name);
      if (floor !== undefined && revision === floor && viewRevision === revision &&
        viewClock !== undefined && token.clock <= viewClock) {
        // revision 只覆盖 raw 元组；同 revision 的 autoGenerate/value/base 仍可能不同。
        // 相等 revision 时不能用回包先后，必须用**本地发起顺序**：较早发起、较晚
        // 回包的同版本视图不能覆盖已应用的新视图。反过来，更晚发起的同版本读取
        // 可以刷新这些非 raw 元组字段。
        continue;
      }
      const previous: Object | undefined = this.views.get(name);
      if (previous === undefined || previous !== view || revision !== floor) {
        changed = true;
      }
      this.views.set(name, view);
      this.revisions.set(name, revision);
      this.viewRevisions.set(name, revision);
      this.viewClocks.set(name, token.clock);
      this.tombstones.delete(name);
      if (this.names.indexOf(name) < 0) {
        this.names.push(name);
      }
      const mark: number | undefined = this.writeMarks.get(name);
      if (mark === undefined || token.clock > mark) {
        this.uncertain.delete(name);
      }
    }

    // 只有“比此前所有已应用快照都晚发起”且“当前已经是最新发起的一次读取”
    // 的快照才拥有命名空间集合与全球 writable 的裁决权。前者挡住迟到的旧回包，
    // 后者避免用一个中间快照去删一个还有更新读取在飞的命名空间。它仍要保留在
    // 本快照发起之后才写过的命名空间，避免把在飞写的目标删掉。
    if (token.clock > this.newestApplied && token.clock >= this.issuedClock) {
      const keep: string[] = [];
      for (let i = 0; i < this.names.length; i++) {
        const name: string = this.names[i];
        if (present.indexOf(name) >= 0) {
          keep.push(name);
          continue;
        }
        const mark: number | undefined = this.writeMarks.get(name);
        if (mark !== undefined && mark > token.clock) {
          keep.push(name);
          continue;
        }
        this.views.delete(name);
        this.viewRevisions.delete(name);
        this.viewClocks.delete(name);
        this.tombstones.set(name, token.clock);
        this.uncertain.delete(name);
        changed = true;
      }
      this.names = keep;
      const nextWritable: boolean = snapshotBoolean(value, 'writable');
      if (nextWritable !== this.writable) {
        changed = true;
      }
      this.writable = nextWritable;
      this.writableClock = token.clock;
      this.newestApplied = token.clock;
    }

    const namespaces: Object[] = [];
    for (let i = 0; i < this.names.length; i++) {
      const view: Object | undefined = this.views.get(this.names[i]);
      if (view !== undefined) {
        namespaces.push(view);
      }
    }
    const merged: Record<string, Object> = {};
    merged['writable'] = this.writable;
    merged['namespaces'] = namespaces;
    return { value: merged as Object, changed: changed };
  }
}

/**
 * 按命名空间分道的设置写入口。
 *
 * 【为什么必须分道】`SessionHub.writeSettingPath` 不只是外观面板在用：
 * 手机兼容页的 pi-ai 提供方编辑也走同一条入口。若所有命名空间共用一个队列，
 * 主题写遇到载体失败会 `failPendingAll`，把同时排队的 pi-ai 写一起判失败；
 * 两个不同命名空间本来各有自己的 revision，没有必要互相阻塞。
 *
 * 分道后：
 *   · 同一命名空间仍严格串行（它只有一个 revision）；
 *   · 不同命名空间可以同时各有一条在飞；
 *   · 某个命名空间的 FAILED/CONFLICT 只停本道，不会误伤另一道。
 * 宿主/账号切换仍由共享的 `fenceReader` 统一判定，所有道一起 fail closed。
 */
export class SettingsWriteLanes {
  private readonly executor: SettingsWriteExecutor;
  private readonly fenceReader: SettingsWriteFenceReader;
  private lanes = new Map<string, SettingsWriteQueue>();

  constructor(executor: SettingsWriteExecutor, fenceReader: SettingsWriteFenceReader) {
    this.executor = executor;
    this.fenceReader = fenceReader;
  }

  /**
   * 宿主/账号换代时换一张空表：旧表里在飞的请求仍会按旧 fence 失败并结算
   * 自己的 promise，但新身份的写不必排在旧请求的网络超时后面。
   */
  reset(): void {
    this.lanes = new Map<string, SettingsWriteQueue>();
  }

  private lane(ns: string): SettingsWriteQueue {
    const existing: SettingsWriteQueue | undefined = this.lanes.get(ns);
    if (existing !== undefined) {
      return existing;
    }
    const created: SettingsWriteQueue = new SettingsWriteQueue(this.executor, this.fenceReader);
    this.lanes.set(ns, created);
    return created;
  }

  enqueue(ns: string, path: string[], value: Object): Promise<SettingsWriteResult> {
    return this.lane(ns).enqueue(ns, path, value);
  }
}

