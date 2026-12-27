/**
 * P1.1 · 命令面板物理键盘焦点工程修复（R211 离线静态契约）。
 *
 * 存在理由：
 *   随包 WebUI 的加号/斜杠菜单由输入卡持有焦点，方向键 / Enter / Escape / Tab 在菜单内闭环；
 *   原生 ArkUI 此前根 Column/List 未挂容器级 onKeyEvent，行按钮持有焦点后按键回落输入卡，
 *   弹层又只在 model/permission 可聚焦，commands/reference 焦点停在 rootWebArea，
 *   Tab/方向/Enter/Escape 无法在面板内动作（见 docs/PARITY-AND-PLUGIN-GAPS.md R210 补记）。
 *
 * 判据：
 *   C1 根容器可聚焦并挂容器级 onKeyEvent，containerKey 转交既有 onKey（paletteKey）动作；
 *   C2 挂载后首轮焦点调度（定时器 + 轮次守卫），导航后焦点环跟随高亮行；
 *   C3 面板行 / 贡献行可聚焦：稳定焦点 key + 禁用行移出 Tab 序列；
 *   C4 弹层（加号锚点 / 输入卡锚点）均可聚焦，无残留 paletteChoiceFocusable 接线；
 *   C5 窄窗宽度约束保留：minWidth 220、maxWidth 100%（窄视口 320×640 不溢出）。
 *   C6 风险确认首焦对齐原版 acknowledgement checkbox：firstFocusKey 先检查 riskPreset 落
 *      desktopPermissionRiskAck；riskPreset 的 watch 复用 schedulePanelFocus；普通 model/permission
 *      与旧 revision guard 口径不变（R259 窄门禁）。
 *   C7 方向键焦点跟随只在父层确认新 highlight 后触发（@Watch onHighlightChanged + 待定标记），
 *      不在组件内按旧 highlight 取模重算；IME / 搜索框 / 悬停 / 过滤 / 行集变化会清理待定状态。
 *      含 Node 行为回放（真实方法体剥离类型后运行）覆盖同步、异步、禁用、过滤、IME 等场景。
 *   C8 禁用行不高亮、不报告 aria-selected；Enter / 正向 Tab 吞掉，Shift+Tab 仍交父层关闭。
 *   C9 行集 / 面包屑 / drill / 卸载清理 drillHovered；保留既有 scheduleRestoreFocus 父行焦点恢复。
 *   C10 模型/权限子页搜索框 26 高 / 透明 / 12 号 / label-primary / padding 5 7 / margin 2 3 / radius 12，
 *      搜索开销 31；空态 12/16 tertiary 上下 7（外盒 30），仅限 model/permission，不波及 commands/reference。
 *   C11 R420：模型/权限错误条 5/7 无底无圆角、开销 31，文案与说明 11 号 15 行盒；唯一原重试 Button
 *      条件复用为高 21 / 2 7 / 0.5 l1 / radius 8 / primary 400 / 无 hover，并保留旧视图样式与动作/焦点。
 *
 * 退出码：0 通过；1 契约失败；3 前置源码缺失。
 * 用法：
 *   node tools/check-palette-keyboard-focus-r211.mjs
 *   node tools/check-palette-keyboard-focus-r211.mjs --self-test   # 合成变异体逐条必须判红
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = process.cwd();

const FILES = {
  palette: 'entry/src/main/ets/desktop/DesktopCommandPalette.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets'
};

function loadSource(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** 收集一条判据结果；不满足即记问题。 */
function need(problems, id, condition, message) {
  if (!condition) problems.push(`✗ [${id}] ${message}`);
}

/** 按签名截取结构体方法体（到下一个 `\n  }` 为止）；找不到返回空串。 */
function sliceMethod(text, signature) {
  const start = text.indexOf(signature);
  if (start < 0) return '';
  const end = text.indexOf('\n  }', start + signature.length);
  return end < 0 ? '' : text.slice(start, end + 4);
}

/** 按大括号配对截取结构体方法（含 public / private 修饰），找不到返回空串。 */
function extractClassMethod(text, name) {
  const match = new RegExp('\\n  (?:private )?' + name + '\\s*\\(').exec(text);
  if (match === null) return '';
  const start = match.index + 1;
  const brace = text.indexOf('{', match.index);
  if (brace < 0) return '';
  let depth = 0;
  for (let i = brace; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

// ── C7 行为回放：用真实方法体验证父层确认后的焦点跟随、禁用/过滤/悬停/IME 边界 ──────────

const KEY_CODES = {
  KEYCODE_ENTER: 'KEYCODE_ENTER', KEYCODE_NUMPAD_ENTER: 'KEYCODE_NUMPAD_ENTER',
  KEYCODE_TAB: 'KEYCODE_TAB', KEYCODE_ESCAPE: 'KEYCODE_ESCAPE',
  KEYCODE_DPAD_UP: 'KEYCODE_DPAD_UP', KEYCODE_DPAD_DOWN: 'KEYCODE_DPAD_DOWN',
  KEYCODE_DPAD_LEFT: 'KEYCODE_DPAD_LEFT', KEYCODE_DPAD_RIGHT: 'KEYCODE_DPAD_RIGHT'
};
const KEY_TYPES = { Down: 'Down', Up: 'Up' };

const REPLAY_METHODS = [
  'rowFocusKey', 'searchGuard', 'onSearchChange', 'clearKeyboardFollow', 'onHighlightChanged',
  'focusHighlightedRow', 'drillRow', 'backReferenceLevel', 'onPaletteRowsChanged', 'containerKey'
];

function compilePaletteHarness(palette) {
  const methods = REPLAY_METHODS.map((name) => extractClassMethod(palette, name)).filter((body) => body.length > 0);
  if (methods.length !== REPLAY_METHODS.length) {
    throw new Error('方法体缺失：' + REPLAY_METHODS.filter((name) => extractClassMethod(palette, name).length === 0).join(', '));
  }
  let className = '';
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = () => {};
  try {
    className = stripTypeScriptTypes('class Harness {\n' + methods.join('\n') + '\n}', { mode: 'transform' });
  } finally {
    process.emitWarning = originalEmitWarning;
  }
  return new Function('KeyCode', 'KeyType', className + '\nreturn Harness;')(KEY_CODES, KEY_TYPES);
}

function replayKey(keyCode, options = {}) {
  return {
    type: options.type ?? 'Down',
    keyCode,
    getModifierKeyState: (keys) => Array.isArray(keys) && keys.includes('Shift') && options.shift === true
  };
}

function replayBehavior(palette) {
  const problems = [];
  const check = (id, condition, message) => {
    if (!condition) problems.push(`✗ [${id}] ${message}`);
  };
  let Harness;
  try {
    Harness = compilePaletteHarness(palette);
  } catch (error) {
    problems.push(`✗ [C7] 行为回放无法加载面板方法：${error.message}`);
    return problems;
  }

  const makePalette = (rows, viewMode = 'commands') => {
    const p = new Harness();
    p.rows = rows;
    p.viewMode = viewMode;
    p.highlight = 0;
    p.searchPreview = '';
    p.loading = false;
    p.crumbs = [];
    p.filter = '';
    p.drillStack = [];
    p.pendingRestoreRowId = '';
    p.keyboardFollowPending = false;
    p.drillHovered = -1;
    p.crumbHovered = -1;
    p.focusRequests = [];
    p.pickCalls = [];
    p.drillCalls = [];
    p.crumbCalls = [];
    p.hostKeyCalls = 0;
    p.onPick = (id) => { p.pickCalls.push(id); };
    p.onDrill = (id) => { p.drillCalls.push(id); };
    p.onCrumb = (text) => { p.crumbCalls.push(text); };
    p.onFilter = () => {};
    p.getUIContext = () => ({ getFocusController: () => ({ requestFocus: (key) => { p.focusRequests.push(key); } }) });
    p.onKey = () => false;
    return p;
  };
  const rows3 = [
    { id: 'a', title: 'A', detail: '', section: '', disabled: false },
    { id: 'b', title: 'B', detail: '', section: '', disabled: false },
    { id: 'c', title: 'C', detail: '', section: '', disabled: false }
  ];

  // 同步父层：onKey 内同步下发新 highlight 并触发 @Watch，焦点只落到新行。
  {
    const p = makePalette(rows3);
    p.onKey = (event) => {
      if (event.keyCode === KEY_CODES.KEYCODE_DPAD_DOWN) { p.highlight = 1; p.onHighlightChanged(); return true; }
      return false;
    };
    const consumed = p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    check('C7', consumed === true && p.focusRequests.length === 1 && p.focusRequests[0] === 'desktopSlashOption-b',
      '同步父层确认 Down 后焦点未落到新选中行');
  }

  // 异步父层：按键返回时 highlight 仍是旧值，不得提前聚焦；父层确认后才聚焦正确行（而不是旧行 +1）。
  {
    const p = makePalette(rows3);
    let commit = null;
    p.onKey = () => { commit = (index) => { p.highlight = index; p.onHighlightChanged(); }; return true; };
    const consumed = p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    check('C7', consumed === true && p.focusRequests.length === 0 && p.keyboardFollowPending === true,
      '异步父层未返回前就提前移动焦点（或未登记待确认状态）');
    if (commit !== null) commit(2);
    check('C7', p.focusRequests.length === 1 && p.focusRequests[0] === 'desktopSlashOption-c',
      '异步父层确认 highlight=2 后焦点未落到父层实际选中的行');
  }

  // 引用视图同样跟随父层确认结果。
  {
    const p = makePalette(rows3, 'reference');
    let commit = null;
    p.onKey = () => { commit = (index) => { p.highlight = index; p.onHighlightChanged(); }; return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    if (commit !== null) commit(1);
    check('C7', p.focusRequests.length === 1 && p.focusRequests[0] === 'desktopPaletteChoice-1',
      '引用视图父层确认后焦点未落到新行');
  }

  // 父层选中禁用行或越界索引：不得聚焦禁用行（也不得按旧 highlight 猜测邻行）。
  {
    const rows = [
      { id: 'a', title: 'A', detail: '', section: '', disabled: false },
      { id: 'b', title: 'B', detail: '', section: '', disabled: true },
      { id: 'c', title: 'C', detail: '', section: '', disabled: false }
    ];
    const p = makePalette(rows);
    let commit = null;
    p.onKey = () => { commit = (index) => { p.highlight = index; p.onHighlightChanged(); }; return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    if (commit !== null) commit(1);
    check('C7', p.focusRequests.length === 0, '父层选中禁用行后仍请求聚焦');
    const q = makePalette(rows3);
    q.onKey = () => { q.highlight = 99; q.onHighlightChanged(); return true; };
    q.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    check('C7', q.focusRequests.length === 0, '父层给出越界高亮后仍请求聚焦');
  }

  // 过滤/行集变化、搜索输入、悬停清理后，迟到的父层更新不得抢焦点。
  {
    const p = makePalette(rows3);
    let commit = null;
    p.onKey = () => { commit = (index) => { p.highlight = index; p.onHighlightChanged(); }; return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    p.drillHovered = 2;
    p.onPaletteRowsChanged();
    check('C9', p.drillHovered === -1, '行集变化后未清理 drillHovered');
    if (commit !== null) commit(1);
    check('C7', p.focusRequests.length === 0, '行集变化后迟到的 highlight 仍抢走焦点');
  }
  {
    const p = makePalette(rows3);
    let commit = null;
    p.onKey = () => { commit = (index) => { p.highlight = index; p.onHighlightChanged(); }; return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    p.onSearchChange('x', undefined);
    if (commit !== null) commit(1);
    check('C7', p.focusRequests.length === 0, '搜索输入变化后迟到 highlight 仍抢走焦点');
  }
  {
    const p = makePalette(rows3);
    let commit = null;
    p.onKey = () => { commit = (index) => { p.highlight = index; p.onHighlightChanged(); }; return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    p.clearKeyboardFollow();
    if (commit !== null) commit(1);
    check('C7', p.focusRequests.length === 0, '悬停/外部聚焦清理后迟到 highlight 仍抢走焦点');
    p.highlight = 2;
    p.onHighlightChanged();
    check('C7', p.focusRequests.length === 0, '非方向键导致的 highlight 变化（悬停）触发聚焦');
  }

  // IME 预编辑：受保护方向键原样放行，不登记也不聚焦。
  {
    const p = makePalette(rows3);
    p.searchPreview = 'ni';
    p.onKey = () => { p.hostKeyCalls += 1; return true; };
    const consumed = p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    check('C7', consumed === false && p.hostKeyCalls === 0 && p.keyboardFollowPending === false && p.focusRequests.length === 0,
      'IME 组字期间方向键被面板消费或登记了焦点跟随');
  }

  // model/permission：搜索框持有焦点，方向键移动虚拟高亮但不抢焦点。
  {
    const p = makePalette(rows3, 'model');
    p.onKey = () => { p.highlight = 1; p.onHighlightChanged(); return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_DPAD_DOWN));
    check('C7', p.focusRequests.length === 0 && p.keyboardFollowPending === false,
      'model/permission 视图方向键把焦点抢进行按钮');
  }

  // Enter / Tab：沿用既有选行/关闭语义，不触发焦点跟随。
  {
    const p = makePalette(rows3);
    p.onKey = () => { p.hostKeyCalls += 1; return true; };
    p.containerKey(replayKey(KEY_CODES.KEYCODE_TAB));
    check('C7', p.hostKeyCalls === 1 && p.focusRequests.length === 0 && p.keyboardFollowPending === false,
      'Tab 触发额外焦点跟随');
    p.containerKey(replayKey(KEY_CODES.KEYCODE_ENTER));
    check('C7', p.pickCalls.length === 1 && p.pickCalls[0] === 'a' && p.focusRequests.length === 0,
      'Enter 定稿语义或焦点行为被改变');
  }

  // 禁用行：Enter / 正向 Tab 吞掉不定稿；Shift+Tab 仍交父层关闭。
  {
    const rows = [{ id: 'a', title: 'A', detail: '', section: '', disabled: true }];
    const p = makePalette(rows);
    p.onKey = () => { p.hostKeyCalls += 1; return true; };
    const enterConsumed = p.containerKey(replayKey(KEY_CODES.KEYCODE_ENTER));
    check('C8', enterConsumed === true && p.pickCalls.length === 0 && p.hostKeyCalls === 0,
      '禁用行仍被 Enter 定稿或未拦截');
    const tabConsumed = p.containerKey(replayKey(KEY_CODES.KEYCODE_TAB));
    check('C8', tabConsumed === true && p.pickCalls.length === 0 && p.hostKeyCalls === 0,
      '禁用行仍被正向 Tab 定稿');
    const shiftTabConsumed = p.containerKey(replayKey(KEY_CODES.KEYCODE_TAB, { shift: true }));
    check('C8', shiftTabConsumed === true && p.hostKeyCalls === 1 && p.pickCalls.length === 0,
      '禁用行 Shift+Tab 未交回父层关闭');
  }

  return problems;
}

function judge(sources) {
  const problems = [];
  const { palette, pane } = sources;

  // ── C1 根容器容器级键盘兜底 ──────────────────────────────────────────────────
  need(problems, 'C1',
    palette.includes('.focusable(true)\n    .onAppear((): void => { this.schedulePanelFocus(); })'),
    '面板根容器未置为可聚焦（根节点 .focusable(true) 缺失）');
  need(problems, 'C1',
    palette.includes('.onKeyEvent((event: KeyEvent): boolean => this.containerKey(event))'),
    '面板根容器未挂容器级 onKeyEvent（containerKey）');
  need(problems, 'C1',
    palette.includes('private containerKey(event: KeyEvent): boolean {') &&
      palette.includes('const consumed: boolean = this.onKey(event);'),
    'containerKey 未转交既有 onKey（paletteKey）动作，按键动作未收口到父级');

  // ── C2 首轮焦点调度与焦点跟随 ────────────────────────────────────────────────
  const scheduleBody = sliceMethod(palette, 'private schedulePanelFocus(): void');
  need(problems, 'C2',
    scheduleBody.length > 0 &&
      scheduleBody.includes('requestFocus(target)') &&
      scheduleBody.includes('this.focusRevision !== revision'),
    '面板挂载后首轮焦点调度缺失（schedulePanelFocus / requestFocus / 轮次守卫不全）');
  need(problems, 'C2',
    palette.includes('private focusHighlightedRow(): void') &&
      palette.includes('private rowFocusKey(index: number): string') &&
      palette.includes("'desktopPaletteChoice-' + index") &&
      palette.includes("'desktopSlashOption-' + row.id"),
    '高亮行焦点映射缺失：rowFocusKey / focusHighlightedRow 或行焦点 key 不稳定');

  // ── C3 面板行 / 贡献行可聚焦 ────────────────────────────────────────────────
  need(problems, 'C3',
    palette.includes(".key('desktopSlashOption-' + row.id)") &&
      palette.includes('.enabled(row.disabled !== true).focusable(row.disabled !== true)'),
    '命令 / 贡献行未按禁用态移出 Tab 序列（focusable 守卫缺失）');
  need(problems, 'C3',
    palette.includes(".key('desktopPaletteChoice-' + index)") &&
      palette.includes('.focusOnTouch(false).focusable(true).focusBox(desktopFocusBox())'),
    '引用候选行未显式可聚焦（focusable(true) 缺失）');

  // ── C4 弹层可聚焦接线 ──────────────────────────────────────────────────────
  const popupFocusableCount = pane.split('focusable: true,').length - 1;
  need(problems, 'C4',
    popupFocusableCount >= 2,
    `两个面板弹层（加号锚点 / 输入卡锚点）必须均可聚焦（当前 ${popupFocusableCount} 处）`);
  need(problems, 'C4',
    !pane.includes('paletteChoiceFocusable'),
    '残留旧的 paletteChoiceFocusable 接线（弹层可聚焦口径已收口为 true）');

  // ── C5 窄窗宽度约束 ────────────────────────────────────────────────────────
  need(problems, 'C5',
    palette.includes('constraintSize({ minWidth: 220, maxWidth: \'100%\' })'),
    '面板窄窗宽度约束缺失（minWidth 220 / maxWidth 100% 被改）');

  // ── C6 风险确认首焦对齐原版 acknowledgement checkbox（R259 窄门禁）─────────────
  const firstFocusBody = sliceMethod(palette, 'private firstFocusKey(): string');
  const riskAckBranch = "if (this.riskPreset) { return 'desktopPermissionRiskAck'; }";
  const modelModeBranch = "if (this.viewMode === 'model' || this.viewMode === 'permission') {";
  const modelSearchReturn = "return this.handheldDevice() ? this.initialRowFocusKey() : 'desktopSlashSearch';";
  const riskAckIndex = firstFocusBody.indexOf(riskAckBranch);
  const modelModeIndex = firstFocusBody.indexOf(modelModeBranch);
  need(problems, 'C6',
    firstFocusBody.length > 0 &&
      riskAckIndex >= 0 &&
      modelModeIndex >= 0 &&
      riskAckIndex < modelModeIndex &&
      palette.includes("Checkbox().key('desktopPermissionRiskAck')"),
    '风险确认首焦未先检查 riskPreset 落 acknowledgement 勾选框（desktopPermissionRiskAck 缺失或顺序被改）');
  need(problems, 'C6',
    palette.includes("@Prop @Watch('onRiskPresetChanged') riskPreset: string = '';") &&
      sliceMethod(palette, 'private onRiskPresetChanged(): void').includes('this.schedulePanelFocus();') &&
      !sliceMethod(palette, 'private onRiskPresetChanged(): void').includes('requestFocus('),
    'riskPreset 的 watch 未复用现有 schedulePanelFocus（或另起了一套焦点调度）');
  need(problems, 'C6',
    firstFocusBody.includes(modelModeBranch) &&
      firstFocusBody.includes(modelSearchReturn) &&
      scheduleBody.includes("if (!this.riskPreset && this.viewMode !== 'model' && this.viewMode !== 'permission') { return; }") &&
      scheduleBody.includes('this.focusRevision !== revision'),
    '普通 model/permission 首焦或旧 revision guard / 早退口径被改');

  // ── C7 父层确认后的焦点跟随：@Watch 链路，不在组件内按旧 highlight 取模重算 ─────────────
  const onHighlightBody = extractClassMethod(palette, 'onHighlightChanged');
  const focusBody = extractClassMethod(palette, 'focusHighlightedRow');
  const containerBody = extractClassMethod(palette, 'containerKey');
  const clearBody = extractClassMethod(palette, 'clearKeyboardFollow');
  need(problems, 'C7',
    palette.includes("@Prop @Watch('onHighlightChanged') highlight: number = 0;") &&
      onHighlightBody.includes('if (!this.keyboardFollowPending) { return; }') &&
      onHighlightBody.includes('this.keyboardFollowPending = false;') &&
      onHighlightBody.includes('this.focusHighlightedRow();'),
    'highlight 的 @Watch 未在父层确认新值后消费待定标记并聚焦（onHighlightChanged 缺失）');
  need(problems, 'C7',
    containerBody.length > 0 &&
      containerBody.includes('this.keyboardFollowPending = true;') &&
      !containerBody.includes('focusHighlightedRow') &&
      !containerBody.includes('pendingFocusTarget') &&
      !/this\.highlight\s*[+\-]|%\s*this\.rows\.length/.test(containerBody) &&
      !palette.includes('pendingFocusTarget'),
    'containerKey 仍按旧 highlight 推算焦点目标或直接抢先聚焦（应由父层确认后驱动）');
  need(problems, 'C7',
    focusBody.length > 0 &&
      focusBody.includes("this.viewMode === 'model' || this.viewMode === 'permission'") &&
      focusBody.includes('this.rows[index].disabled === true') &&
      focusBody.includes('this.rowFocusKey(index)') &&
      clearBody.includes('this.keyboardFollowPending = false;'),
    'focusHighlightedRow 缺少视图 / 禁用 / 越界守卫或 clearKeyboardFollow 缺失');
  need(problems, 'C7',
    sliceMethod(palette, 'private onSearchChange(value: string, preview?: PreviewText): void').includes('this.clearKeyboardFollow();') &&
      sliceMethod(palette, 'private schedulePanelFocus(): void').includes('this.clearKeyboardFollow();') &&
      (palette.match(/if \(hovered\) \{ this\.clearKeyboardFollow\(\); \}/g) || []).length >= 2 &&
      (palette.match(/\.onFocus\(\(\): void => \{\n\s+this\.clearKeyboardFollow\(\);/g) || []).length >= 2,
    '搜索 / 首焦重排 / 悬停 / 外部聚焦未清理键盘跟随待定标记');

  // ── C8 禁用行不高亮且不可定稿（模型/权限/命令贡献行共用 OptionRow） ────────────────────────
  need(problems, 'C8',
    (palette.match(/\.accessibilitySelected\(this\.highlight === index && row\.disabled !== true\)/g) || []).length >= 2 &&
      (palette.match(/\.backgroundColor\(this\.highlight === index && row\.disabled !== true \?/g) || []).length >= 2,
    '禁用行仍可能被高亮 / 报告 aria-selected');
  need(problems, 'C8',
    containerBody.includes('const forwardTabKey: boolean = event.keyCode === KeyCode.KEYCODE_TAB &&') &&
      containerBody.includes("event.getModifierKeyState?.(['Shift']) !== true") &&
      containerBody.includes('row.disabled === true && (enterKey || forwardTabKey)'),
    '禁用行 Enter / 正向 Tab 未吞掉（或 Shift+Tab 交父层语义被改）');

  // ── C9 悬停清理与既有焦点恢复保留 ────────────────────────────────────────────────────────
  for (const [name, body] of [
    ['onPaletteRowsChanged', extractClassMethod(palette, 'onPaletteRowsChanged')],
    ['onCrumbsChanged', extractClassMethod(palette, 'onCrumbsChanged')],
    ['drillRow', extractClassMethod(palette, 'drillRow')],
    ['aboutToDisappear', extractClassMethod(palette, 'aboutToDisappear')]
  ]) {
    need(problems, 'C9', body.includes('this.drillHovered = -1'),
      `${name} 未清理 drillHovered（旧下标会点亮新行）`);
  }
  need(problems, 'C9',
    sliceMethod(palette, 'private scheduleRestoreFocus(): void').includes('this.focusPaletteRow(index)') &&
      sliceMethod(palette, 'private focusPaletteRow(index: number): void').includes('requestFocus(target)') &&
      extractClassMethod(palette, 'onPaletteRowsChanged').includes('this.scheduleRestoreFocus();') &&
      extractClassMethod(palette, 'backReferenceLevel').includes('this.scheduleRestoreFocus();'),
    '既有父行焦点恢复（scheduleRestoreFocus）被替换或丢失');

  // ── C10 R402 真实离线打包组件几何：仅模型/权限子页搜索框与空态（不波及 commands / reference）──
  const searchStart = palette.indexOf('TextInput({ text: this.filter');
  const searchBlock = searchStart < 0 ? '' : palette.slice(searchStart, palette.indexOf('.onKeyPreIme', searchStart));
  const statusStart = palette.indexOf("Text(this.viewMode === 'reference' ? $r('app.string.desktop_palette_no_reference')");
  const statusPadding = '.padding({ left: 8, right: 8, top: 7, bottom: 7 })';
  const statusStop = palette.indexOf(statusPadding, statusStart);
  const statusBlock = statusStart < 0 || statusStop < 0 ? '' : palette.slice(statusStart, statusStop + statusPadding.length);
  need(problems, 'C10',
    sliceMethod(palette, 'private listMaxHeight(): number').includes(
      "if (this.viewMode === 'model' || this.viewMode === 'permission') { used += 31; }"),
    '模型/权限子页搜索开销未对齐 R402 实测（26 高 + margin 2/3 = 31）');
  need(problems, 'C10',
    searchBlock.includes(".width('100%').height(26).fontSize(Fs.CAPTION).key('desktopSlashSearch')") &&
      searchBlock.includes(".fontColor($r('app.color.desktop_surface_label_primary'))") &&
      searchBlock.includes('.backgroundColor(Color.Transparent).borderWidth(0).borderRadius(Radius.M)') &&
      searchBlock.includes('.padding({ left: 7, right: 7, top: 5, bottom: 5 }).margin({ top: 2, bottom: 3 })'),
    '模型/权限搜索框未对齐 R402 实测（26 高、透明、12 号、label-primary、padding 5/7、margin 2/3、radius 12）');
  need(problems, 'C10',
    statusBlock.includes(".lineHeight(this.viewMode === 'model' || this.viewMode === 'permission' ? PALETTE_LINE_MICRO : PALETTE_LINE_CAPTION)") &&
      statusBlock.includes("$r('app.color.desktop_surface_label_tertiary') : $r('sys.color.font_tertiary')") &&
      statusBlock.includes(statusPadding),
    '空态提示未按 R402 对齐：仅模型/权限子页 12/16 tertiary（外盒 30），其余视图保持原样');

  // ── C11 R420 真实打包实测：模型/权限错误条、唯一重试按钮与说明行高（其余视图保留旧样式）──
  const errorStart = palette.indexOf('if (this.error || this.skillError) {');
  const errorStop = errorStart < 0 ? -1 : palette.indexOf('} else if (!this.loading && this.rows.length === 0) {', errorStart);
  const errorBlock = errorStart < 0 || errorStop < 0 ? '' : palette.slice(errorStart, errorStop);
  const retryButton = errorBlock.slice(errorBlock.indexOf('Button($r(\'app.string.desktop_common_retry\')'));
  const detailBlock = palette.slice(
    palette.indexOf('Text(row.detail).fontSize(Fs.MICRO).lineHeight(this.microLineHeight())'),
    palette.indexOf('Text(row.detail).fontSize(Fs.MICRO).lineHeight(this.microLineHeight())') + 90);
  need(problems, 'C11',
    sliceMethod(palette, 'private popupSelectView(): boolean').includes(
      "return this.viewMode === 'model' || this.viewMode === 'permission';") &&
      sliceMethod(palette, 'private microLineHeight(): number').includes(
        'return this.popupSelectView() ? PALETTE_LINE_POPUP_MICRO : PALETTE_LINE_MICRO;') &&
      palette.includes('const PALETTE_LINE_POPUP_MICRO: number = 15;') &&
      errorBlock.includes('Row({ space: 6 })') &&
      errorBlock.includes('.fontSize(Fs.MICRO).lineHeight(this.microLineHeight())') &&
      errorBlock.includes(".fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)") &&
      detailBlock.includes('.lineHeight(this.microLineHeight())'),
    '模型/权限错误文案与说明未按 R420 实测 11 号 15 行盒 / 错误色 / gap 6，或未保留旧视图 16 行高');
  need(problems, 'C11',
    sliceMethod(palette, 'private errorStripPadding(): Padding').includes(
      '{ left: 7, right: 7, top: 5, bottom: 5 }') &&
      sliceMethod(palette, 'private errorStripPadding(): Padding').includes(
        '{ left: 7, right: 7, top: 6, bottom: 6 }') &&
      sliceMethod(palette, 'private errorStripRadius(): number').includes('? 0 : Radius.M') &&
      sliceMethod(palette, 'private errorStripFill(): ResourceColor').includes(
        "Color.Transparent : $r('app.color.desktop_surface_hover_danger')") &&
      errorBlock.includes('.padding(this.errorStripPadding()).borderRadius(this.errorStripRadius())') &&
      errorBlock.includes('.backgroundColor(this.errorStripFill())') &&
      sliceMethod(palette, 'private listMaxHeight(): number').includes(
        'used += this.popupSelectView() ? 31 : 28;'),
    '错误条未对齐 R420：PopupSelectView 5/7 无底无圆角开销 31；或旧视图 6/7 危险底圆角 12 被破坏');
  need(problems, 'C11',
    (errorBlock.match(/Button\(\$r\('app\.string\.desktop_common_retry'/g) || []).length === 1 &&
      retryButton.includes('.key(this.viewMode === \'permission\' ? \'desktopPermissionCatalogRetry\' : \'desktopSlashRetry\')') &&
      retryButton.includes('.fontSize(Fs.MICRO).fontWeight(this.retryFontWeight()).fontColor(this.retryFontColor())') &&
      retryButton.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') &&
      retryButton.includes('.onClick(this.onRetry).height(this.retryHeight()).padding(this.retryPadding())') &&
      retryButton.includes('.hoverEffect(HoverEffect.None).borderRadius(this.retryRadius()).border(this.retryBorder())') &&
      !retryButton.includes('HoverEffect.Auto') && !retryButton.includes('retryHoverEffect') &&
      retryButton.includes('.backgroundColor(Color.Transparent)'),
    '重试按钮必须保持唯一原 Button（R41 未声明高度旧记录不得重复），显式 HoverEffect.None，保留 key / 动作 / 焦点环与条件属性复用');
  need(problems, 'C11',
    sliceMethod(palette, 'private retryHeight(): Length').includes("? 21 : 'auto'") &&
      sliceMethod(palette, 'private retryPadding(): Padding').includes(
        '{ left: 7, right: 7, top: 2, bottom: 2 }') &&
      sliceMethod(palette, 'private retryPadding(): Padding').includes(
        'const legacyPadding: Padding = { left: 0, right: 0, top: 0, bottom: 0 };') &&
      sliceMethod(palette, 'private retryFontWeight(): number').includes('? 400 : 600') &&
      sliceMethod(palette, 'private retryFontColor(): ResourceColor').includes(
        "$r('app.color.desktop_surface_label_primary') :\n      $r('app.color.desktop_state_error_primary')") &&
      sliceMethod(palette, 'private retryRadius(): number').includes('? Radius.S : Radius.M') &&
      retryButton.includes('.hoverEffect(HoverEffect.None)') &&
      !palette.includes('private retryHoverEffect'),
    '重试按钮未对齐 R420 实测：高 21、2/7、11 号 primary 400、radius 8、显式 HoverEffect.None；或旧视图 600/错误色被破坏');
  need(problems, 'C11',
    sliceMethod(palette, 'private retryBorder(): BorderOptions').includes(
      "const popupBorder: BorderOptions = { width: 0.5, color: $r('app.color.desktop_hairline_l1') };") &&
      sliceMethod(palette, 'private retryBorder(): BorderOptions').includes(
        'const legacyBorder: BorderOptions = { width: 0 };'),
    '重试按钮描边未区分：PopupSelectView 0.5 l1、旧视图无描边');

  // ── C12 命令菜单焦点环：仅当前激活行已有明确底色时才收起焦点环；其余焦点状态必须可见 ──
  {
    const focusBody = sliceMethod(palette, 'private optionFocusBox(row: DesktopPaletteRow, index: number): FocusBoxStyle');
    need(problems, 'C12',
      palette.includes('.focusBox(this.optionFocusBox(row, index)).focusOnTouch(false)') &&
        !palette.includes('.focusBox(this.viewMode === \'commands\' ? ') &&
        !palette.includes('desktopInvisibleFocusBox'),
      '命令菜单行未走按行判定 optionFocusBox，或仍无条件收起焦点环（键盘焦点不可见）');
    need(problems, 'C12',
      focusBody.includes('this.viewMode === \'commands\' && this.highlight === index && row.disabled !== true') &&
        focusBody.includes('return activeRowFocusBox();') &&
        focusBody.includes('return desktopFocusBox();'),
      '命令菜单行焦点环未限制为 commands 视图当前非禁用高亮行，其他焦点状态未保留可见 desktopFocusBox');
    need(problems, 'C12',
      palette.includes('strokeColor: ColorMetrics.numeric(0x00000000),') &&
        palette.includes('this.highlight === index && row.disabled !== true ?\n          $r(\'app.color.desktop_surface_hover\') : Color.Transparent)'),
      '激活行透明焦点环缺少明确底色保证（highlight + 未禁用 + desktop_surface_hover）');
  }
  problems.push(...replayBehavior(palette));

  return problems;
}

// ── 自检：合成变异体必须判红 ──────────────────────────────────────────────────

function selfTestMutations(sources) {
  const mutations = [];
  const push = (name, patch) => { mutations.push({ name, patch }); };

  // ① 根容器摘掉容器级 onKeyEvent：C1 判红。
  push('根容器移除 onKeyEvent(containerKey)', (src) => src.replace(
    '.onKeyEvent((event: KeyEvent): boolean => this.containerKey(event))', ''));

  // ② containerKey 不再转交 onKey：C1 判红。
  push('containerKey 不再转交 onKey 动作', (src) => src.replace(
    'const consumed: boolean = this.onKey(event);', 'const consumed: boolean = false;'));

  // ③ 根容器移除 focusable(true)：C1 判红。
  push('根容器移除 focusable(true)', (src) => src.replace(
    '    .focusable(true)\n    .onAppear((): void => { this.schedulePanelFocus(); })',
    '    .onAppear((): void => { this.schedulePanelFocus(); })'));

  // ④ 命令/贡献行禁用态不再移出 Tab 序列：C3 判红。
  push('贡献行 focusable 守卫被抹掉', (src) => src.replace(
    '.enabled(row.disabled !== true).focusable(row.disabled !== true)',
    '.enabled(row.disabled !== true)'));

  // ⑤ 弹层回退到旧的条件可聚焦接线：C4 判红。
  push('弹层 focusable 回退旧 helper 接线', (src) => src.replaceAll('focusable: true,',
    'focusable: this.paletteChoiceFocusable(),'));

  // ⑥ 首轮焦点调度不再 requestFocus：C2 判红。
  push('schedulePanelFocus 去掉 requestFocus', (src) => {
    const method = sliceMethod(src, 'private schedulePanelFocus(): void');
    if (!method) return src;
    const withoutFocus = method.replace('.requestFocus(target)', '');
    return src.replace(method, () => withoutFocus);
  });

  // ⑦ 风险确认首焦回退到搜索框：C6 判红。
  push('风险确认首焦回退搜索框', (src) => src.replace(
    "if (this.riskPreset) { return 'desktopPermissionRiskAck'; }",
    "if (this.riskPreset) { return 'desktopSlashSearch'; }"));

  // ⑧ highlight watch 不再等待父层确认：悬停也会抢焦点。
  push('onHighlightChanged 去掉待定守卫', (src) => src.replace(
    'if (!this.keyboardFollowPending) { return; }', ''));

  // ⑨ containerKey 按旧 highlight 取模重算目标（R394 旧方案）。
  push('containerKey 按旧 highlight 取模重算', (src) => src.replace(
    'if (followArrow) { this.keyboardFollowPending = true; }',
    'if (followArrow) { this.highlight = (this.highlight + 1) % this.rows.length; this.keyboardFollowPending = true; }'));

  // ⑩ 禁用行重新获得高亮 / aria-selected：C8 判红。
  push('禁用行重新高亮', (src) => src.replaceAll(
    '.accessibilitySelected(this.highlight === index && row.disabled !== true)',
    '.accessibilitySelected(this.highlight === index)'));

  // ⑪ 禁用行 Enter / 正向 Tab 不再吞掉：C8 静态与行为回放判红。
  push('禁用行 Enter 不再拦截', (src) => src.replace(
    'if (row !== undefined && row.disabled === true && (enterKey || forwardTabKey)) { return true; }', ''));

  // ⑫ 行集变化不再清理 drillHovered：C9 与行为回放判红。
  push('行集变化不清理 drillHovered', (src) => src.replace(
    'this.clearKeyboardFollow();\n    this.drillHovered = -1;',
    'this.clearKeyboardFollow();'));

  // ⑬ focusHighlightedRow 不再跳过禁用行：C7 与行为回放判红。
  push('focusHighlightedRow 跳过禁用行守卫被删', (src) => src.replace(
    'if (this.rows[index].disabled === true) { return; }\n    ', ''));

  // ⑭ R402 搜索框高度回退 24：C10 判红。
  push('搜索框高度回退 24', (src) => src.replace(".height(26).fontSize(Fs.CAPTION).key('desktopSlashSearch')",
    ".height(24).fontSize(Fs.CAPTION).key('desktopSlashSearch')"));

  // ⑮ R402 搜索开销回退 29：C10 判红。
  push('搜索开销回退 29', (src) => src.replace(
    "if (this.viewMode === 'model' || this.viewMode === 'permission') { used += 31; }",
    "if (this.viewMode === 'model' || this.viewMode === 'permission') { used += 29; }"));

  // ⑯ R402 空态行高 / 颜色回退 12/18 与系统 tertiary：C10 判红。
  push('空态行高颜色回退 12/18', (src) => src.replace(
    ".lineHeight(this.viewMode === 'model' || this.viewMode === 'permission' ? PALETTE_LINE_MICRO : PALETTE_LINE_CAPTION)\n              .fontColor(this.viewMode === 'model' || this.viewMode === 'permission' ?\n                $r('app.color.desktop_surface_label_tertiary') : $r('sys.color.font_tertiary'))",
    ".lineHeight(PALETTE_LINE_CAPTION)\n              .fontColor($r('sys.color.font_tertiary'))"));

  // ⑰ R420 文案 / 说明行盒退回 16：C11 判红。
  push('11 号文案行盒退回 16', (src) => src.replace(
    'return this.popupSelectView() ? PALETTE_LINE_POPUP_MICRO : PALETTE_LINE_MICRO;',
    'return this.popupSelectView() ? PALETTE_LINE_MICRO : PALETTE_LINE_MICRO;'));

  // ⑱ 错误条退回危险底 / 圆角：C11 判红。
  push('错误条退回危险底与圆角', (src) => src.replace(
    "return this.popupSelectView() ? 0 : Radius.M;", 'return Radius.M;').replace(
    "return this.popupSelectView() ? Color.Transparent : $r('app.color.desktop_surface_hover_danger');",
    "return $r('app.color.desktop_surface_hover_danger');"));

  // ⑲ 错误条开销退回 28：C11 判红。
  push('错误条开销退回 28', (src) => src.replace(
    'used += this.popupSelectView() ? 31 : 28;', 'used += 28;'));

  // ⑳ 重试按钮拆成两个 Button（R41 重复风险）：C11 判红。
  push('重试按钮拆分为重复声明', (src) => src.replace(
    "Button($r('app.string.desktop_common_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })\n              .key(this.viewMode === 'permission' ? 'desktopPermissionCatalogRetry' : 'desktopSlashRetry')\n              .fontSize(Fs.MICRO).fontWeight(this.retryFontWeight()).fontColor(this.retryFontColor())\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick(this.onRetry).height(this.retryHeight()).padding(this.retryPadding())\n              .hoverEffect(HoverEffect.None).borderRadius(this.retryRadius()).border(this.retryBorder())\n              .backgroundColor(Color.Transparent)",
    "Button($r('app.string.desktop_common_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })\n              .key(this.viewMode === 'permission' ? 'desktopPermissionCatalogRetry' : 'desktopSlashRetry')\n              .fontSize(Fs.MICRO).fontWeight(this.retryFontWeight()).fontColor(this.retryFontColor())\n              .focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick(this.onRetry).height(this.retryHeight()).padding(this.retryPadding())\n              .hoverEffect(HoverEffect.None).borderRadius(this.retryRadius()).border(this.retryBorder())\n              .backgroundColor(Color.Transparent)\n            Button($r('app.string.desktop_common_retry'))"));

  // ㉑ 重试高度 / 内距 / 描边回退：C11 判红。
  push('重试按钮高度内距描边回退', (src) => src.replace("? 21 : 'auto'", "? 20 : 'auto'").replace(
    '{ left: 7, right: 7, top: 2, bottom: 2 }', '{ left: 7, right: 7, top: 3, bottom: 3 }').replace(
    "const popupBorder: BorderOptions = { width: 0.5, color: $r('app.color.desktop_hairline_l1') };",
    'const popupBorder: BorderOptions = { width: 0 };'));

  // ㉒ 重试字重 / 颜色 / 圆角 / hover 回退，或旧视图语义被改：C11 判红。
  push('重试按钮样式与旧视图语义回退', (src) => src.replace('? 400 : 600', '? 600 : 600').replace(
    "? $r('app.color.desktop_surface_label_primary') :\n      $r('app.color.desktop_state_error_primary')",
    "? $r('app.color.desktop_state_error_primary') :\n      $r('app.color.desktop_state_error_primary')").replace(
    '? Radius.S : Radius.M', '? Radius.M : Radius.M').replace(
    '.hoverEffect(HoverEffect.None).borderRadius(this.retryRadius())', '.hoverEffect(HoverEffect.Auto).borderRadius(this.retryRadius())'));

  // ㉓ 重试动作 / 焦点环丢失：C11 判红。
  push('重试动作或焦点环丢失', (src) => src.replace(
    '.focusBox(desktopFocusBox()).focusOnTouch(false)\n              .onClick(this.onRetry).height(this.retryHeight())',
    '.focusBox(desktopFocusBox()).height(this.retryHeight())'));

  // ㉔ 命令菜单行无条件收起焦点环（r682 退化）：C12 判红。
  push('命令菜单行无条件收起焦点环', (src) => src.replace(
    '.focusBox(this.optionFocusBox(row, index)).focusOnTouch(false)',
    ".focusBox(this.viewMode === 'commands' ? activeRowFocusBox() : desktopFocusBox()).focusOnTouch(false)"));

  // ㉕ 非激活行也收起焦点环：C12 判红。
  push('非激活行也收起焦点环', (src) => src.replace(
    "this.viewMode === 'commands' && this.highlight === index && row.disabled !== true",
    "this.viewMode === 'commands'"));

  // ㉖ 激活行无明确底色却收起焦点环：C12 判红。
  push('激活行无底色却收起焦点环', (src) => src.replace(
    "this.highlight === index && row.disabled !== true ?\n          $r('app.color.desktop_surface_hover') : Color.Transparent)",
    'Color.Transparent)'));

  const results = [];
  for (const mutation of mutations) {
    const next = { ...sources };
    for (const key of Object.keys(next)) {
      next[key] = mutation.patch(next[key]);
    }
    const problems = judge(next);
    results.push({ name: mutation.name, red: problems.length > 0, problems });
  }
  return results;
}

// ── 入口 ──────────────────────────────────────────────────────────────────────

const args = new Set(process.argv.slice(2));
const missing = Object.entries(FILES).filter(([, file]) => !existsSync(join(ROOT, file))).map(([key]) => key);
if (missing.length > 0) {
  console.error(`✗ 前置源码缺失：${missing.join(', ')}`);
  process.exit(3);
}

const sources = Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, loadSource(file)]));
const problems = judge(sources);

for (const problem of problems) console.log(problem);

if (args.has('--self-test')) {
  const results = selfTestMutations(sources);
  let selfFailed = 0;
  for (const result of results) {
    if (!result.red) {
      selfFailed += 1;
      console.log(`✗ 自检变异体未判红：${result.name}`);
    } else {
      console.log(`✓ 自检变异体判红：${result.name}`);
    }
  }
  if (problems.length > 0 || selfFailed > 0) { process.exit(1); }
  console.log(`\nR211 门禁通过：静态 0 问题，自检 ${results.length} 条变异体全部判红`);
  process.exit(0);
}

if (problems.length > 0) { process.exit(1); }
console.log('\nR211 门禁通过：静态 0 问题');
