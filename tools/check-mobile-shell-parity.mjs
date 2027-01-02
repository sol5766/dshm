#!/usr/bin/env node
/**
 * 移动端双壳一致性门禁（2026-12-09 用户裁决）。
 *
 * ── 纪律 ─────────────────────────────────────────────────────────────────
 * 三端各自改各自的：entry（PC/2in1，原生 PTY）不向移动端同步，移动端也不套用
 * entry 的实现（终端走 UML、权限与系统限制更多）。平板（tablet）与手机（phone）
 * 同属移动端，两端 ArkTS 壳保持一致、互为看齐基准；共性功能三端同步落地。
 *
 * ── 为什么需要 ───────────────────────────────────────────────────────────
 * tablet 与 phone 的 ets 目录不是全目录镜像（tablet 另有后台/PC 侧页面等
 * 平板专属文件），但两者共有的**移动端共享面**必须受控：
 *   · 纯共享文件（两端职责完全相同）必须逐字节一致——只改一侧就是静默漂移，
 *     会出现"手机上能跑、平板上报错"这类只在单一形态复现的问题；
 *   · 已知分叉文件（带形态适配或历史版本差异）必须显式登记，新分叉不被登记
 *     立即判红，防止"共享面"在无人知晓的情况下继续碎裂。
 * 与既有 `check-dual-shell-parity`（entry vs phone 的 7 个纯共享文件）同源互补；
 * 旧 `check-triple-shell-parity`（entry↔tablet 全目录逐字节）已于 2026-12-09 删除。
 *
 * ── 判据 ─────────────────────────────────────────────────────────────────
 * 以 phone 侧（较小壳）的文件集为共享面基准：
 *   1. phone 的每个 ets 文件必须在 PURE_SHARED 或 KNOWN_DIVERGENT 之一，
 *      未登记的新共享文件判红（逼显式归类）；
 *   2. PURE_SHARED 必须在两端都存在且逐字节一致；
 *   3. KNOWN_DIVERGENT 必须在两端都存在（从一端消失=登记过期，判红）。
 * tablet 专属文件（后台保活、PC 侧页面等）不参与比对。
 *
 * Usage: node tools/check-mobile-shell-parity.mjs [--self-test]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const ENDS = ['tablet', 'phone'];

/** 两端职责完全相同、必须逐字节一致的纯共享文件（相对 src/main/ets）。 */
const PURE_SHARED = new Set([
  'agentextability/AgentExtAbility.ets',
  'agentuiextability/AgentUIExtAbility.ets',
  'pages/AgentSessionCard.ets',
  'form/CardState.ets',
  'form/UsageFormAbility.ets',
  'form/pages/UsageCard.ets',               // 2026-12-09 P0-1 令牌化已三端同步
  'insightintents/StartNewSessionImpl.ets',
  'share/ShareReceiverAbility.ets',
  'system/CardMaterial.ets',
  'system/CardStateWatcher.ets',
  'view/AboutPanel.ets',
]);

/**
 * 仅手机端新增的原生移动 UI 文件（2026-12-19 首期范围：手机 + 折叠屏折叠态）。
 * 不属于 tablet ↔ phone 共享面；后续平板接入时再移入共享清单。
 */
const PHONE_ONLY = new Set([
  'mobile/MarkdownView.ets',
  'mobile/MobileControls.ets',
  'mobile/MobileDictation.ets',
  'mobile/MobileHelpers.ets',
  'mobile/MobileHostClient.ets',
  'mobile/MobileModels.ets',
  'mobile/MobileQuestionCard.ets',
  'mobile/MobileSettingsCopy.ets',
  'mobile/MobileShell.ets',
  'mobile/MobileTheme.ets',
  'mobile/MobileWidgets.ets',
  'mobile/WebUiIcon.ets',
]);

/** 已知分叉：带形态适配或历史版本差异，允许两端不同，但必须两端都在。 */
const KNOWN_DIVERGENT = new Set([
  'abilitystage/AppAbilityStage.ets',      // 形态适配
  'entryability/EntryAbility.ets',         // 形态适配 + 数据根接线
  'entrybackupability/EntryBackupAbility.ets',
  'insightintents/QueryTaskStatusImpl.ets', // filesDir 路径按壳写死
  'pages/WebApp.ets',                      // 移动端主壳，形态适配
  'speech/HmsSpeechBridge.ets',            // 语音桥形态适配
  'speech/SystemSpeechRecognizer.ets',
  'system/LegacyStorageMigration.ets',     // 迁移版本不同（tablet=v2 / phone=v1），历史包袱
]);

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && full.endsWith('.ets')) out.push(full);
  }
  return out;
}

function hashOf(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function check(digest = hashOf) {
  const problems = [];
  const dirs = {};
  for (const end of ENDS) {
    dirs[end] = join(ROOT, end, 'src', 'main', 'ets');
    if (!existsSync(dirs[end])) problems.push(`缺少目录：${dirs[end]}`);
  }
  if (problems.length > 0) return problems;

  /* 1) phone 文件集 = 共享面基准：未登记的新共享文件判红。 */
  const phoneFiles = walk(dirs.phone).map((f) => relative(dirs.phone, f).split(sep).join('/'));
  for (const rel of phoneFiles) {
    if (!PURE_SHARED.has(rel) && !KNOWN_DIVERGENT.has(rel) && !PHONE_ONLY.has(rel)) {
      problems.push(`phone 新增共享文件未登记：${rel}（归入纯共享、已知分叉或 PHONE_ONLY 后才能过闸）`);
    }
  }

  /* 2) 纯共享文件：两端都在且逐字节一致。 */
  for (const rel of PURE_SHARED) {
    const tabletFile = join(dirs.tablet, rel);
    const phoneFile = join(dirs.phone, rel);
    if (!existsSync(tabletFile)) { problems.push(`tablet 缺少纯共享文件 ${rel}`); continue; }
    if (!existsSync(phoneFile)) { problems.push(`phone 缺少纯共享文件 ${rel}`); continue; }
    if (digest(tabletFile) !== digest(phoneFile)) {
      problems.push(`${rel} 两端不一致（纯共享文件必须逐字节一致，改一端必须同步另一端）`);
    }
  }

  /* 3) 已知分叉：必须两端都在（单侧消失 = 登记过期）。 */
  for (const rel of KNOWN_DIVERGENT) {
    if (!existsSync(join(dirs.tablet, rel))) problems.push(`tablet 缺少已登记分叉文件 ${rel}（登记过期，请更新本门禁清单）`);
    if (!existsSync(join(dirs.phone, rel))) problems.push(`phone 缺少已登记分叉文件 ${rel}（登记过期，请更新本门禁清单）`);
  }
  for (const rel of PHONE_ONLY) {
    if (!existsSync(join(dirs.phone, rel))) problems.push(`phone 缺少已登记的手机专属文件 ${rel}`);
  }
  return problems;
}

const problems = check();
if (process.argv.includes('--self-test')) {
  // 仅在内存中模拟单侧追加，避免与工作树改动或并行构建相互覆盖。
  const sample = [...PURE_SHARED][0];
  const tabletFile = join(ROOT, 'tablet', 'src', 'main', 'ets', sample);
  const mutated = check(file => file === tabletFile
    ? createHash('sha256').update(readFileSync(file)).update('\n// probe\n').digest('hex')
    : hashOf(file));
  if (!mutated.some(problem => problem.startsWith(sample) && !problems.includes(problem))) {
    console.error('self-test 失败：单侧注入差异后未检出新增漂移');
    process.exit(1);
  }
  console.log('OK：self-test 通过（内存模拟单侧改动，检出新增漂移）');
}

console.log('# 门禁：移动端双壳一致性（tablet ↔ phone，三端各改各的 + 移动端壳看齐）');
if (problems.length === 0) {
  console.log(`PASS 共享面受控：纯共享 ${PURE_SHARED.size} 个逐字节一致；已知分叉 ${KNOWN_DIVERGENT.size} 个登记在案；手机专属原生 UI ${PHONE_ONLY.size} 个；phone 新共享文件必须显式归类。`);
  process.exit(0);
}
console.error(`❌ 移动端双壳漂移（${problems.length} 处）：`);
for (const p of problems) console.error(`   - ${p}`);
process.exit(1);
