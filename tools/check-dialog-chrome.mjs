#!/usr/bin/env node
/**
 * 门禁：通用对话框关闭钮与 Modal 无障碍角色（2026-12-16 第 4 轮，a11y 审计 #4 / #9）。
 *
 * 真源：
 *   - `dsh-client-ui-primitives/src/client/Modal.module.css:102-121`
 *     `.close` 28×28、`border-radius: var(--dsw-radius-sm)`、透明底、`color: label-secondary`；
 *     `:hover { background: var(--dsw-alias-interactive-bg-hover) }`（→ `desktop_surface_hover`）；
 *     `:focus-visible` 走 `focus.css:10-13`。
 *   - `dsh-client-ui-primitives/src/client/Modal.tsx:62-70`
 *     卡片 `role="dialog" aria-modal="true" aria-label={title}`。
 *   - 实例：WorkspaceDialogs.tsx:80,115（重命名 / 删除工作区）、WorkspacePicker.tsx:244（文件夹错误）、
 *     dsh-session-log-export Dialog.tsx（会话日志）、FeedbackDialog（反馈）。
 *
 * 判据（5 个通用对话框）：
 *   1. 关闭钮：`Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })`，
 *      保留 28×28、padding(0)、`borderRadius(Radius.S)`；不得残留 `ButtonType.Circle`。
 *   2. 关闭钮交互：`hoverEffect(HoverEffect.None)` + `onHover` 写入 `closeHovered`，
 *      背景在 `desktop_surface_hover` / `Color.Transparent` 间切换；图标 hover 不改色。
 *      Modal `.close` 的 `color: label-secondary` 精确取 `desktop_surface_label_secondary`
 *      （R144 的 DesktopRenameDialog 与 R397 的 DesktopWorkspaceRemovalDialog）。
 *   3. 关闭钮行为：保留点击关闭回调、原有无障碍名称、原有可用性判断（pending 时禁用）与既有 key。
 *   4. Modal 根：`.accessibilityRole(AccessibilityRoleType.DIALOG)` 且
 *      `.accessibilityText(<既有标题资源或既有本地化标题表达式>)`；保留视觉标题与标题 key。
 *
 * 用法：
 *   node tools/check-dialog-chrome.mjs
 *   node tools/check-dialog-chrome.mjs --self-test
 *
 * 退出码：0 通过；1 判定红；3 自检变异体没判红（门禁没牙）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'entry/src/main/ets/desktop/';

const DIALOGS = {
  [DIR + 'DesktopRenameDialog.ets']: {
    titleKey: 'this.titleKey',
    closeA11y: 'this.labels().close',
    closeClick: '.onClick(this.onCancel)',
    closeDisabled: '.enabled(!this.pending)',
    closeIcon: 'secondary',
    rootTitle: 'this.dialogTitle()',
  },
  [DIR + 'DesktopWorkspaceRemovalDialog.ets']: {
    titleKey: "'desktopWorkspaceRemovalTitle'",
    closeA11y: 'this.labels().close',
    closeClick: '.onClick(this.onCancel)',
    closeDisabled: '.enabled(!this.pending)',
    closeIcon: 'secondary',
    rootTitle: 'this.menuLabels().deleteWorkspace',
  },
  [DIR + 'DesktopSessionLogDialog.ets']: {
    titleKey: "'desktopLogDialogTitle'",
    closeA11y: "$r('app.string.a11y_close_session_log')",
    closeClick: '.onClick((): void => { this.onClose(this.sessionId); })',
    closeDisabled: null,
    rootTitle: 'this.title()',
  },
  [DIR + 'DesktopWorkspaceFolderDialog.ets']: {
    titleKey: "'desktopWorkspaceFolderErrorTitle'",
    closeA11y: "$r('app.string.a11y_close_rename')",
    closeClick: '.onClick(this.onClose)',
    closeDisabled: null,
    rootTitle: "$r('app.string.desktop_workspace_picker_folder_error')",
  },
  [DIR + 'DesktopFeedbackDialog.ets']: {
    titleKey: "'desktopFeedbackDialogTitle'",
    closeA11y: "$r('app.string.a11y_close_feedback')",
    closeClick: '.onClick(this.onClose)',
    closeDisabled: null,
    closeKey: "'desktopFeedbackClose'",
    rootTitle: "$r('app.string.desktop_feedback_title')",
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

function matchParen(text, i) {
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
    if (c === '(') d++;
    else if (c === ')') { d--; if (d === 0) return j; }
  }
  return text.length - 1;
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

/** 取关闭钮（含 dsh_dock_close 的 Button）自身属性链；builder 子块挖空但保留 Image 链。 */
function closeChainOf(text) {
  const imgIdx = text.indexOf('dsh_dock_close');
  if (imgIdx < 0) return null;
  const btnIdx = text.lastIndexOf('Button(', imgIdx);
  if (btnIdx < 0) return null;
  const openParen = text.indexOf('(', btnIdx);
  const closeParen = matchParen(text, openParen);
  let i = closeParen + 1;
  let last = closeParen;
  let chain = text.slice(btnIdx, closeParen + 1);
  for (;;) {
    const j = skipNoise(text, i);
    if (text[j] === undefined) break;
    if (text[j] === '{') {
      const e = matchBrace(text, j);
      chain += ' ' + text.slice(j, e + 1).replace(/\s+/g, ' ');
      last = e; i = e + 1; continue;
    }
    if (text[j] === '.') {
      let k = j + 1;
      while (k < text.length && /[\w$]/.test(text[k])) k++;
      const after = skipNoise(text, k);
      if (text[after] === '(') {
        const e = matchParen(text, after);
        chain += text.slice(j, e + 1).replace(/\s+/g, ' ');
        last = e; i = e + 1;
        const nb = skipNoise(text, i);
        if (text[nb] === '{') {
          const be = matchBrace(text, nb);
          chain += ' ' + text.slice(nb, be + 1).replace(/\s+/g, ' ');
          last = be; i = be + 1;
        }
        continue;
      }
      if (text[after] === '{') {
        const e = matchBrace(text, after);
        chain += ' ' + text.slice(j, e + 1).replace(/\s+/g, ' ');
        last = e; i = e + 1; continue;
      }
      chain += text.slice(j, k);
      last = k - 1; i = k; continue;
    }
    break;
  }
  return chain;
}

function argOf(text, method) {
  const needle = `.${method}(`;
  const at = text.indexOf(needle);
  if (at < 0) return null;
  const open = at + needle.length - 1;
  const close = matchParen(text, open);
  return text.slice(open + 1, close);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function judge(texts) {
  const problems = [];

  for (const [file, spec] of Object.entries(DIALOGS)) {
    const text = texts[file];
    const name = file.slice(file.lastIndexOf('/') + 1, -4);
    if (typeof text !== 'string') {
      problems.push(`✗ ${name}：文件缺失`);
      continue;
    }

    if (text.includes('ButtonType.Circle')) {
      problems.push(`✗ ${name}：仍残留 ButtonType.Circle（Modal 关闭钮须为圆角方形 Normal）`);
    }
    if (text.includes('AccessibilityRoleType.ALERT_DIALOG')) {
      problems.push(`✗ ${name}：WebUI 该弹层是标准 role="dialog"，不应使用 ALERT_DIALOG`);
    }

    const chain = closeChainOf(text);
    if (!chain) {
      problems.push(`✗ ${name}：找不到关闭钮（dsh_dock_close）`);
    } else {
      if (!/^Button\(\{\s*type:\s*ButtonType\.Normal,\s*buttonStyle:\s*ButtonStyleMode\.TEXTUAL\s*\}\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮须为 Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })`);
      }
      if (!/\.width\(28\)\.height\(28\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮尺寸须保留 28×28`);
      }
      if (!/\.padding\(0\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮须保留 padding(0)`);
      }
      if (!/\.borderRadius\(Radius\.S\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮圆角须为 radius-sm（Radius.S）`);
      }
      if (!/\.hoverEffect\(HoverEffect\.None\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮须 hoverEffect(HoverEffect.None)`);
      }
      if (/\.hoverEffect\(HoverEffect\.(Auto|Highlight|Scale)\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮不得保留系统 hover 动效（Auto/Highlight/Scale）`);
      }
      if (!/\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)/.test(chain)) {
        problems.push(`✗ ${name}：关闭钮缺少 onHover 写入 closeHovered`);
      }
      if (!/@State private closeHovered: boolean = false;/.test(text)) {
        problems.push(`✗ ${name}：缺少 closeHovered 状态字段`);
      }
      const bg = argOf(chain, 'backgroundColor');
      if (bg === null || !bg.includes('closeHovered') || !bg.includes("app.color.desktop_surface_hover")
        || !bg.includes('Color.Transparent')) {
        problems.push(`✗ ${name}：关闭钮背景须在 desktop_surface_hover / Color.Transparent 间随 closeHovered 切换`);
      }
      const icon = argOf(chain, 'colorFilter');
      if (spec.closeIcon === 'secondary') {
        if (icon === null || !icon.includes('app.color.desktop_surface_label_secondary')
          || icon.includes('sys.color.font_') || icon.includes('closeHovered')) {
          problems.push(`✗ ${name}：关闭图标 colorFilter 须固定 desktop_surface_label_secondary（hover 只换底色）`);
        }
      } else if (icon === null || !icon.includes('closeHovered') || !icon.includes('sys.color.font_primary')
        || !icon.includes('sys.color.font_secondary')) {
        problems.push(`✗ ${name}：关闭图标 colorFilter 须在 font_primary / font_secondary 间随 closeHovered 切换`);
      }
      if (!chain.includes(`.accessibilityText(${spec.closeA11y})`)) {
        problems.push(`✗ ${name}：关闭钮无障碍名称被改动（期望 ${spec.closeA11y}）`);
      }
      if (!chain.includes(spec.closeClick)) {
        problems.push(`✗ ${name}：关闭钮点击回调被改动（期望 ${spec.closeClick}）`);
      }
      if (spec.closeDisabled !== null && !chain.includes(spec.closeDisabled)) {
        problems.push(`✗ ${name}：关闭钮可用性判断被改动（期望 ${spec.closeDisabled}）`);
      }
      if (spec.closeKey !== undefined && !chain.includes(`.key(${spec.closeKey})`)) {
        problems.push(`✗ ${name}：关闭钮 key 被改动（期望 ${spec.closeKey}）`);
      }
    }

    const roleRe = new RegExp(`\\.accessibilityRole\\(AccessibilityRoleType\\.DIALOG\\)\\s*\\.accessibilityText\\(${escapeRegExp(spec.rootTitle)}\\)`);
    if (!roleRe.test(text)) {
      problems.push(`✗ ${name}：Modal 根须带 accessibilityRole(DIALOG) 与 accessibilityText(${spec.rootTitle})`);
    }
    const roleCount = (text.match(/AccessibilityRoleType\.DIALOG/g) || []).length;
    if (roleCount !== 1) {
      problems.push(`✗ ${name}：AccessibilityRoleType.DIALOG 出现 ${roleCount} 次，期望 1 次`);
    }
    if (!text.includes(spec.titleKey)) {
      problems.push(`✗ ${name}：视觉标题锚点丢失（${spec.titleKey}）`);
    }
  }
  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.keys(DIALOGS)) {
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
console.log(`PASS dialog-chrome（${Object.keys(DIALOGS).length} 个通用对话框：关闭钮形状/尺寸/圆角/hover/图标色 + DIALOG 角色与标题）`);

if (process.argv.includes('--self-test')) {
  const rename = DIR + 'DesktopRenameDialog.ets';
  const removal = DIR + 'DesktopWorkspaceRemovalDialog.ets';
  const log = DIR + 'DesktopSessionLogDialog.ets';
  const folder = DIR + 'DesktopWorkspaceFolderDialog.ets';
  const feedback = DIR + 'DesktopFeedbackDialog.ets';
  const rep = (file, from, to) => (all) => ({ ...all, [file]: all[file].replace(from, to) });
  const mutations = [
    [rename, rep(rename, 'Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })', 'Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL })'), /ButtonType\.Circle/],
    [rename, rep(rename, '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)'), /HoverEffect\.None|系统 hover/],
    [rename, rep(rename, '.onHover((hovered: boolean): void => { this.closeHovered = hovered; })', ''), /onHover/],
    [rename, rep(rename, '@State private closeHovered: boolean = false;', ''), /closeHovered 状态/],
    [rename, rep(rename, '.accessibilityText(this.labels().close)', ''), /closeA11y|无障碍名称|关闭钮无障碍/],
    [rename, rep(rename, '.onClick(this.onCancel)', '.onClick(): void => {}'), /点击回调/],
    [rename, rep(rename, '.accessibilityText(this.dialogTitle())', '.accessibilityText(this.workspace ? \'a\' : \'b\')'), /DIALOG/],
    [rename, rep(rename, ".colorFilter($r('app.color.desktop_surface_label_secondary'))", ".colorFilter($r('sys.color.font_secondary'))"), /关闭图标 colorFilter/],
    [rename, rep(rename, ".colorFilter($r('app.color.desktop_surface_label_secondary'))", ".colorFilter(this.closeHovered ? $r('sys.color.font_primary') : $r('app.color.desktop_surface_label_secondary'))"), /关闭图标 colorFilter/],
    [removal, rep(removal, ".colorFilter($r('app.color.desktop_surface_label_secondary'))", ".colorFilter(this.closeHovered && !this.pending ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))"), /关闭图标 colorFilter/],
    [rename, rep(rename, "this.closeHovered && !this.pending ? $r('app.color.desktop_surface_hover') : Color.Transparent", 'Color.Transparent'), /desktop_surface_hover/],
    [removal, rep(removal, "$r('app.color.desktop_surface_hover')", 'Color.Transparent'), /desktop_surface_hover/],
    [removal, rep(removal, '.enabled(!this.pending)', '.enabled(true)'), /可用性判断/],
    [removal, rep(removal, 'AccessibilityRoleType.DIALOG', 'AccessibilityRoleType.ALERT_DIALOG'), /ALERT_DIALOG/],
    [removal, rep(removal, '.borderRadius(Radius.S)', '.borderRadius(Radius.M)'), /borderRadius|radius-sm/],
    [log, rep(log, '$r(\'sys.color.font_primary\') : $r(\'sys.color.font_secondary\')', '$r(\'sys.color.font_primary\') : $r(\'sys.color.font_primary\')'), /colorFilter/],
    [log, rep(log, '.accessibilityText(this.title())', '.accessibilityText(this.description())'), /DIALOG/],
    [log, rep(log, '.onClick((): void => { this.onClose(this.sessionId); })', '.onClick(): void => {}'), /点击回调/],
    [folder, rep(folder, '.width(28).height(28)', '.width(32).height(32)'), /28×28/],
    [folder, rep(folder, '.padding(0)', ''), /padding\(0\)/],
    [folder, rep(folder, ".accessibilityText($r('app.string.desktop_workspace_picker_folder_error'))", ".accessibilityText($r('app.string.desktop_workspace_picker_cancel'))"), /DIALOG|标题/],
    [feedback, rep(feedback, ".key('desktopFeedbackClose')", ''), /关闭钮 key/],
    [feedback, rep(feedback, "$r('app.string.a11y_close_feedback')", "$r('app.string.a11y_close_rename')"), /关闭钮无障碍名称/],
    [feedback, rep(feedback, '.accessibilityRole(AccessibilityRoleType.DIALOG).accessibilityText($r(\'app.string.desktop_feedback_title\'))', ''), /DIALOG/],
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