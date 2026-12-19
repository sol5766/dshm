#!/usr/bin/env node
/**
 * 门禁：平板档账号菜单必须能进入原生沉浸菜单，不能被 desktopForced 误拦。
 *
 * 2026-12-19 真机：补上 SIDEBAR_SHIM_JS 的局部 bridges() 后 dshm-sbcol 恢复，Web fallback
 * 已能追加「关于DSHM」，但菜单仍无系统材质、diag-webmenu 无 account native 记录。
 * 根因是 tablet 的 openWebAccountMenu() 第一道条件仍是 !this.desktopForced，而
 * readDeviceFacts().desktopForced 仅在 form=desktop 为真，平板恒为 false。平板应和
 * entry 一样走原生 Menu（THIN 沉浸材质），仅按窗口/页面就绪、视口锚点、API/材质能力决定；
 * 材质不可用时函数返回 false，由 Web 垫片 addAbout 降级，不影响粘贴等其它桥。
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const TABLET = 'tablet/src/main/ets/pages/WebApp.ets';
const ENTRY = 'entry/src/main/ets/pages/WebApp.ets';

function openFunction(text) {
  const start = text.indexOf('  private openWebAccountMenu(');
  assert(start >= 0, '找不到 openWebAccountMenu');
  const end = text.indexOf('  /**', start + 10);
  assert(end > start);
  return text.slice(start, end);
}

function entryActionFunction(text) {
  const start = text.indexOf('  private openWebActionMenu(');
  assert(start >= 0, '找不到 entry openWebActionMenu');
  const end = text.indexOf('  private webActionMenuOwned(', start);
  assert(end > start);
  return text.slice(start, end);
}

function judgeEntry(text) {
  const problems = [];
  const fn = entryActionFunction(text);
  if (!fn.includes('if (!this.desktopForced || !this.startupMainWindow || !this.webReady')) {
    problems.push('entry openWebActionMenu 原有的 desktopForced/就绪门槛被误改');
  }
  if (!fn.includes("category === 'account'") || !fn.includes("label: '关于DSHM'")) {
    problems.push('entry openWebActionMenu 缺少账号菜单末尾的关于DSHM 入口');
  }
  if (!fn.includes('action: -1')) {
    problems.push('entry 关于菜单项未隔离为 action: -1（可能误触发登录/退出）');
  }
  return problems;
}

function judgeTablet(text) {
  const problems = [];
  const fn = openFunction(text);
  if (!/import\s*\{[^}]*\bACCOUNT_MENU_SHIM_JS\b[^}]*\}\s*from 'dshcompat'/.test(text) ||
    !text.includes("{ script: ACCOUNT_MENU_SHIM_JS, scriptRules: ['*'] }")) {
    problems.push('tablet 缺少账号菜单垫片导入或注入');
  }
  if (/!\s*this\.desktopForced/.test(fn)) problems.push('tablet openWebAccountMenu 仍被 !this.desktopForced 拦截（平板 form=tablet 时恒为 false）');
  if (!fn.includes('if (!this.startupMainWindow || !this.webReady')) problems.push('tablet openWebAccountMenu 缺少窗口/页面就绪门槛');
  for (const needle of ['deviceInfo.sdkApiVersion < 26', 'uiMaterial.isImmersiveMaterialSupported()',
    'immersiveMaterialOf(uiMaterial.ImmersiveStyle.THIN, false)', "label: '关于DSHM'", 'systemMaterial: material']) {
    if (!fn.includes(needle)) problems.push('tablet openWebAccountMenu 缺少关键路径：' + needle);
  }
  return problems;
}

const tablet = readFileSync(TABLET, 'utf8');
const entry = readFileSync(ENTRY, 'utf8');

const problems = judgeTablet(tablet);
problems.push(...judgeEntry(entry));
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}

if (process.argv.includes('--self-test')) {
  if (!judgeTablet(tablet.replace('script: ACCOUNT_MENU_SHIM_JS', 'script: OTHER')).length) {
    throw new Error('未检出账号菜单垫片丢失');
  }
  const withOldGate = tablet.replace("    if (!this.startupMainWindow || !this.webReady || this.webAccountMenu !== undefined ||",
    "    if (!this.desktopForced || !this.startupMainWindow || !this.webReady || this.webAccountMenu !== undefined ||");
  assert.notEqual(withOldGate, tablet, '加回 desktopForced 门槛的变异没有生效');
  assert(judgeTablet(withOldGate).length > 0, '加回 desktopForced 门槛未被检出');
  const noAbout = tablet.replace("label: '关于DSHM',", "label: '',");
  assert.notEqual(noAbout, tablet);
  assert(judgeTablet(noAbout).length > 0, '删掉关于DSHM 未被检出');
  const noMaterial = tablet.replace('systemMaterial: material,', '');
  assert.notEqual(noMaterial, tablet);
  assert(judgeTablet(noMaterial).length > 0, '删掉系统材质未被检出');
  const entryNoGate = entry.replaceAll('if (!this.desktopForced || !this.startupMainWindow || !this.webReady || this.webActionMenu !== undefined ||', 'if (!this.startupMainWindow || !this.webReady || this.webActionMenu !== undefined ||');
  assert.notEqual(entryNoGate, entry);
  assert(judgeEntry(entryNoGate).length > 0, 'entry 门槛被改未被检出');
  const entryNoAbout = entry.replace("label: '关于DSHM',", "label: '',");
  assert.notEqual(entryNoAbout, entry);
  assert(judgeEntry(entryNoAbout).length > 0, 'entry 删掉关于DSHM 未被检出');
}

console.log('PASS account menu native gate: tablet no desktopForced block + readiness/material/About; entry action menu keeps gate/About isolation');
