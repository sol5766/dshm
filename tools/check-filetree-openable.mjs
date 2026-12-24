#!/usr/bin/env node
/**
 * 门禁：旧右栏 `FileTreePane` 消费 `FileNode.openable`（2026-12-16 第 3 轮任务 13）。
 *
 * WebUI 真源（随包核心 0.3.0-rc.2+dshm.40）：
 * - dsh-client-ui-sidebar-files/src/client/FileTree.tsx:244-273
 *     kind === 'directory' 可展开；kind === 'file' 且 canOpen !== false 才渲染可打开按钮；
 *     其余（other / 拒绝打开）渲染为无按钮、无点击的 span（aria-disabled）。
 * - dsh-client-ui-sidebar-files/src/client/FileTree.module.css:96-101
 *     `.other{color:label-tertiary;cursor:default}`
 * - dsh-client-ui-sidebar-files/src/client/FileTree.module.css:103-107
 *     `.inactive:hover{background:transparent}`（不可打开行不参与当前行/悬停底色）
 *
 * 原生链路（与主文件树 `DesktopFilesPane`/`DesktopFileNavigator` 同口径）：
 *   FileNode.openable（缺省按可打开兼容） → FileTreePane.isRowOpenable
 *   → rowInk（other=font_tertiary）/ rowBackground（other=Transparent）
 *   → 点击守卫（不打开/预览/展开）/ focusable+tabIndex（不可聚焦、键盘跳过）
 *
 * 用法：
 *   node tools/check-filetree-openable.mjs
 *   node tools/check-filetree-openable.mjs --self-test
 *
 * 退出码：0 通过；1 判定失败；2 --self-test 有变异体没判红。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PANE = 'entry/src/main/ets/view/FileTreePane.ets';
const WORKSPACE = 'appstate/src/main/ets/model/Workspace.ets';

const norm = (text) => text.replace(/\r\n/g, '\n');

/** 取两个锚点之间的片段（含起点，不含终点）；锚点缺失时返回空串，由调用方判问题。 */
function sliceRegion(text, startAnchor, endAnchor) {
  const start = text.indexOf(startAnchor);
  if (start < 0) return '';
  const end = text.indexOf(endAnchor, start + startAnchor.length);
  return end < 0 ? '' : text.slice(start, end);
}

function expect(problems, regionName, text, re, desc) {
  if (!re.test(text)) {
    problems.push(`✗ ${regionName}：${desc}`);
    return false;
  }
  return true;
}

export function judge(files) {
  const problems = [];

  const pane = files[PANE] ?? '';
  const workspace = files[WORKSPACE] ?? '';
  for (const [name, text] of [[PANE, pane], [WORKSPACE, workspace]]) {
    if (text.trim() === '') {
      problems.push('✗ 找不到 ' + name);
    }
  }
  if (problems.length > 0) {
    return problems;
  }

  // 一、模型前提：FileNode.openable 可选（缺省按可打开处理，不破坏旧构造方）。
  expect(problems, 'Workspace', workspace,
    /openable\?: boolean;/,
    'FileNode.openable 保持可选（缺省按可打开兼容）');
  if (/^\s*openable: boolean;/m.test(workspace)) {
    problems.push('✗ Workspace：FileNode.openable 不能改为必填（既有 FileTreePane 构造方按缺省兼容）');
  }

  // 二、FileTreePane 结构锚点。
  const treeRow = sliceRegion(pane, '  @Builder\n  treeRow(node: FileNode, depth: number) {', '  /**\n   * WebUI FileTree.tsx:244');
  const helpers = sliceRegion(pane, '  /**\n   * WebUI FileTree.tsx:244,261-273', '\n}\n');
  if (treeRow === '') problems.push('✗ FileTreePane：找不到 treeRow 构建区');
  if (helpers === '') problems.push('✗ FileTreePane：找不到 isRowOpenable/rowInk/rowBackground 辅助区');
  if (treeRow === '' || helpers === '') {
    return problems;
  }

  // 三、可打开判定：目录始终可展开；openable 缺省按可打开（兼容）；仅显式 false 不可打开。
  expect(problems, 'FileTreePane.isRowOpenable', helpers,
    /private isRowOpenable\(node: FileNode\): boolean \{\s*\n\s*return node\.kind === NodeKind\.DIRECTORY \|\| node\.openable !== false;\s*\n\s*\}/,
    'isRowOpenable：目录始终可展开（FileTree.tsx:226-241），其余仅 openable !== false 可打开（缺省兼容旧 FileNode）');

  // 四、墨色：other 优先 font_tertiary；普通行保持选中 brand / 其余 font_primary（hidden 行语义不变）。
  expect(problems, 'FileTreePane.rowInk', helpers,
    /private rowInk\(node: FileNode\): ResourceColor \{\s*\n\s*if \(!this\.isRowOpenable\(node\)\) \{ return \$r\('sys\.color\.font_tertiary'\); \}\s*\n\s*return this\.f\.selectedPath === node\.path \? \$r\('sys\.color\.brand'\) : \$r\('sys\.color\.font_primary'\);\s*\n\s*\}/,
    'rowInk：other 取 sys.color.font_tertiary（FileTree.module.css:96-101），普通行保持选中 brand / 其余 font_primary');
  expect(problems, 'FileTreePane.treeRow', treeRow,
    /\.fontColor\(this\.rowInk\(node\)\)/,
    '树行名称墨色走 rowInk(node)（消费 openable）');
  if (/\.fontColor\(this\.f\.selectedPath === node\.path/.test(treeRow)) {
    problems.push('✗ FileTreePane.treeRow：行名称仍内联 selectedPath 三目，未消费 openable 墨色');
  }

  // 五、底色：other 恒透明；普通行选中底色保持 background_secondary、其余透明。
  expect(problems, 'FileTreePane.rowBackground', helpers,
    /private rowBackground\(node: FileNode\): ResourceColor \{\s*\n\s*if \(!this\.isRowOpenable\(node\)\) \{ return Color\.Transparent; \}\s*\n\s*return this\.f\.selectedPath === node\.path \? \$r\('sys\.color\.background_secondary'\) : Color\.Transparent;\s*\n\s*\}/,
    'rowBackground：other 恒透明（FileTree.module.css:103-107），普通行选中 background_secondary 不回退');
  expect(problems, 'FileTreePane.treeRow', treeRow,
    /\.backgroundColor\(this\.rowBackground\(node\)\)/,
    '树行底色走 rowBackground(node)（消费 openable）');

  // 六、交互与聚焦：other 不可点击/打开/预览/展开，不可聚焦、tabIndex=-1 被键盘跳过；
  //     目录展开与文件打开的原回调路径保持不变。
  expect(problems, 'FileTreePane.treeRow', treeRow,
    /\.focusable\(this\.isRowOpenable\(node\)\)\s*\n\s*\.tabIndex\(this\.isRowOpenable\(node\) \? 0 : -1\)/,
    'focusable/tabIndex 随 isRowOpenable：other 不可聚焦且 tabIndex=-1 被键盘跳过，普通行保持可聚焦');
  expect(problems, 'FileTreePane.treeRow', treeRow,
    /\.onClick\(\(\) => \{\s*\n\s*if \(!this\.isRowOpenable\(node\)\) \{ return; \}\s*\n\s*if \(node\.kind === NodeKind\.DIRECTORY\) \{\s*\n\s*this\.f\.onToggleDirectory\(node\.path\);\s*\n\s*\} else \{\s*\n\s*this\.f\.onOpenFile\(node\);\s*\n\s*\}\s*\n\s*\}\)/,
    'onClick 对 other 直接返回（不打开/预览/展开），目录走 onToggleDirectory、普通文件走 onOpenFile 原路径');
  expect(problems, 'FileTreePane.treeRow', treeRow,
    /\.height\(Sz\.TOUCH_MIN - 6\)[\s\S]*?\.borderRadius\(Radius\.S\)[\s\S]*?\.backgroundColor\(this\.rowBackground\(node\)\)[\s\S]*?\.focusable/,
    '行尺寸/圆角/内距/发丝等布局属性保持原状，仅追加 openable 行为');

  // 七、无越界改动（本组件不使用 materials/dialogMaterial，不新增资源引用）。
  if (/dialogMaterial|ImmersiveMaterialKit/.test(pane)) {
    problems.push('✗ FileTreePane：不应引入/改动沉浸光感材质引用');
  }

  return problems;
}

function readSource(root) {
  const files = {};
  for (const name of [PANE, WORKSPACE]) {
    const abs = join(root, name);
    files[name] = existsSync(abs) ? norm(readFileSync(abs, 'utf8')) : '';
  }
  return files;
}

/* 变异体：每个都必须让 judge 判红（缺项 / 错误值 / 旧实现）。 */
const MUTANTS = [
  ['isRowOpenable 忽略 openable（other 仍当可打开）', PANE,
    (t) => t.replace('return node.kind === NodeKind.DIRECTORY || node.openable !== false;',
      'return true;')],
  ['isRowOpenable 不再兼容缺省 openable（旧 FileNode 被灰化禁点）', PANE,
    (t) => t.replace('return node.kind === NodeKind.DIRECTORY || node.openable !== false;',
      'return node.openable === true;')],
  ['isRowOpenable 把目录也按 openable 判定（目录展开回退）', PANE,
    (t) => t.replace('return node.kind === NodeKind.DIRECTORY || node.openable !== false;',
      'return node.openable !== false;')],
  ['other 墨色丢失（回退 font_primary）', PANE,
    (t) => t.replace("if (!this.isRowOpenable(node)) { return $r('sys.color.font_tertiary'); }",
      "if (!this.isRowOpenable(node)) { return $r('sys.color.font_primary'); }")],
  ['other 墨色变 secondary（与 hidden 混淆）', PANE,
    (t) => t.replace("if (!this.isRowOpenable(node)) { return $r('sys.color.font_tertiary'); }",
      "if (!this.isRowOpenable(node)) { return $r('sys.color.font_secondary'); }")],
  ['普通行选中 brand 墨色回退', PANE,
    (t) => t.replace("return this.f.selectedPath === node.path ? $r('sys.color.brand') : $r('sys.color.font_primary');",
      "return $r('sys.color.font_primary');")],
  ['普通行未选中墨色回退 secondary', PANE,
    (t) => t.replace("return this.f.selectedPath === node.path ? $r('sys.color.brand') : $r('sys.color.font_primary');",
      "return this.f.selectedPath === node.path ? $r('sys.color.brand') : $r('sys.color.font_secondary');")],
  ['行名称墨色未走 rowInk（未消费 openable）', PANE,
    (t) => t.replace('.fontColor(this.rowInk(node))',
      '.fontColor(this.f.selectedPath === node.path ? $r(\'sys.color.brand\') : $r(\'sys.color.font_primary\'))')],
  ['other 行参与当前行底色（.inactive:hover 回退）', PANE,
    (t) => t.replace('    if (!this.isRowOpenable(node)) { return Color.Transparent; }\n', '')],
  ['普通行选中底色回退透明', PANE,
    (t) => t.replace("return this.f.selectedPath === node.path ? $r('sys.color.background_secondary') : Color.Transparent;",
      'return Color.Transparent;')],
  ['行底色未走 rowBackground（未消费 openable）', PANE,
    (t) => t.replace('.backgroundColor(this.rowBackground(node))',
      '.backgroundColor(this.f.selectedPath === node.path ? $r(\'sys.color.background_secondary\') : Color.Transparent)')],
  ['other 行仍可聚焦', PANE,
    (t) => t.replace('.focusable(this.isRowOpenable(node))', '.focusable(true)')],
  ['other 行 tabIndex 仍为 0（键盘可进入）', PANE,
    (t) => t.replace('.tabIndex(this.isRowOpenable(node) ? 0 : -1)', '.tabIndex(0)')],
  ['点击守卫丢失（other 仍可打开/预览/展开）', PANE,
    (t) => t.replace('      if (!this.isRowOpenable(node)) { return; }\n', '')],
  ['目录点击分支回退为 openFile', PANE,
    (t) => t.replace('if (node.kind === NodeKind.DIRECTORY) {\n        this.f.onToggleDirectory(node.path);\n      } else {\n        this.f.onOpenFile(node);\n      }',
      'this.f.onOpenFile(node);')],
  ['普通文件点击分支丢失', PANE,
    (t) => t.replace('      } else {\n        this.f.onOpenFile(node);\n      }', '      }')],
  ['行高/圆角尺寸回退', PANE,
    (t) => t.replace('.height(Sz.TOUCH_MIN - 6)', '.height(Sz.TOUCH_MIN)')],
];

export function selfTest(files) {
  const failures = [];
  const original = judge(files);
  if (original.length > 0) {
    failures.push('基线源码未通过：' + original[0]);
  }
  for (const [name, file, mutate] of MUTANTS) {
    const before = files[file] ?? '';
    const mutated = norm(mutate(before));
    if (mutated === before) {
      failures.push(`变异体未生效（锚点漂移）：${name}`);
      continue;
    }
    const result = judge({ ...files, [file]: mutated });
    if (result.length === 0) {
      failures.push(`变异体未被判红：${name}`);
    }
  }
  return { failures, count: MUTANTS.length };
}

function runMain() {
  const files = readSource(ROOT);
  const problems = judge(files);
  if (problems.length === 0) {
    console.log('✓ 旧 FileTreePane openable 消费检查通过（other 墨色/交互/聚焦，普通行与目录不回退）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 旧 FileTreePane openable 检查失败：${problems.length} 项`);
  return 1;
}

function runSelfTest() {
  const files = readSource(ROOT);
  const { failures, count } = selfTest(files);
  if (failures.length === 0) {
    console.log(`✓ 自检通过：${count} 个变异体全部判红`);
    return 0;
  }
  for (const failure of failures) console.log('✗ ' + failure);
  console.log(`✗ 自检失败：${failures.length} 项`);
  return 2;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.includes('--self-test')) {
    process.exit(runSelfTest());
  }
  process.exit(runMain());
}