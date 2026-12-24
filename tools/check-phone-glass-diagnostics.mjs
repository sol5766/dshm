#!/usr/bin/env node
/**
 * 门禁：手机壳玻璃诊断声明（phone/src/main/ets/pages/WebApp.ets ↔ tools/dshm-verify.mjs）。
 *
 * 【R22-4 修正误报】旧判据 `!shell.includes("'writeGlassDiag'")` 会命中手机壳
 * `PLUGIN_COMPAT_JS` 能力表里的降级说明行 `writeGlassDiag: ['writeGlassDiag', 0, ...]`。
 * 那行是插件兼容层的能力声明（缺该桥时按“不写诊断”降级），不是桥注册/暴露，也
 * 不是调用路径；且 `check-plugin-compat.mjs` 要求三壳 `PLUGIN_COMPAT_JS` 逐字节一致，
 * 不能删表项。新判据按**实际桥暴露面**判：
 *   ① 先从源码剔除 `PLUGIN_COMPAT_JS` 模板字面量（只这一处允许出现 writeGlassDiag）；
 *   ② 其余源码（含注释，保持旧判据“任何提及都算”的强度）不得出现 writeGlassDiag；
 *   ③ 注册 `__DSHM_BRIDGES__` 的 javaScriptProxy 必须存在，其 methodList 与整块不得含 writeGlassDiag；
 *   ④ `private bridges` 聚合体必须存在，且不得含 writeGlassDiag。
 * 原断言强度不降：旧判据能抓的真实暴露（methodList 登记 / bridges 实现 / 任何调用或注释）
 * 新判据全部抓；唯一放行的是三壳锁定的兼容表文本本身。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const BRIDGE_PROXY = /^[ \t]*\.javaScriptProxy\(\s*\{[^{}]*\}\s*\)/gm;
const METHOD_LIST = /methodList:\s*\[([^\]]*)\]/;
const BRIDGES_OBJECT = 'private bridges: Record<string, Function> = {';

function bridgeProxy(text) {
  return text.match(BRIDGE_PROXY)?.find(proxy => {
    return /\bobject:\s*this\.bridges\s*,/.test(proxy) && /\bname:\s*'__DSHM_BRIDGES__'\s*,/.test(proxy);
  }) ?? '';
}

/** 从花括号起点截取配平块（跳过字符串/模板与注释，防止注释里的花括号打断配平）。 */
function braceBlock(text, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i + 2);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === quote) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(openIndex, i + 1);
    }
    i += 1;
  }
  return null;
}

function bridgesObject(shell) {
  const at = shell.indexOf(BRIDGES_OBJECT);
  if (at < 0) return null;
  return braceBlock(shell, shell.indexOf('{', at));
}

/** 剔除 PLUGIN_COMPAT_JS 模板字面量；找不到/未闭合时返回 found:false（门禁判红，防锚点漂移后空跑）。 */
export function removeCompatTable(shell) {
  const marker = 'const PLUGIN_COMPAT_JS:';
  const start = shell.indexOf(marker);
  if (start < 0) return { found: false, text: shell };
  const open = shell.indexOf('`', start);
  if (open < 0) return { found: false, text: shell };
  let i = open + 1;
  for (; i < shell.length; i++) {
    if (shell[i] === '\\') { i += 1; continue; }
    if (shell[i] === '`') break;
  }
  if (i >= shell.length) return { found: false, text: shell };
  const text = shell.slice(0, start) + "const PLUGIN_COMPAT_JS: string = '';" + shell.slice(i + 1);
  return { found: true, text };
}

/** 纯判据：返回问题列表（空 = 通过）。自检与 check-phone-tools-r22 复用。 */
export function judgeGlassBridgeExposure(shell) {
  const problems = [];
  const compat = removeCompatTable(shell);
  if (!compat.found) {
    problems.push('找不到 PLUGIN_COMPAT_JS 模板字面量（无法区分兼容表文本与真实桥暴露面）');
  }
  const outside = compat.found ? compat.text : shell;
  if (outside.includes('writeGlassDiag')) {
    problems.push('实际桥暴露/调用路径出现 writeGlassDiag（只允许出现在三壳一致的 PLUGIN_COMPAT_JS 能力表文本里）');
  }
  const proxy = bridgeProxy(shell);
  if (proxy.length === 0) {
    problems.push('找不到注册 __DSHM_BRIDGES__ 的 javaScriptProxy（无法核对桥暴露面）');
  } else {
    const methodList = METHOD_LIST.exec(proxy);
    if (methodList === null) {
      problems.push('javaScriptProxy 缺少 methodList（无法核对桥暴露面）');
    } else {
      const names = Array.from(methodList[1].matchAll(/'([A-Za-z0-9_]+)'/g), (m) => m[1]);
      if (names.includes('writeGlassDiag')) {
        problems.push('javaScriptProxy methodList 暴露了 writeGlassDiag（手机壳不提供沉浸材质诊断）');
      }
    }
    if (proxy.includes('writeGlassDiag')) {
      problems.push('javaScriptProxy 注册块出现 writeGlassDiag（含注释位）');
    }
  }
  const bridges = bridgesObject(shell);
  if (bridges === null) {
    problems.push('找不到 private bridges 聚合体（无法核对桥实现）');
  } else if (bridges.includes('writeGlassDiag')) {
    problems.push('bridges 聚合体实现了 writeGlassDiag（手机壳不提供沉浸材质诊断）');
  }
  return problems;
}

export function check(shell, tool) {
  assert(!shell.includes('PHONE_GLASS_DIAGNOSTICS_JS'));
  const exposure = judgeGlassBridgeExposure(shell);
  assert(exposure.length === 0, `玻璃诊断桥暴露面判红：${exposure.join('；')}`);
  assert(!shell.includes('const GLASS_SKIN_JS'));
  assert(shell.includes('private glassCapabilityDeclared: boolean = false;'));
  /*
   * 【2026-12-03 稳健化】旧做法"从 aboutToAppear 截到第一条 4 空格缩进注释"会被方法体内
   * 前面的普通注释提前截断（11-30 起玻璃自检块之前已有注释）⇒ 抽不到自检块、调用数 0 假红。
   * 改为按块抽取：定位 diag-glass 调用，回溯最近的 `if (`，花括号配平截取守卫块。
   * 断言等价（声明只写一次），但对无关注释免疫。
   */
  assert(shell.includes('aboutToAppear(): void {'), 'appearance entry exists');
  const callAt = shell.indexOf("writeDiagMarkerPublic('diag-glass'");
  assert(callAt >= 0, 'native declaration at appearance');
  const guardAt = shell.lastIndexOf('if (', callAt);
  assert(guardAt >= 0, 'guard around glass declaration');
  let depth = 0;
  let endAt = -1;
  for (let i = shell.indexOf('{', guardAt); i < shell.length; i++) {
    if (shell[i] === '{') depth++;
    else if (shell[i] === '}') { depth--; if (depth === 0) { endAt = i + 1; break; } }
  }
  assert(endAt > guardAt, 'balanced guard block');
  const block = shell.slice(guardAt, endAt);
  const calls = [];
  const owner = { glassCapabilityDeclared: false,
    dirPickerBridge: { writeDiagMarkerPublic(name, detail) { calls.push([name, JSON.parse(detail)]); } } };
  const appear = vm.runInNewContext(`(function () { ${block} })`, {}, { timeout: 1000 });
  appear.call(owner);
  appear.call(owner);
  assert.deepEqual(calls, [['diag-glass', { module: 'phone', implemented: false,
    effective: false, reason: 'phone-shell-no-glass-skin', cssSupport: null }]]);
  const body = /function evaluateGlass\(root, glass\) \{[\s\S]*?\n\}/.exec(tool)?.[0];
  assert(body);
  /* HarmonyOS 的 files 根是 POSIX 绝对路径；Windows 主机上 path.resolve 会把 `/data/...`
     改写成盘符路径（反斜杠），使 dshm-verify 的 `/haps/(entry|phone)/files` 判据失效。
     这里用 posix.resolve 还原设备端语义（Linux 上与 resolve 行为一致）。 */
  const devicePath = { resolve: (p) => posix.resolve(p) };
  const evaluate = vm.runInNewContext(`(${body})`, devicePath, { timeout: 1000 });
  const declaration = calls[0][1];
  const entry = '/data/storage/el2/base/haps/entry/files';
  const phone = '/data/storage/el2/base/haps/phone/files';
  const valid = { support: true, effective: true, counts: { sidebar: 1 } };
  const cases = [
    [entry, null, 'fail', false],
    [entry, {}, 'fail', false],
    [entry, declaration, 'fail', false],
    [entry, valid, 'pass', true],
    [entry, { ...valid, support: false, effective: false }, 'pass', true],
    [phone, declaration, 'notapplicable', true],
    [phone, null, 'notapplicable', true],
    [phone, valid, 'notapplicable', true],
    ['/export/files', null, 'unknown', null],
    ['/export/files', valid, 'unknown', null],
    ['/export/files', declaration, 'notapplicable', true],
    ['/export/files', { ...declaration, module: 'other' }, 'unknown', null],
    ['/export/files', { ...declaration, cssSupport: true }, 'unknown', null],
    ['/some/phone/files', null, 'unknown', null]
  ];
  for (const [root, glass, status, ok] of cases) {
    const result = evaluate(root, glass);
    assert.equal(result.status, status);
    assert.equal(result.ok, ok);
    if (status === 'notapplicable') {
      assert.equal(result.effective, false);
      assert.equal(result.cssSupport, null);
    }
  }
  assert(tool.includes('const glassAssessment = evaluateGlass(root, glass);'));
  assert(tool.includes('glassAssessment,'));
  assert(tool.includes('c.ok === false'));
  assert(tool.includes('unknown.length > 0 ? 2 : 0'));
}

function runMain() {
  const source = readFileSync(new URL('../phone/src/main/ets/pages/WebApp.ets', import.meta.url), 'utf8');
  const verify = readFileSync(new URL('./dshm-verify.mjs', import.meta.url), 'utf8');
  check(source, verify);
  console.log('PASS production native declaration: once per component, no CSS probe or real writeGlassDiag bridge/call (PLUGIN_COMPAT_JS table text excluded); 14 module assessment cases');
  if (process.argv.includes('--self-test')) {
    const mutations = [
      [source.replace('if (!this.glassCapabilityDeclared)', 'if (true)'), verify],
      [source.replace('this.glassCapabilityDeclared = true;', ''), verify],
      [source.replace('"cssSupport":null', '"cssSupport":true'), verify],
      [source.replace('"effective":false', '"effective":true'), verify],
      [source.replace('phone-shell-no-glass-skin', 'rendered'), verify],
      [source, verify.replace("pathModule || (phoneDeclaration ? 'phone' : 'unknown')", "phoneDeclaration ? 'phone' : pathModule || 'unknown'")],
      [source, verify.replace("status: 'unknown', ok: null", "status: 'pass', ok: true")],
      [source, verify.replace("status: valid ? 'pass' : 'fail'", "status: 'pass'")],
      [source, verify.replace('cssSupport: null, reason:', 'cssSupport: true, reason:')],
      [source, verify.replace('unknown.length > 0 ? 2 : 0', '0')],
      /* R22-4 新增：真实桥暴露面变异必须判红 */
      [source.replace("methodList: ['startPick',", "methodList: ['writeGlassDiag', 'startPick',"), verify],
      [source.replace("'startPick': (id: string): string => this.dirPickerBridge.startPick(id),",
        "'startPick': (id: string): string => this.dirPickerBridge.startPick(id),\n    'writeGlassDiag': (detail: string): void => {},"), verify],
      [source.replace('if (!this.glassCapabilityDeclared) {',
        "try { globalThis.__DSHM_BRIDGES__.writeGlassDiag('x'); } catch (e) {}\n    if (!this.glassCapabilityDeclared) {"), verify],
      [source.replace('const PLUGIN_COMPAT_JS: string = ', 'const COMPAT_SHIM: string = '), verify]
    ];
    for (const [shell, tool] of mutations) {
      assert(shell !== source || tool !== verify, 'mutation applied');
      assert.throws(() => check(shell, tool), 'mutation rejected');
    }
    console.log(`PASS self-test: ${mutations.length} production mutations rejected`);
  }
}

const isDirect = process.argv[1] !== undefined
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirect) runMain();