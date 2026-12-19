#!/usr/bin/env node
/**
 * 门禁：SIDEBAR_SHIM_JS 的局部 bridges() 必须在自己的 IIFE 里声明。
 *
 * 背景（2026-12-19 真机）：平板档 applyTabletCompact() 调用了 bridges()，但唯一的
 * function bridges() 定义在另一个垫片 OPEN_LINK_SHIM_JS 的闭包里。SIDEBAR_SHIM_JS
 * 的 tick() 首轮执行到 platformViewWidth 读取即抛 ReferenceError，被 tick 的 catch
 * 吞掉，后面的 tagLayout() 永远不执行——dshm-sbcol 没挂上，账号菜单垫片因此提前
 * return，原生沉浸菜单与「关于DSHM」都不出现。
 *
 * 现有 check-sidebar-shim-css 只收注入的 CSS，运行时异常被吞也能绿；这里补一条
 * 直接守这个作用域契约：entry/tablet 的 SIDEBAR_SHIM_JS 体内必须有局部 bridges
 * 函数并从 __DSHM_BRIDGES__ 安全取桥；phone 没有 tablet 分支不受影响，但也检查
 * 如果调用就必须声明。`--self-test` 的两种变异（删声明 / 换成未注册全局名）必须判红。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const SHIM = 'SIDEBAR_SHIM_JS';
const SHELLS = ['entry', 'tablet', 'phone'];

function extract(source) {
  const head = 'const ' + SHIM + ': string = `';
  const at = source.indexOf(head);
  if (at < 0) throw new Error('找不到 ' + SHIM);
  const start = at + head.length;
  let out = '';
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') { out += ch + (source[i + 1] || ''); i += 1; continue; }
    if (ch === '`') return out;
    out += ch;
  }
  throw new Error(SHIM + ' 模板字面量未闭合');
}

function judge(shell, body) {
  const problems = [];
  const stripped = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const uses = /\bbridges\s*\(/.test(stripped);
  const declarations = (stripped.match(/\bfunction\s+bridges\s*\(/g) || []).length;
  if (uses && declarations !== 1) problems.push(shell + ': bridges() 被调用但局部声明数量为 ' + declarations);
  if (uses) {
    const helper = /function\s+bridges\s*\(\)\s*\{([\s\S]*?)\n\s*\}/.exec(stripped);
    if (helper === null) problems.push(shell + ': 找不到局部 bridges() 的函数体');
    else {
      if (!helper[1].includes('globalThis.__DSHM_BRIDGES__')) problems.push(shell + ': 局部 bridges 未读取 __DSHM_BRIDGES__');
      if (!helper[1].includes('return b === undefined ? null : b;')) problems.push(shell + ': 局部 bridges 未对未就绪桥返回 null');
    }
  }
  if (shell !== 'phone' && !uses) problems.push(shell + ': 应有 tablet 分支的 bridges() 调用');
  return problems;
}

const sources = {};
for (const shell of SHELLS) sources[shell] = extract(readFileSync(shell + '/src/main/ets/pages/WebApp.ets', 'utf8'));
for (const shell of SHELLS) {
  const problems = judge(shell, sources[shell]);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}

if (process.argv.includes('--self-test')) {
  for (const shell of ['entry', 'tablet']) {
    const base = sources[shell];
    const noDecl = base.replace(/\n\s*function bridges\(\) \{[\s\S]*?\n\s*\}/, '');
    assert.notEqual(noDecl, base, '删局部 bridges 声明变异没有生效');
    assert(judge(shell, noDecl).length > 0, '删局部 bridges 声明未被检出：' + shell);
    const wrongBridge = base.replace('var b = globalThis.__DSHM_BRIDGES__;', 'var b = globalThis.__DSHM_WRONGBRIDGE__;');
    assert.notEqual(wrongBridge, base);
    assert(judge(shell, wrongBridge).length > 0, '读取错误全局桥未被检出：' + shell);
  }
  const noNull = sources.tablet.replace('return b === undefined ? null : b;', 'return b;');
  assert.notEqual(noNull, sources.tablet);
  assert(judge('tablet', noNull).length > 0, '未就绪桥不降级为 null 未被检出');
}

console.log('PASS sidebar shim: local bridges() declared in every SIDEBAR_SHIM_JS IIFE (entry/tablet/phone)');
