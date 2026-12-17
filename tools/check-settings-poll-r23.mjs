#!/usr/bin/env node
/**
 * 门禁 R23-4（2026-12-18 设置域槽 800ms 轮询生命周期收敛）：
 *
 * 背景：普通 `DesktopSettingsDomainSlot` 在 READY 后仍以 800ms 轮询快照（N 条整页 ArkWeb ×
 * 1.25Hz 桥调用），设置页隐藏 / 退后台 / 被模态遮挡期间持续唤醒。R23-4 要求：
 *
 * 1. desktop/DesktopSettingsDomainSlot.ets（DesktopSettingsDomainSlot）
 *    · 轮询闸门同时要求：槽面可见（onVisibleAreaChange）+ 宿主 active + 应用前台
 *      （DesktopSettingsDomainForegroundProbe 镜像 AppStorage `dshDesktopVoiceForeground`）；
 *    · 隐藏 / 非活动 / 退后台：清理 800ms 定时器并丢弃在途读数（readSerial++），不再 runJavaScript；
 *    · 恢复可见 / 激活 / 回前台：立即刷新一次快照并恢复必要轮询（页面只经 ResizeObserver /
 *      图标探针更新高度，没有推送通道，READY 后仍需轮询才能获知尺寸变化）；
 *    · 首次布局前的瞬时 false / 0 高探针期 ratio=0 不当作隐藏，避免自动高槽永远量不到高度；
 *    · 暂停保留 acceptedRaw 同值去重缓存；放后台 / 隐藏时加载完成不得挂定时器；
 *    · 保留超时失败 / 探针提升 / 高度与可见性回执 / 旧文档隔离 / 卸载清理。
 * 2. view/SettingsPane.ets：设置页所有 DesktopSettingsDomainSlot 挂载点传 `active: this.domainPanelVisible`
 *    （面板隐藏 / 被模态遮挡时显式暂停；仅允许新增 active/visible 传参，其余不动）。
 * 3. R22-1 预检修复不回退：refreshToken / active 一次性再探测、READY 后停轮询并卸载预检面、
 *    失败保留 confirmedRows、onPageEnd 仅 LOADING 启动一次。
 *
 * 用法：node tools/check-settings-poll-r23.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  domain: 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets',
};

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

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // ── 1. DesktopSettingsDomainSlot ──
  {
    const src = (t[FILES.domain] ?? '').replace(/\r\n/g, '\n');
    const slotStart = src.indexOf('export struct DesktopSettingsDomainSlot ');
    const probeStart = src.indexOf('@Component\nstruct DesktopSettingsDomainForegroundProbe');
    const registryStart = src.indexOf('export struct DesktopSettingsDomainRegistry ');
    need(slotStart >= 0, '✗ domain：找不到 DesktopSettingsDomainSlot');
    need(probeStart > slotStart, '✗ domain：找不到零占位前景探针 DesktopSettingsDomainForegroundProbe');
    need(registryStart > probeStart, '✗ domain：找不到 DesktopSettingsDomainRegistry');
    if (slotStart < 0 || probeStart <= slotStart || registryStart <= probeStart) return problems;

    const slot = src.slice(slotStart, probeStart);
    const probe = src.slice(probeStart, registryStart);
    const registry = src.slice(registryStart);

    // 宿主 active 信号 + 闸门状态 + 三项合取
    need(slot.includes("@Prop @Watch('onHostActiveChanged') active: boolean = true;"),
      '✗ domain：槽缺少 active 宿主活动信号（面板隐藏 / 模态遮挡时无法暂停）');
    need(slot.includes('private slotVisible: boolean = true;') &&
      slot.includes('private slotEverVisible: boolean = false;') &&
      slot.includes('private foreground: boolean = true;'),
      '✗ domain：槽缺少可见性 / 前台轮询闸门状态');
    const allowed = slice(slot, 'private pollingAllowed(): boolean {', ['/** 当前文档是否处于可轮询状态']);
    need(allowed !== undefined, '✗ domain：缺少 pollingAllowed() 轮询闸门');
    if (allowed !== undefined) {
      need(allowed.includes('this.alive && this.slotVisible && this.active && this.foreground'),
        '✗ domain：pollingAllowed 未同时要求 可见 + 宿主 active + 应用前台（旧常驻轮询）');
    }
    const canPoll = slice(slot, 'private canPollDocument(): boolean {', ['private onHostActiveChanged()']);
    need(canPoll !== undefined && canPoll.includes('this.documentReady') && canPoll.includes('this.registered') &&
      canPoll.includes('this.slotState !== STATE_FAILED') && canPoll.includes('this.pollingAllowed()'),
      '✗ domain：canPollDocument 未合并文档就绪 / 注册 / 非失败 / 闸门');

    const activeFn = slice(slot, 'private onHostActiveChanged(): void {', ['private onHostForegroundChanged(']);
    need(activeFn !== undefined && activeFn.includes('this.syncPolling();'),
      '✗ domain：onHostActiveChanged 未同步轮询（active 变化无效）');
    const fgFn = slice(slot, 'private onHostForegroundChanged(foreground: boolean): void {', ['/**\n   * 槽面可见性变化']);
    need(fgFn !== undefined && fgFn.includes('this.foreground = foreground;') && fgFn.includes('this.syncPolling();'),
      '✗ domain：onHostForegroundChanged 未更新前台状态并同步轮询');

    const visFn = slice(slot, 'private onSlotVisibilityChanged(visible: boolean): void {', ['/** 暂停轮询但保留']);
    need(visFn !== undefined, '✗ domain：缺少 onSlotVisibilityChanged() 可见性处理');
    if (visFn !== undefined) {
      need(visFn.includes('this.slotEverVisible = true;') && visFn.includes('this.slotVisible = true;') &&
        visFn.includes('this.syncPolling();'),
        '✗ domain：恢复可见未立即刷新并恢复轮询');
      need(visFn.includes('this.slotVisible = false;') && visFn.includes('this.pauseSlotPolling();'),
        '✗ domain：隐藏 / 遮挡时未停止 800ms 轮询');
      need(visFn.includes('!this.slotEverVisible && (this.slotState !== STATE_READY || this.containerHeight() <= 0)'),
        '✗ domain：缺少首帧 / 0 高探针瞬时 false 保护（自动高槽可能永远量不到高度）');
    }

    const pause = slice(slot, 'private pauseSlotPolling(): void {', ['/** 起 800ms 定时器']);
    need(pause !== undefined, '✗ domain：缺少 pauseSlotPolling()');
    if (pause !== undefined) {
      need(pause.includes('this.readSerial++;') && pause.includes('this.readDeadline = 0;'),
        '✗ domain：暂停轮询未丢弃在途读数（旧页结果仍可能回写）');
      need(pause.includes('clearInterval(this.pollTimer);') && pause.includes('this.pollTimer = -1;'),
        '✗ domain：暂停轮询未清理 800ms 定时器');
      need(!pause.includes("this.acceptedRaw = ''"),
        '✗ domain：暂停轮询不得清空 acceptedRaw 同值去重缓存（恢复后重复解析）');
    }

    const arm = slice(slot, 'private armPollTimer(): void {', ['/**\n   * 可见性 / 宿主激活']);
    need(arm !== undefined && arm.includes('setInterval(') && arm.includes('POLL_INTERVAL_MS') &&
      arm.includes('this.poll().catch'),
      '✗ domain：armPollTimer 未挂 800ms 定时器并立即补读一次');

    const sync = slice(slot, 'private syncPolling(): void {', ['private startPolling(): void {']);
    need(sync !== undefined, '✗ domain：缺少 syncPolling()');
    if (sync !== undefined) {
      need(sync.includes('if (!this.pollingAllowed()) {') && sync.includes('this.pauseSlotPolling();'),
        '✗ domain：syncPolling 闸门关闭时未停表');
      need(sync.includes('if (!this.canPollDocument() || this.pollTimer >= 0) { return; }') &&
        sync.includes('this.armPollTimer();'),
        '✗ domain：syncPolling 恢复时未立即刷新并恢复轮询');
    }

    const start = slice(slot, 'private startPolling(): void {', ['private async poll(): Promise<void> {']);
    need(start !== undefined, '✗ domain：找不到槽 startPolling()');
    if (start !== undefined) {
      need(start.includes('if (!this.canPollDocument()) { return; }'),
        '✗ domain：startPolling 未检查轮询闸门（隐藏 / 后台加载完成仍挂常驻定时器）');
      need(start.includes('this.armPollTimer();') && !start.includes('setInterval('),
        '✗ domain：startPolling 应经 armPollTimer 统一挂表');
    }

    const poll = slice(slot, 'private async poll(): Promise<void> {', ['/**\n   * 槽内容宿主']);
    need(poll !== undefined, '✗ domain：找不到槽 poll()');
    if (poll !== undefined) {
      need(poll.includes('if (!this.pollingAllowed()) {') && poll.includes('this.pauseSlotPolling();'),
        '✗ domain：poll 未在隐藏 / 非活动时停表丢弃（隐藏仍读桥）');
      need(poll.includes('raw === this.acceptedRaw') && poll.includes('JSON.stringify(bridge.snapshot())'),
        '✗ domain：快照同值复用 / 桥读取语义回退');
      need(poll.includes('PROBE_PROMOTE_MS') && poll.includes('this.fail();') &&
        poll.includes('this.notifyHeight();') && poll.includes('this.notifyVisible();'),
        '✗ domain：探测超时 / 探针提升 / 高度与可见性回执语义回退');
    }

    const build = slot.slice(slot.indexOf('build() {'));
    need(build.includes('.onVisibleAreaChange([0.0, 1.0]') &&
      build.includes('this.onSlotVisibilityChanged(isVisible)'),
      '✗ domain：槽根未监听 onVisibleAreaChange（旧无可见性停止）');
    need(build.includes('DesktopSettingsDomainForegroundProbe({') &&
      build.includes('this.onHostForegroundChanged(foreground)'),
      '✗ domain：槽未挂前景探针（退后台不停轮询）');

    const dispose = slice(slot, 'aboutToDisappear(): void {', ['private hostUrl(): string {']);
    need(dispose !== undefined && dispose.includes('this.stopPolling();'),
      '✗ domain：槽卸载未清理轮询定时器');
    const reset = slice(slot, 'private resetSurface(): void {', ['aboutToDisappear(): void {']);
    need(reset !== undefined && reset.includes('this.stopPolling();'),
      '✗ domain：槽换面未清理轮询定时器');
    const fail = slice(slot, 'private fail(): void {', ['private stopPolling(): void {']);
    need(fail !== undefined && fail.includes('this.stopPolling();'),
      '✗ domain：槽失败未清理轮询定时器');

    // 前景探针：镜像 AppStorage，零占位 + 不进命中 / 读屏
    need(probe.includes("@StorageProp('dshDesktopVoiceForeground') @Watch('onForegroundChanged')"),
      '✗ domain：前景探针未监听 dshDesktopVoiceForeground');
    const probeAppear = slice(probe, 'aboutToAppear(): void {', ['private onForegroundChanged()']);
    const probeWatch = slice(probe, 'private onForegroundChanged(): void {', ['build() {']);
    need(probeAppear !== undefined && probeAppear.includes('this.onChanged(this.foreground);') &&
      probeWatch !== undefined && probeWatch.includes('this.onChanged(this.foreground);'),
      '✗ domain：前景探针未把初始 / 变化后的前台状态回传槽');
    need(probe.includes('.width(0)') && probe.includes('.height(0)') &&
      probe.includes('.hitTestBehavior(HitTestMode.None)') &&
      probe.includes(".accessibilityLevel('no-hide-descendants')"),
      '✗ domain：前景探针必须零占位且不进命中 / 读屏');

    // ── R22-1 预检修复不回退 ──
    need(registry.includes("@Prop @Watch('onRefreshRequested') refreshToken: number = 0;"),
      '✗ R22-1：预检 refreshToken 信号缺失（注册表变化永不获知）');
    need(registry.includes("@Prop @Watch('onActiveChanged') active: boolean = true;"),
      '✗ R22-1：预检 active 可见性信号缺失');
    need(registry.includes('private confirmedRows: DesktopSettingsDomainRegistration[] | undefined = undefined;'),
      '✗ R22-1：预检 confirmedRows 缺失（再探测失败清空已上屏槽位）');
    const regRefresh = slice(registry, 'private refreshProbe(): void {', ['/** 隐藏 / 非活动']);
    need(regRefresh !== undefined && regRefresh.includes('this.stopPolling();') &&
      regRefresh.includes('this.controller = new webview.WebviewController();') &&
      regRefresh.includes('this.registryState = STATE_LOADING;') && !regRefresh.includes('setInterval'),
      '✗ R22-1：预检刷新路径回退为常驻轮询或未重挂一次性探测');
    const regSuspend = slice(registry, 'private suspendProbe(): void {', ['private fail(): void {']);
    need(regSuspend !== undefined && regSuspend.includes('this.stopPolling();') &&
      regSuspend.includes('this.controllerAttached = false;'),
      '✗ R22-1：隐藏 / 非活动未暂停加载中的预检');
    const regActive = slice(registry, 'private onActiveChanged(): void {', ['/** 触发一次一次性再探测']);
    need(regActive !== undefined && regActive.includes('this.suspendProbe();') &&
      regActive.includes('this.refreshProbe();'),
      '✗ R22-1：可见性变化未暂停 / 恢复预检');
    const regPoll = slice(registry, 'private async poll(): Promise<void> {', ['/** 注册表预检宿主']);
    need(regPoll !== undefined, '✗ R22-1：找不到预检 poll()');
    if (regPoll !== undefined) {
      const reportAt = regPoll.indexOf('this.report(snapshot.slots);');
      const stopAt = reportAt >= 0 ? regPoll.indexOf('this.stopPollTimer();', reportAt) : -1;
      const detachAt = stopAt >= 0 ? regPoll.indexOf('this.controllerAttached = false;', stopAt) : -1;
      need(reportAt >= 0 && stopAt > reportAt && detachAt > stopAt,
        '✗ R22-1：预检 READY 后未停 1Hz 轮询并卸载预检 WebView');
    }
    need(/\.onPageEnd\(\(event: OnPageEndEvent\): void => \{[\s\S]*?this\.registryState !== STATE_LOADING[\s\S]*?this\.startPolling\(\);/.test(registry),
      '✗ R22-1：预检 onPageEnd 仅应在 LOADING 时启动轮询');
    const regStartCalls = (registry.match(/this\.startPolling\(\)/g) ?? []).length;
    need(regStartCalls === 1,
      '✗ R22-1：预检 startPolling() 只应在 onPageEnd 启动一次（刷新路径不得恢复常驻轮询）');
  }

  // ── 2. SettingsPane：仅新增 active/visible 传参 ──
  {
    const src = (t[FILES.settings] ?? '').replace(/\r\n/g, '\n');
    need(src.includes('@State private domainPanelVisible: boolean = true;'),
      '✗ settings：domainPanelVisible 状态回退');
    const chunks = src.split('DesktopSettingsDomainSlot({');
    const slotCalls = chunks.length - 1;
    need(slotCalls > 0, '✗ settings：找不到 DesktopSettingsDomainSlot 挂载点');
    let wired = 0;
    for (let i = 1; i < chunks.length; i++) {
      const head = chunks[i].slice(0, 260);
      if (head.includes('active: this.domainPanelVisible,')) wired++;
    }
    need(wired === slotCalls,
      `✗ settings：设置页 ${slotCalls} 个槽挂载点未全部传 active（实际 ${wired} 个；隐藏 / 模态遮挡无法暂停轮询）`);
  }

  return problems;
}

/** 在隔离沙箱里实例化 DesktopSettingsDomainSlot，验证可见性 / active / 前台闸门的真实轮询行为。 */
async function checkSlotPollingRuntime(src) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const source = (src ?? '').replace(/\r\n/g, '\n');
  const start = source.indexOf('export struct DesktopSettingsDomainSlot ');
  const end = source.indexOf('\n  @Builder', start);
  if (start < 0 || end <= start) {
    return ['✗ 运行时：找不到 DesktopSettingsDomainSlot 主体'];
  }
  const consts = (source.slice(0, start).match(/^const\s+[A-Za-z_$][\w$]*\s*(?::[^=\n]+)?=\s*[^;\n]+;/gm) ?? []).join('\n');
  const body = source.slice(start, end).replace('export struct', 'class')
    .replace(/@(State|Prop|Watch\('[^']+'\))\s+/g, '');

  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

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
    const advance = (ms) => {
      const target = now + ms;
      for (let guard = 0; guard < 10000; guard++) {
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
      }
      now = target;
    };
    return { api, advance, intervals, timeouts, now: () => now };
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
      const script = stripTypeScriptTypes(consts + '\n' + body + '\n}\nnew DesktopSettingsDomainSlot()');
      host = runInNewContext(script, sandbox);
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
    host.controller = {
      runJavaScript: () => {
        state.calls++;
        return Promise.resolve(JSON.stringify({ slot: 'settings.header', ready: true, height: state.height }));
      }
    };
    return { host };
  }

  // ── 场景 1：可见轮询 → 隐藏停止 → 恢复立即刷新并续轮询 → 前后台 / active / 卸载 ──
  {
    const clock = makeClock();
    const state = { calls: 0, parses: 0, height: 12 };
    const built = makeSlot(clock, state);
    if (built.error) return [built.error];
    const h = built.host;
    const heights = [];
    h.onContentHeight = (value) => heights.push(value);

    // 首帧 0 高自动槽的瞬时 false 不能阻断加载后的首轮轮询
    h.onSlotVisibilityChanged(false);
    h.documentReady = true;
    h.startPolling();
    await flush();
    need(state.calls === 1 && h.slotState === 'ready' && h.contentHeight === 12,
      '✗ 运行时：加载完成的首个可见槽未立即轮询 / 进入 READY（0 高瞬时 false 被误判为隐藏？）');
    need(clock.intervals.size === 1, '✗ 运行时：首轮 READY 后应有 1 个 800ms 轮询定时器');
    clock.advance(800);
    await flush();
    need(state.calls === 2, '✗ 运行时：可见期间 800ms 轮询未运行');

    // 隐藏：停表，不再读桥，期间变化不写入
    h.onSlotVisibilityChanged(false);
    need(h.pollTimer === -1 && clock.intervals.size === 0,
      '✗ 运行时：隐藏后未停止 800ms 轮询定时器（旧常驻轮询）');
    const hiddenStart = state.calls;
    state.height = 24;
    clock.advance(3200);
    await flush();
    need(state.calls === hiddenStart, '✗ 运行时：隐藏期间仍持续 runJavaScript 读快照');
    need(h.contentHeight === 12, '✗ 运行时：隐藏期间仍应停止更新，等恢复可见时刷新');

    // 恢复可见：立即刷新一次 + 应用新高度 + 恢复必要轮询
    h.onSlotVisibilityChanged(true);
    await flush();
    need(state.calls === hiddenStart + 1, '✗ 运行时：恢复可见未立即刷新一次');
    need(h.contentHeight === 24, '✗ 运行时：恢复可见后未应用新高度快照');
    need(clock.intervals.size === 1 && h.pollTimer >= 0, '✗ 运行时：恢复可见未恢复必要轮询');
    clock.advance(800);
    await flush();
    need(state.calls === hiddenStart + 2, '✗ 运行时：恢复可见后 800ms 轮询未继续');

    // 暂停保留 acceptedRaw：同值快照恢复后不重复解析
    const parsesBefore = state.parses;
    h.onSlotVisibilityChanged(false);
    h.onSlotVisibilityChanged(true);
    await flush();
    need(state.calls === hiddenStart + 3, '✗ 运行时：二次恢复可见未立即刷新');
    need(state.parses === parsesBefore, '✗ 运行时：暂停清空了 acceptedRaw 缓存（恢复后同值重复解析）');

    // 前后台：后台停表停读，回前台立即刷新并恢复轮询
    h.onHostForegroundChanged(false);
    need(h.pollTimer === -1 && clock.intervals.size === 0, '✗ 运行时：退后台未停止轮询');
    const beforeBg = state.calls;
    clock.advance(2400);
    await flush();
    need(state.calls === beforeBg, '✗ 运行时：后台期间仍持续读快照');
    h.onHostForegroundChanged(true);
    await flush();
    need(state.calls === beforeBg + 1 && clock.intervals.size === 1,
      '✗ 运行时：回前台未立即刷新并恢复轮询');

    // 宿主 active=false（面板隐藏 / 模态遮挡）
    h.active = false;
    h.onHostActiveChanged();
    need(h.pollTimer === -1 && clock.intervals.size === 0, '✗ 运行时：active=false 未停止轮询');
    const beforeInactive = state.calls;
    clock.advance(2400);
    await flush();
    need(state.calls === beforeInactive, '✗ 运行时：active=false 期间仍持续读快照');
    h.active = true;
    h.onHostActiveChanged();
    await flush();
    need(state.calls === beforeInactive + 1 && clock.intervals.size === 1,
      '✗ 运行时：active 恢复未立即刷新并恢复轮询');

    // 隐藏时直接 poll() 也必须被闸门挡住
    h.onSlotVisibilityChanged(false);
    const beforeDirect = state.calls;
    await h.poll();
    need(state.calls === beforeDirect, '✗ 运行时：隐藏时直接 poll() 仍发起 runJavaScript');

    // 卸载清理
    h.onSlotVisibilityChanged(true);
    await flush();
    h.aboutToDisappear();
    need(clock.intervals.size === 0 && h.pollTimer === -1, '✗ 运行时：卸载后未清理 800ms 轮询定时器');
  }

  // ── 场景 2：加载完成时处于后台 / 非活动：不得挂常驻定时器，恢复后立即补读 ──
  {
    const clock = makeClock();
    const state = { calls: 0, parses: 0, height: 20 };
    const built = makeSlot(clock, state);
    if (built.error) return [built.error];
    const h = built.host;
    h.onHostForegroundChanged(false);
    h.documentReady = true;
    h.startPolling();
    await flush();
    need(state.calls === 0 && clock.intervals.size === 0 && h.pollTimer === -1,
      '✗ 运行时：后台 / 非活动状态下加载完成仍启动轮询（旧常驻 800ms）');
    h.onHostForegroundChanged(true);
    await flush();
    need(state.calls === 1 && clock.intervals.size === 1 && h.contentHeight === 20,
      '✗ 运行时：后台恢复前台后未立即补读一次并恢复轮询');
    h.aboutToDisappear();
  }
  {
    const clock = makeClock();
    const state = { calls: 0, parses: 0, height: 16 };
    const built = makeSlot(clock, state);
    if (built.error) return [built.error];
    const h = built.host;
    h.active = false;
    h.documentReady = true;
    h.startPolling();
    await flush();
    need(state.calls === 0 && clock.intervals.size === 0,
      '✗ 运行时：宿主 active=false 时加载完成仍启动轮询');
    h.active = true;
    h.onHostActiveChanged();
    await flush();
    need(state.calls === 1 && clock.intervals.size === 1 && h.contentHeight === 16,
      '✗ 运行时：宿主激活后未立即刷新并恢复轮询');
    h.aboutToDisappear();
  }

  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.values(FILES)) {
    out[rel] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutate(texts, file, from, to) {
  const next = { ...texts };
  if (!next[file].includes(from)) return undefined;
  next[file] = next[file].split(from).join(to);
  return next;
}

async function judgeAll(texts) {
  const staticProblems = judge(texts);
  let runtimeProblems = [];
  try {
    runtimeProblems = await checkSlotPollingRuntime(texts[FILES.domain]);
  } catch (error) {
    runtimeProblems = ['✗ 运行时：执行异常：' + (error && error.message ? error.message : String(error))];
  }
  return [...staticProblems, ...runtimeProblems];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = await judgeAll(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS settings-poll-r23（设置域槽 800ms 轮询受 可见/active/前台 闸门控制：隐藏停止、恢复立即刷新并恢复必要轮询；R22-1 预检不回退）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧常驻 800ms：隐藏时不停轮询（可见性分支空实现）', FILES.domain,
        `    if (this.slotVisible) {
      this.slotVisible = false;
      this.pauseSlotPolling();
    }`,
        `    if (this.slotVisible) {
      this.slotVisible = false;
    }`, /隐藏|轮询|可见性/],
      ['旧常驻轮询：pollingAllowed 忽略可见 / active / 前台', FILES.domain,
        'return this.alive && this.slotVisible && this.active && this.foreground;',
        'return this.alive;', /pollingAllowed|闸门|可见|active|前台/],
      ['旧无可见性停止：去掉槽根 onVisibleAreaChange', FILES.domain,
        `    .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, _ratio: number): void => {
      this.onSlotVisibilityChanged(isVisible);
    })
`, '', /可见性|onVisibleAreaChange/],
      ['恢复可见不立即刷新（syncPolling 只起表不补读）', FILES.domain,
        `    if (!this.canPollDocument() || this.pollTimer >= 0) { return; }
    this.armPollTimer();`,
        `    if (!this.canPollDocument() || this.pollTimer >= 0) { return; }
    this.pollTimer = setInterval((): void => {
      this.poll().catch((): void => {});
    }, POLL_INTERVAL_MS);`, /syncPolling|armPollTimer|立即/],
      ['旧实现：前台变化不回传（退后台仍轮询）', FILES.domain,
        `  private onForegroundChanged(): void {
    this.onChanged(this.foreground);
  }`,
        `  private onForegroundChanged(): void {
  }`, /前景|前台|onChanged/],
      ['旧实现：槽未接宿主 active 信号', FILES.domain,
        "@Prop @Watch('onHostActiveChanged') active: boolean = true;",
        'active: boolean = true;', /active|宿主/],
      ['旧实现：设置页槽挂载点未传 active', FILES.settings,
        `              active: this.domainPanelVisible,
              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.launcher'),`,
        `              domainRegistrationSignature: desktopDomainSlotSignature(this.domainRegistrations, 'settings.launcher'),`,
        /active|设置页|SettingsPane/],
      ['旧实现：隐藏 / 后台加载完成仍挂常驻定时器', FILES.domain,
        `    // 加载完成时若已隐藏 / 后台 / 宿主非活动：不挂定时器，等恢复信号由 syncPolling 立即补读。
    if (!this.canPollDocument()) { return; }
    this.armPollTimer();`,
        `    this.armPollTimer();`, /startPolling|隐藏|闸门/],
      ['旧实现：poll 隐藏时仍读桥', FILES.domain,
        `    if (!this.pollingAllowed()) {
      this.pauseSlotPolling();
      return;
    }
    const surface: string = this.surfaceKey();`,
        `    const surface: string = this.surfaceKey();`, /poll|隐藏|闸门/],
      ['暂停清空 acceptedRaw（恢复后同值重复解析）', FILES.domain,
        `  private pauseSlotPolling(): void {
    this.readSerial++;
    this.readDeadline = 0;`,
        `  private pauseSlotPolling(): void {
    this.readSerial++;
    this.readDeadline = 0;
    this.acceptedRaw = '';
    this.acceptedSlot = undefined;`, /acceptedRaw|缓存|同值/],
      ['0 高瞬时 false 被当成隐藏（自动高槽永远量不到高度）', FILES.domain,
        `    if (!this.slotEverVisible && (this.slotState !== STATE_READY || this.containerHeight() <= 0)) {
      return;
    }`,
        '', /0 高|瞬时|加载|量不到/],
      ['R22-1 回归：预检 refreshToken 不再触发再探测', FILES.domain,
        "@Prop @Watch('onRefreshRequested') refreshToken: number = 0;",
        '@Prop refreshToken: number = 0;', /R22-1|refreshToken|预检/],
      ['R22-1 回归：预检 READY 后不停 1Hz 并卸载', FILES.domain,
        `    this.report(snapshot.slots);
    // 注册表已 READY（预检完成）：停止 1Hz 轮询并卸载预检 WebView，避免面板常开时持续唤醒。
    this.stopPollTimer();
    this.controllerAttached = false;`,
        '    this.report(snapshot.slots);', /R22-1|预检|stopPollTimer|卸载/],
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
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