#!/usr/bin/env node
/**
 * 门禁 R23-1（插件槽位门控 / hasThirdPartyBundles 收紧 / AddMenu 目录代号）：
 *
 * 1. `BundleActivationSlot` 必须按 `hasThirdPartyBundles()` 门控：零第三方贡献时
 *    不创建 `DesktopPluginManagerSlot`（不拉起整页 WebView、不空转 45s 探针）。
 * 2. `hasThirdPartyBundles()` 只统计**已启用且文件可用**的第三方包：
 *    `!row.official && row.enabled && row.availability !== 'missing'`；停用 / 缺失包不计入。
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
      const body = slice(helper, '{', ['}']);
      need(body !== undefined && body.includes('!row.official && row.enabled'),
        '✗ pane：hasThirdPartyBundles 未排除启用条件（停用第三方计入 → 空探针 45s）');
      need(body !== undefined && body.includes("row.availability !== 'missing'"),
        '✗ pane：hasThirdPartyBundles 未排除 availability === missing 的第三方包');
      need(body !== undefined && body.includes('this.bundles.some('),
        '✗ pane：hasThirdPartyBundles 未从 bundles 目录判定');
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
    need(countOf(addMenu, '.focusBox(desktopFocusBox()).focusOnTouch(false)') >= 3,
      '✗ addMenu：焦点环（split 两段按钮 + 弹层菜单行）回退');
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
    oldThirdParty.pane = oldThirdParty.pane.replace(
      `return this.bundles.some((row: DesktopPluginRow): boolean => !row.official && row.enabled &&
      row.availability !== 'missing');`,
      `return this.bundles.some((row: DesktopPluginRow): boolean => !row.official);`);
    expectFail('旧 hasThirdParty：停用 / 缺失第三方也计入', oldThirdParty);

    const noEnabled = clone();
    noEnabled.pane = rep(noEnabled.pane, '!row.official && row.enabled &&', '!row.official &&');
    expectFail('旧 hasThirdParty：停用第三方未排除', noEnabled);

    const noMissing = clone();
    noMissing.pane = rep(noMissing.pane, "row.availability !== 'missing'", 'true');
    expectFail('旧 hasThirdParty：缺失文件第三方未排除', noMissing);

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
    expectFail('R17/20 回退：AddMenu 焦点环丢失', noFocus);

    const noSplit = clone();
    noSplit.addMenu = rep(noSplit.addMenu, ".key('desktopPluginAddMore').id('desktopPluginAddMore')", '');
    expectFail('R17/20 回退：AddMenu split 右段锚点丢失', noSplit);

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧无门控 / 旧 hasThirdParty / 旧无 epoch / R17·20·21 回退）`);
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