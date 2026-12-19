#!/usr/bin/env node
/**
 * 门禁：WebUI 槽位与工厂的**静态接线 + 合成场景**验收（qa-slot-runtime）。
 *
 * 【口径】本工具**不装载真实前端、不跑 ArkWeb、不代表真机像素**。它只做两件事：
 *   ① **静态接线**：文本扫描 ArkUI 挂载点与宿主 `client.js` 的 `apply()` 分派 / 处理函数；
 *   ② **合成场景**：用 `tools/lib/qa-slot-runtime/` 的合成槽位服务与挂载驱动验证语义。
 * 真实 `client.js` 装载 + 真实槽位台账读数另由 `tools/qa-slot-dom-integration.mjs` 覆盖；
 * 任一侧绿都不能替另一侧作"像素 / 真机已验收"的结论。
 *
 * 【为什么单开一条】`check-webui-slot-contract` 只证明"契约自洽 + mode 常量在两侧存在"，
 * `check-native-plugin-surface` 证明"宿主/ArkUI 各自有接线"。两者都挡不住下面五类缺陷：
 *
 *   ① **有 mode 没实际挂载**：常量、解析函数、契约都齐，但没有任何
 *      `DesktopNativePluginSurface({ mode: … })` 文本挂载点；
 *   ② **作用域错**：会话槽注册到 root / 跨会话泄漏，或会话槽的挂载点不传 sessionId；
 *   ③ **空注册遮挡**：插件注册了但渲染为空（或渲染抛错），高优先级登记把原生/原版兜底顶掉，
 *      界面变成空白；
 *   ④ **生命周期残留**：重复挂载、卸载不撤注册/副作用、二次卸载不幂等；
 *   ⑤ **Host 写回失真**：挂载不写回 / 重复写回 / 卸载不复位 / 读快照产生写回。
 *
 * 【判据】
 *   · 每一条契约行同时跑「静态源码事实」与「合成槽位场景」；
 *   · 静态源码事实：ArkUI 的挂载点（含常量别名 / `mode: this.field` / mode 参数透传，
 *     且必须落在 `build()` 可达的构建树内）与宿主的 `apply()` 分派
 *     （if 比较 / switch case / 处理函数映射表 / 数据表成员分派 `pred(mode) !== null`）
 *     与处理函数空壳检测，缺一判红；mode 参数按真实源码追跨方法流（提前返回收窄 /
 *     `this.callee(…, mode, …)` 透传 / 组件回调 prop 接线），不按字面量白名单放行；
 *     独立 Web 组件（自带 ArkWeb 的整域回退面）只在「build 可达 + 真挂 Web +
 *     脚本真把形态注进 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__` + 调用点能证明具体 mode」
 *     四条同时成立时才算挂载，不按组件名放行；形态可以是调用点的 `this.mode`，也可以是
 *     组件写死的已声明 mode 常量（`settings-domain` 这类固定页面）；
 *   · 槽级页面（一页一槽，脚本把**精确槽 id** 注进 `__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__`）
 *     还必须逐 id 有真实调用点：`mode` 存在只代表"有一页挂上了"，不代表 17 个槽都上屏；
 *     工厂行没有 DOM 槽，凭契约 anchor 点名的原生投影视图**真实挂载**作证；
 *   · 合成槽位场景（不是真实 DOM）：完整贡献、空注册、抛错、作用域闸门、三次挂载/卸载、写回形状；
 *   · 未解析的 mode 表达式、结构错误、未登记缺口一律判红（不允许猜 mode 蒙过去）。
 *
 * 【已登记缺口】`tools/lib/qa-slot-runtime/baseline.json` 逐条登记**已复核的真实缺口**
 * （槽位 / mode / 类 / 理由 / 证据 / 下一步）。缺口集合必须与基线**精确相等**：
 * 新增缺口判红，缺口已修复但基线未删也判红（防"基线烂掉变护身符"）。`--strict` 忽略基线。
 *
 * 【用法】
 *   node tools/qa-slot-runtime.mjs                 # 检查（基线内缺口放行并显著列出）
 *   node tools/qa-slot-runtime.mjs --strict        # 连基线缺口一起判红
 *   node tools/qa-slot-runtime.mjs --list-gaps     # 列出全部缺口与证据
 *   node tools/qa-slot-runtime.mjs --json          # 机器可读摘要
 *   node tools/qa-slot-runtime.mjs --report <file> # 写 Markdown 验收报告
 *   node tools/qa-slot-runtime.mjs --print-baseline # 输出当前缺口集合（供人工登记理由）
 *   node tools/qa-slot-runtime.mjs --self-test      # 合成源码 + 合成变异体，必须判红
 *
 * 退出码：0 通过；1 判红；3 前置缺失。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCoreTrees, scanCoreTree } from './lib/webui-slot-surface.mjs';
import { geometryOfCall, parseArkui, parseHost, readFacts } from './lib/qa-slot-runtime/facts.mjs';
import { createSlotService, declarationsOf, RANK } from './lib/qa-slot-runtime/slots.mjs';
import { runRow, gapClassOf } from './lib/qa-slot-runtime/scenarios.mjs';
import { contribution, stockFallback } from './lib/qa-slot-runtime/fixtures.mjs';
import { checkDirectoryOwners } from './lib/qa-slot-runtime/directory-owners.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT = join(ROOT, 'tools', 'lib', 'webui-slot-contract.json');
const BASELINE = join(ROOT, 'tools', 'lib', 'qa-slot-runtime', 'baseline.json');
const SURFACES = new Set(['native', 'webui-fallback', 'host-only']);
const ARGS = new Set(process.argv.slice(2));

/** 契约结构自洽：任何一条不成立都判红，不进入场景。 */
export function validateContract(contract) {
  const errors = [];
  if (contract === null || typeof contract !== 'object') { return ['契约不是对象']; }
  if (contract.schema !== 1) { errors.push(`schema 必须是 1，实际 ${String(contract.schema)}`); }
  const seen = new Set();
  for (const [group, rows] of [['slots', contract.slots], ['factories', contract.factories]]) {
    if (!Array.isArray(rows)) { errors.push(`${group} 不是数组`); continue; }
    for (const row of rows) {
      const id = typeof row?.id === 'string' ? row.id : '';
      if (id.length === 0) { errors.push(`${group} 有条目缺 id`); continue; }
      if (seen.has(id)) { errors.push(`${group} ${id} 重复登记`); }
      seen.add(id);
      if (!SURFACES.has(row.surface)) { errors.push(`${group} ${id} 的 surface 非法：${String(row.surface)}`); continue; }
      if (row.surface === 'native' && (typeof row.mode !== 'string' || row.mode.length === 0)) {
        errors.push(`${group} ${id} 标了 native 却没写 mode`);
      }
      if (row.surface !== 'native' && (typeof row.note !== 'string' || row.note.trim().length < 6)) {
        errors.push(`${group} ${id} 标了 ${row.surface} 却没写清楚理由（note）`);
      }
    }
  }
  return errors;
}

function loadContract() {
  const text = readFileSync(CONTRACT, 'utf8');
  let contract;
  try {
    contract = JSON.parse(text);
  } catch (error) {
    return { error: `契约不是合法 JSON：${error.message}` };
  }
  const errors = validateContract(contract);
  return errors.length > 0 ? { error: errors.join('；'), errors } : { contract };
}

/** 有解包核心树时，以核心声明对账 id 与非空 scope。 */
function reconcileCore(contract) {
  const trees = findCoreTrees(ROOT);
  if (trees.length === 0) {
    return { core: null, gaps: [], warnings: [], declarations: new Map(), errors: [] };
  }
  const scan = scanCoreTree(trees[trees.length - 1]);
  if (scan.slots.length === 0 && scan.factories.length === 0) {
    return {
      core: scan.root,
      gaps: [],
      warnings: [],
      declarations: new Map(),
      errors: [`核心树 ${scan.root} 扫不到任何 SlotMap / SlotFactoryMap（${scan.error ?? '空结果'}），不能据此对账`]
    };
  }
  const gaps = [];
  const warnings = [];
  const declarations = new Map();
  for (const row of [...scan.slots, ...scan.factories]) {
    declarations.set(row.id, { kind: row.kind ?? 'unknown', scope: row.scope ?? '' });
  }
  for (const [group, rows, scanned] of [
    ['slots', contract.slots, scan.slots],
    ['factories', contract.factories, scan.factories]
  ]) {
    const have = new Map(rows.map((row) => [row.id, row]));
    const core = new Map(scanned.map((row) => [row.id, row]));
    for (const id of core.keys()) {
      if (!have.has(id)) { gaps.push({ slot: id, mode: '', class: 'core-slot-missing', detail: `核心 ${group} 有 ${id}，契约没登记`, group }); }
    }
    for (const id of have.keys()) {
      if (!core.has(id)) { gaps.push({ slot: id, mode: '', class: 'core-slot-stale', detail: `契约 ${group} 有 ${id}，当前核心没有`, group }); }
    }
    for (const [id, row] of have) {
      const declared = core.get(id);
      if (declared === undefined) { continue; }
      if (typeof row.kind === 'string' && row.kind.length > 0 &&
        row.kind !== declared.kind && declared.kind !== 'unknown' && declared.kind !== 'alias') {
        gaps.push({ slot: id, mode: row.mode ?? '', class: 'core-kind-mismatch', detail: `contract=${row.kind} core=${declared.kind}`, group });
      }
      const contractScope = typeof row.scope === 'string' ? row.scope : '';
      const coreScope = typeof declared.scope === 'string' ? declared.scope : '';
      if (contractScope.length > 0 && coreScope.length > 0 && contractScope !== coreScope) {
        gaps.push({ slot: id, mode: row.mode ?? '', class: 'scope-mismatch-core', detail: `contract=${contractScope} core=${coreScope}`, group });
      } else if (contractScope.length === 0 && coreScope.length > 0) {
        warnings.push(`${id}：核心声明 scope=${coreScope}，契约留空（未按作用域验收）`);
      }
    }
  }
  return { core: scan.root, gaps, warnings, declarations, errors: [] };
}

const gapKey = (gap) => `${gap.slot}|${gap.mode ?? ''}|${gap.class}`;

const baselineKeyOf = (entry) => `${entry.slot}|${entry.mode}|${entry.class}`;

/**
 * 缺口集合与基线登记精确对账：多一条判过期、少一条判未登记。
 * 纯函数（只吃两组数组），既给门禁跑真实缺口/基线，也给自检跑合成变异体。
 */
export function reconcileBaseline(gaps, entries) {
  const detected = new Set(gaps.map(gapKey));
  const listed = new Set(entries.map(baselineKeyOf));
  return {
    unlisted: gaps.filter((gap) => !listed.has(gapKey(gap))),
    stale: entries.filter((entry) => !detected.has(baselineKeyOf(entry)))
  };
}

function loadBaseline() {
  if (!existsSync(BASELINE)) { return { error: `缺少基线：${BASELINE}（先跑 --print-baseline 人工登记理由）` }; }
  let data;
  try {
    data = JSON.parse(readFileSync(BASELINE, 'utf8'));
  } catch (error) {
    return { error: `基线不是合法 JSON：${error.message}` };
  }
  if (data?.schema !== 1 || !Array.isArray(data.gaps)) { return { error: '基线结构必须是 {schema:1, gaps:[…]}' }; }
  for (const entry of data.gaps) {
    for (const field of ['slot', 'mode', 'class', 'reason', 'evidence', 'next']) {
      if (typeof entry?.[field] !== 'string' || entry[field].trim().length < 4) {
        return { error: `基线条目缺 ${field}：${JSON.stringify(entry)}` };
      }
    }
  }
  return { data };
}

function summarize(rows, gaps, baselineKeys, strict) {
  const bySurface = new Map();
  let checks = 0;
  let failedChecks = 0;
  const unlisted = [];
  const baselined = [];
  for (const row of rows) {
    bySurface.set(row.surface, (bySurface.get(row.surface) ?? 0) + 1);
    checks += row.checks.length;
    for (const check of row.checks) {
      if (check.ok === true) { continue; }
      const covered = !strict && baselineKeys.has(`${row.id}|${row.mode ?? ''}|${gapClassOf(check.id)}`);
      if (!covered) { failedChecks += 1; }
    }
  }
  for (const gap of gaps) {
    if (!strict && baselineKeys.has(gapKey(gap))) { baselined.push(gap); continue; }
    unlisted.push(gap);
  }
  return { bySurface, checks, failedChecks, unlisted, baselined };
}

function printSummary(context, result) {
  const { contract, facts, core, rows, gaps, baseline, strict } = context;
  const baselineKeys = new Set((baseline?.gaps ?? []).map((entry) => `${entry.slot}|${entry.mode}|${entry.class}`));
  const summary = summarize(rows, gaps, baselineKeys, strict);
  const native = rows.filter((row) => row.surface === 'native').length;
  const fallback = rows.filter((row) => row.surface === 'webui-fallback').length;
  const hostOnly = rows.filter((row) => row.surface === 'host-only').length;
  console.log(`qa-slot-runtime：契约 ${contract.slots.length} 槽 + ${contract.factories.length} 工厂` +
    `（native ${native} / webui-fallback ${fallback}${hostOnly > 0 ? ` / host-only ${hostOnly}` : ''}）`);
  console.log(`  静态源码：ArkUI ${facts.arkui.files} 文件 / ${facts.arkui.mountedModes.size} mode 有挂载点；` +
    `宿主 ${facts.host.dispatch.size} 段分派、${facts.host.handlers.size} 个处理函数`);
  const geometry = facts.arkui.geometry;
  if (geometry !== undefined) {
    console.log(`  真实几何：${geometry.componentGeometry.size} 个挂载组件消费宽高；` +
      `无确定尺寸的挂载点 ${geometry.unsizedMounts.length} 个；主面自带几何 ${geometry.runnerConsumesGeometry ? '是' : '否'}`);
    for (const row of geometry.unsizedMounts.slice(0, 8)) {
      console.log(`    · ${row.mode} ${row.domainSlot || '-'} @ ${row.file}:${row.line} 无 width/height/layoutWeight`);
    }
  }
  console.log(`  合成场景：${rows.length} 行 / ${summary.checks} 项检查，失败检查 ${summary.failedChecks} 项`);
  console.log(`  对照核心：${core === null ? '无解包核心（跳过 id/scope 对账，按契约口径）' : core}`);
  const unknownKind = rows.filter((row) => row.kind.length === 0 || row.kind === 'unknown').length;
  if (unknownKind > 0) {
    console.log(`  提示：${unknownKind} 条工厂/槽位契约未写 kind（无核心树时按单值面验收；有核心树时用核心声明补齐）`);
  }
  console.log(`  分类：${[...summary.bySurface.entries()].map(([key, value]) => `${key}=${value}`).join(' ')}`);
  if (summary.baselined.length > 0) {
    console.log(`  ⚠ 已登记缺口 ${summary.baselined.length} 项（基线放行；必须按 next 推进）：`);
    for (const gap of summary.baselined) {
      console.log(`    · ${gap.slot} [${gap.mode || '-'}] ${gap.class} — ${gap.detail}`);
    }
  }
  if (ARGS.has('--list-gaps')) {
    for (const gap of gaps) {
      console.log(`  gap ${gapKey(gap)} — ${gap.detail}`);
    }
  }
  if (result.globalErrors.length > 0) {
    console.error(`❌ 结构/扫描错误 ${result.globalErrors.length} 项：`);
    for (const line of result.globalErrors.slice(0, 40)) { console.error(`  · ${line}`); }
  }
  if (summary.unlisted.length > 0) {
    console.error(`❌ 未登记缺口 ${summary.unlisted.length} 项（新增或基线过期）：`);
    for (const gap of summary.unlisted.slice(0, 40)) {
      console.error(`  · ${gapKey(gap)} — ${gap.detail}`);
    }
  }
  if (result.staleBaseline.length > 0) {
    console.error(`❌ 基线过期 ${result.staleBaseline.length} 项（缺口已修复，请删基线条目）：`);
    for (const entry of result.staleBaseline.slice(0, 40)) {
      console.error(`  · ${entry.slot}|${entry.mode}|${entry.class}`);
    }
  }
  if (result.rowFailures.length > 0) {
    console.error(`❌ 失败检查 ${result.rowFailures.length} 条（前 40）：`);
    for (const line of result.rowFailures.slice(0, 40)) { console.error(`  · ${line}`); }
  }
  if (facts.arkui.unresolved.length > 0 || facts.arkui.errors.length > 0) {
    console.error(`❌ 无法证明挂载的解析项 ${facts.arkui.unresolved.length + facts.arkui.errors.length} 条：`);
    for (const line of [...facts.arkui.unresolved, ...facts.arkui.errors].slice(0, 20)) { console.error(`  · ${line}`); }
  }
  if (facts.arkui.warnings.length > 0) {
    console.log(`  提示：${facts.arkui.warnings.length} 条动态 mode 实参无法静态解析（不据此判绿）：`);
    for (const line of facts.arkui.warnings.slice(0, 10)) { console.log(`    · ${line}`); }
  }
  if (facts.arkui.orphanModes.length > 0) {
    console.log(`  提示：${facts.arkui.orphanModes.length} 个 mode 常量没有任何挂载点：` +
      facts.arkui.orphanModes.map((row) => row.mode).join(' / '));
  }
  if (facts.host.undispatched.length > 0) {
    console.log(`  提示：${facts.host.undispatched.length} 个宿主 mode 没有进 apply() 分派：` +
      facts.host.undispatched.map((row) => row.mode).join(' / '));
  }
  if (result.failed) {
    console.error('❌ qa-slot-runtime 判红');
  } else {
    console.log(`✅ qa-slot-runtime 通过：${rows.length} 行静态接线与合成场景成立（非 DOM / 真机验收）` +
      `${summary.baselined.length > 0 ? `（含 ${summary.baselined.length} 项已登记缺口）` : ''}`);
  }
}

function writeReport(path, context, result) {
  const { contract, facts, rows, gaps, baseline, core } = context;
  const baselineMap = new Map((baseline?.gaps ?? []).map((entry) => [`${entry.slot}|${entry.mode}|${entry.class}`, entry]));
  const lines = [
    `# ${contract.slots.length} 槽 + ${contract.factories.length} 工厂 · 静态接线与合成场景报告（qa-slot-runtime）`,
    '',
    `- 生成时间：${new Date().toISOString()}`,
    `- 契约：${contract.slots.length} 槽 + ${contract.factories.length} 工厂`,
    `- 核心对账：${core === null ? '无解包核心（跳过）' : core}`,
    `- 静态源码：ArkUI ${facts.arkui.mountedModes.size} mode 有挂载点；宿主 ${facts.host.dispatch.size} 段分派`,
    '- 口径：本报告只含静态文本接线与合成槽位场景；真实 client.js 装载见 tools/qa-slot-dom-integration.mjs',
    '',
    '## 逐槽矩阵',
    '',
    '| 槽位 / 工厂 | surface | mode | scope | 检查 | 缺口 |',
    '| --- | --- | --- | --- | --- | --- |'
  ];
  for (const row of rows) {
    const passed = row.checks.filter((check) => check.ok).length;
    const classes = row.gaps.map((gap) => gap.class).join(', ') || '—';
    lines.push(`| ${row.id} | ${row.surface} | ${row.mode || '-'} | ${row.scope || '-'} | ${passed}/${row.checks.length} | ${classes} |`);
  }
  lines.push('', '## 缺口', '',
    '| 槽位 | mode | 类 | 状态 | 说明 |',
    '| --- | --- | --- | --- | --- |');
  for (const gap of gaps) {
    const entry = baselineMap.get(gapKey(gap));
    lines.push(`| ${gap.slot} | ${gap.mode || '-'} | ${gap.class} | ${entry === undefined ? '未登记（红）' : '已登记'} | ${gap.detail.replace(/\|/g, '/')} |`);
  }
  if (gaps.length === 0) { lines.push('| - | - | - | 无 | - |'); }
  const failed = rows.flatMap((row) => row.checks.filter((check) => !check.ok)
    .map((check) => `- ${row.id} [${row.surface}] ${check.id}：${check.detail}`));
  lines.push('', '## 失败检查', '', ...(failed.length === 0 ? ['无'] : failed.slice(0, 200)));
  lines.push('', '## 已登记缺口的推进要求', '');
  for (const entry of baseline?.gaps ?? []) {
    lines.push(`### ${entry.slot} / ${entry.mode} / ${entry.class}`, '', `- 原因：${entry.reason}`, `- 证据：${entry.evidence}`, `- 下一步：${entry.next}`, '');
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${lines.join('\n')}\n`, 'utf8');
  console.log(`报告已写入 ${path}`);
}

/**
 * 槽级 Web 面的**逐 id**挂载核对（纯函数，合成自检直接吃它）。
 *
 * 一页一槽的 Web 面（文档开始脚本把**精确槽 id** 注进页面，例如 `settings-domain` 的
 * 17 个槽共用同一个固定 mode）里，"该 mode 至少有一处真实挂载点"不足以保证每一行上屏：
 * 只要有一处挂上，其余同 mode 的槽就会一起被蒙绿。所以**槽级 mode** 的每一行还必须
 * 有精确到该 id 的挂载事实（`domainSlot` 记账）。只按 mode 存在不放行，也不认白名单。
 *
 * 整域面（`conversation-header` 这类一个 mode 覆盖一整块区域、内部多槽由同一份原版 DOM
 * 渲染）不在槽级集合里，仍按 mode 挂载验收 —— 那里逐 id 拆挂反而是假的。
 *
 * 工厂行没有 DOM 槽位：契约 anchor 里点名的专用原生投影视图（如
 * `DesktopConnectorAccountView.ets`）必须先存在、且**真的在 build() 可达树里被实例化**，
 * 才承认为它的挂载证据；不按行名 / 文件名白名单放行，也不接受"仅 mode 存在"。
 *
 * @param {object[]} rows runRow() 的结果（原地补 check / gap）
 * @param {object[]} mounts facts.arkui.mounts（含 `mode` 与可选 `domainSlot`）
 * @param {Set<string>} slotScopedModes facts.arkui.slotScopedModes
 * @param {{anchors?: Map<string,string>, structNames?: Set<string>, componentUses?: Set<string>}} [context]
 * @returns {object[]} 同一个 rows
 */
export function checkSharedModeMounts(rows, mounts, slotScopedModes, context = {}) {
  const anchors = context.anchors instanceof Map ? context.anchors : new Map();
  const structNames = context.structNames instanceof Set ? context.structNames : new Set();
  const componentUses = context.componentUses instanceof Set ? context.componentUses : new Set();
  /** 契约 anchor 点名的专用原生投影视图（排除共享 Web 面本身），必须真实挂载。 */
  const projectionOf = (id) => {
    const anchor = typeof anchors.get(id) === 'string' ? anchors.get(id) : '';
    for (const hit of anchor.matchAll(/(?:^|[/\\])([A-Z][A-Za-z0-9_]*)\.ets\b/g)) {
      const name = hit[1];
      if (name === 'DesktopNativePluginSurface' || name === 'DesktopSettingsDomainSlot') { continue; }
      if (structNames.has(name) && componentUses.has(name)) { return name; }
    }
    return '';
  };
  for (const row of rows) {
    if (row.surface !== 'native' || typeof row.mode !== 'string' || row.mode.length === 0) { continue; }
    if (!(slotScopedModes instanceof Set) || !slotScopedModes.has(row.mode)) { continue; }
    const exact = mounts.some((mount) => mount.mode === row.mode && mount.domainSlot === row.id);
    const projection = exact || row.group !== 'factories' ? '' : projectionOf(row.id);
    const ok = exact || projection.length > 0;
    const detail = ok ? '' : `mode=${row.mode} 是槽级页面（一页一槽），但没有以精确 id=${row.id} 的` +
      '真实挂载点，也没有契约点名的原生投影视图真实挂载（只按 mode 存在不放行）';
    row.checks.push({ id: 'arkui-mount', ok, detail });
    if (!ok && !row.gaps.some((gap) => gap.class === 'mode-not-mounted')) {
      row.gaps.push({ class: 'mode-not-mounted', mode: row.mode, detail, slot: row.id, group: row.group });
    }
    row.failed = row.checks.filter((check) => check.ok !== true).length;
  }
  return rows;
}

/**
 * 挂载点的**真实几何消费**核对（纯函数，合成自检直接吃它）。
 *
 * "有挂载点" 只证明组件被实例化：若这块 Web 拿不到可布局的几何（0 高 / 无尺寸约束）
 * 内容永远不会上屏。这里在 arkui-mount 之外**另立一条**：
 *   · 挂载点自身给出确定尺寸（修饰链 width/height/layoutWeight 或 slotWidth/slotHeight），或
 *   · 挂载组件所在文件本身消费宽高（.width/.height/onAreaChange/LayoutBuilder），或
 *   · 主共享面（DesktopNativePluginSurface）自带几何消费；
 * 三条都不成立判 `geometry-unsized`；显式 0 高且无其它尺寸判 `geometry-zero`。
 *
 * 未被文本定位到的挂载点（located=false）不判红也不判绿 —— 不拿定位失败当通过。
 * 完全没有挂载的 mode 不在这里记缺口（那是 arkui-mount 的职责），避免同一缺陷记两次。
 *
 * @param {object[]} rows runRow() 的结果（原地补 check / gap）
 * @param {object[]} mounts facts.arkui.mounts（含 geometry）
 * @param {{componentGeometry?: Map<string,boolean>, runnerConsumesGeometry?: boolean}} [options]
 * @returns {object[]} 同一个 rows
 */
export function checkGeometryConsumption(rows, mounts, options = {}) {
  const componentGeometry = options.componentGeometry instanceof Map ? options.componentGeometry : new Map();
  const runner = options.runnerConsumesGeometry === true;
  const byMode = new Map();
  for (const mount of mounts) {
    const list = byMode.get(mount.mode);
    if (list === undefined) { byMode.set(mount.mode, [mount]); } else { list.push(mount); }
  }
  for (const row of rows) {
    if (row.surface !== 'native' || typeof row.mode !== 'string' || row.mode.length === 0) { continue; }
    const all = byMode.get(row.mode);
    if (all === undefined || all.length === 0) { continue; }
    const scoped = all.filter((mount) => (mount.domainSlot ?? '') === row.id);
    // 槽级 mode：只有精确到该 id 的挂载才谈得上几何；没有就交给 arkui-mount 判。
    if (scoped.length === 0 && all.some((mount) => (mount.domainSlot ?? '').length > 0)) { continue; }
    const candidates = scoped.length > 0 ? scoped : all;
    const located = candidates.filter((mount) => mount.geometry?.located === true);
    if (located.length === 0) { continue; }
    const consumes = (mount) => mount.geometry.sized === true
      || componentGeometry.get(mount.geometry.component ?? '') === true
      || (runner && (mount.geometry.component ?? '') === 'DesktopNativePluginSurface');
    const allZero = located.every((mount) => mount.geometry.zero === true && mount.geometry.sized !== true);
    const ok = !allZero && located.some(consumes);
    const zeroOnly = allZero;
    const detail = ok ? '' : zeroOnly
      ? `mode=${row.mode} 的挂载点显式给了 0 宽/高且没有其它尺寸约束，内容永远不布局（` +
        located.map((mount) => `${mount.file}:${mount.line}`).join(', ') + '）'
      : `mode=${row.mode} 的挂载点既没有确定尺寸（width/height/layoutWeight/slotWidth/slotHeight），` +
        '挂载组件文件也找不到任何宽高消费（.width/.height/onAreaChange/LayoutBuilder），' +
        `内容拿不到几何：${located.map((mount) => `${mount.file}:${mount.line}`).join(', ')}`;
    row.checks.push({ id: 'arkui-geometry', ok, detail });
    if (!ok) {
      const cls = zeroOnly ? 'geometry-zero' : 'geometry-unsized';
      if (!row.gaps.some((gap) => gap.class === cls)) {
        row.gaps.push({ class: cls, mode: row.mode, detail, slot: row.id, group: row.group });
      }
    }
    row.failed = row.checks.filter((check) => check.ok !== true).length;
  }
  return rows;
}

function runGate() {
  for (const file of [CONTRACT, BASELINE]) {
    if (!existsSync(file)) { console.error(`❌ 缺少前置：${file}`); return 3; }
  }
  const loaded = loadContract();
  if (loaded.error !== undefined) { console.error(`❌ 契约不成立：${loaded.error}`); return 1; }
  const facts = readFacts();
  if (facts.error !== undefined) { console.error(`❌ ${facts.error}`); return 3; }
  const baseline = loadBaseline();
  if (baseline.error !== undefined) { console.error(`❌ ${baseline.error}`); return 3; }

  const { contract } = loaded;
  const rowsIn = [
    ...contract.slots.map((row) => ({ row, group: 'slots' })),
    ...contract.factories.map((row) => ({ row, group: 'factories' }))
  ];
  const declarations = declarationsOf(rowsIn.map((item) => item.row));
  const coreReconcile = reconcileCore(contract);
  for (const [id, declared] of coreReconcile.declarations) {
    const current = declarations.get(id);
    if (current === undefined) { continue; }
    if (current.kind === '' || current.kind === 'unknown') { current.kind = declared.kind; }
    if (current.scope === '') { current.scope = declared.scope; }
  }
  const rows = rowsIn.map((item) => runRow(item.row, item.group, { facts, declarations }));
  // 逐行补「槽级 mode 的精确 id 挂载」核对：一处 Web 面挂上不算 17 个槽都上屏。
  const anchorById = new Map(
    [...contract.slots, ...contract.factories].map((item) => [item.id, item.anchor ?? ''])
  );
  checkSharedModeMounts(rows, facts.arkui.mounts, facts.arkui.slotScopedModes, {
    anchors: anchorById,
    structNames: facts.arkui.structNames,
    componentUses: facts.arkui.componentUses
  });

  // 逐行补「真实几何消费」核对：有挂载点但拿不到尺寸 = 内容永不上屏。
  checkGeometryConsumption(rows, facts.arkui.mounts, {
    componentGeometry: facts.arkui.geometry?.componentGeometry,
    runnerConsumesGeometry: facts.arkui.geometry?.runnerConsumesGeometry === true
  });

  const gaps = [...rows.flatMap((row) => row.gaps), ...coreReconcile.gaps];
  const baselineEntries = ARGS.has('--strict') ? [] : (baseline.data?.gaps ?? []);
  const baselineKeySet = new Set(baselineEntries.map(baselineKeyOf));
  const reconciled = reconcileBaseline(gaps, baselineEntries);
  const staleBaseline = reconciled.stale;

  const globalErrors = [
    ...facts.arkui.unresolved,
    ...facts.arkui.errors,
    ...coreReconcile.errors
  ];
  const rowFailures = [];
  for (const row of rows) {
    for (const check of row.checks) {
      if (check.ok === true) { continue; }
      const cls = gapClassOf(check.id);
      const covered = !ARGS.has('--strict') &&
        baselineKeySet.has(`${row.id}|${row.mode ?? ''}|${cls}`);
      if (!covered) {
        rowFailures.push(`${row.id} [${row.surface}] ${check.id}：${check.detail}`);
      }
    }
  }
  const unlisted = reconciled.unlisted;
  const failed = globalErrors.length > 0 || rowFailures.length > 0 || unlisted.length > 0 || staleBaseline.length > 0;

  const context = { contract, facts, core: coreReconcile.core, rows, gaps, baseline: baseline.data, strict: ARGS.has('--strict') };
  const result = { globalErrors, rowFailures, staleBaseline, failed, unlisted };

  if (ARGS.has('--print-baseline')) {
    const skeleton = {
      schema: 1,
      reviewedAt: new Date().toISOString().slice(0, 10),
      gaps: gaps.map((gap) => ({
        slot: gap.slot,
        mode: gap.mode ?? '',
        class: gap.class,
        reason: '<人工填写：为什么这是已复核缺口>',
        evidence: gap.detail,
        next: '<人工填写：谁来修、怎么修、何时复核>'
      }))
    };
    console.log(JSON.stringify(skeleton, null, 2));
    return 0;
  }
  if (ARGS.has('--json')) {
    console.log(JSON.stringify({
      contract: { slots: contract.slots.length, factories: contract.factories.length },
      facts: {
        arkuiFiles: facts.arkui.files,
        mountedModes: [...facts.arkui.mountedModes].sort(),
        orphanModes: facts.arkui.orphanModes.map((row) => row.mode),
        hostDispatch: facts.host.dispatch.size,
        hostUndispatched: facts.host.undispatched.map((row) => row.mode)
      },
      rows: rows.length,
      checks: rows.reduce((sum, row) => sum + row.checks.length, 0),
      failedChecks: rowFailures.length,
      matrix: rows.map((row) => ({
        id: row.id,
        group: row.group,
        surface: row.surface,
        mode: row.mode,
        scope: row.scope,
        kind: row.kind,
        passed: row.checks.filter((check) => check.ok).length,
        total: row.checks.length,
        gaps: row.gaps.map((gap) => gap.class)
      })),
      gaps: gaps.map((gap) => ({ ...gap, baselined: baselineKeySet.has(gapKey(gap)) })),
      staleBaseline: staleBaseline.map((entry) => gapKey(entry)),
      globalErrors,
      core: coreReconcile.core,
      failed
    }, null, 2));
    return failed ? 1 : 0;
  }

  printSummary(context, { globalErrors, rowFailures, staleBaseline, failed });
  const reportAt = process.argv.indexOf('--report');
  if (reportAt >= 0 && process.argv[reportAt + 1] !== undefined) {
    writeReport(resolve(process.argv[reportAt + 1]), context, result);
  }
  return failed ? 1 : 0;
}

/* ───────────────────────────── 自检 ───────────────────────────── */

/** 自检用的合成"源码事实"：由两个纯解析器产出，不读真实树。 */
function syntheticFacts(options = {}) {
  const mount = options.excludeMount === true
    ? ''
    : `DesktopNativePluginSurface({ launchUrl: this.url, mode: DESKTOP_NATIVE_PLUGIN_MODE_ALPHA${
      options.mountSession === false ? '' : ', sessionId: this.sessionId'} })`;
  const reads = options.handlerReadsSession === false ? '' : 'const id = readSessionId(); ';
  const handler = options.emptyHandler === true
    ? 'function applyAlphaMode(ctx) {}'
    : `function applyAlphaMode(ctx) { ctx.effect(() => { ${reads}return () => {}; }); }`;
  const dispatch = options.excludeDispatch === true
    ? ''
    : '  if (mode === MODE_ALPHA) { applyAlphaMode(ctx); return; }';
  return {
    arkui: parseArkui([{
      rel: 'synthetic/SyntheticSurface.ets',
      text: [
        "export const DESKTOP_NATIVE_PLUGIN_MODE_ALPHA: string = 'alpha';",
        '@Component',
        'struct Synthetic {',
        '  build() {',
        '    Column() {',
        `      ${mount}`,
        '    }',
        '  }',
        '}'
      ].join('\n')
    }]),
    host: parseHost('synthetic/client.js', [
      "const MODE_ALPHA = 'alpha';",
      handler,
      'function apply(ctx) {',
      '  const mode = readMode();',
      dispatch,
      '}'
    ].join('\n'))
  };
}

function selfTest() {
  const failures = [];
  const expect = (name, condition, detail = '') => {
    if (condition) { console.log(`  ok    ${name}`); return; }
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? `（${detail}）` : ''}`);
  };

  // A. 槽位服务正样本：完整/空/作用域/生命周期/写回。
  {
    const declarations = new Map([['synthetic.slot', { kind: 'list', scope: 'session' }]]);
    const service = createSlotService(declarations);
    const stock = stockFallback(1);
    const plugin = contribution('p', 2);
    const d1 = service.register({ id: 'synthetic.slot', kind: 'list', scopeId: 's1', priority: RANK.extension, render: plugin.render });
    const d2 = service.register({ id: 'synthetic.slot', kind: 'list', scopeId: 's1', priority: RANK.fallback, render: stock.render });
    expect('正样本：策略内贡献可见', service.countNodes('synthetic.slot', 's1') === 3, String(service.countNodes('synthetic.slot', 's1')));
    expect('正样本：跨会话不可见', service.countNodes('synthetic.slot', 's2') === 0);
    const empty = service.register({ id: 'synthetic.slot', kind: 'list', scopeId: 's2', priority: RANK.extension, render: () => [] });
    expect('正样本：空渲染不占赢家', service.entriesOfSlot('synthetic.slot', 's2').length === 0);
    empty(); d1(); d2();
    expect('正样本：dispose 干净', service.liveCount() === 0);
  }

  // B. 场景变异体：全部用合成源码 + 合成槽位，不读真实树。
  //    真实缺口修好、基线删条之后自检仍然成立（不把当前缺口钉进测试）。
  const facts = syntheticFacts();
  const declarations = new Map([['synthetic.slot', { kind: 'single', scope: 'session' }]]);
  const row = { id: 'synthetic.slot', kind: 'single', scope: 'session', mode: 'alpha', surface: 'native' };
  const gapsOf = (options = {}) => runRow(options.row ?? row, 'slots', {
    facts: options.facts ?? facts,
    declarations: options.declarations ?? declarations,
    faults: options.faults ?? {}
  }).gaps.map((gap) => gap.class);

  expect('合成正样本：mode 全接线零缺口', gapsOf().length === 0, gapsOf().join(','));
  expect('变异体：ArkUI 缺真实挂载点被检出',
    gapsOf({ facts: syntheticFacts({ excludeMount: true }) }).includes('mode-not-mounted'));
  expect('变异体：宿主缺 apply() 分派被检出',
    gapsOf({ facts: syntheticFacts({ excludeDispatch: true }) }).includes('mode-not-dispatched'));
  expect('变异体：处理函数空壳被检出',
    gapsOf({ facts: syntheticFacts({ emptyHandler: true }) }).includes('handler-no-effect'));
  expect('变异体：会话挂载缺 sessionId 且处理函数不读会话被检出',
    gapsOf({ facts: syntheticFacts({ mountSession: false, handlerReadsSession: false }) }).includes('scope-unwired'));
  expect('变异体：契约 mode 不存在被检出',
    gapsOf({ row: { ...row, mode: 'no-such-mode' } }).includes('mode-not-dispatched'));

  const missingMode = { ...row };
  delete missingMode.mode;
  expect('变异体：native 行缺 mode 被检出', gapsOf({ row: missingMode }).includes('mode-missing'));

  // 槽位服务 / 挂载驱动变异体（合成声明，与真实树无关）。
  expect('变异体：空注册遮挡被检出',
    gapsOf({ faults: { service: { emptyShadows: true } } }).includes('empty-shadow'));
  expect('变异体：忽略作用域被检出',
    gapsOf({ faults: { service: { ignoreScope: true } } }).includes('scope-error'));
  expect('变异体：dispose 不撤被检出',
    gapsOf({ faults: { service: { staleDispose: true } } }).includes('lifecycle-leak'));
  expect('变异体：重复写回被检出',
    gapsOf({ faults: { mount: { doubleWrite: true } } }).includes('writeback-broken'));
  expect('变异体：卸载不复位被检出',
    gapsOf({ faults: { mount: { noReset: true } } }).includes('writeback-broken'));

  // F. 几何消费变异体：合成挂载记录，不读真树（真实缺口修好后自检仍成立）。
  {
    const gapsOfGeometry = (mounts, options = {}) => {
      const list = [{
        id: 'synthetic.slot', group: 'slots', surface: 'native', mode: 'alpha',
        checks: [], gaps: [], failed: 0
      }];
      checkGeometryConsumption(list, mounts, options);
      return list[0].gaps.map((gap) => gap.class);
    };
    const located = (extra) => ({ mode: 'alpha', domainSlot: '', geometry: { located: true, sized: false, zero: false, component: 'Synthetic', ...extra } });
    expect('几何：有确定尺寸的挂载点零缺口', gapsOfGeometry([located({ sized: true })]).length === 0);
    expect('变异体：挂载点无尺寸且组件不消费宽高被检出',
      gapsOfGeometry([located({})]).includes('geometry-unsized'));
    expect('变异体：挂载组件自己消费宽高即放行',
      gapsOfGeometry([located({})], { componentGeometry: new Map([['Synthetic', true]]) }).length === 0);
    expect('变异体：显式 0 高挂载被检出',
      gapsOfGeometry([located({ zero: true })], { componentGeometry: new Map([['Synthetic', true]]) }).includes('geometry-zero'));
    expect('变异体：主共享面自带几何消费可兜底',
      gapsOfGeometry([located({ component: 'DesktopNativePluginSurface' })], { runnerConsumesGeometry: true }).length === 0);
    expect('几何：定位不到的挂载点不判红也不放绿',
      gapsOfGeometry([{ mode: 'alpha', domainSlot: '', geometry: { located: false, sized: false, zero: false, component: '' } }]).length === 0);
    expect('几何：完全没挂载的 mode 不在这里记缺口',
      gapsOfGeometry([]).length === 0);
    expect('几何：槽级 mode 的其它槽挂载不替本槽作证',
      gapsOfGeometry([{ mode: 'alpha', domainSlot: 'other.slot', geometry: { located: true, sized: false, zero: false, component: 'Bare' } }]).length === 0);
  }

  // G. 几何解析器变异体：修饰链 / slot 尺寸 / 0 高 / 定位失败。
  {
    const parse = (text, line) => geometryOfCall(text, line);
    const keyed = "DesktopNativePluginSurface({ mode: X }).key(this.slotKey('foo')).id('probe')";
    expect('解析器：key/id 后仍检查同一组件的尺寸', parse(keyed + ".width('100%')", 1).sized);
    expect('解析器：key/id 本身没有尺寸，不能借下一组件的尺寸',
      !parse(keyed + "\nColumn().width(100)", 1).sized);
    expect('解析器：key 后高度为 0 仍判零尺寸', parse(keyed + '.height(0)', 1).zero);
    const sized = parse(`struct S { build() { Column() {
      DesktopNativePluginSurface({ launchUrl: this.url, mode: X })
        .width('100%').height('100%')
    } } }`, 2);
    expect('解析器：挂载点 .width/.height 修饰链被认成确定几何', sized.located && sized.sized, JSON.stringify(sized));
    const slot = parse(`struct S { build() { Row() {
      DesktopSettingsDomainSlot({ launchUrl: this.url, domainSlot: 'settings.header', slotHeight: 32 })
    } } }`, 2);
    expect('解析器：slotHeight props 认成确定几何', slot.located && slot.sized, JSON.stringify(slot));
    const zero = parse(`struct S { build() { Column() {
      DesktopNativePluginSurface({ launchUrl: this.url, mode: X }).height(0)
    } } }`, 2);
    expect('解析器：显式 0 高被标成 zero', zero.located && zero.zero && !zero.sized, JSON.stringify(zero));
    const bare = parse(`struct S { build() { Column() {
      DesktopNativePluginSurface({ launchUrl: this.url, mode: X })
    } } }`, 2);
    expect('解析器：无修饰链的挂载点没有确定几何', bare.located && !bare.sized && !bare.zero, JSON.stringify(bare));
    const missing = parse('struct S {}', 99);
    expect('解析器：定位不到的行号 located=false', missing.located === false);
  }

  // C. 无核心树回归：对账结果必须带 declarations 映射（此前 runGate 在此崩溃）。
  {
    const loaded = loadContract();
    if (loaded.error !== undefined) {
      expect('契约可读（核心对账）', false, loaded.error);
    } else {
      const reconciled = reconcileCore(loaded.contract);
      expect('核心对账：无核心树也返回 declarations 映射', reconciled.declarations instanceof Map);
    }
  }

  // E. 纯解析器：合成源码（不依赖真树）。
  {
    const synthetic = parseArkui([
      {
        rel: 'entry/src/main/ets/desktop/SyntheticSurface.ets',
        text: `
          export const DESKTOP_NATIVE_PLUGIN_MODE_ALPHA: string = 'alpha';
          export const DESKTOP_NATIVE_PLUGIN_MODE_BETA: string = 'beta';
          export const DESKTOP_NATIVE_PLUGIN_MODE_GAMMA: string = 'gamma';
          export const DESKTOP_NATIVE_PLUGIN_MODE_ORPHAN: string = 'orphan';
          @Component
          struct Demo {
            @State private shellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
            private openShell(target: string, mode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA): void {
              this.shellMode = mode;
            }
            build() {
              Column() {
                DesktopNativePluginSurface({ launchUrl: this.url, mode: this.shellMode, sessionId: this.sessionId })
                DesktopNativePluginSurface({ launchUrl: this.url, mode: DESKTOP_NATIVE_PLUGIN_MODE_BETA })
              }
            }
            private go(): void {
              this.openShell('x', DESKTOP_NATIVE_PLUGIN_MODE_GAMMA);
            }
          }
        `
      }
    ]);
    expect('解析器：字段 / 直接 / 参数透传三种挂载都能解析',
      synthetic.mountedModes.has('alpha') && synthetic.mountedModes.has('beta') && synthetic.mountedModes.has('gamma'),
      [...synthetic.mountedModes].join(','));
    expect('解析器：只有常量没有挂载点的 mode 进入 orphan',
      synthetic.orphanModes.some((row) => row.mode === 'orphan') && !synthetic.orphanModes.some((row) => row.mode === 'beta'));
    expect('解析器：会话挂载点保留 sessionId 事实',
      synthetic.mounts.some((row) => row.mode === 'alpha' && row.sessionId === true));
  }

  {
    const parsed = parseHost('synthetic/client.js', `
      const MODE_ON = 'on';
      const MODE_OFF = 'off';
      const MODE_EMPTY = 'empty';
      function applyOnMode(ctx) { ctx.effect(() => { const id = readSessionId(); return () => {}; }); }
      function applyEmptyMode(ctx) {}
      function apply(ctx) {
        const mode = readMode();
        if (mode === MODE_ON) { applyOnMode(ctx); return; }
        if (mode === MODE_EMPTY) { applyEmptyMode(ctx); return; }
      }
    `);
    expect('宿主解析：分派与处理函数被识别',
      parsed.dispatch.get('on')?.handler === 'applyOnMode' && parsed.dispatch.get('empty')?.handler === 'applyEmptyMode');
    expect('宿主解析：空壳处理函数被识别', parsed.handlers.get('applyEmptyMode')?.empty === true);
    expect('宿主解析：读会话事实被识别', parsed.handlers.get('applyOnMode')?.readsSessionId === true);
    expect('宿主解析：未分派 mode 被列出', parsed.undispatched.some((row) => row.mode === 'off'));
  }

  // F. 常量别名 / 专用挂载组件 / 构建树可达性 / 误认负样本（全部合成）。
  const MODE_DECLS = {
    rel: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
    text: [
      "export const DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT: string = 'plugin-manager-slot';",
      "export const DESKTOP_NATIVE_PLUGIN_MODE_ALPHA: string = 'alpha';",
      "export const DESKTOP_NATIVE_PLUGIN_MODE_BETA: string = 'beta';",
      "export const DESKTOP_NATIVE_PLUGIN_MODE_RENAMED: string = 'renamed';"
    ].join('\n')
  };
  {
    const parsed = parseArkui([
      MODE_DECLS,
      {
        rel: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
        text: `
          import { DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT, DesktopNativePluginSurface } from './DesktopNativePluginSurface';
          /** 槽位 id 只是字符串常量，不是 mode。 */
          export const DESKTOP_PLUGIN_MANAGER_SLOT_TAB: string = 'plugins.tab';
          /** 挂载形态常量：别名到真正的 mode 常量（跨文件）。 */
          export const DESKTOP_PLUGIN_MANAGER_SLOT_MODE: string = DESKTOP_NATIVE_PLUGIN_MODE_MANAGER_SLOT;
          @Component
          export struct DesktopPluginManagerSlot {
            @Prop slot: string = '';
            @Prop launchUrl: string = '';
            private deadSurface(): void {
              DesktopNativePluginSurface({ launchUrl: this.launchUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_ALPHA })
            }
            build() {
              Column() {
                if (this.slot.length > 0) {
                  DesktopNativePluginSurface({
                    launchUrl: this.launchUrl,
                    mode: DESKTOP_PLUGIN_MANAGER_SLOT_MODE,
                    managerSlot: this.slot,
                    tab: DESKTOP_PLUGIN_MANAGER_SLOT_TAB
                  })
                }
              }
            }
          }
        `
      }
    ]);
    expect('解析器：跨文件常量别名解析为真实 mode', parsed.mountedModes.has('plugin-manager-slot'),
      [...parsed.mountedModes].join(','));
    expect('解析器：非 mode 的槽位常量不被当成挂载', !parsed.mountedModes.has('plugins.tab'));
    expect('解析器：死方法里的挂载点不算真实挂载',
      !parsed.mountedModes.has('alpha') &&
      parsed.unresolved.some((line) => line.includes('DesktopPluginManagerSlot.ets') && line.includes('可达')));
  }

  {
    const parsed = parseArkui([
      MODE_DECLS,
      {
        rel: 'entry/src/main/ets/desktop/IndirectSurface.ets',
        text: `
          import { DESKTOP_NATIVE_PLUGIN_MODE_BETA, DESKTOP_NATIVE_PLUGIN_MODE_RENAMED as SLOT_MODE } from './DesktopNativePluginSurface';
          const SHELL_MODE: string = SLOT_MODE;
          @Component
          struct IndirectSurface {
            @State private shellMode: string = SHELL_MODE;
            @Builder
            private panel(): void {
              DesktopNativePluginSurface({ launchUrl: this.url, mode: DESKTOP_NATIVE_PLUGIN_MODE_BETA })
            }
            build() {
              Column() {
                if (this.open) { this.panel() }
                DesktopNativePluginSurface({ launchUrl: this.url, mode: this.shellMode })
              }
            }
          }
        `
      }
    ]);
    expect('解析器：build() 间接引用的 @Builder 挂载点算真实挂载', parsed.mountedModes.has('beta'),
      [...parsed.mountedModes].join(','));
    expect('解析器：import 重命名别名链可解析为已声明 mode', parsed.mountedModes.has('renamed'));
  }

  {
    const parsed = parseArkui([
      MODE_DECLS,
      {
        rel: 'entry/src/main/ets/desktop/GlobalBuilderSurface.ets',
        text: [
          '@Builder',
          'function GlobalSurfaceMount() {',
          '  DesktopNativePluginSurface({ launchUrl: globalUrl, mode: DESKTOP_NATIVE_PLUGIN_MODE_ALPHA })',
          '}'
        ].join('\n')
      }
    ]);
    expect('解析器：顶层 @Builder 函数是构建根（可跨文件复用）', parsed.mountedModes.has('alpha'),
      [...parsed.mountedModes].join(','));
  }

  {
    const parsed = parseArkui([
      MODE_DECLS,
      {
        rel: 'entry/src/main/ets/desktop/WrongFieldSurface.ets',
        text: `
          const SHELL_TAB: string = 'plugins.tab';
          @Component
          struct WrongFieldSurface {
            @State private shellMode: string = SHELL_TAB;
            build() {
              Column() {
                DesktopNativePluginSurface({ launchUrl: this.url, mode: this.shellMode })
              }
            }
          }
        `
      }
    ]);
    expect('解析器：字段值不是已声明 mode 时不冒充挂载',
      !parsed.mountedModes.has('plugins.tab') && parsed.mountedModes.size === 0,
      [...parsed.mountedModes].join(','));
    expect('解析器：无法解析的字段 mode 进入 unresolved',
      parsed.unresolved.some((line) => line.includes('WrongFieldSurface.ets')));
  }

  // G. 宿主动态分派：反写比较 / switch case / 字面量比较 / 处理函数映射表。
  {
    const parsed = parseHost('synthetic/client.js', `
      const MODE_ON = 'on';
      const MODE_OFF = 'off';
      function applyOnMode(ctx) { ctx.effect(() => { const id = readSessionId(); return () => {}; }); }
      function applyOffMode(ctx) { ctx.effect(() => () => {}); }
      function applyTableMode(ctx) { ctx.effect(() => () => {}); }
      function apply(ctx) {
        const mode = readMode();
        if (MODE_ON === mode) { applyOnMode(ctx); return; }
        switch (mode) {
          case MODE_OFF:
            applyOffMode(ctx);
            return;
          default:
            break;
        }
        if (mode === 'table') { applyTableMode(ctx); return; }
      }
    `);
    expect('宿主解析：反写比较与 switch case 都算分派',
      parsed.dispatch.get('on')?.handler === 'applyOnMode' && parsed.dispatch.get('off')?.handler === 'applyOffMode',
      [...parsed.dispatch.keys()].join(','));
    expect('宿主解析：字面量 mode 比较也被识别', parsed.dispatch.get('table')?.handler === 'applyTableMode');
    expect('宿主解析：switch 分支处理函数非空壳', parsed.handlers.get('applyOffMode')?.empty === false);
  }

  {
    const parsed = parseHost('synthetic/client.js', `
      const MODE_MAP = 'map';
      function applyMapMode(ctx) { ctx.effect(() => () => {}); }
      function apply(ctx) { const mode = readMode(); applyTable(ctx); }
      const APPLY_BY_MODE = { [MODE_MAP]: applyMapMode };
    `);
    expect('宿主解析：处理函数映射表被识别为分派',
      parsed.dispatch.get('map')?.handler === 'applyMapMode', [...parsed.dispatch.keys()].join(','));
    const negative = parseHost('synthetic/client.js', `
      const MODE_MAP = 'map';
      function apply(ctx) { const mode = readMode(); applyTable(ctx); }
      const NOT_HANDLERS = { [MODE_MAP]: 'noop' };
    `);
    expect('宿主解析：非处理函数的映射表不冒充分派', negative.dispatch.size === 0,
      [...negative.dispatch.keys()].join(','));
  }

  {
    // 数据表成员分派：谓词真遍历常量数组、按 `entry.mode === mode` 命中，apply 再按
    // `pred(mode) !== null` 交给 handler —— 这是查表分派，不是 mode 字面量白名单。
    const dispatchSource = (rows, predicateBody, callArg) => `
      const MODE_ALPHA = 'alpha';
      const MODE_BETA = 'beta';
      const MODE_GAMMA = 'gamma';
      const SURFACE_ROWS = [${rows}];
      function surfaceForMode(mode) {${predicateBody}}
      function applySurfaceMode(ctx, mode) { ctx.effect(() => { const id = readSessionId(); return () => {}; }); }
      function apply(ctx) {
        const mode = readMode();
        if (surfaceForMode(mode) !== null) { applySurfaceMode(ctx, ${callArg}); return; }
      }
    `;
    const rows = " { mode: MODE_ALPHA, slot: 'slot.a' }, { mode: MODE_BETA, slot: 'slot.b' } ";
    const predicate = ' for (const entry of SURFACE_ROWS) { if (entry.mode === mode) return entry; } return null; ';
    const table = parseHost('synthetic/client.js', dispatchSource(rows, predicate, 'mode'));
    expect('宿主解析：数据表成员分派（谓词查表 + 单一 handler）被识别',
      table.dispatch.get('alpha')?.handler === 'applySurfaceMode' &&
      table.dispatch.get('beta')?.handler === 'applySurfaceMode' &&
      !table.dispatch.has('gamma'),
      [...table.dispatch.keys()].join(','));

    const noTable = parseHost('synthetic/client.js',
      dispatchSource(rows, ' return null; ', 'mode'));
    expect('变异体：谓词不遍历数据表不算成员分派', noTable.dispatch.size === 0,
      [...noTable.dispatch.keys()].join(','));

    const dropped = parseHost('synthetic/client.js',
      dispatchSource(" { mode: MODE_ALPHA, slot: 'slot.a' } ", predicate, 'mode'));
    expect('变异体：表里删掉某 mode 后它不再被分派',
      dropped.dispatch.has('alpha') && !dropped.dispatch.has('beta'),
      [...dropped.dispatch.keys()].join(','));
  }

  // K. 独立 Web 组件：真实 Web + mode 注入 + 可达调用点才算挂载；任一证据缺失都不放行。
  {
    const REGION_SURFACE = {
      rel: 'entry/src/main/ets/desktop/RegionSurface.ets',
      text: `
        import { DESKTOP_NATIVE_PLUGIN_MODE_ALPHA } from './DesktopNativePluginSurface';
        @Component
        export struct RegionSurface {
          @Prop mode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
          private startScripts(): Array<ScriptItem> {
            const mode: string = JSON.stringify(this.mode);
            const script: string = 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__=' + mode + ';';
            return [{ script: script }];
          }
          build() {
            Column() {
              Web({ src: 'about:blank', controller: this.controller })
                .runJavaScriptOnDocumentStart(this.startScripts())
            }
          }
        }
      `
    };
    const regionUser = (componentName, modeExpr) => ({
      rel: 'entry/src/main/ets/desktop/RegionUser.ets',
      text: `
        @Component
        struct RegionUser {
          @State private shellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
          @Builder
          private layers() {
            ${componentName}({ launchUrl: this.url, mode: ${modeExpr}, sessionId: this.sessionId })
          }
          build() {
            Column() {
              this.layers()
            }
          }
        }
      `
    });

    {
      const parsed = parseArkui([MODE_DECLS, REGION_SURFACE,
        regionUser('RegionSurface', 'DESKTOP_NATIVE_PLUGIN_MODE_ALPHA')]);
      expect('独立 Web：Web 挂载 + mode 注入 + 可达具体 mode 算挂载',
        parsed.mountedModes.has('alpha') &&
        parsed.mounts.some((row) => row.mode === 'alpha' && row.via === 'web-surface' && row.sessionId === true),
        [...parsed.mountedModes].join(','));
    }

    {
      // 只有 Web、脚本不写形态 marker：证明不了向页面注入 mode，不算挂载。
      const noInject = {
        rel: 'entry/src/main/ets/desktop/NoInjectSurface.ets',
        text: `
          @Component
          export struct NoInjectSurface {
            @Prop mode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
            private startScripts(): Array<ScriptItem> {
              return [{ script: 'console.log(1);' }];
            }
            build() {
              Column() {
                Web({ src: 'about:blank', controller: this.controller })
                  .runJavaScriptOnDocumentStart(this.startScripts())
              }
            }
          }
        `
      };
      const parsed = parseArkui([MODE_DECLS, noInject,
        regionUser('NoInjectSurface', 'DESKTOP_NATIVE_PLUGIN_MODE_ALPHA')]);
      expect('独立 Web 负样本：脚本不注入 mode 不算挂载', !parsed.mountedModes.has('alpha'),
        [...parsed.mountedModes].join(','));
    }

    {
      // 注入脚本在，但 Web 不在 build 可达树里（死方法）：没有真实上屏，不算挂载。
      const deadWeb = {
        rel: 'entry/src/main/ets/desktop/DeadWebSurface.ets',
        text: `
          @Component
          export struct DeadWebSurface {
            @Prop mode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
            private startScripts(): Array<ScriptItem> {
              const mode: string = JSON.stringify(this.mode);
              return [{ script: 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__=' + mode + ';' }];
            }
            private dead(): void {
              Web({ src: 'about:blank', controller: this.controller })
            }
            build() {
              Column() { Text('native') }
            }
          }
        `
      };
      const parsed = parseArkui([MODE_DECLS, deadWeb,
        regionUser('DeadWebSurface', 'DESKTOP_NATIVE_PLUGIN_MODE_ALPHA')]);
      expect('独立 Web 负样本：Web 不在 build 可达树不算挂载', !parsed.mountedModes.has('alpha'),
        [...parsed.mountedModes].join(','));
    }

    {
      // 调用点 mode 是动态字段（两个取值）：无法证明具体形态，记 unresolved 而不放行。
      const user = {
        rel: 'entry/src/main/ets/desktop/RegionUser.ets',
        text: `
          @Component
          struct RegionUser {
            @State private shellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
            private pick(): void { this.shellMode = DESKTOP_NATIVE_PLUGIN_MODE_BETA; }
            build() {
              Column() {
                RegionSurface({ launchUrl: this.url, mode: this.shellMode })
              }
            }
          }
        `
      };
      const parsed = parseArkui([MODE_DECLS, REGION_SURFACE, user]);
      expect('独立 Web 负样本：调用点 mode 动态不只按字段值冒充挂载',
        !parsed.mountedModes.has('alpha') && !parsed.mountedModes.has('beta') &&
        parsed.unresolved.some((line) => line.includes('RegionSurface')),
        [...parsed.mountedModes].join(','));
    }

    {
      // 只比较 mode 参数的方法不是挂载透传：不能因为同文件别的方法赋值就把它当挂载。
      const parsed = parseArkui([MODE_DECLS, {
        rel: 'entry/src/main/ets/desktop/CompareOnly.ets',
        text: `
          @Component
          struct CompareOnly {
            @State private shellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
            private known(mode: string): boolean {
              return mode === DESKTOP_NATIVE_PLUGIN_MODE_BETA;
            }
            private openShell(target: string, mode: string): void {
              this.shellMode = mode;
            }
            private probe(row: string): void {
              if (this.known(row)) { this.openShell('x', row); }
            }
            build() {
              Column() {
                DesktopNativePluginSurface({ launchUrl: this.url, mode: this.shellMode })
              }
            }
          }
        `
      }]);
      expect('解析器：只比较 mode 参数的方法不被当成挂载透传',
        !parsed.mountedModes.has('beta') && !parsed.warnings.some((line) => line.includes('的 known ')),
        [...parsed.mountedModes].join(','));
    }
  }

  // M. ArkUI mode 参数跨方法流：提前返回收窄 / 参数透传 / 回调 prop 接线（全部合成）。
  {
    const source = (guard, forwardArgs) => `
      export const DESKTOP_NATIVE_PLUGIN_MODE_ALPHA: string = 'alpha';
      export const DESKTOP_NATIVE_PLUGIN_MODE_BETA: string = 'beta';
      export const DESKTOP_NATIVE_PLUGIN_MODE_GAMMA: string = 'gamma';
      @Component
      struct FlowSurface {
        @State private shellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
        @Builder
        private overlay() {
          DesktopNativePluginSurface({ launchUrl: this.url, mode: this.shellMode, sessionId: this.sessionId })
        }
        private sink(target: string, kind: string, session: string, flag: boolean, id: string,
          mode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA): void {
          this.shellMode = mode;
        }
        private forward(session: string, mode: string, id: string, turn: number): void {
          this.sink('t', 'k', session, false, id, ${forwardArgs});
        }
        callback(session: string, mode: string, id: string, turn: number): void {
          ${guard}
          this.forward(session, mode, id, turn);
        }
        build() {
          Column() {
            if (this.open) { this.overlay() }
          }
        }
      }
    `;
    const guard = 'if (mode !== DESKTOP_NATIVE_PLUGIN_MODE_BETA &&\n            mode !== DESKTOP_NATIVE_PLUGIN_MODE_GAMMA) { return; }';
    const live = parseArkui([{
      rel: 'entry/src/main/ets/desktop/FlowSurface.ets',
      text: source(guard, 'mode')
    }]);
    expect('解析器：提前返回收窄 + 参数透传证明会话 mode 挂载',
      live.mountedModes.has('beta') && live.mountedModes.has('gamma') &&
      live.mounts.some((row) => row.mode === 'beta' && row.sessionId === true),
      [...live.mountedModes].join(','));
    const noGuard = parseArkui([{
      rel: 'entry/src/main/ets/desktop/FlowSurface.ets',
      text: source('', 'mode')
    }]);
    expect('变异体：去掉收窄后动态 mode 不被冒充挂载',
      !noGuard.mountedModes.has('beta') && !noGuard.mountedModes.has('gamma'),
      [...noGuard.mountedModes].join(','));
    const broken = parseArkui([{
      rel: 'entry/src/main/ets/desktop/FlowSurface.ets',
      text: source(guard, 'DESKTOP_NATIVE_PLUGIN_MODE_ALPHA')
    }]);
    expect('变异体：参数透传断链后不按收窄集合放行',
      !broken.mountedModes.has('beta') && !broken.mountedModes.has('gamma'),
      [...broken.mountedModes].join(','));
  }

  {
    // 子组件回调 prop 的精确 mode，经 `Child({ prop: (mode) => this.method(mode, …) })`
    // 真实接线到达父方法；父方法把 mode 写进真正上屏的挂载字段。
    const child = {
      rel: 'entry/src/main/ets/desktop/ChildModeActions.ets',
      text: `
        @Component
        export struct ChildModeActions {
          onPickMode: (mode: string) => void = (_mode: string): void => {};
          build() {
            Column() {
              Button('b').onClick(() => { this.onPickMode(DESKTOP_NATIVE_PLUGIN_MODE_BETA); })
            }
          }
        }
      `
    };
    const parentText = (wire) => `
      @Component
      struct ParentPane {
        @State private shellMode: string = DESKTOP_NATIVE_PLUGIN_MODE_ALPHA;
        private accept(mode: string, extra: number): void {
          this.shellMode = mode;
        }
        build() {
          Column() {
            ChildModeActions({ ${wire} })
            DesktopNativePluginSurface({ launchUrl: this.url, mode: this.shellMode, sessionId: this.sessionId })
          }
        }
      }
    `;
    const parentAt = (wire, rel) => ({ rel, text: parentText(wire) });
    const live = parseArkui([MODE_DECLS, child,
      parentAt('onPickMode: (mode: string): void => this.accept(mode, 0)', 'entry/src/main/ets/desktop/ParentPane.ets')]);
    expect('解析器：子组件回调 prop 的精确 mode 经接线到达父方法挂载',
      live.mountedModes.has('beta'), [...live.mountedModes].join(','));
    const unwired = parseArkui([MODE_DECLS, child,
      parentAt('', 'entry/src/main/ets/desktop/ParentPane.ets')]);
    expect('变异体：回调 prop 没接线时该 mode 不算已挂载',
      !unwired.mountedModes.has('beta'), [...unwired.mountedModes].join(','));
  }

  // L. 槽级 Web 页面：固定 mode + 精确 domainSlot + 可达 pageWeb，才算每个 id 的挂载。
  {
    const SLOT_SURFACE = {
      rel: 'entry/src/main/ets/desktop/DesktopSlotPageSurface.ets',
      text: `
        import { DESKTOP_NATIVE_PLUGIN_MODE_ALPHA } from './DesktopNativePluginSurface';
        export const DESKTOP_SLOT_PAGE_MODE: string = 'alpha';
        @Component
        export struct DesktopSlotPageSurface {
          @Prop @Watch('reload') launchUrl: string = '';
          @Prop domainSlot: string = '';
          private startScripts(): Array<ScriptItem> {
            const mode: string = JSON.stringify(DESKTOP_SLOT_PAGE_MODE);
            const slot: string = JSON.stringify(this.domainSlot);
            return [{ script: 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__=' + mode + ';' +
              'globalThis.__DSHM_NATIVE_PLUGIN_SETTINGS_SLOT__=' + slot + ';' }];
          }
          @Builder
          private pageWeb() {
            Web({ src: 'about:blank', controller: this.controller })
              .runJavaScriptOnDocumentStart(this.startScripts())
          }
          build() {
            Column() {
              if (this.launchUrl.length > 0) { this.pageWeb() }
            }
          }
        }
      `
    };
    const SLOT_USER = {
      rel: 'entry/src/main/ets/desktop/SlotPageUser.ets',
      text: `
        @Component
        struct SlotPageUser {
          @Builder
          private live() {
            DesktopSlotPageSurface({ launchUrl: this.url, domainSlot: 'slot.live' })
          }
          @Builder
          private dead() {
            DesktopSlotPageSurface({ launchUrl: this.url, domainSlot: 'slot.dead' })
          }
          build() {
            Column() { this.live() }
          }
        }
      `
    };
    const parsed = parseArkui([MODE_DECLS, SLOT_SURFACE, SLOT_USER]);
    expect('槽级 Web：固定 mode 由可达 pageWeb 注入才算挂载',
      parsed.mountedModes.has('alpha') &&
      parsed.mounts.some((row) => row.mode === 'alpha' && row.via === 'web-surface' &&
        row.domainSlot === 'slot.live'),
      [...parsed.mountedModes].join(','));
    expect('槽级 Web：精确 domainSlot 常量按槽记账，不可达的槽调用点不算',
      !parsed.mounts.some((row) => row.domainSlot === 'slot.dead') &&
      parsed.slotScopedModes.has('alpha'),
      parsed.mounts.map((row) => `${row.mode}:${row.domainSlot ?? ''}`).join(','));
    expect('槽级 Web：漏写精确 domainSlot 会进 unresolved 而不是静默放行',
      parseArkui([MODE_DECLS, SLOT_SURFACE, {
        rel: 'entry/src/main/ets/desktop/SlotPageNoKey.ets',
        text: `
          @Component
          struct SlotPageNoKey {
            build() { Column() { DesktopSlotPageSurface({ launchUrl: this.url }) } }
          }
        `
      }]).unresolved.some((line) => line.includes('domainSlot')));

    const rowsFor = (ids) => ids.map((id) => ({
      id, mode: 'alpha', surface: 'native', group: 'slots', checks: [], gaps: [], failed: 0
    }));
    {
      const rows = rowsFor(['slot.live', 'slot.dead']);
      checkSharedModeMounts(rows, parsed.mounts, parsed.slotScopedModes);
      expect('槽级 mode：每个 id 有精确挂载才放行',
        rows[0].checks.every((check) => check.ok) && rows[0].gaps.length === 0,
        JSON.stringify(rows[0].gaps));
      expect('槽级 mode：只按 mode 存在不放行',
        rows[1].checks.some((check) => !check.ok) &&
        rows[1].gaps.some((gap) => gap.class === 'mode-not-mounted'));
    }
    {
      const rows = rowsFor(['slot.live']);
      checkSharedModeMounts(rows, [{ mode: 'alpha' }], new Set(['alpha']));
      expect('槽级 mode：裸 mode 挂载（无精确 id）仍判未挂载',
        rows[0].gaps.some((gap) => gap.class === 'mode-not-mounted'));
    }
    {
      // 工厂行：没有 DOM 槽，凭契约 anchor 点名的原生投影视图；必须在可达树里真实挂载。
      const factoryRow = (mounted) => [{
        id: 'connector.account', mode: 'alpha', surface: 'native', group: 'factories',
        checks: [], gaps: [], failed: 0
      }];
      const context = (uses) => ({
        anchors: new Map([['connector.account', 'entry/src/main/ets/desktop/DesktopConnectorAccountView.ets']]),
        structNames: new Set(['DesktopConnectorAccountView']),
        componentUses: uses
      });
      const live = factoryRow();
      checkSharedModeMounts(live, [], new Set(['alpha']),
        context(new Set(['DesktopConnectorAccountView'])));
      expect('槽级 mode：工厂行由真实挂载的原生投影视图作证',
        live[0].checks.every((check) => check.ok));
      const dead = factoryRow();
      checkSharedModeMounts(dead, [], new Set(['alpha']), context(new Set()));
      expect('变异体：投影视图没在可达构建树里挂载不算证据',
        dead[0].gaps.some((gap) => gap.class === 'mode-not-mounted'));

      const viewFile = {
        rel: 'entry/src/main/ets/desktop/DesktopConnectorAccountView.ets',
        text: `@Component export struct DesktopConnectorAccountView {
          build() { Column() { Text('x') } }
        }`
      };
      const deadUser = parseArkui([viewFile, {
        rel: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
        text: `@Component struct DesktopPluginsPane {
          @Builder private dead() { DesktopConnectorAccountView({ account: this.a }) }
          build() { Column() { Text('x') } }
        }`
      }]);
      expect('解析器：投影视图只在死方法里出现不算已挂载',
        deadUser.structNames.has('DesktopConnectorAccountView') &&
        !deadUser.componentUses.has('DesktopConnectorAccountView'));
      const liveUser = parseArkui([viewFile, {
        rel: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
        text: `@Component struct DesktopPluginsPane {
          @Builder private live() { DesktopConnectorAccountView({ account: this.a }) }
          build() { Column() { this.live() } }
        }`
      }]);
      expect('解析器：可达构建树里的投影视图实例化被识别',
        liveUser.componentUses.has('DesktopConnectorAccountView'));
    }
  }


  {
    const base = { schema: 1, slots: [{ id: 'a', kind: 'list', scope: '', surface: 'webui-fallback', note: '原生没有对应区域，只能回退原版壳' }], factories: [] };
    expect('结构：合法契约零错误', validateContract(base).length === 0);
    expect('结构：native 缺 mode 判红', validateContract({
      ...base, slots: [{ id: 'a', kind: 'list', scope: '', surface: 'native', note: '' }]
    }).length > 0);
    expect('结构：重复 id 判红', validateContract({
      ...base, slots: [...base.slots, { ...base.slots[0] }]
    }).length > 0);
  }

  // I. 基线对账（纯函数）：精确覆盖 / 少登记 / 多登记 / mode 漂移。
  {
    const gap = { slot: 'synthetic.slot', mode: 'alpha', class: 'mode-not-mounted', detail: '合成缺口' };
    const entry = {
      slot: 'synthetic.slot', mode: 'alpha', class: 'mode-not-mounted',
      reason: '合成理由', evidence: '合成证据', next: '合成下一步'
    };
    const exact = reconcileBaseline([gap], [entry]);
    expect('基线：精确覆盖时零未登记零过期', exact.unlisted.length === 0 && exact.stale.length === 0);
    const missing = reconcileBaseline([gap], []);
    expect('基线：少登记一条判未登记', missing.unlisted.length === 1 && missing.stale.length === 0);
    const extra = reconcileBaseline([], [entry]);
    expect('基线：多登记一条判过期', extra.unlisted.length === 0 && extra.stale.length === 1);
    const drifted = reconcileBaseline([{ ...gap, mode: 'beta' }], [entry]);
    expect('基线：mode 漂移同时判未登记与过期',
      drifted.unlisted.length === 1 && drifted.stale.length === 1);
  }

  // J. 接线：本工具与 hover 门禁（含自检）必须在 CI workflow 里挂着。
  {
    const gates = join(ROOT, '.github', 'workflows', 'gates.yml');
    if (!existsSync(gates)) {
      expect('CI 接线：gates.yml 存在', false, gates);
    } else {
      const text = readFileSync(gates, 'utf8');
      expect('CI 接线：qa-slot-runtime 门禁', text.includes('node tools/qa-slot-runtime.mjs'));
      expect('CI 接线：qa-slot-runtime 自检', text.includes('node tools/qa-slot-runtime.mjs --self-test'));
      expect('CI 接线：check-hover-policy 门禁', text.includes('node tools/check-hover-policy.mjs'));
      expect('CI 接线：check-hover-policy 自检', text.includes('node tools/check-hover-policy.mjs --self-test'));
    }
  }

  if (failures.length > 0) {
    console.error(`❌ 自检失败 ${failures.length} 项`);
    process.exit(1);
  }
  console.log('自检通过：槽位语义 / 场景变异体 / 解析器（别名·可达性·动态分派） / 独立 Web 与槽级页面（固定 mode·精确 domainSlot·投影） / 核心对账 / 基线 / CI 接线（全部合成，不读真实缺口）');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('qa-slot-runtime.mjs')) {
  await checkDirectoryOwners({ localOnly: ARGS.has('--self-test') });
  if (ARGS.has('--self-test')) {
    selfTest();
  } else {
    process.exitCode = runGate();
  }
}

export { gapKey, loadContract, loadBaseline, reconcileCore };
