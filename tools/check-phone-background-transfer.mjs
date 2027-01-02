// Execute the phone lifecycle, native confirmation, KeepAlive callbacks and panel with SDK doubles.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const read = p => readFileSync(p, 'utf8');
const phone = p => read('phone/src/main/ets/' + p + '.ets');
const entry = phone('entryability/EntryAbility');
const web = phone('pages/WebApp');
const service = read('platform/src/main/ets/notify/BackgroundTransfer.ets');
const keeper = read('platform/src/main/ets/notify/KeepAlive.ets');
const panel = read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
const ts = s => stripTypeScriptTypes(s.replaceAll('export ', ''));
function method(src, name) {
  const start = src.indexOf('  ' + name + '(');
  assert.ok(start >= 0, name);
  return src.slice(start, src.indexOf('\n  }', start) + 4);
}
const store = new Map();
const storage = {
  AppStorage: store,
  PersistentStorage: { persistProp(k, v) { if (!store.has(k)) store.set(k, v); } },
};
const create = () => vm.runInNewContext(ts(service) + '\nBackgroundTransfer', { ...storage });
const BackgroundTransfer = create();
BackgroundTransfer.init();
assert.equal(BackgroundTransfer.enabled(), true);
let dialog;
const page = vm.runInNewContext(ts('new class {\n' + method(web, 'private backgroundTransfer') + '\n}'), { BackgroundTransfer });
page.getUIContext = () => ({ showAlertDialog(d) { dialog = d; } });
/*
 * transferRow 现在用面板的鸿蒙控件（HRow + HSwitch）拼装：这里给它们最小替身，
 * 断言从"button 上的 aria-checked"改成"开关节点的 on 布尔值"（2026-12-13 UI 重写）。
 */
const ui = {
  jsx: (tag, props, ...children) => ({ tag, props, children }),
  HRow: (props) => ({ tag: 'HRow', props: { ...props } }),
  HSwitch: (props) => ({ tag: 'HSwitch', props: { ...props } }),
};
vm.runInNewContext(panel.slice(panel.indexOf('function transferSnapshot('), panel.indexOf('function FloatingPanel(')), ui);
const row = () => ui.transferRow(ui.transferSnapshot('read'), {});
assert.equal(row(), null, 'no phone bridge: hide switch');
ui.__DSHM_BRIDGES__ = { platformBackgroundTransfer: action => page.backgroundTransfer(action) };
assert.equal(row().props.trailing.props.on, true);
row().props.onClick();
assert.equal(BackgroundTransfer.enabled(), true, 'JS cannot silently change the setting');
dialog.cancel();
row().props.onClick();
dialog.secondaryButton.action();
assert.equal(row().props.trailing.props.on, false);
const restarted = create();
restarted.init();
assert.equal(restarted.enabled(), false, 'do not overwrite saved choice');

const timers = new Map();
const env = {
  BackgroundTransfer, isHandheldForm: () => true, HANDHELD_CARD_STATE_POLL_MS: 1500,
  AppStorage: {
    get(key) { return store.get(key); },
    setOrCreate(key, value) { store.set(key, value); },
  },
  KEY_APP_FOREGROUND_ACTIVE: 'dshForegroundActive',
  KEY_ACCOUNT_BROWSER_LOGIN: 'dshAccountBrowserLogin',
  WindowKind: { MAIN: 1 }, hilog: { info() {}, warn() {} }, DOMAIN: 1, TAG: 'test',
  // 本地新增：onBackground 通知悬浮球主窗口退后台；此测试只关心保活调度，给空实现。
  FloatingBallService: { noteMainBackground() {} },
  setTimeout(fn, ms) { timers.set(ms, fn); return ms; },
  setInterval(fn, ms) { timers.set(ms, fn); return ms; },
  clearTimeout(id) { timers.delete(id); }, clearInterval(id) { timers.delete(id); },
};
const ability = vm.runInNewContext(ts('new class {\n' + ['onBackground', 'private accountBrowserLoginPending',
  'private workloadBusy', 'private handheldKeepAliveWanted', 'private maybeAcquireHandheldKeepAlive',
  'private startCardStateWatch', 'private stopCardStateWatch'].map(n => method(entry, n)).join('\n') + '\n}'), env);
let running = false;
const observations = [];
Object.assign(ability, {
  launchParams: { kind: 1 }, context: {}, earlyStateTimer: -1, cardStateTimer: -1,
  revokeDecorStyle() {}, reassertWindowChrome() {}, releaseHandheldKeepAlive() {},
  keepAlive: { noteBackground() {} }, readCardStateRunning: () => running,
  reconcileHandheldKeepAlive: value => observations.push(value),
});
env.writeAppLifecycle = () => {};
store.set('dshmWatchConnected', true);
ability.onBackground();
assert.equal(timers.size, 0);
assert.deepEqual(observations, []);
row().props.onClick();
dialog.secondaryButton.action();
ability.onBackground();
assert.equal(observations.pop(), true, 'idle session with a connected watch still transfers data');
store.set('dshmWatchConnected', false);
store.set('dshmWatchRetryUntil', Date.now() + 90000);
timers.get(1500)();
assert.equal(observations.pop(), true, 'watch can reconnect after a brief interruption');
store.set('dshmWatchRetryUntil', Date.now() - 1);
timers.get(1500)();
assert.equal(observations.pop(), false, 'disconnected watch releases background transfer');
ability.stopCardStateWatch();
ability.onBackground();
assert.deepEqual(observations, [false]);
running = true;
const early = timers.get(650);
timers.delete(650);
early();
assert.deepEqual(observations, [false, true], 'catch a late first write before 1500ms');
ability.stopCardStateWatch();
ability.onBackground();
assert.deepEqual([...timers.keys()], [1500], 'already running: no early timer');
ability.stopCardStateWatch();
running = false;
ability.onBackground();
ability.stopCardStateWatch();
assert.equal(timers.size, 0);
assert.match(method(entry, 'onForeground'), /this\.stopCardStateWatch\(\)/);
assert.match(method(entry, 'onDestroy'), /this\.stopCardStateWatch\(\)/);

let cancel;
let denied = false;
const manager = {
  BackgroundMode: { DATA_TRANSFER: 1 },
  ContinuousTaskCancelReason: { USER_CANCEL: 1, USER_CANCEL_REMOVE_NOTIFICATION: 3 },
  on(_, fn) { cancel = fn; },
  async startBackgroundRunning() { if (denied) throw new Error('private detail'); },
};
const keep = vm.runInNewContext(ts(keeper.slice(keeper.indexOf('const DOMAIN:'))) + '\nnew KeepAlive()', {
  backgroundTaskManager: manager, hilog: env.hilog,
  wantAgent: { OperationType: {}, WantAgentFlags: {}, async getWantAgent() { return {}; } },
});
keep.writeDiag = () => {};
keep.attach({ abilityInfo: {} });
keep.onTransferEvent = event => BackgroundTransfer.record(event);
const check = (event, text) => {
  const raw = BackgroundTransfer.snapshot();
  assert.equal(JSON.parse(raw).event, event);
  assert.ok(JSON.stringify(row()).includes(text));
  assert.ok(!raw.includes('private detail'));
};
assert.equal(await keep.acquire(), true);
check('granted', '系统已批准');
cancel({ reason: 2 });
check('cancelled', '系统已取消');
denied = true;
assert.equal(await keep.acquire(), false);
check('denied', '申请未成功');
cancel({ reason: 1 });
check('stopped', '用户已停止');
assert.equal(await keep.acquire(), false);
assert.match(entry, /this\.keepAlive\.onTransferEvent = .*BackgroundTransfer\.record/);
console.log('PASS phone background transfer: native consent, settings, timing, system events, panel');
