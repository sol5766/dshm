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
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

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

// The native tablet build compiles entry, so run its real bridge handler in both forms.
function replayEntry(source) {
  function open(form, category, options = {}) {
    const Page = runInNewContext(stripTypeScriptTypes('(class Page { ' + entryActionFunction(source) + ' })'), {
      readDeviceFacts: () => ({ form }), FormFactor: { TABLET: 'tablet' },
      deviceInfo: { sdkApiVersion: options.api ?? 26 },
      uiMaterial: { ImmersiveStyle: { THIN: 'thin', THICK: 'thick' },
        isImmersiveMaterialSupported: () => options.material !== false },
      immersiveMaterialOf: style => style, Placement: { TopLeft: 1, BottomLeft: 2 }
    });
    const page = Object.assign(new Page(), {
      desktopForced: form === 'desktop', startupMainWindow: true, webReady: true,
      desktopWebPicker: { isActive: () => false }, lastWebAreaWidth: 800, lastWebAreaHeight: 600,
      webActionMenuSerial: 0, desktopWebDocument: 1, launchUrl: 'http://127.0.0.1:80/',
      accountMenuItemIcon() {}, accountMenuAboutIcon() {}, accountMenuCompanionIcon() {},
      launchCompanion() {}, webActionMenuOpening() {},
      isWorkbenchMenuCaller: () => true, ...options
    });
    const ok = page.openWebActionMenu(1, 0.3, 0.4, category, options.rows ?? '0Item', true);
    assert.equal(ok, Boolean(page.webActionMenu));
    return page.webActionMenu;
  }
  const account = open('tablet', 'account');
  assert.equal(account?.material, 'thin', 'tablet product must reach the native account menu');
  assert.equal(account.items.at(-1).action, -1);
  for (const form of ['tablet', 'desktop']) {
    let selected = -1;
    const menu = open(form, 'account', {
      rows: '0设置\n0关于DSHM\n0登录\n0关于DSHM',
      selectWebActionMenuItem: (_serial, index) => { selected = index; }
    });
    // 上游 2026-12-22 在账号菜单末尾追加原生「语音伴随」入口，位于「关于DSHM」之前。
    assert.deepEqual(Array.from(menu.items, item => item.label), ['设置', '登录', '语音伴随', '关于DSHM']);
    menu.items[1].run();
    assert.equal(selected, 1);
    assert.equal(menu.items[selected].action, 2, 'native index must replay the original web row');
    const about = menu.items.at(-1);
    assert.equal(about.label, '关于DSHM', '关于DSHM 必须保持在账号菜单末尾');
    assert.equal(about.action, -1, 'About must never replay login');
    about.run();
    assert.equal(selected, 3, 'About must close the source web menu without replaying it');
    assert.equal(menu.items[selected].action, -1);
    assert.equal(menu.items.at(-2).label, '语音伴随');
    menu.items.at(-2).run();
    assert.equal(menu.items[selected].action, -1, '语音伴随 only launches CompanionAbility and closes the source web menu');
  }
  assert.equal(open('desktop', 'account')?.material, 'thick');
  for (const category of ['sidebar', 'navigation', 'context', 'action']) {
    assert.equal(open('tablet', category), undefined);
    assert.equal(open('desktop', category)?.material, 'thick');
  }
  assert.equal(open('phone', 'account'), undefined);
  for (const guard of [{ startupMainWindow: false }, { webReady: false }, { api: 25 }, { material: false },
    { lastWebAreaWidth: 0 }, { isWorkbenchMenuCaller: () => false }]) {
    assert.equal(open('tablet', 'account', guard), undefined);
  }
}

function judgeEntry(text) {
  const problems = [];
  const fn = entryActionFunction(text);
  try { replayEntry(text); } catch (error) { problems.push('entry: ' + error.message); }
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
// 上游门禁：entry（2in1）原有的 desktopForced 门槛不得被误改；兼容 HEAD 动作菜单守卫
// （(!this.desktopForced && !tabletAccount)）与上游账号菜单守卫（!this.desktopForced）两种写法。
if (!entry.includes('if (!this.desktopForced || !this.startupMainWindow || !this.webReady') &&
  !entry.includes('(!this.desktopForced && !tabletAccount) || !this.startupMainWindow || !this.webReady')) {
  problems.push('entry（2in1）原有的 desktopForced 门槛被误改');
}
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
  const entryNoGate = entry.replace('(!this.desktopForced && !tabletAccount) || ', '');
  const desktopOnly = entry.replace('(!this.desktopForced && !tabletAccount)', '!this.desktopForced');
  assert.notEqual(desktopOnly, entry);
  assert(judgeEntry(desktopOnly).length > 0, '未检出平板账号被 PC 门槛拦截');
  assert.notEqual(entryNoGate, entry);
  assert(judgeEntry(entryNoGate).length > 0, 'entry 门槛被改未被检出');
  const duplicate = entry.replace("if (category === 'account' && label === '关于DSHM') { return; }", '');
  assert.notEqual(duplicate, entry);
  assert(judgeEntry(duplicate).length > 0, '未检出重复的关于入口');
  const entryNoAbout = entry.replace("label: '关于DSHM',", "label: '',");
  assert.notEqual(entryNoAbout, entry);
  assert(judgeEntry(entryNoAbout).length > 0, 'entry 删掉关于DSHM 未被检出');
}

console.log('PASS account menu native gate: tablet no desktopForced block + readiness/material/About; entry tablet/PC category, material and caller isolation');
