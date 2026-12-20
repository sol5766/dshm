import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

function methods(source, names) {
  return names.map(name => {
    const start = source.search(new RegExp('^  private (?:async )?' + name + '\\(', 'm'));
    const end = source.indexOf('\n  }', start);
    assert.ok(start >= 0 && end > start, name);
    return source.slice(start, end + 4);
  }).join('\n');
}

// ArkUI propagates the two prop expressions and invokes @Watch only on a transition.
function binding(source, component, prop) {
  const block = source.split(component + '({')[1]?.split('})')[0] ?? '';
  const expression = block.match(new RegExp('\\b' + prop + ':\\s*([^,\\n]+)'))?.[1];
  assert.ok(expression, component + '.' + prop);
  return runInNewContext('(function () { return (' + expression + '); })');
}

async function replay({ pane, general, surface, pool }) {
  const toPanel = binding(pane, 'SettingsGeneral', 'pluginPoolParked');
  const toWeb = binding(general, 'DesktopNativePluginSurface', 'poolParked');
  assert.match(general, /@Prop\s+@Watch\('pluginPoolChanged'\)\s+pluginPoolParked:/);
  assert.match(surface, /@Prop\s+@Watch\('poolParkChanged'\)\s+poolParked:/);
  assert.equal((general.match(/DesktopNativePluginSurface\(\{/g) ?? []).length, 1);
  assert.match(general, /if \(this\.generalExtensionsRequested\) \{\s*DesktopNativePluginSurface\(\{[^{}]*generalInline:\s*true/);
  const timers = new Map();
  let serial = 0;
  const schedule = (fn, ms) => { timers.set(++serial, { fn, ms }); return serial; };
  const cancel = id => timers.delete(id);
  const Panel = runInNewContext(stripTypeScriptTypes('(class {\n' +
    methods(general, ['extensionVisibility', 'pluginPoolChanged']) + '\n})'), {
    setTimeout: schedule, clearTimeout: cancel
  });
  const panel = Object.assign(new Panel(), { active: true, desktopPluginSurfaceUrl: 'local', pluginPoolParked: false,
    generalExtensionsRequested: false, extensionInViewport: false, generalExtensionsTimer: -1, languageAvailable: () => true });
  let web;
  function transition(parked, dormant) {
    const next = toPanel.call({ poolParkedNow: () => parked, overlayDormant: dormant });
    if (next !== panel.pluginPoolParked) { panel.pluginPoolParked = next; panel.pluginPoolChanged(); }
    if (web && web.poolParked !== toWeb.call(panel)) {
      web.poolParked = toWeb.call(panel);
      web.poolParkChanged();
    }
  }
  transition(false, true);
  panel.extensionVisibility(true);
  assert.equal(panel.generalExtensionsRequested, false, 'transparent prewarm cannot mount an inline browser');
  panel.languageAvailable = () => false;
  transition(false, false);
  assert.equal(timers.size, 1, 'resume must remember a visible marker');
  const late = timers.get(panel.generalExtensionsTimer).fn;
  transition(true, false);
  assert.equal(timers.size, 0, 'close must cancel pending mount');
  late();
  assert.equal(panel.generalExtensionsRequested, false, 'a queued mount cannot run after close');
  panel.extensionVisibility(false);
  transition(false, false);
  assert.equal(timers.size, 0, 'offscreen marker must not mount on resume');
  panel.extensionVisibility(true);
  const id = panel.generalExtensionsTimer;
  const mount = timers.get(id);
  timers.delete(id);
  mount.fn();
  assert.equal(panel.generalExtensionsRequested, true, 'visible general extensions should mount once');

  // Replay the actual idle backoff, stop and resume. The only browser boundary is a counted fixture snapshot.
  const constants = Object.fromEntries([...surface.matchAll(/^const (POLL_(?:MS|IDLE_MS|STABLE_ROUNDS)): number = (\d+);/gm)]
    .map(([, name, value]) => [name, Number(value)]));
  const ttl = Number(pool.match(/SETTINGS_SURFACE_POOL_KEEPALIVE_MS: number = (\d+)/)?.[1]);
  assert.ok(constants.POLL_MS > 0 && constants.POLL_STABLE_ROUNDS > 0 && constants.POLL_IDLE_MS > 0);
  const idleTicks = Math.floor(ttl / constants.POLL_IDLE_MS);
  assert.ok(idleTicks >= 1 && idleTicks <= 100);
  const Web = runInNewContext(stripTypeScriptTypes('(class {\n' + methods(surface,
    ['generalExtensionsMode', 'inlineMode', 'canMeasureDocument', 'startPolling', 'poll', 'stop',
      'current', 'poolParkChanged', 'applyGeneralInlineSnapshot', 'clearNodeInvalidatedPending']) + '\n})'), {
    ...constants, setInterval: schedule, clearInterval: cancel, clearTimeout: cancel,
    desktopNativePluginSurfaceMode: mode => mode, DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS: 'general-extensions',
    STATE_LOADING: 'loading', STATE_READY: 'ready', STATE_FAILED: 'failed'
  });
  let reads = 0, height = 0;
  web = Object.assign(new Web(), {
    generalInline: true, mode: 'general-extensions', alive: true, readyDoc: true, controllerAttached: true,
    poolParked: toWeb.call(panel), hostVisible: false, timer: -1, revision: 1, documentEpoch: 1,
    shellSlotProbeMode: () => false, shellSlotMode: () => false, nodeLaneMode: () => false,
    acceptDocument: () => true, snapshotScript: () => 'snapshot', consume(text) { this.applyGeneralInlineSnapshot(JSON.parse(text)); },
    controller: { getUrl: () => 'local', async runJavaScript() {
      reads++;
      return JSON.stringify({ ready: true, error: height ? '' : 'general-extensions-empty', contentHeight: height });
    } }
  });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  web.startPolling();
  await web.poll();
  for (let i = 0; i < constants.POLL_STABLE_ROUNDS; i++) {
    timers.get(web.timer).fn();
    await flush();
  }
  assert.equal(web.generalInlineHeight, 0);
  assert.equal(timers.get(web.timer).ms, constants.POLL_IDLE_MS);
  // Without the park signal the same browser remains mounted on the existing idle interval.
  const steady = reads;
  for (let i = 0; i < idleTicks; i++) {
    timers.get(web.timer).fn();
    await flush();
  }
  assert.equal(reads - steady, idleTicks, 'control should poll once per stable heartbeat');
  const before = reads;
  transition(true, false);
  transition(true, true);
  assert.equal(timers.size, 0, 'parked inline heartbeat must stop');
  assert.equal(panel.generalExtensionsRequested, true, 'do not recreate a parked browser');
  web.startPolling();
  await web.poll();
  assert.equal(reads, before, 'no forced snapshots while parked');
  assert.equal(timers.size, 0, 'late visible-area event cannot restart polling');
  height = 76;
  transition(false, true);
  await flush();
  assert.equal(reads, before, 'still dormant while parked flag clears');
  transition(false, false);
  await flush();
  assert.equal(reads, before + 1, 'resume should refresh exactly once');
  assert.equal(timers.size, 1);
  assert.equal(web.generalInlineHeight, height, 'a previously empty extension can appear during parking');
  web.stop();
  assert.equal(timers.size, 0);
  return { idleMs: constants.POLL_IDLE_MS, ttl, avoidedIdleReads: before - steady };
}

export async function checkGeneralInlinePark(root, selfTest) {
  const read = path => readFileSync(join(root, 'entry/src/main/ets', path + '.ets'), 'utf8').replaceAll('\r\n', '\n');
  const inputs = { pane: read('view/SettingsPane'), general: read('view/SettingsGeneral'),
    surface: read('desktop/DesktopNativePluginSurface'), pool: read('desktop/DesktopSettingsSurfacePool') };
  const result = await replay(inputs);
  if (selfTest) {
    for (const [key, find, replacement, expected] of [
      ['pane', 'this.poolParkedNow() || this.overlayDormant', 'this.poolParkedNow()', /transparent prewarm/],
      ['pane', 'this.poolParkedNow() || this.overlayDormant', 'this.overlayDormant', /close must cancel/],
      ['general', 'this.extensionVisibility(this.extensionInViewport);', '', /resume must remember/],
      ['general', 'this.active && !this.pluginPoolParked && this.extensionInViewport',
        'this.active && this.extensionInViewport', /queued mount/],
      ['general', 'poolParked: this.pluginPoolParked', 'poolParked: false', /heartbeat must stop/],
      ['surface', 'if (this.poolParked) { return false; }', '', /no forced snapshots/]
    ]) {
      const mutated = inputs[key].replace(find, replacement);
      assert.ok(mutated !== inputs[key], 'mutation missing ' + find);
      await assert.rejects(replay({ ...inputs, [key]: mutated }), expected);
    }
  }
  return result;
}
