/**
 * 表面挂载驱动：把"一条槽位在某个 mode 下挂上 → 实测 → 写回 → 卸载"做成可断言的生命周期。
 *
 * 断言口径（与真机/ArkWeb 宿主一致）：
 *   · 挂载只写回一次 `{mounted:true, nodes, contentHeight, sessionId}`；
 *   · 卸载只写回一次 `{mounted:false, nodes:0, sessionId:''}`，之后不再有任何写回；
 *   · 卸载必须把本次注册与副作用全部撤掉（`liveCount` 回到挂载前），二次卸载幂等；
 *   · `snapshot()` 是只读的，读多少次都不产生写回。
 *
 * `faults` 只给 `--self-test` 注入错误驱动（重复写回 / 不重置 / 卸载不撤），
 * 生产路径永远用默认值。
 */
import { RANK } from './slots.mjs';

export class SurfaceMount {
  constructor(service, options) {
    this.service = service;
    this.slot = options.slot;
    this.mode = options.mode ?? '';
    this.kind = options.kind;
    this.scope = options.scope ?? '';
    this.scopeId = options.scopeId ?? '';
    this.contributions = Array.isArray(options.contributions) ? options.contributions : [];
    this.stock = options.stock ?? null;
    this.faults = options.faults ?? {};
    this.writes = [];
    this.effects = 0;
    this.mounted = false;
    this.disposers = [];
    this.baseline = service.liveCount();
  }

  /** 写回一次；字段固定，避免"多写几个键也算过"。 */
  write(mounted, nodes, sessionId) {
    const record = {
      slot: this.slot,
      mode: this.mode,
      mounted,
      nodes,
      contentHeight: mounted ? nodes * 32 : 0,
      sessionId: mounted ? sessionId : ''
    };
    this.writes.push(record);
    if (this.faults.doubleWrite === true && mounted) {
      this.writes.push({ ...record });
    }
    return record;
  }

  mount(sessionId = this.scopeId) {
    if (this.mounted) { throw new Error(`surface ${this.slot}/${this.mode} 已挂载，重复 mount 会造成双份注册`); }
    this.mounted = true;
    this.effects += 1;
    if (this.stock !== null) {
      this.disposers.push(this.service.register({
        id: this.slot,
        kind: this.kind,
        key: this.stock.key ?? 'stock',
        scopeId: this.scopeId,
        priority: RANK.fallback,
        render: this.stock.render
      }));
    }
    for (const item of this.contributions) {
      this.disposers.push(this.service.register({
        id: this.slot,
        kind: this.kind,
        key: item.key ?? 'plugin',
        scopeId: item.scopeId ?? this.scopeId,
        priority: item.priority ?? RANK.extension,
        render: item.render
      }));
    }
    const nodes = this.measure();
    this.write(true, nodes, sessionId);
    return nodes;
  }

  measure() {
    return this.service.countNodes(this.slot, this.scopeId);
  }

  /** 每格赢家里是否有原生/原版兜底（空插件贡献不能把它顶掉）。 */
  fallbackUsed() {
    return this.service.entriesOfSlot(this.slot, this.scopeId)
      .some((row) => row.priority === RANK.fallback);
  }

  snapshot() {
    return {
      slot: this.slot,
      mode: this.mode,
      mounted: this.mounted,
      nodes: this.measure(),
      sessionId: this.mounted ? this.scopeId : '',
      fallbackUsed: this.fallbackUsed(),
      writes: this.writes.length
    };
  }

  unmount() {
    if (!this.mounted && this.disposers.length === 0) { return false; }
    this.mounted = false;
    if (this.faults.noReset !== true) {
      this.write(false, 0, '');
    }
    if (this.faults.staleUnmount !== true) {
      for (const dispose of this.disposers) { dispose(); }
      this.disposers = [];
      this.effects = 0;
    }
    return true;
  }

  /** 生命周期收口断言：返回问题串数组（空 = 干净）。 */
  audit() {
    const problems = [];
    if (this.effects !== 0 && !this.mounted) { problems.push('副作用未撤（effects>0）'); }
    if (this.disposers.length !== 0 && !this.mounted) { problems.push('注册句柄未清空'); }
    if (this.service.liveCount() !== this.baseline) {
      problems.push(`注册残留：liveCount ${this.baseline} → ${this.service.liveCount()}`);
    }
    return problems;
  }
}
