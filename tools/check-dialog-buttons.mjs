#!/usr/bin/env node
/**
 * 门禁：无主通用对话框按钮对齐随包 WebUI `Button md`（2026-12-16 第 2 轮）。
 *
 * 真源：
 *   - `dsh-client-ui-primitives/src/client/Button.module.css`
 *     `.button` 14/22、padding 0 14、radius-md 12、disabled opacity 0.4；`.md` height 36；
 *     `.primary` = button-primary-fill（brand-primary）与 label-primary-foreground；
 *     `.outline` = 透明底 + 0.5 border-l3 内描边、hover interactive-bg-hover；
 *     `.ghost` = 透明底、hover interactive-bg-hover、active interactive-bg-active。
 *   - `dsh-client-ui-settings-models/ModelsSection.module.css:157-199` secondaryButton/primaryButton。
 *   - 实例：WorkspaceDialogs.tsx、WorkspacePicker.tsx、TreeTransfer.tsx、Reference.tsx、
 *     DeepSeekOnboardingDialog/EditorFooter、dsh-session-log-export Dialog.tsx。
 *   - 错误色/危险动作文字：`--dsw-alias-state-error-primary` → `desktop_state_error_primary`。
 *
 * 用法：
 *   node tools/check-dialog-buttons.mjs
 *   node tools/check-dialog-buttons.mjs --self-test
 *
 * 退出码：0 通过；1 判定红；3 自检变异体没判红（门禁没牙）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'entry/src/main/ets/desktop/';
const SHARED = `${DIR}DesktopDialogButton.ets`;

const DIALOGS = {
  [DIR + 'DesktopRenameDialog.ets']: {
    errorCount: 2,
    buttons: [
      { key: 'desktopWorkspaceRenameCancel', variant: 'OUTLINE', disabled: 'isDisabled: this.pending', activate: 'activate: this.onCancel' },
      { key: 'desktopWorkspaceRenameConfirm', variant: 'PRIMARY', disabled: 'isDisabled: !this.ready()', activate: 'activate: (): void => { this.submit(); }' },
    ],
  },
  [DIR + 'DesktopWorkspaceRemovalDialog.ets']: {
    errorCount: 1,
    buttons: [
      { key: 'desktopWorkspaceRemovalCancel', variant: 'OUTLINE', disabled: 'isDisabled: this.pending', activate: 'activate: this.onCancel' },
      { key: 'desktopWorkspaceRemovalConfirm', variant: 'OUTLINE', danger: true, disabled: 'isDisabled: this.pending', activate: 'activate: this.onConfirm' },
    ],
  },
  [DIR + 'DesktopTimelineRemoveDialog.ets']: {
    errorCount: 1,
    buttons: [
      { key: 'desktopTimelineRemoveExport', variant: 'GHOST', disabled: 'isDisabled: this.busy', activate: 'activate: (): void => { this.perform(false); }' },
      { key: 'desktopTimelineRemoveCancel', variant: 'GHOST', disabled: 'isDisabled: this.busy', activate: 'activate: this.onClose' },
      { key: 'desktopTimelineRemoveConfirm', variant: 'OUTLINE', danger: true, disabled: 'isDisabled: this.busy || this.disabled', activate: 'activate: (): void => { this.perform(true); }' },
    ],
  },
  [DIR + 'DesktopTimelineTransferDialog.ets']: {
    errorCount: 1,
    buttons: [
      { key: 'desktopTimelineTransferChoose', variant: 'OUTLINE', disabled: 'isDisabled: this.busy', activate: 'activate: (): void => { this.choose(); }' },
      { key: 'desktopTimelineTransferCancel', variant: 'GHOST', disabled: 'isDisabled: this.busy', activate: 'activate: this.onClose' },
      { key: 'desktopTimelineTransferConfirm', variant: 'PRIMARY', disabled: 'isDisabled: this.busy || this.preview === undefined || this.running', activate: 'activate: (): void => { this.commitImport(); }' },
    ],
  },
  [DIR + 'DesktopWorkspaceFolderDialog.ets']: {
    errorCount: 1,
    buttons: [
      { key: 'desktopWorkspaceFolderErrorCancel', variant: 'OUTLINE', activate: 'activate: this.onClose' },
      { key: 'desktopWorkspaceFolderErrorRetry', variant: 'PRIMARY', disabled: 'isDisabled: !this.retryEnabled', activate: 'activate: this.onRetry' },
    ],
  },
  [DIR + 'DesktopDeepSeekKeyDialog.ets']: {
    errorCount: 1,
    buttons: [
      { key: 'desktopDeepSeekKeyLater', variant: 'SECONDARY', disabled: 'isDisabled: this.busy', activate: 'activate: (): void => { if (!this.busy) { this.onLater(); } }' },
      { key: 'desktopDeepSeekKeySave', variant: 'PRIMARY', disabled: 'isDisabled: !this.canSave()', activate: 'activate: (): void => { this.save(); }' },
    ],
  },
  [DIR + 'DesktopSessionLogDialog.ets']: {
    errorCount: 0,
    buttons: [
      { key: 'desktopLogDialogClose', variant: 'PRIMARY', activate: 'activate: (): void => { this.onClose(this.sessionId); }' },
    ],
  },
  [DIR + 'DesktopShortcutDialog.ets']: {
    // R510：唯一允许的 error-primary 用途是录制器失败态描边，不是危险按钮文字。
    errorCount: 1,
    errorAnchor: /\.border\(\{ width: this\.failed \? 1 : 0\.5, color: this\.failed \? \$r\('app\.color\.desktop_state_error_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\) \}\)/,
    buttons: [
      { key: 'desktopShortcutCancelReset', variant: 'GHOST', disabled: 'isDisabled: this.busy', defaultFocus: true, activate: 'activate: (): void => { this.dismiss(); }' },
      { key: 'desktopShortcutConfirmReset', variant: 'PRIMARY', disabled: 'isDisabled: this.busy || !this.readable', activate: 'activate: (): void => { this.persist([], true); }' },
    ],
  },
};

/** 共享按钮自身必须保留的 md 几何、色彩与交互契约。 */
const SHARED_RULES = [
  ['import Fs/Radius', /import \{ Fs, Radius \} from 'appstate';/],
  ['标签 Props', /@Prop label: ResourceStr = '';/],
  ['变体枚举', /export enum DesktopDialogButtonVariant/],
  ['普通按钮壳（非胶囊）', /type: ButtonType\.Normal/],
  ['ButtonStyleMode.NORMAL', /buttonStyle: ButtonStyleMode\.NORMAL/],
  ['key 透传', /\.key\(this\.buttonKey\)/],
  ['高度 36', /\.height\(36\)/],
  ['左右内边距 14 / 上下 0', /\.padding\(\{ left: 14, right: 14, top: 0, bottom: 0 \}\)/],
  ['圆角 radius-md（Radius.M = 12）', /\.borderRadius\(Radius\.M\)/],
  ['字号 14（Fs.SECONDARY）', /\.fontSize\(Fs\.SECONDARY\)/],
  ['行高 22', /\.lineHeight\(22\)/],
  ['常规字重 400', /\.fontWeight\(FontWeight\.Regular\)/],
  ['主按钮背景 brand-primary/label-primary', /\$r\('app\.color\.desktop_surface_label_primary'\)/],
  ['主按钮文字 label-primary-foreground', /\$r\('app\.color\.desktop_surface_label_primary_foreground'\)/],
  ['主按钮 hover button-primary-hover', /\$r\('app\.color\.desktop_approval_primary_hover'\)/],
  ['outline 0.5 发丝描边', /width: this\.bordered\(\) \? 0\.5 : 0/],
  ['outline 描边色 border-l3', /\$r\('app\.color\.desktop_hairline_l3'\)/],
  ['边框自带 radius（后置 border 会重置 Button 圆角）', /radius: Radius\.M/],
  ['outline/ghost hover 用 interactive-bg-hover', /\$r\('app\.color\.desktop_surface_hover'\)/],
  ['ghost active 用 interactive-bg-active', /\$r\('app\.color\.desktop_surface_active'\)/],
  ['secondary hover 用 hover-solid', /\$r\('app\.color\.desktop_surface_hover_solid'\)/],
  ['禁用 opacity 0.4', /\.opacity\(this\.isDisabled \? 0\.4 : 1\)/],
  ['enabled 绑定', /\.enabled\(!this\.isDisabled\)/],
  ['危险文字取 state-error-primary 且仅可用态', /if \(this\.dangerText && !this\.isDisabled\) \{ return \$r\('app\.color\.desktop_state_error_primary'\); \}/],
  ['默认焦点透传', /\.defaultFocus\(this\.takeDefaultFocus\)/],
  ['hover 状态', /\.onHover\(\(isHover: boolean\): void =>/],
  ['按下状态', /\.onTouch\(\(event: TouchEvent\): void =>/],
  ['关闭系统 hover 叠加', /\.hoverEffect\(HoverEffect\.None\)/],
];

function blocksOf(text) {
  const out = [];
  const re = /DesktopDialogButton\(\{([\s\S]*?)\n\s*\}\)/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1].replace(/\s+/g, ' ').trim());
  return out;
}

export function judge(texts) {
  const problems = [];

  const shared = texts[SHARED];
  if (typeof shared !== 'string') {
    problems.push(`✗ 共享按钮缺失：${SHARED}`);
  } else {
    for (const [label, re] of SHARED_RULES) {
      if (!re.test(shared)) problems.push(`✗ DesktopDialogButton：缺少「${label}」`);
    }
  }

  for (const [file, spec] of Object.entries(DIALOGS)) {
    const text = texts[file];
    const name = file.slice(file.lastIndexOf('/') + 1, -4);
    if (typeof text !== 'string') {
      problems.push(`✗ ${name}：文件缺失`);
      continue;
    }
    if (!/import \{ DesktopDialogButton, DesktopDialogButtonVariant \} from '\.\/DesktopDialogButton';/.test(text)) {
      problems.push(`✗ ${name}：未引入 DesktopDialogButton`);
    }
    if (text.includes('workspace_status_error')) {
      problems.push(`✗ ${name}：仍残留 workspace_status_error`);
    }
    const errCount = (text.match(/app\.color\.desktop_state_error_primary/g) || []).length;
    if (errCount !== spec.errorCount) {
      problems.push(`✗ ${name}：desktop_state_error_primary 使用 ${errCount} 处，期望 ${spec.errorCount} 处`);
    }
    if (spec.errorAnchor && !spec.errorAnchor.test(text)) {
      problems.push(`✗ ${name}：desktop_state_error_primary 用途不符（仅允许 R510 录制器失败态描边）`);
    }
    const blocks = blocksOf(text);
    if (blocks.length !== spec.buttons.length) {
      problems.push(`✗ ${name}：DesktopDialogButton 调用 ${blocks.length} 处，期望 ${spec.buttons.length} 处`);
    }
    const seen = new Set();
    for (const b of spec.buttons) {
      const keyHits = (text.match(new RegExp(`'${b.key}'`, 'g')) || []).length;
      if (keyHits !== 1) {
        problems.push(`✗ ${name}：按钮键 ${b.key} 出现 ${keyHits} 次，期望 1 次（不得同时残留旧 Button）`);
      }
      const block = blocks.find((x) => x.includes(`buttonKey: '${b.key}'`));
      if (!block) {
        problems.push(`✗ ${name}：缺少按钮 ${b.key}`);
        continue;
      }
      if (seen.has(b.key)) problems.push(`✗ ${name}：按钮键重复 ${b.key}`);
      seen.add(b.key);
      const vm = block.match(/variant: DesktopDialogButtonVariant\.([A-Z]+)/);
      if (!vm || vm[1] !== b.variant) {
        problems.push(`✗ ${name}：${b.key} 变体 ${vm ? vm[1] : '缺失'}，期望 ${b.variant}`);
      }
      if (Boolean(b.danger) !== /dangerText:\s*true/.test(block)) {
        problems.push(`✗ ${name}：${b.key} dangerText 应为 ${Boolean(b.danger)}`);
      }
      if (b.disabled && !block.includes(b.disabled)) {
        problems.push(`✗ ${name}：${b.key} 缺少原可用性判断（${b.disabled}）`);
      }
      if (!b.disabled && /isDisabled:/.test(block)) {
        problems.push(`✗ ${name}：${b.key} 不应带 isDisabled`);
      }
      if (b.defaultFocus !== undefined && b.defaultFocus !== /takeDefaultFocus:\s*true/.test(block)) {
        problems.push(`✗ ${name}：${b.key} 默认焦点应保持 ${Boolean(b.defaultFocus)}`);
      }
      if (b.onClick && !block.includes(b.onClick)) {
        problems.push(`✗ ${name}：${b.key} 回调被改动（期望 ${b.onClick}）`);
      }
    }
    for (const b of blocks) {
      const km = b.match(/buttonKey: '([^']+)'/);
      if (!km || !spec.buttons.some((x) => x.key === km[1])) {
        problems.push(`✗ ${name}：出现未登记的按钮 ${km ? km[1] : '（无 buttonKey）'}`);
      }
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

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log(`PASS dialog-buttons（${Object.keys(DIALOGS).length} 个对话框 + 共享 Button md）`);

if (process.argv.includes('--self-test')) {
  const shared = SHARED;
  const rename = DIR + 'DesktopRenameDialog.ets';
  const removal = DIR + 'DesktopWorkspaceRemovalDialog.ets';
  const tRemove = DIR + 'DesktopTimelineRemoveDialog.ets';
  const tTransfer = DIR + 'DesktopTimelineTransferDialog.ets';
  const folder = DIR + 'DesktopWorkspaceFolderDialog.ets';
  const key = DIR + 'DesktopDeepSeekKeyDialog.ets';
  const log = DIR + 'DesktopSessionLogDialog.ets';
  const shortcut = DIR + 'DesktopShortcutDialog.ets';
  const rep = (file, from, to) => (all) => ({ ...all, [file]: all[file].replace(from, to) });
  const mutations = [
    [shared, rep(shared, '.height(36)', '.height(40)'), /高度 36/],
    [shared, rep(shared, '.borderRadius(Radius.M)', '.borderRadius(Radius.S)'), /圆角 radius-md/],
    [shared, (all) => ({ ...all, [shared]: all[shared].replaceAll('.fontSize(Fs.SECONDARY)', '.fontSize(Fs.CAPTION)') }), /字号 14/],
    [shared, rep(shared, '.lineHeight(22)', '.lineHeight(20)'), /行高 22/],
    [shared, rep(shared, 'left: 14, right: 14', 'left: 12, right: 12'), /内边距 14/],
    [shared, rep(shared, ".fontWeight(FontWeight.Regular)", ".fontWeight(FontWeight.Medium)"), /字重 400/],
    [shared, rep(shared, "return $r('app.color.desktop_surface_label_primary_foreground');", "return $r('app.color.desktop_surface_label_primary');"), /label-primary-foreground/],
    [shared, rep(shared, "$r('app.color.desktop_approval_primary_hover')", "$r('app.color.desktop_surface_hover')"), /button-primary-hover/],
    [shared, rep(shared, 'width: this.bordered() ? 0.5 : 0', 'width: this.bordered() ? 1 : 0'), /0\.5 发丝描边/],
    [shared, rep(shared, "$r('app.color.desktop_hairline_l3')", "$r('sys.color.comp_divider')"), /border-l3/],
    [shared, rep(shared, 'radius: Radius.M,\n      color: $r(\'app.color.desktop_hairline_l3\')', 'color: $r(\'app.color.desktop_hairline_l3\')'), /边框自带 radius/],
    [shared, rep(shared, "$r('app.color.desktop_surface_active')", 'Color.Transparent'), /interactive-bg-active/],
    [shared, rep(shared, "$r('app.color.desktop_surface_hover_solid')", "$r('app.color.desktop_surface_hover')"), /hover-solid/],
    [shared, rep(shared, '.opacity(this.isDisabled ? 0.4 : 1)', '.opacity(this.isDisabled ? 0.5 : 1)'), /opacity 0\.4/],
    [shared, rep(shared, 'if (this.dangerText && !this.isDisabled)', 'if (this.dangerText)'), /仅可用态/],
    [shared, rep(shared, '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)'), /关闭系统 hover 叠加/],
    [shared, rep(shared, '.enabled(!this.isDisabled)', '.enabled(true)'), /enabled 绑定/],
    [shared, rep(shared, '.onHover((isHover: boolean): void =>', '.onMouse((isHover: boolean): void =>'), /hover 状态/],
    [shared, rep(shared, 'label: ResourceStr', 'label: string'), /标签 Props/],
    [rename, rep(rename, 'variant: DesktopDialogButtonVariant.PRIMARY,\n          isDisabled: !this.ready()', 'variant: DesktopDialogButtonVariant.OUTLINE,\n          isDisabled: !this.ready()'), /desktopWorkspaceRenameConfirm 变体/],
    [rename, rep(rename, "app.color.desktop_state_error_primary", "app.color.workspace_status_error"), /workspace_status_error/],
    [removal, rep(removal, 'variant: DesktopDialogButtonVariant.OUTLINE, dangerText: true', 'variant: DesktopDialogButtonVariant.OUTLINE'), /desktopWorkspaceRemovalConfirm dangerText/],
    [removal, rep(removal, 'buttonKey: \'desktopWorkspaceRemovalConfirm\'', 'buttonKey: \'desktopWorkspaceRemovalGone\''), /未登记|缺少按钮/],
    [tRemove, rep(tRemove, 'desktop_timeline_export_tree\'), variant: DesktopDialogButtonVariant.GHOST', 'desktop_timeline_export_tree\'), variant: DesktopDialogButtonVariant.OUTLINE'), /desktopTimelineRemoveExport 变体/],
    [tRemove, rep(tRemove, 'dangerText: true, isDisabled: this.busy || this.disabled', 'isDisabled: this.busy'), /desktopTimelineRemoveConfirm dangerText/],
    [tRemove, rep(tRemove, 'isDisabled: this.busy || this.disabled', 'isDisabled: this.busy'), /可用性判断/],
    [tTransfer, rep(tTransfer, 'desktop_timeline_discussion_cancel\'), variant: DesktopDialogButtonVariant.GHOST', 'desktop_timeline_discussion_cancel\'), variant: DesktopDialogButtonVariant.OUTLINE'), /desktopTimelineTransferCancel 变体/],
    [tTransfer, rep(tTransfer, 'desktop_timeline_import_tree\'), variant: DesktopDialogButtonVariant.PRIMARY', 'desktop_timeline_import_tree\'), variant: DesktopDialogButtonVariant.OUTLINE'), /desktopTimelineTransferConfirm 变体/],
    [tTransfer, rep(tTransfer, "app.color.desktop_state_error_primary", "app.color.workspace_status_error"), /workspace_status_error/],
    [folder, rep(folder, 'desktop_workspace_picker_retry\'), variant: DesktopDialogButtonVariant.PRIMARY', 'desktop_workspace_picker_retry\'), variant: DesktopDialogButtonVariant.OUTLINE'), /desktopWorkspaceFolderErrorRetry 变体/],
    [folder, rep(folder, "app.color.desktop_state_error_primary", "sys.color.font_secondary"), /desktop_state_error_primary 使用/],
    [key, rep(key, 'desktop_deepseek_setup_later\'), variant: DesktopDialogButtonVariant.SECONDARY', 'desktop_deepseek_setup_later\'), variant: DesktopDialogButtonVariant.OUTLINE'), /desktopDeepSeekKeyLater 变体/],
    [key, rep(key, 'variant: DesktopDialogButtonVariant.PRIMARY, isDisabled: !this.canSave()', 'variant: DesktopDialogButtonVariant.OUTLINE, isDisabled: !this.canSave()'), /desktopDeepSeekKeySave 变体/],
    [key, rep(key, "app.color.desktop_state_error_primary", "app.color.workspace_status_error"), /workspace_status_error/],
    [log, rep(log, 'desktop_log_close\'), variant: DesktopDialogButtonVariant.PRIMARY', 'desktop_log_close\'), variant: DesktopDialogButtonVariant.OUTLINE'), /desktopLogDialogClose 变体/],
    [shortcut, rep(shortcut, "variant: DesktopDialogButtonVariant.GHOST, isDisabled: this.busy,\n        buttonKey: 'desktopShortcutCancelReset', takeDefaultFocus: true", "variant: DesktopDialogButtonVariant.OUTLINE, isDisabled: this.busy,\n        buttonKey: 'desktopShortcutCancelReset', takeDefaultFocus: true"), /desktopShortcutCancelReset 变体/],
    [shortcut, rep(shortcut, 'buttonKey: \'desktopShortcutCancelReset\', takeDefaultFocus: true', 'buttonKey: \'desktopShortcutCancelReset\''), /默认焦点/],
    [shortcut, rep(shortcut, 'isDisabled: this.busy || !this.readable', 'isDisabled: this.busy'), /可用性判断/],
    [shortcut, rep(shortcut, "$r('app.color.desktop_state_error_primary')", "$r('app.color.desktop_surface_label_tertiary')"), /desktop_state_error_primary 使用 0 处/],
    [shortcut, rep(shortcut, "color: this.failed ? $r('app.color.desktop_state_error_primary') : $r('app.color.desktop_hairline_l4')", "color: $r('app.color.desktop_state_error_primary')"), /desktop_state_error_primary 用途不符/],
    [shortcut, rep(shortcut, "this.failed ? $r('app.color.desktop_state_warn_label')", "this.failed ? $r('app.color.desktop_state_error_primary')"), /desktop_state_error_primary 使用 2 处/],
    [rename, (all) => ({ ...all, [rename]: all[rename].replace(/      DesktopDialogButton\(\{\n          label: this\.labels\(\)\.cancel[\s\S]*?\n        \}\)\n/, '') }), /调用 1 处|缺少按钮/],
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