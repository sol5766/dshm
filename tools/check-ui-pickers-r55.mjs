#!/usr/bin/env node
/**
 * R55-4 门禁（R54-3B-08/09/13/14）：模型选择器 / 审批拒绝钮 / 工作区选择器 / 团队错误行对齐 WebUI。
 *
 * 受检文件（仅这 3 个）：
 *   model    entry/src/main/ets/desktop/DesktopModelPicker.ets
 *   approval entry/src/main/ets/desktop/DesktopApprovalCard.ets
 *   picker   entry/src/main/ets/desktop/DesktopWorkspacePicker.ets
 *
 * 标签：
 *   [B-08] ModelPicker DrillRow：值字色 font_tertiary（ModelSelect.module.css .cellValue），
 *          箭头 14→12 + colorFilter desktop_surface_label_tertiary（.cellChevron）；
 *          行高 34 / pad 0 8 / r12 / gap6 保留。
 *   [B-09] ApprovalCard 拒绝钮非 hover 描边由 workspace_border 换 desktop_hairline_l3
 *          （Button.module.css .outline → border-l3）；红 hover / 36 / r12 保留。
 *   [B-13] WorkspacePicker WorkspaceRow：标题 + 后缀收进内层 Row(space 4)
 *          （WorkspacePicker.module.css .disambiguated gap 4）；maxWidth / 点击 / 勾选保留。
 *   [B-14] ModelPicker TeamPane teamProblem：Row(space 6) + pad 6 7 + Radius.M +
 *          margin bottom 3 + lineHeight 16 + desktop_surface_hover_danger 底
 *          （ModelSelect.module.css .error，interactive-bg-hover-danger）。
 *   [REGRESS] 焦点 / a11y / hover / 键盘 / 回调 / 业务分支与尺寸不回退；
 *             ModelPicker.bindPopup 外框显式 radius: DESKTOP_RADIUS_LG（ModelSelect.tsx:552
 *             <MenuSurface> 不传 compact，ModelSelect.module.css .menu/.settingsMenu 未覆盖半径）。
 *   [FOCUS] ModelPicker.focusAfterRender / close 真实方法 stripTypeScriptTypes+vm 假定时器回放：
 *           requestFocus(150002) 异常不外冒；close(true) 回焦 trigger；旧轮/会话/菜单变化不聚焦。
 *
 * 用法：
 *   node tools/check-ui-pickers-r55.mjs
 *   node tools/check-ui-pickers-r55.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  model: 'entry/src/main/ets/desktop/DesktopModelPicker.ets',
  approval: 'entry/src/main/ets/desktop/DesktopApprovalCard.ets',
  picker: 'entry/src/main/ets/desktop/DesktopWorkspacePicker.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function replaceAllInDrill(text, needle, replacement, label) {
  const at = text.indexOf(DRILL_START);
  if (at < 0) throw new Error(`self-test 区块未命中（${label}）：DrillRow`);
  let to = text.length;
  for (const end of ['\n  @Builder']) {
    const next = text.indexOf(end, at + DRILL_START.length);
    if (next >= 0 && next < to) to = next;
  }
  const block = text.slice(at, to);
  if (!block.includes(needle)) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  return text.slice(0, at) + block.split(needle).join(replacement) + text.slice(to);
}

const DRILL_START = 'private DrillRow(id: string, label: ResourceStr, value: ResourceStr) {';
const TEAM_START = 'private TeamPane() {';
const REJECT_START = "Button($r('app.string.desktop_approval_reject'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })";
const ALLOW_START = 'Button(this.applicationAllowLabel || $r(\'app.string.desktop_approval_allow\'), {';
const ROW_START = 'private WorkspaceRow(entry: DesktopWorkspacePickerEntry, menu: number) {';

function grabMethod(src, name) {
  let at = src.indexOf('\n  private ' + name + '(');
  if (at < 0) at = src.indexOf('\n  ' + name + '(');
  if (at < 0) throw new Error('找不到真实方法：' + name);
  const from = at + 3, lineEnd = src.indexOf('\n', from);
  if (src.slice(from, lineEnd).trimEnd().endsWith('}')) return src.slice(from, lineEnd);
  return src.slice(from, src.indexOf('\n  }', from) + 4);
}
function grabField(src, name) {
  const at = src.indexOf('\n  private readonly ' + name + ' = ');
  if (at < 0) throw new Error('找不到真实字段：' + name);
  const from = at + 3, lineEnd = src.indexOf('\n', from);
  return src.slice(from, lineEnd).trimEnd();
}
function checkFocusReplay(model) {
  const errors = [];
  try {
    const src = ['pickerKey', 'focusAfterRender', 'close', 'cancelFocusPending', 'clearRowFeedback'].map((n) => grabMethod(model, n)).join('\n');
    let now = 0, seq = 0, calls = [], throwFocus = false;
    const timers = new Map();
    const advance = (ms) => {
      for (const target = now + ms; ;) {
        let best = null;
        for (const [id, t] of timers) if (t.at <= target && (!best || t.at < best[1].at)) best = [id, t];
        if (!best) { now = target; return; }
        timers.delete(best[0]); now = best[1].at; best[1].fn();
      }
    };
    const ctx = {
      setTimeout: (fn, ms = 0) => { const id = ++seq; timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0) }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
      $r: (n) => 'r:' + n,
    };
    const Probe = runInNewContext(stripTypeScriptTypes('class P {\n' + src + '\nsyncAnnouncement() {}\nreleasePopupViewport() {}\n}\nP'), ctx);
    const reset = (patch) => {
      calls = []; throwFocus = false; timers.clear(); now = 0;
      const p = Object.assign(new Probe(), { sessionId: 's', opened: true, pane: 'models', hoverKey: '', focusKey: '', focusTimer: -1, focusToken: 0 }, patch);
      p.getUIContext = () => ({ getFocusController: () => ({ requestFocus: (id) => {
        calls.push(id);
        if (throwFocus) { const e = new Error('unfocusable ancestor'); e.code = 150002; throw e; }
      } }) });
      return p;
    };
    const run = (label, body) => { try { body(); } catch (e) { errors.push(label + '：' + (e && e.message ? e.message : String(e))); } };
    const eq = (label, want) => { if (JSON.stringify(calls) !== JSON.stringify(want)) errors.push(label + '（实际：' + JSON.stringify(calls) + '）'); };
    run('requestFocus 抛 150002 异常外冒', () => {
      const p = reset({ sessionId: 'a' }); throwFocus = true; p.focusAfterRender('search'); advance(500);
      eq('抛错前未按预期尝试聚焦 search', ['desktopModelPicker-search-a']);
    });
    run('close(true) 回焦流程异常', () => {
      const p = reset({ sessionId: 'b', pane: 'root' }); p.close(true);
      if (p.opened !== false) errors.push('close(true) 未关闭菜单');
      advance(500); eq('close(true) 未回焦 trigger', ['desktopModelPicker-trigger-b']);
    });
    for (const [label, mutate, want] of [
      ['会话变化后旧轮计时器', (p) => { p.sessionId = 'new'; }, []],
      ['菜单面板变化后旧轮计时器', (p) => { p.pane = 'team'; }, []],
      ['菜单关闭后旧轮计时器', (p) => { p.opened = false; }, []],
      ['旧轮 focusToken 失效计时器', (p) => { const stale = [...timers.values()].map((t) => t.fn); p.focusAfterRender('search'); for (const f of stale) f(); }, ['desktopModelPicker-search-s']],
    ]) {
      run(label + '仍聚焦异常', () => {
        const p = reset({ sessionId: 's' }); p.focusAfterRender('search'); mutate(p); advance(500); eq(label + '仍聚焦', want);
      });
    }
    if (errors.length === 0 && calls.length === 0) errors.push('焦点回放未观测到任何聚焦调用');
  } catch (err) {
    errors.push('焦点动态回放无法执行：' + (err && err.message ? err.message : String(err)));
  }
  return errors;
}

/**
 * R534/R545 边界回放：用真实 DesktopConversationPane 的常量与工具行宽度方法，
 * 在 32–45vp 等边界上验证 composerControlWrap 按模型 44vp 最小宽度判折行；
 * R545 起按 .row 内容盒 innerWidth <= 560 判紧凑：外层 gap 与左槽 .modes 为 12/8，
 * .standardControls 内右槽控件到模型固定 12（不随紧凑降 8）。
 */
function checkPaneWrapReplay(pane) {
  const errors = [];
  try {
    const names = ['composerToolbarGap', 'composerToolbarInnerWidth', 'composerPermissionCompact',
      'composerHasPermission', 'composerPlanActive', 'composerLeadingFixedWidth', 'composerActionsWidth',
      'composerTrailingFixedWidth', 'composerTrailingSlotWidth', 'composerInlineModelWidth', 'composerControlWrap'];
    const paneMethods = new Set(Array.from(pane.matchAll(/^  private ([A-Za-z0-9_]+)\(/gm), (m) => m[1]));
    const grabbed = new Set();
    const srcParts = [];
    const queue = [...names];
    while (queue.length > 0) {
      const name = queue.shift();
      if (grabbed.has(name)) continue;
      const method = grabMethod(pane, name);
      grabbed.add(name);
      srcParts.push(method);
      for (const m of method.matchAll(/this\.([A-Za-z0-9_]+)\(/g)) {
        const dep = m[1];
        if (dep !== 'composerShowsStop' && dep !== 'composerShowsPrimary' && paneMethods.has(dep) && !grabbed.has(dep)) {
          queue.push(dep);
        }
      }
    }
    const consts = [];
    for (const m of pane.matchAll(/^const ([A-Z][A-Z0-9_]*): number = ([^;]+);$/gm)) {
      consts.push(`const ${m[1]} = ${m[2]};`);
    }
    for (const required of ['COMPOSER_DOCK_INSET', 'COMPOSER_TOOLBAR_GAP', 'COMPOSER_TOOLBAR_GAP_COMPACT',
      'COMPOSER_TOOLBAR_COMPACT_WIDTH', 'COMPOSER_TOOLBAR_BUTTON', 'COMPOSER_MODEL_PICKER_MIN_WIDTH',
      'COMPOSER_PERMISSION_COMPACT_WIDTH']) {
      if (!consts.some((line) => line.startsWith('const ' + required + ' ='))) {
        throw new Error('缺少常量：' + required);
      }
    }
    const ctx = { FlexWrap: { Wrap: 'Wrap', NoWrap: 'NoWrap' } };
    const Probe = runInNewContext(stripTypeScriptTypes(
      consts.join('\n') + '\nclass P {\n' + srcParts.join('\n') + '\ncomposerShowsStop() { return false; }\n' +
      'composerShowsPrimary() { return false; }\n}\nP'), ctx);
    const probe = (patch) => Object.assign(new Probe(), {
      composerToolbarWidth: 0, embedded: false, composerVoiceExpanded: false, sessionId: 's',
      snapshot: { sessionId: 's', loading: false, permissions: [], planMode: false },
      inputLeftWidth: 0, inputRightWidth: 0, composerPermissionWidth: 0, composerPlanWidth: 0,
    }, patch);
    const widthFor = (p, target) => {
      for (let w = 1; w <= 900; w++) {
        p.composerToolbarWidth = w;
        if (p.composerInlineModelWidth() === target) return w;
      }
      return -1;
    };
    const eq = (label, got, want) => {
      if (got !== want) errors.push(`${label}（实际 ${got}，应为 ${want}）`);
    };
    const roomAt = (width, patch, left, right) => probe({
      ...patch, composerToolbarWidth: width, inputLeftWidth: left, inputRightWidth: right,
    }).composerInlineModelWidth();
    const gapAt = (width) => probe({ composerToolbarWidth: width }).composerToolbarGap();

    // R545：@container(max-width:560px) 量 .row 内容盒（量宽减左右 16 内边距）且含 560。
    for (const [width, gap] of [[0, 12], [575, 8], [576, 8], [577, 12], [760, 12]]) {
      eq(`工具行 ${width}vp 的 gap`, gapAt(width), gap);
    }
    const stopAndSend = { composerShowsStop: () => true, composerShowsPrimary: () => true };
    for (const [label, width, gap, inner] of [['紧凑', 500, 8, 484], ['常规', 760, 12, 744]]) {
      const base = inner - 32 - gap - (32 + gap);
      eq(`${label}基准模型槽预算`, roomAt(width, {}, 0, 0), base);
      eq(`${label}左槽 .modes 成本`, roomAt(width, {}, 60, 0), base - (60 + gap));
      eq(`${label}右槽 .standardControls 到模型固定 12`, roomAt(width, {}, 0, 40), base - (40 + 12));
      eq(`${label}左右槽成本`, roomAt(width, {}, 60, 40), base - (60 + gap) - (40 + 12));
      eq(`${label}停止+发送成本`, roomAt(width, stopAndSend, 0, 0), base - (64 + 2 * gap));
    }

    const cases = [
      ['基准', {}],
      ['有权限药丸', { snapshot: { sessionId: 's', loading: false, permissions: [{ value: 'ask' }], planMode: false },
        composerPermissionWidth: 96 }],
      ['有停止+发送', { composerShowsStop: () => true, composerShowsPrimary: () => true }],
      ['有左右第三方槽', { inputLeftWidth: 60, inputRightWidth: 40 }],
    ];
    for (const [label, patch] of cases) {
      for (const target of [0, 31, 32, 33, 40, 43, 44, 45, 80, 455, 456, 500]) {
        const p = probe(patch);
        const w = widthFor(p, target);
        if (w < 0) { errors.push(`${label}：找不到分给模型 ${target}vp 的工具行宽度`); continue; }
        const want = target >= 44 ? 'NoWrap' : 'Wrap';
        let got;
        try { got = p.composerControlWrap(); } catch (e) { got = 'throw:' + e.message; }
        if (got !== want) {
          errors.push(`${label}：模型槽 ${target}vp（工具行 ${w}vp）应为 ${want}，实际 ${got}`);
        }
      }
    }
  } catch (err) {
    errors.push('工具行折行边界回放无法执行：' + (err && err.message ? err.message : String(err)));
  }
  return errors;
}

/**
 * R597 弹层宽度回放：打开时读一次窗口宽度并订阅 windowSizeChange，关闭/卸载释放；
 * 渲染期 popupWidth 只读 @State viewportWidth，不再同步查窗口。覆盖 root/team 240、
 * models/effort 上限 420 与 24 边距、重复渲染不查窗口、缩放实时重排、无宿主/异常回退。
 */
function checkPopupWidthReplay(model) {
  const errors = [];
  try {
    const consts = [];
    for (const m of model.matchAll(/^const (MODEL_PICKER_[A-Z0-9_]+): number = ([^;]+);$/gm)) {
      consts.push(`const ${m[1]} = ${m[2]};`);
    }
    for (const required of ['MODEL_PICKER_ROOT_WIDTH', 'MODEL_PICKER_PANE_WIDTH', 'MODEL_PICKER_VIEWPORT_INSET']) {
      if (!consts.some((line) => line.startsWith('const ' + required + ' ='))) {
        throw new Error('缺少常量：' + required);
      }
    }
    const listener = grabField(model, 'viewportChanged');
    const methods = ['popupWidth', 'readPopupViewport', 'watchPopupViewport', 'releasePopupViewport',
      'show', 'close', 'aboutToDisappear'].map((n) => grabMethod(model, n)).join('\n');
    let windowPx = 2400;
    let mode = 'ok';
    let findCalls = 0, rectCalls = 0, onCalls = 0, offCalls = 0;
    const listenerSet = new Set();
    const owner = {
      getWindowProperties: () => {
        rectCalls += 1;
        if (mode === 'throwRect') throw new Error('no window rect');
        return { windowRect: { width: windowPx } };
      },
      on: (event, fn) => {
        if (event !== 'windowSizeChange') throw new Error('监听事件名应为 windowSizeChange：' + event);
        onCalls += 1;
        if (mode === 'throwOn') throw new Error('subscribe failed');
        listenerSet.add(fn);
      },
      off: (event, fn) => {
        if (event !== 'windowSizeChange') throw new Error('解绑事件名应为 windowSizeChange：' + event);
        offCalls += 1;
        listenerSet.delete(fn);
      },
    };
    const ctx = {
      window: {
        findWindow: () => {
          findCalls += 1;
          if (mode === 'throwWindow') throw new Error('no owner window');
          return owner;
        },
      },
    };
    const Probe = runInNewContext(stripTypeScriptTypes(
      consts.join('\n') + '\nclass P {\n' + listener + '\n' + methods +
      '\nclearRowFeedback() {}\ncancelFocusPending() {}\nselectedModel() { return undefined; }\n' +
      'updateResults(query) { this.query = query; }\nsyncAnnouncement() {}\nfocusAfterRender() {}\n}\nP'), ctx);
    const make = (patch) => {
      const p = Object.assign(new Probe(), {
        pane: 'models', query: '', opened: false, keyboard: false, chooseVersion: 0,
        viewportWidth: 0, viewportWindow: undefined, onLoad: () => {},
      }, patch);
      p.getUIContext = () => ({
        getWindowName: () => (mode === 'noname' ? '' : 'qa-window'),
        px2vp: (value) => value / 2,
      });
      return p;
    };
    const eq = (label, got, want) => {
      if (got !== want) errors.push(`${label}（实际 ${got}，应为 ${want}）`);
    };
    const resize = (px) => {
      windowPx = px;
      for (const fn of listenerSet) fn({ width: px });
    };
    // 1) 打开：只查一次窗口并订阅，初始宽度按视口收窄。
    windowPx = 760; mode = 'ok';
    const p = make({});
    p.show(false);
    eq('打开后 opened', p.opened, true);
    eq('打开时 findWindow 次数', findCalls, 1);
    eq('打开时读取窗口属性次数', rectCalls, 1);
    eq('打开时订阅 windowSizeChange 次数', onCalls, 1);
    eq('打开后订阅数', listenerSet.size, 1);
    eq('打开后模型面板宽度（380vp）', p.popupWidth(), 356);
    eq('渲染 root 宽度（380vp）', (p.pane = 'root', p.popupWidth()), 240);
    eq('渲染 team 宽度（380vp）', (p.pane = 'team', p.popupWidth()), 240);
    eq('渲染 effort 宽度（380vp）', (p.pane = 'effort', p.popupWidth()), 356);
    // 2) 渲染期重复取值（搜索逐字符重绘）：不得再同步查窗口。
    for (let i = 0; i < 64; i++) { p.pane = i % 2 === 0 ? 'models' : 'effort'; p.popupWidth(); }
    eq('重复渲染不增加 findWindow 次数', findCalls, 1);
    eq('重复渲染不增加窗口属性读取次数', rectCalls, 1);
    // 3) 宽度边界：444/443、264、240、极小视口下限 1；缩放后实时重排。
    p.pane = 'models';
    resize(2400); eq('常规视口 models 宽度', p.popupWidth(), 420);
    resize(888); eq('444vp models 宽度', p.popupWidth(), 420);
    resize(886); eq('443vp models 宽度', p.popupWidth(), 419);
    resize(528); eq('264vp models 宽度', p.popupWidth(), 240);
    resize(480); eq('240vp root 宽度', (p.pane = 'root', p.popupWidth()), 216);
    eq('240vp models 宽度', (p.pane = 'models', p.popupWidth()), 216);
    resize(40); eq('20vp 极小视口宽度下限', p.popupWidth(), 1);
    eq('缩放事件未重新 findWindow', findCalls, 1);
    if (rectCalls < 2) errors.push('窗口缩放事件未重新读取窗口宽度');
    // 4) 读取抛错：保留上次值且不外抛。
    const beforeThrow = p.popupWidth();
    mode = 'throwRect';
    let threw = false;
    try { resize(760); } catch (_) { threw = true; }
    eq('窗口属性读取抛错不外抛', threw, false);
    eq('窗口属性读取抛错时保留上次宽度', p.popupWidth(), beforeThrow);
    mode = 'ok';
    // 5) 关闭释放订阅并清缓存；重新打开恢复最新尺寸；aboutToDisappear 同样释放。
    resize(760);
    p.close(false);
    eq('close 后 opened', p.opened, false);
    eq('close 后取消订阅', listenerSet.size, 0);
    eq('close 后 off 次数', offCalls, 1);
    eq('close 后视口缓存归零（回退目标宽）', p.popupWidth(), 420);
    resize(1200);
    eq('关闭后视口变化不影响缓存', p.viewportWidth, 0);
    windowPx = 760;
    p.show(false);
    eq('重新打开后宽度使用最新视口', p.popupWidth(), 356);
    eq('重新打开不叠加订阅', listenerSet.size, 1);
    eq('两次打开合计 findWindow 次数', findCalls, 2);
    p.show(false);
    eq('再次 show 切换关闭后取消订阅', listenerSet.size, 0);
    p.show(false);
    p.aboutToDisappear();
    eq('aboutToDisappear 后取消订阅', listenerSet.size, 0);
    eq('aboutToDisappear 后视口缓存归零', p.viewportWidth, 0);
    // 6) 无宿主窗口名 / findWindow 抛错 / 订阅抛错：不残留订阅，回退固定目标宽。
    for (const failMode of ['noname', 'throwWindow', 'throwOn']) {
      mode = failMode;
      const fallback = make({});
      const findBefore = findCalls;
      let showThrew = false;
      try { fallback.show(false); } catch (_) { showThrew = true; }
      eq(`${failMode} 打开不外抛`, showThrew, false);
      eq(`${failMode} 不残留订阅`, listenerSet.size, 0);
      if (failMode === 'noname') eq('noname 不查 findWindow', findCalls, findBefore);
      eq(`${failMode} 回退 root 宽度`, (fallback.pane = 'root', fallback.popupWidth()), 240);
      eq(`${failMode} 回退 models 宽度`, (fallback.pane = 'models', fallback.popupWidth()), 420);
    }
    mode = 'ok';
  } catch (err) {
    errors.push('弹层宽度回放无法执行：' + (err && err.message ? err.message : String(err)));
  }
  return errors;
}

export function judge(data) {
  const model = String(data?.model ?? '');
  const approval = String(data?.approval ?? '');
  const picker = String(data?.picker ?? '');
  const pane = String(data?.pane ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── B-08：ModelPicker DrillRow 值色 / 箭头尺寸 + token 着色 ────────────────────────────────
  const drill = sliceBetween(model, DRILL_START, ['\n  @Builder']);
  need('B-08', drill.length > 0, '找不到 DrillRow Builder');
  need('B-08', drill.includes(
    "Text(value).fontSize(Fs.COMPACT).layoutWeight(1).maxLines(1).textAlign(TextAlign.End)\n" +
    "          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.desktop_surface_label_tertiary'))"),
    'DrillRow 值字色不是 desktop_surface_label_tertiary（.cellValue label-tertiary）');
  need('B-08', !drill.includes('sys.color.font_'),
    'DrillRow 仍残留系统字色（应为 desktop_surface_label_* token）');
  need('B-08', drill.includes(
    "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')"),
    'DrillRow 箭头未改为 12×12 + colorFilter(desktop_surface_label_tertiary)');
  need('B-08', !drill.includes('width(14).height(14)'), 'DrillRow 仍残留 14×14 箭头');
  need('REGRESS', drill.includes('Row({ space: 6 }) {') &&
    drill.includes('Text(label).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE).fontColor($r(\'app.color.desktop_surface_label_primary\'))') &&
    drill.includes(".key(this.pickerKey(id + '-entry')).width('100%').height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)") &&
    drill.includes(".focusable(true).defaultFocus(id === 'models').enabled(!this.saving && !this.busy).focusOnTouch(false).focusBox(desktopFocusBox())") &&
    drill.includes(".onClick((): void => { this.drill(id); })") &&
    drill.includes('.hoverEffect(HoverEffect.None)') &&
    !drill.includes('HoverEffect.Auto') &&
    drill.includes('.fontSize(Fs.SECONDARY)') &&
    drill.includes('.onHover(') &&
    drill.includes('.onFocus(') &&
    drill.includes('.onBlur(') &&
    drill.includes('desktop_surface_hover'),
    'DrillRow 行高 34 / pad 0 8 / r12 / gap6 / 焦点 / drill 回调 / hover 与 focus-visible 底色回退');

  // ── B-09：ApprovalCard 拒绝钮描边 desktop_hairline_l3 ──────────────────────────────────────
  const reject = sliceBetween(approval, REJECT_START, [ALLOW_START]);
  need('B-09', reject.length > 0, '找不到审批拒绝钮 Button');
  need('B-09', reject.includes(
    ".border({ width: 0.5, radius: 12, color: this.rejectHoverActive() ? Color.Transparent : $r('app.color.desktop_hairline_l3') })"),
    '拒绝钮非 hover 描边不是 desktop_hairline_l3');
  need('B-09', !reject.includes('workspace_border'), '拒绝钮仍引用旧 workspace_border');
  need('REGRESS', reject.includes(".key(this.application === undefined ? 'desktopApprovalReject' : 'desktopCuaApprovalReject')") &&
    reject.includes(".height(36).padding({ left: 14, right: 14 }).fontSize(Fs.SECONDARY).borderRadius(Radius.M).constraintSize({ maxWidth: '100%' })") &&
    reject.includes(".fontColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_ink') : $r('sys.color.font_primary'))") &&
    reject.includes(".backgroundColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_background') : Color.Transparent)") &&
    reject.includes(".enabled(this.canAnswer()).focusBox(desktopFocusBox()).focusOnTouch(false)") &&
    reject.includes('.hoverEffect(HoverEffect.None)') &&
    reject.includes("this.hoverTransition((): void => { this.rejectHovered = hovered; });") &&
    reject.includes("this.handleApprovalKey(event, 'reject')") &&
    reject.includes("this.handleApprovalClick(event, 'reject')"),
    '拒绝钮红 hover / 36 / r12 / 焦点 / 键盘 / 点击行为回退');
  need('REGRESS', approval.includes(
    ".border({ width: this.allowPrimary() ? 0 : 0.5, radius: 12, color: $r('app.color.desktop_approval_outline_border') })") &&
    approval.includes(".backgroundColor($r('app.color.desktop_surface_layer2'))") &&
    approval.includes('OUTER_DEFAULT_MD') &&
    !approval.includes('HoverEffect.Auto'),
    '审批卡允许钮 outline / 卡壳 / 阴影 / hover 策略回退');

  // ── B-13：WorkspacePicker 重名行标题 + 后缀内层 Row(space 4) ────────────────────────────────
  const row = sliceBetween(picker, ROW_START, ['\n  @Builder']);
  need('B-13', row.length > 0, '找不到 WorkspaceRow Builder');
  need('B-13', row.includes('Row({ space: 6 }) {') && row.includes('Row({ space: 4 }) {'),
    'WorkspaceRow 缺少内层 Row({ space: 4 })（.disambiguated gap 4）');
  const innerAt = row.indexOf('Row({ space: 4 }) {');
  const innerEnd = row.indexOf('}.layoutWeight(1).alignItems(VerticalAlign.Center)', innerAt);
  const inner = innerAt >= 0 && innerEnd > innerAt ? row.slice(innerAt, innerEnd) : '';
  need('B-13', inner.length > 0 &&
    inner.includes('Text(entry.row.title).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT)') &&
    inner.includes("if (entry.suffix) {") &&
    inner.includes('Text(entry.suffix).fontSize(Fs.COMPACT).lineHeight(WORKSPACE_PICKER_LINE_HEIGHT).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })') &&
    inner.includes(".fontColor($r('app.color.desktop_surface_label_secondary')).constraintSize({ maxWidth: '75%' })"),
    'WorkspaceRow 标题 + 后缀未收进内层 Row(space 4) 或 maxWidth 75% 丢失');
  need('B-13', innerAt >= 0 && row.indexOf('Text(entry.row.title)') > innerAt &&
    row.indexOf('Image($r(\'app.media.dsh_dock_check\'))') > innerEnd,
    'WorkspaceRow 勾选图标/标题顺序异常（勾应在外层 Row 内、内层标题组之后）');
  need('REGRESS', row.includes(".key('desktopWorkspacePickerRow-' + entry.row.id).id('desktopWorkspacePickerRow-' + entry.row.id)") &&
    row.includes(".width('100%').height(ROW_HEIGHT).borderRadius(Radius.M)") &&
    row.includes(".padding({ left: 8, right: 8 }).focusOnTouch(false).focusBox(desktopFocusBox()).enabled(!this.snapshot.disabled)") &&
    row.includes(".accessibilityDescription(entry.row.path).accessibilitySelected(entry.row.id === this.snapshot.selectedId)") &&
    row.includes(".onClick((): void => { this.choose(entry.row.id, entry, menu); })") &&
    row.includes(".onHover((hovered: boolean): void => { this.hoverRow('row-' + entry.row.id, hovered, menu); })") &&
    row.includes('.hoverEffect(HoverEffect.None)'),
    'WorkspaceRow 点击 / 勾选 / hover / 焦点 / a11y 回退');

  // ── B-14：ModelPicker teamProblem 错误行胶囊 ───────────────────────────────────────────────
  const team = sliceBetween(model, TEAM_START, ['\n  @Builder']);
  const teamError = sliceBetween(model, 'private TeamProblemRow() {', ['\n  }\n}']);
  need('B-14', team.length > 0 && team.includes('if (this.teamProblem) { this.TeamProblemRow() }'),
    'TeamPane teamProblem 未渲染 TeamProblemRow');
  need('B-14', teamError.length > 0 &&
    teamError.includes('Row({ space: 6 }) {') &&
    teamError.includes('Text(this.teamProblem).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE).layoutWeight(1).fontColor($r(\'app.color.desktop_state_error_primary\'))') &&
    teamError.includes(".width('100%').alignItems(VerticalAlign.Top).padding({ left: 7, right: 7, top: 6, bottom: 6 })") &&
    teamError.includes(".borderRadius(Radius.M).margin({ bottom: 3 }).backgroundColor($r('app.color.desktop_surface_hover_danger'))"),
    'teamProblem 错误行不是 Row(space6)+pad6/7+Radius.M+margin bottom3+lineHeight16+hover-danger 底');
  need('B-14', !model.includes('Text(this.teamProblem).fontSize(Fs.CAPTION).padding(6)'),
    'teamProblem 仍为旧裸红字写法');
  need('REGRESS', team.includes("this.PaneTitle($r('app.string.desktop_model_team'))") &&
    team.includes('Toggle({ type: ToggleType.Switch, isOn: this.teamEnabled }).systemMaterial(controlMaterial())') &&
    team.includes('.enabled(this.teamReady && !this.busy && !this.teamSaving)') &&
    team.includes('.focusOnTouch(false).focusBox(desktopFocusBox())') &&
    team.includes('if (!enabled && this.teamUsed) { this.close(); }') &&
    team.includes('this.onTeamMode(enabled);') &&
    team.includes("Text($r('app.string.desktop_model_team_hint'))"),
    'TeamPane 开关 / 禁用 / 焦点 / 回调 / 提示回退');
  need('REGRESS', model.includes("@Prop @Watch('syncAnnouncement') teamProblem: ResourceStr = '';") &&
    model.includes("this.pane === 'team' && this.teamProblem !== ''") &&
    model.includes('.bindPopup(this.opened, { builder: this.Popup(), placement: this.placement, focusable: true, mask: false,') &&
    model.includes('systemMaterial: desktopMenuOptions(this.placement).systemMaterial') &&
    model.includes('focusBox(desktopFocusBox())'),
    'ModelPicker 团队失败播报 / 弹层材质 / 焦点环回退');
  need('REGRESS', model.includes('enableArrow: false, radius: DESKTOP_RADIUS_LG,') &&
    model.includes("import { DESKTOP_RADIUS_LG, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';"),
    'ModelPicker bindPopup 外框半径未显式取 DESKTOP_RADIUS_LG（MenuSurface 非 compact 默认 16）');

  // ── R534：模型触发器窄态保留 16 图标 + 12 尾部槽（ModelSelect.module.css:69-85）──────────────
  const triggerAt = model.indexOf('  build() {');
  const triggerBlock = triggerAt >= 0 ? model.slice(triggerAt) : '';
  const compactAt = triggerBlock.indexOf('if (this.compactTrigger()) {');
  const compactElse = compactAt >= 0 ? triggerBlock.indexOf('} else {', compactAt) : -1;
  const compactBranch = compactElse > compactAt ? triggerBlock.slice(compactAt, compactElse) : '';
  need('R534', model.includes('return this.compactTrigger() ? { width: 44, height: 28 } : { height: 28 };'),
    '窄态模型触发器宽度不是 44（8 内距 + 16 图标 + 4 间距 + 12 尾部槽 + 4 内距，Web 窄态只隐藏文字）');
  // 44vp 预算：saving 进度占 12 箭头槽（13 会得 45 溢出）；静态 UI 不得在窄态分支新增动画。
  need('R534', compactBranch.includes("Image($r('app.media.dsh_model_data_outline')).width(16).height(16)") &&
    compactBranch.includes(".colorFilter($r('app.color.desktop_surface_label_tertiary'))") &&
    compactBranch.includes('if (this.saving) { LoadingProgress().width(12).height(12)') &&
    !compactBranch.includes('LoadingProgress().width(13)') &&
    compactBranch.includes("Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)") &&
    compactBranch.includes(".colorFilter($r('app.color.desktop_surface_label_caption'))") &&
    !compactBranch.includes('.animation('),
    '窄态触发器须保留 16 数据图标 + 12 尾部槽（saving 为 12 进度），图标/箭头取主题 token 且无动画');
  need('REGRESS', triggerBlock.includes(".key(this.pickerKey('trigger')).size(this.triggerSize())") &&
    triggerBlock.includes(".padding({ left: 8, right: 4 }).borderRadius(Radius.S).focusOnTouch(false).focusBox(desktopFocusBox())") &&
    triggerBlock.includes("this.triggerHovered && (!this.busy || this.opened) ? $r('app.color.desktop_surface_hover') : Color.Transparent") &&
    triggerBlock.includes('.hoverEffect(HoverEffect.None)'),
    '模型触发器 28 高 / padding 8,4 / hover / 焦点回退');

  // ── R534：工具行单行判定按模型触发器 44vp 最小宽度（DesktopConversationPane）──────────────
  need('R534', pane.includes('const COMPOSER_TOOLBAR_BUTTON: number = 32;') &&
    pane.includes('// DesktopModelPicker 窄态触发器固定占 44vp（8 左内距 + 16 图标 + 4 间距 + 12 尾部槽 + 4 右内距，\n' +
      '// ModelSelect.module.css:69-85）。工具行单行判定必须按模型实际最小宽度预留，不能沿用 32vp 按钮口径，\n' +
      '// 否则分给模型 32–43vp 时仍判 NoWrap，44vp 触发器会越出 trailing 槽。') &&
    pane.includes('const COMPOSER_MODEL_PICKER_MIN_WIDTH: number = 44;'),
    '工具行缺少模型触发器 44vp 最小宽度常量或仍与 32vp 按钮共用口径');
  const wrapMethod = grabMethod(pane, 'composerControlWrap');
  need('R534', wrapMethod.includes(
    'return this.composerInlineModelWidth() >= COMPOSER_MODEL_PICKER_MIN_WIDTH ? FlexWrap.NoWrap : FlexWrap.Wrap;'),
    'composerControlWrap 未按 COMPOSER_MODEL_PICKER_MIN_WIDTH 判定模型槽折行');
  need('R534', !wrapMethod.includes('COMPOSER_TOOLBAR_BUTTON'),
    'composerControlWrap 仍用 COMPOSER_TOOLBAR_BUTTON（32vp）判定模型槽');
  need('R534', pane.includes(
    'availableTriggerWidth: this.composerToolbarWidth === 0 ? -1 : Math.max(0, this.composerInlineModelWidth()),'),
    '模型选择器 availableTriggerWidth 不再取自真实剩余槽宽（会导致宽态/窄态判定失真）');
  // 其他 32vp 按钮与宽态不随模型 44vp 门槛漂移。
  need('REGRESS', pane.includes(
    'const besideAdd = width - COMPOSER_TOOLBAR_BUTTON - this.composerToolbarGap();\n' +
    '    const available = this.composerPermissionCompact(width) && besideAdd >= COMPOSER_TOOLBAR_BUTTON ? besideAdd : width;'),
    '权限药丸的 32vp 按钮并排判定被改动');
  need('REGRESS', pane.includes(
    'private composerTrailingSlotWidth(): number {\n' +
    '    // Room left for the trailing group once the leading group and the gap\n' +
    '    // between the two groups are reserved.\n' +
    '    return Math.max(0, this.composerToolbarInnerWidth() - this.composerLeadingFixedWidth() - this.composerToolbarGap());'),
    'trailing 槽宽计算（left/right 第三方槽与 leading 预留）被改动');

  for (const msg of checkPaneWrapReplay(pane)) fails.push(`[R534] ${msg}`);

  // ── R574：ModelPicker 行高 / 边距 / 状态色 / 图标槽 / 圆角对齐 ModelSelect/Tag/MenuGroup ──────────
  const badge = sliceBetween(model, 'private Badge(model?: ModelOption) {', ['\n  @Builder']);
  need('R574', badge.length > 0 &&
    badge.includes('.fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_BADGE_LINE).fontWeight(FontWeight.Medium)') &&
    badge.includes('.padding({ left: 8, right: 8, top: 1, bottom: 1 }).maxLines(1).borderRadius(Radius.PILL)') &&
    badge.includes("$r('app.color.composer_selector_fill')") &&
    badge.includes("$r('app.color.desktop_surface_label_secondary')"),
    'Badge 未对齐 Tag 中性胶囊（11/17/500、pad 1 8、radius 999、bg-module-platform/label-secondary）');
  const issue = sliceBetween(model, 'private CatalogIssue(name: ResourceStr, message: ResourceStr, warning: boolean) {', ['\n  @Builder']);
  need('R574', issue.length > 0 && issue.includes('Row({ space: 6 }) {') &&
    issue.includes('Text(name).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE)') &&
    issue.includes('Text(message).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE).maxLines(2)') &&
    issue.includes(".height(16).padding(0).enabled(!this.loading && !this.saving)") &&
    issue.includes('.fontSize(Fs.MICRO).fontWeight(600)') &&
    issue.includes("warning ? $r('app.color.desktop_state_warn_label') : $r('app.color.desktop_state_error_primary')") &&
    issue.includes("warning ? $r('app.color.composer_selector_fill') : $r('app.color.desktop_surface_hover_danger')") &&
    issue.includes('.margin({ bottom: 3 })'),
    'CatalogIssue 未对齐 .error/.warning（gap6、11/16、warn/error 状态色、预算内高重试、margin-bottom 3）');
  need('R574', model.includes("this.CatalogIssue($r('app.string.desktop_chat_model_unavailable'), this.problem, false)") &&
    model.includes('this.CatalogIssue(this.providerName(entry.id, entry.name), entry.message, true)'),
    'CatalogIssue 调用未区分目录 error 与 provider warning');
  const modelRow = sliceBetween(model, 'private ModelRow(row: ModelOption) {', ['\n  @Builder']);
  const effortRow = sliceBetween(model, 'private EffortRow(id: string, label: ResourceStr) {', ['\n  @Builder']);
  need('R574', modelRow.includes('Row({ space: 4 }) {') &&
    modelRow.includes(".padding({ left: 7, right: 7, top: 5, bottom: 5 })") &&
    modelRow.includes('Stack() {') && modelRow.includes('}.width(14).height(14)') &&
    effortRow.includes('Stack() {') && effortRow.includes('}.width(14).height(14)') &&
    model.replace(/\s+/g, ' ').includes(".margin({ top: index > 0 ? 3 : 0 })"),
    'ModelRow/EffortRow 未保留 14vp 勾选槽 / 5 7 内距 / 名称与徽章 gap4 / 组间 3vp');
  need('R574', model.includes('private Popup() {\n    Column() {') &&
    model.includes("}.key(this.pickerKey('popup')).width(this.popupWidth()).padding(4).alignItems(HorizontalAlign.Start)"),
    'Popup 仍给子项加 4vp 间距，或 root/team 未按 .settingsMenu 固定 240');
  // ── R597：弹层根容器显式数值宽度（constraintSize 只设上限不是确定宽度，子项 100% 会越界）──
  const popupAt = model.indexOf('  private Popup() {');
  const popupBlock = popupAt >= 0 ? model.slice(popupAt) : '';
  need('R597', model.includes('private popupWidth(): number {') &&
    popupBlock.includes("}.key(this.pickerKey('popup')).width(this.popupWidth()).padding(4).alignItems(HorizontalAlign.Start)") &&
    !popupBlock.includes('.key(this.pickerKey(\'popup\')).constraintSize(') &&
    !popupBlock.includes("}.key(this.pickerKey('popup')).width('100%')"),
    'Popup 根容器未设显式数值 width（仍仅 constraintSize 上限或使用百分比宽度，子项 100% 会撑出弹层）');
  need('R597', !/findWindow|getWindowProperties/.test(grabMethod(model, 'popupWidth')) &&
    !/findWindow|getWindowProperties/.test(popupBlock),
    'Popup 渲染路径同步查 window.findWindow / getWindowProperties（应改为打开时读取并订阅 windowSizeChange）');
  for (const msg of checkPopupWidthReplay(model)) fails.push(`[R597] ${msg}`);
  need('R574', model.includes("TextInput({ text: this.query, placeholder: $r('app.string.desktop_chat_model_search') })\n" +
      "          .key(this.pickerKey('search')).height(26).layoutWeight(1).fontSize(Fs.CAPTION).lineHeight(MODEL_PICKER_META_LINE).enabled(!this.saving)\n" +
      '          .padding({ left: 7, right: 7 }).borderRadius(Radius.M).backgroundColor(Color.Transparent)\n' +
      "          .placeholderColor($r('app.color.desktop_surface_label_caption'))") &&
    model.includes("}.width('100%').margin({ top: 2, bottom: 3 })"),
    '搜索框未对齐 .search/.searchRow（12/16、pad 7、r12、透明、placeholder caption、margin 2/3）');
  need('R574', model.includes("Text($r('app.string.desktop_chat_model_loading')).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE).padding(8)\n" +
      "        .fontColor($r('app.color.desktop_surface_label_tertiary'))"),
    '加载状态未按 .status 取 12/18 + label-tertiary');

  // ── R588：禁用态取 label-dimmed（.option:disabled/.trigger:disabled），字色全走表面令牌 ──
  const dimmed = "this.saving || this.busy ? $r('app.color.desktop_surface_label_dimmed') : $r('app.color.desktop_surface_label_primary')";
  need('R588', modelRow.includes(dimmed) && effortRow.includes(dimmed),
    'ModelRow/EffortRow 禁用态文字未切 desktop_surface_label_dimmed（.option:disabled label-dimmed）');
  need('R588', triggerBlock.includes("!this.busy || this.opened ? $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_dimmed')"),
    '模型触发器禁用态文字未切 desktop_surface_label_dimmed（.trigger:disabled label-dimmed）');
  need('R588', !model.includes('sys.color.font_'),
    '模型选择器仍混用 sys.color.font_* 系统字色，暗色与 --dsw-alias-label-* 不一致');

  // ── 全局回归：三文件 hover 策略 / 键盘可达性 ───────────────────────────────────────────────
  // R687：添加入口分隔线是 Menu `.footer` 的整宽 border-top（Menu.module.css:164-170），
  // 面板自身 padding(4) 已给左右各 4vp；不得再按行间 `.separator`（3px 8px）内缩 8vp。
  const footerBlock = sliceBetween(picker, 'if (this.addVisible()) {', ['\n        Button(']);
  const footerReadyAt = footerBlock.indexOf('if (this.snapshot.ready) {');
  const footerDivider = footerReadyAt >= 0 ? footerBlock.slice(footerReadyAt) : '';
  need('REGRESS', footerDivider.includes(
    "Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))\n" +
    "            .margin({ top: 3, bottom: 3 })") &&
    !/\.margin\(\{[^}]*\b(?:left|right)\b/.test(footerDivider),
    'WorkspacePicker 添加入口 footer 顶线不是 0.5 desktop_hairline_l2 仅上下 3vp（面板内左右 4vp 由 padding 提供，不得按行间 .separator 内缩 8vp）');
  // 搜索头部沿用 SearchField 的原有间距：高 ROW_HEIGHT+3.5、padding 8/8/3、margin-bottom 3、0.5 底线。
  need('REGRESS', picker.includes(
    "}.width('100%').height(ROW_HEIGHT + 3.5).alignItems(VerticalAlign.Center)\n" +
    "          .padding({ left: 8, right: 8, bottom: 3 }).margin({ bottom: 3 })\n" +
    "          .border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') })"),
    'WorkspacePicker 搜索头部间距（高 ROW_HEIGHT+3.5、padding 8/8/3、margin-bottom 3、0.5 底线）被改动');
  need('REGRESS', !model.includes('workspace_border') && !picker.includes('workspace_border') &&
    !picker.includes('HoverEffect.Auto'),
    'ModelPicker / WorkspacePicker 残留旧描边或 hover 策略漂移');
  need('REGRESS', model.includes("import { desktopFocusBox } from './DesktopFocus';") &&
    picker.includes("import { desktopFocusBox } from './DesktopFocus';") &&
    approval.includes("import { desktopFocusBox } from './DesktopFocus';"),
    'desktopFocusBox 导入回退');

  for (const msg of checkFocusReplay(model)) fails.push(`[FOCUS] ${msg}`);

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'B-08 DrillRow 值色回退 font_secondary',
      expect: /\[B-08\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.desktop_surface_label_tertiary'))",
        ".textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_secondary'))", 'drill value color') }),
    },
    {
      name: 'B-08 DrillRow 箭头回退 14',
      expect: /\[B-08\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true)",
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(14).height(14).supportSvg2(true)", 'drill chevron size') }),
    },
    {
      name: 'B-08 DrillRow 箭头丢 colorFilter',
      expect: /\[B-08\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')",
        "Image($r('app.media.dsh_browser_chevron_right_outline')).width(12).height(12).supportSvg2(true).accessibilityLevel('no')", 'drill chevron filter') }),
    },
    {
      name: 'REGRESS DrillRow 行高被改 36',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".key(this.pickerKey(id + '-entry')).width('100%').height(34).padding({ left: 8, right: 8 }).borderRadius(Radius.M)",
        ".key(this.pickerKey(id + '-entry')).width('100%').height(36).padding({ left: 8, right: 8 }).borderRadius(Radius.M)", 'drill height') }),
    },
    {
      name: 'REGRESS DrillRow hoverEffect 退回 Auto',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceAllInDrill(d.model,
        '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)', 'drill hoverEffect') }),
    },
    {
      name: 'REGRESS DrillRow 去掉 hover/focus-visible 底色',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceAllInDrill(d.model,
        "$r('app.color.desktop_surface_hover')", 'Color.Transparent', 'drill hover bg') }),
    },
    {
      name: 'B-09 拒绝钮描边回退 workspace_border',
      expect: /\[B-09\]/,
      mutate: (d) => ({ approval: replaceOnce(d.approval,
        "$r('app.color.desktop_hairline_l3') })",
        "$r('app.color.workspace_border') })", 'reject border') }),
    },
    {
      name: 'REGRESS 拒绝钮丢红 hover 底',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ approval: replaceOnce(d.approval,
        ".backgroundColor(this.rejectHoverActive() ? $r('app.color.desktop_approval_reject_hover_background') : Color.Transparent)",
        ".backgroundColor(Color.Transparent)", 'reject hover bg') }),
    },
    {
      name: 'REGRESS ModelPicker 弹层外框半径退回默认 12',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'enableArrow: false, radius: DESKTOP_RADIUS_LG,',
        'enableArrow: false, radius: 12,', 'model popup radius') }),
    },
    {
      name: 'REGRESS ModelPicker 弹层外框漏引 DESKTOP_RADIUS_LG',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "import { DESKTOP_RADIUS_LG, DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';",
        "import { DESKTOP_TYPE_BADGE_LINE, DESKTOP_TYPE_SMALL_LINE } from './DesktopSurfaceTokens';", 'model radius import') }),
    },
    {
      name: 'B-13 重名行内层 gap 回退 6',
      expect: /\[B-13\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker, 'Row({ space: 4 }) {', 'Row({ space: 6 }) {', 'row inner gap') }),
    },
    {
      name: 'B-13 后缀 maxWidth 丢失',
      expect: /\[B-13\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker, ".constraintSize({ maxWidth: '75%' })", '', 'row suffix maxWidth') }),
    },
    {
      name: 'REGRESS WorkspaceRow a11y 描述被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        '.accessibilityDescription(entry.row.path).accessibilitySelected(entry.row.id === this.snapshot.selectedId)',
        '.accessibilitySelected(entry.row.id === this.snapshot.selectedId)', 'row a11y') }),
    },
    {
      name: 'B-14 错误行底回退透明',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".backgroundColor($r('app.color.desktop_surface_hover_danger'))",
        ".backgroundColor(Color.Transparent)", 'team error bg') }),
    },
    {
      name: 'B-14 错误行下距丢失',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, '.borderRadius(Radius.M).margin({ bottom: 3 }).backgroundColor($r(\'app.color.desktop_surface_hover_danger\'))', '.borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_surface_hover_danger\'))', 'team error margin') }),
    },
    {
      name: 'B-14 错误行字级回退 CAPTION',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Text(this.teamProblem).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE).layoutWeight(1).fontColor($r('app.color.desktop_state_error_primary'))",
        "Text(this.teamProblem).fontSize(Fs.CAPTION).lineHeight(MODEL_PICKER_META_LINE).layoutWeight(1).fontColor($r('app.color.desktop_state_error_primary'))", 'team error font') }),
    },
    {
      name: 'B-14 TeamPane 未渲染 TeamProblemRow',
      expect: /\[B-14\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, 'if (this.teamProblem) { this.TeamProblemRow() }', '', 'team error render') }),
    },
    {
      name: 'REGRESS TeamPane onTeamMode 回调被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, 'this.onTeamMode(enabled);', '', 'team callback') }),
    },
    {
      name: 'REGRESS WorkspacePicker 分隔线回退 workspace_border',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        "Divider().strokeWidth(0.5).color($r('app.color.desktop_hairline_l2'))",
        "Divider().color($r('app.color.workspace_border'))", 'picker divider') }),
    },
    {
      name: 'REGRESS WorkspacePicker footer 顶线回行间 8vp 内缩',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        '.margin({ top: 3, bottom: 3 })',
        '.margin({ top: 3, bottom: 3, left: 8, right: 8 })', 'footer indent 8') }),
    },
    {
      name: 'REGRESS WorkspacePicker footer 顶线在面板内再叠左右 4vp',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        '.margin({ top: 3, bottom: 3 })',
        '.margin({ top: 3, bottom: 3, left: 4, right: 4 })', 'footer indent 4') }),
    },
    {
      name: 'REGRESS WorkspacePicker 搜索头部间距被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ picker: replaceOnce(d.picker,
        '.padding({ left: 8, right: 8, bottom: 3 }).margin({ bottom: 3 })',
        '.padding({ left: 4, right: 4, bottom: 3 }).margin({ bottom: 3 })', 'picker header spacing') }),
    },
    {
      name: 'FOCUS requestFocus 异常未吞掉',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "      try {\n        this.getUIContext().getFocusController().requestFocus(id);\n      } catch (_) {}",
        "      this.getUIContext().getFocusController().requestFocus(id);", 'focus catch') }),
    },
    {
      name: 'FOCUS close(true) 丢了回焦 trigger',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "if (restoreFocus) { this.focusAfterRender('trigger', true); }",
        'if (restoreFocus) { }', 'close restore focus') }),
    },
    {
      name: 'FOCUS 会话变化后旧计时器仍执行',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'if (this.sessionId !== session) { return; }', '', 'focus session guard') }),
    },
    {
      name: 'FOCUS 菜单面板变化后旧计时器仍执行',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'if (restoreTrigger ? opened : this.pane !== pane) { return; }',
        'if (restoreTrigger ? opened : false) { return; }', 'focus pane guard') }),
    },
    {
      name: 'R534 窄态模型触发器宽度回退 28',
      expect: /\[R534\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'return this.compactTrigger() ? { width: 44, height: 28 } : { height: 28 };',
        'return this.compactTrigger() ? { width: 28, height: 28 } : { height: 28 };', 'compact width') }),
    },
    {
      name: 'R534 窄态模型触发器丢尾部箭头',
      expect: /\[R534\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)\n              .colorFilter($r('app.color.desktop_surface_label_caption'))\n              .rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')\n          }\n        } else {",
        "}\n        } else {", 'compact chevron') }),
    },
    {
      name: 'R534 窄态 saving 进度 13px 超出 44',
      expect: /\[R534\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'if (this.saving) { LoadingProgress().width(12).height(12)',
        'if (this.saving) { LoadingProgress().width(13).height(13)', 'compact saving size') }),
    },
    {
      name: 'R534 窄态分支重新加回动画',
      expect: /\[R534\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        ".rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')\n          }\n        } else {",
        ".rotate({ angle: this.opened ? 180 : 0 }).accessibilityLevel('no')\n              .animation({ duration: 0, curve: Curve.Ease })\n          }\n        } else {", 'compact animation') }),
    },
    {
      name: 'R534 窄态模型图标丢主题 token',
      expect: /\[R534\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Image($r('app.media.dsh_model_data_outline')).width(16).height(16).supportSvg2(true)\n            .colorFilter($r('app.color.desktop_surface_label_tertiary')).accessibilityLevel('no')",
        "Image($r('app.media.dsh_model_data_outline')).width(16).height(16).supportSvg2(true).accessibilityLevel('no')", 'compact icon token') }),
    },
    {
      name: 'R534 模型槽折行门槛回退 32vp',
      expect: /\[R534\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'return this.composerInlineModelWidth() >= COMPOSER_MODEL_PICKER_MIN_WIDTH ? FlexWrap.NoWrap : FlexWrap.Wrap;',
        'return this.composerInlineModelWidth() >= COMPOSER_TOOLBAR_BUTTON ? FlexWrap.NoWrap : FlexWrap.Wrap;', 'wrap threshold') }),
    },
    {
      name: 'R534 模型最小宽度常量被改回 32',
      expect: /\[R534\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'const COMPOSER_MODEL_PICKER_MIN_WIDTH: number = 44;',
        'const COMPOSER_MODEL_PICKER_MIN_WIDTH: number = 32;', 'model min width') }),
    },
    {
      name: 'R534 模型最小宽度常量被放宽到 45',
      expect: /\[R534\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'const COMPOSER_MODEL_PICKER_MIN_WIDTH: number = 44;',
        'const COMPOSER_MODEL_PICKER_MIN_WIDTH: number = 45;', 'model min width 45') }),
    },
    {
      name: 'REGRESS 权限药丸 32vp 并排门槛被误改 44',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'besideAdd >= COMPOSER_TOOLBAR_BUTTON ? besideAdd : width;',
        'besideAdd >= COMPOSER_MODEL_PICKER_MIN_WIDTH ? besideAdd : width;', 'permission threshold') }),
    },
    {
      name: 'R534 调用方 availableTriggerWidth 不再传真实槽宽',
      expect: /\[R534\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'availableTriggerWidth: this.composerToolbarWidth === 0 ? -1 : Math.max(0, this.composerInlineModelWidth()),',
        'availableTriggerWidth: this.composerToolbarWidth === 0 ? -1 : Math.max(44, this.composerInlineModelWidth()),', 'available trigger width') }),
    },
    {
      name: 'R534 紧凑 gap 阈值把 innerWidth<=560 改成 <',
      expect: /\[R534\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'return width > 0 && width <= COMPOSER_TOOLBAR_COMPACT_WIDTH ? COMPOSER_TOOLBAR_GAP_COMPACT : COMPOSER_TOOLBAR_GAP;',
        'return width > 0 && width < COMPOSER_TOOLBAR_COMPACT_WIDTH ? COMPOSER_TOOLBAR_GAP_COMPACT : COMPOSER_TOOLBAR_GAP;', 'compact gap boundary') }),
    },
    {
      name: 'R534 右槽到模型紧凑时偷回 4vp（固定 12 退回 8）',
      expect: /\[R534\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'return this.composerTrailingSlotWidth() - this.composerTrailingFixedWidth();',
        'return this.composerTrailingSlotWidth() - this.composerTrailingFixedWidth() + (this.inputRightWidth > 0 && this.composerToolbarGap() === 8 ? 4 : 0);', 'right fixed gap budget') }),
    },
    {
      name: 'R574 Badge 圆角退回 4',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, '.maxLines(1).borderRadius(Radius.PILL)', '.maxLines(1).borderRadius(DESKTOP_RADIUS_XS)', 'badge radius') }),
    },
    {
      name: 'R574 Badge 行高退回裸 17',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        '.fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_BADGE_LINE)',
        '.fontSize(Fs.MICRO).lineHeight(17)', 'badge line') }),
    },
    {
      name: 'R574 CatalogIssue 行高退回裸 16',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'Text(name).fontSize(Fs.MICRO).lineHeight(MODEL_PICKER_META_LINE)',
        'Text(name).fontSize(Fs.MICRO).lineHeight(16)', 'issue line') }),
    },
    {
      name: 'R574 加载状态行高退回裸 18',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Text($r('app.string.desktop_chat_model_loading')).fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_BADGE_LINE)",
        "Text($r('app.string.desktop_chat_model_loading')).fontSize(Fs.CAPTION).lineHeight(18)", 'loading line') }),
    },
    {
      name: 'R574 CatalogIssue warning 底色退回 workspace_selection',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "warning ? $r('app.color.composer_selector_fill') : $r('app.color.desktop_surface_hover_danger')",
        "$r('app.color.workspace_selection')", 'issue bg') }),
    },
    {
      name: 'R574 Popup 重新加回子项 gap4',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, 'private Popup() {\n    Column() {', 'private Popup() {\n    Column({ space: 4 }) {', 'popup gap') }),
    },
    {
      name: 'R574 搜索框高度退回 32',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, ".key(this.pickerKey('search')).height(26)", ".key(this.pickerKey('search')).height(32)", 'search height') }),
    },
    {
      name: 'R574 ModelRow 勾选槽丢失',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'Stack() {\n          if (desktopModelMatches(row, this.selection)) {',
        'if (desktopModelMatches(row, this.selection)) {', 'model check slot') }),
    },
    {
      name: 'R574 分组间距丢失',
      expect: /\[R574\]/,
      mutate: (d) => ({ model: replaceOnce(d.model, '.margin({ top: index > 0 ? 3 : 0 })', '', 'group gap') }),
    },
    {
      name: 'R588 ModelRow 禁用态退回 primary 字色',
      expect: /\[R588\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Text(row.modelName).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE)\n            .fontColor(this.saving || this.busy ? $r('app.color.desktop_surface_label_dimmed') : $r('app.color.desktop_surface_label_primary')).maxLines(1)",
        "Text(row.modelName).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE).fontColor($r('app.color.desktop_surface_label_primary')).maxLines(1)", 'model row dimmed') }),
    },
    {
      name: 'R588 EffortRow 禁用态退回 primary 字色',
      expect: /\[R588\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "Text(label).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE).layoutWeight(1)\n          .fontColor(this.saving || this.busy ? $r('app.color.desktop_surface_label_dimmed') : $r('app.color.desktop_surface_label_primary'))",
        "Text(label).fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_BADGE_LINE).layoutWeight(1).fontColor($r('app.color.desktop_surface_label_primary'))", 'effort row dimmed') }),
    },
    {
      name: 'R588 触发器禁用态退回 secondary 字色',
      expect: /\[R588\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "!this.busy || this.opened ? $r('app.color.desktop_surface_label_secondary') : $r('app.color.desktop_surface_label_dimmed')",
        "$r('app.color.desktop_surface_label_secondary')", 'trigger dimmed') }),
    },
    {
      name: 'R588 暗色字色回退 sys.color.font_tertiary',
      expect: /\[R588\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "        .fontColor($r('app.color.desktop_surface_label_tertiary'))\n    }\n    if (this.problem)",
        "        .fontColor($r('sys.color.font_tertiary'))\n    }\n    if (this.problem)", 'loading sys color') }),
    },
    {
      name: 'R597 Popup 退回仅 constraintSize 无显式 width',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "}.key(this.pickerKey('popup')).width(this.popupWidth()).padding(4)",
        "}.key(this.pickerKey('popup')).constraintSize({ minWidth: 240, maxWidth: this.pane === 'root' || this.pane === 'team' ? 240 : 420 }).padding(4)", 'popup explicit width') }),
    },
    {
      name: 'R597 popupWidth 不按视口收窄',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'return Math.max(1, Math.min(target, Math.floor(viewport - MODEL_PICKER_VIEWPORT_INSET)));',
        'return target;', 'popup narrow cap') }),
    },
    {
      name: 'R597 popupWidth 窄窗未留边',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'Math.floor(viewport - MODEL_PICKER_VIEWPORT_INSET)',
        'Math.floor(viewport)', 'popup viewport inset') }),
    },
    {
      name: 'R597 popupWidth 不区分 root 240 与面板 420',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "const target = this.pane === 'root' || this.pane === 'team' ? MODEL_PICKER_ROOT_WIDTH : MODEL_PICKER_PANE_WIDTH;",
        'const target = MODEL_PICKER_PANE_WIDTH;', 'popup root width') }),
    },
    {
      name: 'R597 渲染期 popupWidth 退回同步查窗口',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'const viewport = this.viewportWidth;',
        'const viewport = this.getUIContext().px2vp(window.findWindow(this.getUIContext().getWindowName()).getWindowProperties().windowRect.width);', 'popup sync window query') }),
    },
    {
      name: 'R597 show 打开时未开启监听',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        '    this.watchPopupViewport();\n    this.opened = true;',
        '    this.opened = true;', 'show watch viewport') }),
    },
    {
      name: 'R597 未订阅 windowSizeChange',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "owner.on('windowSizeChange', this.viewportChanged);", '', 'popup size listener') }),
    },
    {
      name: 'R597 打开时未读初始视口',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        '      this.viewportWindow = owner;\n      this.readPopupViewport();\n      owner.on(\'windowSizeChange\', this.viewportChanged);',
        "      this.viewportWindow = owner;\n      owner.on('windowSizeChange', this.viewportChanged);", 'popup initial viewport read') }),
    },
    {
      name: 'R597 尺寸变化回调未重读视口',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'private readonly viewportChanged = (): void => { this.readPopupViewport(); };',
        'private readonly viewportChanged = (): void => {};', 'popup size callback') }),
    },
    {
      name: 'R597 关闭未取消订阅',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        "    try { owner.off('windowSizeChange', this.viewportChanged); } catch (_) {}", '',
        'popup release listener') }),
    },
    {
      name: 'R597 关闭未清缓存',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        '    this.viewportWindow = undefined;\n    this.viewportWidth = 0;\n',
        '    this.viewportWindow = undefined;\n', 'popup release cache') }),
    },
    {
      name: 'R597 极小视口缺下限保护',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'return Math.max(1, Math.min(target, Math.floor(viewport - MODEL_PICKER_VIEWPORT_INSET)));',
        'return Math.min(target, Math.floor(viewport - MODEL_PICKER_VIEWPORT_INSET));', 'popup tiny viewport floor') }),
    },
    {
      name: 'R597 无窗口时不回退目标宽度',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'if (!Number.isFinite(viewport) || viewport <= 0) { return target; }',
        'if (!Number.isFinite(viewport) || viewport <= 0) { return 0; }', 'popup fallback target') }),
    },
    {
      name: 'R597 aboutToDisappear 未释放视口监听',
      expect: /\[R597\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'aboutToDisappear(): void {\n    this.chooseVersion++;\n    this.cancelFocusPending();\n    this.releasePopupViewport();\n  }',
        'aboutToDisappear(): void {\n    this.chooseVersion++;\n    this.cancelFocusPending();\n  }', 'popup disappear release') }),
    },
    {
      name: 'FOCUS 旧轮 focusToken 未失效',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ model: replaceOnce(d.model,
        'if (token !== this.focusToken) { return; }', '', 'focus token guard') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R55-4 UI P 选择器/审批（B-08/09/13/14）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R55-4 UI P：DrillRow 值/箭头 token + 拒绝钮 l3 描边 + 重名行 gap4 + 团队错误胶囊对齐 + 旧回归保留');
}