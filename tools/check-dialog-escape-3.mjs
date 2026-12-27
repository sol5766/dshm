#!/usr/bin/env node
/**
 * 门禁：剩余非插件弹层的 DIALOG/ALERT_DIALOG 语义与物理键盘 Escape 关闭（2026-12-17 第 6 轮任务 17）。
 *
 * 真源（随包 WebUI `dsh-core-0.3.0-rc.2+dshm.40`）：
 *   - `dsh-client-ui-primitives/src/client/Modal.tsx:60-69`：模态层 `role="dialog" aria-modal="true"`
 *     且 `aria-label={title}`；`:30-34` 说明 onClose 由 Escape 或遮罩触发。
 *   - `dsh-client-ui-primitives/src/client/useModalLayer.ts:73-80`：仅无修饰 Escape keyDown 触发当前弹层
 *     `onClose`，Ctrl/Alt/Shift/Meta 不触发，组合输入/重复键不重复关闭。
 *   - `dsh-timeline/src/client/TreeTransfer.tsx:115-117,138-142`：`Modal onClose={closeWhenIdle}`，
 *     busy 时 Escape 不关闭（也不触发导出/删除/导入）。
 *   - `dsh-client-ui-connector-account/src/client/components.tsx:82-105,127-143,265-273`：
 *     确认/激活弹层 `Modal onClose={onDismiss}`，Escape 只关闭不触发 onConfirm；确认按钮保持
 *     `data-modal-autofocus`（安全/主操作）与 disabled 守卫。
 *   - `dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx:413-463`：市场安装确认
 *     `Modal onClose={onCancel}`，Escape 等同取消，不触发安装确认；安装按钮 `autoFocus`。
 *   - `dsh-client-ui-shortcuts/src/client/Reference.tsx:105-111,160-161,222-227` 与
 *     `Editor.tsx:89-95`：速查 Dialog headless Modal，`closeReference` 先退重置确认/编辑，
 *     busy 时不关闭；录制器聚焦时 Escape 只退出录制（`handlers.current.onClose()` = closeEditor）。
 *
 * 判据：
 *   1. 6 个可改组件都引入共享 `DesktopDialogKeyboard` 判据，接线根节点 `.focusable(true).onKeyEvent(...)`；
 *      输入/勾选/开关聚焦态也接同一 `dialogEscape`（CloudSync checkbox、TimelineTransfer 两个 Toggle）。
 *   2. 根节点带确认/危险/信息语义（TimelineRemove/Transfer、CloudSyncRestore、ConnectorDialog、
 *      MarketInstallConfirm 为 ALERT_DIALOG；ShortcutReference 为 DIALOG）且 accessibilityText 为既有标题。
 *   3. 每个 dialogEscape/referenceKey 仅调用一次 desktopDialogEscapeClose，关闭回调与关闭钮一致，
 *      不触发删除/导出/导入/安装/确认/勾选写回；忙碌守卫位于关闭之前。
 *   4. 保留既有关闭/取消回调、默认焦点、按钮可用性守卫、搜索/录制 onKeyPreIme、dialogMaterial。
 *
 * 说明：TerminalLinkDialog 位于 `DesktopTerminalPane.ets:903-926`（任务 15 独占），不在本门禁可改集内，
 * 由 lead 交给该文件所有者补 DIALOG/ALERT_DIALOG 与 Escape，本门禁不判断该文件。
 *
 * 用法：
 *   node tools/check-dialog-escape-3.mjs
 *   node tools/check-dialog-escape-3.mjs --self-test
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
  timelineRemove: DIR + 'DesktopTimelineRemoveDialog.ets',
  timelineTransfer: DIR + 'DesktopTimelineTransferDialog.ets',
  cloudRestore: DIR + 'DesktopCloudSyncRestore.ets',
  connector: DIR + 'DesktopConnectorAccountView.ets',
  marketConfirm: DIR + 'DesktopMarketInstallConfirm.ets',
  shortcut: DIR + 'DesktopShortcutDialog.ets',
};

const handlerWire = (handler) => `.onKeyEvent((event: KeyEvent): boolean => this.${handler}(event))`;
const WIRE = (handler) => `.focusable(true)${handlerWire(handler)}`;
const ESCAPE_HANDLER_WIRE = handlerWire('dialogEscape');
const ESCAPE_WIRE = WIRE('dialogEscape');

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
  const at = text.search(new RegExp(`private (?:async )?${name}\\(`));
  if (at < 0) return '';
  const open = text.indexOf('{', at);
  if (open < 0) return '';
  return text.slice(open, matchBrace(text, open) + 1);
}

function tailFrom(text, marker) {
  const at = text.indexOf(marker);
  return at < 0 ? '' : text.slice(at);
}

function countOf(text, needle) {
  return text.split(needle).length - 1;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function judge(texts) {
  const problems = [];

  // 0. 共享键盘判据完整（复用同一 keyDown/Escape/修饰键/单次关闭语义）。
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
    } else if (!text.includes("import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';")) {
      problems.push(`✗ ${key}：未引入共享键盘判据 DesktopDialogKeyboard`);
    }
  }

  const auditRoot = (key, text, spec) => {
    if (typeof text !== 'string' || !text) return;
    const tail = tailFrom(text, spec.rootKey);
    if (!tail) {
      problems.push(`✗ ${key}：找不到根节点锚点 ${spec.rootKey}`);
      return;
    }
    const role = `.accessibilityRole(AccessibilityRoleType.${spec.role})`;
    if (countOf(text, role) !== 1) {
      problems.push(`✗ ${key}：根节点 accessibilityRole(${spec.role}) 须 1 处`);
    }
    const pattern = new RegExp(
      `${escapeRegExp(role)}\\s*\\n\\s*\\.accessibilityText\\(${escapeRegExp(spec.text)}\\)\\s*\\n\\s*\\.focusable\\(true\\)\\.onKeyEvent\\(\\(event: KeyEvent\\): boolean => this\\.${spec.handler}\\(event\\)\\)`
    );
    if (!pattern.test(tail)) {
      problems.push(`✗ ${key}：根节点须按序带 accessibilityRole(${spec.role})、accessibilityText(${spec.text})、focusable(true)+onKeyEvent(${spec.handler})`);
    }
    const wire = handlerWire(spec.handler);
    if (countOf(text, wire) !== spec.wires) {
      problems.push(`✗ ${key}：${spec.handler} 接线须 ${spec.wires} 处（根节点${spec.extraWires}），实际 ${countOf(text, wire)} 处`);
    }
    if (countOf(text, '.onKeyEvent(') !== spec.wires) {
      problems.push(`✗ ${key}：onKeyEvent 出现 ${countOf(text, '.onKeyEvent(')} 处，期望 ${spec.wires} 处（不得重复接线关闭两次）`);
    }
    if (spec.role === 'DIALOG' && countOf(text, '.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)') !== 0) {
      problems.push(`✗ ${key}：不应使用 ALERT_DIALOG（该弹层为信息/列表型 DIALOG）`);
    }
  };

  // 1. Timeline 删除确认（危险确认；busy 时不关闭，不触发导出/删除）。
  {
    const key = 'timelineRemove';
    const t = texts[FILES[key]];
    auditRoot(key, t, {
      rootKey: ".key('desktopTimelineRemoveDialog')", role: 'ALERT_DIALOG',
      text: "$r('app.string.desktop_timeline_remove_tree')", handler: 'dialogEscape', wires: 1, extraWires: '',
    });
    if (typeof t === 'string') {
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ timelineRemove：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ timelineRemove：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('if (!this.busy) { this.onClose(); }')) {
          problems.push('✗ timelineRemove：dialogEscape 缺少 busy 守卫或 onClose 关闭回调（空闲才关闭）');
        }
        if (body.indexOf('this.busy') < 0 || body.indexOf('this.busy') > body.indexOf('this.onClose()')) {
          problems.push('✗ timelineRemove：busy 守卫必须在 onClose 之前');
        }
        if (/perform\(|onRemove|onExport|closeCustomDialog/.test(body)) {
          problems.push('✗ timelineRemove：dialogEscape 不得触发导出/删除/直接关闭句柄');
        }
      }
      for (const needle of [
        'activate: (): void => { this.perform(false); }',
        'activate: this.onClose',
        'activate: (): void => { this.perform(true); }',
        "key('desktopTimelineRemoveError')",
      ]) {
        if (!t.includes(needle)) problems.push(`✗ timelineRemove：原按钮/错误回调回退（${needle}）`);
      }
      if (!t.includes("variant: DesktopDialogButtonVariant.OUTLINE,\n          dangerText: true, isDisabled: this.busy || this.disabled")) {
        problems.push('✗ timelineRemove：删除确认 danger/禁用守卫回退');
      }
    }
  }

  // 2. Timeline 导入确认（确认型；Toggle 聚焦态也接 Escape；busy 时不关闭）。
  {
    const key = 'timelineTransfer';
    const t = texts[FILES[key]];
    auditRoot(key, t, {
      rootKey: ".key('desktopTimelineTransfer')", role: 'ALERT_DIALOG',
      text: "$r('app.string.desktop_timeline_import_tree')", handler: 'dialogEscape', wires: 3, extraWires: ' + 2 个 Toggle',
    });
    if (typeof t === 'string') {
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ timelineTransfer：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ timelineTransfer：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('if (!this.busy) { this.onClose(); }')) {
          problems.push('✗ timelineTransfer：dialogEscape 缺少 busy 守卫或 onClose 关闭回调（空闲才关闭）');
        }
        if (body.indexOf('this.busy') < 0 || body.indexOf('this.busy') > body.indexOf('this.onClose()')) {
          problems.push('✗ timelineTransfer：busy 守卫必须在 onClose 之前');
        }
        if (/choose\(|commitImport|onImport|closeCustomDialog/.test(body)) {
          problems.push('✗ timelineTransfer：dialogEscape 不得触发选文件/导入/直接关闭句柄');
        }
      }
      for (const [toggleKey, label] of [['desktopTimelineTransferContinue', 'continue'], ['desktopTimelineTransferCopy', 'copy']]) {
        const slice = tailFrom(t, `key('${toggleKey}')`);
        if (!slice) {
          problems.push(`✗ timelineTransfer：找不到 ${label} Toggle`);
        } else if (!slice.slice(0, slice.indexOf('Row(') > 0 ? slice.indexOf('Row(') : slice.length).includes(ESCAPE_HANDLER_WIRE)) {
          problems.push(`✗ timelineTransfer：${label} Toggle 缺少 Escape 接线（开关聚焦时不能一次 Escape 关闭）`);
        }
      }
      for (const needle of [
        'activate: (): void => { this.choose(); }',
        'activate: this.onClose',
        'activate: (): void => { this.commitImport(); }',
        "key('desktopTimelineTransferError')",
        'isDisabled: this.busy || this.preview === undefined || this.running',
      ]) {
        if (!t.includes(needle)) problems.push(`✗ timelineTransfer：原按钮/预览/禁用守卫回退（${needle}）`);
      }
    }
  }

  // 3. 云同步恢复（恢复确认；根 + checkbox 聚焦态接 Escape，只关闭不安装/勾选写回）。
  {
    const key = 'cloudRestore';
    const t = texts[FILES[key]];
    auditRoot(key, t, {
      rootKey: ".key('desktopCloudRestoreDialog')", role: 'ALERT_DIALOG',
      text: "$r('app.string.desktop_cloud_restore')", handler: 'dialogEscape', wires: 2, extraWires: ' + 1 个 Checkbox',
    });
    if (typeof t === 'string') {
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ cloudRestore：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ cloudRestore：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('this.onClose()')) {
          problems.push('✗ cloudRestore：dialogEscape 缺少 onClose 关闭回调（与关闭钮一致）');
        }
        if (/this\.check\(|this\.install\(|this\.pick\(|closeCustomDialog|onChange/.test(body)) {
          problems.push('✗ cloudRestore：dialogEscape 不得触发检查/安装/勾选写回');
        }
      }
      const checkbox = tailFrom(t, "Checkbox({ name: plugin.name, group: 'desktopCloudRestore' })");
      const end = checkbox.indexOf(".width('100%').constraintSize({ minHeight: 38 })");
      const checkboxSlice = checkbox && end > 0 ? checkbox.slice(0, end) : '';
      if (!checkboxSlice.includes(ESCAPE_HANDLER_WIRE)) {
        problems.push('✗ cloudRestore：Checkbox 缺少 Escape 接线（勾选框聚焦时不能一次 Escape 关闭）');
      }
      if (!checkboxSlice.includes('.onChange((selected: boolean): void => { this.pick(plugin.name, selected); })')) {
        problems.push('✗ cloudRestore：Checkbox onChange 写回回退');
      }
      for (const needle of [
        ".key('desktopCloudRestoreClose').height(34).onClick(this.onClose)",
        ".key('desktopCloudRestoreCheck').height(34).enabled(!this.busy).onClick((): void => { this.check(); })",
        ".onClick((): void => { this.install(); })",
        ".enabled(!this.busy && this.picked.length > 0)",
      ]) {
        if (!t.includes(needle)) problems.push(`✗ cloudRestore：原有按钮/守卫回退（${needle}）`);
      }
    }
  }

  // 4. 连接器账户确认/激活（只关闭不确认；保留确认钮默认焦点与 linked/pending 守卫）。
  {
    const key = 'connector';
    const t = texts[FILES[key]];
    auditRoot(key, t, {
      rootKey: ".key('desktopConnectorDialog')", role: 'ALERT_DIALOG',
      text: 'this.prompt.title', handler: 'dialogEscape', wires: 1, extraWires: '',
    });
    if (typeof t === 'string') {
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ connector：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ connector：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('this.onDismiss()')) {
          problems.push('✗ connector：dialogEscape 缺少 onDismiss 关闭回调');
        }
        if (/onConfirm|this\.accounts\.run|closeCustomDialog/.test(body)) {
          problems.push('✗ connector：dialogEscape 不得触发确认/账户动作');
        }
      }
      if (countOf(t, '.onClick(this.onDismiss)') < 2) {
        problems.push('✗ connector：关闭钮/取消钮 onClick(this.onDismiss) 回退');
      }
      for (const needle of [
        ".key('desktopConnectorDialogConfirm').defaultFocus(true)",
        '.enabled(this.accounts.linked && !this.accounts.pending.includes(this.accountKey)).onClick(this.onConfirm)',
        '.accessibilityText(this.prompt.title)',
      ]) {
        if (!t.includes(needle)) problems.push(`✗ connector：确认钮默认焦点/守卫/标题回退（${needle}）`);
      }
    }
  }

  // 5. 市场安装确认（Escape=取消不确认；保留安装钮默认焦点）。
  {
    const key = 'marketConfirm';
    const t = texts[FILES[key]];
    auditRoot(key, t, {
      rootKey: ".key('desktopMarketInstallConfirm')", role: 'ALERT_DIALOG',
      text: "$r('app.string.desktop_market_confirm_title', this.choice.title)", handler: 'dialogEscape', wires: 1, extraWires: '',
    });
    if (typeof t === 'string') {
      const body = methodBody(t, 'dialogEscape');
      if (!body) {
        problems.push('✗ marketConfirm：缺少 dialogEscape 方法');
      } else {
        if (countOf(body, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ marketConfirm：dialogEscape 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!body.includes('this.onCancel()')) {
          problems.push('✗ marketConfirm：dialogEscape 缺少 onCancel 关闭回调');
        }
        if (/onConfirm|decide\(|closeCustomDialog/.test(body)) {
          problems.push('✗ marketConfirm：dialogEscape 不得触发安装确认/直接关闭句柄');
        }
      }
      for (const needle of [
        ".key('desktopMarketInstallConfirmCancel').onClick(this.onCancel)",
        ".key('desktopMarketInstallConfirmApply').defaultFocus(true).onClick(this.onConfirm)",
        ".key('desktopMarketInstallConfirmClose').width(28).height(28).padding(0).borderRadius(Radius.S)",
        ".accessibilityText($r('app.string.a11y_close_market_install')).onClick(this.onCancel)",
      ]) {
        if (!t.includes(needle)) problems.push(`✗ marketConfirm：原关闭/取消/默认焦点回退（${needle}）`);
      }
    }
  }

  // 6. 快捷键速查 + 重置确认（DIALOG；共享判据接管 Escape，录制器局部 Escape 保持只退出录制）。
  {
    const key = 'shortcut';
    const t = texts[FILES[key]];
    auditRoot(key, t, {
      rootKey: ".key('desktopShortcutReference')", role: 'DIALOG',
      text: "this.resetReview !== undefined ? this.text('reset-title') : this.text('title')",
      handler: 'referenceKey', wires: 1, extraWires: '',
    });
    if (typeof t === 'string') {
      const ref = methodBody(t, 'referenceKey');
      if (!ref) {
        problems.push('✗ shortcut：缺少 referenceKey 方法');
      } else {
        if (countOf(ref, 'desktopDialogEscapeClose(') !== 1) {
          problems.push('✗ shortcut：referenceKey 必须只调用一次 desktopDialogEscapeClose');
        }
        if (!ref.includes('this.dismiss()')) {
          problems.push('✗ shortcut：referenceKey 缺少 dismiss 关闭回调');
        }
        const escAt = ref.indexOf('desktopDialogEscapeClose(');
        const editAt = ref.indexOf('this.editing.length > 0');
        if (editAt < 0 || escAt > editAt) {
          problems.push('✗ shortcut：Escape 判据必须在录制态提前返回之前（录制/搜索聚焦时均可一次 Escape）');
        }
        if (/persist\(|saveRow\(|saveRecordedBinding\(|onClose\(\)/.test(ref)) {
          problems.push('✗ shortcut：referenceKey 不得直接保存或跳过 dismiss 守卫');
        }
      }
      const dismiss = methodBody(t, 'dismiss');
      if (!dismiss) {
        problems.push('✗ shortcut：缺少 dismiss 方法');
      } else {
        if (!dismiss.includes('if (this.busy) { return; }')) {
          problems.push('✗ shortcut：dismiss 缺少 busy 守卫');
        }
        for (const step of ['this.resetReview = undefined;', 'this.stopRecording();', 'this.onClose();']) {
          if (!dismiss.includes(step)) problems.push(`✗ shortcut：dismiss 层级关闭回退（${step}）`);
        }
      }
      const recorder = methodBody(t, 'recorderKey');
      if (!recorder.includes('desktopShortcutPlainEscape(event)') || !recorder.includes('this.stopRecording();')) {
        problems.push('✗ shortcut：录制器 Escape 须保持只退出录制（desktopShortcutPlainEscape -> stopRecording）');
      }
      // R522：编辑态退出/重置确认关闭后的回焦（WebUI Reference.tsx closeEditor -> focusWithoutRing(dialog)；resetAll 触发钮）。
      const focusHelper = methodBody(t, 'restoreFocusAfterEditor');
      if (!focusHelper) {
        problems.push('✗ shortcut：缺少 restoreFocusAfterEditor 回焦助手');
      } else {
        for (const guard of ['!this.active', 'this.editing.length > 0', 'this.resetReview !== undefined']) {
          if (!focusHelper.includes(guard)) problems.push(`✗ shortcut：回焦助手缺少防抢焦守卫（${guard}）`);
        }
        if (!focusHelper.includes('requestFocus(target)') || !focusHelper.includes("'desktopShortcutFocusAnchor'") ||
          !focusHelper.includes("'desktopShortcutResetAll'") || !focusHelper.includes('this.canResetAll()')) {
          problems.push('✗ shortcut：回焦须回到标题非 Scope 锚点，重置触发钮仅在 canResetAll 可用时聚焦');
        }
        if (focusHelper.includes("'desktopShortcutReference'")) {
          problems.push('✗ shortcut：不得回焦到 Column(Scope) 容器（requestFocus 会下沉到行编辑钮）');
        }
        if (!/try\s*\{[^}]*requestFocus\(target\)[^}]*\}\s*catch/.test(focusHelper)) {
          problems.push('✗ shortcut：回焦 requestFocus 缺少 try/catch');
        }
        if (!focusHelper.includes('setTimeout(') || !focusHelper.includes('}, 0);')) {
          problems.push('✗ shortcut：回焦须在重渲染后的下一拍执行');
        }
      }
      // R529：标题 Text 是可程序聚焦的无环叶子（非 Tab 停靠、不抢搜索默认焦点）。
      const anchorAt = t.indexOf("Text(this.text('title')).id('desktopShortcutFocusAnchor')");
      if (anchorAt < 0) {
        problems.push('✗ shortcut：缺少标题回焦锚点 Text(this.text(\'title\')).id(\'desktopShortcutFocusAnchor\')');
      } else {
        const anchorEnd = t.indexOf('Button(', anchorAt);
        const anchor = t.slice(anchorAt, anchorEnd < 0 ? anchorAt + 400 : anchorEnd);
        if (!anchor.includes('.focusable(true)') || !anchor.includes('.tabIndex(-1)')) {
          problems.push('✗ shortcut：标题回焦锚点须 focusable(true) + tabIndex(-1)（可程序聚焦但不增加 Tab 停靠）');
        }
        if (anchor.includes('.defaultFocus(')) {
          problems.push('✗ shortcut：标题回焦锚点不得抢占搜索框初始焦点');
        }
      }
      const escBranch = recorder.slice(recorder.indexOf('desktopShortcutPlainEscape(event)'), recorder.indexOf('if (this.needsReview'));
      const escStop = escBranch.indexOf('this.stopRecording();');
      const escFocus = escBranch.indexOf('this.restoreFocusAfterEditor(false);');
      if (escStop < 0 || escFocus < 0 || escFocus < escStop) {
        problems.push('✗ shortcut：录制器 Esc 须在 stopRecording 后把焦点还给 DIALOG 容器');
      }
      if (countOf(recorder, 'restoreFocusAfterEditor(') !== 1) {
        problems.push('✗ shortcut：录制器只在 plain Escape 分支回焦，其他按键不得抢焦');
      }
      const dismissBody = methodBody(t, 'dismiss');
      if (countOf(dismissBody, 'restoreFocusAfterEditor(true)') !== 1 || countOf(dismissBody, 'restoreFocusAfterEditor(false)') !== 1) {
        problems.push('✗ shortcut：dismiss 须在退确认后回焦 resetAll，退出录制后回焦 DIALOG 容器');
      }
      const persistBody = methodBody(t, 'persist');
      if (countOf(persistBody, 'restoreFocusAfterEditor(') !== 2 ||
        !/this\.stopRecording\(\);\s*this\.resetReview = undefined;\s*this\.report\([^;]*\);\s*this\.restoreFocusAfterEditor\(reset\);/.test(persistBody)) {
        problems.push('✗ shortcut：保存成功须在 stopRecording/清确认/反馈之后按 reset 回焦');
      }
      if (!persistBody.includes('if (reset && this.resetReview === undefined) { this.restoreFocusAfterEditor(true); }')) {
        problems.push('✗ shortcut：保存失败只在 reset 且 stale 清掉确认时回焦；普通失败/冲突不得抢焦');
      }
      for (const needle of [
        '.onKeyPreIme((event: KeyEvent): boolean => this.recorderKey(event, row))',
        '.onKeyPreIme((event: KeyEvent): boolean => this.referenceKey(event))',
        '.defaultFocus(true).layoutWeight(1).height(36)',
        'takeDefaultFocus: true',
        'const material = dialogMaterial();',
        'systemMaterial: material',
        // Reference.module.css:54-62 `.dialog{ border-radius: 24px }`（R17：原误取 28 面板圆角）。
        'cornerRadius: 24',
        'autoCancel: true',
      ]) {
        if (!t.includes(needle)) problems.push(`✗ shortcut：原输入/默认焦点/材料/弹层选项回退（${needle}）`);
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
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS dialog-escape-3（6 个非插件弹层：ALERT_DIALOG/DIALOG 语义、根/输入态 Escape、busy/确认守卫、不触发提交）');

  if (process.argv.includes('--self-test')) {
    const rep = (file, from, to, all = false) => (allTexts) => ({
      ...allTexts,
      [file]: all ? allTexts[file].split(from).join(to) : allTexts[file].replace(from, to),
    });
    const mutations = [
      [SHARED, rep(SHARED, 'event.stopPropagation();', ''), /stopPropagation/],
      [SHARED, rep(SHARED, 'close();\n  return true;', 'close(); close();\n  return true;'), /只能调用一次 close/],
      [SHARED, rep(SHARED, "getModifierKeyState?.(['Shift']) !== true", 'true'), /Shift/],
      [FILES.timelineRemove, rep(FILES.timelineRemove, "import { desktopDialogEscapeClose } from './DesktopDialogKeyboard';\n", ''), /未引入共享键盘判据/],
      [FILES.timelineRemove, rep(FILES.timelineRemove, "\n      .focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))", ''), /根节点须按序|dialogEscape 接线/],
      [FILES.timelineRemove, rep(FILES.timelineRemove, 'AccessibilityRoleType.ALERT_DIALOG', 'AccessibilityRoleType.DIALOG'), /根节点须按序|ALERT_DIALOG/],
      [FILES.timelineRemove, rep(FILES.timelineRemove, "      .accessibilityText($r('app.string.desktop_timeline_remove_tree'))\n", ''), /根节点须按序/],
      [FILES.timelineRemove, rep(FILES.timelineRemove, 'if (!this.busy) { this.onClose(); }', 'this.onClose();'), /busy 守卫/],
      [FILES.timelineRemove, rep(FILES.timelineRemove, 'if (!this.busy) { this.onClose(); }', 'this.perform(true);'), /busy 守卫|不得触发/],
      [FILES.timelineTransfer, rep(FILES.timelineTransfer, 'if (!this.busy) { this.onClose(); }', 'this.onClose();'), /busy 守卫/],
      [FILES.timelineTransfer, rep(FILES.timelineTransfer, '          .onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))\n      }.width(\'100%\')\n      Row({ space: 8 }) {\n        Text($r(\'app.string.desktop_timeline_transfer_copy\'))', '      }.width(\'100%\')\n      Row({ space: 8 }) {\n        Text($r(\'app.string.desktop_transfer_copy\'))'), /continue Toggle 缺少/],
      [FILES.timelineTransfer, rep(FILES.timelineTransfer, '          .onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))\n      }.width(\'100%\')\n      if (this.running)', '      }.width(\'100%\')\n      if (this.running)'), /copy Toggle 缺少/],
      [FILES.timelineTransfer, rep(FILES.timelineTransfer, 'if (!this.busy) { this.onClose(); }', 'this.commitImport();'), /busy 守卫|不得触发/],
      [FILES.cloudRestore, rep(FILES.cloudRestore, "                .onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))\n", ''), /Checkbox 缺少/],
      [FILES.cloudRestore, rep(FILES.cloudRestore, 'return desktopDialogEscapeClose(event, (): void => { this.onClose(); });', 'return desktopDialogEscapeClose(event, (): void => { this.install(); });'), /不得触发/],
      [FILES.cloudRestore, rep(FILES.cloudRestore, 'AccessibilityRoleType.ALERT_DIALOG', 'AccessibilityRoleType.DIALOG'), /根节点须按序|ALERT_DIALOG/],
      [FILES.connector, rep(FILES.connector, 'return desktopDialogEscapeClose(event, (): void => { this.onDismiss(); });', 'return desktopDialogEscapeClose(event, (): void => { this.onConfirm(); });'), /onDismiss 关闭回调|不得触发/],
      [FILES.connector, rep(FILES.connector, ".key('desktopConnectorDialogConfirm').defaultFocus(true)", ".key('desktopConnectorDialogConfirm')"), /默认焦点/],
      [FILES.connector, rep(FILES.connector, '.enabled(this.accounts.linked && !this.accounts.pending.includes(this.accountKey)).onClick(this.onConfirm)', '.enabled(true).onClick(this.onConfirm)'), /守卫/],
      [FILES.connector, rep(FILES.connector, '      .accessibilityText(this.prompt.title)\n', ''), /根节点须按序/],
      [FILES.marketConfirm, rep(FILES.marketConfirm, 'return desktopDialogEscapeClose(event, (): void => { this.onCancel(); });', 'return desktopDialogEscapeClose(event, (): void => { this.onConfirm(); });'), /onCancel 关闭回调|不得触发/],
      [FILES.marketConfirm, rep(FILES.marketConfirm, ".key('desktopMarketInstallConfirmApply').defaultFocus(true)", ".key('desktopMarketInstallConfirmApply')"), /默认焦点/],
      [FILES.marketConfirm, rep(FILES.marketConfirm, 'AccessibilityRoleType.ALERT_DIALOG', 'AccessibilityRoleType.DIALOG'), /根节点须按序|ALERT_DIALOG/],
      [FILES.shortcut, rep(FILES.shortcut, 'AccessibilityRoleType.DIALOG', 'AccessibilityRoleType.ALERT_DIALOG'), /根节点须按序|ALERT_DIALOG|DIALOG/],
      [FILES.shortcut, rep(FILES.shortcut, "      .accessibilityText(this.resetReview !== undefined ? this.text('reset-title') : this.text('title'))\n", ''), /根节点须按序/],
      [FILES.shortcut, rep(FILES.shortcut, "if (desktopDialogEscapeClose(event, (): void => { this.dismiss(); })) { return true; }", "if (desktopShortcutPlainEscape(event)) { this.onClose(); return true; }"), /dismiss 关闭回调|不得直接保存/],
      [FILES.shortcut, rep(FILES.shortcut, "    if (desktopDialogEscapeClose(event, (): void => { this.dismiss(); })) { return true; }\n    // 录制中由录制器独占按键，独立轨迹不参与，避免与录制互相串味。\n    if (this.editing.length > 0) { return false; }", "    // 录制中由录制器独占按键，独立轨迹不参与，避免与录制互相串味。\n    if (this.editing.length > 0) { return false; }\n    if (desktopDialogEscapeClose(event, (): void => { this.dismiss(); })) { return true; }"), /录制态提前返回之前/],
      [FILES.shortcut, rep(FILES.shortcut, '    if (this.busy) { return; }\n', ''), /dismiss 缺少 busy 守卫/],
      [FILES.shortcut, rep(FILES.shortcut, '    if (this.resetReview !== undefined) {\n      this.resetReview = undefined;\n      this.restoreFocusAfterEditor(true);\n    } else if (this.editing) {\n      this.stopRecording();\n      this.restoreFocusAfterEditor(false);\n    } else { this.onClose(); }', '    if (this.editing) {\n      this.stopRecording();\n      this.restoreFocusAfterEditor(false);\n    } else { this.onClose(); }'), /resetReview|dismiss 须/],
      [FILES.shortcut, rep(FILES.shortcut, 'if (!this.active || this.editing.length > 0 || this.resetReview !== undefined) { return; }', 'if (!this.active) { return; }'), /防抢焦守卫/],
      [FILES.shortcut, rep(FILES.shortcut, '      this.restoreFocusAfterEditor(false);\n', ''), /录制器 Esc|只在 plain Escape/],
      [FILES.shortcut, rep(FILES.shortcut, "this.report(this.text(reset ? 'reset-saved' : 'saved'), false);\n      this.restoreFocusAfterEditor(reset);", "this.report(this.text(reset ? 'reset-saved' : 'saved'), false);"), /保存成功/],
      [FILES.shortcut, rep(FILES.shortcut, 'if (reset && this.resetReview === undefined) { this.restoreFocusAfterEditor(true); }', 'this.restoreFocusAfterEditor(false);'), /保存失败/],
      [FILES.shortcut, rep(FILES.shortcut, '      this.resetReview = undefined;\n      this.restoreFocusAfterEditor(true);', '      this.resetReview = undefined;\n      this.restoreFocusAfterEditor(false);'), /dismiss 须/],
      [FILES.shortcut, rep(FILES.shortcut, 'try { this.getUIContext().getFocusController().requestFocus(target); } catch (_) {}', 'this.getUIContext().getFocusController().requestFocus(target);'), /try\/catch/],
      [FILES.shortcut, rep(FILES.shortcut, ": 'desktopShortcutFocusAnchor';", ": 'desktopShortcutReference';"), /列.*Scope|标题非 Scope/],
      [FILES.shortcut, rep(FILES.shortcut, "Text(this.text('title')).id('desktopShortcutFocusAnchor')", "Text(this.text('title'))"), /标题回焦锚点|缺少标题/],
      [FILES.shortcut, rep(FILES.shortcut, '.focusable(true).tabIndex(-1)', '.focusable(true).tabIndex(0)'), /标题回焦锚点/],
      [FILES.shortcut, rep(FILES.shortcut, '.focusable(true).tabIndex(-1)', '.focusable(true).defaultFocus(true).tabIndex(-1)'), /抢占搜索框初始焦点|默认焦点/],
      [FILES.shortcut, rep(FILES.shortcut, 'const material = dialogMaterial();', 'const material = undefined;'), /材料/],
      [FILES.shortcut, rep(FILES.shortcut, 'cornerRadius: 24,', 'cornerRadius: DESKTOP_RADIUS_PANEL,'), /弹层选项|cornerRadius/],
      [FILES.shortcut, rep(FILES.shortcut, '.onKeyPreIme((event: KeyEvent): boolean => this.referenceKey(event))', '.onKeyEvent((event: KeyEvent): boolean => this.referenceKey(event))'), /onKeyEvent 出现|原输入/],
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