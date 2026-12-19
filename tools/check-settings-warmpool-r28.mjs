#!/usr/bin/env node
/**
 * R28-1 门禁：工作台级设置面保活池（关闭→重开复用暖实例 / 停放停表 / 条件释放 / 零第三方不保活 / 不冻结 ArkWeb / M1 回退不破）。
 *
 * 静态检查对象：
 *   - entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets（纯状态机 + AppStorage 握手协议）
 *   - entry/src/main/ets/pages/DesktopWorkspace.ets（持有 ComponentContent、停放 / 复用 / 释放条件）
 *   - entry/src/main/ets/view/SettingsPane.ets（停放信号停表、命令驱动分区、保留域注册表结论）
 *   - entry/src/main/ets/desktop/DesktopNativePluginSurface.ets（poolParked：停表不销毁、canMeasureDocument 阻断）
 *
 * 同时跑一份生命周期模型（旧：关闭即销毁 + 重开冷启；新：停放 + 复用 attach/loadUrl=0 + 释放）。
 * `--self-test` 会逐项注入旧行为 / 回归变异，要求门禁全部判红。
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const INDEX = 'entry/src/main/ets/pages/IndexContent.ets';
const WORKSPACE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const PANE = 'entry/src/main/ets/view/SettingsPane.ets';
const SURFACE = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
const POOL = 'entry/src/main/ets/desktop/DesktopSettingsSurfacePool.ets';
const DOMAIN = 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets';

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function after(src, needle, len = 2600) {
  const at = src.indexOf(needle);
  if (at < 0) { return ''; }
  return src.slice(at, at + len);
}

function between(src, startNeedle, endNeedle, from = 0) {
  const a = src.indexOf(startNeedle, from);
  if (a < 0) { return ''; }
  const b = src.indexOf(endNeedle, a + startNeedle.length);
  if (b < 0) { return ''; }
  return src.slice(a, b + endNeedle.length);
}

function count(src, needle) {
  let n = 0;
  let at = 0;
  while (true) {
    const i = src.indexOf(needle, at);
    if (i < 0) { return n; }
    n += 1;
    at = i + needle.length;
  }
}

/** 生命周期最小模型：验证旧 / 新行为差异与释放条件。 */
function modelLifecycle() {
  const makeMachine = (modern) => {
    const m = { coldStarts: 0, attach: 0, loadUrl: 0, disposes: 0, parked: false, timer: false, alive: false, timerFires: 0 };
    m.open = (eligible = true) => {
      if (modern && m.parked && eligible) {
        m.parked = false;
        m.timer = false;
        return; // 复用同一份 content：attach / loadUrl 均不计
      }
      m.coldStarts += 1;
      m.attach += 1;
      m.loadUrl += 1;
      m.alive = true;
    };
    m.close = (keepEligible = true) => {
      if (modern && keepEligible && m.alive) {
        m.parked = true;
        m.timer = true; // 停放：隐藏停表，暖实例保留
        return;
      }
      if (m.alive) { m.disposes += 1; }
      m.alive = false;
      m.parked = false;
      m.timer = false;
    };
    m.release = () => {
      if (!m.parked && !m.alive) { return; }
      if (m.alive) { m.disposes += 1; }
      m.alive = false;
      m.parked = false;
      m.timer = false;
    };
    m.timeout = () => {
      if (m.parked && m.timer) {
        m.timerFires += 1;
        m.disposes += 1;
        m.alive = false;
        m.parked = false;
        m.timer = false;
      }
    };
    return m;
  };

  const oldMachine = makeMachine(false);
  oldMachine.open();
  oldMachine.close();
  oldMachine.open();
  if (!(oldMachine.coldStarts === 2 && oldMachine.attach === 2 && oldMachine.loadUrl === 2 && oldMachine.disposes === 1)) {
    return { ok: false, reason: 'old lifecycle model mismatch' };
  }

  const newMachine = makeMachine(true);
  newMachine.open();
  newMachine.close();
  if (!(newMachine.parked && newMachine.alive && newMachine.timer && newMachine.disposes === 0)) {
    return { ok: false, reason: 'new park model mismatch' };
  }
  newMachine.open();
  if (!(newMachine.coldStarts === 1 && newMachine.attach === 1 && newMachine.loadUrl === 1 && newMachine.disposes === 0)) {
    return { ok: false, reason: 'new reuse must be attach/loadUrl=0' };
  }
  newMachine.close();
  newMachine.timeout();
  if (!(newMachine.disposes === 1 && !newMachine.alive && !newMachine.parked && !newMachine.timer)) {
    return { ok: false, reason: 'timeout release mismatch' };
  }
  newMachine.open();
  if (!(newMachine.coldStarts === 2)) {
    return { ok: false, reason: 'after timeout reopen must cold start' };
  }
  newMachine.close();
  newMachine.release(); // background / host-change / plugin-change / zero-thirdparty / memory-pressure
  if (!(newMachine.disposes === 2 && !newMachine.alive && !newMachine.parked)) {
    return { ok: false, reason: 'release mismatch' };
  }
  // 零第三方：关闭不得停放（keepEligible=false）且不得保活
  const zero = makeMachine(true);
  zero.open();
  zero.close(false);
  if (!(!zero.parked && !zero.alive && zero.disposes === 1 && !zero.timer)) {
    return { ok: false, reason: 'zero third-party must not keep alive' };
  }
  return { ok: true, reason: 'ok' };
}

/** 回放真实窗口归属判断和设置页的关闭、复用、再关闭。 */
function replayWarmClose(source, pool) {
  assert.match(source, /@StorageProp\('dshSettingsSurfacePoolCommand'\)\s+@Watch\('resumePooledSettings'\)\s+private settingsPoolCommand:/);
  const pick = (src, name, indent) => {
    const start = src.indexOf(name);
    assert(start >= 0, name);
    const end = src.indexOf('\n' + indent + '}', start);
    assert(end > start, name);
    return src.slice(start, end + indent.length + 2);
  };
  const methods = ['pageShown', 'closeDesktopSettings', 'resumePooledSettings']
    .map(name => pick(source, 'private ' + name + '(', '  ')).join('\n');
  const helpers = ['settingsSurfacePoolOwnerToken', 'parseSettingsSurfacePoolCommand']
    .map(name => pick(pool, 'function ' + name + '(', '')).join('\n');
  const Page = runInNewContext(stripTypeScriptTypes(helpers + '\n(class Page { ' + methods + ' })'));
  let closes = 0;
  const page = Object.assign(new Page(), {
    desktopSettingsEntry: true, desktopSettingsVisible: true,
    getUIContext: () => ({ getWindowName: () => 'host-a' }),
    onCloseSettings: () => { closes++; }, resetShortcutChord() {}, reloadDesktopShortcutKeys() {}
  });
  const issue = signal => { page.settingsPoolCommand = signal; page.resumePooledSettings(); };
  for (let i = 1; i <= 3; i++) {
    page.closeDesktopSettings();
    page.closeDesktopSettings();
    assert.equal(closes, i, 'each warm opening must accept exactly one close');
    issue('host-b|1|settings.general');
    issue('host-a|0|settings.general');
    assert.equal(page.desktopSettingsVisible, false, 'foreign or invalid signal resumed settings');
    issue('host-a|' + i + '|settings.general');
    assert.equal(page.desktopSettingsVisible, true, 'same-section reuse must restore the settings page');
  }
  page.desktopSettingsEntry = false;
  page.desktopSettingsVisible = false;
  issue('host-a|4|settings.general');
  assert.equal(page.desktopSettingsVisible, false);
}

/** 对给定源码集合做 R28-1 门禁校验，返回错误列表。 */
function verify(sources) {
  const errors = [];
  const need = (cond, message) => { if (!cond) { errors.push(message); } };
  const ws = sources[WORKSPACE];
  const pane = sources[PANE];
  const surf = sources[SURFACE];
  const pool = sources[POOL];
  try { replayWarmClose(sources[INDEX], pool); }
  catch (e) { errors.push('warm close: ' + e.message.slice(0, 125)); }

  // ---- 1. 保活池 helper ----
  need(pool.length > 0, 'missing DesktopSettingsSurfacePool.ets');
  need(pool.includes('export const SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = 45000;'), 'keep-alive default must be 45s (30-60s)');
  need(pool.includes('SETTINGS_SURFACE_POOL_KEEPALIVE_MIN_MS: number = 5000;') &&
    pool.includes('SETTINGS_SURFACE_POOL_KEEPALIVE_MAX_MS: number = 120000;'), 'keep-alive window must be bounded');
  need(pool.includes('resolveSettingsSurfacePoolKeepAliveMs') && pool.includes('isFinite(override)'), 'keep-alive must be configurable + clamped');
  need(pool.includes("SETTINGS_SURFACE_POOL_PARKED_KEY: string = 'dshSettingsSurfacePoolParked';") &&
    pool.includes("SETTINGS_SURFACE_POOL_COMMAND_KEY: string = 'dshSettingsSurfacePoolCommand';"), 'pool AppStorage signal keys missing');
  need(pool.includes('export class DesktopSettingsSurfacePool {') && pool.includes('takeForReuse()') &&
    pool.includes('release(_reason: DesktopSettingsSurfacePoolReleaseReason)'), 'pool state machine methods missing');
  need(pool.includes('export function shouldKeepDesktopSettingsSurfacePool(') &&
    pool.includes('if (!input.compatibleClientPlugins) { return false; }') &&
    pool.includes('if (!input.pageActive || !input.pageVisible) { return false; }') &&
    pool.includes('if (input.hostUrl.length === 0 || input.hostUrl !== input.pooledHostUrl) { return false; }') &&
    pool.includes('if (input.ownerEpoch !== input.pooledOwnerEpoch) { return false; }') &&
    pool.includes('if (input.pluginRevision !== input.pooledPluginRevision) { return false; }') &&
    pool.includes('if (!input.sharedProbeReported || input.sharedProbeFallback) { return false; }') &&
    pool.includes('if (input.leavingToWeb) { return false; }') &&
    pool.includes('return input.poolReadyToPark;'), 'keep-alive gates must cover zero-tp/background/host/owner/plugin/report/web/pool');
  need(pool.includes('setTimeout((): void => {') && pool.includes('clearTimeout(this.timer)') &&
    pool.includes('this.timerGeneration++') &&
    pool.includes("if (generation !== this.timerGeneration || this.state !== 'parked') { return; }") &&
    pool.includes('try { onTimeout(expired); } catch (_) {}'),
    'pool timeout must be single-shot guarded and dispose via onTimeout (no zombie timer)');
  need(pool.includes('if (!compatibleClientPlugins || !pageActive || !pageVisible) { return false; }'),
    'reuse must require zero-thirdparty gate + foreground');
  need(pool.includes("parseSettingsSurfacePoolCommand") && pool.includes("if (signal.substring(0, first) !== owner) { return undefined; }") &&
    pool.includes('Number.isInteger(serial)'), 'pool command must be owner-scoped + validated');
  need(pool.includes('EnvironmentCallback') && pool.includes('onMemoryLevel(level: AbilityConstant.MemoryLevel)') &&
    pool.includes("off('environment', callbackId)"), 'memory-pressure guard must register + detach');
  need(!pool.includes('.enabled(false)') && !pool.includes('.enabled('), 'pool must not freeze ArkWeb via enabled(false)');

  // ---- 2. Workspace：持有 / 复用 / 停放 / 释放 ----
  need(ws.includes('private settingsSurfacePool: DesktopSettingsSurfacePool = new DesktopSettingsSurfacePool();'),
    'workspace must own the settings surface pool');
  need(ws.includes('private settingsPoolPluginRevision: number = 0;') &&
    ws.includes('this.settingsPoolPluginRevision++;'), 'plugin revision must advance on plugin changes');
  const open = after(ws, "private async openSettings(section: string = ''): Promise<void> {", 5200);
  need(open.includes('this.takePooledSettingsSurface(ownerEpoch)'), 'openSettings must try the warm pool first');
  need(open.includes('content.update(this.settingsSurfaceParams());'), 'reused content must update params before re-open');
  need(open.includes('await ui.openBindSheet(content, this.settingsSheetOptions(content, size));') &&
    open.includes('this.beginFreshSettingsSurface(ownerEpoch);') &&
    open.includes('const fresh = new ComponentContent<DesktopSettingsSurfaceParams>(ui, wrapBuilder(buildDesktopSettingsSurface),'),
    'openSettings must reuse pooled content and only create a fresh page as fallback');
  need(open.indexOf('takePooledSettingsSurface(ownerEpoch)') < open.indexOf('new ComponentContent<DesktopSettingsSurfaceParams>'),
    'pool reuse must precede fresh ComponentContent creation');
  need(open.includes('this.settingsSurfacePool.markOpen();'), 'pool state must transition to open');

  const takeIdx = ws.indexOf('private takePooledSettingsSurface(ownerEpoch: number)');
  need(takeIdx >= 0, 'takePooledSettingsSurface missing');
  const take = after(ws.slice(Math.max(0, takeIdx)), 'private takePooledSettingsSurface(ownerEpoch: number)', 2200);
  need(take.includes('this.settingsSurfacePool.canReuse(this.hostUrl, ownerEpoch, this.settingsPoolPluginRevision,') &&
    take.includes('this.compatibleClientPlugins, this.pageActive, this.pageVisible)'), 'reuse must require same host/owner/plugin revision + third-party + foreground');
  need(take.includes('this.settingsSurfacePool.takeForReuse()'), 'reuse must take the parked content');
  need(take.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), false));') &&
    take.includes('this.issueSettingsPoolSelection();'), 'reuse must clear parked signal and dispatch target section');
  need(take.includes('this.acceptSettingsSharedProbePresence(this.hostUrl, true);') &&
    between(ws, 'private confirmPooledSettingsSurfacePresented(): void {', '\n  }').includes('this.noteSettingsSharedProbeReported();') &&
    ws.includes('this.confirmPooledSettingsSurfacePresented();'), 'M1 fallback: reuse must restore shared-probe presence/reported (no A/B cold start)');

  const dismissed = after(ws, 'private settingsDismissed(): void {', 5200);
  need(dismissed.includes('shouldKeepDesktopSettingsSurfacePool({') &&
    dismissed.includes('this.settingsSurfacePool.park(content, this.hostUrl, this.settingsOwnerEpoch,') &&
    dismissed.includes('this.settingsPoolPluginRevision, this.settingsPoolKeepAliveMs(),'),
    'settingsDismissed must park eligible content in workspace pool');
  need(dismissed.includes('if (!parked && content !== undefined) {') &&
    !dismissed.includes('if (content !== undefined) { disposeOverlayContent(content); }'),
    'old close-destroys path must be replaced by guarded park/dispose');
  need(dismissed.includes('sharedProbeReported: sharedProbeReported,') && dismissed.includes('leavingToWeb:'),
    'park decision must include shared-probe report + leaving-to-web gates');
  need(dismissed.includes('this.settingsSurfacePool.clear();'), 'non-eligible dismiss must clear pool state');
  need(ws.includes('const sharedProbeReported: boolean = this.settingsSharedProbeReported;') &&
    ws.includes('this.endSettingsSharedProbeWindow();\n    this.settingsSharedProbeReported = false;') &&
    ws.includes('if (sharedProbeReported) { this.pluginCatalogBootstrapDone = true; }'),
    'R27-1 close bootstrap anchors must remain intact');

  const close = after(ws, 'private closeSettings(byUser: boolean = false): void {', 1400);
  need(close.includes('this.settingsSurfacePool.markParking()') &&
    close.includes('publishSettingsSurfacePoolParked(encodeSettingsSurfacePoolParkedSignal(this.settingsPoolOwner(), true));'),
    'closeSettings must mark parking and publish parked signal (C stops polling immediately)');
  need(close.includes('this.settingsClosingByUser = byUser;\n    // R27-1：关闭设置即取消共享设置面缺席兜底 / 掉落接管窗口（重开重新计时）。\n    this.endSettingsSharedProbeWindow();'),
    'R27-1 closeSettings anchor must remain intact');

  // 释放条件：超时 / 后台 / 换宿主 / owner / 插件启停 / 零第三方 / 内存压力 / 销毁
  need(ws.includes('private onSettingsSurfacePoolExpired(content: ComponentContent<DesktopSettingsSurfaceParams>): void {') &&
    after(ws, 'private onSettingsSurfacePoolExpired(', 800).includes('disposeOverlayContent(content);'),
    'timeout expiry must dispose warm content');
  need(after(ws, 'onPageHide(): void {', 900).includes("this.releaseSettingsSurfacePool('background');"),
    'background (onPageHide) must release pool');
  need(after(ws, 'private onHostChanged(): void {', 900).includes("this.releaseSettingsSurfacePool('host-change');"),
    'host change must release pool');
  need(after(ws, 'private settingsOwnerChanged(): void {', 900).includes("this.releaseSettingsSurfacePool('owner-change');"),
    'owner change must release parked pool');
  need(after(ws, 'data.onPluginManagerChanged = (): void => {', 2000).includes('this.settingsPoolPluginRevision++;') &&
    after(ws, 'data.onPluginManagerChanged = (): void => {', 2000).includes("this.releaseSettingsSurfacePool('plugin-change');"),
    'plugin enable/disable/upgrade must bump revision and release pool');
  need(after(ws, 'private acceptCompatibleClientPlugins(next: boolean)', 1600).includes("this.releaseSettingsSurfacePool('zero-thirdparty');"),
    'zero third-party (acceptCompatible=false) must release pool');
  need(after(ws, 'private resetCompatibleClientPlugins(): void {', 1200).includes("this.releaseSettingsSurfacePool('zero-thirdparty');"),
    'compat reset must release pool');
  need(ws.includes('this.releaseSettingsSurfacePool(\'destroy\');') && ws.includes('this.detachSettingsSurfacePoolMemoryGuard();'),
    'aboutToDisappear must release pool + detach memory guard');
  need(ws.includes('attachSettingsSurfacePoolMemoryGuard()') &&
    ws.includes('AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW') &&
    ws.includes('AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL') &&
    ws.includes("this.releaseSettingsSurfacePool('memory-pressure');"), 'memory pressure must release pool');
  need(ws.includes('this.settingsPoolPluginRevision, this.settingsPoolKeepAliveMs(),') &&
    ws.includes('resolveSettingsSurfacePoolKeepAliveMs(configured !== undefined ? configured : SETTINGS_SURFACE_POOL_KEEPALIVE_MS)'),
    'keep-alive duration must be constant/config with clamp');
  need(ws.includes('publishSettingsSurfacePoolCommand(encodeSettingsSurfacePoolCommandSignal(this.settingsPoolOwner(),'),
    'reuse must dispatch section command');

  // ---- 3. SettingsPane：停放停表 / 命令驱动 / 保留域注册表 / 不冻结 ----
  need(pane.includes("@StorageProp('dshSettingsSurfacePoolParked') @Watch('onPoolSignalChanged') private poolSignal: string = '';") &&
    pane.includes("@StorageProp('dshSettingsSurfacePoolCommand') @Watch('onPoolCommandChanged') private poolCommandSignal: string = '';"),
    'SettingsPane must subscribe to pool parked/command signals');
  need(pane.includes('private poolParkedNow(): boolean {') &&
    pane.includes('return settingsSurfacePoolParkedForOwner(this.poolSignal, this.settingsPoolOwner());'),
    'SettingsPane must compute parked state live per window owner');
  const serving = between(pane, 'private sharedSettingsProbeServing(): boolean {', '\n  }');
  need(serving.includes('if (this.poolParkedNow()) { return false; }'), 'parked must revoke shared-probe serving (stop presence)');
  const parkedHook = between(pane, 'private onPoolParkedChanged(): void {', '\n  }');
  need(parkedHook.includes('this.cancelPluginSurfacePrewarm();') && parkedHook.includes('this.cancelSharedDomainFallback();') &&
    parkedHook.includes('this.cancelDomainRefresh();') && parkedHook.includes('this.cancelDomainRegistryArm();') &&
    parkedHook.includes('this.syncSharedSettingsProbePresence();'),
    'parking must stop timers (prewarm/domain/fallback) without destroying warm instance');
  const disposeProbe = between(pane, 'private disposeSharedSettingsProbe(): void {', '\n  }');
  need(disposeProbe.includes('if (!this.poolParkedNow()) {') &&
    disposeProbe.includes('this.sharedDomainRegistryLive = false;'),
    'parked close must preserve shared domain-registry result for reuse');
  const commandHook = between(pane, 'private applySettingsPoolCommand(): void {', '\n  }');
  need(commandHook.includes('parseSettingsSurfacePoolCommand(this.poolCommandSignal, this.settingsPoolOwner())') &&
    commandHook.includes('command.serial <= this.poolCommandAppliedSerial') &&
    commandHook.includes('this.notePluginSectionSelected(command.section);\n    this.onSelectSection(command.section);'),
    'reuse must drive section via owner-scoped serial command + onSelectSection');
  const appear = between(pane, '.onAppear((): void => {', '})\n      .onDisAppear');
  need(appear.includes('this.scheduleDomainRegistryArm();\n        // R26-1：首帧之后空闲预热第三方原版设置面（仅当真实目录存在插件分区；延迟 900ms）。\n        this.schedulePluginSurfacePrewarm();') &&
    appear.includes('this.applySettingsPoolCommand();') && appear.includes('this.syncSharedSettingsProbePresence();') &&
    !appear.includes('pluginSurfaceMounted = true'), 'onAppear must keep R26-1/R27-1 sequence and add command/presence sync');
  const original = between(pane, 'private pluginOriginalSection() {', '\n  @Builder\n  private pluginInterfaceSection()');
  need(original.length > 0 && original.includes('poolParked: this.poolParkedNow(),') &&
    original.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    original.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    original.includes('if (!this.pluginPrewarmSuspended) {') &&
    !original.includes('.enabled('), 'pluginOriginalSection must pass poolParked and keep R26/R27/R36 anchors, never enabled(false)');
  need(count(pane, 'DesktopNativePluginSurface({') === 1, 'SettingsPane must keep exactly 1 surface mount site (single shared C, no second original surface)');

  // ---- 4. Surface：poolParked 停表不销毁 ----
  need(surf.includes("@Prop @Watch('poolParkChanged') poolParked: boolean = false;"), 'Surface must declare poolParked prop/watch');
  const measure = between(surf, 'private canMeasureDocument(): boolean {', '\n  }');
  need(measure.includes('if (this.poolParked) { return false; }'), 'poolParked must block polling/measure (stop timer)');
  const poolChanged = between(surf, 'private poolParkChanged(): void {', '\n  }');
  need(poolChanged.includes('if (this.poolParked) {\n      this.stop();\n      return;\n    }') &&
    poolChanged.includes('this.startPolling();'), 'pool park must stop polling and resume on unpark');
  need(!poolChanged.includes('this.reload(') && !poolChanged.includes('.enabled('),
    'pool park must not reload/recreate or freeze the warm instance via enabled(false)');
  need(!surf.includes('.enabled(false)'), 'Surface must not use enabled(false) to freeze ArkWeb');

  // ---- 5. R60 域槽 lite 回退与暖池隔离（不接暖池、不新建 Web/controller、不冻结）----
  const domain = sources[DOMAIN] ?? '';
  need(domain.length > 0, 'missing DesktopSettingsDomainSlot.ets');
  need(count(domain, 'Web({') === 2, 'R60 domain slot must keep 2 Web sites (single slot + registry probe)');
  const domainSlotStart = domain.indexOf('export struct DesktopSettingsDomainSlot ');
  const domainRegistryStart = domain.indexOf('export struct DesktopSettingsDomainRegistry');
  const domainSlot = domainSlotStart >= 0 && domainRegistryStart > domainSlotStart
    ? domain.slice(domainSlotStart, domainRegistryStart) : '';
  need(count(domainSlot, 'new webview.WebviewController()') === 3,
    'R60 domain slot must keep the existing 3 controllers (lite fallback reuses the same controller)');
  need(!domain.includes('SettingsSurfacePool') && !domain.includes('settingsSurfacePool') &&
    !domain.includes('dshSettingsSurfacePool'),
    'R60 domain slot lite path must stay outside the settings warm pool (no pool handshake / keepalive)');
  need(!domain.includes('.enabled(false)'), 'R60 domain slot must not freeze ArkWeb via enabled(false)');
  const liteFallback = between(domain, 'private tryLiteFallback(): boolean {', '  /** 当前槽面身份');
  need(liteFallback.includes('this.controller.loadUrl(fullUrl);') &&
    !liteFallback.includes('new webview.WebviewController'),
    'R60 lite fallback must reuse the same controller inside the slot (no second WebView / no pool handoff)');

  // ---- 6. 生命周期模型 ----
  const model = modelLifecycle();
  need(model.ok, 'lifecycle model: ' + model.reason);

  return errors;
}

function loadSources() {
  return {
    [WORKSPACE]: read(WORKSPACE),
    [INDEX]: read(INDEX),
    [PANE]: read(PANE),
    [SURFACE]: read(SURFACE),
    [POOL]: read(POOL),
    [DOMAIN]: read(DOMAIN)
  };
}

function mutate(sources, matcher, fn) {
  const out = { ...sources };
  const before = out[matcher];
  const afterText = fn(before);
  if (afterText === before) {
    throw new Error('mutation did not change source: ' + matcher);
  }
  out[matcher] = afterText;
  return out;
}

function replaceOnce(src, from, to) {
  const at = src.indexOf(from);
  if (at < 0) { throw new Error('mutation target missing: ' + from.slice(0, 60)); }
  return src.slice(0, at) + to + src.slice(at + from.length);
}

function selfTest() {
  const real = loadSources();
  const realErrors = verify(real);
  if (realErrors.length > 0) {
    console.error('R28-1 warmpool gate failed on current sources:');
    for (const e of realErrors) { console.error('  - ' + e); }
    process.exit(1);
  }
  const mutations = [
    { name: '暖重开未恢复可见性', run: () => mutate(real, INDEX, s =>
      replaceOnce(s, '    this.pageShown();\n  }', '    return;\n  }')) },
    { name: '错误窗口认领重开命令', run: () => mutate(real, INDEX, s =>
      replaceOnce(s, 'parseSettingsSurfacePoolCommand(this.settingsPoolCommand, owner)', "parseSettingsSurfacePoolCommand(this.settingsPoolCommand, 'host-b')")) },
    {
      name: '旧关闭即销毁（settingsDismissed 无条件 dispose）',
      run: () => mutate(real, WORKSPACE, (s) => {
        const start = s.indexOf('    // R28-1：关闭设置后不立即销毁');
        const end = s.indexOf('    this.settingsOpen = false;', start);
        if (start < 0 || end < 0) { throw new Error('dismiss block missing'); }
        return s.slice(0, start) + '    if (content !== undefined) { disposeOverlayContent(content); }\n' + s.slice(end);
      })
    },
    {
      name: '旧重开冷启（openSettings 不做暖池复用）',
      run: () => mutate(real, WORKSPACE, (s) => replaceOnce(s,
        'let content: ComponentContent<DesktopSettingsSurfaceParams> | undefined =\n        this.takePooledSettingsSurface(ownerEpoch);',
        'let content: ComponentContent<DesktopSettingsSurfaceParams> | undefined = undefined;'))
    },
    {
      name: '旧零第三方仍预热/保活（去掉 compatibleClientPlugins 闸门）',
      run: () => mutate(real, POOL, (s) => replaceOnce(s,
        'if (!input.compatibleClientPlugins) { return false; }', '// zero-thirdparty gate removed'))
    },
    {
      name: '旧零第三方仍保活（canReuse 去掉 compatibleClientPlugins）',
      run: () => mutate(real, POOL, (s) => replaceOnce(s,
        'if (!compatibleClientPlugins || !pageActive || !pageVisible) { return false; }',
        'if (!pageActive || !pageVisible) { return false; }'))
    },
    {
      name: '旧不释放（删掉后台 / 宿主 / 插件 / 内存 / 销毁释放）',
      run: () => mutate(real, WORKSPACE, (s) => s
        .replaceAll("this.releaseSettingsSurfacePool('background');", '')
        .replaceAll("this.releaseSettingsSurfacePool('host-change');", '')
        .replaceAll("this.releaseSettingsSurfacePool('plugin-change');", '')
        .replaceAll("this.releaseSettingsSurfacePool('memory-pressure');", '')
        .replaceAll("this.releaseSettingsSurfacePool('destroy');", ''))
    },
    {
      name: '旧不释放（池内超时定时器不清 / 不 dispose）',
      run: () => mutate(real, POOL, (s) => replaceOnce(s,
        'if (expired !== undefined) {\n        try { onTimeout(expired); } catch (_) {}\n      }',
        'if (expired !== undefined) { void expired; }'))
    },
    {
      name: '旧 enabled(false) 冻结 ArkWeb',
      run: () => mutate(real, PANE, (s) => replaceOnce(s,
        'poolParked: this.poolParkedNow(),', 'poolParked: this.poolParkedNow(),\n        // .enabled(false)'))
    },
    {
      name: '旧 enabled(false) 冻结 ArkWeb（Surface 直接调用）',
      run: () => mutate(real, SURFACE, (s) => replaceOnce(s,
        'this.stop();\n      return;', "this.stop();\n      this.enabled(false);\n      return;"))
    },
    {
      name: '旧 M1 回退坏（复用不恢复共享面在场 / 已回报）',
      run: () => mutate(real, WORKSPACE, (s) => replaceOnce(s,
        'this.confirmPooledSettingsSurfacePresented();',
        ''))
    },
    {
      name: '旧 M1 回退坏（SettingsPane onAppear 不再同步在场）',
      run: () => mutate(real, PANE, (s) => replaceOnce(s,
        '        // R27-1：已挂载 C 的共享面在场重登记（复用重开不再等 A 缺席兜底）。\n        this.syncSharedSettingsProbePresence();\n', ''))
    },
    {
      name: '旧停放不停表（停放不撤在场 / 不取消预热定时器）',
      run: () => mutate(real, PANE, (s) => replaceOnce(s,
        'if (this.poolParkedNow()) { return false; }', '// parked still serving'))
    },
    {
      name: '旧停放仍轮询（Surface canMeasureDocument 不拦 poolParked）',
      run: () => mutate(real, SURFACE, (s) => replaceOnce(s,
        'if (this.poolParked) { return false; }\n    // R25-3', '// R25-3'))
    },
    {
      name: '旧停放保活写死（池内 dispose 定时器丢失 generation 守卫）',
      run: () => mutate(real, POOL, (s) => replaceOnce(s,
        'if (generation !== this.timerGeneration || this.state !== \'parked\') { return; }', ''))
    },
    {
      name: 'R60 域槽 lite 回退另起 controller（破坏单 C / 绕过暖池边界）',
      run: () => mutate(real, DOMAIN, (s) => replaceOnce(s,
        '        this.controller.loadUrl(fullUrl);',
        '        this.controller = new webview.WebviewController();\n        this.controller.loadUrl(fullUrl);'))
    },
    {
      name: 'R60 域槽 lite 接入暖池握手（域槽应保持自包含）',
      run: () => mutate(real, DOMAIN, (s) => replaceOnce(s,
        'private liteAttempt: boolean = false;',
        'private liteAttempt: boolean = false;\n  private poolProbe: string = settingsSurfacePool;'))
    }
  ];
  let allRed = true;
  for (const m of mutations) {
    let errs = [];
    try {
      errs = verify(m.run());
    } catch (e) {
      throw new Error(m.name + ': ' + e.message);
    }
    if (errs.length === 0) {
      allRed = false;
      console.error('  [FAIL] mutation stayed green: ' + m.name);
    } else {
      console.log('  [red ok] ' + m.name + ' -> ' + errs[0]);
    }
  }
  if (!allRed) {
    console.error('self-test failed: at least one mutation was not rejected');
    process.exit(1);
  }
  console.log('self-test passed: current sources green, ' + mutations.length + ' mutations all red');
}

function main() {
  if (process.argv.includes('--self-test')) {
    selfTest();
    return;
  }
  const errors = verify(loadSources());
  if (errors.length > 0) {
    console.error('R28-1 settings warmpool gate failed:');
    for (const e of errors) { console.error('  - ' + e); }
    process.exit(1);
  }
  console.log('R28-1 settings warmpool gate passed: pool park/reuse/release + stop-polling + zero-tp + no-freeze + M1 fallback');
}

main();