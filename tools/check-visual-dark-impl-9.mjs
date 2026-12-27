#!/usr/bin/env node
// 第 12 轮任务 13 门禁：R12-4 在 R12-9 独占文件上的剩余深色项（D12D-05/06/08 + 亮暗不回退）。
// 只读源码，不修改任何文件；--self-test 对关键锚点做变异并确认判红（任意变异未检出 -> rc 3）。
//
// 覆盖：
//   - DesktopFilesPane 3 处 / DesktopPdfPreview 1 处（D12D-05）；
//     DesktopTimelineSettings 1 处（D12D-06）；
//     DesktopVoiceSettings 1 处 / DesktopAccountOnboardingLayer 2 处（D12D-08）
//     全部 LoadingProgress 取 `sys.color.font_tertiary`（WebUI StateDot.module.css:53-57 spinner =
//     label-tertiary；design-platform.css:265,420 亮 #81858C / 暗 #ADB2B8）。
//     DesktopCompactionRow 运行态已改为保留 API 图标 + `desktop_chat_running_label` 静态提示，
//     锁定 0 处 LoadingProgress，并校验图标尺寸/前景、运行提示、无障碍与打开禁用守卫。
//   - DesktopWorkspace 侧栏运行中会话 spinner 保持 font_tertiary（R11-3 D10-09 不回退）。
//   - 防回退：spinner 链不得出现硬编码 hex / sys.color.brand / sys.color.warning / 手动亮暗分支；
//     每个文件 LoadingProgress 总数锁定，新增未着色 spinner 判红。
//   - 亮暗：DesktopReasoningHeader 的亮/暗墨色常量与 WebUI label-tertiary/label-secondary 精确一致，
//     且 appearance 分支保留（R12-4 §二.5 已验证值正确，本门禁防漂移）。
//   - 保留 R12-9 a11y 锚点（ALERT_DIALOG、FILL 覆盖隐藏预览、PDF passwordFeedback、CompactionRow 图标/状态）。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const FILES = {
  onboardingLayer: D + 'DesktopAccountOnboardingLayer.ets',
  compaction: D + 'DesktopCompactionRow.ets',
  files: D + 'DesktopFilesPane.ets',
  pdf: D + 'DesktopPdfPreview.ets',
  reasoning: D + 'DesktopReasoningHeader.ets',
  timeline: D + 'DesktopTimelineSettings.ets',
  voice: D + 'DesktopVoiceSettings.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
};

// 每个文件的 LoadingProgress 总数（锁定，防止新增漏色 spinner 不触发）。
const SPINNER_TOTAL = [
  ['onboardingLayer', 2],
  ['compaction', 0],
  ['files', 3],
  ['pdf', 1],
  ['timeline', 1],
  ['voice', 1],
  ['workspace', 1],
];

// 精确着色锚点（亮暗统一由 sys.color.font_tertiary 语义 token 分档，不写死 hex）。
const SPINNER_ANCHORS = [
  ['onboardingLayer', "LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))",
    '加载页 spinner label-tertiary'],
  ['onboardingLayer',
    "LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')",
    '保留预览加载提示 spinner label-tertiary（a11y no 保留）'],
  ['files', "LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary'))",
    '文件行 loading spinner label-tertiary'],
  ['files', "LoadingProgress().width(25).height(25).color($r('sys.color.font_tertiary'))",
    '预览载入 spinner label-tertiary'],
  ['files', "LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')).margin(6)",
    '导航搜索中 spinner label-tertiary'],
  ['pdf', "LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')).accessibilityLevel('no')",
    'PDF 加载 spinner label-tertiary（a11y no 保留）'],
  ['timeline', "if (this.reading) { LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')) }",
    '时间线设置读取中 spinner label-tertiary'],
  ['voice', "LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary'))",
    '语音目录准备 spinner label-tertiary'],
  ['compaction', "$r('app.media.dsh_compaction_api_outline')",
    'CompactionRow 运行态保留 API 图标（替代原 LoadingProgress）'],
  ['workspace',
    "LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary')).key('desktopSessionRunning-' + session.id)",
    '侧栏运行中会话转圈 label-tertiary'],
];

const TOKEN = ".color($r('sys.color.font_tertiary'))";

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key] || !t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key] && t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };

  // ── A. 文件存在 + spinner 总数锁定 ─────────────────────────────────────────
  for (const key of Object.keys(FILES)) {
    if (!t[key]) problems.push(`✗ 缺少文件 ${FILES[key]}`);
  }
  for (const [key, expected] of SPINNER_TOTAL) {
    const total = count(t[key] ?? '', 'LoadingProgress()');
    if (total !== expected) problems.push(`✗ ${key}: LoadingProgress 应 ${expected} 处，实际 ${total}`);
  }

  // ── B. 每个 spinner 链必须取 font_tertiary，且无硬编码/系统品牌色/手动亮暗分支 ──
  for (const [key] of SPINNER_TOTAL) {
    const text = t[key] ?? '';
    let at = 0;
    while ((at = text.indexOf('LoadingProgress()', at)) !== -1) {
      const chain = text.slice(at, at + 180);
      if (!chain.includes(TOKEN)) {
        problems.push(`✗ ${key}: 存在未设 label-tertiary 的 LoadingProgress（偏移 ${at}）`);
      }
      if (/\.color\([^)]*#[0-9A-Fa-f]{6,8}/.test(chain) || chain.includes(".color('#")) {
        problems.push(`✗ ${key}: spinner 硬编码 hex 颜色（偏移 ${at}）`);
      }
      if (chain.includes('sys.color.brand') || chain.includes('sys.color.warning')) {
        problems.push(`✗ ${key}: spinner 残留系统品牌/警告色（偏移 ${at}）`);
      }
      if (chain.includes('this.dark()') || chain.includes('appearance')) {
        problems.push(`✗ ${key}: spinner 不得手写亮暗分支（应走语义 token）`);
      }
      at += 'LoadingProgress()'.length;
    }
  }

  // ── C. 精确锚点（含 R11/R12-9 保留项）─────────────────────────────────────
  for (const [key, needle, label] of SPINNER_ANCHORS) need(key, needle, label);
  // CompactionRow 运行态：保留 API 图标 + desktop_chat_running_label 提示，不再使用 LoadingProgress。
  {
    const c = t.compaction ?? '';
    if (c.includes('LoadingProgress(')) problems.push('✗ compaction: 运行态残留 LoadingProgress');
    need('compaction',
      "Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)\n          .supportSvg2(true).draggable(false).accessibilityLevel('no')",
      'CompactionRow 图标尺寸=bodySize + SVG + 非交互 + 无障碍屏蔽保留');
    need('compaction', "private running(): boolean {\n    return this.row.status === 'running';\n  }",
      'CompactionRow 运行态判定 running() 保留');
    need('compaction', "private titleShader(): ShaderStyle {",
      'CompactionRow 标题扫光 titleShader() 保留');
    need('compaction', "private summaryShader(): ShaderStyle {",
      'CompactionRow 摘要扫光 summaryShader() 保留');
    need('compaction',
      "Text(this.title()).fontSize(desktopSecondaryFontSize(this.bodySize))\n          .lineHeight(24 + desktopContentFontDelta(this.bodySize)).fontFamily(this.fontFamily)\n          .fontColor($r('app.color.desktop_chat_running_label')).maxLines(1)\n          .shaderStyle(this.titleShader())",
      'CompactionRow 运行态标题取 desktop_chat_running_label + titleShader 扫光');
    need('compaction',
      ".fontColor($r('app.color.desktop_chat_running_label')).shaderStyle(this.summaryShader())",
      'CompactionRow 运行态摘要取 desktop_chat_running_label + summaryShader 扫光');
    if (count(c, ".fontColor($r('app.color.desktop_chat_running_label'))") !== 2) {
      problems.push('✗ compaction: 标题与摘要运行态前景应各 1 处 desktop_chat_running_label（共 2 处）');
    }
    if (count(c, 'if (this.running()) {') !== 2) {
      problems.push('✗ compaction: 运行态标题/摘要分支应各 1 处 if (this.running())（共 2 处）');
    }
    need('compaction', "$r('app.string.desktop_compaction_running')",
      'CompactionRow 运行态摘要文案 desktop_compaction_running 保留');
    need('compaction', "if (this.opening || this.running()) { return $r('app.string.status_running'); }",
      'CompactionRow 打开/运行态无障碍状态提示 status_running 保留');
    need('compaction', '.accessibilityStateDescription(this.statusLabel())',
      'CompactionRow 无障碍状态描述挂载保留');
    need('compaction', '.enabled(!this.opening)',
      'CompactionRow 打开中禁用守卫保留');
  }
  need('voice', "$r('app.string.desktop_voice_preparing')", '语音准备中文案锚点保留');
  need('files', "LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')).margin(6)",
    '导航搜索 spinner 与 margin 保留');

  // ── D. 亮暗不回退：DesktopReasoningHeader 两档墨色 = label-tertiary / label-secondary ──
  {
    // WebUI design-platform.css:262-265,417-420（亮 #61666B/#81858C，暗 #CFD3D6/#ADB2B8）。
    need('reasoning', 'const LIGHT_INK: number = 0xFF81858C;', 'LIGHT_INK 亮档普通墨色=label-tertiary #81858C');
    need('reasoning', 'const LIGHT_HOVER_INK: number = 0xFF61666B;', 'LIGHT_HOVER_INK 亮档 hover 墨色=label-secondary #61666B');
    need('reasoning', 'const DARK_INK: number = 0xFFADB2B8;', 'DARK_INK 暗档普通墨色=label-tertiary #ADB2B8');
    need('reasoning', 'const DARK_HOVER_INK: number = 0xFFCFD3D6;', 'DARK_HOVER_INK 暗档 hover 墨色=label-secondary #CFD3D6');
    need('reasoning', "this.dark = this.appearance === 'dark';", 'appearance 亮暗显式分支保留');
    need('reasoning', 'resourceManager.ColorMode.DARK', 'system 跟随系统暗色保留');
    need('reasoning', 'if (this.dark) { return this.hovered ? DARK_HOVER_INK : DARK_INK; }',
      'ink() 暗档分支保留');
  }

  // ── E. R12-9 / R12-7 / R11 既有锚点不回退 ─────────────────────────────────
  {
    need('onboardingLayer', 'AccessibilityRoleType.ALERT_DIALOG', 'R12-9 退出/跳过确认层 ALERT_DIALOG 保留');
    need('files', '.enabled(!this.previewCoveredByNavigator())', 'R12-9 previewCoveredByNavigator 覆盖时禁用保留');
    need('files', ".accessibilityLevel(this.previewCoveredByNavigator() ? 'no-hide-descendants' : 'auto')",
      'R12-9 预览被覆盖时移出无障碍树保留');
    need('pdf', "@State @Watch('passwordChanged') private passwordFeedback: number = 0;",
      'R12-9 PDF passwordFeedback 密码态播报字段保留');
    need('pdf', 'this.passwordFeedback = this.passwordAttempt;', 'R12-9 PDF 播报触发保留');
  }

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R12-9 文件深色项：7 文件 9 处 LoadingProgress 全取 font_tertiary，CompactionRow 运行态保留 API 图标/desktop_chat_running_label，亮暗常量与 a11y 锚点不回退');

if (process.argv.includes('--self-test')) {
  const rep = (value, from, to) => {
    if (!value.includes(from)) throw new Error(`self-test 变异锚点缺失：${from}`);
    return value.replace(from, to);
  };
  const mutations = [
    ['AccountOnboardingLayer 24px spinner 漏色', (s) => ({ ...s, onboardingLayer: rep(s.onboardingLayer,
      "LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))",
      'LoadingProgress().width(24).height(24)') }), /未设 label-tertiary|font_tertiary/],
    ['AccountOnboardingLayer 16px spinner 漏色', (s) => ({ ...s, onboardingLayer: rep(s.onboardingLayer,
      "LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')",
      "LoadingProgress().width(16).height(16).accessibilityLevel('no')") }), /未设 label-tertiary|font_tertiary/],
    ['CompactionRow 运行态前景回退 font_tertiary', (s) => ({ ...s, compaction: rep(s.compaction,
      ".fontColor($r('app.color.desktop_chat_running_label'))",
      ".fontColor($r('sys.color.font_tertiary'))").replaceAll(
      ".fontColor($r('app.color.desktop_chat_running_label'))",
      ".fontColor($r('sys.color.font_tertiary'))") }), /desktop_chat_running_label/],
    ['CompactionRow 标题扫光丢失', (s) => ({ ...s, compaction: rep(s.compaction,
      ".shaderStyle(this.titleShader())", '') }), /titleShader/],
    ['CompactionRow 摘要扫光丢失', (s) => ({ ...s, compaction: rep(s.compaction,
      ".shaderStyle(this.summaryShader())", '') }), /summaryShader/],
    ['CompactionRow 图标丢失 a11y 屏蔽', (s) => ({ ...s, compaction: rep(s.compaction,
      "Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)\n          .supportSvg2(true).draggable(false).accessibilityLevel('no')",
      "Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)\n          .supportSvg2(true).draggable(false)") }),
      /图标尺寸.*无障碍屏蔽/],
    ['CompactionRow 默认图标退回非 API 图标', (s) => ({ ...s, compaction: rep(s.compaction,
      "return $r('app.media.dsh_compaction_api_outline');",
      "return $r('app.media.dsh_queue_chevron_down_outline');") }), /CompactionRow 运行态保留 API 图标/],
    ['CompactionRow 重新引入 LoadingProgress', (s) => ({ ...s, compaction: rep(s.compaction,
      'Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)',
      "LoadingProgress().width(this.bodySize).height(this.bodySize).color($r('sys.color.font_tertiary'))\n        Image(this.leadingIcon()).width(this.bodySize).height(this.bodySize)") }),
      /LoadingProgress/],
    ['CompactionRow 运行态 a11y 状态丢失', (s) => ({ ...s, compaction: rep(s.compaction,
      "if (this.opening || this.running()) { return $r('app.string.status_running'); }",
      "if (this.opening) { return $r('app.string.status_running'); }") }), /status_running/],
    ['CompactionRow 打开禁用守卫丢失', (s) => ({ ...s, compaction: rep(s.compaction,
      '.enabled(!this.opening)', '.enabled(true)') }), /禁用守卫/],
    ['FilesPane 14px spinner 漏色', (s) => ({ ...s, files: rep(s.files,
      "LoadingProgress().width(14).height(14).color($r('sys.color.font_tertiary'))",
      'LoadingProgress().width(14).height(14)') }), /未设 label-tertiary|font_tertiary/],
    ['FilesPane 25px spinner 漏色', (s) => ({ ...s, files: rep(s.files,
      "LoadingProgress().width(25).height(25).color($r('sys.color.font_tertiary'))",
      'LoadingProgress().width(25).height(25)') }), /未设 label-tertiary|font_tertiary/],
    ['FilesPane 22px spinner 漏色', (s) => ({ ...s, files: rep(s.files,
      "LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')).margin(6)",
      'LoadingProgress().width(22).height(22).margin(6)') }), /未设 label-tertiary|font_tertiary/],
    ['PdfPreview spinner 漏色', (s) => ({ ...s, pdf: rep(s.pdf,
      "LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')).accessibilityLevel('no')",
      "LoadingProgress().width(22).height(22).accessibilityLevel('no')") }), /未设 label-tertiary|font_tertiary/],
    ['TimelineSettings spinner 漏色', (s) => ({ ...s, timeline: rep(s.timeline,
      "if (this.reading) { LoadingProgress().width(22).height(22).color($r('sys.color.font_tertiary')) }",
      'if (this.reading) { LoadingProgress().width(22).height(22) }') }), /未设 label-tertiary|font_tertiary/],
    ['VoiceSettings spinner 漏色', (s) => ({ ...s, voice: rep(s.voice,
      "LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary'))",
      'LoadingProgress().width(18).height(18)') }), /未设 label-tertiary|font_tertiary/],
    ['Workspace 运行 spinner 回退 brand', (s) => ({ ...s, workspace: rep(s.workspace,
      "LoadingProgress().width(13).height(13).color($r('sys.color.font_tertiary')).key('desktopSessionRunning-' + session.id)",
      "LoadingProgress().width(13).height(13).color($r('sys.color.brand')).key('desktopSessionRunning-' + session.id)") }),
      /未设 label-tertiary|品牌|font_tertiary/],
    ['spinner 改硬编码亮档 hex', (s) => ({ ...s, onboardingLayer: rep(s.onboardingLayer,
      "LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))",
      "LoadingProgress().width(24).height(24).color('#81858C')") }), /硬编码 hex|未设 label-tertiary/],
    ['VoiceSettings 新增未着色 spinner', (s) => ({ ...s, voice: rep(s.voice,
      "LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary'))",
      "LoadingProgress().width(18).height(18).color($r('sys.color.font_tertiary'))\n          LoadingProgress().width(10).height(10)") }),
      /LoadingProgress 应 1 处|未设 label-tertiary/],
    ['ReasoningHeader 亮档墨色漂移', (s) => ({ ...s, reasoning: rep(s.reasoning,
      'const LIGHT_INK: number = 0xFF81858C;', 'const LIGHT_INK: number = 0xFF61666B;') }), /LIGHT_INK/],
    ['ReasoningHeader 暗档 hover 墨色漂移', (s) => ({ ...s, reasoning: rep(s.reasoning,
      'const DARK_HOVER_INK: number = 0xFFCFD3D6;', 'const DARK_HOVER_INK: number = 0xFFADB2B8;') }), /DARK_HOVER_INK/],
    ['ReasoningHeader 暗档分支丢失', (s) => ({ ...s, reasoning: rep(s.reasoning,
      "this.dark = this.appearance === 'dark';", 'this.dark = false;') }), /appearance/],
    ['AccountOnboardingLayer ALERT_DIALOG 丢失', (s) => ({ ...s, onboardingLayer: rep(s.onboardingLayer,
      'AccessibilityRoleType.ALERT_DIALOG', 'AccessibilityRoleType.NONE') }), /ALERT_DIALOG/],
    ['FilesPane FILL 覆盖禁用丢失', (s) => ({ ...s, files: rep(s.files,
      '.enabled(!this.previewCoveredByNavigator())', '.enabled(true)') }), /previewCoveredByNavigator/],
    ['PdfPreview passwordFeedback 丢失', (s) => ({ ...s, pdf: rep(s.pdf,
      "@State @Watch('passwordChanged') private passwordFeedback: number = 0;", '') }), /passwordFeedback/],
  ];
  let failed = 0;
  for (const [name, mutate, pattern] of mutations) {
    let mutated;
    try {
      mutated = mutate(texts);
    } catch (err) {
      console.error(`✗ 自检变异体无法应用「${name}」：${err.message}`);
      failed += 1;
      continue;
    }
    const found = judge(mutated);
    if (!found.some((p) => pattern.test(p))) {
      console.error(`✗ 自检未判红「${name}」（期望命中 ${pattern}）`);
      failed += 1;
    }
  }
  if (failed) {
    console.error(`自检失败：${failed}/${mutations.length} 个变异体未判红。`);
    process.exit(3);
  }
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}