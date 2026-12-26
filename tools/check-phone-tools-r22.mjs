#!/usr/bin/env node
/**
 * R22-4 门禁：手机工具链与玻璃诊断判据回归保护（不改权限面/资源/应用源码）。
 *
 * 钉住四件事：
 *   Q  QA identity：`tools/qa-identity/apply.mjs` 的 FILES 必须覆盖
 *      AppScope/app.json5、build-profile.json5 与 entry/phone/tablet 三壳的
 *      agent_config.json / shortcuts_config.json（共 8 个 profile/身份文件）；
 *      不得越界到应用源码/模块清单；README 说明八文件；在隔离临时目录真实执行
 *      apply→restore，逐字节验证替换范围、manifest 备份与回滚。
 *      R23-12：根目录 `build-profile.json5` 被 `.gitignore:74` 忽略、不入库，
 *      干净检出/CI 不存在；QA 沙箱夹具改从**已提交**的
 *      `build-profile.portable.json5`（次选 `tools/build-profile.template.json5`）
 *      取源，不再硬读本机生成文件（旧实现会在干净检出 ENOENT rc=1）。
 *   G  玻璃诊断：`check-phone-glass-diagnostics.mjs` 只按实际桥暴露面判
 *      （PLUGIN_COMPAT_JS 能力表文本不算暴露，三壳同表被 plugin-compat 锁定），
 *      新判据对真实暴露（methodList / bridges 实现 / 调用路径）仍判红。
 *   L  phone 六语 CJK 扩展：非 ja 六语全量不得含中文/全角；ja_JP 除三个品牌键外
 *      不得照抄 base 中文原文。
 *   H/R hostruntime base↔en_US 键集/空值/占位对齐（含 1 条已登记占位差异例外）；
 *      过时的 `PERM_DRIFT_ALLOW` 项 `perm_read_pasteboard_reason`（及 vibrate）已三壳
 *      一致，共享 perm 漂移只剩 9 条桌面专属键。
 *
 * 用法：
 *   node tools/check-phone-tools-r22.mjs
 *   node tools/check-phone-tools-r22.mjs --self-test
 * 退出码：0 通过；1 主跑判红；3 自检失败。需要 Node 22+。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { check as checkGlass, judgeGlassBridgeExposure } from './check-phone-glass-diagnostics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FROM = 'com.dshm.dshclient';
/** R63-1：apply.mjs 不再有硬编码默认 TO；QA 沙箱必须显式传唯一 bundle，这里用隔离夹具名。 */
const QA_BUNDLE = 'com.example.qa';
const SHELLS = ['entry', 'phone', 'tablet'];
const BUILD_PROFILE_REL = 'build-profile.json5';
/**
 * 已提交的 build-profile 模板源（按优先级）。根 `build-profile.json5` 含本机签名口令，
 * 被 `.gitignore:74` 忽略；干净检出/CI 只能用仓库内的模板源构造 QA 夹具。
 */
const BUILD_PROFILE_COMMITTED_SOURCES = [
  'build-profile.portable.json5',
  'tools/build-profile.template.json5'
];
const EXPECTED_QA_FILES = [
  'AppScope/app.json5',
  BUILD_PROFILE_REL,
  ...SHELLS.flatMap((shell) => [
    `${shell}/src/main/resources/base/profile/agent_config.json`,
    `${shell}/src/main/resources/base/profile/shortcuts_config.json`
  ])
];
const PHONE_LOCALES = ['ja_JP', 'de_DE', 'fr_FR', 'es_ES', 'ru_RU', 'pt_PT'];
const NON_JA_LOCALES = PHONE_LOCALES.filter((l) => l !== 'ja_JP');
const JA_BRAND_KEYS = new Set(['module_desc', 'EntryAbility_desc', 'EntryAbility_label']);
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
const FULLWIDTH = /[\u3000-\u303f\uff00-\uffef]/;
// 对应 entry 独有的 CONTROL_DEVICE、ACCESS_USER_FULL_DISK、CUSTOM_SCREEN_CAPTURE，
// 以及 permission-surface.mjs 中 entryOnlyDevDebug 的 ALLOW_USE_BM / LOCAL_DEBUG_OTHER_APPS
//（R248-19：仅 entry/2in1 声明，tablet/phone 出现即判红）。
const ENTRY_ONLY_PERM = new Set([
  'perm_computer_control_reason',
  'perm_full_disk_reason',
  'perm_screen_capture_reason',
  'perm_allow_use_bm_reason',
  'perm_local_debug_other_apps_reason'
]);
const DESKTOP_ONLY_PERM = new Set([
  'perm_custom_sandbox_reason',
  'perm_desktop_directory_reason',
  'perm_documents_directory_reason',
  'perm_download_directory_reason',
  'perm_executable_memory_reason',
  'perm_external_native_reason',
  'perm_ignore_library_validation_reason',
  'perm_prepare_terminate_reason',
  'perm_writable_code_memory_reason',
  /* DETECT_GESTURE / SET_WINDOW_TRANSPARENT：entry 与 tablet 声明，phone 不声明（permission-surface.mjs）。 */
  'perm_detect_gesture_reason',
  'perm_window_transparent_reason'
]);
/** R21-6 已收敛的旧漂移键：必须三壳 base/en_US 一致（`PERM_DRIFT_ALLOW` 中已过时项）。 */
const UNIFIED_PERM_KEYS = ['perm_read_pasteboard_reason', 'perm_vibrate_reason'];
/** hostruntime 既有占位符不一致（en_US 少一个 %s）：不改资源，登记为已知残余，其余键仍强校验。 */
const HOSTRUNTIME_PLACEHOLDER_ALLOW = new Set(['host_core_switch_failed_restored']);

const sha = (text) => createHash('sha256').update(text).digest('hex');
const placeholderSeq = (value) => (String(value).match(/%(?:\d+\$)?[sd]/g) ?? []).sort().join(',');

function readText(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function loadStringMap(rel) {
  const parsed = JSON.parse(readText(rel));
  if (!Array.isArray(parsed.string)) throw new Error(`${rel} 缺 string 数组`);
  return parsed.string;
}

/* ───────────────────────── Q：QA identity ───────────────────────── */

/**
 * 解析 QA 夹具用的 build-profile 文本：只接受已提交模板源（顺序 BUILD_PROFILE_COMMITTED_SOURCES），
 * 绝不读取被 gitignore 的本机 `build-profile.json5`（干净检出不存在）。
 * 返回 { problems, source, text }；缺全部模板源或模板不含 FROM 均判红（不静默 SKIP）。
 */
export function resolveBuildProfileFixture(sources) {
  const problems = [];
  let chosen = null;
  for (const rel of BUILD_PROFILE_COMMITTED_SOURCES) {
    const text = sources?.[rel];
    if (typeof text === 'string' && text.length > 0) {
      chosen = { rel, text };
      break;
    }
  }
  if (!chosen) {
    problems.push(`Q 缺已提交的 build-profile 模板源（${BUILD_PROFILE_COMMITTED_SOURCES.join(' / ')} 均不存在），无法构造 QA 夹具`);
    return { problems, source: null, text: null };
  }
  if (!chosen.text.includes(FROM)) {
    problems.push(`Q 已提交 build-profile 模板源 ${chosen.rel} 不含 ${FROM}（无法验证 QA bundleName 替换）`);
  }
  return { problems, source: chosen.rel, text: chosen.text };
}

/**
 * 旧实现（R22-4）判红基线：`loadRepoData` 对 EXPECTED_QA_FILES 全部 `readText`，
 * 包括被 gitignore 的 `build-profile.json5`；干净检出该文件不存在 ⇒ 抛错 ENOENT rc=1。
 * 仅供 `--self-test` 与 R23 新门禁钉住旧缺陷，不再用于主跑。
 */
export function judgeLegacyBuildProfileRead(localText) {
  const problems = [];
  if (typeof localText !== 'string') {
    problems.push(`旧实现强制 readText('${BUILD_PROFILE_REL}')：干净检出缺该 gitignore 文件 ⇒ ENOENT 失败（rc=1）`);
  }
  return problems;
}

export function parseApplyFiles(applyText) {
  const match = /const FILES\s*=\s*\[([\s\S]*?)\];/.exec(applyText);
  if (!match) return null;
  return Array.from(match[1].matchAll(/'([^']+)'|"([^"]+)"/g), (m) => m[1] ?? m[2]);
}

/** 纯判据：FILES 覆盖/边界/README/含 FROM 的 profile 必须全部被覆盖。 */
export function judgeQaIdentity(input) {
  const problems = [];
  const files = parseApplyFiles(input.applyText);
  if (files === null) {
    problems.push('apply.mjs 找不到 `const FILES = [...];` 清单');
    return problems;
  }
  const set = new Set(files);
  if (set.size !== files.length) problems.push('apply.mjs FILES 存在重复项');
  for (const rel of EXPECTED_QA_FILES) {
    if (!set.has(rel)) problems.push(`apply.mjs FILES 缺 ${rel}（QA 包下该 profile 仍指向 ${FROM}）`);
  }
  for (const rel of files) {
    if (!EXPECTED_QA_FILES.includes(rel)) {
      problems.push(`apply.mjs FILES 越界：${rel}（只允许 2 个全局身份文件 + 三壳 profile JSON，不得改应用源码/模块清单）`);
    }
  }
  if (!input.applyText.includes(`const FROM = '${FROM}';`)) {
    problems.push(`apply.mjs 的 FROM 不是 ${FROM}`);
  }
  // R63-1：禁止硬编码任何默认 TO，必须显式从 DSHM_QA_BUNDLE / --bundle 解析。
  if (/const\s+TO\s*=\s*['"]/.test(input.applyText)) {
    problems.push('apply.mjs 仍硬编码默认 TO（R63-1 起必须显式 DSHM_QA_BUNDLE/--bundle）');
  }
  for (const needle of ['DSHM_QA_BUNDLE', '--bundle']) {
    if (!input.applyText.includes(needle)) {
      problems.push(`apply.mjs 缺显式 QA bundle 入口 ${needle}（R63-1）`);
    }
  }
  for (const [rel, text] of Object.entries(input.profiles)) {
    if (text.includes(FROM) && !set.has(rel)) {
      problems.push(`${rel} 仍含 ${FROM} 但不在 apply.mjs FILES 中（QA 包下卡片/快捷方式指向未安装正式包名）`);
    }
  }
  const readme = input.readmeText ?? '';
  if (!/eight/i.test(readme)) problems.push('qa-identity README 未说明 apply 改八文件（仍写 four?）');
  if (!readme.includes('phone') || !readme.includes('tablet')) {
    problems.push('qa-identity README 未说明 phone/tablet profile 已纳入替换');
  }
  if (!readme.includes('DSHM_QA_BUNDLE') || !readme.includes('--bundle')) {
    problems.push('qa-identity README 未说明显式 DSHM_QA_BUNDLE / --bundle 用法（R63-1）');
  }
  if (!/restore\.mjs/i.test(readme)) {
    problems.push('qa-identity README 未说明 restore.mjs 恢复流程');
  }
  return problems;
}

/** 隔离临时树真实执行 apply→restore：验证替换范围、manifest、逐字节回滚。 */
export function runQaSandbox(input) {
  const problems = [];
  const files = parseApplyFiles(input.applyText);
  if (files === null) return { problems: ['sandbox：apply.mjs 无 FILES 清单'], applied: 0, restored: 0 };
  for (const rel of EXPECTED_QA_FILES) {
    if (typeof input.fixtures?.[rel] !== 'string') {
      return { problems: [`sandbox：缺 QA 夹具源 ${rel}（build-profile 应由已提交模板派生）`], applied: 0, restored: 0 };
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'dshm-r22-qa-'));
  let applied = 0;
  let restored = 0;
  try {
    const qaDir = join(dir, 'tools', 'qa-identity');
    mkdirSync(qaDir, { recursive: true });
    writeFileSync(join(qaDir, 'apply.mjs'), input.applyText);
    writeFileSync(join(qaDir, 'restore.mjs'), input.restoreText);
    writeFileSync(join(qaDir, 'qa-signing.json'), '{}');
    for (const [rel, text] of Object.entries(input.fixtures)) {
      const target = join(dir, rel);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    const sentinelRel = 'entry/src/main/ets/pages/WebApp.ets';
    const sentinel = `const QA_BUNDLE_CHECK = '${FROM}';`;
    mkdirSync(dirname(join(dir, sentinelRel)), { recursive: true });
    writeFileSync(join(dir, sentinelRel), sentinel);

    const env = { ...process.env, QA_SIGNING: join(qaDir, 'qa-signing.json'), DSHM_QA_BUNDLE: QA_BUNDLE };
    const run = (script) => spawnSync(process.execPath, [join(qaDir, script)], {
      cwd: dir, encoding: 'utf8', env, timeout: 30000
    });
    const r1 = run('apply.mjs');
    if (r1.status !== 0) {
      return { problems: [`sandbox：apply.mjs rc=${r1.status} ${String(r1.stderr || '').trim().slice(0, 300)}`], applied, restored };
    }
    let out1 = null;
    try { out1 = JSON.parse(String(r1.stdout).trim().split('\n').pop()); } catch (e) { problems.push('sandbox：apply.mjs 输出不是 JSON'); }
    const patched = Array.isArray(out1?.patched) ? out1.patched : [];
    if (!out1?.ok || patched.length !== files.length) {
      problems.push(`sandbox：apply.mjs patched 数 ${patched.length} ≠ FILES ${files.length}`);
    }
    if (out1?.bundle !== QA_BUNDLE) {
      problems.push(`sandbox：apply.mjs 输出 bundle=${JSON.stringify(out1?.bundle)} ≠ 显式传入 ${QA_BUNDLE}`);
    }
    for (const rel of EXPECTED_QA_FILES) {
      if (!patched.includes(rel)) problems.push(`sandbox：apply.mjs 未实际修补 ${rel}`);
    }
    for (const rel of EXPECTED_QA_FILES) {
      const before = input.fixtures[rel];
      const after = readFileSync(join(dir, rel), 'utf8');
      const expected = before.includes(FROM) ? before.split(FROM).join(QA_BUNDLE) : before;
      if (after !== expected) problems.push(`sandbox：apply 后 ${rel} 内容不符（应为 FROM→显式 QA bundle 替换）`);
      if (after.includes(FROM)) problems.push(`sandbox：apply 后 ${rel} 仍含 ${FROM}`);
      if (before.includes(FROM) && !after.includes(QA_BUNDLE)) problems.push(`sandbox：apply 后 ${rel} 未出现 ${QA_BUNDLE}`);
    }
    if (readFileSync(join(dir, sentinelRel), 'utf8') !== sentinel) {
      problems.push('sandbox：apply 误改应用源码 entry/.../WebApp.ets（越界）');
    }
    const manifestPath = join(qaDir, 'backup', 'manifest.json');
    if (!existsSync(manifestPath)) {
      problems.push('sandbox：apply 未生成 backup/manifest.json（restore 无法回滚）');
    } else {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (!Array.isArray(manifest) || manifest.length !== files.length) {
        problems.push(`sandbox：manifest 条数 ${Array.isArray(manifest) ? manifest.length : '?'} ≠ FILES ${files.length}`);
      } else {
        for (const row of manifest) {
          const original = input.fixtures[row.rel];
          if (typeof original !== 'string') { problems.push(`sandbox：manifest 含未知文件 ${row.rel}`); continue; }
          if (row.sha !== sha(original)) problems.push(`sandbox：manifest sha 不是原文件哈希（${row.rel}）`);
          const backupPath = join(dir, row.backup);
          if (!existsSync(backupPath) || readFileSync(backupPath, 'utf8') !== original) {
            problems.push(`sandbox：备份文件内容与原文件不一致（${row.rel}）`);
          }
        }
      }
    }
    const r2 = run('restore.mjs');
    if (r2.status !== 0) {
      problems.push(`sandbox：restore.mjs rc=${r2.status} ${String(r2.stderr || '').trim().slice(0, 300)}`);
    } else {
      let out2 = null;
      try { out2 = JSON.parse(String(r2.stdout).trim().split('\n').pop()); } catch (e) { problems.push('sandbox：restore.mjs 输出不是 JSON'); }
      restored = out2?.restored ?? 0;
      if (!out2?.ok || restored !== files.length) {
        problems.push(`sandbox：restore.mjs restored=${restored} ≠ FILES ${files.length}`);
      }
      for (const [rel, text] of Object.entries(input.fixtures)) {
        if (readFileSync(join(dir, rel), 'utf8') !== text) problems.push(`sandbox：restore 后 ${rel} 未逐字节还原`);
      }
      if (readFileSync(join(dir, sentinelRel), 'utf8') !== sentinel) problems.push('sandbox：restore 改动应用源码哨兵');
      if (existsSync(join(qaDir, 'backup'))) problems.push('sandbox：restore 后 backup 目录未清理');
    }
    applied = patched.length;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { problems, applied, restored };
}

/* ───────────────────────── G：玻璃诊断判据 ───────────────────────── */

/** 旧判据（R22 前）：`!shell.includes("'writeGlassDiag'")`。用于自检确认它仍误报兼容表文本。 */
export function judgeOldGlassCriterion(shell) {
  const problems = [];
  if (shell.includes("'writeGlassDiag'")) {
    problems.push(`旧判据 !shell.includes("'writeGlassDiag'") 命中 PLUGIN_COMPAT_JS 能力表文本（误报）`);
  }
  return problems;
}

export function judgeGlass(input) {
  const problems = [];
  for (const p of judgeGlassBridgeExposure(input.phoneShell)) problems.push(`[G] ${p}`);
  try {
    checkGlass(input.phoneShell, input.verifyText);
  } catch (e) {
    problems.push(`[G] check-phone-glass-diagnostics.check 判红：${String(e?.message ?? e)}`);
  }
  return problems;
}

/* ───────────────────────── L：phone 六语 CJK ───────────────────────── */

export function judgePhoneLocales(strings) {
  const problems = [];
  const baseArr = strings.base;
  const enArr = strings.en_US;
  if (!Array.isArray(baseArr) || !Array.isArray(enArr)) {
    return ['[L] 缺 phone base/en_US string 资源'];
  }
  const base = new Map(baseArr.map((x) => [x.name, x.value]));
  const refKeys = [];
  const localeMaps = {};
  for (const loc of PHONE_LOCALES) {
    const arr = strings[loc];
    if (!Array.isArray(arr)) { problems.push(`[L] 缺 phone 语言目录 ${loc}`); continue; }
    const names = arr.map((x) => x.name);
    if (new Set(names).size !== names.length) problems.push(`[L] ${loc} 存在重名键`);
    const sorted = [...new Set(names)].sort();
    if (refKeys.length === 0) refKeys.push(...sorted);
    else if (sorted.join('\n') !== refKeys.join('\n')) problems.push(`[L] ${loc} 键集与 ja_JP 不一致`);
    const map = new Map(arr.map((x) => [x.name, x.value]));
    localeMaps[loc] = map;
    for (const [key, value] of map) {
      if (!base.has(key)) problems.push(`[L] ${loc} 含 base 不存在的键：${key}`);
      if (typeof value !== 'string' || value.length === 0) problems.push(`[L] ${loc} 空值：${key}`);
    }
  }
  for (const loc of NON_JA_LOCALES) {
    const map = localeMaps[loc];
    if (!map) continue;
    for (const [key, value] of map) {
      if (CJK.test(value) || FULLWIDTH.test(value)) problems.push(`[L] ${loc} 含中文/全角标点：${key}`);
    }
  }
  const ja = localeMaps.ja_JP;
  if (ja) {
    for (const [key, value] of ja) {
      const baseValue = base.get(key);
      if (!JA_BRAND_KEYS.has(key) && typeof baseValue === 'string' && CJK.test(baseValue) && value === baseValue) {
        problems.push(`[L] ja_JP 照抄 base 中文原文：${key}`);
      }
    }
  }
  return problems;
}

/* ───────────────────────── H：hostruntime base/en_US ───────────────────────── */

export function judgeHostruntime(strings) {
  const problems = [];
  const baseArr = strings.base;
  const enArr = strings.en_US;
  if (!Array.isArray(baseArr) || !Array.isArray(enArr)) {
    return ['[H] 缺 hostruntime base/en_US string 资源'];
  }
  const toMap = (arr, label) => {
    const map = new Map();
    for (const item of arr) {
      if (map.has(item.name)) problems.push(`[H] ${label} 重名键：${item.name}`);
      map.set(item.name, item.value);
    }
    return map;
  };
  const base = toMap(baseArr, 'base');
  const en = toMap(enArr, 'en_US');
  for (const key of base.keys()) if (!en.has(key)) problems.push(`[H] hostruntime en_US 缺键：${key}`);
  for (const key of en.keys()) if (!base.has(key)) problems.push(`[H] hostruntime en_US 多键：${key}`);
  for (const [key, value] of base) {
    if (typeof value !== 'string' || value.length === 0) problems.push(`[H] hostruntime base 空值：${key}`);
  }
  for (const [key, value] of en) {
    if (typeof value !== 'string' || value.length === 0) problems.push(`[H] hostruntime en_US 空值：${key}`);
    if (CJK.test(value)) problems.push(`[H] hostruntime en_US 含中文：${key}`);
    if (base.has(key) && !HOSTRUNTIME_PLACEHOLDER_ALLOW.has(key)
      && placeholderSeq(value) !== placeholderSeq(base.get(key))) {
      problems.push(`[H] hostruntime 占位不一致：${key}（base=[${placeholderSeq(base.get(key))}] en=[${placeholderSeq(value)}]）`);
    }
  }
  return problems;
}

/* ───────────────────────── R：过时 PERM_DRIFT_ALLOW ───────────────────────── */

export function judgePermDrift(input) {
  const problems = [];
  for (const loc of ['base', 'en_US']) {
    const maps = {};
    for (const shell of SHELLS) {
      const arr = input[shell]?.[loc];
      if (!Array.isArray(arr)) { problems.push(`[R] 缺 ${shell}/${loc} string 资源`); continue; }
      maps[shell] = new Map(arr.map((x) => [x.name, x.value]));
    }
    if (Object.keys(maps).length !== SHELLS.length) continue;
    const permKeys = new Set(ENTRY_ONLY_PERM);
    for (const shell of SHELLS) for (const key of maps[shell].keys()) if (key.startsWith('perm_')) permKeys.add(key);
    for (const key of [...permKeys].sort()) {
      const holders = SHELLS.filter((shell) => maps[shell].has(key));
      if (ENTRY_ONLY_PERM.has(key)) {
        if (holders.length !== 1 || holders[0] !== 'entry' || !maps.entry.get(key)?.trim()) {
          problems.push('[R] ' + loc + ' 的 ' + key + ' 只能由 entry 提供非空理由');
        }
        continue;
      }
      if (holders.length !== SHELLS.length) {
        if (!DESKTOP_ONLY_PERM.has(key)) {
          problems.push(`[R] ${loc} perm_* 跨壳漂移：${key} 只在 ${holders.join('/')} 定义（非桌面专属）`);
        }
        continue;
      }
      const values = new Set(holders.map((shell) => maps[shell].get(key)));
      if (values.size > 1 && !DESKTOP_ONLY_PERM.has(key)) {
        problems.push(`[R] ${loc} 共享 perm_* 值不一致：${key}`);
      }
    }
  }
  for (const loc of ['base', 'en_US']) {
    for (const key of UNIFIED_PERM_KEYS) {
      const vals = [];
      for (const shell of SHELLS) {
        const arr = input[shell]?.[loc];
        if (!Array.isArray(arr)) { vals.push(undefined); continue; }
        vals.push(new Map(arr.map((x) => [x.name, x.value])).get(key));
      }
      if (vals.some((v) => typeof v !== 'string')) {
        problems.push(`[R] ${loc} ${key} 未在 entry/phone/tablet 三壳全部定义（PERM_DRIFT_ALLOW 已过时项应已一致）`);
      } else if (new Set(vals).size !== 1) {
        problems.push(`[R] ${loc} ${key} 三壳值仍不一致（PERM_DRIFT_ALLOW 旧项应已收敛）`);
      }
    }
  }
  return problems;
}

/* ───────────────────────── 装载 / 主跑 / 自检 ───────────────────────── */

function loadRepoData() {
  const profileDir = (shell) => join(ROOT, shell, 'src/main/resources/base/profile');
  const profiles = {};
  for (const shell of SHELLS) {
    const dir = profileDir(shell);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const rel = `${shell}/src/main/resources/base/profile/${name}`;
      profiles[rel] = readText(rel);
    }
  }
  const fixtures = {};
  for (const rel of EXPECTED_QA_FILES) {
    if (rel === BUILD_PROFILE_REL) continue; // 被 gitignore 的本机文件：改由已提交模板源派生，不读本地
    fixtures[rel] = readText(rel);
  }
  const buildProfileSources = {};
  for (const rel of BUILD_PROFILE_COMMITTED_SOURCES) {
    if (existsSync(join(ROOT, rel))) buildProfileSources[rel] = readText(rel);
  }
  const buildProfileFixture = resolveBuildProfileFixture(buildProfileSources);
  if (buildProfileFixture.text !== null) fixtures[BUILD_PROFILE_REL] = buildProfileFixture.text;
  const phoneStrings = { base: loadStringMap('phone/src/main/resources/base/element/string.json'),
    en_US: loadStringMap('phone/src/main/resources/en_US/element/string.json') };
  for (const loc of PHONE_LOCALES) {
    const rel = `phone/src/main/resources/${loc}/element/string.json`;
    phoneStrings[loc] = existsSync(join(ROOT, rel)) ? loadStringMap(rel) : null;
  }
  const hostStrings = {};
  for (const loc of ['base', 'en_US']) {
    const rel = `hostruntime/src/main/resources/${loc}/element/string.json`;
    hostStrings[loc] = existsSync(join(ROOT, rel)) ? loadStringMap(rel) : null;
  }
  const permStrings = {};
  for (const shell of SHELLS) {
    permStrings[shell] = {};
    for (const loc of ['base', 'en_US']) {
      const rel = `${shell}/src/main/resources/${loc}/element/string.json`;
      permStrings[shell][loc] = existsSync(join(ROOT, rel)) ? loadStringMap(rel) : null;
    }
  }
  return {
    applyText: readText('tools/qa-identity/apply.mjs'),
    restoreText: readText('tools/qa-identity/restore.mjs'),
    readmeText: readText('tools/qa-identity/README.md'),
    profiles,
    fixtures,
    buildProfileSources,
    buildProfileFixture,
    hasLocalBuildProfile: existsSync(join(ROOT, BUILD_PROFILE_REL)),
    phoneShell: readText('phone/src/main/ets/pages/WebApp.ets'),
    verifyText: readText('tools/dshm-verify.mjs'),
    phoneStrings,
    hostStrings,
    permStrings
  };
}

function runStatic(data) {
  const problems = [];
  problems.push(...resolveBuildProfileFixture(data.buildProfileSources).problems);
  problems.push(...judgeQaIdentity(data));
  problems.push(...judgeGlass(data));
  problems.push(...judgePhoneLocales(data.phoneStrings));
  problems.push(...judgeHostruntime(data.hostStrings));
  problems.push(...judgePermDrift(data.permStrings));
  return problems;
}

function replaceFilesBlock(applyText, block) {
  return applyText.replace(/const FILES\s*=\s*\[[\s\S]*?\];/, block);
}

function selfTest(data) {
  const baseProblems = runStatic(data);
  if (baseProblems.length > 0) {
    console.error('自检前置失败：当前仓库本就判红：\n' + baseProblems.map((p) => '  ' + p).join('\n'));
    return 3;
  }
  const arms = [];
  const add = (name, problems, expectRed = true) => arms.push({ name, problems, expectRed });

  /* Q：旧 Q 只改 entry 四文件 —— 必须判红（静态 + 行为沙箱） */
  const oldBlock = `const FILES = ['AppScope/app.json5', 'build-profile.json5',
  'entry/src/main/resources/base/profile/agent_config.json',
  'entry/src/main/resources/base/profile/shortcuts_config.json'];`;
  const oldApply = replaceFilesBlock(data.applyText, oldBlock);
  add('Q 旧实现（FILES 仅 entry 四文件）静态判红', judgeQaIdentity({ ...data, applyText: oldApply }));
  add('Q 旧实现（FILES 仅 entry 四文件）沙箱判红',
    runQaSandbox({ ...data, applyText: oldApply }).problems);
  add('Q 缺 tablet shortcuts_config.json',
    judgeQaIdentity({ ...data,
      applyText: data.applyText.replace("  'tablet/src/main/resources/base/profile/shortcuts_config.json'];", '];') }));
  add('Q 越界加入应用源码 WebApp.ets',
    judgeQaIdentity({ ...data,
      applyText: replaceFilesBlock(data.applyText,
        `const FILES = ['entry/src/main/ets/pages/WebApp.ets', 'AppScope/app.json5', 'build-profile.json5', 'entry/src/main/resources/base/profile/agent_config.json', 'entry/src/main/resources/base/profile/shortcuts_config.json', 'phone/src/main/resources/base/profile/agent_config.json', 'phone/src/main/resources/base/profile/shortcuts_config.json', 'tablet/src/main/resources/base/profile/agent_config.json', 'tablet/src/main/resources/base/profile/shortcuts_config.json'];`) }));
  add('Q README 退回 four files',
    judgeQaIdentity({ ...data, readmeText: data.readmeText.replace(/eight/gi, 'four') }));
  /* Q（R63-1）：apply 必须显式接收 QA bundle，禁止硬编码默认 TO；README 必须写明显式入口。 */
  add('Q R63-1 硬编码默认 TO 静态判红',
    judgeQaIdentity({ ...data,
      applyText: data.applyText.replace(
        'const { bundle: TO } = resolveBundle(process.argv.slice(2), process.env);',
        "const TO = 'com.dshm.dshmstartupqa';") }));
  add('Q R63-1 README 缺显式 bundle 用法判红',
    judgeQaIdentity({ ...data,
      readmeText: data.readmeText.replaceAll('DSHM_QA_BUNDLE', 'SKIP_ENV').replaceAll('--bundle', 'SKIP_ARG') }));

  /* Q（R23-12）：build-profile 夹具只来自已提交模板源，干净检出无本地文件也判绿 */
  const portableText = data.buildProfileSources['build-profile.portable.json5'];
  add('Q 干净检出（无本机 build-profile.json5）已提交模板源判绿',
    resolveBuildProfileFixture({ 'build-profile.portable.json5': portableText }).problems, false);
  add('Q 次选模板 tools/build-profile.template.json5 判绿',
    resolveBuildProfileFixture({
      'tools/build-profile.template.json5': data.buildProfileSources['tools/build-profile.template.json5'] ?? portableText
    }).problems, false);
  add('Q 缺全部已提交模板源判红',
    resolveBuildProfileFixture({}).problems);
  add('Q 已提交模板源不含 FROM 判红',
    resolveBuildProfileFixture({ 'build-profile.portable.json5': portableText.replaceAll(FROM, 'com.example.other') }).problems);
  add('Q 旧实现硬读 gitignore build-profile.json5（干净检出差集）判红',
    judgeLegacyBuildProfileRead(undefined));
  add('Q 旧实现在本机存在 build-profile.json5 时不判红（记录缺陷仅在干净检出触发）',
    judgeLegacyBuildProfileRead(data.fixtures[BUILD_PROFILE_REL]), false);
  add('Q 干净检出夹具（模板源）沙箱 apply→restore 判绿',
    runQaSandbox({ ...data, fixtures: { ...data.fixtures, [BUILD_PROFILE_REL]: portableText } }).problems, false);

  /* G：旧玻璃误报与新判据 */
  add('G 旧玻璃判据误命中 PLUGIN_COMPAT_JS 表文本（旧门禁判红基线）',
    judgeOldGlassCriterion(data.phoneShell));
  add('G 新判据放行兼容表文本（基线与删表项后都判绿）',
    judgeGlassBridgeExposure(data.phoneShell.replace(
      "    writeGlassDiag: ['writeGlassDiag', 0, '不写诊断（只影响沉浸材质排查）'],\n", '')), false);
  add('G 真实暴露：methodList 登记 writeGlassDiag', judgeGlassBridgeExposure(data.phoneShell.replace(
    "methodList: ['startPick',", "methodList: ['writeGlassDiag', 'startPick',")));
  add('G 真实暴露：bridges 聚合体实现 writeGlassDiag', judgeGlassBridgeExposure(data.phoneShell.replace(
    "'startPick': (id: string): string => this.dirPickerBridge.startPick(id),",
    "'startPick': (id: string): string => this.dirPickerBridge.startPick(id),\n    'writeGlassDiag': (detail: string): void => {},")));
  add('G 真实调用路径：__DSHM_BRIDGES__.writeGlassDiag(...)', judgeGlassBridgeExposure(data.phoneShell.replace(
    'if (!this.glassCapabilityDeclared) {',
    "try { globalThis.__DSHM_BRIDGES__.writeGlassDiag('x'); } catch (e) {}\n    if (!this.glassCapabilityDeclared) {")));

  /* L：phone 六语 CJK */
  const mutPhone = (loc, fn) => {
    const copy = { ...data.phoneStrings, [loc]: data.phoneStrings[loc].map((x) => ({ ...x })) };
    fn(copy[loc]);
    return judgePhoneLocales(copy);
  };
  add('L de_DE 混入中文', mutPhone('de_DE', (arr) => { arr[0].value = `中文${arr[0].value}`; }));
  add('L pt_PT 混入全角标点', mutPhone('pt_PT', (arr) => { arr[0].value = `${arr[0].value}（x）`; }));
  add('L ja_JP 照抄 base 中文原文', mutPhone('ja_JP', (arr) => {
    const key = 'form_description';
    const baseValue = data.phoneStrings.base.find((x) => x.name === key).value;
    const row = arr.find((x) => x.name === key);
    row.value = baseValue;
  }));

  /* H：hostruntime base/en */
  const mutHost = (fn) => {
    const copy = { base: data.hostStrings.base.map((x) => ({ ...x })), en_US: data.hostStrings.en_US.map((x) => ({ ...x })) };
    fn(copy);
    return judgeHostruntime(copy);
  };
  add('H hostruntime en_US 少一个键', mutHost((c) => { c.en_US = c.en_US.filter((x) => x.name !== c.base[0].name); }));
  add('H hostruntime 非豁免键占位漂移', mutHost((c) => {
    const row = c.en_US.find((x) => x.name === 'host_core_start_failed');
    row.value = 'Start failed (placeholder dropped)';
  }));
  add('H hostruntime en_US 混入中文', mutHost((c) => { c.en_US[0].value = `中${c.en_US[0].value}`; }));

  /* R：过时 PERM 白名单 */
  const mutPerm = (fn) => {
    const copy = JSON.parse(JSON.stringify(data.permStrings));
    fn(copy);
    return judgePermDrift(copy);
  };
  add('R 电脑控制理由出现在 phone', mutPerm((c) => {
    c.phone.base.push({ name: 'perm_computer_control_reason', value: 'test' });
  }));
  add('R 全盘访问理由缺少英文', mutPerm((c) => {
    c.entry.en_US = c.entry.en_US.filter((x) => x.name !== 'perm_full_disk_reason');
  }));
  add('R perm_read_pasteboard_reason 旧漂移回归', mutPerm((c) => {
    const row = c.entry.base.find((x) => x.name === 'perm_read_pasteboard_reason');
    row.value = `${row.value}（旧文案）`;
  }));
  add('R 非桌面专属 perm 键只在 entry/phone 定义', mutPerm((c) => {
    for (const loc of ['base', 'en_US']) {
      c.tablet[loc] = c.tablet[loc].filter((x) => x.name !== 'perm_microphone_reason');
    }
  }));
  /* R248-19：ALLOW_USE_BM / LOCAL_DEBUG_OTHER_APPS 为 entry 专属，缺项或越界到 tablet/phone 均须判红。 */
  add('R ALLOW_USE_BM 理由越界出现在 tablet', mutPerm((c) => {
    for (const loc of ['base', 'en_US']) {
      c.tablet[loc].push({ name: 'perm_allow_use_bm_reason', value: 'test' });
    }
  }));
  add('R ALLOW_USE_BM 理由越界出现在 phone', mutPerm((c) => {
    for (const loc of ['base', 'en_US']) {
      c.phone[loc].push({ name: 'perm_allow_use_bm_reason', value: 'test' });
    }
  }));
  add('R ALLOW_USE_BM 理由 entry 缺少英文', mutPerm((c) => {
    c.entry.en_US = c.entry.en_US.filter((x) => x.name !== 'perm_allow_use_bm_reason');
  }));
  add('R LOCAL_DEBUG_OTHER_APPS 理由越界出现在 tablet', mutPerm((c) => {
    for (const loc of ['base', 'en_US']) {
      c.tablet[loc].push({ name: 'perm_local_debug_other_apps_reason', value: 'test' });
    }
  }));
  add('R LOCAL_DEBUG_OTHER_APPS 理由越界出现在 phone', mutPerm((c) => {
    for (const loc of ['base', 'en_US']) {
      c.phone[loc].push({ name: 'perm_local_debug_other_apps_reason', value: 'test' });
    }
  }));
  add('R LOCAL_DEBUG_OTHER_APPS 理由 entry 缺 base', mutPerm((c) => {
    c.entry.base = c.entry.base.filter((x) => x.name !== 'perm_local_debug_other_apps_reason');
  }));

  let bad = 0;
  for (const arm of arms) {
    const isRed = arm.problems.length > 0;
    const ok = arm.expectRed ? isRed : !isRed;
    if (ok) {
      console.log(`  ✅ ${arm.name} ⇒ ${arm.expectRed ? `判红（${arm.problems.length} 处）` : '判绿'}`);
    } else {
      bad += 1;
      console.error(`  ❌ ${arm.name} ⇒ 期望${arm.expectRed ? '判红' : '判绿'}，实际${isRed ? '判红：' + arm.problems.join('；') : '全绿'}`);
    }
  }
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad}/${arms.length} 臂不符。`);
    return 3;
  }
  console.log(`\n✅ 自检通过：${arms.length} 条变异/判绿臂全部符合预期。`);
  return 0;
}

const isDirect = process.argv[1] !== undefined
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirect) {
  const data = loadRepoData();
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  const problems = runStatic(data);
  const sandbox = runQaSandbox(data);
  problems.push(...sandbox.problems);
  if (problems.length > 0) {
    console.error(`❌ check-phone-tools-r22 判红 ${problems.length} 处：`);
    for (const p of problems) console.error('  ✗ ' + p);
    process.exit(1);
  }
  const fixtureSource = data.buildProfileFixture?.source ?? '(none)';
  const files = parseApplyFiles(data.applyText) ?? [];
  console.log(`✅ 通过：QA identity apply=${files.length} 文件（entry/phone/tablet profile + AppScope/build-profile），`
    + `build-profile 夹具来源=${fixtureSource}（不读本机 gitignore 文件），`
    + `沙箱 apply ${sandbox.applied} / restore ${sandbox.restored} 逐字节回滚，未改应用源码；`
    + `玻璃诊断按实际桥暴露面判绿（PLUGIN_COMPAT_JS 能力表文本除外）；`
    + `phone 六语 CJK（非 ja 0 中文/全角，ja 仅 3 品牌键同 base）；`
    + `hostruntime base/en ${data.hostStrings.base.length}+${data.hostStrings.en_US.length} 键对齐（1 条已登记占位差异）；`
    + `共享 perm 漂移仅 ${DESKTOP_ONLY_PERM.size} 条桌面专属键。`);
  process.exit(0);
}