#!/usr/bin/env node
/**
 * R199 P1.2 侧栏常驻会话行插件贡献：原版 DOM 事实 + 原生基线 + 后续实现契约（离线源码门禁）。
 *
 * 原版（随包 dsh-client-ui-workspace / rows/Rows.tsx，dist/core/work/dsh-core-<coreVersion>/）：
 *   - `sidebar.session.row.leading` ：行内常驻，位于左侧标记格（`css.slot`，:646-649）；行自带状态点时让位。
 *   - `sidebar.session.row.trailing`：行内常驻，位于相对时间 / 置顶之后（`css.rowResting`，:662-669）；空白行不渲染。
 *   - `sidebar.session.row.hover` ：仅悬停 HoverCard 内（SessionHoverContent :405），触屏无 hover。
 *   - `sidebar.workspaces.session.row.action`：行内动作区（:685），悬停露出；原生当前逐行挂载该槽。
 *
 * 原生基线（本仓）：SessionRow 仅按 hover || 键盘焦点 || 菜单 open 挂载 action 槽；
 * leading / trailing / hover 已在白名单 `DESKTOP_SIDEBAR_SESSION_SLOT_IDS` 登记，但未在原生行内承载。
 * 对应缺口：docs/PARITY-AND-PLUGIN-GAPS.md 第 58 行（P1.2，常驻侧栏插件行内容）。
 *
 * 后续实现必须满足的契约（本门禁在源码层钉住；半成品挂载会被判红）：
 *   C1 leading / trailing 必须行内常驻：不得挂在 hover / 焦点 / 菜单才出现的侧挂卡里；触屏无 hover 也要可见。
 *   C2 每个逐行槽位必须绑定本行真实 sessionId（`data-row-key="session:<id>"`），禁止无绑定取锚点。
 *   C3 行卸载 / 会话切换必须回收 ArkWeb 控制器与监听；key 带 sessionId，切行换实例。
 *   C4 hover 槽保持悬停专属；action 维持现状；可点控件走既有适配器回发，不得点穿整行打开会话。
 *   C5 几何：leading 占左侧标记格，trailing 占行尾；贡献宽度由实测决定，0 高不占位。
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

  // B. 原生基线：SessionRow 建造块只挂载 action 槽；leading / trailing / hover 尚未行内承载。
  //    （将来落地常驻承载时，须把本条基线断言换成 C1..C5 契约断言：绑定 sessionId、非 hover 门控、卸载回收。）
  const rowBuilder = sliceBuilder(workspace, 'private SessionRow(', '@Builder');
  if (!rowBuilder) {
    problems.push('✗ DesktopWorkspace 未定位到 SessionRow 建造块');
  } else {
    if (!rowBuilder.includes('this.SidebarRowSlotProjection(session.id, 56)')) {
      problems.push('✗ SessionRow 动作槽投影基线丢失（action 槽应逐行挂载）');
    }
    for (const slotId of [ROW_SLOTS.leading, ROW_SLOTS.trailing, ROW_SLOTS.hover]) {
      if (rowBuilder.includes(slotId)) {
        problems.push(`✗ SessionRow 直接引用 ${slotId}：在未满足 C1..C5 契约（常驻 / 绑定 / 回收 / 几何）前不得半成品挂载`);
      }
    }
    // C2 基线：既有 action 投影必须带 sessionId 绑定，禁止无锚点取槽。
    const projection = sliceBuilder(workspace, 'private SidebarRowSlotProjection(', '}');
    if (!projection.includes('slotSessionId: sessionId') || !projection.includes('sessionId.length > 0')) {
      problems.push('✗ SidebarRowSlotProjection 未绑定本行真实 sessionId（契约 C2）');
    }
  }

  // C. 原版事实臂：随包 Rows.tsx 在位时核对常驻 / 悬停 / 动作归属；核心树缺失则跳过。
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
console.log('PASS 侧栏常驻会话行契约：白名单 / 原生基线 / 原版归属一致（R199 P1.2）' +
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
    ['SessionRow 半成品挂载 leading', mutate('workspace', (s) => {
      const at = s.indexOf('this.SidebarRowSlotProjection(session.id, 56)');
      return at < 0 ? s : s.slice(0, at) +
        "DesktopSidebarSlotMount({ slotId: 'sidebar.session.row.leading' })\n" + s.slice(at);
    }), /SessionRow 直接引用 sidebar\.session\.row\.leading/],
    ['动作槽投影丢 sessionId 绑定', mutate('workspace', (s) =>
      s.replace('slotSessionId: sessionId,', "slotSessionId: '',")), /SidebarRowSlotProjection 未绑定/],
    ['动作槽行内挂载基线丢失', mutate('workspace', (s) =>
      s.replace('this.SidebarRowSlotProjection(session.id, 56)', '/* action slot mount removed */')),
      /动作槽投影基线丢失/]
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
