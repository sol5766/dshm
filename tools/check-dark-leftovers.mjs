#!/usr/bin/env node
// 第 6 轮深色/图标剩余项门禁（2026-12-17 任务 20）：
// 钉住深色资源审计/实施报告遗留的 R11 / R7 / R6 / R2 四项收口，防止回退到旧蓝、错误 warn 档、
// 幽灵按钮错误文字档或把 shimmer 令牌误当基色。
//
// 真源：随包 WebUI（dist/core/work/dsh-core-0.3.0-rc.2+dshm.40/node_modules/@deepseek-ai/）
//   - R11 ModelsSection.module.css:859-884 拖放指示线 `state-business-primary`；
//     design-platform.css:280,435（亮 #4176E6 / 暗 #7AAAFF）
//   - R7  ExcelBody.module.css:72-88 `.notice { color: state-warn-label }`、`.notice > svg` 继承 currentColor、
//     :99 `.formulaWarning` 同 warn-label；Toast.module.css:40-45 `.icon` warn-label；
//     design-platform.css:297,452（#DD8629，亮暗同值）
//   - R6  VoiceInput.tsx:211-214,223,230,237 默认 ghost `Button`（Button.tsx variant 默认 'ghost'）；
//     Button.module.css:13 `color: label-primary`；VoiceInput.module.css:4,6 roundButton 选择器底色 / hover-solid
//   - R2  RunningStatus.tsx:44 `TextShimmer active`；ChatView.module.css:257-265 基色 `label-deep-diving`、
//     `--dsw-alias-label-shimmer: label-deep-diving-shimmer`；TextShimmer.module.css:34-77 扫光遮罩；
//     design-platform.css:254-255,409-410（亮 #345EBA/#243D80，暗 #7D9ADE/#8ABCFE）
//
// 用法：node tools/check-dark-leftovers.mjs [--self-test]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  modelsEditor: 'entry/src/main/ets/view/DesktopDeepSeekModelsEditor.ets',
  workbook: 'entry/src/main/ets/desktop/DesktopWorkbookPreview.ets',
  voice: 'entry/src/main/ets/desktop/DesktopVoiceInput.ets',
  chatRunning: 'entry/src/main/ets/desktop/DesktopChatRunningStatus.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};

const TOKEN_EXPECTED = [
  ['desktop_chat_running_shimmer', '#243D80', '#8ABCFE', 'R2 label-deep-diving-shimmer（亮暗各一，color.json）'],
  ['desktop_chat_running_label', '#345EBA', '#7D9ADE', 'R2 label-deep-diving 基色（R6-9 已修，不得回退）'],
  ['desktop_state_business_primary', '#4176E6', '#7AAAFF', 'R11 state-business-primary'],
  ['desktop_state_warn_label', '#DD8629', '#DD8629', 'R7 state-warn-label'],
  ['desktop_surface_label_primary', '#0F1115', '#F9FAFB', 'R6 label-primary（ghost 按钮图标/文案）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}

function slice(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) { return ''; }
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) { to = next; }
  }
  return text.slice(at, to);
}

function count(text, needle) {
  let n = 0, at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function colorMap(text, problems, label) {
  const map = new Map();
  if (!text) {
    problems.push(`✗ 缺少资源文件：${label}`);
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
  const f = input.files;

  // A. 令牌（base/dark 同名同值语义，跨 color.json 与 desktop_surface_tokens.json 唯一）
  const baseColor = colorMap(input.tokens.baseColor, problems, FILES.baseColor);
  const darkColor = colorMap(input.tokens.darkColor, problems, FILES.darkColor);
  const baseSurface = colorMap(input.tokens.baseSurface, problems, FILES.baseSurface);
  const darkSurface = colorMap(input.tokens.darkSurface, problems, FILES.darkSurface);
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
  if (baseColor.has('desktop_chat_running_shimmer') && baseSurface.has('desktop_chat_running_shimmer')) {
    // 已由上面跨文件唯一性覆盖；保留分支意图说明。
  }

  // B. R11 ModelEditor：拖放指示线取 state-business-primary，不得硬编码旧蓝。
  const editor = f.modelsEditor;
  if (!editor) {
    problems.push(`✗ 缺少文件：${FILES.modelsEditor}`);
  } else {
    if (/#4084DB/i.test(editor) || /#3367E3/i.test(editor)) {
      problems.push('✗ DesktopDeepSeekModelsEditor.ets 仍硬编码旧蓝（#4084DB/#3367E3），应取 desktop_state_business_primary');
    }
    const anchor = "Image($r('app.media.dsh_model_drop_wedge')).width(6).height(8).supportSvg2(true).draggable(false)\n          Column().height(2).layoutWeight(1).backgroundColor($r('app.color.desktop_state_business_primary'))";
    if (!editor.includes(anchor)) {
      problems.push("✗ DesktopDeepSeekModelsEditor.ets 拖放指示线未取 $r('app.color.desktop_state_business_primary')");
    }
  }

  // C. R7 WorkbookPreview：FeatureNotice 图标与文本同为 state-warn-label（WebUI .notice svg 继承 currentColor）。
  const workbook = f.workbook;
  if (!workbook) {
    problems.push(`✗ 缺少文件：${FILES.workbook}`);
  } else {
    const notice = slice(workbook, 'private FeatureNotice()', ['\n  @Builder', '\n  build()']);
    if (!notice) {
      problems.push('✗ DesktopWorkbookPreview.ets 缺少 FeatureNotice 区块');
    } else {
      if (count(notice, ".colorFilter($r('app.color.desktop_state_warn_label'))") !== 1) {
        problems.push("✗ DesktopWorkbookPreview FeatureNotice 图标未取 desktop_state_warn_label（WebUI ExcelBody.module.css:72-88 .notice）");
      }
      if (count(notice, ".fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1).key('desktopWorkbookUnsupported')") !== 1) {
        problems.push('✗ DesktopWorkbookPreview FeatureNotice 文本未取 desktop_state_warn_label');
      }
      if (/desktop_state_warn_primary/.test(notice)) {
        problems.push('✗ DesktopWorkbookPreview FeatureNotice 仍误用 desktop_state_warn_primary');
      }
    }
  }

  // D. R6 VoiceInput：ghost 圆钮图标取 label-primary，保留材质底色/hover/焦点与无障碍。
  const voice = f.voice;
  if (!voice) {
    problems.push(`✗ 缺少文件：${FILES.voice}`);
  } else {
    const action = slice(voice, 'private Action(', ['\n  build()']);
    if (!action) {
      problems.push('✗ DesktopVoiceInput.ets 缺少 Action 区块');
    } else {
      if (count(action, ".colorFilter($r('app.color.desktop_surface_label_primary'))") !== 1) {
        problems.push("✗ DesktopVoiceInput Action 图标未取 desktop_surface_label_primary（WebUI Button.module.css:13 ghost 默认）");
      }
      if (action.includes('sys.color.font_secondary')) {
        problems.push('✗ DesktopVoiceInput Action 仍使用 sys.color.font_secondary');
      }
      if (!action.includes('$r(\'app.color.composer_selector_fill\')') ||
        !action.includes('$r(\'app.color.desktop_surface_hover_solid\')')) {
        problems.push('✗ DesktopVoiceInput Action 丢失选择器底色或 hover-solid（VoiceInput.module.css:4,6）');
      }
      if (!action.includes('.focusOnTouch(false)') || !action.includes('.accessibilityText(label)')) {
        problems.push('✗ DesktopVoiceInput Action 丢失 focusOnTouch(false) 或 accessibilityText');
      }
    }
    const trigger = "Image($r('app.media.dsh_voice_microphone_outline')).width(18).height(18)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))";
    if (!voice.includes(trigger)) {
      problems.push("✗ DesktopVoiceInput 触发图标未取 desktop_surface_label_primary");
    }
    if (count(voice, "'desktopVoiceRetry'") !== 1 ||
      !voice.includes("this.Action($r('app.media.dsh_voice_microphone_outline'), 'desktopVoiceRetry',\n            $r('app.string.desktop_voice_retry'), (): void => { this.start(); }, 18)")) {
      problems.push('✗ DesktopVoiceInput 重试按钮 key/accessibilityText 丢失');
    }
    if (!voice.includes(".focusOnTouch(false)\n            .fontColor($r('app.color.desktop_surface_label_primary'))")) {
      problems.push("✗ DesktopVoiceInput 插入按钮文案未取 desktop_surface_label_primary（ghost Button）");
    }
  }

  // E. R2 ChatRunning：基色保持 label-deep-diving 纯色，shimmer 令牌已备但不得误当基色；保留静态/动画鲸鱼。
  const running = f.chatRunning;
  if (!running) {
    problems.push(`✗ 缺少文件：${FILES.chatRunning}`);
  } else {
    if (!running.includes("Text(this.label()).key('desktopChatRunningLabel')") ||
      count(running, ".fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)") !== 1) {
      problems.push('✗ DesktopChatRunningStatus 运行文字未保持 desktop_chat_running_label 基色');
    }
    const runningBaseLabelStart = running.indexOf("Text(this.label()).key('desktopChatRunningLabel')");
    const runningShimmerOverlayStart = running.indexOf('if (this.shimmerOverlayActive())', runningBaseLabelStart);
    if (runningBaseLabelStart < 0 || runningShimmerOverlayStart < 0 ||
      running.slice(runningBaseLabelStart, runningShimmerOverlayStart).includes("fontColor($r('app.color.desktop_chat_running_shimmer'))")) {
      problems.push('✗ DesktopChatRunningStatus 不得把 desktop_chat_running_shimmer 当作纯色基色');
    }
    if (!running.includes("Image($r('app.media.dsh_chat_running_whale_still'))") ||
      !running.includes("Image($r('app.media.dsh_chat_running_whale'))")) {
      problems.push('✗ DesktopChatRunningStatus 丢失静/动鲸鱼图标');
    }
    if (count(running, 'setInterval(') !== 1 || !running.includes('RUN_CLOCK_INTERVAL_MS: number = 1000')) {
      problems.push('✗ DesktopChatRunningStatus 计时器应保持单一 1000ms 时钟（不得新增高频定时器做 shimmer）');
    }
  }
  return problems;
}

function load() {
  const files = {};
  for (const key of ['modelsEditor', 'workbook', 'voice', 'chatRunning']) files[key] = read(FILES[key]);
  const tokens = {};
  for (const key of ['baseColor', 'darkColor', 'baseSurface', 'darkSurface']) tokens[key] = read(FILES[key]);
  return { files, tokens };
}

const input = load();
const problems = judge(input);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 深色/图标剩余项：R11 ModelEditor business primary、R7 Workbook warn-label、R6 VoiceInput ghost label-primary、R2 shimmer 令牌与纯色基色均对齐 WebUI');

if (process.argv.includes('--self-test')) {
  const K = FILES;
  const setColor = (t, name, value) => {
    const parsed = JSON.parse(t);
    parsed.color = parsed.color.map((row) => (row.name === name ? { ...row, value } : row));
    return JSON.stringify(parsed, null, 2);
  };
  const dropColor = (t, name) => {
    const parsed = JSON.parse(t);
    parsed.color = parsed.color.filter((row) => row.name !== name);
    return JSON.stringify(parsed, null, 2);
  };
  const addColor = (t, name, value) => {
    const parsed = JSON.parse(t);
    parsed.color = [...parsed.color, { name, value }];
    return JSON.stringify(parsed, null, 2);
  };
  const editFile = (key, mutate) => (t) => ({ ...t, files: { ...t.files, [key]: mutate(t.files[key]) } });
  const mutations = [
    // 令牌：错值 / 缺失 / 重复
    ['shimmer 亮色错值', (t) => ({ ...t, tokens: { ...t.tokens, baseColor: setColor(t.tokens.baseColor, 'desktop_chat_running_shimmer', '#243D81') } }), /base desktop_chat_running_shimmer/],
    ['shimmer 暗色错值', (t) => ({ ...t, tokens: { ...t.tokens, darkColor: setColor(t.tokens.darkColor, 'desktop_chat_running_shimmer', '#8ABCFD') } }), /dark desktop_chat_running_shimmer/],
    ['shimmer 亮色缺失', (t) => ({ ...t, tokens: { ...t.tokens, baseColor: dropColor(t.tokens.baseColor, 'desktop_chat_running_shimmer') } }), /base desktop_chat_running_shimmer.*缺失/],
    ['shimmer 暗色缺失', (t) => ({ ...t, tokens: { ...t.tokens, darkColor: dropColor(t.tokens.darkColor, 'desktop_chat_running_shimmer') } }), /dark desktop_chat_running_shimmer.*缺失/],
    ['shimmer 跨文件重复', (t) => ({ ...t, tokens: { ...t.tokens, baseSurface: addColor(t.tokens.baseSurface, 'desktop_chat_running_shimmer', '#243D80') } }), /同时在 color\.json 与 desktop_surface_tokens\.json|重复定义/],
    ['running_label 回退旧蓝', (t) => ({ ...t, tokens: { ...t.tokens, baseColor: setColor(t.tokens.baseColor, 'desktop_chat_running_label', '#3367E3') } }), /base desktop_chat_running_label/],
    ['warn_label 回退非令牌橙', (t) => ({ ...t, tokens: { ...t.tokens, darkColor: setColor(t.tokens.darkColor, 'desktop_state_warn_label', '#E9AD51') } }), /dark desktop_state_warn_label/],
    ['label_primary 回退暗色错值', (t) => ({ ...t, tokens: { ...t.tokens, darkSurface: setColor(t.tokens.darkSurface, 'desktop_surface_label_primary', '#FFFFFF') } }), /dark desktop_surface_label_primary/],
    // R11 ModelEditor
    ['ModelEditor 写死旧蓝', editFile('modelsEditor', (s) => s.replace("$r('app.color.desktop_state_business_primary')", "'#4084DB'")), /DesktopDeepSeekModelsEditor\.ets/],
    ['ModelEditor 写死旧蓝 #3367E3', editFile('modelsEditor', (s) => s.replace(".height(2).layoutWeight(1).backgroundColor($r('app.color.desktop_state_business_primary'))", ".height(2).layoutWeight(1).backgroundColor('#3367E3')")), /DesktopDeepSeekModelsEditor\.ets/],
    ['ModelEditor 缺文件', editFile('modelsEditor', () => ''), /缺少文件.*DesktopDeepSeekModelsEditor/],
    // R7 Workbook
    ['Workbook 图标回退 warn-primary', editFile('workbook', (s) => s.replace(".colorFilter($r('app.color.desktop_state_warn_label'))", ".fillColor($r('app.color.desktop_state_warn_primary'))")), /FeatureNotice/],
    ['Workbook 文本回退 warn-primary', editFile('workbook', (s) => s.replace(".fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1).key('desktopWorkbookUnsupported')", ".fontColor($r('app.color.desktop_state_warn_primary')).layoutWeight(1).key('desktopWorkbookUnsupported')")), /FeatureNotice|desktopWorkbookUnsupported/],
    ['Workbook 缺文件', editFile('workbook', () => ''), /缺少文件.*DesktopWorkbookPreview/],
    // R6 VoiceInput
    ['Voice Action 回退 font_secondary', editFile('voice', (s) => s.replace(".colorFilter($r('app.color.desktop_surface_label_primary'))\n        .supportSvg2(true).draggable(false).accessibilityLevel('no')\n    // `.roundButton`", ".colorFilter($r('sys.color.font_secondary'))\n        .supportSvg2(true).draggable(false).accessibilityLevel('no')\n    // `.roundButton`")), /Action|font_secondary/],
    ['Voice 触发图标回退无 colorFilter', editFile('voice', (s) => s.replace("Image($r('app.media.dsh_voice_microphone_outline')).width(18).height(18)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))", "Image($r('app.media.dsh_voice_microphone_outline')).width(18).height(18)")), /触发图标/],
    ['Voice 丢失材质底色', editFile('voice', (s) => s.replace("$r('app.color.composer_selector_fill')", "Color.Transparent")), /Action|选择器底色/],
    ['Voice 丢失无障碍文案', editFile('voice', (s) => s.replace("$r('app.string.desktop_voice_retry'), (): void => { this.start(); }, 18)", "(): void => { this.start(); }, 18)")), /重试按钮/],
    ['Voice 缺文件', editFile('voice', () => ''), /缺少文件.*DesktopVoiceInput/],
    // R2 ChatRunning
    ['ChatRunning 基色改为 shimmer 令牌', editFile('chatRunning', (s) => s.replace("fontColor($r('app.color.desktop_chat_running_label'))", "fontColor($r('app.color.desktop_chat_running_shimmer'))")), /ChatRunning/],
    ['ChatRunning 新增高频定时器', editFile('chatRunning', (s) => s.replace('this.timer = setInterval(', 'this.timer = setInterval((): void => {}, 16); this.timer = setInterval(')), /单一 1000ms 时钟/],
    ['ChatRunning 丢失静态鲸鱼', editFile('chatRunning', (s) => s.replace("$r('app.media.dsh_chat_running_whale_still')", "$r('app.media.dsh_chat_running_whale')")), /静\/动鲸鱼/],
    ['ChatRunning 缺文件', editFile('chatRunning', () => ''), /缺少文件.*DesktopChatRunningStatus/],
  ];
  let missed = 0;
  for (const [label, mutate, expect] of mutations) {
    const mutated = mutate(input);
    if (JSON.stringify(mutated) === JSON.stringify(input)) {
      console.error(`✗ 自检：变异锚点未命中（${label}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${label} ${expect}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}