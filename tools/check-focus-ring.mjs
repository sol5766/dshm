#!/usr/bin/env node
/**
 * 门禁：共享键盘焦点环方案与首批控件接入（2026-12-16 第 4 轮任务 10）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *  - `dsh-client-ui-theme/src/styles/focus.css:2-13`：`--dsw-focus-ring-width: 2px`，
 *    `:focus-visible { outline-color: var(--dsw-alias-state-business-primary); outline-width: 2px }`；
 *  - `focus.css:15-21`：pointer 输入模态下非 `:read-write` 控件不画焦点环，仅键盘模态显环；
 *  - 控件侧 `outline-offset: -2px`：环压在控件内缘，不遮内容、不改变布局。
 *
 * 钉什么：
 *  A. 共享 helper `DesktopFocus.ets`：2px（`DESKTOP_FOCUS_RING_WIDTH = 2`）、
 *     `desktop_state_business_primary`、负 margin 内缩（`-DESKTOP_FOCUS_RING_WIDTH`）；
 *  B. 首批 4 类组件真实接入（每处都必须同时有 `.focusBox(desktopFocusBox())` 与
 *     `.focusOnTouch(false)`，且从共享 helper 导入，不允许各自复制几何/取色）：
 *     DesktopDialogButton、SettingsPane 导航项、DesktopChangesPane 头部 5 个按钮
 *     （文件选择器 / split / wrap / openFile / close）、DesktopMenuList 菜单行；
 *  C. DesktopMenuList 指针打开的菜单仍保留 `strokeWidth: 0` 抑制（无键盘焦点时不弹蓝框）；
 *  D. 资源令牌 `desktop_state_business_primary` 明暗取值存在。
 *
 * 用法：
 *   node tools/check-focus-ring.mjs              # 主跑
 *   node tools/check-focus-ring.mjs --self-test  # 变异体自检（必须全部判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'entry/src/main/ets/desktop/';
const VIEW = 'entry/src/main/ets/view/';

export const FILES = {
  focus: `${DIR}DesktopFocus.ets`,
  tokens: `${DIR}DesktopSurfaceTokens.ets`,
  dialogButton: `${DIR}DesktopDialogButton.ets`,
  settingsPane: `${VIEW}SettingsPane.ets`,
  changesPane: `${DIR}DesktopChangesPane.ets`,
  menuList: `${DIR}DesktopMenuList.ets`,
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json'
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
  const m = new RegExp(`"name":\\s*"${name}"[^{}]*?"value":\\s*"([^"]+)"`).exec(json || '');
  return m ? m[1].toUpperCase() : '';
}

export function judge(src) {
  const problems = [];

  // A. 共享 helper 与 2px 令牌单源。
  const tokens = src.tokens || '';
  if (!/export const DESKTOP_FOCUS_RING_WIDTH: number = 2;/.test(tokens)) {
    problems.push('A: DesktopSurfaceTokens 未固定 DESKTOP_FOCUS_RING_WIDTH = 2（focus.css:3）');
  }
  const focus = src.focus || '';
  if (!focus) {
    problems.push(`A: 缺少共享焦点 helper ${FILES.focus}`);
  } else {
    if (!/import \{ ColorMetrics, LengthMetrics \} from '@kit\.ArkUI';/.test(focus) ||
      !/\bColorMetrics\.resourceColor\(/.test(focus)) {
      problems.push('A: DesktopFocus 未从 @kit.ArkUI 导入 ColorMetrics 并用 ColorMetrics.resourceColor 取色');
    }
    if (!/import \{ DESKTOP_FOCUS_RING_WIDTH \} from '\.\/DesktopSurfaceTokens';/.test(focus)) {
      problems.push('A: DesktopFocus 未引用 DESKTOP_FOCUS_RING_WIDTH（禁止另写宽度）');
    }
    if (!/export const DESKTOP_FOCUS_RING_INSET: number = -DESKTOP_FOCUS_RING_WIDTH;/.test(focus)) {
      problems.push('A: DesktopFocus 缺少负内缩常量（WebUI outline-offset: -2px）');
    }
    if (!/export function desktopFocusBox\(\): FocusBoxStyle \{/.test(focus)) {
      problems.push('A: DesktopFocus 缺少 desktopFocusBox(): FocusBoxStyle 共享入口');
    }
    if (!/strokeWidth: LengthMetrics\.vp\(DESKTOP_FOCUS_RING_WIDTH\)/.test(focus)) {
      problems.push('A: focusBox strokeWidth 不是 DESKTOP_FOCUS_RING_WIDTH（2px）');
    }
    if (!/strokeColor: ColorMetrics\.resourceColor\(\$r\('app\.color\.desktop_state_business_primary'\)\)/.test(focus)) {
      problems.push("A: focusBox strokeColor 不是 ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary'))");
    }
    if (/strokeColor:\s*\$r\(/.test(focus)) {
      problems.push('A: focusBox strokeColor 直接传 Resource（FocusBoxStyle 要求 ColorMetrics，构建会失败）');
    }
    if (!/margin: LengthMetrics\.vp\(DESKTOP_FOCUS_RING_INSET\)/.test(focus)) {
      problems.push('A: focusBox 缺少内缩 margin（应按 DESKTOP_FOCUS_RING_INSET 负值内缩）');
    }
    if (/strokeColor:\s*(Color\.|['"#])/.test(focus)) {
      problems.push('A: DesktopFocus 出现非 business-primary 的描边取色');
    }
    const outline = slice(focus, 'export function outlineFocusBox()', []);
    if (!outline) {
      problems.push('A: DesktopFocus 缺少 outlineFocusBox(): FocusBoxStyle 外沿入口');
    } else {
      if (!/strokeWidth: shared\.strokeWidth/.test(outline) || !/strokeColor: shared\.strokeColor/.test(outline)) {
        problems.push('A: outlineFocusBox 未复用 desktopFocusBox 的宽度/取色度量');
      }
      if (!/margin: LengthMetrics\.vp\(0\)/.test(outline)) {
        problems.push('A: outlineFocusBox 外沿环 margin 应为 0（WebUI outline Button offset 0）');
      }
    }
  }

  // B1. DesktopDialogButton。
  const button = src.dialogButton || '';
  if (!/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(button)) {
    problems.push('B: DesktopDialogButton 未导入共享 desktopFocusBox');
  } else {
    const chain = slice(button, 'build() {', []);
    if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(chain)) {
      problems.push('B: DesktopDialogButton 未接共享 focusBox(desktopFocusBox())');
    }
    if (!/\.focusOnTouch\(false\)/.test(chain)) {
      problems.push('B: DesktopDialogButton 缺少 focusOnTouch(false)（指针不触发焦点环）');
    }
  }

  // B2. SettingsPane 导航项。
  const settings = src.settingsPane || '';
  const settingsImport = /import \{([^}]+)\} from '\.\.\/desktop\/DesktopFocus';/.exec(settings);
  const settingsImports = settingsImport ? settingsImport[1].split(',').map((s) => s.trim()) : [];
  if (!settingsImports.includes('desktopFocusBox') || !settingsImports.includes('outlineFocusBox')) {
    problems.push('B: SettingsPane 未同时导入共享 desktopFocusBox 与 outlineFocusBox');
  } else {
    const cell = slice(settings, 'private desktopNavCell(', ['\n  @Builder', '\n  @Builder\n']);
    if (!cell) {
      problems.push('B: 找不到 SettingsPane desktopNavCell（锚点漂移？）');
    } else {
      if (!/\.focusBox\(outlineFocusBox\(\)\)/.test(cell)) {
        problems.push('B: SettingsPane 导航项未接共享 focusBox(outlineFocusBox())（.navCell 未改写 outline-offset，环压外沿）');
      }
      if (!/\.focusOnTouch\(false\)/.test(cell)) {
        problems.push('B: SettingsPane 导航项缺少 focusOnTouch(false)');
      }
      if (!/\.onFocus\(\(\): void => \{ this\.desktopNavScroller\.scrollToIndex/.test(cell)) {
        problems.push('B: SettingsPane 导航项丢失既有 onFocus 滚动可见行为');
      }
    }
  }

  // B3. DesktopChangesPane 头部 5 个按钮（selector / split / wrap / openFile / close）。
  const changes = src.changesPane || '';
  if (!/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(changes)) {
    problems.push('B: DesktopChangesPane 未导入共享 desktopFocusBox');
  } else {
    const header = slice(changes, 'Row({ space: 6 }) {', ["\n      }\n      .width('100%').height(38)"]);
    if (!header) {
      problems.push('B: 找不到 DesktopChangesPane 头部 Row({ space: 6 })（锚点漂移？）');
    } else {
      const segments = header.split(/(?<![A-Za-z])Button\(/).slice(1);
      if (segments.length !== 5) {
        problems.push(`B: DesktopChangesPane 头部按钮应为 5 个（selector/split/wrap/openFile/close），实为 ${segments.length}`);
      }
      const names = ['selector', 'split', 'wrap', 'openFile', 'close'];
      segments.forEach((seg, i) => {
        const name = names[i] || `#${i + 1}`;
        if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(seg)) {
          problems.push(`B: DesktopChangesPane ${name} 工具钮未接共享 focusBox(desktopFocusBox())`);
        }
        if (!/\.focusOnTouch\(false\)/.test(seg)) {
          problems.push(`B: DesktopChangesPane ${name} 工具钮缺少 focusOnTouch(false)`);
        }
      });
    }
  }

  // B4/C. DesktopMenuList 行：键盘分支 2px business 环；指针打开分支保留 strokeWidth 0 抑制。
  const menu = src.menuList || '';
  if (!/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(menu)) {
    problems.push('B: DesktopMenuList 未导入共享 desktopFocusBox');
  } else {
    const keyboardBranch = slice(menu, 'MenuItem(this.Content)', ['\n    } else {']);
    const pointerBranch = slice(menu, '\n    } else {', ['\n  }\n}']);
    if (!keyboardBranch) {
      problems.push('B: 找不到 DesktopMenuList 键盘分支 MenuItem');
    } else {
      if (!/\.focusBox\(desktopFocusBox\(\)\)/.test(keyboardBranch)) {
        problems.push('B: DesktopMenuList 键盘分支未接共享 focusBox(desktopFocusBox())');
      }
      if (keyboardBranch.includes('StrokeWidth') || keyboardBranch.includes('strokeWidth: LengthMetrics.vp(0)')) {
        problems.push('B: DesktopMenuList 键盘分支仍把焦点框宽度置 0（键盘不可见）');
      }
      if (!/\.focusOnTouch\(false\)/.test(keyboardBranch)) {
        problems.push('B: DesktopMenuList 键盘分支缺少 focusOnTouch(false)');
      }
    }
    if (!pointerBranch) {
      problems.push('C: 找不到 DesktopMenuList 指针菜单分支');
    } else {
      if (!/\.focusBox\(\{ strokeWidth: LengthMetrics\.vp\(0\) \}\)/.test(pointerBranch)) {
        problems.push('C: DesktopMenuList 指针分支丢失 strokeWidth 0 焦点框抑制');
      }
      if (!/\.focusOnTouch\(false\)/.test(pointerBranch)) {
        problems.push('C: DesktopMenuList 指针分支缺少 focusOnTouch(false)');
      }
    }
  }

  // D. 令牌存在且与 WebUI business-primary 亮暗一致。
  const baseBusiness = tokenValue(src.baseColor, 'desktop_state_business_primary');
  const darkBusiness = tokenValue(src.darkColor, 'desktop_state_business_primary');
  if (baseBusiness !== '#4176E6') {
    problems.push(`D: base desktop_state_business_primary 期望 #4176E6，实际 ${baseBusiness || '缺失'}`);
  }
  if (darkBusiness !== '#7AAAFF') {
    problems.push(`D: dark desktop_state_business_primary 期望 #7AAAFF，实际 ${darkBusiness || '缺失'}`);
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

function mutate(sources, key, from, to) {
  if (!sources[key] || !sources[key].includes(from)) {
    throw new Error(`变异锚点未命中（${key}）：${from}`);
  }
  return { ...sources, [key]: sources[key].replace(from, to) };
}

// 只在指定源码片段内做替换（用于同名链式调用出现多处的文件，避免首处命中漂移）。
function mutateIn(sources, key, start, ends, from, to) {
  const whole = sources[key] || '';
  const scope = slice(whole, start, ends);
  if (!scope || !scope.includes(from)) {
    throw new Error(`变异锚点未命中（${key} / ${start}）：${from}`);
  }
  const at = whole.indexOf(scope);
  return { ...sources, [key]: whole.slice(0, at) + scope.replace(from, to) + whole.slice(at + scope.length) };
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(`❌ ${p}`);
  process.exit(1);
}
console.log('PASS focus-ring：2px business 内缩共享 focusBox、focusOnTouch(false) 与首批 4 类控件接入均对齐。');

if (process.argv.includes('--self-test')) {
  const arms = [
    ['令牌宽度回 1px', () => mutate(texts, 'tokens',
      'export const DESKTOP_FOCUS_RING_WIDTH: number = 2;',
      'export const DESKTOP_FOCUS_RING_WIDTH: number = 1;'), /DESKTOP_FOCUS_RING_WIDTH = 2/],
    ['helper strokeWidth 固定 1', () => mutate(texts, 'focus',
      'strokeWidth: LengthMetrics.vp(DESKTOP_FOCUS_RING_WIDTH)',
      'strokeWidth: LengthMetrics.vp(1)'), /strokeWidth/],
    ['helper 取色回 font_secondary', () => mutate(texts, 'focus',
      "$r('app.color.desktop_state_business_primary')",
      "$r('sys.color.font_secondary')"), /strokeColor/],
    ['helper strokeColor 直接传 Resource', () => mutate(texts, 'focus',
      "ColorMetrics.resourceColor($r('app.color.desktop_state_business_primary'))",
      "$r('app.color.desktop_state_business_primary')"), /直接传 Resource/],
    ['helper 去掉 ColorMetrics 导入', () => mutate(texts, 'focus',
      "import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';",
      "import { LengthMetrics } from '@kit.ArkUI';"), /ColorMetrics/],
    ['helper 内缩丢失负号', () => mutate(texts, 'focus',
      'export const DESKTOP_FOCUS_RING_INSET: number = -DESKTOP_FOCUS_RING_WIDTH;',
      'export const DESKTOP_FOCUS_RING_INSET: number = DESKTOP_FOCUS_RING_WIDTH;'), /负内缩/],
    ['helper margin 丢失', () => mutate(texts, 'focus',
      'margin: LengthMetrics.vp(DESKTOP_FOCUS_RING_INSET)',
      ''), /内缩 margin/],
    ['helper 入口改名', () => mutate(texts, 'focus',
      'export function desktopFocusBox(): FocusBoxStyle {',
      'export function desktopFocusRing(): FocusBoxStyle {'), /desktopFocusBox\(\): FocusBoxStyle/],
    ['helper outlineFocusBox margin 漂移', () => mutate(texts, 'focus',
      'margin: LengthMetrics.vp(0)',
      'margin: LengthMetrics.vp(DESKTOP_FOCUS_RING_INSET)'), /outlineFocusBox 外沿环 margin/],
    ['helper outlineFocusBox 未复用共享度量', () => mutate(texts, 'focus',
      'strokeWidth: shared.strokeWidth,',
      'strokeWidth: LengthMetrics.vp(2),'), /outlineFocusBox 未复用/],
    ['DialogButton 去掉 focusBox', () => mutate(texts, 'dialogButton',
      '.focusBox(desktopFocusBox())', ''), /DesktopDialogButton.*focusBox/],
    ['DialogButton 去掉 focusOnTouch(false)', () => mutate(texts, 'dialogButton',
      '.focusOnTouch(false)', ''), /DesktopDialogButton.*focusOnTouch/],
    ['DialogButton 去掉 import', () => mutate(texts, 'dialogButton',
      "import { desktopFocusBox } from './DesktopFocus';", ''), /DesktopDialogButton 未导入/],
    ['SettingsPane 去掉 focusBox', () => mutateIn(texts, 'settingsPane', 'private desktopNavCell(', ['\n  @Builder'],
      '.focusBox(outlineFocusBox())', ''), /SettingsPane 导航项未接/],
    ['SettingsPane 导航项退回内缩环', () => mutateIn(texts, 'settingsPane', 'private desktopNavCell(', ['\n  @Builder'],
      '.focusBox(outlineFocusBox())', '.focusBox(desktopFocusBox())'), /外沿/],
    ['SettingsPane 去掉 outlineFocusBox import', () => mutate(texts, 'settingsPane',
      "import { desktopFocusBox, outlineFocusBox } from '../desktop/DesktopFocus';",
      "import { desktopFocusBox } from '../desktop/DesktopFocus';"), /同时导入/],
    ['SettingsPane 去掉 focusOnTouch(false)', () => mutateIn(texts, 'settingsPane', 'private desktopNavCell(', ['\n  @Builder'],
      '.focusOnTouch(false)', ''), /SettingsPane 导航项缺少 focusOnTouch/],
    ['SettingsPane 去掉 onFocus 滚动', () => mutateIn(texts, 'settingsPane', 'private desktopNavCell(', ['\n  @Builder'],
      '.onFocus((): void => { this.desktopNavScroller.scrollToIndex(this.desktopNavRowIndex(id, index), false, ScrollAlign.AUTO); })',
      ''), /onFocus 滚动/],
    ['ChangesPane split 去掉 focusBox', () => mutate(texts, 'changesPane',
      ".focusBox(desktopFocusBox())\n          .focusOnTouch(false)\n          .onHover((hovered: boolean): void => {\n            if (this.diff?.allowSplit === true) { this.setToolHover('split', hovered); }",
      ".focusOnTouch(false)\n          .onHover((hovered: boolean): void => {\n            if (this.diff?.allowSplit === true) { this.setToolHover('split', hovered); }"),
      /DesktopChangesPane split 工具钮未接/],
    ['ChangesPane wrap 去掉 focusOnTouch(false)', () => mutate(texts, 'changesPane',
      ".backgroundColor(this.toolHovered('wrap') ? $r('app.color.desktop_surface_hover') : Color.Transparent)\n          .focusBox(desktopFocusBox())\n          .focusOnTouch(false)",
      ".backgroundColor(this.toolHovered('wrap') ? $r('app.color.desktop_surface_hover') : Color.Transparent)\n          .focusBox(desktopFocusBox())"),
      /DesktopChangesPane wrap 工具钮缺少 focusOnTouch/],
    ['ChangesPane 去掉 import', () => mutate(texts, 'changesPane',
      "import { desktopFocusBox } from './DesktopFocus';", ''), /DesktopChangesPane 未导入/],
    ['MenuList 键盘分支去掉 focusBox', () => mutate(texts, 'menuList',
      '.focusBox(desktopFocusBox())', ''), /DesktopMenuList 键盘分支未接/],
    ['MenuList 键盘分支宽度回 0', () => mutate(texts, 'menuList',
      '.focusBox(desktopFocusBox())', '.focusBox({ strokeWidth: LengthMetrics.vp(0) })'), /键盘分支仍把焦点框宽度置 0|键盘分支未接/],
    ['MenuList 指针分支丢失 strokeWidth 0', () => mutate(texts, 'menuList',
      '.focusBox({ strokeWidth: LengthMetrics.vp(0) })', ''), /指针分支丢失 strokeWidth 0/],
    ['MenuList 指针分支去掉 focusOnTouch(false)', () => mutate(texts, 'menuList',
      '.focusBox({ strokeWidth: LengthMetrics.vp(0) })\n        .focusOnTouch(false)',
      '.focusBox({ strokeWidth: LengthMetrics.vp(0) })'), /指针分支缺少 focusOnTouch/],
    ['base business 令牌漂移', () => mutate(texts, 'baseColor',
      '"name": "desktop_state_business_primary",\n      "value": "#4176E6"',
      '"name": "desktop_state_business_primary",\n      "value": "#FF0000"'), /base desktop_state_business_primary/],
    ['dark business 令牌漂移', () => mutate(texts, 'darkColor',
      '"name": "desktop_state_business_primary",\n      "value": "#7AAAFF"',
      '"name": "desktop_state_business_primary",\n      "value": "#FFFFFF"'), /dark desktop_state_business_primary/]
  ];

  let bad = 0;
  for (const [name, run, expect] of arms) {
    let mutated;
    try {
      mutated = run();
    } catch (error) {
      console.error(`❌ 自检：变异锚点未命中（${name}）：${error instanceof Error ? error.message : String(error)}`);
      bad++;
      continue;
    }
    const found = judge(mutated);
    const red = found.length > 0 && found.some((p) => expect.test(p));
    console.log(`  ${red ? '✅' : '❌'} ${name} → ${red ? `判红（${found.length} 项）` : '未判红（门禁没牙）'}`);
    if (!red) bad++;
  }
  if (bad > 0) process.exit(3);
  console.log(`自检通过：${arms.length} 个变异体全部判红。`);
}