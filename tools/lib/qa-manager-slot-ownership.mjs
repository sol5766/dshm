import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

function objectAt(text, open) {
  let depth = 0, quote = '';
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
    else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(open, i + 1);
  }
  return '';
}

export function checkManagerSlotOwnership(source) {
  const method = (name) => {
    const start = source.indexOf(`  private ${name}(`);
    const end = start < 0 ? -1 : source.indexOf('\n  }', start);
    assert.ok(end > start, `DesktopPluginManagerSlot.ets must define a balanced ${name}`);
    return source.slice(start, end + 4);
  };
  const surfaceStart = source.indexOf('  private surfaceBody()');
  const surfaceEnd = surfaceStart < 0 ? -1 : source.indexOf('\n  }', surfaceStart);
  assert.ok(surfaceEnd > surfaceStart, 'DesktopPluginManagerSlot.ets must define a balanced surfaceBody');
  const surface = source.slice(surfaceStart, surfaceEnd + 4);
  assert.match(surface, /ForEach\(\[this\.epoch\],\s*\(epoch:\s*number\)[\s\S]*DesktopNativePluginSurface\([\s\S]*epoch\.toString\(\)/,
    'surfaceBody must remount DesktopNativePluginSurface through ForEach keyed by epoch');
  const surfaceAt = surface.indexOf('DesktopNativePluginSurface(');
  const open = surfaceAt < 0 ? -1 : surface.indexOf('{', surfaceAt);
  const literal = open > surfaceAt ? objectAt(surface, open) : '';
  assert.ok(surfaceAt >= 0 && literal.length > 1, 'surfaceBody must pass a balanced callback object literal');
  const numberConstant = (name) => {
    const match = source.match(new RegExp(`const ${name}\\s*:\\s*number\\s*=\\s*(\\d+)`));
    assert.ok(match, `DesktopPluginManagerSlot.ets must define ${name}`);
    return Number(match[1]);
  };
  let now = 0, nextTimer = 1;
  const timers = new Map();
  const sandbox = {
    console, DESKTOP_PLUGIN_MANAGER_SLOT_MODE: 'plugin-manager-slot',
    DESKTOP_PLUGIN_MANAGER_SLOT_CONTROL: 'plugins.item.control',
    PLUGIN_MANAGER_SLOT_TIMEOUT_MS: numberConstant('PLUGIN_MANAGER_SLOT_TIMEOUT_MS'),
    PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS: numberConstant('PLUGIN_MANAGER_SLOT_PROBE_TIMEOUT_MS'),
    PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS: numberConstant('PLUGIN_MANAGER_SLOT_PROBE_EMPTY_GRACE_MS'),
    setTimeout: (cb, ms = 0) => { const id = nextTimer++; timers.set(id, { at: now + Number(ms || 0), cb }); return id; },
    clearTimeout: () => {}, desktopPluginManagerSlotKnown: () => true,
    desktopPluginManagerSlotTarget: (_slot, target) => target,
  };
  const names = ['slotCallbackCurrent', 'clearTimeout', 'armTimeout', 'probeSettled', 'settleProbeEmpty', 'scheduleProbeSettle'];
  const Replay = runInNewContext(stripTypeScriptTypes(
    `(class Replay {\n${names.map(method).join('\n')}\n})`, { mode: 'strip' }), sandbox);
  const factory = runInNewContext(stripTypeScriptTypes(
    `(function(epoch) { return (${literal}); })`, { mode: 'strip' }), sandbox);
  const makeCallbackState = (epoch) => ({
    lifecycleActive: true, active: true, epoch, mountedOk: true,
    launchUrl: 'https://host.invalid/', slot: 'plugins.item', target: 'item:demo',
    managerSlot: 'plugins.item', probeOnly: false, compact: false, pluginEpoch: 0, slotVisible: true,
    calls: { height: [], mask: [], failure: [], close: 0 },
    mounted() { return this.mountedOk; },
    slotCallbackCurrent: Replay.prototype.slotCallbackCurrent,
    acceptHeight(height) { this.calls.height.push(height); },
    reportContributionMask(mask) { this.calls.mask.push(mask); },
    acceptFailure(reason) { this.calls.failure.push(reason); },
    retry() { this.calls.close++; },
  });
  const idle = { height: [], mask: [], failure: [], close: 0 };
  const fireAll = (cbs) => {
    cbs.onManagerSlotHeight(240); cbs.onManagerSlotMask(5);
    cbs.onManagerSlotFailure('plugin-manager-slot-timeout'); cbs.onClose();
  };
  const live = makeCallbackState(7);
  fireAll(factory.call(live, 7));
  assert.deepEqual(live.calls, { height: [240], mask: [5], failure: ['plugin-manager-slot-timeout'], close: 1 },
    'same-round height/mask/failure/close callbacks must all be delivered');
  const rejected = [
    ['stale epoch', makeCallbackState(7), 6],
    ['inactive', Object.assign(makeCallbackState(7), { lifecycleActive: false, active: false }), 7],
    ['unmounted', Object.assign(makeCallbackState(7), { mountedOk: false }), 7],
  ];
  for (const [label, state, epoch] of rejected) {
    fireAll(factory.call(state, epoch)); assert.deepEqual(state.calls, idle, `${label} callbacks must be rejected`); }
  const makeTimerState = (overrides = {}) => Object.assign({
    lifecycleActive: true, active: true, epoch: 3, slotEnabled: true, slotVisible: true,
    slot: 'plugins.item', target: 'item:demo', launchUrl: 'https://host.invalid/',
    probeOnly: false, slotHeight: 0, error: '', probeSettledEpoch: -1, timeoutTimer: -1, probeSettleTimer: -1,
    clearTimeout: Replay.prototype.clearTimeout, armTimeout: Replay.prototype.armTimeout,
    probeSettled: Replay.prototype.probeSettled, settleProbeEmpty: Replay.prototype.settleProbeEmpty,
    scheduleProbeSettle: Replay.prototype.scheduleProbeSettle,
  }, overrides);
  timers.clear();
  const run = makeTimerState();
  run.armTimeout();
  const stale = run.timeoutTimer;
  assert.ok(stale > 0, 'armTimeout must schedule its timeout'); run.clearTimeout();
  run.armTimeout();
  const current = run.timeoutTimer;
  assert.ok(current > 0 && current !== stale, 'reopen must arm a fresh timeout timer');
  timers.get(stale).cb();
  assert.equal(run.timeoutTimer, current, 'stale timer must not clear the new timeout timer');
  assert.equal(run.error, '', 'stale timer must not fail the new round');
  timers.get(current).cb();
  assert.equal(run.error, 'plugin-manager-slot-timeout', 'current timer must still time out');
  assert.equal(run.timeoutTimer, -1);
  timers.clear();
  const probe = makeTimerState({ probeOnly: true, epoch: 4 });
  probe.scheduleProbeSettle();
  const oldSettle = probe.probeSettleTimer;
  assert.ok(oldSettle > 0, 'scheduleProbeSettle must schedule the grace timer');
  probe.clearTimeout();
  probe.scheduleProbeSettle();
  const nextSettle = probe.probeSettleTimer;
  assert.ok(nextSettle > 0 && nextSettle !== oldSettle, 'reopen must arm a fresh probe settle timer');
  timers.get(oldSettle).cb();
  assert.equal(probe.probeSettleTimer, nextSettle, 'stale probe timer must not clear the new settle timer');
  assert.equal(probe.probeSettledEpoch, -1, 'stale probe timer must not settle the new round');
  timers.get(nextSettle).cb();
  assert.equal(probe.probeSettledEpoch, 4, 'current probe settle timer must still settle');
}
