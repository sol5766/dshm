// Merged gate (R69): entry/tablet diverge by design —
//  · entry: ArkUI native action menu (openWebActionMenu) + solid readable About card overlay;
//  · tablet: DSH native account menu (openWebAccountMenu) + system sheet ProjectAboutSheet;
//  · dshcompat WebAccountMenu shim (phone fallback) keeps main 1.2.0 interaction fixes.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const account = readFileSync('dshcompat/src/main/ets/WebAccountMenu.ets', 'utf8');
assert(account.includes('trigger.getBoundingClientRect()'));
assert(account.includes('last.after(item)'));
assert(account.includes('b.openProjectAbout()'));
assert(account.includes("label.textContent = '关于DSHM'"));
assert(account.includes('sourceIcon.cloneNode(true)') && account.includes('item.appendChild(icon)'));
assert(!account.includes("closest('.dshm-sbcol')"), '账号菜单兜底不得限定在 .dshm-sbcol 内（平板宽侧栏会漏）');
assert(account.includes('}, 90);'), '菜单等待帧数过短会把平板慢渲染漏掉');

const source = readFileSync('entry/src/main/ets/pages/WebApp.ets', 'utf8');
const panel = readFileSync('entry/src/main/ets/view/AboutPanel.ets', 'utf8').replace(/\r\n/g, '\n');
const theme = readFileSync('appstate/src/main/ets/ui/HarmonyTheme.ets', 'utf8');
function method(text, name, next) {
  const start = text.indexOf(`  private ${name}(`);
  const end = text.indexOf(next, start);
  assert(start >= 0 && end > start);
  return text.slice(start, end).replace(`private ${name}`, `function ${name}`)
    .replaceAll(': Array<MenuElement>', '').replaceAll(': void', '')
    .replaceAll(': MenuOptions | undefined', '').replaceAll(': MenuOptions', '');
}
function checkEntry(text, panelText, themeText = theme) {
  const fnStart = text.indexOf('  private openWebActionMenu(');
  assert(fnStart >= 0, '找不到 openWebActionMenu');
  const fnEnd = text.indexOf('  private webActionMenuOwned(', fnStart);
  assert(fnEnd > fnStart);
  const fn = text.slice(fnStart, fnEnd);
  assert(fn.includes("category === 'account' && readDeviceFacts().form === FormFactor.TABLET"));
  assert(fn.includes('(!this.desktopForced && !tabletAccount) || !this.startupMainWindow || !this.webReady'));
  assert(fn.includes('deviceInfo.sdkApiVersion < 26'));
  assert(fn.includes('uiMaterial.isImmersiveMaterialSupported()'));
  assert(fn.includes('ImmersiveStyle.THICK, false'));
  assert(fn.includes("category === 'account'"));
  assert(fn.includes("label: '关于DSHM'"));
  assert(fn.includes('action: -1'));
  assert(fn.includes('startIcon: this.accountMenuAboutIcon()'));
  const runMatch = /label: '关于DSHM',[\s\S]{0,260}?run: \(\): void => \{([\s\S]*?)\n\s*\}\s*\}\);/.exec(fn);
  assert(runMatch);
  const selections = [];
  const state = { aboutTab: 'oss', aboutOpen: false, selectWebActionMenuItem: (...args) => selections.push(args) };
  vm.runInNewContext('(function(serial, aboutIndex){' + runMatch[1] + '})').call(state, 7, 3);
  assert.deepEqual(selections, [[7, 3]]);
  assert.equal(state.aboutOpen, true);
  assert.equal(state.aboutTab, 'version');
  const close = /onClose: \(\): void => \{([\s\S]*?)\}/.exec(text.slice(text.indexOf('        AboutPanel({')));
  assert(close);
  const closeMethod = /private closeProjectAbout\(\): void \{([\s\S]*?)\n  \}/.exec(text);
  assert(closeMethod);
  let restored = false;
  const closedState = { aboutOpen: true, aboutTab: 'version', themeMode: 'light',
    restoreShellFocus() { restored = true; },
    closeProjectAbout: vm.runInNewContext('(function () {' + closeMethod[1] + '})') };
  vm.runInNewContext(`(function () {${close[1]}})`).call(closedState);
  assert.equal(closedState.aboutOpen, false);
  assert.equal(restored, true);
  assert.equal(closedState.themeMode, 'light');
  assert(text.includes("themeDark: this.themeMode === 'dark'"));
  assert(panelText.includes('@Prop @Watch(') && panelText.includes('@State private activeTab'));
  assert(panelText.includes("this.activeTab === 'version'"));
  assert(panelText.includes("this.activeTab = this.activeTab === 'version' ? 'oss' : 'version'"));
  assert(!/CustomDialog|window\.blur|\.onBlur\(/.test(panelText));
  assert(!/systemMaterial|dialogMaterial|immersiveMaterialOf|ImmersiveMaterial/.test(panelText),
    '关于面板禁用 systemMaterial（2026-12-08 真机实测过透，字不可读，已裁决回退实底卡）');
  assert(panelText.includes('.backgroundColor(Color.Transparent)'), '遮罩必须保持全透明');
  assert(panelText.includes('@Prop themeDark: boolean'), '面板必须有 themeDark 入参（深浅跟随应用外观）');
  assert(panelText.includes('.backgroundColor(HarmonyAppColor.surface(this.themeDark))'), '实底卡必须跟随应用外观');
  const palette = themeText.match(/export class HarmonyAppColor\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(palette, /static surface\(dark: boolean\): string\s*\{\s*return dark \? '#F71C1C1E' : '#F7FFFFFF';\s*\}/,
    '实底卡必须双套（浅 96% 白 / 深 96% 深灰）');
  assert(panelText.includes('.backdropBlur(12)'), '实底卡保留 backdropBlur(12) 轻透光');
}
checkEntry(source, panel);
console.log('PASS entry action menu: desktop gate/API fallback, THICK material, account About action (version/oss switchable) preserves theme; '
  + 'About panel solid readable card (material reverted) with app-appearance theming');

// ── tablet: main 1.2.0 native account menu + system sheet ProjectAboutSheet ──
function checkTablet(text, panel) {
  assert(!text.includes('this.DotsMenu()'));
  const start = text.indexOf('  private openWebAccountMenu(');
  const open = text.slice(start, text.indexOf('  private selectWebAccountMenuItem(', start));
  assert.match(open, /deviceInfo.sdkApiVersion < 26/);
  assert.match(open, /immersiveMaterialOf\(uiMaterial.ImmersiveStyle.THIN/);
  assert.match(open, /labels.map[\s\S]+items.push\(\{\s*label: '关于DSHM'/);
  assert(open.includes('startIcon: this.accountMenuItemIcon(label, index)'));
  assert(open.includes('startIcon: this.accountMenuAboutIcon()'));
  assert(!open.includes('SymbolGlyphModifier'), '账号菜单不能改用系统 symbol 图标');
  // 菜单项内容必须是组件实例成员上的 @Builder：全局 @Builder / 箭头内 UI DSL 会在真机丢 this 导致 JS 崩溃重启。
  assert(!text.includes('WebMenuItemContent'), 'MenuItem 不得调用全局 @Builder（会丢组件上下文）');
  assert(text.includes('struct WebContextMenuPanelView') && text.includes('@Builder\n  itemContent(item: WebContextMenuItem)'),
    '账号菜单缺少组件实例成员 @Builder');
  assert(text.includes('MenuItem(() => { this.itemContent(item) })'), 'MenuItem 未绑定组件实例 builder');
  assert(text.includes('Image(item.startIcon)') && text.includes('.width(14)') && text.includes('.height(14)'));
  assert(text.includes('.height(40)') && text.includes('.constraintSize({ minWidth: 124, maxWidth: 280 })')
    && text.includes('.padding({ left: 10, right: 10, top: 8, bottom: 8 })')
    && text.includes('.fontSize(14)') && text.includes('.lineHeight(22)')
    && !text.includes(".width('100%')\n    .alignItems(VerticalAlign.Center)"),
    '账号菜单项未对齐 DSH 原生 40 高度/8×10 内边距/14px 字体/124-280 宽度');
  for (const icon of ['settings', 'paperplane', 'logout', 'user']) {
    assert(open.includes(`dsh_account_${icon}_dark`) && open.includes(`dsh_account_${icon}_light`),
      '账号菜单缺少 DSH 原生图标 ' + icon);
  }
  assert(open.includes('dsh_account_info_dark') && open.includes('dsh_account_info_light'));
  assert(open.includes('placement: Placement.TopLeft'));
  assert(!open.includes('anchorPosition:'));
  assert(open.includes("id: 'dshm-account-anchor'"));
  assert(open.includes('systemMaterial: material'));

  // 只收起上游菜单，绝不能用最后一项的索引触发退出登录。
  const action = open.match(/label: '关于DSHM',[\s\S]{0,220}?run: \(\): void => \{([^}]+)\}/);
  assert(action);
  const selections = [];
  const state = { aboutOpen: false, selectWebAccountMenuItem: (...args) => selections.push(args) };
  vm.runInNewContext('(function(id){' + action[1] + '})').call(state, 42);
  assert.deepEqual(selections, [[42, -1]]);
  assert.equal(state.aboutOpen, true);
  assert.match(text, /\.bindSheet\(\$\$this.aboutOpen, this.ProjectAboutSheet\(\), \{[^}]*SheetType.CENTER[^}]*systemMaterial: dialogMaterial\(\)/);
  assert(text.includes('onClose: (): void => { this.aboutOpen = false; }'));
  assert(panel.includes("Text(this.showLicenses ? '开源组件声明' : '关于DSHM')"));
  assert(panel.includes("SymbolGlyph($r('sys.symbol.xmark'))"));
  assert(panel.includes(".accessibilityText('关闭')"));
  assert(panel.includes('this.onClose();'));
  assert(panel.includes('this.switchPage(true)') && panel.includes('this.switchPage(false)'));
  assert(panel.includes('this.appVersion') && panel.includes('this.upstreamRows'));
  assert(panel.includes('@Prop themeDark: boolean'));
  assert(text.includes("themeDark: this.themeMode === 'dark'"));
}
{
  const root = 'tablet/src/main/ets/';
  const text = readFileSync(root + 'pages/WebApp.ets', 'utf8');
  const tabletPanel = readFileSync(root + 'view/AboutPanel.ets', 'utf8');
  checkTablet(text, tabletPanel);
  const media = 'tablet/src/main/resources/base/media/';
  const official = { settings: 'M8 9.75012', paperplane: 'M4.74024 9.11029', user: 'cx="8" cy="4.5" r="2.75"', logout: 'M5.5 1.5H3', info: 'M8 7V11M8 4.5V5.5' };
  for (const [name, needle] of Object.entries(official)) {
    for (const mode of ['light', 'dark']) {
      const svg = readFileSync(media + `dsh_account_${name}_${mode}.svg`, 'utf8');
      assert(svg.includes(needle), `图标 ${name}/${mode} 未复用 DSH 原生路径`);
      assert(svg.includes('stroke-width="1"') && svg.includes('width="14" height="14"'));
    }
  }
  console.log('PASS tablet account menu anchor, About action isolation, system sheet, licenses and close');
}

// Exercise the actual ArkWeb item selection branch with no native menu renderer.
for (const mod of ['entry', 'tablet']) {
  const src = readFileSync(mod + '/src/main/ets/pages/WebApp.ets', 'utf8');
  const baseRes = JSON.parse(readFileSync(mod + '/src/main/resources/base/element/string.json', 'utf8')).string;
  const resMap = new Map(baseRes.map((item) => [item.name, item.value]));
  const at = src.indexOf('      if (link.length > 0)', src.indexOf('  private handleWebContextMenuShow('));
  const end = src.indexOf('      if (items.length === 0) {', at);
  assert(at >= 0 && end > at);
  let closed = 0;
  const render = vm.runInNewContext('(function(editable, selText, link, isImage, flags) {const items=[];' +
    src.slice(at, end).replaceAll(': void =>', ' =>').replaceAll('(e: Error)', '(e)') + 'return items.map(i => i.label).join(",");})', {
    $r: (name) => { const value = resMap.get(String(name).replace(/^app\.string\./, '')); assert.ok(value, 'missing resource ' + name); return value; },
    result: { closeContextMenu() { closed++; } },
    ContextMenuEditStateFlags: { CAN_CUT: 1, CAN_COPY: 2, CAN_PASTE: 4, CAN_SELECT_ALL: 8 }
  });
  // entry (R-series) keeps select-all available alongside copy/image/link items; tablet mirrors main 1.2.0 exactly.
  const suffix = mod === 'entry' ? ',全选' : '';
  assert.equal(render(false, '', '', false, 8), true);
  assert.equal(closed, 1);
  assert.equal(render(false, 'selection', '', false, 10), '复制' + suffix);
  assert.equal(render(false, '', 'https://example.org', false, 8), '打开链接,复制链接' + suffix);
  assert.equal(render(false, '', '', true, 8), '复制图片' + suffix);
  const editing = render(true, '', '', false, 15);
  assert.ok(editing.startsWith('剪切,复制,粘贴'), mod + ': editing menu lost cut/copy/paste: ' + editing);
  assert.ok(editing.endsWith('全选'), mod + ': editing menu lost select-all: ' + editing);
  assert.equal(closed, 1);
}
console.log('PASS blank space dismisses select-all; editing, copying, images and links retained');

if (process.argv.includes('--self-test')) {
  const mutants = [
    text => text.replace('ImmersiveStyle.THICK, false', 'ImmersiveStyle.THIN, false'),
    text => text.replace("label: '关于DSHM',", "label: '',"),
    text => text.replace('onClose: (): void => { this.closeProjectAbout(); }',
      "onClose: (): void => { this.closeProjectAbout(); this.themeMode = 'dark'; }")
  ];
  for (const mutate of mutants) {
    const changed = mutate(source);
    assert.notEqual(changed, source);
    assert.throws(() => checkEntry(changed, panel));
  }
  const panelMutants = [
    p => p.replace(/\n      \.backdropBlur\(12\)\n      \.border\(/, '\n      .border('),
    p => p.replace('HarmonyAppColor.surface(this.themeDark)', 'HarmonyAppColor.surface(false)'),
    p => p.replace('.backgroundColor(Color.Transparent)', ".backgroundColor('#4D000000')"),
    p => p.replace('@Prop themeDark: boolean = false;', '').concat('\n  .systemMaterial(undefined)\n')
  ];
  for (const color of ['#F71C1C1E', '#F7FFFFFF']) {
    const changed = theme.replaceAll(color, '#FFFFFFFF');
    assert.notEqual(changed, theme);
    assert.throws(() => checkEntry(source, panel, changed));
  }
  for (const mutate of panelMutants) {
    const changed = mutate(panel);
    assert.notEqual(changed, panel);
    assert.throws(() => checkEntry(source, changed));
  }
  const tabletText = readFileSync('tablet/src/main/ets/pages/WebApp.ets', 'utf8');
  const tabletPanel = readFileSync('tablet/src/main/ets/view/AboutPanel.ets', 'utf8');
  for (const [before, after] of [['Placement.TopLeft', 'Placement.BottomLeft'],
    ['this.selectWebAccountMenuItem(id, -1)', 'this.selectWebAccountMenuItem(id, 2)'],
    ['this.ProjectAboutSheet()', 'undefined'], ["label: '关于DSHM'", "label: ''"], ['MenuItem(() => { this.itemContent(item) })', 'MenuItem(() => {})'], ['.width(14)', '.width(24)'], ['.height(14)', '.height(24)'], ['.height(40)', '.height(20)'], ['.padding({ left: 10, right: 10, top: 8, bottom: 8 })', '']]) {
    assert.throws(() => checkTablet(tabletText.replaceAll(before, after), tabletPanel));
  }
  for (const value of ['sys.symbol.xmark', 'this.switchPage(true)', 'this.switchPage(false)', 'this.onClose();']) {
    assert.throws(() => checkTablet(tabletText, tabletPanel.replaceAll(value, '')));
  }
  console.log(`PASS self-test: ${mutants.length} entry native menu + ${panelMutants.length} about panel + 2 theme mutations + tablet account menu mutations rejected`);
}