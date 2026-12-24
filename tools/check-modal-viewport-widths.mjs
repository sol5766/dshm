#!/usr/bin/env node
/**
 * 门禁：弹层/面板宽度视口收敛（2026-12-16 第 4 轮任务 4，a11y 审计 #5）。
 *
 * WebUI 真源（随包核心 0.3.0-rc.2+dshm.40）：
 * - dsh-client-ui-primitives/src/client/Modal.module.css:14  遮罩 `padding: max(24px, …) 24px`（左右各 24，共 48）
 * - dsh-client-ui-primitives/src/client/Modal.module.css:40  `.dialog { width: min(380px, 100%) }`
 * - dsh-client-ui-primitives/src/client/RiskConfirmation.module.css:2 `width: min(440px, 100%)`
 * - dsh-client-ui-settings-models/src/client/ModelsSection.module.css:1214 `width: min(480px, 100%)`
 * - dsh-client-ui-shortcuts/src/client/Reference.module.css:56 `width: min(480px, 100%)`
 *
 * 钉住的原生点（全部走 openCustomDialog，宽度必须为 `this.dialogWidth(固定值)`）：
 * - entry/src/main/ets/desktop/DesktopPermissionDefault.ets     440
 * - entry/src/main/ets/desktop/DesktopSchedulePane.ets          420
 * - entry/src/main/ets/desktop/DesktopTimelinePane.ets          420
 * - entry/src/main/ets/desktop/DesktopTerminalPane.ets          380、440
 * - entry/src/main/ets/view/DesktopModelProviderRemoval.ets     480
 *
 * 不变式：
 * 1) 每个文件有 `private dialogWidth(fixed: number): number`，通过窗口宽度
 *    （`window.findWindow(name).getWindowProperties().windowRect` + `ui.px2vp`）计算
 *    `Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48))`，取不到窗口时回退 `return fixed;`；
 * 2) 固定上限保持原值（440/420/420/380/440/480）不缩水，不得回退成裸数字 width 或 `- 32`；
 * 3) 同文件所有 openCustomDialog 都经由 dialogWidth，避免漏点；
 * 4) 保留 `dialogMaterial()` / `systemMaterial: material`（沉浸光感不得被本收敛改动破坏）。
 *
 * 用法：
 *   node tools/check-modal-viewport-widths.mjs
 *   node tools/check-modal-viewport-widths.mjs --self-test
 *
 * 退出码：0 通过；1 主跑判定失败；2 --self-test 有变异体没判红。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PERMISSION = 'entry/src/main/ets/desktop/DesktopPermissionDefault.ets';
const SCHEDULE = 'entry/src/main/ets/desktop/DesktopSchedulePane.ets';
const TIMELINE = 'entry/src/main/ets/desktop/DesktopTimelinePane.ets';
const TERMINAL = 'entry/src/main/ets/desktop/DesktopTerminalPane.ets';
const REMOVAL = 'entry/src/main/ets/view/DesktopModelProviderRemoval.ets';

/** 每个文件期望的 openCustomDialog 宽度固定值（顺序无关，多重集比对）。 */
const EXPECTED_FIXED = {
  [PERMISSION]: [440],
  [SCHEDULE]: [420],
  [TIMELINE]: [420],
  [TERMINAL]: [380, 440],
  [REMOVAL]: [480],
};

const FILES = Object.keys(EXPECTED_FIXED);

const norm = (text) => text.replace(/\r\n/g, '\n');

function readSource(root) {
  const files = {};
  for (const file of FILES) {
    files[file] = norm(readFileSync(join(root, file), 'utf8'));
  }
  return files;
}

function sliceMethod(text, signature) {
  const start = text.indexOf(signature);
  if (start < 0) return '';
  const end = text.indexOf('\n  }', start + signature.length);
  return end < 0 ? '' : text.slice(start, end + 4);
}

function expect(problems, region, text, re, desc) {
  if (!re.test(text)) {
    problems.push(`✗ ${region}：${desc}`);
    return false;
  }
  return true;
}

/** 从 openCustomDialog( 之后的选项片段里抽 width 固定值；裸数字也记录以便判红。 */
function dialogWidthSites(text) {
  const sites = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf('openCustomDialog(', from);
    if (at < 0) break;
    from = at + 'openCustomDialog('.length;
    const chunk = text.slice(from, from + 500);
    const call = chunk.match(/width:\s*this\.dialogWidth\((\d+)\)/);
    const raw = chunk.match(/width:\s*(\d+)\s*,/);
    if (call) sites.push({ kind: 'clamped', fixed: Number(call[1]) });
    else if (raw) sites.push({ kind: 'raw', fixed: Number(raw[1]) });
    else sites.push({ kind: 'missing', fixed: -1 });
  }
  return sites;
}

export function judge(files) {
  const problems = [];

  for (const file of FILES) {
    const text = files[file] ?? '';
    if (text.trim() === '') {
      problems.push(`✗ 找不到 ${file}`);
      continue;
    }

    // 一、窗口宽度 API 与导包。
    expect(problems, file, text, /import \{[^}]*\bwindow\b[^}]*\} from '@kit\.ArkUI';/,
      '缺少从 \'@kit.ArkUI\' 导入的 window，无法读取窗口宽度');
    expect(problems, file, text, /private dialogWidth\(fixed: number\): number \{/,
      '缺少 `private dialogWidth(fixed: number): number` 视口收敛辅助方法');

    const helper = sliceMethod(text, 'private dialogWidth(fixed: number): number {');
    if (helper === '') {
      problems.push(`✗ ${file}：找不到 dialogWidth 方法体`);
    } else {
      expect(problems, file + ' dialogWidth', helper,
        /const rect = window\.findWindow\(name\)\.getWindowProperties\(\)\.windowRect;/,
        '必须通过窗口 windowRect 取视口宽度');
      expect(problems, file + ' dialogWidth', helper,
        /return Math\.max\(250, Math\.min\(fixed, ui\.px2vp\(rect\.width\) - 48\)\);/,
        '必须计算 `Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48))`（保留 250 下限与 48 视口边距）');
      expect(problems, file + ' dialogWidth', helper,
        /return fixed;/,
        '取不到窗口宽度时必须回退固定值 `return fixed;`');
      expect(problems, file + ' dialogWidth', helper, /if \(name\) \{/,
        '必须处理 getWindowName() 为空的情况');
      if (/-\s*32\b/.test(helper)) {
        problems.push(`✗ ${file} dialogWidth：不得回退为旧的 -32 视口扣减`);
      }
      if (!/Math\.max\(250,/.test(helper)) {
        problems.push(`✗ ${file} dialogWidth：缺少 250 最小宽度下限`);
      }
    }

    // 二、所有 openCustomDialog 都经由 dialogWidth，固定上限与期望一致（不回退裸数字/不缩水）。
    const sites = dialogWidthSites(text);
    const expected = EXPECTED_FIXED[file].slice().sort((a, b) => a - b);
    const actual = sites.filter((site) => site.kind === 'clamped')
      .map((site) => site.fixed).sort((a, b) => a - b);
    if (sites.some((site) => site.kind === 'raw')) {
      problems.push(`✗ ${file}：存在裸数字 width 的 openCustomDialog（未做视口收敛）`);
    }
    if (sites.some((site) => site.kind === 'missing')) {
      problems.push(`✗ ${file}：存在未设置 width: this.dialogWidth(...) 的 openCustomDialog`);
    }
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      problems.push(`✗ ${file}：openCustomDialog 固定上限 [${actual.join(', ')}] 与期望 [${expected.join(', ')}] 不一致`);
    }
    for (const fixed of expected) {
      expect(problems, file, text, new RegExp(`width: this\\.dialogWidth\\(${fixed}\\)`),
        `缺少 \`width: this.dialogWidth(${fixed})\`（固定上限不得缩水或回退）`);
      if (new RegExp(`width:\\s*${fixed}\\s*[,}]`).test(text)) {
        problems.push(`✗ ${file}：仍残留裸固定宽度 \`width: ${fixed}\``);
      }
    }
    if (/px2vp\([^)]*\)\s*-\s*32\b/.test(text)) {
      problems.push(`✗ ${file}：仍存在 px2vp(...) - 32 的旧视口扣减`);
    }

    // 三、沉浸光感与材质保留。
    expect(problems, file, text, /const material = dialogMaterial\(\);/,
      '必须保留 `const material = dialogMaterial();` 沉浸光感');
    expect(problems, file, text, /systemMaterial: material/,
      '必须保留 `systemMaterial: material` 传给 openCustomDialog');
  }

  return problems;
}

const MUTANTS = [
  ['PermissionDefault 视口扣减回退 -32', PERMISSION,
    (t) => t.replace('Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48))',
      'Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 32))')],
  ['PermissionDefault 丢失 48 边距', PERMISSION,
    (t) => t.replace('Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48))',
      'Math.min(fixed, ui.px2vp(rect.width))')],
  ['PermissionDefault 丢失 250 下限', PERMISSION,
    (t) => t.replace('Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48))',
      'Math.min(fixed, ui.px2vp(rect.width) - 48)')],
  ['PermissionDefault 丢失窗口回退', PERMISSION,
    (t) => t.replace('    return fixed;', '    return 440;')],
  ['PermissionDefault 回退裸数字 width', PERMISSION,
    (t) => t.replace('width: this.dialogWidth(440)', 'width: 440')],
  ['PermissionDefault 固定上限缩水 440→400', PERMISSION,
    (t) => t.replace('this.dialogWidth(440)', 'this.dialogWidth(400)')],
  ['PermissionDefault 丢失 window 导包', PERMISSION,
    (t) => t.replace("import { window } from '@kit.ArkUI';\n", '')],
  ['PermissionDefault 丢失 dialogMaterial', PERMISSION,
    (t) => t.replace('const material = dialogMaterial();', 'const material = undefined;')],
  ['SchedulePane 视口扣减回退 -32', SCHEDULE,
    (t) => t.replace('ui.px2vp(rect.width) - 48', 'ui.px2vp(rect.width) - 32')],
  ['SchedulePane 回退裸数字 width', SCHEDULE,
    (t) => t.replace('width: this.dialogWidth(420)', 'width: 420')],
  ['SchedulePane 固定上限缩水 420→400', SCHEDULE,
    (t) => t.replace('this.dialogWidth(420)', 'this.dialogWidth(400)')],
  ['TimelinePane 回退裸数字 width', TIMELINE,
    (t) => t.replace('width: this.dialogWidth(420)', 'width: 420')],
  ['TimelinePane 丢失 48 边距', TIMELINE,
    (t) => t.replace('ui.px2vp(rect.width) - 48', 'ui.px2vp(rect.width) - 24')],
  ['TimelinePane 丢失 systemMaterial', TIMELINE,
    (t) => t.replace('systemMaterial: material,', '')],
  ['TerminalPane 关闭弹层回退裸数字 380', TERMINAL,
    (t) => t.replace('width: this.dialogWidth(380)', 'width: 380')],
  ['TerminalPane 链接弹层回退裸数字 440', TERMINAL,
    (t) => t.replace('width: this.dialogWidth(440)', 'width: 440')],
  ['TerminalPane 视口扣减回退 -32', TERMINAL,
    (t) => t.replace('ui.px2vp(rect.width) - 48', 'ui.px2vp(rect.width) - 32')],
  ['TerminalPane 丢失 250 下限', TERMINAL,
    (t) => t.replace('Math.max(250, Math.min(fixed, ui.px2vp(rect.width) - 48))',
      'Math.min(fixed, ui.px2vp(rect.width) - 48)')],
  ['ModelProviderRemoval 视口扣减回退 -32', REMOVAL,
    (t) => t.replace('ui.px2vp(rect.width) - 48', 'ui.px2vp(rect.width) - 32')],
  ['ModelProviderRemoval 回退裸数字 width', REMOVAL,
    (t) => t.replace('width: this.dialogWidth(480)', 'width: 480')],
  ['ModelProviderRemoval 固定上限缩水 480→440', REMOVAL,
    (t) => t.replace('this.dialogWidth(480)', 'this.dialogWidth(440)')],
  ['ModelProviderRemoval 丢失窗口回退', REMOVAL,
    (t) => t.replace('    return fixed;', '    return 480;')],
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
    console.log('✓ 弹层/面板宽度视口收敛检查通过（PermissionDefault/SchedulePane/TimelinePane/TerminalPane/ModelProviderRemoval）');
    return 0;
  }
  for (const problem of problems) console.log(problem);
  console.log(`✗ 弹层/面板宽度视口收敛检查失败：${problems.length} 项`);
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