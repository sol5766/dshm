#!/usr/bin/env node
/**
 * 门禁：第 5 轮对话框 / 引导 / 关闭钮 / 额度框 / 终端 / 交付物视觉（任务 19a）。
 *
 * WebUI 真源（随包核心 0.3.0-rc.2+dshm.40）：
 *   - dsh-client-ui-settings-account/src/client/DesktopOnboarding.module.css
 *     `.confirmation{padding:22px 24px 0}`、`.confirmationHeading{margin-bottom:12px}`、
 *     `.confirmation h2{16/24/500}`、`.confirmationClose{28×28;border-radius:28px;label-secondary}` + hover interactive-bg-hover、
 *     `.confirmationActions{justify-content:flex-end;gap:8px;margin-top:20px}`、`.dialogButton{r12;500}` `:first-child{400}`；
 *     OnboardingConfirmation.tsx 两个 Button（outline / primary）。
 *   - dsh-client-ui-primitives/src/client/Modal.module.css:41 `.dialog{border-radius:28px}`；Modal 头部 22/24/12、
 *     28×28 关闭钮、16/24/500 标题、description 14/22 label-primary、footer gap 8、底部 24。
 *   - dsh-client-ui-schedule/src/client/TaskDetail.tsx:463-469：删除确认两个 ghost；
 *     TaskManagerPage.tsx:392-415：清理确认取消 outline + 确认 outline 错误描边（`.deleteButton` CSS:1364-1369）。
 *   - dsh-client-ui-settings-models/src/client/ModelsSection.tsx:778-811 `.deleteConfirm` 弹窗 radius 28。
 *   - 关闭图标统一 dsh_dock_close（亮 #61666B / 暗 #CFD3D6 = label-secondary）+ 受控 hover 底 desktop_surface_hover。
 *   - dsh-client-ui-terminal/src TerminalGuide.module.css 新建卡 min-height 56。
 *   - dsh-client-ui-deliverables/src/client/ChangedFiles.module.css:2-3 单文件卡 border-l1、多文件 border-l2。
 *
 * 用法：
 *   node tools/check-dialog-visuals-2.mjs
 *   node tools/check-dialog-visuals-2.mjs --self-test
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FILES = {
  onboarding: 'entry/src/main/ets/desktop/DesktopAccountOnboardingLayer.ets',
  schedule: 'entry/src/main/ets/desktop/DesktopSchedulePane.ets',
  providerRemoval: 'entry/src/main/ets/view/DesktopModelProviderRemoval.ets',
  piDiscovery: 'entry/src/main/ets/desktop/DesktopPiAiModelDiscovery.ets',
  indexContent: 'entry/src/main/ets/pages/IndexContent.ets',
  terminalChrome: 'entry/src/main/ets/desktop/DesktopTerminalChrome.ets',
  artifacts: 'entry/src/main/ets/desktop/DesktopArtifactsPane.ets',
};

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) return '';
  const end = text.indexOf(endMarker, start + startMarker.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

export function judge(texts) {
  const problems = [];

  // ── 1. 引导确认弹窗（DesktopAccountOnboardingLayer.ets）──────────────────────
  {
    const t = texts.onboarding ?? '';
    const confirm = sliceBetween(t, 'private async confirm(kind: OnboardingConfirmation)', 'private FullOnboarding()');
    const dialog = sliceBetween(t, 'private Confirmation(kind: OnboardingConfirmation)', 'private FullOnboarding()');
    if (!confirm || !dialog) {
      problems.push('✗ 引导确认弹窗：找不到 confirm / Confirmation 片段');
    } else {
      if (!/cornerRadius:\s*DESKTOP_RADIUS_PANEL/.test(confirm)) {
        problems.push('✗ 引导确认弹窗圆角未取 DESKTOP_RADIUS_PANEL（DesktopOnboarding/Modal radius-panel 28）');
      }
      if (/cornerRadius:\s*(16|20)\b/.test(confirm)) {
        problems.push('✗ 引导确认弹窗仍使用旧圆角 16/20');
      }
      if (!/const material = dialogMaterial\(\);/.test(confirm) || !/systemMaterial: material/.test(confirm)) {
        problems.push('✗ 引导确认弹窗丢失 dialogMaterial 沉浸光感');
      }
      if (/\.padding\(18\)/.test(dialog)) {
        problems.push('✗ 引导确认弹窗仍保留旧 padding(18)');
      }
      if (!/\.padding\(\{ left: 24, right: 24, top: 22, bottom: 12 \}\)/.test(dialog)) {
        problems.push('✗ 引导确认弹窗头部 padding 不是 22/24/12（DesktopOnboarding.module.css `.confirmation`）');
      }
      if (!/\.padding\(\{ left: 24, right: 24 \}\)/.test(dialog)) {
        problems.push('✗ 引导确认弹窗正文/按钮区缺少左右 24 内边距');
      }
      if (!/fontSize\(Fs\.TITLE_S\)\.lineHeight\(24\)[^\n]*\n\s*\.fontWeight\(FontWeight\.Medium\)/.test(dialog)) {
        problems.push('✗ 引导确认弹窗标题不是 16/24/500');
      }
      if (!/Image\(\$r\('app\.media\.dsh_dock_close'\)\)/.test(dialog) || /dsh_settings_close/.test(dialog)) {
        problems.push('✗ 引导确认弹窗关闭图标未改用 dsh_dock_close（label-secondary）');
      }
      if (!/\.key\('desktopAccountOnboardingConfirmClose'\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.PILL\)/
        .test(dialog)) {
        problems.push('✗ 引导确认弹窗关闭钮不是 28×28 圆形（Radius.PILL）');
      }
      if (!/\.backgroundColor\(this\.closeHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/
        .test(dialog) || !/\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)/.test(dialog)
        || !/\.hoverEffect\(HoverEffect\.None\)/.test(dialog)) {
        problems.push('✗ 引导确认弹窗关闭钮缺少受控 hover 底 desktop_surface_hover 或仍在用 HoverEffect.Auto 叠层');
      }
      const actionRow = sliceBetween(dialog, 'desktopAccountOnboardingConfirmSecondary', '}.key(\'desktopAccountOnboardingConfirm\')');
      if (!/\.justifyContent\(FlexAlign\.End\)/.test(actionRow)) {
        problems.push('✗ 引导确认弹窗按钮区未右对齐（`.confirmationActions justify-content:flex-end`）');
      }
      if (/\.layoutWeight\(/.test(actionRow)) {
        problems.push('✗ 引导确认弹窗按钮仍用 layoutWeight 均分，未按自然宽度');
      }
      if (!/\.margin\(\{ top: 20, bottom: 24 \}\)/.test(actionRow)) {
        problems.push('✗ 引导确认弹窗按钮区间距不是 margin-top 20（含外层 dialog 底部 24）');
      }
      if (!/desktopAccountOnboardingConfirmSecondary'\)\.height\(36\)/.test(dialog)
        || !/\.padding\(\{ left: 14, right: 14, top: 0, bottom: 0 \}\)\.borderRadius\(Radius\.M\)/
          .test(dialog)) {
        problems.push('✗ 引导确认弹窗次按钮不是 md 36 / r12 / padding 0 14');
      }
      if (!/\.fontWeight\(FontWeight\.Regular\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/
        .test(dialog)) {
        problems.push('✗ 引导确认弹窗次按钮未取 400 字重 / label-primary');
      }
      if (!/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l3'\) \}\)/.test(dialog)
        || !/this\.secondaryHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent/.test(dialog)) {
        problems.push('✗ 引导确认弹窗次按钮未取 outline（border-l3 + hover）');
      }
      if (!/\.fontWeight\(FontWeight\.Medium\)\.fontColor\(\$r\('app\.color\.desktop_surface_label_primary_foreground'\)\)/
        .test(dialog)) {
        problems.push('✗ 引导确认弹窗主按钮未取 500 字重 / label-primary-foreground');
      }
      if (!/this\.primaryHovered && \(kind === 'skip' \|\| this\.view\.topUpUrl\.length > 0\) \?[\s\S]{0,160}?desktop_approval_primary_hover[\s\S]{0,160}?desktop_surface_label_primary/.test(dialog)) {
        problems.push('✗ 引导确认弹窗主按钮未取 primary 填充 / hover approval-primary-hover');
      }
      if (!/\.enabled\(kind === 'skip' \|\| this\.view\.topUpUrl\.length > 0\)/.test(dialog)
        || !/\.opacity\(kind === 'skip' \|\| this\.view\.topUpUrl\.length > 0 \? 1 : 0\.4\)/.test(dialog)) {
        problems.push('✗ 引导确认弹窗主按钮禁用语义/透明度丢失');
      }
      for (const token of [
        'desktopAccountOnboardingConfirmClose', 'desktopAccountOnboardingConfirmSecondary',
        'desktopAccountOnboardingConfirmPrimary', 'this.closeConfirmation();',
        'this.controller?.next();', 'this.controller?.skip();', 'this.onTopUp(this.view.topUpUrl);',
      ]) {
        if (!dialog.includes(token)) problems.push(`✗ 引导确认弹窗丢失既有键/回调：${token}`);
      }
      if (!dialog.includes('.focusBox(desktopFocusBox())') ||
        (dialog.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length < 3 ||
        (t.match(/\.focusOnTouch\(false\)/g) ?? []).length < 4) {
        problems.push('✗ 引导确认弹窗可聚焦控件缺少共享键盘焦点环（focusBox/focusOnTouch；focus.css:2-13）');
      }
      if (!/import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(t)) {
        problems.push('✗ 引导确认弹窗未导入共享 desktopFocusBox（DesktopFocus）');
      }
    }
  }

  // ── 2. 日程删除 / 清理确认（DesktopSchedulePane.ets）────────────────────────
  {
    const t = texts.schedule ?? '';
    const dialog = sliceBetween(t, 'private DeleteDialog(row?: Object)', 'private dialogWidth(');
    const confirm = sliceBetween(t, 'private async confirmDelete(row?: Object)', '// WebUI TaskManagerPage.tsx');
    if (!dialog || !confirm) {
      problems.push('✗ 日程确认弹窗：找不到 DeleteDialog / confirmDelete 片段');
    } else {
      if (!/cornerRadius:\s*DESKTOP_RADIUS_PANEL/.test(confirm) || /cornerRadius:\s*(16|20)\b/.test(confirm)) {
        problems.push('✗ 日程确认弹窗圆角未取 DESKTOP_RADIUS_PANEL（28）或仍残留 16/20');
      }
      if (!/const material = dialogMaterial\(\);/.test(confirm) || !/systemMaterial: material/.test(confirm)) {
        problems.push('✗ 日程确认弹窗丢失 dialogMaterial 沉浸光感');
      }
      if (!/\.padding\(\{ left: 24, right: 24, top: 22, bottom: 12 \}\)/.test(dialog)) {
        problems.push('✗ 日程确认弹窗头部 padding 不是 22/24/12（共享 Modal 头部）');
      }
      if (!/\.fontSize\(Fs\.TITLE_S\)\.lineHeight\(24\)\.fontWeight\(FontWeight\.Medium\)/.test(dialog)) {
        problems.push('✗ 日程确认弹窗标题不是 16/24/500');
      }
      if (!/Image\(\$r\('app\.media\.dsh_dock_close'\)\)/.test(dialog)) {
        problems.push('✗ 日程确认弹窗缺少 28 关闭钮 dsh_dock_close');
      }
      if (!/\.key\('desktopScheduleDeleteClose'\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/
        .test(dialog)
        || !/this\.deleteCloseHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent/.test(dialog)
        || !/\.onHover\(\(hovered: boolean\): void => \{ this\.deleteCloseHovered = hovered; \}\)/.test(dialog)
        || !/\.hoverEffect\(HoverEffect\.None\)/.test(dialog)) {
        problems.push('✗ 日程确认弹窗 28 关闭钮缺少受控 hover 底 / hoverEffect.None');
      }
      if (!/Row\(\{ space: 8 \}\)[\s\S]*?\.justifyContent\(FlexAlign\.End\)/.test(
        sliceBetween(dialog, 'Row({ space: 8 }) {', '}.key(\'desktopScheduleClearConfirm\')'))) {
        problems.push('✗ 日程确认弹窗 footer 不是 gap 8 右对齐');
      }
      if (!/\.padding\(\{ left: 24, right: 24 \}\)\s*\.margin\(\{ top: 20, bottom: 24 \}\)/.test(dialog)) {
        problems.push('✗ 日程确认弹窗 footer 间距/底部内边距不符（20 / 24）');
      }
      const clear = sliceBetween(dialog, 'if (row === undefined) {', '} else {');
      const remove = sliceBetween(dialog, '} else {', "}.width('100%').justifyContent(FlexAlign.End)");
      if (!clear || !remove) {
        problems.push('✗ 日程确认弹窗：分不清清理确认与删除确认分支');
      } else {
        if (/DesktopDialogButtonVariant\.GHOST/.test(clear)) {
          problems.push('✗ 清理确认混用了 ghost 按钮（取消+确认均应为 outline）');
        }
        if (!/variant: DesktopDialogButtonVariant\.OUTLINE/.test(clear)) {
          problems.push('✗ 清理确认取消按钮不是 outline');
        }
        if (!/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.NORMAL \}\)/.test(clear)
          || !/\.key\('desktopScheduleDeleteConfirm'\)\.height\(36\)/.test(clear)
          || !/\.borderRadius\(Radius\.M\)/.test(clear)) {
          problems.push('✗ 清理确认按钮不是 36 高 / r12 outline');
        }
        if (!/\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_state_error_primary'\) \}\)/.test(clear)
          || !/desktop_surface_hover_danger/.test(clear)
          || !/fontColor\(\$r\('app\.color\.desktop_state_error_primary'\)\)/.test(clear)) {
          problems.push('✗ 清理确认按钮缺少错误描边 / 错误字色 / hover danger（`.deleteButton`）');
        }
        const ghostCount = (remove.match(/DesktopDialogButtonVariant\.GHOST/g) ?? []).length;
        if (ghostCount !== 2) {
          problems.push(`✗ 删除确认两按钮应为 ghost（实际 ${ghostCount} 处）`);
        }
        if (/desktop_state_error_primary/.test(remove)) {
          problems.push('✗ 删除确认不应混用红色错误描边（WebUI 两个 ghost）');
        }
        if (!/buttonKey: 'desktopScheduleDeleteCancel'/.test(remove)
          || !/buttonKey: 'desktopScheduleDeleteConfirm'/.test(remove)) {
          problems.push('✗ 删除确认按钮键丢失');
        }
      }
      for (const token of [
        'desktopScheduleDeleteCancel', 'desktopScheduleDeleteConfirm', 'this.closeConfirm();',
        'this.deleteConfirmed(row);', 'desktop_schedule_cancel', 'desktop_schedule_delete_action',
        'desktop_schedule_clear_action', 'this.endedCount()', 'maxLines(3)',
      ]) {
        if (!dialog.includes(token)) problems.push(`✗ 日程确认弹窗丢失既有语义：${token}`);
      }
      if (!/\.key\('desktopScheduleDeleteClose'\)[\s\S]{0,700}?\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/.test(dialog)) {
        problems.push('✗ 日程确认弹窗关闭钮缺少共享键盘焦点环（focusBox/focusOnTouch；focus.css:2-13）');
      }
      if ((t.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length < 25) {
        problems.push('✗ 日程面板可聚焦控件键盘焦点环覆盖不足（focusBox 需 ≥25）');
      }
    }
  }

  // ── 3. 模型提供方移除弹窗（DesktopModelProviderRemoval.ets）──────────────────
  {
    const t = texts.providerRemoval ?? '';
    const open = sliceBetween(t, 'private async openDialog(', 'private finish(');
    if (!open || !/cornerRadius:\s*DESKTOP_RADIUS_PANEL/.test(open) || /cornerRadius:\s*(16|20)\b/.test(open)) {
      problems.push('✗ 模型提供方移除弹窗圆角未取 DESKTOP_RADIUS_PANEL（28）或仍残留 20');
    }
    if (!/const material = dialogMaterial\(\);/.test(t) || !/systemMaterial: material/.test(t)) {
      problems.push('✗ 模型提供方移除弹窗丢失 dialogMaterial / systemMaterial');
    }
    if (/dsh_settings_close/.test(t) || !/Image\(\$r\('app\.media\.dsh_dock_close'\)\)/.test(t)) {
      problems.push('✗ 模型提供方移除弹窗关闭图标未改用 dsh_dock_close');
    }
    if (!/\.key\('desktopModelProviderRemovalClose'\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/
      .test(t)) {
      problems.push('✗ 模型提供方移除弹窗关闭钮尺寸/圆角被改动（应保持 28×28 / Radius.S）');
    }
    if (!/\.backgroundColor\(this\.closeHovered && !this\.busy \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/
      .test(t)
      || !/\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)/.test(t)
      || !/\.hoverEffect\(HoverEffect\.None\)/.test(t)
      || !/Button\(\{ type: ButtonType\.Normal, buttonStyle: ButtonStyleMode\.TEXTUAL \}\) \{\s*Image\(\$r\('app\.media\.dsh_dock_close'\)\)/
        .test(t)) {
      problems.push('✗ 模型提供方移除弹窗关闭钮缺少受控 hover 底 / HoverEffect.None');
    }
    for (const token of [
      "desktopModelProviderRemovalClose", "desktop_model_provider_removal_close",
      ".enabled(!this.busy).onClick((): void => { this.cancel(); })",
    ]) {
      if (!t.includes(token)) problems.push(`✗ 模型提供方移除弹窗关闭钮丢失既有语义：${token}`);
    }
  }

  // ── 4. PiAi 模型发现关闭钮（DesktopPiAiModelDiscovery.ets）──────────────────
  {
    const t = texts.piDiscovery ?? '';
    const picker = sliceBetween(t, 'private Picker()', 'private selectModel(');
    if (!picker) {
      problems.push('✗ 模型发现弹层：找不到 Picker 片段');
    } else {
      if (/dsh_settings_close/.test(t) || !/Image\(\$r\('app\.media\.dsh_dock_close'\)\)/.test(picker)) {
        problems.push('✗ 模型发现弹层关闭图标未改用 dsh_dock_close');
      }
      if (!/\.key\('desktopModelDiscoveryClose'\)\.width\(28\)\.height\(28\)\.padding\(0\)\.borderRadius\(Radius\.S\)/
        .test(picker)) {
        problems.push('✗ 模型发现弹层关闭钮尺寸/圆角被改动（应保持 28×28 / Radius.S）');
      }
      if (!/\.backgroundColor\(this\.closeHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/
        .test(picker)
        || !/\.onHover\(\(hovered: boolean\): void => \{ this\.closeHovered = hovered; \}\)/.test(picker)
        || !/\.hoverEffect\(HoverEffect\.None\)/.test(picker)) {
        problems.push('✗ 模型发现弹层关闭钮缺少受控 hover 底 / HoverEffect.None');
      }
      if (!/\.accessibilityText\(\$r\('app\.string\.desktop_settings_close'\)\)/.test(picker)
        || !/\.onClick\(\(\): void => \{ this\.closePicker\(\); \}\)/.test(picker)) {
        problems.push('✗ 模型发现弹层关闭钮丢失既有无障碍标签/回调');
      }
    }
  }

  // ── 5. 设置关闭钮（IndexContent.ets）────────────────────────────────────────
  {
    const t = texts.indexContent ?? '';
    const close = sliceBetween(t, "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n              Image($r('app.media.dsh_dock_close'))",
      '\n            if (this.desktopSettingsVisible');
    if (!close) {
      problems.push('✗ 设置关闭钮未改用 dsh_dock_close 或结构被改动');
    } else {
      if (/dsh_settings_close/.test(t)) {
        problems.push('✗ IndexContent 仍残留 dsh_settings_close');
      }
      if (!/\.width\(28\)\.height\(28\)\.margin\(\{ top: 20 \}\)\.padding\(0\)\.borderRadius\(Radius\.S\)/.test(close)) {
        problems.push('✗ 设置关闭钮尺寸/圆角/位置被改动');
      }
      if (!/\.backgroundColor\(this\.settingsCloseHovered \? \$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent\)/
        .test(close)
        || !/\.onHover\(\(hovered: boolean\): void => \{ this\.settingsCloseHovered = hovered; \}\)/.test(close)
        || !/\.hoverEffect\(HoverEffect\.None\)/.test(close)) {
        problems.push('✗ 设置关闭钮缺少受控 hover 底 / HoverEffect.None');
      }
      for (const token of [
        'desktopSettingsClose', 'desktop_settings_close', '.focusOnTouch(false)',
        '.onClick((): void => this.closeDesktopSettings())',
      ]) {
        if (!close.includes(token)) problems.push(`✗ 设置关闭钮丢失既有语义：${token}`);
      }
    }
  }

  // ── 6. 终端引导新建卡高度（DesktopTerminalChrome.ets）──────────────────────
  {
    const t = texts.terminalChrome ?? '';
    if (!/\.key\(this\.createKey\)\.width\('100%'\)\.height\(this\.guideHeight\)\.padding\(0\)\.borderRadius\(Radius\.XL\)/.test(t)) {
      problems.push('✗ 终端引导新建卡按钮未铺满自适应高度（WebUI TerminalGuide min-height 56）');
    }
    if (!/\.constraintSize\(\{ minHeight: 56 \}\)/.test(t)) {
      problems.push('✗ 终端引导新建卡容器缺少 min-height 56（WebUI TerminalGuide.module.css:1）');
    }
    if (!/\.padding\(\{ left: 20, right: 20, top: 14, bottom: 14 \}\)/.test(t)) {
      problems.push('✗ 终端引导内容缺少 14px 20px 内距（WebUI TerminalGuide padding:14px 20px）');
    }
    if (!t.includes('Math.max(56, Number(area.height))') || !t.includes('height !== this.guideHeight')) {
      problems.push('✗ 终端引导点击层必须跟随内容高度');
    }
    if (/this\.compact \? 56 : 66/.test(t)) {
      problems.push('✗ 终端引导新建卡仍残留非 compact 高 66');
    }
  }

  // ── 7. 交付物单文件变更卡描边（DesktopArtifactsPane.ets）────────────────────
  {
    const t = texts.artifacts ?? '';
    if (!/private changesCardStroke\(summary: DesktopChangeSummary\): ResourceColor \{\s*return summary\.total === 1 \? \$r\('app\.color\.desktop_hairline_l1'\) : \$r\('app\.color\.desktop_hairline_l2'\);/.test(t)) {
      problems.push('✗ 变更卡单文件外框未取 border-l1 / 多文件保持 border-l2（ChangedFiles.module.css:3）');
    }
    const changes = sliceBetween(t, 'private Changes(summary: DesktopChangeSummary)', 'private deliveryCaptionOrType(');
    if (!/\.border\(\{ width: 0\.5, color: this\.changesCardStroke\(summary\) \}\)/.test(changes)) {
      problems.push('✗ 变更卡外框未按单/多文件选择 border-l1/l2');
    }
    if (!/ForEach\(this\.expandedChanges \? summary\.files : summary\.files\.slice\(0, COLLAPSED_FILES\)/.test(changes)
      || !/this\.hoverChangeHeader \? \$r\('app\.color\.desktop_card_fill_hover'\) : \$r\('app\.color\.desktop_card_fill'\)/.test(changes)) {
      problems.push('✗ 变更卡自身 hover/列表渲染被回退');
    }
  }

  return problems;
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) {
      console.error(`✗ 缺少受检文件 ${rel}`);
      process.exit(2);
    }
    out[key] = readFileSync(abs, 'utf8');
  }
  return out;
}

const original = load();
const problems = judge(original);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS 第 5 轮对话框 / 引导 / 关闭钮 / 额度框 / 终端 / 交付物视觉契约');

if (process.argv.includes('--self-test')) {
  const mutations = [
    ['引导弹窗圆角回 16', 'onboarding', 'cornerRadius: DESKTOP_RADIUS_PANEL,', 'cornerRadius: 16,', /引导确认弹窗圆角/],
    ['引导弹窗关闭钮回 Radius.XS', 'onboarding', 'borderRadius(Radius.PILL)', 'borderRadius(Radius.XS)', /关闭钮不是 28×28 圆形/],
    ['引导弹窗关闭图标回 settings', 'onboarding', "Image($r('app.media.dsh_dock_close'))", "Image($r('app.media.dsh_settings_close'))", /关闭图标未改用 dsh_dock_close/],
    ['引导弹窗标题回 TITLE_M', 'onboarding', 'fontSize(Fs.TITLE_S).lineHeight(24)', 'fontSize(Fs.TITLE_M).lineHeight(26)', /标题不是 16\/24\/500/],
    ['引导弹窗按钮回 layoutWeight', 'onboarding', ".key('desktopAccountOnboardingConfirmSecondary').height(36)", ".key('desktopAccountOnboardingConfirmSecondary').layoutWeight(1).height(36)", /自然宽度|未右对齐/],
    ['引导弹窗主按钮字重回 400', 'onboarding', '.fontWeight(FontWeight.Medium).fontColor($r(\'app.color.desktop_surface_label_primary_foreground\'))', '.fontWeight(FontWeight.Regular).fontColor($r(\'app.color.desktop_surface_label_primary_foreground\'))', /主按钮未取 500/],
    ['引导弹窗关闭 hover 回退', 'onboarding', 'this.closeHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent', 'Color.Transparent', /受控 hover 底/],
    ['引导弹窗关闭钮丢 focusBox', 'onboarding', /\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/, '.focusOnTouch(false)', /引导确认弹窗可聚焦控件缺少共享键盘焦点环|未导入|丢失/],
    ['引导层丢 desktopFocusBox 导入', 'onboarding', "import { desktopFocusBox } from './DesktopFocus';", '', /未导入共享 desktopFocusBox/],
    ['日程弹窗关闭钮丢 focusBox', 'schedule', /(\.key\('desktopScheduleDeleteClose'\)[\s\S]{0,700}?)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)/, '$1.focusOnTouch(false)', /日程确认弹窗关闭钮缺少共享键盘焦点环/],
    ['日程弹窗圆角回 20', 'schedule', 'cornerRadius: DESKTOP_RADIUS_PANEL,', 'cornerRadius: 20,', /日程确认弹窗圆角/],
    ['日程弹窗 header 回 12', 'schedule', 'padding({ left: 24, right: 24, top: 22, bottom: 12 })', 'padding(20)', /头部 padding 不是 22\/24\/12/],
    ['日程弹窗标题回 600', 'schedule', '.fontSize(Fs.TITLE_S).lineHeight(24).fontWeight(FontWeight.Medium)', '.fontSize(Fs.TITLE_M).lineHeight(26).fontWeight(600)', /标题不是 16\/24\/500/],
    ['日程弹窗关闭钮 hover 回退', 'schedule', 'this.deleteCloseHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent', 'Color.Transparent', /28 关闭钮缺少受控 hover/],
    ['删除确认混用 outline', 'schedule', "variant: DesktopDialogButtonVariant.GHOST, buttonKey: 'desktopScheduleDeleteConfirm'", "variant: DesktopDialogButtonVariant.OUTLINE, buttonKey: 'desktopScheduleDeleteConfirm'", /删除确认两按钮应为 ghost/],
    ['清理确认混用 ghost', 'schedule', "variant: DesktopDialogButtonVariant.OUTLINE, buttonKey: 'desktopScheduleDeleteCancel'", "variant: DesktopDialogButtonVariant.GHOST, buttonKey: 'desktopScheduleDeleteCancel'", /清理确认混用了 ghost/],
    ['清理确认丢错误描边', 'schedule', ".border({ width: 0.5, color: $r('app.color.desktop_state_error_primary') })", ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })", /清理确认按钮缺少错误描边/],
    ['清理确认丢 hover danger', 'schedule', 'desktop_surface_hover_danger', 'desktop_surface_hover', /清理确认按钮缺少错误描边/],
    ['移除弹窗圆角回 20', 'providerRemoval', 'cornerRadius: DESKTOP_RADIUS_PANEL,', 'cornerRadius: 20,', /模型提供方移除弹窗圆角/],
    ['移除弹窗关闭图标回 settings', 'providerRemoval', "Image($r('app.media.dsh_dock_close'))", "Image($r('app.media.dsh_settings_close'))", /移除弹窗关闭图标未改用 dsh_dock_close/],
    ['移除弹窗关闭 hover 回退', 'providerRemoval', 'this.closeHovered && !this.busy ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent', 'Color.Transparent', /移除弹窗关闭钮缺少受控 hover/],
    ['模型发现关闭图标回 settings', 'piDiscovery', "Image($r('app.media.dsh_dock_close'))", "Image($r('app.media.dsh_settings_close'))", /模型发现弹层关闭图标未改用 dsh_dock_close/],
    ['模型发现关闭 hover 回退', 'piDiscovery', 'this.closeHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent', 'Color.Transparent', /模型发现弹层关闭钮缺少受控 hover/],
    ['设置关闭图标回 settings', 'indexContent', "Image($r('app.media.dsh_dock_close'))", "Image($r('app.media.dsh_settings_close'))", /设置关闭钮未改用 dsh_dock_close|仍残留 dsh_settings_close/],
    ['设置关闭 hover 回退', 'indexContent', 'this.settingsCloseHovered ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent', 'Color.Transparent', /设置关闭钮缺少受控 hover/],
    ['终端引导点击层随视口撑开', 'terminalChrome', '.height(this.guideHeight)', ".height('100%')", /未铺满自适应高度/],
    ['终端引导缺少内容测量', 'terminalChrome', 'Math.max(56, Number(area.height))', '56', /必须跟随内容高度/],
    ['终端引导高度回 56 固定', 'terminalChrome', ".key(this.createKey).width('100%').height(this.guideHeight)", ".key(this.createKey).width('100%').height(56)", /终端引导新建卡按钮未铺满自适应高度/],
    ['终端引导丢 min-height 56', 'terminalChrome', '.constraintSize({ minHeight: 56 })', '', /缺少 min-height 56/],
    ['终端引导丢 14/20 内距', 'terminalChrome', '.padding({ left: 20, right: 20, top: 14, bottom: 14 })', '.padding({ left: 20, right: 20 })', /缺少 14px 20px 内距/],
    ['单文件变更卡描边回 l2', 'artifacts', "summary.total === 1 ? $r('app.color.desktop_hairline_l1')", "summary.total === 1 ? $r('app.color.desktop_hairline_l2')", /单文件外框未取 border-l1/],
    ['多文件变更卡描边误改 l1', 'artifacts', ": $r('app.color.desktop_hairline_l2');", ": $r('app.color.desktop_hairline_l1');", /多文件保持 border-l2/],
    ['变更卡外框未走 helper', 'artifacts', '.border({ width: 0.5, color: this.changesCardStroke(summary) })', ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })", /变更卡外框未按单\/多文件选择/],
  ];
  let missed = 0;
  for (const [name, key, find, repl, expect] of mutations) {
    const mutated = original[key].replace(find, repl);
    if (mutated === original[key]) {
      console.error(`✗ 自检：变异锚点未命中（${name}）`);
      missed += 1;
      continue;
    }
    const next = { ...original, [key]: mutated };
    if (!judge(next).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${name}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}