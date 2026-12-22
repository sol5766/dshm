#!/usr/bin/env node
/**
 * 门禁：共享目录打开按钮（DesktopDirectoryOpenButton）compact 态 1:1（2026-12-16 第 2 轮任务 Z1）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *   · dsh-client-ui-open-in-app/src/client/OpenTargetButton.module.css
 *       :9-18  `.split` 24 高 / radius-sm 8 / border 0.5px border-l4
 *       :35-38 `.split[data-size='compact']` border 0 + box-shadow inset 0.5px border-l4
 *       :20-32 `.main`/`.chevron` 墨色 label-primary / label-secondary
 *       :46-51 `.chevron` border-left 0.5px border-l4，墨色 label-secondary
 *       :53-63 focus-visible / hover 底色 interactive-bg-hover（disabled 不触发）
 *       :71-73 `.appIcon`
 *       :92    `.skeleton` radius-xs 4 / interactive-bg-hover
 *   · dsh-client-ui-open-in-app/src/client/OpenTargetButton.tsx
 *       :112-116 loading 骨架 13/18 与主图标 13/18；:140-160 data-size compact/large 与按钮结构
 *   · dsh-client-ui-theme/src/styles/base.css:19 `--dsw-radius-sm: 8px`
 *   · design-platform.css:202/357 `--dsw-alias-border-l4`（亮 rgba(0,0,0,0.16) / 暗 rgba(255,255,255,0.2)）
 *   · design-platform.css:245/400 `--dsw-alias-interactive-bg-hover`
 *   · 令牌取值以本模块 resources/{base,dark}/element/{color,desktop_surface_tokens}.json 为准：
 *       desktop_hairline_l4   = border-l4（亮 #29000000 / 暗 #33FFFFFF）
 *       desktop_surface_hover = interactive-bg-hover（亮 #0F263148 / 暗 #14FFFFFF）
 *
 * 同时锁定非 compact（prominent 36 高 / padding 9 / radius-xs / workspace_border / 自动高亮档之外）
 * 不回退，以及业务回调、可用性、无障碍、tooltip/菜单接线不丢。
 *
 * 用法：
 *   node tools/check-directory-open-button.mjs              # 主跑
 *   node tools/check-directory-open-button.mjs --self-test  # 变异体自检（全部必须判红）
 *
 * 退出码：0 通过；1 判红；3 前置缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  button: 'entry/src/main/ets/desktop/DesktopDirectoryOpenButton.ets',
  artifact: 'entry/src/main/ets/desktop/DesktopArtifactFileOpenButton.ets',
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

function expect(problems, label, text, re) {
  if (!re.test(text)) { problems.push(label); return false; }
  return true;
}

export function judge(src) {
  const problems = [];
  const button = src.button ?? '';
  if (button.trim() === '') {
    return ['找不到 DesktopDirectoryOpenButton.ets'];
  }

  // 一、令牌取值（两档终值；防缺项与错误值）。
  const tokens = [
    ['desktop_hairline_l4', src.baseColor ?? '', src.darkColor ?? '', '#29000000', '#33FFFFFF'],
    ['desktop_surface_hover', src.baseSurface ?? '', src.darkSurface ?? '', '#0F263148', '#14FFFFFF']
  ];
  for (const [name, baseJson, darkJson, baseValue, darkValue] of tokens) {
    const base = tokenValue(baseJson, name);
    const dark = tokenValue(darkJson, name);
    if (base !== baseValue) {
      problems.push(`令牌 ${name} 亮档应为 ${baseValue}，实为 ${base || '缺失'}`);
    }
    if (dark !== darkValue) {
      problems.push(`令牌 ${name} 暗档应为 ${darkValue}，实为 ${dark || '缺失'}`);
    }
  }

  // 二、符号与交互态单点定义。
  if (!/import\s*\{[^}]*\bRadius\b[^}]*\}\s*from\s*'appstate'/.test(button)) {
    problems.push('缺少 Radius（appstate）导入');
  }
  if (!/import\s*\{[^}]*\bDESKTOP_RADIUS_XS\b[^}]*\bDESKTOP_HAIRLINE_BORDER\b[^}]*\}\s*from\s*'\.\/DesktopSurfaceTokens'/.test(button) &&
    !(/import\s*\{[^}]*\bDESKTOP_HAIRLINE_BORDER\b[^}]*\}\s*from\s*'\.\/DesktopSurfaceTokens'/.test(button) &&
      /import\s*\{[^}]*\bDESKTOP_RADIUS_XS\b[^}]*\}\s*from\s*'\.\/DesktopSurfaceTokens'/.test(button))) {
    problems.push('缺少 DESKTOP_RADIUS_XS / DESKTOP_HAIRLINE_BORDER 令牌导入');
  }
  for (const field of [
    '@State private mainHovered: boolean = false;',
    '@State private mainFocused: boolean = false;',
    '@State private moreHovered: boolean = false;',
    '@State private moreFocused: boolean = false;'
  ]) {
    if (!button.includes(field)) {
      problems.push(`hover/focus 状态不是响应式单点定义：缺少 ${field}`);
    }
  }
  if (/HoverEffect\.Auto/.test(button)) {
    problems.push('按钮仍保留 HoverEffect.Auto（与自绘 wash 叠层，WebUI 仅自绘 interactive-bg-hover）');
  }

  const build = slice(button, 'build() {', []);
  if (build.length === 0) {
    problems.push('找不到 build()');
    return problems;
  }
  const primary = slice(build, 'if (this.showPrimary()) {', ['\n        if (this.hasMenu()) {']);
  const chevron = slice(build, 'if (this.hasMenu()) {', ['\n      }\n    }\n    .height']);
  const shell = slice(build, '\n    .height(this.prominent ? 36 : 24)', []);

  // 三、外框：compact = radius-sm(8) + 0.5 border-l4 + 圆角裁切；非 compact 保持 36 高 / radius 5 / workspace_border。
  if (shell.length === 0) {
    problems.push('找不到按钮外框属性链（锚点漂移？）');
  } else {
    expect(problems, '外框缺少 24/36 两档高度（.height(this.prominent ? 36 : 24)）',
      shell, /\.height\(this\.prominent \? 36 : 24\)/);
    expect(problems, '外框 compact 圆角不是 Radius.S(8)（WebUI radius-sm）',
      shell, /\.borderRadius\(this\.prominent \? 5 : Radius\.S\)/);
    expect(problems, '外框缺少圆角裁切 .clip(true)（WebUI .split overflow:hidden）',
      shell, /\.clip\(true\)/);
    expect(problems, '外框 compact 描边不是 DESKTOP_HAIRLINE_BORDER + desktop_hairline_l4（非 compact 应保持 workspace_border）',
      shell, /\.border\(\{\s*width:\s*DESKTOP_HAIRLINE_BORDER,\s*color:\s*this\.prominent \? \$r\('app\.color\.workspace_border'\) : \$r\('app\.color\.desktop_hairline_l4'\)\s*\}\)/);
    expect(problems, '外框可见性门控丢失（visibility(this.showPrimary() ? Visible : None)）',
      shell, /\.visibility\(this\.showPrimary\(\) \? Visibility\.Visible : Visibility\.None\)/);
  }

  // 四、主按钮（compact）：Radius.S / 自绘 hover+focus wash / label-primary 墨色 / 骨架对齐；非 compact 度量不回退。
  if (primary.length === 0) {
    problems.push('找不到主按钮分支（showPrimary / hasMenu 锚点漂移？）');
  } else {
    expect(problems, '主图标骨架不是 radius-xs(4) + desktop_surface_hover（OpenTargetButton.module.css:92）',
      primary, /\.borderRadius\(DESKTOP_RADIUS_XS\)\.backgroundColor\(\$r\('app\.color\.desktop_surface_hover'\)\)/);
    expect(problems, '主图标缺少 label-primary 墨色（WebUI .main color: label-primary）',
      primary, /Image\(this\.primaryIcon\(\)\)[\s\S]*?\.colorFilter\(\$r\('sys\.color\.font_primary'\)\)/);
    expect(problems, '主按钮非 compact 宽度档丢失（prominent auto / compact 24）',
      primary, /\.width\(this\.prominent \? 'auto' : 24\)\.height\(this\.prominent \? 36 : 24\)/);
    expect(problems, '主按钮非 compact 内距 9 回退或丢失',
      primary, /\.padding\(this\.prominent \? \{ left: 9, right: 9 \} : 0\)/);
    expect(problems, '主按钮圆角不是 compact Radius.S / 非 compact DESKTOP_RADIUS_XS',
      primary, /\.borderRadius\(this\.prominent \? DESKTOP_RADIUS_XS : Radius\.S\)/);
    expect(problems, '主按钮缺少 hover/focus 自绘 wash（desktop_surface_hover，禁用/忙时不触发）',
      primary, /\.backgroundColor\(\(this\.mainHovered \|\| this\.mainFocused\) && !this\.isDisabled\(\) \?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/);
    expect(problems, '主按钮缺少 focusOnTouch(false) / enabled(!isDisabled()) 守卫',
      primary, /\.focusOnTouch\(false\)\.enabled\(!this\.isDisabled\(\)\)/);
    expect(problems, '主按钮 onHover 未写回 mainHovered 或丢了 tooltip 同步',
      primary, /\.onHover\(\(hovered: boolean\): void => \{ this\.mainHovered = hovered; this\.syncTooltip\(\); \}\)/);
    expect(problems, '主按钮 onFocus 未写回 mainFocused',
      primary, /\.onFocus\(\(\): void => \{ this\.mainFocused = true; this\.syncTooltip\(\); \}\)/);
    expect(problems, '主按钮 onBlur 未清 mainFocused',
      primary, /\.onBlur\(\(\): void => \{ this\.mainFocused = false; this\.syncTooltip\(\); \}\)/);
    expect(problems, '主按钮未显式 HoverEffect.None',
      primary, /\.hoverEffect\(HoverEffect\.None\)/);
    expect(problems, '主按钮无障碍标签丢失（accessibilityText(primaryAccessibilityText())）',
      primary, /\.accessibilityText\(this\.primaryAccessibilityText\(\)\)/);
    expect(problems, '主按钮 key/id 丢失',
      primary, /\.key\(this\.mainId\(\)\)\.id\(this\.mainId\(\)\)/);
    expect(problems, '主按钮 tooltip 接线丢失（systemMaterial 与 onStateChange）',
      primary, /\.bindPopup\(this\.tooltipVisible && !this\.menuOpen, \{[\s\S]*?systemMaterial: desktopMenuOptions\(Placement\.Bottom\)\.systemMaterial/);
    expect(problems, '主按钮业务回调丢失（reveal/open 分支）',
      primary, /if \(app === undefined\) \{ this\.reveal\(key, generation\); \}/);
    expect(problems, '主按钮业务回调丢失（open(app.id, false, key, generation)）',
      primary, /this\.open\(app\.id, false, key, generation\)/);
  }

  // 五、chevron：左侧 0.5 border-l4 / Radius.S / 自绘 hover+focus wash / label-secondary 墨色；非 compact 不回退。
  if (chevron.length === 0) {
    problems.push('找不到 chevron 分支');
  } else {
    expect(problems, 'chevron 图标不是 label-secondary 墨色（WebUI .chevron color: label-secondary）',
      chevron, /Image\(\$r\('app\.media\.dsh_queue_chevron_down_outline'\)\)[\s\S]*?\.colorFilter\(\$r\('sys\.color\.font_secondary'\)\)/);
    expect(problems, 'chevron 非 compact 图标档位丢失（prominent 14 / compact 13）',
      chevron, /\.width\(this\.prominent \? 14 : 13\)\.height\(this\.prominent \? 14 : 13\)/);
    expect(problems, 'chevron 尺寸档丢失（width 24 / height 24|36 / padding 0）',
      chevron, /\.width\(24\)\.height\(this\.prominent \? 36 : 24\)\.padding\(0\)/);
    expect(problems, 'chevron 圆角不是 compact Radius.S / 非 compact DESKTOP_RADIUS_XS',
      chevron, /\.borderRadius\(this\.prominent \? DESKTOP_RADIUS_XS : Radius\.S\)/);
    expect(problems, 'chevron 缺少 hover/focus 自绘 wash（desktop_surface_hover，禁用/忙时不触发）',
      chevron, /\.backgroundColor\(\(this\.moreHovered \|\| this\.moreFocused\) && !this\.isDisabled\(\) \?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/);
    expect(problems, 'chevron 左分隔线不是 0.5 desktop_hairline_l4（非 compact 保持 workspace_border）',
      chevron, /\.border\(\{\s*width:\s*\{\s*left:\s*DESKTOP_HAIRLINE_BORDER\s*\},\s*color:\s*this\.prominent \? \$r\('app\.color\.workspace_border'\) : \$r\('app\.color\.desktop_hairline_l4'\)\s*\}\)/);
    expect(problems, 'chevron 缺少 focusOnTouch(false) / enabled(!isDisabled()) 守卫',
      chevron, /\.focusOnTouch\(false\)\.enabled\(!this\.isDisabled\(\)\)/);
    expect(problems, 'chevron onHover 未写回 moreHovered',
      chevron, /\.onHover\(\(hovered: boolean\): void => \{ this\.moreHovered = hovered; \}\)/);
    expect(problems, 'chevron onFocus 未写回 moreFocused',
      chevron, /\.onFocus\(\(\): void => \{ this\.moreFocused = true; \}\)/);
    expect(problems, 'chevron onBlur 未清 moreFocused',
      chevron, /\.onBlur\(\(\): void => \{ this\.moreFocused = false; \}\)/);
    expect(problems, 'chevron 未显式 HoverEffect.None',
      chevron, /\.bindPopup\(this\.popupOpen\(\), this\.choicePopup\(Placement\.BottomRight\)\)\.hoverEffect\(HoverEffect\.None\)/);
    expect(problems, 'chevron 无障碍标签丢失（accessibilityText(moreLabel())）',
      chevron, /\.accessibilityText\(this\.moreLabel\(\)\)/);
    expect(problems, 'chevron key/id 丢失',
      chevron, /\.key\(this\.moreId\(\)\)\.id\(this\.moreId\(\)\)/);
    expect(problems, 'chevron 菜单接线丢失（refresAssociations / menuOpen）',
      chevron, /this\.refreshAssociations\(key, this\.generation\);/);
    expect(problems, 'chevron 菜单接线丢失（bindPopup choicePopup）',
      chevron, /\.bindPopup\(this\.popupOpen\(\), this\.choicePopup\(Placement\.BottomRight\)\)/);
  }

  // 六、委托：DesktopArtifactFileOpenButton 继续以 compact 默认态委托共享按钮。
  const artifact = src.artifact ?? '';
  if (artifact.trim() === '') {
    problems.push('找不到 DesktopArtifactFileOpenButton.ets');
  } else {
    expect(problems, 'DesktopArtifactFileOpenButton 未继续委托共享 DesktopDirectoryOpenButton（compact 默认态）',
      artifact, /DesktopDirectoryOpenButton\(\{ target: this\.target\(\), scope: this\.scope \}\)/);
  }

  return problems;
}

function loadSources() {
  const sources = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const full = join(ROOT, rel);
    if ((key === 'button' || key === 'artifact') && !existsSync(full)) {
      console.error(`前置缺失：${rel} 不在`);
      process.exit(3);
    }
    sources[key] = existsSync(full) ? readFileSync(full, 'utf8') : '';
  }
  return sources;
}

function mutate(sources, key, from, to) {
  const text = sources[key] ?? '';
  if (!text.includes(from)) {
    throw new Error(`变异锚点未命中（${key}）：${from}`);
  }
  return { ...sources, [key]: text.replace(from, to) };
}

function selfTest(sources) {
  const outerBorder = ".border({ width: DESKTOP_HAIRLINE_BORDER,\n        color: this.prominent ? $r('app.color.workspace_border') : $r('app.color.desktop_hairline_l4') })";
  const chevronBorder = ".border({ width: { left: DESKTOP_HAIRLINE_BORDER },\n            color: this.prominent ? $r('app.color.workspace_border') : $r('app.color.desktop_hairline_l4') })";
  const arms = [
    ['外框 compact 圆角回 5', () => mutate(sources, 'button',
      '.borderRadius(this.prominent ? 5 : Radius.S)', '.borderRadius(5)')],
    ['外框 compact 圆角回 radius-xs 档', () => mutate(sources, 'button',
      '.borderRadius(this.prominent ? 5 : Radius.S)', '.borderRadius(this.prominent ? 5 : DESKTOP_RADIUS_XS)')],
    ['外框 compact 描边回 workspace_border', () => mutate(sources, 'button', outerBorder,
      ".border({ width: 0.5, color: $r('app.color.workspace_border') })")],
    ['外框丢失圆角裁切', () => mutate(sources, 'button',
      '.clip(true)', '')],
    ['外框非 compact 高度回 32', () => mutate(sources, 'button',
      '    .height(this.prominent ? 36 : 24)\n      .borderRadius(this.prominent ? 5 : Radius.S)',
      '    .height(this.prominent ? 32 : 24)\n      .borderRadius(this.prominent ? 5 : Radius.S)')],
    ['主按钮圆角回 DESKTOP_RADIUS_XS（compact 也 4）', () => mutate(sources, 'button',
      '.borderRadius(this.prominent ? DESKTOP_RADIUS_XS : Radius.S)\n        .backgroundColor((this.mainHovered',
      '.borderRadius(DESKTOP_RADIUS_XS)\n        .backgroundColor((this.mainHovered')],
    ['主按钮丢 hover/focus wash', () => mutate(sources, 'button',
      "(this.mainHovered || this.mainFocused) && !this.isDisabled() ?\n          $r('app.color.desktop_surface_hover') : Color.Transparent",
      "Color.Transparent")],
    ['主按钮 wash 丢 disabled 守卫', () => mutate(sources, 'button',
      '(this.mainHovered || this.mainFocused) && !this.isDisabled() ?',
      '(this.mainHovered || this.mainFocused) ?')],
    ['主按钮 mainHovered 失去响应式', () => mutate(sources, 'button',
      '@State private mainHovered: boolean = false;',
      'private mainHovered: boolean = false;')],
    ['主按钮 mainFocused 失去响应式', () => mutate(sources, 'button',
      '@State private mainFocused: boolean = false;',
      'private mainFocused: boolean = false;')],
    ['主按钮丢 onHover', () => mutate(sources, 'button',
      '.onHover((hovered: boolean): void => { this.mainHovered = hovered; this.syncTooltip(); })',
      '.onHover((hovered: boolean): void => { this.syncTooltip(); })')],
    ['主按钮丢 focus', () => mutate(sources, 'button',
      '.onFocus((): void => { this.mainFocused = true; this.syncTooltip(); })',
      '.onFocus((): void => { this.syncTooltip(); })')],
    ['主按钮主图标丢 label-primary 墨色', () => mutate(sources, 'button',
      '.colorFilter($r(\'sys.color.font_primary\'))\n                  .supportSvg2(true)',
      '.supportSvg2(true)')],
    ['主按钮骨架回 radius 2', () => mutate(sources, 'button',
      '.borderRadius(DESKTOP_RADIUS_XS).backgroundColor($r(\'app.color.desktop_surface_hover\'))',
      '.borderRadius(2).backgroundColor($r(\'app.color.workspace_border\'))')],
    ['主按钮非 compact 内距 9 回退', () => mutate(sources, 'button',
      '.padding(this.prominent ? { left: 9, right: 9 } : 0)',
      '.padding(this.prominent ? { left: 8, right: 8 } : 0)')],
    ['主按钮丢无障碍标签', () => mutate(sources, 'button',
      '.accessibilityText(this.primaryAccessibilityText())', '')],
    ['主按钮丢业务回调', () => mutate(sources, 'button',
      'if (app === undefined) { this.reveal(key, generation); }',
      'if (app === undefined) { return; }')],
    ['主按钮丢 tooltip 接线', () => mutate(sources, 'button',
      '.bindPopup(this.tooltipVisible && !this.menuOpen, {', '.bindPopup(false, {')],
    ['主按钮 hoverEffect 回 Auto', () => mutate(sources, 'button',
      '}).hoverEffect(HoverEffect.None)\n\n        if (this.hasMenu()) {',
      '}).hoverEffect(HoverEffect.Auto)\n\n        if (this.hasMenu()) {')],
    ['chevron hoverEffect 回 Auto', () => mutate(sources, 'button',
      '.bindPopup(this.popupOpen(), this.choicePopup(Placement.BottomRight)).hoverEffect(HoverEffect.None)',
      '.bindPopup(this.popupOpen(), this.choicePopup(Placement.BottomRight)).hoverEffect(HoverEffect.Auto)')],
    ['chevron 圆角回 DESKTOP_RADIUS_XS（compact 也 4）', () => mutate(sources, 'button',
      '.borderRadius(this.prominent ? DESKTOP_RADIUS_XS : Radius.S)\n          .backgroundColor((this.moreHovered',
      '.borderRadius(DESKTOP_RADIUS_XS)\n          .backgroundColor((this.moreHovered')],
    ['chevron 丢 hover/focus wash', () => mutate(sources, 'button',
      "(this.moreHovered || this.moreFocused) && !this.isDisabled() ?\n            $r('app.color.desktop_surface_hover') : Color.Transparent",
      'Color.Transparent')],
    ['chevron wash 丢 disabled 守卫', () => mutate(sources, 'button',
      '(this.moreHovered || this.moreFocused) && !this.isDisabled() ?',
      '(this.moreHovered || this.moreFocused) ?')],
    ['chevron moreHovered 失去响应式', () => mutate(sources, 'button',
      '@State private moreHovered: boolean = false;',
      'private moreHovered: boolean = false;')],
    ['chevron 丢 onFocus', () => mutate(sources, 'button',
      '.onFocus((): void => { this.moreFocused = true; })',
      '.onFocus((): void => {})')],
    ['chevron 左分隔线回 workspace_border', () => mutate(sources, 'button', chevronBorder,
      ".border({ width: { left: 0.5 }, color: $r('app.color.workspace_border') })")],
    ['chevron 丢 label-secondary 墨色', () => mutate(sources, 'button',
      '.colorFilter($r(\'sys.color.font_secondary\'))\n              .supportSvg2(true)',
      '.supportSvg2(true)')],
    ['chevron 非 compact 图标档位回退', () => mutate(sources, 'button',
      '.width(this.prominent ? 14 : 13).height(this.prominent ? 14 : 13)',
      '.width(13).height(13)')],
    ['chevron 丢无障碍标签', () => mutate(sources, 'button',
      '.accessibilityText(this.moreLabel())', '')],
    ['chevron 丢菜单接线', () => mutate(sources, 'button',
      'if (this.isFile()) { this.refreshAssociations(key, this.generation); }',
      '')],
    ['委托回退（不再委托共享按钮）', () => mutate(sources, 'artifact',
      'DesktopDirectoryOpenButton({ target: this.target(), scope: this.scope })',
      'DesktopDirectoryOpenButton({ target: this.target(), scope: this.scope, prominent: true })')],
    ['亮档 desktop_hairline_l4 漂移', () => mutate(sources, 'baseColor',
      '"name": "desktop_hairline_l4",\n      "value": "#29000000"',
      '"name": "desktop_hairline_l4",\n      "value": "#1F000000"')],
    ['暗档 desktop_hairline_l4 漂移', () => mutate(sources, 'darkColor',
      '{ "name": "desktop_hairline_l4", "value": "#33FFFFFF" }',
      '{ "name": "desktop_hairline_l4", "value": "#29FFFFFF" }')],
    ['亮档 desktop_surface_hover 漂移', () => mutate(sources, 'baseSurface',
      '{ "name": "desktop_surface_hover", "value": "#0F263148" }',
      '{ "name": "desktop_surface_hover", "value": "#1A263148" }')],
    ['暗档 desktop_surface_hover 漂移', () => mutate(sources, 'darkSurface',
      '{ "name": "desktop_surface_hover", "value": "#14FFFFFF" }',
      '{ "name": "desktop_surface_hover", "value": "#24FFFFFF" }')]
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
      console.error(`❌ DesktopDirectoryOpenButton 1:1 有 ${problems.length} 处缺陷：`);
      for (const problem of problems) { console.error('  · ' + problem); }
      process.exit(1);
    }
    console.log('✅ 通过：compact 24/radius-sm 8/0.5 border-l4/圆角裁切、main/chevron label-primary|secondary 墨色、hover+focus interactive-bg-hover（禁用不触发）、骨架 radius-xs+wash、非 compact 度量与委托行为未回退。');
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