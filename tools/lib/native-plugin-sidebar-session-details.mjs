// tools/lib/native-plugin-sidebar-session-details.mjs
// Sidebar session-details surface for the staged workspace client build.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

const WORKSPACE_CLIENT = 'node_modules/@deepseek-ai/dsh-client-ui-workspace/lib/client.js';
const ANCHOR_FN = 'function WorkspaceBrowser(';
/** 原版注册尾巴：`mount(<config>,WorkspaceBrowser));`。补丁只改这一段，其余字节原样保留。 */
const REG_SUFFIX = 'WorkspaceBrowser));';
const HELPER_NAME = 'DshmNativeSidebarSessionDetails';
const HELPER_DEF_ANCHOR = `function ${HELPER_NAME}(`;
// 行内投影（row）**不看**页面 store：投影页是同一件应用的第二个文档，会话台账可能还没同步；
// 目标行是否尚存、是否 blank / archived 由原生宿主（DesktopWorkspace）保证。详情（section）
// 仍然必须能查到这一行，否则会把已删除会话的详情画出来。
const HELPER = `function DshmNativeSidebarSessionDetails({useSessions,renderSlot}){const sessionId=globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__;const row=useSessions(s=>typeof sessionId==='string'&&Object.hasOwn(s.byId,sessionId)?s.byId[sessionId]:undefined);const kinds=['leading','trailing','hover'];if(globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='sidebar-session-row'){if(typeof sessionId!=='string'||sessionId.length===0)return null;return(0,react_jsx_runtime.jsx)('div',{'data-dshm-native-sidebar-session-row':sessionId,children:kinds.map(kind=>renderSlot('sidebar.session.row.'+kind,{sessionId}))})}if(!row||row.blank||row.archived)return null;return(0,react_jsx_runtime.jsxs)('section',{'data-dshm-native-sidebar-session-details':sessionId,children:kinds.map(kind=>renderSlot('sidebar.session.row.'+kind,{sessionId}))})}`;
const REG_MODE = `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='sidebar-session-details'||`
  + `globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='sidebar-session-row'`;
const REG_PATCHED = `},${REG_MODE}?${HELPER_NAME}:WorkspaceBrowser));`;

function count(haystack, needle) {
  let total = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) total += 1;
  return total;
}

/**
 * 把 `WorkspaceBrowser` 的注册换成侧栏会话载体，并按需把 helper 升级到当前版本。
 *
 * 两种载体共用同一个 helper：mode 是 `sidebar-session-row` 时渲染**行内**骨架
 * （`div[data-dshm-native-sidebar-session-row]`），否则仍是详情 section。
 * 注册位只按"`mount(...,WorkspaceBrowser));` 这一段的尾巴"定位，所以旧核心里的
 * 详情专用条件（只有 details 一个 mode）也能就地升级成两种 mode；helper 同理，
 * 跨度 = 上一个 helper 到 `function WorkspaceBrowser(`，因此重打不会叠加第二份。
 */
function transformSource(source) {
  const fnCount = count(source, ANCHOR_FN);
  const helperCount = count(source, HELPER_DEF_ANCHOR);
  const regSuffixCount = count(source, REG_SUFFIX);
  const fnAt = source.indexOf(ANCHOR_FN);
  const helperAt = source.indexOf(HELPER_DEF_ANCHOR);
  const regSuffixAt = source.indexOf(REG_SUFFIX);

  if (fnCount !== 1 || regSuffixCount !== 1 || helperCount > 1 ||
    (helperCount === 1 && (helperAt < 0 || helperAt > fnAt))) {
    throw new Error(
      '[sidebar-session-details] refuse to patch: expected exactly one anchor pair, got ' +
        JSON.stringify({ fnCount, regSuffixCount, helperCount })
    );
  }

  let out = source;
  if (helperCount === 0) {
    out = out.slice(0, fnAt) + HELPER + '\n' + out.slice(fnAt);
  } else if (out.slice(helperAt, fnAt) !== HELPER + '\n') {
    out = out.slice(0, helperAt) + HELPER + '\n' + out.slice(fnAt);
  }
  const at = out.indexOf(REG_SUFFIX);
  const open = at < 0 ? -1 : out.lastIndexOf('},', at);
  if (open < 0) {
    throw new Error('[sidebar-session-details] refuse to patch: registration head not found');
  }
  return out.slice(0, open) + REG_PATCHED + out.slice(at + REG_SUFFIX.length);
}

function resolveTarget(stage) {
  if (typeof stage !== 'string' || stage.length === 0) {
    throw new Error('[sidebar-session-details] stage must be a non-empty path string');
  }
  const direct = path.resolve(stage);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
  return path.join(direct, WORKSPACE_CLIENT);
}

function emit(log, message) {
  if (typeof log === 'function') log(message);
  else if (log && typeof log.log === 'function') log.log(message);
}

export function patchNativePluginSidebarSessionDetails(stage, log) {
  const target = resolveTarget(stage);
  const source = fs.readFileSync(target, 'utf8');
  const patched = transformSource(source);
  if (patched !== source) {
    fs.writeFileSync(target, patched, 'utf8');
    emit(log, `[sidebar-session-details] patched ${target}`);
  } else {
    emit(log, `[sidebar-session-details] already patched ${target}`);
  }
  return patched;
}

function runTransformSelfTest() {
  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });
  const sample =
    'a=1;\nfunction WorkspaceBrowser(p){return p}\nr=reg(mount({slot:"sidebar.workspaces"},WorkspaceBrowser));\nb=2;\n';

  const once = transformSource(sample);
  check('transform: helper injected', once.includes(HELPER));
  check('transform: registration conditional', once.includes(REG_PATCHED));
  check('transform: original anchor consumed', !once.includes('},WorkspaceBrowser));'));
  check('transform: idempotent', transformSource(once) === once);
  check('transform: row variant shares the helper', once.split(HELPER_DEF_ANCHOR).length - 1 === 1 &&
    HELPER.includes('data-dshm-native-sidebar-session-row'));

  // 旧核心里的详情专用 helper / 单 mode 注册必须被就地升级，而不是再插一份新的。
  const legacyHelper = 'function DshmNativeSidebarSessionDetails({useSessions,renderSlot}){return null}';
  const legacyReg = `},globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__==='sidebar-session-details'?`
    + `${HELPER_NAME}:WorkspaceBrowser));`;
  const legacy = once.replace(HELPER, legacyHelper).replace(REG_PATCHED, legacyReg);
  check('legacy mutants really differ', legacy !== once &&
    legacy.includes(legacyHelper) && legacy.includes(legacyReg));
  const upgraded = transformSource(legacy);
  check('transform: legacy helper and registration upgraded in place', upgraded === once);
  check('transform: upgrade keeps a single helper', upgraded.split(HELPER_DEF_ANCHOR).length - 1 === 1);

  const registration = (mode) => {
    let registered;
    const sandbox = {
      reg: (value) => {
        registered = value;
      },
      mount: (_config, Component) => Component,
    };
    vm.createContext(sandbox);
    sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = mode;
    vm.runInContext(once, sandbox);
    return registered;
  };

  for (const mode of ['sidebar-session-details', 'sidebar-session-row']) {
    const pick = registration(mode);
    check(
      `registration: mode ${JSON.stringify(mode)} selects the helper`,
      typeof pick === 'function' && pick.name === HELPER_NAME
    );
  }
  for (const mode of ['workspace', 'assistant-actions', '', undefined, null]) {
    const pick = registration(mode);
    check(
      `registration: mode ${mode === undefined ? 'undefined' : JSON.stringify(mode)} keeps WorkspaceBrowser`,
      typeof pick === 'function' && pick.name === 'WorkspaceBrowser'
    );
  }

  const throws = (mutant) => {
    try {
      transformSource(mutant);
      return false;
    } catch {
      return true;
    }
  };
  check('transform: missing function anchor rejected', throws(once.replace(ANCHOR_FN, 'function Other(')));
  check('transform: duplicate registration rejected',
    throws(once + 'r=reg(mount({slot:"sidebar.workspaces"},WorkspaceBrowser));\n'));
  check('transform: helper after anchor rejected',
    throws('function WorkspaceBrowser(p){return p}\n' + HELPER + '\nr=reg(mount({slot:"sidebar.workspaces"},WorkspaceBrowser));\n'));
  return checks;
}

function runBehaviorSelfTest() {
  const sandbox = { react_jsx_runtime: { jsxs: (type, props) => ({ type, props }), jsx: (type, props) => ({ type, props }) } };
  vm.createContext(sandbox);
  vm.runInContext(`${HELPER}\n;globalThis.__dshmFn = ${HELPER_NAME};`, sandbox);

  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });
  const byId = { exact: { blank: false, archived: false } };
  const calls = [];
  const renderSlot = (name, args) => {
    calls.push([name, args]);
    return name;
  };
  const useSessions = (selector) => selector({ byId });

  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'exact';
  const exact = sandbox.__dshmFn({ useSessions, renderSlot });
  check('exact: renders section', exact && exact.type === 'section');
  check('exact: carries session id', exact && exact.props['data-dshm-native-sidebar-session-details'] === 'exact');
  check(
    'exact: renders three slots',
    calls.length === 3 && calls[0][0] === 'sidebar.session.row.leading' && calls[2][0] === 'sidebar.session.row.hover'
  );

  // 行内投影：同一 helper 换成 div 骨架，三个 slot 与顺序逐项不变。
  calls.length = 0;
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'sidebar-session-row';
  const inline = sandbox.__dshmFn({ useSessions, renderSlot });
  check('row: renders inline div', inline && inline.type === 'div');
  check('row: carries session id', inline && inline.props['data-dshm-native-sidebar-session-row'] === 'exact');
  check(
    'row: renders three slots',
    calls.length === 3 && calls[0][0] === 'sidebar.session.row.leading' && calls[1][0] === 'sidebar.session.row.trailing' &&
      calls[2][0] === 'sidebar.session.row.hover'
  );
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'sidebar-session-details';
  check('row: flag off keeps the section', sandbox.__dshmFn({ useSessions, renderSlot }).type === 'section');

  // 行内投影不看页面 store：投影页还没同步台账时也要出骨架（行是否尚存由原生保证）。
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'sidebar-session-row';
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'not-synced-yet';
  const unsynced = sandbox.__dshmFn({ useSessions, renderSlot });
  check('row: renders even when the page store lacks the session', unsynced && unsynced.type === 'div' &&
    unsynced.props['data-dshm-native-sidebar-session-row'] === 'not-synced-yet');
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = '';
  check('row: no session id renders nothing', sandbox.__dshmFn({ useSessions, renderSlot }) === null);
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'exact';
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'sidebar-session-details';

  byId.exact.blank = true;
  check('blank: returns null', sandbox.__dshmFn({ useSessions, renderSlot }) === null);

  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_SESSION_ID__ = 'outsider';
  check('outsider: returns null', sandbox.__dshmFn({ useSessions, renderSlot }) === null);
  return checks;
}

const isDirect = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isDirect) {
  const checks = [...runTransformSelfTest(), ...runBehaviorSelfTest()];
  const failed = checks.filter((entry) => !entry.ok);
  for (const entry of checks) console.log(`${entry.ok ? 'ok' : 'FAIL'} ${entry.name}`);
  if (failed.length > 0) {
    console.error(`[sidebar-session-details] selfTest failed ${failed.length}/${checks.length}`);
    process.exitCode = 1;
  } else {
    console.log(`[sidebar-session-details] selfTest passed ${checks.length}/${checks.length}`);
  }
}
