#!/usr/bin/env node
// 共享语义令牌门禁（2026-12-16 任务 M）：
// 钉住三枚对齐 WebUI 的共享语义令牌在 base/dark 两档的取值，缺项/错值/重复定义判红。
// 真源：随包 WebUI design-platform.css
//   - state-business-primary：:280（亮 deepseek-500）/ :435（暗 deepseek-400）
//   - label-primary-dimmed：:259（亮 neutral-bluish-950）/ :414（暗 neutral-bluish-100）
//   - label-primary-foreground：:260（亮 neutral-bluish-00）/ :415（暗 neutral-bluish-1000）
// 消费参考：Button.module.css:36-39 `.primary` color: var(--dsw-alias-label-primary-foreground)。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RESOURCE_FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};
const EXPECTED = [
  ['desktop_state_business_primary', '#4176E6', '#7AAAFF',
    'design-platform.css:280,435 state-business-primary（亮 deepseek-500 rgb(65,118,230) / 暗 deepseek-400 rgb(122,170,255)）'],
  ['desktop_surface_label_primary_dimmed', '#151517', '#EBEEF2',
    'design-platform.css:259,414 label-primary-dimmed（亮 neutral-bluish-950 rgb(21,21,23) / 暗 neutral-bluish-100 rgb(235,238,242)）'],
  ['desktop_surface_label_primary_foreground', '#FFFFFF', '#0F1115',
    'design-platform.css:260,415 label-primary-foreground（亮 neutral-bluish-00 rgb(255,255,255) / 暗 neutral-bluish-1000 rgb(15,17,21)）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

// 返回 name -> 取值（大写）；同一档内同名键出现多次记为重复定义。
function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return map;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return map;
  }
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      if (map.has(row.name)) {
        problems.push(`✗ ${label} 中 ${row.name} 重复定义`);
      }
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function judge(texts) {
  const problems = [];
  const base = colorMap(texts.baseColor, problems, RESOURCE_FILES.baseColor);
  const dark = colorMap(texts.darkColor, problems, RESOURCE_FILES.darkColor);
  const baseSurface = colorMap(texts.baseSurface, problems, RESOURCE_FILES.baseSurface);
  const darkSurface = colorMap(texts.darkSurface, problems, RESOURCE_FILES.darkSurface);

  // 两套资源文件在同一档里合并可见；逐文件查重之外，再查跨文件同名冲突。
  const tiers = [
    ['base', base, baseSurface],
    ['dark', dark, darkSurface],
  ];
  for (const [tier, colors, surface] of tiers) {
    for (const [name, baseValue, darkValue, source] of EXPECTED) {
      const want = tier === 'base' ? baseValue : darkValue;
      const inColor = colors.get(name);
      const inSurface = surface.get(name);
      if (inColor !== undefined && inSurface !== undefined) {
        problems.push(`✗ ${tier} ${name} 同时在 color.json 与 desktop_surface_tokens.json 定义（须唯一）`);
      }
      const actual = inColor ?? inSurface;
      if (actual !== want) {
        problems.push(`✗ ${tier} ${name} 期望 ${want}，实际 ${actual ?? '缺失'}（${source}）`);
      }
    }
  }
  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(RESOURCE_FILES)) out[key] = read(rel);
  return out;
}

function setColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
  return JSON.stringify(parsed, null, 2);
}

function dropColor(jsonText, name) {
  const parsed = JSON.parse(jsonText);
  parsed.color = parsed.color.filter((row) => row.name !== name);
  return JSON.stringify(parsed, null, 2);
}

function addColor(jsonText, name, value) {
  const parsed = JSON.parse(jsonText);
  parsed.color = [...parsed.color, { name, value }];
  return JSON.stringify(parsed, null, 2);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS state-business-primary / label-primary-dimmed / label-primary-foreground 令牌值与 base/dark 对称');

if (process.argv.includes('--self-test')) {
  const mutations = [
    // 错值：两套资源文件、两档都覆盖
    ['baseColor', (t) => setColor(t, 'desktop_state_business_primary', '#4176E7'), /base desktop_state_business_primary/],
    ['darkColor', (t) => setColor(t, 'desktop_state_business_primary', '#7AAAFC'), /dark desktop_state_business_primary/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_label_primary_dimmed', '#151518'), /base desktop_surface_label_primary_dimmed/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_label_primary_dimmed', '#EBEEF3'), /dark desktop_surface_label_primary_dimmed/],
    ['baseSurface', (t) => setColor(t, 'desktop_surface_label_primary_foreground', '#FEFEFE'), /base desktop_surface_label_primary_foreground/],
    ['darkSurface', (t) => setColor(t, 'desktop_surface_label_primary_foreground', '#0F1116'), /dark desktop_surface_label_primary_foreground/],
    // 缺项：base/dark 各一
    ['baseColor', (t) => dropColor(t, 'desktop_state_business_primary'), /base desktop_state_business_primary.*缺失/],
    ['darkSurface', (t) => dropColor(t, 'desktop_surface_label_primary_dimmed'), /dark desktop_surface_label_primary_dimmed.*缺失/],
    ['baseSurface', (t) => dropColor(t, 'desktop_surface_label_primary_foreground'), /base desktop_surface_label_primary_foreground.*缺失/],
    ['darkColor', (t) => dropColor(t, 'desktop_state_business_primary'), /dark desktop_state_business_primary.*缺失/],
    // 重复定义：同文件与跨文件
    ['baseSurface', (t) => addColor(t, 'desktop_surface_label_primary_dimmed', '#151517'), /重复定义/],
    ['darkSurface', (t) => addColor(t, 'desktop_state_business_primary', '#7AAAFF'), /dark desktop_state_business_primary 同时在/],
  ];
  let missed = 0;
  for (const [key, mutate, expect] of mutations) {
    const mutated = { ...texts, [key]: mutate(texts[key]) };
    if (mutated[key] === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}