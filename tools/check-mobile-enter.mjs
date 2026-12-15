#!/usr/bin/env node
/**
 * 门禁：移动端软键盘「换行 = 换行」（2026-11-12，两壳同源）。
 *
 * 【为什么要有这条】真机复报：换行键仍然触发发送。旧实现只认 `ev.key === 'Enter'`
 * 且必须命中 `[data-lexical-editor="true"]`；部分输入法只给 keyCode=13（key 为
 * Unidentified），焦点也可能落在 contenteditable 子节点 ⇒ 整段跳过。
 *
 * 【判据】
 *   ① 三种 Enter 形态都认（key / code / keyCode 13）；
 *   ② 会话输入判定允许 contenteditable / textarea 兜底，但仍以 composerSeat 为界；
 *   ③ 组字、修饰键、弹层三条保护仍在（不能被改回"无条件拦截"）；
 *   ④ 保留诊断计数（__DSHM_ENTER_STATS__）；
 *   ⑤ 物理键盘旁路（反馈 1010036）：蓝牙/外接键盘的 Enter 是「发送」语义，
 *      垫片必须先问 __DSHM_BRIDGES__.platformPhysicalKeyboard()，且原生侧
 *      真的提供这枚桥（bridges 对象 + methodList 都在）——缺任何一环，
 *      蓝牙键盘 Enter 都会被改成换行、发不出去。
 *
 * 用法：node tools/check-mobile-enter.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';

const SHELLS = ['entry/src/main/ets/pages/WebApp.ets', 'phone/src/main/ets/pages/WebApp.ets', 'tablet/src/main/ets/pages/WebApp.ets'];

export function judge(text, name) {
  const problems = [];
  const a = text.indexOf('const MOBILE_ENTER_SHIM_JS');
  if (a < 0) return [`${name}: 找不到 MOBILE_ENTER_SHIM_JS`];
  const b = text.indexOf('`;', a);
  const block = text.slice(a, b < 0 ? a + 8000 : b + 2);

  if (!block.includes("ev.keyCode !== 13")) problems.push(`${name}: 未接受 keyCode=13（部分输入法 key 为 Unidentified）`);
  if (!block.includes('isContentEditable === true')) problems.push(`${name}: 未提供 contenteditable 兜底`);
  if (!block.includes("el.tagName === 'TEXTAREA'")) problems.push(`${name}: 未提供 textarea 兜底`);
  if (!block.includes('composerSeat')) problems.push(`${name}: 丢失 composerSeat 边界（会误伤设置/终端输入）`);
  if (!block.includes('isComposing === true')) problems.push(`${name}: 丢失组字保护`);
  if (!block.includes('ev.shiftKey === true')) problems.push(`${name}: 丢失修饰键保护`);
  if (!block.includes('menuOpen(ev.target)')) problems.push(`${name}: 弹层判定没有排除焦点所在层`);
  if (!block.includes('__DSHM_ENTER_STATS__')) problems.push(`${name}: 缺少诊断计数`);
  /* ⑥ 禁止 customKeyboard（2026-12-07 真机定论）：ArkWeb 的键盘子系统物化
     customKeyboard 时没有组件创建作用域，**任何** @Builder（实例私有或顶层）都会
     `observeComponentCreation2 of undefined` ⇒ 未捕获 JS 错误 ⇒ 系统杀进程（点「新建终端」
     聚焦输入框必现）。回退为不接管键盘（与 12-05 三端 r24 一致），不得再引入。 */
  if (text.includes('onInterceptKeyboardAttach') || text.includes('customKeyboard')) {
    problems.push(`${name}: 又出现了 customKeyboard/onInterceptKeyboardAttach（ArkWeb 物化必崩）`);
  }

  /* ⑤ 物理键盘旁路（反馈 1010036）：垫片问桥 + 原生侧真的提供桥，两环都在才算数。 */
  if (!block.includes('platformPhysicalKeyboard() === true')) problems.push(`${name}: 垫片缺少物理键盘旁路（蓝牙键盘 Enter 会被改成换行）`);
  if (!text.includes("'platformPhysicalKeyboard': (): boolean => this.physicalKeyboard")) problems.push(`${name}: bridges 对象未提供 platformPhysicalKeyboard`);
  const methodList = /methodList:\s*\[([^\]]*)\]/.exec(text)?.[1] ?? '';
  if (!methodList.split(',').some(item => /^(['"])platformPhysicalKeyboard\1$/.test(item.trim()))) problems.push(`${name}: methodList 未登记 platformPhysicalKeyboard（javaScriptProxy 不暴露，垫片永远问不到）`);
  return problems;
}

const selfTest = process.argv.includes('--self-test');
const texts = SHELLS.map((f) => [f, readFileSync(f, 'utf8')]);
const base = texts.flatMap(([f, t]) => judge(t, f));

if (!selfTest) {
  if (base.length > 0) {
    console.error(`❌ 移动端换行接线不完整（${base.length} 处）：`);
    for (const p of base) console.error(`   · ${p}`);
    process.exit(1);
  }
  console.log('✅ 通过：三壳都接受 keyCode=13，composer 内有 contenteditable/textarea 兜底，组字/修饰键/弹层保护、物理键盘旁路（桥 + methodList）与诊断均在。');
  process.exit(0);
}

console.log('--self-test：变异体必须判红 --');
let failures = 0;
if (base.length !== 0) { failures++; console.error(`基线应为 0 处，实际 ${base.length}`); }
const arms = [
  ['去掉 keyCode 兜底', (t) => t.replace("ev.keyCode !== 13", 'false')],
  ['去掉 contenteditable 兜底', (t) => t.replace('isContentEditable === true', 'false')],
  ['去掉 composerSeat 边界', (t) => t.split('composerSeat').join('body')],
  ['去掉物理键盘旁路', (t) => t.replace('platformPhysicalKeyboard() === true', 'false')],
  ['去掉桥方法（bridges 对象）', (t) => t.replace("'platformPhysicalKeyboard': (): boolean => this.physicalKeyboard", "'platformPhysicalKeyboardRemoved': (): boolean => this.physicalKeyboard")],
  ['methodList 漏登记', (t) => t.replace(/(methodList:\s*\[[^\]]*)'platformPhysicalKeyboard'(,|\])/, '$1$2')],
];
for (const [name, mutate] of arms) {
  let changed = false;
  for (const [f, t] of texts) {
    const m = mutate(t);
    if (m === t) { failures++; console.error(`  ✗ ${name}：${f} 未命中变异锚点`); continue; }
    changed = true;
    const problems = judge(m, f);
    if (problems.length === 0) { failures++; console.error(`  ✗ ${name}：判据没判红`); }
    else console.log(`  ✓ ${name} ⇒ 判红（${problems[0]}）`);
  }
  if (!changed) { failures++; console.error(`  ✗ ${name}：变异未生效（锚点漂了）`); }
}
console.log(failures === 0 ? '✅ 自检通过' : `❌ 自检失败（${failures}）`);
process.exit(failures === 0 ? 0 : 1);
