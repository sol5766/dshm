#!/usr/bin/env node
/**
 * 门禁 R25-4（SettingsDomainSlot 快照轮询自适应收敛）：
 *
 * 背景：`DesktopSettingsDomainSlot` READY 后此前以固定 800ms 轮询 `runJavaScript(snapshot)`，
 * 设置面板停留期间 17 个域槽（每个一整份宿主页）持续以 1.25Hz 唤醒跨线程脚本调用；即使
 * 页面快照完全稳定也从不降频，且每拍仍走一遍状态写入 / 回执 / 布局判定。
 *
 * 本门禁要求：
 * 1. 快拍档 ≤ 800ms（POLL_INTERVAL_MS），低频心跳 ≥ 2s 且明显长于快拍档（POLL_HEARTBEAT_MS）；
 *    连续 POLL_STABLE_ROUNDS 拍归一化快照签名一致后降到心跳档（旧每 800ms 永久 / 旧稳定后不降频）。
 * 2. 刚加载 / 换面 / onPageEnd / 恢复可见 / 宿主 active 恢复 / 回前台：立即补读一次并回到快拍档；
 *    隐藏 / 遮挡 / 后台 / 非活动期间停止定时器且不再 runJavaScript（旧隐藏仍轮询）。
 * 3. 归一化快照签名（高度 / 空态 / clipped）去重：同值快照不重复写 @State、不重复触发高度 / 可见性
 *    回执、不重复解析；真实内容或高度变化才写状态并立刻回到快拍短周期（旧重复写状态）。
 * 4. 保留 R23-4 三闸门（可见 + active + 前台）、R22-1 / R23-14 预检、R24-3 焦点/读屏门控；
 *    不新增 JS proxy / 页面事件桥，不改安全边界。
 * 5. 运行时（node:vm + 虚拟时钟）：实例化槽，实测 60s 稳态调用次数相对旧 800ms 固定轮询大幅下降、
 *    稳定后心跳约 4s 一次、变化后 800ms 内跟上、隐藏/后台/非活动期间零调用、同值零写状态。
 *
 * 用法：
 *   node tools/check-settings-domain-adaptive-r25.mjs
 *   node tools/check-settings-domain-adaptive-r25.mjs --self-test
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets';

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

function judgeStatic(src) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const source = (src ?? '').replace(/\r\n/g, '\n');
  need(source.length > 0, '✗ 缺少 DesktopSettingsDomainSlot.ets');
  if (source.length === 0) return problems;

  const intervalMatch = /const\s+POLL_INTERVAL_MS\s*:\s*number\s*=\s*(\d+);/.exec(source);
  const heartbeatMatch = /const\s+POLL_HEARTBEAT_MS\s*:\s*number\s*=\s*(\d+);/.exec(source);
  const stableMatch = /const\s+POLL_STABLE_ROUNDS\s*:\s*number\s*=\s*(\d+);/.exec(source);
  const interval = intervalMatch ? Number(intervalMatch[1]) : NaN;
  const heartbeat = heartbeatMatch ? Number(heartbeatMatch[1]) : NaN;
  const stable = stableMatch ? Number(stableMatch[1]) : NaN;
  need(Number.isFinite(interval) && interval > 0 && interval <= 800,
    '✗ 自适应：快拍周期必须 >0 且 ≤800ms（POLL_INTERVAL_MS）');
  need(Number.isFinite(heartbeat) && heartbeat > interval && heartbeat >= 2000,
    '✗ 自适应：低频心跳必须明显长于快拍档（旧每 800ms 永久轮询 / 旧稳定后不降频）');
  need(Number.isFinite(stable) && stable >= 2 && stable <= 8,
    '✗ 自适应：稳定降频拍数阈值无效（旧稳定后不降频）');

  const slotStart = source.indexOf('export struct DesktopSettingsDomainSlot ');
  const probeStart = source.indexOf('@Component\nstruct DesktopSettingsDomainForegroundProbe');
  need(slotStart >= 0 && probeStart > slotStart, '✗ 自适应：找不到 DesktopSettingsDomainSlot 主体');
  if (slotStart < 0 || probeStart <= slotStart) return problems;
  const slot = source.slice(slotStart, probeStart);

  need(slot.includes("private acceptedSignature: string = '';") &&
    slot.includes('private pollCadenceMs: number = POLL_INTERVAL_MS;') &&
    slot.includes('private stableRounds: number = 0;'),
    '✗ 自适应：缺少快照签名 / 轮询档位 / 稳定计数状态');

  // R23-4 三闸门与 0 高瞬时保护必须保留。
  need(slot.includes('return this.alive && this.slotVisible && this.active && this.foreground;') &&
    slot.includes('.onVisibleAreaChange([0.0, 1.0]') &&
    slot.includes('!this.slotEverVisible && (this.slotState !== STATE_READY || this.containerHeight() <= 0)'),
    '✗ 自适应：R23-4 可见 + active + 前台三闸门 / 0 高保护回退');

  const vis = slice(slot, 'private onSlotVisibilityChanged(visible: boolean): void {', ['/** 暂停轮询但保留']);
  need(vis !== undefined && vis.includes('this.slotVisible = false;') && vis.includes('this.pauseSlotPolling();'),
    '✗ 自适应：隐藏 / 遮挡时未停止轮询（旧隐藏仍轮询）');

  const pause = slice(slot, 'private pauseSlotPolling(): void {', ['\n  }']);
  need(pause !== undefined && !pause.includes("this.acceptedRaw = ''") && !pause.includes("this.acceptedSignature = ''"),
    '✗ 自适应：暂停轮询清空了同值去重缓存（恢复后重复解析 / 写状态）');

  // 重新武装（加载完成 / 恢复可见 / 激活 / 回前台）必须立即补读并回到快拍档。
  const arm = slice(slot, 'private armPollTimer(): void {', ['/**\n   * 可见性 / 宿主激活']);
  need(arm !== undefined && arm.includes('this.stableRounds = 0;') &&
    arm.includes('this.pollCadenceMs = POLL_INTERVAL_MS;'),
    '✗ 自适应：重新武装轮询未复位为快拍档（恢复后仍低频）');
  need(arm !== undefined && arm.includes('this.poll().catch((): void => {});'),
    '✗ 自适应：armPollTimer 未立即快拍一次（旧仅等定时器）');

  const sync = slice(slot, 'private syncPolling(): void {', ['private startPolling(): void {']);
  need(sync !== undefined && sync.includes('this.armPollTimer();'),
    '✗ 自适应：可见性 / active / 前台恢复未立即补读并恢复轮询');
  const start = slice(slot, 'private startPolling(): void {', ['private async poll(): Promise<void> {']);
  need(start !== undefined && start.includes('this.armPollTimer();') && !start.includes('setInterval('),
    '✗ 自适应：startPolling 未经 armPollTimer 统一立即快拍');
  need(/\.onPageEnd\(\(event: OnPageEndEvent\): void => \{[\s\S]*?this\.startPolling\(\);/.test(slot),
    '✗ 自适应：onPageEnd 未立即进入 startPolling 快拍');

  // poll：签名去重、稳定计数、自适应档位切换。
  const poll = slice(slot, 'private async poll(): Promise<void> {', ['/**\n   * 槽内容宿主']);
  need(poll !== undefined, '✗ 自适应：找不到 poll()');
  if (poll !== undefined) {
    need(poll.includes('this.snapshotSignature(') && poll.includes('signature !== this.acceptedSignature'),
      '✗ 自适应：缺少归一化快照签名去重（旧重复写状态）');
    need(poll.includes('this.stableRounds = 0;') && poll.includes('this.stableRounds++'),
      '✗ 自适应：内容变化未重置稳定计数或稳定拍未累计');
    need(poll.includes('this.retunePollCadence(this.stableRounds >= POLL_STABLE_ROUNDS ? POLL_HEARTBEAT_MS : POLL_INTERVAL_MS)'),
      '✗ 自适应：稳定后未降频到心跳 / 真实变化后未回快拍档（旧稳定后不降频）');
    need(poll.includes('if (this.slotState !== STATE_READY) { this.slotState = STATE_READY; }') &&
      poll.includes('if (this.contentHeight !== nextHeight) { this.contentHeight = nextHeight; }'),
      '✗ 自适应：快照未变化时仍重复写 @State（旧重复写状态）');
    need(poll.includes('raw === this.acceptedRaw') && poll.includes('JSON.stringify(bridge.snapshot())'),
      '✗ 自适应：同值快照复用 / 桥读取语义回退');
  }
  need(slot.includes('private retunePollCadence(targetMs: number): void') &&
    /clearInterval\(this\.pollTimer\);[\s\S]*?setInterval\([\s\S]*?targetMs/.test(slot),
    '✗ 自适应：缺少轮询档位重挂（旧固定 800ms interval 永久轮询）');
  need(slot.includes('private snapshotSignature(snapshot: DesktopSettingsDomainSnapshot, empty: boolean, nextHeight: number): string'),
    '✗ 自适应：缺少归一化快照签名函数');

  // R60-1：域槽 lite 首屏期限必须复用 8s 常量、单定时器并撤表（就绪/卸载/换面），不得常驻唤醒。
  const liteArm = slice(slot, 'private armLiteTimer(', ['\n  }']);
  need(liteArm !== undefined && liteArm.includes('DESKTOP_SETTINGS_LITE_TIMEOUT_MS') &&
    liteArm.includes('this.clearLiteTimer();'),
    '✗ 自适应：R60 lite 首屏期限未复用 8s 常量 / 未先清理旧定时器');
  need(slot.includes('private clearLiteTimer(): void {') && slot.includes('clearTimeout(this.liteTimer);'),
    '✗ 自适应：R60 lite 首屏期限定时器缺少清理');
  need(poll !== undefined && poll.includes('this.clearLiteTimer();'),
    '✗ 自适应：R60 lite 快照就绪后未撤掉首屏期限定时器');
  need(poll !== undefined && poll.includes('this.liteDeadline > 0'),
    '✗ 自适应：R60 lite 首屏期限缺少轮询兜底（系统冻结定时器）');
  const disappear = slice(slot, 'aboutToDisappear(): void {', ['\n  }']);
  need(disappear !== undefined && disappear.includes('this.clearLiteTimer();'),
    '✗ 自适应：R60 卸载时未清 lite 首屏期限定时器');
  const resetSurface = slice(slot, 'private resetSurface(): void {', ['\n  }']);
  need(resetSurface !== undefined && resetSurface.includes('this.clearLiteTimer();'),
    '✗ 自适应：R60 换面 resetSurface 未清 lite 首屏期限定时器');

  // 安全边界：不改 JS bridge / 不新增页面事件桥。
  need(!source.includes('javaScriptProxy') && !source.includes('registerJavaScriptProxy') &&
    !source.includes('javaScriptProxyOnDocumentStart'),
    '✗ 自适应：不得新增 JS proxy / 页面事件桥（安全与状态契约边界）');

  // 保留 R22-1 / R23-14 预检与 R24-3 焦点/读屏门控。
  need(source.includes('export class DesktopDomainRefreshGate') &&
    source.includes('export struct DesktopSettingsDomainRegistry '),
    '✗ 自适应：预检按需刷新闸门 / 注册表宿主被破坏');
  need(slot.includes('private slotInteractiveReady(): boolean {') &&
    slot.includes('.focusable(this.webFocusable())') &&
    slot.includes('.tabIndex(this.webTabIndex())') &&
    slot.includes(".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')"),
    '✗ 自适应：R24-3 焦点 / Tab / 读屏门控回退');

  return problems;
}

/** 隔离沙箱 + 虚拟时钟：实例化 DesktopSettingsDomainSlot 并驱动真实轮询 / 定时器行为。 */
async function judgeRuntime(src) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const source = (src ?? '').replace(/\r\n/g, '\n');
  const start = source.indexOf('export struct DesktopSettingsDomainSlot ');
  const end = source.indexOf('\n  @Builder', start);
  if (start < 0 || end <= start) return ['✗ 运行时：找不到 DesktopSettingsDomainSlot 主体'];
  const consts = (source.slice(0, start).match(/^const\s+[A-Za-z_$][\w$]*\s*(?::[^=\n]+)?=\s*[^;\n]+;/gm) ?? []).join('\n');
  const body = source.slice(start, end).replace('export struct', 'class')
    .replace(/@(State|Prop|Watch\('[^']+'\))\s+/g, '');

  function makeClock() {
    let now = 10000;
    let seq = 1;
    const intervals = new Map();
    const timeouts = new Map();
    const api = {
      setTimeout: (fn, ms) => { const id = seq++; timeouts.set(id, { fn, at: now + (ms || 0) }); return id; },
      clearTimeout: (id) => { timeouts.delete(id); },
      setInterval: (fn, ms) => { const id = seq++; intervals.set(id, { fn, ms: ms || 0, next: now + (ms || 0) }); return id; },
      clearInterval: (id) => { intervals.delete(id); },
    };
    const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
    const advance = async (ms) => {
      const target = now + ms;
      for (let guard = 0; guard < 100000; guard++) {
        let due = null;
        let kind = '';
        let id = 0;
        for (const [key, value] of intervals) {
          if (value.next <= target && (due === null || value.next < due)) { due = value.next; kind = 'i'; id = key; }
        }
        for (const [key, value] of timeouts) {
          if (value.at <= target && (due === null || value.at < due)) { due = value.at; kind = 't'; id = key; }
        }
        if (due === null) break;
        now = due;
        if (kind === 'i') {
          const value = intervals.get(id);
          if (!value) continue;
          value.next = now + value.ms;
          value.fn();
        } else {
          const value = timeouts.get(id);
          if (!value) continue;
          timeouts.delete(id);
          value.fn();
        }
        await flush();
      }
      now = target;
      await flush();
    };
    return { api, advance, flush, intervals, timeouts, now: () => now };
  }

  function makeSlot(clock, state) {
    const sandbox = {
      Date: { now: clock.now },
      webview: { WebviewController: class {} },
      parseDomainSnapshot: (text) => {
        state.parses++;
        try {
          const raw = JSON.parse(text);
          const height = typeof raw.height === 'number' && raw.height > 0 ? raw.height : 0;
          return {
            slot: raw.slot || '', key: '', target: '', ready: raw.ready === true, empty: height <= 0,
            clipped: false, height, error: '', hasSlot: false, hasKey: false, hasTarget: false
          };
        } catch (_) { return undefined; }
      },
      parseDomainRegistrySnapshot: () => undefined,
      ...clock.api
    };
    let host;
    try {
      host = runInNewContext(stripTypeScriptTypes(consts + '\n' + body + '\n}\nnew DesktopSettingsDomainSlot()'), sandbox);
    } catch (error) {
      return { error: '✗ 运行时：无法实例化 DesktopSettingsDomainSlot：' + error.message };
    }
    if (!host || typeof host !== 'object') return { error: '✗ 运行时：沙箱未返回槽实例' };
    host.registered = true;
    host.domainSlot = 'settings.header';
    host.launchUrl = 'https://unit.invalid/';
    host.slotWidth = 0;
    host.slotHeight = 0;
    host.active = true;
    host.alive = true;
    host.slotVisible = true;
    host.slotEverVisible = true;
    host.foreground = true;
    host.documentReady = true;
    host.controller = {
      runJavaScript: () => {
        state.calls++;
        return Promise.resolve(JSON.stringify({ slot: 'settings.header', ready: true, height: state.height }));
      }
    };
    let slotStateValue = host.slotState;
    let contentHeightValue = host.contentHeight;
    Object.defineProperty(host, 'slotState', {
      get: () => slotStateValue,
      set: (value) => { state.writes++; slotStateValue = value; }
    });
    Object.defineProperty(host, 'contentHeight', {
      get: () => contentHeightValue,
      set: (value) => { state.writes++; contentHeightValue = value; }
    });
    host.onContentHeight = (height) => { state.heights.push(height); };
    host.onSlotVisible = (visible) => { state.visibles.push(visible); };
    return { host };
  }

  const clock = makeClock();
  const state = { calls: 0, parses: 0, writes: 0, height: 12, heights: [], visibles: [] };
  const built = makeSlot(clock, state);
  if (built.error) return [built.error];
  const h = built.host;
  const intervalMs = () => {
    if (clock.intervals.size !== 1) return -1;
    return [...clock.intervals.values()][0].ms;
  };

  // R60-1：模拟 lite 首屏期限已在加载时武装；首次快照就绪必须撤表，8s 后不得再有额外唤醒/回退。
  let liteTimerFired = 0;
  h.liteAttempt = true;
  h.liteTargetUrl = 'https://unit.invalid/__dshm/settings-lite?profile=domain-models';
  h.liteDeadline = clock.now() + 8000;
  h.liteTimer = clock.api.setTimeout(() => { liteTimerFired++; }, 8000);

  // ── 场景 1：加载完成立即快拍 → 3 拍稳定 → 4s 心跳 → 同值零状态写入 ──
  h.startPolling();
  await clock.flush();
  need(state.calls === 1, `✗ 运行时：加载完成未立即快拍一次（实际 ${state.calls} 次）`);
  need(h.slotState === 'ready' && h.contentHeight === 12 && h.pollTimer >= 0,
    '✗ 运行时：首次快拍未进入 READY / 应用高度');
  need(h.liteAttempt === false && h.liteTimer === -1 && clock.timeouts.size === 0,
    `✗ 运行时：R60 lite 快照就绪后未撤掉 8s 首屏期限定时器（常驻唤醒；attempt=${String(h.liteAttempt)} timer=${String(h.liteTimer)} timeouts=${clock.timeouts.size}）`);
  need(clock.intervals.size === 1 && intervalMs() === 800,
    `✗ 运行时：初始轮询应为 ≤800ms 快拍档（实际 ${intervalMs()}ms）`);
  const writesAfterFirst = state.writes;
  await clock.advance(2400);
  need(state.calls === 4, `✗ 运行时：稳定前应连续 3 个快拍周期（期望 4 次调用，实际 ${state.calls}）`);
  need(intervalMs() === 4000,
    `✗ 运行时：连续 3 拍稳定后未降到 4s 心跳（实际 ${intervalMs()}ms；旧稳定后不降频）`);
  need(state.writes === writesAfterFirst,
    '✗ 运行时：同值快照重复写入 @State（旧重复写状态）');
  need(state.heights.length === 1 && state.heights[0] === 12 && state.parses === 1,
    '✗ 运行时：同值快照重复触发高度回执 / 重复解析（旧重复布局与重建）');

  const steadyCallsStart = state.calls;
  const steadyWritesStart = state.writes;
  const steadyHeightsStart = state.heights.length;
  await clock.advance(40000);
  const steadyCalls = state.calls - steadyCallsStart;
  need(intervalMs() === 4000, '✗ 运行时：稳态期间心跳档未保持 4s');
  need(liteTimerFired === 0, '✗ 运行时：R60 lite 已确认后 8s 期限仍触发（额外唤醒/回退）');
  need(steadyCalls >= 9 && steadyCalls <= 11,
    `✗ 运行时：40s 稳态心跳次数应约 10 次（实际 ${steadyCalls}；旧每 800ms 永久约 50 次）`);
  need(state.writes === steadyWritesStart,
    '✗ 运行时：稳态心跳每拍重复写入 @State（旧重复写状态）');
  need(state.heights.length === steadyHeightsStart,
    '✗ 运行时：稳态心跳重复触发高度回执 / 布局');

  // ── 场景 2：真实高度变化 → 写一次状态 + 回到 800ms 快拍 → 稳定后再降频 ──
  state.height = 24;
  await clock.advance(4000);
  need(h.contentHeight === 24, '✗ 运行时：心跳拍未发现真实高度变化');
  need(state.writes === steadyWritesStart + 1, '✗ 运行时：真实高度变化应只写一次 @State');
  need(intervalMs() === 800,
    `✗ 运行时：内容/高度变化后未立即回到 ≤800ms 短周期快拍（实际 ${intervalMs()}ms）`);
  const callsAfterChange = state.calls;
  await clock.advance(800);
  need(state.calls === callsAfterChange + 1, '✗ 运行时：变化后快拍档未在 800ms 内跟上');
  await clock.advance(1600);
  need(intervalMs() === 4000, '✗ 运行时：真实变化后再次稳定未降回心跳档');

  // ── 场景 3：隐藏 / 恢复可见 / 后台 / active 恢复 ──
  h.onSlotVisibilityChanged(false);
  need(h.pollTimer === -1 && clock.intervals.size === 0,
    '✗ 运行时：隐藏 / 遮挡后未停止轮询定时器（旧隐藏仍轮询）');
  const hiddenCalls = state.calls;
  state.height = 30;
  await clock.advance(10000);
  need(state.calls === hiddenCalls, '✗ 运行时：隐藏期间仍 runJavaScript 读快照（旧隐藏仍轮询）');
  need(h.contentHeight === 24, '✗ 运行时：隐藏期间仍写状态');
  h.onSlotVisibilityChanged(true);
  await clock.flush();
  need(state.calls === hiddenCalls + 1 && h.contentHeight === 30,
    '✗ 运行时：恢复可见未立即快拍并应用最新高度');
  need(intervalMs() === 800, '✗ 运行时：恢复可见后未回到 ≤800ms 快拍档');

  h.onHostForegroundChanged(false);
  need(h.pollTimer === -1 && clock.intervals.size === 0, '✗ 运行时：退后台未停止轮询');
  const bgCalls = state.calls;
  await clock.advance(6000);
  need(state.calls === bgCalls, '✗ 运行时：后台期间仍 runJavaScript 读快照');
  h.onHostForegroundChanged(true);
  await clock.flush();
  need(state.calls === bgCalls + 1 && intervalMs() === 800,
    '✗ 运行时：回前台未立即快拍并恢复快拍档');

  h.active = false;
  h.onHostActiveChanged();
  need(h.pollTimer === -1 && clock.intervals.size === 0, '✗ 运行时：active=false 未停止轮询');
  const inactiveCalls = state.calls;
  await clock.advance(6000);
  need(state.calls === inactiveCalls, '✗ 运行时：active=false 期间仍 runJavaScript 读快照');
  h.active = true;
  h.onHostActiveChanged();
  await clock.flush();
  need(state.calls === inactiveCalls + 1 && intervalMs() === 800,
    '✗ 运行时：active 恢复未立即快拍并恢复快拍档');

  // ── 场景 4：稳定后进入心跳，再模拟 onPageEnd / 预检换面重新加载 → 立即快拍 + 快拍档 ──
  await clock.advance(2400);
  need(intervalMs() === 4000, '✗ 运行时：active 恢复后连续稳定未降回心跳');
  const pageEndCalls = state.calls;
  h.startPolling();
  await clock.flush();
  need(state.calls === pageEndCalls + 1, '✗ 运行时：onPageEnd / 换面重新加载未立即快拍');
  need(intervalMs() === 800, '✗ 运行时：重新加载 / 换面后未回到 ≤800ms 快拍档');

  h.aboutToDisappear();
  need(clock.intervals.size === 0 && h.pollTimer === -1, '✗ 运行时：卸载后未清理轮询定时器');

  return problems;
}

async function judgeAll(src) {
  const staticProblems = judgeStatic(src);
  let runtimeProblems = [];
  try {
    runtimeProblems = await judgeRuntime(src);
  } catch (error) {
    runtimeProblems = ['✗ 运行时：执行异常：' + (error && error.message ? error.message : String(error))];
  }
  return [...staticProblems, ...runtimeProblems];
}

function load() {
  return readFileSync(join(ROOT, FILE), 'utf8').replace(/\r\n/g, '\n');
}

function mutate(source, from, to) {
  if (!source.includes(from)) return undefined;
  return source.split(from).join(to);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = load();
  const problems = await judgeAll(source);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS settings-domain-adaptive-r25（快拍 ≤800ms；稳定 3 拍后降 4s 心跳；加载/换面/恢复可见/active/前台立即补读；内容或高度变化回快拍；同值零状态写入；隐藏/后台/非活动零轮询）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧每 800ms 永久：心跳周期退回 800ms', [
        'const POLL_HEARTBEAT_MS: number = 4000;',
        'const POLL_HEARTBEAT_MS: number = 800;'
      ], /永久|降频|心跳/],
      ['旧稳定后不降频：稳定后仍按快拍档重挂', [
        'this.retunePollCadence(this.stableRounds >= POLL_STABLE_ROUNDS ? POLL_HEARTBEAT_MS : POLL_INTERVAL_MS);',
        'this.retunePollCadence(POLL_INTERVAL_MS);'
      ], /降频|稳定|心跳/],
      ['旧隐藏仍轮询：隐藏分支不再暂停轮询', [
        `    if (this.slotVisible) {
      this.slotVisible = false;
      this.pauseSlotPolling();
    }`,
        `    if (this.slotVisible) {
      this.slotVisible = false;
    }`
      ], /隐藏/],
      ['旧重复写状态：同值快照仍无条件写 contentHeight', [
        'if (this.contentHeight !== nextHeight) { this.contentHeight = nextHeight; }',
        'this.contentHeight = nextHeight;'
      ], /重复写|去重|状态/],
      ['旧变化后不回到快拍：高度变化不重置稳定计数', [
        `      this.acceptedSignature = signature;
      this.stableRounds = 0;
      if (this.slotState !== STATE_READY) { this.slotState = STATE_READY; }`,
        `      this.acceptedSignature = signature;
      if (this.slotState !== STATE_READY) { this.slotState = STATE_READY; }`
      ], /变化|快拍|降频/],
      ['旧恢复不立即快拍：armPollTimer 去掉立即 poll', [
        `    }, POLL_INTERVAL_MS);
    this.poll().catch((): void => {});
  }`,
        `    }, POLL_INTERVAL_MS);
  }`
      ], /立即快拍|armPollTimer|恢复/],
      ['旧无签名去重：签名比较恒真', [
        'if (signature !== this.acceptedSignature) {',
        'if (true) {'
      ], /签名|去重|重复写/],
      ['R60 lite 就绪不撤表：确认 lite 后仍保留 8s 期限定时器', [
        `    if (this.liteAttempt === true) {
      this.liteAttempt = false;
      this.liteDeadline = 0;
      this.liteTargetUrl = '';
      this.clearLiteTimer();
    }`,
        `    if (this.liteAttempt === true) {
      this.liteAttempt = false;
      this.liteDeadline = 0;
      this.liteTargetUrl = '';
    }`
      ], /R60|期限|撤/],
      ['R60 lite 期限换回固定 800ms（首屏空窗）', [
        'const delay: number = DESKTOP_SETTINGS_LITE_TIMEOUT_MS;',
        'const delay: number = 800;'
      ], /R60|期限/],
    ];
    let bad = 0;
    for (const [name, [from, to], expect] of mutations) {
      const next = mutate(source, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = await judgeAll(next);
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`);
        bad++;
      } else {
        console.log(`  ok   ${name}`);
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`);
      process.exit(1);
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`);
  }
}