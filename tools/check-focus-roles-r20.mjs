#!/usr/bin/env node
/**
 * 门禁 R20（第 20 批任务 C）：插件 split / 菜单语义 + 焦点环残留。
 *
 * 依据 R19-4 只读复核（20261218-r19-a11y-perf-audit/report.md Top #6/#7）：
 *   1. DesktopPluginAddMenu 的添加插件 split 缺 WebUI `PluginManagerPage.tsx:83`
 *      `.addGroup role="group" aria-label={t('addPlugin')}` 的组名语义；右箭头缺
 *      `aria-haspopup="menu"` / `aria-expanded={open}` 等价语义（`PluginManagerPage.tsx:93`）。
 *      ArkUI 无 GROUP role、也无 accessibilityHasPopup / accessibilityExpanded：
 *      容器沿用 DesktopFeedbackDialog 先例 `accessibilityGroup(false)`（不合并子按钮）+
 *      `accessibilityLevel('yes')` + `accessibilityText(addPlugin)`；右按钮保留
 *      `accessibilitySelected(this.open)` 并用 `accessibilityStateDescription` 朗读展开/收起
 *      （同 DesktopTimelinePriorityControl 先例），禁止写不存在的伪 API。
 *   2. 弹层行 `MenuRow`（DesktopPluginAddMenu.ets）焦点环：R20 原为 desktopFocusBox()；R400 起对齐 WebUI
 *      `:focus-visible` 行无 outline/蓝环，焦点仅用 focusRow → desktop_surface_hover 填充，焦点环改为
 *      `focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)`（关闭系统环但保留关闭触摸聚焦），
 *      回退 desktopFocusBox() 描边环、丢 focusOnTouch(false) 或丢焦点 wash 均判红。
 *   3. DesktopCordisControl 版本选择 Button 缺 focusBox/focusOnTouch(false)，chevron Image 未隐藏。
 *   4. DesktopPluginManagerSlot 失败卡重试 Button 缺 focusBox/focusOnTouch(false)。
 *
 * 只读源码；`--self-test` 对每个关键锚点做变异，旧缺 group / 缺展开态 / 缺 focusBox 等必须判红。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  addMenu: 'entry/src/main/ets/desktop/DesktopPluginAddMenu.ets',
  cordis: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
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

/** 纯函数：judge({ addMenu, cordis, slot }) → 问题列表。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // ── 1. AddPluginMenu split：组名语义 + 展开态/菜单语义 + 焦点环 ─────────────
  const addMenu = t.addMenu ?? '';
  need(addMenu.length > 0, '✗ 缺少文件：' + FILES.addMenu);
  if (addMenu.length > 0) {
    const build = slice(addMenu, 'build() {', []) ?? '';
    need(build.includes('Row({ space: 0 }) {'), '✗ add split：找不到 split 组容器 Row');
    // WebUI `.addGroup role="group" aria-label={t('addPlugin')}`：容器不合并子按钮。
    const rowTail = slice(build, '}.alignItems(VerticalAlign.Center)', []) ?? '';
    need(/\.accessibilityGroup\(false\)\.accessibilityLevel\('yes'\)\.accessibilityText\(\$r\('app\.string\.desktop_plugin_install_add'\)\)/.test(rowTail),
      '✗ add split：组容器缺 role=group 等价语义（accessibilityGroup(false) 不合并 + accessibilityLevel(yes) + accessibilityText(添加插件)）');
    need(!build.includes('.accessibilityGroup(true)'),
      '✗ add split：不得用 accessibilityGroup(true) 合并左右两段按钮（会丢独立焦点）');

    // 右箭头：aria-expanded 近似 + 展开/收起状态朗读；不得伪 API。
    const more = slice(build, ".key('desktopPluginAddMore')", ['.bindPopup(this.open']) ?? '';
    need(more.includes(".accessibilityText($r('app.string.desktop_plugin_add_method')).accessibilitySelected(this.open)"),
      '✗ add split：右箭头缺读屏文案/展开态（accessibilitySelected(this.open)）');
    need(/\.accessibilityStateDescription\(this\.open \?\s*\$r\('app\.string\.desktop_queue_expanded'\) :\s*\$r\('app\.string\.desktop_queue_collapsed'\)\)/.test(more),
      '✗ add split：右箭头缺展开/收起状态朗读（accessibilityStateDescription）');
    need(addMenu.includes('aria-haspopup') && addMenu.includes('accessibilityHasPopup'),
      '✗ add split：缺少 aria-haspopup 在当前 SDK 无对应 API 的注释证据');
    need(!/\.accessibility(?:HasPopup|Expanded)\(/.test(addMenu),
      '✗ add split：出现当前 SDK 不存在的 accessibilityHasPopup / accessibilityExpanded 伪 API');

    // 左右两段焦点环保留。
    const primary = slice(build, ".key('desktopPluginOpenInstall')", [".key('desktopPluginAddMore')"]) ?? '';
    need(primary.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ add split：左主钮缺 focusBox/focusOnTouch(false)');
    need(more.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ add split：右箭头钮缺 focusBox/focusOnTouch(false)');

    // 弹层行 MenuRow：R400 起对齐 WebUI `:focus-visible` 行无 outline/蓝环，焦点仅用 focusRow wash（desktop_surface_hover），
    // 焦点环以 0 宽 focusBox 关闭并保留 focusOnTouch(false)；不得回退 desktopFocusBox() 描边环，也不得丢失焦点 wash/读屏/点击。
    const menuRow = slice(addMenu, 'private MenuRow(', ['@Builder\n  private Popup()']) ?? '';
    need(menuRow.length > 0, '✗ add menu：找不到 MenuRow builder');
    need(menuRow.includes('.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)'),
      '✗ add menu：弹层行 MenuRow 缺 focusBox({ strokeWidth: LengthMetrics.vp(0) }) + focusOnTouch(false)（R400 去系统焦点环）');
    need(!menuRow.includes('desktopFocusBox('),
      '✗ add menu：弹层行 MenuRow 不得回退 desktopFocusBox() 描边焦点环（R400 行焦点仅用填充 wash）');
    need(addMenu.includes("import { LengthMetrics } from '@kit.ArkUI';"),
      '✗ add menu：LengthMetrics 须从 @kit.ArkUI 引入（MenuRow 0 描边 focusBox 依赖）');
    need(menuRow.includes('this.hoverRow === id || this.focusRow === id') &&
      menuRow.includes("$r('app.color.desktop_surface_hover')"),
      '✗ add menu：MenuRow 键盘焦点 wash（focusRow → desktop_surface_hover）回退');
    need(menuRow.includes('.accessibilityText(title).accessibilityDescription(this.actionDescription(creatorRow, this.creator))'),
      '✗ add menu：MenuRow 读屏文案回退');
    need(menuRow.includes('if (creatorRow) { this.create(); }') && menuRow.includes('this.install();'),
      '✗ add menu：MenuRow 点击动作回退');
  }

  // ── 2. Cordis 版本选择按钮：焦点环 + chevron 隐藏，保留 disabled/bindMenu ──
  const cordis = t.cordis ?? '';
  need(cordis.length > 0, '✗ 缺少文件：' + FILES.cordis);
  if (cordis.length > 0) {
    need(cordis.includes("import { desktopFocusBox } from './DesktopFocus';"),
      '✗ cordis：缺少 desktopFocusBox 导入');
    const version = slice(cordis, ".key('desktopCordisVersions-' + row.id)", ['.hoverEffect(HoverEffect.Auto)']) ?? '';
    need(version.length > 0, '✗ cordis：找不到版本选择按钮链');
    need(version.includes('.height(28).borderRadius(7)'), '✗ cordis：版本选择按钮 28 高 / 7px 圆角回退');
    need(version.includes('.enabled(!row.approval && !this.pending.has(row.id))'),
      '✗ cordis：版本选择按钮禁用条件回退');
    need(version.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ cordis：版本选择按钮缺 focusBox/focusOnTouch(false)');
    need(version.includes('.bindMenu(this.versionMenu(row), desktopMenuOptions(Placement.BottomLeft))'),
      '✗ cordis：版本选择按钮 bindMenu 回退');
    const versionStart = cordis.indexOf(".key('desktopCordisVersions-' + row.id)");
    const before = versionStart > 0 ? cordis.slice(Math.max(0, versionStart - 520), versionStart) : '';
    need(/Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline'\)\)\.width\(12\)\.height\(12\)\.supportSvg2\(true\)\s*\n\s*\.draggable\(false\)\.accessibilityLevel\('no'\)/.test(before),
      '✗ cordis：版本选择 chevron 图标未 draggable(false)/accessibilityLevel(no)');
    const action = slice(cordis, 'private Action(label: Resource', ['private Plugin(row: DesktopCordisRow) {']) ?? '';
    need((action.split('.focusBox(desktopFocusBox()).focusOnTouch(false)').length - 1) >= 2,
      '✗ cordis：动作钮（图标/文字两分支）焦点环保留回退');
  }

  // ── 3. PluginManagerSlot 失败卡重试按钮：焦点环 ──────────────────────────
  const slot = t.slot ?? '';
  need(slot.length > 0, '✗ 缺少文件：' + FILES.slot);
  if (slot.length > 0) {
    need(slot.includes("import { desktopFocusBox } from './DesktopFocus';"),
      '✗ slot：缺少 desktopFocusBox 导入');
    const retry = slice(slot, "Button($r('app.string.desktop_plugin_manager_slot_retry')", ['.hoverEffect(HoverEffect.Auto)']) ?? '';
    need(retry.length > 0, '✗ slot：找不到失败卡重试按钮');
    need(retry.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
      '✗ slot：重试按钮缺 focusBox/focusOnTouch(false)');
    need(retry.includes('.onClick((): void => { this.retry(); })'), '✗ slot：重试按钮点击动作回退');
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function main() {
  const sources = load();
  const problems = judge(sources);
  if (problems.length) {
    for (const p of problems) console.error(p);
    console.error(`判红 ${problems.length} 条。`);
    process.exit(1);
  }
  console.log('PASS focus-roles-r20（AddMenu split group/展开态语义 + MenuRow/Cordis 版本钮/Slot 重试钮焦点环）');
  if (process.argv.includes('--self-test')) selfTest(sources);
}

function selfTest(base) {
  const rep = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`self-test 变异锚点缺失：${from}`);
    return text.replace(from, to);
  };
  const mutations = [
    ['AddMenu split 缺 group 语义', 'addMenu',
      (t) => rep(t, "\n      .accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_install_add'))", ''),
      /group|分组/],
    ['AddMenu split 误用 accessibilityGroup(true) 合并子按钮', 'addMenu',
      (t) => rep(t, '.accessibilityGroup(false).accessibilityLevel(\'yes\')', '.accessibilityGroup(true).accessibilityLevel(\'yes\')'),
      /合并|accessibilityGroup\(false\)/],
    ['AddMenu 右箭头丢展开态 accessibilitySelected', 'addMenu',
      (t) => rep(t, ".accessibilityText($r('app.string.desktop_plugin_add_method')).accessibilitySelected(this.open)",
        ".accessibilityText($r('app.string.desktop_plugin_add_method'))"),
      /展开态|accessibilitySelected/],
    ['AddMenu 右箭头丢 stateDescription', 'addMenu',
      (t) => rep(t, "        .accessibilityStateDescription(this.open ?\n          $r('app.string.desktop_queue_expanded') : $r('app.string.desktop_queue_collapsed'))\n", ''),
      /stateDescription|展开/],
    ['AddMenu 出现伪 API accessibilityHasPopup', 'addMenu',
      (t) => rep(t, '        .onClick((): void => { this.toggle(); })', '        .accessibilityHasPopup(true)\n        .onClick((): void => { this.toggle(); })'),
      /伪 API|不存在/],
    ['AddMenu MenuRow 回退 desktopFocusBox 描边焦点环', 'addMenu',
      (t) => rep(t, "      .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)\n",
        "      .focusBox(desktopFocusBox()).focusOnTouch(false)\n"),
      /MenuRow.*(desktopFocusBox|描边焦点环)/],
    ['AddMenu MenuRow 丢 focusBox 0 描边', 'addMenu',
      (t) => rep(t, "      .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)\n", ''),
      /MenuRow.*focusBox|弹层行/],
    ['AddMenu MenuRow 丢 focusOnTouch(false)', 'addMenu',
      (t) => rep(t, "      .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)\n",
        "      .focusBox({ strokeWidth: LengthMetrics.vp(0) })\n"),
      /MenuRow.*focusBox|弹层行/],
    ['AddMenu MenuRow 丢 focusRow wash', 'addMenu',
      (t) => rep(t, ".backgroundColor((this.hoverRow === id || this.focusRow === id) && this.rowEnabled(creatorRow) ?",
        ".backgroundColor((this.hoverRow === id) && this.rowEnabled(creatorRow) ?"),
      /MenuRow.*wash|键盘焦点/],
    ['AddMenu MenuRow 丢 LengthMetrics 导入', 'addMenu',
      (t) => rep(t, "import { LengthMetrics } from '@kit.ArkUI';\n", ''),
      /MenuRow.*LengthMetrics|LengthMetrics/],
    ['AddMenu 右箭头缺 focusBox', 'addMenu',
      (t) => rep(t, "        .focusBox(desktopFocusBox()).focusOnTouch(false)\n        .accessibilityText($r('app.string.desktop_plugin_add_method'))",
        "        .accessibilityText($r('app.string.desktop_plugin_add_method'))"),
      /右箭头.*focusBox/],
    ['Cordis 版本选择缺 focusBox', 'cordis',
      (t) => rep(t, "          .enabled(!row.approval && !this.pending.has(row.id))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .bindMenu(this.versionMenu(row)",
        "          .enabled(!row.approval && !this.pending.has(row.id))\n          .bindMenu(this.versionMenu(row)"),
      /版本选择.*focusBox/],
    ['Cordis 版本 chevron 未隐藏', 'cordis',
      (t) => rep(t, "Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)\n                .draggable(false).accessibilityLevel('no')",
        "Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)"),
      /chevron/],
    ['Slot 重试按钮缺 focusBox', 'slot',
      (t) => rep(t, '          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.retry(); })',
        '          .onClick((): void => { this.retry(); })'),
      /重试按钮缺 focusBox|slot/],
    ['Slot 缺 desktopFocusBox 导入', 'slot',
      (t) => rep(t, "import { desktopFocusBox } from './DesktopFocus';\n", ''),
      /slot.*desktopFocusBox/],
  ];
  let missed = 0;
  for (const [name, key, mutate, expect] of mutations) {
    let changed;
    try {
      changed = mutate(base[key]);
    } catch (error) {
      console.error(`✗ 自检：${name} → ${error.message}`);
      missed += 1;
      continue;
    }
    if (changed === base[key]) {
      console.error(`✗ 自检：变异锚点未命中（${name}）`);
      missed += 1;
      continue;
    }
    const hit = judge({ ...base, [key]: changed }).some((p) => expect.test(p));
    if (!hit) { console.error(`✗ 自检：变异体未判红（${name} → ${expect}）`); missed += 1; }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();