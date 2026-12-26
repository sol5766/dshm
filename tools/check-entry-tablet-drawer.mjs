#!/usr/bin/env node
/**
 * 门禁：entry 普通平板窄窗（<1024）必须接入官方抽屉容器（R233 P1.1）。
 *
 * 【口径（AGENTS.md 三端归属）】
 *   · 普通平板（form=tablet）：entry，无自绘顶栏，侧栏展开 280 / 收起 56，
 *     宽度 <1024 走官方抽屉；>=1024 常驻侧栏与 PC / 2in1 / Edge 常驻侧栏保持不变。
 *   · 判据只用 DeviceFacts 形态；抽屉展开/收起/遮罩/返回/焦点由官方 SideBarContainer 承担，
 *     不再用自绘 Stack 浮层冒充抽屉。
 *
 * 【判定项（DesktopWorkspace.ets）】
 *   1. 窄平板分支挂载官方 SideBarContainer（Overlay）；
 *   2. 抽屉可见性受状态受控：showSideBar + onChange 双向同步；
 *   3. 系统返回（onBackPress）先收抽屉；
 *   4. ESC（页面 onKeyEvent）先收抽屉；
 *   5. 顶栏 leading 有官方抽屉 opener，且与第三方 shell.leading 槽位注册解耦；
 *   6. 选定会话 / 主区面板后自动收起抽屉；
 *   7. >=1024 常驻侧栏与折叠阈值常量保留，抽屉档位不误伤 PC 档；
 *   8. opener 点击走 toggle（展开收起、收起展开），读屏文案随开合切换；
 *   9. 遮罩命中层：条件挂在 SideBarContainer 内容子内，Block 拦截指针，点击收起，带 id / 读屏文案。
 *
 * 用法：node tools/check-entry-tablet-drawer.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const ENTRY = 'entry/src/main/ets/pages/DesktopWorkspace.ets';

/** 从 `marker` 之后的第一个 `{` 做花括号配对，返回内层正文（跳过字符串/注释里的括号）。 */
function braceBody(text, marker, from = 0) {
  const start = text.indexOf(marker, from);
  if (start < 0) return null;
  let i = text.indexOf('{', start);
  if (i < 0) return null;
  let depth = 0, str = '', lineComment = false, blockComment = false;
  for (; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (lineComment) { if (c === '\n') lineComment = false; continue; }
    if (blockComment) { if (c === '*' && n === '/') { blockComment = false; i++; } continue; }
    if (str) {
      if (c === '\\') { i++; continue; }
      if (c === str) str = '';
      continue;
    }
    if (c === '/' && n === '/') { lineComment = true; continue; }
    if (c === '/' && n === '*') { blockComment = true; continue; }
    if (c === "'" || c === '"' || c === '`') { str = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return { body: text.slice(start, i + 1), next: i + 1 }; }
  }
  return null;
}

/** 所有 marker 出现位置对应的处理函数体；至少一个命中即通过。 */
function anyBody(text, marker) {
  let from = 0;
  const bodies = [];
  for (;;) {
    const hit = braceBody(text, marker, from);
    if (hit === null) break;
    bodies.push(hit.body);
    from = hit.next;
  }
  return bodies;
}

/**
 * 对单份 entry 源码判红；返回问题清单（空 = 通过）。
 * @param {string} text DesktopWorkspace.ets 全文
 */
export function judge(text) {
  const problems = [];

  // 1. 官方抽屉容器：窄平板分支挂 SideBarContainer(Overlay)
  if (!text.includes('SideBarContainer(SideBarContainerType.Overlay)')) {
    problems.push('entry: 窄平板分支未挂载官方 SideBarContainer（Overlay）抽屉');
  }

  // 2. 可见性受控：showSideBar + onChange 双向同步
  if (!text.includes('.showSideBar(this.tabletNarrowDrawer() && this.sidebarDrawerOpen)')) {
    problems.push('entry: 抽屉可见性未同时受 tabletNarrowDrawer() 与 sidebarDrawerOpen 门控（缺 showSideBar）');
  }
  if (!/\.onChange\(\(open: boolean\): void => \{ this\.sidebarDrawerOpen = open; \}\)/.test(text)) {
    problems.push('entry: 抽屉开合未通过 onChange 回写状态（遮罩/把手收起不同步）');
  }

  // 3. 系统返回先收抽屉
  const backPress = anyBody(text, 'onBackPress(): boolean {');
  if (!backPress.some((body) => body.includes('sidebarDrawerOpen'))) {
    problems.push('entry: onBackPress 没有先收抽屉（返回键会漏到关闭窗口）');
  }

  // 4. ESC 先收抽屉
  const keyEvent = anyBody(text, '.onKeyEvent((event: KeyEvent): boolean => {');
  if (!keyEvent.some((body) => body.includes('sidebarDrawerOpen') && body.includes('KEYCODE_ESCAPE'))) {
    problems.push('entry: ESC 键没有先收抽屉（快捷键 / 焦点环境漏到关闭窗口）');
  }

  // 5. leading opener：抽屉钮、toggle 开合、随状态切换的读屏文案
  if (!text.includes('private SidebarDrawerOpener()')) {
    problems.push('entry: 缺窄平板抽屉 opener 钮（SidebarDrawerOpener）');
  }
  if (!text.includes('this.SidebarDrawerOpener()')) {
    problems.push('entry: leading 行没有挂抽屉 opener 钮');
  }
  if (!text.includes('private openSidebarDrawer()')) {
    problems.push('entry: 缺抽屉打开方法（openSidebarDrawer 语义保留）');
  }

  const openerBody = braceBody(text, 'private SidebarDrawerOpener() {');
  if (openerBody === null) {
    problems.push('entry: 找不到 SidebarDrawerOpener 构建体（无法核对 toggle / 读屏文案）');
  } else {
    const toggleBody = braceBody(text, 'private toggleSidebarDrawer(): void {');
    const toggleBranches = toggleBody !== null &&
      /if \(this\.sidebarDrawerOpen\) \{\s*this\.closeSidebarDrawer\(\);\s*\} else \{\s*this\.openSidebarDrawer\(\);\s*\}/.test(toggleBody.body);
    if (!toggleBranches) {
      problems.push('entry: 缺 toggleSidebarDrawer() 双向翻转（展开态走 closeSidebarDrawer、收起态走 openSidebarDrawer；open-only 会二次点击不收起）');
    }
    if (!/this\.toggleSidebarDrawer\(\)/.test(openerBody.body)) {
      problems.push('entry: opener 点击未走 toggle（toggleSidebarDrawer / sidebarDrawerOpen 分支），仍是 open-only');
    }
    // 仅核对 opener 自身的 .accessibilityText(...) 表达式；armChromeTip 回调里同样
    // 带开合三元文案，不能用整段构建体匹配，否则读屏文案静态化变异体无法判红。
    const a11yIdx = openerBody.body.indexOf('.accessibilityText(');
    let a11yExpr = '';
    if (a11yIdx >= 0) {
      const parenStart = openerBody.body.indexOf('(', a11yIdx);
      let depth = 0;
      let end = parenStart;
      for (let i = parenStart; i < openerBody.body.length; i += 1) {
        if (openerBody.body[i] === '(') depth += 1;
        else if (openerBody.body[i] === ')') { depth -= 1; if (depth === 0) { end = i; break; } }
      }
      a11yExpr = openerBody.body.slice(parenStart, end + 1);
    }
    if (!/this\.sidebarDrawerOpen \? \$r\('app\.string\.desktop_experiment_collapse_sidebar'\)\s*:/.test(a11yExpr) ||
        !a11yExpr.includes('app.string.desktop_experiment_expand_sidebar')) {
      problems.push('entry: opener accessibilityText 未随 sidebarDrawerOpen 切换（展开/收起文案静态化）');
    }
  }

  // 5b. 遮罩命中层：挂在 SideBarContainer 内容子（主面 ArkWeb 之上、侧栏之下），
  // 条件随开合挂载，Block 拦截指针，点击收起抽屉，带稳定 id 与读屏文案。
  const drawerContainer = braceBody(text, 'private SidebarDrawerContainer() {');
  const scrimBody = braceBody(text, 'private SidebarDrawerScrim() {');
  if (drawerContainer === null) {
    problems.push('entry: 找不到 SidebarDrawerContainer 构建体（无法核对遮罩命中层位置）');
  }
  if (scrimBody === null) {
    problems.push('entry: 缺抽屉遮罩命中层（SidebarDrawerScrim；官方内置 scrim 被 ArkWeb 拦截指针）');
  } else {
    if (!scrimBody.body.includes('HitTestMode.Block')) {
      problems.push('entry: 遮罩未用 HitTestMode.Block 拦截指针（点击穿透到 ArkWeb，不收抽屉）');
    }
    if (!/\.onClick\(\(\): void => \{ this\.closeSidebarDrawer\(\); \}\)/.test(scrimBody.body)) {
      problems.push('entry: 遮罩点击未收起抽屉（缺 closeSidebarDrawer 的 onClick）');
    }
    if (!scrimBody.body.includes(".id('desktopSidebarDrawerScrim')")) {
      problems.push('entry: 遮罩缺稳定布局树 id（desktopSidebarDrawerScrim）');
    }
    if (!scrimBody.body.includes('app.string.desktop_experiment_collapse_sidebar')) {
      problems.push('entry: 遮罩缺可读无障碍文案');
    }
  }
  if (drawerContainer !== null) {
    if (!/if \(this\.sidebarDrawerOpen && this\.tabletNarrowDrawer\(\)\)/.test(drawerContainer.body)) {
      problems.push('entry: 遮罩未随 sidebarDrawerOpen 条件挂载（关闭态仍挡主面 / 打开态漏挂）');
    }
    if (!drawerContainer.body.includes('this.SidebarDrawerScrim()')) {
      problems.push('entry: 遮罩未挂在 SideBarContainer 内容子内（不在主面 ArkWeb 之上）');
    }
  }

  // 5c. opener 与第三方 shell.leading 槽位注册解耦（R233 真机回归根因：
  // stock 包 leading 槽位无内置 winner、探针未注册时，旧实现把 opener 压在
  // shellLeadingVisible() 分支内，导致抽屉入口整体消失）。
  const helper = braceBody(text, 'private tabletDrawerLeadingVisible(): boolean {');
  if (helper === null) {
    problems.push('entry: 缺 tabletDrawerLeadingVisible() 抽屉档 leading 行判定（opener 仍受 shell.leading 槽位门控）');
  } else {
    if (!/this\.tabletNarrowDrawer\(\) && this\.shellBarsVisible\(\)/.test(helper.body)) {
      problems.push('entry: tabletDrawerLeadingVisible 未绑定 tabletNarrowDrawer 档位（非抽屉档可能露出 opener）');
    }
    if (helper.body.includes('shellSlotRegistered') || helper.body.includes('shellLeadingVisible')) {
      problems.push('entry: tabletDrawerLeadingVisible 仍受 shell.leading 槽位 winner 门控（stock 未注册时 opener 消失）');
    }
  }
  const workbench = braceBody(text, 'private WorkbenchContent() {');
  if (workbench === null) {
    problems.push('entry: 缺 WorkbenchContent 构建体（无法核对 opener 挂载分支）');
  } else {
    const wb = workbench.body;
    const drawerIdx = wb.indexOf('this.tabletDrawerLeadingVisible()');
    const leadIdx = drawerIdx < 0 ? -1 : wb.indexOf('this.shellLeadingVisible()', drawerIdx);
    if (drawerIdx < 0) {
      problems.push('entry: opener 未挂在 tabletDrawerLeadingVisible() 抽屉档分支内');
    } else {
      const drawerRow = leadIdx < 0 ? wb.slice(drawerIdx) : wb.slice(drawerIdx, leadIdx);
      if (!drawerRow.includes('this.SidebarDrawerOpener()')) {
        problems.push('entry: 抽屉档分支内未挂载 SidebarDrawerOpener（opener 仍挂在 shellLeadingVisible 分支）');
      } else if (!drawerRow.split('\n').some((line) => line.trim() === 'this.SidebarDrawerOpener()')) {
        problems.push('entry: opener 在抽屉档分支内被条件包裹（受 shell.leading 注册门控）');
      }
    }
    if (leadIdx >= 0) {
      const leadRow = wb.slice(leadIdx, leadIdx + 500);
      if (leadRow.includes('SidebarDrawerOpener')) {
        problems.push('entry: opener 仍出现在 shellLeadingVisible() 分支内（未与 leading 槽位注册解耦）');
      }
    }
  }

  // 6. 选定会话 / 主区面板后自动收起抽屉（两个选择入口分别收口）
  const panelSelect = braceBody(text, 'private panelSelected(id: string): void {');
  if (panelSelect === null || !panelSelect.body.includes('closeSidebarDrawer()')) {
    problems.push('entry: 主区面板选中后未收起抽屉');
  }
  const sessionSelect = braceBody(text,
    'private selectSession(group: DesktopWorkspaceGroup, session: SessionListItem,');
  if (sessionSelect === null || !sessionSelect.body.includes('closeSidebarDrawer()')) {
    problems.push('entry: 选定会话后未收起抽屉');
  }

  // 7. >=1024 常驻侧栏与折叠阈值保留，抽屉档位只作用于 tablet 窄窗
  if (!text.includes('SIDEBAR_AUTO_COLLAPSE_WIDTH')) {
    problems.push('entry: 1024 折叠阈值常量丢失（>=1024 常驻侧栏判定无锚点）');
  }
  if (!/private tabletNarrowDrawer\(\): boolean \{\s*return this\.tabletWorkbench/.test(text)) {
    problems.push('entry: tabletNarrowDrawer 档位判定未绑定 tabletWorkbench（PC/2in1 可能被抽屉误伤）');
  }

  // 7b. R378 平板统一稳定父结构：SideBarContainer 与宽度门控解耦。
  const wbBody = braceBody(text, 'private WorkbenchContent() {');
  const drawer = braceBody(text, 'private SidebarDrawerContainer() {');
  if (wbBody === null || drawer === null) {
    problems.push('entry: 缺 WorkbenchContent / SidebarDrawerContainer 构建体（无法核对平板统一抽屉父结构）');
  } else {
    const wb = wbBody.body;
    const tabletBranch = braceBody(wb, 'if (this.tabletWorkbench) {');
    if (tabletBranch === null || !/if \(this\.tabletWorkbench\) \{\s*(?:\/\/[^\n]*\n\s*)*this\.SidebarDrawerContainer\(\)/.test(tabletBranch.body)) {
      problems.push('entry: 平板统一抽屉未挂在 if (this.tabletWorkbench) 分支（按宽度切分支会重建正文）');
    } else {
      const elseBranch = braceBody(wb.slice(tabletBranch.next), 'else {');
      if (elseBranch === null) {
        problems.push('entry: WorkbenchContent 缺 tabletWorkbench 之外的独立分支（PC / 2in1 正文路径丢失）');
      } else {
        if (elseBranch.body.includes('tabletNarrowDrawer')) {
          problems.push('entry: tabletWorkbench 外分支混入 tabletNarrowDrawer 门控（PC/窄宽切换被抽屉连坐）');
        }
        if (!elseBranch.body.includes('this.WorkbenchContentColumn()')) {
          problems.push('entry: tabletWorkbench 外分支缺正文 WorkbenchContentColumn');
        }
      }
    }
    const container = drawer.body;
    const first = braceBody(container, 'Column() {');
    const stack = braceBody(container, 'Alignment.TopStart }) {');
    const row = stack === null ? null : braceBody(stack.body, 'Row() {');
    if (first === null || stack === null || row === null) {
      problems.push('entry: SideBarContainer 缺稳定 Column / Stack > Row 父链（宽窄切换会重建正文）');
    } else {
      const narrowSide = /if \(this\.tabletNarrowDrawer\(\)\) \{\s*this\.Sidebar\(\)\s*\}/.test(first.body) &&
        !first.body.includes('SidebarResizeHandle') && !first.body.includes('!this.tabletNarrowDrawer()');
      if (!narrowSide) {
        problems.push('entry: 第一子节点仅在 if (this.tabletNarrowDrawer()) 内挂一次 Sidebar（宽窗空、无手柄）');
      }
      const rb = row.body;
      const colCalls = rb.split('this.WorkbenchContentColumn()').length - 1;
      let colGuarded = false;
      for (let from = 0; colCalls === 1;) {
        const cond = braceBody(rb, 'if (', from);
        if (cond === null) break;
        if (cond.body.includes('WorkbenchContentColumn')) { colGuarded = true; break; }
        from = cond.next;
      }
      const colDirect = rb.split('\n').filter((line) => line.trim() === 'this.WorkbenchContentColumn()').length === 1;
      if (colCalls !== 1 || colGuarded || !colDirect) {
        problems.push('entry: Row 内 WorkbenchContentColumn 必须唯一且直属（不能进条件分支或重复挂载）');
      }
      const wideGate = /if \(!this\.tabletNarrowDrawer\(\) && \(this\.panel !== 'session' \|\| !this\.dockFullscreen\(\)\)\) \{\s*this\.Sidebar\(\)\s*this\.SidebarResizeHandle\(\)\s*\}/.test(rb);
      if (rb.split('this.Sidebar()').length - 1 !== 1 || !wideGate) {
        problems.push('entry: Row 内宽窗 Sidebar 与 SidebarResizeHandle 须由同一 !tabletNarrowDrawer() 条件互斥挂载一次（窄窗不得双挂载）');
      }
      const scrimGate = /if \(this\.sidebarDrawerOpen && this\.tabletNarrowDrawer\(\)\) \{\s*this\.SidebarDrawerScrim\(\)\s*\}/.test(stack.body);
      if (!scrimGate || container.split('this.SidebarDrawerScrim()').length - 1 !== 1) {
        problems.push('entry: 遮罩须在 Stack 内唯一且受 sidebarDrawerOpen && tabletNarrowDrawer() 控制');
      }
    }
  }

  return problems;
}

function mutate(source, from, to) {
  const changed = source.replace(from, to);
  assert.notEqual(changed, source, '变异必须命中生产源码');
  return changed;
}

const selfTest = process.argv.includes('--self-test');
const entry = readFileSync(ENTRY, 'utf8');
const base = judge(entry);

if (!selfTest) {
  if (base.length > 0) {
    console.error(`❌ entry 平板抽屉接入不符合口径（${base.length} 处）：`);
    for (const x of base) console.error(`   · ${x}`);
    process.exit(1);
  }
  console.log('PASS entry tablet drawer: SideBarContainer(Overlay) 受控；BACK/ESC 先收；opener 与选中收起；>=1024 与 PC 常驻侧栏不变。');
  process.exit(0);
}

console.log('--self-test：变异体必须判红 --');
if (base.length !== 0) {
  console.error('FAIL 生产基线已判红，变异灵敏度无法建立：');
  for (const problem of base) console.error(problem);
  process.exit(1);
}

const arms = [
  ['去掉官方 SideBarContainer', () => mutate(entry,
    'SideBarContainer(SideBarContainerType.Overlay)', 'Stack()')],
  ['去掉 showSideBar 受控', () => mutate(entry,
    '.showSideBar(this.tabletNarrowDrawer() && this.sidebarDrawerOpen)', '.showSideBar(true)')],
  ['showSideBar 去掉 tabletNarrowDrawer 门控', () => mutate(entry,
    '.showSideBar(this.tabletNarrowDrawer() && this.sidebarDrawerOpen)',
    '.showSideBar(this.sidebarDrawerOpen)')],
  ['去掉 onChange 回写', () => mutate(entry,
    '.onChange((open: boolean): void => { this.sidebarDrawerOpen = open; })', '')],
  ['去掉 onBackPress 收抽屉', () => mutate(entry,
    'if (this.tabletNarrowDrawer() && this.sidebarDrawerOpen) { this.closeSidebarDrawer(); return true; }\n    ', '')],
  ['去掉 ESC 收抽屉', () => mutate(entry,
    'if (this.tabletNarrowDrawer() && this.sidebarDrawerOpen && event.type === KeyType.Down &&\n        event.keyCode === KeyCode.KEYCODE_ESCAPE) {\n        this.closeSidebarDrawer();\n        event.stopPropagation();\n        return true;\n      }\n      ', '')],
  ['去掉抽屉 opener 钮', () => mutate(entry,
    'private SidebarDrawerOpener()', 'private SidebarDrawerOpenerLegacy()')],
  ['去掉 leading 挂载 opener', () => mutate(entry,
    '              this.SidebarDrawerOpener()\n', '')],
  ['去掉选定会话收起抽屉', () => mutate(entry,
    '    this.syncDraftSend();\n    this.closeSidebarDrawer();', '    this.syncDraftSend();')],
  ['去掉 tablet 档位绑定', () => mutate(entry,
    'return this.tabletWorkbench && this.workbenchWidth > 0 &&', 'return this.workbenchWidth > 0 &&')],
  ['opener 回退到 shellLeadingVisible 分支门控（真机根因回归）', () => mutate(entry,
    "} else if (this.tabletDrawerLeadingVisible()) {\n" +
    "            // 窄平板抽屉档：opener 直接挂载，不依赖 shell.leading 第三方槽位是否注册 winner；\n" +
    "            // 已注册 leading 槽位时再并列 ShellLeading。\n" +
    "            Row() {\n" +
    "              this.SidebarDrawerOpener()\n" +
    "              if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING)) { this.ShellLeading() }\n" +
    "            }.width('100%').hitTestBehavior(HitTestMode.Transparent)\n" +
    "          } else if (this.shellLeadingVisible()) {\n" +
    "            // 普通平板无 PC 标题栏。仅注册了交互槽的窄窗才为其预留位置。\n" +
    "            Row() {\n" +
    "              this.ShellLeading()\n" +
    "            }.width('100%').hitTestBehavior(HitTestMode.Transparent)\n" +
    "          }",
    "} else if (this.shellLeadingVisible()) {\n" +
    "            // 普通平板无 PC 标题栏。仅注册了交互槽的窄窗才为其预留位置。\n" +
    "            Row() {\n" +
    "              if (this.tabletNarrowDrawer()) { this.SidebarDrawerOpener() }\n" +
    "              this.ShellLeading()\n" +
    "            }.width('100%').hitTestBehavior(HitTestMode.Transparent)\n" +
    "          }")],
  ['判定仍受 shell.leading 槽位注册门控', () => mutate(entry,
    'return this.tabletNarrowDrawer() && this.shellBarsVisible();',
    'return this.tabletNarrowDrawer() && this.shellBarsVisible() && this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING);')],
  ['opener 在抽屉档内被注册条件包裹', () => mutate(entry,
    "              this.SidebarDrawerOpener()\n" +
    "              if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING)) { this.ShellLeading() }",
    "              if (this.shellSlotRegistered(DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING)) { this.SidebarDrawerOpener() }\n" +
    "              this.ShellLeading()")],
  ['opener 回退 open-only（二次点击不收起）', () => mutate(entry,
    '.onClick((): void => { this.toggleSidebarDrawer(); }).hoverEffect(HoverEffect.None)',
    '.onClick((): void => { this.openSidebarDrawer(); }).hoverEffect(HoverEffect.None)')],
  ['toggle 退化为 open-only（展开态不再收起）', () => mutate(entry,
    "    if (this.sidebarDrawerOpen) {\n      this.closeSidebarDrawer();\n    } else {\n      this.openSidebarDrawer();\n    }",
    "    this.openSidebarDrawer();")],
  ['去掉遮罩命中层（不挂 SidebarDrawerScrim）', () => mutate(entry,
    "      if (this.sidebarDrawerOpen && this.tabletNarrowDrawer()) {\n" +
    "        this.SidebarDrawerScrim()\n" +
    "      }\n",
    '')],
  ['遮罩去掉点击收起（无 closeSidebarDrawer onClick）', () => mutate(entry,
    '    .onClick((): void => { this.closeSidebarDrawer(); })\n',
    '')],
  ['遮罩挂载条件去掉 sidebarDrawerOpen（关闭态仍挡主面）', () => mutate(entry,
    'if (this.sidebarDrawerOpen && this.tabletNarrowDrawer()) {',
    'if (this.tabletNarrowDrawer()) {')],
  ['遮罩退化为透明命中（不 Block 拦截指针）', () => mutate(entry,
    '.hitTestBehavior(HitTestMode.Block)',
    '.hitTestBehavior(HitTestMode.Transparent)')],
  ['opener 读屏文案静态化（不随开合切换）', () => mutate(entry,
    "    .accessibilityText(this.sidebarDrawerOpen ? $r('app.string.desktop_experiment_collapse_sidebar') :\n" +
    "      $r('app.string.desktop_experiment_expand_sidebar'))\n",
    "    .accessibilityText($r('app.string.desktop_experiment_expand_sidebar'))\n")],
  // ---- R378 平板统一稳定父结构负例 ----
  ['平板统一抽屉回退为按 tabletNarrowDrawer 挂载', () => mutate(entry,
    'if (this.tabletWorkbench) {\n            // 普通平板始终', 'if (this.tabletNarrowDrawer()) {\n            // 普通平板始终')],
  ['tabletWorkbench 外分支混入 tabletNarrowDrawer 门控', () => mutate(entry,
    "if (this.panel !== 'session' || !this.dockFullscreen()) {\n              this.Sidebar()",
    "if (this.tabletNarrowDrawer() && (this.panel !== 'session' || !this.dockFullscreen())) {\n              this.Sidebar()")],
  ['WorkbenchContentColumn 移入宽度条件', () => mutate(entry,
    '        this.WorkbenchContentColumn()\n      }\n      .width(\'100%\').height(\'100%\')',
    '        if (!this.tabletNarrowDrawer()) { this.WorkbenchContentColumn() }\n      }\n      .width(\'100%\').height(\'100%\')')],
  ['Row 内重复挂载 WorkbenchContentColumn', () => mutate(entry,
    '        this.WorkbenchContentColumn()\n      }\n      .width(\'100%\').height(\'100%\')',
    '        this.WorkbenchContentColumn()\n        this.WorkbenchContentColumn()\n      }\n      .width(\'100%\').height(\'100%\')')],
  ['第一子节点无条件挂 Sidebar', () => mutate(entry,
    '      if (this.tabletNarrowDrawer()) {\n        this.Sidebar()\n      }',
    '      this.Sidebar()')],
  ['第一子节点侧栏误加常驻手柄', () => mutate(entry,
    '      if (this.tabletNarrowDrawer()) {\n        this.Sidebar()\n      }',
    '      if (this.tabletNarrowDrawer()) {\n        this.Sidebar()\n        this.SidebarResizeHandle()\n      }')],
  ['Row 内宽窗侧栏去掉 !tabletNarrowDrawer 门控', () => mutate(entry,
    "if (!this.tabletNarrowDrawer() && (this.panel !== 'session' || !this.dockFullscreen())) {",
    "if (this.panel !== 'session' || !this.dockFullscreen()) {")],
  ['Row 内漏挂 SidebarResizeHandle', () => mutate(entry,
    '          this.Sidebar()\n          this.SidebarResizeHandle()\n',
    '          this.Sidebar()\n')],
  ['遮罩去掉 tabletNarrowDrawer 门控', () => mutate(entry,
    'if (this.sidebarDrawerOpen && this.tabletNarrowDrawer()) {',
    'if (this.sidebarDrawerOpen) {')],
  ['遮罩去掉 sidebarDrawerOpen 门控', () => mutate(entry,
    'if (this.sidebarDrawerOpen && this.tabletNarrowDrawer()) {',
    'if (this.tabletNarrowDrawer()) {')],
];

let failures = 0;
for (const [name, run] of arms) {
  try {
    const problems = judge(run());
    if (problems.length === 0) {
      failures += 1;
      console.error(`  FAIL ${name}: 变异体被接受（未判红）`);
    } else {
      console.log(`  PASS ${name}: 判红（${problems[0]}）`);
    }
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}: ${error.message}`);
  }
}

console.log(failures === 0
  ? `PASS self-test: ${arms.length}/${arms.length} 变异体判红`
  : `FAIL self-test: ${failures} 个变异体未判红`);
process.exit(failures === 0 ? 0 : 1);
