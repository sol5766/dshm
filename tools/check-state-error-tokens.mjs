#!/usr/bin/env node
// 共享语义色令牌门禁（2026-12-16 任务 A2）：
// 钉住 state-error-primary / file-upload-track / label-caption 三枚令牌的 base+dark 取值，
// 以及 DesktopAttachments / DesktopProcessPane 中已确认对应 WebUI 语义的关键使用点。
// 真源：随包 WebUI design-platform.css:253,291,314,408,446,468；
// ComposerAttachments.module.css:34,51,62；ToolRow.module.css:32,167,251,271。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COLOR_FILES = {
  base: 'entry/src/main/resources/base/element/color.json',
  dark: 'entry/src/main/resources/dark/element/color.json',
};
const SOURCE_FILES = {
  attachments: 'entry/src/main/ets/desktop/DesktopAttachments.ets',
  process: 'entry/src/main/ets/desktop/DesktopProcessPane.ets',
};
const EXPECTED = [
  ['desktop_state_error_primary', '#EC1313', '#F25A5A',
    'design-platform.css:291,446 state-error-primary（亮 red-600 / 暗 red-400）'],
  ['desktop_file_upload_track', '#14000000', '#14000000',
    'design-platform.css:314,468 specific-file-upload-track（rgba(0,0,0,0.08) 两档同值）'],
  ['desktop_surface_label_caption', '#ADB2B8', '#81858C',
    'design-platform.css:253,408 label-caption（亮 neutral-bluish-400 / 暗 neutral-bluish-600）'],
];

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : '';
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
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function sliceOf(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function judge(texts) {
  const problems = [];
  const base = colorMap(texts.base, problems, COLOR_FILES.base);
  const dark = colorMap(texts.dark, problems, COLOR_FILES.dark);

  for (const [name, baseValue, darkValue, source] of EXPECTED) {
    if (base.get(name) !== baseValue) {
      problems.push(`✗ base ${name} 期望 ${baseValue}，实际 ${base.get(name) ?? '缺失'}（${source}）`);
    }
    if (dark.get(name) !== darkValue) {
      problems.push(`✗ dark ${name} 期望 ${darkValue}，实际 ${dark.get(name) ?? '缺失'}（${source}）`);
    }
  }

  const attachments = texts.attachments;
  const process = texts.process;
  if (!attachments) problems.push('✗ 缺少 DesktopAttachments.ets');
  if (!process) problems.push('✗ 缺少 DesktopProcessPane.ets');

  // ---- DesktopAttachments：失败描边 / 失败字形 / 上传进度轨 ----
  const frameStroke = sliceOf(attachments, 'private frameStroke(', '\n  }');
  if (!frameStroke.includes("if (this.thumbnailFailed) { return $r('app.color.desktop_state_error_primary'); }")) {
    problems.push('✗ 附件缩略图失败描边未取 state-error-primary（ComposerAttachments.module.css:33-36）');
  }
  const glyph = sliceOf(attachments, 'private FailureGlyph(', '\n  }');
  if (!glyph.includes(".colorFilter($r('app.color.desktop_state_error_primary'))")) {
    problems.push('✗ 附件失败字形未取 state-error-primary（ComposerAttachments.module.css:46-52）');
  }
  const track = sliceOf(attachments, 'private PendingTrack(', '\n  }');
  if (!/\.height\(2\)\.borderRadius\(ATTACHMENT_PROGRESS_RADIUS\)\s*(?:\/\/[^\n]*\n\s*)*\.backgroundColor\(\$r\('app\.color\.desktop_file_upload_track'\)\)/.test(track)) {
    problems.push('✗ 上传进度轨底色未取 file-upload-track（ComposerAttachments.module.css:54-64）');
  }
  if (attachments.includes('workspace_status_error')) {
    problems.push('✗ DesktopAttachments 仍残留语义不匹配的 workspace_status_error');
  }

  // ---- DesktopProcessPane：失败摘要 / ioText 失败色 / ioLabel 与分隔点 label-caption ----
  const summaryInk = sliceOf(process, 'private summaryInk(', '\n  }');
  if (!summaryInk.includes("return $r('app.color.desktop_state_error_primary');")) {
    problems.push('✗ 工具行失败摘要未取 state-error-primary（ToolRow.module.css:165-168）');
  }
  if (!/row\.item\.toolState === ToolState\.FAILED \|\| row\.item\.toolState === ToolState\.REJECTED \?\s*\$r\('app\.color\.desktop_state_error_primary'\)/.test(process)) {
    problems.push('✗ ioText 失败色未取 state-error-primary（ToolRow.module.css:269-272）');
  }
  const details = sliceOf(process, 'private Details(', '\n  }');
  for (const [key, label] of [
    ['desktop_process_arguments', 'IN'],
    ['desktop_process_result', 'OUT'],
  ]) {
    const re = new RegExp(
      `Text\\(\\$r\\('app\\.string\\.${key}'\\)\\)\\.fontSize\\(Fs\\.CAPTION\\)(?:(?!Text\\()[\\s\\S])*?\\.fontColor\\(\\$r\\('app\\.color\\.desktop_surface_label_caption'\\)\\)`);
    if (!re.test(details)) {
      problems.push(`✗ ioCard ${label} 标签未取 label-caption（desktop_surface_label_caption，ToolRow.module.css:242-252）`);
    }
  }
  if (!/Circle\(\)\.width\(2\)\.height\(2\)\.fill\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/.test(process)) {
    problems.push('✗ 工具行 2×2 分隔点未取 label-caption（desktop_surface_label_caption，ToolRow.module.css:26-33）');
  }
  if (process.includes('desktop_code_caption_ink')) {
    problems.push('✗ DesktopProcessPane 仍把 label-caption 用点借作 desktop_code_caption_ink');
  }
  if (process.includes('workspace_status_error')) {
    problems.push('✗ DesktopProcessPane 仍残留语义不匹配的 workspace_status_error');
  }
  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(COLOR_FILES)) out[key] = read(rel);
  for (const [key, rel] of Object.entries(SOURCE_FILES)) out[key] = read(rel);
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

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS state-error / file-upload-track / label-caption 令牌值与使用点');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['base', (t) => setColor(t, 'desktop_state_error_primary', '#B33232'), /base desktop_state_error_primary/],
    ['dark', (t) => setColor(t, 'desktop_state_error_primary', '#FF9794'), /dark desktop_state_error_primary/],
    ['base', (t) => setColor(t, 'desktop_file_upload_track', '#1A000000'), /base desktop_file_upload_track/],
    ['dark', (t) => setColor(t, 'desktop_file_upload_track', '#1FFFFFFF'), /dark desktop_file_upload_track/],
    ['base', (t) => setColor(t, 'desktop_surface_label_caption', '#ADB2B7'), /base desktop_surface_label_caption/],
    ['dark', (t) => setColor(t, 'desktop_surface_label_caption', '#81858B'), /dark desktop_surface_label_caption/],
    ['dark', (t) => dropColor(t, 'desktop_state_error_primary'), /dark desktop_state_error_primary.*缺失/],
    ['base', (t) => dropColor(t, 'desktop_file_upload_track'), /base desktop_file_upload_track.*缺失/],
    ['attachments', (t) => t.replace(
      "if (this.thumbnailFailed) { return $r('app.color.desktop_state_error_primary'); }",
      "if (this.thumbnailFailed) { return $r('app.color.workspace_status_error'); }"), /失败描边/],
    ['attachments', (t) => t.replace(
      ".colorFilter($r('app.color.desktop_state_error_primary'))",
      ".colorFilter($r('app.color.workspace_status_error'))"), /失败字形/],
    ['attachments', (t) => t.replace("$r('app.color.desktop_file_upload_track')",
      "$r('app.color.desktop_hairline_l2')"), /上传进度轨底色/],
    ['attachments', (t) => t.replace(
      "return this.dark ? $r('app.color.desktop_hairline_l1') : $r('app.color.desktop_hairline_l2');",
      "return $r('app.color.workspace_status_error');"), /DesktopAttachments 仍残留/],
    ['process', (t) => t.replace(
      "return $r('app.color.desktop_state_error_primary');\n    }\n    return this.rowInk(row);",
      "return $r('app.color.workspace_status_error');\n    }\n    return this.rowInk(row);"), /失败摘要/],
    ['process', (t) => t.replace(
      "$r('app.color.desktop_state_error_primary') : $r('sys.color.font_secondary'))",
      "$r('app.color.workspace_status_error') : $r('sys.color.font_secondary'))"), /ioText 失败色/],
    ['process', (t) => t.replace(
      "Text($r('app.string.desktop_process_arguments')).fontSize(Fs.CAPTION)\n              // ToolRow.module.css:247-252 `.ioLabel` 取 --dsw-alias-label-caption。\n              .fontColor($r('app.color.desktop_surface_label_caption'))",
      "Text($r('app.string.desktop_process_arguments')).fontSize(Fs.CAPTION)\n              .fontColor($r('app.color.desktop_code_caption_ink'))"), /ioCard IN 标签/],
    ['process', (t) => t.replace(
      "Text($r('app.string.desktop_process_result')).fontSize(Fs.CAPTION)\n              .fontColor($r('app.color.desktop_surface_label_caption'))",
      "Text($r('app.string.desktop_process_result')).fontSize(Fs.CAPTION)\n              .fontColor($r('app.color.desktop_code_caption_ink'))"), /ioCard OUT 标签/],
    ['process', (t) => t.replace(
      "Circle().width(2).height(2).fill($r('app.color.desktop_surface_label_caption'))",
      "Circle().width(2).height(2).fill($r('sys.color.font_tertiary'))"), /分隔点/],
    ['process', (t) => t.replace(
      ".fontColor($r('app.color.desktop_surface_label_caption'))\n            Scroll() {\n              Text(row.item.toolOutput",
      ".fontColor($r('app.color.desktop_code_caption_ink'))\n            Scroll() {\n              Text(row.item.toolOutput"),
      /desktop_code_caption_ink/],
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