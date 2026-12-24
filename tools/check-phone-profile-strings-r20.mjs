#!/usr/bin/env node
/**
 * 第 20 轮任务 L 门禁：手机 6 语言 profile 引用键（form_display_name / form_description / shortcut_new_session）。
 *
 * 【钉什么】
 *   REFS    phone/src/main/resources/base/profile/*.json 里的 $string: 引用必须能解析到 base/en 键；
 *           且三个已知 profile 引用键仍在（防止 profile 改动使覆盖失钉）。
 *   BASE    base/en string.json 无重名、键集一致、值非空；profile 引用键在 base/en 均有非空值。
 *   PARITY  6 语言目录（ja_JP/de_DE/fr_FR/es_ES/ru_RU/pt_PT）存在、无重名、六语键集一致、
 *           均为 base 键子集（不出现孤儿/漂移键）。
 *   PROFILE 三个 profile 引用键在 6 语言全部存在且非空；占位符（%s/%d）与 base 一致；
 *           非 ja 不含中文；ja/六语均不得直接照抄 base 中文原文；无首尾空白。
 *
 * 用法：
 *   node tools/check-phone-profile-strings-r20.mjs
 *   node tools/check-phone-profile-strings-r20.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RES = 'phone/src/main/resources';
const LOCALES = ['ja_JP', 'de_DE', 'fr_FR', 'es_ES', 'ru_RU', 'pt_PT'];
const PROFILE_KEYS = ['form_display_name', 'form_description', 'shortcut_new_session'];
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
const ph = (s) => (String(s).match(/%[sd]/g) || []).join(',');

function readIf(rel) {
  const p = join(ROOT, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}

export function judge(data) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const { profiles, strings } = data;

  /* ---------- REFS：profile JSON 的 $string: 引用 ---------- */
  const refs = new Map();
  let profileFiles = 0;
  for (const [rel, text] of Object.entries(profiles)) {
    if (typeof text !== 'string') continue;
    profileFiles++;
    if (text.trim().length === 0) continue;
    for (const m of text.matchAll(/\$string:([A-Za-z0-9_]+)/g)) {
      if (!refs.has(m[1])) refs.set(m[1], []);
      refs.get(m[1]).push(rel);
    }
  }
  need('REFS', profileFiles > 0, '未读到任何 phone base/profile JSON');
  for (const k of PROFILE_KEYS) {
    need('REFS', refs.has(k), `profile JSON 未引用 ${k}（覆盖失钉或引用被改名）`);
  }

  /* ---------- BASE ---------- */
  const base = strings.base;
  const en = strings.en_US;
  need('BASE', base && Array.isArray(base.string), '缺 phone base string.json');
  need('BASE', en && Array.isArray(en.string), '缺 phone en_US string.json');
  const bm = new Map();
  const em = new Map();
  if (base && Array.isArray(base.string)) {
    need('BASE', new Set(base.string.map((x) => x.name)).size === base.string.length, 'base string.json 存在重名键');
    for (const x of base.string) bm.set(x.name, x.value);
  }
  if (en && Array.isArray(en.string)) {
    need('BASE', new Set(en.string.map((x) => x.name)).size === en.string.length, 'en_US string.json 存在重名键');
    for (const x of en.string) em.set(x.name, x.value);
  }
  need('BASE', bm.size === em.size && [...bm.keys()].every((k) => em.has(k)), 'base/en string 键集合不一致');
  for (const [k, where] of refs) {
    need('REFS', bm.has(k), `profile 引用键在 base 缺失：${k}（${where.join(', ')}）`);
    need('EN', em.has(k) && typeof em.get(k) === 'string' && em.get(k).length > 0, `profile 引用键在 en_US 缺失或为空：${k}`);
  }

  /* ---------- PARITY：六语言目录与键集 ---------- */
  const localeMaps = {};
  let refSet = null;
  for (const l of LOCALES) {
    const j = strings[l];
    need('PARITY', j !== null && j !== undefined && Array.isArray(j.string), `缺少语言目录 ${l}`);
    if (!j || !Array.isArray(j.string)) continue;
    const names = j.string.map((x) => x.name);
    need('PARITY', new Set(names).size === names.length, `${l} string.json 存在重名键`);
    for (const k of names) {
      need('PARITY', bm.has(k), `${l} 含 base 不存在的多余键：${k}`);
    }
    const set = [...new Set(names)].sort();
    if (refSet === null) refSet = set;
    else need('PARITY', set.length === refSet.length && set.every((k, i) => k === refSet[i]),
      `${l} 键集与 ja_JP 不一致（${set.length} vs ${refSet.length}）`);
    localeMaps[l] = new Map(j.string.map((x) => [x.name, x.value]));
  }

  /* ---------- PROFILE：三个引用键在六语言中的译文质量 ---------- */
  for (const l of LOCALES) {
    const m = localeMaps[l];
    if (!m) continue;
    for (const k of PROFILE_KEYS) {
      const v = m.get(k);
      need('PROFILE', typeof v === 'string' && v.length > 0, `${l} 缺 profile 引用键 ${k}`);
      if (typeof v !== 'string' || v.length === 0) continue;
      const bv = bm.get(k);
      need('PROFILE', ph(v) === ph(bv), `${l} 占位符与 base 不一致：${k}`);
      if (l !== 'ja_JP') need('PROFILE', !CJK.test(v), `${l} profile 引用键含中文：${k}`);
      if (typeof bv === 'string' && CJK.test(bv)) {
        need('PROFILE', v !== bv, `${l} profile 引用键照抄 base 中文原文：${k}`);
      }
      need('PROFILE', v.trim() === v, `${l} profile 引用键存在首尾空白：${k}`);
    }
  }
  return fails;
}

function load() {
  const profiles = {};
  const dir = join(ROOT, RES, 'base/profile');
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.json')) profiles[`${RES}/base/profile/${name}`] = readFileSync(join(dir, name), 'utf8');
    }
  }
  const strings = {};
  for (const l of ['base', 'en_US', ...LOCALES]) {
    const text = readIf(`${RES}/${l}/element/string.json`);
    let j = null;
    if (text !== null) {
      try { j = JSON.parse(text); } catch (e) { j = null; }
    }
    strings[l] = j;
  }
  return { profiles, strings };
}

function selfTest(data) {
  const baseFails = judge(data);
  if (baseFails.length > 0) {
    console.error('自检前置失败：当前资源本就判红：\n' + baseFails.map((x) => '  ' + x).join('\n'));
    return 3;
  }
  const arms = [];
  const mutate = (tag, name, edit, expect) => {
    const copy = structuredClone(data);
    edit(copy);
    const fails = judge(copy);
    arms.push({ tag, name, red: fails.some((f) => f.startsWith(`[${tag}]`) && expect.test(f)), fails });
  };
  const dropKey = (l, k) => (d) => {
    d.strings[l].string = d.strings[l].string.filter((x) => x.name !== k);
  };
  const setKey = (l, k, v) => (d) => {
    d.strings[l].string = d.strings[l].string.map((x) => (x.name === k ? { ...x, value: v } : x));
  };

  /* 旧三缺键状态：六语各任选一缺键臂（对应 R19-4 报告 P2-2 的旧资源） */
  mutate('PROFILE', 'ja_JP 缺 form_display_name', dropKey('ja_JP', 'form_display_name'), /缺 profile 引用键 form_display_name/);
  mutate('PROFILE', 'de_DE 缺 form_description', dropKey('de_DE', 'form_description'), /缺 profile 引用键 form_description/);
  mutate('PROFILE', 'fr_FR 缺 shortcut_new_session', dropKey('fr_FR', 'shortcut_new_session'), /缺 profile 引用键 shortcut_new_session/);
  mutate('PROFILE', 'es_ES 缺 form_display_name', dropKey('es_ES', 'form_display_name'), /缺 profile 引用键 form_display_name/);
  mutate('PROFILE', 'ru_RU 缺 form_description', dropKey('ru_RU', 'form_description'), /缺 profile 引用键 form_description/);
  mutate('PROFILE', 'pt_PT 缺 shortcut_new_session', dropKey('pt_PT', 'shortcut_new_session'), /缺 profile 引用键 shortcut_new_session/);
  /* 译文质量 */
  mutate('PROFILE', 'de_DE 空译文', setKey('de_DE', 'shortcut_new_session', ''), /缺 profile 引用键 shortcut_new_session/);
  mutate('PROFILE', 'de_DE 含中文', setKey('de_DE', 'form_display_name', 'DSHM 会话'), /含中文/);
  mutate('PROFILE', 'ja_JP 照抄 base 中文', setKey('ja_JP', 'form_description', data.strings.base.string.find((x) => x.name === 'form_description').value), /照抄 base 中文原文/);
  mutate('PROFILE', 'fr_FR 占位符漂移', setKey('fr_FR', 'form_description', 'Progression %s'), /占位符与 base 不一致/);
  mutate('PROFILE', 'pt_PT 首尾空白', setKey('pt_PT', 'shortcut_new_session', ' Nova sessão'), /首尾空白/);
  /* 目录/键集 */
  mutate('PARITY', 'fr_FR 缺整个目录', (d) => { d.strings.fr_FR = null; }, /缺少语言目录 fr_FR/);
  mutate('PARITY', 'ja_JP 含多余键', (d) => { d.strings.ja_JP.string.push({ name: 'orphan_r20_key', value: 'x' }); }, /多余键/);
  mutate('PARITY', 'ru_RU 重名键', (d) => { d.strings.ru_RU.string.push({ ...d.strings.ru_RU.string[0] }); }, /重名键/);
  /* 引用/基础键 */
  mutate('REFS', 'profile 去掉 shortcut_new_session 引用', (d) => {
    for (const k of Object.keys(d.profiles)) {
      if (k.endsWith('shortcuts_config.json')) d.profiles[k] = d.profiles[k].replace('$string:shortcut_new_session', '$string:other_key');
    }
  }, /profile JSON 未引用 shortcut_new_session/);
  mutate('REFS', 'profile 引用 base 不存在的键', (d) => {
    for (const k of Object.keys(d.profiles)) {
      if (k.endsWith('form_config.json')) d.profiles[k] = d.profiles[k].replace('$string:form_description', '$string:form_description_missing');
    }
  }, /在 base 缺失/);
  mutate('EN', 'en_US 缺 form_display_name', dropKey('en_US', 'form_display_name'), /在 en_US 缺失/);
  mutate('REFS', 'base 缺 form_description', dropKey('base', 'form_description'), /在 base 缺失/);

  let bad = 0;
  for (const arm of arms) {
    if (arm.red) console.log(`  ✅ ${arm.tag} · ${arm.name} ⇒ 判红（${arm.fails.length} 条）`);
    else {
      bad++;
      console.error(`  ❌ ${arm.tag} · ${arm.name} 变异未判红`);
      console.error('     ' + arm.fails.join('\n     '));
    }
  }
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad}/${arms.length} 个变异臂未判红。`);
    return 3;
  }
  console.log(`\n✅ 自检通过：${arms.length} 条变异臂全部判红。`);
  return 0;
}

const data = load();
if (process.argv.includes('--self-test')) {
  process.exit(selfTest(data));
}
const fails = judge(data);
if (fails.length > 0) {
  console.error('❌ check-phone-profile-strings-r20 判红 ' + fails.length + ' 条：');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
try {
  const baseMap = new Map(data.strings.base.string.map((x) => [x.name, x.value]));
  const counts = ['base', 'en_US', ...LOCALES].map((l) => `${l}=${data.strings[l].string.length}`).join(' / ');
  const refs = new Set();
  for (const text of Object.values(data.profiles)) for (const m of text.matchAll(/\$string:([A-Za-z0-9_]+)/g)) refs.add(m[1]);
  console.log(`✅ 通过：phone profile 引用键 ${refs.size} 个（含 ${PROFILE_KEYS.join('/')}）在 base/en + 6 语言全部覆盖；${counts}。`);
} catch (e) {
  console.error('❌ 汇总输出异常：' + (e && e.stack ? e.stack : String(e)));
  process.exit(1);
}