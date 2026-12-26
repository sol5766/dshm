#!/usr/bin/env node
/**
 * 门禁 R23-1（插件槽位门控 / hasThirdPartyBundles 收紧 / AddMenu 目录代号）：
 *
 * 1. `BundleActivationSlot` 必须按 `hasThirdPartyBundles()` 门控：零第三方贡献时
 *    不创建 `DesktopPluginManagerSlot`（不拉起整页 WebView、不空转 45s 探针）。
 * 2. `hasThirdPartyBundles()` 只统计**已启用且文件可用**的第三方包：
 *    `!row.official && row.enabled && row.availability !== 'missing'`；停用 / 缺失包不计入。
 *    按 `bundles` 数组引用缓存结果：引用相同才复用，引用变化必须重算并写回新结果。
 * 3. `DesktopPluginAddMenu` 接收 Pane 的目录代号（`catalogEpoch`，来自 `slotPluginEpoch`），
 *    并透传给 `plugins.add.actions` 槽位的 `pluginEpoch`；保留 R20 optional / slotEnabled 与
 *    R17/20 split / 分组 / 焦点环。
 *
 * 不改现有 gate / gates.yml；用法：node tools/check-plugin-slot-gating-r23.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  addMenu: 'entry/src/main/ets/desktop/DesktopPluginAddMenu.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

function countOf(text, needle) {
  if (!needle) return 0;
  return text.split(needle).length - 1;
}

/** 从 text[openIndex] === '{' 开始按花括号配对截出完整函数体（含外层花括号）。 */
function braceBody(text, openIndex) {
  if (openIndex < 0 || text[openIndex] !== '{') return undefined;
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return text.slice(openIndex, i + 1);
    }
  }
  return undefined;
}

function squash(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/** 纯判定：t = { pane, addMenu }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  const addMenu = (t.addMenu ?? '').replace(/\r\n/g, '\n');
  need(pane.length > 0, '✗ 缺少 DesktopPluginsPane.ets');
  need(addMenu.length > 0, '✗ 缺少 DesktopPluginAddMenu.ets');

  // ── 1. hasThirdPartyBundles 收紧 ─────────────────────────────────────────
  {
    const helper = slice(pane, 'private hasThirdPartyBundles(): boolean {', ['private itemContributionScope']);
    need(helper !== undefined, '✗ pane：缺少 hasThirdPartyBundles()');
    if (helper !== undefined) {
      const body = braceBody(helper, helper.indexOf('{'));
      const flat = body === undefined ? '' : squash(body);
      need(flat.includes('!row.official && row.enabled'),
        '✗ pane：hasThirdPartyBundles 未排除启用条件（停用第三方计入 → 空探针 45s）');
      need(flat.includes("row.availability !== 'missing'"),
        '✗ pane：hasThirdPartyBundles 未排除 availability === missing 的第三方包');
      need(flat.includes('this.bundles.some('),
        '✗ pane：hasThirdPartyBundles 未从 bundles 目录判定');
      need(flat.includes("const found = this.bundles.some((row: DesktopPluginRow): boolean => !row.official && row.enabled && row.availability !== 'missing');"),
        '✗ pane：hasThirdPartyBundles 判定链回退（仅计 bundles 中非官方 / 已启用 / 非 missing 的第三方包）');
      // 缓存：只按 bundles 数组引用复用；引用变化后必须重算并写回新结果，避免永久复用旧布尔值。
      need(pane.includes('private thirdPartyScanSource: DesktopPluginRow[] | undefined = undefined;') &&
        pane.includes('private thirdPartyScanResult: boolean = false;'),
        '✗ pane：hasThirdPartyBundles 缺少缓存字段（thirdPartyScanSource / thirdPartyScanResult）');
      const cacheGuard = 'if (this.thirdPartyScanSource === this.bundles) { return this.thirdPartyScanResult; }';
      const guardAt = flat.indexOf(cacheGuard);
      const scanAt = flat.indexOf('this.bundles.some(');
      need(guardAt >= 0 && !flat.includes('if (this.thirdPartyScanSource !== this.bundles)') && guardAt < scanAt,
        '✗ pane：hasThirdPartyBundles 未以 bundles 引用相同作为缓存复用条件（目录变化仍复用旧结果）');
      need(flat.includes('this.thirdPartyScanSource = this.bundles;'),
        '✗ pane：hasThirdPartyBundles 未把本次 bundles 引用写入缓存（缓存无法随目录变化失效）');
      need(flat.includes('this.thirdPartyScanResult = found;') && flat.includes('return found;'),
        '✗ pane：hasThirdPartyBundles 未写回本次判定结果');
    }
  }

  // ── 2. BundleActivationSlot 门控 ─────────────────────────────────────────
  {
    const activation = slice(pane, 'private BundleActivationSlot() {', ['/** bundle 详情头的第三方贡献动作']);
    need(activation !== undefined, '✗ pane：找不到 BundleActivationSlot()');
    if (activation !== undefined) {
      need(activation.includes('this.slotActivationBundle.length > 0 && this.hasThirdPartyBundles()'),
        '✗ pane：BundleActivationSlot 未按 hasThirdPartyBundles 门控（零贡献仍常驻整页 WebView）');
      need(activation.includes('slot: DESKTOP_PLUGIN_MANAGER_SLOT_ACTIVATION') &&
        activation.includes("target: 'bundle:' + this.slotActivationBundle"),
        '✗ pane：BundleActivationSlot 的槽位 / 目标锚点回退');
      need(activation.includes('pluginEpoch: this.slotPluginEpoch'),
        '✗ pane：BundleActivationSlot 未透传 pluginEpoch');
      need(activation.includes('optional: true'),
        '✗ pane：BundleActivationSlot 丢失 optional（空槽会占位）');
    }
  }

  // ── 3. AddMenu 目录代号贯通 ───────────────────────────────────────────────
  {
    const call = slice(pane, 'DesktopPluginAddMenu({', ['this.WebCompatibilityAction()']);
    need(call !== undefined, '✗ pane：找不到 DesktopPluginAddMenu(...) 调用');
    if (call !== undefined) {
      need(call.includes('catalogEpoch: this.slotPluginEpoch'),
        '✗ pane：DesktopPluginAddMenu 未接收目录代号 slotPluginEpoch');
      need(call.includes('contributionsEnabled: this.hasThirdPartyBundles()'),
        '✗ pane：DesktopPluginAddMenu 丢失 contributionsEnabled 门控');
    }
    need(addMenu.includes('@Prop catalogEpoch: number = 0;'),
      '✗ addMenu：缺少 @Prop catalogEpoch（槽位不随目录变化重探）');
    const slot = slice(addMenu, 'slot: DESKTOP_PLUGIN_MANAGER_SLOT_ADD_ACTIONS', ['}.width(\'100%\')']);
    need(slot !== undefined, '✗ addMenu：找不到 plugins.add.actions 槽位调用');
    if (slot !== undefined) {
      need(slot.includes('pluginEpoch: this.catalogEpoch,'),
        '✗ addMenu：plugins.add.actions 槽位未透传 pluginEpoch');
      need(slot.includes('slotEnabled: this.contributionsEnabled'),
        '✗ addMenu：plugins.add.actions 丢失 slotEnabled 门控');
      need(slot.includes('optional: true'),
        '✗ addMenu：plugins.add.actions 丢失 optional');
    }
    // 保留 R17/20/21：split 两段、分组语义、焦点环、菜单行 hover。
    need(addMenu.includes(".key('desktopPluginOpenInstall').id('desktopPluginOpenInstall')"),
      '✗ addMenu：R17/20 split 左段锚点回退');
    need(addMenu.includes(".key('desktopPluginAddMore').id('desktopPluginAddMore')"),
      '✗ addMenu：R17/20 split 右段锚点回退');
    need(addMenu.includes(".accessibilityGroup(false).accessibilityLevel('yes')"),
      '✗ addMenu：R20 添加分组读屏语义回退');
    // R400/R411/R413：split 两段按钮各自保留 desktopFocusBox + focusOnTouch(false)；
    // 弹层菜单行去蓝环（strokeWidth 0）但必须保留 hover / 仅键盘模态的焦点填色。
    need(countOf(addMenu, '.focusBox(desktopFocusBox()).focusOnTouch(false)') === 2,
      '✗ addMenu：split 两段按钮应恰好各保留一处 desktopFocusBox + focusOnTouch(false)（共 2 处）');
    const splitLeft = slice(addMenu, ".key('desktopPluginOpenInstall')", [".key('desktopPluginAddMore')"]);
    need(splitLeft !== undefined, '✗ addMenu：找不到 split 左段按钮');
    if (splitLeft !== undefined) {
      need(countOf(splitLeft, '.focusBox(desktopFocusBox()).focusOnTouch(false)') === 1,
        '✗ addMenu：split 左段按钮丢失 desktopFocusBox 焦点环 + focusOnTouch(false)');
      need(!splitLeft.includes('strokeWidth: LengthMetrics.vp(0)'),
        '✗ addMenu：split 左段按钮焦点环被去掉（strokeWidth 0）');
    }
    const splitRight = slice(addMenu, ".key('desktopPluginAddMore')", ['.bindPopup(this.open,']);
    need(splitRight !== undefined, '✗ addMenu：找不到 split 右段按钮');
    if (splitRight !== undefined) {
      need(countOf(splitRight, '.focusBox(desktopFocusBox()).focusOnTouch(false)') === 1,
        '✗ addMenu：split 右段按钮丢失 desktopFocusBox 焦点环 + focusOnTouch(false)');
      need(!splitRight.includes('strokeWidth: LengthMetrics.vp(0)'),
        '✗ addMenu：split 右段按钮焦点环被去掉（strokeWidth 0）');
    }
    const menuRow = slice(addMenu, 'private MenuRow(', ['private popupWidth()']);
    need(menuRow !== undefined, '✗ addMenu：找不到 MenuRow 弹层行构建器');
    if (menuRow !== undefined) {
      need(countOf(menuRow, '.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)') === 1,
        '✗ addMenu：弹层菜单行必须使用 focusBox strokeWidth 0 + focusOnTouch(false)（无蓝环）');
      need(!menuRow.includes('desktopFocusBox()'),
        '✗ addMenu：弹层菜单行回退到 desktopFocusBox 焦点环（蓝环）');
      need(squash(menuRow).includes(
        "(this.hoverRow === id || this.focusRow === id) && this.rowEnabled(creatorRow) ? $r('app.color.desktop_surface_hover') : Color.Transparent"),
        '✗ addMenu：弹层菜单行丢失 hover / 键盘焦点 desktop_surface_hover 填色');
    }
    need(addMenu.includes('private noteKeyboardNavigation(): void {') &&
      squash(addMenu).includes("if (this.focusedRowKey !== '') { this.focusRow = this.focusedRowKey; }"),
      '✗ addMenu：弹层键盘模态入口回退（noteKeyboardNavigation 未补亮 focusRow）');
    need(addMenu.includes('if (this.keyboard) { this.focusRow = id; }'),
      '✗ addMenu：弹层行焦点填色回退（仅键盘模态点亮 focusRow）');
    need(addMenu.includes('.bindPopup(this.open,'),
      '✗ addMenu：弹层绑定回退');
  }

  return problems;
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) throw new Error('缺少前置文件：' + path);
    out[key] = readFileSync(path, 'utf8');
  }
  return out;
}

function main() {
  let files;
  try { files = readAll(); } catch (error) { console.error('❌ ' + error.message); process.exit(3); }
  const errors = judge(files);

  if (process.argv.includes('--self-test')) {
    const failures = [];
    let mutationCount = 0;
    if (errors.length > 0) failures.push(...errors);
    const clone = () => ({
      pane: files.pane.replace(/\r\n/g, '\n'),
      addMenu: files.addMenu.replace(/\r\n/g, '\n'),
    });
    const rep = (value, from, to) => value.split(from).join(to);
    const expectFail = (name, mutated) => {
      mutationCount++;
      const found = judge(mutated);
      if (found.length === 0) {
        failures.push(name);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };

    // 旧无门控：BundleActivationSlot 不按 hasThirdPartyBundles 收起
    const noActivationGate = clone();
    noActivationGate.pane = noActivationGate.pane.replace(
      'this.slotActivationBundle.length > 0 && this.hasThirdPartyBundles()',
      'this.slotActivationBundle.length > 0');
    expectFail('旧无门控：BundleActivationSlot 零贡献仍挂整页 WebView', noActivationGate);

    // 旧 hasThirdParty：只判 !official / 不计 enabled / 不计 missing
    const oldThirdParty = clone();
    oldThirdParty.pane = rep(oldThirdParty.pane,
      `const found = this.bundles.some((row: DesktopPluginRow): boolean => !row.official && row.enabled &&
      row.availability !== 'missing');`,
      `const found = this.bundles.some((row: DesktopPluginRow): boolean => !row.official);`);
    expectFail('旧 hasThirdParty：停用 / 缺失第三方也计入', oldThirdParty);

    const noEnabled = clone();
    noEnabled.pane = rep(noEnabled.pane, '!row.official && row.enabled &&', '!row.official &&');
    expectFail('旧 hasThirdParty：停用第三方未排除', noEnabled);

    const noMissing = clone();
    noMissing.pane = rep(noMissing.pane, "row.availability !== 'missing'", 'true');
    expectFail('旧 hasThirdParty：缺失文件第三方未排除', noMissing);

    const notFromBundles = clone();
    notFromBundles.pane = rep(notFromBundles.pane, 'this.bundles.some(', 'pluginRows.some(');
    expectFail('旧 hasThirdParty 未使用 bundles 目录判定', notFromBundles);

    // 缓存失效负例：引用判断 / 写回缺失 / 永久复用旧值
    const noCacheGuard = clone();
    noCacheGuard.pane = rep(noCacheGuard.pane,
      'if (this.thirdPartyScanSource === this.bundles) { return this.thirdPartyScanResult; }', '');
    expectFail('缓存回退：hasThirdPartyBundles 每次重算丢失引用缓存', noCacheGuard);

    const staleCacheGuard = clone();
    staleCacheGuard.pane = rep(staleCacheGuard.pane,
      'if (this.thirdPartyScanSource === this.bundles) { return this.thirdPartyScanResult; }',
      'if (this.thirdPartyScanSource !== undefined) { return this.thirdPartyScanResult; }');
    expectFail('缓存失效缺失：hasThirdPartyBundles 首次后永久复用旧布尔值', staleCacheGuard);

    const noSourceWrite = clone();
    noSourceWrite.pane = rep(noSourceWrite.pane, '    this.thirdPartyScanSource = this.bundles;\n', '');
    expectFail('缓存失效缺失：hasThirdPartyBundles 未记录 bundles 引用', noSourceWrite);

    const noResultWrite = clone();
    noResultWrite.pane = rep(noResultWrite.pane, '    this.thirdPartyScanResult = found;\n', '');
    expectFail('缓存回退：hasThirdPartyBundles 未写回判定结果', noResultWrite);

    // 旧无 epoch：AddMenu 缺 prop / Pane 未传 / 槽位未透传
    const noProp = clone();
    noProp.addMenu = rep(noProp.addMenu, '@Prop catalogEpoch: number = 0;', '');
    expectFail('旧无 epoch：DesktopPluginAddMenu 缺 catalogEpoch 属性', noProp);

    const noPass = clone();
    noPass.pane = rep(noPass.pane, 'catalogEpoch: this.slotPluginEpoch,', '');
    expectFail('旧无 epoch：Pane 未把 slotPluginEpoch 传入 AddMenu', noPass);

    const noSlotPass = clone();
    noSlotPass.addMenu = rep(noSlotPass.addMenu, 'pluginEpoch: this.catalogEpoch,', '');
    expectFail('旧无 epoch：AddMenu 槽位未透传 pluginEpoch', noSlotPass);

    // 既有门控 / 回归保留
    const noSlotEnabled = clone();
    noSlotEnabled.addMenu = rep(noSlotEnabled.addMenu, 'slotEnabled: this.contributionsEnabled,', '');
    expectFail('门控回退：AddMenu 丢失 slotEnabled', noSlotEnabled);

    const noOptional = clone();
    noOptional.addMenu = rep(noOptional.addMenu, `pluginEpoch: this.catalogEpoch,
            compact: true,
            slotEnabled: this.contributionsEnabled,
            optional: true,`, `pluginEpoch: this.catalogEpoch,
            compact: true,
            slotEnabled: this.contributionsEnabled,`);
    expectFail('R20 回退：AddMenu 槽位丢失 optional', noOptional);

    const noFocus = clone();
    noFocus.addMenu = rep(noFocus.addMenu, '.focusBox(desktopFocusBox()).focusOnTouch(false)', '');
    expectFail('R17/20 回退：AddMenu split 焦点环全部丢失', noFocus);

    const noLeftRing = clone();
    noLeftRing.addMenu = rep(noLeftRing.addMenu,
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n        .accessibilityText($r('app.string.desktop_plugin_install_add'))",
      ".accessibilityText($r('app.string.desktop_plugin_install_add'))");
    expectFail('R411/R413 回退：split 左段按钮 desktopFocusBox 焦点环丢失', noLeftRing);

    const noRightRing = clone();
    noRightRing.addMenu = rep(noRightRing.addMenu,
      ".focusBox(desktopFocusBox()).focusOnTouch(false)\n        .accessibilityText($r('app.string.desktop_plugin_add_method'))",
      ".accessibilityText($r('app.string.desktop_plugin_add_method'))");
    expectFail('R411/R413 回退：split 右段按钮 desktopFocusBox 焦点环丢失', noRightRing);

    const popupBlueRing = clone();
    popupBlueRing.addMenu = rep(popupBlueRing.addMenu,
      '.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)',
      '.focusBox(desktopFocusBox()).focusOnTouch(false)');
    expectFail('R400/R411/R413 回退：弹层菜单行回退为 desktopFocusBox 蓝环', popupBlueRing);

    const popupNoKeyboardFill = clone();
    popupNoKeyboardFill.addMenu = rep(popupNoKeyboardFill.addMenu,
      '(this.hoverRow === id || this.focusRow === id) && this.rowEnabled(creatorRow)',
      'this.hoverRow === id && this.rowEnabled(creatorRow)');
    expectFail('R400 回退：弹层菜单行丢失键盘焦点填色', popupNoKeyboardFill);

    const noSplit = clone();
    noSplit.addMenu = rep(noSplit.addMenu, ".key('desktopPluginAddMore').id('desktopPluginAddMore')", '');
    expectFail('R17/20 回退：AddMenu split 右段锚点丢失', noSplit);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧无门控 / 旧 hasThirdParty / 缓存失效 / 旧无 epoch / R17·20·21 回退 / R400·411·413 焦点环与键盘填色回退）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ 插件槽位门控 / hasThirdPartyBundles / AddMenu epoch ${errors.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ 插件槽位门控（BundleActivationSlot）+ hasThirdPartyBundles 收紧 + AddMenu catalogEpoch 透传（R17/R20/R21 保留）均通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-plugin-slot-gating-r23.mjs')) { main(); }
