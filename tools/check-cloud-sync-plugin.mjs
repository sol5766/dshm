#!/usr/bin/env node
/**
 * 门禁：云同步暂未开放，设置分区只展示“开发中，后续开放”，三端桥必须阻断实际动作。
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PLUGIN = join(ROOT, 'hostcore', 'plugins', 'dshm-cloud-sync', 'lib', 'client.js');
const SRC = join(ROOT, 'hostcore', 'plugins', 'dshm-cloud-sync', 'src', 'client.src.js');
const SHELLS = [
  'entry/src/main/ets/pages/WebApp.ets',
  'tablet/src/main/ets/pages/WebApp.ets',
  'phone/src/main/ets/pages/WebApp.ets',
];
const TEXT = '云同步功能开发中，后续开放';
const selfTest = process.argv.includes('--self-test');

/* 渲染期间也挂载兼容层，防止入口重新读取账号状态。 */
const requireHost = createRequire(import.meta.url);
const { createPluginCompat } = requireHost('../hostcore/app/dshm-plugin-compat.js');
function installCompat() {
  const build = () => createPluginCompat(globalThis.__DSHM_BRIDGES__, { shell: 'entry', onWarn: () => {} });
  globalThis.__DSHM_COMPAT__ = {
    version: 2,
    has: (name) => build().has(name),
    call: (name, ...args) => build().call(name, ...args),
    report: () => build().report(),
    expect: (name) => null,
  };
}

let passed = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { passed += 1; return true; }
  failures.push(name);
  console.log(`  FAIL  ${name}${detail ? `（${detail}）` : ''}`);
  return false;
}

function createElement(type, props, ...children) {
  return { type, props: props ?? {}, children: children.flat(Infinity) };
}
function flatten(node) {
  if (node === null || node === undefined || node === false || node === true) return null;
  if (typeof node === 'string' || typeof node === 'number') return node;
  if (Array.isArray(node)) return node.map(flatten).filter((n) => n !== null);
  if (typeof node === 'object' && typeof node.type === 'function') {
    const kids = node.children.length > 0 ? node.children : undefined;
    return flatten(node.type({ ...node.props, ...(kids ? { children: kids } : {}) }));
  }
  const p = node?.props ?? {};
  const kids = Array.isArray(node.children) && node.children.length > 0
    ? node.children : (p.children !== undefined ? [].concat(p.children) : []);
  return { tag: String(node.type), props: p, children: kids.map(flatten).filter((n) => n !== null) };
}
function textOf(node) {
  const flat = flatten(node);
  if (flat === null) return '';
  if (typeof flat === 'string') return flat;
  if (Array.isArray(flat)) return flat.map(textOf).join(' ');
  return flat.children.map(textOf).join(' ');
}
function clickablesOf(node) {
  const out = [];
  const walk = (n) => {
    if (n === null || n === undefined) return;
    if (Array.isArray(n)) { for (const x of n) walk(x); return; }
    if (typeof n === 'string') return;
    const p = n.props ?? {};
    if (n.tag === 'button' && typeof p.onClick === 'function') out.push(p);
    if (p.role === 'switch' && typeof p.onClick === 'function') out.push(p);
    for (const c of n.children) walk(c);
  };
  walk(flatten(node));
  return out;
}

function loadPlugin(lang) {
  const entries = [];
  const bridgeCalls = [];
  const noop = () => {};
  const ReactStub = {
    createElement,
    useState: (init) => [typeof init === 'function' ? init() : init, noop],
    useEffect: noop,
  };
  const registry = [];
  const windowObj = { __ModuleLoader__: { load: (m) => registry.push(m) } };
  const documentObj = {
    createElement: () => ({ dataset: {}, appendChild: noop, textContent: '' }),
    head: { appendChild: noop },
    querySelector: () => null,
  };
  const bridge = {
    cloudSyncState: () => { bridgeCalls.push('state'); return '{}'; },
    cloudSyncAction: (action) => { bridgeCalls.push('action:' + action); return '{"ok":true}'; },
  };
  globalThis.__DSHM_BRIDGES__ = bridge;
  installCompat();
  new Function('window', 'document', 'React', readFileSync(PLUGIN, 'utf8'))(windowObj, documentObj, ReactStub);
  const loaded = registry[0];
  const mod = loaded.factory((id) => {
    if (id === 'react') return ReactStub;
    throw new Error('未预期的 require：' + id);
  });
  const ctx = {
    effect: (fn) => { const off = fn(); return typeof off === 'function' ? off : noop; },
    locale: lang ? {
      register(_namespace, dictionaries) { this.dict = dictionaries[lang]; },
      bind() { return key => this.dict[key]; },
    } : undefined,
    slots: {
      inject: (name, fn) => name === 'settings.section' ? fn() : undefined,
      register: (options, Component) => { entries.push({ ...options, Component }); return noop; },
    },
  };
  mod.apply(ctx);
  return { mod, entries, bridgeCalls };
}

function checkPlugin(label, lang) {
  const { mod, entries, bridgeCalls } = loadPlugin(lang);
  ok(`${label}导出 apply`, typeof mod.apply === 'function');
  ok(`${label}inject 含 slots`, Array.isArray(mod.inject) && mod.inject.includes('slots'));
  const mine = entries.filter((e) => e.name === 'settings.section' && e.id === 'dshm-cloud-sync');
  if (!ok(`${label}注册 settings.section`, mine.length === 1, `命中 ${mine.length}`)) return;
  ok(`${label}分区标签仍为云同步`, mine[0].label() === (lang === 'en' ? 'Cloud Sync' : '云同步'), String(mine[0].label()));
  const node = { type: mine[0].Component, props: { close() {}, renderSlot: () => [], t: (k) => k }, children: [] };
  const text = textOf(node);
  ok(`${label}展示开发中后续开放文案`, text.includes(lang === 'en' ? 'Cloud sync is in development' : TEXT), text.slice(0, 120));
  ok(`${label}不提供任何开关/按钮`, clickablesOf(node).length === 0, String(clickablesOf(node).length));
  ok(`${label}不读取云同步状态桥`, bridgeCalls.length === 0, bridgeCalls.join(','));
  const src = readFileSync(SRC, 'utf8');
  ok(`${label}源码不再声明云同步动作入口`,
    !src.includes('cloudSyncState') && !src.includes('cloudSyncAction') && !src.includes('上传本机数据') && !src.includes('登录华为账号'));
}

function shellProblems(text, label) {
  const problems = [];
  const state = /private cloudSyncStateJson\(\): string \{([\s\S]*?)\n  \}/.exec(text);
  if (!state || !state[1].includes(TEXT) || !state[1].includes('"disabled":true')) {
    problems.push(`${label} cloudSyncStateJson 未返回禁用状态`);
  }
  const action = /private cloudSyncAction\([^\n]*\): string \{([\s\S]*?)\n  \}/.exec(text);
  if (!action || !action[1].includes(TEXT) || !action[1].includes("ok: false")) {
    problems.push(`${label} cloudSyncAction 未阻断动作`);
  }
  if (text.includes('private openCloudSyncPanel(): string {')) {
    const open = /private openCloudSyncPanel\(\): string \{([\s\S]*?)\n  \}/.exec(text);
    if (!open || !open[1].includes("return 'disabled'")) problems.push(`${label} openCloudSyncPanel 未禁用`);
  }
  const appear = /aboutToAppear\(\): void \{([\s\S]*?)\n  \}/.exec(text);
  if (!appear || appear[1].includes('this.attachSyncRoot();')) {
    problems.push(`${label} 启动时仍触发云同步账号挂载`);
  }
  return problems;
}

const savedBridge = globalThis.__DSHM_BRIDGES__;
const savedCompat = globalThis.__DSHM_COMPAT__;
try {
  checkPlugin('插件:');
  checkPlugin('英文:', 'en');
} finally {
  globalThis.__DSHM_BRIDGES__ = savedBridge;
  globalThis.__DSHM_COMPAT__ = savedCompat;
}
for (const rel of SHELLS) {
  for (const problem of shellProblems(readFileSync(join(ROOT, rel), 'utf8'), rel.split('/')[0])) {
    ok(problem, false);
  }
  ok(`${rel.split('/')[0]} 云同步壳桥禁用检查`, shellProblems(readFileSync(join(ROOT, rel), 'utf8'), rel.split('/')[0]).length === 0);
}

if (failures.length > 0) {
  console.error('\n❌ 云同步禁用门禁失败：' + failures.length + ' 处（通过 ' + passed + '）');
  process.exit(1);
}
console.log('✅ 通过：' + passed + ' 条判据（云同步仅展示开发中文案，三端桥和启动恢复均已禁用）');

if (selfTest) {
  const mutants = [
    ['恢复错误文案', () => readFileSync(SRC, 'utf8').replace(TEXT, '登录华为账号')],
    ['恢复状态桥调用', () => readFileSync(SRC, 'utf8') + '\nbridge.cloudSyncState();'],
  ];
  let failed = 0;
  for (const [name, mutate] of mutants) {
    const text = mutate();
    const all = text.includes(TEXT) && !text.includes('cloudSyncState') && !text.includes('登录华为账号');
    if (all) { console.error('  ✗ 变异体未判红：' + name); failed += 1; }
    else console.log('  ✓ 变异体判红：' + name);
  }
  for (const [name, replacement] of [
    ['恢复状态桥', (s) => s.replace(/private cloudSyncStateJson\(\): string \{[\s\S]*?\n  \}/, 'private cloudSyncStateJson(): string {\n    return encodeCloudState();\n  }')],
    ['恢复启动账号挂载', (s) => s.replace('aboutToAppear(): void {', 'aboutToAppear(): void { this.attachSyncRoot();')],
  ]) {
    const source = readFileSync(join(ROOT, SHELLS[0]), 'utf8');
    const mutated = replacement(source);
    const red = shellProblems(mutated, 'entry').length > 0;
    console.log((red ? '  ✓ 变异体判红：' : '  ✗ 变异体未判红：') + name);
    if (!red) failed += 1;
  }
  if (failed > 0) {
    console.error('❌ 自检失败');
    process.exit(1);
  }
  console.log('✅ 自检通过');
}
