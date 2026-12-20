import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
const R1 = { x: 10, y: 20, width: 100, height: 40 }; const R2 = { x: 5, y: 6, width: 7, height: 8 };
const RECT_A = '{"conversation.composer":{"x":10,"y":20,"width":100,"height":40}}';
const RECT_B = '{"conversation.composer":{"x":50,"y":60,"width":70,"height":30}}';
const RECT_BOTH = '{"conversation.composer":{"x":10,"y":20,"width":100,"height":40},"conversation.composer.bar":{"x":5,"y":6,"width":7,"height":8}}';
const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); };
const hitRects = host => JSON.parse(JSON.stringify(host.composerSeatHitRects));
const read = (source, key) => source && typeof source === 'object' ? source[key] : undefined;
const isObj = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function extract(source, name) {
  const start = source.search(new RegExp('^  private (?:async )?' + name + '\\(', 'm'));
  const end = start < 0 ? -1 : source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, `DesktopNativePluginSurface 缺少方法 ${name}`);
  return source.slice(start, end + 4).replace(/^  private /, '  ');
}
function defaults(source) {
  const out = {}, re = /^[ \t]*(?:@\w+(?:\([^)]*\))?[ \t]+)*private[ \t]+(\w+)[ \t]*:[^=;]+=[ \t]*([^;]+);/gm;
  for (const match of source.matchAll(re)) {
    const value = match[2].trim();
    if (/^-?\d+(?:\.\d+)?$/.test(value)) out[match[1]] = Number(value);
    else if (value === 'true' || value === 'false') out[match[1]] = value === 'true';
    else if (/^['"][^'"]*['"]$/.test(value)) out[match[1]] = value.slice(1, -1);
    else if (value === '[]') out[match[1]] = []; else if (value.startsWith('new Map')) out[match[1]] = new Map();
  } return out;
}
function controller(behaviors = []) {
  const state = { requests: [], jobs: [] };
  state.obj = { getUrl: () => 'https://host/app', runJavaScript(script) {
    state.requests.push(script);
    const mode = behaviors.length > 0 ? behaviors.shift() : 'pending';
    if (mode === 'throw') throw new Error('sync-boom'); if (mode === 'reject') return Promise.reject(new Error('async-boom'));
    if (mode === 'true' || mode === 'false') return Promise.resolve(mode);
    const job = {}, promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
    state.jobs.push(job); job.promise = promise; return promise;
  } }; return state;
}
function compile(source) {
  const names = ['composerSeatsAssignment', 'composerSeatRectsChanged', 'refreshComposerSeatHitRects', 'revokeComposerProjection', 'sendInputOverlayStateIfNeeded', 'current'];
  const bodies = new Map();
  for (let i = 0; i < names.length; i++) {
    if (bodies.has(names[i])) continue;
    const body = extract(source, names[i]); bodies.set(names[i], body);
    for (const match of body.matchAll(/this\.([A-Za-z_]\w*)\(/g)) {
      const dep = match[1];
      if (!names.includes(dep) && new RegExp('^  private (?:async )?' + dep + '\\(', 'm').test(source)) names.push(dep);
    }
  }
  const stats = { parses: 0 };
  const sandbox = {
    JSON: { parse(text) { stats.parses++; return JSON.parse(text); }, stringify: JSON.stringify },
    parseJson(text) { stats.parses++; try { return JSON.parse(text); } catch { return undefined; } },
    getRecord(s, k) { const v = read(s, k); return isObj(v) ? v : undefined; },
    getString(s, k) { const v = read(s, k); return typeof v === 'string' ? v : undefined; },
    getNumber(s, k) { const v = read(s, k); return typeof v === 'number' && !Number.isNaN(v) ? v : undefined; },
    getBoolean(s, k) { const v = read(s, k); return typeof v === 'boolean' ? v : undefined; },
    url: { URL: { parseURL: value => new URL(value) } }
  };
  const code = 'const DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS="composer-seats";'
    + 'const DESKTOP_NATIVE_PLUGIN_MODE_INPUT_OVERLAY="input-overlay";const MAX_COMPOSER_SEAT_EDGE=4096;'
    + 'const COMPOSER_SEAT_IDS=["conversation.composer","conversation.composer.bar","conversation.composer.dock",'
    + '"conversation.input.model","conversation.input.permission","conversation.input.plan","conversation.input.attachments",'
    + '"conversation.input.activity","conversation.input.placeholder","conversation.hero.workspace",'
    + '"conversation.hero.agentPreset","conversation.hero.brand.mark"];'
    + 'function desktopNativePluginSurfaceMode(value){return value==="composer-seats"||value==="input-overlay"?value:"settings";}'
    + 'class Surface {\n' + [...bodies.values()].join('\n') + '\n}\nSurface';
  return { Surface: runInNewContext(stripTypeScriptTypes(code, { mode: 'strip' }), sandbox), stats };
}
function make(Surface, fields, overrides = {}) {
  const calls = { seats: [], dock: [], probe: [] };
  const host = Object.assign(new Surface(), fields, {
    alive: true, controllerAttached: true, readyDoc: true, mode: 'composer-seats', sessionId: 's1',
    origin: 'https://host', revision: 1, documentEpoch: 1, composerSeatRects: '', composerSeatRectsInjected: '',
    composerSeatIds: '', composerSeatReadyIds: '', composerSeatHitRects: [], composerSeatProbeValue: false,
    composerDockReportedSession: '', composerDockReportedHeight: 0, inputOverlayState: '', inputOverlayStateGeneration: 1,
    inputOverlayStateAppliedGeneration: -1, inputOverlayStateAppliedEpoch: -1, inputOverlayStateRetryDeadline: 0, inputOverlayStateSending: false, inputOverlayStateSendAttempt: 0, inputOverlayStateSendingRevision: -1,
    inputOverlayStateSendingEpoch: -1, onComposerSeats(session, ids) { calls.seats.push([session, ids]); },
    onComposerDockHeight(session, height) { calls.dock.push([session, height]); }, onComposerSeatProbe(value) { calls.probe.push(value); }
  }, overrides); return { host, calls };
}
export async function checkComposerInjection(source) {
  source = String(source ?? '').replace(/\r\n/g, '\n');
  assert.ok(source.length > 0, 'DesktopNativePluginSurface 源码为空');
  const { Surface, stats } = compile(source);
  const fields = defaults(source);
  const init = overrides => make(Surface, fields, overrides);
  const seat = 'conversation.composer';
  const state = draft => JSON.stringify({ sessionId: 's1', draft, draftRev: 1, busy: false });
  {
    const c = controller(['true']);
    const { host } = init({ controller: c.obj, composerSeatRects: RECT_BOTH, composerSeatReadyIds: seat });
    host.composerSeatRectsChanged(); await flush();
    assert.equal(c.requests.length, 1, '首次几何注入只发一轮'); assert.deepEqual(hitRects(host), [R1]); const parses = stats.parses;
    host.composerSeatRectsChanged(); host.refreshComposerSeatHitRects(); await flush();
    assert.equal(c.requests.length, 1, '同 rect+ready 不得重复注入'); assert.equal(stats.parses, parses, '同 rect+ready 不得重复 parseJson');
    host.composerSeatReadyIds = seat + '.bar'; host.refreshComposerSeatHitRects();
    assert.deepEqual(hitRects(host), [R2], 'ready 切换须重算命中矩形');
    host.composerSeatReadyIds = ''; host.refreshComposerSeatHitRects(); assert.deepEqual(hitRects(host), [], 'ready 清空清掉命中矩形');
    host.sessionId = ''; host.composerSeatReadyIds = seat; host.refreshComposerSeatHitRects(); assert.deepEqual(hitRects(host), [], '会话清空清掉命中矩形');
  }
  {
    const c = controller(['true', 'true']); const { host, calls } = init({ controller: c.obj, composerSeatRects: RECT_A, composerSeatReadyIds: seat });
    host.composerSeatRectsChanged(); await flush(); assert.deepEqual(hitRects(host), [R1]);
    host.sessionId = 's2'; host.revokeComposerProjection();
    assert.equal(host.composerSeatRectsInjected, ''); assert.equal(host.composerSeatIds, '');
    assert.equal(host.composerSeatReadyIds, ''); assert.deepEqual(hitRects(host), []);
    assert.deepEqual(calls.seats[calls.seats.length - 1], ['', '']);
    host.composerSeatRects = RECT_A; host.composerSeatReadyIds = seat; host.composerSeatRectsChanged(); await flush();
    assert.equal(c.requests.length, 2, '会话切换撤销后须重新注入几何'); assert.deepEqual(hitRects(host), [R1]);
  }
  {
    const { host, calls } = init({ mode: 'input-overlay', composerDockReportedSession: 's1', composerDockReportedHeight: 120, composerSeatProbeValue: true });
    host.revokeComposerProjection();
    assert.equal(host.composerDockReportedSession, ''); assert.equal(host.composerDockReportedHeight, 0); assert.equal(host.composerSeatProbeValue, false);
    assert.deepEqual(calls.dock[calls.dock.length - 1], ['', 0]); assert.equal(calls.probe[calls.probe.length - 1], false);
  }
  for (const mode of ['false', 'reject', 'throw']) {
    const c = controller([mode, 'true']);
    const { host } = init({ controller: c.obj, composerSeatRects: RECT_A, composerSeatReadyIds: seat });
    host.composerSeatRectsChanged();
    await flush(); assert.equal(c.requests.length, 1, `几何注入 ${mode} 首轮`);
    host.composerSeatRectsChanged(); await flush(); assert.equal(c.requests.length, 2, `几何注入 ${mode} 后须可重试`);
  }
  {
    const c = controller(['pending', 'pending', 'pending']);
    const { host } = init({ controller: c.obj, composerSeatRects: RECT_A, composerSeatReadyIds: seat });
    host.composerSeatRectsChanged(); host.composerSeatRects = RECT_B; host.composerSeatRectsChanged();
    host.composerSeatRects = RECT_A; host.composerSeatRectsChanged(); assert.equal(c.requests.length, 3);
    c.jobs[0].resolve('false'); await flush(); host.composerSeatRectsChanged(); assert.equal(c.requests.length, 3, '旧 A 回执不得清除新 A 去重');
    c.jobs[2].resolve('true'); await flush(); host.composerSeatRectsChanged(); assert.equal(c.requests.length, 3, '成功 A 注入须保持去重');
  }
  for (const stale of ['true', 'reject']) {
    const c = controller(['pending', 'pending', 'pending']);
    const { host } = init({ controller: c.obj, mode: 'input-overlay', sessionId: 's1', origin: 'https://host',
      revision: 1, documentEpoch: 1, inputOverlayState: state('a'), inputOverlayStateGeneration: 1 });
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 1, '首轮输入状态发送');
    host.inputOverlayState = state('b'); host.inputOverlayStateGeneration = 2;
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 1, '同文档仅代数变化不得重发');
    host.documentEpoch++;
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 2, '旧轮未完成时须能启新轮');
    if (stale === 'true') c.jobs[0].resolve('true'); else c.jobs[0].reject(new Error('old'));
    await flush(); assert.equal(host.inputOverlayStateSending, true, '旧成功/失败回执不得解锁新轮');
    assert.equal(host.inputOverlayStateAppliedGeneration, -1, '旧回执不得标记新轮已应用');
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 2, '新轮仍在飞时不得重复发送');
    if (stale === 'true') c.jobs[1].reject(new Error('new')); else c.jobs[1].resolve('false');
    await flush(); assert.equal(host.inputOverlayStateSending, false, '当前轮失败须释放发送状态');
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 3, '失败后可重试');
    c.jobs[2].resolve('true'); await flush(); host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 3, '成功后同代须去重');
  }
  for (const stale of ['true', 'reject']) {
    const c = controller(['pending', 'pending']);
    const { host } = init({ controller: c.obj, mode: 'input-overlay', sessionId: 's1', origin: 'https://host',
      revision: 1, documentEpoch: 1, inputOverlayState: state('a'), inputOverlayStateGeneration: 1 });
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 1, '重开前首轮输入状态发送');
    host.revision = 2;
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 2, '仅 revision 变化重开须能启新轮');
    if (stale === 'true') c.jobs[0].resolve('true'); else c.jobs[0].reject(new Error('old'));
    await flush(); assert.equal(host.inputOverlayStateSending, true, '旧回执不得解锁重开新轮');
    assert.equal(host.inputOverlayStateAppliedGeneration, -1, '旧回执不得标记重开新轮已应用');
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 2, '重开新轮仍在飞时不得重复发送');
    c.jobs[1].resolve('true'); await flush(); assert.equal(host.inputOverlayStateSending, false, '重开新轮成功须释放发送状态');
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 2, '重开成功后同代须去重');
  }
  {
    const c = controller(['throw', 'pending']);
    const { host } = init({ controller: c.obj, mode: 'input-overlay', sessionId: 's1', origin: 'https://host',
      revision: 1, documentEpoch: 1, inputOverlayState: state('a'), inputOverlayStateGeneration: 1 });
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 1, '输入状态同步异常首轮');
    assert.equal(host.inputOverlayStateSending, false, '同步异常须释放发送状态');
    host.sendInputOverlayStateIfNeeded(); assert.equal(c.requests.length, 2, '输入状态同步异常后须可重发');
  }
}
