#!/usr/bin/env node
// 第 12 轮任务 14 门禁：R12-4 D12D-07（插件页）/ D12D-08（Cot）剩余深色 spinner 收口与防回退。
// 只读源码，不修改任何文件；--self-test 对关键锚点做变异并确认判红（任意变异未检出 -> rc 3）。
//
// 覆盖（WebUI 真源：dsh-client-ui-primitives/src/client/StateDot.module.css:53-57 spinner =
//   label-tertiary；dsh-client-ui-theme/src/styles/design-platform.css:265,420 亮 #81858C / 暗 #ADB2B8；
//   dsh-client-ui-plugin-manager/src/client/PluginManagerPage.tsx:1843-1845 与
//   dsh-client-ui-plugin-market/src/client/DiscoverSection.tsx:730-732 busy = StateDot ongoing；
//   PluginManagerPage.tsx:1285 checking = StateDot ongoing（位于 primary 钮内，前景 label-primary-foreground）；
//   dsh-client-ui-cot / SettingsForm loading spinner = ongoing）：
//   - DesktopPluginsPane 5 处 LoadingProgress 全部着色：
//       :4829 版本检查 14px = font_secondary（既有约定，保留）；
//       :6720 市场刷新/重载 13px = font_tertiary（D12D-07 本任务新增）；
//       :7318 页头刷新/版本扫描 13px = desktop_surface_label_secondary（刷新钮内，a11y no 保留）；
//       :7401 页头工具栏无贡献页签忙态 24px = font_tertiary（无贡献页签分支）；
//       :7549 页签行尾有贡献页签忙态 24px = desktop_surface_label_tertiary（有贡献页签分支）。
//   - DesktopPluginInstallDialog 2 处 LoadingProgress 全部着色：
//       :578 向导 loading 28px = font_secondary（既有约定，保留）；
//       :915 checking 14px = desktop_surface_label_primary_foreground（位于 primary 实底钮内，按 WebUI
//       primary 钮前景；HEAD 1e208910 已着色，R12-4 误报为漏色，本任务不改只钉住）。
//   - DesktopCotTranslationSettings 1 处 :266 读取中 16px = font_tertiary（D12D-08 本任务新增）。
//   - 防回退：所有 spinner 链不得硬编码 hex / sys.color.brand / sys.color.warning / 手动亮暗分支；
//     每文件 LoadingProgress 总数锁定，新增漏色 spinner 判红。
//   - R12-7（#10/#11/#12）既有锚点不回退：安装弹窗 outline 钮、插件页头刷新 hover/禁用 0.4、Cot 保存钮。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = 'entry/src/main/ets/desktop/';
const FILES = {
  plugins: D + 'DesktopPluginsPane.ets',
  install: D + 'DesktopPluginInstallDialog.ets',
  cot: D + 'DesktopCotTranslationSettings.ets',
  pluginSettings: D + 'DesktopPluginSettings.ets',
};

// 每个文件的 LoadingProgress 总数（锁定，防止新增漏色 spinner 不触发）。
const SPINNER_TOTAL = [
  ['plugins', 5],
  ['install', 2],
  ['cot', 1],
  ['pluginSettings', 1],
];

const TERTIARY = ".color($r('sys.color.font_tertiary'))";
const SECONDARY = ".color($r('sys.color.font_secondary'))";
const APP_SECONDARY = ".color($r('app.color.desktop_surface_label_secondary'))";
const APP_TERTIARY = ".color($r('app.color.desktop_surface_label_tertiary'))";
const PRIMARY_INK = ".color($r('app.color.desktop_surface_label_primary_foreground'))";

// 精确着色锚点（亮暗统一由语义资源分档，不写死 hex）。
const SPINNER_ANCHORS = [
  ['plugins', "LoadingProgress().width(14).height(14).color($r('sys.color.font_secondary')).accessibilityLevel('no')",
    '版本检查 14px spinner 保留 font_secondary'],
  ['plugins',
    "LoadingProgress().width(13).height(13)\n            // WebUI `PluginManagerPage.tsx:1845` / `DiscoverSection.tsx:732` busy = StateDot ongoing → StateDot.module.css:53-57 label-tertiary。\n            .color($r('sys.color.font_tertiary'))\n            .focusable(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')",
    '市场刷新/重载 13px spinner label-tertiary（a11y no 保留）'],
  ['plugins',
    "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))\n                    .draggable(false).accessibilityLevel('no')",
    '页头刷新/版本扫描 13px spinner desktop_surface_label_secondary（a11y no 保留）'],
  ['plugins', "LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))",
    '页头工具栏无贡献页签忙态 24px spinner label-tertiary'],
  ['plugins', "LoadingProgress().width(24).height(24).color($r('app.color.desktop_surface_label_tertiary'))",
    '页签行尾有贡献页签忙态 24px spinner label-tertiary'],
  ['install', "LoadingProgress().width(28).height(28).color($r('sys.color.font_secondary')).accessibilityLevel('no')",
    '向导 loading 28px spinner 保留 font_secondary'],
  ['install',
    "LoadingProgress().width(14).height(14)\n              .color($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')",
    'checking primary 钮内 14px spinner 保留 label-primary-foreground'],
  ['cot', "LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')",
    'Cot 读取中 16px spinner label-tertiary（a11y no 保留）'],
  ['pluginSettings', "LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary'))",
    'R12-10 插件设置读取配置 20px spinner label-tertiary 不回退'],
];

// 每个文件的合法 spinner 着色 token（全部 spinner 链必须命中其一）。
const ALLOWED_TOKENS = {
  plugins: [TERTIARY, SECONDARY, APP_SECONDARY, APP_TERTIARY],
  install: [SECONDARY, PRIMARY_INK],
  cot: [TERTIARY],
  pluginSettings: [TERTIARY],
};

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}
function load() {
  const texts = {};
  for (const key of Object.keys(FILES)) texts[key] = read(FILES[key]);
  return texts;
}
function count(text, needle) {
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) { n += 1; at += needle.length; }
  return n;
}

function judge(t) {
  const problems = [];
  const need = (key, needle, label) => {
    if (!t[key] || !t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };
  const absent = (key, needle, label) => {
    if (t[key] && t[key].includes(needle)) problems.push(`✗ ${key}: ${label}`);
  };

  // ── A. 文件存在 + spinner 总数锁定 ─────────────────────────────────────────
  for (const key of Object.keys(FILES)) {
    if (!t[key]) problems.push(`✗ 缺少文件 ${FILES[key]}`);
  }
  for (const [key, expected] of SPINNER_TOTAL) {
    const total = count(t[key] ?? '', 'LoadingProgress()');
    if (total !== expected) problems.push(`✗ ${key}: LoadingProgress 应 ${expected} 处，实际 ${total}`);
  }

  // ── B. 每个 spinner 链必须着色（label-tertiary / 既有 font_secondary / primary 前景），
  //       且无硬编码 hex / 系统品牌色 / 手动亮暗分支 ─────────────────────────────────
  for (const [key] of SPINNER_TOTAL) {
    const text = t[key] ?? '';
    const allowed = ALLOWED_TOKENS[key];
    let at = 0;
    while ((at = text.indexOf('LoadingProgress()', at)) !== -1) {
      const nextAt = text.indexOf('LoadingProgress()', at + 'LoadingProgress()'.length);
      const chain = text.slice(at, Math.min(at + 240, nextAt === -1 ? text.length : nextAt));
      if (!allowed.some((token) => chain.includes(token))) {
        problems.push(`✗ ${key}: 存在未设 label-tertiary 的 LoadingProgress（偏移 ${at}）`);
      }
      if (/\.color\([^)]*#[0-9A-Fa-f]{6,8}/.test(chain) || chain.includes(".color('#")) {
        problems.push(`✗ ${key}: spinner 硬编码 hex 颜色（偏移 ${at}）`);
      }
      if (chain.includes('sys.color.brand') || chain.includes('sys.color.warning')) {
        problems.push(`✗ ${key}: spinner 残留系统品牌/警告色（偏移 ${at}）`);
      }
      if (chain.includes('this.dark()') || chain.includes('appearance')) {
        problems.push(`✗ ${key}: spinner 不得手写亮暗分支（应走语义 token）`);
      }
      at += 'LoadingProgress()'.length;
    }
  }

  // ── C. 精确锚点（含 R12-10 既有项）────────────────────────────────────────
  for (const [key, needle, label] of SPINNER_ANCHORS) need(key, needle, label);

  // ── D. 插件页市场刷新/列表忙态上下文不回退 ─────────────────────────────────
  {
    const market = t.plugins.indexOf('if (this.marketLoading && this.market.length > 0) {');
    if (market < 0) problems.push('✗ plugins: 市场刷新 busy 分支丢失');
    else {
      const block = t.plugins.slice(market, market + 420);
      if (!block.includes("LoadingProgress().width(13).height(13)\n            // WebUI `PluginManagerPage.tsx:1845` / `DiscoverSection.tsx:732` busy = StateDot ongoing → StateDot.module.css:53-57 label-tertiary。\n            .color($r('sys.color.font_tertiary'))")) {
        problems.push('✗ plugins: 市场刷新 busy 13px spinner 未取 label-tertiary');
      }
      if (!block.includes(".focusable(false).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')")) {
        problems.push('✗ plugins: 市场刷新 busy spinner 命中/无障属性回退');
      }
    }
    const busy = t.plugins.indexOf(
      "if (!this.hasContributedPageTabs()) {\n          this.PluginSecondaryMenu()\n          if (this.busy) {\n            // WebUI 插件页忙态 ongoing spinner = label-tertiary（StateDot.module.css:53-57；design-platform.css:265,420）。\n            LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))\n          }\n        }");
    if (busy < 0) problems.push('✗ plugins: 页头工具栏无贡献页签忙态 24px spinner 分支丢失或着色回退');
    const tabBusy = t.plugins.indexOf(
      "if (this.hasContributedPageTabs()) {\n              this.PluginSecondaryMenu()\n              if (this.busy) {\n                // WebUI 插件页忙态 ongoing spinner = label-tertiary（StateDot.module.css:53-57；design-platform.css:265,420）。\n                LoadingProgress().width(24).height(24).color($r('app.color.desktop_surface_label_tertiary'))\n              }\n            }");
    if (tabBusy < 0) problems.push('✗ plugins: 页签行尾有贡献页签忙态 24px spinner 分支丢失或着色回退');
    const refreshKey = t.plugins.indexOf(".key('desktopPluginRefresh')");
    const refreshOpen = refreshKey < 0 ? -1 : t.plugins.lastIndexOf(
      "Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {\n            Row({ space: 4 }) {", refreshKey);
    const refreshSpinner = refreshOpen < 0 ? -1 : t.plugins.indexOf(
      "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))", refreshOpen);
    if (refreshOpen < 0 || refreshSpinner < 0 || refreshSpinner > refreshKey) {
      problems.push('✗ plugins: 页头刷新 13px spinner 不在刷新钮控件内或着色回退');
    }
  }

  // ── E. Cot 读取分支不回退 ──────────────────────────────────────────────────
  {
    need('cot', "if (this.reading) {\n        // WebUI ongoing spinner = label-tertiary（StateDot.module.css:53-57；design-platform.css:265,420）。\n        LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')\n      }",
      'Cot 读取中分支 spinner label-tertiary + a11y no 保留');
  }

  // ── F. R12-7（#10/#11/#12）既有视觉锚点不回退 ──────────────────────────────
  {
    for (const [needle, label] of [
      ["Button($r('app.string.desktop_plugin_install_close'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })\n        .key('desktopPluginInstallCloseFooter').height(36).padding({ left: 14, right: 14 }).borderRadius(Radius.M)", '安装弹窗关闭钮 md outline h36/r12/0 14'],
      [".backgroundColor(this.hoverKey === 'closeFooter' ? $r('app.color.desktop_surface_hover') : Color.Transparent)", '安装弹窗关闭钮 hover surface_hover'],
      ["Button($r('app.string.desktop_plugin_install_recover'),\n          { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })", 'recover sm outline NORMAL'],
      [".key('desktopPluginInstallCancel').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })", 'cancel sm outline footAction'],
      [".key('desktopPluginInstallChangeRegistry').height(32).borderRadius(Radius.M).padding({ left: 10, right: 10 })", 'changeRegistry sm outline'],
    ]) {
      if (!t.install.includes(needle)) problems.push(`✗ install: ${label}（R12-7 #10）`);
    }
    for (const [needle, label] of [
      ["private refreshEnabled(): boolean {", '插件页刷新可用性 helper'],
      [".key('desktopPluginRefresh').height(32).padding(this.headerCompact() ? 0 : { left: 12, right: 12 }).borderRadius(Radius.M)\n            .constraintSize(this.headerCompact() ? { minWidth: PLUGIN_HEADER_ICON_BUTTON, maxWidth: PLUGIN_HEADER_ICON_BUTTON } :\n              { minWidth: 0, maxWidth: PLUGIN_CONTENT_MAX_WIDTH })\n            .backgroundColor(this.refreshHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)", '插件页头刷新 hover surface_hover 与 addButton h32/r12/pad 12'],
      [".enabled(this.refreshEnabled())\n            .onHover((isHover: boolean): void => { this.refreshHovered = isHover && this.refreshEnabled(); })", '插件页头刷新仅 enabled 原生单层灰化'],
      [".onHover((isHover: boolean): void => { this.refreshHovered = isHover && this.refreshEnabled(); })", '插件页头刷新受控 hover'],
    ]) {
      if (!t.plugins.includes(needle)) problems.push(`✗ plugins: ${label}（R12-7 #11）`);
    }
    for (const [needle, label] of [
      ["{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key('desktopCotTranslationSave')", 'Cot 保存钮 NORMAL'],
      [".borderRadius(Radius.M)", 'Cot 保存钮 r12'],
      [".fontSize(Fs.COMPACT).fontColor($r('app.color.desktop_surface_layer3'))", 'Cot 保存钮 13 / bg-layer-3 字'],
      [".backgroundColor($r('app.color.desktop_surface_label_primary'))", 'Cot 保存钮 label-primary 底'],
      [".enabled(this.canSave()).opacity(this.canSave() ? 1 : 0.4)", 'Cot 保存钮禁用 0.4'],
    ]) {
      if (!t.cot.includes(needle)) problems.push(`✗ cot: ${label}（R12-7 #12）`);
    }
    absent('cot', 'ButtonStyleMode.EMPHASIZED', 'Cot 保存钮不得回退 EMPHASIZED');
    absent('install', 'ButtonStyleMode.EMPHASIZED', '安装弹窗不得回退 EMPHASIZED');
    absent('plugins', 'ButtonStyleMode.EMPHASIZED', '插件页不得回退 EMPHASIZED');
  }

  return problems;
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.log('PASS R12-4 插件/Cot 深色 spinner：4 文件 9 处 LoadingProgress 全部着色（刷新 13px label-secondary / 忙态 24px label-tertiary 按控件位置与边界锁定），R12-10/R12-7 锚点不回退');

if (process.argv.includes('--self-test')) {
  const rep = (value, from, to) => {
    if (!value.includes(from)) throw new Error(`self-test 变异锚点缺失：${from}`);
    return value.replace(from, to);
  };
  const marketAnchor = "LoadingProgress().width(13).height(13)\n            // WebUI `PluginManagerPage.tsx:1845` / `DiscoverSection.tsx:732` busy = StateDot ongoing → StateDot.module.css:53-57 label-tertiary。\n            .color($r('sys.color.font_tertiary'))";
  const cotAnchor = "LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary')).accessibilityLevel('no')";
  const refreshAnchor = "LoadingProgress().width(13).height(13).color($r('app.color.desktop_surface_label_secondary'))";
  const headerBusyAnchor = "LoadingProgress().width(24).height(24).color($r('sys.color.font_tertiary'))";
  const listAnchor = "LoadingProgress().width(24).height(24).color($r('app.color.desktop_surface_label_tertiary'))";
  const mutations = [
    ['市场刷新 13px spinner 漏色', (s) => ({ ...s, plugins: rep(s.plugins,
      marketAnchor, 'LoadingProgress().width(13).height(13)') }), /未设 label-tertiary|市场刷新|font_tertiary/],
    ['市场刷新 13px spinner 退回系统 brand', (s) => ({ ...s, plugins: rep(s.plugins,
      marketAnchor,
      "LoadingProgress().width(13).height(13)\n            // WebUI `PluginManagerPage.tsx:1845` / `DiscoverSection.tsx:732` busy = StateDot ongoing → StateDot.module.css:53-57 label-tertiary。\n            .color($r('sys.color.brand'))") }), /未设 label-tertiary|品牌|font_tertiary/],
    ['页头刷新 13px spinner 漏色', (s) => ({ ...s, plugins: rep(s.plugins,
      refreshAnchor, 'LoadingProgress().width(13).height(13)') }), /未设 label-tertiary|页头刷新/],
    ['页头刷新 13px spinner 退回 sys font_secondary', (s) => ({ ...s, plugins: rep(s.plugins,
      refreshAnchor, "LoadingProgress().width(13).height(13).color($r('sys.color.font_secondary'))") }), /页头刷新\/版本扫描 13px spinner desktop_surface_label_secondary|页头刷新 13px spinner 不在刷新钮控件内/],
    ['页头刷新 13px spinner 尺寸改为 14', (s) => ({ ...s, plugins: rep(s.plugins,
      refreshAnchor, "LoadingProgress().width(14).height(14).color($r('app.color.desktop_surface_label_secondary'))") }), /页头刷新\/版本扫描 13px spinner desktop_surface_label_secondary|页头刷新 13px spinner 不在刷新钮控件内/],
    ['页头刷新 spinner 移出刷新钮边界', (s) => ({ ...s, plugins: rep(s.plugins,
      ".key('desktopPluginRefresh')", ".key('desktopPluginRefreshMoved')") }), /页头刷新 13px spinner 不在刷新钮控件内/],
    ['页头工具栏无贡献页签 24px spinner 漏色', (s) => ({ ...s, plugins: rep(s.plugins,
      headerBusyAnchor, 'LoadingProgress().width(24).height(24)') }), /未设 label-tertiary|页头工具栏无贡献页签忙态/],
    ['页头工具栏无贡献页签 24px spinner 尺寸改为 20', (s) => ({ ...s, plugins: rep(s.plugins,
      headerBusyAnchor, "LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary'))") }), /页头工具栏无贡献页签忙态/],
    ['页头工具栏无贡献页签 24px spinner 换错 token', (s) => ({ ...s, plugins: rep(s.plugins,
      headerBusyAnchor, "LoadingProgress().width(24).height(24).color($r('app.color.desktop_surface_label_tertiary'))") }), /页头工具栏无贡献页签忙态/],
    ['页签行尾有贡献页签 24px spinner 漏色', (s) => ({ ...s, plugins: rep(s.plugins,
      listAnchor, 'LoadingProgress().width(24).height(24)') }), /未设 label-tertiary|页签行尾有贡献页签忙态/],
    ['页签行尾有贡献页签 24px spinner 尺寸改为 28', (s) => ({ ...s, plugins: rep(s.plugins,
      listAnchor, "LoadingProgress().width(28).height(28).color($r('app.color.desktop_surface_label_tertiary'))") }), /页签行尾有贡献页签忙态/],
    ['页签行尾有贡献页签 24px spinner 改硬编码 hex', (s) => ({ ...s, plugins: rep(s.plugins,
      listAnchor, "LoadingProgress().width(24).height(24).color('#81858C')") }), /硬编码 hex|页签行尾有贡献页签忙态/],
    ['页签行尾有贡献页签 24px spinner 手写亮暗分支', (s) => ({ ...s, plugins: rep(s.plugins,
      listAnchor, "LoadingProgress().width(24).height(24).color(this.dark() ? '#ADB2B8' : '#81858C')") }), /硬编码 hex|未设 label-tertiary|亮暗分支|页签行尾有贡献页签忙态/],
    ['Cot 读取中 16px spinner 漏色', (s) => ({ ...s, cot: rep(s.cot,
      cotAnchor, "LoadingProgress().width(16).height(16).accessibilityLevel('no')") }), /未设 label-tertiary|font_tertiary/],
    ['Cot 读取中 spinner 丢 a11y no', (s) => ({ ...s, cot: rep(s.cot,
      cotAnchor, "LoadingProgress().width(16).height(16).color($r('sys.color.font_tertiary'))") }), /Cot 读取中分支|a11y no/],
    ['安装弹窗 checking spinner 回退为默认色', (s) => ({ ...s, install: rep(s.install,
      "LoadingProgress().width(14).height(14)\n              .color($r('app.color.desktop_surface_label_primary_foreground')).accessibilityLevel('no')",
      "LoadingProgress().width(14).height(14).accessibilityLevel('no')") }), /未设 label-tertiary|checking primary/],
    ['插件设置 R12-10 spinner 回退', (s) => ({ ...s, pluginSettings: rep(s.pluginSettings,
      "LoadingProgress().width(20).height(20).color($r('sys.color.font_tertiary'))",
      'LoadingProgress().width(20).height(20)') }), /未设 label-tertiary|R12-10/],
    ['插件页新增漏色 spinner', (s) => ({ ...s, plugins: rep(s.plugins,
      listAnchor, listAnchor + "\n            LoadingProgress().width(10).height(10)") }), /LoadingProgress 应 5 处|未设 label-tertiary/],
    ['安装弹窗新增漏色 spinner', (s) => ({ ...s, install: rep(s.install,
      "LoadingProgress().width(28).height(28).color($r('sys.color.font_secondary')).accessibilityLevel('no')",
      "LoadingProgress().width(28).height(28).color($r('sys.color.font_secondary')).accessibilityLevel('no')\n          LoadingProgress().width(10).height(10)") }), /LoadingProgress 应 2 处|未设 label-tertiary/],
    ['Cot 保存钮回退 EMPHASIZED', (s) => ({ ...s, cot: rep(s.cot,
      "{ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }).key('desktopCotTranslationSave')",
      "{ buttonStyle: ButtonStyleMode.EMPHASIZED }).key('desktopCotTranslationSave')") }), /EMPHASIZED/],
    ['插件页头刷新 hover 丢失', (s) => ({ ...s, plugins: rep(s.plugins,
      ".backgroundColor(this.refreshHovered ? $r('app.color.desktop_surface_hover') : Color.Transparent)",
      '.backgroundColor(Color.Transparent)') }), /刷新 hover surface_hover/],
    ['安装弹窗 outline 钮取消 NORMAL', (s) => ({ ...s, install: rep(s.install,
      "Button($r('app.string.desktop_plugin_install_close'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL })",
      "Button($r('app.string.desktop_plugin_install_close'),\n        { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })") }), /安装弹窗关闭钮 md outline/],
  ];
  let failed = 0;
  for (const [name, mutate, pattern] of mutations) {
    let mutated;
    try {
      mutated = mutate(texts);
    } catch (err) {
      console.error(`✗ 自检变异体无法应用「${name}」：${err.message}`);
      failed += 1;
      continue;
    }
    const found = judge(mutated);
    if (!found.some((p) => pattern.test(p))) {
      console.error(`✗ 自检未判红「${name}」（期望命中 ${pattern}）`);
      failed += 1;
    }
  }
  if (failed) {
    console.error(`自检失败：${failed}/${mutations.length} 个变异体未判红。`);
    process.exit(3);
  }
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}