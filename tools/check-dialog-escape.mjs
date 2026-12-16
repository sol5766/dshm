#!/usr/bin/env node
/**
 * 门禁：自定义对话框物理键盘 Escape 关闭（2026-12-16 第 5 轮）。
 *
 * 真机问题（dist/acceptance/20261216-r4-device/verification.md + 截图 10/11）：
 * `promptAction.openCustomDialog` + 系统返回键不等于处理物理键盘 Escape；重命名工作区对话框的
 * TextInput 聚焦时连续按两次 Escape 都无法关闭。设置弹层能关闭是因为它是 `bindSheet`，不是自定义弹窗。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   - `dsh-client-ui-primitives/src/client/useModalLayer.ts:73-80`：无修饰 Escape（忽略 Shift/Ctrl/Alt/Meta）
 *     触发当前弹层 onClose；IME 组合输入期间先交给输入法，不关闭。
 *   - 实例：WorkspaceDialogs.tsx:28-32,57-61（重命名/删除进行中忽略关闭）、
 *     WorkspacePicker.tsx:244-255、dsh-session-log-export Dialog.tsx:35-44、
 *     FeedbackDialog.tsx:87-91、versions.tsx:413-417（更新运行中忽略关闭）、
 *     PluginManagerPage.tsx:1476,1610,1622-1634（安装向导任意阶段 Escape=onClose；卸载确认=onCancel）。
 *
 * 判据（7 个对话框）：
 *   1. 共享判据 `DesktopDialogKeyboard.ets` 仅认无修饰 Escape 的 keyDown，命中后 stopPropagation 并只调用一次 close。
 *   2. 每个对话框根节点 `.focusable(true).onKeyEvent(...)` 接到同一 `dialogEscape` 方法。
 *   3. 输入框（Rename TextInput / Feedback TextArea / Install 两个 TextInput）在 `onKeyPreIme` 也接 Escape，
 *      输入聚焦时一次按键即可关闭；组合输入中先交给输入法。
 *   4. 忙碌守卫与原关闭钮一致：重命名/删除 `pending`，维护更新 `closeAllowed()`，安装 `registryMenuOpen`
 *      与 `compositionEscapeTime`，不绕过、不关闭两次、不触发表单提交。
 *
 * 用法：
 *   node tools/check-dialog-escape.mjs
 *   node tools/check-dialog-escape.mjs --self-test
 *
 * 退出码：0 通过；1 判定红；3 自检变异体没判红（门禁没牙）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'entry/src/main/ets/desktop/';
const SHARED = `${DIR}DesktopDialogKeyboard.ets`;

const DIALOGS = {
  [DIR + 'DesktopRenameDialog.ets']: {
    roots: 1,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: ['.onKeyPreIme((event: KeyEvent): boolean => this.beforeInputMethod(event))'],
    dialogEscape: [
      'if (this.composing) { return false; }',
      'desktopDialogEscapeClose(event, (): void => {',
      'if (!this.pending) { this.onCancel(); }',
    ],
    extras: (text) => {
      const before = methodBody(text, 'beforeInputMethod');
      const escapeAt = before.indexOf('if (this.dialogEscape(event)) { return true; }');
      const enterAt = before.indexOf('KEYCODE_ENTER');
      if (escapeAt < 0) return ['✗ DesktopRenameDialog：beforeInputMethod 缺少 dialogEscape 分支（输入框聚焦 Escape 不能关闭）'];
      if (enterAt >= 0 && escapeAt > enterAt) return ['✗ DesktopRenameDialog：beforeInputMethod 的 dialogEscape 分支必须在 Enter 提交之前'];
      if (!text.includes('.onClick(this.onCancel)')) return ['✗ DesktopRenameDialog：关闭钮 onClick(this.onCancel) 回退'];
      return [];
    },
  },
  [DIR + 'DesktopWorkspaceRemovalDialog.ets']: {
    roots: 1,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: [],
    dialogEscape: [
      'desktopDialogEscapeClose(event, (): void => {',
      'if (!this.pending) { this.onCancel(); }',
    ],
    extras: (text) => text.includes('.onClick(this.onCancel)') ? [] : ['✗ DesktopWorkspaceRemovalDialog：关闭钮 onClick(this.onCancel) 回退'],
  },
  [DIR + 'DesktopSessionLogDialog.ets']: {
    roots: 1,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: [],
    dialogEscape: [
      'desktopDialogEscapeClose(event, (): void => { this.onClose(this.sessionId); });',
    ],
    extras: (text) => text.includes('.onClick((): void => { this.onClose(this.sessionId); })') ? [] : ['✗ DesktopSessionLogDialog：关闭钮 onClose(sessionId) 回退'],
  },
  [DIR + 'DesktopWorkspaceFolderDialog.ets']: {
    roots: 1,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: [],
    dialogEscape: [
      'desktopDialogEscapeClose(event, (): void => { this.onClose(); });',
    ],
    extras: (text) => text.includes('.onClick(this.onClose)') ? [] : ['✗ DesktopWorkspaceFolderDialog：关闭钮 onClick(this.onClose) 回退'],
  },
  [DIR + 'DesktopFeedbackDialog.ets']: {
    roots: 1,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: ['.onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))'],
    dialogEscape: [
      'if (this.composing) { return false; }',
      'desktopDialogEscapeClose(event, (): void => { this.onClose(); });',
    ],
    extras: (text) => {
      const problems = [];
      if (!text.includes('this.composing = (preview?.value.length ?? 0) > 0;')) {
        problems.push('✗ DesktopFeedbackDialog：TextArea onChange 未跟踪预览组合态（composing）');
      }
      if (!text.includes('.onClick(this.onClose)')) problems.push('✗ DesktopFeedbackDialog：关闭钮 onClick(this.onClose) 回退');
      if (!text.includes('.onChange((value: string, preview?: PreviewText): void => {')) {
        problems.push('✗ DesktopFeedbackDialog：TextArea onChange 回退（丢了 preview 参数）');
      }
      return problems;
    },
  },
  [DIR + 'DesktopPluginMaintenanceDialog.ets']: {
    roots: 2,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: [],
    dialogEscape: [
      'desktopDialogEscapeClose(event, (): void => {',
      'if (this.closeAllowed()) { this.onClose(); }',
    ],
    extras: (text) => {
      const problems = [];
      const remove = builderBody(text, 'RemoveConfirmation');
      const update = builderBody(text, 'UpdateDialog');
      const wire = '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))';
      if (!remove.includes(wire)) problems.push('✗ DesktopPluginMaintenanceDialog：RemoveConfirmation 根节点缺少 Escape 接线');
      if (!update.includes(wire)) problems.push('✗ DesktopPluginMaintenanceDialog：UpdateDialog 根节点缺少 Escape 接线');
      if (!remove.includes('AccessibilityRoleType.ALERT_DIALOG')) {
        problems.push('✗ DesktopPluginMaintenanceDialog：卸载确认 ALERT_DIALOG 语义回退');
      }
      if (!update.includes('AccessibilityRoleType.DIALOG')) {
        problems.push('✗ DesktopPluginMaintenanceDialog：更新弹层 DIALOG 语义回退');
      }
      if (!text.includes('.onClick((): void => { if (this.closeAllowed()) { this.onClose(); } })')) {
        problems.push('✗ DesktopPluginMaintenanceDialog：标题栏关闭守卫回退');
      }
      return problems;
    },
  },
  [DIR + 'DesktopPluginInstallDialog.ets']: {
    roots: 1,
    rootNeedles: ['.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'],
    inputNeedles: ['.onKeyPreIme((event: KeyEvent): boolean => this.installInputEscape(event))'],
    dialogEscape: [
      'this.registryMenuOpen',
      'this.compositionEscapeTime === event.timestamp',
      'desktopDialogEscapeClose(event, (): void => { this.onClose(); });',
    ],
    extras: (text) => {
      const problems = [];
      const inputEscape = methodBody(text, 'installInputEscape');
      if (!inputEscape.includes('this.registryMenuOpen')) problems.push('✗ DesktopPluginInstallDialog：installInputEscape 缺少 registryMenuOpen 守卫');
      if (!inputEscape.includes('desktopDialogPlainEscape(event)')) problems.push('✗ DesktopPluginInstallDialog：installInputEscape 未用共享 plainEscape 判据');
      if (!inputEscape.includes('this.inputComposing')) problems.push('✗ DesktopPluginInstallDialog：installInputEscape 缺少组合输入守卫');
      if (!inputEscape.includes('this.compositionEscapeTime === event.timestamp')) {
        problems.push('✗ DesktopPluginInstallDialog：installInputEscape 缺少同键时间戳守卫（会关两次/抢 IME）');
      }
      if (!inputEscape.includes('desktopDialogEscapeClose(event, (): void => { this.onClose(); });')) {
        problems.push('✗ DesktopPluginInstallDialog：installInputEscape 未走共享关闭');
      }
      if (inputEscape.includes('phase !== \'idle\'')) {
        problems.push('✗ DesktopPluginInstallDialog：installInputEscape 不应再限制 idle 阶段（向导/检查阶段也要响应）');
      }
      if (!text.includes('.onClick(this.onClose)')) problems.push('✗ DesktopPluginInstallDialog：关闭钮 onClick(this.onClose) 回退');
      return problems;
    },
  },
};

function skipNoise(text, i) {
  for (;;) {
    const c = text[i];
    if (c === undefined) return i;
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 2; continue; }
    return i;
  }
}

function matchBrace(text, i) {
  let d = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === "'" || c === '"' || c === '`') {
      const q = c; j++;
      while (j < text.length && text[j] !== q) { if (text[j] === '\\') j++; j++; }
      continue;
    }
    if (c === '/' && text[j + 1] === '/') { while (j < text.length && text[j] !== '\n') j++; continue; }
    if (c === '/' && text[j + 1] === '*') { const e = text.indexOf('*/', j + 2); j = e < 0 ? text.length : e + 1; continue; }
    if (c === '{') d++;
    else if (c === '}') { d--; if (d === 0) return j; }
  }
  return text.length - 1;
}

/** 取 `private <name>(...) { ... }` 的方法体（含花括号）。 */
function methodBody(text, name) {
  const at = text.indexOf(`private ${name}(`);
  if (at < 0) return '';
  const open = text.indexOf('{', at);
  if (open < 0) return '';
  return text.slice(open, matchBrace(text, open) + 1);
}

/** 取 `@Builder private <name>() { ... }` 的 builder 体（含花括号）。 */
function builderBody(text, name) {
  const at = text.indexOf(`private ${name}(`);
  if (at < 0) return '';
  const open = text.indexOf('{', at);
  if (open < 0) return '';
  return text.slice(open, matchBrace(text, open) + 1);
}

function countOf(text, needle) {
  return text.split(needle).length - 1;
}

export function judge(texts) {
  const problems = [];

  const shared = texts[SHARED];
  if (typeof shared !== 'string') {
    problems.push(`✗ 共享键盘判据缺失：${SHARED}`);
  } else {
    const plain = shared.slice(shared.indexOf('export function desktopDialogPlainEscape'), shared.indexOf('export function desktopDialogEscapeClose'));
    if (!plain.includes('event.type !== KeyType.Down')) problems.push('✗ DesktopDialogKeyboard：plainEscape 未限定 KeyType.Down');
    if (!plain.includes('event.keyCode !== KeyCode.KEYCODE_ESCAPE')) problems.push('✗ DesktopDialogKeyboard：plainEscape 未限定 KEYCODE_ESCAPE');
    if (!plain.includes('event.metaKey === 1')) problems.push('✗ DesktopDialogKeyboard：plainEscape 缺少 Meta 守卫');
    for (const mod of ['Ctrl', 'Alt', 'Shift']) {
      if (!plain.includes(`getModifierKeyState?.('${mod}')`) && !plain.includes(`getModifierKeyState?.(['${mod}'])`)) {
        problems.push(`✗ DesktopDialogKeyboard：plainEscape 缺少 ${mod} 修饰键守卫`);
      }
    }
    const closeFn = shared.slice(shared.indexOf('export function desktopDialogEscapeClose'));
    if (!closeFn.includes('event.stopPropagation();')) problems.push('✗ DesktopDialogKeyboard：escapeClose 缺少 stopPropagation');
    if (countOf(closeFn, 'close();') !== 1) problems.push('✗ DesktopDialogKeyboard：escapeClose 必须且只能调用一次 close()');
    if (!closeFn.includes('return true;')) problems.push('✗ DesktopDialogKeyboard：escapeClose 命中后须返回 true 消费事件');
  }

  for (const [file, spec] of Object.entries(DIALOGS)) {
    const text = texts[file];
    const name = file.slice(file.lastIndexOf('/') + 1, -4);
    if (typeof text !== 'string') {
      problems.push(`✗ ${name}：文件缺失`);
      continue;
    }

    if (!text.includes("from './DesktopDialogKeyboard'")) {
      problems.push(`✗ ${name}：未引入共享键盘判据 DesktopDialogKeyboard`);
    }

    const wire = '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))';
    for (const needle of spec.rootNeedles) {
      const hits = countOf(text, needle);
      if (hits !== spec.roots) {
        problems.push(`✗ ${name}：根节点 Escape 键盘接线须 ${spec.roots} 处（实际 ${hits} 处，期望 ${needle}）`);
      }
    }
    if (countOf(text, '.onKeyEvent(') !== spec.roots) {
      problems.push(`✗ ${name}：onKeyEvent 出现 ${countOf(text, '.onKeyEvent(')} 处，期望 ${spec.roots} 处（不得重复接线关闭两次）`);
    }
    if (countOf(text, wire) !== spec.roots) {
      problems.push(`✗ ${name}：focusable(true)+onKeyEvent 接线不完整`);
    }

    const escapeBody = methodBody(text, 'dialogEscape');
    if (!escapeBody) {
      problems.push(`✗ ${name}：缺少 dialogEscape 关闭入口`);
    } else {
      if (countOf(escapeBody, 'desktopDialogEscapeClose(') !== 1) {
        problems.push(`✗ ${name}：dialogEscape 必须只调用一次 desktopDialogEscapeClose`);
      }
      for (const needle of spec.dialogEscape) {
        if (!escapeBody.includes(needle)) {
          problems.push(`✗ ${name}：dialogEscape 缺少「${needle}」`);
        }
      }
    }

    for (const needle of spec.inputNeedles) {
      if (!text.includes(needle)) {
        problems.push(`✗ ${name}：输入框缺少 IME 前 Escape 分支（${needle}）`);
      }
    }
    const preImeCount = countOf(text, spec.inputNeedles.length === 0 ? '\u0000' : spec.inputNeedles[0]);
    if (spec.inputNeedles.length > 0 && spec.inputNeedles[0].includes('installInputEscape') && preImeCount !== 2) {
      problems.push(`✗ ${name}：两个 TextInput 都须接 installInputEscape（实际 ${preImeCount} 处，期望 2 处）`);
    }
    if (spec.inputNeedles.length > 0 && !spec.inputNeedles[0].includes('installInputEscape') && preImeCount < 1) {
      problems.push(`✗ ${name}：输入框 pre-IME Escape 分支丢失`);
    }

    if (spec.extras) {
      for (const p of spec.extras(text)) problems.push(p);
    }
  }
  return problems;
}

function load() {
  const out = {};
  for (const rel of [SHARED, ...Object.keys(DIALOGS)]) {
    const abs = join(ROOT, rel);
    out[rel] = existsSync(abs) ? readFileSync(abs, 'utf8') : undefined;
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log(`PASS dialog-escape（${Object.keys(DIALOGS).length} 个对话框：根节点接线 / 输入框 IME 前分支 / 忙碌守卫 / 关闭不重复）`);

  if (process.argv.includes('--self-test')) {
    const rename = DIR + 'DesktopRenameDialog.ets';
    const removal = DIR + 'DesktopWorkspaceRemovalDialog.ets';
    const log = DIR + 'DesktopSessionLogDialog.ets';
    const folder = DIR + 'DesktopWorkspaceFolderDialog.ets';
    const feedback = DIR + 'DesktopFeedbackDialog.ets';
    const maintenance = DIR + 'DesktopPluginMaintenanceDialog.ets';
    const install = DIR + 'DesktopPluginInstallDialog.ets';
    const wire = '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))';
    const rep = (file, from, to, all = false) => (allTexts) => ({
      ...allTexts,
      [file]: all ? allTexts[file].split(from).join(to) : allTexts[file].replace(from, to),
    });
    const mutations = [
      [SHARED, rep(SHARED, 'event.stopPropagation();', ''), /stopPropagation/],
      [SHARED, rep(SHARED, 'event.type !== KeyType.Down', 'event.type !== KeyType.Up'), /KeyType\.Down/],
      [SHARED, rep(SHARED, "getModifierKeyState?.(['Shift']) !== true", 'true'), /Shift/],
      [SHARED, rep(SHARED, 'close();\n  return true;', 'close(); close();\n  return true;'), /只能调用一次 close/],
      [rename, rep(rename, 'if (this.composing) { return false; }\n    return desktopDialogEscapeClose', 'return desktopDialogEscapeClose'), /dialogEscape 缺少/],
      [rename, rep(rename, 'if (!this.pending) { this.onCancel(); }', 'this.onCancel();'), /pending/],
      [rename, rep(rename, `\n      ${wire}`, ''), /根节点 Escape 键盘接线/],
      [rename, rep(rename, 'if (this.dialogEscape(event)) { return true; }\n    ', ''), /beforeInputMethod 缺少 dialogEscape/],
      [rename, rep(rename, '.onKeyPreIme((event: KeyEvent): boolean => this.beforeInputMethod(event))', ''), /输入框缺少 IME/],
      [removal, rep(removal, 'if (!this.pending) { this.onCancel(); }', 'this.onCancel();'), /pending/],
      [removal, rep(removal, `\n      ${wire}`, ''), /根节点 Escape 键盘接线/],
      [log, rep(log, 'this.onClose(this.sessionId); });', 'this.onClose(\'\'); });'), /onClose\(this\.sessionId\)/],
      [log, rep(log, `\n      ${wire}`, ''), /根节点 Escape 键盘接线/],
      [folder, rep(folder, `\n      ${wire}`, ''), /根节点 Escape 键盘接线/],
      [feedback, rep(feedback, `\n      ${wire}`, ''), /根节点 Escape 键盘接线/],
      [feedback, rep(feedback, '.onKeyPreIme((event: KeyEvent): boolean => this.dialogEscape(event))', ''), /输入框缺少 IME/],
      [feedback, rep(feedback, 'if (this.composing) { return false; }\n    return desktopDialogEscapeClose', 'return desktopDialogEscapeClose'), /dialogEscape 缺少/],
      [feedback, rep(feedback, 'this.composing = (preview?.value.length ?? 0) > 0;', ''), /composing/],
      [maintenance, rep(maintenance, 'if (this.closeAllowed()) { this.onClose(); }', 'this.onClose();'), /closeAllowed/],
      [maintenance, rep(maintenance, wire, '', true), /根节点 Escape 键盘接线/],
      [maintenance, rep(maintenance, "AccessibilityRoleType.ALERT_DIALOG", "AccessibilityRoleType.DIALOG", true), /ALERT_DIALOG/],
      [install, rep(install, "if (this.registryMenuOpen || !desktopDialogPlainEscape(event))", "if (!desktopDialogPlainEscape(event))"), /registryMenuOpen/],
      [install, rep(install, "if (this.registryMenuOpen || !desktopDialogPlainEscape(event)) { return false; }", "if (this.registryMenuOpen || this.installer.phase !== 'idle' || !desktopDialogPlainEscape(event)) { return false; }"), /idle 阶段/],
      [install, rep(install, 'if (this.registryMenuOpen || this.compositionEscapeTime === event.timestamp) { return false; }', 'if (this.registryMenuOpen) { return false; }'), /compositionEscapeTime|时间戳/],
      [install, rep(install, `\n      ${wire}`, ''), /根节点 Escape 键盘接线/],
      [install, rep(install, '.onKeyPreIme((event: KeyEvent): boolean => this.installInputEscape(event))', '', true), /输入框缺少 IME|两个 TextInput/],
    ];
    let missed = 0;
    for (const [file, mutate, expect] of mutations) {
      const mutated = mutate(texts);
      if (mutated[file] === texts[file]) {
        console.error(`✗ 自检：变异锚点未命中（${file}）`);
        missed += 1;
        continue;
      }
      if (!judge(mutated).some((p) => expect.test(p))) {
        console.error(`✗ 自检：变异体未判红（${file} ${expect}）`);
        missed += 1;
      }
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
  }
}