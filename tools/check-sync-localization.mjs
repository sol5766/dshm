#!/usr/bin/env node
/**
 * 门禁：sync/* 本地化收口（R14-10 / R13 LOC-09）。
 *
 * 【为什么需要它】sync/* 的状态 / 进度 / 错误 / 确认文案已全部迁到 platform HAR 资源；
 * 如果以后有人图省事往 sync/*.ets 里重新塞中文字面量，或只补了 base 忘了 en_US、
 * 占位符数量不一致（运行时把配置名/错误详情吞掉），编译和云同步口径门禁都不一定拦得住。
 *
 * 【判据】
 *   1. `platform/src/main/ets/sync/*.ets` 非注释代码里不得出现中文字符（注释保留中文说明）；
 *   2. 代码引用的每个 `app.string.<key>` 必须在 platform base 与 en_US 同时存在；
 *   3. 中英文占位符（%1$s / %1$d …）序列必须一致；en_US 值不得含中文；
 *   4. 同步层引用的资源键统一使用 `platform_sync_` 前缀（属于 platform HAR，不改 entry/phone）。
 *
 * 用法：
 *   node tools/check-sync-localization.mjs
 *   node tools/check-sync-localization.mjs --self-test
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SYNC_DIR = 'platform/src/main/ets/sync';
const BASE = 'platform/src/main/resources/base/element/string.json';
const EN = 'platform/src/main/resources/en_US/element/string.json';
const CJK = /[\u4e00-\u9fff]/;
/** 纯数据/JSON 序列化文件：不含用户可见文案，天然不需要引用资源键（但仍受“无非注释中文”约束）。 */
const NO_TEXT_FILES = new Set(['SyncState.ets']);

/** 把注释替换成空格（保留字符串与换行），用于判断非注释代码里是否还有中文。 */
function stripComments(src) {
  let out = '';
  let i = 0;
  let state = 'code';
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (state === 'code') {
      if (c === '/' && d === '/') { state = 'line'; out += '  '; i += 2; continue; }
      if (c === '/' && d === '*') { state = 'block'; out += '  '; i += 2; continue; }
      if (c === "'") state = 'sq';
      else if (c === '"') state = 'dq';
      else if (c === '`') state = 'tpl';
      out += c; i += 1; continue;
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; out += '\n'; } else out += ' ';
      i += 1; continue;
    }
    if (state === 'block') {
      if (c === '*' && d === '/') { state = 'code'; out += '  '; i += 2; continue; }
      out += c === '\n' ? '\n' : ' ';
      i += 1; continue;
    }
    /* 字符串内保留内容；转义字符整体保留，避免把 \" 误判成字符串结束 */
    if (c === '\\') { out += c + (d ?? ''); i += 2; continue; }
    if ((state === 'sq' && c === "'") || (state === 'dq' && c === '"') || (state === 'tpl' && c === '`')) {
      state = 'code';
    }
    out += c; i += 1;
  }
  return out;
}

function placeholderSeq(value) {
  const out = [];
  const re = /%(\d+)\$([sd])/g;
  let m;
  while ((m = re.exec(String(value))) !== null) out.push(m[1] + m[2]);
  return out.join(',');
}

/** 对单个文件做静态判据；返回问题列表。 */
function judgeSource(file, src, baseMap, enMap) {
  const out = [];
  const code = stripComments(src);
  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (CJK.test(lines[i])) {
      out.push(`[${file}:${i + 1}] 非注释代码里仍有中文字面量（用户文案必须进 platform 资源）`);
    }
  }
  const keys = new Set();
  for (const m of code.matchAll(/app\.string\.([A-Za-z0-9_]+)/g)) keys.add(m[1]);
  if (keys.size === 0 && !NO_TEXT_FILES.has(file)) out.push(`[${file}] 没有引用任何 platform 资源键（文案是否被改回硬编码？）`);
  for (const key of [...keys].sort()) {
    if (!key.startsWith('platform_sync_')) {
      out.push(`[${file}] 引用了非 platform_sync_ 前缀的资源键：${key}`);
    }
    const hasBase = baseMap.has(key);
    const hasEn = enMap.has(key);
    if (!hasBase || !hasEn) {
      out.push(`[${file}] 资源键缺失：${key}（base=${hasBase}, en_US=${hasEn}）`);
      continue;
    }
    const zh = baseMap.get(key);
    const en = enMap.get(key);
    if (String(zh).length === 0 || String(en).length === 0) {
      out.push(`[${file}] 资源值为空：${key}`);
    }
    if (CJK.test(String(en))) out.push(`[${file}] en_US 仍含中文：${key}`);
    if (placeholderSeq(zh) !== placeholderSeq(en)) {
      out.push(`[${file}] 占位不一致：${key}（base=[${placeholderSeq(zh)}] en=[${placeholderSeq(en)}]）`);
    }
  }
  return out;
}

function loadResources() {
  const base = JSON.parse(readFileSync(join(ROOT, BASE), 'utf8')).string;
  const en = JSON.parse(readFileSync(join(ROOT, EN), 'utf8')).string;
  return {
    baseMap: new Map(base.map((item) => [item.name, item.value])),
    enMap: new Map(en.map((item) => [item.name, item.value]))
  };
}

function judgeAll() {
  const { baseMap, enMap } = loadResources();
  const problems = [];
  const files = readdirSync(join(ROOT, SYNC_DIR)).filter((f) => f.endsWith('.ets')).sort();
  for (const file of files) {
    const src = readFileSync(join(ROOT, SYNC_DIR, file), 'utf8');
    problems.push(...judgeSource(file, src, baseMap, enMap));
  }
  return { problems, files };
}

const { problems, files } = judgeAll();

if (!process.argv.includes('--self-test')) {
  if (problems.length > 0) {
    console.error(`❌ sync/* 本地化收口被破坏（${problems.length} 处）：`);
    for (const p of problems) console.error(`   · ${p}`);
    process.exit(1);
  }
  console.log(`✅ 通过：${files.length} 个 sync 源文件无中文字面量，引用资源 base/en_US 齐全、占位一致、英文无中文。`);
  process.exit(0);
}

console.log('--self-test：变异体必须判红 --');
let ok = problems.length === 0;
console.log(`  基线：${problems.length} 处问题（应为 0）`);
for (const p of problems) console.log(`     · ${p}`);

const armBase = new Map([['platform_sync_demo', '演示 %1$s']]);
const armEn = new Map([['platform_sync_demo', 'Demo %1$s']]);
const cleanSrc = "export const x: string = t(undefined, $r('app.string.platform_sync_demo'), 'Demo %1$s');\n// 中文注释允许";
const arms = [
  ['sync 源码重新塞回中文字面量', () => cleanSrc + "\nexport const y: string = '中文';\n", armBase, armEn],
  ['sync 源码只保留硬编码英文、不引用资源', () => "export const y: string = 'Hardcoded';\n", armBase, armEn],
  ['资源只补了 base、漏了 en_US', () => cleanSrc, armBase, new Map()],
  ['en_US 资源混入中文', () => cleanSrc, armBase, new Map([['platform_sync_demo', '演示 %1$s']])],
  ['base/en 占位不一致', () => cleanSrc, new Map([['platform_sync_demo', '演示 %1$s %2$s']]), armEn],
  ['引用了非 platform_sync 前缀的键', () => "export const z: string = t(undefined, $r('app.string.desktop_login'), 'Login');\n",
    new Map([...armBase, ['desktop_login', '登录']]), new Map([...armEn, ['desktop_login', 'Login']])]
];
for (const [label, makeSrc, bm, em] of arms) {
  const reds = judgeSource('mutant.ets', makeSrc(), bm, em);
  const red = reds.length > 0;
  if (!red) ok = false;
  console.log(`  ${red ? '✅' : '❌'} ${label} ⇒ 判红（${reds.length} 处）`);
}
console.log(ok ? '\n✅ 自检通过。' : '\n❌ 自检失败（门禁没牙）。');
process.exit(ok ? 0 : 3);