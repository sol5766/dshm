// 第 21 轮任务 2 门禁：插件 / 自动化组件暗色与 hover 残差（R20 dark audit #2/#5/#8/#9/#10 + R19 #6）。
// 只读源码，不修改任何文件；--self-test 将各锚点变异回旧值并确认判红。
//
// 范围（仅 5 文件）：
//   1) DesktopNativePluginSurface.ets：
//      · 设置分区 NavCell（WebUI SettingsRoot.module.css:173-200 `.navCell{border:none}`、
//        `:hover{background:interactive-bg-hover}`）→ 去未选中描边、自绘 desktop_surface_hover + HoverEffect.None；
//      · 插件面失败态重试钮（WebUI Button.module.css:2-25 通用 md：h36 / radius-md 12 / 14-22 / 0 14）→ 14 / r12。
//   2) DesktopPluginManagerSlot.ets：失败卡重试 TEXTUAL 无前景（系统蓝）→ desktop_state_business_primary
//      （design-platform.css:280/435 state-business-primary：亮 #4176E6 / 暗 #7AAAFF）。
//   3) DesktopPluginAddMenu.ets：弹层行（Menu.module.css:223-228 `.item:hover`、:295 `.itemIcon{color:menu-icon}`）
//      → 自绘 desktop_surface_hover + HoverEffect.None；图标 colorFilter desktop_menu_icon；R12 / 标题 13/20 / pad 6 12；
//      hover 与键盘 focus 均须可用行才高亮；焦点定时器异常（150002）不得冒泡、关闭/重开旧 timer 不抢焦点。
//   4) DesktopCordisControl.ets：折叠入口（CordisPanel.module.css:19-35 `.badge{color:label-primary}`）
//      → 图标 colorFilter + 文本 fontColor 均绑 sys.color.font_primary；R19 文字动作胶囊保留。
//   5) DesktopSchedulePane.ets：筛选 chip（TaskManagerPage.module.css:181-185 `.filterTab:hover`）
//      → 自绘 desktop_surface_hover + HoverEffect.None；R20 虚拟化/group/新建 split 保留。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  slot: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  addMenu: 'entry/src/main/ets/desktop/DesktopPluginAddMenu.ets',
  cordis: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  menuOptions: 'entry/src/main/ets/desktop/DesktopMenuOptions.ets',
  menuList: 'entry/src/main/ets/desktop/DesktopMenuList.ets',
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

function mutateMenuRow(text, fn) {
  const from = text.indexOf('private MenuRow(');
  const to = text.indexOf('@Builder\n  private Popup()', from);
  if (from < 0 || to < 0) return text;
  return text.slice(0, from) + fn(text.slice(from, to)) + text.slice(to);
}

function mutateBasicSettingsCard(text, fn) {
  const start = 'private BasicSettingsCards() {';
  const from = text.indexOf(start);
  const to = text.indexOf('\n  }', from + start.length);
  if (from < 0 || to < 0) return text;
  return text.slice(0, from) + fn(text.slice(from, to)) + text.slice(to);
}

function structMethod(text, name) {
  const lines = text.split('\n');
  const re = new RegExp('^  (?:(?:private|public|protected)\\s+)?(?:async\\s+)?' + name + '\\([^\\n]*\\)[^\\n]*\\{\\s*$');
  const start = lines.findIndex((line) => re.test(line));
  if (start < 0) return '';
  let end = start + 1;
  while (end < lines.length && lines[end] !== '  }') end++;
  if (end >= lines.length) return '';
  return lines.slice(start, end + 1).join('\n').replace(/^  private\s+/gm, '  ');
}

function replayAddMenuFocus(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ addMenu 离线回放：' + msg); };
  const schedule = structMethod(source, 'scheduleMenuFocus'); const close = structMethod(source, 'close');
  if (schedule.length === 0 || close.length === 0) return ['✗ addMenu 离线回放：无法提取 private scheduleMenuFocus()/close()'];
  let timers = []; let seq = 0; let Fixture;
  try {
    const src = ['class F {', '  open = true; keyboard = false; canAdd = true; revision = 0; focusTimer = -1;',
      '  getUIContext() { return { getFocusController: () => this.controller }; }',
      schedule, close, '}', 'F;'].join('\n');
    const sandbox = {
      setTimeout: (fn, ms) => { seq += 1; timers.push({ id: seq, fn, ms, cleared: false }); return seq; },
      clearTimeout: (id) => { for (const t of timers) if (t.id === id) t.cleared = true; },
    };
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), sandbox);
  } catch (error) {
    return ['✗ addMenu 离线回放：装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const make = (keyboard, canAdd, fn) => {
    const f = new Fixture(); f.keyboard = keyboard; f.canAdd = canAdd;
    f.controller = { requestFocus: (key) => fn(key) }; return f;
  };
  const run = (list) => {
    let bubbled = false;
    for (const t of list) { try { t.fn(); } catch (error) { bubbled = true; } }
    return bubbled;
  };
  try {
    let calls = [];
    make(true, true, (key) => calls.push(key)).scheduleMenuFocus();
    need(!run(timers.slice()) && calls.length === 1 && calls[0] === 'desktopPluginAddInstall',
      '正常键盘打开应请求 desktopPluginAddInstall 一次');
    timers = []; calls = []; const failure = new Error('150002'); failure.code = 150002;
    make(true, true, () => { calls.push(1); throw failure; }).scheduleMenuFocus();
    need(!run(timers.slice()) && calls.length === 1, '150002 异常不得冒泡且应发出一次请求');
    timers = []; calls = []; const closing = make(true, true, (key) => calls.push(key));
    closing.scheduleMenuFocus();
    const closed = timers.slice(); closing.close();
    need(closing.open === false && closed.length > 0 && closed[0].cleared && !run(closed) && calls.length === 0,
      'close() 应收起菜单并清计时器，旧 timer 不得抢焦点');
    timers = []; calls = []; const reopened = make(true, true, (key) => calls.push(key));
    reopened.scheduleMenuFocus();
    const old = timers.slice();
    reopened.close(); reopened.open = true; reopened.keyboard = true; reopened.canAdd = true;
    reopened.scheduleMenuFocus();
    const fresh = timers.filter((t) => old.indexOf(t) < 0);
    need(old.length > 0 && fresh.length > 0 && !run(old) && calls.length === 0 && !run(fresh) &&
      calls.length === 1 && calls[0] === 'desktopPluginAddInstall',
      '重开后旧 timer 不得抢焦点、新 timer 应请求 desktopPluginAddInstall');
    timers = []; calls = [];
    make(false, true, (key) => calls.push(key)).scheduleMenuFocus(); run(timers.slice());
    need(calls.length === 1 && calls[0] === 'desktopPluginAddInstall',
      '指针打开也应聚焦首项一次（R412：初始 activeElement 为首行，仅不点亮键盘 wash）');
    timers = []; calls = [];
    make(true, false, (key) => calls.push(key)).scheduleMenuFocus(); run(timers.slice());
    need(calls.length === 0, 'canAdd=false 不应请求焦点');
  } catch (error) {
    need(false, '回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/** 方向键 / Home / End：无有效第三方贡献时首尾环绕并跳过禁用；有贡献时边界与 ArkWeb 内方向键放行，不抢焦点。 */
function replayAddMenuArrowNavigation(source, surfaceSource) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ addMenu 离线回放：' + msg); };
  const names = ['nativeRowIds', 'contributionsPresent', 'requestRowFocus', 'noteKeyboardNavigation',
    'moveNativeRowFocus', 'moveNativeRowFocusEdge', 'focusNativeRowFromContribution'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) return ['✗ addMenu 离线回放：无法提取方向键行走方法'];
  // 边界转交使用产品源码里真实的 DesktopManagerSlotFocusBridge（不手写替身），保证成功/失败结果透传按真实实现回放。
  const bridgeStart = (surfaceSource ?? '').indexOf('export class DesktopManagerSlotFocusBridge {');
  const bridgeEnd = bridgeStart < 0 ? -1 : surfaceSource.indexOf('\n}', bridgeStart);
  if (bridgeStart < 0 || bridgeEnd < 0) return ['✗ addMenu 离线回放：无法从 surface 提取 DesktopManagerSlotFocusBridge'];
  const handoff = {};
  for (const name of ['DESKTOP_MANAGER_SLOT_HANDOFF_FIRST', 'DESKTOP_MANAGER_SLOT_HANDOFF_LAST', 'DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE']) {
    const m = (surfaceSource ?? '').match(new RegExp('export const ' + name + ': number = (\\d+);'));
    if (!m) return ['✗ addMenu 离线回放：无法从 surface 提取 ' + name];
    handoff[name] = Number(m[1]);
  }
  const bridge = surfaceSource.slice(bridgeStart, bridgeEnd + 2).replace(/^export\s+/, '');
  let Fixture;
  try {
    const src = ['const DesktopPluginCreatorState = { CHECKING: 0, AVAILABLE: 1, UNAVAILABLE: 2, MISSING: 3 };',
      'const DESKTOP_MANAGER_SLOT_HANDOFF_FIRST = ' + handoff.DESKTOP_MANAGER_SLOT_HANDOFF_FIRST + ';',
      'const DESKTOP_MANAGER_SLOT_HANDOFF_LAST = ' + handoff.DESKTOP_MANAGER_SLOT_HANDOFF_LAST + ';',
      'const DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE = ' + handoff.DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE + ';',
      bridge, 'class F {',
      "  open = true; canAdd = true; keyboard = false; revision = 0; focusTimer = -1; hoverRow = ''; focusRow = ''; focusedRowKey = ''; lastNativeRowKey = '';",
      '  contributionsEnabled = true; hasContributions = false; creator = 1; calls = [];',
      '  contributionFocusBridge = new DesktopManagerSlotFocusBridge();',
      '  getUIContext() { return { getFocusController: () => ({ requestFocus: (id) => this.calls.push(id) }) }; }',
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), { clearTimeout: () => {}, setTimeout: () => 0 });
  } catch (error) {
    return ['✗ addMenu 离线回放：方向键装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  try {
    const empty = new Fixture();
    need(empty.moveNativeRowFocus(1) === true && empty.keyboard === true &&
      empty.calls.join(',') === 'desktopPluginAddInstall' && empty.lastNativeRowKey === 'desktopPluginAddInstall',
      '无贡献时 ↓ 空焦点应进首项并转键盘模态');
    const firstUp = new Fixture(); firstUp.focusedRowKey = 'desktopPluginAddInstall';
    need(firstUp.moveNativeRowFocus(-1) === true && firstUp.calls.join(',') === 'desktopPluginAddCreator',
      '无贡献时首项 ↑ 应环绕到末行');
    const lastDown = new Fixture(); lastDown.focusedRowKey = 'desktopPluginAddCreator';
    need(lastDown.moveNativeRowFocus(1) === true && lastDown.calls.join(',') === 'desktopPluginAddInstall',
      '无贡献时末行 ↓ 应环绕到首行');
    const skipDisabled = new Fixture(); skipDisabled.creator = 0; skipDisabled.focusedRowKey = 'desktopPluginAddInstall';
    need(skipDisabled.moveNativeRowFocus(1) === true && skipDisabled.calls.join(',') === 'desktopPluginAddInstall',
      '禁用创作者行应跳过并环绕回首项');
    const inArkWeb = new Fixture(); inArkWeb.hasContributions = true;
    need(inArkWeb.moveNativeRowFocus(1) === false && inArkWeb.calls.length === 0,
      '有贡献且焦点不在原生行（已在 ArkWeb 内）不得抢方向键');
    const inArkWebUp = new Fixture(); inArkWebUp.hasContributions = true;
    need(inArkWebUp.moveNativeRowFocus(-1) === false && inArkWebUp.calls.length === 0,
      '有贡献且 Web 已聚焦时 ↑ 也不得抢反向键');
    const lastEdge = new Fixture(); lastEdge.hasContributions = true; lastEdge.focusedRowKey = 'desktopPluginAddCreator';
    need(lastEdge.moveNativeRowFocus(1) === false && lastEdge.calls.length === 0 &&
      lastEdge.lastNativeRowKey === 'desktopPluginAddCreator',
      '有贡献时末行 ↓ 不得锁死，应放行系统焦点链');
    const mid = new Fixture(); mid.hasContributions = true; mid.focusedRowKey = 'desktopPluginAddInstall';
    need(mid.moveNativeRowFocus(1) === true && mid.calls.join(',') === 'desktopPluginAddCreator',
      '有贡献时原生行之间仍正常移动');
    const off = new Fixture(); off.hasContributions = true; off.contributionsEnabled = false;
    off.focusedRowKey = 'desktopPluginAddCreator';
    need(off.moveNativeRowFocus(1) === true && off.calls.join(',') === 'desktopPluginAddInstall',
      '贡献开关关闭时应环绕，不因残留高度放行');
    const edges = new Fixture(); edges.focusedRowKey = 'desktopPluginAddInstall';
    need(edges.moveNativeRowFocusEdge(true) === true && edges.calls.join(',') === 'desktopPluginAddCreator',
      'End 应到末个可用原生行');
    edges.calls = []; edges.focusedRowKey = 'desktopPluginAddCreator';
    need(edges.moveNativeRowFocusEdge(false) === true && edges.calls.join(',') === 'desktopPluginAddInstall',
      'Home 应到首个可用原生行');
    const edgeArk = new Fixture(); edgeArk.hasContributions = true; edgeArk.focusedRowKey = '';
    need(edgeArk.moveNativeRowFocusEdge(false) === false && edgeArk.calls.length === 0,
      '有贡献且焦点不在原生行时 Home/End 不得抢焦点');
    edgeArk.calls = [];
    need(edgeArk.moveNativeRowFocusEdge(true) === false && edgeArk.calls.length === 0,
      '有贡献且焦点不在原生行时 End 也不得抢焦点');

    // R453：Home/End 对整个菜单生效：Home 恒回原生首行；End 有贡献时落贡献区末项（桥上 -1），失败再退回原生末行。
    const edgeHome = new Fixture(); edgeHome.hasContributions = true; edgeHome.focusedRowKey = 'desktopPluginAddCreator';
    const homeSteps = [];
    edgeHome.contributionFocusBridge.focus = (step) => { homeSteps.push(step); return true; };
    need(edgeHome.moveNativeRowFocusEdge(false) === true && edgeHome.calls.join(',') === 'desktopPluginAddInstall' &&
      homeSteps.length === 0 && edgeHome.lastNativeRowKey === 'desktopPluginAddInstall',
      '有贡献时 Home 应回原生首行，不经贡献区');
    const edgeEnd = new Fixture(); edgeEnd.hasContributions = true; edgeEnd.focusedRowKey = 'desktopPluginAddInstall';
    const endSteps = [];
    edgeEnd.contributionFocusBridge.focus = (step) => { endSteps.push(step); return true; };
    need(edgeEnd.moveNativeRowFocusEdge(true) === true && endSteps.join(',') === '-1' && edgeEnd.calls.length === 0 &&
      edgeEnd.lastNativeRowKey === 'desktopPluginAddCreator',
      '有贡献时 End 应把 -1 交给贡献区并定位末项，且不抢原生焦点');
    const edgeEndFail = new Fixture(); edgeEndFail.hasContributions = true; edgeEndFail.focusedRowKey = 'desktopPluginAddInstall';
    const failEndSteps = [];
    edgeEndFail.contributionFocusBridge.focus = (step) => { failEndSteps.push(step); return false; };
    need(edgeEndFail.moveNativeRowFocusEdge(true) === true && failEndSteps.join(',') === '-1' &&
      edgeEndFail.calls.join(',') === 'desktopPluginAddCreator' && edgeEndFail.lastNativeRowKey === 'desktopPluginAddCreator',
      '有贡献时 End 进入贡献区失败应退回原生末行');
    const edgeEndSolo = new Fixture(); edgeEndSolo.hasContributions = true; edgeEndSolo.creator = 0;
    edgeEndSolo.focusedRowKey = 'desktopPluginAddInstall';
    edgeEndSolo.contributionFocusBridge.focus = () => false;
    need(edgeEndSolo.moveNativeRowFocusEdge(true) === true && edgeEndSolo.calls.join(',') === 'desktopPluginAddInstall',
      '创作者不可用时 End 失败回退应落唯一可用原生行 install');

    // 有贡献时原生边界经真实贡献桥转交：成功/失败结果必须原样传递，绑定前不得抢占方向键。
    const bridgeOk = new Fixture(); bridgeOk.hasContributions = true; bridgeOk.focusedRowKey = 'desktopPluginAddCreator';
    const okSteps = [];
    bridgeOk.contributionFocusBridge.bind({}, (step) => { okSteps.push(step); return true; });
    need(bridgeOk.moveNativeRowFocus(1) === true && okSteps.join(',') === '1' && bridgeOk.calls.length === 0 &&
      bridgeOk.lastNativeRowKey === 'desktopPluginAddCreator',
      '有贡献时末行 ↓ 边界应把 +1 交给贡献区并以成功结果放行，且不抢原生焦点');
    const bridgeFail = new Fixture(); bridgeFail.hasContributions = true; bridgeFail.focusedRowKey = 'desktopPluginAddInstall';
    const failSteps = [];
    bridgeFail.contributionFocusBridge.bind({}, (step) => { failSteps.push(step); return false; });
    need(bridgeFail.moveNativeRowFocus(-1) === false && failSteps.join(',') === '-1' && bridgeFail.calls.length === 0 &&
      bridgeFail.lastNativeRowKey === 'desktopPluginAddInstall',
      '有贡献时首行 ↑ 边界应把 -1 交给贡献区并把失败结果原样透传（不锁死方向键）');
    const bridgeUnbound = new Fixture(); bridgeUnbound.hasContributions = true; bridgeUnbound.focusedRowKey = 'desktopPluginAddInstall';
    need(bridgeUnbound.moveNativeRowFocus(-1) === false && bridgeUnbound.calls.length === 0,
      '有贡献且贡献桥未绑定时边界不得抢焦点，应放行（不丢 ArkWeb 内部焦点）');
    const handoffUnbound = new Fixture();
    need(handoffUnbound.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_FIRST) === false,
      '贡献区归还没绑定处理器时不得抢焦点');

    // R453：贡献区 DOM 判定边界（或进入失败）后归还到原生行：FIRST/LAST/RESTORE，关闭/不可用时拒绝过期回焦。
    const handoffFirst = new Fixture(); handoffFirst.hasContributions = true; handoffFirst.lastNativeRowKey = 'desktopPluginAddCreator';
    handoffFirst.contributionFocusBridge.bindHandoff(handoffFirst, (edge) => handoffFirst.focusNativeRowFromContribution(edge));
    need(handoffFirst.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_FIRST) === true &&
      handoffFirst.calls.join(',') === 'desktopPluginAddInstall' && handoffFirst.keyboard === true &&
      handoffFirst.lastNativeRowKey === 'desktopPluginAddInstall',
      '贡献区首项 ↑ 归还 FIRST 应回原生首行 install 并转键盘模态');
    const handoffLast = new Fixture(); handoffLast.hasContributions = true;
    handoffLast.contributionFocusBridge.bindHandoff(handoffLast, (edge) => handoffLast.focusNativeRowFromContribution(edge));
    need(handoffLast.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_LAST) === true &&
      handoffLast.calls.join(',') === 'desktopPluginAddCreator' && handoffLast.lastNativeRowKey === 'desktopPluginAddCreator',
      '贡献区末项 ↓ 归还 LAST 应回原生末个可用行 creator');
    const handoffLastSolo = new Fixture(); handoffLastSolo.hasContributions = true; handoffLastSolo.creator = 0;
    handoffLastSolo.contributionFocusBridge.bindHandoff(handoffLastSolo, (edge) => handoffLastSolo.focusNativeRowFromContribution(edge));
    need(handoffLastSolo.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_LAST) === true &&
      handoffLastSolo.calls.join(',') === 'desktopPluginAddInstall',
      '创作者不可用时 LAST 应回唯一可用原生行 install');
    const handoffRestore = new Fixture(); handoffRestore.hasContributions = true;
    handoffRestore.lastNativeRowKey = 'desktopPluginAddInstall';
    handoffRestore.contributionFocusBridge.bindHandoff(handoffRestore, (edge) => handoffRestore.focusNativeRowFromContribution(edge));
    need(handoffRestore.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE) === true &&
      handoffRestore.calls.join(',') === 'desktopPluginAddInstall',
      '贡献区无可聚焦项归还 RESTORE 应退回进入前记录的原生行');
    const handoffRestoreCreator = new Fixture(); handoffRestoreCreator.hasContributions = true;
    handoffRestoreCreator.lastNativeRowKey = 'desktopPluginAddCreator';
    handoffRestoreCreator.contributionFocusBridge.bindHandoff(handoffRestoreCreator, (edge) => handoffRestoreCreator.focusNativeRowFromContribution(edge));
    need(handoffRestoreCreator.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE) === true &&
      handoffRestoreCreator.calls.join(',') === 'desktopPluginAddCreator',
      'RESTORE 应退回进入前记录的 creator 行');
    const handoffStaleRestore = new Fixture(); handoffStaleRestore.hasContributions = true; handoffStaleRestore.creator = 0;
    handoffStaleRestore.lastNativeRowKey = 'desktopPluginAddCreator';
    handoffStaleRestore.contributionFocusBridge.bindHandoff(handoffStaleRestore, (edge) => handoffStaleRestore.focusNativeRowFromContribution(edge));
    need(handoffStaleRestore.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE) === true &&
      handoffStaleRestore.calls.join(',') === 'desktopPluginAddInstall',
      'RESTORE 记录的旧行已禁用时应退回原生首行');
    const handoffClosed = new Fixture(); handoffClosed.hasContributions = true; handoffClosed.open = false;
    handoffClosed.contributionFocusBridge.bindHandoff(handoffClosed, (edge) => handoffClosed.focusNativeRowFromContribution(edge));
    need(handoffClosed.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_FIRST) === false &&
      handoffClosed.calls.length === 0 && handoffClosed.keyboard === false,
      '菜单已关闭时贡献区归还不得抢焦点（拒绝过期回焦）');
    const handoffDisabled = new Fixture(); handoffDisabled.hasContributions = true; handoffDisabled.canAdd = false;
    handoffDisabled.contributionFocusBridge.bindHandoff(handoffDisabled, (edge) => handoffDisabled.focusNativeRowFromContribution(edge));
    need(handoffDisabled.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_LAST) === false &&
      handoffDisabled.calls.length === 0,
      'canAdd=false 时贡献区归还不得抢焦点');
    // 桥的 handoff 与 focus 处理器互相独立；旧实例解绑不得清掉新实例绑定的处理器。
    const ownerA = {}; const ownerB = {};
    const shared = new Fixture(); const edgesSeen = [];
    shared.contributionFocusBridge.bindHandoff(ownerA, (edge) => { edgesSeen.push('A' + edge); return true; });
    shared.contributionFocusBridge.bindHandoff(ownerB, (edge) => { edgesSeen.push('B' + edge); return true; });
    shared.contributionFocusBridge.unbindHandoff(ownerA);
    const focusIndependent = [];
    shared.contributionFocusBridge.bind(ownerA, (step) => { focusIndependent.push(step); return true; });
    need(shared.contributionFocusBridge.handoff(handoff.DESKTOP_MANAGER_SLOT_HANDOFF_LAST) === true &&
      shared.contributionFocusBridge.focus(1) === true &&
      edgesSeen.join(',') === 'B' + handoff.DESKTOP_MANAGER_SLOT_HANDOFF_LAST && focusIndependent.join(',') === '1',
      '焦点桥 focus/handoff 绑定应互相独立，旧实例解绑不得清掉新实例处理器');
  } catch (error) {
    need(false, '方向键回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/**
 * surface R453 离线回放：Web 持焦期间受限导航键原生不消费、不抢焦，只在 DOM 写边界归还标识后把焦点交还
 * 原生（F→FIRST / L→LAST）；未持焦/失焦/换代/重置时一律不归还。
 */
function replaySurfaceAddMenuKeyHandoff(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ surface 离线回放：' + msg); };
  const readRaw = structMethod(source, 'readManagerSlotAddMenuBoundary');
  if (readRaw.length === 0) return ['✗ surface 离线回放：无法提取 readManagerSlotAddMenuBoundary'];
  // 同步化仅用于离线回放：去掉 async/await，让同一个 fake controller 同步返回 DOM 标识。
  const readSync = readRaw.replace(/^(  )(?:private\s+)?async\s+/m, '$1').replace(/\bawait\s+/g, '');
  const names = ['managerSlotFocusScriptResult', 'managerSlotAddMenuKeyArmed', 'resetManagerSlotAddMenuKeyState',
    'noteManagerSlotAddMenuNavigationKey', 'ensureManagerSlotAddMenuKeyBridge',
    'managerSlotAddMenuHandoffScript', 'managerSlotAddMenuKeyBridgeScript'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) return ['✗ surface 离线回放：无法提取 R453 添加菜单按键桥方法'];
  const bridgeStart = source.indexOf('export class DesktopManagerSlotFocusBridge {');
  const bridgeEnd = bridgeStart < 0 ? -1 : source.indexOf('\n}', bridgeStart);
  if (bridgeStart < 0 || bridgeEnd < 0) return ['✗ surface 离线回放：无法提取 DesktopManagerSlotFocusBridge'];
  const bridge = source.slice(bridgeStart, bridgeEnd + 2).replace(/^export\s+/, '');
  const constants = {};
  for (const name of ['DESKTOP_MANAGER_SLOT_HANDOFF_FIRST', 'DESKTOP_MANAGER_SLOT_HANDOFF_LAST',
    'DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE', 'MANAGER_SLOT_ADD_MENU_READ_DELAY_MS', 'MANAGER_SLOT_ADD_ACTIONS']) {
    const m = source.match(new RegExp('(?:export )?const ' + name + ': (?:number|string) = ([^;]+);'));
    if (!m) return ['✗ surface 离线回放：无法提取 ' + name];
    constants[name] = m[1];
  }
  let timers = []; let seq = 0; let Fixture;
  try {
    const src = [
      'const DESKTOP_MANAGER_SLOT_HANDOFF_FIRST = ' + constants.DESKTOP_MANAGER_SLOT_HANDOFF_FIRST + ';',
      'const DESKTOP_MANAGER_SLOT_HANDOFF_LAST = ' + constants.DESKTOP_MANAGER_SLOT_HANDOFF_LAST + ';',
      'const DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE = ' + constants.DESKTOP_MANAGER_SLOT_HANDOFF_RESTORE + ';',
      'const MANAGER_SLOT_ADD_MENU_READ_DELAY_MS = ' + constants.MANAGER_SLOT_ADD_MENU_READ_DELAY_MS + ';',
      'const MANAGER_SLOT_ADD_ACTIONS = ' + constants.MANAGER_SLOT_ADD_ACTIONS + ';',
      'const KeyType = { Down: 0, Up: 1 };',
      'const KeyCode = { KEYCODE_DPAD_UP: 2012, KEYCODE_DPAD_DOWN: 2013, KEYCODE_MOVE_HOME: 2004, KEYCODE_MOVE_END: 2005, KEYCODE_ENTER: 2054 };',
      bridge, 'class F {',
      '  alive = true; readyDoc = true; managerSlot = MANAGER_SLOT_ADD_ACTIONS; managerSlotProbe = false;',
      '  pageWebFocused = true; focusable = true; documentEpoch = 7;',
      '  managerSlotAddMenuKeySerial = 0; managerSlotAddMenuReadTimer = -1; managerSlotAddMenuBridgeEpoch = -1;',
      '  handoffs = []; focusRequests = []; scripts = []; token = ""; onRead = null;',
      '  focusBridge = new DesktopManagerSlotFocusBridge();',
      '  managerSlotMode() { return true; }',
      '  webFocusable() { return this.focusable; }',
      '  getUIContext() { return { getFocusController: () => ({ requestFocus: (id) => this.focusRequests.push(id) }) }; }',
      '  controller = { runJavaScript: (script) => { this.scripts.push(script);',
      '    if (script.includes("__DSHM_ADD_MENU_CYCLE__")) {',
      '      return { then: (fn) => { fn("true"); return { catch: () => {} }; }, catch: () => {} };',
      '    }',
      '    if (this.onRead) { const value = this.onRead(); if (value !== undefined) { return value; } }',
      '    return this.token; } };',
      ...methods, readSync, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      setTimeout: (fn, ms) => { seq += 1; timers.push({ id: seq, fn, ms, cleared: false }); return seq; },
      clearTimeout: (id) => { for (const t of timers) if (t.id === id) t.cleared = true; },
    });
  } catch (error) {
    return ['✗ surface 离线回放：装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const make = () => {
    const f = new Fixture();
    f.focusBridge.bindHandoff(f, (edge) => { f.handoffs.push(edge); return true; });
    return f;
  };
  const key = (code, extra) => Object.assign(
    { type: 0, keyCode: code, metaKey: 0, getModifierKeyState: () => false }, extra ?? {});
  const DOWN = 2013; const UP = 2012; const HOME = 2004; const END = 2005; const ENTER = 2054;
  const fire = (list) => { for (const t of list) { try { t.fn(); } catch (_) {} } };
  try {
    const gate = make();
    need(gate.managerSlotAddMenuKeyArmed() === true, 'Web 持焦且槽位面可聚焦时按键桥才应武装');
    gate.pageWebFocused = false;
    need(gate.managerSlotAddMenuKeyArmed() === false, 'Web 未持焦时不得武装按键桥');
    gate.pageWebFocused = true; gate.managerSlot = 'plugins.user.actions';
    need(gate.managerSlotAddMenuKeyArmed() === false, '非添加菜单槽位不得武装按键桥');
    gate.managerSlot = constants.MANAGER_SLOT_ADD_ACTIONS; gate.managerSlotProbe = true;
    need(gate.managerSlotAddMenuKeyArmed() === false, '探针槽位不得武装按键桥');
    gate.managerSlotProbe = false; gate.readyDoc = false;
    need(gate.managerSlotAddMenuKeyArmed() === false, '文档未就绪不得武装按键桥');
    gate.readyDoc = true; gate.focusable = false;
    need(gate.managerSlotAddMenuKeyArmed() === false, 'Web 不可聚焦不得武装按键桥');
    gate.focusable = true; gate.alive = false;
    need(gate.managerSlotAddMenuKeyArmed() === false, '已卸载面不得武装按键桥');

    // Web 未持焦：原生方向键 / Home / End 不挂桥、不装定时器、不归还，原样放行。
    timers = []; const unfocused = make(); unfocused.pageWebFocused = false;
    for (const code of [UP, DOWN, HOME, END]) unfocused.noteManagerSlotAddMenuNavigationKey(key(code));
    need(timers.length === 0 && unfocused.scripts.length === 0 && unfocused.handoffs.length === 0,
      'Web 未持焦时受限导航键不得挂桥或触发归还（放行不抢焦）');

    // 修饰键 / 非导航键 / 抬起：一律不挂桥。
    timers = []; const filtered = make();
    filtered.noteManagerSlotAddMenuNavigationKey(key(DOWN, { metaKey: 1 }));
    filtered.noteManagerSlotAddMenuNavigationKey(key(HOME, { getModifierKeyState: (mods) => mods.includes('Ctrl') }));
    filtered.noteManagerSlotAddMenuNavigationKey(key(END, { getModifierKeyState: (mods) => mods.includes('Alt') }));
    filtered.noteManagerSlotAddMenuNavigationKey(key(DOWN, { getModifierKeyState: (mods) => mods.includes('Shift') }));
    filtered.noteManagerSlotAddMenuNavigationKey(key(ENTER));
    filtered.noteManagerSlotAddMenuNavigationKey(key(DOWN, { type: 1 }));
    need(timers.length === 0 && filtered.scripts.length === 0 && filtered.handoffs.length === 0,
      '修饰键组合 / 非导航键 / 抬起事件不得挂桥');

    // Web 持焦：原生只记录并等 DOM 标识，不消费、不请求原生焦点；DOM 写 F / L 才归还对应原生边界。
    for (const [token, expected, label] of [['F', 1, 'F→FIRST'], ['L', 2, 'L→LAST'], ['"L"', 2, '带引号 L→LAST']]) {
      timers = []; const f = make(); f.token = token;
      f.noteManagerSlotAddMenuNavigationKey(key(DOWN));
      need(timers.length === 1 && timers[0].ms === 20 && f.scripts.length === 1 &&
        f.scripts[0].includes('__DSHM_ADD_MENU_CYCLE__'), 'Web 持焦按下 ↓ 应装 DOM 捕获期按键桥并延迟 20ms 读数');
      fire(timers.slice());
      need(f.scripts.length === 2 && f.scripts[1].includes('__DSHM_ADD_MENU_NATIVE_HANDOFF__'),
        '读数应走 DOM 边界归还标识脚本');
      need(f.handoffs.length === 1 && f.handoffs[0] === expected && f.focusRequests.length === 0 &&
        f.managerSlotAddMenuReadTimer === -1,
        'Web 持焦时原生不得抢焦点，DOM 标识 ' + label + ' 只归还原生边界一次');
      fire(timers.slice());
      need(f.handoffs.length === 1, '同一按键归还后旧 timer 不得重复归还（' + label + '）');
    }

    // DOM 在菜单内自行移动（无标识 / 非边界标识）：原生什么都不做。
    for (const token of ['', 'none', 'X', '"true"']) {
      timers = []; const f = make(); f.token = token;
      f.noteManagerSlotAddMenuNavigationKey(key(HOME));
      fire(timers.slice());
      need(f.handoffs.length === 0 && f.focusRequests.length === 0 && f.scripts.length === 2,
        'DOM 未写边界标识（' + JSON.stringify(token) + '）时原生不得归还或抢焦');
    }

    // 连按两键：旧 timer 作废，只按最后一键的最新世代归还一次。
    timers = []; const rapid = make(); rapid.token = 'F';
    rapid.noteManagerSlotAddMenuNavigationKey(key(DOWN));
    rapid.noteManagerSlotAddMenuNavigationKey(key(END));
    const rapidTimers = timers.slice();
    need(rapidTimers.length === 2 && rapidTimers[0].cleared && !rapidTimers[1].cleared &&
      rapid.scripts.filter((x) => x.includes('__DSHM_ADD_MENU_CYCLE__')).length === 1,
      '连按导航键应清旧 timer，按键桥每文档只装一次');
    fire(rapidTimers.slice());
    need(rapid.handoffs.join(',') === '1' && rapid.handoffs.length === 1,
      '连按两键只应按最新世代归还一次');

    // 读数前失焦 / 读数期间失焦 / reset：均不得归还过期焦点。
    timers = []; const blurredBefore = make(); blurredBefore.token = 'F';
    blurredBefore.noteManagerSlotAddMenuNavigationKey(key(DOWN));
    blurredBefore.pageWebFocused = false;
    fire(timers.slice());
    need(blurredBefore.handoffs.length === 0 && blurredBefore.scripts.length === 1,
      '读数前 Web 已失焦不得归还（不抢新焦点）');
    timers = []; const blurredDuring = make(); blurredDuring.token = 'F';
    blurredDuring.onRead = () => { blurredDuring.pageWebFocused = false; return 'F'; };
    blurredDuring.noteManagerSlotAddMenuNavigationKey(key(DOWN));
    fire(timers.slice());
    need(blurredDuring.handoffs.length === 0 && blurredDuring.focusRequests.length === 0,
      '读数期间 Web 失焦应丢弃过期标识，不得归还');
    timers = []; const resetF = make(); resetF.token = 'L';
    resetF.noteManagerSlotAddMenuNavigationKey(key(DOWN));
    const beforeReset = timers.slice();
    resetF.resetManagerSlotAddMenuKeyState();
    need(beforeReset[0].cleared && resetF.managerSlotAddMenuReadTimer === -1 &&
      resetF.managerSlotAddMenuBridgeEpoch === -1, 'reset 应撤销待跑 timer 并复位按键桥幂等标记');
    fire(beforeReset.slice());
    need(resetF.handoffs.length === 0 && resetF.scripts.length === 1,
      'reset 后旧 timer 不得归还焦点');
    resetF.noteManagerSlotAddMenuNavigationKey(key(DOWN));
    need(resetF.scripts.filter((x) => x.includes('__DSHM_ADD_MENU_CYCLE__')).length === 2 && timers.length > beforeReset.length,
      '换文档 / 重置后新按键应重新安装按键桥');
  } catch (error) {
    need(false, '回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/** pane 二级菜单离线回放：真实选中态尾勾选条件与点击动作必须按当前 tab 分发到对应二级页。 */
function replayPluginSecondaryMenu(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ pane 二级菜单离线回放：' + msg); };
  const method = structMethod(source, 'pluginSecondaryMenuItems');
  if (method.length === 0) return ['✗ pane 二级菜单离线回放：无法提取 pluginSecondaryMenuItems'];
  let Fixture;
  try {
    const src = ['class F {',
      '  tab = "entries"; calls = [];',
      '  selectSecondaryPage(tab) { this.calls.push(tab); }',
      method, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      $r: (name) => name,
    });
  } catch (error) {
    return ['✗ pane 二级菜单离线回放：装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  try {
    for (const tab of ['entries', 'settings']) {
      const f = new Fixture(); f.tab = tab;
      const list = f.pluginSecondaryMenuItems();
      need(Array.isArray(list) && list.length === 2, tab + '：应返回两项');
      if (!Array.isArray(list) || list.length !== 2) continue;
      const [first, second] = list;
      need(first.key === 'desktopPluginSecondaryEntries' && second.key === 'desktopPluginSecondarySettings' &&
        first.label === 'app.string.desktop_plugin_list_running' &&
        second.label === 'app.string.desktop_plugin_settings_plugin_configuration',
        tab + '：两项 key/label 接线不符');
      need(first.selected === (tab === 'entries') && second.selected === (tab === 'settings'),
        tab + '：选中态应落在当前二级页对应项（尾勾选条件）');
      need(typeof first.action === 'function' && typeof second.action === 'function',
        tab + '：两项应提供点击处理函数');
      if (typeof first.action === 'function' && typeof second.action === 'function') {
        first.action(); second.action();
        need(f.calls.join(',') === 'entries,settings', tab + '：处理函数应分别切到 entries/settings');
      }
    }
  } catch (error) {
    need(false, '回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/** pane 二级菜单离线回放（bindPopup）：键盘模态只由按键进入、指针退出；hover/焦点独立填充；行方向键环绕。 */
function replayPluginSecondaryMenuModality(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ pane 二级菜单离线回放：' + msg); };
  const names = ['pluginSecondaryMenuRowKey', 'pluginSecondaryMenuPopupKey', 'releasePluginMenuKeyboard',
    'cancelPluginSecondaryMenuRefocus', 'pluginSecondaryMenuCancelFocus', 'resetPluginMenuRows',
    'resetPluginMenuKeyboard', 'pluginSecondaryMenuRowIds', 'movePluginSecondaryMenuFocus',
    'pluginSecondaryMenuRowFill'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) {
    return ['✗ pane 二级菜单离线回放：无法提取键盘/鼠标模态 helper'];
  }
  const calls = [];
  let Fixture;
  try {
    const src = ['const KeyType = { Down: 0, Up: 1 };',
      'const KeyCode = { KEYCODE_ESCAPE: 2070, KEYCODE_DPAD_UP: 2012, KEYCODE_DPAD_DOWN: 2013, KEYCODE_MOVE_HOME: 2000, KEYCODE_MOVE_END: 2001 };',
      'const Color = { Transparent: "transparent" };',
      'const $r = (name) => name;',
      'class F {',
      '  busy = false; pluginMenuOpen = false; pluginSecondaryMenuKeyboard = false;',
      '  pluginMenuFocusRow = ""; pluginMenuHoverRow = "";',
      '  pluginMenuFocusTimer = -1; pluginMenuRevision = 0;',
      '  items = [{ key: "rowA", enabled: true }, { key: "rowB", enabled: true }, { key: "disabled", enabled: false }];',
      '  pluginSecondaryMenuItems() { return this.items; }',
      '  getUIContext() { return { getFocusController: () => ({ requestFocus: (id) => { calls.push(id); } }) }; }',
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      setTimeout: () => 1, clearTimeout: () => {}, calls,
    });
  } catch (error) {
    return ['✗ pane 二级菜单离线回放：装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const HOVER = 'app.color.desktop_surface_hover';
  try {
    // 指针打开：不得点亮键盘模态；hover 行独立点亮，焦点行在键盘模态前不亮；禁用行不亮。
    const pointer = new Fixture();
    pointer.releasePluginMenuKeyboard();
    pointer.pluginMenuOpen = true;
    pointer.pluginMenuFocusRow = 'rowA';
    need(pointer.pluginSecondaryMenuKeyboard === false && pointer.pluginSecondaryMenuRowFill('rowA', true) === 'transparent',
      '指针打开聚焦首项不得亮键盘填充');
    pointer.pluginMenuHoverRow = 'rowA';
    need(pointer.pluginSecondaryMenuRowFill('rowA', true) === HOVER, '指针 hover 应独立点亮行底');
    pointer.pluginMenuHoverRow = 'rowB';
    need(pointer.pluginSecondaryMenuRowFill('rowA', true) === 'transparent' &&
      pointer.pluginSecondaryMenuRowFill('rowB', true) === HOVER, 'hover 只点亮当前悬停行');
    need(pointer.pluginSecondaryMenuRowFill('rowB', false) === 'transparent' &&
      pointer.pluginSecondaryMenuRowFill('disabled', false) === 'transparent', '禁用行不得点亮 hover/焦点填充');
    // 弹层按键：普通按键进入键盘模态但不拦截；焦点行与 hover 行各自独立点亮。
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 999, stopPropagation: () => {} }) === false &&
      pointer.pluginSecondaryMenuKeyboard === true,
      '弹层按键应进入键盘模态（普通按键放行）');
    pointer.pluginMenuHoverRow = '';
    need(pointer.pluginSecondaryMenuRowFill('rowA', true) === HOVER, '键盘模态下焦点行应亮填充');
    // ↑↓/Home/End 在可用行间移动并首尾环绕，跳过禁用行。
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2013 }) === true && calls.join(',') === 'rowB',
      '↓ 应移到下一个可用行');
    pointer.pluginMenuFocusRow = 'rowB';
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2013 }) === true && calls.join(',') === 'rowA',
      '末个可用行 ↓ 应环绕到首行（跳过禁用行）');
    pointer.pluginMenuFocusRow = 'rowA';
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2012 }) === true && calls.join(',') === 'rowB',
      '首行 ↑ 应环绕到末个可用行');
    pointer.pluginMenuFocusRow = 'rowB';
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2000 }) === true && calls.join(',') === 'rowA', 'Home 应到首行');
    pointer.pluginMenuFocusRow = 'rowA';
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2001 }) === true && calls.join(',') === 'rowB', 'End 应到末个可用行');
    pointer.pluginMenuFocusRow = '';
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2013 }) === true && calls.join(',') === 'rowA',
      '焦点不在行内时 ↓ 应进首行');
    pointer.pluginMenuFocusRow = '';
    calls.length = 0;
    need(pointer.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2012 }) === true && calls.join(',') === 'rowB',
      '焦点不在行内时 ↑ 应进末个可用行');
    // KeyUp 不点亮、不移动、不关闭。
    calls.length = 0;
    const lifted = new Fixture();
    need(lifted.pluginSecondaryMenuPopupKey({ type: 1, keyCode: 2013 }) === false &&
      lifted.pluginSecondaryMenuPopupKey({ type: 1, keyCode: 2070 }) === false &&
      lifted.pluginSecondaryMenuKeyboard === false && calls.length === 0,
      'KeyUp 不应进入键盘模态、移动或关闭');
    // 锚点 helper（二级菜单触发器沿用）：按入进入模态、指针退出。
    const anchor = new Fixture();
    anchor.releasePluginMenuKeyboard();
    anchor.pluginSecondaryMenuRowKey({ type: 0 });
    need(anchor.pluginSecondaryMenuKeyboard === true,
      '锚点按下键盘应进入键盘模态');
    anchor.releasePluginMenuKeyboard();
    need(anchor.pluginSecondaryMenuKeyboard === false,
      '触摸/鼠标按下锚点应退出残留键盘模态');
    // 未开时 Esc 不吞键、不关闭、不排回焦。
    let idleStops = 0;
    const idle = new Fixture();
    need(idle.pluginSecondaryMenuRowKey({ type: 0, keyCode: 2070, stopPropagation: () => { idleStops++; } }) === false &&
      idle.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => { idleStops++; } }) === false &&
      idleStops === 0 && idle.pluginMenuOpen === false && idle.pluginMenuFocusTimer === -1,
      '菜单未开时 Esc 不得吞键、关闭或排回焦');
  } catch (error) {
    need(false, '回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/** pane 二级菜单离线回放（bindPopup）：打开前预聚焦触发钮；出现后首焦；Esc 关闭在弹层隐藏回调里下一帧回焦触发钮（无延时 timer / 复试）；用户新操作/选择/外点/过期不抢焦。 */
function replayPluginSecondaryMenuFocus(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ pane 二级菜单离线回放：' + msg); };
  const names = ['pluginSecondaryMenuRowKey', 'pluginSecondaryMenuPopupKey', 'releasePluginMenuKeyboard',
    'cancelPluginSecondaryMenuRefocus', 'resetPluginMenuRows', 'resetPluginMenuKeyboard',
    'pluginSecondaryMenuRowIds', 'movePluginSecondaryMenuFocus', 'pluginSecondaryMenuRowFill',
    'togglePluginSecondaryMenu', 'pluginSecondaryMenuAppeared', 'pluginSecondaryMenuDisappeared',
    'pluginSecondaryMenuInvalidate', 'pluginSecondaryMenuCancelFocus', 'schedulePluginSecondaryMenuFocus',
    'dismissPluginSecondaryMenuByEscape', 'refocusPluginSecondaryMenuTrigger', 'choosePluginSecondaryMenuItem'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) {
    return ['✗ pane 二级菜单离线回放：无法提取首项聚焦/关闭回焦 helper'];
  }
  const timers = new Map();
  const frames = [];
  const calls = [];
  const delays = [];
  const openAtRequest = [];
  const actions = [];
  const failNext = new Map();
  let seq = 0;
  let clock = 0;
  const setTimeoutFake = (fn, ms) => {
    const id = ++seq; const delay = Number(ms) || 0; delays.push(delay);
    timers.set(id, { fn, at: clock + delay }); return id;
  };
  const clearTimeoutFake = (id) => { timers.delete(id); };
  const runNext = () => {
    let bestId = -1; let best = null;
    for (const [id, t] of timers) { if (best === null || t.at < best.at) { best = t; bestId = id; } }
    if (best === null) return false;
    timers.delete(bestId); clock = best.at; best.fn(); return true;
  };
  let Fixture;
  try {
    const src = ['const KeyType = { Down: 0, Up: 1 };',
      'const KeyCode = { KEYCODE_ESCAPE: 2070, KEYCODE_DPAD_UP: 2012, KEYCODE_DPAD_DOWN: 2013, KEYCODE_MOVE_HOME: 2000, KEYCODE_MOVE_END: 2001 };',
      "const PLUGIN_PAGE_MENU_ID = 'desktopPluginPageMenu';",
      'class StartupFrameCallback { constructor(fn) { this.fn = fn; } }',
      'const Color = { Transparent: "transparent" };',
      'const $r = (name) => name;',
      'class F {',
      '  busy = false; active = true; pluginMenuOpen = false; pluginSecondaryMenuKeyboard = false;',
      '  pluginMenuFocusRow = ""; pluginMenuHoverRow = "";',
      '  pluginMenuFocusTimer = -1; pluginMenuRevision = 0; onRequest = null;',
      '  pluginMenuReturnFocus = false; pluginMenuRefocusToken = 0; pluginMenuOpenLast = false;',
      '  pluginMenuTriggerKeyDown = false;',
      '  items = [{ key: "desktopPluginSecondaryEntries", selected: true, action: () => { actions.push("entries"); } },',
      '    { key: "desktopPluginSecondarySettings", selected: false, action: () => { actions.push("settings"); } },',
      '    { key: "disabled", enabled: false, action: () => { actions.push("disabled"); } }];',
      '  pluginSecondaryMenuItems() { return this.items; }',
      '  getUIContext() { return { postFrameCallback: (cb) => { frames.push(cb); },',
      '    getFocusController: () => ({ requestFocus: (id) => {',
      '    calls.push(id); openAtRequest.push(this.pluginMenuOpen); const left = failNext.get(id) || 0;',
      '    if (left > 0) { failNext.set(id, left - 1); throw new Error("not mounted"); }',
      '    if (typeof this.onRequest === "function") { this.onRequest(id); } } }) }; }',
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      setTimeout: setTimeoutFake, clearTimeout: clearTimeoutFake, calls, openAtRequest, failNext, actions, frames,
    });
  } catch (error) {
    return ['✗ pane 二级菜单离线回放：首项聚焦装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const TRIGGER = 'desktopPluginPageMenu';
  const FIRST = 'desktopPluginSecondaryEntries';
  const reset = () => {
    timers.clear(); frames.length = 0; calls.length = 0; delays.length = 0; actions.length = 0;
    openAtRequest.length = 0; failNext.clear(); seq = 0; clock = 0;
  };
  const openMenu = (f) => { f.togglePluginSecondaryMenu(); f.pluginSecondaryMenuAppeared(); };
  const runAll = () => { let ran = 0; while (runNext()) ran += 1; return ran; };
  const runFrame = () => { const queued = frames.splice(0, frames.length); for (const cb of queued) cb.fn(); return queued.length; };
  try {
    // 打开：先 requestFocus 触发钮（此时弹层尚未展开），弹层出现后再延迟聚焦首项稳定 id。
    reset();
    const pointer = new Fixture();
    pointer.releasePluginMenuKeyboard();
    pointer.togglePluginSecondaryMenu();
    need(pointer.pluginMenuOpen === true && calls.length === 1 && calls[0] === TRIGGER &&
      openAtRequest[0] === false && frames.length === 0 && timers.size === 0,
      '打开弹层前须先 requestFocus 触发钮稳定 id（此时弹层尚未展开），且不排延时 timer');
    pointer.pluginSecondaryMenuAppeared();
    need(calls.length === 1, '首项聚焦应延迟到弹层挂载后再 requestFocus，不得当刻抢焦');
    runNext();
    need(calls.length === 2 && calls[1] === FIRST, '指针打开后弹层出现须显式 requestFocus 首项稳定 id（跳过禁用行）');
    need(pointer.pluginSecondaryMenuKeyboard === false, '指针打开聚焦首项不得点亮键盘填充');

    reset();
    const retry = new Fixture();
    openMenu(retry);
    failNext.set(FIRST, 1);
    runNext();
    need(calls.length === 2, '首拍因弹层未挂载抛错');
    runNext();
    need(calls.length === 3 && calls[2] === FIRST, '挂载未就绪须重试并把焦点落到首项');

    // Esc：自己关 + stopPropagation；当刻不抢焦、不排延时 timer；隐藏回调里下一帧 requestFocus 触发钮一次。
    reset();
    const esc = new Fixture();
    openMenu(esc);
    runNext();
    calls.length = 0; delays.length = 0; frames.length = 0;
    let stops = 0;
    need(esc.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => { stops++; } }) === true &&
      stops === 1 && esc.pluginMenuOpen === false && esc.pluginSecondaryMenuKeyboard === false &&
      esc.pluginMenuReturnFocus === true,
      '弹层 Esc 须 stopPropagation、吞键、立即收起受控弹层与键盘模态并标记待回焦');
    need(calls.length === 0 && timers.size === 0 && frames.length === 0 && esc.pluginMenuFocusTimer === -1,
      'Esc 当刻不得同步抢焦，也不得排 180ms 延时 timer 或复试');
    esc.pluginSecondaryMenuDisappeared();
    need(calls.length === 0 && frames.length === 1 && timers.size === 0 && esc.pluginMenuReturnFocus === false,
      '弹层隐藏回调须排下一帧回焦触发钮');
    runFrame();
    need(calls.join(',') === TRIGGER && frames.length === 0,
      '下一帧须用稳定触发 id requestFocus，不得依赖延时复试');
    esc.pluginSecondaryMenuDisappeared();
    runFrame();
    need(calls.length === 1, '隐藏回调重复投递不得重复回焦');

    // 用户新指针/按键操作在下一帧前到达：作废未执行的回焦。
    reset();
    const pointerCancel = new Fixture();
    openMenu(pointerCancel);
    runNext();
    calls.length = 0;
    pointerCancel.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => {} });
    pointerCancel.pluginSecondaryMenuDisappeared();
    pointerCancel.releasePluginMenuKeyboard();
    runFrame();
    need(calls.length === 0 && frames.length === 0, '指针进入/触摸触发钮须作废未执行的下一帧 Esc 回焦');

    reset();
    const keyCancel = new Fixture();
    openMenu(keyCancel);
    runNext();
    calls.length = 0;
    keyCancel.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => {} });
    keyCancel.pluginSecondaryMenuDisappeared();
    keyCancel.pluginSecondaryMenuRowKey({ type: 0, keyCode: 2013 });
    runFrame();
    need(calls.length === 0 && frames.length === 0, '用户按键须作废未执行的下一帧 Esc 回焦');

    // 外点/系统收起：同步关闭清行态，不排回焦。
    reset();
    const external = new Fixture();
    openMenu(external);
    runNext();
    external.pluginSecondaryMenuKeyboard = true;
    external.pluginMenuFocusRow = FIRST;
    external.pluginMenuHoverRow = 'desktopPluginSecondarySettings';
    external.pluginSecondaryMenuDisappeared();
    need(external.pluginMenuOpen === false && external.pluginSecondaryMenuKeyboard === false &&
      external.pluginMenuFocusRow === '' && external.pluginMenuHoverRow === '' &&
      frames.length === 0 && timers.size === 0,
      '外点/系统收起须同步关闭受控状态、清空行态并取消回焦');
    runFrame();
    need(calls.length === 2 && calls[calls.length - 1] === FIRST, '外点关闭不得产生触发钮回焦');

    // 选择条目：关、清行态、切页，不排回焦。
    reset();
    const chosen = new Fixture();
    openMenu(chosen);
    runNext();
    const chosenCalls = calls.length;
    chosen.choosePluginSecondaryMenuItem(chosen.items[1]);
    need(chosen.pluginMenuOpen === false && chosen.pluginSecondaryMenuKeyboard === false &&
      actions.join(',') === 'settings' && frames.length === 0 && timers.size === 0,
      '点击菜单行须收起受控弹层、清行态并保留切页动作，不得排回焦');
    chosen.pluginSecondaryMenuDisappeared();
    runFrame();
    need(calls.length === chosenCalls, '选中条目关闭不得把焦点抢回触发钮');

    // Esc 后立刻重开：旧下一帧回焦不得覆盖新一轮，首焦仍落首项。
    reset();
    const reopened = new Fixture();
    openMenu(reopened);
    runNext();
    reopened.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => {} });
    reopened.pluginSecondaryMenuDisappeared();
    reopened.togglePluginSecondaryMenu();
    reopened.pluginSecondaryMenuAppeared();
    const reopenedCalls = calls.length;
    runFrame();
    need(calls.length === reopenedCalls && reopened.pluginMenuOpen === true,
      'Esc 后立刻重开时旧回焦轮次不得覆盖新一轮');
    runNext();
    need(calls[calls.length - 1] === FIRST, '重开后首项聚焦仍须落在首项稳定 id');

    reset();
    const destroyed = new Fixture();
    openMenu(destroyed);
    destroyed.pluginSecondaryMenuInvalidate();
    runNext();
    need(calls.filter((id) => id === FIRST).length === 0, '销毁时须作废尚未触发的首项聚焦 timer');

    reset();
    const escDestroyed = new Fixture();
    openMenu(escDestroyed);
    runNext();
    calls.length = 0;
    escDestroyed.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => {} });
    escDestroyed.pluginSecondaryMenuDisappeared();
    escDestroyed.pluginSecondaryMenuInvalidate();
    runFrame();
    need(calls.length === 0 && frames.length === 0, '销毁/离开页面须作废尚未执行的下一帧 Esc 回焦');

    reset();
    const keyboardOpen = new Fixture();
    keyboardOpen.pluginSecondaryMenuRowKey({ type: 0, keyCode: 2013, stopPropagation: () => {} });
    openMenu(keyboardOpen);
    runNext();
    need(keyboardOpen.pluginSecondaryMenuKeyboard === true &&
      calls[calls.length - 1] === FIRST, '键盘打开须保留键盘模态并把焦点落到首项稳定 id');
  } catch (error) {
    need(false, '首项聚焦回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}
/** 触发器显式键盘激活回放：无修饰 Enter/小键盘 Enter/Space/↑↓ 打开（↑ 落末项、↓/Enter 落首项），keyup 清按下态，忙态/已开/长按不重入，Esc 未开不吞。 */
function replayPluginSecondaryMenuTriggerKey(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ pane 二级菜单触发器键离线回放：' + msg); };
  const names = ['pluginSecondaryMenuTriggerKey', 'pluginSecondaryMenuRowKey', 'plainMarketSourceKey',
    'togglePluginSecondaryMenu', 'cancelPluginSecondaryMenuRefocus', 'resetPluginMenuRows', 'resetPluginMenuKeyboard',
    'pluginSecondaryMenuCancelFocus', 'pluginSecondaryMenuRowIds', 'pluginSecondaryMenuAppeared',
    'schedulePluginSecondaryMenuFocus'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) {
    return ['✗ pane 二级菜单触发器键离线回放：无法提取触发器键/打开 helper'];
  }
  const timers = new Map();
  let seq = 0;
  const setTimeoutFake = (fn) => { const id = ++seq; timers.set(id, fn); return id; };
  const clearTimeoutFake = (id) => { timers.delete(id); };
  const runNext = () => { const first = timers.entries().next(); if (first.done) return false; timers.delete(first.value[0]); first.value[1](); return true; };
  const calls = [];
  let Fixture;
  try {
    const src = ['const KeyType = { Down: 0, Up: 1 };',
      'const KeyCode = { KEYCODE_ESCAPE: 2070, KEYCODE_DPAD_UP: 2012, KEYCODE_DPAD_DOWN: 2013,',
      '  KEYCODE_MOVE_HOME: 2000, KEYCODE_MOVE_END: 2001, KEYCODE_ENTER: 2054,',
      '  KEYCODE_NUMPAD_ENTER: 2055, KEYCODE_SPACE: 2050 };',
      "const PLUGIN_PAGE_MENU_ID = 'desktopPluginPageMenu';",
      'class F {',
      '  busy = false; active = true; pluginMenuOpen = false; pluginSecondaryMenuKeyboard = false;',
      '  pluginMenuFocusRow = ""; pluginMenuHoverRow = ""; pluginMenuFocusTimer = -1; pluginMenuRevision = 0;',
      '  pluginMenuTriggerKeyDown = false; pluginMenuOpenLast = false; pluginMenuReturnFocus = false; pluginMenuRefocusToken = 0;',
      '  items = [{ key: "first", enabled: true }, { key: "last", enabled: true }, { key: "disabled", enabled: false }];',
      '  pluginSecondaryMenuItems() { return this.items; }',
      '  getUIContext() { return { getFocusController: () => ({ requestFocus: (id) => { calls.push(id); } }) }; }',
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      setTimeout: setTimeoutFake, clearTimeout: clearTimeoutFake, calls,
    });
  } catch (error) {
    return ['✗ pane 二级菜单触发器键离线回放：装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const key = (type, keyCode, mods = []) => ({ type, keyCode, metaKey: 0, stopped: 0,
    stopPropagation() { this.stopped += 1; }, getModifierKeyState: (names) => mods.some((n) => names.includes(n)) });
  const reset = () => { timers.clear(); calls.length = 0; seq = 0; };
  try {
    for (const [code, label] of [[2054, 'Enter'], [2055, '小键盘 Enter'], [2050, 'Space']]) {
      reset();
      const f = new Fixture();
      const down = key(0, code);
      need(f.pluginSecondaryMenuTriggerKey(down) === true && down.stopped === 1 && f.pluginMenuOpen === true &&
        f.pluginSecondaryMenuKeyboard === true && f.pluginMenuTriggerKeyDown === true && calls[0] === 'desktopPluginPageMenu',
        label + ' 按下应显式打开并先聚焦触发钮稳定 id');
      const again = f.pluginSecondaryMenuTriggerKey(key(0, code));
      need(again === true && f.pluginMenuOpen === true && f.pluginMenuTriggerKeyDown === true,
        label + ' 长按重复/弹层已开不得再次切换关闭');
      need(f.pluginSecondaryMenuTriggerKey(key(1, code)) === true && f.pluginMenuTriggerKeyDown === false,
        label + ' keyup 应清按下态并吞键，交给 onClick 的 KEY 过滤防重复');
      f.pluginSecondaryMenuAppeared();
      runNext();
      need(calls[calls.length - 1] === 'first', label + ' 打开后首焦应落首项');
    }
    reset();
    const downArrow = new Fixture();
    need(downArrow.pluginSecondaryMenuTriggerKey(key(0, 2013)) === true && downArrow.pluginMenuOpen === true &&
      downArrow.pluginMenuOpenLast === false, '↓ 应打开并默认首焦首项');
    downArrow.pluginSecondaryMenuAppeared();
    runNext();
    need(calls[calls.length - 1] === 'first', '↓ 打开后首焦应落首项');
    reset();
    const upArrow = new Fixture();
    need(upArrow.pluginSecondaryMenuTriggerKey(key(0, 2012)) === true && upArrow.pluginMenuOpen === true &&
      upArrow.pluginMenuOpenLast === true, '↑ 应打开并标记末项');
    upArrow.pluginSecondaryMenuAppeared();
    runNext();
    need(calls[calls.length - 1] === 'last', '↑ 打开后首焦应落末个可用项（跳过禁用行）');
    for (const [mods, label] of [[['Shift'], 'Shift'], [['Ctrl'], 'Ctrl'], [['Alt'], 'Alt']]) {
      reset();
      const f = new Fixture();
      need(f.pluginSecondaryMenuTriggerKey(key(0, 2054, mods)) === false && f.pluginMenuOpen === false &&
        f.pluginSecondaryMenuKeyboard === false && calls.length === 0,
        label + '+Enter 等修饰组合不得触发打开或点亮键盘模态');
    }
    reset();
    const meta = new Fixture();
    const metaEvent = key(0, 2054); metaEvent.metaKey = 1;
    need(meta.pluginSecondaryMenuTriggerKey(metaEvent) === false && meta.pluginMenuOpen === false,
      'Meta+Enter 不得触发打开');
    reset();
    const busy = new Fixture(); busy.busy = true;
    need(busy.pluginSecondaryMenuTriggerKey(key(0, 2054)) === true && busy.pluginMenuOpen === false,
      '忙态不得打开弹层');
    reset();
    const upOnly = new Fixture();
    need(upOnly.pluginSecondaryMenuTriggerKey(key(1, 2054)) === true && upOnly.pluginMenuOpen === false &&
      upOnly.pluginMenuTriggerKeyDown === false, '无按下态的 keyup 只清态吞键、不得打开');
    reset();
    const idle = new Fixture();
    let idleStops = 0;
    const esc = key(0, 2070); esc.stopPropagation = () => { idleStops += 1; };
    need(idle.pluginSecondaryMenuTriggerKey(esc) === false && idleStops === 0 && idle.pluginMenuOpen === false,
      '菜单未开时 Esc 仍沿用行键不吞键、不打开');
  } catch (error) {
    need(false, '回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/** pane 二级菜单离线回放（bindPopup）：onWillDismiss 仅当前轮 PRESS_BACK 复用 Esc 收口并在隐藏回调下一帧回焦，外点/过期只关不抢焦。 */
function replayPluginSecondaryMenuWillDismiss(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ pane 二级菜单离线回放：' + msg); };
  const names = ['pluginSecondaryMenuRowKey', 'pluginSecondaryMenuPopupKey', 'releasePluginMenuKeyboard',
    'cancelPluginSecondaryMenuRefocus', 'resetPluginMenuRows', 'resetPluginMenuKeyboard',
    'pluginSecondaryMenuRowIds', 'pluginSecondaryMenuRowFill',
    'togglePluginSecondaryMenu', 'pluginSecondaryMenuAppeared', 'pluginSecondaryMenuDisappeared',
    'pluginSecondaryMenuInvalidate', 'pluginSecondaryMenuCancelFocus', 'schedulePluginSecondaryMenuFocus',
    'dismissPluginSecondaryMenuByEscape', 'refocusPluginSecondaryMenuTrigger', 'pluginSecondaryMenuWillDismiss'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) {
    return ['✗ pane 二级菜单离线回放：无法提取 onWillDismiss 收口 helper'];
  }
  const timers = new Map();
  const frames = [];
  const calls = [];
  const durations = [];
  let seq = 0;
  let clock = 0;
  const setTimeoutFake = (fn, ms) => {
    const id = ++seq;
    const delay = Number(ms) || 0;
    durations.push(delay);
    timers.set(id, { fn, at: clock + delay });
    return id;
  };
  const clearTimeoutFake = (id) => { timers.delete(id); };
  const runNext = () => {
    let bestId = -1; let best = null;
    for (const [id, t] of timers) { if (best === null || t.at < best.at) { best = t; bestId = id; } }
    if (best === null) return false;
    timers.delete(bestId); clock = best.at; best.fn(); return true;
  };
  let Fixture;
  try {
    const src = ['const KeyType = { Down: 0, Up: 1 };',
      'const KeyCode = { KEYCODE_ESCAPE: 2070, KEYCODE_DPAD_UP: 2012, KEYCODE_DPAD_DOWN: 2013, KEYCODE_MOVE_HOME: 2000, KEYCODE_MOVE_END: 2001 };',
      'const DismissReason = { PRESS_BACK: 1, TOUCH_OUTSIDE: 2 };',
      "const PLUGIN_PAGE_MENU_ID = 'desktopPluginPageMenu';",
      'class StartupFrameCallback { constructor(fn) { this.fn = fn; } }',
      'const Color = { Transparent: "transparent" };',
      'const $r = (name) => name;',
      'class F {',
      '  busy = false; active = true; pluginMenuOpen = false; pluginSecondaryMenuKeyboard = false;',
      '  pluginMenuFocusRow = ""; pluginMenuHoverRow = "";',
      '  pluginMenuFocusTimer = -1; pluginMenuRevision = 0; onRequest = null;',
      '  pluginMenuReturnFocus = false; pluginMenuRefocusToken = 0;',
      '  items = [{ key: "desktopPluginSecondaryEntries", selected: true, action: () => {} },',
      '    { key: "desktopPluginSecondarySettings", selected: false, action: () => {} },',
      '    { key: "disabled", enabled: false, action: () => {} }];',
      '  pluginSecondaryMenuItems() { return this.items; }',
      '  getUIContext() { return { postFrameCallback: (cb) => { frames.push(cb); },',
      '    getFocusController: () => ({ requestFocus: (id) => {',
      '    calls.push(id); if (typeof this.onRequest === "function") { this.onRequest(id); } } }) }; }',
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      setTimeout: setTimeoutFake, clearTimeout: clearTimeoutFake, calls, frames,
    });
  } catch (error) {
    return ['✗ pane 二级菜单离线回放：onWillDismiss 装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  const TRIGGER = 'desktopPluginPageMenu';
  const FIRST = 'desktopPluginSecondaryEntries';
  const reset = () => { timers.clear(); frames.length = 0; calls.length = 0; durations.length = 0; seq = 0; clock = 0; };
  const openMenu = (f) => { f.togglePluginSecondaryMenu(); f.pluginSecondaryMenuAppeared(); };
  const runFrame = () => { const queued = frames.splice(0, frames.length); for (const cb of queued) cb.fn(); return queued.length; };
  try {
    // 平板系统先关：PRESS_BACK 复用 Esc 收口（清行态/递增轮次/标记待回焦）并放行 action.dismiss；隐藏回调下一帧回焦。
    reset();
    const press = new Fixture();
    openMenu(press);
    runNext();
    const pressRound = press.pluginMenuRevision;
    const pressHandler = press.pluginSecondaryMenuWillDismiss(pressRound);
    press.pluginSecondaryMenuKeyboard = true;
    press.pluginMenuFocusRow = FIRST;
    press.pluginMenuHoverRow = 'desktopPluginSecondarySettings';
    calls.length = 0;
    let pressDismissed = 0;
    pressHandler({ reason: 1, dismiss: () => { pressDismissed++; } });
    need(pressDismissed === 1, 'PRESS_BACK 须调用 action.dismiss 让系统完成关闭');
    need(press.pluginMenuOpen === false && press.pluginSecondaryMenuKeyboard === false &&
      press.pluginMenuFocusRow === '' && press.pluginMenuHoverRow === '' &&
      press.pluginMenuRevision === pressRound + 1 && press.pluginMenuReturnFocus === true &&
      calls.length === 0 && timers.size === 0 && frames.length === 0,
      'PRESS_BACK 须复用 Esc 收口受控状态/清行态并递增轮次、标记待回焦，不得当刻同步回焦或排延时 timer');
    press.pluginSecondaryMenuDisappeared();
    need(calls.length === 0 && frames.length === 1, 'PRESS_BACK 后系统隐藏回调须排下一帧回焦');
    runFrame();
    need(calls.join(',') === TRIGGER && frames.length === 0,
      'PRESS_BACK 隐藏后下一帧须回焦触发钮稳定 id');

    // 外点：只关不抢焦，同步清行态，不排回焦。
    reset();
    const outside = new Fixture();
    openMenu(outside);
    runNext();
    outside.pluginSecondaryMenuKeyboard = true;
    outside.pluginMenuFocusRow = FIRST;
    outside.pluginMenuHoverRow = 'desktopPluginSecondarySettings';
    calls.length = 0;
    let outsideDismissed = 0;
    outside.pluginSecondaryMenuWillDismiss(outside.pluginMenuRevision)({ reason: 2, dismiss: () => { outsideDismissed++; } });
    need(outsideDismissed === 1 && outside.pluginMenuOpen === false &&
      outside.pluginSecondaryMenuKeyboard === false && outside.pluginMenuFocusRow === '' &&
      outside.pluginMenuHoverRow === '' && frames.length === 0 && timers.size === 0 && calls.length === 0,
      '外点须正常 action.dismiss() 并同步清行态，不得排触发钮回焦或当刻抢焦');
    outside.pluginSecondaryMenuDisappeared();
    runFrame();
    need(calls.length === 0, '外点关闭不得回焦触发钮');

    // 过期轮次：旧弹层回调不得收口已重开的新一轮，也不得抢焦。
    reset();
    const stale = new Fixture();
    openMenu(stale);
    runNext();
    const oldHandler = stale.pluginSecondaryMenuWillDismiss(stale.pluginMenuRevision);
    stale.pluginSecondaryMenuDisappeared();
    openMenu(stale);
    runNext();
    const newRound = stale.pluginMenuRevision;
    const staleCalls = calls.length;
    let staleDismissed = 0;
    oldHandler({ reason: 1, dismiss: () => { staleDismissed++; } });
    need(staleDismissed === 1 && stale.pluginMenuOpen === true && stale.pluginMenuRevision === newRound &&
      frames.length === 0 && calls.length === staleCalls && stale.pluginMenuReturnFocus === false,
      '过期轮次 PRESS_BACK 不得收口/回焦新弹层，只放行自身 action.dismiss()');

    // 双路投递：Esc 按键已收口后系统 PRESS_BACK 才到，只保留一次回焦。
    reset();
    const dual = new Fixture();
    openMenu(dual);
    runNext();
    const dualHandler = dual.pluginSecondaryMenuWillDismiss(dual.pluginMenuRevision);
    dual.pluginSecondaryMenuPopupKey({ type: 0, keyCode: 2070, stopPropagation: () => {} });
    calls.length = 0;
    let dualDismissed = 0;
    dualHandler({ reason: 1, dismiss: () => { dualDismissed++; } });
    need(dualDismissed === 1 && dual.pluginMenuOpen === false && frames.length === 0 && timers.size === 0,
      'Esc 按键与 PRESS_BACK 双路投递只允许排一次触发钮回焦');
    dual.pluginSecondaryMenuDisappeared();
    runFrame();
    need(calls.join(',') === TRIGGER, '双路投递的 Esc/PRESS_BACK 只回焦触发钮一次');
    dual.pluginSecondaryMenuDisappeared();
    runFrame();
    need(calls.length === 1, '双路投递后重复隐藏回调不得再次回焦');
  } catch (error) {
    need(false, 'onWillDismiss 回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}
/** pane 二级菜单离线回放：宽度按最宽文案 + 选中尾勾槽计算，并夹在 144..360 与面板可用宽内。 */
function replayPluginSecondaryMenuWidth(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ pane 二级菜单离线回放：' + msg); };
  const names = ['pluginSecondaryMenuItems', 'pluginSecondaryMenuTextWidth', 'desktopMenuRowsWidth', 'pluginSecondaryMenuWidth', 'resourceText'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) {
    return ['✗ pane 二级菜单离线回放：无法提取二级菜单宽度 helper'];
  }
  let Fixture;
  try {
    const src = ['const Fs = { COMPACT: 13 };', 'class F {',
      "  tab = 'entries'; paneWidth = 500; calls = [];",
      "  labels = { 'app.string.desktop_plugin_list_running': 'AAAAAAAAAA',",
      "    'app.string.desktop_plugin_settings_plugin_configuration': 'B' };",
      '  selectSecondaryPage(tab) { this.calls.push(tab); }',
      '  getUIContext() { return { px2vp: (n) => n,',
      '    getMeasureUtils: () => ({ measureText: (o) => String(o.textContent).length * 13 }),',
      '    getHostContext: () => ({ resourceManager: { getStringSync: (id) => this.labels[id] } }) }; }',
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), {
      $r: (name) => ({ id: name }),
    });
  } catch (error) {
    return ['✗ pane 二级菜单离线回放：宽度装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  try {
    const selected = new Fixture(); selected.tab = 'entries';
    need(selected.pluginSecondaryMenuWidth() === 174,
      '选中行应计入尾勾槽（24 + 文案 + 20；长文案不被截断）');
    const plain = new Fixture(); plain.tab = 'settings';
    need(plain.pluginSecondaryMenuWidth() === 154, '未选中长行不应预留尾勾槽');
    const long = new Fixture(); long.tab = 'entries'; long.labels['app.string.desktop_plugin_list_running'] = 'A'.repeat(40);
    need(long.pluginSecondaryMenuWidth() === 360, '超长文案应钳到 360 上限（Menu.module.css .list max-width）并由普通行单行省略');
    const narrow = new Fixture(); narrow.tab = 'entries'; narrow.paneWidth = 260;
    narrow.labels['app.string.desktop_plugin_list_running'] = 'A'.repeat(40);
    need(narrow.pluginSecondaryMenuWidth() === 236, '窄面板应钳到 paneWidth - 24，避免溢出');
  } catch (error) {
    need(false, '宽度回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

/** 键鼠混合：鼠标打开自动聚焦不亮焦点 wash，按键后转为键盘可见焦点；禁用行不亮；close 清状态。 */
function replayAddMenuFocusModality(source) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ addMenu 离线回放：' + msg); };
  const names = ['noteKeyboardNavigation', 'focusRowEnter', 'focusRowLeave', 'close'];
  const methods = names.map((name) => structMethod(source, name));
  if (methods.some((body) => body.length === 0)) return ['✗ addMenu 离线回放：无法提取键盘/指针模态方法'];
  let Fixture;
  try {
    const src = ['class F {',
      "  open = true; keyboard = false; canAdd = true; revision = 0; focusTimer = -1; hoverRow = ''; focusRow = ''; focusedRowKey = '';",
      ...methods, '}', 'F;'].join('\n');
    Fixture = runInNewContext(stripTypeScriptTypes(src, { mode: 'strip' }), { clearTimeout: () => {} });
  } catch (error) {
    return ['✗ addMenu 离线回放：模态装载失败（' + (error instanceof Error ? error.message : String(error)) + '）'];
  }
  try {
    const mouse = new Fixture();
    mouse.focusRowEnter('rowA', true);
    need(mouse.focusRow === '' && mouse.focusedRowKey === 'rowA',
      '鼠标打开时弹层自动聚焦不应点亮键盘焦点 wash');
    mouse.noteKeyboardNavigation();
    need(mouse.keyboard === true && mouse.focusRow === 'rowA', '按键后已聚焦行应转为键盘可见焦点');
    mouse.focusRowEnter('rowB', true);
    need(mouse.focusRow === 'rowB' && mouse.focusRowLeave('rowA') === undefined && mouse.focusRow === 'rowB',
      '键盘导航到新行后焦点 wash 应跟到新行，旧行失焦不得清掉新行');
    mouse.focusRowLeave('rowB');
    need(mouse.focusRow === '' && mouse.focusedRowKey === '', '失焦应清空当前焦点 wash 与焦点归属');
    mouse.focusRowEnter('rowDisabled', false);
    need(mouse.focusRow === '' && mouse.focusedRowKey === '', '禁用行聚焦不得点亮 wash 或记入焦点归属');
    const kb = new Fixture(); kb.keyboard = true; kb.hoverRow = 'rowA'; kb.focusRowEnter('rowA', true);
    need(kb.focusRow === 'rowA', '键盘打开聚焦首行应点亮对应行 wash');
    kb.close();
    need(kb.keyboard === false && kb.focusRow === '' && kb.focusedRowKey === '' && kb.hoverRow === '',
      'close() 应复位键盘模态、焦点 wash、焦点归属与 hover');
  } catch (error) {
    need(false, '模态回放异常：' + (error instanceof Error ? error.message : String(error)));
  }
  return problems;
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push('✗ ' + msg); };

  // ── 1. DesktopNativePluginSurface：NavCell + 失败重试钮 ──────────────────────
  {
    const s = t.surface ?? '';
    need(s.includes("@State private sectionHover: string = '';"), 'surface：缺少分区导航 hover 状态 sectionHover');
    const seg = slice(s,
      'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {\n              Text(safeDesktopNativePluginLabel(row.label, row.id))',
      ['.onClick((): void => { this.choose(row.id); })']) ?? '';
    need(seg.length > 0, 'surface：找不到设置分区导航钮段');
    if (seg.length > 0) {
      need(!seg.includes('.border('), 'surface：NavCell 仍画未选中描边（WebUI .navCell border:none）');
      need(seg.includes("this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') :"),
        'surface：NavCell 选中态底色 desktop_settings_nav_selected 回退');
      need(seg.includes("this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent)"),
        'surface：NavCell 未选中 hover 应自绘 desktop_surface_hover');
      need(seg.includes(".hoverEffect(HoverEffect.None)") && !seg.includes("HoverEffect.Auto"),
        'surface：NavCell 须 HoverEffect.None（关闭系统灰底）');
      need(seg.includes(".onHover((hovered: boolean): void => {"), 'surface：NavCell 缺少 onHover 接线');
      // R19 几何/字重/无障碍保留
      need(seg.includes('.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)'),
        'surface：NavCell 14/22/400 回退');
      need(seg.includes('.height(40)') &&
        seg.includes('.padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)'),
        'surface：NavCell h40/r12/pad 9 16 9 12 回退');
      need(seg.includes('.accessibilitySelected(this.selected === row.id)') &&
        seg.includes('safeDesktopNativePluginLabel(row.label, row.id)'),
        'surface：NavCell 选中态/读屏名回退');
    }

    const retry = slice(s, '.key(\'desktopNativePluginSurfaceRetry\')', ['.onClick((): void => { this.reload(); })']) ?? '';
    need(retry.length > 0, 'surface：找不到插件面失败态重试钮');
    if (retry.length > 0) {
      need(retry.includes('.height(36).fontSize(Fs.SECONDARY)'), 'surface 重试钮：应为 h36 / 14 号（Button.md）');
      need(retry.includes('.borderRadius(Radius.M)'), 'surface 重试钮：应为 r12（Radius.M）');
      need(!retry.includes('borderRadius(10)'), 'surface 重试钮：残留旧 borderRadius(10)');
      need(!retry.includes('fontSize(Fs.COMPACT)'), 'surface 重试钮：残留旧 13 号（Fs.COMPACT）');
      need(retry.includes('.fontColor($r(\'sys.color.font_primary\'))') &&
        retry.includes("border({ width: 0.5, color: $r('app.color.workspace_border') })"),
        'surface 重试钮：正文/描边回退');
    }
  }

  // ── 2. DesktopPluginManagerSlot：失败卡重试前景 ──────────────────────────────
  {
    const s = t.slot ?? '';
    const retry = slice(s, "Button($r('app.string.desktop_plugin_manager_slot_retry')",
      ['.onClick((): void => { this.retry(); })']) ?? '';
    need(retry.length > 0, 'slot：找不到失败卡重试按钮');
    if (retry.length > 0) {
      need(retry.includes(".fontColor($r('app.color.desktop_state_business_primary'))"),
        'slot 重试钮：前景应取 desktop_state_business_primary（不得继承系统蓝）');
      need(!retry.includes('ButtonStyleMode.EMPHASIZED'), 'slot 重试钮：不得回退系统强调样式');
      need(retry.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
        'slot 重试钮：焦点环回退');
    }
  }

  // ── 3. DesktopPluginAddMenu：弹层行 hover/focus + 图标前景 + 几何 ─────────────
  {
    const s = t.addMenu ?? '';
    need(/@State private \w*(?:hover|focus|active)\w*: string = '';/i.test(s),
      'addMenu：缺少弹层行 hover/键盘焦点状态');
    const row = slice(s, 'private MenuRow(', ['@Builder\n  private Popup()']) ?? '';
    need(row.length > 0, 'addMenu：找不到 MenuRow builder');
    if (row.length > 0) {
      need(row.includes(".colorFilter($r('app.color.desktop_menu_icon'))") &&
        !row.includes('desktop_surface_label_primary_dimmed'),
        'addMenu 弹层行：图标应 colorFilter 到菜单图标 desktop_menu_icon（不再用 label_primary_dimmed）');
      need(row.includes('.borderRadius(Radius.M)') && !row.includes('.borderRadius(Radius.S)'),
        'addMenu 弹层行：圆角应为 Radius.M（不再用 Radius.S）');
      need(row.includes('Text(title).fontSize(Fs.COMPACT).lineHeight(20)'),
        'addMenu 弹层行：标题应为 Fs.COMPACT / 20');
      need(row.includes("Text(this.actionDescription(creatorRow, this.creator)).fontSize(Fs.CAPTION).lineHeight(18)\n" +
        "            .fontColor($r('app.color.desktop_surface_label_secondary')).wordBreak(WordBreak.BREAK_WORD)\n" +
        '            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })'),
        'addMenu 弹层行：说明应为 12/18、label-secondary、最多两行，并按原版 overflow-wrap:anywhere 折行（WordBreak.BREAK_WORD）');
      const pad = row.match(/\.padding\(\{([^}]*)\}\)/);
      const padOk = pad !== null &&
        /top:\s*6\b/.test(pad[1]) && /bottom:\s*6\b/.test(pad[1]) &&
        /left:\s*12\b/.test(pad[1]) && /right:\s*12\b/.test(pad[1]);
      need(padOk, 'addMenu 弹层行：内边距应上下 6、左右 12');
      const bgStart = row.indexOf('.backgroundColor(');
      const bgEnd = row.indexOf('Color.Transparent)', bgStart);
      const bg = bgStart >= 0 && bgEnd > bgStart ? row.slice(bgStart, bgEnd + 'Color.Transparent)'.length) : '';
      need(bg.includes("$r('app.color.desktop_surface_hover')") && bg.includes('rowEnabled(creatorRow)'),
        'addMenu 弹层行：hover/键盘 focus 且行可用时才自绘 desktop_surface_hover（禁用行不亮）');
      need(row.includes('.onHover('), 'addMenu 弹层行：缺少 onHover 接线');
      need(row.includes('.onFocus(') && row.includes('.onBlur('),
        'addMenu 弹层行：键盘 focus 缺少 onFocus/onBlur 接线');
      need(row.includes('.hoverEffect(HoverEffect.None)') && !row.includes('hoverEffect(HoverEffect.Auto)'),
        'addMenu 弹层行：须 HoverEffect.None（关闭系统灰底）');
      need(row.includes('.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)'),
        'addMenu 弹层行：R400 无蓝环，焦点环必须零描边（仅用填充表示键盘焦点）');
      need(row.includes('.enabled(this.rowEnabled(creatorRow))') &&
        !row.includes('.opacity(this.rowEnabled(creatorRow) ? 1 : 0.4)'),
        'addMenu 弹层行：禁用行只靠 Button 原生 enabled(false) 单层 0.4（Menu.module.css .item:disabled），禁止再叠乘 opacity(0.4)');
      need(row.includes('this.focusRowEnter(id, this.rowEnabled(creatorRow))') && row.includes('this.focusRowLeave(id)'),
        'addMenu 弹层行：键盘焦点 wash 须走模态门控 helper');
      need(s.includes('private noteKeyboardNavigation(): void {') && s.includes('private popupKey(event: KeyEvent): boolean {') &&
        /\.onKeyPreIme\([\s\S]{0,120}this\.popupKey\(event\)/.test(s) &&
        /popupKey\([\s\S]{0,700}noteKeyboardNavigation\(\)/.test(s) &&
        /popupKey\([\s\S]{0,900}KEYCODE_DPAD_UP[\s\S]{0,200}KEYCODE_DPAD_DOWN/.test(s),
        'addMenu 弹层：Popup onKeyPreIme 应切到键盘模态并捕获方向键');
      need(s.includes('private moveNativeRowFocus(step: number): boolean {') &&
        s.includes('private moveNativeRowFocusEdge(') && s.includes('private contributionsPresent(): boolean {') &&
        s.includes('Number(area.height) > 0') && s.includes('KEYCODE_MOVE_HOME') && s.includes('KEYCODE_MOVE_END'),
        'addMenu 弹层：方向键 / Home / End 须按真实贡献内容高度决定环绕或放行，不锁死不抢 ArkWeb');
      need((s.match(/\.enabled\(this\.canAdd\)/g) ?? []).length === 2 && !s.includes('.opacity(this.canAdd ? 1 : 0.4)'),
        'addMenu：split 两段禁用只靠 Button 原生 enabled(false) 单层 0.4（Button.module.css .button:disabled），禁止再叠乘 opacity(0.4)');
      need(row.includes('.accessibilityText(title).accessibilityDescription(this.actionDescription(creatorRow, this.creator))') &&
        row.includes('if (creatorRow) { this.create(); }') && row.includes('this.install();'),
        'addMenu 弹层行：读屏/点击动作回退');
    }
    problems.push(...replayAddMenuFocus(s));
    problems.push(...replayAddMenuFocusModality(s));
    problems.push(...replayAddMenuArrowNavigation(s, t.surface ?? ''));
    // R453：surface 添加菜单槽位面 Web 持焦时原生不消费受限导航键，只读 DOM 边界标识归还原生（放行不抢焦）。
    need(/\.onKeyPreIme\(\(event: KeyEvent\): boolean => \{[\s\S]{0,400}this\.noteManagerSlotAddMenuNavigationKey\(event\);/.test(t.surface ?? ''),
      'surface pageWeb：onKeyPreIme 应记录添加菜单受限导航键（交由 DOM 判定边界，原生不消费）');
    problems.push(...replaySurfaceAddMenuKeyHandoff(t.surface ?? ''));
    // split group 语义保留（R20 focus-roles）
    need(s.includes(".accessibilityGroup(false).accessibilityLevel('yes').accessibilityText($r('app.string.desktop_plugin_install_add'))"),
      'addMenu：split 分组语义回退');
  }

  // ── 4. DesktopCordisControl：折叠入口前景 ────────────────────────────────────
  {
    const s = t.cordis ?? '';
    const entry = slice(s, "Image($r('app.media.dsh_cordis_plugin_outline'))", ['if (!this.collapsed) {']) ?? '';
    need(entry.length > 0, 'cordis：找不到折叠入口图标');
    if (entry.length > 0) {
      need(entry.includes(".colorFilter($r('sys.color.font_primary'))"),
        'cordis 折叠入口：图标应 colorFilter 到 sys.color.font_primary（.badge label-primary）');
    }
    need(s.includes("Text('Cordis Plugin').fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))"),
      'cordis 折叠入口：文本应显式 fontColor(sys.color.font_primary)');
    need(s.includes(".key('desktopCordisToggle')"), 'cordis：折叠入口 key 回退');
    need(s.includes(".hoverEffect(HoverEffect.None)"), 'cordis：折叠入口应 HoverEffect.None');
    // R19 文字动作胶囊保留
    need(s.includes("Text(label).fontSize(Fs.MICRO).lineHeight(18).fontColor($r('sys.color.font_secondary'))"),
      'cordis：R19 文字动作胶囊 11/18 label-secondary 回退');
  }

  // ── 5. DesktopSchedulePane：筛选 chip hover ─────────────────────────────────
  {
    const s = t.schedule ?? '';
    need(s.includes("@State private filterHover: string = '';"), 'schedule：缺少筛选 chip hover 状态 filterHover');
    const chip = slice(s, ".key('desktopScheduleFilter-' + item)",
      ['.onClick((): void => {\n              this.takePendingLocation();']) ?? '';
    need(chip.length > 0, 'schedule：找不到筛选 chip 段');
    if (chip.length > 0) {
      need(chip.includes('.backgroundColor(this.filter === item || this.filterHover === item ?') &&
        chip.includes("$r('app.color.desktop_surface_hover') : Color.Transparent)"),
        'schedule 筛选 chip：选中/未选中 hover 均应取 desktop_surface_hover');
      need(chip.includes('.hoverEffect(HoverEffect.None)') && !chip.includes('hoverEffect(HoverEffect.Auto)'),
        'schedule 筛选 chip：须 HoverEffect.None（关闭系统灰底）');
      need(chip.includes('.onHover((hovered: boolean): void => {'), 'schedule 筛选 chip：缺少 onHover 接线');
      need(chip.includes('.accessibilitySelected(this.filter === item)') &&
        chip.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
        'schedule 筛选 chip：选中态/焦点环回退');
    }
    // R20 虚拟化 / 新建 split 保留
    need(s.includes('LazyForEach(this.rowSource,') && s.includes(".key('desktopScheduleNewMore')"),
      'schedule：R20 虚拟化或新建 split 回退');
  }

  // ── 6. DesktopPluginsPane：基础设置卡行 ──────────────────────────────────────
  {
    const s = t.pane ?? '';
    const basic = slice(s, 'private BasicSettingsCards() {', ['\n  }']) ?? '';
    need(basic.length > 0, 'pane：找不到 private BasicSettingsCards() 区域');
    if (basic.length > 0) {
      need(basic.includes('Text(this.basicTitle(scope)).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)'),
        'pane 基础设置卡：标题字号/行高应 Fs.SECONDARY/DESKTOP_TYPE_SMALL_LINE');
      need(basic.includes('desktop_surface_label_primary'),
        'pane 基础设置卡：标题色应为 desktop_surface_label_primary');
      need(basic.includes('Text(this.basicSummary(scope)).fontSize(Fs.COMPACT).lineHeight(18)'),
        'pane 基础设置卡：摘要字号/行高应 Fs.COMPACT/18');
      need(basic.includes('desktop_surface_label_tertiary'),
        'pane 基础设置卡：摘要色应为 desktop_surface_label_tertiary');
      need(basic.includes('.width(48).height(48)'),
        'pane 基础设置卡：图标尺寸应 48x48');
      need(basic.includes('Radius.L'),
        'pane 基础设置卡：图标圆角应为 Radius.L');
      need(basic.includes('desktop_hairline_l3'),
        'pane 基础设置卡：描边色应为 desktop_hairline_l3');
      need(basic.includes('Row({ space: 14 })'),
        'pane 基础设置卡：图文间距应 Row({ space: 14 })');
      need(basic.includes('Column({ space: 2 })'),
        'pane 基础设置卡：行间距应 Column({ space: 2 })');
      need(basic.includes('.height(64)'),
        'pane 基础设置卡：行高应 64');
      need(basic.includes('Radius.XL'),
        'pane 基础设置卡：行圆角应为 Radius.XL');
      need(basic.includes(".backgroundColor(this.busy ? Color.Transparent :\n              this.pluginCardFill(this.hoveredSettingsCard, this.settingsBasicCardId(scope), 'basic:' + scope))"),
        'pane 基础设置卡：busy 透明，非 busy 行底色应调用 pluginCardFill(hoveredSettingsCard, settingsBasicCardId(scope), basic scope)');
      const cardFill = structMethod(s, 'pluginCardFill').replace(/\s+/g, ' ');
      need(cardFill.length > 0, 'pane 基础设置卡：找不到 pluginCardFill helper');
      if (cardFill.length > 0) {
        const hoverAt = cardFill.indexOf('if (this.hoverPointer && hovered === id) { return this.rowHoverFill(hovered, id); }');
        const pressAt = cardFill.indexOf("if (pressId === this.pressedPluginCard && !this.busy) { return $r('app.color.desktop_surface_active'); }");
        need(hoverAt >= 0, 'pane 基础设置卡：pluginCardFill 应保留鼠标 hover 优先走 rowHoverFill');
        need(hoverAt >= 0 && pressAt > hoverAt,
          'pane 基础设置卡：pluginCardFill 应在 hover 之后仅 touch down 且非 busy 才用 desktop_surface_active');
        need(cardFill.endsWith('return this.rowHoverFill(hovered, id); }'),
          'pane 基础设置卡：pluginCardFill 应保留原 rowHoverFill 回退');
      }
      need(basic.includes('HoverEffect.None'),
        'pane 基础设置卡：行须 HoverEffect.None（关闭系统灰底）');
      need(basic.includes('.enabled(!this.busy)'),
        'pane 基础设置卡：busy 时应 .enabled(!this.busy)');
    }
  }

  // ── 7. DesktopPluginsPane：标题二级菜单（运行中 / 插件配置） ───────────────────
  {
    const s = t.pane ?? '';
    const mo = t.menuOptions ?? '';
    const items = slice(s, 'private pluginSecondaryMenuItems(): DesktopSettingsChoiceItem[] {', ['\n  }']) ?? '';
    need(items.length > 0, 'pane：找不到 pluginSecondaryMenuItems');
    if (items.length > 0) {
      need(items.includes("key: 'desktopPluginSecondaryEntries'") && items.includes("key: 'desktopPluginSecondarySettings'") &&
        items.includes("label: $r('app.string.desktop_plugin_list_running')") &&
        items.includes("label: $r('app.string.desktop_plugin_settings_plugin_configuration')") &&
        !/^\s*(?:end)?[iI]con:/m.test(items) && !items.includes('MenuElement'),
        'pane 标题二级菜单：须返回 DesktopSettingsChoiceItem（key/label/selected/action），不得手写 MenuElement 或 icon/endIcon');
      need(items.includes("selected: this.tab === 'entries'") && items.includes("selected: this.tab === 'settings'") &&
        items.includes("action: (): void => { this.selectSecondaryPage('entries'); }") &&
        items.includes("action: (): void => { this.selectSecondaryPage('settings'); }"),
        'pane 标题二级菜单：选中条件与处理函数须分别接线 entries/settings');
    }
    need(/import\s*\{[^}]*\bDesktopMenuRow\b[^}]*\}\s*from\s*'\.\/DesktopMenuList'/.test(s) &&
      /import\s+type\s*\{[^}]*\bDesktopSettingsChoiceItem\b[^}]*\}\s*from\s*'\.\/DesktopMenuOptions'/.test(s) &&
      !/import\s*\{[^}]*\bdesktopSettingsChoiceMenu\b[^}]*\}\s*from\s*'\.\/DesktopMenuOptions'/.test(s),
      'pane 标题二级菜单：须导入共享 DesktopMenuRow，不得再走 desktopSettingsChoiceMenu');
const trigger = slice(s, 'private PluginSecondaryMenu() {', ['\n  /** 无搭车槽时']) ?? '';
    need(trigger.length > 0, 'pane：找不到 PluginSecondaryMenu');
    if (trigger.length > 0) {
      need(trigger.includes('.bindPopup(this.pluginMenuOpen, { builder: this.PluginSecondaryMenuPopup(), placement: Placement.BottomRight,') &&
        trigger.includes('targetSpace: 4, focusable: true, mask: false, enableArrow: false, radius: DESKTOP_RADIUS_LG,') &&
        trigger.includes('systemMaterial: desktopMenuOptions(Placement.BottomRight).systemMaterial,') &&
        trigger.includes('onWillDismiss: this.pluginSecondaryMenuWillDismiss(this.pluginMenuRevision),') &&
        trigger.includes('onStateChange: (event: PopupStateChangeParam): void => {') &&
        trigger.includes('if (!event.isVisible) { this.pluginSecondaryMenuDisappeared(); }') &&
        trigger.includes('.onClick((event: ClickEvent): void => {') &&
        trigger.includes('if (event.source !== SourceType.KEY) { this.togglePluginSecondaryMenu(); }') &&
        !trigger.includes('.bindMenu(') && !trigger.includes('desktopSettingsChoiceMenu'),
        'pane 标题二级菜单：须改用与 DesktopPluginAddMenu 同款 bindPopup（focusable/mask:false/enableArrow:false/radius LG/desktopMenuOptions 材质/onStateChange 收口）+ 触发钮 onClick（过滤 ArkUI 键盘合成 KEY 点击防重复），不得回到受控 bindMenu 或 desktopSettingsChoiceMenu');
      need(/import\s*\{[^}]*\bDESKTOP_RADIUS_LG\b[^}]*\}\s*from\s*'\.\/DesktopSurfaceTokens'/.test(s),
        'pane 标题二级菜单：bindPopup 圆角须取 DesktopSurfaceTokens 的 DESKTOP_RADIUS_LG');
      const stateDecl = /@State private pluginMenuOpen: boolean = false;/.test(s);
      need(stateDecl, 'pane 标题二级菜单：受控展开态须为 @State pluginMenuOpen');
      need(/@State private pluginSecondaryMenuKeyboard: boolean = false;/.test(s) &&
        /@State private pluginMenuFocusRow: string = '';/.test(s) &&
        /@State private pluginMenuHoverRow: string = '';/.test(s) &&
        /private pluginMenuFocusTimer: number = -1;/.test(s) &&
        /private pluginMenuRevision: number = 0;/.test(s) &&
        /private pluginMenuTriggerKeyDown: boolean = false;/.test(s) &&
        /private pluginMenuOpenLast: boolean = false;/.test(s) &&
        /private pluginMenuReturnFocus: boolean = false;/.test(s) &&
        /private pluginMenuRefocusToken: number = 0;/.test(s) &&
        !s.includes('pluginMenuTriggerFocused'),
        'pane 标题二级菜单：bindPopup 同组件弹层须用 @State 独立维护键盘模态/键盘焦点行/hover 行，并带聚焦 timer/轮次/按键按下态/待回焦标记与作废令牌，且不保留只写不读的触发钮焦点冗余字段');
      need(trigger.includes('.height(30).padding(0).borderRadius(Radius.M)'),
        'pane 标题二级菜单：网格/圆角应为 h30 / r12 回退');
      const anchorButton = trigger.split('.bindPopup(')[0];
      need(anchorButton.includes('.key(PLUGIN_PAGE_MENU_ID).id(PLUGIN_PAGE_MENU_ID)') &&
        anchorButton.includes('.enabled(!this.busy)') && !anchorButton.includes('.focusable(') &&
        !anchorButton.includes('.tabIndex(') && !anchorButton.includes('.stateEffect('),
        'pane 标题二级菜单：触发钮须保留稳定原生 key/id 与可聚焦条件（busy 时才禁用/不可聚焦）');
      need(trigger.includes("Stack() {\n        Image($r('app.media.dsh_session_ellipsis'))") &&
        trigger.includes('}.width(PLUGIN_PAGE_MENU_WIDTH).height(30).alignContent(Alignment.Center)'),
        'pane 标题二级菜单：触发钮须用同尺寸居中 Stack 承托图标，直接挂 focusable:false 的 Image 会被焦点遍历跳过');
      need(trigger.includes('.onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuTriggerKey(event))') &&
        trigger.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuTriggerKey(event))'),
        'pane 标题二级菜单：触发钮须经 onKeyPreIme + onKeyEvent 显式处理无修饰 Enter/小键盘 Enter/Space/↑↓ 打开');
      const triggerKey = slice(s, 'private pluginSecondaryMenuTriggerKey(event: KeyEvent): boolean {', ['\n  }']) ?? '';
      need(triggerKey.includes('KeyCode.KEYCODE_ENTER') && triggerKey.includes('KeyCode.KEYCODE_NUMPAD_ENTER') &&
        triggerKey.includes('KeyCode.KEYCODE_SPACE') && triggerKey.includes('KeyCode.KEYCODE_DPAD_UP') &&
        triggerKey.includes('KeyCode.KEYCODE_DPAD_DOWN') && triggerKey.includes('this.plainMarketSourceKey(event)') &&
        triggerKey.includes('if (event.type === KeyType.Up) {') && triggerKey.includes('this.pluginMenuTriggerKeyDown = false;') &&
        triggerKey.includes('if (this.busy || this.pluginMenuOpen || this.pluginMenuTriggerKeyDown) { return true; }') &&
        triggerKey.includes('this.togglePluginSecondaryMenu(arrow && key === KeyCode.KEYCODE_DPAD_UP);'),
        'pane 标题二级菜单：触发器键须只认无修饰激活键、keyup 清按下态、忙态/已开/长按重复不重入，↑ 打开落末项');
      need(!trigger.split('.bindPopup(')[0].includes('.onFocus(') && !trigger.split('.bindPopup(')[0].includes('.onBlur('),
        'pane 标题二级菜单：触发钮只写不读的 onFocus/onBlur 确认冗余须删除');
      need(trigger.includes('.opacity(this.busy ? 0.5 : 1)'),
        'pane 标题二级菜单：忙态禁用应 opacity 0.5（PluginManagerPage.module.css .iconButton:disabled）');
      need(/if \(isHover && !this\.busy\) \{[\s\S]{0,120}this\.releasePluginMenuKeyboard\(\);/.test(trigger) &&
        /\.onKeyEvent\(\(event: KeyEvent\): boolean => this\.pluginSecondaryMenuTriggerKey\(event\)\)/.test(trigger),
        'pane 标题二级菜单：锚点须分离鼠标 hover 与键盘打开模态');
      need(trigger.includes('.onTouch((event: TouchEvent): void => {') &&
        /if \(event\.type === TouchType\.Down\) \{ this\.releasePluginMenuKeyboard\(\); \}/.test(trigger),
        'pane 标题二级菜单：指针按下锚点须清除残留键盘可见态（不能只靠 hover 进入）');
    }
    const body = slice(s, 'private PluginSecondaryMenuPopup() {', ['\n  }']) ?? '';
    need(body.length > 0 && body.includes('Column() {') && !body.includes('Menu() {') &&
      body.includes('this.PluginSecondaryMenuRow(item)') &&
      body.includes('this.pluginSecondaryMenuItems()') &&
      body.includes('.width(this.pluginSecondaryMenuWidth()).padding(4)'),
      'pane 标题二级菜单：弹层须为 Column 载体（非 Menu）逐项渲染自定义 Button 行、按量宽 helper 收口，并补 WebUI .list 的 4vp 内边距');
    need(body.includes("item.key + ':' + this.resourceText(item.label) + ':'") &&
      body.includes("(item.selected ? '1' : '0')"),
      'pane 标题二级菜单：ForEach key 须包含文案与选中态（行参数非响应式，key 不变不会刷新勾选）');
    need(body.includes('.onAppear((): void => { this.pluginSecondaryMenuAppeared(); })') &&
      !body.includes('.onDisAppear(') &&
      body.includes('.onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))') &&
      body.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))'),
      'pane 标题二级菜单：弹层出现接首项聚焦，onKeyPreIme + onKeyEvent 双路捕获弹层 Esc 自己关');
    const popupKey = slice(s, 'private pluginSecondaryMenuPopupKey(event: KeyEvent): boolean {', ['\n  }']) ?? '';
    need(popupKey.includes('if (key === KeyCode.KEYCODE_ESCAPE) {') &&
      popupKey.includes('if (!this.pluginMenuOpen) { return false; }') &&
      popupKey.includes('event.stopPropagation?.();') &&
      popupKey.includes('this.dismissPluginSecondaryMenuByEscape();') &&
      popupKey.includes('return true;') &&
      popupKey.includes('this.movePluginSecondaryMenuFocus(key)'),
      'pane 标题二级菜单：弹层 Esc 须自己关闭、stopPropagation 并吞键，方向键/Home/End 走行焦点环绕');
    const willDismiss = slice(s,
      'private pluginSecondaryMenuWillDismiss(round: number): (action: DismissPopupAction) => void {', ['\n  }']) ?? '';
    need(willDismiss.length > 0 &&
      willDismiss.includes('if (this.pluginMenuOpen && this.pluginMenuRevision === round) {') &&
      willDismiss.includes('if (action.reason === DismissReason.PRESS_BACK) { this.dismissPluginSecondaryMenuByEscape(); }') &&
      willDismiss.includes('else { this.pluginSecondaryMenuDisappeared(); }') &&
      (willDismiss.match(/action\.dismiss\(\);/g) ?? []).length === 1,
      'pane 标题二级菜单：bindPopup onWillDismiss 须仅当前轮次 PRESS_BACK 复用 Esc 收口并按真实 onFocus 回焦，外点/过期轮次只关不抢焦并放行 action.dismiss()');
    const rowKey = slice(s, 'private pluginSecondaryMenuRowKey(event: KeyEvent): boolean {', ['\n  }']) ?? '';
    need(rowKey.includes('if (!this.pluginMenuOpen) { return false; }') &&
      rowKey.includes('event.stopPropagation?.();') &&
      rowKey.includes('this.dismissPluginSecondaryMenuByEscape();') &&
      rowKey.includes('return true;') && !rowKey.includes('pluginMenuModal'),
      'pane 标题二级菜单：锚点/市场行 Esc 仍须显式关闭受控弹层、stopPropagation 并吞键，不得仅记回焦标记放行系统，也不得遗留废弃共享 modal');
    const dismiss = slice(s, 'private dismissPluginSecondaryMenuByEscape(): void {', ['\n  }']) ?? '';
    need(dismiss.includes('this.cancelPluginSecondaryMenuRefocus();') &&
      dismiss.includes('this.pluginMenuReturnFocus = true;') &&
      dismiss.includes('this.pluginMenuOpen = false;') &&
      dismiss.includes('this.pluginMenuRevision++;') &&
      dismiss.includes('this.resetPluginMenuKeyboard();') &&
      !dismiss.includes('setTimeout(') && !dismiss.includes('requestFocus('),
      'pane 标题二级菜单：Esc 自己关须收受控状态/清行态并只标记待回焦，交弹层隐藏回调下一帧回焦（不得排延时 timer 或当刻抢焦）');
    const disappeared = slice(s, 'private pluginSecondaryMenuDisappeared(): void {', ['\n  }']) ?? '';
    need(disappeared.includes('if (!this.pluginMenuReturnFocus) { return; }') &&
      disappeared.includes('this.pluginMenuReturnFocus = false;') &&
      disappeared.includes('this.refocusPluginSecondaryMenuTrigger(this.pluginMenuRevision);'),
      'pane 标题二级菜单：仅 Esc/PRESS_BACK 标记的轮次在弹层隐藏回调里排下一帧回焦，外点/系统收起只关不抢焦');
    const toggle = slice(s, 'private togglePluginSecondaryMenu(openLast: boolean = false): void {', ['\n  }']) ?? '';
    const preFocusIndex = toggle.indexOf('this.getUIContext().getFocusController().requestFocus(PLUGIN_PAGE_MENU_ID);');
    need(preFocusIndex >= 0 && preFocusIndex < toggle.indexOf('this.pluginMenuOpen = true;') &&
      !s.includes('pluginMenuRowIds'),
      'pane 标题二级菜单：打开弹层前须先 requestFocus 触发钮稳定 id（官方默认回焦目标），且不保留重复行 id 缓存');
    const refocus = slice(s, 'private refocusPluginSecondaryMenuTrigger(revision: number): void {', ['\n  }']) ?? '';
    need(!/PLUGIN_MENU_REFOCUS_(DELAY|RETRY|LIMIT)/.test(s) &&
      refocus.includes('const token: number = this.pluginMenuRefocusToken;') &&
      refocus.includes('postFrameCallback(new StartupFrameCallback((): void => {') &&
      !refocus.includes('setTimeout(') &&
      refocus.includes('token !== this.pluginMenuRefocusToken || this.pluginMenuOpen ||') &&
      refocus.includes('this.pluginMenuRevision !== revision || !this.active') &&
      refocus.includes('requestFocus(PLUGIN_PAGE_MENU_ID)'),
      'pane 标题二级菜单：关闭回焦须在弹层隐藏回调里下一帧用稳定 id requestFocus（同市场来源菜单），不得依赖延时 timer/复试，并防过期/重开/离开/新操作抢焦');
    const release = slice(s, 'private releasePluginMenuKeyboard(): void {', ['\n  }']) ?? '';
    const cancel = slice(s, 'private cancelPluginSecondaryMenuRefocus(): void {', ['\n  }']) ?? '';
    need(release.includes('this.cancelPluginSecondaryMenuRefocus();') &&
      cancel.includes('this.pluginMenuReturnFocus = false;') &&
      cancel.includes('this.pluginMenuRefocusToken++;'),
      'pane 标题二级菜单：指针进入/触摸触发钮等新操作须作废旧回焦令牌');
    need(!s.includes('pluginMenuRestoreLease') && !s.includes('pluginMenuRestoreSerial') &&
      !s.includes('pluginMenuFocusEpoch') && !s.includes('restorePluginSecondaryMenuAnchor') &&
      !s.includes('pluginSecondaryMenuOptions') && !s.includes('PluginSecondaryMenuBody') &&
      !/private PluginSecondaryMenuItem\(/.test(s),
      'pane 标题二级菜单：R482/483 受控 bindMenu 的租约/帧回调/旧 Menu 体冗余须删除');
    const paneDisappear = slice(s, 'aboutToDisappear(): void {', ['\n  }']) ?? '';
    need(paneDisappear.includes('this.pluginSecondaryMenuInvalidate();') &&
      paneDisappear.includes('if (this.pluginMenuOpen) { this.pluginMenuOpen = false; }') &&
      !paneDisappear.includes('pluginMenuModal'),
      'pane 销毁时须作废二级菜单聚焦 timer/轮次并收起受控态（不得遗留已废弃的共享 modal）');
    const row = slice(s, 'private PluginSecondaryMenuRow(item: DesktopSettingsChoiceItem) {', ['\n  }']) ?? '';
    need(row.length > 0 && row.includes('Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {') &&
      !/\bMenuItem\(/.test(row) && !row.includes('DesktopMenuRow({'),
      'pane 标题二级菜单：行体须为 Column 内自定义 Button（非 MenuItem / 非共享 DesktopMenuRow，不能脱离 Menu）');
    if (row.length > 0) {
      need(row.includes('Row({ space: 6 })') && row.includes('.constraintSize({ minHeight: 34 })') &&
        row.includes('.padding({ left: 8, right: 8, top: 6, bottom: 6 })') && row.includes('.borderRadius(Radius.M)') &&
        row.includes('.fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)') &&
        !row.includes('.lineHeight(20)') &&
        row.includes("Image($r('app.media.dsh_dock_check')).width(14).height(14)") &&
        row.includes('.opacity(item.enabled !== false ? 1 : 0.4)') &&
        row.includes('.focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)') &&
        row.includes('.stateEffect(false).hoverEffect(HoverEffect.None)'),
        'pane 标题二级菜单：行度量/视觉须与 DesktopMenuRow 普通行一致（34 高、左右 8、尾勾 14、13/20、间距 6、r12、禁用 0.4、HoverEffect.None、零描边 focusBox）');
      need(row.includes('if (item.selected === true) {') && row.includes('accessibilitySelected(item.selected === true)'),
        'pane 标题二级菜单：须保留尾勾选条件与无障碍选中态');
      need(row.includes('.accessibilityText(this.resourceText(item.label))') && !row.includes('.accessibilityText(item.label)'),
        'pane 标题二级菜单：无障碍文本须经 resourceText 传 string（R484：accessibilityText 不接受 ResourceStr）');
      need(row.includes('.backgroundColor(this.pluginSecondaryMenuRowFill(item.key, item.enabled !== false))') &&
        row.includes('.onFocus((): void => { this.pluginMenuFocusRow = item.key; })') &&
        row.includes('.onHover((hovered: boolean): void => {') &&
        row.includes('this.choosePluginSecondaryMenuItem(item)') &&
        row.includes('.onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))') &&
        row.includes('.onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))'),
        'pane 标题二级菜单：行底须走独立填充 helper、保留焦点/hover 行跟踪与选择收口');
      const fill = slice(s, 'private pluginSecondaryMenuRowFill(rowId: string, enabled: boolean): ResourceColor {', ['\n  }']) ?? '';
      need(fill.includes('if (!enabled) { return Color.Transparent; }') &&
        fill.includes('this.pluginMenuHoverRow === rowId') &&
        fill.includes('(this.pluginSecondaryMenuKeyboard && this.pluginMenuFocusRow === rowId)') &&
        fill.includes("$r('app.color.desktop_surface_hover')"),
        'pane 标题二级菜单：行填充须 hover 与键盘焦点独立判定，禁用行不亮');
      const choose = slice(s, 'private choosePluginSecondaryMenuItem(item: DesktopSettingsChoiceItem): void {', ['\n  }']) ?? '';
      need(choose.includes('this.pluginMenuRevision++;') && choose.includes('this.pluginMenuOpen = false;') &&
        choose.includes('this.resetPluginMenuKeyboard();') && choose.includes('item.action();'),
        'pane 标题二级菜单：点击选择须收起受控弹层、清行态并保留原切页动作');
    }
    need(!s.includes('pluginSecondaryMenuRowHover'),
      'pane 标题二级菜单：空函数 pluginSecondaryMenuRowHover 及三处空回调须删除');
    need((s.match(/onHoverRow: \(hovered: boolean\)/g) ?? []).length === 0,
      'pane 标题二级菜单：三处空 onHoverRow 回调须全部删除');
    const width = slice(s, 'private desktopMenuRowsWidth(', ['\n  }']) ?? '';
    need(width.includes('Math.min(144, available)') && width.includes('Math.min(360, available)') &&
      width.includes('24 + this.pluginSecondaryMenuTextWidth(this.resourceText(labels[i]))') &&
      width.includes('(checked[i] === true ? 20 : 0)'),
      'pane 标题二级菜单：宽度须按最宽文案与尾勾槽量宽，并夹在 144..360 与面板可用宽内');
    const menuWidth = slice(s, 'private pluginSecondaryMenuWidth(): number {', ['\n  }']) ?? '';
    need(menuWidth.includes('this.desktopMenuRowsWidth(') &&
      menuWidth.includes('item.selected === true'),
      'pane 标题二级菜单：宽度须复用共享 desktopMenuRowsWidth helper（含选中尾勾槽）');
    need(rowKey.includes('this.pluginSecondaryMenuKeyboard = true;') &&
      structMethod(s, 'releasePluginMenuKeyboard').includes('this.pluginSecondaryMenuKeyboard = false;') &&
      !s.includes('DesktopMenuKeyboardModal') && !s.includes('pluginMenuModal') && !s.includes('keyboardModal'),
      'pane 标题二级菜单：键盘按入与指针退出须维护父级可见态；R484 bindPopup 后无消费方的共享行内模态须清除');
    const marketLabels = slice(s, 'private MarketLabelsMenu() {', ['\n  }\n']) ?? '';
    const marketSort = slice(s, 'private MarketSortMenu() {', ['\n  }\n\n  private marketEntryLabels']) ?? '';
    need(/@State private marketMenuKeyboard: boolean = false;/.test(s) &&
      !marketLabels.includes('pluginSecondaryMenuKeyboard') && !marketLabels.includes('pluginSecondaryMenuRowKey') &&
      !marketLabels.includes('releasePluginMenuKeyboard') &&
      !marketSort.includes('pluginSecondaryMenuKeyboard') && !marketSort.includes('pluginSecondaryMenuRowKey') &&
      !marketSort.includes('releasePluginMenuKeyboard'),
      'pane 市场菜单：须使用独立 @State marketMenuKeyboard，不得复用二级弹层键盘态/行键/清理');
    need(marketLabels.includes('DesktopMenuRow({') && marketLabels.includes('fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,') &&
      !marketLabels.includes('onHoverRow') &&
      marketLabels.includes('onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })') &&
      marketLabels.includes('.width(this.marketLabelsMenuWidth()).padding(4)'),
      'pane 市场 Labels 菜单：须与二级菜单同用通用行栅格/间距/无蓝环/独立键盘焦点/有界宽度，并删除空 hover 回调');
    need(marketSort.includes('DesktopMenuRow({') && marketSort.includes('fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,') &&
      !marketSort.includes('onHoverRow') &&
      marketSort.includes('onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })') &&
      marketSort.includes('.width(this.marketSortMenuWidth()).padding(4)'),
      'pane 市场 Sort 菜单：须与二级菜单同用通用行栅格/间距/无蓝环/独立键盘焦点/有界宽度，并删除空 hover 回调');
    const marketKey = slice(s, 'private marketMenuKey(event: KeyEvent): boolean {', ['\n  }']) ?? '';
    const releaseMarket = slice(s, 'private releaseMarketMenuKeyboard(): void {', ['\n  }']) ?? '';
    need(marketKey.includes('if (event.type === KeyType.Down) {') &&
      marketKey.includes('if (event.keyCode === KeyCode.KEYCODE_ESCAPE) {') &&
      marketKey.includes('this.releaseMarketMenuKeyboard();') &&
      marketKey.includes('this.plainMarketSourceKey(event, true) && !this.marketMenuKeyboard') &&
      marketKey.includes('this.marketMenuKeyboard = true;') &&
      marketKey.includes('return false;') && !marketKey.includes('pluginSecondaryMenu') &&
      releaseMarket.includes('if (this.marketMenuKeyboard) { this.marketMenuKeyboard = false; }') &&
      !releaseMarket.includes('pluginSecondaryMenu') && !releaseMarket.includes('releasePluginMenuKeyboard'),
      'pane 市场菜单键盘：marketMenuKey 须 Esc 清本菜单模态、无修饰按键点亮本菜单模态并放行原生键，releaseMarketMenuKeyboard 只清 marketMenuKeyboard');
    need(/private toggleMarketLabel\(id: string\): void \{[\s\S]{0,80}this\.releaseMarketMenuKeyboard\(\);/.test(s) &&
      /private chooseMarketSort\(sort: DesktopMarketSort\): void \{[\s\S]{0,80}this\.releaseMarketMenuKeyboard\(\);/.test(s),
      'pane 市场菜单键盘：选择筛选项/排序后须调用 releaseMarketMenuKeyboard 清理本菜单键盘可见态');
    need(/private marketLabelsMenuWidth\(\): number \{[\s\S]{0,300}this\.desktopMenuRowsWidth\(/.test(s) &&
      /private marketSortMenuWidth\(\): number \{[\s\S]{0,300}this\.desktopMenuRowsWidth\(/.test(s),
      'pane 市场菜单：宽度须复用 desktopMenuRowsWidth，避免无限宽或截断');
    need(/\.bindMenu\(this\.MarketLabelsMenu\(\), desktopMenuOptions\(Placement\.BottomRight\)\)/.test(s) &&
      /\.bindMenu\(this\.MarketSortMenu\(\), desktopMenuOptions\(Placement\.BottomRight\)\)/.test(s),
      'pane 市场菜单：须保留 Labels/Sort 原锚点 bindMenu');
    const controls = slice(s, 'private MarketControls() {', ['\n  @Builder\n  private MarketCategory']) ?? '';
    for (const id of ['MARKET_LABELS_ID', 'MARKET_SORT_ID']) {
      const anchor = slice(controls, "ghost:' + " + id, ['\n          .bindMenu(']) ?? '';
      need(anchor.length > 0 &&
        anchor.includes('if (hovered) { this.releaseMarketMenuKeyboard(); }') &&
        anchor.includes('.onTouch((event: TouchEvent): void => {') &&
        anchor.includes('if (event.type === TouchType.Down) { this.releaseMarketMenuKeyboard(); }') &&
        anchor.includes('.onKeyPreIme((event: KeyEvent): boolean => this.marketMenuKey(event))') &&
        !anchor.includes('pluginSecondaryMenu') && !anchor.includes('releasePluginMenuKeyboard'),
        'pane 市场 ' + id + ' 锚点：触摸/鼠标开不亮键盘焦点，经 onKeyPreIme + 独立 marketMenuKey 进入键盘可见态，不得复用二级弹层状态');
    }
    need(/private toggleMarketLabel\(id: string\): void \{[\s\S]{0,500}query\.labels\.includes\(id\) \? query\.labels\.filter[\s\S]{0,120}:\s*\[\.\.\.query\.labels, id\]/.test(s),
      'pane 市场 Labels 多选：切换回调须保持原多选增删语义');
    need(/private chooseMarketSort\(sort: DesktopMarketSort\): void \{[\s\S]{0,300}sort\.direction !== query\.sort\.direction[\s\S]{0,120}this\.changeMarketQuery\(/.test(s) &&
      /key: 'direction', label: sort\.direction === 'asc' \?[\s\S]{0,300}this\.chooseMarketSort\(\{ kind: sort\.kind, id: sort\.id, direction: sort\.direction === 'asc' \? 'desc' : 'asc' \}\);/.test(s),
      'pane 市场 Sort：升降序回调须保持原方向翻转语义');
    problems.push(...replayPluginSecondaryMenu(s));
    problems.push(...replayPluginSecondaryMenuModality(s));
    problems.push(...replayPluginSecondaryMenuWidth(s));
    problems.push(...replayPluginSecondaryMenuFocus(s));
    problems.push(...replayPluginSecondaryMenuTriggerKey(s));
    problems.push(...replayPluginSecondaryMenuWillDismiss(s));
    const rows = t.menuList ?? '';
    need(!rows.includes('DesktopMenuKeyboardModal') && !rows.includes('keyboardModal') &&
      !rows.includes('modalVisible') && !/\bmodalKey\b/.test(rows) && !rows.includes('moveModalFocus'),
      'DesktopMenuRow：R484 bindPopup 后无消费方，R479 的 DesktopMenuKeyboardModal/keyboardModal 废弃代码须保持清除');
    need((rows.match(/\.id\(this\.rowId\)/g) ?? []).length === 2 && !rows.includes('.onKeyEvent('),
      'DesktopMenuRow：rowId 须接到两个分支的 .id（稳定聚焦 id），不得遗留已废弃的行内键盘管线');
    need(rows.includes('const active: boolean = this.rowEnabled && (this.hovered || (this.focused && (this.focusVisible || this.fileFocusVisible)));'),
      'DesktopMenuRow：行底须同时保留 hover 与显式 focusVisible/fileFocusVisible 键盘可见态');
    need(mo.includes('export function desktopSettingsChoiceMenu(') &&
      mo.includes('MenuItem({ content: item.label,') &&
      mo.includes('endIcon: item.selected ? $r(\'app.media.dsh_dock_check\') : undefined') &&
      mo.includes('.accessibilitySelected(item.selected)') &&
      mo.includes('.onChange((): void => { item.action(); })'),
      'pane 标题二级菜单：通用 desktopSettingsChoiceMenu 其它调用方仍须真实 MenuItem 尾随 endIcon 且 onChange 调用 item.action');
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

const sources = load();
const problems = judge(sources);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`判红 ${problems.length} 条。`);
  process.exit(1);
}
console.log('PASS plugin-dark-r21（NavCell 去描边+自绘 hover、失败重试蓝/r12-14、AddMenu 行 hover+menu-icon、Cordis 入口 primary、Schedule 筛选 chip hover）');

if (process.argv.includes('--self-test')) {
  const S = 'surface';
  const L = 'slot';
  const A = 'addMenu';
  const C = 'cordis';
  const P = 'schedule';
  const PANE = 'pane';
  const mutations = [
    ['NavCell 回未选中描边', S, (t) => t.replace(
      "              .backgroundColor(this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') :\n                (this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))",
      "              .backgroundColor(this.selected === row.id ? $r('app.color.desktop_settings_nav_selected') : Color.Transparent)\n              .border({ width: this.selected === row.id ? 0 : 0.5, color: $r('app.color.workspace_border') })"), /描边/],
    ['NavCell hover 回 Auto', S, (t) => t.replace(
      "              .hoverEffect(HoverEffect.None)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }",
      "              .hoverEffect(HoverEffect.Auto)\n              .onHover((hovered: boolean): void => {\n                if (hovered) { this.sectionHover = row.id; }"), /NavCell/],
    ['NavCell 丢自绘 hover 底', S, (t) => t.replace(
      "(this.sectionHover === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))",
      "Color.Transparent)"), /NavCell/],
    ['surface 重试钮回 13/r10', S, (t) => t.replace(
      ".key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.SECONDARY)\n              .constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)",
      ".key('desktopNativePluginSurfaceRetry').height(36).fontSize(Fs.COMPACT)\n              .constraintSize({ minWidth: 72 }).padding({ left: 14, right: 14 }).borderRadius(10)"), /重试钮/],
    ['slot 重试钮丢前景', L, (t) => t.replace(
      "          .fontColor($r('app.color.desktop_state_business_primary'))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.retry(); })",
      "          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.retry(); })"), /slot/],
    ['AddMenu 行 hover 回 Auto', A, (t) => mutateMenuRow(t, (r) => r.replace(
      '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)')), /弹层行/],
    ['AddMenu 行丢键盘 focus 接线', A, (t) => mutateMenuRow(t, (r) => r.replace(
      '.onFocus(', '.onFocusOff(')), /弹层行/],
    ['AddMenu 行丢可用守卫', A, (t) => mutateMenuRow(t, (r) => {
      const start = r.indexOf('.backgroundColor(');
      const end = r.indexOf('Color.Transparent)', start);
      if (start < 0 || end < 0) return r;
      return r.slice(0, start) + r.slice(start, end).replace(/rowEnabled\(creatorRow\)/, 'true') + r.slice(end);
    }), /弹层行/],
    ['AddMenu 行丢自绘 hover 底', A, (t) => mutateMenuRow(t, (r) => r.replace(
      "$r('app.color.desktop_surface_hover')", 'Color.Transparent')), /弹层行/],
    ['AddMenu 图标丢失着色', A, (t) => mutateMenuRow(t, (r) => r.replace(
      ".colorFilter($r('app.color.desktop_menu_icon'))", '')), /弹层行/],
    ['AddMenu 图标回旧 dimmed', A, (t) => mutateMenuRow(t, (r) => r.replace(
      "$r('app.color.desktop_menu_icon')", "$r('app.color.desktop_surface_label_primary_dimmed')")), /弹层行/],
    ['AddMenu 圆角回 Radius.S', A, (t) => mutateMenuRow(t, (r) => r.replace(
      '.borderRadius(Radius.M)', '.borderRadius(Radius.S)')), /弹层行/],
    ['AddMenu 标题回 Fs.SECONDARY', A, (t) => mutateMenuRow(t, (r) => r.replace(
      'Text(title).fontSize(Fs.COMPACT).lineHeight(20)',
      'Text(title).fontSize(Fs.SECONDARY).lineHeight(20)')), /弹层行/],
    ['AddMenu 说明丢失任意位置折行', A, (t) => mutateMenuRow(t, (r) => r.replace(
      '.wordBreak(WordBreak.BREAK_WORD)', '')), /弹层行/],
    ['AddMenu 内边距回旧值', A, (t) => mutateMenuRow(t, (r) => r.replace(
      /\.padding\(\{[^}]*\}\)/, '.padding({ left: 12, right: 12 })')), /弹层行/],
    ['AddMenu 焦点请求目标错', A, (t) => t.replaceAll(
      "requestFocus('desktopPluginAddInstall')", "requestFocus('desktopPluginAddWrong')"), /离线回放/],
    ['AddMenu 指针打开延时不聚焦', A, (t) => t.replace(
      'if (this.focusTimer !== timerId || !this.open || !this.canAdd ||\n        this.revision !== revision) { return; }',
      'if (this.focusTimer !== timerId || !this.open || !this.keyboard || !this.canAdd ||\n        this.revision !== revision) { return; }'), /离线回放/],
    ['AddMenu 无贡献边界回锁死不环绕', A, (t) => t.replace(
      '      const wrapped: string = ids[next < 0 ? ids.length - 1 : 0];\n      const focused: boolean = this.requestRowFocus(wrapped);',
      '      return false;\n      const wrapped: string = ids[next < 0 ? ids.length - 1 : 0];\n      const focused: boolean = this.requestRowFocus(wrapped);'), /离线回放/],
    ['AddMenu 有贡献边界丢贡献桥转交', A, (t) => t.replace(
      '      if (contributed) {\n        this.lastNativeRowKey = ids[current];\n        return this.contributionFocusBridge.focus(step);\n      }',
      '      if (contributed) {\n        this.lastNativeRowKey = ids[current];\n        return false;\n      }'), /离线回放/],
    ['FocusBridge 丢失败结果', S, (t) => t.replace(
      '    return this.focusHandler(step);',
      '    this.focusHandler(step);\n    return true;'), /离线回放/],
    ['FocusBridge 未绑定也抢焦点', S, (t) => t.replace(
      '    if (this.focusHandler === undefined) { return false; }',
      '    if (this.focusHandler === undefined) { return true; }'), /离线回放/],
    ['FocusBridge 解绑误清新实例处理器', S, (t) => t.replace(
      '  unbindHandoff(owner: Object): void {\n    if (this.handoffOwner !== owner) { return; }\n    this.handoffOwner = undefined;',
      '  unbindHandoff(owner: Object): void {\n    this.handoffOwner = undefined;'), /离线回放/],
    ['FocusBridge handoff 未绑定也抢焦点', S, (t) => t.replace(
      '    if (this.handoffHandler === undefined) { return false; }',
      '    if (this.handoffHandler === undefined) { return true; }'), /离线回放/],
    ['AddMenu 有贡献 End 不交贡献区', A, (t) => t.replace(
      'if (this.contributionFocusBridge.focus(-1)) { return true; }',
      'if (false) { return true; }'), /离线回放/],
    ['AddMenu 有贡献 End 失败不退回原生末行', A, (t) => t.replace(
      '        if (this.contributionFocusBridge.focus(-1)) { return true; }\n      }',
      '        return this.contributionFocusBridge.focus(-1);\n      }'), /离线回放/],
    ['AddMenu Home 有贡献时误入贡献区', A, (t) => t.replace(
      '    const firstTarget: string = ids[0];',
      '    if (this.contributionsPresent()) { return this.contributionFocusBridge.focus(-1); }\n    const firstTarget: string = ids[0];'), /离线回放/],
    ['AddMenu 贡献区归还 LAST 落错行', A, (t) => t.replace(
      'let target: string = edge === DESKTOP_MANAGER_SLOT_HANDOFF_LAST ? ids[ids.length - 1] : ids[0];',
      'let target: string = ids[0];'), /离线回放/],
    ['AddMenu 贡献区归还 RESTORE 忽略记录行', A, (t) => t.replace(
      '      target = this.lastNativeRowKey !== \'\' && ids.indexOf(this.lastNativeRowKey) >= 0 ?\n        this.lastNativeRowKey : ids[0];',
      '      target = ids[0];'), /离线回放/],
    ['AddMenu 贡献区归还忽略关闭态', A, (t) => t.replace(
      '  private focusNativeRowFromContribution(edge: number): boolean {\n    if (!this.open || !this.canAdd) { return false; }',
      '  private focusNativeRowFromContribution(edge: number): boolean {\n    if (!this.canAdd) { return false; }'), /离线回放/],
    ['surface 未持焦也武装按键桥', S, (t) => t.replace(
      'this.managerSlot === MANAGER_SLOT_ADD_ACTIONS && this.pageWebFocused && this.webFocusable();',
      'this.managerSlot === MANAGER_SLOT_ADD_ACTIONS && this.webFocusable();'), /离线回放/],
    ['surface 按键桥不检查武装就挂桥', S, (t) => t.replace(
      'if (event.type !== KeyType.Down || !this.managerSlotAddMenuKeyArmed()) { return; }',
      'if (event.type !== KeyType.Down) { return; }'), /离线回放/],
    ['surface reset 不清 timer', S, (t) => t.replace(
      '    if (this.managerSlotAddMenuReadTimer !== -1) {\n      clearTimeout(this.managerSlotAddMenuReadTimer);\n      this.managerSlotAddMenuReadTimer = -1;\n    }\n    this.managerSlotAddMenuBridgeEpoch = -1;',
      '    if (this.managerSlotAddMenuReadTimer !== -1) {\n      this.managerSlotAddMenuReadTimer = -1;\n    }\n    this.managerSlotAddMenuBridgeEpoch = -1;'), /离线回放/],
    ['surface 归还标识映射错', S, (t) => t.replace(
      'this.focusBridge.handoff(token === \'L\' ? DESKTOP_MANAGER_SLOT_HANDOFF_LAST : DESKTOP_MANAGER_SLOT_HANDOFF_FIRST);',
      'this.focusBridge.handoff(DESKTOP_MANAGER_SLOT_HANDOFF_FIRST);'), /离线回放/],
    ['surface 非边界标识也归还', S, (t) => t.replace(
      '    if (token !== \'F\' && token !== \'L\') { return; }\n', ''), /离线回放/],
    ['surface 读数后失焦仍归还', S, (t) => t.replace(
      '    if (!this.alive || serial !== this.managerSlotAddMenuKeySerial || docEpoch !== this.documentEpoch ||\n      !this.managerSlotAddMenuKeyArmed()) { return; }\n    const token: string = String(result).trim().replace(/^"|"$/g, \'\');',
      '    const token: string = String(result).trim().replace(/^"|"$/g, \'\');'), /离线回放/],
    ['Cordis 入口图标丢着色', C, (t) => t.replace(
      "            .colorFilter($r('sys.color.font_primary'))\n            .draggable(false).accessibilityLevel('no')",
      "            .draggable(false).accessibilityLevel('no')"), /折叠入口/],
    ['Cordis 入口文本丢前景', C, (t) => t.replace(
      "Text('Cordis Plugin').fontSize(Fs.SECONDARY).fontColor($r('sys.color.font_primary'))\n              .layoutWeight(1).maxLines(1)",
      "Text('Cordis Plugin').fontSize(Fs.SECONDARY).layoutWeight(1).maxLines(1)"), /文本/],
    ['Schedule 筛选 chip 回 Auto', P, (t) => t.replace(
      "            .hoverEffect(HoverEffect.None)\n            .onHover((hovered: boolean): void => {\n              if (hovered) { this.filterHover = item; }",
      "            .hoverEffect(HoverEffect.Auto)\n            .onHover((hovered: boolean): void => {\n              if (hovered) { this.filterHover = item; }"), /筛选 chip/],
    ['Schedule 筛选 chip 丢 hover 底', P, (t) => t.replace(
      ".backgroundColor(this.filter === item || this.filterHover === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)",
      ".backgroundColor(this.filter === item ?\n              $r('app.color.desktop_surface_hover') : Color.Transparent)"), /筛选 chip/],
    ['pane 基础设置卡标题行高回退', PANE, (t) => mutateBasicSettingsCard(t, (b) => b.replace(
      'Text(this.basicTitle(scope)).fontSize(Fs.SECONDARY).lineHeight(DESKTOP_TYPE_SMALL_LINE)',
      'Text(this.basicTitle(scope)).fontSize(Fs.SECONDARY).lineHeight(20)')), /行高/],
    ['pane 基础设置卡标题色回退', PANE, (t) => mutateBasicSettingsCard(t, (b) => b.replace(
      'desktop_surface_label_primary', 'desktop_surface_label_secondary')), /标题色/],
    ['pane 基础设置卡行间距回退', PANE, (t) => mutateBasicSettingsCard(t, (b) => b.replace(
      'Column({ space: 2 })', 'Column({ space: 8 })')), /行间距/],
    ['AddMenu 禁用行再叠 opacity(0.4)', A, (t) => mutateMenuRow(t, (r) => r.replace(
      '.enabled(this.rowEnabled(creatorRow))', '.enabled(this.rowEnabled(creatorRow))\n      .opacity(this.rowEnabled(creatorRow) ? 1 : 0.4)')), /禁用行|opacity/],
    ['AddMenu 焦点 wash 不看键盘模态', A, (t) => mutateMenuRow(t, (r) => r.replace(
      'this.focusRowEnter(id, this.rowEnabled(creatorRow))', 'this.focusRow = id;')), /模态门控/],
    ['AddMenu 按键不切键盘模态', A, (t) => t.replaceAll('this.noteKeyboardNavigation();', '').replaceAll('this.noteKeyboardNavigation(); ', ''), /键盘模态/],
    ['AddMenu split 再叠禁用 opacity(0.4)', A, (t) => t.replaceAll('.enabled(this.canAdd)', '.enabled(this.canAdd)\n        .opacity(this.canAdd ? 1 : 0.4)'), /split|opacity/],
    ['AddMenu 焦点模态回放变异', A, (t) => t.replace(
      'this.focusedRowKey = id;\n    this.lastNativeRowKey = id;\n    if (this.keyboard) { this.focusRow = id; }',
      'this.focusedRowKey = id;\n    this.lastNativeRowKey = id;\n    this.focusRow = id;'), /离线回放：.*键盘/],
['pane 二级菜单回退受控 bindMenu', PANE, (t) => t.replace(
      '.bindPopup(this.pluginMenuOpen, { builder: this.PluginSecondaryMenuPopup(), placement: Placement.BottomRight,',
      '.bindMenu(this.pluginMenuOpen, this.PluginSecondaryMenuPopup(), desktopMenuOptions(Placement.BottomRight))'), /bindPopup/],
    ['pane 二级菜单 bindPopup 参数弱化', PANE, (t) => t.replace(
      'targetSpace: 4, focusable: true, mask: false, enableArrow: false, radius: DESKTOP_RADIUS_LG,',
      'targetSpace: 4, focusable: false, mask: true, enableArrow: true, radius: Radius.S,'), /bindPopup/],
    ['pane 二级菜单 bindPopup 丢 onStateChange 收口', PANE, (t) => t.replace(
      '        if (!event.isVisible) { this.pluginSecondaryMenuDisappeared(); }\n', ''), /bindPopup/],
    ['pane 二级菜单 bindPopup 丢 onWillDismiss 接线', PANE, (t) => t.replace(
      '      onWillDismiss: this.pluginSecondaryMenuWillDismiss(this.pluginMenuRevision),\n', ''), /bindPopup/],
    ['pane 二级菜单 PRESS_BACK 不走 Esc 收口', PANE, (t) => t.replace(
      'if (action.reason === DismissReason.PRESS_BACK) { this.dismissPluginSecondaryMenuByEscape(); }\n        else { this.pluginSecondaryMenuDisappeared(); }',
      'if (action.reason === DismissReason.PRESS_BACK) { }\n        else { this.pluginSecondaryMenuDisappeared(); }'), /onWillDismiss|离线回放/],
    ['pane 二级菜单 onWillDismiss 不校验过期轮次', PANE, (t) => t.replace(
      'if (this.pluginMenuOpen && this.pluginMenuRevision === round) {',
      'if (this.pluginMenuOpen) {'), /离线回放/],
    ['pane 二级菜单 onWillDismiss 外点也抢焦', PANE, (t) => t.replace(
      '        if (action.reason === DismissReason.PRESS_BACK) { this.dismissPluginSecondaryMenuByEscape(); }\n        else { this.pluginSecondaryMenuDisappeared(); }',
      '        this.dismissPluginSecondaryMenuByEscape();'), /离线回放/],
    ['pane 二级菜单 onWillDismiss 不调用系统 dismiss', PANE, (t) => t.replace(
      '      action.dismiss();\n    };\n  }', '    };\n  }'), /onWillDismiss|离线回放/],
    ['pane 二级菜单触发钮丢 onClick 受控打开', PANE, (t) => t.replace(
      '    .onClick((event: ClickEvent): void => {\n      if (event.source !== SourceType.KEY) { this.togglePluginSecondaryMenu(); }\n    })\n', ''), /onClick/],
    ['pane 二级菜单触发钮 onClick 不过滤键盘合成 KEY 点击', PANE, (t) => t.replace(
      'if (event.source !== SourceType.KEY) { this.togglePluginSecondaryMenu(); }',
      'this.togglePluginSecondaryMenu();'), /onClick/],
    ['pane 二级菜单触发器丢 onKeyPreIme 显式激活', PANE, (t) => t.replace(
      '    .onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuTriggerKey(event))\n', ''), /onKeyPreIme/],
    ['pane 二级菜单触发器丢 keyup 清按下态', PANE, (t) => t.replace(
      '    if (event.type === KeyType.Up) {\n      this.pluginMenuTriggerKeyDown = false;\n      return true;\n    }\n', ''), /离线回放|keyup/],
    ['pane 二级菜单触发器忙态/已开/长按可重入', PANE, (t) => t.replace(
      'if (this.busy || this.pluginMenuOpen || this.pluginMenuTriggerKeyDown) { return true; }',
      'if (false) { return true; }'), /离线回放/],
    ['pane 二级菜单触发器不校验无修饰', PANE, (t) => t.replace(
      '    if (event.type !== KeyType.Down) { return false; }\n    if (!this.plainMarketSourceKey(event)) { return false; }\n    event.stopPropagation?.();\n    this.cancelPluginSecondaryMenuRefocus();\n    if (!this.pluginSecondaryMenuKeyboard)',
      '    if (event.type !== KeyType.Down) { return false; }\n    event.stopPropagation?.();\n    this.cancelPluginSecondaryMenuRefocus();\n    if (!this.pluginSecondaryMenuKeyboard)'), /离线回放/],
    ['pane 二级菜单触发器 ↑ 打开不落末项', PANE, (t) => t.replace(
      'this.togglePluginSecondaryMenu(arrow && key === KeyCode.KEYCODE_DPAD_UP);',
      'this.togglePluginSecondaryMenu(false);'), /离线回放/],
    ['pane 二级菜单打开末项标记未接首焦', PANE, (t) => t.replace(
      'const target: string = this.pluginMenuOpenLast === true ? ids[ids.length - 1] : ids[0];',
      'const target: string = ids[0];'), /离线回放/],
    ['pane 二级菜单只写不读触发钮焦点字段回流', PANE, (t) => t.replace(
      '/** 触发器键盘激活键按下中：吞掉长按重复与 keyup 后系统合成的键盘 onClick。 */',
      'private pluginMenuTriggerFocused: boolean = false;\n  /** 触发器键盘激活键按下中：吞掉长按重复与 keyup 后系统合成的键盘 onClick。 */'), /冗余|独立维护/],
    ['pane 二级菜单触发钮直接挂 Image 丢焦点落点', PANE, (t) => t.replace(
      "      Stack() {\n        Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).draggable(false)\n          .colorFilter(this.pluginMenuInk()).accessibilityLevel('no')\n      }.width(PLUGIN_PAGE_MENU_WIDTH).height(30).alignContent(Alignment.Center)",
      "      Image($r('app.media.dsh_session_ellipsis')).width(16).height(16).supportSvg2(true).draggable(false)\n        .colorFilter(this.pluginMenuInk()).accessibilityLevel('no')"), /承托图标|焦点遍历/],
    ['pane 二级菜单丢 DESKTOP_RADIUS_LG 导入', PANE, (t) => t.replace(
      'DESKTOP_HAIRLINE_BORDER, DESKTOP_RADIUS_LG,', 'DESKTOP_HAIRLINE_BORDER,'), /DESKTOP_RADIUS_LG/],
    ['pane 二级菜单行态退回非响应式字段', PANE, (t) => t.replace(
      "@State private pluginMenuFocusRow: string = '';", "private pluginMenuFocusRow: string = '';"), /独立维护键盘模态/],
    ['pane 二级菜单弹层改回 Menu 载体', PANE, (t) => t.replace(
      '  private PluginSecondaryMenuPopup() {\n    Column() {', '  private PluginSecondaryMenuPopup() {\n    Menu() {'), /Column 载体/],
    ['pane 二级菜单弹层丢 onAppear 首焦', PANE, (t) => t.replace(
      '      .onAppear((): void => { this.pluginSecondaryMenuAppeared(); })', ''), /首项聚焦/],
    ['pane 二级菜单弹层丢 onKeyPreIme Esc', PANE, (t) => t.replace(
      '      .onKeyPreIme((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))\n      .onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))\n  }',
      '      .onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuPopupKey(event))\n  }'), /onKeyPreIme/],
    ['pane 二级菜单弹层 Esc 不阻断冒泡', PANE, (t) => t.replace(
      '    if (key === KeyCode.KEYCODE_ESCAPE) {\n      if (!this.pluginMenuOpen) { return false; }\n      event.stopPropagation?.();\n      this.dismissPluginSecondaryMenuByEscape();\n      return true;\n',
      '    if (key === KeyCode.KEYCODE_ESCAPE) {\n      if (!this.pluginMenuOpen) { return false; }\n      this.dismissPluginSecondaryMenuByEscape();\n      return true;\n'), /stopPropagation|离线回放/],
    ['pane 二级菜单弹层 Esc 不自己关', PANE, (t) => t.replace(
      '    if (key === KeyCode.KEYCODE_ESCAPE) {\n      if (!this.pluginMenuOpen) { return false; }\n      event.stopPropagation?.();\n      this.dismissPluginSecondaryMenuByEscape();\n      return true;\n',
      '    if (key === KeyCode.KEYCODE_ESCAPE) {\n      if (!this.pluginMenuOpen) { return false; }\n      return false;\n'), /Esc 须自己关闭|离线回放/],
    ['pane 二级菜单 Esc 关闭不回焦', PANE, (t) => t.replace(
      '    this.pluginMenuReturnFocus = true;\n', ''), /离线回放/],
    ['pane 二级菜单 Esc 回焦放当刻同步抢焦', PANE, (t) => t.replace(
      '    this.pluginMenuReturnFocus = true;\n',
      '    this.getUIContext().getFocusController().requestFocus(PLUGIN_PAGE_MENU_ID);\n'), /离线回放/],
    ['pane 二级菜单打开前不预聚焦触发钮', PANE, (t) => t.replace(
      '    try {\n      this.getUIContext().getFocusController().requestFocus(PLUGIN_PAGE_MENU_ID);\n    } catch (_) {}\n    this.pluginMenuOpen = true;',
      '    this.pluginMenuOpen = true;'), /离线回放|默认回焦/],
    ['pane 二级菜单触发钮回写只读焦点冗余回调', PANE, (t) => t.replace(
      "    .accessibilityText($r('app.string.desktop_plugin_page_more_menu'))\n",
      "    .accessibilityText($r('app.string.desktop_plugin_page_more_menu'))\n    .onFocus((): void => {})\n"), /onFocus/],
    ['pane 二级菜单 Esc 回焦不校验过期/已重开', PANE, (t) => t.replace(
      '      if (token !== this.pluginMenuRefocusToken || this.pluginMenuOpen ||\n        this.pluginMenuRevision !== revision || !this.active) { return; }',
      '      if (false) { return; }'), /离线回放/],
    ['pane 二级菜单指针新操作不取消回焦', PANE, (t) => t.replace(
      '  private releasePluginMenuKeyboard(): void {\n    this.cancelPluginSecondaryMenuRefocus();\n',
      '  private releasePluginMenuKeyboard(): void {\n'), /新操作|离线回放/],
    ['pane 二级菜单 Esc 回焦目标错', PANE, (t) => t.replaceAll(
      'requestFocus(PLUGIN_PAGE_MENU_ID);', 'requestFocus(PLUGIN_PAGE_MENU_ID + "Wrong");'), /离线回放/],
    ['pane 二级菜单出现不请求首项焦点', PANE, (t) => t.replace(
      'this.getUIContext().getFocusController().requestFocus(target);',
      'this.getUIContext().getFocusController().requestFocus("desktopPluginSecondarySettings");'), /离线回放/],
    ['pane 二级菜单首项聚焦不重试', PANE, (t) => t.replace(
      'if (attempt < 2) { this.schedulePluginSecondaryMenuFocus(attempt + 1); }', ''), /离线回放/],
    ['pane 二级菜单消失不清行态', PANE, (t) => t.replace(
      '      this.pluginSecondaryMenuCancelFocus();\n      this.resetPluginMenuKeyboard();\n    }\n    if (!this.pluginMenuReturnFocus)',
      '      this.pluginSecondaryMenuCancelFocus();\n    }\n    if (!this.pluginMenuReturnFocus)'), /离线回放/],
    ['pane 二级菜单销毁不作废 timer/轮次', PANE, (t) => t.replace(
      '    this.pluginSecondaryMenuInvalidate();\n    if (this.pluginMenuOpen) { this.pluginMenuOpen = false; }\n    this.stopManagerTabRead();\n',
      '    if (this.pluginMenuOpen) { this.pluginMenuOpen = false; }\n    this.stopManagerTabRead();\n'), /销毁|作废/],
    ['pane 二级菜单点击选择不收受控弹层', PANE, (t) => t.replace(
      '  private choosePluginSecondaryMenuItem(item: DesktopSettingsChoiceItem): void {\n    this.pluginMenuRevision++;\n    this.cancelPluginSecondaryMenuRefocus();\n    this.pluginSecondaryMenuCancelFocus();\n    this.pluginMenuOpenLast = false;\n    if (this.pluginMenuOpen) { this.pluginMenuOpen = false; }\n',
      '  private choosePluginSecondaryMenuItem(item: DesktopSettingsChoiceItem): void {\n    this.pluginMenuRevision++;\n    this.cancelPluginSecondaryMenuRefocus();\n    this.pluginSecondaryMenuCancelFocus();\n    this.pluginMenuOpenLast = false;\n'), /离线回放/],
    ['pane 二级菜单行退回 MenuItem 载体', PANE, (t) => t.replace(
      '  private PluginSecondaryMenuRow(item: DesktopSettingsChoiceItem) {\n    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {',
      '  private PluginSecondaryMenuRow(item: DesktopSettingsChoiceItem) {\n    MenuItem(this.rowActions) {'), /Column 内自定义 Button/],
    ['pane 二级菜单行度量回退', PANE, (t) => t.replace(
      ".width('100%').constraintSize({ minHeight: 34 }).alignItems(VerticalAlign.Center)\n        .padding({ left: 8, right: 8, top: 6, bottom: 6 }).borderRadius(Radius.M)",
      ".width('100%').constraintSize({ minHeight: 30 }).alignItems(VerticalAlign.Center)\n        .padding({ left: 10, right: 10, top: 6, bottom: 6 }).borderRadius(Radius.S)"), /行度量\/视觉/],
    ['pane 二级菜单行丢尾勾条件', PANE, (t) => t.replace(
      '        if (item.selected === true) {', '        if (false) {'), /尾勾选条件/],
    ['pane 二级菜单行禁用丢 0.4', PANE, (t) => t.replace(
      '.opacity(item.enabled !== false ? 1 : 0.4)', '.opacity(1)'), /禁用 0.4/],
    ['pane 二级菜单行恢复系统 focusBox/hover', PANE, (t) => t.replace(
      '    .focusBox({ strokeWidth: LengthMetrics.vp(0) }).focusOnTouch(false)\n    .stateEffect(false).hoverEffect(HoverEffect.None)\n    .accessibilityText(this.resourceText(item.label))',
      '    .focusBox(desktopFocusBox()).focusOnTouch(false)\n    .stateEffect(true).hoverEffect(HoverEffect.Auto)\n    .accessibilityText(this.resourceText(item.label))'), /focusBox/],
    ['pane 二级菜单行行高回退裸值', PANE, (t) => t.replace(
      '.lineHeight(DESKTOP_TYPE_SMALL_LINE).fontWeight(400)', '.lineHeight(20).fontWeight(400)'), /行度量\/视觉/],
    ['pane 二级菜单行无障碍文本回退 ResourceStr', PANE, (t) => t.replace(
      '.accessibilityText(this.resourceText(item.label)).accessibilitySelected(item.selected === true)',
      '.accessibilityText(item.label).accessibilitySelected(item.selected === true)'), /resourceText/],
    ['pane 二级菜单行丢独立填充', PANE, (t) => t.replace(
      '.backgroundColor(this.pluginSecondaryMenuRowFill(item.key, item.enabled !== false))',
      '.backgroundColor(Color.Transparent)'), /独立填充/],
    ['pane 二级菜单行填充丢键盘模态门控', PANE, (t) => t.replace(
      '(this.pluginSecondaryMenuKeyboard && this.pluginMenuFocusRow === rowId)',
      '(this.pluginMenuFocusRow === rowId)'), /离线回放|独立判定/],
    ['pane 二级菜单行填充丢禁用门控', PANE, (t) => t.replace(
      '    if (!enabled) { return Color.Transparent; }\n', '    if (false) { return Color.Transparent; }\n'), /离线回放|独立判定/],
    ['pane 二级菜单行选择不收口', PANE, (t) => t.replace(
      '    .onClick((): void => { this.choosePluginSecondaryMenuItem(item); })\n', ''), /选择收口/],
    ['pane 二级菜单行丢焦点跟踪', PANE, (t) => t.replace(
      '    .onFocus((): void => { this.pluginMenuFocusRow = item.key; })\n', ''), /焦点\/hover 行跟踪/],
    ['pane 二级菜单 ↑ 不环绕', PANE, (t) => t.replace(
      'else if (key === KeyCode.KEYCODE_DPAD_UP) { next = (current + count - 1) % count; }',
      'else if (key === KeyCode.KEYCODE_DPAD_UP) { next = Math.max(0, current - 1); }'), /离线回放/],
    ['DesktopMenuRow 行 id 丢接线', 'menuList', (t) => t.replaceAll('.id(this.rowId)', ''), /rowId|稳定聚焦/],
    ['pane 遗留已废弃共享行内模态', PANE, (t) => t.replace(
      '  private pluginMenuRevision: number = 0;\n',
      '  private pluginMenuRevision: number = 0;\n  private pluginMenuModal: DesktopMenuKeyboardModal = new DesktopMenuKeyboardModal();\n'), /共享行内模态|废弃/],
    ['DesktopMenuRow 废弃 keyboardModal 回流', 'menuList', (t) => t.replace(
      "  rowId: string = 'desktopMenuRow';\n",
      "  rowId: string = 'desktopMenuRow';\n  keyboardModal?: DesktopMenuKeyboardModal = undefined;\n"), /DesktopMenuKeyboardModal|废弃/],
    ['pane 二级菜单宽度丢尾勾槽', PANE, (t) => t.replace(
      '        (checked[i] === true ? 20 : 0);', '        0;'), /宽度|尾勾槽/],
    ['pane 二级菜单宽度丢 360 上限', PANE, (t) => t.replace(
      'const maximum: number = Math.max(minimum, Math.min(360, available));',
      'const maximum: number = Math.max(minimum, available);'), /宽度|360/],
    ['pane 二级菜单丢菜单体外边距 4', PANE, (t) => t.replace(
      '.width(this.pluginSecondaryMenuWidth()).padding(4)', '.width(this.pluginSecondaryMenuWidth())'), /内边距/],
    ['pane 二级菜单 key 丢选中态', PANE, (t) => t.replace(
      "      }, (item: DesktopSettingsChoiceItem): string => item.key + ':' + this.resourceText(item.label) + ':' +\n        (item.selected ? '1' : '0') + ':' + (item.enabled !== false ? '1' : '0'))",
      '      }, (item: DesktopSettingsChoiceItem): string => item.key)'), /ForEach key|选中态/],
    ['pane 二级菜单指针按下不清键盘模态', PANE, (t) => t.replace(
      "    .onTouch((event: TouchEvent): void => {\n      if (event.type === TouchType.Down) { this.releasePluginMenuKeyboard(); }\n    })\n", ''), /指针按下/],
    ['pane 市场 Labels 菜单恢复额外蓝环', PANE, (t) => t.replace(
      '        DesktopMenuRow({ label: row.title, checked: this.marketQuery.labels.includes(row.id),\n          fileProfile: false, focusRing: false,',
      '        DesktopMenuRow({ label: row.title, checked: this.marketQuery.labels.includes(row.id),\n          fileProfile: false, focusRing: true,'), /Labels|蓝环/],
    ['pane 市场 Sort 菜单丢有界宽度', PANE, (t) => t.replace(
      '    }.width(this.marketSortMenuWidth()).padding(4)', '    }'), /Sort|宽度|内边距/],
    ['pane 市场 Labels 锚点丢指针清理', PANE, (t) => t.replace(
      "            if (hovered) { this.releaseMarketMenuKeyboard(); }\n            this.setPrimaryHover('ghost:' + MARKET_LABELS_ID, hovered && !this.busy);",
      "            this.setPrimaryHover('ghost:' + MARKET_LABELS_ID, hovered && !this.busy);"), /锚点|指针/],
    ['pane 市场 Labels 锚点回用二级清理', PANE, (t) => t.replace(
      "            if (hovered) { this.releaseMarketMenuKeyboard(); }\n            this.setPrimaryHover('ghost:' + MARKET_LABELS_ID, hovered && !this.busy);",
      "            if (hovered) { this.releasePluginMenuKeyboard(); }\n            this.setPrimaryHover('ghost:' + MARKET_LABELS_ID, hovered && !this.busy);"), /MARKET_LABELS_ID|锚点/],
    ['pane 市场 Sort 锚点丢指针清理', PANE, (t) => t.replace(
      "            if (hovered) { this.releaseMarketMenuKeyboard(); }\n            this.setPrimaryHover('ghost:' + MARKET_SORT_ID, hovered && !this.busy);",
      "            this.setPrimaryHover('ghost:' + MARKET_SORT_ID, hovered && !this.busy);"), /MARKET_SORT_ID|锚点|指针/],
    ['pane 市场 Labels 锚点丢 onKeyPreIme', PANE, (t) => t.replace(
      '          .onKeyPreIme((event: KeyEvent): boolean => this.marketMenuKey(event))\n          .bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight))',
      '          .bindMenu(this.MarketLabelsMenu(), desktopMenuOptions(Placement.BottomRight))'), /onKeyPreIme|MARKET_LABELS_ID|锚点/],
    ['pane 市场 Sort 锚点键盘回用二级行键', PANE, (t) => t.replace(
      '          .onKeyPreIme((event: KeyEvent): boolean => this.marketMenuKey(event))\n          .bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight))',
      '          .onKeyEvent((event: KeyEvent): boolean => this.pluginSecondaryMenuRowKey(event))\n          .bindMenu(this.MarketSortMenu(), desktopMenuOptions(Placement.BottomRight))'), /MARKET_SORT_ID|锚点/],
    ['pane 市场 Labels 菜单焦点态回用二级弹层', PANE, (t) => t.replace(
      "          fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,\n          rowId: 'desktopPluginDiscoverLabel-'",
      "          fileProfile: false, focusRing: false, focusVisible: this.pluginSecondaryMenuKeyboard,\n          rowId: 'desktopPluginDiscoverLabel-'"), /Labels/],
    ['pane 市场 Sort 菜单焦点态回用二级弹层', PANE, (t) => t.replace(
      "          fileProfile: false, focusRing: false, focusVisible: this.marketMenuKeyboard,\n          rowId: 'desktopPluginDiscoverSortRow-'",
      "          fileProfile: false, focusRing: false, focusVisible: this.pluginSecondaryMenuKeyboard,\n          rowId: 'desktopPluginDiscoverSortRow-'"), /Sort/],
    ['pane 市场 Labels 菜单键盘接线回用二级行键', PANE, (t) => t.replace(
      '          onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })\n      }, (row: DesktopMarketDeclaration): string =>',
      '          onKeyRow: (event: KeyEvent): boolean => this.pluginSecondaryMenuRowKey(event) })\n      }, (row: DesktopMarketDeclaration): string =>'), /Labels/],
    ['pane 市场 Sort 菜单键盘接线回用二级行键', PANE, (t) => t.replace(
      '          onKeyRow: (event: KeyEvent): boolean => this.marketMenuKey(event) })\n      }, (row: DesktopMarketSortRow): string =>',
      '          onKeyRow: (event: KeyEvent): boolean => this.pluginSecondaryMenuRowKey(event) })\n      }, (row: DesktopMarketSortRow): string =>'), /Sort/],
    ['pane 市场菜单独立键盘态声明回流二级弹层', PANE, (t) => t.replace(
      '@State private marketMenuKeyboard: boolean = false;',
      '@State private pluginSecondaryMenuKeyboard: boolean = false;'), /独立.*marketMenuKeyboard|市场菜单键盘/],
    ['pane 市场菜单键 Esc 不清独立键盘态', PANE, (t) => t.replace(
      '      if (event.keyCode === KeyCode.KEYCODE_ESCAPE) {\n        this.releaseMarketMenuKeyboard();\n      } else if (this.plainMarketSourceKey(event, true) && !this.marketMenuKeyboard) {',
      '      if (event.keyCode === KeyCode.KEYCODE_ESCAPE) {\n      } else if (this.plainMarketSourceKey(event, true) && !this.marketMenuKeyboard) {'), /市场菜单键盘/],
    ['pane 市场菜单键不点亮独立键盘态', PANE, (t) => t.replace(
      '      } else if (this.plainMarketSourceKey(event, true) && !this.marketMenuKeyboard) {\n        this.marketMenuKeyboard = true;',
      '      } else if (this.plainMarketSourceKey(event, true) && !this.marketMenuKeyboard) {\n        this.pluginSecondaryMenuKeyboard = true;'), /市场菜单键盘/],
    ['pane 市场菜单清理误改二级弹层键盘态', PANE, (t) => t.replace(
      '  private releaseMarketMenuKeyboard(): void {\n    if (this.marketMenuKeyboard) { this.marketMenuKeyboard = false; }\n  }',
      '  private releaseMarketMenuKeyboard(): void {\n    if (this.pluginSecondaryMenuKeyboard) { this.pluginSecondaryMenuKeyboard = false; }\n  }'), /市场菜单键盘/],
    ['pane 市场筛选项选择后不清独立菜单键盘态', PANE, (t) => t.replace(
      '  private toggleMarketLabel(id: string): void {\n    this.releaseMarketMenuKeyboard();',
      '  private toggleMarketLabel(id: string): void {'), /市场菜单键盘/],
    ['pane 市场排序选择后不清独立菜单键盘态', PANE, (t) => t.replace(
      '  private chooseMarketSort(sort: DesktopMarketSort): void {\n    this.releaseMarketMenuKeyboard();',
      '  private chooseMarketSort(sort: DesktopMarketSort): void {'), /市场菜单键盘/],
    ['pane 二级菜单选中条件回退', PANE, (t) => t.replace(
      "selected: this.tab === 'entries'", 'selected: false'), /选中条件/],
    ['pane 二级菜单处理函数派错页', PANE, (t) => t.replace(
      "action: (): void => { this.selectSecondaryPage('entries'); }",
      "action: (): void => { this.selectSecondaryPage('settings'); }"), /离线回放|处理函数/],
    ['pane 二级菜单忙态丢透明度', PANE, (t) => t.replace(
      '.opacity(this.busy ? 0.5 : 1)', ''), /忙态禁用/],
    ['尾勾选助手回行首 icon', 'menuOptions', (t) => t.replace(
      "endIcon: item.selected ? $r('app.media.dsh_dock_check') : undefined",
      "icon: item.selected ? $r('app.media.dsh_dock_check') : undefined"), /desktopSettingsChoiceMenu/],
    ['尾勾选助手丢处理函数', 'menuOptions', (t) => t.replace(
      '.onChange((): void => { item.action(); })', ''), /desktopSettingsChoiceMenu/],
  ];
  let missed = 0;
  for (const [name, key, mutate, expect] of mutations) {
    const orig = sources[key];
    const changed = mutate(orig);
    if (changed === orig) { console.error(`✗ 自检：变异锚点未命中（${name}）`); missed += 1; continue; }
    const hit = judge({ ...sources, [key]: changed }).some((p) => expect.test(p));
    if (!hit) { console.error(`✗ 自检：变异体未判红（${name} → ${expect}）`); missed += 1; }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}
