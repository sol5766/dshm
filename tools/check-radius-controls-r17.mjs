#!/usr/bin/env node
/**
 * 门禁 R17（2026-12-17 用户反馈修复·高置信圆角/控件几何残差）：逐项对照随包 WebUI 真源钉住 8 处修复，
 * 并记录 1 处无 WebUI 对应（原生独有）的保留决定。
 *
 *  1. DesktopNativePluginSurface.ets 设置分区导航钮：SettingsRoot.module.css:173-181 `.navCell`
 *     h40 / r12(Radius.M) / padding 9 16 9 12（原 h32 / r8 / 12 12）。
 *  2. DesktopWorkspace.ets 展开搜索框：WorkspaceBrowser.module.css:200-206 `.searchExpanded`
 *     h32 / r12 / padding 0 4 0 0（图标位左 9 保留）/ 0.5px border-l4（原 h36 / r8 / 无描边）。
 *  3. view/SettingsPane.ets 插件页分段 tab：SegmentedControl.module.css:41-44 `.tab`
 *     h28 / padding 0 16 / r8；外框 padding 4 / r12 不变（原 h32 / 12 12）。
 *  4. DesktopCordisControl.ets 行内图标动作钮：CordisPanel.module.css:320-328 `.actionButton`
 *     28×28 / padding 0 / r999（原 h30 / 8 8）；文字型动作仍为胶囊并保留左右 8 内距。
 *  5. DesktopTerminalChrome.ets 终端关闭确认底部两钮：primitives/Button.module.css:9,23-24
 *     md 按钮统一 r12（原 cancel radius 8 / confirm r8）；h36 / padding 14 不变。
 *  6. DesktopShortcutDialog.ets 快捷键参考对话框外框：Reference.module.css:54-62 `.dialog`
 *     border-radius 24（原误用面板 DESKTOP_RADIUS_PANEL=28）；材质/Escape/autoCancel 保留。
 *  7. DesktopFileCodePreview.ets 代码预览卡复制钮：CodeCard.module.css:56-64 `.action`
 *     24×24 / r8（原 28×28）；焦点环/读屏名保留。
 *  8. pages/DesktopWorkspace.ets 工作区文件夹错误模态 + DesktopTimelinePane.ets 时间线转移模态：
 *     WebUI 均走 primitives Modal → Modal.module.css `.dialog` radius-panel 28
 *     （原 22）；保留 dialogMaterial / systemMaterial。
 *     （DesktopCloudSyncSettings.ets 恢复弹层 cornerRadius 20 属原生独有流程，WebUI 无对应组件，本轮不改。）
 *  9. view/PiAiProviderSheet.ets 行内协议选择钮：ProviderEditor + ModelsSection.module.css:1065-1089
 *     `.input` h32 / padding 0 10 / radius-md 12（原 h36 / r8）；材质/菜单/启用守卫保留。
 *
 * 用法：node tools/check-radius-controls-r17.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ETS = 'entry/src/main/ets/';

const FILES = {
  surface: ETS + 'desktop/DesktopNativePluginSurface.ets',
  workspace: ETS + 'pages/DesktopWorkspace.ets',
  settings: ETS + 'view/SettingsPane.ets',
  cordis: ETS + 'desktop/DesktopCordisControl.ets',
  terminal: ETS + 'desktop/DesktopTerminalChrome.ets',
  shortcut: ETS + 'desktop/DesktopShortcutDialog.ets',
  codePreview: ETS + 'desktop/DesktopFileCodePreview.ets',
  timeline: ETS + 'desktop/DesktopTimelinePane.ets',
  piai: ETS + 'view/PiAiProviderSheet.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // 1. 设置分区导航钮 .navCell
  {
    const src = t[FILES.surface] ?? '';
    const seg = slice(src, ".key('desktopNativePluginSurfaceSection-' + row.id)", ['.onClick((): void => { this.choose(row.id); })']);
    need(seg !== undefined, '✗ surface：找不到设置分区导航钮段');
    if (seg !== undefined) {
      need(seg.includes('.height(40)'), '✗ surface：分区导航钮高度应为 40（SettingsRoot .navCell）');
      need(seg.includes('.padding({ top: 9, bottom: 9, left: 12, right: 16 })'), '✗ surface：分区导航钮内距应为 9 16 9 12');
      need(seg.includes('.borderRadius(Radius.M)'), '✗ surface：分区导航钮圆角应为 Radius.M(12)');
      need(!/\.height\(32\)/.test(seg) && !/\.borderRadius\(Radius\.S\)/.test(seg), '✗ surface：分区导航钮残留旧 32/r8');
      need(seg.includes('.accessibilitySelected(this.selected === row.id)') && seg.includes('safeDesktopNativePluginLabel(row.label, row.id)'),
        '✗ surface：导航钮无障碍选中态/读屏名回退');
    }
  }

  // 2. 工作区展开搜索框 .searchExpanded
  {
    const src = t[FILES.workspace] ?? '';
    const field = slice(src, 'private WorkspaceSearchField() {', ['private WorkspaceTree() {']);
    need(field !== undefined, '✗ workspace：找不到 WorkspaceSearchField');
    if (field !== undefined) {
      need(field.includes(".width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)"),
        '✗ workspace：展开搜索框应为 h32 / r12 / padding 左 9 右 4（.searchExpanded，置于 36 高 header 内居中）');
      need(field.includes(".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })"),
        '✗ workspace：展开搜索框缺 0.5px border-l4 描边');
      need(!field.includes('.height(36)'), '✗ workspace：展开搜索框残留折叠头部 h36');
      need(!field.includes('.margin({ top: 14 })'), '✗ workspace：展开搜索框自带 margin-top 14（应移入父 header）');
      need(field.includes(".key('desktopWorkspaceSearchClear').width(24).height(24).padding(0).borderRadius(8)"),
        '✗ workspace：清除钮 24×24/r8 回退');
      need(field.includes(".key('desktopWorkspaceSearch').id('desktopWorkspaceSearch').height(28)"),
        '✗ workspace：搜索输入框 key/高度回退');
    }
  }

  // 3. 分段 tab .tab
  {
    const src = t[FILES.settings] ?? '';
    const seg = slice(src, 'private pluginInterfaceSection() {', ['if (!this.nativePluginFieldsAvailable())']);
    need(seg !== undefined, '✗ settings：找不到 pluginInterfaceSection');
    if (seg !== undefined) {
      for (const key of ['desktopPluginViewNative', 'desktopPluginViewWeb']) {
        const re = new RegExp(`\\.key\\('${key}'\\)\\.id\\('${key}'\\)\\.height\\(28\\)[\\s\\S]{0,160}?\\.padding\\(\\{ left: 16, right: 16 \\}\\)\\.borderRadius\\(Radius\\.S\\)`);
        need(re.test(seg), `✗ settings：分段 tab ${key} 应为 h28 / padding 0 16 / r8（SegmentedControl .tab）`);
      }
      need(!/id\('desktopPluginView(?:Native|Web)'\)\.height\(32\)/.test(seg), '✗ settings：分段 tab 残留 h32');
      need(!/\.padding\(\{ left: 12, right: 12 \}\)\.borderRadius\(Radius\.S\)/.test(seg), '✗ settings：分段 tab 残留 padding 12');
      need(seg.includes('}.padding(4).borderRadius(Radius.M).backgroundColor($r(\'app.color.desktop_surface_hover\'))'),
        '✗ settings：分段控件外框 padding 4 / r12 / 轨道底色回退');
    }
  }

  // 4. Cordis 行内动作钮 .actionButton
  {
    const src = t[FILES.cordis] ?? '';
    const seg = slice(src, 'private Action(label: Resource', ['private Plugin(row: DesktopCordisRow) {']);
    need(seg !== undefined, '✗ cordis：找不到 Action builder');
    if (seg !== undefined) {
      need(seg.includes(".key(key).width(28).height(28).padding(0).borderRadius(Radius.PILL)"),
        '✗ cordis：图标动作钮应为 28×28 / padding 0 / 999 圆钮');
      need(!/\.height\(30\)/.test(seg), '✗ cordis：动作钮残留 h30');
      need(!/\.height\(30\)\.padding\(\{ left: 8, right: 8 \}\)/.test(seg), '✗ cordis：动作钮残留旧 h30/pad8 链');
      need(seg.includes('.colorFilter($r(\'app.color.desktop_surface_label_tertiary\'))'),
        '✗ cordis：图标颜色 colorFilter(label-tertiary) 回退');
      need(seg.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') && seg.includes('.accessibilityText(label)'),
        '✗ cordis：动作钮焦点环/读屏名回退');
    }
  }

  // 5. 终端关闭确认底部两钮：Button md r12
  {
    const src = t[FILES.terminal] ?? '';
    const seg = slice(src, 'export struct DesktopTerminalCloseConfirmation', ['\n  }\n}']);
    need(seg !== undefined, '✗ terminal：找不到 DesktopTerminalCloseConfirmation');
    if (seg !== undefined) {
      need(seg.includes(".key('desktopTerminalCloseCancel').height(36).padding({ left: 14, right: 14 })"),
        '✗ terminal：取消钮 h36/padding 14 回退');
      need(seg.includes(".border({ width: 0.5, radius: Radius.M, color: $r('app.color.workspace_border') })"),
        '✗ terminal：取消钮圆角应为 Radius.M(12)');
      need(seg.includes(".key('desktopTerminalCloseConfirm').height(36).padding({ left: 14, right: 14 })"),
        '✗ terminal：确认钮 h36/padding 14 回退');
      need(seg.includes('.fontSize(Fs.SECONDARY).borderRadius(Radius.M)'), '✗ terminal：确认钮圆角应为 Radius.M(12)');
      need(!/radius:\s*8\b/.test(seg), '✗ terminal：取消钮残留旧 radius 8');
      need(!/desktopTerminalCloseConfirm[\s\S]{0,260}?borderRadius\(Radius\.S\)/.test(seg), '✗ terminal：确认钮残留旧 r8');
      need(seg.includes('.focusBox(desktopFocusBox())') && seg.includes('.defaultFocus(true)'),
        '✗ terminal：底部钮焦点环/默认焦点回退');
    }
  }

  // 6. 快捷键参考对话框外框 r24
  {
    const src = t[FILES.shortcut] ?? '';
    const seg = slice(src, 'private async open(): Promise<void> {', ['@Builder\n  private Content()']);
    need(seg !== undefined, '✗ shortcut：找不到 open()');
    if (seg !== undefined) {
      need(seg.includes('cornerRadius: 24,'), '✗ shortcut：对话框外框圆角应为 24（Reference.module.css .dialog）');
      need(!seg.includes('cornerRadius: DESKTOP_RADIUS_PANEL'), '✗ shortcut：对话框外框仍取 DESKTOP_RADIUS_PANEL(28)');
      need(seg.includes('const material = dialogMaterial();') && seg.includes('systemMaterial: material'),
        '✗ shortcut：对话框沉浸材质回退');
      need(seg.includes('width: this.panelWidth, height: this.dialogHeight(), autoCancel: true'),
        '✗ shortcut：对话框宽高/autoCancel 回退');
    }
  }

  // 7. 文件代码预览卡复制钮 24×24
  {
    const src = t[FILES.codePreview] ?? '';
    const seg = slice(src, 'private Toolbar() {', ['private SourceLines(']);
    need(seg !== undefined, '✗ codePreview：找不到 Toolbar');
    if (seg !== undefined) {
      need(seg.includes(".key('desktopFileCodeCopy').width(24).height(24).padding(0).borderRadius(Radius.S)"),
        '✗ codePreview：复制钮应为 24×24 / r8（CodeCard .action）');
      need(!seg.includes('.width(28).height(28)'), '✗ codePreview：复制钮残留 28×28');
      need(seg.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)') && seg.includes('.accessibilityText(this.copyLabel())'),
        '✗ codePreview：复制钮焦点环/三态读屏名回退');
    }
  }

  // 8. 文件夹错误模态 / 时间线转移模态：Modal radius-panel 28
  {
    const src = t[FILES.workspace] ?? '';
    const seg = slice(src, 'private async showWorkspaceFolderError(', ['private closeWorkspaceFolderError()']);
    need(seg !== undefined, '✗ workspace：找不到 showWorkspaceFolderError');
    if (seg !== undefined) {
      need(seg.includes('cornerRadius: DESKTOP_RADIUS_PANEL'), '✗ workspace：文件夹错误模态圆角应为 DESKTOP_RADIUS_PANEL(28)');
      need(!/cornerRadius:\s*22/.test(seg), '✗ workspace：文件夹错误模态残留旧圆角 22');
      need(seg.includes('systemMaterial: material'), '✗ workspace：文件夹错误模态沉浸材质回退');
    }
    const tl = t[FILES.timeline] ?? '';
    const transfer = slice(tl, 'private async openTransfer(', ['private closeTransfer() {']);
    need(transfer !== undefined, '✗ timeline：找不到 openTransfer');
    if (transfer !== undefined) {
      need(transfer.includes('cornerRadius: DESKTOP_RADIUS_PANEL'), '✗ timeline：转移模态圆角应为 DESKTOP_RADIUS_PANEL(28)');
      need(!/cornerRadius:\s*22/.test(transfer), '✗ timeline：转移模态残留旧圆角 22');
      need(transfer.includes('systemMaterial: material'), '✗ timeline：转移模态沉浸材质回退');
      need(tl.includes("import { DESKTOP_RADIUS_PANEL } from './DesktopSurfaceTokens';"),
        '✗ timeline：缺少 DESKTOP_RADIUS_PANEL 导入');
    }
  }

  // 9. PiAi 行内协议选择钮：ModelsSection .input h32 / r12 / padding 0 10
  {
    const src = t[FILES.piai] ?? '';
    const anchorAt = src.indexOf(".key('desktopPiAiProviderProtocol').width('100%').height(32).borderRadius(Radius.M)");
    need(anchorAt >= 0, '✗ piai：行内协议选择钮应为 h32 / Radius.M(12)（ModelsSection .input）');
    need(!/\.key\('desktopPiAiProviderProtocol'\)\.width\('100%'\)\.height\(36\)\.borderRadius\(Radius\.S\)/.test(src),
      '✗ piai：行内协议选择钮残留旧 h36/r8');
    if (anchorAt >= 0) {
      const after = src.slice(anchorAt, anchorAt + 420);
      need(after.includes('.padding({ left: 10, right: 10 })'), '✗ piai：协议选择钮 padding 10 回退');
      need(after.includes('.systemMaterial(controlMaterial())'), '✗ piai：协议选择钮材质回退');
      need(after.includes('.enabled(this.canChangeModelFields()).bindMenu('), '✗ piai：协议选择钮启用守卫/菜单回退');
      need(after.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'), '✗ piai：协议选择钮焦点环回退');
    }
  }

  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.values(FILES)) {
    out[rel] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutate(texts, file, from, to) {
  const next = { ...texts };
  if (!next[file].includes(from)) return undefined;
  next[file] = next[file].split(from).join(to);
  return next;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS radius-controls-r17（8 处 WebUI 真源几何残差：设置导航 40/r12、搜索 32/r12/描边、分段 28/16、Cordis 28×28、终端 r12、快捷键 r24、代码复制 24、模态 28）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['surface 回 h32', FILES.surface, '.height(40)\n              .constraintSize({ minWidth: 64, maxWidth: 220 })', '.height(32)\n              .constraintSize({ minWidth: 64, maxWidth: 220 })', /分区导航钮高度/],
      ['surface 回 r8', FILES.surface, '.padding({ top: 9, bottom: 9, left: 12, right: 16 }).borderRadius(Radius.M)', '.padding({ left: 12, right: 12 }).borderRadius(Radius.S)', /分区导航钮内距|圆角/],
      ['workspace 搜索回 h36', FILES.workspace, ".width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)", ".width('100%').height(36).padding({ left: 9, right: 4 }).borderRadius(8)", /展开搜索框/],
      ['workspace 搜索自带 margin-top', FILES.workspace, ".width('100%').height(32).padding({ left: 9, right: 4 }).borderRadius(12)", ".width('100%').height(32).margin({ top: 14 }).padding({ left: 9, right: 4 }).borderRadius(12)", /margin-top 14/],
      ['workspace 搜索丢描边', FILES.workspace, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })", '', /0\.5px border-l4/],
      ['settings tab 回 h32', FILES.settings, ".id('desktopPluginViewNative').height(28)", ".id('desktopPluginViewNative').height(32)", /desktopPluginViewNative/],
      ['settings tab 回 pad12', FILES.settings, ".id('desktopPluginViewWeb').height(28)\n            .constraintSize({ minWidth: 72 }).padding({ left: 16, right: 16 })", ".id('desktopPluginViewWeb').height(28)\n            .constraintSize({ minWidth: 72 }).padding({ left: 12, right: 12 })", /desktopPluginViewWeb/],
      ['cordis 回 h30', FILES.cordis, ".key(key).width(28).height(28).padding(0).borderRadius(Radius.PILL)", ".key(key).height(30).padding({ left: 8, right: 8 }).borderRadius(Radius.PILL)", /Cordis|动作钮/],
      ['cordis 丢 colorFilter', FILES.cordis, ".colorFilter($r('app.color.desktop_surface_label_tertiary'))", '', /colorFilter/],
      ['terminal cancel 回 r8', FILES.terminal, 'radius: Radius.M', 'radius: 8', /取消钮圆角/],
      ['terminal confirm 回 r8', FILES.terminal, '.fontSize(Fs.SECONDARY).borderRadius(Radius.M)', '.fontSize(Fs.SECONDARY).borderRadius(Radius.S)', /确认钮圆角/],
      ['shortcut 回 28', FILES.shortcut, 'cornerRadius: 24,', 'cornerRadius: DESKTOP_RADIUS_PANEL,', /外框圆角/],
      ['code copy 回 28', FILES.codePreview, ".key('desktopFileCodeCopy').width(24).height(24)", ".key('desktopFileCodeCopy').width(28).height(28)", /复制钮/],
      ['workspace folder modal 回 22', FILES.workspace, 'isModal: true, autoCancel: true, cornerRadius: DESKTOP_RADIUS_PANEL, systemMaterial: material,', 'isModal: true, autoCancel: true, cornerRadius: 22, systemMaterial: material,', /文件夹错误模态/],
      ['timeline transfer 回 22', FILES.timeline, 'cornerRadius: DESKTOP_RADIUS_PANEL, onWillDismiss:', 'cornerRadius: 22, onWillDismiss:', /转移模态/],
      ['piai 回 h36/r8', FILES.piai, ".key('desktopPiAiProviderProtocol').width('100%').height(32).borderRadius(Radius.M)", ".key('desktopPiAiProviderProtocol').width('100%').height(36).borderRadius(Radius.S)", /行内协议选择钮/],
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = judge(next);
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`);
        bad++;
      } else {
        console.log(`  ok   ${name}`);
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`);
      process.exit(1);
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`);
  }
}