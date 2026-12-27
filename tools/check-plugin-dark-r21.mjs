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
      need(row.includes('.opacity(this.rowEnabled(creatorRow) ? 1 : 0.4)'),
        'addMenu 弹层行：禁用行应整行 opacity 0.4（Menu.module.css .item:disabled）');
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
      const splitOpacity = (s.match(/\.opacity\(this\.canAdd \? 1 : 0\.4\)/g) ?? []).length;
      need(splitOpacity === 2, 'addMenu：split 两段禁用时各应 opacity 0.4（Button.module.css .button:disabled）');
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
    const trigger = slice(s, 'private PluginSecondaryMenu() {', ['\n  /** 无搭车槽时']) ?? '';
    need(trigger.length > 0, 'pane：找不到 PluginSecondaryMenu');
    if (trigger.length > 0) {
      need(trigger.includes('.bindMenu(desktopSettingsChoiceMenu(this.pluginSecondaryMenuItems()), desktopMenuOptions(Placement.BottomRight))'),
        'pane 标题二级菜单：须经 desktopSettingsChoiceMenu 真实 MenuItem 尾勾选接线，保留 .bindMenu 锚点');
      need(/import\s*\{[^}]*\bdesktopSettingsChoiceMenu\b[^}]*\}\s*from\s*'\.\/DesktopMenuOptions'/.test(s) &&
        /import\s+type\s*\{[^}]*\bDesktopSettingsChoiceItem\b[^}]*\}\s*from\s*'\.\/DesktopMenuOptions'/.test(s),
        'pane 标题二级菜单：缺少 DesktopMenuOptions 的 desktopSettingsChoiceMenu / DesktopSettingsChoiceItem import');
      need(trigger.includes('.height(30).padding(0).borderRadius(Radius.M)'),
        'pane 标题二级菜单：网格/圆角应为 h30 / r12 回退');
      need(trigger.includes('.opacity(this.busy ? 0.5 : 1)'),
        'pane 标题二级菜单：忙态禁用应 opacity 0.5（PluginManagerPage.module.css .iconButton:disabled）');
    }
    need(mo.includes('export function desktopSettingsChoiceMenu(') &&
      mo.includes('MenuItem({ content: item.label,') &&
      mo.includes('endIcon: item.selected ? $r(\'app.media.dsh_dock_check\') : undefined') &&
      mo.includes('.accessibilitySelected(item.selected)') &&
      mo.includes('.onChange((): void => { item.action(); })'),
      'pane 标题二级菜单：desktopSettingsChoiceMenu 须为真实 MenuItem 尾随 endIcon 且 onChange 调用 item.action');
    problems.push(...replayPluginSecondaryMenu(s));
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
    ['AddMenu 禁用行丢透明度', A, (t) => mutateMenuRow(t, (r) => r.replace(
      '.opacity(this.rowEnabled(creatorRow) ? 1 : 0.4)', '')), /禁用行/],
    ['AddMenu 焦点 wash 不看键盘模态', A, (t) => mutateMenuRow(t, (r) => r.replace(
      'this.focusRowEnter(id, this.rowEnabled(creatorRow))', 'this.focusRow = id;')), /模态门控/],
    ['AddMenu 按键不切键盘模态', A, (t) => t.replaceAll('this.noteKeyboardNavigation();', '').replaceAll('this.noteKeyboardNavigation(); ', ''), /键盘模态/],
    ['AddMenu split 丢禁用透明度', A, (t) => t.replaceAll('.opacity(this.canAdd ? 1 : 0.4)', ''), /split/],
    ['AddMenu 焦点模态回放变异', A, (t) => t.replace(
      'this.focusedRowKey = id;\n    this.lastNativeRowKey = id;\n    if (this.keyboard) { this.focusRow = id; }',
      'this.focusedRowKey = id;\n    this.lastNativeRowKey = id;\n    this.focusRow = id;'), /离线回放：.*键盘/],
    ['pane 二级菜单绕过尾勾选菜单', PANE, (t) => t.replace(
      '.bindMenu(desktopSettingsChoiceMenu(this.pluginSecondaryMenuItems()), desktopMenuOptions(Placement.BottomRight))',
      '.bindMenu(this.pluginSecondaryMenuItems(), desktopMenuOptions(Placement.BottomRight))'), /尾勾选/],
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