#!/usr/bin/env node
/**
 * 门禁：插件能力兼容层（hostcore/app/dshm-plugin-compat.js ↔ 三壳注入垫片）必须自洽。
 *
 * 【为什么要有这一条】插件兼容层有两份实现、一份真源：
 *   ① 真源：`hostcore/app/dshm-plugin-compat.js` 的 `PLUGIN_BRIDGE_CAPABILITIES`
 *      （宿主侧诊断 / 插件市场 / 版本豁免判定用它）；
 *   ② 浏览器半边：三个壳里注入的 `PLUGIN_COMPAT_JS`（插件在页面里真正调到的
 *      `__DSHM_COMPAT__`），能力表是按真源生成的字面量。
 * 两份实现没有编译期约束：改了宿主表忘了改垫片，插件看到的能力就会和宿主报告不一致，
 * 而且**不会报错**（`has()` 只是少一项）。所以这里做四层对账：
 *
 *  ① 静态真源：能力表里每个 `bridge` 必须在至少一个壳的 methodList 里；同一个桥不能被
 *     两个能力名重复占用；`shells` 声明必须等于三壳 methodList 的实测归属。
 *  ② 覆盖：三壳 methodList 的并集必须**全部**进表 —— 新增桥面而没进表，插件就永远
 *     发现不了它（这是最容易漏的一类）。
 *  ③ 注入面：`PLUGIN_COMPAT_JS` 必须存在、已注册进 `pickerShimScripts`、且三壳逐字节一致。
 *  ④ 行为：把**三个壳里的真实垫片文本**丢进 vm 跑，用三壳各自的 methodList 造 mock 桥，
 *     断言 `has / call / report / expect` 与宿主模块逐项一致（含降级 fallback 文案）。
 *
 * 退出码：0 通过；1 有差异；3 环境受阻（文件缺失）。
 *
 * 用法：
 *   node tools/check-plugin-compat.mjs             # 全量对账
 *   node tools/check-plugin-compat.mjs --table     # 只打印两侧对账矩阵
 *   node tools/check-plugin-compat.mjs --print     # 打印可直接粘进 WebApp.ets 的垫片
 *   node tools/check-plugin-compat.mjs --self-test # 变异体必须判红
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHELLS = {
  entry: 'entry/src/main/ets/pages/WebApp.ets',
  tablet: 'tablet/src/main/ets/pages/WebApp.ets',
  phone: 'phone/src/main/ets/pages/WebApp.ets'
};
const COMPAT_MODULE = 'hostcore/app/dshm-plugin-compat.js';

const BT = String.fromCharCode(96);
const SHIM_START = 'const PLUGIN_COMPAT_JS: string = ' + BT;
const SHIM_BODY_END = '\n})();';

/** 从壳源码里取出注入的兼容垫片正文（不含 ArkTS 的收尾反引号）；取不到返回 undefined。 */
function readShim(source) {
  const start = source.indexOf(SHIM_START);
  if (start < 0) { return undefined; }
  const bodyStart = start + SHIM_START.length;
  const end = source.indexOf(SHIM_BODY_END, bodyStart);
  if (end < 0) { return undefined; }
  return source.slice(bodyStart, end + SHIM_BODY_END.length);
}

/** 壳源码里 methodList 的登记面。 */
function readShell(source) {
  const match = source.match(/methodList:\s*\[([\s\S]*?)\]/);
  return new Set(match === null ? [] :
    Array.from(match[1].matchAll(/'([A-Za-z0-9_]+)'/g), (item) => item[1]));
}

/**
 * 去掉块注释（含 JSDoc）与行注释，只留可执行代码用于「直摸桥」判定。
 * 注释里出现桥全局名只是描述用法，不算插件自己探原始桥。
 */
function codeOnly(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    if (source[i] === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') { i += 1; }
    } else if (source[i] === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) { i += 1; }
      i += 2;
    } else {
      out += source[i]; i += 1;
    }
  }
  return out;
}

/** 在独立 vm 上下文里执行注入垫片，返回 `__DSHM_COMPAT__`。 */
function loadShim(code, bridges, apiLevel) {
  const sandbox = { __DSHM_BRIDGES__: bridges };
  if (typeof apiLevel === 'number') { sandbox.__DSHM_API_LEVEL__ = apiLevel; }
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 5000 });
  const compat = sandbox.__DSHM_COMPAT__;
  if (compat === undefined) { return undefined; }
  return compat;
}

function mockBridges(names) {
  const bridges = {};
  for (const name of names) { bridges[name] = () => 'ok:' + name; }
  return bridges;
}

/**
 * 纯判据。入参全部可替换，自检靠变异这些入参。
 *
 * @param {object} input
 *   table     宿主侧能力表（真源）
 *   shimText  三壳的垫片正文 { entry, phone, tablet }
 *   shellList 三壳 methodList 的集合 { entry: Set, phone: Set, tablet: Set }
 *   registered 三壳是否把垫片注册进 pickerShimScripts { entry: boolean, phone: boolean, tablet: boolean }
 */
function judge(input) {
  const problems = [];
  const table = input.table;
  const names = Object.keys(table);
  const push = (label) => { problems.push(label); };

  // ① 静态真源：桥名存在性 / 唯一性 / shells 声明
  const byBridge = new Map();
  for (const name of names) {
    const entry = table[name];
    if (entry === undefined || typeof entry.bridge !== 'string' || entry.bridge.length === 0) {
      push(`能力 ${name} 缺 bridge 字段`); continue;
    }
    if (!Array.isArray(entry.shells) || entry.shells.length === 0) {
      push(`能力 ${name} 的 shells 为空`);
    }
    if (typeof entry.fallback !== 'string' || entry.fallback.length === 0) {
      push(`能力 ${name} 缺降级说明 fallback`);
    }
    if (typeof entry.minApi !== 'number' || !Number.isFinite(entry.minApi) || entry.minApi < 0) {
      push(`能力 ${name} 的 minApi 不是非负数字`);
    }
    if (byBridge.has(entry.bridge)) {
      push(`桥 ${entry.bridge} 被能力 ${byBridge.get(entry.bridge)} 与 ${name} 重复占用`);
    } else {
      byBridge.set(entry.bridge, name);
    }
    const actual = Object.keys(SHELLS).filter((side) => input.shellList[side].has(entry.bridge));
    if (actual.length === 0) {
      push(`能力 ${name} 的桥 ${entry.bridge} 在三个壳的 methodList 里都没有`);
      continue;
    }
    const declared = entry.shells.slice().sort();
    const measured = actual.slice().sort();
    if (declared.join(',') !== measured.join(',')) {
      push(`能力 ${name} 的 shells 声明 [${declared.join(',')}] 与实测 [${measured.join(',')}] 不符`);
    }
  }

  // ② 覆盖：三壳登记面必须全部进表
  const union = new Set();
  for (const side of Object.keys(SHELLS)) {
    for (const bridge of input.shellList[side]) { union.add(bridge); }
  }
  for (const bridge of union) {
    if (!byBridge.has(bridge)) {
      push(`桥 ${bridge} 已在一端登记，但不在插件能力表里（插件无法发现该能力）`);
    }
  }

  // ③ 注入面：存在 / 注册 / 三壳一致 / API 级别真的注进去
  for (const side of Object.keys(SHELLS)) {
    const text = input.shimText[side];
    if (text === undefined) {
      push(`${side} 壳缺 PLUGIN_COMPAT_JS 注入垫片`);
      continue;
    }
    if (input.registered[side] !== true) {
      push(`${side} 壳没有把 PLUGIN_COMPAT_JS 注册进 pickerShimScripts（等于死代码）`);
    }
    if (input.apiLevel[side] !== true) {
      push(`${side} 壳注入时没有写入 __DSHM_API_LEVEL__（minApi 降级分支在真机上永不触发）`);
    }
  }
  if (new Set(Object.values(input.shimText)).size !== 1) {
    push('三壳的 PLUGIN_COMPAT_JS 不是逐字节一致（三端必须同步）');
  }

  // ③′ 插件侧：自带插件必须走适配层，不得自己探测原始桥
  for (const [file, source] of Object.entries(input.plugins)) {
    if (codeOnly(source).includes('__DSHM_BRIDGES__')) {
      const dir = file.split('/')[2];
      if (input.pending[dir] !== undefined) { continue; }
      push(`${file} 直接用了 __DSHM_BRIDGES__，必须改走 __DSHM_COMPAT__`);
    }
    // 插件写的能力名必须真在表里：拼错时 call 只会回 unknown，静默失效。
    for (const match of source.matchAll(/\bcompat\.(?:call|has|expect)\(\s*'([A-Za-z0-9_]+)'/g)) {
      if (!Object.prototype.hasOwnProperty.call(table, match[1])) {
        push(`${file} 调用了未登记的能力名「${match[1]}」（拼错只会得到 unknown）`);
      }
    }
  }
  const pendingDirs = Object.keys(input.pending);
  if (pendingDirs.length !== input.pendingCount) {
    push(`待迁移插件清单有 ${pendingDirs.length} 项，与声明的 ${input.pendingCount} 项不符（不得悄悄扩大）`);
  }

  // ④ 行为：用各自壳的 mock 桥跑真实垫片文本，与宿主模块对账
  for (const side of Object.keys(SHELLS)) {
    const text = input.shimText[side];
    if (text === undefined) { continue; }
    const compat = loadShim(text, mockBridges(input.shellList[side]));
    if (compat === undefined) {
      push(`${side} 壳的 PLUGIN_COMPAT_JS 执行后没有暴露 __DSHM_COMPAT__`);
      continue;
    }
    if (compat.version !== input.compatVersion) {
      push(`${side} 壳的兼容层版本 ${compat.version} 与宿主模块 ${input.compatVersion} 不一致`);
    }
    const report = compat.report();
    const seen = new Set();
    for (const name of report.available) { seen.add(name); }
    for (const item of report.degraded) { seen.add(item.name); }
    if (seen.size !== names.length) {
      push(`${side} 壳的垫片能力表有 ${seen.size} 项，宿主真源 ${names.length} 项（键集漂移）`);
    }
    for (const name of names) {
      const entry = table[name];
      const declared = compat.expect(name);
      if (declared === null || declared === undefined) {
        push(`${side} 壳的垫片缺能力 ${name}`);
        continue;
      }
      if (declared.bridge !== entry.bridge) {
        push(`${side} 壳的能力 ${name} 映射到 ${declared.bridge}，真源是 ${entry.bridge}`);
      }
      if (declared.minApi !== entry.minApi) {
        push(`${side} 壳的能力 ${name} minApi 为 ${declared.minApi}，真源是 ${entry.minApi}`);
      }
      if (declared.fallback !== entry.fallback) {
        push(`${side} 壳的能力 ${name} 降级文案与真源不一致`);
      }
      const shouldWork = input.shellList[side].has(entry.bridge);
      if (compat.has(name) !== shouldWork) {
        push(`${side} 壳的能力 ${name} 可用性判定错误（期望 ${shouldWork}）`);
      }
    }
  }

  return problems;
}

/** 行为断言：用一套已知桥对象验证 has / call / report 的契约（永不抛）。 */
function behaviour(input) {
  const problems = [];
  const text = input.shimText.entry;
  if (text === undefined) { return ['缺少 entry 垫片，无法做行为断言']; }
  const fallbackOf = (name) => input.table[name].fallback;

  const empty = loadShim(text, mockBridges([]));
  if (empty === undefined) { return ['垫片没有暴露 __DSHM_COMPAT__']; }
  if (empty.has('readAloud') !== false) { problems.push('空桥时 has(readAloud) 应为 false'); }
  const unknown = empty.call('definitelyNotACapability');
  if (unknown.ok !== false || unknown.reason !== 'unknown') {
    problems.push('未登记能力名必须返回 { ok:false, reason:unknown }');
  }
  const degraded = empty.call('readAloud');
  if (degraded.ok !== false || degraded.reason !== 'missing' ||
    degraded.fallback !== fallbackOf('readAloud')) {
    problems.push('缺桥时必须返回 missing 且带上真源的降级文案');
  }
  if (empty.report().available.length !== 0) { problems.push('空桥时 report().available 应为空'); }
  if (empty.report().degraded.length !== Object.keys(input.table).length) {
    problems.push('空桥时 report().degraded 应覆盖全部能力');
  }

  const bridges = mockBridges(input.shellList.entry);
  bridges.readAloud = (text0, extra) => 'read:' + text0 + ':' + extra;
  bridges.openExternal = () => { throw new Error('boom'); };
  const live = loadShim(text, bridges);
  const ok = live.call('readAloud', 'hello', 2);
  if (ok.ok !== true || ok.value !== 'read:hello:2') {
    problems.push('可用能力必须透传入参并返回 { ok:true, value }');
  }
  const thrown = live.call('openExternal', 'https://example.com');
  if (thrown.ok !== false || thrown.reason !== 'threw' || thrown.error !== 'boom' ||
    thrown.fallback !== fallbackOf('openExternal')) {
    problems.push('桥抛错时必须吞掉异常、返回 reason=threw + error + 降级文案');
  }
  if (thrown.reason === 'missing') {
    problems.push('调用抛错不能报成 missing（插件会误判成"这台设备没这个能力"）');
  }
  if (live.has('openExternal') !== true) { problems.push('桥存在时 has(openExternal) 应为 true'); }

  const gated = loadShim(
    text.replace(/^    readAloud: \['readAloud', 0,/m, "    readAloud: ['readAloud', 30,"),
    bridges, 20);
  const gatedResult = gated.call('readAloud', 'x');
  if (gatedResult.ok !== false || gatedResult.reason !== 'api-level') {
    problems.push('minApi 高于当前 API 时必须返回 { ok:false, reason:api-level }');
  }
  if (gated.has('readAloud') !== false) { problems.push('minApi 未满足时 has 应为 false'); }
  if (gated.call('shareText').ok !== true) {
    problems.push('minApi 为 0 的能力不应被 API 级别拦住');
  }

  return problems;
}

/**
 * 版本差异分支断言：`satisfies` 是"要不要提示豁免"的粗判，`engineIssue` 把它变成
 * 插件管理器能直接展示的结论（只判不写，写走上游豁免通道）。这里把边界钉死，
 * 避免为了"少提示一次"而放宽到漏判。
 */
function versionProblems(input) {
  const problems = [];
  const { satisfies, engineIssue } = input.module;
  const cases = [
    ['0.2.3-alpha.2+dshm.1', '^0.2.3', true],
    ['0.1.9', '^0.2.0', false],
    ['0.3.0', '~0.2.0', false],
    ['0.2.4', '~0.2.3', true],
    ['1.2.3', '>=1.2.0', true],
    ['1.1.9', '>=1.2.0', false],
    ['1.2.3', '1.2.3', true],
    ['1.2.4', '1.2.3', false],
    ['1.2.3', '*', true],
    ['1.2.3', 'some-tag', false]
  ];
  for (const [version, range, expected] of cases) {
    if (satisfies(version, range) !== expected) {
      problems.push(`satisfies('${version}', '${range}') 应为 ${expected}`);
    }
  }

  const noPeer = engineIssue({ name: 'p', version: '1.0.0' }, { version: '0.2.3' });
  if (noPeer.ok !== true || noPeer.needsExemption !== false) {
    problems.push('未声明 peer 的插件不应要求豁免');
  }
  const fits = engineIssue({ name: 'p', peerDependencies: { '@deepseek-ai/dsh': '^0.2.0' } }, { version: '0.2.3' });
  if (fits.ok !== true || fits.needsExemption !== false) {
    problems.push('peer 范围包含当前运行时却要求了豁免');
  }
  const stale = engineIssue({ name: 'dsh-x', peerDependencies: { '@deepseek-ai/dsh': '^0.1.0' } }, { version: '0.2.3' });
  if (stale.ok !== false || stale.needsExemption !== true || stale.token !== 'dsh-x@0.2.3') {
    problems.push('peer 范围不含当前运行时时必须给出 needsExemption 与 <包名>@<版本> token');
  }
  const unknown = engineIssue({ name: 'p' }, {});
  if (unknown.ok !== false || unknown.needsExemption !== false) {
    problems.push('运行版本未知时必须判"无法判定"，不得悄悄放行');
  }
  return problems;
}

/**
 * 尚未迁移到 `__DSHM_COMPAT__` 的自带插件。
 *
 * 每个键是插件目录名（与 `collectPlugins()` 的 `lib/client.js` / `src/client.src.js` 同级），
 * 值是待迁移原因。数量写死，防止清单被悄悄扩大；将来补齐一处就把对应键删掉并把 COUNT 同步 -1。
 *
 * 待迁移：
 *   · `dshm-host-switch`：活动主机标识三桥（platformActiveHost / platformActiveHostName /
 *     platformSetActiveHost）仍直摸 `__DSHM_BRIDGES__`；
 *   · `dshm-remote-pc-entry`：云同步状态/动作桥与 openUiStyleSwitch 残留少量直摸，其余能力已走适配层。
 */
const PLUGIN_MIGRATION_PENDING = {
  'dshm-host-switch': '活动主机标识三桥仍直摸原始桥，待迁 __DSHM_COMPAT__',
  'dshm-remote-pc-entry': '云同步状态/动作与 openUiStyleSwitch 残留直摸，待迁 __DSHM_COMPAT__'
};
const PLUGIN_MIGRATION_PENDING_COUNT = 2;

/** 插件浏览器半边的入口文件（lib 是产物，src 是源码，两个都要干净）。 */
function collectPlugins() {
  const out = {};
  const base = join(ROOT, 'hostcore', 'plugins');
  if (!existsSync(base)) { return out; }
  for (const dir of readdirSync(base)) {
    for (const rel of ['lib/client.js', 'src/client.src.js']) {
      const path = join(base, dir, rel);
      if (existsSync(path)) { out[`hostcore/plugins/${dir}/${rel}`] = readFileSync(path, 'utf8'); }
    }
  }
  return out;
}

function readApiLevelInjection(source) {
  const start = source.indexOf('function pluginCompatScript');
  if (start < 0) { return false; }
  const end = source.indexOf('\n}\n', start);
  const body = source.slice(start, end < 0 ? start + 400 : end);
  return body.includes('__DSHM_API_LEVEL__') && body.includes('deviceInfo.sdkApiVersion');
}

function collect() {
  const sources = Object.entries(SHELLS).map(([side, file]) => [side, readFileSync(join(ROOT, file), 'utf8')]);
  const byShell = fn => Object.fromEntries(sources.map(([side, src]) => [side, fn(src)]));
  return {
    shellList: byShell(readShell),
    shimText: byShell(readShim),
    registered: byShell(src => src.includes('script: pluginCompatScript()')),
    apiLevel: byShell(readApiLevelInjection),
    plugins: collectPlugins(),
    pending: PLUGIN_MIGRATION_PENDING,
    pendingCount: PLUGIN_MIGRATION_PENDING_COUNT
  };
}

function printTable(input) {
  console.log('# 能力矩阵（entry / phone / tablet = 该壳 methodList 是否登记该桥）');
  console.log('能力'.padEnd(26) + 'entry phone tablet');
  for (const name of Object.keys(input.table)) {
    const bridge = input.table[name].bridge;
    const mark = (side) => (input.shellList[side].has(bridge) ? '  R  ' : '  -  ');
    console.log(name.padEnd(26) + mark('entry') + mark('phone') + mark('tablet'));
  }
}

function printShim(input) {
  const text = input.shimText.entry;
  if (text === undefined) { console.error('环境受阻：entry 壳没有 PLUGIN_COMPAT_JS'); return 3; }
  console.log('const PLUGIN_COMPAT_JS: string = ' + BT + text + BT + ';');
  return 0;
}

/** 判定器自检：每个变异体都必须被判红。 */
function selfTest(input) {
  const base = {
    table: input.table,
    shimText: input.shimText,
    shellList: input.shellList,
    registered: input.registered,
    apiLevel: input.apiLevel,
    plugins: input.plugins,
    pending: input.pending,
    pendingCount: input.pendingCount,
    compatVersion: input.compatVersion
  };
  const problemsOf = (mutate) => judge(mutate(cloneState(base)));
  const mutations = [
    ['M1 只删一侧垫片里的一个能力', (state) => {
      state.shimText.entry = state.shimText.entry.replace(/^    readAloud: .*$/m, '');
      return state;
    }, '逐字节一致'],
    ['M2 三壳同步改高一个能力的 minApi', (state) => {
      state.shimText.entry = state.shimText.entry.replace(
        /^    shareText: \['shareText', 0,/m, "    shareText: ['shareText', 99,");
      state.shimText.tablet = state.shimText.entry;
      state.shimText.phone = state.shimText.phone.replace(
        /^    shareText: \['shareText', 0,/m, "    shareText: ['shareText', 99,");
      return state;
    }, 'minApi'],
    ['M3 三壳同步改掉一条降级文案', (state) => {
      const patched = (text) => text.replace(
        /^    readAloud: \['readAloud', 0, '.*'\],?$/m, "    readAloud: ['readAloud', 0, '别的说法'],");
      state.shimText.entry = patched(state.shimText.entry);
      state.shimText.phone = patched(state.shimText.phone);
      state.shimText.tablet = patched(state.shimText.tablet);
      return state;
    }, '降级文案'],
    ['M4 真源声明与实测壳归属不符', (state) => {
      state.table = { ...state.table, openWebPicker: { ...state.table.openWebPicker, shells: ['entry', 'phone'] } };
      return state;
    }, 'shells 声明'],
    ['M5 三壳同步把能力映射到另一个桥', (state) => {
      const patched = (text) => text.replace(/^    shareText: \['shareText'/m, "    shareText: ['readAloud'");
      state.shimText.entry = patched(state.shimText.entry);
      state.shimText.phone = patched(state.shimText.phone);
      state.shimText.tablet = patched(state.shimText.tablet);
      return state;
    }, '映射到'],
    ['M6 壳里新增桥面但没进能力表', (state) => {
      state.shellList.entry = new Set([...state.shellList.entry, 'brandNewBridge']);
      return state;
    }, '不在插件能力表'],
    ['M7 壳里没注册垫片（死代码）', (state) => { state.registered.phone = false; return state; }, '死代码'],
    ['M8 三壳同步漏掉一个能力（键集漂移）', (state) => {
      const patched = (text) => text.replace(/^    startPick: .*$/m, '');
      state.shimText.entry = patched(state.shimText.entry);
      state.shimText.phone = patched(state.shimText.phone);
      state.shimText.tablet = patched(state.shimText.tablet);
      return state;
    }, '缺能力 startPick'],
    ['M9 自带插件绕开适配层直接摸原始桥', (state) => {
      state.plugins = { ...state.plugins, 'hostcore/plugins/dshm-fake/lib/client.js': 'b = globalThis.__DSHM_BRIDGES__;' };
      return state;
    }, '必须改走 __DSHM_COMPAT__'],
    ['M10 壳注入时不写 API 级别', (state) => { state.apiLevel.phone = false; return state; }, '__DSHM_API_LEVEL__'],
    ['M11 偷偷扩大待迁移插件清单', (state) => {
      state.pending = { ...state.pending, 'dshm-fake': '想多留一个' };
      return state;
    }, '不得悄悄扩大'],
    ['M12 插件调用了表里没有的能力名', (state) => {
      state.plugins = { ...state.plugins, 'hostcore/plugins/dshm-fake/lib/client.js': "compat.call('readAlowd')" };
      return state;
    }, '未登记的能力名'],
    ['M13 平板未注册垫片', (state) => { state.registered.tablet = false; return state; }, '死代码']
  ];
  let passed = 0;
  for (const [label, mutate, expected] of mutations) {
    const problems = problemsOf(mutate);
    if (problems.length === 0) {
      console.error(`自检失败：${label} 没有判红`);
      return 1;
    }
    if (!problems.some((problem) => problem.includes(expected))) {
      console.error(`自检失败：${label} 判红了，但没有命中预期判据「${expected}」（实际：${problems[0]}）`);
      return 1;
    }
    passed += 1;
    console.log(`  · ${label} → 判红（命中「${expected}」）`);
  }
  const clean = problemsOf((state) => state);
  if (clean.length > 0) {
    console.error('自检失败：未变异的事实本身就没过判据：' + clean.join('；'));
    return 1;
  }
  console.log(`✅ 自检通过：${passed}/${mutations.length} 个变异体全部判红，未变异基线通过。`);
  return 0;
}

/** 变异体用的深拷贝：Set 必须保形（JSON 往返会把它拍成 {}）。 */
function cloneState(state) {
  return {
    table: JSON.parse(JSON.stringify(state.table)),
    compatVersion: state.compatVersion,
    shimText: { ...state.shimText },
    shellList: {
      entry: new Set(state.shellList.entry),
      phone: new Set(state.shellList.phone),
      tablet: new Set(state.shellList.tablet)
    },
    registered: { ...state.registered },
    apiLevel: { ...state.apiLevel },
    plugins: { ...state.plugins },
    pending: { ...state.pending },
    pendingCount: state.pendingCount
  };
}

async function main(argv) {
  for (const file of [SHELLS.entry, SHELLS.phone, COMPAT_MODULE]) {
    if (!existsSync(join(ROOT, file))) {
      console.error(`环境受阻：找不到 ${file}`);
      return 3;
    }
  }
  const module = await import(pathToFileURL(join(ROOT, COMPAT_MODULE)).href);
  const collected = collect();
  const input = {
    table: module.PLUGIN_BRIDGE_CAPABILITIES,
    compatVersion: module.COMPAT_VERSION,
    module,
    shimText: collected.shimText,
    shellList: collected.shellList,
    registered: collected.registered,
    apiLevel: collected.apiLevel,
    plugins: collected.plugins,
    pending: collected.pending,
    pendingCount: collected.pendingCount
  };

  if (argv.includes('--print')) { return printShim(input); }
  if (argv.includes('--table')) { printTable(input); }
  if (argv.includes('--self-test')) { return selfTest(input); }

  const problems = [...judge(input), ...behaviour(input), ...versionProblems(input)];
  const total = Object.keys(input.table).length;
  console.log(`插件能力兼容层：${total} 个能力 · entry 登记 ${collected.shellList.entry.size} · ` +
    `phone 登记 ${collected.shellList.phone.size} · tablet 登记 ${collected.shellList.tablet.size} · 兼容层版本 ${input.compatVersion}`);
  if (problems.length === 0) {
    console.log('✅ 通过：宿主能力表、三壳注入垫片、三壳桥面三者一致，行为断言全过。');
    return 0;
  }
  console.error('❌ 插件能力兼容层不一致：');
  for (const problem of problems) { console.error('  · ' + problem); }
  return 1;
}

process.exit(await main(process.argv.slice(2)));
