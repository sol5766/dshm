#!/usr/bin/env node
/**
 * 门禁：R24-1 插件/市场/终端/大纲 focusBox 批次（V23-03 / V23-04）。
 *
 * 真源（随包 WebUI `dsh-client-ui-theme/src/styles/focus.css:2-13`）：2px `state-business-primary`
 * 内缩焦点环；指针模态不画环 → 原生统一 `desktopFocusBox()` + `focusOnTouch(false)`（见 DesktopFocus.ets）。
 *
 * 钉什么：
 *  A. 8 个目标文件均从共享 `./DesktopFocus` 导入 `desktopFocusBox`；
 *  B. 每个文件 `Button(` 的焦点链都带 `.focusBox(desktopFocusBox())` 与 `.focusOnTouch(false)`
 *     （逐 Button 链扫描，不只比总数；禁本地复制 FocusBox 几何/取色）；
 *  C. 关键控件链钉点：
 *     - DesktopPluginMaintenanceDialog 10 个 Button（卸载确认 3 + 更新弹窗 7）；
 *     - DesktopPluginMarketDetail 7 个 Button 链（更新/已安装/安装/禁装/版本行/返回/重试）；
 *     - DesktopMarketVersionPicker 版本选择锚点钮、DesktopMarketFactRow 链接行、
 *       DesktopTerminalCleanupOverlay 重试钮、DesktopTurnOutline 标记钮、
 *       DesktopMarkdownInlineImageTarget 行内图片钮；
 *     - DesktopPluginSettings 帮助钮外 8 处（重置/provider/搜索指南/重试/billing/revert/catalog 重试/子代理默认模型），
 *       以及 R23-2 已补的帮助钮与 3 个保存钮焦点环保留；2 个 Switch Toggle 均接共享胶囊
 *       desktopGeneralSwitchFocusBox() + focusOnTouch(false)；
 *  D. 不回归：保留既有 key/id、accessibilityText/Selected/Description、enabled/disabled、hoverEffect、
 *     模态容器的 DIALOG/ALERT_DIALOG + focusable(true) + Escape 键、TurnOutline focusOnTouch(false)、
 *     行内图片 focusable(true) + 拖拽/菜单绑定、Settings provider id 与键盘事件。
 *
 * 用法：
 *   node tools/check-plugin-focus-batch-r24.mjs              # 主跑
 *   node tools/check-plugin-focus-batch-r24.mjs --self-test  # 变异体自检（逐处缺 focusBox/focusOnTouch 必须判红）
 *
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const FILES = {
  dialog: 'entry/src/main/ets/desktop/DesktopPluginMaintenanceDialog.ets',
  marketDetail: 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets',
  versionPicker: 'entry/src/main/ets/desktop/DesktopMarketVersionPicker.ets',
  factRow: 'entry/src/main/ets/desktop/DesktopMarketFactRow.ets',
  terminal: 'entry/src/main/ets/desktop/DesktopTerminalCleanupOverlay.ets',
  outline: 'entry/src/main/ets/desktop/DesktopTurnOutline.ets',
  inlineImage: 'entry/src/main/ets/desktop/DesktopMarkdownInlineImageTarget.ets',
  settings: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets'
};

const FOCUS_BOX = '.focusBox(desktopFocusBox())';
const SWITCH_FOCUS_BOX = '.focusBox(desktopGeneralSwitchFocusBox())';
const FOCUS_TOUCH = '.focusOnTouch(false)';

/** 逐控件链提取：从指定控件（Button( / Toggle(）行起，累计花括号/圆括号深度，直到深度归零且下一非空行不以 `.` 续链。 */
function controlChains(text, headRe) {
  const lines = text.split('\n');
  const chains = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!headRe.test(lines[i])) { continue; }
    let depth = 0;
    let chain = '';
    let j = i;
    for (; j < lines.length; j += 1) {
      const line = lines[j];
      chain += line + '\n';
      let inSingle = false;
      let inDouble = false;
      for (let k = 0; k < line.length; k += 1) {
        const ch = line[k];
        if (inSingle) { if (ch === "'" && line[k - 1] !== '\\') { inSingle = false; } continue; }
        if (inDouble) { if (ch === '"' && line[k - 1] !== '\\') { inDouble = false; } continue; }
        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '/' && line[k + 1] === '/') { break; }
        if (ch === '{' || ch === '(') { depth += 1; }
        else if (ch === '}' || ch === ')') { depth -= 1; }
      }
      if (depth > 0) { continue; }
      let next = j + 1;
      while (next < lines.length && (lines[next].trim() === '' || lines[next].trim().startsWith('//'))) { next += 1; }
      if (next < lines.length && lines[next].trim().startsWith('.')) { continue; }
      break;
    }
    chains.push({
      startLine: i + 1,
      endLine: j + 1,
      text: chain
    });
    i = j;
  }
  return chains;
}

export function buttonChains(text) {
  return controlChains(text, /^\s*(?:\}\s*)?Button\s*\(/);
}

export function toggleChains(text) {
  return controlChains(text, /^\s*(?:\}\s*)?Toggle\s*\(/);
}

function count(text, re) {
  return (text.match(re) || []).length;
}

const squash = (text) => text.replace(/\s+/g, ' ').trim();
const looseContains = (text, snippet) => squash(text).includes(squash(snippet));
function loosePattern(snippet) {
  return new RegExp(snippet.trim().split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));
}
const looseReplace = (text, snippet, replacement) => text.replace(loosePattern(snippet), replacement);

export function judge(src) {
  const problems = [];
  const need = (code, ok, msg) => { if (!ok) { problems.push(`[${code}] ${msg}`); } };

  // ---------- A. 共享 helper 导入 ----------
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    if (!text) { problems.push(`[A] 缺少 ${rel}`); continue; }
    need('A', /import \{ desktopFocusBox \} from '\.\/DesktopFocus';/.test(text),
      `${rel}：未从共享 DesktopFocus 导入 desktopFocusBox`);
  }

  // ---------- B. 每个 Button 链逐一接环，focusBox 与 focusOnTouch(false) 成对 ----------
  for (const [key, rel] of Object.entries(FILES)) {
    const text = src[key] || '';
    if (!text) { continue; }
    const buttons = count(text, /\bButton\s*\(/g);
    const box = count(text, /\.focusBox\(desktopFocusBox\(\)\)/g);
    const touch = count(text, /\.focusOnTouch\(false\)/g);
    need('B', box >= buttons, `${rel}：focusBox 覆盖不足（Box ${box} < Button ${buttons}）`);
    need('B', touch >= box, `${rel}：focusBox 缺少配套 focusOnTouch(false)（Box ${box} vs Touch ${touch}）`);
    need('B', !/\.focusBox\(\s*\{/.test(text) && !/FocusBoxStyle/.test(text.replace(/\.focusBox\(desktopFocusBox\(\)\)/g, '')),
      `${rel}：本地复制 focusBox 几何/取色（应从共享 DesktopFocus 取）`);
    const chains = buttonChains(text);
    need('B', chains.length === buttons, `${rel}：Button 链解析数 ${chains.length} != Button(${buttons})`);
    for (const chain of chains) {
      const head = chain.text.split('\n').map((l) => l.trim()).join(' ').slice(0, 72);
      need('B', chain.text.includes(FOCUS_BOX), `${rel}:${chain.startLine} Button 链缺 focusBox（${head}…）`);
      need('B', chain.text.includes(FOCUS_TOUCH), `${rel}:${chain.startLine} Button 链缺 focusOnTouch(false)（${head}…）`);
    }
    // Switch（Toggle）共用胶囊焦点环：每个 Toggle 链逐一接 desktopGeneralSwitchFocusBox() + focusOnTouch(false)，
    // 且 helper 必须来自共享 DesktopGeneralSwitch，不得本地复制几何/取色。
    const toggles = count(text, /\bToggle\s*\(/g);
    if (toggles > 0) {
      need('A', /import \{[^}]*\bdesktopGeneralSwitchFocusBox\b[^}]*\} from '\.\/DesktopGeneralSwitch';/.test(text),
        `${rel}：未从共享 DesktopGeneralSwitch 导入 desktopGeneralSwitchFocusBox`);
      const toggleList = toggleChains(text);
      need('B', toggleList.length === toggles, `${rel}：Toggle 链解析数 ${toggleList.length} != Toggle(${toggles})`);
      for (const chain of toggleList) {
        const head = chain.text.split('\n').map((l) => l.trim()).join(' ').slice(0, 72);
        need('B', chain.text.includes(SWITCH_FOCUS_BOX), `${rel}:${chain.startLine} Toggle(Switch) 链缺共享胶囊 focusBox（${head}…）`);
        need('B', chain.text.includes(FOCUS_TOUCH), `${rel}:${chain.startLine} Toggle(Switch) 链缺 focusOnTouch(false)（${head}…）`);
      }
    }
  }

  // ---------- C. 关键控件链钉点 ----------
  const pins = {
    dialog: [
      ["desktopPluginRemoveClose').width(28).height(28).padding(0).borderRadius(Radius.S)", '卸载确认关闭钮 key/几何'],
      [".accessibilityText($r('app.string.a11y_close_plugin_maintenance')).focusBox(desktopFocusBox()).focusOnTouch(false)", '卸载确认关闭钮焦点环'],
      ["desktopPluginRemoveCancel').defaultFocus(true).height(36)", '卸载确认取消钮 defaultFocus/几何'],
      ["this.setHover('removeCancel', isHover); })", '卸载确认取消钮 hover 保留'],
      ["desktopPluginRemoveConfirm').height(36)", '卸载确认确认钮 key/几何'],
      ["backgroundColor($r('app.color.desktop_state_error_primary'))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", '卸载确认确认钮焦点环'],
      ["desktopPluginMaintenanceApproveBuilds').width('100%').height(40)", '构建审批重试钮 key/几何'],
      ["desktopPluginMaintenanceHeaderClose').width(28).height(28)", '更新弹窗关闭钮 key/几何'],
      ["desktopPluginMaintenanceOutputToggle').height(24)", '输出折叠钮 key/几何'],
      ["desktopPluginMaintenanceUpdating').height(36)", '运行中禁用钮 key/几何'],
      [".focusBox(desktopFocusBox()).focusOnTouch(false).enabled(false).opacity(0.4).hoverEffect(HoverEffect.None)", '运行中禁用钮焦点环 + 0.4 禁用保留'],
      ["desktopPluginMaintenanceClose').height(36)", '更新弹窗取消/完成钮 key/几何'],
      ["desktopPluginMaintenanceConfirm').height(36)", '更新弹窗确认钮 key/几何'],
      ["this.setHover('confirm', isHover); })", '更新弹窗确认钮 hover 保留'],
      ["this.setHover('finish', isHover); })", '更新弹窗完成钮 hover 保留'],
      [".accessibilityRole(AccessibilityRoleType.DIALOG)", '更新弹窗 DIALOG 角色保留'],
      [".accessibilityRole(AccessibilityRoleType.ALERT_DIALOG)", '卸载确认 ALERT_DIALOG 角色保留'],
      [".focusable(true).onKeyEvent((event: KeyEvent): boolean => this.dialogEscape(event))", '模态容器 focusable + Escape 保留']
    ],
    marketDetail: [
    ["Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Text($r('app.string.desktop_plugin_maintenance_update_action'))", '更新钮模板'],
    [".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })\n        .accessibilityText($r('app.string.desktop_plugin_discover_update_title', this.title, target.version))\n        .focusBox(desktopFocusBox()).focusOnTouch(false)", '更新钮焦点环'],
    ["}.key(this.installedKey).height(28).borderRadius(Radius.S).enabled(this.canOpen)", '已安装钮 key/enabled 保留'],
    [".accessibilityText($r('app.string.desktop_plugin_discover_view_installed', this.title))\n        .focusBox(desktopFocusBox()).focusOnTouch(false)", '已安装钮焦点环'],
    [".key(this.installKey).height(28).borderRadius(Radius.S).padding({ left: 10, right: 10 })\n          .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(this.installEnabled)", '安装钮 key/enabled 保留'],
    [".accessibilityText($r('app.string.desktop_plugin_market_entry_install_title', this.title))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", '安装钮焦点环'],
    [".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(false)", '不兼容禁装钮 enabled(false) 保留'],
    ["this.presentedVersion()?.runtime ?? ''))\n            .focusBox(desktopFocusBox()).focusOnTouch(false)", '不兼容禁装钮焦点环'],
    ["Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })\n      .key(key).height(28)", '版本行按钮模板'],
    [".enabled(!this.busy)\n      .accessibilityText(aria)\n      .focusBox(desktopFocusBox()).focusOnTouch(false)", '版本行按钮焦点环'],
    ["}.key(DESKTOP_MARKET_DETAIL_BACK_ID)\n        .id(DESKTOP_MARKET_DETAIL_BACK_ID)", '返回钮 key/id 保留'],
    [".onClick(this.onBack)\n        .onKeyEvent((event: KeyEvent): boolean => this.onBackKey(event))", '返回钮返回键保留'],
    ["desktopPluginMarketDetailRetry').height(28)", '详情重试钮 key/几何'],
    [".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .onClick((): void => { this.readDocument(true); })", '详情重试钮焦点环']
  ],
    versionPicker: [
    ["}.key(this.anchorId).id(this.anchorId)\n      .height(30).padding({ left: 8, right: 8 }).borderRadius(7).focusOnTouch(false).focusBox(desktopFocusBox())", '版本选择锚点钮 focusBox + 保留 key/id/focusOnTouch'],
    [".enabled(!this.disabled && this.choices.length > 0)\n      .onClick((): void => { this.togglePicker(false); })", '版本选择钮 enabled/onClick 保留'],
    [".onKeyPreIme((event: KeyEvent): boolean => this.anchorKey(event))\n      .bindPopup(this.pickerOpen, this.versionPopupOptions()).hoverEffect(HoverEffect.Auto)", '版本选择钮键盘/popup 保留']
  ],
    factRow: [
    ["}.key(this.factKey).padding(0).backgroundColor(Color.Transparent).accessibilityText(this.factValue)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)", '事实行链接钮 focusBox + key/读屏保留'],
    [".onClick((): void => { openExternalUrl(this.factValue); })\n            .onHover((hovered: boolean): void => { this.linkHovered = hovered; })\n            .hoverEffect(HoverEffect.None)", '事实行链接 hover/下划线保留']
  ],
    terminal: [
    ["Button($r('app.string.desktop_terminal_chrome_retry'), {\n              type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL\n            }).key('desktopTerminalCleanupRetry-' + failure.id)", '终端清理重试钮 key 保留'],
    [".accessibilityDescription(this.notice(failure)).enabled(this.canRetry)\n              .focusBox(desktopFocusBox()).focusOnTouch(false)", '终端清理重试钮 focusBox + enabled/读屏保留']
  ],
    outline: [
    ["}.key('desktopTurnOutlineMark-' + row.turn).width(RAIL_WIDTH).height(MARK_PITCH)\n      .padding(0).borderRadius(Radius.S).stateEffect(false).backgroundColor(Color.Transparent).focusOnTouch(false)\n      .focusBox(desktopFocusBox())", '大纲标记钮 focusBox + 保留 key/几何/focusOnTouch'],
    [".onFocus((): void => { this.focusing(row.turn, true); })\n      .onBlur((): void => { this.focusing(row.turn, false); })", '大纲预览聚焦/失焦保留'],
    [".bindPopup(this.previewTurn === row.turn, {", '大纲预览 popup 保留']
  ],
    inlineImage: [
    ["}.key(this.nodeKey).width(this.boxWidth).height(this.boxHeight).padding(0).borderRadius(Radius.S)\n      .backgroundColor(Color.Transparent).accessibilityText(this.label).focusOnTouch(false).focusBox(desktopFocusBox()).focusable(true)", '行内图片钮 focusBox + 保留 key/几何/focusOnTouch/focusable'],
    [".draggable(true).onDragStart((event: DragEvent): DragItemInfo => this.beginDrag(event))", '行内图片拖拽保留'],
    [".bindContextMenu(this.imageMenu.anchor !== undefined, DesktopAttachmentContextMenu(this.imageMenu),", '行内图片菜单保留']
  ],
    settings: [
    [".width(24).height(24).padding(0).borderRadius(Radius.S).focusBox(desktopFocusBox()).focusOnTouch(false)", '帮助钮焦点环保留（R23-2）'],
    ["Button($r('app.string.desktop_shell_settings_reset'), { buttonStyle: ButtonStyleMode.TEXTUAL })\n            .fontSize(Fs.CAPTION).enabled(this.canEdit())\n            .focusBox(desktopFocusBox()).focusOnTouch(false)\n            .fontColor(this.canEdit() && this.resetHoverField === this.resetFieldKey(namespace, field) ?\n              $r('sys.color.font_primary') : $r('sys.color.font_secondary'))\n            .opacity(1)", '重置钮焦点环 + label-secondary/hover label-primary + 禁用不透明（fields.module.css .reset）'],
    ["            .onHover((hovered: boolean): void => {\n              const key = this.resetFieldKey(namespace, field);\n              if (hovered && this.canEdit()) { this.resetHoverField = key; }\n              else if (this.resetHoverField === key) { this.resetHoverField = ''; }\n            })\n        }", '重置钮启用态 hover 接线保留'],
    ["            .opacity(1)\n            .backgroundColor(Color.Transparent).stateEffect(false)\n            .key('pluginSettingReset-' + field).onClick((): void => { this.stage(namespace, field); }).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)", '重置钮透明底/stateEffect(false)/HoverEffect.None + 原 stage/几何保留（fields.module.css .reset 12/18 无系统灰底）'],
    ["Button({ buttonStyle: ButtonStyleMode.TEXTUAL }) {\n        Row({ space: Sp.M }) {\n          Text(this.providerName(capability, field))", 'provider 选择钮模板'],
    [".key(this.providerButtonId(field)).id(this.providerButtonId(field)).enabled(this.canChooseWebProvider())\n        .focusBox(desktopFocusBox()).focusOnTouch(false)", 'provider 选择钮焦点环 + 保留 key/id/enabled'],
    [".onKeyPreIme((event: KeyEvent): boolean => this.providerButtonKey(event, capability, field))\n        .bindPopup(this.providerPickerOpen && this.providerPicker?.field === field, this.providerPickerOptions()).hoverEffect(HoverEffect.None)", 'provider 选择钮键盘/popup 保留'],
    [".key('pluginSettingProviderRetry-' + field).height(28).padding({ left: 10, right: 10 })\n            .borderRadius(Radius.S).fontSize(Fs.CAPTION)\n            .border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') }).enabled(!this.saving)\n            .focusBox(desktopFocusBox()).focusOnTouch(false)", 'provider 重试钮焦点环 + key/enabled 保留'],
    [".key('pluginSetting-' + capability + 'Billing')", 'billing 选择钮 key 保留'],
    [".height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)\n          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })", 'billing 选择钮 h34/padding12/Radius.M/l4 描边保留'],
    [".backgroundColor(this.billingHoverField === capability && this.canEdit() &&\n            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?\n            $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))", 'billing 选择钮 layer3 底/hover 薄纱保留'],
    [".enabled(this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", 'billing 选择钮焦点环 + 禁用保留'],
    [".key('pluginSettingCatalogRetry').enabled(!this.saving)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", 'catalog 重试钮焦点环 + key/enabled 保留'],
    [".key('pluginSetting-subagentDefaultModel').height(34).padding({ left: 12, right: 12 })", '子代理默认模型钮 key/几何'],
    [".constraintSize({ maxWidth: '60%' }).borderRadius(Radius.M)", '子代理默认模型钮 60% 上限（SubagentDefaultModelField.module.css .anchor）'],
    [".enabled(this.canEdit())\n          .focusBox(desktopFocusBox()).focusOnTouch(false)\n          .accessibilityDescription(this.localized(this.defaultModelLabel()))", '子代理默认模型钮焦点环 + enabled/读屏保留'],
    [".bindMenu(this.defaultModelChoices(), desktopMenuOptions(Placement.BottomRight))", '子代理默认模型 bindMenu 保留'],
    [".onClick((): void => { this.save(namespaces); })", '保存钮 onClick 保留'],
    ["Button(this.saving ? $r('app.string.desktop_timeline_saving') : $r('app.string.desktop_timeline_save'),", '保存钮模板保留'],
    ["Toggle({ type: ToggleType.Switch, isOn: this.subagentAuthorization().enabled }).systemMaterial(controlMaterial())\n          .key('pluginSetting-subagentModelToggle')", '子代理模型 Switch key 保留'],
    [".switchStyle(desktopGeneralSwitchStyle(this.subagentAuthorization().enabled))\n          .opacity(this.canEdit() ? 1 : 0.5)\n          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)", '子代理模型 Switch 共用胶囊焦点环保留'],
    ["Toggle({ type: ToggleType.Switch, isOn: this.retainOnArchive() }).systemMaterial(controlMaterial())\n          .key(DESKTOP_WORKTREE_RETAIN_INPUT_ID).id(DESKTOP_WORKTREE_RETAIN_INPUT_ID)", '保留归档 Switch key/id 保留'],
    [".switchStyle(desktopGeneralSwitchStyle(this.retainOnArchive()))\n          .opacity(this.canEdit() ? 1 : 0.5)\n          .focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)", '保留归档 Switch 共用胶囊焦点环保留']
  ]
  };

  for (const [key, list] of Object.entries(pins)) {
    const rel = FILES[key];
    const text = src[key] || '';
    for (const [needle, label] of list) {
      need('C', text.includes(needle), `${rel}：${label} 缺失/回退`);
    }
  }

  // 重置钮：WebUI `fields.module.css:94-113` `.reset` 透明底、12/18 高 18、hover 仅变字色；系统 hover/按压灰底重开必须判红。
  {
    const resetChains = buttonChains(src.settings || '').filter((c) => c.text.includes("'pluginSettingReset-' + field"));
    need('C', resetChains.length === 1 &&
      resetChains.every((c) => c.text.includes('.backgroundColor(Color.Transparent)') &&
        c.text.includes('.stateEffect(false)') && c.text.includes('.hoverEffect(HoverEffect.None)') &&
        c.text.includes('.fontSize(Fs.CAPTION)') && c.text.includes('.height(18)') &&
        c.text.includes('.borderRadius(Radius.M).height(18).padding(0)') &&
        c.text.includes('.opacity(1)') &&
        !c.text.includes('HoverEffect.Auto') && !c.text.includes('HoverEffect.Default')),
      `${FILES.settings}：重置钮必须透明底 + stateEffect(false) + HoverEffect.None + 12/18 高18（系统 hover/按压灰底或旧 h28 回退）`);
  }
  // 搜索指南链接钮：WebUI `WebSearchCard.module.css:126-148` `.hint` 12/1.5=18、`.link` 继承 12/18；
  // 焦点链（focusBox + focusOnTouch）不得因 12/18 调整丢失，旧 13/22 或系统 hover 材质回退判红。
  {
    const guideChains = buttonChains(src.settings || '').filter((c) => c.text.includes("'pluginSettingWebSearchGuide'"));
    const guide = guideChains[0] ? guideChains[0].text : '';
    need('C', guideChains.length === 1 &&
      looseContains(guide, "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) { Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.CAPTION).lineHeight(18)") &&
      looseContains(guide, '.height(18).padding(0).backgroundColor(Color.Transparent)') &&
      !guide.includes('.height(22)') && !guide.includes('.lineHeight(22)') &&
      !guide.includes('fontSize(Fs.COMPACT)') && !guide.includes('fontSize(Fs.SECONDARY)'),
      `${FILES.settings}：搜索指南链接钮必须 12/18（CAPTION + lineHeight18 + 按钮 h18），不得回退旧 13/22`);
    need('C', guideChains.length === 1 && guide.includes(FOCUS_BOX) && guide.includes(FOCUS_TOUCH),
      `${FILES.settings}：搜索指南链接钮焦点环 focusBox + focusOnTouch(false) 缺失/回退`);
    need('C', guideChains.length === 1 &&
      looseContains(guide, ".accessibilityRole(AccessibilityRoleType.HYPERLINK).onHover((hovered: boolean): void => { this.searchGuideHovered = hovered; })") &&
      looseContains(guide, ".fontColor($r('app.color.desktop_state_business_primary'))") &&
      looseContains(guide, '.decoration({ type: this.searchGuideHovered ? TextDecorationType.Underline : TextDecorationType.None })') &&
      looseContains(guide, '.onClick((): void => { this.openWebSearchGuide(); }).hoverEffect(HoverEffect.None)'),
      `${FILES.settings}：搜索指南链接钮 HYPERLINK/hover 下划线/onClick/HoverEffect.None 缺失/回退`);
  }
  // 计费下拉钮：WebUI `WebSearchCard.module.css:35-52` Dropdown 34 / 13px/1.5；焦点、禁用锁、hover/focus 描边与 bindMenu 必须保留。
  {
    const billingChains = buttonChains(src.settings || '').filter((c) => c.text.includes(".key('pluginSetting-' + capability + 'Billing')"));
    const billing = billingChains[0] ? billingChains[0].text : '';
    need('C', billingChains.length === 1 &&
      looseContains(billing, ".hoverEffect(HoverEffect.None).type(ButtonType.Normal).fontSize(Fs.COMPACT).width('100%')") &&
      !billing.includes('fontSize(Fs.SECONDARY)'),
      `${FILES.settings}：billing 下拉钮必须 Fs.COMPACT 13（不得回退 Fs.SECONDARY 14）`);
    need('C', billingChains.length === 1 && billing.includes(FOCUS_BOX) && billing.includes(FOCUS_TOUCH) &&
      looseContains(billing, '.bindMenu(this.billingChoices(capability), desktopMenuOptions(Placement.BottomLeft))') &&
      looseContains(billing, '.enabled(this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability))'),
      `${FILES.settings}：billing 下拉钮焦点环/禁用锁/bindMenu 缺失/回退`);
    need('C', billingChains.length === 1 &&
      looseContains(billing, 'this.billingHoverField === capability && this.canEdit() &&') &&
      looseContains(billing, 'this.billingFocusField === capability && this.canEdit() &&') &&
      looseContains(billing, "$r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3')") &&
      looseContains(billing, ".onHover((hovered: boolean): void => { const editable = this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability); if (hovered && editable) { this.billingHoverField = capability; } else if (this.billingHoverField === capability) { this.billingHoverField = ''; } })") &&
      looseContains(billing, ".onFocus((): void => { if (this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability)) { this.billingFocusField = capability; } }) .onBlur((): void => { if (this.billingFocusField === capability) { this.billingFocusField = ''; } })"),
      `${FILES.settings}：billing 下拉钮 hover/focus 自绘与 layer3 底色回退判红`);
  }
  // billing 撤销钮：WebUI `fields.module.css:94-113` `.reset` 12/18、透明底、secondary→hover primary、仅改字色。
  {
    const revertChains = buttonChains(src.settings || '').filter((c) => c.text.includes('desktop_plugin_settings_revert'));
    const revert = revertChains[0] ? revertChains[0].text : '';
    need('C', revertChains.length === 1 &&
      looseContains(revert, "Button($r('app.string.desktop_plugin_settings_revert'), { buttonStyle: ButtonStyleMode.TEXTUAL })") &&
      revert.includes(FOCUS_BOX) && revert.includes(FOCUS_TOUCH),
      `${FILES.settings}：billing 撤销钮焦点环 focusBox + focusOnTouch(false) 缺失/回退`);
    need('C', revertChains.length === 1 &&
      looseContains(revert, '.fontSize(Fs.CAPTION)') && !revert.includes('fontSize(Fs.SECONDARY)') &&
      looseContains(revert, '.height(18).padding(0)') && looseContains(revert, '.backgroundColor(Color.Transparent).stateEffect(false)') &&
      looseContains(revert, '.opacity(1)'),
      `${FILES.settings}：billing 撤销钮必须 12/18 + h18/pad0 + 透明底/stateEffect(false)/opacity1`);
    need('C', revertChains.length === 1 &&
      looseContains(src.settings || '', "@State private billingRevertHoverField: string = '';") &&
      looseContains(revert, "this.billingRevertHoverField === capability ? $r('sys.color.font_primary') : $r('sys.color.font_secondary')") &&
      looseContains(revert, ".onHover((hovered: boolean): void => { if (hovered) { this.billingRevertHoverField = capability; } else if (this.billingRevertHoverField === capability) { this.billingRevertHoverField = ''; } })"),
      `${FILES.settings}：billing 撤销钮 hover 仅改字色（billingRevertHoverField）缺失/回退`);
    need('C', revertChains.length === 1 &&
      looseContains(revert, '.hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)') &&
      !revert.includes('HoverEffect.Auto') && !revert.includes('HoverEffect.Default') &&
      looseContains(revert, "this.stage(WEB_API_SETTINGS, capability + 'Billing', desktopPluginField(this.document(WEB_API_SETTINGS), capability + 'Billing'));"),
      `${FILES.settings}：billing 撤销钮 HoverEffect.None/原 stage 行为回退（系统 hover 灰底重开）`);
  }
  // 保存钮 3 个焦点环（R23-2 前既有）保留计数：12 Button = 12 focusBox（帮助 1 + 保存 3 + 本批 8）。
  {
    const settings = src.settings || '';
    const saveChains = buttonChains(settings).filter((c) => c.text.includes('desktop_timeline_save'));
    need('C', saveChains.length === 3 && saveChains.every((c) => c.text.includes(FOCUS_BOX) && c.text.includes(FOCUS_TOUCH)),
      `${FILES.settings}：3 个保存钮焦点环/焦点链回退`);
    need('C', count(settings, /\.focusBox\(desktopFocusBox\(\)\)/g) === 12,
      `${FILES.settings}：focusBox 计数应为 12（帮助 1 + 保存 3 + V23-04 八处）`);
    need('C', count(settings, /\.focusBox\(desktopGeneralSwitchFocusBox\(\)\)/g) === 2,
      `${FILES.settings}：Switch 共用胶囊 focusBox 计数应为 2`);
    const switchChains = toggleChains(settings);
    need('C', switchChains.length === 2 && switchChains.every((c) => c.text.includes(SWITCH_FOCUS_BOX) && c.text.includes(FOCUS_TOUCH)),
      `${FILES.settings}：2 个 Switch Toggle 链必须接共享胶囊 focusBox + focusOnTouch(false)`);
  }
  // 维护弹窗 10 个 Button 全部接环（V23-03 模态内优先）。
  {
    const dialogChains = buttonChains(src.dialog || '');
    need('C', dialogChains.length === 10, `${FILES.dialog}：应为 10 个 Button`);
    need('C', dialogChains.every((c) => c.text.includes(FOCUS_BOX) && c.text.includes(FOCUS_TOUCH)),
      `${FILES.dialog}：10 个模态 Button 未全部接 focusBox/focusOnTouch`);
  }
  // 市场详情 7 个 Button 链全部接环。
  {
    const detailChains = buttonChains(src.marketDetail || '');
    need('C', detailChains.length === 7, `${FILES.marketDetail}：应为 7 个 Button 链`);
    need('C', detailChains.every((c) => c.text.includes(FOCUS_BOX) && c.text.includes(FOCUS_TOUCH)),
      `${FILES.marketDetail}：7 个 Button 链未全部接 focusBox/focusOnTouch`);
  }

  return problems;
}

function replaceNth(text, needle, n, replacement) {
  let from = 0;
  let index = -1;
  for (let i = 0; i <= n; i += 1) {
    index = text.indexOf(needle, from);
    if (index < 0) { return text; }
    from = index + needle.length;
  }
  return text.slice(0, index) + replacement + text.slice(index + needle.length);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const src = {};
  const missing = [];
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) { missing.push(rel); continue; }
    src[key] = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  }
  if (missing.length) {
    for (const rel of missing) console.error(`✗ 缺少受检文件：${rel}`);
    process.exit(1);
  }
  const problems = judge(src);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error(`✗ plugin-focus-batch-r24 门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  console.log('PASS plugin-focus-batch-r24：7 文件 25 个 Button/可聚焦控件与 DesktopPluginSettings 帮助钮外 8 处均接共享 focusBox + focusOnTouch(false)，'
    + 'DesktopPluginSettings 2 个 Switch Toggle 均接共享胶囊 desktopGeneralSwitchFocusBox() + focusOnTouch(false)，'
    + '模态 DIALOG/ALERT_DIALOG + Escape、既有 id/key/禁用/描边底色/键盘/读屏不变量保留');

  if (process.argv.includes('--self-test')) {
    let missed = 0;
    let total = 0;
    const check = (label, mutated) => {
      total += 1;
      const out = judge(mutated);
      if (out.length === 0) { console.error(`✗ 自检：变异体未判红（${label}）`); missed += 1; }
    };
    // 1) 每个文件去掉 import → A 判红。
    for (const key of Object.keys(FILES)) {
      const before = src[key];
      const after = before.replace("import { desktopFocusBox } from './DesktopFocus';\n", '');
      if (after === before) { console.error(`✗ 自检：import 变异锚点未命中（${key}）`); missed += 1; continue; }
      check(`${key} 缺 import`, { ...src, [key]: after });
    }
    // 2) 逐处去掉 focusBox（每个 Button 一处，逐一变异）→ 必须判红。
    for (const key of Object.keys(FILES)) {
      const countBox = count(src[key], /\.focusBox\(desktopFocusBox\(\)\)/g);
      if (countBox === 0) { console.error(`✗ 自检：${key} 无 focusBox 可变异`); missed += 1; continue; }
      for (let n = 0; n < countBox; n += 1) {
        check(`${key} 第 ${n + 1}/${countBox} 处缺 focusBox`, { ...src, [key]: replaceNth(src[key], FOCUS_BOX, n, '') });
      }
    }
    // 2b) 逐处去掉 Switch 共用胶囊 focusBox（每个 Toggle 一处，逐一变异）→ 必须判红。
    for (const key of Object.keys(FILES)) {
      const countSwitchBox = count(src[key], /\.focusBox\(desktopGeneralSwitchFocusBox\(\)\)/g);
      for (let n = 0; n < countSwitchBox; n += 1) {
        check(`${key} 第 ${n + 1}/${countSwitchBox} 处 Switch 缺胶囊 focusBox`, { ...src, [key]: replaceNth(src[key], SWITCH_FOCUS_BOX, n, '') });
      }
    }
    // 3) 逐处去掉 focusOnTouch(false)（每个 Button / Switch 一处，逐一变异）→ 必须判红。
    for (const key of Object.keys(FILES)) {
      const countTouch = count(src[key], /\.focusOnTouch\(false\)/g);
      if (countTouch === 0) { console.error(`✗ 自检：${key} 无 focusOnTouch 可变异`); missed += 1; continue; }
      for (let n = 0; n < countTouch; n += 1) {
        check(`${key} 第 ${n + 1}/${countTouch} 处缺 focusOnTouch(false)`, { ...src, [key]: replaceNth(src[key], FOCUS_TOUCH, n, '') });
      }
    }
    // 4) 本地复制 focusBox 几何 → B 判红。
    check('settings 本地复制 focusBox', { ...src, settings: src.settings.replace(FOCUS_BOX, '.focusBox({ strokeWidth: 2 })') });
    check('settings 本地复制 Switch 胶囊 focusBox', { ...src, settings: src.settings.replace(SWITCH_FOCUS_BOX, '.focusBox({ strokeWidth: 2 })') });
    // 5) 回退既有模态/键盘/无障碍不变量 → C 判红。
    const regressions = [
      ['dialog', "this.setHover('removeCancel', isHover); })", 'this.hoverFooter = \'\'; })'],
      ['dialog', '.accessibilityRole(AccessibilityRoleType.DIALOG)', ''],
      ['versionPicker', '.onKeyPreIme((event: KeyEvent): boolean => this.anchorKey(event))\n      .bindPopup(this.pickerOpen, this.versionPopupOptions()).hoverEffect(HoverEffect.Auto)', ''],
      ['factRow', '.accessibilityText(this.factValue)', ''],
      ['terminal', '.enabled(this.canRetry)', ''],
      ['outline', '.onFocus((): void => { this.focusing(row.turn, true); })', ''],
      ['inlineImage', ".draggable(true).onDragStart((event: DragEvent): DragItemInfo => this.beginDrag(event))", ''],
      ['settings', ".enabled(this.canEdit() && !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability))\n          .focusBox(desktopFocusBox()).focusOnTouch(false)", '.enabled(true)\n          .focusBox(desktopFocusBox()).focusOnTouch(false)'],
      ['settings', "\n            .opacity(1)\n            .backgroundColor(Color.Transparent).stateEffect(false)\n            .key('pluginSettingReset-' + field)", "\n            .backgroundColor(Color.Transparent).stateEffect(false)\n            .key('pluginSettingReset-' + field)"],
      ['settings', ".key('pluginSettingReset-' + field).onClick((): void => { this.stage(namespace, field); }).hoverEffect(HoverEffect.None)", ".key('pluginSettingReset-' + field).onClick((): void => { this.stage(namespace, field); }).hoverEffect(HoverEffect.Auto)"],
      ['settings', "\n            .backgroundColor(Color.Transparent).stateEffect(false)\n            .key('pluginSettingReset-' + field)", "\n            .key('pluginSettingReset-' + field)"],
      ['settings', "\n            .backgroundColor(Color.Transparent).stateEffect(false)\n            .key('pluginSettingReset-' + field)", "\n            .backgroundColor(Color.Transparent)\n            .key('pluginSettingReset-' + field)"],
      ['settings', ".fontColor(this.canEdit() && this.resetHoverField === this.resetFieldKey(namespace, field) ?\n              $r('sys.color.font_primary') : $r('sys.color.font_secondary'))", ".fontColor($r('sys.color.font_secondary'))"],
      ['settings', "            .onHover((hovered: boolean): void => {\n              const key = this.resetFieldKey(namespace, field);\n              if (hovered && this.canEdit()) { this.resetHoverField = key; }\n              else if (this.resetHoverField === key) { this.resetHoverField = ''; }\n            })\n", ''],
      ['settings', "const key = this.resetFieldKey(namespace, field);\n              if (hovered && this.canEdit()) { this.resetHoverField = key; }", "const key = this.resetFieldKey(namespace, field);\n              if (hovered) { this.resetHoverField = key; }"],
            ['settings', ".accessibilityRole(AccessibilityRoleType.HYPERLINK).onHover((hovered: boolean): void => { this.searchGuideHovered = hovered; })", ''],
      ['marketDetail', 'Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })\n      .key(key).height(28)', 'Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })'],
      ['settings', ".focusBox(desktopGeneralSwitchFocusBox()).focusOnTouch(false)", '.focusBox(desktopFocusBox()).focusOnTouch(false)'],
      ['settings', ".key('pluginSetting-subagentModelToggle')", ".key('pluginSetting-subagentModelToggleX')"]
    ];
    for (const [key, from, to] of regressions) {
      const before = src[key];
      const after = before.replace(from, to);
      if (after === before) { console.error(`✗ 自检：回归变异锚点未命中（${key}: ${from.slice(0, 40)}）`); missed += 1; continue; }
      check(`${key} 不变量回退 ${from.slice(0, 32)}`, { ...src, [key]: after });
    }
    const batchRegressions = [
      ['settings', ".fontSize(Fs.CAPTION).enabled(this.canEdit())", ".fontSize(Fs.SECONDARY).enabled(this.canEdit())"],
      ['settings', ".borderRadius(Radius.M).height(18).padding(0)", ".borderRadius(Radius.M).height(28).padding(0)"],
      ['settings', "Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.CAPTION).lineHeight(18)", "Text($r('app.string.desktop_web_search_guide')).fontSize(Fs.COMPACT).lineHeight(22)"],
      ['settings', ".key('pluginSettingWebSearchGuide').height(18)", ".key('pluginSettingWebSearchGuide').height(22)"],
      ['settings', ".key('pluginSettingWebSearchGuide').height(18).padding(0).backgroundColor(Color.Transparent) .focusBox(desktopFocusBox()).focusOnTouch(false)", ".key('pluginSettingWebSearchGuide').height(18).padding(0).backgroundColor(Color.Transparent)"],
      ['settings', ".onClick((): void => { this.openWebSearchGuide(); }).hoverEffect(HoverEffect.None)", ".onClick((): void => { this.openWebSearchGuide(); }).hoverEffect(HoverEffect.Auto)"],
      ['settings', ".hoverEffect(HoverEffect.None).type(ButtonType.Normal).fontSize(Fs.COMPACT).width('100%')", ".hoverEffect(HoverEffect.None).type(ButtonType.Normal).fontSize(Fs.SECONDARY).width('100%')"],
      ['settings', ".bindMenu(this.billingChoices(capability), desktopMenuOptions(Placement.BottomLeft))", ''],
      ['settings', "if (hovered && editable) { this.billingHoverField = capability; }", "if (hovered) { this.billingHoverField = capability; }"],
      ['settings', "@State private billingRevertHoverField: string = '';", ''],
      ['settings', ".focusBox(desktopFocusBox()).focusOnTouch(false) .fontSize(Fs.CAPTION)", ".focusBox(desktopFocusBox()).focusOnTouch(false) .fontSize(Fs.SECONDARY)"],
      ['settings', ".fontColor(this.billingRevertHoverField === capability ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))", ".fontColor($r('sys.color.font_secondary'))"],
      ['settings', ".onHover((hovered: boolean): void => { if (hovered) { this.billingRevertHoverField = capability; } else if (this.billingRevertHoverField === capability) { this.billingRevertHoverField = ''; } })", ''],
      ['settings', ".backgroundColor(Color.Transparent).stateEffect(false) .onHover((hovered: boolean): void => { if (hovered) { this.billingRevertHoverField = capability; }", ".backgroundColor(Color.Transparent) .onHover((hovered: boolean): void => { if (hovered) { this.billingRevertHoverField = capability; }"],
      ['settings', "}).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)", "}).hoverEffect(HoverEffect.Auto).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)"],
      ['settings', "}).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(18).padding(0)", "}).hoverEffect(HoverEffect.None).type(ButtonType.Normal).borderRadius(Radius.M).height(28).padding(0)"]
    ];
    for (const [key, from, to] of batchRegressions) {
      const before = src[key];
      const after = looseReplace(before, from, to);
      if (after === before) { console.error(`✗ 自检：回归变异锚点未命中（${key}: ${squash(from).slice(0, 40)}）`); missed += 1; continue; }
      check(`${key} 不变量回退 ${squash(from).slice(0, 32)}`, { ...src, [key]: after });
    }
    if (missed > 0) process.exit(3);
    console.log(`自检通过：${total} 个变异体全部判红（逐处缺 focusBox/focusOnTouch、缺 import、本地复制、既有不变量回退）。`);
  }
}
