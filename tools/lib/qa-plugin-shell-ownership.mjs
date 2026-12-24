import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const MODE_NATIVE = 'native-menu';
const MODE_COMMAND = 'command-menu';
const MODE_FILE = 'file-actions';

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

export function checkPluginShellOwnership(source) {
  const method = (name) => {
    const start = source.indexOf('  private ' + name + '(');
    const end = start < 0 ? -1 : source.indexOf('\n  }', start);
    assert.ok(end > start, `DesktopWorkspace.ets must define a balanced ${name}`);
    return source.slice(start, end + 4);
  };
  const overlayStart = source.indexOf('  private PluginShellOverlay(');
  const overlayEnd = overlayStart < 0 ? -1 : source.indexOf('\n  }', overlayStart);
  assert.ok(overlayEnd > overlayStart, 'DesktopWorkspace.ets must define a balanced PluginShellOverlay');
  const overlay = source.slice(overlayStart, overlayEnd);
  const surfaceAt = overlay.indexOf('DesktopNativePluginSurface(');
  const open = surfaceAt < 0 ? -1 : overlay.indexOf('{', surfaceAt);
  const literal = open > surfaceAt ? objectAt(overlay, open) : '';
  assert.ok(surfaceAt >= 0 && literal.length > 1, 'PluginShellOverlay must pass a balanced object literal');
  assert.match(source, /ForEach\(\[this\.pluginShellSerial\][\s\S]*?this\.PluginShellOverlay\(serial,[\s\S]*?serial\.toString\(\)/,
    'PluginShellOverlay must remount through ForEach keyed by pluginShellSerial');

  const timers = [];
  let now = 0;
  const sandbox = {
    DESKTOP_NATIVE_PLUGIN_MODE_NATIVE_MENU: MODE_NATIVE, DESKTOP_NATIVE_PLUGIN_MODE_COMMAND_MENU: MODE_COMMAND,
    DESKTOP_NATIVE_PLUGIN_MODE_FILE_ACTIONS: MODE_FILE, console,
    setTimeout: (cb, ms = 0) => { timers.push({ at: now + Number(ms || 0), cb }); return timers.length; },
  };
  const Replay = runInNewContext(stripTypeScriptTypes(
    `(class Replay {\n${method('pluginShellCallbackCurrent')}\n${method('pickOriginalAttachmentFromCommandMenu')}\n${method('consumeOriginalCommandDraft')}\n})`,
    { mode: 'strip' }), sandbox);
  const overlayFactory = runInNewContext(stripTypeScriptTypes(
    `(function(shellSerial, shellTarget, shellKind, shellOwner, shellHost, inlineSerial) { return (${literal}); })`,
    { mode: 'strip' }), sandbox);
  const advance = (ms) => {
    now += ms;
    for (let timer = timers.shift(); timer; timer = timers.shift()) {
      if (timer.at > now) { timers.unshift(timer); break; }
      timer.cb();
    }
  };

  const owner = {}, otherOwner = {};
  const session = 'session-ownership-fixture';
  const hostUrl = 'https://host.invalid/';
  const target = '{"kind":"commands","value":{"sessionId":"session-ownership-fixture"}}';
  const IDLE = { attach: 0, close: 0, ui: 0, toast: 0, frame: 0, calls: [], writes: [], applied: [] };

  const createHost = (overrides = {}) => {
    const log = { attach: 0, close: 0, ui: 0, toast: 0, frame: 0, calls: [], writes: [], applied: [] };
    const record = (name) => { log.calls.push(name); };
    const state = {
      data: owner, hostUrl, sessionId: session, ready: true, pageActive: true, pageVisible: true,
      panel: 'session', settingsOpen: false, archivedIds: new Set(), subagentAddresses: new Set(),
      nativeSelectionVersion: 1, pluginShellSerial: 5, pluginShellTarget: target,
      pluginShellTargetKind: 'commands', pluginShellSourceOwner: owner, pluginShellSourceHost: hostUrl,
      pluginShellSession: session, pluginShellMode: MODE_COMMAND, pluginShellVisible: () => true,
      pluginCommandLeading: true, shortcutBindings: [], sidebarInlineMenuRows: [],
      sidebarInlineMenuAction: '', sidebarInlineMenuSerial: 3, originalFileMenuAction: [],
      pluginCommandInlineAction: '',
      sidebarRowContext: { serial: 3, id: 'row-id', workspace: false, owner }, userBeforeDismissRequest: undefined,
      pluginCommandDraftApply: (kind, text, keepOpen) => { log.applied.push({ kind, text, keepOpen }); },
      attachDocument: () => { log.attach++; record('attachDocument'); },
      closePluginShellOverlay: () => {
        log.close++; record('closePluginShellOverlay');
        state.pluginShellTarget = ''; state.pluginShellTargetKind = ''; state.pluginShellMode = MODE_NATIVE;
      },
      consumeOriginalSidebarAction: () => record('consumeOriginalSidebarAction'),
      showOriginalPluginMenu: () => record('showOriginalPluginMenu'),
      showOriginalSidebarRowPluginMenu: () => record('showOriginalSidebarRowPluginMenu'),
      getUIContext: () => { log.ui++; return { getPromptAction: () => ({ showToast: () => { log.toast++; } }),
        postFrameCallback: () => { log.frame++; } }; },
      ...overrides,
    };
    state.pluginShellCallbackCurrent = Replay.prototype.pluginShellCallbackCurrent;
    state.pickOriginalAttachmentFromCommandMenu = Replay.prototype.pickOriginalAttachmentFromCommandMenu;
    state.consumeOriginalCommandDraft = Replay.prototype.consumeOriginalCommandDraft;
    const host = new Proxy(state, { set(t, key, value) { log.writes.push(String(key)); t[key] = value; return true; } });
    return { host, state, log };
  };

  const guardRun = createHost();
  const guard = (...args) => Replay.prototype.pluginShellCallbackCurrent.call(guardRun.host, ...args);
  assert.equal(guard(5, target, 'commands', owner, hostUrl), true, 'same-round guard must pass');
  const negatives = [
    [4, target, 'commands', owner, hostUrl], [5, 'other-target', 'commands', owner, hostUrl],
    [5, target, 'session', owner, hostUrl], [5, target, 'commands', otherOwner, hostUrl],
    [5, target, 'commands', undefined, hostUrl], [5, target, 'commands', owner, 'https://other-host.invalid/'],
  ];
  for (const args of negatives) assert.equal(guard(...args), false, 'stale ownership guard must fail');
  guardRun.state.pluginShellVisible = () => false;
  assert.equal(guard(5, target, 'commands', owner, hostUrl), false, 'invisible shell must fail');

  const specs = [
    ['onPickOriginalAttachment', 'commands', MODE_COMMAND, [session]],
    ['onOriginalCommandDraft', 'commands', MODE_COMMAND, [session, 'command', 'draft', false]],
    ['onSidebarAction', 'commands', MODE_COMMAND, ['create-plugin', 'prompt', session]],
    ['onShowOriginalMenu', 'commands', MODE_COMMAND, []],
    ['onInlineMenuRows', MODE_FILE, MODE_FILE, [[{ id: 'plugin-row', label: 'Row', action: 'row' }]]],
    ['onInlineMenuFailure', 'commands', MODE_COMMAND, ['failed']],
    ['onInlineMenuLegacy', 'session', 'shell-overlay', []],
  ];
  const hasEffect = (log) => log.attach + log.close + log.ui + log.toast + log.frame +
    log.calls.length + log.writes.length + log.applied.length > 0;

  for (const [name, kind, mode, args] of specs) {
    for (const serial of [4, 5]) {
      timers.length = 0;
      const run = createHost({ pluginShellTargetKind: kind, pluginShellMode: mode });
      overlayFactory.call(run.host, serial, target, kind, owner, hostUrl, 3)[name](...args);
      if (serial === 4) {
        assert.deepEqual(run.log, IDLE, `${name} stale serial must have no side effects`);
        assert.equal(timers.length, 0, `${name} stale serial must not schedule work`);
      } else {
        assert.ok(hasEffect(run.log) || timers.length > 0, `${name} current round must act`);
        if (name === 'onPickOriginalAttachment') { advance(10); assert.equal(run.log.attach, 1, 'same-round pick must attach'); }
        if (name === 'onOriginalCommandDraft') {
          advance(10);
          assert.deepEqual(run.log.applied, [{ kind: 'command', text: 'draft', keepOpen: false }]);
        }
      }
    }
  }

  for (const name of ['onPickOriginalAttachment', 'onOriginalCommandDraft']) {
    const args = specs.find((item) => item[0] === name)[3];
    const fired = (log) => log.attach + log.applied.length;
    const fresh = () => {
      timers.length = 0; now = 0;
      return createHost({ pluginShellTargetKind: 'commands', pluginShellMode: MODE_COMMAND });
    };
    let run = fresh();
    overlayFactory.call(run.host, 5, target, 'commands', owner, hostUrl, 3)[name](...args);
    Object.assign(run.state, { pluginShellSerial: 6, pluginShellTarget: target, pluginShellTargetKind: 'commands',
      pluginShellSourceOwner: owner, pluginShellSourceHost: hostUrl, pluginShellSession: session, pluginShellMode: MODE_COMMAND });
    run.state.closePluginShellOverlay();
    assert.equal(run.state.pluginShellSerial, 6); assert.equal(run.state.pluginShellTarget, '');
    advance(10);
    assert.equal(fired(run.log), 0, `${name} must not fire after close/reopen/close`);
    run = fresh();
    overlayFactory.call(run.host, 5, target, 'commands', owner, hostUrl, 3)[name](...args);
    run.state.nativeSelectionVersion = 2;
    advance(10);
    assert.equal(fired(run.log), 0, `${name} must not fire after selection version change`);
  }
  timers.length = 0;
}
