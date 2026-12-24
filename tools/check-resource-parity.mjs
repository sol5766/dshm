#!/usr/bin/env node
/**
 * 门禁：资源键 base ↔ en_US 对齐 + 跨壳共享资源键防漂移（R16 LOC15-11② / LOC15-12）。
 *
 * 【为什么需要它】R15 审计发现 platform HAR 只有 base/en_US 两个目录、视图层新键可能只补
 * 一边；entry 多语言只做了 base/en，其他语言随后再补时容易漏键/错占位；`perm_*_reason`
 * 这类跨壳共享键在 entry/phone/tablet 之间出现过漂移。编译和现有门禁都拦不住“某语言少一条”。
 *
 * 【判据】
 *   1. 每个模块（entry / tablet / platform / phone）base 与 en_US 的 string 键集合必须相等；
 *   2. 同一模块同一语言内不得有重复键（跨多个 element/*.json 合并后检查）；
 *   3. base / en_US 值不得为空（唯一白名单：entry 的 desktop_process_shared_prefix）；
 *   4. en_US 值不得含中文/全角标点；
 *   5. base 与 en_US 的占位符序列（%1$s / %2$d / %s …）必须一致；
 *   6. 模块若带额外语言目录（phone 的 de_DE/ja_JP/ru_RU/fr_FR/es_ES/pt_PT），这些语言的
 *      键必须是 base 的子集、六语键集合彼此一致、值非空、占位符与 base 一致；
 *   7. 三端共享键空间 `perm_*`（浏览器壳 entry / phone / tablet 的权限理由文案）必须在
 *      entry/phone/tablet 同时存在；漂移白名单只允许 LOC15-12 已裁决的项。
 *
 * 用法：
 *   node tools/check-resource-parity.mjs
 *   node tools/check-resource-parity.mjs --self-test
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MODULES = ['entry', 'tablet', 'platform', 'phone'];
const EXTRA_LOCALES = ['de_DE', 'en_US', 'es_ES', 'fr_FR', 'ja_JP', 'pt_PT', 'ru_RU'];
const CJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
/** 唯一允许空值的键：桌面壳进程共享前缀由各平台拼接（R15 LOC15-17 既有裁决）。 */
const EMPTY_ALLOW = new Set(['desktop_process_shared_prefix']);
/** LOC15-12 allowlist：entry/tablet 桌面专属权限理由（对应权限只在 2in1/PC 清单申请，phone 无）。
 *  不含任何“浏览器壳/手机壳共用”的权限理由；后者三端缺一仍须判红。 */
const PERM_DESKTOP_ONLY = new Set([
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
/** LOC15-12 已裁决的跨壳 perm 漂移（不阻断，保留待产品决定）。 */
const PERM_DRIFT_ALLOW = new Set(['perm_read_pasteboard_reason', ...PERM_DESKTOP_ONLY]);
// These reasons belong to permissions declared exclusively by the 2in1 entry module.
// ALLOW_USE_BM / LOCAL_DEBUG_OTHER_APPS are PC/2in1-only (check-permission-surface.mjs:237).
const ENTRY_ONLY_REASONS = new Set([
  'perm_computer_control_reason',
  'perm_full_disk_reason',
  'perm_screen_capture_reason',
  'perm_allow_use_bm_reason',
  'perm_local_debug_other_apps_reason'
]);
const PERM_OWNERS = ['entry', 'phone', 'tablet'];

function elementDir(module, locale) {
  return join(ROOT, module, 'src/main/resources', locale, 'element');
}

function loadLocale(module, locale, dupErrors) {
  const dir = elementDir(module, locale);
  const map = new Map();
  if (!existsSync(dir)) {
    return map;
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'color.json'
    && f !== 'media.json' && f !== 'float.json').sort();
  for (const file of files) {
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      dupErrors.push(`${module}/${locale}/${file}: JSON 解析失败：${e.message}`);
      continue;
    }
    if (!Array.isArray(parsed.string)) continue;
    for (const item of parsed.string) {
      if (typeof item.name !== 'string' || typeof item.value !== 'string') {
        dupErrors.push(`${module}/${locale}/${file}: 条目缺少 string name/value`);
        continue;
      }
      if (map.has(item.name)) {
        dupErrors.push(`${module}/${locale}: 资源键重复：${item.name}（${file}）`);
      }
      map.set(item.name, item.value);
    }
  }
  return map;
}

function loadModuleFromDisk(module) {
  const dupErrors = [];
  const base = loadLocale(module, 'base', dupErrors);
  const en = loadLocale(module, 'en_US', dupErrors);
  const extra = {};
  for (const loc of EXTRA_LOCALES) {
    if (loc === 'en_US') continue;
    const dir = elementDir(module, loc);
    if (existsSync(dir)) {
      extra[loc] = loadLocale(module, loc, dupErrors);
    }
  }
  return { base, en, extra, dupErrors };
}

/** 占位符多重集签名：位置参数允许换序（%1$s … %2$s ↔ %2$s … %1$s），但数量/类型必须一致。 */
function placeholderSeq(value) {
  const out = [];
  const re = /%(?:\d+\$)?[sd]/g;
  let m;
  while ((m = re.exec(String(value))) !== null) out.push(m[0]);
  return out.sort().join(',');
}

function judgeModule(module, data) {
  const out = [...data.dupErrors];
  const base = data.base;
  const en = data.en;
  const missingEn = [...base.keys()].filter((k) => !en.has(k)).sort();
  const extraEn = [...en.keys()].filter((k) => !base.has(k)).sort();
  if (missingEn.length > 0) out.push(`${module}: en_US 缺少 ${missingEn.length} 个 base 键（如 ${missingEn.slice(0, 6).join(', ')}）`);
  if (extraEn.length > 0) out.push(`${module}: en_US 多出 ${extraEn.length} 个 base 没有的键（如 ${extraEn.slice(0, 6).join(', ')}）`);
  for (const [key, value] of base) {
    if (value.length === 0 && !EMPTY_ALLOW.has(key)) out.push(`${module}: base 空值：${key}`);
  }
  for (const [key, value] of en) {
    if (value.length === 0 && !EMPTY_ALLOW.has(key)) out.push(`${module}: en_US 空值：${key}`);
    if (CJK.test(value)) out.push(`${module}: en_US 含中文/全角标点：${key}`);
    if (base.has(key) && placeholderSeq(value) !== placeholderSeq(base.get(key))) {
      out.push(`${module}: 占位不一致：${key}（base=[${placeholderSeq(base.get(key))}] en=[${placeholderSeq(value)}]）`);
    }
  }
  const extraLocs = Object.keys(data.extra).sort();
  if (extraLocs.length > 0) {
    let refKeys = null;
    let refLoc = '';
    for (const loc of extraLocs) {
      const map = data.extra[loc];
      const notInBase = [...map.keys()].filter((k) => !base.has(k)).sort();
      if (notInBase.length > 0) out.push(`${module}/${loc}: 存在 base 没有的键（如 ${notInBase.slice(0, 6).join(', ')}）`);
      const keys = [...map.keys()].sort();
      if (refKeys === null) {
        refKeys = keys;
        refLoc = loc;
      } else if (keys.join('\n') !== refKeys.join('\n')) {
        out.push(`${module}: 额外语言键集合不一致：${loc} 与 ${refLoc}`);
      }
      for (const [key, value] of map) {
        if (value.length === 0) out.push(`${module}/${loc}: 空值：${key}`);
        if (base.has(key) && placeholderSeq(value) !== placeholderSeq(base.get(key))) {
          out.push(`${module}/${loc}: 占位不一致：${key}（base=[${placeholderSeq(base.get(key))}] ${loc}=[${placeholderSeq(value)}]）`);
        }
      }
    }
  }
  return out;
}

function judgeCrossShell(entryData, tabletData, phoneData) {
  const out = [];
  const byOwner = { entry: entryData.base, phone: phoneData.base, tablet: tabletData.base };
  const allPerm = new Set();
  for (const owner of PERM_OWNERS) {
    for (const key of byOwner[owner].keys()) {
      if (key.startsWith('perm_')) allPerm.add(key);
    }
  }
  const drifted = [];
  for (const key of [...allPerm].sort()) {
    const holders = PERM_OWNERS.filter((o) => byOwner[o].has(key));
    if (ENTRY_ONLY_REASONS.has(key)) {
      if (holders.length !== 1 || holders[0] !== 'entry') out.push(key + ' 仅应在 entry 定义');
      continue;
    }
    if (holders.length !== PERM_OWNERS.length) {
      drifted.push(`${key}（仅 ${holders.join('/')}）`);
      if (!PERM_DRIFT_ALLOW.has(key)) out.push(`perm_* 跨壳漂移：${key} 只在 ${holders.join('/')} 定义`);
    }
  }
  /* tablet 是 entry 的设备面子集（212 键级对齐，R12 起）：tablet 的键必须都在 entry 里有定义。 */
  const tabletOnly = [...tabletData.base.keys()].filter((k) => !entryData.base.has(k)).sort();
  if (tabletOnly.length > 0) {
    out.push(`tablet 存在 entry 没有的键（如 ${tabletOnly.slice(0, 6).join(', ')}）`);
  }
  return { problems: out, drifted };
}

function judgeAll() {
  const loaded = {};
  const problems = [];
  for (const module of MODULES) {
    loaded[module] = loadModuleFromDisk(module);
    problems.push(...judgeModule(module, loaded[module]));
  }
  const cross = judgeCrossShell(loaded.entry, loaded.tablet, loaded.phone);
  problems.push(...cross.problems);
  return { problems, loaded, drifted: cross.drifted };
}

const { problems, loaded, drifted } = judgeAll();

if (!process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    console.error(`❌ 资源对齐门禁失败（${problems.length} 处）：`);
    for (const p of problems) console.error(`   · ${p}`);
    process.exit(1);
  }
  const counts = MODULES.map((m) => `${m}=${loaded[m].base.size}+${loaded[m].en.size}`).join(' ');
  const extra = Object.keys(loaded.phone.extra).length;
  console.log(`✅ 通过：${counts}；phone 额外语言 ${extra} 个对齐 base 子集；`
    + `perm 漂移白名单 ${drifted.length} 条（${drifted.join('；') || '无'}）。`);
  process.exit(0);
}

console.log('--self-test：变异体必须判红 --');
let ok = problems.length === 0;
console.log(`  基线：${problems.length} 处问题（应为 0）`);
for (const p of problems) console.log(`     · ${p}`);

function mk(module, basePairs, enPairs, extra = {}) {
  return { base: new Map(basePairs), en: new Map(enPairs), extra, dupErrors: [] };
}
function flips(module, data) {
  return judgeModule(module, data).length > 0;
}

const arms = [
  ['en_US 少一个键', () => flips('demo', mk('demo', [['a', '甲']], [])), true],
  ['en_US 多一个键', () => flips('demo', mk('demo', [['a', '甲']], [['a', 'A'], ['b', 'B']])), true],
  ['base 空值', () => flips('demo', mk('demo', [['a', '']], [['a', 'A']])), true],
  ['en_US 空值', () => flips('demo', mk('demo', [['a', '甲']], [['a', '']])), true],
  ['白名单空值（desktop_process_shared_prefix）判绿',
    () => flips('entry', mk('entry', [['desktop_process_shared_prefix', '']], [['desktop_process_shared_prefix', '']])), false],
  ['en_US 混入中文', () => flips('demo', mk('demo', [['a', '甲']], [['a', '甲A']])), true],
  ['en_US 混入全角括号', () => flips('demo', mk('demo', [['a', '甲']], [['a', 'A（B）']])), true],
  ['占位不一致', () => flips('demo', mk('demo', [['a', '甲 %1$s %2$s']], [['a', 'A %1$s']])), true],
  ['位置占位换序判绿', () => flips('demo', mk('demo', [['a', '甲 %1$s %2$s']], [['a', 'A %2$s %1$s']])), false],
  ['额外语言键是 base 子集且占位一致判绿', () => flips('phone', mk('phone', [['a', '甲 %1$s']], [['a', 'A %1$s']],
    { ja_JP: new Map([['a', 'A %1$s']]), de_DE: new Map([['a', 'A %1$s']]) })), false],
  ['额外语言多出 base 没有的键', () => flips('phone', mk('phone', [['a', '甲']], [['a', 'A']],
    { ja_JP: new Map([['a', 'A'], ['zh', 'X']]) })), true],
  ['额外语言六语键集合不一致', () => flips('phone', mk('phone', [['a', '甲'], ['b', '乙']], [['a', 'A'], ['b', 'B']],
    { ja_JP: new Map([['a', 'A'], ['b', 'B']]), de_DE: new Map([['a', 'A']]) })), true],
  ['额外语言占位不一致', () => flips('phone', mk('phone', [['a', '甲 %1$s']], [['a', 'A %1$s']],
    { ja_JP: new Map([['a', 'A']]) })), true],
  ['重复键（loader 层）',
    () => judgeModule('demo', { base: new Map([['a', '甲']]), en: new Map([['a', 'A']]), extra: {},
      dupErrors: ['demo/base: 资源键重复：a（x.json）'] }).length > 0, true]
];
for (const [label, run, shouldRed] of arms) {
  const red = run();
  const got = shouldRed ? red : !red;
  if (!got) ok = false;
  console.log(`  ${got ? '✅' : '❌'} ${label} ⇒ ${shouldRed ? '判红' : '判绿'}`);
}

const entryData = mk('entry', [['perm_camera_reason', '相机'], ['perm_read_pasteboard_reason', '剪贴板']],
  [['perm_camera_reason', 'Camera'], ['perm_read_pasteboard_reason', 'Clipboard']]);
const phoneData = mk('phone', [['perm_camera_reason', '相机']], [['perm_camera_reason', 'Camera']]);
const tabletData = mk('tablet', [['perm_camera_reason', '相机']], [['perm_camera_reason', 'Camera']]);
const cross1 = judgeCrossShell(entryData, tabletData, phoneData);
const gotAllow = cross1.problems.length === 0 && cross1.drifted.length === 1;
if (!gotAllow) ok = false;
console.log(`  ${gotAllow ? '✅' : '❌'} 白名单内 perm_read_pasteboard_reason 漂移判绿并记录`);
const phoneBad = mk('phone', [['perm_camera_reason', '相机'], ['perm_mic_reason', '麦克风']],
  [['perm_camera_reason', 'Camera'], ['perm_mic_reason', 'Microphone']]);
const entryBad = mk('entry', [['perm_camera_reason', '相机']], [['perm_camera_reason', 'Camera']]);
for (const key of ENTRY_ONLY_REASONS) {
  const entry = mk('entry', [['perm_camera_reason', '相机'], [key, '用途']], []);
  const extra = mk('phone', [['perm_camera_reason', '相机'], [key, '用途']], []);
  const correct = judgeCrossShell(entry, tabletData, phoneData).problems.length === 0;
  const wrong = judgeCrossShell(entry, tabletData, extra).problems.length > 0;
  if (!correct || !wrong) { ok = false; console.error('专属权限理由归属判定错误：' + key); }
}
const cross2 = judgeCrossShell(entryBad, tabletData, phoneBad);
const gotDrift = cross2.problems.length > 0;
if (!gotDrift) ok = false;
console.log(`  ${gotDrift ? '✅' : '❌'} 未登记 perm_* 漂移 ⇒ 判红（${cross2.problems.length} 处）`);
const tabletExtra = mk('tablet', [['only_tablet', '仅平板']], [['only_tablet', 'Tablet only']]);
const cross3 = judgeCrossShell(entryBad, tabletExtra, phoneData);
const gotTablet = cross3.problems.length > 0;
if (!gotTablet) ok = false;
console.log(`  ${gotTablet ? '✅' : '❌'} tablet 出现 entry 没有的键 ⇒ 判红（${cross3.problems.length} 处）`);

console.log(ok ? '\n✅ 自检通过。' : '\n❌ 自检失败（门禁没牙）。');
process.exit(ok ? 0 : 3);