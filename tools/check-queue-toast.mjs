#!/usr/bin/env node
/**
 * 门禁：队列坞（QueueDock）与反馈 Toast 的 1:1 残差（2026-12-16 第 2 轮 任务 R）。
 *
 * 真源（dsh-core-0.3.0-rc.2+dshm.40）：
 *   · dsh-client-ui-conversation/src/client/queue/QueueDock.module.css
 *       :28-34 `.panel` radius-lg(16) 16 0 0；:50-56 `::after` 0.5px border-l1（无底边）
 *       :121-131 `.row` min-height 36 / padding 4 5 4 12 / radius-md 12
 *       :133-135 `.row + .row` box-shadow inset 0 1px 0 border-l1（1px）
 *       :150-163 `.file` 0.5px border-l1 / radius-sm 8 / 24 高 / min 74 / max 180 / padding 0 6
 *       :172-179 `.fileName` color label-primary-dimmed
 *       :197-203 `.preview` color label-primary-dimmed
 *       :219-232 `.action` 28 × 28
 *   · dsh-client-ui-primitives/src/client/InlineEditor.module.css:1-11,21-23
 *       `.editor` 0.5px border-l4（聚焦态业务蓝）、radius-sm、13/…；本门禁钉非聚焦描边。
 *   · dsh-client-ui-primitives/src/client/Toast.module.css:6-33
 *       top 40、gap 10、max-width min(640px, 100vw - 48px)、padding 12px 16px、radius-lg 16、
 *       background --dsw-alias-toast-bg、color --dsw-alias-toast-label、14/22
 *   · dsh-client-ui-theme/src/styles/design-platform.css
 *       :259 / :414 label-primary-dimmed = rgb(21,21,23) / rgb(235,238,242)
 *       :302-304 / :457-459 toast-bg = rgb(53,54,56) / rgb(67,69,74)，toast-label = 白
 *       :198,202 / :353,357 border-l1 = 4% 黑 / 6% 白，border-l4 = 16% 黑 / 20% 白
 *
 * 用法：node tools/check-queue-toast.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  queue: 'entry/src/main/ets/desktop/DesktopQueueDock.ets',
  attachments: 'entry/src/main/ets/desktop/DesktopAttachments.ets',
  toast: 'entry/src/main/ets/desktop/DesktopSessionFeedbackToast.ets',
  baseColors: 'entry/src/main/resources/base/element/color.json',
  darkColors: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
};

function sliceUntil(text, anchor, stopAnchors) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  let end = text.length;
  for (const stop of stopAnchors) {
    const next = text.indexOf(stop, at + anchor.length);
    if (next >= 0 && next < end) { end = next; }
  }
  return text.slice(at, end);
}

function colorValue(text, name) {
  try {
    const parsed = JSON.parse(text);
    const row = (parsed.color ?? []).find((entry) => entry.name === name);
    return typeof row?.value === 'string' ? row.value.toUpperCase() : null;
  } catch {
    return null;
  }
}

export function judge(sources) {
  const problems = [];
  const { queue, attachments, toast, baseColors, darkColors, baseSurface, darkSurface } = sources;

  /* ── 1. QueueDock 面板：顶部 16、0.5 border-l1 ── */
  const panelRadius = /\.borderRadius\(\{ topLeft: Radius\.L, topRight: Radius\.L,\s*bottomLeft: this\.attached \? 0 : Radius\.L, bottomRight: this\.attached \? 0 : Radius\.L \}\)/;
  if (!panelRadius.test(queue)) {
    problems.push('队列坞面板圆角不是 top 16（Radius.L）+ attached 时底 0（QueueDock.module.css:28-34）');
  }
  const panelTail = sliceUntil(queue, ".key('desktopQueueDock')", ['\n  }']);
  if (panelTail.length === 0) {
    problems.push('找不到队列坞面板根节点 desktopQueueDock');
  } else {
    if (!/\.borderWidth\(\{ top: 0\.5, right: 0\.5, bottom: this\.attached \? 0 : 0\.5, left: 0\.5 \}\)/.test(panelTail)) {
      problems.push('队列坞面板描边不是 0.5px（attached 时无底边）（QueueDock.module.css:50-56）');
    }
    if (!/\.borderColor\(\$r\('app\.color\.desktop_hairline_l1'\)\)/.test(panelTail)) {
      problems.push('队列坞面板描边颜色不是 border-l1（desktop_hairline_l1）');
    }
    if (!/\.margin\(\{ bottom: this\.attached \? -9 : 0 \}\)/.test(panelTail) ||
      !/\.padding\(\{ top: 2, bottom: 2 \}\)/.test(panelTail)) {
      problems.push('队列坞面板 padding 2 / attached margin -9 回退');
    }
    if (!/\.systemMaterial\(this\.dockMaterial\)/.test(panelTail)) {
      problems.push('队列坞面板的沉浸材质 systemMaterial 被移除');
    }
  }

  /* ── 2. 相邻行分隔：inset 0 1px 0 border-l1；保留行度量 ── */
  if (!/\.borderWidth\(\{ top: this\.rows\[0\]\?\.id === row\.id \? 0 : 1 \}\)\.borderColor\(\$r\('app\.color\.desktop_hairline_l1'\)\)/.test(queue)) {
    problems.push('相邻行分隔不是 1px border-l1 顶部内缝（QueueDock.module.css:133-135）');
  }
  const rowMetrics = "}.width('100%').constraintSize({ minHeight: 36 }).padding({ left: 12, right: 5, top: 4, bottom: 4 })";
  if (!queue.includes(rowMetrics) || !/\.borderRadius\(Radius\.M\)\s*\n\s*\/\/ QueueDock\.module\.css:133-135/.test(queue)) {
    problems.push('队列行度量回退（minHeight 36 / padding 4 5 4 12 / radius-md 12）');
  }

  /* ── 3. 附件 chip：0.5 border-l1；文件名 dimmed；度量不回退 ── */
  const file = sliceUntil(queue, 'private File(file: DesktopMediaAttachment) {', ['\n  @Builder', '\n  private Sending']);
  if (file.length === 0) {
    problems.push('找不到 QueueDock.File');
  } else {
    if (!/\.borderRadius\(Radius\.S\)\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/.test(file)) {
      problems.push('附件 chip 描边不是 0.5px border-l1（QueueDock.module.css:150-163）');
    }
    if (!/\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_dimmed'\)\)/.test(file)) {
      problems.push('附件文件名墨色不是 label-primary-dimmed（QueueDock.module.css:172-179）');
    }
    if (!/\.height\(24\)\.constraintSize\(\{ minWidth: 74, maxWidth: 180 \}\)\.padding\(\{ left: 6, right: 6 \}\)/.test(file)) {
      problems.push('附件 chip 度量回退（24 高 / min 74 / max 180 / padding 0 6）');
    }
    if (!/\.accessibilityDescription\(\$r\('app\.string\.desktop_queue_file', file\.name\)\)/.test(file)) {
      problems.push('附件 chip 无障碍描述被移除');
    }
  }

  /* ── 4. 行内编辑器：min 28 / max 127 / padding 3 8 / 0.5 border-l4（聚焦转 business-primary） ── */
  const editor = sliceUntil(queue, 'private InlineEdit(id: string) {', ['\n    Row({ space: 8 }) {']);
  if (editor.length === 0) {
    problems.push('找不到 QueueDock.InlineEdit');
  } else {
    if (!/\.constraintSize\(\{ minHeight: 28, maxHeight: 127 \}\)/.test(editor) ||
      !/\.padding\(\{ left: 8, right: 8, top: 3, bottom: 3 \}\)/.test(editor)) {
      problems.push('行内编辑器度量不是 min 28 / max 127 / padding 3 8（InlineEditor.module.css:5-9）');
    }
    if (!/\.border\(\{ width: 0\.5, color: this\.editorFocused \? \$r\('app\.color\.desktop_state_business_primary'\) :\s*\n\s*\$r\('app\.color\.desktop_hairline_l4'\) \}\)/.test(editor)) {
      problems.push('行内编辑器描边不是非聚焦 border-l4、聚焦 state-business-primary（InlineEditor.module.css:10,21-23）');
    }
    if (!/\.onFocus\(\(\): void => \{ this\.editorFocused = true; \}\)/.test(editor) ||
      !/\.onBlur\(\(\): void => \{ this\.editorFocused = false; \}\)/.test(editor) ||
      !/@State private editorFocused: boolean = false;/.test(queue)) {
      problems.push('行内编辑器聚焦态没有驱动描边颜色');
    }
    if (!/\.accessibilityText\(\$r\('app\.string\.desktop_queue_edit'\)\)/.test(editor) ||
      !/\.onKeyPreIme\(\(event: KeyEvent\): boolean => this\.editKey\(id, event\)\)/.test(editor)) {
      problems.push('行内编辑器无障碍名或键盘处理被移除');
    }
  }

  /* ── 4b. 单色图标：currentColor=label-tertiary / 14px（QueueDock.module.css:88-111,219-232；图标默认 14） ── */
  const glyph = sliceUntil(queue, 'private Glyph(icon: Resource', ['\n  @Builder']);
  if (glyph.length === 0 || !/\.colorFilter\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(glyph) ||
    !/\.width\(size\)\.height\(size\)/.test(glyph)) {
    problems.push('队列坞单色图标未按 label-tertiary 着色或尺寸未参数化');
  }
  if (/this\.Icon\(\$r\('app\.media\.dsh_queue_/.test(queue)) {
    problems.push('队列坞队列/箭头图标仍走 16px 不着色的 Icon（应走 14px Glyph）');
  }
  if (!queue.includes("this.Glyph($r('app.media.dsh_queue_queue_outline'), 14)") ||
    !queue.includes("this.Glyph(this.listVisible() ? $r('app.media.dsh_queue_chevron_down_outline') :\n              $r('app.media.dsh_queue_chevron_up_outline'), 14)")) {
    problems.push('队列坞前导/展开箭头不是 14px 单色图标（QueueDock.module.css:88-111）');
  }

  /* ── 4c. 缩略图：0.5 border-l1 + bg-base（仅 QueueDock compactPreview 使用） ── */
  const compact = sliceUntil(attachments, 'if (this.compactPreview) {', ['\n    } else {']);
  if (compact.length === 0 ||
    !/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/.test(compact) ||
    !/\.backgroundColor\(\$r\('app\.color\.workspace_canvas'\)\)\.clip\(true\)/.test(compact)) {
    problems.push('队列缩略图不是 0.5px border-l1 + bg-base（QueueDock.module.css:188-195）');
  }
  if (/workspace_border|workspace_panel/.test(compact)) {
    problems.push('队列缩略图仍用 workspace_border / workspace_panel');
  }

  /* ── 5. 预览墨色：label-primary-dimmed，保留省略号 ── */
  const preview = sliceUntil(queue, 'private Preview(row: DesktopQueuedPrompt) {', ['\n  @Builder']);
  if (preview.length === 0) {
    problems.push('找不到 QueueDock.Preview');
  } else {
    if (!/Text\(row\.preview\)\.fontSize\(Fs\.COMPACT\)\.maxLines\(1\)\.layoutWeight\(1\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_dimmed'\)\)/.test(preview)) {
      problems.push('队列预览墨色不是 label-primary-dimmed（QueueDock.module.css:197-203）');
    }
    if (!/\.textOverflow\(\{ overflow: TextOverflow\.Ellipsis \}\)/.test(preview) ||
      !/\.key\('desktopQueuePreview-' \+ row\.id\)/.test(preview)) {
      problems.push('队列预览单行省略或 key 被移除');
    }
  }
  if (/app\.color\.workspace_border/.test(queue)) {
    problems.push('QueueDock 仍引用 workspace_border（应统一为 hairline 令牌）');
  }
  if (/sys\.color\.font_secondary/.test(queue)) {
    problems.push('QueueDock 仍用 sys.color.font_secondary（预览/文件名应为 label-primary-dimmed）');
  }
  if (/sys\.color\.font_tertiary/.test(queue)) {
    problems.push('QueueDock 仍用系统 font_tertiary（状态/文件大小应为 desktop_surface_label_tertiary）');
  }
  if (!/Text\(\$r\('app\.string\.desktop_queue_sending'\)\)\.fontSize\(Fs\.COMPACT\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(queue) ||
    !/Text\(desktopQueueFileSize\(file\.bytes\)\)\.fontSize\(Fs\.CAPTION_XS\)\.maxLines\(1\)\s*\n\s*\.fontColor\(\$r\('app\.color\.desktop_surface_label_tertiary'\)\)/.test(queue)) {
    problems.push('队列发送态/文件大小墨色不是 label-tertiary（QueueDock.module.css:181-186,212-217）');
  }
  if (!/\.onClick\(\(\): void => \{ this\.expanded = !this\.expanded; \}\)\.hoverEffect\(HoverEffect\.None\)/.test(queue)) {
    problems.push('队列坞头部未关闭系统 hover 高亮（QueueDock.module.css 头部无 :hover 视觉）');
  }

  /* ── 6. 保留交互/无障碍/度量（不回退） ── */
  const keepQueue = [
    ['.key(desktopQueueSave)', /'desktopQueueSave'/],
    ['取消钮 desktopQueueCancel', /'desktopQueueCancel'/],
    ['编辑钮 desktopQueueEdit-', /'desktopQueueEdit-' \+ row\.id/],
    ['删除钮 desktopQueueRemove-', /'desktopQueueRemove-' \+ row\.id/],
    ['插队钮 desktopQueueSteer-', /'desktopQueueSteer-' \+ row\.id/],
    ['动作钮 28 × 28', /\.key\(key\)\.width\(28\)\.height\(28\)/],
    ['头部 36 高', /\.key\('desktopQueueToggle'\)\.width\('100%'\)\.height\(36\)\.padding\(\{ left: 12, right: 12 \}\)/],
    ['头部无障碍', /\.accessibilityText\(\$r\('app\.string\.desktop_queue_count', this\.rows\.length\)\)/],
    ['头部展开态无障碍', /\.accessibilityStateDescription\(this\.listVisible\(\)/],
    ['动作钮无障碍文本', /\.accessibilityText\(label\)\.enabled\(enabled && !this\.working\)/],
    ['列表 maxHeight 180', /\.constraintSize\(\{ maxHeight: 180 \}\)\.scrollBar\(BarState\.Auto\)/],
  ];
  for (const [label, re] of keepQueue) {
    if (!re.test(queue)) { problems.push('QueueDock 回退：' + label); }
  }

  /* ── 7. FeedbackToast：深底白字 / r16 / padding 12 16 / maxWidth min(640, vw-48) ── */
  const toastTail = sliceUntil(toast, 'build() {', ['\n}']);
  if (toastTail.length === 0) {
    problems.push('找不到 DesktopSessionFeedbackToast.build');
  } else {
    if (!/\.fontColor\(\$r\('app\.color\.desktop_toast_label'\)\)/.test(toastTail)) {
      problems.push('反馈 Toast 文字色不是 desktop_toast_label（Toast.module.css:30）');
    }
    if (!/\.padding\(\{ left: 16, right: 16, top: 12, bottom: 12 \}\)/.test(toastTail)) {
      problems.push('反馈 Toast padding 不是 12px 16px（Toast.module.css:24）');
    }
    if (!/\.borderRadius\(Radius\.L\)\.backgroundColor\(\$r\('app\.color\.desktop_toast_fill'\)\)/.test(toastTail)) {
      problems.push('反馈 Toast 不是 r16 + desktop_toast_fill 深底（Toast.module.css:25,29）');
    }
    if (!/\.constraintSize\(\{ maxWidth: this\.toastMaxWidth \}\)/.test(toastTail)) {
      problems.push('反馈 Toast 最大宽没有走 min(640, 视口-48) 结果');
    }
    if (!/\.hitTestBehavior\(HitTestMode\.None\)/.test(toastTail) ||
      !/\.accessibilityGroup\(true\)/.test(toastTail) ||
      !/\.accessibilityText\(this\.messageText\(\)\)\.opacity\(this\.noticeOpacity\)/.test(toastTail)) {
      problems.push('反馈 Toast 的穿透/无障碍组/透明度被移除');
    }
    if (!/\.fontSize\(Fs\.SECONDARY\)\.lineHeight\(22\)/.test(toastTail)) {
      problems.push('反馈 Toast 文案不是 14/22');
    }
  }
  if (!/if \(!name\) \{ return; \}[\s\S]*?ui\.px2vp\(window\.findWindow\(name\)\.getWindowProperties\(\)\.windowRect\.width\)/.test(toast)) {
    problems.push('反馈 Toast 没有取窗口视口宽换算 vp（windowRect.width + px2vp）');
  }
  if (!/Math\.min\(DESKTOP_FEEDBACK_TOAST_MAX_WIDTH,\s*viewportWidth - DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET\)/.test(toast)) {
    problems.push('反馈 Toast 最大宽没有按 min(640, 视口-48) 夹取（Toast.module.css:23）');
  }
  if (!/DESKTOP_FEEDBACK_TOAST_MAX_WIDTH: number = 640;/.test(toast) ||
    !/DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET: number = 48;/.test(toast)) {
    problems.push('反馈 Toast 最大宽常量不是 640 / 视口内缩 48');
  }
  if (/app\.color\.workspace_panel/.test(toast) || /sys\.color\.font_primary/.test(toast)) {
    problems.push('反馈 Toast 仍是浅面板/主字色（workspace_panel / sys.color.font_primary）');
  }
  if (!/duration: DESKTOP_FEEDBACK_FADE_MS, curve: Curve\.Ease/.test(toast) ||
    !/'desktopSessionFeedbackWarning'/.test(toast) ||
    !/'desktopSessionFeedbackRecorded'/.test(toast) ||
    !/\$r\('app\.media\.dsh_quota_warning_outline'\)/.test(toast) ||
    !/\$r\('app\.media\.dsh_remote_feedback_check'\)/.test(toast)) {
    problems.push('反馈 Toast 的淡出曲线/图标状态/键被回退');
  }
  if (!/DESKTOP_FEEDBACK_HOLD_MS: number = 3000;/.test(toast) ||
    !/DESKTOP_FEEDBACK_FAILURE_HOLD_MS: number = 6000;/.test(toast) ||
    !/DESKTOP_FEEDBACK_FADE_MS: number = 1000;/.test(toast)) {
    problems.push('反馈 Toast 停留/淡出时长常量回退');
  }

  /* ── 8. 颜色资源取值（现有令牌必须与 design-platform 一致；dimmed 规范名为 desktop_surface_label_primary_dimmed） ── */
  const expected = [
    ['desktop_toast_fill', '#353638', '#43454A', 'toast-bg bluish-800 / bluish-750'],
    ['desktop_toast_label', '#FFFFFF', '#FFFFFF', 'toast-label bluish-00'],
    ['desktop_hairline_l1', '#0A0A0A0A', '#0FFFFFFF', 'border-l1 4% 黑 / 6% 白'],
    ['desktop_hairline_l4', '#29000000', '#33FFFFFF', 'border-l4 16% 黑 / 20% 白'],
  ];
  for (const [name, base, dark, note] of expected) {
    if (colorValue(baseColors, name) !== base) {
      problems.push(`${name} 亮档不是 ${base}（${note}）`);
    }
    if (colorValue(darkColors, name) !== dark) {
      problems.push(`${name} 暗档不是 ${dark}（${note}）`);
    }
  }
  const dimToken = 'desktop_surface_label_primary_dimmed';
  const dimmedBase = colorValue(baseSurface, dimToken);
  const dimmedDark = colorValue(darkSurface, dimToken);
  if (dimmedBase !== '#151517') {
    problems.push(`${dimToken} 亮档不是 #151517（label-primary-dimmed bluish-950）`);
  }
  if (dimmedDark !== '#EBEEF2') {
    problems.push(`${dimToken} 暗档不是 #EBEEF2（label-primary-dimmed bluish-100）`);
  }
  if (colorValue(baseColors, dimToken) !== null || colorValue(darkColors, dimToken) !== null) {
    problems.push(`${dimToken} 不得重复登记在 color.json（只放在 desktop_surface_tokens.json）`);
  }

  /* ── 焦点环（第 5 轮第二批）：Action 与 header toggle 接共享 2px 内缩环 ── */
  if (!queue.includes("import { desktopFocusBox } from './DesktopFocus';")) {
    problems.push('QueueDock 未导入共享 desktopFocusBox');
  }
  if (!/\.key\(key\)\.width\(28\)\.height\(28\)\.padding\(0\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(queue)) {
    problems.push('QueueDock Action 未接 focusBox/focusOnTouch(false)');
  }
  if (!/\.borderRadius\(Radius\.M\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\.enabled\(!this\.interactionActive\(\)\)/.test(queue)) {
    problems.push('QueueDock header toggle 未接 focusBox/focusOnTouch(false)');
  }

  return problems;
}

export function loadSources(root = ROOT) {
  return {
    queue: readFileSync(join(root, FILES.queue), 'utf8'),
    attachments: readFileSync(join(root, FILES.attachments), 'utf8'),
    toast: readFileSync(join(root, FILES.toast), 'utf8'),
    baseColors: readFileSync(join(root, FILES.baseColors), 'utf8'),
    darkColors: readFileSync(join(root, FILES.darkColors), 'utf8'),
    baseSurface: readFileSync(join(root, FILES.baseSurface), 'utf8'),
    darkSurface: readFileSync(join(root, FILES.darkSurface), 'utf8'),
  };
}

function mutate(sources, file, from, to) {
  assert.ok(sources[file].includes(from), `变异锚点不存在：${file} :: ${from}`);
  return { ...sources, [file]: sources[file].replace(from, to) };
}

function selfTest(sources) {
  const arms = [
    ['面板顶圆角回 12', () => mutate(sources, 'queue',
      'topLeft: Radius.L, topRight: Radius.L,', 'topLeft: 12, topRight: 12,')],
    ['面板描边回 workspace_border', () => mutate(sources, 'queue',
      ".borderColor($r('app.color.desktop_hairline_l1'))\n      .backgroundColor(this.dockMaterial",
      ".borderColor($r('app.color.workspace_border'))\n      .backgroundColor(this.dockMaterial")],
    ['行分隔回 0.5', () => mutate(sources, 'queue',
      "this.rows[0]?.id === row.id ? 0 : 1", "this.rows[0]?.id === row.id ? 0 : 0.5")],
    ['行分隔回 workspace_border', () => mutate(sources, 'queue',
      ".borderWidth({ top: this.rows[0]?.id === row.id ? 0 : 1 }).borderColor($r('app.color.desktop_hairline_l1'))",
      ".borderWidth({ top: this.rows[0]?.id === row.id ? 0 : 1 }).borderColor($r('app.color.workspace_border'))")],
    ['附件 chip 描边回 workspace_border', () => mutate(sources, 'queue',
      ".borderRadius(Radius.S).border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })",
      ".borderRadius(Radius.S).border({ width: 0.5, color: $r('app.color.workspace_border') })")],
    ['附件文件名回 font_secondary', () => mutate(sources, 'queue',
      ".textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.desktop_surface_label_primary_dimmed'))",
      ".textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('sys.color.font_secondary'))")],
    ['预览墨色回 font_secondary', () => mutate(sources, 'queue',
      ".fontColor($r('app.color.desktop_surface_label_primary_dimmed'))\n        .key('desktopQueuePreview-'",
      ".fontColor($r('sys.color.font_secondary'))\n        .key('desktopQueuePreview-'")],
    ['附件文件名回旧名 desktop_label_primary_dimmed', () => mutate(sources, 'queue',
      ".fontColor($r('app.color.desktop_surface_label_primary_dimmed'))",
      ".fontColor($r('app.color.desktop_label_primary_dimmed'))")],
    ['行内编辑器描边丢聚焦色', () => mutate(sources, 'queue',
      ".border({ width: 0.5, color: this.editorFocused ? $r('app.color.desktop_state_business_primary') :\n        $r('app.color.desktop_hairline_l4') })",
      ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })")],
    ['行内编辑器度量回 30/100/5', () => mutate(sources, 'queue',
      '.constraintSize({ minHeight: 28, maxHeight: 127 })',
      '.constraintSize({ minHeight: 30, maxHeight: 100 })')],
    ['队列单色图标丢 label-tertiary 着色', () => mutate(sources, 'queue',
      ".colorFilter($r('app.color.desktop_surface_label_tertiary'))",
      ".colorFilter($r('app.color.workspace_border'))")],
    ['队列头部回系统 hover 高亮', () => mutate(sources, 'queue',
      '.onClick((): void => { this.expanded = !this.expanded; }).hoverEffect(HoverEffect.None)',
      '.onClick((): void => { this.expanded = !this.expanded; }).hoverEffect(HoverEffect.Auto)')],
    ['发送态/文件大小回系统 font_tertiary', () => mutate(sources, 'queue',
      "Text($r('app.string.desktop_queue_sending')).fontSize(Fs.COMPACT)\n      .fontColor($r('app.color.desktop_surface_label_tertiary'))",
      "Text($r('app.string.desktop_queue_sending')).fontSize(Fs.COMPACT).fontColor($r('sys.color.font_tertiary'))")],
    ['队列缩略图回 workspace_border/workspace_panel', () => mutate(sources, 'attachments',
      ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l1') })\n        .backgroundColor($r('app.color.workspace_canvas')).clip(true)",
      ".border({ width: 0.5, color: $r('app.color.workspace_border') })\n        .backgroundColor($r('app.color.workspace_panel')).clip(true)")],
    ['行高回 32', () => mutate(sources, 'queue',
      ".constraintSize({ minHeight: 36 }).padding({ left: 12, right: 5, top: 4, bottom: 4 })",
      ".constraintSize({ minHeight: 32 }).padding({ left: 12, right: 5, top: 4, bottom: 4 })")],
    ['动作钮回 24', () => mutate(sources, 'queue',
      '.key(key).width(28).height(28)', '.key(key).width(24).height(24)')],
    ['头部高度回 32', () => mutate(sources, 'queue',
      ".key('desktopQueueToggle').width('100%').height(36)", ".key('desktopQueueToggle').width('100%').height(32)")],
    ['Toast 背景回 workspace_panel', () => mutate(sources, 'toast',
      ".borderRadius(Radius.L).backgroundColor($r('app.color.desktop_toast_fill'))",
      ".borderRadius(Radius.L).backgroundColor($r('app.color.workspace_panel'))")],
    ['Toast 文字回主字色', () => mutate(sources, 'toast',
      ".fontColor($r('app.color.desktop_toast_label'))", ".fontColor($r('sys.color.font_primary'))")],
    ['Toast 圆角回 12', () => mutate(sources, 'toast',
      '.borderRadius(Radius.L).backgroundColor($r(\'app.color.desktop_toast_fill\'))',
      '.borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_toast_fill\'))')],
    ['Toast 上下 padding 回 11', () => mutate(sources, 'toast',
      '.padding({ left: 16, right: 16, top: 12, bottom: 12 })',
      '.padding({ left: 16, right: 16, top: 11, bottom: 11 })')],
    ['Toast 最大宽常量回 490', () => mutate(sources, 'toast',
      'DESKTOP_FEEDBACK_TOAST_MAX_WIDTH: number = 640;', 'DESKTOP_FEEDBACK_TOAST_MAX_WIDTH: number = 490;')],
    ['Toast 视口内缩回 32', () => mutate(sources, 'toast',
      'DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET: number = 48;', 'DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET: number = 32;')],
    ['Toast 丢掉 min 夹取', () => mutate(sources, 'toast',
      'Math.max(1, Math.min(DESKTOP_FEEDBACK_TOAST_MAX_WIDTH,\n          viewportWidth - DESKTOP_FEEDBACK_TOAST_VIEWPORT_INSET))',
      'DESKTOP_FEEDBACK_TOAST_MAX_WIDTH')],
    ['Toast 丢掉窗口视口测量', () => mutate(sources, 'toast',
      'ui.px2vp(window.findWindow(name).getWindowProperties().windowRect.width)',
      '640')],
    ['Toast 淡出曲线回 Linear', () => mutate(sources, 'toast',
      'duration: DESKTOP_FEEDBACK_FADE_MS, curve: Curve.Ease }',
      'duration: DESKTOP_FEEDBACK_FADE_MS, curve: Curve.Linear }')],
    ['toast_fill 亮档漂移', () => mutate(sources, 'baseColors',
      '"value": "#353638"', '"value": "#3A3B3D"')],
    ['toast_label 暗档漂移', () => mutate(sources, 'darkColors',
      '"name": "desktop_toast_label",\n      "value": "#FFFFFF"',
      '"name": "desktop_toast_label",\n      "value": "#F9FAFB"')],
    ['hairline_l1 暗档漂移', () => mutate(sources, 'darkColors',
      '{ "name": "desktop_hairline_l1", "value": "#0FFFFFFF" }',
      '{ "name": "desktop_hairline_l1", "value": "#1FFFFFFF" }')],
    ['hairline_l4 亮档漂移', () => mutate(sources, 'baseColors',
      '"name": "desktop_hairline_l4",\n      "value": "#29000000"',
      '"name": "desktop_hairline_l4",\n      "value": "#1A191C20"')],
    ['dimmed 亮档漂移', () => mutate(sources, 'baseSurface',
      '{ "name": "desktop_surface_label_primary_dimmed", "value": "#151517" }',
      '{ "name": "desktop_surface_label_primary_dimmed", "value": "#151518" }')],
    ['dimmed 暗档漂移', () => mutate(sources, 'darkSurface',
      '{ "name": "desktop_surface_label_primary_dimmed", "value": "#EBEEF2" }',
      '{ "name": "desktop_surface_label_primary_dimmed", "value": "#EBEEF3" }')],
    ['Action 丢 focusBox', () => mutate(sources, 'queue',
      '.key(key).width(28).height(28).padding(0).focusBox(desktopFocusBox()).focusOnTouch(false)',
      '.key(key).width(28).height(28).padding(0).focusOnTouch(false)')],
    ['header toggle 丢 focusBox', () => mutate(sources, 'queue',
      '.borderRadius(Radius.M).focusBox(desktopFocusBox()).focusOnTouch(false).enabled(!this.interactionActive())',
      '.borderRadius(Radius.M).focusOnTouch(false).enabled(!this.interactionActive())')],
  ];
  let bad = 0;
  for (const [name, run] of arms) {
    const problems = judge(run());
    console.log(`  ${problems.length ? '通过' : '失败'}：${name}（${problems.length} 项命中）`);
    if (!problems.length) { bad++; }
  }
  return bad;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sources = loadSources();
  const problems = judge(sources);
  console.log('== 队列坞 / 反馈 Toast 1:1 残差 ==');
  for (const problem of problems) { console.error('失败：' + problem); }
  const bad = process.argv.includes('--self-test') ? selfTest(sources) : 0;
  if (problems.length || bad) { process.exit(1); }
  console.log('通过：队列坞面板 r16/border-l1、行分隔 1px l1、附件/编辑器描边、预览/文件名 dimmed、'
    + 'Toast 深底白字 r16/padding 12 16/maxWidth min(640, vw-48) 与不回退项均已对齐。');
}