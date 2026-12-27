#!/usr/bin/env node
/**
 * R55-3 门禁（R54-3B-03/04/11/12）：UI D1 弹窗圆角 / 宽度 / 标题字级 / 间距对齐 WebUI Modal。
 *
 * 受检文件（仅这 5 个）：
 *   rename    entry/src/main/ets/desktop/DesktopRenameDialog.ets
 *   folder    entry/src/main/ets/desktop/DesktopWorkspaceFolderDialog.ets
 *   transfer  entry/src/main/ets/desktop/DesktopTimelineTransferDialog.ets
 *   remove    entry/src/main/ets/desktop/DesktopTimelineRemoveDialog.ets
 *   workspace entry/src/main/ets/pages/DesktopWorkspace.ets（仅 4 处 openCustomDialog 选项）
 *   removal   entry/src/main/ets/desktop/DesktopWorkspaceRemovalDialog.ets（R397 移除弹窗头部/正文/footer）
 *
 * 标签：
 *   [B-03]   RenameDialog 根 Column space 20（撤 13）；输入框 0.5 描边 desktop_hairline_l4；
 *            input + 两条错误收进内层 Column(space 8) 且去掉 error 的 margin top 8
 *            （避免 13+8=21 / 主轴 gap 叠加）；错误显示 / 校验 / 提交 / 焦点 / a11y 保留。
 *   [B-04]   Workspace 三处 openCustomDialog（Feedback / SessionLog / AccountDialog）
 *            补 cornerRadius: DESKTOP_RADIUS_PANEL（28）；其它 dialog 参数 / 业务不动。
 *   [B-11]   WorkspaceFolderDialog 根 space 20、标题 16/24/500（Fs.TITLE_S + lineHeight 24 +
 *            Medium）、按钮 outline/primary 保留；Workspace 调用处宽 min(380, workbench-48)
 *            且下限 220。
 *   [B-12]   TimelineTransfer / TimelineRemove 标题统一 16/24/500；不擅改无关 space 12。
 *   [REGRESS] 焦点 / 可访问性 / 校验 / 提交 / Escape / 业务回调与既有 key 不回退。
 *
 * 用法：
 *   node tools/check-ui-dialogs-r55.mjs
 *   node tools/check-ui-dialogs-r55.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  rename: 'entry/src/main/ets/desktop/DesktopRenameDialog.ets',
  folder: 'entry/src/main/ets/desktop/DesktopWorkspaceFolderDialog.ets',
  transfer: 'entry/src/main/ets/desktop/DesktopTimelineTransferDialog.ets',
  remove: 'entry/src/main/ets/desktop/DesktopTimelineRemoveDialog.ets',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  removal: 'entry/src/main/ets/desktop/DesktopWorkspaceRemovalDialog.ets',
};

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
    out[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function sliceBetween(text, start, ends) {
  const at = text.indexOf(start);
  if (at < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const next = text.indexOf(end, at + start.length);
    if (next >= 0 && next < to) to = next;
  }
  return text.slice(at, to);
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

const FEEDBACK_START = 'const id = await prompt.openCustomDialog({ builder: (): void => { this.FeedbackContent(target, scope, version, feedback); },';
const LOG_START = 'const id = await prompt.openCustomDialog({ builder: (): void => { this.LogDialogContent(); },';
const ACCOUNT_START = 'const id = await prompt.openCustomDialog({\n        builder: (): void => { this.AccountDialog(owner, callbackOrigin, signOutMode, signOutImpact); },';
const FOLDER_DIALOG_START = 'private async showWorkspaceFolderError(';
const FOLDER_DIALOG_END = 'private closeWorkspaceFolderError(';

export function judge(data) {
  const rename = String(data?.rename ?? '');
  const folder = String(data?.folder ?? '');
  const transfer = String(data?.transfer ?? '');
  const remove = String(data?.remove ?? '');
  const workspace = String(data?.workspace ?? '');
  const removal = String(data?.removal ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── B-03：RenameDialog 间距 / 输入框描边 / input+error 内层 gap 8 ─────────────────────────
  const renameInner = sliceBetween(rename, 'Column({ space: 8 }) {', ['Row({ space: 8 }) {']);
  need('B-03', rename.includes('Column({ space: 20 }) {') && !rename.includes('Column({ space: 13 })'),
    'RenameDialog 根 Column 不是 space 20（或残留旧 space 13）');
  need('B-03', rename.includes(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4'), radius: 16 })"),
    'RenameDialog 输入框描边未换成 desktop_hairline_l4');
  need('B-03', !rename.includes("$r('app.color.workspace_border')"),
    'RenameDialog 仍引用旧 workspace_border 描边');
  need('B-03', renameInner.length > 0 &&
    renameInner.includes('TextInput({ text: this.draft, controller: this.controller })') &&
    renameInner.includes("if (this.duplicate()) {") &&
    renameInner.includes("if (this.problem) {") &&
    renameInner.includes(".width('100%').alignItems(HorizontalAlign.Start)"),
    'RenameDialog input + duplicate/problem 未收进内层 Column(space 8)');
  need('B-03', !rename.includes('.margin({ top: 8 })'),
    'RenameDialog 错误文本仍带 margin top 8（会与内层 gap 8 叠加）');

  // ── REGRESS：RenameDialog 校验 / 提交 / 焦点 / a11y 保留 ─────────────────────────────────
  need('REGRESS', rename.includes('private ready(): boolean {') &&
    rename.includes('return !this.pending && !this.composing && !!title && title !== this.storedTitle && !this.duplicate();') &&
    rename.includes('private submit(): void {\n    if (this.ready()) { this.onConfirm(this.draft.trim()); }\n  }'),
    'RenameDialog ready()/submit() 校验提交回退');
  need('REGRESS', rename.includes(".key('desktopWorkspaceRenameInput').defaultFocus(true).enabled(!this.pending)") &&
    rename.includes('.accessibilityText(this.nameField()).accessibilityDescription(this.inputDescription()).enterKeyType(EnterKeyType.Done)') &&
    rename.includes('.onKeyPreIme((event: KeyEvent): boolean => this.beforeInputMethod(event))') &&
    rename.includes('.onSubmit((_enter: EnterKeyType, event: SubmitEvent): void => {'),
    'RenameDialog 焦点 / a11y 描述 / 键盘提交回退');
  need('REGRESS', rename.includes("buttonKey: 'desktopWorkspaceRenameCancel'") &&
    rename.includes("buttonKey: 'desktopWorkspaceRenameConfirm'") &&
    rename.includes('variant: DesktopDialogButtonVariant.OUTLINE') &&
    rename.includes('variant: DesktopDialogButtonVariant.PRIMARY') &&
    rename.includes('.accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText(this.dialogTitle())') &&
    rename.includes('.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'),
    'RenameDialog 按钮变体 / 角色 / Escape 焦点回退');

  // ── B-04：Workspace 三处 openCustomDialog 补 cornerRadius 28 ─────────────────────────────
  const feedback = sliceBetween(workspace, FEEDBACK_START, ['onDidDisappear']);
  const log = sliceBetween(workspace, LOG_START, ['onDidDisappear']);
  const account = sliceBetween(workspace, ACCOUNT_START, ['onWillDismiss']);
  need('B-04', feedback.length > 0 &&
    feedback.includes('cornerRadius: DESKTOP_RADIUS_PANEL') &&
    feedback.includes('width: Math.max(230, Math.min(488, this.workbenchWidth - 48))') &&
    feedback.includes('autoCancel: true') &&
    feedback.includes('systemMaterial: material') &&
    feedback.includes("backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined"),
    'Feedback openCustomDialog 未补 cornerRadius: DESKTOP_RADIUS_PANEL 或其它参数被改动');
  need('B-04', log.length > 0 &&
    log.includes('cornerRadius: DESKTOP_RADIUS_PANEL') &&
    log.includes('width: Math.max(220, Math.min(448, this.workbenchWidth - 48))') &&
    log.includes('autoCancel: true') &&
    log.includes('systemMaterial: material') &&
    log.includes("backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined"),
    'SessionLog openCustomDialog 未补 cornerRadius: DESKTOP_RADIUS_PANEL 或其它参数被改动');
  need('B-04', account.length > 0 &&
    account.includes('cornerRadius: DESKTOP_RADIUS_PANEL') &&
    account.includes('width: Math.max(220, Math.min(440, this.workbenchWidth - 48))') &&
    account.includes('autoCancel: true') &&
    account.includes('systemMaterial: material') &&
    account.includes("backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined"),
    'AccountDialog openCustomDialog 未补 cornerRadius: DESKTOP_RADIUS_PANEL 或其它参数被改动');
  need('REGRESS', workspace.includes('cornerRadius: 28, autoCancel: true, systemMaterial: material,') &&
    workspace.includes('isModal: true, autoCancel: true, cornerRadius: 28, systemMaterial: material,') &&
    workspace.includes('cornerRadius: 28,\n        autoCancel: true, systemMaterial: material,'),
    '既有 Rename / Removal / Archive 模态圆角 28 回退');

  // ── B-11：WorkspaceFolderDialog 宽 / 标题 / 根间距；Workspace 调用处宽 380 ────────────────
  const folderDialog = sliceBetween(workspace, FOLDER_DIALOG_START, [FOLDER_DIALOG_END]);
  need('B-11', folder.includes('Column({ space: 20 }) {') && !folder.includes('Column({ space: 13 })'),
    'WorkspaceFolderDialog 根 Column 不是 space 20（或残留旧 space 13）');
  need('B-11', folder.includes(".key('desktopWorkspaceFolderErrorTitle')\n          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).layoutWeight(1)"),
    'WorkspaceFolderDialog 标题不是 16/24/500');
  need('B-11', !folder.includes('Fs.TITLE_M') && !transfer.includes('Fs.TITLE_M') && !remove.includes('Fs.TITLE_M'),
    '弹窗标题仍残留旧 Fs.TITLE_M(18)');
  need('B-11', folderDialog.length > 0 &&
    folderDialog.includes('width: Math.max(220, Math.min(380, this.workbenchWidth - 48))') &&
    !folderDialog.includes('Math.min(440') &&
    folderDialog.includes('cornerRadius: DESKTOP_RADIUS_PANEL') &&
    folderDialog.includes('isModal: true'),
    'WorkspaceFolderError 调用处宽度不是 min(380, workbench-48)（下限 220）或圆角/isModal 回退');
  need('REGRESS', folder.includes("label: $r('app.string.desktop_workspace_picker_cancel'), variant: DesktopDialogButtonVariant.OUTLINE") &&
    folder.includes("label: $r('app.string.desktop_workspace_picker_retry'), variant: DesktopDialogButtonVariant.PRIMARY") &&
    folder.includes("buttonKey: 'desktopWorkspaceFolderErrorCancel'") &&
    folder.includes("buttonKey: 'desktopWorkspaceFolderErrorRetry'") &&
    folder.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    folder.includes('.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))') &&
    folder.includes("announceForAccessibility"),
    'WorkspaceFolderDialog 按钮 outline/primary / 角色 / Escape / 播报回退');

  // ── B-12：TimelineTransfer / TimelineRemove 标题 16/24/500，无关 space 12 不动 ───────────
  need('B-12', transfer.includes("Text($r('app.string.desktop_timeline_import_tree')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).width('100%')") &&
    !transfer.includes('.fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)'),
    'TimelineTransferDialog 标题不是 16/24/500');
  need('B-12', remove.includes("Text($r('app.string.desktop_timeline_remove_tree')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).width('100%')") &&
    !remove.includes('.fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)'),
    'TimelineRemoveDialog 标题不是 16/24/500');
  need('B-12', transfer.includes('Column({ space: 12 }) {') && remove.includes('Column({ space: 12 }) {'),
    '时间线弹窗无关主轴 space 12 被擅改');
  need('REGRESS', transfer.includes(".key('desktopTimelineTransfer')") &&
    transfer.includes("buttonKey: 'desktopTimelineTransferChoose'") &&
    transfer.includes("buttonKey: 'desktopTimelineTransferCancel'") &&
    transfer.includes("buttonKey: 'desktopTimelineTransferConfirm'") &&
    transfer.includes('pickDesktopTimelineCheckpoint(context)') &&
    transfer.includes('previewDesktopTimelineCheckpoint(selected.content)') &&
    transfer.includes('this.onImport(request)') &&
    transfer.includes('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)') &&
    transfer.includes('.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'),
    'TimelineTransferDialog 业务 / key / 角色 / Escape 回退');
  need('REGRESS', remove.includes(".key('desktopTimelineRemoveDialog')") &&
    remove.includes("buttonKey: 'desktopTimelineRemoveExport'") &&
    remove.includes("buttonKey: 'desktopTimelineRemoveCancel'") &&
    remove.includes("buttonKey: 'desktopTimelineRemoveConfirm'") &&
    remove.includes('const error = await (remove ? this.onRemove() : this.onExport());') &&
    remove.includes('.accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)') &&
    remove.includes('.focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))'),
    'TimelineRemoveDialog 业务 / key / 角色 / Escape 回退');

  // ── R397：重命名/移除弹窗标题色 + 移除弹窗间距/状态字级对齐 WebUI Modal ─────────────────
  need('R397', rename.includes("Text(this.dialogTitle()).key(this.titleKey)\n          .fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)\n          .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)"),
    'RenameDialog 标题未取 desktop_surface_label_primary');
  const removalTop = sliceBetween(removal, 'Column({ space: 12 }) {', ['Column() {']);
  need('R397', removalTop.length > 0 &&
    removalTop.includes("Text(this.menuLabels().deleteWorkspace).key('desktopWorkspaceRemovalTitle')") &&
    removalTop.includes(".fontWeight(FontWeight.Medium)\n            .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)") &&
    removalTop.includes("Text(desktopWorkspaceActionName(this.labels().removeDescription, this.title))") &&
    removalTop.includes(".fontColor($r('app.color.desktop_surface_label_primary')).width('100%')"),
    'RemovalDialog 标题/描述未取 label-primary（头部与描述 gap 12）');
  need('R397', removal.includes("Text(this.labels().removePending).key('desktopWorkspaceRemovalPending')\n              .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)\n              .fontColor($r('app.color.desktop_surface_label_secondary'))") &&
    removal.includes("Text(this.problem).key('desktopWorkspaceRemovalProblem')\n            .fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)\n            .fontColor($r('app.color.desktop_state_error_primary')).width('100%').margin({ top: 8 })") &&
    !removal.includes('Fs.COMPACT'),
    'RemovalDialog 等待/失败文字未对齐 12/18（label-secondary / error + 8 margin-top）');
  need('R397', removal.includes("}.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 20 })") &&
    removal.includes("}.width('100%').justifyContent(FlexAlign.End).margin({ top: 20 })"),
    'RemovalDialog description→body→footer 未保持 20/20（空 body 占位、footer 再隔 20）');

  return fails;
}

export function selfTest(data) {
  const arms = [
    {
      name: 'B-03 Rename 根 space 回退 13',
      expect: /\[B-03\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename, 'Column({ space: 20 }) {', 'Column({ space: 13 }) {', 'rename root space') }),
    },
    {
      name: 'B-03 Rename 输入描边回退 workspace_border',
      expect: /\[B-03\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename,
        ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4'), radius: 16 })",
        ".border({ width: 0.5, color: $r('app.color.workspace_border'), radius: 16 })", 'rename border') }),
    },
    {
      name: 'B-03 Rename 内层 gap 被改 16',
      expect: /\[B-03\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename, 'Column({ space: 8 }) {', 'Column({ space: 16 }) {', 'rename inner gap') }),
    },
    {
      name: 'B-03 Rename 错误 margin top 8 复活',
      expect: /\[B-03\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename,
        ".key('desktopWorkspaceRenameDuplicate').fontSize(Fs.CAPTION).lineHeight(18).width('100%')\n            .fontColor($r('app.color.desktop_state_error_primary'))",
        ".key('desktopWorkspaceRenameDuplicate').fontSize(Fs.CAPTION).lineHeight(18).width('100%')\n            .fontColor($r('app.color.desktop_state_error_primary')).margin({ top: 8 })", 'rename error margin') }),
    },
    {
      name: 'REGRESS Rename a11y 描述被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename, '.accessibilityDescription(this.inputDescription())', '', 'rename desc') }),
    },
    {
      name: 'REGRESS Rename DIALOG 角色被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename, '.accessibilityRole(AccessibilityRoleType.DIALOG)', '', 'rename role') }),
    },
    {
      name: 'B-04 Feedback 缺 cornerRadius',
      expect: /\[B-04\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace, 'autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,\n        backgroundColor: material === undefined ? $r(\'app.color.workspace_panel\') : undefined,\n        onDidDisappear: (): void => {\n          if (version === this.feedbackDialogVersion) {',
        'autoCancel: true, systemMaterial: material,\n        backgroundColor: material === undefined ? $r(\'app.color.workspace_panel\') : undefined,\n        onDidDisappear: (): void => {\n          if (version === this.feedbackDialogVersion) {', 'feedback corner') }),
    },
    {
      name: 'B-04 SessionLog 缺 cornerRadius',
      expect: /\[B-04\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace, 'autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,\n        backgroundColor: material === undefined ? $r(\'app.color.workspace_panel\') : undefined,\n        onDidDisappear: (): void => {\n          if (version !== this.logDialogVersion) { return; }',
        'autoCancel: true, systemMaterial: material,\n        backgroundColor: material === undefined ? $r(\'app.color.workspace_panel\') : undefined,\n        onDidDisappear: (): void => {\n          if (version !== this.logDialogVersion) { return; }', 'log corner') }),
    },
    {
      name: 'B-04 AccountDialog 缺 cornerRadius',
      expect: /\[B-04\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace, 'autoCancel: true,\n        cornerRadius: DESKTOP_RADIUS_PANEL,\n        systemMaterial: material,', 'autoCancel: true,\n        systemMaterial: material,', 'account corner') }),
    },
    {
      name: 'B-04 Account 宽度被擅改',
      expect: /\[B-04\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace, 'width: Math.max(220, Math.min(440, this.workbenchWidth - 48)),\n        autoCancel: true,\n        cornerRadius: DESKTOP_RADIUS_PANEL,',
        'width: Math.max(220, Math.min(380, this.workbenchWidth - 48)),\n        autoCancel: true,\n        cornerRadius: DESKTOP_RADIUS_PANEL,', 'account width') }),
    },
    {
      name: 'B-11 Folder 根 space 回退 13',
      expect: /\[B-11\]/,
      mutate: (d) => ({ folder: replaceOnce(d.folder, 'Column({ space: 20 }) {', 'Column({ space: 13 }) {', 'folder root space') }),
    },
    {
      name: 'B-11 Folder 标题回退 TITLE_M',
      expect: /\[B-11\]/,
      mutate: (d) => ({ folder: replaceOnce(d.folder, '.fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)', '.fontSize(Fs.TITLE_M).fontWeight(FontWeight.Medium)', 'folder title size') }),
    },
    {
      name: 'B-11 Folder 标题回退 600',
      expect: /\[B-11\]/,
      mutate: (d) => ({ folder: replaceOnce(d.folder, '.fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)', '.fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(600)', 'folder title weight') }),
    },
    {
      name: 'B-11 Workspace 调用处宽度回退 440',
      expect: /\[B-11\]/,
      mutate: (d) => ({ workspace: replaceOnce(d.workspace, 'width: Math.max(220, Math.min(380, this.workbenchWidth - 48)),\n        // WebUI WorkspacePicker.tsx:244-255', 'width: Math.max(220, Math.min(440, this.workbenchWidth - 48)),\n        // WebUI WorkspacePicker.tsx:244-255', 'folder width') }),
    },
    {
      name: 'REGRESS Folder 按钮变体被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ folder: replaceOnce(d.folder, "label: $r('app.string.desktop_workspace_picker_retry'), variant: DesktopDialogButtonVariant.PRIMARY", "label: $r('app.string.desktop_workspace_picker_retry'), variant: DesktopDialogButtonVariant.GHOST", 'folder retry variant') }),
    },
    {
      name: 'B-12 Transfer 标题回退 18/26/600',
      expect: /\[B-12\]/,
      mutate: (d) => ({ transfer: replaceOnce(d.transfer, "Text($r('app.string.desktop_timeline_import_tree')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).width('100%')", "Text($r('app.string.desktop_timeline_import_tree')).fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600).width('100%')", 'transfer title') }),
    },
    {
      name: 'B-12 Remove 标题回退 18/26/600',
      expect: /\[B-12\]/,
      mutate: (d) => ({ remove: replaceOnce(d.remove, "Text($r('app.string.desktop_timeline_remove_tree')).fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium).width('100%')", "Text($r('app.string.desktop_timeline_remove_tree')).fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600).width('100%')", 'remove title') }),
    },
    {
      name: 'B-12 Transfer 无关 space 12 被改 20',
      expect: /\[B-12\]/,
      mutate: (d) => ({ transfer: replaceOnce(d.transfer, 'Column({ space: 12 }) {', 'Column({ space: 20 }) {', 'transfer space') }),
    },
    {
      name: 'REGRESS Transfer onImport 调用被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ transfer: replaceOnce(d.transfer, 'const error = await this.onImport(request);', 'const error = "";', 'transfer onImport') }),
    },
    {
      name: 'R397 Rename 标题丢 label-primary',
      expect: /\[R397\]/,
      mutate: (d) => ({ rename: replaceOnce(d.rename,
        ".fontWeight(FontWeight.Medium)\n          .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)",
        '.fontWeight(FontWeight.Medium).layoutWeight(1)', 'rename title color') }),
    },
    {
      name: 'R397 Removal 标题丢 label-primary',
      expect: /\[R397\]/,
      mutate: (d) => ({ removal: replaceOnce(d.removal,
        ".fontWeight(FontWeight.Medium)\n            .fontColor($r('app.color.desktop_surface_label_primary')).layoutWeight(1)",
        '.fontWeight(FontWeight.Medium).layoutWeight(1)', 'removal title color') }),
    },
    {
      name: 'R397 Removal 头部 gap 回退 20',
      expect: /\[R397\]/,
      mutate: (d) => ({ removal: replaceOnce(d.removal, 'Column({ space: 12 }) {', 'Column({ space: 20 }) {', 'removal head gap') }),
    },
    {
      name: 'R397 Removal 等待字级回退 Fs.COMPACT',
      expect: /\[R397\]/,
      mutate: (d) => ({ removal: replaceOnce(d.removal,
        ".fontSize(Fs.CAPTION).lineHeight(Fs.CAPTION * Lh.BODY)\n              .fontColor($r('app.color.desktop_surface_label_secondary'))",
        ".fontSize(Fs.COMPACT).lineHeight(Fs.CAPTION * Lh.BODY)\n              .fontColor($r('app.color.desktop_surface_label_secondary'))", 'removal pending size') }),
    },
    {
      name: 'R397 Removal 错误文字丢 margin-top 8',
      expect: /\[R397\]/,
      mutate: (d) => ({ removal: replaceOnce(d.removal,
        ".fontColor($r('app.color.desktop_state_error_primary')).width('100%').margin({ top: 8 })",
        ".fontColor($r('app.color.desktop_state_error_primary')).width('100%')", 'removal error margin') }),
    },
    {
      name: 'R397 Removal footer 丢 margin-top 20',
      expect: /\[R397\]/,
      mutate: (d) => ({ removal: replaceOnce(d.removal,
        "}.width('100%').justifyContent(FlexAlign.End).margin({ top: 20 })",
        "}.width('100%').justifyContent(FlexAlign.End)", 'removal footer margin') }),
    },
    {
      name: 'REGRESS Remove onRemove/onExport 分支被改',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ remove: replaceOnce(d.remove, 'const error = await (remove ? this.onRemove() : this.onExport());', 'const error = await this.onExport();', 'remove perform') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = { ...data, ...arm.mutate(data) };
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = Object.keys(mutated).some((k) => mutated[k] !== data[k]);
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let data;
  try {
    data = load();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(2);
  }
  const fails = judge(data);
  if (fails.length > 0) {
    for (const fail of fails) console.error('FAIL ' + fail);
    console.error(`FAIL R55-3 UI D1 弹窗（B-03/04/11/12）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R55-3 UI D1 弹窗：圆角 28 / 宽 min(380, wb-48) / 标题 16-24-500 / 间距 20-8 对齐 + 旧回归保留');
}