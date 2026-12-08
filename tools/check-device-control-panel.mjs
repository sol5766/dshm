import vm from 'node:vm';
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';

const src = fs.readFileSync('hostcore/plugins/dshm-remote-pc-entry/lib/client.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('hostcore/plugins/dshm-remote-pc-entry/package.json', 'utf8'));

if (pkg.name !== '@deepseek-ai/dshm-remote-pc-entry') throw Error('historical package name must remain stable');
if (!src.includes("/dshm-device-control/discover")
  || !/bridges\.deviceControlProbe\(\s*id\s*,\s*page\s*,\s*port\s*\)/.test(src)
  || /deviceControlProbe\s*\.\s*call\s*\(/.test(src)) {
  throw Error('land discovery must use the host endpoint; manual probe must use the bridge');
}
if (!src.includes('打开无线调试指南')) throw Error('wireless debugging guide is missing');
if (/openRemotePc|手机远程PC|Remote PC/.test(src)) {
  throw Error('remote PC UI code must be absent from the client');
}
if (/测试本机端口|读取界面|允许 AI 操作手机/.test(src)) {
  throw Error('test-only controls must be absent');
}
if (!src.includes("'*'.repeat(portText.length)") || !src.includes("name: 'dshm-debug-port'")) throw Error('port input must be masked with stars');
if (!src.includes("'查找端口'") || !src.includes('复制链接') || !src.includes('copyHostUri') || !src.includes('授权操作')) {
  throw Error('find-port, copy-link and consent controls are required');
}
if (!src.includes("form === 'tablet'") || !src.includes('canScan ?') || !src.includes("background: '#1769df'")) {
  throw Error('desktop scan gating or host button contrast is missing');
}
for (const page of ['entry/src/main/ets/pages/WebApp.ets', 'tablet/src/main/ets/pages/WebApp.ets']) {
  const text = fs.readFileSync(page, 'utf8');
  if (text.includes('只读一次本窗')) throw Error('test-only window probe must be absent: ' + page);
  if (!text.includes("'deviceControlDiscover'") || !text.includes("'deviceControlProbe'") || !text.includes('pickerProbe')) {
    throw Error('device discovery/probe bridge missing: ' + page);
  }
}
const remoteClient = fs.readFileSync('hostcore/app/remote/phone-client.mjs', 'utf8');
if (!remoteClient.includes('embeddedNavigation') || !remoteClient.includes('frameAncestor')) {
  throw Error('remote workspace iframe support is missing');
}
const hostPage = fs.readFileSync('hostcore/app/dshm-remote.cjs', 'utf8');
if (!hostPage.includes('pairingWindowMs: 300000') || !hostPage.includes('width=\"300\"')) {
  throw Error('pairing window or QR size regressed');
}
if (!src.includes('刷新配对码')) throw Error('pairing refresh control is missing');
if (!src.includes("'/dshm-remote/api/host/' + action") || !src.includes("hostAction('revoke'")) {
  throw Error('host pairing endpoints must stay wired');
}

/** 用可控定时器跑一遍插件，返回「设备与连接」注册次数。 */
function run(forms) {
  const rows = [];
  const registrations = [];
  const timers = [];
  const react = { createElement: () => ({}), useState: () => [false, () => {}], useEffect: () => {}, useRef: (v) => ({ current: v }) };
  let index = 0;
  const ctx = {
    __DSHM_BRIDGES__: undefined,
    __ModuleLoader__: {
      load(m) {
        m.factory(() => react).apply({
          effect: (f) => { const d = f(); if (typeof d === 'function') void d; },
          slots: {
            inject: (_s, f) => f(),
            register(s) {
              rows.push(s.key || s.id);
              registrations.push(s);
            },
          },
        });
      },
    },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx);
  while (index < forms.length) {
    const fn = timers.shift();
    const form = forms[index++];
    ctx.__DSHM_BRIDGES__ = form === 'throw'
      ? { platformForm() { throw new Error('permission map is empty'); } }
      : form === undefined ? undefined : { platformForm: () => form };
    if (typeof fn === 'function') fn();
    if (rows.includes('dshm-device-control')) break;
    if (timers.length === 0) break;
  }
  return {
    count: rows.filter((x) => x === 'dshm-device-control').length,
    sidebar: registrations.find((s) => s.name === 'sidebar.panellist' && s.id === 'dshm-device-control'),
    main: registrations.find((s) => s.name === 'main' && s.key === 'dshm-device-control'),
  };
}

async function checkDiscoveryUi() {
  let Panel;
  let cursor = 0;
  let discoverCalls = 0;
  let discoverHostCalls = 0;
  let discoverHostOk = true;
  let discoverHostPort = 45595;
  let discoverHostGate = null;
  let releaseHostGate = () => {};
  let probeCalls = 0;
  let fetchCalls = 0;
  let authPort = 0;
  const panelSelections = [];
  const settingsWrites = [];
  const closeErrors = [];
  let breakLayout = '';
  let lastProbe = null;
  let shouldThrow = false;
  let nextTimer = 0;
  let lastRequestId = 0;
  const values = [];
  const refs = [];
  const timers = new Map();
  let cleanup;
  const fail = (message) => { throw Error(message); };
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = initial;
      return [values[index], (value) => { values[index] = value; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
    useEffect(setup) {
      if (!cleanup) cleanup = setup();
    },
  };
  const bridge = {
    platformForm: () => 'phone',
    platformNetworkType: () => 'wifi',
    deviceControlDiscover(id, page) {
      if (this !== bridge) fail('discover bridge method lost its receiver');
      if (!Number.isSafeInteger(id) || id <= 0) fail('discover must receive a positive request id');
      if (typeof page !== 'string' || !/^[0-9a-f]{32}$/.test(page)) fail('discover must receive a 32-hex page token');
      discoverCalls++;
      lastRequestId = id;
      if (shouldThrow) throw Error('bridge unavailable');
      return 'ok';
    },
    deviceControlProbe(id, page, port) {
      if (this !== bridge) fail('probe bridge method lost its receiver');
      if (!Number.isSafeInteger(id) || id <= 0) fail('probe must receive a positive request id');
      if (typeof page !== 'string' || !/^[0-9a-f]{32}$/.test(page)) fail('probe must receive a 32-hex page token');
      if (!Number.isInteger(port) || port < 1 || port > 65535) fail('probe must receive a valid port');
      probeCalls++;
      lastProbe = { id, page, port };
      lastRequestId = id;
      if (shouldThrow) throw Error('bridge unavailable');
      return 'ok';
    },
  };
  const ctx = {
    __DSHM_BRIDGES__: bridge,
    crypto: webcrypto,
    fetch: async (_url, options) => {
      if (_url === '/dshm-device-control/state') {
        settingsWrites.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (_url === '/dshm-device-control/discover') {
        discoverHostCalls++;
        if (discoverHostGate !== null) { await discoverHostGate; }
        if (!discoverHostOk) return { ok: true, json: async () => ({ ok: false, stage: 31 }) };
        return { ok: true, json: async () => ({ ok: true, port: discoverHostPort, stage: 30 }) };
      }
      fetchCalls++;
      authPort = JSON.parse(options.body).port;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
    __ModuleLoader__: { load(m) {
      m.factory(() => react).apply({
        effect: (fn) => fn(),
        get layout() {
          if (breakLayout === 'missing') return undefined;
          return {
            selectPanel(value) {
              if (breakLayout === 'throw') throw Error('layout unavailable');
              panelSelections.push(value);
            },
          };
        },
        slots: {
          inject: (_, fn) => fn(),
          register(slot, component) { if (slot.key === 'dshm-device-control') Panel = component; },
        },
      });
    } },
    console: { error: (message) => { closeErrors.push(String(message)); } },
    setTimeout(fn) { const id = ++nextTimer; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx);

  function elements(node, out = []) {
    if (node === null || node === undefined) return out;
    if (Array.isArray(node)) { for (const child of node) elements(child, out); return out; }
    if (typeof node === 'object') {
      if (node.props) out.push(node);
      for (const child of node.children || []) elements(child, out);
    }
    return out;
  }
  function textOf(node) {
    let text = '';
    const walk = (value) => {
      if (value === null || value === undefined) return;
      if (Array.isArray(value)) { for (const child of value) walk(child); return; }
      if (typeof value === 'string' || typeof value === 'number') { text += String(value); return; }
      for (const child of value.children || []) walk(child);
    };
    walk(node);
    return text;
  }
  const renderRoot = () => { cursor = 0; return Panel().children; };
  const panelText = () => textOf(renderRoot());
  const byText = (label) => elements(renderRoot())
    .find((node) => node.props && typeof node.props.onClick === 'function' && textOf(node).includes(label));
  /* 精确文本：避免「完成」按钮与「先完成上方…」这类说明文案撞车。 */
  const byExactText = (label) => elements(renderRoot())
    .find((node) => node.props && typeof node.props.onClick === 'function' && textOf(node).trim() === label);
  const findButton = () => byText('查找端口') || byText('正在查找…');
  const authorizeButton = () => byText('授权连接') || byText('正在授权…') || byText('已授权');
  const consentButton = () => byText('授权操作');
  const portInput = () => elements(renderRoot()).find((node) => node.props && node.props.name === 'dshm-debug-port');
  const setPort = (value) => {
    const input = portInput();
    if (!input) fail('missing masked port input');
    input.props.onChange({ target: { value } });
  };
  const find = () => { const button = findButton(); if (!button) fail('missing find-port button'); button.props.onClick(); };
  const authorize = () => { const button = authorizeButton(); if (!button) fail('missing authorize button'); button.props.onClick(); };
  const resolve = (result) => ctx.__DSHM_DEVICE_DISCOVER__(lastRequestId, result);
  const resolveAs = (id, result) => ctx.__DSHM_DEVICE_DISCOVER__(id, result);
  /* 保存链跨 vm 上下文逐笔排队，一次保存约需 4 个微任务跳数；24 跳可覆盖多笔链式保存。 */
  const flush = async () => { for (let i = 0; i < 24; i += 1) await Promise.resolve(); };
  const fireNextTimer = () => {
    const entry = timers.entries().next().value;
    if (!entry) fail('expected a pending timeout');
    timers.delete(entry[0]);
    entry[1]();
  };

  const scanButton = byText('扫码连接');
  setPort('45678');
  byText('×').props.onClick();
  setPort('');
  byExactText('完成').props.onClick();
  await flush();
  if (settingsWrites.map((value) => value.draftPort).join() !== '45678,0') throw Error('closing must save or clear the latest port without blur: ' + JSON.stringify(settingsWrites.map((v) => v.draftPort)));
  /* 验收场景：会话 B 有未发送草稿、会话 A 排第一。X 与「完成」都必须走 layout.selectPanel(null)
     （核心“返回保留会话”的官方路径，返回打开面板前的会话 B，与会话列表排序无关），
     不得退化为点击侧栏会话列表的第一行（那是会话 A）。 */
  if (panelSelections.length !== 2 || panelSelections.some((value) => value !== null)) throw Error('both close controls must restore the retained conversation');

  // 关闭失败不得被吞：selectPanel 抛错 / ctx.layout 缺失都要显式上报，且端口草稿照常落盘。
  setPort('41234');
  breakLayout = 'throw';
  byExactText('完成').props.onClick();
  breakLayout = '';
  setPort('41235');
  breakLayout = 'missing';
  byText('×').props.onClick();
  breakLayout = '';
  await flush();
  if (closeErrors.length !== 2) throw Error('close failures must be surfaced via console.error, not swallowed');
  if (settingsWrites.map((value) => value.draftPort).slice(-2).join() !== '41234,41235') {
    throw Error('port draft must still be saved when closing cannot return to the conversation');
  }
  if (!scanButton || scanButton.props.style.background !== '#1769df' || scanButton.props.style.color !== '#ffffff' || scanButton.props.disabled) {
    throw Error('scan button must use the shared high-contrast style and stay enabled');
  }
  // 顺序：① 未授权时「授权操作」置灰，点它只提示先授权连接。
  {
    const button = byText('授权操作');
    if (!button) throw Error('consent row missing');
    button.props.onClick();
    /* React 状态更新后必须重新渲染取节点（旧节点仍是点击前的样式）。 */
    const spans = elements(byText('授权操作'));
    const track = spans.find((node) => node.props && node.props.style && node.props.style.width === 44);
    if (!track || track.props.style.background !== '#c7ccd4') throw Error('consent must stay off before authorization');
    if (!panelText().includes('请先完成上方「授权连接」')) throw Error('consent before authorization must explain the order');
  }

  // ② 授权连接：空输入点「查找端口」走宿主发现（不再要求授权操作）。
  setPort('');
  find();
  if (discoverHostCalls !== 1) throw Error('auto discovery must hit the host endpoint');
  if (!findButton().props.disabled) throw Error('host lookup must stay pending while in flight');
  find();
  if (discoverHostCalls !== 1) throw Error('duplicate lookup while pending must be ignored');
  await flush();
  if (findButton().props.disabled) throw Error('host discovery result must clear pending');
  if (!panelText().includes('已找到本机调试端口')) throw Error('host discovery result must be displayed');
  if (portInput().props.value !== '45595') throw Error('discovered port must be filled back into the input');
  if (panelText().includes('45595')) throw Error('discovered port must stay masked');

  // 宿主发现失败：给出可重试状态与因果提示（开发者模式 / 无线调试 / Wi-Fi）。
  setPort('');
  discoverHostOk = false;
  find();
  await flush();
  discoverHostOk = true;
  if (findButton().props.disabled || !panelText().includes('未能自动发现')) throw Error('host discovery failure must recover');
  if (!panelText().includes('开发者模式') || !panelText().includes('无线调试')) {
    throw Error('discovery failure must list developer-mode / wireless-debug causes');
  }

  // ③ 首次授权连接：自动发现后调用 /auth（宿主侧触发系统无线调试授权）。
  const authBefore = fetchCalls;
  authorize();
  await flush();
  if (fetchCalls !== authBefore + 1 || authPort !== 45595) throw Error('authorize must discover then authorize');
  if (!panelText().includes('已授权')) throw Error('authorized state must be displayed');

  // 已授权后再点「授权连接」：只提示，不再发授权请求。
  const authAfter = fetchCalls;
  authorize();
  await flush();
  if (fetchCalls !== authAfter) throw Error('authorized endpoint must not re-authorize');
  if (!panelText().includes('无需重复授权')) throw Error('re-authorize must explain it is already authorized');

  // ④ 最后才是「授权操作」：授权后可开，开启态轨道必须是高对比蓝。
  {
    const button = byText('授权操作');
    if (!button) throw Error('consent row missing after authorization');
    button.props.onClick();
    const spans = elements(byText('授权操作'));
    const track = spans.find((node) => node.props && node.props.style && node.props.style.width === 44);
    if (!track || track.props.style.background !== '#1769df') throw Error('consent toggle must use the high-contrast on color: got ' + (track ? track.props.style.background : 'none') + '; text=' + panelText().slice(0,120));
  }

  // 手输端口仍走 probe 桥（不依赖授权操作开关）。
  setPort('45595');
  const probesBefore = probeCalls;
  find();
  if (probeCalls !== probesBefore + 1 || lastProbe.port !== 45595) throw Error('manual port must be probed');
  resolve({ stage: 35, port: 45595 });
  if (panelText().includes('45595')) throw Error('reachable port must not be shown as plain text');;

  // 卸载后必须移除结果回调（probe 仍依赖它）。
  setPort('');
  find();
  if (typeof ctx.__DSHM_DEVICE_DISCOVER__ !== 'function') throw Error('result callback must be registered for probe');
  const retainedCallback = ctx.__DSHM_DEVICE_DISCOVER__;
  const stateBeforeUnmountResult = values.slice();
  cleanup();
  if (ctx.__DSHM_DEVICE_DISCOVER__ !== undefined) throw Error('unmount must remove the result callback');
  retainedCallback(1, { stage: 30, port: 4321 });
  if (values.some((value, index) => value !== stateBeforeUnmountResult[index])) throw Error('unmounted panel must ignore stale results');

  console.log('OK   管理面板：星号端口输入、查找端口、自动发现、请求编号、超时重试、撤回/卸载失效保护');
}
await checkDiscoveryUi();

const cases = [
  { forms: ['phone'], want: 2, why: '手机形态：立即注册' },
  { forms: ['foldable'], want: 2, why: '折叠形态：立即注册' },
  { forms: ['tablet'], want: 2, why: '平板：注册远程连接入口' },
  { forms: ['desktop'], want: 2, why: 'PC：注册远程连接入口' },
  { forms: ['throw', 'phone'], want: 2, why: '桥先抛异常后恢复：必须补注册（本轮真机漏入口的根因）' },
  { forms: [undefined, undefined, 'phone'], want: 2, why: '桥晚到：重试后注册' },
  { forms: [undefined, 'tablet'], want: 2, why: '平板：注册设备与连接入口' },
];
for (const c of cases) {
  const got = run(c.forms);
  if (got.count !== c.want) throw new Error(`${c.why}: expected ${c.want}, got ${got.count}`);
  if (c.want === 2 && (!got.sidebar || !got.main || got.sidebar.order !== 2 || got.sidebar.label() !== '设备与连接')) {
    throw new Error(`${c.why}: sidebar item must select a matching main panel and expose the expected label`);
  }
  console.log('OK  ', c.why);
}
