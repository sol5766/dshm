#!/usr/bin/env node
/*
 * 危险图标门禁（2026-12-16 任务 Z3）：
 * 钉住四份预着色危险图标 SVG 的颜色与几何，防止回退到旧错误色。
 *
 * 真源：随包 WebUI
 *   dsh-client-ui-theme/src/styles/design-platform.css:291,446
 *     --dsw-alias-state-error-primary → --dsw-static-red-600 / red-400
 *   design-platform.css:79,83,165,169
 *     red-600 rgb(236, 19, 19) = #EC1313；red-400 rgb(242, 90, 90) = #F25A5A
 * 原生等价令牌：desktop_state_error_primary（base #EC1313 / dark #F25A5A）
 *
 * 同时扫描 entry/src/main/resources 下其余 SVG，列出仍烘焙旧错误色
 * （#B33232 / #FF9794）的预着色图标；发现即判红，防止旧色残留扩散。
 *
 * 用法：node tools/check-danger-icons.mjs [--self-test]
 * 退出码：0 通过 / 1 有问题。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_TEST = process.argv.includes('--self-test');

const BASE_COLOR = 'entry/src/main/resources/base/element/color.json';
const DARK_COLOR = 'entry/src/main/resources/dark/element/color.json';
const RESOURCES = 'entry/src/main/resources';

const TOKEN = { name: 'desktop_state_error_primary', base: '#EC1313', dark: '#F25A5A' };
const OLD_COLORS = /#B33232|#FF9794/i;

const CLOSE_PATHS = ['M2.5 2.5L13.5 13.5', 'M13.5 2.5L2.5 13.5'];
const TRASH_PATHS = [
  'M1.28149 3.88831H14.7187',
  'M5.41602 3.88833V2.47962C5.41602 2.29282 5.52492 2.11366 5.71876 1.98157C5.9126 1.84948 6.17551 1.77527 6.44964 1.77527H9.55053C9.82466 1.77527 10.0876 1.84948 10.2814 1.98157C10.4753 2.11366 10.5842 2.29282 10.5842 2.47962V3.88833',
  'M2.57349 3.88831L3.19366 13.2943C3.21937 13.5502 3.33952 13.7872 3.53065 13.9593C3.72178 14.1313 3.97016 14.2259 4.22729 14.2246H11.7728C12.0299 14.2259 12.2783 14.1313 12.4694 13.9593C12.6605 13.7872 12.7807 13.5502 12.8064 13.2943L13.4266 3.88831',
  'M6.44946 6.98926V11.1238',
  'M9.55054 6.98926V11.1238',
];

const SPECS = [
  {
    rel: 'entry/src/main/resources/base/media/dsh_dock_close_danger.svg',
    theme: 'base', color: TOKEN.base, paths: CLOSE_PATHS,
  },
  {
    rel: 'entry/src/main/resources/dark/media/dsh_dock_close_danger.svg',
    theme: 'dark', color: TOKEN.dark, paths: CLOSE_PATHS,
  },
  {
    rel: 'entry/src/main/resources/base/media/dsh_dock_trash_danger.svg',
    theme: 'base', color: TOKEN.base, paths: TRASH_PATHS,
  },
  {
    rel: 'entry/src/main/resources/dark/media/dsh_dock_trash_danger.svg',
    theme: 'dark', color: TOKEN.dark, paths: TRASH_PATHS,
  },
];

function parseColorMap(text, problems, label, tokenName) {
  if (!text) {
    problems.push(`✗ 缺少颜色资源文件：${label}`);
    return undefined;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${label} 不是合法 JSON：${err.message}`);
    return undefined;
  }
  const rows = Array.isArray(parsed?.color) ? parsed.color : [];
  const row = rows.find((r) => r && r.name === tokenName);
  return typeof row?.value === 'string' ? row.value.toUpperCase() : undefined;
}

function judge(input) {
  const problems = [];
  const notes = [];

  for (const [theme, text, rel, expected] of [
    ['base', input.baseColorText, BASE_COLOR, TOKEN.base],
    ['dark', input.darkColorText, DARK_COLOR, TOKEN.dark],
  ]) {
    const value = parseColorMap(text, problems, rel, TOKEN.name);
    if (value === undefined && text) {
      problems.push(`✗ ${rel} 缺少令牌 ${TOKEN.name}`);
    } else if (value !== undefined && value !== expected) {
      problems.push(`✗ ${rel} ${TOKEN.name} 期望 ${expected}，实得 ${value}`);
    }
  }

  for (const spec of SPECS) {
    const text = input.files?.[spec.rel];
    const tag = `${spec.theme}/${spec.rel.split('/').pop()}`;
    if (typeof text !== 'string' || text.length === 0) {
      problems.push(`✗ ${tag}：缺文件或为空`);
      continue;
    }

    // ① 颜色：预期色必须出现且只出现预期色；旧错误色不得残留。
    if (OLD_COLORS.test(text)) {
      problems.push(`✗ ${tag}：旧错误色残留（#B33232 / #FF9794）`);
    }
    if (text.includes(spec.color)) {
      notes.push(`${tag}：含 ${spec.color}`);
    } else {
      problems.push(`✗ ${tag}：缺少预期色 ${spec.color}（${TOKEN.name} ${spec.theme}）`);
    }
    const hexColors = [...text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toUpperCase());
    if (hexColors.length !== spec.paths.length) {
      problems.push(`✗ ${tag}：颜色出现次数 ${hexColors.length}，期望 ${spec.paths.length}（每条 path 一次）`);
    }
    if (hexColors.some((c) => c !== spec.color)) {
      problems.push(`✗ ${tag}：出现非预期颜色 ${hexColors.filter((c) => c !== spec.color).join(', ')}`);
    }

    // ② 根结构与既有可见几何：viewBox / fill / stroke-width / path d 原样保留。
    if (!/^<!-- DeepSeek WebUI icon artwork, Copyright \(c\) 2026 DeepSeek, MIT\. -->/.test(text)) {
      problems.push(`✗ ${tag}：文件头注释缺失或被改`);
    }
    if (!/<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(text)) {
      problems.push(`✗ ${tag}：缺少 xmlns`);
    }
    if (!/<svg\b[^>]*viewBox="0 0 16 16"/.test(text)) {
      problems.push(`✗ ${tag}：viewBox 必须为 "0 0 16 16"`);
    }
    if (!/<svg\b[^>]*fill="none"/.test(text)) {
      problems.push(`✗ ${tag}：根节点必须 fill="none"`);
    }
    if (!/<svg\b[^>]*stroke-width="1"/.test(text)) {
      problems.push(`✗ ${tag}：根节点必须 stroke-width="1"`);
    }

    // ③ 不允许渐变、外部引用、字体或样式覆盖。
    if (/<linearGradient\b|<radialGradient\b|<\/?defs\b|<style\b|\bstyle\s*=|<text\b|<font\b|font-family|gradient/i.test(text)) {
      problems.push(`✗ ${tag}：出现渐变/字体/样式等复杂结构（任务要求纯色描边）`);
    }
    if (/<use\b|\bhref\s*=|\burl\(|@font-face|<image\b/i.test(text)) {
      problems.push(`✗ ${tag}：出现外部引用`);
    }
    if (/currentColor/i.test(text)) {
      problems.push(`✗ ${tag}：不得改用 currentColor（需烘焙两种主题色）`);
    }

    // ④ 每条 path 的几何与描边逐一核对。
    const pathTags = [...text.matchAll(/<path\b[^>]*>/g)].map((m) => m[0]);
    if (pathTags.length !== spec.paths.length) {
      problems.push(`✗ ${tag}：path 数量 ${pathTags.length}，期望 ${spec.paths.length}`);
    }
    const ds = pathTags.map((p) => /\bd="([^"]*)"/.exec(p)?.[1] ?? '');
    if (ds.length !== spec.paths.length || ds.some((d, i) => d !== spec.paths[i])) {
      problems.push(`✗ ${tag}：path 几何（d）被改动`);
    }
    const strokes = pathTags.map((p) => /\bstroke="([^"]*)"/.exec(p)?.[1] ?? '');
    if (strokes.some((s) => s !== spec.color)) {
      problems.push(`✗ ${tag}：path stroke 应为 ${spec.color}，实得 ${strokes.join(', ') || '缺失'}`);
    }
    if (pathTags.some((p) => !/\bvector-effect="non-scaling-stroke"/.test(p))) {
      problems.push(`✗ ${tag}：path 缺少 vector-effect="non-scaling-stroke"`);
    }
  }

  // ⑤ 其余 SVG 只检查旧色残留（不越界改其它文件）。
  const others = Array.isArray(input.otherSvgs) ? input.otherSvgs : [];
  for (const item of others) {
    if (typeof item?.text === 'string' && OLD_COLORS.test(item.text)) {
      problems.push(`✗ 其它预着色图标仍烘焙旧错误色：${item.rel}`);
    }
  }
  notes.push(`其余 SVG 扫描 ${others.length} 份：${others.some((o) => OLD_COLORS.test(o.text || '')) ? '有旧色残留' : '无旧错误色残留'}`);

  return { problems, notes };
}

function walkSvgs(dir, out) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) walkSvgs(abs, out);
    else if (name.toLowerCase().endsWith('.svg')) out.push(abs);
  }
}

function readRel(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

function loadReal() {
  const files = {};
  for (const spec of SPECS) files[spec.rel] = readRel(spec.rel);
  const known = new Set(SPECS.map((s) => s.rel));
  const all = [];
  walkSvgs(join(ROOT, RESOURCES), all);
  const otherSvgs = all
    .map((abs) => ({ rel: relative(ROOT, abs).replace(/\\/g, '/'), abs }))
    .filter((item) => !known.has(item.rel))
    .map((item) => ({ rel: item.rel, text: readFileSync(item.abs, 'utf8') }));
  return {
    files,
    baseColorText: readRel(BASE_COLOR),
    darkColorText: readRel(DARK_COLOR),
    otherSvgs,
  };
}

if (SELF_TEST) {
  const baseInput = loadReal();
  const baseline = judge(baseInput);
  if (baseline.problems.length > 0) {
    console.error('FAIL：--self-test 基线不干净\n  ' + baseline.problems.join('\n  '));
    process.exit(1);
  }
  const clone = () => JSON.parse(JSON.stringify(baseInput));
  const [bClose, dClose, bTrash, dTrash] = SPECS.map((s) => s.rel);
  const mutants = [
    ['M01 base close 残留旧亮色 #B33232', (t) => { t.files[bClose] = t.files[bClose].replaceAll('#EC1313', '#B33232'); }],
    ['M02 dark close 残留旧暗色 #FF9794', (t) => { t.files[dClose] = t.files[dClose].replaceAll('#F25A5A', '#FF9794'); }],
    ['M03 base trash 残留旧亮色', (t) => { t.files[bTrash] = t.files[bTrash].replaceAll('#EC1313', '#B33232'); }],
    ['M04 dark trash 残留旧暗色', (t) => { t.files[dTrash] = t.files[dTrash].replaceAll('#F25A5A', '#FF9794'); }],
    ['M05 base close 误用暗档 #F25A5A', (t) => { t.files[bClose] = t.files[bClose].replaceAll('#EC1313', '#F25A5A'); }],
    ['M06 dark trash 误用亮档 #EC1313', (t) => { t.files[dTrash] = t.files[dTrash].replaceAll('#F25A5A', '#EC1313'); }],
    ['M07 旧色小写 #b33232', (t) => { t.files[bClose] = t.files[bClose].replaceAll('#EC1313', '#b33232'); }],
    ['M08 viewBox 被改', (t) => { t.files[bClose] = t.files[bClose].replace('viewBox="0 0 16 16"', 'viewBox="0 0 24 24"'); }],
    ['M09 fill="none" 被改 currentColor', (t) => { t.files[bClose] = t.files[bClose].replace('fill="none"', 'fill="currentColor"'); }],
    ['M10 stroke-width 被改', (t) => { t.files[dClose] = t.files[dClose].replace('stroke-width="1"', 'stroke-width="2"'); }],
    ['M11 xmlns 丢失', (t) => { t.files[bTrash] = t.files[bTrash].replace(' xmlns="http://www.w3.org/2000/svg"', ''); }],
    ['M12 路径 d 被改', (t) => { t.files[dTrash] = t.files[dTrash].replace('M1.28149 3.88831H14.7187', 'M1.28149 3.88831H14'); }],
    ['M13 path 数量减少', (t) => { t.files[bTrash] = t.files[bTrash].replace(/<path\b[^>]*><\/path>/, ''); }],
    ['M14 追加多余 path', (t) => { t.files[bClose] = t.files[bClose].replace('</svg>', '<path d="M0 0H1" stroke="#EC1313"></path></svg>'); }],
    ['M15 单条 path 描边改黑', (t) => { t.files[dClose] = t.files[dClose].replace('stroke="#F25A5A"', 'stroke="#000000"'); }],
    ['M16 换成渐变', (t) => { t.files[bClose] = t.files[bClose].replace('<svg ', '<svg ').replace('stroke="#EC1313"', 'stroke="url(#g)"'); }],
    ['M17 引入外部 use/href', (t) => { t.files[dTrash] = t.files[dTrash].replace('</svg>', '<use href="#x"/></svg>'); }],
    ['M18 引入 style/字体', (t) => { t.files[bTrash] = t.files[bTrash].replace('<svg ', '<svg style="font-family:Arial" '); }],
    ['M19 文件头注释丢失', (t) => { t.files[dClose] = t.files[dClose].replace(/^<!--[^\n]*-->\n?/, ''); }],
    ['M20 文件为空', (t) => { t.files[bClose] = ''; }],
    ['M21 缺少 vector-effect', (t) => { t.files[dTrash] = t.files[dTrash].replace(' vector-effect="non-scaling-stroke"', ''); }],
    ['M22 路径顺序交换', (t) => { t.files[bClose] = t.files[bClose].replace('d="M2.5 2.5L13.5 13.5" stroke="#EC1313"', 'd="X" stroke="#EC1313"'); }],
    ['M23 base 令牌值错', (t) => { const j = JSON.parse(t.baseColorText); j.color.find((r) => r.name === TOKEN.name).value = '#FF0000'; t.baseColorText = JSON.stringify(j); }],
    ['M24 dark 令牌缺失', (t) => { const j = JSON.parse(t.darkColorText); j.color = j.color.filter((r) => r.name !== TOKEN.name); t.darkColorText = JSON.stringify(j); }],
    ['M25 其它 SVG 仍烘焙旧色', (t) => { t.otherSvgs.push({ rel: 'base/media/other_danger.svg', text: '<svg><path stroke="#B33232"/></svg>' }); }],
  ];
  let caught = 0;
  for (const [label, mutate] of mutants) {
    const input = clone();
    mutate(input);
    const result = judge(input);
    if (result.problems.length === 0) {
      console.error(`FAIL：${label} 未被判红`);
      process.exit(1);
    }
    caught += 1;
  }
  console.log(`OK：check-danger-icons --self-test ${caught}/${mutants.length} 个变异体全部判红`);
  process.exit(0);
}

const input = loadReal();
const { problems, notes } = judge(input);
console.log('危险图标预着色门禁');
for (const n of notes) console.log('  ok  ：' + n);
if (problems.length === 0) {
  console.log('  ✓ 通过：四份危险图标均使用 desktop_state_error_primary 亮/暗档，几何/结构未破坏，无旧色残留');
  process.exit(0);
}
console.log('');
for (const p of problems) console.log('  ' + p);
console.log(`  RESULT: FAIL (${problems.length})`);
process.exit(1);