#!/usr/bin/env node
// 深色媒体 / 图标染色门禁（2026-12-17 第 6 轮任务 9）：
// 钉住第 6 轮深色资源审计 17 条确定项修复后的亮/暗 SVG 取色、两只运行态鲸鱼 WebP 的二进制指纹、
// 以及承载修复的令牌与调用点，任何回退（回到旧蓝/亮色、dark 缺失、补丁丢失）判红。
//
// 真源：随包 WebUI（dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/）
//   - dsh-client-ui-theme/src/styles/design-platform.css:254,409 label-deep-diving / :266,421 menu-icon / :265,420 label-tertiary
//   - dsh-client-ui-chat/src/client/chat/ChatView.module.css:258-265 运行态（鲸鱼 + 文字 = label-deep-diving）
//   - dsh-client-ui-primitives/src/client/Menu.module.css:295 菜单图标 menu-icon（亮 #353638 / 暗 #EBEEF2）
//   - dsh-client-ui-primitives/src/client/DisclosureRow.module.css:36-49 行图标 label-tertiary（hover label-secondary）
//   - dsh-client-ui-cordis/src/client/CordisPanel.module.css:331 .actionButton label-tertiary
//   - dsh-client-ui-primitives/src/client/Button.module.css:13 幽灵钮 label-primary
//   - dsh-client-ui-primitives/src/client/Toast.module.css:40-49 warn-label / success-primary
//   - dsh-client-ui-settings-account/src/client/DesktopOnboarding.module.css:244,249 返回钮 label-tertiary
//   - dsh-timeline/src/client/timeline.css:7,11,145；TimelineIcon.tsx:18 currentColor（label-secondary / tertiary）
//   - dsh-client-ui-settings-models/src/client/ModelsSection.module.css:859-883 拖放指示线 state-business-primary
//   - dsh-client-ui-plan/src/client/PlanModeControl.module.css:18-19 chip 前景 state-business-primary
//   - dsh-client-ui-account-notifications/src/client/AccountNotifications.module.css:14 brand-primary-new-color
//   - dsh-client-ui-secret-mask/src/client/SecretText.module.css:45,51 label-secondary
//   - dsh-client-ui-message-feedback/src/client/MessageFeedbackActions.module.css:14,39-41 label-tertiary
//
// 用法：node tools/check-dark-media-colors.mjs [--self-test]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = {
  base: 'entry/src/main/resources/base/media/',
  dark: 'entry/src/main/resources/dark/media/',
};
const TOKEN_FILES = {
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};
const CODE_FILES = {
  providerSheet: 'entry/src/main/ets/view/PiAiProviderSheet.ets',
  cordisControl: 'entry/src/main/ets/desktop/DesktopCordisControl.ets',
  modelsEditor: 'entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets',
};
const WEBP = {
  base: 'entry/src/main/resources/base/media/dsh_chat_running_whale.webp',
  dark: 'entry/src/main/resources/dark/media/dsh_chat_running_whale.webp',
};
// 重着色后的 28x28 / 48 帧无损动画 WebP（alpha 与帧时序不变，主色改为 label-deep-diving 两档）。
const WEBP_SHA256 = {
  base: '63501367b6bf5352750ecb106e0cb36d03b8e88f83aeed483118ab87518b1455',
  dark: '48e4c4e1d1110c1d789fbf9a9a919d8cb4806dfe344c0d38ecb988762e4710b4',
};

// [fileName, base 期望唯一色集合, dark 期望唯一色集合, 说明]
const SVG_EXPECTED = [
  ['dsh_chat_running_whale_still.svg', ['#345EBA'], ['#7D9ADE'], 'R1 label-deep-diving（亮/暗曾互换）'],
  ['dsh_sidebar_flat.svg', ['#353638'], ['#EBEEF2'], 'R3 menu-icon（亮 neutral-bluish-800 / 暗 label-primary-dimmed）'],
  ['dsh_sidebar_manual.svg', ['#353638'], ['#EBEEF2'], 'R3 menu-icon'],
  ['dsh_sidebar_tree.svg', ['#353638'], ['#EBEEF2'], 'R3 menu-icon'],
  ['dsh_sidebar_updated.svg', ['#353638'], ['#EBEEF2'], 'R3 menu-icon'],
  ['dsh_action_card_warning.svg', ['#61666B'], ['#CFD3D6'], 'R4 label-secondary 两档'],
  ['dsh_cordis_approve_plugin.svg', ['#81858C'], ['#ADB2B8'], 'R5 label-tertiary 两档'],
  ['dsh_voice_microphone_outline.svg', ['#0F1115'], ['#F9FAFB'], 'R6 label-primary 两档'],
  ['dsh_quota_warning_outline.svg', ['#DD8629'], ['#DD8629'], 'R7 state-warn-label（亮暗同色）'],
  ['dsh_remote_feedback_check.svg', ['#22C55E'], ['#22C55E'], 'R8 state-success-primary（亮暗同色）'],
  ['dsh_account_onboarding_back.svg', ['#81858C'], ['#ADB2B8'], 'R9 label-tertiary（新增 dark 变体）'],
  ['dsh_timeline_icon.svg', ['#61666B'], ['#CFD3D6'], 'R10 label-secondary（新增 dark 变体）'],
  ['dsh_model_drop_wedge.svg', ['#4176E6'], ['#7AAAFF'], 'R11 state-business-primary（新增 dark 变体）'],
  ['dsh_plan_mode_icon.svg', ['#4176E6'], ['#7AAAFF'], 'R12 state-business-primary'],
  ['dsh_plan_mode_close.svg', ['#4176E6'], ['#7AAAFF'], 'R12 state-business-primary'],
  ['dsh_account_notice.svg', ['#4176E6'], ['#5686FE'], 'R14 brand-primary-new-color 两档'],
  ['dsh_cordis_code_outline.svg', ['#81858C'], ['#ADB2B8'], 'R15 label-tertiary 两档'],
  ['dsh_secret_eye.svg', ['#61666B'], ['#CFD3D6'], 'R16 label-secondary 两档'],
  ['dsh_secret_eye_off.svg', ['#61666B'], ['#CFD3D6'], 'R16 label-secondary 两档'],
  ['dsh_feedback_like_fill.svg', ['#81858C'], ['#ADB2B8'], 'R17 label-tertiary 两档'],
  ['dsh_feedback_dislike_fill.svg', ['#81858C'], ['#ADB2B8'], 'R17 label-tertiary 两档'],
];

// 修复所依赖的令牌（base/dark 取值；跨 color.json 与 desktop_surface_tokens.json 合并查找）
const TOKEN_EXPECTED = [
  ['desktop_chat_running_label', '#345EBA', '#7D9ADE', 'R2 label-deep-diving'],
  ['desktop_state_business_primary', '#4176E6', '#7AAAFF', 'R11 拖放指示线 / R12 计划模式'],
  ['desktop_state_warn_label', '#DD8629', '#DD8629', 'R7 warn-label'],
  ['desktop_surface_label_tertiary', '#81858C', '#ADB2B8', 'R5 Cordis 动作钮 fillColor'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
}

function colorsOf(svg) {
  return [...new Set((svg.match(/#[0-9A-Fa-f]{3,8}/g) ?? []).map((v) => v.toUpperCase()))].sort();
}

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
      if (map.has(row.name)) problems.push(`✗ ${label} 中 ${row.name} 重复定义`);
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function judge(input) {
  const problems = [];

  for (const [name, baseWant, darkWant, note] of SVG_EXPECTED) {
    for (const [tier, want] of [['base', baseWant], ['dark', darkWant]]) {
      const rel = MEDIA[tier] + name;
      const text = input.svg[rel];
      if (!text) {
        problems.push(`✗ ${tier} ${name} 缺失（${note}）`);
        continue;
      }
      if (!/<svg[\s>]/.test(text)) {
        problems.push(`✗ ${tier} ${name} 不是 SVG 文档（${note}）`);
        continue;
      }
      const got = colorsOf(text);
      const wantSorted = [...want].sort();
      if (got.length !== wantSorted.length || got.some((v, i) => v !== wantSorted[i])) {
        problems.push(`✗ ${tier} ${name} 取色应为 ${wantSorted.join(',')}，实际 ${got.join(',') || '无'}（${note}）`);
      }
    }
  }

  const baseColor = colorMap(input.tokens.baseColor, problems, TOKEN_FILES.baseColor);
  const darkColor = colorMap(input.tokens.darkColor, problems, TOKEN_FILES.darkColor);
  const baseSurface = colorMap(input.tokens.baseSurface, problems, TOKEN_FILES.baseSurface);
  const darkSurface = colorMap(input.tokens.darkSurface, problems, TOKEN_FILES.darkSurface);
  for (const [name, baseWant, darkWant, note] of TOKEN_EXPECTED) {
    for (const [tier, color, surface, want] of [
      ['base', baseColor, baseSurface, baseWant],
      ['dark', darkColor, darkSurface, darkWant],
    ]) {
      const inColor = color.get(name);
      const inSurface = surface.get(name);
      if (inColor !== undefined && inSurface !== undefined) {
        problems.push(`✗ ${tier} ${name} 同时在 color.json 与 desktop_surface_tokens.json 定义（须唯一）`);
      }
      const actual = inColor ?? inSurface;
      if (actual !== want) {
        problems.push(`✗ ${tier} ${name} 期望 ${want}，实际 ${actual ?? '缺失'}（${note}）`);
      }
    }
  }

  for (const tier of ['base', 'dark']) {
    const rel = WEBP[tier];
    const actual = input.webp[tier];
    if (!actual) {
      problems.push(`✗ ${tier} ${rel} 缺失`);
    } else if (actual !== WEBP_SHA256[tier]) {
      problems.push(`✗ ${tier} ${rel} 指纹不符（应为重着色后的 label-deep-diving 两档动画帧），实际 ${actual.slice(0, 16)}…`);
    }
  }

  // PiAiProviderSheet 拖放指示线不得再写死旧蓝，必须取 state-business-primary 令牌。
  const sheetRaw = input.code.providerSheet;
  const sheet = sheetRaw.replace(/\r\n/g, '\n');
  if (!sheetRaw) {
    problems.push(`✗ 缺少文件：${CODE_FILES.providerSheet}`);
  } else {
    if (/#4084DB/i.test(sheet) || /#3367E3/i.test(sheet)) {
      problems.push('✗ PiAiProviderSheet.ets 仍写死旧蓝（#4084DB/#3367E3），应取 desktop_state_business_primary');
    }
    const anchor = "Image($r('app.media.dsh_model_drop_wedge')).width(6).height(8).supportSvg2(true).draggable(false)\n      Column().height(2).layoutWeight(1).backgroundColor($r('app.color.desktop_state_business_primary'))";
    if (!sheet.includes(anchor)) {
      problems.push('✗ PiAiProviderSheet.ets InsertionLine 指示线未使用 $r(\'app.color.desktop_state_business_primary\')');
    }
  }

  // DesktopCordisControl 行内动作图标统一 label-tertiary（WebUI .actionButton）。
  const cordis = input.code.cordisControl;
  if (!cordis) {
    problems.push(`✗ 缺少文件：${CODE_FILES.cordisControl}`);
  } else {
    const anchor = "Image(icon).width(iconWidth).height(14).colorFilter($r('app.color.desktop_surface_label_tertiary'))";
    if (!cordis.includes(anchor)) {
      problems.push('✗ DesktopCordisControl.ets Action() 图标未统一染 desktop_surface_label_tertiary');
    }
  }

  // R11（第 6 轮任务 20 收口）：DesktopDeepSeekModelsEditor 拖放指示线必须取 state-business-primary，不得写死旧蓝。
  const editorRaw = input.code.modelsEditor;
  const editor = editorRaw.replace(/\r\n/g, '\n');
  if (!editorRaw) {
    problems.push(`✗ 缺少文件：${CODE_FILES.modelsEditor}`);
  } else {
    if (/#4084DB/i.test(editor) || /#3367E3/i.test(editor)) {
      problems.push('✗ DesktopDeepSeekModelsEditor.ets 仍写死旧蓝（#4084DB/#3367E3），应取 desktop_state_business_primary');
    }
    const anchor = "Image($r('app.media.dsh_model_drop_wedge')).width(6).height(8).supportSvg2(true).draggable(false)\n          Column().height(2).layoutWeight(1).backgroundColor($r('app.color.desktop_state_business_primary'))";
    if (!editor.includes(anchor)) {
      problems.push("✗ DesktopDeepSeekModelsEditor.ets 拖放指示线未使用 $r('app.color.desktop_state_business_primary')");
    }
  }
  return problems;
}

function load() {
  const input = { svg: {}, tokens: {}, webp: {}, code: {} };
  for (const [name] of SVG_EXPECTED) {
    for (const tier of ['base', 'dark']) {
      const rel = MEDIA[tier] + name;
      input.svg[rel] = read(rel);
    }
  }
  for (const [key, rel] of Object.entries(TOKEN_FILES)) input.tokens[key] = read(rel);
  for (const tier of ['base', 'dark']) {
    const text = read(WEBP[tier]);
    input.webp[tier] = text ? createHash('sha256').update(readFileSync(join(ROOT, WEBP[tier]))).digest('hex') : '';
  }
  for (const [key, rel] of Object.entries(CODE_FILES)) input.code[key] = read(rel);
  return input;
}

function hardProblems(problems) {
  return problems.filter((p) => !p.startsWith('NOTE '));
}

const input = load();
const found = judge(input);
const hard = hardProblems(found);
const notes = found.filter((p) => p.startsWith('NOTE '));
for (const note of notes) console.log(note);
if (hard.length) {
  for (const p of hard) console.error(p);
  process.exit(1);
}
console.log(`PASS 深色媒体取色 ${SVG_EXPECTED.length} 组 SVG（亮/暗）、${TOKEN_EXPECTED.length} 个令牌、2 只鲸鱼 WebP 指纹与 3 处调用点均对齐 WebUI 真源`);

if (process.argv.includes('--self-test')) {
  const svgKey = (tier, name) => MEDIA[tier] + name;
  const mutations = [
    // SVG：回退旧值 / dark 缺失 / 非 SVG / 多出多余颜色
    ['R1 亮色回退旧值', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_chat_running_whale_still.svg')]: t.svg[svgKey('base', 'dsh_chat_running_whale_still.svg')].replace('#345EBA', '#7D9ADE') } }), /base dsh_chat_running_whale_still\.svg 取色/],
    ['R3 dark 回退亮色', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_sidebar_flat.svg')]: t.svg[svgKey('dark', 'dsh_sidebar_flat.svg')].replace('#EBEEF2', '#61666B') } }), /dark dsh_sidebar_flat\.svg 取色/],
    ['R4 dark 缺失', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_action_card_warning.svg')]: '' } }), /dark dsh_action_card_warning\.svg 缺失/],
    ['R7 dark 回退非令牌橙', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_quota_warning_outline.svg')]: t.svg[svgKey('dark', 'dsh_quota_warning_outline.svg')].replace('#DD8629', '#E9AD51') } }), /dark dsh_quota_warning_outline\.svg 取色/],
    ['R8 dark 回退 success-secondary', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_remote_feedback_check.svg')]: t.svg[svgKey('dark', 'dsh_remote_feedback_check.svg')].replace('#22C55E', '#4ED17E') } }), /dark dsh_remote_feedback_check\.svg 取色/],
    ['R9 新增 dark 被删', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_account_onboarding_back.svg')]: '' } }), /dark dsh_account_onboarding_back\.svg 缺失/],
    ['R10 base 回退旧灰蓝', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_timeline_icon.svg')]: t.svg[svgKey('base', 'dsh_timeline_icon.svg')].replace('#61666B', '#777E88') } }), /base dsh_timeline_icon\.svg 取色/],
    ['R10 新增 dark 被删', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_timeline_icon.svg')]: '' } }), /dark dsh_timeline_icon\.svg 缺失/],
    ['R11 base 回退旧蓝', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_model_drop_wedge.svg')]: t.svg[svgKey('base', 'dsh_model_drop_wedge.svg')].replace('#4176E6', '#4084DB') } }), /base dsh_model_drop_wedge\.svg 取色/],
    ['R11 新增 dark 被删', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_model_drop_wedge.svg')]: '' } }), /dark dsh_model_drop_wedge\.svg 缺失/],
    ['R12 base 回退旧蓝', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_plan_mode_close.svg')]: t.svg[svgKey('base', 'dsh_plan_mode_close.svg')].replace('#4176E6', '#3367E3') } }), /base dsh_plan_mode_close\.svg 取色/],
    ['R14 dark 回退非令牌蓝', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_account_notice.svg')]: t.svg[svgKey('dark', 'dsh_account_notice.svg')].replace('#5686FE', '#79A7FF') } }), /dark dsh_account_notice\.svg 取色/],
    ['R16 暗色回退旧灰', (t) => ({ ...t, svg: { ...t.svg, [svgKey('dark', 'dsh_secret_eye_off.svg')]: t.svg[svgKey('dark', 'dsh_secret_eye_off.svg')].replace('#CFD3D6', '#B5B8C0') } }), /dark dsh_secret_eye_off\.svg 取色/],
    ['R17 亮色回退旧蓝', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_feedback_like_fill.svg')]: t.svg[svgKey('base', 'dsh_feedback_like_fill.svg')].replace('#81858C', '#4176E6') } }), /base dsh_feedback_like_fill\.svg 取色/],
    ['SVG 混入多余颜色', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_sidebar_manual.svg')]: t.svg[svgKey('base', 'dsh_sidebar_manual.svg')].replace('</svg>', '<path stroke="#FF0000"/></svg>') } }), /base dsh_sidebar_manual\.svg 取色/],
    ['SVG 非文档', (t) => ({ ...t, svg: { ...t.svg, [svgKey('base', 'dsh_sidebar_tree.svg')]: 'not-svg' } }), /base dsh_sidebar_tree\.svg 不是 SVG/],
    // 令牌：错值 / 缺失 / 重复
    ['令牌亮色旧蓝', (t) => ({ ...t, tokens: { ...t.tokens, baseColor: t.tokens.baseColor.replace(
      '"value": "#345EBA",\n      "name": "desktop_chat_running_label"',
      '"value": "#3367E3",\n      "name": "desktop_chat_running_label"') } }), /base desktop_chat_running_label/],
    ['令牌暗色旧蓝', (t) => ({ ...t, tokens: { ...t.tokens, darkColor: t.tokens.darkColor.replace('"#7D9ADE","name":"desktop_chat_running_label"', '"#7397F7","name":"desktop_chat_running_label"') } }), /dark desktop_chat_running_label/],
    ['令牌亮色缺失', (t) => ({ ...t, tokens: { ...t.tokens, baseColor: t.tokens.baseColor.replace(
      '"name": "desktop_chat_running_label"', '"name": "desktop_chat_running_labelx"') } }), /base desktop_chat_running_label 期望/],
    ['令牌跨文件重复', (t) => ({ ...t, tokens: { ...t.tokens, baseSurface: t.tokens.baseSurface.replace('"color": [', '"color": [\n    { "name": "desktop_chat_running_label", "value": "#345EBA" },\n    { "name": "desktop_state_business_primary", "value": "#4176E6" },') } }), /同时在 color\.json 与 desktop_surface_tokens\.json|重复定义/],
    // WebP 指纹回退
    ['WebP 亮色指纹回退', (t) => ({ ...t, webp: { ...t.webp, base: '0'.repeat(64) } }), /base entry\/src\/main\/resources\/base\/media\/dsh_chat_running_whale\.webp 指纹不符/],
    ['WebP 暗色缺失', (t) => ({ ...t, webp: { ...t.webp, dark: '' } }), /dark entry\/src\/main\/resources\/dark\/media\/dsh_chat_running_whale\.webp 缺失/],
    // 代码点回退
    ['拖放线写死旧蓝', (t) => ({ ...t, code: { ...t.code, providerSheet: t.code.providerSheet.replace("$r('app.color.desktop_state_business_primary')", "'#4084DB'") } }), /PiAiProviderSheet\.ets/],
    ['Cordis 图标 colorFilter 丢失', (t) => ({ ...t, code: { ...t.code, cordisControl: t.code.cordisControl.replace(".colorFilter($r('app.color.desktop_surface_label_tertiary'))", '') } }), /DesktopCordisControl\.ets Action\(\)/],
    ['缺少 PiAiProviderSheet', (t) => ({ ...t, code: { ...t.code, providerSheet: '' } }), /缺少文件.*PiAiProviderSheet/],
    ['ModelsEditor 写死旧蓝', (t) => ({ ...t, code: { ...t.code, modelsEditor: t.code.modelsEditor.replace("$r('app.color.desktop_state_business_primary')", "'#4084DB'") } }), /DesktopDeepSeekModelsEditor\.ets/],
    ['ModelsEditor 缺文件', (t) => ({ ...t, code: { ...t.code, modelsEditor: '' } }), /缺少文件.*DesktopDeepSeekModelsEditor/],
  ];
  let missed = 0;
  for (const [label, mutate, expect] of mutations) {
    const mutated = mutate(input);
    // 变异必须真的命中（锚点未命中时 judge 结果与原件一致，不能算判红）
    if (JSON.stringify(mutated) === JSON.stringify(input)) {
      console.error(`✗ 自检：变异锚点未命中（${label}）`);
      missed += 1;
      continue;
    }
    if (!hardProblems(judge(mutated)).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}