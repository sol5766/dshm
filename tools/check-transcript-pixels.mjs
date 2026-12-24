#!/usr/bin/env node
// 会话正文/工具行/动作卡可见像素残差门禁（2026-12-16 任务 V）。
// 真源：随包 WebUI 0.3.0-rc.2+dshm.40 的 CSS 行号见各条断言注释与 dist/acceptance/20261216-transcript-pixels/report.md。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  process: 'entry/src/main/ets/desktop/DesktopProcessPane.ets',
  action: 'entry/src/main/ets/desktop/DesktopActionCardPane.ets',
  markdown: 'entry/src/main/ets/view/MarkdownRenderer.ets',
};

function judge(texts) {
  const problems = [];
  const process = texts.process;
  const action = texts.action;
  const markdown = texts.markdown;

  // ---- 工具行 / 展开卡（ToolRow.module.css:205-272, 26-33；组头 ChatGroupSeat.module.css:5-127）----
  if (!/Circle\(\)\.width\(2\)\.height\(2\)\.fill\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/.test(process)) {
    problems.push('✗ 工具行分隔点未取 label-caption（desktop_surface_label_caption，ToolRow.module.css:26-33）');
  }
  if (!/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/.test(process)) {
    problems.push('✗ ioCard 描边未取 0.5px border-l1（ToolRow.module.css:210）');
  }
  if (!/Divider\(\)\.strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)/.test(process)) {
    problems.push('✗ ioDivider 未取 border-l2（ToolRow.module.css:256-259）');
  }
  if (/\.border\(\{ width: \{ bottom:/.test(process)) {
    problems.push('✗ 组头仍画底线（ChatGroupSeat.module.css:5-21 `.title` border:0，底线属于旧 TurnProcessNodeView 结构）');
  }
  const groupInk = process.slice(process.indexOf('private groupInk('), process.indexOf('\n  }', process.indexOf('private groupInk(')));
  if (!groupInk.includes('groupHovered') || !groupInk.includes('font_secondary') || !groupInk.includes('font_tertiary')) {
    problems.push('✗ 组头未按 label-tertiary → hover secondary（ChatGroupSeat.module.css:13,23-27）');
  }
  if (!/this\.expanded \? \$r\('app\.media\.dsh_queue_chevron_up_outline'\) :\s*\$r\('app\.media\.dsh_queue_chevron_down_outline'\)/.test(process)) {
    problems.push('✗ 组头箭头未在 leading 槽内按展开切上/下箭头（ChatGroupSeat.tsx:125-127）');
  }
  const review = process.slice(process.indexOf('private FileReview('), process.indexOf('private Details('));
  if (/\.border\(/.test(review)) problems.push('✗ Diff 卡多出描边（CodeCard.module.css:1-8 `.card` 无 border）');
  if (!/\.padding\(\{ top: 6, bottom: 20 \}\)/.test(review)) {
    problems.push('✗ Diff 卡内距未取 DiffBlock.module.css:8 body 6/0/20');
  }
  const lh = process.slice(process.indexOf('private diffLineHeight('), process.indexOf('private PreviewLine('));
  if (!/return 19 \+ this\.codeSize - 11;/.test(lh)) problems.push('✗ diffLineHeight 未取 19 + codeSize - 11');
  const preview = process.slice(process.indexOf('private PreviewLine('), process.indexOf('private DiffFile('));
  if (preview.split('lineHeight(this.diffLineHeight())').length !== 4 || /\.lineHeight\(\d/.test(preview)) {
    problems.push('✗ PreviewLine 三处行高未取 diffLineHeight()');
  }
  if (!review.includes('.margin({ top: 4, bottom: 4, left: 4 })')) problems.push('✗ FileReview 未加上4下4左4外边距');

  // ---- 动作卡 / 插件推荐卡内文（action-cards Card.module.css:1-7；plugin-recommendations Card.module.css:1-16）----
  if (!/Text\(this\.card\.title\)\.fontSize\(Fs\.TITLE_S\)\.lineHeight\(ACTION_TITLE_LINE\)\.fontWeight\(FontWeight\.Medium\)/.test(action)) {
    problems.push('✗ 动作卡标题未取 16/24/500（action-cards Card.module.css:3）');
  }
  if (!/Text\(text\)\.width\('100%'\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(ACTION_TEXT_LINE\)/.test(action)) {
    problems.push('✗ 动作卡正文未取 13/22（action-cards Card.module.css:4）');
  }
  if (/\.borderRadius\(\{ topLeft: 12, topRight: 12 \}\)/.test(action)) {
    problems.push('✗ 插件卡 header 自带内层 12 圆角（应由外层 .card 16 圆角裁切）');
  }
  if (!/\.borderRadius\(Radius\.L\)\.clip\(true\)\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/.test(action)) {
    problems.push('✗ 动作卡外框未带 overflow:hidden 裁切（action-cards Card.module.css:1）');
  }
  if (!/\.border\(\{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/.test(action)) {
    problems.push('✗ 插件卡 footer 分隔线未取 border-l1（plugin-recommendations Card.module.css:10）');
  }

  // ---- Markdown 代码围栏 / 分隔线 / 间距（CodeCard.module.css:107-109；MarkdownText.module.css:53-62,153-159）----
  if (!/const CODE_BODY_PAD_TOP: number = 6;/.test(markdown) || !/const CODE_BODY_PAD_BOTTOM: number = 20;/.test(markdown) ||
    !/\.padding\(\{ top: CODE_BODY_PAD_TOP, bottom: CODE_BODY_PAD_BOTTOM, left: CODE_BODY_PAD_X, right: CODE_BODY_PAD_X \}\)/.test(markdown)) {
    problems.push('✗ Markdown 围栏正文内距未取 6/22/20（CodeCard.module.css:107-109）');
  }
  if (!/Divider\(\)\.strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)/.test(markdown)) {
    problems.push('✗ Markdown hr 未取 0.5px border-l2（MarkdownText.module.css:153-159）');
  }
  const gap = markdown.slice(markdown.indexOf('private blockGap('), markdown.indexOf('\n  }', markdown.indexOf('private blockGap(')));
  if (!/previous\.kind === MdBlockKind\.RULE/.test(gap)) {
    problems.push('✗ blockGap 未给 hr 之后保留 32/8 折叠间距（MarkdownText.module.css:153-159）');
  }
  if (!/previous\.kind === MdBlockKind\.HEADING && previous\.level >= 4/.test(gap)) {
    problems.push('✗ blockGap 未把 h4–h6 后接列表的间距收为 8（MarkdownText.module.css:53-62）');
  }
  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    out[key] = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  }
  return out;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 工具行/动作卡/Markdown 像素残差契约');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['process', /Circle\(\)\.width\(2\)\.height\(2\)\.fill\(\$r\('app\.color\.desktop_surface_label_caption'\)\)/, "Circle().width(2).height(2).fill($r('sys.color.font_tertiary'))", /分隔点/],
    ['process', /\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/, ".border({ width: 0.5, color: $r('app.color.workspace_border') })", /ioCard/],
    ['process', /Divider\(\)\.strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)/, "Divider().strokeWidth(0.5).color($r('app.color.workspace_border'))", /ioDivider/],
    ['process', /\.borderRadius\(Radius\.S\)\.accessibilitySelected\(this\.expanded\)/, ".border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_hairline_l2') }).borderRadius(Radius.S).accessibilitySelected(this.expanded)", /组头仍画底线/],
    ['process', /dsh_queue_chevron_up_outline/, 'dsh_queue_chevron_down_outline', /leading 槽内/],
    ['process', /\.padding\(\{ top: 6, bottom: 20 \}\)/, '.padding(8)', /Diff 卡内距/],
    ['process', /return 19 \+ this\.codeSize - 11;/, 'return 16;', /diffLineHeight/],
    ['process', /Text\(line\.text\)\.fontFamily\(this\.codeFamily\)\.fontSize\(this\.codeSize\)\.lineHeight\(this\.diffLineHeight\(\)\)/, 'Text(line.text).fontFamily(this.codeFamily).fontSize(this.codeSize).lineHeight(16)', /PreviewLine/],
    ['process', /(private FileReview\(row: DesktopToolStep\) \{[\s\S]*?)\.margin\(\{ top: 4, bottom: 4, left: 4 \}\)/, '$1.margin({ top: 4, bottom: 4 })', /FileReview/],
    ['action', /Fs\.TITLE_S\)\.lineHeight\(ACTION_TITLE_LINE\)/, 'Fs.SECONDARY).lineHeight(22)', /动作卡标题/],
    ['action', /Fs\.COMPACT\)\.lineHeight\(ACTION_TEXT_LINE\)/, 'Fs.SECONDARY)', /动作卡正文/],
    ['action', /\.clip\(true\)\.border/, '.border', /overflow:hidden/],
    ['action', /desktop_hairline_l1'\) \}\)/, "desktop_hairline_l2') })", /footer 分隔线/],
    ['markdown', /const CODE_BODY_PAD_TOP: number = 6;/, 'const CODE_BODY_PAD_TOP: number = 16;', /围栏正文内距/],
    ['markdown', /Divider\(\)\.strokeWidth\(0\.5\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)/, 'Divider().color(SemanticColor.DIVIDER)', /Markdown hr/],
    ['markdown', /if \(previous\.kind === MdBlockKind\.RULE\) \{/, 'if (false) {', /hr 之后/],
    ['markdown', /previous\.kind === MdBlockKind\.HEADING && previous\.level >= 4/, 'false', /h4–h6/],
  ];
  let missed = 0;
  for (const [key, find, repl, expect] of mutations) {
    const mutated = { ...texts, [key]: texts[key].replace(find, repl) };
    if (mutated[key] === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key} ${find}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${find}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}