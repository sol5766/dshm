#!/usr/bin/env node
/**
 * R51-8 门禁：UI 小组件（安装弹窗 GitHub 回退取消钮 / 聊天回到底部 / 云同步恢复模态）。
 *
 * 受检矩阵（只读三个受检 .ets + 共享 token 定义，不跨任务改文件）：
 *   F14  插件安装弹窗 GitHub 回退脚部取消钮对齐 WebUI Modal footer 默认 md：
 *        ButtonType.Normal + Normal 样式、h36、padding 0 14、radius-md Radius.M（与右侧主钮同圆角）、
 *        14/22 Regular、label-primary 字、0.5px border-l3 描边且描边自带 radius: Radius.M（避免真机直角）、
 *        透明底 + 受控 hover interactive-bg-hover
 *        （desktop_surface_hover）、HoverEffect.None、focusBox(desktopFocusBox()) + focusOnTouch(false)、
 *        onClick(this.onClose) 保留；右侧 mirror 主钮 h36/R12/defaultFocus/primaryFill/onHover/onClick 保留。
 *   F15  聊天“回到底部”浮动钮对齐 ChatView.module.css `.toBottom`：
 *        34×34/padding0/ButtonType.Circle；描边 0.5px `desktop_hairline_l3`（elevation stroke，去掉 1px
 *        `workspace_border`）；回退底色 `desktop_surface_layer2`（button-floating-fill），hover
 *        `desktop_surface_hover_solid`（button-floating-hover）；elevation-panel 轻阴影
 *        `desktop_surface_shadow_panel` / radius 8 / offsetY 3（去掉 #20000000 重阴影）；受控 onHover +
 *        HoverEffect.None；材质可用路径保留 `.systemMaterial(this.returnMaterial)` 且 hover 切
 *        `composerButtonMaterial(desktop_surface_hover_solid)` tint，不可用时回退实色底；焦点环 /
 *        key / 无障碍名 / onClick / Tabs 分支保留。
 *   F19  云同步恢复模态 openCustomDialog `cornerRadius: DESKTOP_RADIUS_PANEL`（28，Modal `--dsw-radius-panel`），
 *        禁止回到 20；dialogMaterial / systemMaterial / 实底回退 / onDidDisappear / 云同步守卫逻辑保留。
 *   TOKENS 共享常量与 base/dark 颜色值（floating-fill / floating-hover / border-l3 / panel shadow）精确对齐。
 *
 * 用法：
 *   node tools/check-ui-small-controls-r51.mjs
 *   node tools/check-ui-small-controls-r51.mjs --self-test
 *
 * 退出码：0 通过；1 基线判定失败；2 前置缺失；3 自检臂失败。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  install: 'entry/src/main/ets/desktop/DesktopPluginInstallDialog.ets',
  chatScroll: 'entry/src/main/ets/desktop/DesktopChatScrollControls.ets',
  cloud: 'entry/src/main/ets/desktop/DesktopCloudSyncSettings.ets',
  surfaceTokens: 'entry/src/main/ets/desktop/DesktopSurfaceTokens.ets',
  baseColors: 'entry/src/main/resources/base/element/color.json',
  darkColors: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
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

function jsonColor(text, name) {
  try {
    const data = JSON.parse(text);
    const row = (data.color || []).find((entry) => entry.name === name);
    return row ? String(row.value).toUpperCase() : '';
  } catch (_) {
    return '';
  }
}

function replaceOnce(text, needle, replacement, label) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (text.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function replaceInRegion(text, start, end, needle, replacement, label) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`self-test 区域未命中（${label}）：${start.slice(0, 80)}`);
  const region = text.slice(a, b);
  const at = region.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中（${label}）：${needle.slice(0, 90)}`);
  if (region.indexOf(needle, at + needle.length) >= 0) {
    throw new Error(`self-test 锚点不唯一（${label}）：${needle.slice(0, 90)}`);
  }
  return text.slice(0, a) + region.slice(0, at) + replacement + region.slice(at + needle.length) + text.slice(b);
}

export function judge(data) {
  const install = String(data?.install ?? '');
  const chatScroll = String(data?.chatScroll ?? '');
  const cloud = String(data?.cloud ?? '');
  const surfaceTokens = String(data?.surfaceTokens ?? '');
  const baseSurface = String(data?.baseSurface ?? '');
  const darkSurface = String(data?.darkSurface ?? '');
  const baseColors = String(data?.baseColors ?? '');
  const darkColors = String(data?.darkColors ?? '');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  // ── TOKENS：共享常量与 base/dark 颜色精确对齐 WebUI ───────────────────────────────────────
  need('TOKENS',
    surfaceTokens.includes('export const DESKTOP_RADIUS_PANEL: number = 28;') &&
    surfaceTokens.includes('export const DESKTOP_RADIUS_PILL: number = 999;') &&
    surfaceTokens.includes('export const DESKTOP_HAIRLINE_BORDER: number = 0.5;') &&
    surfaceTokens.includes('export const DESKTOP_ELEVATION_PANEL_RADIUS: number = 8;') &&
    surfaceTokens.includes('export const DESKTOP_ELEVATION_PANEL_OFFSET_Y: number = 3;'),
    'DesktopSurfaceTokens 常量（panel 28 / pill 999 / hairline 0.5 / elevation 8·3）锚点回退');
  need('TOKENS',
    jsonColor(baseSurface, 'desktop_surface_layer2') === '#FFFFFF' &&
    jsonColor(darkSurface, 'desktop_surface_layer2') === '#2C2C2E',
    'button-floating-fill 对齐：base #FFFFFF / dark #2C2C2E（desktop_surface_layer2）');
  need('TOKENS',
    jsonColor(baseSurface, 'desktop_surface_hover_solid') === '#F1F3F5' &&
    jsonColor(darkSurface, 'desktop_surface_hover_solid') === '#353638',
    'button-floating-hover 对齐：base #F1F3F5 / dark #353638（desktop_surface_hover_solid）');
  need('TOKENS',
    jsonColor(baseColors, 'desktop_hairline_l3') === '#1F000000' &&
    jsonColor(darkColors, 'desktop_hairline_l3') === '#29FFFFFF',
    'elevation stroke 对齐：base #1F000000 / dark #29FFFFFF（border-l3 = desktop_hairline_l3）');
  need('TOKENS',
    jsonColor(baseSurface, 'desktop_surface_shadow_panel') === '#08000000' &&
    jsonColor(darkSurface, 'desktop_surface_shadow_panel') === '#08000000',
    'elevation-panel 轻阴影对齐：desktop_surface_shadow_panel #08000000（≈rgba(0,0,0,.03)）');

  // ── F14：GitHub 回退脚部取消钮 = Modal footer 默认 md ────────────────────────────────────
  const githubActions = sliceBetween(install, 'private GithubActions() {', ['\n  }\n']);
  const githubCancel = sliceBetween(githubActions,
    "Button($r('app.string.desktop_plugin_install_github_cancel'),", ['\n      Button(this.installer.asksGithubMirror()']);
  const githubMirror = sliceBetween(githubActions,
    'Button(this.installer.asksGithubMirror()', ['\n    }.width(\'100%\')']);
  need('F14', githubActions.includes('Row({ space: 8 })') && githubActions.includes('Blank().layoutWeight(1)'),
    'GithubActions 布局（Row space 8 + Blank 右对齐）回退');
  need('F14', githubCancel.includes("Button($r('app.string.desktop_plugin_install_github_cancel'),") &&
    githubCancel.includes('{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }') &&
    githubCancel.includes(".key('desktopPluginInstallGithubCancel')"),
    '取消钮必须是 ButtonType.Normal + Normal 样式并保留 key');
  need('F14', githubCancel.includes('.height(36)') &&
    githubCancel.includes('.padding({ left: 14, right: 14 })') &&
    githubCancel.includes('.borderRadius(Radius.M)') &&
    !githubCancel.includes('Radius.S'),
    '取消钮 md 尺寸/圆角回退：应为 h36 / padding 0 14 / Radius.M（不得回 Radius.S）');
  need('F14', githubCancel.includes('.fontSize(Fs.SECONDARY)') &&
    githubCancel.includes('.fontWeight(FontWeight.Regular)') &&
    githubCancel.includes(".fontColor($r('app.color.desktop_surface_label_primary'))"),
    '取消钮字号/字重/颜色回退：应为 14 / Regular / label-primary（Button.module.css md）');
  need('F14', githubCancel.includes(".border({ width: 0.5, radius: Radius.M, color: $r('app.color.desktop_hairline_l3') })") &&
    !githubCancel.includes(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l3') })") &&
    !/\.border\(\{[^}]*width:\s*(?!0\.5\b)[\d.]+/.test(githubCancel) &&
    githubCancel.includes(".backgroundColor(this.hoverKey === 'githubCancel' ? $r('app.color.desktop_surface_hover') : Color.Transparent)") &&
    githubCancel.includes(".onHover((isHover: boolean): void => { this.setHover('githubCancel', isHover); })") &&
    githubCancel.includes('.hoverEffect(HoverEffect.None)') &&
    !githubCancel.includes('HoverEffect.Auto'),
    '取消钮 outline 描边/透明底/受控 hover 回退：应 0.5px border-l3 且 radius: Radius.M（缺 radius 即真机直角回退）+ surface_hover + HoverEffect.None');
  need('F14', githubCancel.includes('.onClick(this.onClose)') &&
    githubCancel.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
    '取消钮事件/焦点链回退：onClick(this.onClose) 与共享 focusBox/focusOnTouch 必须保留');
  need('F14', githubMirror.includes(".key('desktopPluginInstallUseMirror').height(36).borderRadius(Radius.M).defaultFocus(true)") &&
    githubMirror.includes(".backgroundColor(this.primaryFill('mirror', true))") &&
    githubMirror.includes(".fontColor($r('app.color.desktop_surface_label_primary_foreground'))") &&
    githubMirror.includes(".onHover((isHover: boolean): void => { this.setHover('mirror', isHover); })") &&
    githubMirror.includes('this.installer.recoverGithub();') &&
    githubMirror.includes('.hoverEffect(HoverEffect.None).focusBox(desktopFocusBox()).focusOnTouch(false).fontSize(Fs.SECONDARY)') &&
    githubMirror.includes('borderRadius(Radius.M)'),
    '右侧 mirror 主钮 h36/R12/defaultFocus/primaryFill/hover/onClick/focusBox 回退（两钮须同为 md r12）');

  // ── F15：聊天“回到底部”浮动钮 = WebUI .toBottom + elevation-panel ──────────────────────────
  const returnTail = sliceBetween(chatScroll, 'export struct DesktopChatReturnToTail {', ['\n}\n']);
  const returnButton = sliceBetween(returnTail, 'private ReturnButton() {', ['\n\n  @Builder\n  private ReturnTabBar()']);
  need('F15', chatScroll.includes("import { composerButtonMaterial } from 'platform';") &&
    /import \{[^}]*DESKTOP_ELEVATION_PANEL_OFFSET_Y[^}]*DESKTOP_ELEVATION_PANEL_RADIUS[^}]*DESKTOP_HAIRLINE_BORDER[^}]*DESKTOP_RADIUS_PILL[^}]*\} from '\.\/DesktopSurfaceTokens';/.test(chatScroll),
    '回到底部按钮须导入共享 elevation/hairline/radius 常量（DesktopSurfaceTokens）');
  need('F15', returnTail.includes('private readonly returnMaterialBase = composerButtonMaterial();') &&
    returnTail.includes("private readonly returnMaterialHover = composerButtonMaterial($r('app.color.desktop_surface_hover_solid'));") &&
    returnTail.includes('private returnMaterial = this.returnMaterialBase;') &&
    returnTail.includes('private setReturnHovered(hovered: boolean): void {') &&
    returnTail.includes('this.returnHovered = hovered;') &&
    returnTail.includes('this.returnMaterial = hovered && this.returnMaterialHover !== undefined ? this.returnMaterialHover : this.returnMaterialBase;'),
    '材质回退双路径回退：base/hover 两份 composerButtonMaterial + setReturnHovered 切换 tint');
  need('F15', returnButton.includes('Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.NORMAL })') &&
    returnButton.includes(".width(34).height(34).padding(0)") &&
    returnButton.includes('.width(16).height(16)'),
    '浮动钮尺寸回退：应为 Circle 34×34 / padding0 / 图标 16');
  need('F15', returnButton.includes(".border({ width: DESKTOP_HAIRLINE_BORDER, radius: DESKTOP_RADIUS_PILL, color: $r('app.color.desktop_hairline_l3') })") &&
    !returnButton.includes('workspace_border') &&
    !/\.border\(\{[^}]*width:\s*1\b/.test(returnButton) &&
    !/\.border\(\{[^}]*radius:\s*999\b/.test(returnButton),
    '浮动钮描边回退：应为 0.5px DESKTOP_HAIRLINE_BORDER + border-l3（elevation stroke），去 1px workspace_border / 裸 999');
  need('F15', returnButton.includes('.backgroundColor(this.returnMaterialBase === undefined ?') &&
    returnButton.includes("(this.returnHovered ? $r('app.color.desktop_surface_hover_solid') : $r('app.color.desktop_surface_layer2')) : Color.Transparent)") &&
    !returnButton.includes('workspace_panel'),
    '浮动钮底色回退：回退路径应为 button-floating-fill(layer2) / hover(floating-hover solid)，材质路径 Transparent，去 workspace_panel');
  need('F15', returnButton.includes('.shadow(this.returnMaterial === undefined ? {') &&
    returnButton.includes('radius: DESKTOP_ELEVATION_PANEL_RADIUS') &&
    returnButton.includes("color: $r('app.color.desktop_surface_shadow_panel')") &&
    returnButton.includes('offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y') &&
    !returnButton.includes('#20000000') &&
    !/\.shadow\([^)]*radius:\s*8\b/.test(returnButton) &&
    !/\.shadow\([^)]*offsetY:\s*2\b/.test(returnButton),
    '浮动钮阴影回退：应为 elevation-panel 轻阴影（DESKTOP_ELEVATION_PANEL_RADIUS 8 / shadow_panel / offsetY 3），去 #20000000/r8/offsetY2');
  need('F15', returnButton.includes('.systemMaterial(this.returnMaterial)') &&
    returnButton.includes('.onHover((hovered: boolean): void => { this.setReturnHovered(hovered); })') &&
    returnButton.includes('.hoverEffect(HoverEffect.None)') &&
    !returnButton.includes('HoverEffect.Auto'),
    '浮动钮材质/受控 hover 回退：systemMaterial(this.returnMaterial) 保留，onHover 切换 tint，HoverEffect.None');
  need('F15', returnButton.includes('.focusOnTouch(false).focusBox(desktopFocusBox())') &&
    returnButton.includes(".key('desktopChatReturnToTail')") &&
    returnButton.includes(".accessibilityText($r('app.string.desktop_chat_return_to_tail'))") &&
    returnButton.includes('.onClick(this.onReturn)') &&
    returnTail.includes('if (this.returnMaterial === undefined) {') &&
    returnTail.includes('Tabs({ barPosition: BarPosition.End })'),
    '浮动钮焦点/可用性回退：focusBox + focusOnTouch / key / accessibilityText / onClick / Tabs 材质分支须保留');

  // ── F19：云同步恢复模态 = panel radius 28 ───────────────────────────────────────────────
  const openRestore = sliceBetween(cloud, 'private async openRestore(): Promise<void> {', ['\n  private closeRestore()']);
  need('F19', cloud.includes("import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';"),
    '云同步设置须从 DesktopSurfaceTokens 导入 DESKTOP_RADIUS_PANEL');
  need('F19', openRestore.includes('const id = await prompt.openCustomDialog({') &&
    openRestore.includes('isModal: true, autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL,') &&
    !/cornerRadius:\s*20\b/.test(cloud) &&
    !openRestore.includes('cornerRadius: 20'),
    '恢复模态圆角回退：openCustomDialog cornerRadius 必须为 DESKTOP_RADIUS_PANEL(28)，不得回 20');
  need('F19', openRestore.includes('const material = dialogMaterial();') &&
    openRestore.includes('systemMaterial: material,') &&
    openRestore.includes("backgroundColor: material === undefined ? $r('app.color.workspace_panel') : undefined,") &&
    openRestore.includes('onDidDisappear: (): void => { this.restoreDialogId = -1; this.load(); }') &&
    openRestore.includes('!this.alive || this.restoreOpening || this.restoreDialogId >= 0 || port === undefined') &&
    openRestore.includes('this.RestoreContents(port);'),
    '恢复模态云同步逻辑回退：dialogMaterial/systemMaterial/实底回退/唯一打开守卫/onDidDisappear/RestoreContents 须保留');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: 'F14 取消钮圆角回退 Radius.S',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceOnce(d.install,
        ".key('desktopPluginInstallGithubCancel').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)",
        ".key('desktopPluginInstallGithubCancel').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.S)",
        'F14 radius') }),
    },
    {
      name: 'F14 取消钮高度回退 32',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceOnce(d.install,
        ".key('desktopPluginInstallGithubCancel').height(36)",
        ".key('desktopPluginInstallGithubCancel').height(32)",
        'F14 height') }),
    },
    {
      name: 'F14 取消钮 hover 回退 HoverEffect.Auto',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceInRegion(d.install,
        "Button($r('app.string.desktop_plugin_install_github_cancel'),", 'Button(this.installer.asksGithubMirror()',
        '.hoverEffect(HoverEffect.None)', '.hoverEffect(HoverEffect.Auto)', 'F14 hoverEffect') }),
    },
    {
      name: 'F14 取消钮丢 focusBox',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceInRegion(d.install,
        "Button($r('app.string.desktop_plugin_install_github_cancel'),", 'Button(this.installer.asksGithubMirror()',
        '.focusBox(desktopFocusBox())', '', 'F14 focusBox') }),
    },
    {
      name: 'F14 取消钮描边回退 1px',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceInRegion(d.install,
        "Button($r('app.string.desktop_plugin_install_github_cancel'),", 'Button(this.installer.asksGithubMirror()',
        '.border({ width: 0.5, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })',
        '.border({ width: 1, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })', 'F14 border') }),
    },
    {
      name: 'F14 取消钮描边丢 radius（真机直角回退）',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceInRegion(d.install,
        "Button($r('app.string.desktop_plugin_install_github_cancel'),", 'Button(this.installer.asksGithubMirror()',
        '.border({ width: 0.5, radius: Radius.M, color: $r(\'app.color.desktop_hairline_l3\') })',
        '.border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l3\') })', 'F14 border radius') }),
    },
    {
      name: 'F14 mirror 主钮圆角回退 Radius.S',
      expect: /\[F14\]/,
      mutate: (d) => ({ install: replaceOnce(d.install,
        ".key('desktopPluginInstallUseMirror').height(36).borderRadius(Radius.M).defaultFocus(true)",
        ".key('desktopPluginInstallUseMirror').height(36).borderRadius(Radius.S).defaultFocus(true)",
        'F14 mirror radius') }),
    },
    {
      name: 'F15 描边回退 1px workspace_border',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, radius: DESKTOP_RADIUS_PILL, color: $r('app.color.desktop_hairline_l3') })",
        ".border({ width: 1, radius: 999, color: $r('app.color.workspace_border') })",
        'F15 border') }),
    },
    {
      name: 'F15 回退底色回退 workspace_panel',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        "(this.returnHovered ? $r('app.color.desktop_surface_hover_solid') : $r('app.color.desktop_surface_layer2')) : Color.Transparent)",
        "(this.returnHovered ? $r('app.color.desktop_surface_hover_solid') : $r('app.color.workspace_panel')) : Color.Transparent)",
        'F15 fill') }),
    },
    {
      name: 'F15 阴影回退 #20000000/r8/offsetY2',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        ".shadow(this.returnMaterial === undefined ? {\n      radius: DESKTOP_ELEVATION_PANEL_RADIUS, color: $r('app.color.desktop_surface_shadow_panel'),\n      offsetY: DESKTOP_ELEVATION_PANEL_OFFSET_Y\n    } : undefined)",
        ".shadow(this.returnMaterial === undefined ? { radius: 8, color: '#20000000', offsetY: 2 } : undefined)",
        'F15 shadow') }),
    },
    {
      name: 'F15 hoverEffect 回退 Auto',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        '.onClick(this.onReturn).hoverEffect(HoverEffect.None)',
        '.onClick(this.onReturn).hoverEffect(HoverEffect.Auto)',
        'F15 hoverEffect') }),
    },
    {
      name: 'F15 材质 hover tint 回退（hover 不再切 material）',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        'this.returnMaterial = hovered && this.returnMaterialHover !== undefined ? this.returnMaterialHover : this.returnMaterialBase;',
        'this.returnMaterial = this.returnMaterialBase;',
        'F15 hover material') }),
    },
    {
      name: 'F15 systemMaterial 被移除',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        '    .systemMaterial(this.returnMaterial)\n', '', 'F15 systemMaterial') }),
    },
    {
      name: 'F15 尺寸回退 36×36',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceOnce(d.chatScroll,
        '.width(34).height(34).padding(0)', '.width(36).height(36).padding(0)', 'F15 size') }),
    },
    {
      name: 'F15 焦点环被移除',
      expect: /\[F15\]/,
      mutate: (d) => ({ chatScroll: replaceInRegion(d.chatScroll,
        'export struct DesktopChatReturnToTail {', '\n  @Builder\n  private ReturnTabBar()',
        '    .focusOnTouch(false).focusBox(desktopFocusBox())\n', '', 'F15 focus') }),
    },
    {
      name: 'F19 恢复模态圆角回退 20',
      expect: /\[F19\]/,
      mutate: (d) => ({ cloud: replaceOnce(d.cloud,
        'isModal: true, autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL,',
        'isModal: true, autoCancel: true, cornerRadius: 20,', 'F19 radius') }),
    },
    {
      name: 'F19 token 导入被移除',
      expect: /\[F19\]/,
      mutate: (d) => ({ cloud: replaceOnce(d.cloud,
        "import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';\n", '', 'F19 import') }),
    },
    {
      name: 'F19 恢复模态材质/实底回退链断裂',
      expect: /\[F19\]/,
      mutate: (d) => ({ cloud: replaceOnce(d.cloud,
        'systemMaterial: material,', 'systemMaterial: undefined,', 'F19 material') }),
    },
    {
      name: 'TOKENS floating-fill 颜色被改（base）',
      expect: /\[TOKENS\]/,
      mutate: (d) => ({ baseSurface: replaceOnce(d.baseSurface,
        '{ "name": "desktop_surface_layer2", "value": "#FFFFFF" }',
        '{ "name": "desktop_surface_layer2", "value": "#FAFAFA" }', 'TOKENS base fill') }),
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
    console.error(`FAIL R51-8 UI 小组件（F14/F15/F19）：${fails.length} 条违规`);
    process.exit(1);
  }
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest(data));
  }
  console.log('PASS R51-8 UI 小组件：F14 安装弹窗取消钮 md r12 / F15 回到底部 elevation+floating+hover 材质双路径 / F19 云同步恢复模态 panel r28');
}