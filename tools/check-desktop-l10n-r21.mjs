#!/usr/bin/env node
/**
 * 第 21 轮任务 4 门禁：DesktopHostActions 与 5 个桌面模型兜底中文本地化（R21-desktop-l10n）。
 *
 * 【钉什么】
 *   RES     entry base/en_US 的 desktop_desktop_l10n_r21.json 存在、可解析、无重名键、键集一致且
 *           恰好覆盖 15 个任务键；值非空、无首尾空白、占位符一致；en_US 不含任何中文/全角字符。
 *   REFS    6 个受检文件各自引用映射到的资源键（`app.string.<key>`），缺一即红。
 *   CLEAN   6 个受检文件去掉注释后的代码中不得残留中文字符串字面量（旧写死中文判红）；
 *           `$r('app.string.desktop_l10n_r21_*')` 的兜底字符串不得含中文（不在英文环境回落中文）。
 *   HELPERS 6 个文件各含基于 AppStorage/OPEN_LINK_CTX_KEY + resourceManager.getStringSync 的读取 helper，
 *           且 helper 在无上下文/读不到时返回英文 fallback 参数（不硬编码中文）。
 *
 * 用法：
 *   node tools/check-desktop-l10n-r21.mjs
 *   node tools/check-desktop-l10n-r21.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RES = 'entry/src/main/resources';
const RES_FILE = 'desktop_desktop_l10n_r21.json';
const D = 'entry/src/main/ets/desktop/';
const TARGETS = {
  hostActions: D + 'DesktopHostActions.ets',
  references: D + 'DesktopReferences.ets',
  plan: D + 'DesktopPlan.ets',
  sessionArchive: D + 'DesktopSessionArchive.ets',
  toolLog: D + 'DesktopToolLog.ets',
  artifacts: D + 'DesktopArtifacts.ets'
};
/** key -> 必须引用该资源的受检文件 key */
const KEY_REFS = {
  desktop_l10n_r21_host_unsupported_action: 'hostActions',
  desktop_l10n_r21_host_bytes_unsupported: 'hostActions',
  desktop_l10n_r21_schedule_conflict: 'hostActions',
  desktop_l10n_r21_schedule_execution_pending: 'hostActions',
  desktop_l10n_r21_schedule_not_found: 'hostActions',
  desktop_l10n_r21_host_request_failed: 'hostActions',
  desktop_l10n_r21_host_application_failed: 'hostActions',
  desktop_l10n_r21_host_overridden: 'hostActions',
  desktop_l10n_r21_host_cancelled: 'hostActions',
  desktop_l10n_r21_reference_workspace: 'references',
  desktop_l10n_r21_unnamed_session: 'references',
  desktop_l10n_r21_plan_title: 'plan',
  desktop_l10n_r21_unnamed_activity: 'sessionArchive',
  desktop_l10n_r21_tool_call_fallback: 'toolLog',
  desktop_l10n_r21_diff_fragment: 'artifacts'
};
const KEYS = Object.keys(KEY_REFS);
const HELPER = {
  hostActions: 'desktopHostActionText',
  references: 'desktopReferencesText',
  plan: 'desktopPlanText',
  sessionArchive: 'desktopArchiveActivityText',
  toolLog: 'desktopToolLogText',
  artifacts: 'desktopArtifactsText'
};
const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const PLACEHOLDER = /%(?:\d+\$)?[sd]/g;

function readIf(rel) {
  const p = join(ROOT, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}

/** 去掉 // 与 /* *\/ 注释，保留字符串内容（单/双/模板字符串，含转义）。 */
export function stripComments(source) {
  let out = '';
  let i = 0;
  let quote = '';
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote !== '') {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) { out += next; i += 2; continue; }
      if (ch === quote) { quote = ''; }
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') { i += 1; }
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) { i += 1; }
      i += 2;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; }
    out += ch;
    i += 1;
  }
  return out;
}

/** 提取代码中的字符串字面量（去注释后）。 */
export function stringLiterals(code) {
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(code)) !== null) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}

export function judge(data) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const { resources, sources } = data;

  /* ---------- RES ---------- */
  const base = resources.base;
  const en = resources.en_US;
  need('RES', base && Array.isArray(base.string), `缺 base ${RES_FILE}`);
  need('RES', en && Array.isArray(en.string), `缺 en_US ${RES_FILE}`);
  const bm = new Map();
  const em = new Map();
  if (base && Array.isArray(base.string)) {
    need('RES', new Set(base.string.map((x) => x.name)).size === base.string.length, `base ${RES_FILE} 存在重名键`);
    for (const x of base.string) bm.set(x.name, x.value);
  }
  if (en && Array.isArray(en.string)) {
    need('RES', new Set(en.string.map((x) => x.name)).size === en.string.length, `en_US ${RES_FILE} 存在重名键`);
    for (const x of en.string) em.set(x.name, x.value);
  }
  need('RES', bm.size === KEYS.length && KEYS.every((k) => bm.has(k)),
    `base ${RES_FILE} 键集应恰好为 ${KEYS.length} 个任务键（实际 ${bm.size}）`);
  need('RES', em.size === bm.size && [...bm.keys()].every((k) => em.has(k)),
    `base/en ${RES_FILE} 键集合不一致`);
  for (const k of KEYS) {
    const bv = bm.get(k);
    const ev = em.get(k);
    need('RES', typeof bv === 'string' && bv.trim().length > 0 && bv.trim() === bv, `base ${k} 缺失/为空/有首尾空白`);
    need('RES', typeof ev === 'string' && ev.trim().length > 0 && ev.trim() === ev, `en_US ${k} 缺失/为空/有首尾空白`);
    if (typeof ev === 'string') {
      need('RES', !CJK.test(ev), `en_US ${k} 含中文/全角字符：${ev}`);
      need('RES', (ev.match(PLACEHOLDER) || []).join(',') === (String(bv ?? '').match(PLACEHOLDER) || []).join(','),
        `en_US ${k} 占位符与 base 不一致`);
    }
    if (typeof bv === 'string') need('RES', CJK.test(bv), `base ${k} 应为中文原文案`);
  }

  /* ---------- REFS / CLEAN / HELPERS ---------- */
  for (const [key, rel] of Object.entries(TARGETS)) {
    const raw = sources[key];
    need('REFS', typeof raw === 'string' && raw.length > 0, `缺少受检文件 ${rel}`);
    if (typeof raw !== 'string' || raw.length === 0) continue;
    const code = stripComments(raw);

    for (const [resKey, owner] of Object.entries(KEY_REFS)) {
      if (owner !== key) continue;
      need('REFS', code.includes(`$r('app.string.${resKey}')`), `${rel} 未引用资源 app.string.${resKey}`);
    }

    const literals = stringLiterals(code);
    for (const lit of literals) {
      need('CLEAN', !CJK.test(lit), `${rel} 代码仍含中文字符串字面量：${JSON.stringify(lit)}`);
    }

    const helper = HELPER[key];
    need('HELPERS', code.includes(`function ${helper}(key: Resource, fallback: string): string`),
      `${rel} 缺少资源读取 helper ${helper}`);
    const helperAt = code.indexOf(`function ${helper}(`);
    if (helperAt >= 0) {
      const head = code.slice(helperAt, helperAt + 700);
      need('HELPERS', head.includes('context.resourceManager.getStringSync(key.id)'),
        `${helper} 未按 getStringSync(.id) 读取应用语言资源`);
      need('HELPERS', head.includes('return fallback;'), `${helper} 读不到资源时未回落英文 fallback 参数`);
      need('HELPERS', !CJK.test(stringLiterals(head).join('')), `${helper} 兜底含中文`);
    }
  }
  return fails;
}

function load() {
  const resources = {};
  for (const loc of ['base', 'en_US']) {
    const text = readIf(`${RES}/${loc}/element/${RES_FILE}`);
    let parsed = null;
    if (text !== null) {
      try { parsed = JSON.parse(text); } catch (_) { parsed = null; }
    }
    resources[loc] = parsed;
  }
  const sources = {};
  for (const [key, rel] of Object.entries(TARGETS)) sources[key] = readIf(rel);
  return { resources, sources };
}

function selfTest(data) {
  const baseFails = judge(data);
  if (baseFails.length > 0) {
    console.error('自检前置失败：当前工作树本就判红：\n' + baseFails.map((x) => '  ' + x).join('\n'));
    return 3;
  }
  const arms = [];
  const mutate = (tag, name, edit, expect) => {
    const copy = structuredClone(data);
    edit(copy);
    const fails = judge(copy);
    arms.push({ tag, name, red: fails.some((f) => f.startsWith(`[${tag}]`) && expect.test(f)), fails });
  };
  const replaceSource = (key, from, to) => (d) => {
    d.sources[key] = d.sources[key].replace(from, to);
  };
  const setRes = (loc, k, v) => (d) => {
    d.resources[loc].string = d.resources[loc].string.map((x) => (x.name === k ? { ...x, value: v } : x));
  };
  const dropRes = (loc, k) => (d) => {
    d.resources[loc].string = d.resources[loc].string.filter((x) => x.name !== k);
  };

  /* 旧中文回归臂：每文件把资源调用还原为写死中文 */
  mutate('CLEAN', 'DesktopHostActions 还原 schedule_conflict 中文',
    replaceSource('hostActions',
      "desktopHostActionText($r('app.string.desktop_l10n_r21_schedule_conflict'),\n      'The task was modified in another window. Refresh and try again.')",
      "'任务已在其他窗口修改，请刷新后重试'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopHostActions 还原宿主请求失败中文',
    replaceSource('hostActions',
      "desktopHostActionText($r('app.string.desktop_l10n_r21_host_request_failed'),\n      'The host request failed')",
      "'宿主请求失败'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopHostActions 还原协议不支持中文',
    replaceSource('hostActions',
      "desktopHostActionText($r('app.string.desktop_l10n_r21_host_unsupported_action'),\n          'The current host protocol does not provide this action')",
      "'当前宿主协议不提供此操作'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopReferences 还原工作区中文',
    replaceSource('references',
      "desktopReferencesText(\n    $r('app.string.desktop_l10n_r21_reference_workspace'), 'Workspace')",
      "'工作区'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopReferences 还原未命名会话中文',
    replaceSource('references',
      "desktopReferencesText($r('app.string.desktop_l10n_r21_unnamed_session'), 'Untitled session')",
      "'未命名会话'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopPlan 还原计划中文',
    replaceSource('plan',
      "desktopPlanText($r('app.string.desktop_l10n_r21_plan_title'), 'Plan')",
      "'计划'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopSessionArchive 还原未命名中文',
    replaceSource('sessionArchive',
      "desktopArchiveActivityText($r('app.string.desktop_l10n_r21_unnamed_activity'), 'Unnamed')",
      "'未命名'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopToolLog 还原工具调用中文',
    replaceSource('toolLog',
      "desktopToolLogText($r('app.string.desktop_l10n_r21_tool_call_fallback'), 'Tool call')",
      "'工具调用'"),
    /中文字符串字面量/);
  mutate('CLEAN', 'DesktopArtifacts 还原改动片段中文',
    replaceSource('artifacts',
      "desktopArtifactsText($r('app.string.desktop_l10n_r21_diff_fragment'), 'Changes recorded by the tool')",
      "'工具记录的改动片段'"),
    /中文字符串字面量/);

  /* 英文环境回落中文臂：fallback 改成中文 */
  mutate('CLEAN', 'DesktopPlan 英文 fallback 写成中文',
    replaceSource('plan',
      "desktopPlanText($r('app.string.desktop_l10n_r21_plan_title'), 'Plan')",
      "desktopPlanText($r('app.string.desktop_l10n_r21_plan_title'), '计划')"),
    /中文字符串字面量/);

  /* 资源/引用/helper 回归臂 */
  mutate('REFS', 'DesktopToolLog 去掉资源引用',
    replaceSource('toolLog', "$r('app.string.desktop_l10n_r21_tool_call_fallback')", '$r(\'\')'),
    /未引用资源 app\.string\.desktop_l10n_r21_tool_call_fallback/);
  mutate('RES', 'en_US 写入中文',
    setRes('en_US', 'desktop_l10n_r21_plan_title', '计划'),
    /含中文/);
  mutate('RES', 'en_US 缺键',
    dropRes('en_US', 'desktop_l10n_r21_diff_fragment'),
    /键集合不一致|缺失|为空/);
  mutate('RES', 'base 多出孤儿键',
    (d) => { d.resources.base.string.push({ name: 'desktop_l10n_r21_orphan', value: '多余' }); },
    /键集应恰好/);
  mutate('RES', 'en_US 首尾空白',
    setRes('en_US', 'desktop_l10n_r21_unnamed_session', ' Untitled session '),
    /首尾空白/);
  mutate('HELPERS', 'DesktopReferences 去掉 getStringSync',
    replaceSource('references', 'context.resourceManager.getStringSync(key.id)', 'context.resourceManager.getStringSync(0)'),
    /getStringSync\(\.id\)/);
  mutate('HELPERS', 'DesktopArtifacts helper 去掉 fallback 返回',
    replaceSource('artifacts', 'return fallback;', 'return \'\';'),
    /未回落英文 fallback/);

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
  console.error('❌ check-desktop-l10n-r21 判红 ' + fails.length + ' 条：');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log(`✅ 通过：desktop_desktop_l10n_r21 base/en 各 ${KEYS.length} 键；6 个受检文件无中文字符串字面量，资源引用与英文回落齐全。`);