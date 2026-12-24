#!/usr/bin/env node
/**
 * 门禁：剩余设置 / 预设 / 日程 / 额度 / 引导弹层的物理键盘 Escape 关闭（2026-12-17 第 6 轮任务 10）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *   - `dsh-client-ui-primitives/src/client/useModalLayer.ts:73-80`：仅无修饰 Escape keyDown 触发当前弹层
 *     `onClose`，Ctrl/Alt/Meta/Shift 不触发，重复按键不重复调用。
 *   - `dsh-client-ui-primitives/src/client/RiskConfirmation.tsx:44-46`：`Modal onClose={onCancel}`；
 *     权限风险确认 Esc=取消关闭（不触发确认/写入），checkbox 是 `data-modal-autofocus` 首焦点。
 *   - `dsh-client-ui-agent-preset/src/client/PresetGuideDialog.tsx:104-110`：`onKeyDownCapture` 的 Escape
 *     只关闭引导层；左右键仍由页签切换。
 *   - `dsh-client-ui-settings-account/src/client/AccountQuotaNotice.tsx:42-47`：额度 Modal `onClose={dismiss}`；
 *     `quotaToast` 是对应 `Toast`（非模态无 Escape）。
 *   - `dsh-client-ui-settings-account/src/client/OnboardingConfirmation.tsx:23-34`：`Modal onClose={onClose}`
 *     仅关闭确认层，不继续/跳过引导。
 *   - `dsh-client-ui-schedule/src/client/TaskDetail.tsx:463-469` 删除确认 `onClose={dismissConfirm}`；
 *     `TaskManagerPage.tsx:253,392-415` 清理确认 `closeClearConfirm` 在 `clearing` 时不关闭。
 *
 * 判据：
 *   1. 5 个文件都复用 `DesktopDialogKeyboard.ets` 的无修饰 Escape 判据（不重复 stopPropagation/close）。
 *   2. 根节点 `.focusable(true).onKeyEvent(...)` 接到各自 dialogEscape；权限勾选框单独接线覆盖 checkbox 聚焦态。
 *   3. 关闭回调与各自原关闭钮一致，不触发确认/提交/继续/跳过/删除；清理确认在 busy 时不关闭且消费事件。
 *   4. 保留既有关闭钮回调、焦点环、dialogMaterial()/systemMaterial、角色与引导页 focusable 切换。
 *
 * 用法：
 *   node tools/check-dialog-escape-2.mjs
 *   node tools/check-dialog-escape-2.mjs --self-test
 *
 * 退出码：0 通过；1 判定红；3 自检变异体没判红（门禁没牙）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'entry/src/main/ets/desktop/';
const SHARED = `${DIR}DesktopDialogKeyboard.ets`;

const FILES = {
  permission: DIR + 'DesktopPermissionDefault.ets',
  guide: DIR + 'DesktopPresetGuide.ets',
  quota: DIR + 'DesktopQuotaNotice.ets',
  onboarding: DIR + 'DesktopAccountOnboardingLayer.ets',
  schedule: DIR + 'DesktopSchedulePane.ets',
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

function methodBody(text, name) {
  const at = text.indexOf(`private ${name}(`);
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

export function judge(texts) {
  const problems = [];
  const rootWire = '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))';

  // 0. 共享键盘判据。
  const shared = texts[SHARED];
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

  for (const [key, rel] of Object.entries(FILES)) {
    const text = texts[rel];
    if (typeof text !== 'string') {
      problems.push(`✗ 文件缺失：${rel}`);
    } else if (!text.includes("from './DesktopDialogKeyboard'")) {
      problems.push(`✗ ${key}：未引入共享键盘判据 DesktopDialogKeyboard`);
    }
  }

  // 1. 权限默认档：全权限风险确认（根节点 + checkbox，Escape=关闭不确认）。
  {
    const t = texts[FILES.permission];
    if (typeof t === 'string') {
      if (countOf(t, rootWire) !== 1) {
        problems.push('✗ permission：根节点 focusable(true)+onKeyEvent 接线须 1 处且走 dialogEscape');
      }
      const wire = '.onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))';
      if (countOf(t, wire) !== 2) {
        problems.push('✗ permission：Escape 接线须 2 处（根节点 + checkbox 聚焦态）');
      }
      if (countOf(t, '.onKeyEvent(') !== 2) {
        problems.push(`✗ permission：onKeyEvent 出现 ${countOf(t, '.onKeyEvent(')} 处，期望 2 处（不得重复接线关闭两次）`);
      }
      if (countOf(t, 'stopPropagation') !== 0) {
        problems.push('✗ permission：不得保留本地 stopPropagation（关闭应由共享 desktopDialogEscapeClose 统一消费）');
      }
      const checkbox = sliceBetween(t, "Checkbox({ name: 'desktop-default-permission'", "Text($r('app.string.desktop_default_permission_confirm_ack')).fontSize");
      if (!checkbox || !checkbox.includes(wire)) {
        problems.push('✗ permission：checkbox 缺少 Escape 接线（勾选框聚焦时不能一次 Escape 关闭）');
      }
      if (!checkbox.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)')) {
        problems.push('✗ permission：checkbox 焦点环回退');
      }
      if (!checkbox.includes('.onChange((checked: boolean): void => { this.acknowledged = checked; })')) {
        problems.push('✗ permission：checkbox onChange 写回回退');
      }
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ permission：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ permission：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('event.keyCode !== KeyCode.KEYCODE_ESCAPE')) {
          problems.push('✗ permission：dialogEscape 缺少 KEYCODE_ESCAPE 判据');
        }
        if (!body.includes('if (this.confirming) { this.closeConfirmation(); }')) {
          problems.push('✗ permission：dialogEscape 缺少 confirming 守卫与 closeConfirmation 关闭回调');
        }
        if (/confirmFullAccess|onSelect|acknowledged\s*=/.test(body)) {
          problems.push('✗ permission：dialogEscape 不得触发确认/勾选写回（只允许关闭）');
        }
      }
      if (!t.includes('.onClick((): void => { this.closeConfirmation(); })')) {
        problems.push('✗ permission：关闭钮/取消钮 closeConfirmation 回退');
      }
      if (countOf(t, 'this.dialogId = -1;') < 2) {
        problems.push('✗ permission：closeConfirmation/onDidDisappear 须把 dialogId 归零（防重复关闭）');
      }
      if (!t.includes('const material = dialogMaterial();') || !t.includes('systemMaterial: material')) {
        problems.push('✗ permission：dialogMaterial()/systemMaterial 回退');
      }
    }
  }

  // 2. 预设引导：根节点接线，页签左右键不受影响。
  {
    const t = texts[FILES.guide];
    if (typeof t === 'string') {
      if (countOf(t, rootWire) !== 1) {
        problems.push('✗ guide：根节点 focusable(true)+onKeyEvent 接线须 1 处且走 dialogEscape');
      }
      if (countOf(t, '.onKeyEvent(') !== 2) {
        problems.push(`✗ guide：onKeyEvent 出现 ${countOf(t, '.onKeyEvent(')} 处，期望 2 处（根节点 + 页签左右键）`);
      }
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ guide：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ guide：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('event.keyCode !== KeyCode.KEYCODE_ESCAPE')) {
          problems.push('✗ guide：dialogEscape 缺少 KEYCODE_ESCAPE 判据');
        }
        if (!body.includes('this.onClose()')) {
          problems.push('✗ guide：dialogEscape 缺少 onClose 关闭回调');
        }
        if (/showingUsage\s*=|requestFocus/.test(body)) {
          problems.push('✗ guide：dialogEscape 不得切换页签或抢焦点');
        }
      }
      if (!t.includes('.onClick(this.onClose)')) {
        problems.push('✗ guide：关闭钮 onClick(this.onClose) 回退');
      }
      if (!t.includes('event.keyCode !== KeyCode.KEYCODE_DPAD_LEFT') || !t.includes('requestFocus(this.tabKey(!usage))')) {
        problems.push('✗ guide：页签左右键切换/焦点移交回退');
      }
      if (!t.includes('.focusable(!this.showingUsage)') || !t.includes('.focusable(this.showingUsage)')) {
        problems.push('✗ guide：隐藏页 focusable 切换回退');
      }
    }
  }

  // 3. 额度弹窗（非 Toast）：根节点接线，Escape=onDismiss。
  {
    const t = texts[FILES.quota];
    if (typeof t === 'string') {
      const splitAt = t.indexOf('export struct DesktopAccountQuotaDialog');
      const toast = splitAt < 0 ? '' : t.slice(0, splitAt);
      const dialog = splitAt < 0 ? '' : t.slice(splitAt);
      if (splitAt < 0) problems.push('✗ quota：找不到 DesktopAccountQuotaDialog');
      if (/onKeyEvent|dialogEscape|KEYCODE_ESCAPE/.test(toast)) {
        problems.push('✗ quota：Toast 是非模态提示，不得接入 Escape/onKeyEvent');
      }
      if (countOf(dialog, rootWire) !== 1) {
        problems.push('✗ quota：额度弹窗根节点 focusable(true)+onKeyEvent 接线须 1 处且走 dialogEscape');
      }
      if (countOf(t, '.onKeyEvent(') !== 1) {
        problems.push(`✗ quota：onKeyEvent 出现 ${countOf(t, '.onKeyEvent(')} 处，期望 1 处（不得重复接线关闭两次）`);
      }
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ quota：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ quota：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('this.onDismiss()')) {
          problems.push('✗ quota：dialogEscape 缺少 onDismiss 关闭回调');
        }
        if (/onTopUp|topUp/.test(body)) {
          problems.push('✗ quota：dialogEscape 不得触发充值/onTopUp');
        }
      }
      if (!t.includes('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)')) {
        problems.push('✗ quota：ALERT_DIALOG 语义回退');
      }
      if (countOf(t, '.onClick(this.onDismiss)') < 2) {
        problems.push('✗ quota：关闭钮/取消钮 onClick(this.onDismiss) 回退');
      }
    }
  }

  // 4. 账号引导确认弹层：只接 Confirmation，不接不可关闭的 FullOnboarding。
  {
    const t = texts[FILES.onboarding];
    if (typeof t === 'string') {
      if (countOf(t, rootWire) !== 1) {
        problems.push('✗ onboarding：确认弹层根节点 focusable(true)+onKeyEvent 接线须 1 处且走 dialogEscape');
      }
      if (countOf(t, '.onKeyEvent(') !== 1) {
        problems.push(`✗ onboarding：onKeyEvent 出现 ${countOf(t, '.onKeyEvent(')} 处，期望 1 处（不得重复接线关闭两次）`);
      }
      const confirm = sliceBetween(t, 'private Confirmation(kind: OnboardingConfirmation)', 'private dialogEscape(');
      if (!confirm || !confirm.includes(rootWire)) {
        problems.push('✗ onboarding：Confirmation 根节点缺少 Escape 接线');
      }
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ onboarding：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ onboarding：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('this.closeConfirmation()')) {
          problems.push('✗ onboarding：dialogEscape 缺少 closeConfirmation 关闭回调');
        }
        if (/controller\?\.(next|skip)|onTopUp|topUpUrl/.test(body)) {
          problems.push('✗ onboarding：dialogEscape 不得继续/跳过引导或打开充值');
        }
      }
      if (!t.includes('.onClick((): void => { this.closeConfirmation(); })')) {
        problems.push('✗ onboarding：确认关闭钮 closeConfirmation 回退');
      }
      if (!t.includes('this.confirmationEpoch++;') || !t.includes('this.confirmationId = -1;')) {
        problems.push('✗ onboarding：closeConfirmation 须递增 epoch 并归零 confirmationId（防重复关闭）');
      }
      if (countOf(t, '.onKeyPreIme((event: KeyEvent): boolean => { event.stopPropagation(); return true; })') !== 1) {
        problems.push('✗ onboarding：预览加载阻断层的 onKeyPreIme 守卫回退');
      }
    }
  }

  // 5. 日程删除/清理确认：根节点接线；清理在 busy 时不关闭（仍消费 Escape）。
  {
    const t = texts[FILES.schedule];
    if (typeof t === 'string') {
      const wire = '.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.deleteDialogEscape(event, row))';
      if (countOf(t, wire) !== 1) {
        problems.push('✗ schedule：确认弹窗根节点 focusable(true)+onKeyEvent 接线须 1 处且走 deleteDialogEscape');
      }
      // R19：新建 split 右箭头的 DPAD_DOWN 打开菜单是独立键盘处理，不计入 Escape 关闭接线。
      const createMenuKey = '.onKeyEvent((event: KeyEvent): boolean => {\n          if (event.type !== KeyType.Down) { return false; }\n          if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {\n            this.createMenuOpen = true;\n            return true;\n          }\n          return false;\n        })';
      if (countOf(t, '.onKeyEvent(') !== 2 || countOf(t, createMenuKey) !== 1) {
        problems.push(`✗ schedule：onKeyEvent 出现 ${countOf(t, '.onKeyEvent(')} 处，期望 2 处（1 处确认弹窗 Escape + 1 处新建菜单 DPAD_DOWN），不得重复接线关闭两次`);
      }
      const dialog = sliceBetween(t, 'private DeleteDialog(row?: Object)', 'private dialogWidth(');
      if (!dialog || !dialog.includes(wire)) {
        problems.push('✗ schedule：DeleteDialog 根节点缺少 Escape 接线');
      }
      const body = methodBody(t, 'deleteDialogEscape');
      if (!body) {
        problems.push('✗ schedule：缺少 deleteDialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ schedule：deleteDialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('if (row === undefined && this.busy) { return; }')) {
          problems.push('✗ schedule：清理确认 Escape 缺少 busy 守卫（清理在途不得关闭）');
        }
        if (!body.includes('this.closeConfirm();')) {
          problems.push('✗ schedule：deleteDialogEscape 缺少 closeConfirm 关闭回调');
        }
        if (/deleteConfirmed|closeCustomDialog|schedule\/delete/.test(body)) {
          problems.push('✗ schedule：deleteDialogEscape 不得直接触发删除/数据变更');
        }
        if (body.indexOf('this.busy') > body.indexOf('this.closeConfirm()')) {
          problems.push('✗ schedule：busy 守卫必须在 closeConfirm 之前');
        }
      }
      const closeBody = methodBody(t, 'closeConfirm');
      if (!closeBody || closeBody.indexOf('this.confirmId = -1;') < 0 ||
        closeBody.indexOf('this.confirmId = -1;') > closeBody.indexOf('closeCustomDialog')) {
        problems.push('✗ schedule：closeConfirm 须先归零 confirmId 再 closeCustomDialog（防重复关闭）');
      }
      if (!t.includes('.onClick((): void => { this.closeConfirm(); })')) {
        problems.push('✗ schedule：确认弹窗关闭钮 closeConfirm 回退');
      }
      if (!t.includes('const material = dialogMaterial();') || !t.includes('systemMaterial: material')) {
        problems.push('✗ schedule：dialogMaterial()/systemMaterial 回退');
      }
    }
  }

  return problems;
}

function load() {
  const out = {};
  for (const rel of [SHARED, ...Object.values(FILES)]) {
    const abs = join(ROOT, rel);
    out[rel] = existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : undefined;
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const source = {};
  for (const rel of [SHARED, ...Object.values(FILES)]) source[rel] = texts[rel];
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS dialog-escape-2（5 个弹层：根节点/checkbox 接线、IME 前守卫、忙碌守卫、关闭不重复、不触发提交）');

  if (process.argv.includes('--self-test')) {
    const rep = (file, from, to, all = false) => (allTexts) => ({
      ...allTexts,
      [file]: all ? allTexts[file].split(from).join(to) : allTexts[file].replace(from, to),
    });
    const mutations = [
      [SHARED, rep(SHARED, 'event.stopPropagation();', ''), /stopPropagation/],
      [SHARED, rep(SHARED, 'close();\n  return true;', 'close(); close();\n  return true;'), /只能调用一次 close/],
      [SHARED, rep(SHARED, "getModifierKeyState?.(['Shift']) !== true", 'true'), /Shift/],
      [FILES.permission, rep(FILES.permission, `import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n`, ''), /未引入共享键盘判据/],
      [FILES.permission, rep(FILES.permission, '\n      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))', ''), /根节点 focusable/],
      [FILES.permission, rep(FILES.permission, '            .onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))\n', ''), /checkbox 缺少 Escape 接线/],
      [FILES.permission, rep(FILES.permission, 'desktopDialogEscapeClose(event, (): void => {\n      if (this.confirming) { this.closeConfirmation(); }', 'desktopDialogEscapeClose(event, (): void => {\n      this.closeConfirmation();'), /confirming 守卫/],
      [FILES.permission, rep(FILES.permission, 'desktopDialogEscapeClose(event, (): void => {\n      if (this.confirming) { this.closeConfirmation(); }', 'desktopDialogEscapeClose(event, (): void => {\n      this.confirmFullAccess();'), /closeConfirmation 关闭回调|不得触发确认/],
      [FILES.permission, rep(FILES.permission, '.onClick((): void => { this.closeConfirmation(); })', '.onClick((): void => { this.confirmFullAccess(); })', true), /closeConfirmation 回退/],
      [FILES.guide, rep(FILES.guide, `import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n`, ''), /未引入共享键盘判据/],
      [FILES.guide, rep(FILES.guide, '\n      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))', ''), /根节点 focusable/],
      [FILES.guide, rep(FILES.guide, 'return desktopDialogEscapeClose(event, (): void => { this.onClose(); });', 'return desktopDialogEscapeClose(event, (): void => { this.showingUsage = !this.showingUsage; });'), /onClose 关闭回调|不得切换页签/],
      [FILES.guide, rep(FILES.guide, '.onClick(this.onClose)', '.onClick((): void => { this.showingUsage = !this.showingUsage; })'), /onClick\(this\.onClose\) 回退/],
      [FILES.quota, rep(FILES.quota, `import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n`, ''), /未引入共享键盘判据/],
      [FILES.quota, rep(FILES.quota, '\n      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))', ''), /根节点 focusable/],
      [FILES.quota, rep(FILES.quota, 'desktopDialogEscapeClose(event, (): void => { this.onDismiss(); })', 'desktopDialogEscapeClose(event, (): void => { this.onTopUp(); })'), /onDismiss 关闭回调|不得触发充值/],
      [FILES.quota, rep(FILES.quota, '.hitTestBehavior(HitTestMode.None)', '.hitTestBehavior(HitTestMode.None).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'), /Toast 是非模态/],
      [FILES.onboarding, rep(FILES.onboarding, `import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n`, ''), /未引入共享键盘判据/],
      [FILES.onboarding, rep(FILES.onboarding, '\n      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))', ''), /根节点 focusable/],
      [FILES.onboarding, rep(FILES.onboarding, 'desktopDialogEscapeClose(event, (): void => { this.closeConfirmation(); })', 'desktopDialogEscapeClose(event, (): void => { this.controller?.next(); })'), /closeConfirmation 关闭回调|不得继续/],
      [FILES.onboarding, rep(FILES.onboarding, 'event.stopPropagation(); return true;', 'return true;'), /onKeyPreIme 守卫回退/],
      [FILES.schedule, rep(FILES.schedule, `import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n`, ''), /未引入共享键盘判据/],
      [FILES.schedule, rep(FILES.schedule, '\n      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.deleteDialogEscape(event, row))', ''), /根节点 focusable/],
      [FILES.schedule, rep(FILES.schedule, 'this.deleteDialogEscape(event, row))', 'this.deleteDialogEscape(event, row)).onKeyEvent((event: KeyEvent): boolean => this.deleteDialogEscape(event, row))'), /onKeyEvent 出现|重复接线/],
      [FILES.schedule, rep(FILES.schedule, 'if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_DPAD_DOWN) {', 'if (!this.createMenuOpen && event.keyCode === KeyCode.KEYCODE_UNKNOWN) {'), /onKeyEvent 出现|DPAD_DOWN/],
      [FILES.schedule, rep(FILES.schedule, '      if (row === undefined && this.busy) { return; }\n', ''), /busy 守卫/],
      [FILES.schedule, rep(FILES.schedule, '      this.closeConfirm();\n    });\n  }\n\n  private async deleteConfirmed', '      this.deleteConfirmed(row);\n    });\n  }\n\n  private async deleteConfirmed'), /closeConfirm 关闭回调|不得直接触发删除/],
      [FILES.schedule, rep(FILES.schedule, 'this.confirmId = -1;\n    if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }', 'if (id >= 0) { this.getUIContext().getPromptAction().closeCustomDialog(id); }\n    this.confirmId = -1;'), /先归零 confirmId/],
    ];
    let missed = 0;
    for (const [file, mutate, expect] of mutations) {
      const mutated = mutate(source);
      if (mutated[file] === source[file]) {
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