#!/usr/bin/env node
/**
 * 门禁：触摸按压高亮去除（2026-12-09，三壳同源）。
 *
 * 【为什么要有这条】用户手机复报：点按任意按钮，ArkWeb 内核（Blink）在被点
 * 元素背后涂默认 tap highlight（半透明灰矩形）；鼠标点击不触发——与 Web 开发
 * 里「鼠标没事、手指一点就一块高亮」同一机制。官方前端面向桌面 Electron，
 * 没写 -webkit-tap-highlight-color ⇒ 端侧吃到内核默认值。修法是 documentStart
 * 垫片注入一条继承性 CSS（html 上 transparent !important），本门禁钉死：
 *   ① 三壳都有声明且登记进注入清单（漏登记 = 永不注入，症状是「修复静默消失」）；
 *   ② 规则必须 transparent + !important（官方样式晚于垫片注入、:root 特异度更高，
 *      缺 !important 会被压回默认值）；
 *   ③ head 为空时挂 documentElement 兜底 + DOMContentLoaded 幂等补挂
 *      （documentStart 时 head 可能为空，同 COMPOSER_PIN_SHIM_JS 头注）；
 *   ④ globalThis 守卫防重复安装；
 *   ⑤ 只去平台伪影，不得动官方 :active 按压反馈 / 长按菜单 / 文本选择；
 *   ⑥ 三壳 cooked 模板逐字节一致（防漂移纪律，同 check-dual-shell-parity）；
 *   ⑦ 行为级：cooked 模板进 VM，断言挂载位置 / 幂等 / 丢失补挂。
 *
 * 用法：node tools/check-tap-highlight.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const SHELLS = ['entry/src/main/ets/pages/WebApp.ets', 'phone/src/main/ets/pages/WebApp.ets', 'tablet/src/main/ets/pages/WebApp.ets'];
const MARK = 'const TAP_HIGHLIGHT_SHIM_JS: string = `';
const STYLE_ID = 'dshm-tap-highlight-style';
const RULE = 'html{-webkit-tap-highlight-color:transparent !important}';

export function extract(src) {
  const at = src.indexOf(MARK);
  const from = at + MARK.length;
  const tick = at < 0 ? -1 : src.indexOf('`', from);
  return tick < 0 ? { code: '', closed: false }
    : { code: src.slice(from, tick), closed: src[tick + 1] === '\n' };
}

export function judge(text, name) {
  const problems = [];
  const a = text.indexOf(MARK);
  if (a < 0) return [`${name}: 找不到 TAP_HIGHLIGHT_SHIM_JS`];
  if (!text.includes('{ script: TAP_HIGHLIGHT_SHIM_JS, scriptRules')) problems.push(`${name}: 垫片未登记进注入清单（永不注入）`);
  const { code, closed } = extract(text);
  if (!closed) problems.push(`${name}: 模板未闭合`);
  if (!code.includes(RULE)) problems.push(`${name}: 规则必须是 ${RULE}（transparent + !important 缺一不可）`);
  if (!code.includes('if (globalThis.__DSHM_TAP_HL__) { return; }')) problems.push(`${name}: 丢失 globalThis 守卫（重复安装会累积监听器）`);
  if (!code.includes('document.head || document.documentElement')) problems.push(`${name}: 丢失 head 为空时的 documentElement 兜底`);
  if (!code.includes("addEventListener('DOMContentLoaded'")) problems.push(`${name}: 丢失 DOMContentLoaded 幂等补挂`);
  if (!code.includes(STYLE_ID)) problems.push(`${name}: 样式 id 必须是 ${STYLE_ID}（验收信号）`);
  if (!code.includes('host.appendChild(style)')) problems.push(`${name}: 样式没有真的挂载`);
  /* ⑤ 只去平台伪影：官方 :active 是设计语义；长按菜单与文本选择是项目自建能力。 */
  if (code.includes(':active')) problems.push(`${name}: 不得覆盖官方 :active 按压反馈`);
  if (code.includes('touch-callout') || code.includes('user-select')) problems.push(`${name}: 不得动长按菜单 / 文本选择`);
  return problems;
}

/* ---- 行为级：最小 DOM 桩 + cooked 模板 ---- */
function makeDoc(withHead) {
  const listeners = {};
  const mkEl = (tag) => ({ tagName: tag, id: '', textContent: '', children: [], appendChild(c) { this.children.push(c); } });
  const docEl = mkEl('html');
  const hd = withHead ? mkEl('head') : null;
  if (hd) docEl.children.push(hd);
  const collect = (el) => [el, ...el.children.flatMap(collect)];
  return {
    documentElement: docEl, head: hd,
    getElementById: (id) => collect(docEl).find(e => e.id === id) ?? null,
    createElement: mkEl,
    addEventListener: (ev, fn) => { (listeners[ev] ??= []).push(fn); },
    fire: (ev) => (listeners[ev] ?? []).forEach(fn => fn()),
  };
}

export function behavior(code) {
  const problems = [];
  const need = (cond, label) => { if (!cond) problems.push(label); };
  const run = (doc, ctx) => runInNewContext(code, ctx ?? { document: doc }, { timeout: 1000 });
  /* head 为空（documentStart 早期）→ 挂 documentElement，规则文本正确 */
  let doc = makeDoc(false);
  run(doc);
  let style = doc.getElementById(STYLE_ID);
  need(style && doc.documentElement.children.includes(style), 'B1 head 缺失时未挂到 documentElement');
  need(style?.textContent === RULE, 'B2 挂载的规则文本不是 ' + RULE);
  /* head 存在 → 挂 head */
  doc = makeDoc(true);
  run(doc);
  style = doc.getElementById(STYLE_ID);
  need(style && doc.head.children.includes(style), 'B3 head 存在时未挂到 head');
  /* 同一文档重复执行：globalThis 守卫 + getElementById 幂等，不重复挂 */
  doc = makeDoc(true);
  const ctx = { document: doc };
  run(doc, ctx);
  run(doc, ctx);
  need(doc.head.children.filter(c => c.id === STYLE_ID).length === 1, 'B4 重复执行挂了多份样式');
  /* 样式被早期结构变动移除 → DOMContentLoaded 幂等补挂 */
  doc = makeDoc(false);
  run(doc);
  doc.documentElement.children = doc.documentElement.children.filter(c => c.id !== STYLE_ID);
  doc.fire('DOMContentLoaded');
  need(doc.getElementById(STYLE_ID) !== null, 'B5 DOMContentLoaded 未补挂丢失的样式');
  return problems;
}

const selfTest = process.argv.includes('--self-test');
const texts = SHELLS.map((f) => [f, readFileSync(f, 'utf8')]);
const cooked = texts.map(([f, t]) => [f, runInNewContext('`' + extract(t).code + '`', {}, { timeout: 1000 })]);
const base = [
  ...texts.flatMap(([f, t]) => judge(t, f)),
  ...cooked.flatMap(([f, c]) => behavior(c).map(p => `${f}: ${p}`)),
];
/* ⑥ 三壳一致 */
if (new Set(cooked.map(([, c]) => c)).size !== 1) base.push('三壳 TAP_HIGHLIGHT_SHIM_JS 模板漂移（必须逐字节一致）');

if (!selfTest) {
  if (base.length > 0) {
    console.error(`❌ 触摸按压高亮去除接线不完整（${base.length} 处）：`);
    for (const p of base) console.error(`   · ${p}`);
    process.exit(1);
  }
  console.log('✅ 通过：三壳声明 + 注入登记 + transparent !important + head 兜底 + 幂等守卫 + DOMContentLoaded 补挂，行为级 5 断言与三壳一致性全过。');
  process.exit(0);
}

console.log('--self-test：变异体必须判红 --');
let failures = 0;
if (base.length !== 0) { failures++; console.error(`基线应为 0 处，实际 ${base.length}`); }
const arms = [
  ['漏登记注入清单', (t) => t.replace('{ script: TAP_HIGHLIGHT_SHIM_JS, scriptRules', '{ script: TAP_HIGHLIGHT_X, scriptRules')],
  ['去掉 !important', (t) => t.replace(RULE, 'html{-webkit-tap-highlight-color:transparent}')],
  ['改成半透明（高亮回来了）', (t) => t.replace('transparent !important', 'rgba(0,0,0,0.2) !important')],
  /* 锚点带 `var host = ` 前缀：entry/tablet 的其它垫片（:2091）有同样子串，裸锚点会变异错位置。 */
  ['去掉 documentElement 兜底', (t) => t.replace('var host = document.head || document.documentElement;', 'var host = document.head;')],
  ['去掉 globalThis 守卫', (t) => t.replace('if (globalThis.__DSHM_TAP_HL__) { return; }', '')],
  ['去掉 DOMContentLoaded 补挂', (t) => t.replace("document.addEventListener('DOMContentLoaded', function () { ensureStyle(); });", '')],
  ['样式不挂载', (t) => t.replace('host.appendChild(style);', '')],
  ['覆盖官方 :active', (t) => t.replace(RULE, RULE + 'button:active{background:transparent}')],
];
for (const [name, mutate] of arms) {
  let changed = false;
  for (const [f, t] of texts) {
    const m = mutate(t);
    if (m === t) continue;
    changed = true;
    const problems = judge(m, f);
    if (problems.length === 0) { failures++; console.error(`  ✗ ${name}：判据没判红`); }
    else console.log(`  ✓ ${name} ⇒ 判红（${problems[0]}）`);
  }
  if (!changed) { failures++; console.error(`  ✗ ${name}：变异未生效（锚点漂了）`); }
}
/* 三壳漂移变异：只改 phone 一侧的规则文本 */
{
  const drift = texts.map(([f, t]) => [f, f.startsWith('phone/') ? t.replace(RULE, 'html{-webkit-tap-highlight-color:rgba(0,0,0,0)}') : t]);
  const cs = drift.map(([, t]) => runInNewContext('`' + extract(t).code + '`', {}, { timeout: 1000 }));
  if (new Set(cs).size === 1) { failures++; console.error('  ✗ 三壳漂移：判据没判红'); }
  else console.log('  ✓ 三壳漂移 ⇒ 判红');
}
console.log(failures === 0 ? '✅ 自检通过' : `❌ 自检失败（${failures}）`);
process.exit(failures === 0 ? 0 : 1);
