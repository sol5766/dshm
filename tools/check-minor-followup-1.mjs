#!/usr/bin/env node
// 第 12 轮任务 6 门禁：三处已知低置信 / 待核实项收口。
//
// 覆盖（只读源码与资源，不改任何文件；--self-test 逐条变异必须判红）：
//   A. `DesktopWorkbookPreview.ets` FeatureNotice：
//      WebUI `dsh-client-ui-sidebar-documentpreview/src/client/excel/ExcelBody.module.css:72-83`
//      `.notice { color: state-warn-label; background: state-warn-tertiary; }`
//      ⇒ 底色 `desktop_surface_warn_tertiary`（base #FEF5E7 / dark #27241F，desktop_surface_tokens.json），
//        图标与文本保持 `desktop_state_warn_label`，不再用 `workspace_panel`。
//   B. `DesktopLanguagePreference.ets` 重置动作：
//      WebUI `LanguageRow.tsx:41-68` 无重置按钮；Host `locale.preference` 可缺省
//      （dsh-client-locale/src/locale-settings.ts:8-9,24-27），WebUI `setLocale` 只会写 id
//      （dsh-client-locale/src/client/index.ts:256-262）。原生重置是清空偏好回到自动跟随系统的唯一入口，保留；
//      外观对齐 WebUI 设置表单重置原语 `settings-form/fields.module.css:94-113` `.reset`：
//      12/18、label-secondary、hover label-primary、无底色无边框，不得再取 `sys.color.brand`；
//      无障碍名称、焦点环、键盘可达（Button TEXTUAL）与写回保留。
//   C. `DesktopMenuOptions.ets` 设置下拉菜单：
//      WebUI `MenuRow.tsx:43-52` role=menuitem、尾随 check 标记选中、`Menu.module.css:340-344` 选中行保持透明底；
//      SDK `menu_item.d.ts:161,184` 有 selected/selectIcon，`common.d.ts:22258` 有 accessibilitySelected（API 13）。
//      为扁平选项补 `accessibilitySelected(item.selected)`；不写伪 API（如 accessibilityExpanded）。
//
// 用法：
//   node tools/check-minor-followup-1.mjs
//   node tools/check-minor-followup-1.mjs --self-test
//   node tools/check-minor-followup-1.mjs --root <仓库根目录>
// 退出码：0 通过；1 判红；3 自检有变异体没判红。
import {
  existsSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
  rmSync,
  writeFileSync,
  mkdtempSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  workbook: 'entry/src/main/ets/desktop/DesktopWorkbookPreview.ets',
  language: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
  menu: 'entry/src/main/ets/desktop/DesktopMenuOptions.ets',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};

function loadSources(root) {
  const texts = {};
  const problems = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      problems.push(`✗ 缺少受检文件：${rel}`);
      texts[key] = '';
      continue;
    }
    texts[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return { texts, problems };
}

function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function sliceBetween(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  return b < 0 ? text.slice(a) : text.slice(a, b);
}

function parseToken(text, rel, problems) {
  if (!text) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    problems.push(`✗ ${rel} 不是合法 JSON：${err.message}`);
    return null;
  }
  const map = new Map();
  for (const row of parsed?.color ?? []) {
    if (row && typeof row.name === 'string' && typeof row.value === 'string') {
      map.set(row.name, row.value.toUpperCase());
    }
  }
  return map;
}

function judge(texts, problems) {
  const need = (text, rel, needle, label) => {
    if (!text.includes(needle)) problems.push(`✗ ${rel}：缺 ${label}`);
  };
  const needRe = (text, rel, re, label) => {
    if (!re.test(text)) problems.push(`✗ ${rel}：缺 ${label}`);
  };
  const absentRe = (text, rel, re, label) => {
    if (re.test(text)) problems.push(`✗ ${rel}：仍存在 ${label}`);
  };

  /* ── A. WorkbookPreview FeatureNotice 底色 ─────────────────────────────── */
  {
    const rel = FILES.workbook;
    const t = texts.workbook;
    const base = parseToken(texts.baseSurface, FILES.baseSurface, problems);
    const dark = parseToken(texts.darkSurface, FILES.darkSurface, problems);
    if (base && base.get('desktop_surface_warn_tertiary') !== '#FEF5E7') {
      problems.push(`✗ base desktop_surface_warn_tertiary 期望 #FEF5E7，实际 ${base.get('desktop_surface_warn_tertiary') ?? '缺失'}`);
    }
    if (dark && dark.get('desktop_surface_warn_tertiary') !== '#27241F') {
      problems.push(`✗ dark desktop_surface_warn_tertiary 期望 #27241F，实际 ${dark.get('desktop_surface_warn_tertiary') ?? '缺失'}`);
    }
    if (t.length > 0) {
      const block = sliceBetween(t, 'private FeatureNotice()', 'build()');
      if (block.length === 0) {
        problems.push(`✗ ${rel}：找不到 FeatureNotice 区块（锚点漂移？）`);
      } else {
        if (count(block, ".backgroundColor($r('app.color.desktop_surface_warn_tertiary'))") !== 1) {
          problems.push(`✗ ${rel}：FeatureNotice 底色应为 desktop_surface_warn_tertiary（ExcelBody.module.css:79）`);
        }
        if (block.includes('app.color.workspace_panel')) {
          problems.push(`✗ ${rel}：FeatureNotice 仍残留 workspace_panel 底色`);
        }
        if (count(block, ".colorFilter($r('app.color.desktop_state_warn_label'))") !== 1) {
          problems.push(`✗ ${rel}：FeatureNotice 图标应保持 desktop_state_warn_label`);
        }
        need(block, rel, ".fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1).key('desktopWorkbookUnsupported')",
          'FeatureNotice 文本保持 desktop_state_warn_label + layoutWeight/key');
        if (block.includes('desktop_state_warn_primary')) {
          problems.push(`✗ ${rel}：FeatureNotice 不得取 desktop_state_warn_primary`);
        }
      }
    }
  }

  /* ── B. LanguagePreference 重置动作保留 + label-secondary ──────────────── */
  {
    const rel = FILES.language;
    const t = texts.language;
    if (t.length > 0) {
      need(t, rel, '@State private resetHovered: boolean = false;', '重置 hover 状态');
      need(t, rel, '.fontColor(this.resetHovered ? $r(\'sys.color.font_primary\') : $r(\'sys.color.font_secondary\'))',
        '重置动作 label-secondary / hover label-primary（fields.module.css:94-113）');
      absentRe(t, rel, /sys\.color\.brand/, 'sys.color.brand（重置动作应为 label-secondary）');
      needRe(t, rel,
        /Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*\n\s*Text\(\$r\('app\.string\.action_reset'\)\)[\s\S]{0,520}?\.height\(28\)/,
        '重置动作 Button(TEXTUAL) + 28 高命中区');
      needRe(t, rel,
        /\.accessibilityText\(\$r\('app\.string\.action_reset'\)\)\s*\n\s*\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\s*\n\s*\.onHover\(\(hovered: boolean\): void => \{ this\.resetHovered = hovered; \}\)/,
        '重置动作无障碍名称 + 焦点环 + hover 接线');
      need(t, rel, '.onResetSetting(this.item.key);', '重置写回保留');
      need(t, rel, '.accessibilityStateDescription(this.pickerOpen ?', '语言选择器展开态保留');
      need(t, rel, '.accessibilitySelected(this.locale() === option.id)', '语言菜单项选中态保留');
    }
  }

  /* ── C. MenuOptions 菜单项选中语义，不造伪 API ──────────────────────────── */
  {
    const rel = FILES.menu;
    const t = texts.menu;
    if (t.length > 0) {
      const startAt = t.indexOf('export function desktopSettingsChoiceMenu');
      const block = startAt >= 0 ? t.slice(startAt) : '';
      if (block.length === 0) {
        problems.push(`✗ ${rel}：找不到 desktopSettingsChoiceMenu`);
      } else {
        need(block, rel, '.enabled(item.enabled ?? true)', '禁用态透传保留');
        need(block, rel, '.accessibilitySelected(item.selected)', '菜单项 accessiblitySelected 选中语义（common.d.ts:22258）');
        need(block, rel, "endIcon: item.selected ? $r('app.media.dsh_dock_check') : undefined", '选中尾随对勾保留');
        need(block, rel, '.onChange((): void => { item.action(); })', '菜单项动作回调保留');
      }
      absentRe(t, rel, /\.accessibilityExpanded\(/, '伪 API accessibilityExpanded（SDK 无该通用属性）');
      need(t, rel, 'export const DESKTOP_MENU_RADIUS: number = 12;', '菜单圆角 token 保留');
      need(t, rel, 'systemMaterial: immersiveMaterialOf(uiMaterial.ImmersiveStyle.THICK, false)', '沉浸材质挂点保留');
    }
  }

  return problems;
}

function parseArgv(argv) {
  const result = { root: null, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') {
      result.root = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--self-test') {
      result.selfTest = true;
    }
  }
  return result;
}

function selfTest(sourceRoot) {
  const { texts: originals, problems: loadProblems } = loadSources(sourceRoot);
  if (loadProblems.length > 0) {
    console.error(`❌ 自检失败：源文件缺失（${loadProblems.join('；')}）`);
    process.exitCode = 3;
    return;
  }

  const mutants = [
    {
      name: 'Workbook notice 底色回 workspace_panel',
      fileKey: 'workbook',
      mutate: (s) => s.replace(".backgroundColor($r('app.color.desktop_surface_warn_tertiary'))",
        ".backgroundColor($r('app.color.workspace_panel'))"),
    },
    {
      name: 'Workbook notice 图标回 warn_primary',
      fileKey: 'workbook',
      mutate: (s) => s.replace(".colorFilter($r('app.color.desktop_state_warn_label'))",
        ".colorFilter($r('app.color.desktop_state_warn_primary'))"),
    },
    {
      name: 'Workbook notice 文本回 warn_primary',
      fileKey: 'workbook',
      mutate: (s) => s.replace(".fontColor($r('app.color.desktop_state_warn_label')).layoutWeight(1).key('desktopWorkbookUnsupported')",
        ".fontColor($r('app.color.desktop_state_warn_primary')).layoutWeight(1).key('desktopWorkbookUnsupported')"),
    },
    {
      name: 'base desktop_surface_warn_tertiary 值漂移',
      fileKey: 'baseSurface',
      mutate: (s) => s.replace('"value": "#FEF5E7"', '"value": "#FEF5E8"'),
    },
    {
      name: 'dark desktop_surface_warn_tertiary 缺失',
      fileKey: 'darkSurface',
      mutate: (s) => {
        const parsed = JSON.parse(s);
        parsed.color = parsed.color.filter((row) => row.name !== 'desktop_surface_warn_tertiary');
        return JSON.stringify(parsed, null, 2);
      },
    },
    {
      name: '语言重置色回 sys.color.brand',
      fileKey: 'language',
      mutate: (s) => s.replace(".fontColor(this.resetHovered ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))",
        ".fontColor($r('sys.color.brand'))"),
    },
    {
      name: '语言重置 hover 接线丢失',
      fileKey: 'language',
      mutate: (s) => s.replace('            .onHover((hovered: boolean): void => { this.resetHovered = hovered; })\n', ''),
    },
    {
      name: '语言重置命中区回 20',
      fileKey: 'language',
      mutate: (s) => s.replace('.height(28).padding({ left: 0, right: 0 }).borderRadius(Radius.S)',
        '.height(20).padding({ left: 0, right: 0 }).borderRadius(Radius.S)'),
    },
    {
      name: '语言重置按钮被整段删除（设置入口丢失）',
      fileKey: 'language',
      mutate: (s) => s.replace(/if \(this\.item\.userSet && this\.writable\(\)\) \{[\s\S]*?this\.onResetSetting\(this\.item\.key\);\s*\n\s*\}\)(?:\.[A-Za-z]+\([^)]*\))*\s*\n\s*\}/, ''),
    },
    {
      name: '菜单项选中语义 accessibilitySelected 丢失',
      fileKey: 'menu',
      mutate: (s) => s.replace('        .accessibilitySelected(item.selected)\n', ''),
    },
    {
      name: '菜单项禁用态 enabled 丢失',
      fileKey: 'menu',
      mutate: (s) => s.replace('.key(item.key).id(item.key).enabled(item.enabled ?? true)',
        '.key(item.key).id(item.key)'),
    },
    {
      name: '菜单项新增伪 API accessibilityExpanded',
      fileKey: 'menu',
      mutate: (s) => s.replace('.accessibilitySelected(item.selected)',
        '.accessibilitySelected(item.selected).accessibilityExpanded(true)'),
    },
  ];

  let passed = 0;
  let failed = 0;
  console.log('--self-test：变异体必须判红（临时目录用完自清）--\n');
  for (const mutant of mutants) {
    const dir = mkdtempSync(join(tmpdir(), 'dshm-minor-followup-1-'));
    try {
      for (const rel of Object.values(FILES)) {
        const dst = join(dir, rel);
        mkdirSync(dirname(dst), { recursive: true });
        const src = join(sourceRoot, rel);
        if (existsSync(src)) copyFileSync(src, dst);
        else writeFileSync(dst, '', 'utf8');
      }
      const targetAbs = join(dir, FILES[mutant.fileKey]);
      const original = readFileSync(targetAbs, 'utf8').replace(/\r\n/g, '\n');
      const mutated = mutant.mutate(original);
      if (mutated === original) {
        console.log(`  ❌ ${mutant.name} ⇒ 变异锚点未命中（门禁没牙）`);
        failed += 1;
        continue;
      }
      writeFileSync(targetAbs, mutated, 'utf8');
      const loaded = loadSources(dir);
      const problems = [...loaded.problems, ...judge(loaded.texts, [])];
      if (problems.length > 0) {
        console.log(`  ✅ ${mutant.name} ⇒ 判红（${problems.length} 处）`);
        passed += 1;
      } else {
        console.log(`  ❌ ${mutant.name} ⇒ 未判红（变异没被任何断言抓住）`);
        failed += 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(`\n自检结果：通过 ${passed}/${mutants.length} 条变异体。`);
  if (failed === 0) {
    console.log('✅ 自检通过：每个变异都能被门禁判红。');
    process.exitCode = 0;
  } else {
    console.log('❌ 自检失败：有变异体没被判红，门禁不可信。');
    process.exitCode = 3;
  }
}

const { root: cliRoot, selfTest: runSelfTest } = parseArgv(process.argv.slice(2));
const root = resolve(cliRoot ?? DEFAULT_ROOT);

if (runSelfTest) {
  selfTest(root);
} else {
  console.log('# 第 12 轮任务 6：Workbook notice / 语言行重置 / 菜单选中语义门禁');
  console.log(`根目录：${root}\n`);
  const { texts, problems } = loadSources(root);
  if (problems.length === 0) judge(texts, problems);
  if (problems.length === 0) {
    console.log('✅ 通过：FeatureNotice 底色、语言行重置动作色/无障碍、菜单项选中语义均与真源一致。');
    process.exitCode = 0;
  } else {
    console.error(`❌ 判红 ${problems.length} 条：\n`);
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('\n处置：按注释里的 WebUI / SDK file:line 修正；本门禁只到静态口径，不等于真机/读屏验收。');
    process.exitCode = 1;
  }
}