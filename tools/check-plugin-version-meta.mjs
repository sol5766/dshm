#!/usr/bin/env node
/**
 * 门禁：插件版本扫描字段 / 发布与不可安装原因渲染 / info·success 10% tint 令牌。
 *
 * 背景（第 7 轮任务 3）：
 *   · WebUI `dsh-client-ui-plugin-manager/src/client/versions.tsx` 消费的
 *     `PluginVersion` 字段不止 `version/prerelease/deprecated`：还包含
 *     `publishedAt`（本地日期 `YYYY-MM-DD`）、`tags`（dist-tags）、`bundle`（未声明组合包不可安装）、
 *     `incompatible`（`requirements` peers map + `runtimeVersion`），以及 listed 结果上的 `attempts`
 *     （`attempts.length > 1` 时显示 fallback 标签 + `fallbackHint` tooltip）。
 *     Host 真源：`dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/dsh-plugin-manager/src/types.ts`
 *     (`PluginVersionList` / `PluginVersion` / `PluginVersionIncompatible`) 与 `src/versions.ts`。
 *   · WebUI `Tag.module.css:32-41` 与 `PluginManagerPage.module.css:2023-2031`：info 底 =
 *     state-business-primary 10% tint，success 底 = state-success-primary 10% tint，warning = 12% tint。
 *     原生新增 `desktop_state_business_background` / `desktop_state_success_background`（base+dark）
 *     并替换 workspace_selection / 透明叠加近似。
 *
 * 断言分五组：扫描模型与解析 / 版本行与摘要渲染 / 维护与市场详情 tint / 令牌取值 / 旧资源键保留。
 * 退出码：0 通过；1 判红；3 前置文件缺失。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  scan: 'entry/src/main/ets/desktop/DesktopPluginVersionScan.ets',
  pane: 'entry/src/main/ets/desktop/DesktopPluginsPane.ets',
  dialog: 'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets',
  detail: 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  detailRes: 'entry/src/main/resources/base/element/desktop_plugin_market_detail.json'
};

function block(text, anchor) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  const start = text.indexOf('{', at + anchor.length - 1);
  if (start < 0) { return ''; }
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return text.slice(start);
}

function hasAll(text, needles) {
  return needles.every((needle) => text.includes(needle));
}

function windowFrom(text, anchor, length) {
  const at = text.indexOf(anchor);
  return at < 0 ? '' : text.slice(at, at + anchor.length + length);
}

function colorMap(jsonText, problems, label) {
  const map = new Map();
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (!row || typeof row.name !== 'string' || typeof row.value !== 'string') { continue; }
    if (map.has(row.name)) { problems.push(`✗ ${label} 中 ${row.name} 重复定义`); }
    map.set(row.name, row.value.toUpperCase());
  }
  return map;
}

function stringNames(jsonText, problems, label) {
  const names = new Set();
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return names;
  }
  for (const row of parsed?.string ?? []) {
    if (row && typeof row.name === 'string') { names.add(row.name); }
  }
  return names;
}

export function judge(sources) {
  const problems = [];
  const scan = sources.scan;
  const pane = sources.pane;
  const dialog = sources.dialog;
  const detail = sources.detail;

  // ── 1) 扫描模型与解析 ───────────────────────────────────────────────────────
  if (!hasAll(scan, [
    'export interface DesktopPluginVersionRequirement',
    'export interface DesktopPluginVersionIncompatible',
    'publishedAt?: string;',
    'tags: string[];',
    'bundle: boolean;',
    'incompatible?: DesktopPluginVersionIncompatible;',
    'getRecord, getString',
    "getString(data, 'publishedAt')",
    'tags: versionTags(data)',
    "getBoolean(data, 'bundle') === true",
    'incompatible: versionIncompatible(data)',
    'for (const name of Object.keys(peers))',
    'getString(peers, name)',
    "getString(field, 'runtimeVersion')",
    "attempts: registryAttempts(value) };",
    // 旧行为保持
    "getString(value, 'installed') !== target.version",
    "if (!recommended && entry.installable && entry.deprecated === undefined && !entry.prerelease) {",
    "failure.problem = getString(value, 'problem');",
    'failure.attempts = registryAttempts(value);'
  ])) {
    problems.push('✗ DesktopPluginVersionScan：版本字段扩展 / listed attempts / 旧推荐与拒绝逻辑缺失');
  }

  // ── 2) 版本行与摘要渲染 ─────────────────────────────────────────────────────
  if (!pane.includes('private publishedDate(value: string | undefined): string {')) {
    problems.push('✗ DesktopPluginsPane：缺少 publishedDate 本地日期格式化');
  } else {
    const date = block(pane, 'private publishedDate(value: string | undefined): string {');
    if (!hasAll(date, ['new Date(value)', 'Number.isNaN(day.getTime())', 'day.getFullYear()',
      'day.getMonth() + 1', 'day.getDate()']) || date.includes('getUTC')) {
      problems.push('✗ DesktopPluginsPane：publishedDate 必须按本地日历 YYYY-MM-DD（对齐 WebUI publishedDate），不得用 UTC');
    }
  }
  if (!hasAll(pane, [
    "private versionPeers(incompatible: DesktopPluginVersionIncompatible): string {",
    'item.name + \' \' + item.range',
    "private versionIncompatibleNote(version: DesktopPluginVersionEntry): ResourceStr {",
    "$r('app.string.desktop_plugin_market_detail_compatibility', peers, incompatible.runtimeVersion)",
    "desktop_plugin_bundle_error_not_bundle",
    "private versionNote(version: DesktopPluginVersionEntry): ResourceStr {",
    'this.versionNoteWarn(version) ?',
    "desktopPluginListedVersionDate-",
    "desktopPluginVersionTag-",
    "desktopPluginVersionNote-",
    'private versionSummaryBlocked(): DesktopPluginVersionEntry | undefined {',
    'private versionSummaryTitle(): ResourceStr {',
    "desktop_plugin_market_fact_published",
    "desktop_plugin_versions_fallback_hint",
    'bindPopup(this.versionFallbackHintOpen'
  ])) {
    problems.push('✗ DesktopPluginsPane：发布日期 / 标签 / 不可安装原因 / 受阻摘要 / fallback 提示渲染缺失');
  }
  const note = block(pane, 'private versionNote(version: DesktopPluginVersionEntry): ResourceStr {');
  const incompatibleAt = note.indexOf('if (version.incompatible !== undefined)');
  const bundleAt = note.indexOf('if (!version.bundle)');
  const deprecatedAt = note.indexOf('if (version.deprecated !== undefined)');
  if (incompatibleAt < 0 || bundleAt < 0 || deprecatedAt < 0 ||
    !(incompatibleAt < bundleAt && bundleAt < deprecatedAt)) {
    problems.push('✗ DesktopPluginsPane：versionNote 优先级必须是 incompatible → not-bundle → deprecated（WebUI versions.tsx）');
  }
  if (!note.includes('desktop_plugin_bundle_error_not_bundle')) {
    problems.push('✗ DesktopPluginsPane：versionNote 的未声明组合包原因必须取 desktop_plugin_bundle_error_not_bundle');
  }
  if (!pane.includes("this.VersionPill($r('app.string.desktop_plugin_versions_deprecated_tag'), false, true)")) {
    problems.push('✗ DesktopPluginsPane：弃用药丸必须固定用「已弃用」标签（弃用说明在 versionNote）');
  }
  if (pane.includes("this.VersionPill(version.deprecated ||")) {
    problems.push('✗ DesktopPluginsPane：弃用药丸不得再把 deprecated 长文案塞进标签');
  }

  // 版本摘要图标：info/success/warn tint（不再 workspace_selection / approval_warning_background）。
  const summary = block(pane, 'private VersionSummary() {');
  if (!summary.includes("$r('app.color.desktop_state_business_background')") ||
    !summary.includes("$r('app.color.desktop_state_success_background')") ||
    !summary.includes("$r('app.color.desktop_surface_warn_tint')") ||
    summary.includes('workspace_selection') || summary.includes('desktop_approval_warning_background')) {
    problems.push('✗ DesktopPluginsPane：VersionSummary 图标底必须走 info/success 10% tint 与 warn 12% tint 令牌');
  }
  if (!pane.includes("private VersionPill(label: ResourceStr, outlined: boolean, warn: boolean) {")) {
    problems.push('✗ DesktopPluginsPane：VersionPill 被改写');
  }
  const pill = block(pane, 'private VersionPill(label: ResourceStr, outlined: boolean, warn: boolean) {');
  if (!pill.includes("warn ? $r('app.color.desktop_surface_warn_tint')")) {
    problems.push('✗ DesktopPluginsPane：VersionPill warn 底必须是 12% tint（desktop_surface_warn_tint）');
  }
  // 卡片/详情标题 info 标签：10% tint 底 + business 主色。
  const cardTag = block(pane, 'private CardTag(label: Resource, color: Resource, info: boolean) {');
  if (!cardTag.includes("info ? $r('app.color.desktop_state_business_background')")) {
    problems.push('✗ DesktopPluginsPane：CardTag info 档必须用 desktop_state_business_background');
  }
  const badge = windowFrom(pane, "$r('app.string.desktop_plugin_updates_badge')", 450);
  if (badge.includes('workspace_selection') || !badge.includes('desktop_state_business_background')) {
    problems.push('✗ DesktopPluginsPane：卡片「可更新」标签底必须用 desktop_state_business_background');
  }
  const detailBeta = windowFrom(pane, "key('desktopPluginDetailBeta')", 300);
  const detailUpdate = windowFrom(pane, "key('desktopPluginDetailAvailableUpdate')", 300);
  if (!detailBeta.includes('desktop_state_business_background') ||
    !detailUpdate.includes('desktop_state_business_background')) {
    problems.push('✗ DesktopPluginsPane：详情标题行 beta / 可更新标签必须用 info 10% tint');
  }

  // ── 3) 维护弹层与市场详情 tint ──────────────────────────────────────────────
  const tone = block(dialog, 'private toneBackground(tone: MaintenanceTone): Resource {');
  if (!hasAll(tone, [
    "desktop_state_error_background",
    "tone === 'warn') { return $r('app.color.desktop_surface_warn_tint'); }",
    "tone === 'info') { return $r('app.color.desktop_state_business_background'); }",
    "tone === 'success') { return $r('app.color.desktop_state_success_background'); }"
  ])) {
    problems.push('✗ DesktopPluginMaintenanceDialog：toneBackground 未按 info/success/warn 语义 tint 令牌取值');
  }
  const steps = block(dialog, 'private UpdateSteps() {');
  if (!steps.includes('desktop_state_success_background') || steps.includes('workspace_selection')) {
    problems.push('✗ DesktopPluginMaintenanceDialog：更新步骤 done 圆点底必须用 desktop_state_success_background');
  }
  const versionTag = block(detail, 'private VersionTag(label: Resource, tone: string) {');
  if (!hasAll(versionTag, [
    "tone === 'info' ? $r('app.color.desktop_state_business_background')",
    "tone === 'success' ? $r('app.color.desktop_state_success_background')",
    "tone === 'warning' ? $r('app.color.desktop_surface_warn_tint')",
    "tone === 'info' ? $r('app.color.desktop_state_business_primary')",
    "tone === 'success' ? $r('app.color.desktop_state_success_primary')",
    "tone === 'warning' ? $r('app.color.desktop_state_warn_primary')"
  ]) || versionTag.includes('.opacity(')) {
    problems.push('✗ DesktopPluginMarketDetail：VersionTag 底必须直接取 tint 令牌（不得再用主色 + opacity 近似）');
  }

  // ── 4) 令牌取值（base / dark 同名同在不同值） ───────────────────────────────
  const base = colorMap(sources.baseColor, problems, FILES.baseColor);
  const dark = colorMap(sources.darkColor, problems, FILES.darkColor);
  const tokens = [
    ['desktop_state_business_background', '#1A4176E6', '#1A7AAAFF'],
    ['desktop_state_success_background', '#1A22C55E', '#1A22C55E']
  ];
  for (const [name, baseWant, darkWant] of tokens) {
    if (base.get(name) !== baseWant) {
      problems.push(`✗ base ${name} 期望 ${baseWant}，实际 ${base.get(name) ?? '缺失'}`);
    }
    if (dark.get(name) !== darkWant) {
      problems.push(`✗ dark ${name} 期望 ${darkWant}，实际 ${dark.get(name) ?? '缺失'}`);
    }
  }

  // ── 5) 旧资源键保留（清理未授权时不得破坏现有展示） ─────────────────────────
  const detailRes = stringNames(sources.detailRes, problems, FILES.detailRes);
  for (const key of ['desktop_plugin_market_detail_back', 'desktop_plugin_market_detail_host_unavailable',
    'desktop_plugin_market_detail_versions', 'desktop_plugin_market_detail_exempted',
    'desktop_plugin_market_detail_incompatible', 'desktop_plugin_market_detail_compatibility',
    'desktop_plugin_market_detail_package', 'desktop_plugin_market_detail_registry',
    'desktop_plugin_market_detail_repository', 'desktop_plugin_market_detail_commit',
    'desktop_plugin_market_detail_directory', 'desktop_plugin_market_detail_author',
    'desktop_plugin_market_detail_homepage']) {
    if (!detailRes.has(key)) { problems.push(`✗ desktop_plugin_market_detail.json 缺少仍被引用的旧键 ${key}`); }
  }
  return problems;
}

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

function loadAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) { out[key] = read(rel); }
  return out;
}

for (const [label, rel] of Object.entries(FILES)) {
  if (!existsSync(join(ROOT, rel))) {
    console.error(`缺少前置文件：${label} -> ${rel}`);
    process.exit(3);
  }
}

const sources = loadAll();
const problems = judge(sources);

if (process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    for (const p of problems) console.error('  ' + p);
    console.error('自检中止：干净工作树先判红。');
    process.exit(1);
  }
  const mutations = [
    ['扫描模型丢 publishedAt', 'scan', (t) => t.replace('publishedAt?: string;', '')],
    ['扫描模型丢 tags', 'scan', (t) => t.replace('tags: string[];', '')],
    ['listed 结果丢 attempts', 'scan', (t) => t.replace("reason: '', attempts: registryAttempts(value) };", "reason: '' };")],
    ['推荐逻辑丢预发布排除', 'scan', (t) => t.replace('entry.deprecated === undefined && !entry.prerelease', 'entry.deprecated === undefined')],
    ['发布日期改用 UTC', 'pane', (t) => t.replace('day.getFullYear()', 'day.getUTCFullYear()')],
    ['弃用标签回退长文案', 'pane', (t) => t.replace(
      "this.VersionPill($r('app.string.desktop_plugin_versions_deprecated_tag'), false, true)",
      "this.VersionPill(version.deprecated || $r('app.string.desktop_plugin_versions_deprecated_tag'), false, true)")],
    ['不可安装原因丢 not-bundle', 'pane', (t) => t.replace(
      "if (!version.bundle) { return $r('app.string.desktop_plugin_bundle_error_not_bundle'); }",
      "if (!version.bundle) { return $r('app.string.desktop_plugin_maintenance_incompatible'); }")],
    ['摘要图标底回 workspace_selection', 'pane', (t) => t.replace(
      "}.width(32).height(32).borderRadius(Radius.PILL).backgroundColor(this.recommendedVersion ?\n          $r('app.color.desktop_state_business_background')",
      "}.width(32).height(32).borderRadius(Radius.PILL).backgroundColor(this.recommendedVersion ?\n          $r('app.color.workspace_selection')")],
    ['摘要图标丢 success tint', 'pane', (t) => t.replace("$r('app.color.desktop_state_success_background') : $r('app.color.desktop_surface_warn_tint')",
      "$r('app.color.workspace_selection') : $r('app.color.desktop_surface_warn_tint')")],
    ['市场详情 VersionTag 回退 opacity', 'detail', (t) => t.replace(
      "tone === 'warning' ? $r('app.color.desktop_surface_warn_tint') : $r('app.color.composer_selector_fill'))",
      "tone === 'warning' ? $r('app.color.desktop_state_warn_primary') : $r('app.color.composer_selector_fill'))\n        .opacity(0.1)")],
    ['维护弹层 warn 底回 approval', 'dialog', (t) => t.replace(
      "if (tone === 'warn') { return $r('app.color.desktop_surface_warn_tint'); }",
      "if (tone === 'warn') { return $r('app.color.desktop_approval_warning_background'); }")],
    ['维护弹层成功底丢 tint', 'dialog', (t) => t.replace(
      "if (tone === 'success') { return $r('app.color.desktop_state_success_background'); }", '')],
    ['base business tint 错值', 'baseColor', (t) => t.replace('"#1A4176E6"', '"#1A4176E7"')],
    ['dark success tint 缺失', 'darkColor', (t) => t.replace(/\s*\{\s*"name": "desktop_state_success_background",\s*"value": "#1A22C55E"\s*\},?/, '')],
    ['旧资源键被删', 'detailRes', (t) => t.replace('desktop_plugin_market_detail_exempted', 'desktop_plugin_market_detail_exempted_gone')]
  ];
  let missed = 0;
  for (const [name, key, mutate] of mutations) {
    const changed = mutate(sources[key]);
    if (changed === sources[key]) {
      console.error(`✗ 自检：变异锚点未命中（${name}）`);
      missed += 1;
      continue;
    }
    const mutated = { ...sources, [key]: changed };
    if (judge(mutated).length === 0) {
      console.error(`✗ 自检：变异体未判红（${name}）`);
      missed += 1;
    }
  }
  if (missed > 0) { process.exit(1); }
  console.log(`插件版本字段 / tint 门禁 self-test 通过（${mutations.length} 个变异体均判红）。`);
  process.exit(0);
}

if (problems.length > 0) {
  for (const p of problems) { console.error('  ' + p); }
  console.error(`插件版本字段 / tint 门禁失败（${problems.length} 项）。`);
  process.exit(1);
}
console.log('插件版本字段 / tint 门禁通过：publishedAt·tags·bundle·incompatible·attempts / 版本行与摘要 / 10% info·success tint / 旧资源键保留。');