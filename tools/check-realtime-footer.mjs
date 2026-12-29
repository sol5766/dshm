/** 执行实际插件注册的侧栏按钮，模拟 React 钩子、宿主 HTTP 和轮询时钟。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as flush } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync(new URL('../hostcore/plugins/dshm-remote-pc-entry/lib/client.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../hostcore/plugins/dshm-remote-pc-entry/package.json', import.meta.url), 'utf8'));
assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-api-session-controller'), '插件包要加载会话控制器');
const endpoint = '/dshm-floating/api/realtime';
const web = readFileSync(new URL('../tablet/src/main/ets/pages/WebApp.ets', import.meta.url), 'utf8');
assert.match(web, /methodList: \[[^\]]*'blockRealtimeMic'/);
const native = web.slice(web.indexOf("'blockRealtimeMic':"), web.indexOf(",'openExternal':", web.indexOf("'blockRealtimeMic':")));
const makeBridge = new Function('AppStorage', 'return ' + stripTypeScriptTypes('({' + native + '});'));

const mainRow = (id, extra = {}) => ({ id, retainedBy: { mainView: 1 }, blank: false, ...extra });
const recent = { id: 'session-recent', retainedBy: { recentViews: 1 }, blank: false };
const posts = page => page.requests.filter(r => r.method === 'POST').map(r => r.body);
const exitRect = { left: 8, top: 710, right: 232, bottom: 748, vw: 1024, vh: 768 };
const opening = sessionId => ({ enabled: true, sessionId, exitRect });

async function mount({ hostname = '127.0.0.1', available = true, status = 200, trusted = true, activeHostId } = {}) {
  const window = Object.assign(new EventTarget(), { location: { hostname }, innerWidth: 1024, innerHeight: 768 });
  const document = new EventTarget();
  const box = { left: 7.9, top: 710.2, right: 232.2, bottom: 747.8 };
  const button = { isConnected: true, getBoundingClientRect: () => box };
  const delays = new Set(), observers = new Set();
  const hooks = [], requests = [], timers = new Set();
  const host = { enabled: false, status };
  let byId;
  const select = (...rows) => { byId = Object.fromEntries([recent, ...rows].map(row => [row.id, row])); };
  select(mainRow('session-initial'));
  const sessions = { list: { getSnapshot: () => ({ phase: 'ready', byId }) } };
  const actions = [];
  const bridge = makeBridge.call({ isTrustedBridgeCaller: () => trusted }, {
    setOrCreate(key, blocked) { actions.push([key, blocked]); },
  });
  let cursor, Footer;
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children: children.filter(Boolean) }),
    useRef(initial) { return hooks[cursor++] ??= { current: initial }; },
    useState(initial) {
      const ref = react.useRef(initial);
      return [ref.current, value => { ref.current = value; }];
    },
    useEffect(setup, deps) {
      const ref = react.useRef();
      if (ref.current && deps.every((dep, i) => Object.is(dep, ref.current.deps[i]))) return;
      ref.current?.cleanup?.();
      ref.current = { deps, cleanup: setup() };
    },
  };
  window.__ModuleLoader__ = { load(module) {
    const client = module.factory(() => react);
    assert.ok(client.inject.includes('sessions'), '等待会话服务就绪后再注册入口');
    client.apply({
      effect: setup => setup(),
      sessions,
      get: key => key === 'sessions' ? sessions : undefined,
      slots: {
        inject: (_, setup) => setup(),
        register(spec, component) {
          if (spec.id !== 'dshm-realtime') return;
          assert.equal(spec.name, 'sidebar.footer.action');
          assert.equal(Footer, undefined, '实时操控入口只能注册一次');
          Footer = component;
        },
      },
    });
  } };
  runInNewContext(source, {
    __DSHM_BRIDGES__: bridge,
    __DSHM_HOST_TRANSPORT__: { activeHostId },
    window, document, AbortController,
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(node) { assert.equal(node, button); observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    },
    setTimeout(fn) { delays.add(fn); return fn; },
    clearTimeout(fn) { delays.delete(fn); },
    setInterval(fn) { timers.add(fn); return fn; },
    clearInterval(fn) { timers.delete(fn); },
    async fetch(url, { method, mode, body, headers }) {
      requests.push({ url, method, mode, body: body && JSON.parse(body) });
      if (method === 'POST') {
        assert.equal(headers['Content-Type'], 'application/json');
        const desired = JSON.parse(body).enabled;
        if (typeof desired === 'boolean') {
          actions.push(['post', desired]);
          if (host.status === 200) host.enabled = desired;
        }
      }
      return Response.json({ ok: true, available, enabled: host.enabled }, { status: host.status });
    },
  });
  function render(wide = true) {
    cursor = 0;
    const node = Footer({ wide });
    if (node) node.props.ref.current = button;
    return node;
  }
  async function settle() {
    for (const fn of [...delays]) { delays.delete(fn); fn(); }
    await flush();
  }
  assert.equal(render(), null, '确认可用前不能展示入口');
  await flush();
  return { render, host, requests, timers, window, actions, select, document, box, button, observers, delays, settle };
}

const { render, host, requests, timers, window, actions, select } = await mount();
const wide = render(), rail = render(false);
assert.equal(wide.type, 'button');
assert.ok(wide.children.some(node => node.type === 'span' && node.children[0] === '实时操控'));
assert.equal(rail.props['data-rail'], '');
assert.deepEqual(rail.children.map(node => node.type), ['svg']);
assert.equal(rail.props['aria-label'], '开启实时操控');
assert.deepEqual(requests.map(r => r.method), ['GET'], '渲染和收折只读');
window.dispatchEvent(new Event('focus'));
await flush();
assert.ok(requests.every(r => r.method === 'GET'), '重新聚焦不能启动实时操控');

// 侧栏渲染后、点击前才切换聊天，不能用渲染时保存的 ID 或最近会话。
select(mainRow('session-current', { retainedBy: { mainView: 2 } }));
await rail.props.onClick();
assert.equal(render().props['aria-pressed'], true);
assert.equal(render().props['aria-label'], '退出实时操控');
select(); // 切换聊天时即使暂时没有主视图，仍可退出原来的绑定。
await render().props.onClick();
assert.equal(render(false).props['aria-pressed'], false);
assert.equal(timers.size, 0);
assert.deepEqual(actions, [
  ['post', true], ['dshRealtimeMicBlocked', false],
  ['dshRealtimeMicBlocked', true], ['post', false],
], '点击退出先切断原生收音，点击开启只在宿主确认后解锁');
console.log('OK  展开和收折共用一个入口，首次渲染只读，显式点击开启和退出');

select(mainRow('session-blank', { blank: true }));
await render().props.onClick();
assert.equal(render().props['aria-pressed'], true);
assert.equal(timers.size, 1);
select(mainRow('session-other'));
window.dispatchEvent(new Event('focus'));
await flush();
assert.equal(render().props['aria-pressed'], true, '切换可见聊天不自动重绑或退出');
host.enabled = false; // 置顶窗退出时，主窗口不会收到 focus。
for (const tick of timers) tick();
await flush();
assert.equal(render().props['aria-pressed'], false);
assert.equal(timers.size, 0);
assert.deepEqual(requests.filter(r => r.method === 'POST').map(r => r.body),
  [opening('session-current'), { enabled: false }, opening('session-blank')]);
assert.ok(requests.every(r => r.url === endpoint && r.mode === 'same-origin'));
console.log('OK  外部退出自动同步并停止轮询，全程未写普通悬浮球设置');

for (const rows of [
  [],
  [mainRow('session-a'), mainRow('session-b')],
  [mainRow('session-side', { origin: 'side', parentId: recent.id })],
  [mainRow('session-child', { origin: 'subagent', parentId: recent.id })],
]) {
  const page = await mount();
  page.select(...rows);
  await page.render().props.onClick();
  assert.deepEqual(posts(page), [], '无唯一普通会话时不发起开启请求');
  assert.deepEqual(page.actions, [], '无有效绑定时不解锁收音');
  assert.equal(page.timers.size, 0);
  page.select(mainRow('session-retry'));
  await page.render().props.onClick();
  assert.deepEqual(posts(page), [opening('session-retry')], '选中普通会话后一次点击即可重试');
  assert.deepEqual(page.actions, [['post', true], ['dshRealtimeMicBlocked', false]]);
}
const refused = await mount();
refused.host.status = 409;
await refused.render().props.onClick();
assert.deepEqual(refused.actions, [['post', true]], '宿主未确认绑定时不能解锁收音');
const remote = await mount({ activeHostId: 'another-host' });
await remote.render().props.onClick();
assert.deepEqual(posts(remote), [], '远程工作区的聊天 ID 不会传给平板本机');
console.log('OK  点击时绑定唯一主会话，复用空白聊天，未绑定时不启麦，切换会话可重试');

const failed = await mount();
await failed.render().props.onClick();
failed.host.status = 503;
await failed.render().props.onClick();
failed.window.dispatchEvent(new Event('focus'));
await flush();
assert.deepEqual(failed.actions.slice(2), [['dshRealtimeMicBlocked', true], ['post', false]]);
const untrusted = await mount({ trusted: false });
await untrusted.render().props.onClick();
await untrusted.render().props.onClick();
assert.deepEqual(untrusted.actions, [['post', true], ['post', false]]);
console.log('OK  退出请求失败仍停麦，被动刷新不解锁，非可信页面不能修改原生收音状态');

for (const options of [{ available: false }, { status: 404 }, { hostname: 'remote.example' }]) {
  const page = await mount(options);
  page.window.dispatchEvent(new Event('focus'));
  await flush();
  assert.equal(page.render(), null);
  assert.equal(page.render(false), null);
  assert.equal(page.timers.size, 0);
  if (options.hostname) assert.equal(page.requests.length, 0);
  else assert.ok(page.requests.length && page.requests.every(r => r.method === 'GET'));
}
console.log('OK  不可用、接口缺失和远程页面隐藏入口，远程页面不请求本机状态');

// 同一个按钮桥接到手机和平板。手机的原生壳复用 Host 认证客户端和同一聊天 ID。
{
  const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const shell = read('phone/src/main/ets/mobile/MobileShell.ets');
  const client = read('phone/src/main/ets/mobile/MobileHostClient.ets');
  const phoneWeb = read('phone/src/main/ets/pages/WebApp.ets');
  assert.match(phoneWeb, /methodList: \[[^\]]*'blockRealtimeMic'/);
  assert.equal(phoneWeb.slice(phoneWeb.indexOf("'blockRealtimeMic':"),
    phoneWeb.indexOf(",'openExternal':", phoneWeb.indexOf("'blockRealtimeMic':"))).replaceAll('\r', ''), native.replaceAll('\r', ''));
  const actions = [];
  const nativeModule = shell.slice(shell.indexOf('  private showRealtimeStart()'), shell.indexOf('  private async refreshFloating()'));
  const startRequest = client.slice(client.indexOf('  async startRealtime('), client.indexOf('  async floatingStatus('));
  const [Shell, Client] = new Function('getBoolean', 'AppStorage',
    stripTypeScriptTypes('class Shell { ' + nativeModule + ' } class Client { ' + startRequest + ' }') +
    '\nreturn [Shell,Client]')((o,k)=>o[k], { setOrCreate(k,v){actions.push([k,v]);} });
  const calls=[];
  const hostClient = Object.assign(new Client(), {
    async callJson(...args) { calls.push(args); return { ok: true, body: { enabled: true } }; }
  });
  const page=Object.assign(new Shell(), {
    launchUrl: 'http://127.0.0.1:3100/?token=mock', active: true, activeHostId: '',
    snap: { selectedSessionId: 'current' }, hostClient, dictationActive: () => false,
  });
  for (const override of [{activeHostId: 'remote'}, {snap:{selectedSessionId: ''}}, {launchUrl:'https://remote.example/'},
    {realtimeInline:true}, {dictationActive:()=>true}, {active:false}]) {
    await Object.assign(new Shell(), page, override).startRealtime();
  }
  assert.deepEqual(calls, []);
  await Promise.all([page.startRealtime(),page.startRealtime()]);
  assert.deepEqual(calls, [[endpoint,true,{enabled:true,sessionId:'current'}]]);
  assert.deepEqual(actions, [['dshRealtimeMicBlocked',false]]);
  console.log('OK  手机原生入口绑定当前本机会话，过滤远端及空会话，重复点击只提交一次');
}

{
  const main = readFileSync(new URL('../hostcore/app/main.js', import.meta.url), 'utf8');
  const register = main.slice(main.indexOf('  const handheldEntry = '),main.indexOf('  } else {',main.indexOf('  const handheldEntry = '))) + '  }';
  const bind = main.match(/floatingBall\.registerFloatingBall\(ctx, \{[^;]*?\}\);/)[0];
  for(const mod of ['phone','tablet','entry']){
    for (const form of ['desktop', 'phone','tablet','foldable']) {
      let opts;
      const holdSpeech = () => {};
      runInNewContext(register+'\n'+bind, {process:{env:{DSHM_ENTRY_MODULE:mod,DSHM_DEVICE_FORM:form}},
        ctx:{},HOME_DIR:'',diag:assert.fail, deviceControl:{registerDeviceControl(){return {holdSpeech};}},
        floatingBall:{registerFloatingBall(ctx,value){opts=value;}} });
      assert.equal(opts.holdSpeech, mod==='entry' ? undefined : holdSpeech);
    }
  }
  console.log('OK  手机和平板按入口模块接入本机语音，桌面形态不影响，电脑入口保持原样');
}
