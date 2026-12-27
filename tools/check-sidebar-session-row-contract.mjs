#!/usr/bin/env node
/**
 * R199 P1.2 侧栏常驻会话行插件贡献：原版 DOM 事实 + 原生常驻承载契约（离线源码门禁）。
 *
 * 原版（随包 dsh-client-ui-workspace / rows/Rows.tsx，dist/core/work/dsh-core-<coreVersion>/）：
 *   - `sidebar.session.row.leading` ：行内常驻，位于左侧标记格（`css.slot`，:646-649）；
 *     行自带状态点（待批 / 运行 / 未读 / 日程）时让位；archived / blank 不渲染。
 *   - `sidebar.session.row.trailing`：行内常驻，位于相对时间之后、置顶之前（`css.rowResting`，:662-671）；
 *     blank 不渲染；archived 行仍按原版保留 trailing 位。
 *   - `sidebar.session.row.hover` ：仅悬停 HoverCard 内（SessionHoverContent :405），触屏无 hover；
 *     原生尚无等价 HoverCard 浮层，保持未实现，不得挂进行内常驻。
 *   - `sidebar.workspaces.session.row.action`：行内动作区（:685），悬停 / 键盘焦点 / 菜单露出；
 *     原生按既有逐行投影挂载，本次不改其行为。
 *
 * 原生实现必须满足的契约（本门禁在源码层钉住；半成品挂载会被判红）：
 *   C1 常驻不挂悬停侧挂卡：leading / trailing 由独立 ready 闸挂载，不读 hover / 焦点 / 菜单状态；
 *      触屏无 hover 也要可见；hover 槽不得出现在行内。
 *   C2 每个逐行槽位绑定本行真实 sessionId（`data-row-key="session:<id>"`）；投影落点拒绝空 sessionId，
 *      并把 sessionId 传给挂载件；禁止无绑定取锚点。
 *   C3 行卸载 / 会话切换回收 ArkWeb 控制器与监听：leading / trailing / action 外壳 key 都带 sessionId，
 *      切行换实例；落点闸门带 hostUrl 非空。
 *   C4 条件与让位：leading 在 archived / blank 或行自带状态点时让位；trailing 仅 blank 不渲染；
 *      可点控件走既有 `DesktopSidebarSlotMount` 适配器回发，SessionRow 内不得另起裸 ArkWeb 挂载；
 *      不点穿整行（控件命中由挂载件自己的 ArkWeb 层承接，行 onClick 只负责打开会话）。
 *   C5 几何与顺序：leading 占左侧 16×20 标记格；trailing 占行尾 20×32 格、裁切；顺序为
 *      相对时间 → trailing → 置顶；空槽位 0 高不占位（由挂载件探测条实测纪律保证）。
 *
 * 风险 / 未决（离线无法闭环，须真机逐屏 + 帧率复核）：
 *   R1 逐行 ArkWeb 实例数（action + leading + trailing）对内存 / 滚动帧率的影响，需真机剖面。
 *   R2 现有挂载只测高度；label 类 trailing 贡献的宽度裁剪与换行需实测。
 *   R3 原生尚无等价 HoverCard 浮层；hover 槽复用行投影卡前须验证锚定、宽容期与触屏行为。
 *   R4 第三方贡献图标 / 标签的无障碍名称、焦点序与原生行焦点隔离。
 *
 * 用法：
 *   node tools/check-sidebar-session-row-contract.mjs
 *   node tools/check-sidebar-session-row-contract.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets'
};

const ROW_SLOTS = {
  action: 'sidebar.workspaces.session.row.action',
  leading: 'sidebar.session.row.leading',
  trailing: 'sidebar.session.row.trailing',
  hover: 'sidebar.session.row.hover'
};

const LEADING_CALL = `this.SidebarRowSlotProjection(session.id, '${ROW_SLOTS.leading}', 16)`;
const TRAILING_CALL = `this.SidebarRowSlotProjection(session.id, '${ROW_SLOTS.trailing}', 20)`;
const ACTION_CALL = `this.SidebarRowSlotProjection(session.id, '${ROW_SLOTS.action}', 56)`;
const LEADING_KEY = "'desktopSessionRowLeadingSlot-' + session.id";
const TRAILING_KEY = "'desktopSessionRowTrailingSlot-' + session.id";
const ACTION_KEY = "'desktopSessionRowActionSlot-' + session.id";

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}

function sliceBuilder(text, startAnchor, nextAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = text.indexOf(nextAnchor, start + startAnchor.length);
  return text.slice(start, end < 0 ? text.length : end);
}

/** 定位随包原版 Rows.tsx；核心树缺失时返回空串（上游事实臂跳过，不判失败）。 */
function locateUpstreamRows() {
  const workRoot = join(ROOT, 'dist', 'core', 'work');
  if (!existsSync(workRoot)) return '';
  const rel = ['node_modules', '@deepseek-ai', 'dsh-client-ui-workspace', 'src', 'client', 'rows', 'Rows.tsx'];
  // 优先按配方 coreVersion 定位当前核心树，避免被 dist/core/work 中残留的历史核心版本抢先命中。
  try {
    const recipe = JSON.parse(readFileSync(join(ROOT, 'hostcore', 'core-recipe.json'), 'utf8'));
    if (typeof recipe.coreVersion === 'string' && recipe.coreVersion.length > 0) {
      const current = join(workRoot, `dsh-core-${recipe.coreVersion}`, ...rel);
      if (existsSync(current)) return current;
    }
  } catch (_) {}
  for (const entry of readdirSync(workRoot)) {
    const candidate = join(workRoot, entry, 'node_modules', '@deepseek-ai',
      'dsh-client-ui-workspace', 'src', 'client', 'rows', 'Rows.tsx');
    if (existsSync(candidate)) return candidate;
  }
  return '';
}

function judge(input) {
  const problems = [];
  const surface = input.surface;
  const workspace = input.workspace;

  if (!surface) problems.push(`✗ 缺少文件：${FILES.surface}`);
  if (!workspace) problems.push(`✗ 缺少文件：${FILES.workspace}`);
  if (problems.length) return problems;

  // A. 白名单：四个逐行槽位都必须在会话行白名单与总侧栏白名单登记。
  const sessionBlock = sliceBuilder(surface, 'DESKTOP_SIDEBAR_SESSION_SLOT_IDS: string[] = [', '];');
  const sidebarBlock = sliceBuilder(surface, 'DESKTOP_SIDEBAR_SLOT_IDS: string[] = [', '];');
  for (const [key, slotId] of Object.entries(ROW_SLOTS)) {
    if (!sessionBlock.includes(slotId)) {
      problems.push(`✗ 会话行白名单缺 ${key}（${slotId}）：逐行锚点必须可按真实 sessionId 定位`);
    }
    if (!sidebarBlock.includes(slotId)) {
      problems.push(`✗ 总侧栏白名单缺 ${key}（${slotId}）：页面预检无法识别该槽贡献`);
    }
  }

  // B. 原生承载块抽取：SessionRow 行体、左侧标记格 Builder、两支 ready 闸、逐行投影落点。
  const rowBuilder = sliceBuilder(workspace, 'private SessionRow(', '@Builder');
  const dotBuilder = sliceBuilder(workspace, 'private SidebarSessionDot(', '@Builder');
  const leadingHelper = sliceBuilder(workspace,
    'private sessionRowLeadingSlotReady(session: SessionListItem, archived: boolean): boolean {', '\n  }\n');
  const trailingHelper = sliceBuilder(workspace,
    'private sessionRowTrailingSlotReady(session: SessionListItem): boolean {', '\n  }\n');
  const projectionBuilder = sliceBuilder(workspace, 'private SidebarRowSlotProjection(', '\n  }\n');

  if (!rowBuilder) problems.push('✗ DesktopWorkspace 未定位到 SessionRow 建造块');
  if (!dotBuilder) problems.push('✗ DesktopWorkspace 未定位到 SidebarSessionDot 标记格建造块');
  if (!projectionBuilder) problems.push('✗ DesktopWorkspace 未定位到逐行投影落点 SidebarRowSlotProjection');

  // C1 常驻位置：leading 在标记格、trailing 在行体；hover 不得行进常驻；两支闸不读悬停/焦点/菜单态。
  if (rowBuilder && !dotBuilder.includes(LEADING_CALL)) {
    problems.push('✗ C1 leading 常驻槽未挂进左侧标记格（SidebarSessionDot），或未绑定本行 sessionId / 16vp 格宽');
  }
  if (rowBuilder && !rowBuilder.includes(TRAILING_CALL)) {
    problems.push('✗ C1 trailing 常驻槽未挂进行体行尾，或未绑定本行 sessionId / 20vp 格宽');
  }
  if (rowBuilder && !rowBuilder.includes(ACTION_CALL)) {
    problems.push('✗ action 槽投影基线丢失（action 槽应逐行挂载，绑定本行 sessionId）');
  }
  if (rowBuilder && rowBuilder.includes(ROW_SLOTS.hover)) {
    problems.push('✗ C1 hover 槽被挂进行内常驻：它只属于悬停 HoverCard，触屏无 hover 路径不得承载');
  }
  if (dotBuilder && dotBuilder.includes(ROW_SLOTS.hover)) {
    problems.push('✗ C1 hover 槽被挂进左侧标记格：hover 槽不得作为常驻行内内容');
  }
  for (const [name, body] of [['leading', leadingHelper], ['trailing', trailingHelper]]) {
    if (body && (body.includes('hoveredSessionRow') || body.includes('focusedSessionRow') ||
      body.includes('menuSessionRow'))) {
      problems.push(`✗ C1 ${name} 常驻槽被悬停 / 键盘焦点 / 菜单门控：常驻内容在触屏无 hover 时也必须可见`);
    }
  }

  // C2 sessionId 绑定：落点拒绝空 sessionId、传 slotSessionId；三支调用都用本行 session.id。
  if (projectionBuilder) {
    if (!projectionBuilder.includes('sessionId.length > 0 &&')) {
      problems.push('✗ C2 逐行投影落点未拒绝空 sessionId：禁止无绑定跨行取锚点');
    }
    if (!projectionBuilder.includes('slotSessionId: sessionId,')) {
      problems.push('✗ C2 逐行投影落点未把本行 sessionId 传给挂载件');
    }
    if (!projectionBuilder.includes('slotId: slotId,')) {
      problems.push('✗ C2 逐行投影落点未把行槽 id 传给挂载件');
    }
    if (!projectionBuilder.includes('this.sidebarSlotHit(slotId)')) {
      problems.push('✗ C2 逐行投影落点未按真实注册命中闸');
    }
    if (!projectionBuilder.includes('this.hostUrl.length > 0 &&')) {
      problems.push('✗ C2 逐行投影落点未校验 hostUrl 非空');
    }
  }
  for (const call of [LEADING_CALL, TRAILING_CALL, ACTION_CALL]) {
    if (workspace && !workspace.includes(call)) {
      problems.push(`✗ C2 逐行槽调用未绑定本行 sessionId：${call}`);
    }
  }

  // C3 key / 回收：三支外壳 key 带 sessionId；条件消失即随块卸载，控制器与监听由挂载件回收。
  if (dotBuilder && !dotBuilder.includes(LEADING_KEY)) {
    problems.push('✗ C3 leading 外壳 key 未带 sessionId：切行 / 卸载必须换实例并回收 ArkWeb 控制器与监听');
  }
  if (rowBuilder && !rowBuilder.includes(TRAILING_KEY)) {
    problems.push('✗ C3 trailing 外壳 key 未带 sessionId：切行 / 卸载必须换实例并回收 ArkWeb 控制器与监听');
  }
  if (rowBuilder && !rowBuilder.includes(ACTION_KEY)) {
    problems.push('✗ C3 action 外壳 key 未带 sessionId：切行 / 卸载必须换实例并回收 ArkWeb 控制器与监听');
  }

  // C4 条件与让位：leading 对 archived / blank / 状态点让位；trailing 仅 blank 不渲染；
  //    行体与标记格内不得另起裸 ArkWeb 挂载（复用既有 DesktopSidebarSlotMount 适配器）。
  if (leadingHelper) {
    if (!leadingHelper.includes('if (archived || session.blank')) {
      problems.push('✗ C4 leading 未对 archived / blank 行让位（原版 archived、blank 不渲染标记格贡献）');
    }
    if (!leadingHelper.includes('this.sidebarPending.has(session.id)') ||
      !leadingHelper.includes('this.runningSidebarChildren.has(session.id)') ||
      !leadingHelper.includes('this.unreadSession(session.id)') ||
      !leadingHelper.includes('this.scheduleSessionTaskCount(session.id)')) {
      problems.push('✗ C4 leading 未在行自带状态点（待批 / 运行 / 未读 / 日程）时让位');
    }
    if (!leadingHelper.includes(`this.sidebarSlotHit('${ROW_SLOTS.leading}')`)) {
      problems.push('✗ C4 leading 落点未按 leading 槽真实注册命中闸');
    }
  }
  if (trailingHelper) {
    if (!trailingHelper.includes('session.blank')) {
      problems.push('✗ C4 trailing 未对 blank 行让位（原版 blank 行无 trailing 细节）');
    }
    if (trailingHelper.includes('archived')) {
      problems.push('✗ C4 trailing 误排除 archived 行：原版 archived 行仍保留 trailing 位');
    }
    if (!trailingHelper.includes(`this.sidebarSlotHit('${ROW_SLOTS.trailing}')`)) {
      problems.push('✗ C4 trailing 落点未按 trailing 槽真实注册命中闸');
    }
  }
  if (rowBuilder && rowBuilder.includes('DesktopSidebarSlotMount({')) {
    problems.push('✗ C4 SessionRow 内另起裸 ArkWeb 挂载：逐行贡献必须复用既有 SidebarRowSlotProjection 适配器');
  }
  if (dotBuilder && dotBuilder.includes('DesktopSidebarSlotMount({')) {
    problems.push('✗ C4 标记格内另起裸 ArkWeb 挂载：逐行贡献必须复用既有 SidebarRowSlotProjection 适配器');
  }

  // C5 几何与顺序：leading 16×20 标记格；trailing 20×32 裁切；时间 → trailing → 置顶。
  if (dotBuilder && !dotBuilder.includes('.width(16).height(20)')) {
    problems.push('✗ C5 leading 未占 16×20 左侧标记格（对齐原版 `.slot`）');
  }
  if (rowBuilder && !rowBuilder.includes('.width(20).height(32).clip(true)')) {
    problems.push('✗ C5 trailing 未占 20×32 行尾格并裁切');
  }
  if (rowBuilder) {
    const timeAt = rowBuilder.indexOf('desktopSessionTrailing-');
    const trailingAt = rowBuilder.indexOf('desktopSessionRowTrailingSlot-');
    const pinAt = rowBuilder.indexOf('showRestingPin');
    if (timeAt >= 0 && trailingAt >= 0 && trailingAt < timeAt) {
      problems.push('✗ C5 trailing 顺序错误：原版位于相对时间之后');
    }
    if (trailingAt >= 0 && pinAt >= 0 && trailingAt > pinAt) {
      problems.push('✗ C5 trailing 顺序错误：原版位于置顶指示之前');
    }
  }

  // C6 静态视觉：Rows.module.css `.sessionRow` / `.rowResting` / `.rowActions` / `.iconButton`。
  if (rowBuilder) {
    const c6 = [
      ['标题左 6 / 右 12 直接落在 Marquee 上（不借 Row space 补右距，更不叠加空壳 Row）',
        rowBuilder.includes('}).layoutWeight(1).margin({ left: 6, right: 12 })') &&
        !rowBuilder.includes("}.layoutWeight(1).margin({ right: 6 })")],
      ['行右 padding 8 承接 iconButton -4 外扩，标题按钮右 padding 0 不重复让位',
        rowBuilder.includes('.padding({ left: Math.min(7, depth) * 12, right: 8 })') &&
        rowBuilder.includes('.layoutWeight(1).height(32).padding({ left: 9, right: 0 }).borderRadius(12)')],
      ['时间用 label-tertiary 且 margin-inline-end -1',
        rowBuilder.includes(".fontColor($r('app.color.desktop_surface_label_tertiary')).margin({ right: -1 })") &&
        !rowBuilder.includes('sys.color.font_secondary')],
      ['置顶指示占 16×20 居中格', rowBuilder.includes('Stack({ alignContent: Alignment.Center })') &&
        rowBuilder.includes('}.width(16).height(20)')],
      ['动作条 gap 12', rowBuilder.includes('Row({ space: 12 })')],
      ['动作条 margin-left 1（仅出现时）',
        rowBuilder.includes('.margin({ left: this.sessionRowReveal(session, archived).showActions ? 1 : 0 })')]
    ];
    for (const [label, ok] of c6) {
      if (!ok) problems.push(`✗ C6 ${label}`);
    }
  }
  const quickAction = sliceBuilder(workspace, 'private SessionRowQuickAction(', '\n  }\n');
  if (quickAction && !quickAction.includes('.margin({ left: -4, right: -4, top: -4, bottom: -4 })')) {
    problems.push('✗ C6 SessionRowQuickAction 缺少 .iconButton margin -4（保持 16 布局占位）');
  }

  // D. 原版事实臂：随包 Rows.tsx 在位时核对常驻 / 悬停 / 动作归属；核心树缺失则跳过。
  const upstream = input.upstream;
  if (upstream) {
    const leadingLine = upstream.indexOf("renderSlot('" + ROW_SLOTS.leading + "'");
    const trailingLine = upstream.indexOf("renderSlot('" + ROW_SLOTS.trailing + "'");
    const hoverLine = upstream.indexOf("renderSlot('" + ROW_SLOTS.hover + "'");
    const actionLine = upstream.indexOf("renderSlot('" + ROW_SLOTS.action + "'");
    if (leadingLine < 0) problems.push('✗ 原版 Rows.tsx 未渲染 leading 槽（常驻左侧标记格）');
    if (trailingLine < 0) problems.push('✗ 原版 Rows.tsx 未渲染 trailing 槽（常驻行尾）');
    if (hoverLine < 0) problems.push('✗ 原版 Rows.tsx 未渲染 hover 槽（HoverCard 内）');
    if (actionLine < 0) problems.push('✗ 原版 Rows.tsx 未渲染 action 槽（行内动作区）');
    // leading 必须落在 css.slot 行内格，trailing 必须落在 css.rowResting 行尾格。
    if (leadingLine >= 0 && !(upstream.slice(0, leadingLine).lastIndexOf('css.slot') >
      upstream.slice(0, leadingLine).lastIndexOf('css.rowResting'))) {
      problems.push('✗ 原版 leading 槽未位于 css.slot 行内标记格');
    }
    if (trailingLine >= 0 && upstream.slice(0, trailingLine).lastIndexOf('css.rowResting') < 0) {
      problems.push('✗ 原版 trailing 槽未位于 css.rowResting 行尾格');
    }
  }
  return problems;
}

function load() {
  const upstreamPath = locateUpstreamRows();
  return {
    files: { surface: read(FILES.surface), workspace: read(FILES.workspace) },
    upstream: upstreamPath ? readFileSync(upstreamPath, 'utf8').replace(/\r\n/g, '\n') : ''
  };
}

const input = load();
const problems = judge({ ...input.files, upstream: input.upstream });
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 侧栏常驻会话行契约：白名单 / 常驻承载 / sessionId 绑定 / key 回收 / 让位条件 / 几何顺序一致（R199 P1.2）' +
  (input.upstream ? '；上游 Rows.tsx 已核对' : '；核心树缺失，上游事实臂跳过'));

if (process.argv.includes('--self-test')) {
  const K = FILES;
  const mutate = (key, fn) => ({ ...input.files, [key]: fn(input.files[key]) });
  const removeInSessionBlock = (s, slotId) => {
    const blockStart = s.indexOf('DESKTOP_SIDEBAR_SESSION_SLOT_IDS: string[] = [');
    const blockEnd = s.indexOf('];', blockStart);
    if (blockStart < 0 || blockEnd < 0) return s;
    const block = s.slice(blockStart, blockEnd).replace(`  '${slotId}',\n`, '');
    return s.slice(0, blockStart) + block + s.slice(blockEnd);
  };
  const arms = [
    ['会话行白名单丢 leading', mutate('surface', (s) => removeInSessionBlock(s, ROW_SLOTS.leading)),
      /会话行白名单缺 leading/],
    ['总侧栏白名单丢 trailing', mutate('surface', (s) => s.replace("  'sidebar.session.row.trailing',\n", '')),
      /总侧栏白名单缺 trailing/],
    ['leading 裸挂无 session 绑定', mutate('workspace', (s) =>
      s.replace(LEADING_CALL, `DesktopSidebarSlotMount({ slotId: '${ROW_SLOTS.leading}' })\n`)),
      /C2|C4/],
    ['leading 丢 archived/blank 让位', mutate('workspace', (s) =>
      s.replace('private sessionRowLeadingSlotReady(session: SessionListItem, archived: boolean): boolean {\n    if (archived || session.blank || session.id.length === 0) { return false; }',
        'private sessionRowLeadingSlotReady(session: SessionListItem, archived: boolean): boolean {\n    if (session.blank || session.id.length === 0) { return false; }')), /C4 leading/],
    ['trailing 丢 blank 让位', mutate('workspace', (s) =>
      s.replace('private sessionRowTrailingSlotReady(session: SessionListItem): boolean {\n    if (session.blank || session.id.length === 0) { return false; }',
        'private sessionRowTrailingSlotReady(session: SessionListItem): boolean {\n    if (session.id.length === 0) { return false; }')), /C4 trailing/],
    ['leading 被悬停门控', mutate('workspace', (s) =>
      s.replace('if (this.hostUrl.length === 0) { return false; }\n    if (!this.sidebarSlotHit(\'sidebar.session.row.leading\'))',
        'if (this.hostUrl.length === 0 || this.hoveredSessionRow !== session.id) { return false; }\n    if (!this.sidebarSlotHit(\'sidebar.session.row.leading\'))')), /C1 leading/],
    ['trailing 外壳 key 丢 sessionId', mutate('workspace', (s) =>
      s.split(TRAILING_KEY).join("'desktopSessionRowTrailingSlot-'")), /C3 trailing/],
    ['action 投影基线丢失', mutate('workspace', (s) =>
      s.replace(ACTION_CALL, '/* action slot mount removed */')), /action 槽投影基线丢失/],
    ['hover 槽行进常驻', mutate('workspace', (s) => {
      const at = s.indexOf(ACTION_CALL);
      return at < 0 ? s : s.slice(0, at) +
        `DesktopSidebarSlotMount({ slotId: '${ROW_SLOTS.hover}' })\n` + s.slice(at);
    }), /C1 hover|C4/],
    ['动作条 gap 回退', mutate('workspace', (s) =>
      s.replace('Row({ space: 12 }) {\n          if (this.sessionRowReveal(session, archived).showQuickRestore)',
        'Row({ space: 4 }) {\n          if (this.sessionRowReveal(session, archived).showQuickRestore)')), /C6 动作条 gap 12/],
    ['时间回退系统色', mutate('workspace', (s) =>
      s.replace(".fontColor($r('app.color.desktop_surface_label_tertiary')).margin({ right: -1 })",
        ".fontColor($r('sys.color.font_secondary'))")), /C6 时间/],
    ['快捷钮缺 margin -4', mutate('workspace', (s) =>
      s.replace("}.key(key + session.id).width(24).height(24).padding(0).borderRadius(4)\n      .margin({ left: -4, right: -4, top: -4, bottom: -4 })",
        "}.key(key + session.id).width(24).height(24).padding(0).borderRadius(4)")), /C6 SessionRowQuickAction/],
    ['标题右距回退为 6', mutate('workspace', (s) =>
      s.replace('}).layoutWeight(1).margin({ left: 6, right: 12 })',
        '}).layoutWeight(1).margin({ right: 6 })')), /C6 标题/],
    ['动作条右补偿缺失', mutate('workspace', (s) =>
      s.replace('.borderRadius(12).padding({ left: Math.min(7, depth) * 12, right: 8 })',
        '.borderRadius(12).padding({ left: Math.min(7, depth) * 12 })')), /C6 行右 padding/],
    ['标题按钮右 padding 重复让位', mutate('workspace', (s) =>
      s.replace('.layoutWeight(1).height(32).padding({ left: 9, right: 0 }).borderRadius(12)',
        '.layoutWeight(1).height(32).padding({ left: 9, right: 8 }).borderRadius(12)')), /C6 行右 padding/]
  ];
  let missed = 0;
  for (const [label, mutated, expect] of arms) {
    const changed = Object.keys(input.files).some((key) => mutated[key] !== input.files[key]);
    if (!changed) {
      console.error(`✗ 自检：变异锚点未命中（${label}）`);
      missed += 1;
      continue;
    }
    if (!judge({ ...mutated, upstream: input.upstream }).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${label}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${arms.length} 个变异体全部判红。`);
}
