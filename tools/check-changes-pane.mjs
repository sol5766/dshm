#!/usr/bin/env node
/**
 * 门禁：DesktopChangesPane（评审/差异页）头部与工具钮 1:1（2026-12-16 第 2 轮任务 P）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *   · dsh-client-ui-deliverables/src/client/FileDiff.module.css
 *       :3 `.header` height 38 / padding 0 6 0 8 / gap 6 / 底边 0.5px border-l3
 *       :4 `.status` gap 12 / padding 16 / 13px / label-secondary
 *   · dsh-client-ui-deliverables/src/client/ReviewTab.module.css
 *       :4-6 `.selectorButton` 28 高 / padding 0 6 0 8 / radius-sm 8 / 12-20 / label-primary；
 *             hover 与 aria-expanded 底色均为 interactive-bg-hover
 *       :19 `.tools` gap 2
 *       :20-24 `.tool` 28×28 / padding 6 / radius-sm 8；hover 底色 interactive-bg-hover + 墨色 label-primary
 *   · 令牌取值以 resources/{base,dark}/element/{color,desktop_surface_tokens}.json 为准：
 *       desktop_chrome_divider = border-l3（亮 #1F000000 / 暗 #29FFFFFF）
 *       desktop_surface_hover  = interactive-bg-hover（亮 #0F263148 / 暗 #14FFFFFF）
 *
 * 用法：
 *   node tools/check-changes-pane.mjs              # 主跑
 *   node tools/check-changes-pane.mjs --self-test  # 变异体自检（全部必须判红）
 *
 * 退出码：0 通过；1 判红；3 前置缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  pane: 'entry/src/main/ets/desktop/DesktopChangesPane.ets',
  openButton: 'entry/src/main/ets/desktop/DesktopArtifactFileOpenButton.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json'
};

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

function tokenValue(json, name) {
  const m = new RegExp(`"name":\\s*"${name}"[^{}]*?"value":\\s*"([^"]+)"`).exec(json);
  return m ? m[1] : '';
}

export function judge(src) {
  const problems = [];
  const pane = src.pane;

  const build = slice(pane, 'build() {', []);
  const header = slice(pane, 'Row({ space: 6 }) {', ['\n      if (this.loading) {']);
  const selector = slice(header, 'if (this.selectedFile() === undefined) {',
    ['\n        if (this.selectedFile() !== undefined && this.resolvedTarget()']);
  const tools = slice(header, 'Row({ space: 2 }) {', ["\n      }\n      .width('100%').height(38)"]);
  const status = slice(pane, 'if (this.loading) {', ['\n      } else {']);
  const hoverHelpers = slice(pane, 'private toolHovered(', ['  private lineBackground(']);

  // 1. 头部几何：gap 6 / 高 38 / padding 0 6 0 8 / 底边 0.5 l3。
  const firstRow = /Row\(\{ space: (\d+) \}\) \{/.exec(build.slice(build.indexOf('Column() {')));
  if (!firstRow || firstRow[1] !== '6') {
    problems.push('头部 Row gap 不是 6（FileDiff.module.css:3 gap 6）');
  }
  if (header.length === 0) {
    problems.push('找不到头部 Row({ space: 6 }) 或其结束边界（锚点漂移？）');
  }
  if (!/\.width\('100%'\)\.height\(38\)\.padding\(\{ left: 8, right: 6 \}\)/.test(header)) {
    problems.push('头部高度/内距不是 38 + padding(8,6)（FileDiff.module.css:3：38 / 0 6 0 8）');
  }
  if (!/\.border\(\{ width: \{ bottom: 0\.5 \}, color: \$r\('app\.color\.desktop_chrome_divider'\) \}\)/.test(header)) {
    problems.push('头部底边不是 0.5 desktop_chrome_divider（FileDiff.module.css:3 border-l3）');
  }
  if (/workspace_border/.test(header) || /workspace_border/.test(pane)) {
    problems.push('本页仍引用 workspace_border（底/左边框应为 border-l3 → desktop_chrome_divider）');
  }
  if (!/\.border\(\{ width: \{ left: 0\.5 \}, color: \$r\('app\.color\.desktop_chrome_divider'\) \}\)/.test(build)) {
    problems.push('面板左边框不是 0.5 desktop_chrome_divider（border-l3）');
  }
  if (/Row\(\{ space: 4 \}\)/.test(pane) && !/Row\(\{ space: 4 \}\) \{\s*\n\s*Text\(this\.selectedFile\(\)\?\.display/.test(pane)) {
    problems.push('头部/工具组仍有旧的 space 4（WebUI 头部 gap 6、.tools gap 2）');
  }

  // 2. 文件选择器：28 高 / padding 0 6 0 8 / radius-sm 8 / 12-20 墨色与 12px 箭头 / hover 与展开态 wash。
  if (selector.length === 0) {
    problems.push('找不到文件选择器分支');
  } else {
    if (!/\.height\(28\)\.borderRadius\(Radius\.S\)\.padding\(\{ left: 8, right: 6 \}\)/.test(selector)) {
      problems.push('selectorButton 不是高 28 / radius-sm(8) / padding 左 8 右 6（ReviewTab.module.css:5）');
    }
    if (!/Row\(\{ space: 4 \}\)/.test(selector) || !/\.width\(12\)\.height\(12\)/.test(selector)) {
      problems.push('selector 内部 gap 不是 4 或箭头不是 12（ReviewTab.module.css:5,11；ReviewTab.tsx:130）');
    }
    if (/Fs\.COMPACT/.test(selector) || !/fontSize\(Fs\.CAPTION\)\.lineHeight\(DESKTOP_TYPE_SMALL_LINE\)/.test(selector)) {
      problems.push('selector 文本不是 12/20（ReviewTab.module.css:4-5：font-size 12px / line-height 20px）');
    }
    if (!/backgroundColor\(this\.fileMenuOpen \|\| this\.toolHovered\('selector'\) \?[\s\S]*?desktop_surface_hover/.test(selector)) {
      problems.push('selector 缺少 hover/展开态 interactive-bg-hover 底色');
    }
    if (!/\.onHover\([\s\S]*?this\.setToolHover\('selector', hovered\)/.test(selector) ||
      !/\.onFocus\(\(\): void => \{ this\.setToolFocus\('selector', true\); \}\)/.test(selector) ||
      !/\.onBlur\(\(\): void => \{ this\.setToolFocus\('selector', false\); \}\)/.test(selector) ||
      !/\.focusOnTouch\(false\)/.test(selector)) {
      problems.push('selector 缺少 onHover/onFocus/onBlur/focusOnTouch(false) 交互态接线');
    }
    if (!/\.hoverEffect\(HoverEffect\.None\)/.test(selector)) {
      problems.push('selector 未显式 HoverEffect.None（系统高亮会与自绘 wash 叠层）');
    }
    if (!/\.bindMenu\(this\.fileOptions\(\), this\.fileMenuOptions\(\)\)/.test(selector)) {
      problems.push('selector 未通过 fileMenuOptions() 跟踪展开态（aria-expanded hover 底色）');
    }
  }
  if (!/options\.onAppear = \(\): void => \{ this\.fileMenuOpen = true; \};/.test(pane) ||
    !/options\.onDisappear = \(\): void => \{ this\.fileMenuOpen = false; \};/.test(pane)) {
    problems.push('fileMenuOptions() 未在 onAppear/onDisappear 同步 fileMenuOpen');
  }

  // 3. 工具组与工具钮：gap 2；28×28 / padding 6 / radius-sm 8；hover/focus wash + label-primary；无系统 Auto 高亮。
  if (tools.length === 0) {
    problems.push('找不到工具组 Row({ space: 2 })（ReviewTab.module.css:19 `.tools` gap 2）');
  } else {
    if (/HoverEffect\.Auto/.test(tools)) {
      problems.push('工具组仍有 HoverEffect.Auto（应为自绘 wash + HoverEffect.None）');
    }
    if (/\.padding\(0\)/.test(tools)) {
      problems.push('工具钮仍是 padding(0)（应为 padding 6）');
    }
    if (/\.borderRadius\(7\)/.test(tools)) {
      problems.push('工具钮仍是 radius 7（应为 radius-sm 8）');
    }
    const toolSpecs = [
      { name: 'split', anchor: ".key('desktopDiffSplit').width(28).height(28).padding(6).borderRadius(Radius.S)", hover: "this.toolHovered('split')" },
      { name: 'wrap', anchor: ".key('desktopDiffWrap').width(28).height(28).padding(6).borderRadius(Radius.S)", hover: "this.toolHovered('wrap')" },
      { name: 'openFile', anchor: ".id('desktopReviewOpenFile').width(28).height(28).padding(6).borderRadius(Radius.S)", hover: "this.toolHovered('openFile')" },
      { name: 'close', anchor: "}.width(28).height(28).padding(6).borderRadius(Radius.S)", hover: "this.toolHovered('close')" }
    ];
    const toolBlock = (at) => {
      const start = Math.max(0, tools.lastIndexOf('Button(', at));
      const hoverAt = tools.indexOf('hoverEffect(', at);
      const end = hoverAt < 0 ? tools.length : tools.indexOf(')', hoverAt) + 2;
      return tools.slice(start, end);
    };
    for (const spec of toolSpecs) {
      const at = tools.indexOf(spec.anchor);
      if (at < 0) {
        problems.push(`工具钮 ${spec.name} 不是 28×28 / padding 6 / radius-sm 8`);
        continue;
      }
      const block = toolBlock(at);
      if (!block.includes(spec.hover)) {
        problems.push(`工具钮 ${spec.name} 未接线 toolHovered('${spec.name}') hover/focus 态`);
      }
      if (!/\.hoverEffect\(HoverEffect\.None\)/.test(block)) {
        problems.push(`工具钮 ${spec.name} 未显式 HoverEffect.None`);
      }
      if (!block.includes(`this.setToolHover('${spec.name}', hovered)`) ||
        !block.includes(`this.setToolFocus('${spec.name}', true)`) ||
        !block.includes(`this.setToolFocus('${spec.name}', false)`) ||
        !/\.focusOnTouch\(false\)/.test(block)) {
        problems.push(`工具钮 ${spec.name} 缺少 onHover/onFocus/onBlur/focusOnTouch(false) 实际接线`);
      }
      if (!/desktop_surface_hover/.test(block)) {
        problems.push(`工具钮 ${spec.name} 缺少 interactive-bg-hover 悬停底色`);
      }
      if (!/colorFilter\([\s\S]*?sys\.color\.font_primary/.test(block)) {
        problems.push(`工具钮 ${spec.name} hover 墨色未切到 label-primary`);
      }
    }
    if (!/colorFilter\(this\.toolHovered\('wrap'\) \? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/.test(tools)) {
      problems.push('工具钮默认墨色未取 label-secondary（ReviewTab.module.css:20）');
    }
    // 无障碍、提示与既有行为不许回退（逐个工具核对其自己的属性）。
    const requirements = [
      { anchor: ".key('desktopDiffSplit').width(28)", items: [
        'accessibilityText(this.reviewCopy().splitName).accessibilitySelected(this.split)',
        'accessibilityDescription(this.split ? this.reviewCopy().unifiedHint : this.reviewCopy().splitHint)',
        '.bindTips(this.split ? this.reviewCopy().unifiedHint : this.reviewCopy().splitHint, REVIEW_TOOL_TIPS)',
        'this.split = !this.split; this.updateRows(); this.publishView();'
      ] },
      { anchor: ".key('desktopDiffWrap').width(28)", items: [
        'accessibilityText(this.reviewCopy().wrapName).accessibilitySelected(this.wrap)',
        'accessibilityDescription(this.wrap ? this.reviewCopy().nowrapHint : this.reviewCopy().wrapHint)',
        '.bindTips(this.wrap ? this.reviewCopy().nowrapHint : this.reviewCopy().wrapHint, REVIEW_TOOL_TIPS)',
        'this.wrap = !this.wrap; this.publishView();'
      ] },
      { anchor: ".id('desktopReviewOpenFile').width(28)", items: [
        "accessibilityText(this.reviewCopy().openFileName.replace('{name}', this.selectedFile()?.display ?? ''))",
        'accessibilityDescription(this.reviewCopy().openFileHint)',
        '.bindTips(this.reviewCopy().openFileHint, REVIEW_TOOL_TIPS)',
        'this.openFile();'
      ] },
      { anchor: '}.width(28).height(28).padding(6).borderRadius(Radius.S)', items: [
        ".key('desktopCloseChanges').accessibilityText(this.reviewCopy().close).onClick(this.onClose)"
      ] }
    ];
    for (const group of requirements) {
      const at = tools.indexOf(group.anchor);
      if (at < 0) { problems.push(`工具组缺少既有行为/无障碍锚点：${group.anchor}`); continue; }
      const block = toolBlock(at);
      for (const item of group.items) {
        if (!block.includes(item)) { problems.push(`工具组缺少既有行为/无障碍锚点：${item}`); }
      }
    }
    if (!tools.includes('this.FileOpenButton(this.fileOpenTarget())')) {
      problems.push('工具组缺少既有共享打开钮 FileOpenButton');
    }
  }

  // 4. 状态区：gap 12 / padding 16 / 13px label-secondary（FileDiff.module.css:4）。
  if (status.length === 0) {
    problems.push('找不到 loading/missing/error 状态区');
  } else {
    const spaces = (status.match(/Row\(\{ space: 12 \}\)/g) || []).length;
    const pads = (status.match(/\.padding\(16\)/g) || []).length;
    if (spaces < 2 || pads < 2) {
      problems.push(`状态区不是 gap 12 + padding 16（当前 space12×${spaces} / padding16×${pads}）`);
    }
    if (/\.padding\(10\)/.test(status) || /Row\(\{ space: 7 \}\)/.test(status)) {
      problems.push('状态区仍有旧 padding 10 / space 7');
    }
    const secondary = (status.match(/fontColor\(\$r\('sys\.color\.font_secondary'\)\)/g) || []).length;
    if (secondary < 2) {
      problems.push('loading / missing / error 文本未设为 label-secondary（font_secondary）');
    }
    for (const required of ['desktopReviewDiffLoading', 'desktopReviewDiffMissing', 'desktopReviewDiffError', 'desktopReviewDiffRetry']) {
      if (!status.includes(required)) { problems.push(`状态区缺少既有 id：${required}`); }
    }
  }

  // 5. 令牌取值不许漂移（border-l3 / interactive-bg-hover）。
  const dividerBase = tokenValue(src.baseColor, 'desktop_chrome_divider');
  const dividerDark = tokenValue(src.darkColor, 'desktop_chrome_divider');
  if (dividerBase !== '#1F000000' || dividerDark !== '#29FFFFFF') {
    problems.push(`desktop_chrome_divider 偏离 border-l3（亮 ${dividerBase || '缺失'} / 暗 ${dividerDark || '缺失'}）`);
  }
  const hoverBase = tokenValue(src.baseSurface, 'desktop_surface_hover');
  const hoverDark = tokenValue(src.darkSurface, 'desktop_surface_hover');
  if (hoverBase !== '#0F263148' || hoverDark !== '#14FFFFFF') {
    problems.push(`desktop_surface_hover 偏离 interactive-bg-hover（亮 ${hoverBase || '缺失'} / 暗 ${hoverDark || '缺失'}）`);
  }

  // 6. 交互状态单点实现 + 不回退（懒加载 / 文件缓存 / 渲染上限不退化；hover 处理不做遍历或序列化）。
  for (const required of [
    "@State private hoveredTool: string = '';",
    "@State private focusedTool: string = '';",
    '@State private fileMenuOpen: boolean = false;',
    'private toolHovered(tool: string): boolean {',
    'private setToolHover(tool: string, hovered: boolean): void {',
    'private setToolFocus(tool: string, focused: boolean): void {',
    'private fileMenuOptions(): MenuOptions {'
  ]) {
    if (!pane.includes(required)) { problems.push(`缺少交互态单点定义：${required}`); }
  }
  if (hoverHelpers.length === 0 || /forEach\(|\.map\(|\.filter\(|JSON\.|Object\.keys|while \(/.test(hoverHelpers)) {
    problems.push('hover/focus 辅助函数引入了遍历/序列化（热路径不允许每帧全表扫描）');
  }
  if (/this\.rows\b/.test(hoverHelpers)) {
    problems.push('hover/focus 辅助函数触碰 diff 行数据源（每帧全表扫描风险）');
  }
  for (const required of [
    'LazyForEach(this.rows,', 'MAX_RENDERED_DIFF_LINES', 'this.rows.reset(rendered)',
    'loadedKey', 'host.changeDiff(target.sessionId, target.sequence, index)', 'private fileOptions(): MenuElement[] {'
  ]) {
    if (!pane.includes(required)) { problems.push(`既有懒加载/缓存/渲染上限行为缺失：${required}`); }
  }
  if (src.openButton.length === 0 || !/DesktopDirectoryOpenButton/.test(src.openButton)) {
    problems.push('DesktopArtifactFileOpenButton 接线丢失（应继续委托共享 DesktopDirectoryOpenButton）');
  }
  return problems;
}

function loadSources() {
  const sources = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const full = join(ROOT, rel);
    if (key === 'pane' && !existsSync(full)) {
      console.error(`前置缺失：${rel} 不在`);
      process.exit(3);
    }
    sources[key] = existsSync(full) ? readFileSync(full, 'utf8') : '';
  }
  return sources;
}

function mutate(sources, key, from, to) {
  if (!sources[key].includes(from)) {
    throw new Error(`变异锚点未命中（${key}）：${from}`);
  }
  return { ...sources, [key]: sources[key].replace(from, to) };
}

function selfTest(sources) {
  const arms = [
    ['头部高度回 42', () => mutate(sources, 'pane', '.width(\'100%\').height(38).padding({ left: 8, right: 6 })', '.width(\'100%\').height(42).padding({ left: 8, right: 6 })')],
    ['头部右内距回 4', () => mutate(sources, 'pane', 'height(38).padding({ left: 8, right: 6 })', 'height(38).padding({ left: 6, right: 4 })')],
    ['头部 gap 回 4', () => mutate(sources, 'pane', 'Row({ space: 6 }) {', 'Row({ space: 4 }) {')],
    ['头部底边回 workspace_border', () => mutate(sources, 'pane',
      ".border({ width: { bottom: 0.5 }, color: $r('app.color.desktop_chrome_divider') })",
      ".border({ width: { bottom: 0.5 }, color: $r('app.color.workspace_border') })")],
    ['面板左边框回 workspace_border', () => mutate(sources, 'pane',
      ".border({ width: { left: 0.5 }, color: $r('app.color.desktop_chrome_divider') })",
      ".border({ width: { left: 0.5 }, color: $r('app.color.workspace_border') })")],
    ['工具组 gap 回 4', () => mutate(sources, 'pane', 'Row({ space: 2 }) {', 'Row({ space: 4 }) {')],
    ['selector 圆角回 7', () => mutate(sources, 'pane',
      '.layoutWeight(1).height(28).borderRadius(Radius.S).padding({ left: 8, right: 6 })',
      '.layoutWeight(1).borderRadius(7).padding({ left: 8, right: 6 })')],
    ['selector 丢高度 28', () => mutate(sources, 'pane',
      '.layoutWeight(1).height(28).borderRadius(Radius.S)',
      '.layoutWeight(1).borderRadius(Radius.S)')],
    ['selector 右内距回 5', () => mutate(sources, 'pane',
      '.height(28).borderRadius(Radius.S).padding({ left: 8, right: 6 })',
      '.height(28).borderRadius(Radius.S).padding({ left: 8, right: 5 })')],
    ['selector 字号回 13', () => mutate(sources, 'pane',
      "Text(this.selectedFile()?.display ?? '').fontSize(Fs.CAPTION).lineHeight(DESKTOP_TYPE_SMALL_LINE)",
      "Text(this.selectedFile()?.display ?? '').fontSize(Fs.COMPACT).lineHeight(DESKTOP_TYPE_SMALL_LINE)")],
    ['selector 箭头回 10', () => mutate(sources, 'pane',
      "Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12)",
      "Image($r('app.media.dsh_queue_chevron_down_outline')).width(10).height(10)")],
    ['selector 回 HoverEffect.Auto', () => mutate(sources, 'pane',
      '.bindMenu(this.fileOptions(), this.fileMenuOptions()).hoverEffect(HoverEffect.None)',
      '.bindMenu(this.fileOptions(), this.fileMenuOptions()).hoverEffect(HoverEffect.Auto)')],
    ['selector 丢 hover 底色', () => mutate(sources, 'pane',
      "this.fileMenuOpen || this.toolHovered('selector') ?\n            $r('app.color.desktop_surface_hover') : Color.Transparent",
      "this.fileMenuOpen || this.toolHovered('selector') ?\n            Color.Transparent : Color.Transparent")],
    ['selector 丢 onHover', () => mutate(sources, 'pane',
      ".onHover((hovered: boolean): void => { this.setToolHover('selector', hovered); })",
      ".onHover((hovered: boolean): void => {})")],
    ['selector 丢展开态 menuOpen 跟踪', () => mutate(sources, 'pane',
      'options.onAppear = (): void => { this.fileMenuOpen = true; };',
      'options.onAppear = (): void => {};')],
    ['split 圆角回 7', () => mutate(sources, 'pane',
      ".key('desktopDiffSplit').width(28).height(28).padding(6).borderRadius(Radius.S)",
      ".key('desktopDiffSplit').width(28).height(28).padding(0).borderRadius(7)")],
    ['split 回 HoverEffect.Auto', () => mutate(sources, 'pane',
      '.onClick((): void => { this.split = !this.split; this.updateRows(); this.publishView(); }).hoverEffect(HoverEffect.None)',
      '.onClick((): void => { this.split = !this.split; this.updateRows(); this.publishView(); }).hoverEffect(HoverEffect.Auto)')],
    ['split 丢 hover 底色', () => mutate(sources, 'pane',
      "this.toolHovered('split') && this.diff?.allowSplit === true ?\n            $r('app.color.desktop_surface_hover') : Color.Transparent",
      "this.toolHovered('split') && this.diff?.allowSplit === true ?\n            Color.Transparent : Color.Transparent")],
    ['split 丢 hover 墨色', () => mutate(sources, 'pane',
      "colorFilter(this.toolHovered('split') && this.diff?.allowSplit === true ?\n                $r('sys.color.font_primary') : $r('sys.color.font_secondary'))",
      "colorFilter($r('sys.color.font_secondary'))")],
    ['wrap 丢 hover 接线', () => mutate(sources, 'pane',
      ".onHover((hovered: boolean): void => { this.setToolHover('wrap', hovered); })",
      ".onHover((hovered: boolean): void => {})")],
    ['openFile 丢 hover 底色', () => mutate(sources, 'pane',
      "this.toolHovered('openFile') ? $r('app.color.desktop_surface_hover') : Color.Transparent",
      "this.toolHovered('openFile') ? Color.Transparent : Color.Transparent")],
    ['openFile 丢 focus 态', () => mutate(sources, 'pane',
      ".onFocus((): void => { this.setToolFocus('openFile', true); })",
      ".onFocus((): void => {})")],
    ['close 回 HoverEffect.Auto', () => mutate(sources, 'pane',
      ".key('desktopCloseChanges').accessibilityText(this.reviewCopy().close).onClick(this.onClose).hoverEffect(HoverEffect.None)",
      ".key('desktopCloseChanges').accessibilityText(this.reviewCopy().close).onClick(this.onClose).hoverEffect(HoverEffect.Auto)")],
    ['close 丢 padding 6', () => mutate(sources, 'pane',
      '}.width(28).height(28).padding(6).borderRadius(Radius.S)',
      '}.width(29).padding(0).borderRadius(Radius.S)')],
    ['工具丢无障碍标签', () => mutate(sources, 'pane',
      'accessibilityText(this.reviewCopy().splitName).accessibilitySelected(this.split)',
      '')],
    ['工具丢 tooltip', () => mutate(sources, 'pane',
      '.bindTips(this.reviewCopy().openFileHint, REVIEW_TOOL_TIPS)',
      '')],
    ['状态区 padding 回 10', () => mutate(sources, 'pane',
      'Text(this.diffCopy().loading).id(\'desktopReviewDiffLoading\').fontSize(Fs.COMPACT)\n            .fontColor($r(\'sys.color.font_secondary\'))\n        }.padding(16)',
      'Text(this.diffCopy().loading).id(\'desktopReviewDiffLoading\').fontSize(Fs.COMPACT)\n            .fontColor($r(\'sys.color.font_secondary\'))\n        }.padding(10)')],
    ['状态区 gap 回 7', () => mutate(sources, 'pane',
      "Row({ space: 12 }) {\n          Text(this.missing ? this.diffCopy().missing : this.diffCopy().error)",
      "Row({ space: 7 }) {\n          Text(this.missing ? this.diffCopy().missing : this.diffCopy().error)")],
    ['状态文字回主色', () => mutate(sources, 'pane',
      "Text(this.missing ? this.diffCopy().missing : this.diffCopy().error).fontSize(Fs.COMPACT)\n            .fontColor($r('sys.color.font_secondary'))",
      "Text(this.missing ? this.diffCopy().missing : this.diffCopy().error).fontSize(Fs.COMPACT)")],
    ['亮档 desktop_chrome_divider 漂移', () => mutate(sources, 'baseColor',
      '"name": "desktop_chrome_divider",\n      "value": "#1F000000"',
      '"name": "desktop_chrome_divider",\n      "value": "#1A191C20"')],
    ['暗档 desktop_chrome_divider 漂移', () => mutate(sources, 'darkColor',
      '{ "name": "desktop_chrome_divider", "value": "#29FFFFFF" }',
      '{ "name": "desktop_chrome_divider", "value": "#33FFFFFF" }')],
    ['亮档 desktop_surface_hover 漂移', () => mutate(sources, 'baseSurface',
      '{ "name": "desktop_surface_hover", "value": "#0F263148" }',
      '{ "name": "desktop_surface_hover", "value": "#1A263148" }')],
    ['暗档 desktop_surface_hover 漂移', () => mutate(sources, 'darkSurface',
      '{ "name": "desktop_surface_hover", "value": "#14FFFFFF" }',
      '{ "name": "desktop_surface_hover", "value": "#24FFFFFF" }')],
    ['hover 辅助函数引入全表扫描', () => mutate(sources, 'pane',
      'private toolHovered(tool: string): boolean {\n    return this.hoveredTool === tool || this.focusedTool === tool;\n  }',
      'private toolHovered(tool: string): boolean {\n    return this.rows.totalCount() >= 0 && (this.hoveredTool === tool || this.focusedTool === tool);\n  }')],
    ['懒加载回退为全量 ForEach', () => mutate(sources, 'pane',
      'LazyForEach(this.rows, (row: DesktopDiffRow): void => {',
      'ForEach(this.rows, (row: DesktopDiffRow): void => {')]
  ];
  let bad = 0;
  for (const [name, run] of arms) {
    let problems;
    try {
      problems = judge(run());
    } catch (error) {
      console.log(`  ❌ 失败：${name}（${error instanceof Error ? error.message : String(error)}）`);
      bad++;
      continue;
    }
    const red = problems.length > 0;
    console.log(`  ${red ? '✅' : '❌'} ${name} ⇒ ${red ? `判红（${problems.length} 项）` : '未判红（门禁没牙）'}`);
    if (!red) { bad++; }
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sources = loadSources();
  const problems = judge(sources);
  if (!process.argv.includes('--self-test')) {
    if (problems.length > 0) {
      console.error(`❌ DesktopChangesPane 1:1 有 ${problems.length} 处缺陷：`);
      for (const problem of problems) { console.error('  · ' + problem); }
      process.exit(1);
    }
    console.log('✅ 通过：评审页头部 38/6/8·6/l3、选择器 28·8·12/20·hover+展开态、工具钮 28×28·padding6·r8·wash+hover/focus、状态区 12/16/13·secondary、令牌与懒加载均对齐。');
    process.exit(0);
  }
  if (problems.length > 0) {
    console.error('基线不是零问题，自检无意义：');
    for (const problem of problems) { console.error('  · ' + problem); }
    process.exit(1);
  }
  console.log(`--self-test：${'变异体必须判红'}`);
  const bad = selfTest(sources);
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad} 个变异体未判红。`);
    process.exit(1);
  }
  console.log('\n✅ 自检通过：全部变异体均判红。');
}