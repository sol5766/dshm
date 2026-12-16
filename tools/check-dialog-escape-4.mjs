#!/usr/bin/env node
/**
 * 门禁：TerminalLinkDialog 的 DIALOG 语义、标题/关闭钮无障碍名与物理键盘 Escape 关闭
 * （2026-12-17 第 6 轮任务 22）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *   - `dsh-client-ui-primitives/src/client/Modal.tsx:60-69`：模态层 `role="dialog" aria-modal="true"`
 *     且 `aria-label={title}`；`:30-34`：onClose 由 Escape 或遮罩触发。
 *   - `dsh-client-ui-primitives/src/client/useModalLayer.ts:73-80`：仅无修饰 Escape keyDown 触发当前弹层
 *     `onClose`，Ctrl/Alt/Shift/Meta 不触发；组合输入/重复键不得重复关闭。
 *   - `dsh-client-ui-sidebar-terminal/src/client/terminal.tsx` 无确认弹层（终端链接确认是原生扩展弹层，
 *     与 `DesktopTerminalChrome.ets` 的关闭确认同属 `ALERT_DIALOG` 危险确认语义）。
 *
 * 判据：
 *   1. `DesktopTerminalPane.ets` 复用 `DesktopDialogKeyboard.ets` 共享无修饰 Escape 判据。
 *   2. `TerminalLinkDialog` 根节点 `desktopTerminalLinkConfirmDialog` 按序带
 *      `ALERT_DIALOG` → `accessibilityText(desktop_terminal_link_title)` → `focusable(true).onKeyEvent(...)`；
 *      取消钮保留 `defaultFocus(true)`、关闭回调与显式无障碍名；打开钮仍走 `confirmTerminalLink(request)`。
 *   3. `terminalLinkEscape` 只调用一次 `desktopDialogEscapeClose`，先校验 `this.linkDialog === request`
 *      归属守卫再 `dismissTerminalLink()`，不触发打开链接/复制/直接关闭句柄；一次 Escape 只关闭一次。
 *   4. `openCustomDialog` 选项（dialogMaterial/systemMaterial/backgroundColor/cornerRadius/isModal/autoCancel/
 *      onDidDisappear）与既有请求/确认/关闭守卫不变；任务 15 的行级脏检查优化与焦点环/无障碍保持不变。
 *
 * 用法：
 *   node tools/check-dialog-escape-4.mjs
 *   node tools/check-dialog-escape-4.mjs --self-test
 *
 * 退出码：0 通过；1 判定红；3 自检变异体没判红（门禁没牙）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = 'entry/src/main/ets/desktop/DesktopDialogKeyboard.ets';
const PANE = 'entry/src/main/ets/desktop/DesktopTerminalPane.ets';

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

function methodBody(text, name) {
  let at = text.indexOf(`private ${name}(`);
  if (at < 0) at = text.indexOf(`private async ${name}(`);
  if (at < 0) return '';
  const open = text.indexOf('{', at);
  if (open < 0) return '';
  return text.slice(open, matchBrace(text, open) + 1);
}

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

function countOf(text, needle) {
  return text.split(needle).length - 1;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function judge(texts) {
  const problems = [];
  const shared = texts[SHARED];
  const pane = texts[PANE];

  // 0. 共享键盘判据完整（复用同一 keyDown/Escape/修饰键/单次关闭语义）。
  if (typeof shared !== 'string') {
    problems.push(`✗ 共享键盘判据缺失：${SHARED}`);
  } else {
    const plain = shared.slice(shared.indexOf('export function desktopDialogPlainEscape'), shared.indexOf('export function desktopDialogEscapeClose'));
    const closeFn = shared.slice(shared.indexOf('export function desktopDialogEscapeClose'));
    if (!plain.includes('event.type !== KeyType.Down') || !plain.includes('event.keyCode !== KeyCode.KEYCODE_ESCAPE')) {
      problems.push('✗ DesktopDialogKeyboard：plainEscape 须限定 KeyType.Down + KEYCODE_ESCAPE');
    }
    if (!plain.includes('event.metaKey === 1')) problems.push('✗ DesktopDialogKeyboard：plainEscape 缺少 Meta 守卫');
    for (const mod of ['Ctrl', 'Alt', 'Shift']) {
      if (!plain.includes(`getModifierKeyState?.('${mod}')`) && !plain.includes(`getModifierKeyState?.(['${mod}'])`)) {
        problems.push(`✗ DesktopDialogKeyboard：plainEscape 缺少 ${mod} 修饰键守卫`);
      }
    }
    if (!closeFn.includes('event.stopPropagation();')) problems.push('✗ DesktopDialogKeyboard：escapeClose 缺少 stopPropagation');
    if (countOf(closeFn, 'close();') !== 1) problems.push('✗ DesktopDialogKeyboard：escapeClose 只能调用一次 close()');
    if (!closeFn.includes('return true;')) problems.push('✗ DesktopDialogKeyboard：escapeClose 命中后须返回 true');
  }

  if (typeof pane !== 'string') {
    problems.push(`✗ 文件缺失：${PANE}`);
    return problems;
  }

  // 1. 引入共享判据。
  if (countOf(pane, "import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';") !== 1) {
    problems.push('✗ terminalLink：未引入共享键盘判据 DesktopDialogKeyboard（或重复引入）');
  }

  // 2. TerminalLinkDialog Builder：角色、标题无障碍名、根节点 Escape 接线。
  const builder = sliceBetween(pane, '@Builder\n  private TerminalLinkDialog(request: TerminalLinkPress)', 'private terminalLinkEscape(');
  const dialogSlice = builder || sliceBetween(pane, "private TerminalLinkDialog(request: TerminalLinkPress)", 'private terminalLinkEscape(');
  if (!dialogSlice) {
    problems.push('✗ terminalLink：找不到 TerminalLinkDialog Builder');
  } else {
    if (!dialogSlice.includes(".key('desktopTerminalLinkConfirmDialog')")) {
      problems.push('✗ terminalLink：找不到弹层根节点 desktopTerminalLinkConfirmDialog');
    }
    if (countOf(pane, '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)') !== 1) {
      problems.push('✗ terminalLink：根节点 ALERT_DIALOG 角色须 1 处');
    }
    if (pane.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)')) {
      problems.push('✗ terminalLink：不应使用 DIALOG（终端链接确认属于危险确认 ALERT_DIALOG）');
    }
    const rootPattern = new RegExp(
      `\\.accessibilityRole\\(AccessibilityRoleType\\.ALERT_DIALOG\\)\\s*\\n\\s*` +
      `\\.accessibilityText\\(\\$r\\('app\\.string\\.desktop_terminal_link_title'\\)\\)\\s*\\n\\s*` +
      `\\.focusable\\(true\\)\\.onKeyEvent\\(\\(event: KeyEvent\\): boolean => this\\.terminalLinkEscape\\(event, request\\)\\)`
    );
    if (!rootPattern.test(dialogSlice)) {
      problems.push('✗ terminalLink：根节点须按序带 ALERT_DIALOG、accessibilityText(desktop_terminal_link_title 标题)、focusable(true)+onKeyEvent(terminalLinkEscape(event, request)) Escape 接线');
    }
    const frame = dialogSlice.slice(Math.max(0, dialogSlice.indexOf('desktopTerminalLinkConfirmDialog') - 200));
    if (countOf(frame, '.onKeyEvent(') !== 1) {
      problems.push(`✗ terminalLink：弹层内 onKeyEvent 出现 ${countOf(frame, '.onKeyEvent(')} 处，期望 1 处（不得重复接线或改到按钮上重复关闭）`);
    }
    if (countOf(frame, 'this.terminalLinkEscape(') !== 1) {
      problems.push(`✗ terminalLink：终端的 terminalLinkEscape 接线须 1 处，实际 ${countOf(frame, 'this.terminalLinkEscape(')} 处`);
    }
    if (frame.includes('.onKeyPreIme(')) {
      problems.push('✗ terminalLink：弹层根节点须用 onKeyEvent 处理物理 Escape，不得用 onKeyPreIme');
    }
    for (const needle of [
      "Text($r('app.string.desktop_terminal_link_title'))",
      ".key('desktopTerminalLinkHost')",
      ".key('desktopTerminalLinkTarget')",
    ]) {
      if (!dialogSlice.includes(needle)) problems.push(`✗ terminalLink：原弹层内容回退（${needle}）`);
    }
    // 取消钮（关闭等价）：默认焦点、关闭回调与显式无障碍名。
    const cancel = sliceBetween(dialogSlice, "Button($r('app.string.desktop_terminal_link_cancel')", "Button($r('app.string.desktop_terminal_link_open')");
    if (!cancel) {
      problems.push('✗ terminalLink：找不到取消钮');
    } else {
      for (const needle of [
        ".key('desktopTerminalLinkCancel').height(36).borderRadius(Radius.S).defaultFocus(true)",
        ".accessibilityText($r('app.string.desktop_terminal_link_cancel'))",
        ".onClick((): void => { this.dismissTerminalLink(); })",
        '.hoverEffect(HoverEffect.Auto)',
      ]) {
        if (!cancel.includes(needle)) {
          problems.push(`✗ terminalLink：取消钮默认焦点/关闭钮无障碍名/原关闭回调回退（${needle}）`);
        }
      }
      if (/confirmTerminalLink|requestTerminalLink|openExternalUrl/.test(cancel)) {
        problems.push('✗ terminalLink：取消钮不得触发打开链接/请求弹层');
      }
    }
    // 打开钮：仍走确认动作，不得被改成关闭/复制。
    const open = dialogSlice.slice(dialogSlice.indexOf("Button($r('app.string.desktop_terminal_link_open')"));
    if (!open) {
      problems.push('✗ terminalLink：找不到打开钮');
    } else {
      for (const needle of [
        ".key('desktopTerminalLinkOpen').height(36).borderRadius(Radius.S)",
        ".onClick((): void => { this.confirmTerminalLink(request); })",
      ]) {
        if (!open.includes(needle)) problems.push(`✗ terminalLink：打开钮原确认回调回退（${needle}）`);
      }
    }
  }

  // 3. terminalLinkEscape：单次共享判据、归属守卫、只关闭不确认/不复制/不直接关句柄。
  const escape = methodBody(pane, 'terminalLinkEscape');
  if (!escape) {
    problems.push('✗ terminalLink：缺少 terminalLinkEscape 方法');
  } else {
    if (countOf(escape, 'desktopDialogEscapeClose(') !== 1) {
      problems.push('✗ terminalLink：terminalLinkEscape 必须只调用一次 desktopDialogEscapeClose');
    }
    if (!escape.includes('desktopDialogEscapeClose(event,')) {
      problems.push('✗ terminalLink：terminalLinkEscape 须把物理按键 event 交给共享判据');
    }
    const guardAt = escape.indexOf('if (this.linkDialog !== request) { return; }');
    const dismissAt = escape.indexOf('this.dismissTerminalLink();');
    if (guardAt < 0) {
      problems.push('✗ terminalLink：Escape 缺少 linkDialog 归属守卫（已确认/已切换弹层时不得关闭新弹层）');
    }
    if (dismissAt < 0) {
      problems.push('✗ terminalLink：Escape 缺少 dismissTerminalLink 关闭回调');
    }
    if (guardAt >= 0 && dismissAt >= 0 && guardAt > dismissAt) {
      problems.push('✗ terminalLink：linkDialog 归属守卫必须在 dismissTerminalLink 之前');
    }
    if (/confirmTerminalLink|requestTerminalLink|openExternalUrl|dismissCloseDialog|closeCustomDialog|linkDialog = undefined|linkDialogId|pasteboard|copy|selection/.test(escape)) {
      problems.push('✗ terminalLink：Escape 不得触发打开链接/复制/选区/直接关闭句柄或跳过归属守卫');
    }
    if (countOf(escape, 'this.dismissTerminalLink();') !== 1) {
      problems.push('✗ terminalLink：Escape 关闭只能触发一次 dismissTerminalLink');
    }
  }

  // 4. dismissTerminalLink / confirmTerminalLink 既有守卫与顺序。
  const dismiss = methodBody(pane, 'dismissTerminalLink');
  if (!dismiss) {
    problems.push('✗ terminalLink：缺少 dismissTerminalLink 方法');
  } else {
    for (const needle of [
      'const id = this.linkDialogId;',
      'this.linkDialog = undefined;',
      'this.linkDialogId = -1;',
      'if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }',
    ]) {
      if (!dismiss.includes(needle)) problems.push(`✗ terminalLink：dismissTerminalLink 状态/句柄关闭回退（${needle}）`);
    }
    if (/confirmTerminalLink|openExternalUrl|pasteboard|copy/.test(dismiss)) {
      problems.push('✗ terminalLink：dismissTerminalLink 不得触发打开链接/复制');
    }
  }
  const confirm = methodBody(pane, 'confirmTerminalLink');
  if (!confirm) {
    problems.push('✗ terminalLink：缺少 confirmTerminalLink 方法');
  } else {
    const guardAt = confirm.indexOf('if (this.linkDialog !== request) { return; }');
    const dismissAt = confirm.indexOf('this.dismissTerminalLink();');
    const openAt = confirm.indexOf('openExternalUrl(href)');
    if (guardAt < 0) problems.push('✗ terminalLink：confirmTerminalLink 缺少 linkDialog 确认归属守卫');
    if (dismissAt < 0 || openAt < 0 || dismissAt > openAt) {
      problems.push('✗ terminalLink：confirmTerminalLink 须先 dismissTerminalLink 再 openExternalUrl');
    }
    if (!confirm.includes("showToast({ message: $r('app.string.desktop_terminal_link_failed') })")) {
      problems.push('✗ terminalLink：confirmTerminalLink 失败提示回退');
    }
    if (/pasteboard|copy/.test(confirm)) {
      problems.push('✗ terminalLink：confirmTerminalLink 不得触发复制');
    }
  }

  // 5. openCustomDialog 选项与材料/布局/自动关闭行为保持。
  const request = methodBody(pane, 'requestTerminalLink');
  if (!request) {
    problems.push('✗ terminalLink：缺少 requestTerminalLink 方法');
  } else {
    for (const needle of [
      'const material = dialogMaterial();',
      'builder: (): void => { this.TerminalLinkDialog(request); }',
      'width: this.dialogWidth(440), alignment: DialogAlignment.Center, cornerRadius: 28, isModal: true, autoCancel: true',
      "systemMaterial: material, backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined",
      'onDidDisappear: (): void => {',
      'if (this.linkDialog === request) { this.linkDialog = undefined; this.linkDialogId = -1; }',
      'if (this.linkDialog === request && this.linkOwnerCurrent(request)) { this.linkDialogId = id; }',
    ]) {
      if (!request.includes(needle)) problems.push(`✗ terminalLink：openCustomDialog 选项/材料/句柄归属回退（${needle}）`);
    }
    if (!request.includes('openCustomDialog(') || !request.includes('closeCustomDialog(id)')) {
      problems.push('✗ terminalLink：requestTerminalLink 的打开/超时关闭句柄流程回退');
    }
  }

  // 6. 保留任务 15 的行级脏检查性能优化（行为等价：逐字段比较、不重建签名字符串）。
  if (!pane.includes('function terminalRowMatches(previous: TerminalCellPaint[] | undefined, cells: TerminalCellPaint[]): boolean')) {
    problems.push('✗ terminalLink：任务 15 的行级脏检查 terminalRowMatches 被回退/删除');
  }
  if (pane.includes('terminalRowSignature')) {
    problems.push('✗ terminalLink：不得回退到任务 15 之前的 terminalRowSignature 字符串拼接');
  }
  for (const needle of [
    'private paintedCells: TerminalCellPaint[][] = [];',
    'const cells = frame.rows[row];',
    'if (!full && terminalRowMatches(this.paintedCells[row], cells)) {',
    'this.paintedCells = painted;',
  ]) {
    if (!pane.includes(needle)) problems.push(`✗ terminalLink：任务 15 的 paintedCells 行级脏检查回退（${needle}）`);
  }

  return problems;
}

function load() {
  const out = {};
  for (const rel of [SHARED, PANE]) {
    const abs = join(ROOT, rel);
    out[rel] = existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : undefined;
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
  console.log('PASS dialog-escape-4（TerminalLinkDialog：ALERT_DIALOG/标题/关闭钮无障碍名、根节点无修饰 Escape、归属守卫、不触发打开链接/复制，保留任务 15 优化）');

  if (process.argv.includes('--self-test')) {
    const rep = (file, from, to, all = false) => (allTexts) => ({
      ...allTexts,
      [file]: all ? allTexts[file].split(from).join(to) : allTexts[file].replace(from, to),
    });
    const rootWire = '      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))\n';
    const mutations = [
      [SHARED, rep(SHARED, 'event.stopPropagation();', ''), /stopPropagation/],
      [SHARED, rep(SHARED, 'close();\n  return true;', 'close(); close();\n  return true;'), /只能调用一次 close/],
      [SHARED, rep(SHARED, 'event.metaKey === 1', 'false'), /Meta/],
      [SHARED, rep(SHARED, "getModifierKeyState?.(['Shift']) !== true", 'true'), /Shift/],
      [PANE, rep(PANE, "import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n", ''), /未引入共享键盘判据/],
      [PANE, rep(PANE, 'AccessibilityRoleType.ALERT_DIALOG', 'AccessibilityRoleType.DIALOG'), /ALERT_DIALOG/],
      [PANE, rep(PANE, "      .accessibilityText($r('app.string.desktop_terminal_link_title'))\n", ''), /根节点须按序/],
      [PANE, rep(PANE, rootWire, ''), /根节点须按序|接线/],
      [PANE, rep(PANE, rootWire, '      .focusable(true).onKeyPreIme((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))\n'), /根节点须按序|onKeyPreIme/],
      [PANE, rep(PANE, 'this.terminalLinkEscape(event, request)', 'this.terminalLinkEscape(event)'), /根节点须按序/],
      [PANE, rep(PANE, ".accessibilityText($r('app.string.desktop_terminal_link_cancel'))\n", ''), /关闭钮无障碍名/],
      [PANE, rep(PANE, '.borderRadius(Radius.S).defaultFocus(true)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityText($r(\'app.string.desktop_terminal_link_cancel\'))', '.borderRadius(Radius.S)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityText($r(\'app.string.desktop_terminal_link_cancel\'))'), /默认焦点/],
      [PANE, rep(PANE, ".onClick((): void => { this.dismissTerminalLink(); }).hoverEffect(HoverEffect.Auto)", ".onClick((): void => { this.confirmTerminalLink(request); }).hoverEffect(HoverEffect.Auto)"), /原关闭回调|不得触发/],
      [PANE, rep(PANE, ".key('desktopTerminalLinkOpen').height(36).borderRadius(Radius.S)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.confirmTerminalLink(request); })", ".key('desktopTerminalLinkOpen').height(36).borderRadius(Radius.S)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .onClick((): void => { this.dismissTerminalLink(); })"), /打开钮原确认回调/],
      [PANE, rep(PANE, "      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))\n", "      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))\n      .onKeyEvent((event: KeyEvent): boolean => this.terminalLinkEscape(event, request))\n"), /onKeyEvent 出现/],
      [PANE, rep(PANE, '      if (this.linkDialog !== request) { return; }\n', ''), /归属守卫/],
      [PANE, rep(PANE, '      if (this.linkDialog !== request) { return; }\n      this.dismissTerminalLink();', '      this.dismissTerminalLink();\n      if (this.linkDialog !== request) { return; }'), /必须在 dismissTerminalLink 之前/],
      [PANE, rep(PANE, '      this.dismissTerminalLink();\n    });\n  }', '      this.confirmTerminalLink(request);\n    });\n  }'), /不得触发|缺少 dismissTerminalLink/],
      [PANE, rep(PANE, '      this.dismissTerminalLink();\n    });\n  }', '      this.closeCustomDialog();\n      this.dismissTerminalLink();\n    });\n  }'), /不得触发/],
      [PANE, rep(PANE, '    return desktopDialogEscapeClose(event, (): void => {\n      if (this.linkDialog !== request) { return; }', '    return desktopDialogEscapeClose(event, (): void => {\n      desktopDialogEscapeClose(event, (): void => {});\n      if (this.linkDialog !== request) { return; }'), /只调用一次 desktopDialogEscapeClose/],
      [PANE, rep(PANE, '    return desktopDialogEscapeClose(event, (): void => {', '    return desktopDialogEscapeClose(event, (): void => {\n      this.linkDialog = undefined;'), /不得触发/],
      [PANE, rep(PANE, '  private dismissTerminalLink(): void {\n    const id = this.linkDialogId;\n    this.linkDialog = undefined;', '  private dismissTerminalLink(): void {\n    const id = this.linkDialogId;'), /dismissTerminalLink 状态/],
      [PANE, rep(PANE, "    this.linkDialogId = -1;\n    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }\n  }\n\n  private async confirmTerminalLink", "    this.linkDialogId = -1;\n  }\n\n  private async confirmTerminalLink"), /句柄关闭回退/],
      [PANE, rep(PANE, '    this.dismissTerminalLink();\n    if (!current) { return; }\n    const href = request.target.href;\n    const opened = await openExternalUrl(href);', '    const href = request.target.href;\n    const opened = await openExternalUrl(href);\n    this.dismissTerminalLink();\n    if (!current) { return; }'), /先 dismissTerminalLink 再 openExternalUrl/],
      [PANE, rep(PANE, "      const material = dialogMaterial();\n      const id = await prompt.openCustomDialog({ builder: (): void => { this.TerminalLinkDialog(request); },", "      const id = await prompt.openCustomDialog({ builder: (): void => { this.TerminalLinkDialog(request); },"), /材料/],
      [PANE, rep(PANE, 'systemMaterial: material, backgroundColor: material === undefined', 'backgroundColor: material === undefined', true), /openCustomDialog 选项\/材料/],
      [PANE, rep(PANE, 'width: this.dialogWidth(440), alignment: DialogAlignment.Center, cornerRadius: 28, isModal: true, autoCancel: true', 'width: this.dialogWidth(440), alignment: DialogAlignment.Center, cornerRadius: 24, isModal: true, autoCancel: true'), /openCustomDialog 选项/],
      [PANE, rep(PANE, 'width: this.dialogWidth(440), alignment: DialogAlignment.Center, cornerRadius: 28, isModal: true, autoCancel: true', 'width: this.dialogWidth(440), alignment: DialogAlignment.Center, cornerRadius: 28, isModal: true, autoCancel: false'), /openCustomDialog 选项/],
      [PANE, rep(PANE, 'builder: (): void => { this.TerminalLinkDialog(request); }', 'builder: (): void => { this.CloseTerminalDialog(row, client); }'), /openCustomDialog 选项/],
      [PANE, rep(PANE, 'function terminalRowMatches(previous: TerminalCellPaint[] | undefined, cells: TerminalCellPaint[]): boolean', 'function terminalRowSignature(previous: TerminalCellPaint[] | undefined, cells: TerminalCellPaint[]): boolean'), /terminalRowMatches|terminalRowSignature/],
      [PANE, rep(PANE, 'if (!full && terminalRowMatches(this.paintedCells[row], cells)) {', 'if (!full && this.paintedCells[row] === cells) {'), /paintedCells/],
      [PANE, rep(PANE, '    this.paintedCells = painted;\n', ''), /paintedCells/],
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