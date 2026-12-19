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

function check(text, panel) {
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
for (const shell of ['entry', 'tablet']) {
  const root = shell + '/src/main/ets/';
  const text = readFileSync(root + 'pages/WebApp.ets', 'utf8');
  const panel = readFileSync(root + 'view/AboutPanel.ets', 'utf8');
  check(text, panel);
  const media = shell + '/src/main/resources/base/media/';
  const official = { settings: 'M8 9.75012', paperplane: 'M4.74024 9.11029', user: 'cx="8" cy="4.5" r="2.75"', logout: 'M5.5 1.5H3', info: 'M8 7V11M8 4.5V5.5' };
  for (const [name, needle] of Object.entries(official)) {
    for (const mode of ['light', 'dark']) {
      const svg = readFileSync(media + `dsh_account_${name}_${mode}.svg`, 'utf8');
      assert(svg.includes(needle), `图标 ${name}/${mode} 未复用 DSH 原生路径`);
      assert(svg.includes('stroke-width="1"') && svg.includes('width="14" height="14"'));
    }
  }
  if (process.argv.includes('--self-test')) {
    for (const [before, after] of [['Placement.TopLeft', 'Placement.BottomLeft'],
      ['this.selectWebAccountMenuItem(id, -1)', 'this.selectWebAccountMenuItem(id, 2)'],
      ['this.ProjectAboutSheet()', 'undefined'], ["label: '关于DSHM'", "label: ''"], ['MenuItem(() => { this.itemContent(item) })', 'MenuItem(() => {})'], ['.width(14)', '.width(24)'], ['.height(14)', '.height(24)'], ['.height(40)', '.height(20)'], ['.padding({ left: 10, right: 10, top: 8, bottom: 8 })', '']]) {
      assert.throws(() => check(text.replaceAll(before, after), panel));
    }
    for (const value of ['sys.symbol.xmark', 'this.switchPage(true)', 'this.switchPage(false)', 'this.onClose();']) {
      assert.throws(() => check(text, panel.replaceAll(value, '')));
    }
  }
}
console.log('PASS account menu anchor, About action isolation, system sheet, licenses and close');

// Exercise the actual ArkWeb item selection branch with no native menu renderer.
for (const mod of ['entry', 'tablet']) {
  const src = readFileSync(mod + '/src/main/ets/pages/WebApp.ets', 'utf8');
  const at = src.indexOf('      if (link.length > 0)', src.indexOf('  private handleWebContextMenuShow('));
  const end = src.indexOf('      if (items.length === 0) {', at);
  assert(at >= 0 && end > at);
  let closed = 0;
  const render = vm.runInNewContext('(function(editable, selText, link, isImage, flags) {const items=[];' +
    src.slice(at, end).replaceAll(': void =>', ' =>').replaceAll('(e: Error)', '(e)') + 'return items.map(i => i.label).join(",");})', {
    result: { closeContextMenu() { closed++; } },
    ContextMenuEditStateFlags: { CAN_CUT: 1, CAN_COPY: 2, CAN_PASTE: 4, CAN_SELECT_ALL: 8 }
  });
  assert.equal(render(false, '', '', false, 8), true);
  assert.equal(closed, 1);
  assert.equal(render(false, 'selection', '', false, 10), '复制');
  assert.equal(render(false, '', 'https://example.org', false, 8), '打开链接,复制链接');
  assert.equal(render(false, '', '', true, 8), '复制图片');
  assert.equal(render(true, '', '', false, 15), '剪切,复制,粘贴,全选');
  assert.equal(closed, 1);
}
console.log('PASS blank space dismisses select-all; editing, copying, images and links retained');
