#!/usr/bin/env node
/**
 * 门禁：输入区 / hero 面的三颗钮必须用**受控 hover 铺底**，不许退回系统灰高亮。
 *
 * 【为什么有这条】WebUI 这几颗钮的 hover 是确定叠色，不是系统高亮：
 *   · 加号         `InputBar.module.css:347-351`        `interactive-bg-hover-solid`（实色档）
 *   · 权限药丸     `PermissionSelect.module.css:23-27`  `interactive-bg-hover`（半透明档）
 *   · hero 选项钮  `HeroShell.module.css:170-176`       `interactive-bg-hover`（半透明档）
 * ArkUI 的 `HoverEffect.Highlight` 是系统灰，亮暗两档都不等于上面两组令牌值，所以这三处
 * 一律 `HoverEffect.None` + `$r('app.color.desktop_surface_hover[_solid]')` 铺底，并只在
 * `hoverPointer`（鼠标/触控板）为真时显示，触屏不留 hover 底。
 *
 * 【判据】
 *  1. 三个控件锚点各自的代码块里：出现 `controlHover('<id>'`、`hoveredControl === '<id>'`、
 *     对应的资源表达式，且**没有** `HoverEffect.Highlight`；
 *  2. 全文件剩下的 `HoverEffect.Highlight` 只允许落在主按钮 `desktopComposerSubmit` 上
 *     （品牌实底钮的 hover 档是 WebUI 的 `button-primary-hover`，与 wash 不是同一档，另案处理）；
 *  3. `onHoverPointer` 离开时必须清 `hoveredControl`，否则触屏接管后仍留一块 hover 底。
 *
 * 用法：
 *   node tools/check-composer-hover.mjs              # 检查
 *   node tools/check-composer-hover.mjs --self-test  # 6 个变异体 + 1 个对照臂
 *
 * 退出码：0 通过；1 判定失败；3 前置缺失（源文件不在）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'entry', 'src', 'main', 'ets', 'desktop', 'DesktopConversationPane.ets');
const PRIMARY_KEY = 'desktopComposerSubmit';
const HIGHLIGHT = '.hoverEffect(HoverEffect.Highlight)';

/** 三个受控控件：锚点取各自的 `.key('…')`（块内唯一），向两侧取窗口再看判据。 */
const CONTROLS = [
  {
    label: 'hero 原版选项钮',
    anchor: ".key('desktopHeroOriginalOptions')",
    id: 'heroOptions',
    token: "$r('app.color.desktop_surface_hover')"
  },
  {
    label: '权限药丸',
    anchor: ".key('desktopComposerPermission')",
    id: 'composerPermission',
    token: "$r('app.color.desktop_surface_hover')"
  },
  {
    label: '输入区加号钮',
    anchor: ".key('desktopComposerCommands')",
    id: 'composerAdd',
    token: "$r('app.color.desktop_surface_hover_solid')"
  }
];

/** 以锚点为中心取窗口：链式调用里属性可能在 key 之前（hover 铺底）也可能在之后（accessibility）。 */
function windowAround(source, anchor, before = 900, after = 800) {
  const index = source.indexOf(anchor);
  if (index < 0) { return ''; }
  return source.slice(Math.max(0, index - before), index + after);
}

/** 判定源文本；返回问题列表（空数组 = 通过）。 */
export function verify(source) {
  const problems = [];
  for (const control of CONTROLS) {
    const block = windowAround(source, control.anchor);
    if (block.length === 0) {
      problems.push(`${control.label}：找不到锚点 ${control.anchor}`);
      continue;
    }
    if (!block.includes(`controlHover('${control.id}'`)) {
      problems.push(`${control.label}：缺少 controlHover('${control.id}') 接线`);
    }
    if (!block.includes(`hoveredControl === '${control.id}'`)) {
      problems.push(`${control.label}：缺少 hoveredControl === '${control.id}' 的铺底条件`);
    }
    if (!block.includes(control.token)) {
      problems.push(`${control.label}：缺少铺底令牌 ${control.token}`);
    }
    if (block.includes('HoverEffect.Highlight')) {
      problems.push(`${control.label}：仍有系统灰高亮 HoverEffect.Highlight`);
    }
    if (!block.includes('HoverEffect.None')) {
      problems.push(`${control.label}：缺少 HoverEffect.None（系统高亮必须显式关掉）`);
    }
  }
  // 主按钮 allowlist：每个 Highlight 往前找最近的 .key('…')，只允许 desktopComposerSubmit。
  for (const hit of source.matchAll(/\.hoverEffect\(HoverEffect\.Highlight\)/g)) {
    const before = source.slice(Math.max(0, hit.index - 900), hit.index);
    const keys = [...before.matchAll(/\.key\('([^']+)'\)/g)];
    const key = keys.length > 0 ? keys[keys.length - 1][1] : '';
    if (key !== PRIMARY_KEY) {
      problems.push(`第 ${source.slice(0, hit.index).split('\n').length} 行的 HoverEffect.Highlight 落 ${key || '（无 key）'} 上；只有主按钮 ${PRIMARY_KEY} 可以保留系统高亮`);
    }
  }
  // 离开窗口/触屏接管必须清状态。
  const hookStart = source.indexOf('private readonly onHoverPointer');
  if (hookStart < 0) {
    problems.push('找不到 onHoverPointer，无法确认 hover 状态清理');
  } else {
    const hook = source.slice(hookStart, hookStart + 400);
    if (!hook.includes("this.hoveredControl = ''")) {
      problems.push("onHoverPointer 离开时没有清 hoveredControl（触屏接管会留 hover 底）");
    }
  }
  return problems;
}

function selfTest(source) {
  const baseline = verify(source);
  const cases = [
    {
      name: '对照臂：当前树零问题',
      mutated: source,
      expect: 0
    },
    {
      name: 'hero 钮铺底换成实色档（错档）',
      mutated: source.replace(
        "'heroOptions' ?\n            $r('app.color.desktop_surface_hover')",
        "'heroOptions' ?\n            $r('app.color.desktop_surface_hover_solid')"),
      expect: 'atLeastOne'
    },
    {
      name: '权限药丸退回系统高亮',
      mutated: source.replace(
        '.key(\'desktopComposerPermission\')',
        '.key(\'desktopComposerPermission\').hoverEffect(HoverEffect.Highlight)'),
      expect: 'atLeastOne'
    },
    {
      name: '加号钮丢了实色铺底令牌',
      mutated: source.replace(
        "$r('app.color.desktop_surface_hover_solid') : $r('app.color.composer_selector_fill')))",
        "$r('app.color.composer_selector_fill') : $r('app.color.composer_selector_fill')))"),
      expect: 'atLeastOne'
    },
    {
      name: '加号钮去掉 HoverEffect.None',
      mutated: source.replace(
        "// 系统 Highlight 是灰档，两套主题都不等于这个值，改成受控实色铺底（2026-12-14）。\n      .hoverEffect(HoverEffect.None)",
        '// 系统 Highlight 是灰档，两套主题都不等于这个值，改成受控实色铺底（2026-12-14）。'),
      expect: 'atLeastOne'
    },
    {
      name: 'onHoverPointer 不再清 hoveredControl',
      mutated: source.replace(
        "      if (this.hoveredControl !== '') { this.hoveredControl = ''; }\n    }\n  };",
        '    }\n  };'),
      expect: 'atLeastOne'
    }
  ];
  let failed = 0;
  if (baseline.length !== 0) {
    failed += 1;
    console.log(`  FAIL  对照臂应零问题，实际 ${baseline.length} 条：${baseline.join('；')}`);
  } else {
    console.log('  ok    对照臂：当前树零问题');
  }
  for (const testCase of cases.slice(1)) {
    if (testCase.mutated === source) {
      failed += 1;
      console.log(`  FAIL  ${testCase.name}（变异没落地：替换串没命中）`);
      continue;
    }
    const problems = verify(testCase.mutated);
    const passed = testCase.expect === 'atLeastOne' ? problems.length > 0 : problems.length === testCase.expect;
    if (passed) {
      console.log(`  ok    ${testCase.name}（判红 ${problems.length} 条）`);
    } else {
      failed += 1;
      console.log(`  FAIL  ${testCase.name}（期望判红，实际 ${problems.length} 条）`);
    }
  }
  if (failed > 0) {
    console.error(`❌ 自检失败 ${failed} 项`);
    process.exit(1);
  }
  console.log(`自检通过：1 个对照臂 + ${cases.length - 1} 个变异体都按预期判定`);
}

function main() {
  if (!existsSync(SOURCE)) {
    console.error(`前置缺失：${relative(ROOT, SOURCE)} 不在`);
    process.exit(3);
  }
  const source = readFileSync(SOURCE, 'utf8');
  if (process.argv.slice(2).includes('--self-test')) {
    selfTest(source);
    return;
  }
  const problems = verify(source);
  if (problems.length > 0) {
    for (const problem of problems) { console.log(`  FAIL  ${problem}`); }
    console.error(`❌ ${problems.length} 处 hover 口径不符（见上）`);
    process.exit(1);
  }
  console.log('✅ 输入区三钮的 hover 铺底口径一致：受控 wash/实色档 + 触屏清理，主按钮保留系统高亮');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-composer-hover.mjs')) { main(); }
