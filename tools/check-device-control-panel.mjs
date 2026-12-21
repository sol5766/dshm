import vm from 'node:vm';
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';

const src = fs.readFileSync('hostcore/plugins/dshm-remote-pc-entry/lib/client.js', 'utf8');
const pkg = JSON.parse(fs.readFileSync('hostcore/plugins/dshm-remote-pc-entry/package.json', 'utf8'));

if (pkg.name !== '@deepseek-ai/dshm-remote-pc-entry') throw Error('historical package name must remain stable');
/*
 * 插件在 vm 里跑，能力入口是壳注入的 `__DSHM_COMPAT__`。这里装**真垫片**
 * （从 entry 的 WebApp.ets 里取同一段文本），否则测的就不是设备上跑的代码路径。
 */
const SHELL_SRC = fs.readFileSync('entry/src/main/ets/pages/WebApp.ets', 'utf8');
const SHIM_START = 'const PLUGIN_COMPAT_JS: string = ' + String.fromCharCode(96);
const SHIM_BODY_END = '\n})();';
const shimBegin = SHELL_SRC.indexOf(SHIM_START);
const shimEnd = SHELL_SRC.indexOf(SHIM_BODY_END, shimBegin);
if (shimBegin < 0 || shimEnd < 0) throw Error('PLUGIN_COMPAT_JS shim not found in entry WebApp.ets');
const COMPAT_SHIM = SHELL_SRC.slice(shimBegin + SHIM_START.length, shimEnd + SHIM_BODY_END.length);
if (/openRemotePc|手机远程PC|Remote PC/.test(src)) {
  throw Error('remote PC UI code must be absent from the client');
}
if (/测试本机端口|读取界面|允许 AI 操作手机/.test(src)) {
  throw Error('test-only controls must be absent');
}
for (const page of ['entry/src/main/ets/pages/WebApp.ets', 'tablet/src/main/ets/pages/WebApp.ets']) {
  const text = fs.readFileSync(page, 'utf8');
  if (text.includes('只读一次本窗')) throw Error('test-only window probe must be absent: ' + page);
  if (!text.includes("'deviceControlDiscover'") || !text.includes("'deviceControlProbe'") || !text.includes('pickerProbe')) {
    throw Error('device discovery/probe bridge missing: ' + page);
  }
}
if (!src.includes("compat.call('deviceControlScanQr')")) {
  throw Error('scan must use the compatibility bridge');
}
/*
 * 2026-12-13 改口径：移除「查找端口」自动发现（长期不可用），端口由用户填写；
 * 面板整体按鸿蒙设计重写 ⇒ 断言改为「旧的发现链路必须消失 + 鸿蒙控件必须存在」。
 * 2026-12-19 改口径：面板改用 DSH 原生设计 token（--dsw-alias-* / --dsw-radius-*），
 * 不再维护鸿蒙自定义配色；断言改为「旧发现链路必须消失 + DSH 原生控件/分组必须存在」。
 */
if (src.includes('/dshm-device-control/discover') || src.includes('deviceControlProbe') || src.includes('查找端口')) {
  throw Error('port auto-discovery must be gone (host fills the port manually)');
}
if (!src.includes('function HSwitch') || !src.includes('function HRow') || !src.includes('function HCard')) {
  throw Error('DSH-native switch/row/card primitives are missing');
}
if (src.includes('--dshm-hs-') || src.includes('HS_THEME')) throw Error('legacy HarmonyOS custom theme tokens must be removed');
if (!src.includes('--dsw-alias-brand-primary') || !src.includes('--dsw-alias-settings-card-fill') || !src.includes('--dsw-radius-xl')) {
  throw Error('DSH native design tokens are missing');
}
if (!src.includes("className: 'dshm-page'") || !src.includes('var(--dsw-alias-bg-base')) throw Error('panels must use the native page surface');
if (!src.includes('var(--dsw-alias-label-primary)') && !src.includes('--dsw-alias-label-primary')) throw Error('panels must use native label tokens');
if (!src.includes('授权操作') || !src.includes('授权连接')) throw Error('authorize controls are required');
if (!src.includes("name: 'dshm-debug-port'")) throw Error('debug port input is missing');
if (!src.includes('复制链接') || !src.includes('copyHostUri')) throw Error('pairing link copy is required');
if (!src.includes("form === 'tablet'") || !src.includes('canScan ?')) throw Error('desktop scan gating is missing');
if (!src.includes('setAutoReconnect') && !src.includes('autoReconnect')) throw Error('auto reconnect preference is missing');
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
  vm.runInNewContext(COMPAT_SHIM, ctx);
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

async function checkPanelUi() {
  let Panel;
  let cursor = 0;
  let settingsWrites = [];
  let fetchCalls = 0;
  let authPort = 0;
  let panelSelections = [];
  let closeErrors = [];
  let breakLayout = '';
  let values = [];
  let refs = [];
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
    useEffect(setup) { if (!cleanup) cleanup = setup(); },
  };
  const ctx = {
    __DSHM_BRIDGES__: { platformForm: () => 'phone', platformNetworkType: () => 'wifi' },
    crypto: webcrypto,
    fetch: async (_url, options) => {
      if (_url === '/dshm-device-control/state') {
        const body = JSON.parse(options.body);
        settingsWrites.push(body);
        return { ok: true, json: async () => ({ ok: true, autoReconnect: body.autoReconnect === true }) };
      }
      if (_url === '/dshm-device-control/auth') {
        fetchCalls++;
        authPort = JSON.parse(options.body).port;
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return { ok: false, status: 404, json: async () => ({ ok: false }) };
    },
    __ModuleLoader__: { load(m) {
      m.factory(() => react).apply({
        effect: (fn) => fn(),
        get layout() {
          if (breakLayout === 'missing') return undefined;
          return { selectPanel(value) { if (breakLayout === 'throw') throw Error('layout unavailable'); panelSelections.push(value); } };
        },
        slots: {
          inject: (_, fn) => fn(),
          register(slot, component) { if (slot.key === 'dshm-device-control') Panel = component; },
        },
      });
    } },
    console: { error: (message) => { closeErrors.push(String(message)); } },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(COMPAT_SHIM, ctx);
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
  const portInput = () => elements(renderRoot()).find((node) => node.props && node.props.name === 'dshm-debug-port');
  const setPort = (value) => {
    const input = portInput();
    if (!input) fail('missing debug port input');
    input.props.onChange({ target: { value } });
  };
  const switchOf = (label) => {
    const row = byText(label);
    if (!row) return null;
    return elements(row).find((node) => node.props && node.props.style && node.props.style.width === 36) || null;
  };
  const flush = async () => { for (let i = 0; i < 24; i += 1) await Promise.resolve(); };

  // 1) 旧功能必须消失：没有「查找端口」，端口由用户填写。
  if (panelText().includes('查找端口')) fail('find-port control must be absent');

  // 2) 未授权时「授权操作」只提示先授权，开关保持关闭。
  const consent = byText('授权操作');
  if (!consent) fail('consent row missing');
  consent.props.onClick();
  if (!panelText().includes('请先完成「授权连接」')) fail('consent before authorization must explain the order');
  const offTrack = switchOf('授权操作');
  if (!offTrack || offTrack.props.style.background !== 'var(--dsw-alias-border-l3, rgba(0,0,0,0.12))') fail('consent switch must stay off before authorization');

  // 3) 端口草稿：关闭面板时落盘。
  setPort('45595');
  byText('×').props.onClick();
  await flush();
  if (!settingsWrites.some((value) => value.draftPort === 45595)) fail('port draft must be saved when closing');
  if (panelSelections.length === 0 || panelSelections.some((v) => v !== null)) fail('close must return to the conversation panel');

  // 4) 授权连接只打 /auth，不再有发现请求。
  authorizeClick();
  function authorizeClick() {
    const button = byText('授权连接') || byText('正在授权…') || byText('已授权');
    if (!button) fail('authorize button missing');
    button.props.onClick();
  }
  await flush();
  if (fetchCalls !== 1 || authPort !== 45595) fail('authorize must call /auth with the typed port');

  // 5) 授权后「授权操作」可开，开启态用鸿蒙品牌蓝。
  const consentAfter = byText('授权操作');
  if (!consentAfter) fail('consent row missing after authorization');
  consentAfter.props.onClick();
  const onTrack = switchOf('授权操作');
  if (!onTrack || onTrack.props.style.background !== 'var(--dsw-alias-brand-primary, #1f2329)') fail('consent switch must use the native brand token when on');

  // 6) 自动重连开关写入设置。
  const autoRow = byText('自动重连');
  if (!autoRow) fail('auto reconnect row missing');
  autoRow.props.onClick();
  await flush();
  if (!settingsWrites.some((value) => value.autoReconnect === true)) fail('auto reconnect toggle must persist');

  console.log('OK   设备与连接：DSH 原生开关、手填端口、授权链路、自动重连（自动发现已移除）');
}
await checkPanelUi();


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
