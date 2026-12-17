#!/usr/bin/env node
/**
 * 门禁 R23-7（设置预检按需最小刷新）：
 *
 * 背景：R22-1 的预检一次性再探测让每次设置分区切换、面板可见性恢复、插件清单签名变化
 * 都会重载整页隐藏宿主页（new WebviewController + 完整 launchUrl 页面 + 1Hz 轮询直到 READY）。
 *
 * 本门禁要求：
 * 1. DesktopSettingsDomainSlot.ets
 *    · 导出 DesktopDomainRefreshGate：按内容签名 / 首次未确认 / 失败重试 / 保鲜期 TTL
 *      判定 probe / cache / skip；探测在途期间的新变化在完成后合并补探（不丢更新）；
 *    · DesktopSettingsDomainRegistry 在成功 / 失败收口时回调 onProbeSettled；在途收到
 *      refreshToken 时排队作废旧快照并立即再探一次；
 *    · 可见性恢复只续上被隐藏打断的探测（probeSuspended），不再无条件 refreshProbe；
 *    · 保留 R22-1：refreshToken / active 一次性再探测、失败保留 confirmedRows、
 *      READY 后 stopPollTimer + controllerAttached = false 卸载、onPageEnd 仅启动一次轮询；
 *    · 保留 R23-4：槽轮询三闸门（可见 + active + 前台的 pollingAllowed / onVisibleAreaChange）。
 * 2. SettingsPane.ets
 *    · requestDomainRefresh 经 domainRefreshAction() 闸门判定，只有 probe 才递增
 *      domainRefreshToken；cache 复用已确认注册表；skip 不创建任何预检 WebView；
 *    · 插件清单 / 分区清单 / 第三方目录签名变化经 domainGate.markChanged() 标脏并合并；
 *      目录按 JSON 签名去重；分区切换 / 可见性恢复 / onAppear 走同一闸门；
 *    · 预检收口回执 onProbeSettled 接入 onDomainProbeSettled，维护新鲜度 / 失败重试 /
 *      在途期间新变化合并补探；换宿主时重置闸门；
 *    · 保留 R22-1 接线与 R23-4 槽 active 传参。
 *
 * 运行时：在 node:vm 中实例化 DesktopDomainRefreshGate，验证首次 probe、分区切换 /
 * 可见性恢复 skip、签名变化 probe、签名回退 cache、失败重试、保鲜期过期、在途合并。
 *
 * 用法：node tools/check-precheck-reload-r23.mjs [--self-test]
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

  // ── 1. DesktopSettingsDomainSlot.ets ──
  {
    const src = (t[FILES.domain] ?? '').replace(/\r\n/g, '\n');
    const gateStart = src.indexOf('export class DesktopDomainRefreshGate ');
    need(gateStart >= 0, '✗ domain：缺少按需刷新闸门 DesktopDomainRefreshGate（旧每次激活整页重载）');
    const gate = gateStart >= 0 ? src.slice(gateStart, src.indexOf('\n@Component', gateStart) > gateStart
      ? src.indexOf('\n@Component', gateStart) : src.length) : '';
    if (gateStart >= 0) {
      need(gate.includes('decide(signature: string, now: number): string'),
        '✗ domain：闸门缺少 decide() 内容签名判定');
      need(gate.includes("return 'skip';") && gate.includes("return 'cache';") && gate.includes("return 'probe';"),
        '✗ domain：闸门未同时区分 probe / cache / skip（旧每次激活整页重载 / 旧永久不刷新）');
      need(gate.includes('DOMAIN_PRECHECK_STALE_MS'),
        '✗ domain：闸门缺少保鲜期兜底（旧永久不刷新）');
      need(gate.includes('DOMAIN_PRECHECK_RETRY_MS') && gate.includes('failed'),
        '✗ domain：闸门缺少失败重试（失败后无法恢复）');
      need(gate.includes('cachedRows(') && gate.includes('DOMAIN_CONFIRMED_CACHE_MS'),
        '✗ domain：闸门缺少已确认域缓存复用');
      need(gate.includes('beginProbe(') && gate.includes('settle(') && gate.includes('needsFollowUp('),
        '✗ domain：闸门缺少在途签名 / 收口 / 在途变化合并');
      need(gate.includes('if (this.inFlightSignature.length > 0) {'),
        '✗ domain：闸门在途期间会堆叠新探测（重复整页重载）');
      need(gate.includes('this.dirty = true;'),
        '✗ domain：闸门 markChanged 未标脏（内容变化不会触发再探测）');
    }
    const consts = src.slice(0, gateStart >= 0 ? gateStart : src.length);
    need(/const\s+DOMAIN_PRECHECK_STALE_MS\s*:\s*number\s*=\s*\d+;/.test(consts) &&
      /const\s+DOMAIN_PRECHECK_RETRY_MS\s*:\s*number\s*=\s*\d+;/.test(consts) &&
      /const\s+DOMAIN_CONFIRMED_CACHE_MS\s*:\s*number\s*=\s*\d+;/.test(consts),
      '✗ domain：缺少按需刷新窗口常量（STALE / RETRY / CACHE）');

    const regStart = src.indexOf('export struct DesktopSettingsDomainRegistry ');
    need(regStart >= 0, '✗ domain：找不到 DesktopSettingsDomainRegistry');
    const registry = regStart >= 0 ? src.slice(regStart) : '';
    need(registry.includes("@Prop @Watch('onRefreshRequested') refreshToken: number = 0;"),
      '✗ domain：缺少 refreshToken 信号（R22-1 回退）');
    need(registry.includes("@Prop @Watch('onActiveChanged') active: boolean = true;"),
      '✗ domain：缺少 active 信号（R22-1 回退）');
    need(registry.includes('onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]) => void'),
      '✗ domain：缺少 onProbeSettled 收口回执（宿主无法按需判定）');
    need(registry.includes('private confirmedRows: DesktopSettingsDomainRegistration[] | undefined = undefined;'),
      '✗ domain：缺少 confirmedRows（失败保留已确认注册表回退）');
    need(registry.includes('private probeSuspended: boolean = false;') &&
      registry.includes('private probeQueued: boolean = false;'),
      '✗ domain：缺少在途/打断探测状态（probeSuspended / probeQueued）');

    const onRefresh = slice(registry, 'private onRefreshRequested(): void {', ['private onActiveChanged(): void {']);
    need(onRefresh !== undefined && onRefresh.includes('this.refreshProbe();'),
      '✗ domain：刷新信号未触发一次性再探测（旧永久不刷新）');
    need(onRefresh !== undefined && !onRefresh.includes('if (!this.alive'),
      '✗ domain：onRefreshRequested 语义回退');

    const refreshQueued = slice(registry, 'private refreshProbe(): void {', ['private suspendProbe(): void {']);
    need(refreshQueued !== undefined && refreshQueued.includes('this.probeQueued = true;'),
      '✗ domain：在途收到 refreshToken 未排队重探（会丢更新/误标签名）');

    const onActive = slice(registry, 'private onActiveChanged(): void {', ['private refreshProbe(): void {']);
    need(onActive !== undefined && onActive.includes('this.suspendProbe();'),
      '✗ domain：隐藏/非活动未暂停加载中的探测');
    need(onActive !== undefined && /if\s*\(this\.probeSuspended\)\s*\{\s*this\.refreshProbe\(\);\s*\}/.test(onActive || ''),
      '✗ domain：可见性恢复仍无条件 refreshProbe（旧每次可见性恢复整页重载）');
    need(onActive !== undefined && !/\n    this\.refreshProbe\(\);\n  \}/.test(onActive),
      '✗ domain：onActiveChanged 仍是旧的无条件 refreshProbe');

    const refresh = slice(registry, 'private refreshProbe(): void {', ['private suspendProbe(): void {']);
    need(refresh !== undefined && refresh.includes('if (!this.alive || this.hostUrl().length === 0) { return; }') &&
      refresh.includes('if (this.registryState === STATE_LOADING) { return; }') &&
      refresh.includes('this.targetEpoch++;') &&
      refresh.includes('this.controller = new webview.WebviewController();') &&
      refresh.includes('this.stopPolling();') &&
      refresh.includes('this.documentReady = false;') &&
      refresh.includes('this.controllerAttached = false;') &&
      refresh.includes('this.registryState = STATE_LOADING;') &&
      !refresh.includes('setInterval'),
      '✗ domain：refreshProbe 一次性再探测语义回退');
    need(refresh !== undefined && refresh.includes('this.probeSuspended = false;'),
      '✗ domain：refreshProbe 未清除被打断标记');

    const suspend = slice(registry, 'private suspendProbe(): void {', ['private fail(): void {']);
    need(suspend !== undefined && suspend.includes('if (this.registryState !== STATE_LOADING) { return; }') &&
      suspend.includes('this.stopPolling();') && suspend.includes('this.probeSuspended = true;') &&
      suspend.includes('this.controllerAttached = false;') &&
      suspend.includes('this.registryState = this.confirmedRows !== undefined ? STATE_READY : STATE_FAILED;'),
      '✗ domain：suspendProbe 隐藏暂停 / 保留已确认态回退');

    const failFn = slice(registry, 'private fail(): void {', ['private startPolling(): void {']);
    need(failFn !== undefined && failFn.includes('this.onProbeSettled(false, []);'),
      '✗ domain：预检失败未回调 onProbeSettled(false)');
    need(failFn !== undefined && failFn.includes('if (this.confirmedRows !== undefined) {') &&
      failFn.includes('this.registryState = STATE_READY;') &&
      failFn.includes('this.controllerAttached = false;'),
      '✗ domain：再探测失败会清空已确认注册表');
    need(failFn !== undefined && failFn.includes('this.registryState = STATE_FAILED;') &&
      failFn.includes('this.report(empty);'),
      '✗ domain：首轮失败语义回退');

    const poll = slice(registry, 'private async poll(): Promise<void> {', ['/** 注册表预检宿主']);
    need(poll !== undefined, '✗ domain：找不到 poll()');
    if (poll !== undefined) {
      const readyAt = poll.indexOf('this.report(snapshot.slots);');
      const stopAt = readyAt >= 0 ? poll.indexOf('this.stopPollTimer();', readyAt) : -1;
      const detachAt = stopAt >= 0 ? poll.indexOf('this.controllerAttached = false;', stopAt) : -1;
      need(poll.includes('this.onProbeSettled(true, snapshot.slots);'),
        '✗ domain：预检成功未回调 onProbeSettled(true, rows)');
      need(stopAt > readyAt && detachAt > stopAt,
        '✗ domain：READY 后未停止 1Hz 轮询并卸载预检 WebView（R20-B 回退）');
      need(poll.includes('if (this.probeQueued) {') && poll.includes('this.refreshProbe();'),
        '✗ domain：在途排队探测未丢弃旧快照并立刻再探');
      need(poll.includes("this.acceptedRaw = raw.length <= 262144 ? raw : '';"),
        '✗ domain：注册表同值复用语义回退');
    }
    const startCalls = (registry.match(/this\.startPolling\(\)/g) ?? []).length;
    need(startCalls === 1, '✗ domain：startPolling() 只应在 onPageEnd 启动一次');
    need(/\.onPageEnd\(\(event: OnPageEndEvent\): void => \{[\s\S]*?this\.registryState !== STATE_LOADING[\s\S]*?this\.startPolling\(\);/.test(registry),
      '✗ domain：onPageEnd 仅在 LOADING 时启动轮询');
    need(registry.includes('parseDomainRegistrySnapshot(raw)'),
      '✗ domain：注册表白名单解析丢失');

    // R23-4 槽轮询收敛不回退
    const slot = src.slice(0, regStart >= 0 ? regStart : src.length);
    need(slot.includes("@Prop @Watch('onHostActiveChanged') active: boolean = true;") &&
      slot.includes('private pollingAllowed(): boolean') &&
      slot.includes('return this.alive && this.slotVisible && this.active && this.foreground;') &&
      slot.includes('.onVisibleAreaChange([0.0, 1.0]') &&
      slot.includes('DesktopSettingsDomainForegroundProbe'),
      '✗ domain：R23-4 槽轮询闸门回退');
  }

  // ── 2. SettingsPane.ets ──
  {
    const src = (t[FILES.settings] ?? '').replace(/\r\n/g, '\n');
    need(src.includes('const DOMAIN_REFRESH_DEBOUNCE_MS: number = 120;'),
      '✗ settings：缺少/改动了信号合并窗口常量（现有门禁契约）');
    need(src.includes('DesktopDomainRefreshGate') && src.includes('private domainGate: DesktopDomainRefreshGate = new DesktopDomainRefreshGate();'),
      '✗ settings：设置页未接入按需刷新闸门');

    const requestFn = slice(src, 'private requestDomainRefresh(): void {', ['private cancelDomainRefresh(): void {']);
    need(requestFn !== undefined, '✗ settings：缺少 requestDomainRefresh()');
    if (requestFn !== undefined) {
      need(requestFn.includes('setTimeout((): void => {') && requestFn.includes('DOMAIN_REFRESH_DEBOUNCE_MS') &&
        requestFn.includes('this.domainRefreshTimer = -1;') && requestFn.includes('this.domainRefreshToken++;'),
        '✗ settings：合并定时器或 token 递增语义被破坏');
      need(requestFn.includes('const action: string = this.domainRefreshAction();') &&
        requestFn.includes("if (action !== 'probe') { return; }"),
        '✗ settings：requestDomainRefresh 未经过闸门判定（旧每次激活整页重载）');
      need(!/this\.domainRefreshToken\+\+;/.test(requestFn.slice(0, requestFn.indexOf('this.domainRefreshAction()'))),
        '✗ settings：刷新请求在闸门判定前就递增 token（旧每次激活整页重载）');
    }
    need((src.match(/this\.domainRefreshToken\+\+;/g) ?? []).length === 1,
      '✗ settings：domainRefreshToken 只应在闸门放行后递增一次');

    const actionFn = slice(src, 'private domainRefreshAction(): string {', ['private onDomainProbeSettled(']);
    need(actionFn !== undefined && actionFn.includes('this.domainGate.decide(signature, now)') &&
      actionFn.includes("if (action === 'cache')") && actionFn.includes('this.domainGate.cachedRows(signature, now)') &&
      actionFn.includes('this.applyDomainRegistrations(cached)') &&
      actionFn.includes("else if (action === 'probe')") && actionFn.includes('this.domainGate.beginProbe(signature)'),
      '✗ settings：domainRefreshAction 未按 probe/cache/skip 分流');

    const settledFn = slice(src, 'private onDomainProbeSettled(ok: boolean, rows: DesktopSettingsDomainRegistration[]): void {',
      ['/** 宿主插件清单']);
    need(settledFn !== undefined && settledFn.includes('this.domainGate.settle(ok, rows, now)') &&
      settledFn.includes('this.domainGate.needsFollowUp(this.domainRegistrySignature())') &&
      settledFn.includes('this.requestDomainRefresh();'),
      '✗ settings：onDomainProbeSettled 未维护新鲜度 / 在途变化合并补探');

    const pluginsFn = slice(src, 'private onPluginsChanged(): void {', ['/** 可用分区清单变化']);
    need(pluginsFn !== undefined && pluginsFn.includes('this.domainPluginsSignatureOf()') &&
      pluginsFn.includes('this.domainGate.markChanged()') && pluginsFn.includes('this.requestDomainRefresh();'),
      '✗ settings：插件清单变化未标脏 / 未请求判定');
    const sectionsFn = slice(src, 'private onSectionListChanged(): void {', ['/** 切换设置分区']);
    need(sectionsFn !== undefined && sectionsFn.includes('this.domainSectionListSignatureOf()') &&
      sectionsFn.includes('this.domainGate.markChanged()') && sectionsFn.includes('this.requestDomainRefresh();'),
      '✗ settings：分区清单变化未标脏 / 未请求判定');
    const sectionFn = slice(src, 'private onSectionChanged(): void {', ['/** 可见性变化']);
    need(sectionFn !== undefined && sectionFn.includes('this.requestDomainRefresh();') &&
      !sectionFn.includes('domainRefreshToken++'),
      '✗ settings：切换分区未走闸门请求（或仍直接递增 token 整页重载）');
    const visibilityFn = slice(src, 'private onDomainPanelVisibility(visible: boolean): void {', ['/** 注册表内容签名']);
    need(visibilityFn !== undefined && visibilityFn.includes('this.domainPanelEverVisible = true;') &&
      visibilityFn.includes('this.domainPanelVisible = true;') &&
      visibilityFn.includes('if (!this.domainPanelVisible) { this.domainPanelVisible = true; }') &&
      visibilityFn.includes('this.domainPanelVisible = false;'),
      '✗ settings：可见性状态维护回退');
    need(visibilityFn !== undefined && visibilityFn.includes('if (this.domainPaneAppeared) { this.requestDomainRefresh(); }'),
      '✗ settings：可见性恢复未走按需闸门请求');
    need(src.includes("this.domainGate.reset();"),
      '✗ settings：换宿主入口未重置预检闸门');

    const catalogFn = slice(src, 'private onCatalogChanged(): void {', ['/**\n   * 预设名单的回执文案']);
    need(catalogFn !== undefined && catalogFn.includes('if (this.pluginSectionsJson === this.domainCatalogSignature) { return; }') &&
      catalogFn.includes('this.domainGate.markChanged()') && catalogFn.includes('this.requestDomainRefresh();'),
      '✗ settings：第三方目录变化未去重 / 未标脏请求');
    need(catalogFn !== undefined &&
      catalogFn.includes('const rows: PluginSectionRow[] = this.pluginSectionRows();\n    if (rows.length === 0) { return; }') &&
      catalogFn.includes("this.onSelectSection('settings.native-plugin-interfaces');"),
      '✗ settings：分区目录消失回退逻辑被改动');

    const registryBuilder = slice(src, 'private settingsDomainRegistry() {', ['private domainChromeRowVisible(): boolean {']);
    need(registryBuilder !== undefined && registryBuilder.includes('refreshToken: this.domainRefreshToken,') &&
      registryBuilder.includes('active: this.domainPanelVisible,') &&
      registryBuilder.includes('onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]): void => {') &&
      registryBuilder.includes('this.onDomainProbeSettled(ok, rows);'),
      '✗ settings：预检面未完整接 refreshToken / active / onProbeSettled');
    need(registryBuilder !== undefined && registryBuilder.includes('.width(1)') && registryBuilder.includes('.height(1)') &&
      registryBuilder.includes('.hitTestBehavior(HitTestMode.None)') &&
      registryBuilder.includes(".accessibilityLevel('no-hide-descendants')"),
      '✗ settings：1vp 隐藏预检挂载点回退');

    const buildCall = slice(src, 'build() {', ['@Builder\n  private options()']);
    need(buildCall !== undefined && buildCall.includes('.onVisibleAreaChange([0.0, 1.0]') &&
      buildCall.includes('this.onDomainPanelVisibility(isVisible)') &&
      buildCall.includes('if (this.domainPaneAppeared) { this.requestDomainRefresh(); }') &&
      buildCall.includes('else { this.domainPaneAppeared = true; }') &&
      buildCall.includes('this.cancelDomainRefresh();'),
      '✗ settings：可见性 / onAppear / onDisAppear 生命周期回退');
    need(src.includes('aboutToDisappear(): void {\n    this.cancelDomainRefresh();\n  }'),
      '✗ settings：销毁时未清理合并定时器');
    need(src.includes('aboutToAppear(): void {\n    this.domainPluginsSignature = this.domainPluginsSignatureOf();\n    this.domainSectionListSignature = this.domainSectionListSignatureOf();\n  }'),
      '✗ settings：aboutToAppear 签名初始化回退');

    // R23-4：槽挂载点 active 传参不回退
    const chunks = src.split('DesktopSettingsDomainSlot({');
    let wired = 0;
    for (let i = 1; i < chunks.length; i++) {
      if (chunks[i].slice(0, 260).includes('active: this.domainPanelVisible,')) wired++;
    }
    need(chunks.length - 1 > 0 && wired === chunks.length - 1,
      '✗ settings：R23-4 槽 active 传参回退');
  }

  return problems;
}

/** 运行时：在隔离沙箱里实例化 DesktopDomainRefreshGate，验证按需判定与缓存/重试/合流。 */
function checkGateRuntime(src) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const source = (src ?? '').replace(/\r\n/g, '\n');
  const constLines = (source.match(/^const\s+DOMAIN_(?:PRECHECK|CONFIRMED)_[A-Z_]+\s*:\s*number\s*=\s*\d+;/gm) ?? []).join('\n');
  if (!constLines.includes('DOMAIN_PRECHECK_STALE_MS') || !constLines.includes('DOMAIN_PRECHECK_RETRY_MS') ||
    !constLines.includes('DOMAIN_CONFIRMED_CACHE_MS')) {
    return ['✗ 运行时：找不到闸门窗口常量'];
  }
  const start = source.indexOf('export class DesktopDomainRefreshGate ');
  const end = source.indexOf('\n@Component', start);
  if (start < 0 || end <= start) return ['✗ 运行时：找不到 DesktopDomainRefreshGate'];
  let make;
  try {
    const script = stripTypeScriptTypes(constLines + '\n' +
      source.slice(start, end).replace(/^export\s+class/, 'class') +
      '\nconst __STALE = DOMAIN_PRECHECK_STALE_MS, __RETRY = DOMAIN_PRECHECK_RETRY_MS, __CACHE = DOMAIN_CONFIRMED_CACHE_MS;\n' +
      '({ make: () => new DesktopDomainRefreshGate(), stale: __STALE, retry: __RETRY, cache: __CACHE })');
    make = runInNewContext(script, {});
  } catch (error) {
    return ['✗ 运行时：无法实例化 DesktopDomainRefreshGate：' + error.message];
  }
  if (!make || typeof make.make !== 'function') return ['✗ 运行时：沙箱未返回闸门工厂'];
  const STALE = make.stale;
  const RETRY = make.retry;
  const CACHE = make.cache;
  need(typeof STALE === 'number' && STALE > 0 && typeof RETRY === 'number' && RETRY > 0 &&
    typeof CACHE === 'number' && CACHE > 0, '✗ 运行时：窗口常量无效');
  const rowsA = [{ slot: 'settings.header', count: 1, keys: ['a'] }];
  const rowsB = [{ slot: 'settings.header', count: 2, keys: ['a', 'b'] }];
  const t0 = 1000000;

  // 首次必须 probe（必要首次加载）
  const g = make.make();
  need(g.decide('A', t0) === 'probe', '✗ 运行时：首次/未确认未放行 probe（永久不刷新）');
  g.beginProbe('A');
  g.settle(true, rowsA, t0);
  need(g.decide('A', t0 + 1000) === 'skip',
    '✗ 运行时：分区切换/可见性恢复在内容未变时仍整页重载（decide 应 skip）');

  // 信号来回但签名未变 ⇒ skip；新签名 ⇒ probe
  g.markChanged();
  need(g.decide('A', t0 + 2000) === 'skip', '✗ 运行时：签名未变的信号仍触发重载');
  g.markChanged();
  need(g.decide('B', t0 + 3000) === 'probe', '✗ 运行时：签名实际变化未触发 probe（旧永久不刷新）');
  g.beginProbe('B');
  g.settle(true, rowsB, t0 + 3000);

  // 回到已确认签名且缓存新鲜 ⇒ cache 复用
  g.markChanged();
  need(g.decide('A', t0 + 4000) === 'cache', '✗ 运行时：回到已确认签名未复用缓存（仍重载）');
  const cachedA = g.cachedRows('A', t0 + 4000);
  need(Array.isArray(cachedA) && cachedA.length === 1 && cachedA[0].count === 1,
    '✗ 运行时：cachedRows 未返回已确认注册表');

  // 缓存过期后不再复用
  need(g.cachedRows('A', t0 + 4000 + CACHE + 1) === undefined,
    '✗ 运行时：已确认域缓存过期后仍被复用');

  // 不 dirty 时超过保鲜期必须补一次重验（不得永久不刷新）
  const gStale = make.make();
  gStale.decide('S', t0);
  gStale.beginProbe('S');
  gStale.settle(true, rowsA, t0);
  need(gStale.decide('S', t0 + STALE - 1) === 'skip', '✗ 运行时：保鲜期内不应重载');
  need(gStale.decide('S', t0 + STALE) === 'probe',
    '✗ 运行时：超过保鲜期仍不重验（旧永久不刷新）');

  // 失败后最小间隔内不风暴重试，间隔后允许重试
  const gFail = make.make();
  need(gFail.decide('F', t0) === 'probe', '✗ 运行时：首轮失败前未放行 probe');
  gFail.beginProbe('F');
  gFail.settle(false, [], t0);
  need(gFail.decide('F', t0 + RETRY - 1) === 'skip', '✗ 运行时：失败后立即重试（重载风暴）');
  need(gFail.decide('F', t0 + RETRY) === 'probe', '✗ 运行时：失败后过了重试间隔仍无法重试');

  // 再探测失败保留已确认缓存，不丢域
  const gKeep = make.make();
  gKeep.decide('A', t0);
  gKeep.beginProbe('A');
  gKeep.settle(true, rowsA, t0);
  gKeep.markChanged();
  need(gKeep.decide('B', t0 + 100) === 'probe', '✗ 运行时：确认后再变化未 probe');
  gKeep.beginProbe('B');
  gKeep.settle(false, [], t0 + 200);
  need(Array.isArray(gKeep.cachedRows('A', t0 + 300)) && gKeep.cachedRows('A', t0 + 300)[0].count === 1,
    '✗ 运行时：再探测失败清掉了已确认域缓存');

  // 探测在途期间又有新变化 ⇒ settle 后 needsFollowUp 通知宿主补探
  const gFlight = make.make();
  gFlight.decide('A', t0);
  gFlight.beginProbe('A');
  gFlight.markChanged();
  // 在途期间不堆叠新探测（等本次收口后由 needsFollowUp 合并补探）
  need(gFlight.decide('B', t0 + 50) === 'skip', '✗ 运行时：在途期间又发起了新探测（重复整页重载）');
  gFlight.settle(true, rowsA, t0 + 100);
  need(gFlight.needsFollowUp('B') === true, '✗ 运行时：在途新变化未触发合并补探（会丢更新）');
  need(gFlight.needsFollowUp('A') === false, '✗ 运行时：在途变化回到同一签名仍要求补探');

  // 换宿主 reset 后必须重新首次探测
  g.reset();
  need(g.decide('A', t0 + 5000) === 'probe', '✗ 运行时：reset 后未重新放行首次探测');

  // 缓存条目上限：超过上限淘汰最旧
  const gCap = make.make();
  for (let i = 0; i < 6; i++) {
    gCap.beginProbe('K' + i);
    gCap.settle(true, rowsA, t0 + i);
  }
  need(gCap.cachedRows('K5', t0 + 10) !== undefined, '✗ 运行时：最新缓存条目缺失');
  need(gCap.cachedRows('K0', t0 + 10) === undefined, '✗ 运行时：缓存条目未按上限淘汰');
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
    runtimeProblems = checkGateRuntime(texts[FILES.domain]);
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
  console.log('PASS precheck-reload-r23（预检按需最小刷新：分区切换/可见性恢复不重载；内容签名变化才 probe，回退复用已确认缓存，失败可重试，过期兜底重验，在途变化合并）');

  if (process.argv.includes('--self-test')) {
    const D = FILES.domain;
    const S = FILES.settings;
    const mutations = [
      ['旧每次激活整页重载：闸门 decide 永远 probe', D,
        'decide(signature: string, now: number): string {',
        'decide(signature: string, now: number): string {\n    return \'probe\';', /重载|skip|cache/],
      ['旧每次激活整页重载：requestDomainRefresh 绕过闸门直接递增 token', S,
        `      const action: string = this.domainRefreshAction();
      if (action !== 'probe') { return; }
      this.domainRefreshToken++;`,
        '      this.domainRefreshToken++;', /闸门|整页重载/],
      ['旧永久不刷新：闸门 decide 永远 skip', D,
        'decide(signature: string, now: number): string {',
        'decide(signature: string, now: number): string {\n    return \'skip\';', /永久不刷新|首次|probe/],
      ['旧永久不刷新：切换分区不请求再探测', S,
        `  private onSectionChanged(): void {
    this.requestDomainRefresh();
  }`,
        `  private onSectionChanged(): void {
  }`, /分区|再探测|闸门/],
      ['旧每次可见性恢复整页重载：onActiveChanged 无条件 refreshProbe', D,
        `    if (this.probeSuspended) {
      this.refreshProbe();
    }`,
        '    this.refreshProbe();', /可见性恢复|无条件/],
      ['去掉失败重试：failed 永远跳过', D,
        "      if (this.settled && now - this.settledAt < DOMAIN_PRECHECK_RETRY_MS) { return 'skip'; }",
        "      return 'skip';", /失败|重试|运行时/],
      ['去掉保鲜期兜底：不 dirty 时永不重验', D,
        "    return now - this.settledAt >= DOMAIN_PRECHECK_STALE_MS ? 'probe' : 'skip';",
        "    return 'skip';", /永久不刷新|保鲜|过期|运行时/],
      ['去掉已确认域缓存复用：cache 改 probe', D,
        "          return 'cache';",
        "          return 'probe';", /缓存|cache|运行时/],
      ['去掉在途合并：markChanged 不置脏', D,
        '  markChanged(): void {\n    this.dirty = true;\n  }',
        '  markChanged(): void {\n  }', /标脏|在途|合并|运行时/],
      ['去掉在途排队：refreshProbe 在途不置 probeQueued', D,
        '      this.probeQueued = true;\n    }',
        '    }', /排队|更新|probeQueued/],
      ['READY 后不停 1Hz 轮询/不卸载预检面', D,
        `    this.stopPollTimer();
    this.controllerAttached = false;
  }`,
        `    this.stopPollTimer();
  }`, /卸载|controllerAttached|停/],
      ['再探测失败清空已确认注册表', D,
        `    if (this.confirmedRows !== undefined) {
      // 一次性再探测失败：保留上次已确认的注册表并回到 READY（预检面卸载），
      // 等下一次刷新信号再试，不能把已上屏的设置槽清空。
      this.registryState = STATE_READY;
      this.controllerAttached = false;
      return;
    }`,
        '', /confirmedRows|清空|失败/],
      ['R22-1 回退：预检不回调 onProbeSettled', D,
        '    this.onProbeSettled(true, snapshot.slots);',
        '', /onProbeSettled|收口/],
      ['R23-4 回退：槽轮询闸门被绕开', D,
        '    return this.alive && this.slotVisible && this.active && this.foreground;',
        '    return this.alive;', /R23-4|轮询闸门/],
      ['设置页未把收口回执接入闸门', S,
        `          onProbeSettled: (ok: boolean, rows: DesktopSettingsDomainRegistration[]): void => {
            this.onDomainProbeSettled(ok, rows);
          }`,
        '', /onProbeSettled|收口/],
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