#!/usr/bin/env node
/**
 * 门禁：跨壳共享字符串键值一致性（R21-6 / LOC-04 收口）。
 *
 * 【背景】R20 本地化审计（HEAD 60334174 基线）确认 entry↔phone 共享 254 键中有 3 处值漂移：
 *   · perm_read_pasteboard_reason —— base 与 en_US 均为 entry/tablet 旧文案，与 phone 不一致；
 *   · perm_vibrate_reason —— en_US 为 phone 旧文案，与 entry/tablet 不一致。
 * `check-resource-parity` 只判键存在性（且把这 1 个键列在白名单里），不比较共享值；
 * 本门禁专门钉住 entry/phone（及 entry/tablet）共享键在 base / en_US 两个公共语言上的值一致性。
 *
 * 【真源】
 *   · perm_read_pasteboard_reason：phone 为准（base/en_US + 六语译文一致，对应 phone 模块
 *     “编辑 → 粘贴” 的运行时授权说明与网页编辑菜单 PASTE 兜底）；
 *   · perm_vibrate_reason：base 三端本来一致，en_US 以 entry/tablet 为准（与 base 及六语
 *     “轻触反馈…自动降级” 对应）。
 *
 * 【判据】
 *   1. entry↔phone 共享键（base 键集交集）的 base 值必须逐字一致；
 *   2. 同键的 en_US 值必须逐字一致；共享键缺 en_US 判红；
 *   3. entry↔tablet 共享键（tablet 是 entry 的子集）base/en_US 值也必须一致；
 *   4. 共享键的 base/en_US 值（两壳四份）：
 *      - 不得为空；
 *      - 不得含 CR(`\r`) / TAB / 结尾换行（多行文案只允许 `\n`）；
 *      - 非白名单键不得有首尾空白（白名单只收已确认为拼接前缀/后缀的共享文案）；
 *      - 占位符（%s / %d / %1$s …）多重集在 base↔en_US 与两壳之间必须一致。
 *   5. **不误报预期差异**：phone 独有 6 个额外语言目录（ja_JP/de_DE/fr_FR/es_ES/ru_RU/pt_PT）
 *      与 entry/tablet 只提供 base/en_US 是既定事实；本门禁只比较两壳都有的
 *      base/en_US，不要求 tablet/entry 补额外语言，也不把 phone 额外语言当漂移；platform
 *      模块的键不在跨壳共享键空间里，其仅 base/en_US 亦不判红。
 *
 * 用法：
 *   node tools/check-shared-string-parity-r21.mjs
 *   node tools/check-shared-string-parity-r21.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检失败。需要 Node 22+。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MODULES = ['entry', 'phone', 'tablet'];
const LOCALES = ['base', 'en_US'];
const SKIP_FILES = new Set(['color.json', 'media.json', 'float.json']);
/** 共享键里已确认为“拼接前缀/后缀”的文案：允许首尾空白，其余键不允许。 */
const AFFIX_ALLOW = new Set([
  'note_workspace_delete_failed',
  'note_archive_failed',
  'note_contract_missing',
  'model_speak_state_prefix',
  'model_tool_a11y_kind_suffix',
  'model_tool_a11y_state_prefix',
  'desktop_core_boot_failed_prefix',
  'desktop_core_runtime_unavailable_prefix'
]);
/** R20 审计确认的 3 处历史漂移（自检变异臂用：必须全部判红）。 */
const HISTORICAL_DRIFT = [
  {
    shell: 'entry', loc: 'base', key: 'perm_read_pasteboard_reason',
    old: '用户主动执行粘贴时读取剪贴板纯文本并插入当前输入框；不会后台读取、读取图片或上传剪贴板内容'
  },
  {
    shell: 'entry', loc: 'en_US', key: 'perm_read_pasteboard_reason',
    old: 'Read plain text from the clipboard only after the user chooses Paste; never read in the background, read images, or upload clipboard content'
  },
  {
    shell: 'phone', loc: 'en_US', key: 'perm_vibrate_reason',
    old: 'Provide subtle haptic feedback when copying, pasting, or starting and stopping meeting recording; gracefully degrade when vibration is unavailable'
  }
];

function elementDir(module, locale) {
  return join(ROOT, module, 'src/main/resources', locale, 'element');
}

function loadLocale(module, locale, dupErrors) {
  const dir = elementDir(module, locale);
  const map = new Map();
  if (!existsSync(dir)) return map;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && !SKIP_FILES.has(f)).sort()) {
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
      if (map.has(item.name)) dupErrors.push(`${module}/${locale}: 资源键重复：${item.name}（${file}）`);
      map.set(item.name, item.value);
    }
  }
  return map;
}

function loadShell(module) {
  const dupErrors = [];
  const base = loadLocale(module, 'base', dupErrors);
  const en = loadLocale(module, 'en_US', dupErrors);
  return { base, en, dupErrors };
}

/** 占位符多重集签名（与 check-resource-parity 同口径，位置参数允许换序）。 */
function placeholderSeq(value) {
  const out = String(value).match(/%(?:\d+\$)?[sd]/g) || [];
  return out.sort().join(',');
}

function clip(s) {
  const t = String(s);
  return t.length > 60 ? t.slice(0, 57) + '…' : t;
}

function hygiene(shell, loc, key, value, out) {
  if (typeof value !== 'string' || value.length === 0) {
    out.push(`${shell}/${loc} 共享键空值：${key}`);
    return;
  }
  if (/[\r\t]/.test(value)) out.push(`${shell}/${loc} 共享键含 CR/TAB（行尾需为 \\n）：${key}`);
  if (/\n$/.test(value)) out.push(`${shell}/${loc} 共享键以换行结尾：${key}`);
  if (!AFFIX_ALLOW.has(key) && value !== value.trim()) {
    out.push(`${shell}/${loc} 共享键首尾有空白（非拼接白名单）：${key} ${JSON.stringify(value)}`);
  }
}

/**
 * 纯函数判据：data = { entry:{base,en,dupErrors}, phone:{...}, tablet:{...} }
 * 只比较两壳都存在的 base/en_US；额外语言目录（phone 六语）与 platform 独有键不参与。
 */
export function judge(data) {
  const out = [];
  for (const m of MODULES) {
    const shell = data[m];
    if (!shell) continue;
    if (Array.isArray(shell.dupErrors)) out.push(...shell.dupErrors);
  }
  const pairs = [['entry', 'phone'], ['entry', 'tablet']];
  const counts = {};
  for (const [a, b] of pairs) {
    const A = data[a];
    const B = data[b];
    if (!A || !B) continue;
    const shared = [...A.base.keys()].filter((k) => B.base.has(k)).sort();
    counts[`${a}-${b}`] = shared.length;
    for (const key of shared) {
      const av = A.base.get(key);
      const bv = B.base.get(key);
      if (av !== bv) {
        out.push(`共享键 base 值漂移：${key}（${a}=${JSON.stringify(clip(av))} / ${b}=${JSON.stringify(clip(bv))}）`);
      }
      const aHasEn = A.en.has(key);
      const bHasEn = B.en.has(key);
      if (!aHasEn) out.push(`${a}/en_US 缺少共享键：${key}`);
      if (!bHasEn) out.push(`${b}/en_US 缺少共享键：${key}`);
      if (aHasEn && bHasEn) {
        const aen = A.en.get(key);
        const ben = B.en.get(key);
        if (aen !== ben) {
          out.push(`共享键 en_US 值漂移：${key}（${a}=${JSON.stringify(clip(aen))} / ${b}=${JSON.stringify(clip(ben))}）`);
        }
      }
      /* 空值/行尾/首尾空白：两壳四份都查 */
      for (const [shell, loc, map] of [[a, 'base', A.base], [b, 'base', B.base], [a, 'en_US', A.en], [b, 'en_US', B.en]]) {
        if (map.has(key)) hygiene(shell, loc, key, map.get(key), out);
      }
      /* 占位符：base↔en_US 以及跨壳必须一致 */
      const seqs = [];
      if (A.base.has(key)) seqs.push([`${a}/base`, placeholderSeq(A.base.get(key))]);
      if (B.base.has(key)) seqs.push([`${b}/base`, placeholderSeq(B.base.get(key))]);
      if (aHasEn) seqs.push([`${a}/en_US`, placeholderSeq(A.en.get(key))]);
      if (bHasEn) seqs.push([`${b}/en_US`, placeholderSeq(B.en.get(key))]);
      const ref = seqs[0];
      for (const [label, seq] of seqs.slice(1)) {
        if (seq !== ref[1]) {
          out.push(`共享键占位符不一致：${key}（${ref[0]}=[${ref[1]}] ${label}=[${seq}]）`);
        }
      }
    }
  }
  return { problems: out, counts };
}

function judgeDisk() {
  const data = {};
  for (const m of MODULES) data[m] = loadShell(m);
  return { data, ...judge(data) };
}

const real = judgeDisk();

if (!process.argv.includes('--self-test')) {
  if (real.problems.length > 0) {
    console.error(`❌ 跨壳共享字符串门禁失败（${real.problems.length} 处）：`);
    for (const p of real.problems) console.error(`   · ${p}`);
    process.exit(1);
  }
  console.log(`✅ 通过：entry↔phone 共享 ${real.counts['entry-phone']} 键、entry↔tablet 共享 ${real.counts['entry-tablet']} 键，`
    + 'base/en_US 值一致、无空值/行尾/首尾空白/占位符问题；phone 额外 6 语与 platform 仅 base/en 不误报。');
  process.exit(0);
}

/* ------------------------------ 自检 ------------------------------ */
console.log('--self-test：基线 + 历史漂移变异臂必须判红，预期差异必须判绿 --');
let ok = real.problems.length === 0;
console.log(`  基线（磁盘）：${real.problems.length} 处问题（应为 0）；共享键 entry↔phone=${real.counts['entry-phone']} entry↔tablet=${real.counts['entry-tablet']}`);
for (const p of real.problems) console.log(`     · ${p}`);
if (!ok) {
  console.error('\n❌ 自检前置失败：当前源码/资源本就判红，先修真实漂移再谈自检。');
  process.exit(3);
}

function cloneShell(shell) {
  return {
    base: new Map(shell.base),
    en: new Map(shell.en),
    dupErrors: [...(shell.dupErrors || [])]
  };
}
function cloneData(data) {
  return {
    entry: cloneShell(data.entry),
    phone: cloneShell(data.phone),
    tablet: cloneShell(data.tablet)
  };
}
function mkShell(basePairs, enPairs) {
  return { base: new Map(basePairs), en: new Map(enPairs), dupErrors: [] };
}

const baseData = cloneData(real.data);
const arms = [];
function arm(label, run, shouldRed) {
  const res = judge(run());
  const red = res.problems.length > 0;
  const good = shouldRed ? red : !red;
  arms.push({ label, good, shouldRed, res });
}

/* 1) 3 处历史漂移：把正确值改回旧值，必须判红且点名键 */
for (const drift of HISTORICAL_DRIFT) {
  arm(`历史漂移还原：${drift.shell}/${drift.loc} ${drift.key}`, () => {
    const d = cloneData(baseData);
    const map = drift.loc === 'base' ? d[drift.shell].base : d[drift.shell].en;
    if (map.get(drift.key) === drift.old) {
      throw new Error(`自检失效：${drift.key} 当前值已等于旧值，无法构造漂移变异`);
    }
    map.set(drift.key, drift.old);
    return d;
  }, true);
  arms[arms.length - 1].check = (res) => res.problems.some((p) => p.includes(drift.key) && p.includes('值漂移'));
}

/* 2) 卫生类变异（两壳同步改，确保命中的是卫生判据而不是值漂移） */
arm('共享键空值（两壳同为 ""）', () => {
  const d = cloneData(baseData);
  d.entry.base.set('perm_read_pasteboard_reason', '');
  d.phone.base.set('perm_read_pasteboard_reason', '');
  return d;
}, true);
arm('共享键含 CR 行尾（两壳同为 "A\\r\\nB"）', () => {
  const d = cloneData(baseData);
  d.entry.base.set('perm_read_pasteboard_reason', 'A\r\nB');
  d.phone.base.set('perm_read_pasteboard_reason', 'A\r\nB');
  return d;
}, true);
arm('共享键以换行结尾（两壳同为 "A\\n"）', () => {
  const d = cloneData(baseData);
  d.entry.base.set('perm_read_pasteboard_reason', 'A\n');
  d.phone.base.set('perm_read_pasteboard_reason', 'A\n');
  return d;
}, true);
arm('非白名单共享键尾随空格（两壳同为 "A "）', () => {
  const d = cloneData(baseData);
  d.entry.base.set('perm_read_pasteboard_reason', 'A ');
  d.phone.base.set('perm_read_pasteboard_reason', 'A ');
  return d;
}, true);
arm('共享键占位符 base/en 不一致（%s 丢失）', () => {
  const d = cloneData(baseData);
  d.entry.base.set('perm_read_pasteboard_reason', '读取 %s');
  d.phone.base.set('perm_read_pasteboard_reason', '读取 %s');
  d.entry.en.set('perm_read_pasteboard_reason', 'Read text');
  d.phone.en.set('perm_read_pasteboard_reason', 'Read text');
  return d;
}, true);
arm('共享键缺 en_US', () => {
  const d = cloneData(baseData);
  d.phone.en.delete('perm_read_pasteboard_reason');
  return d;
}, true);
arm('tablet 共享键值与 entry 漂移', () => {
  const d = cloneData(baseData);
  d.tablet.base.set('perm_read_pasteboard_reason', '旧文案');
  return d;
}, true);

/* 3) 预期差异/正常结构必须判绿 */
arm('白名单拼接后缀带尾随空格（两壳一致）', () => {
  const d = cloneData(baseData);
  for (const m of ['entry', 'phone', 'tablet']) {
    d[m].en.set('note_workspace_delete_failed', 'Failed: ');
    d[m].base.set('note_workspace_delete_failed', '失败：');
  }
  return d;
}, false);
arm('entry 独有桌面 perm_* 键不算共享漂移', () => {
  const d = cloneData(baseData);
  d.entry.base.set('perm_desktop_only_demo', '桌面专属');
  d.entry.en.set('perm_desktop_only_demo', 'Desktop only');
  d.tablet.base.set('perm_desktop_only_demo', '桌面专属');
  d.tablet.en.set('perm_desktop_only_demo', 'Desktop only');
  return d;
}, false);
arm('phone 额外 6 语与 entry/tablet 只有 base/en 不误报', () => {
  const d = cloneData(baseData);
  d.phone.extraLocales = { ja_JP: new Map([['perm_read_pasteboard_reason', '編集']]) };
  d.platform = mkShell([['platform_only_demo', '平台独有']], [['platform_only_demo', 'Platform only']]);
  return d;
}, false);
arm('tablet 为 entry 子集且只有 base/en 判绿', () => {
  const d = cloneData(baseData);
  for (const k of [...d.tablet.base.keys()]) {
    if (k === 'perm_vibrate_reason') continue;
    d.tablet.base.delete(k);
    d.tablet.en.delete(k);
  }
  return d;
}, false);
arm('两壳完全相同的干净合成数据判绿', () => ({
  entry: mkShell([['a', '甲 %s'], ['perm_vibrate_reason', 'V']], [['a', 'A %s'], ['perm_vibrate_reason', 'V']]),
  phone: mkShell([['a', '甲 %s'], ['perm_vibrate_reason', 'V']], [['a', 'A %s'], ['perm_vibrate_reason', 'V']]),
  tablet: mkShell([['a', '甲 %s']], [['a', 'A %s']])
}), false);

let bad = 0;
for (const a of arms) {
  let pass = a.good;
  if (pass && a.shouldRed && a.check) pass = a.check(a.res);
  if (!pass) {
    bad++;
    console.error(`  ❌ ${a.label} ⇒ 期望${a.shouldRed ? '判红' : '判绿'}，实际问题 ${a.res.problems.length} 条`);
    for (const p of a.res.problems.slice(0, 4)) console.error(`       · ${p}`);
  } else {
    console.log(`  ✅ ${a.label} ⇒ ${a.shouldRed ? `判红（${a.res.problems.length} 条）` : '判绿'}`);
  }
}
if (bad > 0) {
  console.error(`\n❌ 自检失败：${bad}/${arms.length} 个变异臂不符合预期。`);
  process.exit(3);
}
console.log(`\n✅ 自检通过：${arms.length} 条变异臂全部符合预期（3 处历史漂移 + 卫生/缺键/平板漂移判红；额外语言/platform/白名单判绿）。`);
process.exit(0);