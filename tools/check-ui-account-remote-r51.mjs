#!/usr/bin/env node
// R51-6（UI B）门禁：账号/远程连接设置卡 F02/F03/F04 对齐（WebUI settings-card-fill/stroke + gap28 + 警示框）。
//
// 真源（随包 WebUI dsh-core-0.3.0-rc.2+dshm.40）：
//   - dsh-client-ui-theme/src/styles/base.css:32-33
//     --dsw-alias-settings-card-fill: var(--dsw-alias-bg-layer-2);
//     --dsw-alias-settings-card-stroke: var(--dsw-alias-border-l4);
//   - design-platform.css:183/338（bg-layer-2 亮 #FFFFFF / 暗 #2C2C2E）、200/355（border-l2 亮 #1A000000 / 暗 #1FFFFFFF）、
//     202/357（border-l4 亮 #29000000 / 暗 #33FFFFFF）、298/453（warn-primary 亮暗 #F59E0B）、
//     300/455（warn-tertiary 亮 #FEF5E7 / 暗 #27241F）。
//   - AccountSection.module.css:11-17/77-79（card/balanceCard r20 + padding 12 16 + fill/stroke；divider border-l2）。
//   - RemoteConnectionSection.module.css:11-13/77-91/153-164/197-231（settings gap28；card padding16/r20/fill/stroke；
//     linkPreview border-l2；caution padding12/r16 + 40% warn 描边 + 16px cautionIcon + warn-tertiary 底）。
//   - PairingRequests.module.css:20-28（request border-l2）。
//
// 锁定内容：
//   - F02 账号身份/余额两张卡 → desktop_surface_layer2 / desktop_hairline_l4，分隔线 → desktop_hairline_l2，
//     不得回退 workspace_panel / workspace_border。
//   - F03 远程连接顶层 gap28 + 三张卡 padding16 / Radius.XL / desktop_surface_layer2 / desktop_hairline_l4，
//     不得回退 space14 / workspace_panel / workspace_border。
//   - F04 两处警示框 → desktop_state_warn_border（warn 40% #66F59E0B）+ 16px dsh_permission_warning_outline 图标
//     + desktop_surface_warn_tertiary 底，不得回退 100% warn primary 描边；链接预览/配对请求行 → desktop_hairline_l2。
//   - TOKEN-base / TOKEN-dark：锁定亮/暗资源值与旧色差异；PRESERVE：焦点环、读屏、错误/加载/按钮关键锚点不回退。
//
// 只读断言；`--self-test` 逐条变异必须判红。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  account: 'entry/src/main/ets/desktop/DesktopAccountSettings.ets',
  remote: 'entry/src/main/ets/desktop/DesktopRemoteConnection.ets',
  baseColor: 'entry/src/main/resources/base/element/color.json',
  darkColor: 'entry/src/main/resources/dark/element/color.json',
  baseSurface: 'entry/src/main/resources/base/element/desktop_surface_tokens.json',
  darkSurface: 'entry/src/main/resources/dark/element/desktop_surface_tokens.json',
  warnIcon: 'entry/src/main/resources/base/media/dsh_permission_warning_outline.svg',
};

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) out[key] = read(rel);
  return out;
}

function count(text, needle) {
  if (!needle) return 0;
  let n = 0;
  let at = 0;
  while ((at = text.indexOf(needle, at)) !== -1) {
    n += 1;
    at += needle.length;
  }
  return n;
}

function colorMap(jsonText, label, problems) {
  if (!jsonText) {
    problems.push(`[TOKEN] 缺少颜色资源 ${label}`);
    return new Map();
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    problems.push(`[TOKEN] ${label} 不是合法 JSON：${err.message}`);
    return new Map();
  }
  const map = new Map();
  for (const row of parsed?.color ?? []) {
    if (!row || typeof row.name !== 'string' || typeof row.value !== 'string') continue;
    if (map.has(row.name)) problems.push(`[TOKEN] ${label} 重复定义 ${row.name}`);
    map.set(row.name, row.value.toUpperCase());
  }
  return map;
}

function judge(texts) {
  const problems = [];
  const fail = (tag, msg) => { problems.push(`[${tag}] ${msg}`); };
  const needCount = (tag, text, needle, expected, msg) => {
    const got = count(text, needle);
    if (got !== expected) fail(tag, `${msg}（实际 ${got} 处，应 ${expected} 处）`);
  };

  // ── TOKEN：亮 / 暗资源值与 WebUI 真源对齐 ───────────────────────────────────
  const baseColor = colorMap(texts.baseColor, FILES.baseColor, problems);
  const darkColor = colorMap(texts.darkColor, FILES.darkColor, problems);
  const baseSurface = colorMap(texts.baseSurface, FILES.baseSurface, problems);
  const darkSurface = colorMap(texts.darkSurface, FILES.darkSurface, problems);
  const expectToken = (tier, map, name, hex, why) => {
    const got = map.get(name) ?? '缺失';
    if (got !== hex) fail(`TOKEN-${tier}`, `${tier} ${name} 期望 ${hex}（${why}），实际 ${got}`);
  };
  expectToken('base', baseSurface, 'desktop_surface_layer2', '#FFFFFF', 'settings-card-fill = bg-layer-2 亮色');
  expectToken('dark', darkSurface, 'desktop_surface_layer2', '#2C2C2E', 'settings-card-fill = bg-layer-2 暗色');
  expectToken('base', baseColor, 'desktop_hairline_l4', '#29000000', 'settings-card-stroke = border-l4 亮色');
  expectToken('dark', darkColor, 'desktop_hairline_l4', '#33FFFFFF', 'settings-card-stroke = border-l4 暗色');
  expectToken('base', baseColor, 'desktop_hairline_l2', '#1A000000', 'border-l2 亮色（divider / linkPreview / request）');
  expectToken('dark', darkColor, 'desktop_hairline_l2', '#1FFFFFFF', 'border-l2 暗色（divider / linkPreview / request）');
  expectToken('base', baseSurface, 'desktop_surface_warn_tertiary', '#FEF5E7', 'state-warn-tertiary 亮色');
  expectToken('dark', darkSurface, 'desktop_surface_warn_tertiary', '#27241F', 'state-warn-tertiary 暗色');
  expectToken('base', baseColor, 'desktop_state_warn_border', '#66F59E0B', 'warn-primary 40% = color-mix 40% 亮色');
  expectToken('dark', darkColor, 'desktop_state_warn_border', '#66F59E0B', 'warn-primary 40% = color-mix 40% 暗色');
  expectToken('base', baseColor, 'desktop_state_warn_primary', '#F59E0B', 'state-warn-primary 亮色（图标/100% 旧描边对照）');
  expectToken('dark', darkColor, 'desktop_state_warn_primary', '#F59E0B', 'state-warn-primary 暗色（图标/100% 旧描边对照）');

  // ── F02：账号身份 / 余额卡 settings-card-fill/stroke ────────────────────────
  const account = texts.account;
  const accountCardShell = ".borderRadius(Radius.XL).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n      .backgroundColor($r('app.color.desktop_surface_layer2'))";
  needCount('F02', account, accountCardShell, 2,
    '账号身份/余额两张卡应统一 Radius.XL(20) + 0.5px desktop_hairline_l4 + desktop_surface_layer2');
  needCount('F02', account, '.padding({ left: 16, right: 16, top: 12, bottom: 12 })', 2,
    '账号两张卡应保持 WebUI padding 12px 16px');
  needCount('F02', account, "Divider().color($r('app.color.desktop_hairline_l2')).strokeWidth(0.5)", 2,
    '账号余额分隔线应取 border-l2 → desktop_hairline_l2');
  if (count(account, 'workspace_panel') !== 0) {
    fail('F02', '账号文件不得回退 workspace_panel（旧 settings 卡底亮色发灰）');
  }
  if (count(account, 'workspace_border') !== 0) {
    fail('F02', '账号文件不得回退 workspace_border（旧描边亮色偏淡）');
  }

  // ── F03：远程连接顶层 gap28 + 三张卡背景/描边/圆角 ─────────────────────────
  const remote = texts.remote;
  const remoteCardShell = ".borderWidth(DESKTOP_HAIRLINE_BORDER).borderColor($r('app.color.desktop_hairline_l4'))\n      .backgroundColor($r('app.color.desktop_surface_layer2'))";
  needCount('F03', remote, remoteCardShell, 3,
    '远程连接地址/邀请/配对三张卡应各为 0.5px desktop_hairline_l4 + desktop_surface_layer2');
  needCount('F03', remote, '.padding(16).borderRadius(Radius.XL)', 3,
    '远程连接三张卡应保持 padding 16 / Radius.XL(20)');
  const buildIdx = remote.indexOf('  build() {');
  const build = buildIdx >= 0 ? remote.slice(buildIdx) : '';
  if (!build.includes('Column({ space: 28 })')) {
    fail('F03', '远程连接顶层应 gap 28（RemoteConnectionSection.module.css:11-13 .settings{gap:28px}）');
  }
  if (build.includes('Column({ space: 14 })')) {
    fail('F03', '远程连接顶层不得回退 Column({ space: 14 })');
  }
  if (count(remote, 'workspace_panel') !== 0) {
    fail('F03', '远程连接文件不得回退 workspace_panel');
  }
  if (count(remote, 'workspace_border') !== 0) {
    fail('F03', '远程连接文件不得回退 workspace_border（三卡 / 链接预览 / 配对请求行）');
  }

  // ── F04：警示框 40% warn 描边 + 16px 图标；链接预览 / 配对行 border-l2 ─────
  const cautionShell = "}.width('100%').alignItems(VerticalAlign.Top).padding(12).borderRadius(Radius.L)\n      .border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })\n      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))";
  needCount('F04', remote, cautionShell, 2,
    '两处警示框 Caution/CredentialWarning 应为 0.5px warn 40%（desktop_state_warn_border）+ warn 底 + padding12/r16');
  if (count(remote, ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_primary') })") !== 0) {
    fail('F04', '警示框描边不得回退 100% desktop_state_warn_primary（WebUI 为 color-mix 40%）');
  }
  const warnIcon = "Image($r('app.media.dsh_permission_warning_outline')).width(16).height(16).margin({ top: 2 })\n        .supportSvg2(true).draggable(false).colorFilter($r('app.color.desktop_state_warn_primary'))\n        .accessibilityLevel('no')";
  needCount('F04', remote, warnIcon, 2,
    '两处警示框应各带 16px dsh_permission_warning_outline 图标（margin-top 2 / warn 色 / 读屏忽略）');
  const previewBorder = ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') }).borderRadius(Radius.S)";
  needCount('F04', remote, previewBorder, 1,
    '链接预览 .linkPreview 描边应为 0.5px border-l2（desktop_hairline_l2）+ Radius.S');
  needCount('F04', remote, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })", 2,
    '链接预览与配对请求行应保持 2 处 border-l2 描边');
  const icon = texts.warnIcon;
  if (!icon.includes('viewBox="0 0 16 16"') || !icon.includes('stroke="#F59E0B"') || !icon.includes('M8 14.5')) {
    fail('F04', '警告图标 media 应可复用：dsh_permission_warning_outline.svg 需为 16 viewBox、warn #F59E0B、圆叹号路径');
  }

  // ── PRESERVE：焦点 / 读屏 / 加载错误 / 按钮关键锚点不回退 ───────────────────
  needCount('PRESERVE', account, 'focusBox(desktopFocusBox())', 4, '账号 4 个按钮焦点环应保留');
  needCount('PRESERVE', account, 'focusOnTouch(false)', 4, '账号 4 个按钮 focusOnTouch(false) 应保留');
  needCount('PRESERVE', account, '.constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)', 2,
    '账号 Usage/TopUp md 按钮（minWidth 58 / padding 14 / Radius.M）应保留');
  for (const key of [
    'desktopAccountSettingsIdentity', 'desktopAccountSettingsInfo', 'desktopAccountSettingsUsage',
    'desktopAccountSettingsTopUp', 'desktopAccountSettingsLinkError', 'desktopAccountSettingsBalance',
    'desktopAccountSettingsBonus',
  ]) {
    if (!account.includes(key)) fail('PRESERVE', `账号关键锚点缺失：${key}`);
  }
  if (!account.includes('this.announce($r(\'app.string.desktop_account_settings_open_failed\'))')) {
    fail('PRESERVE', '账号外链失败播报应保留');
  }
  needCount('PRESERVE', remote, 'focusBox(desktopFocusBox())', 3, '远程连接 3 个按钮焦点环应保留');
  needCount('PRESERVE', remote, 'focusOnTouch(false)', 3, '远程连接 3 个按钮 focusOnTouch(false) 应保留');
  for (const key of [
    'desktopRemoteConnectionGenerate', 'desktopRemoteConnectionCopy', 'desktopRemoteConnectionRetry',
    'desktopRemoteConnectionStatusError', 'desktopRemoteConnectionPairing',
  ]) {
    if (!remote.includes(key)) fail('PRESERVE', `远程连接关键锚点缺失：${key}`);
  }
  if (!remote.includes('desktopRemoteConnectionLoading') || !remote.includes('desktopRemoteConnectionQrBusy')) {
    fail('PRESERVE', '远程连接加载态锚点应保留');
  }

  return problems;
}

function replaceOnce(text, needle, replacement) {
  const at = text.indexOf(needle);
  if (at < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 80)}`);
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function replaceNth(text, needle, n, replacement) {
  let at = -1;
  let from = 0;
  for (let i = 0; i <= n; i++) {
    at = text.indexOf(needle, from);
    if (at < 0) throw new Error(`self-test 第 ${n + 1} 处锚点未命中：${needle.slice(0, 80)}`);
    from = at + needle.length;
  }
  return text.slice(0, at) + replacement + text.slice(at + needle.length);
}

function setToken(text, name, value) {
  const parsed = JSON.parse(text);
  const rows = parsed?.color ?? [];
  const index = rows.findIndex((row) => row && row.name === name);
  if (index < 0) throw new Error(`self-test 令牌未命中：${name}`);
  rows[index] = { ...rows[index], value };
  return JSON.stringify(parsed, null, 2);
}

const texts = load();
const problems = judge(texts);
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log('PASS R51-6 账号/远程连接 F02-F04：settings-card-fill/stroke、gap28、warn 40% + 图标、亮暗令牌与焦点/a11y 锚点');

if (process.argv.includes('--self-test')) {
  const accountCardShell = ".borderRadius(Radius.XL).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n      .backgroundColor($r('app.color.desktop_surface_layer2'))";
  const remoteCardBg = '      .backgroundColor($r(\'app.color.desktop_surface_layer2\'))';
  const warnIcon = "Image($r('app.media.dsh_permission_warning_outline')).width(16).height(16).margin({ top: 2 })\n        .supportSvg2(true).draggable(false).colorFilter($r('app.color.desktop_state_warn_primary'))\n        .accessibilityLevel('no')";
  const mutations = [
    ['base layer2 回旧灰', 'baseSurface', (t) => setToken(t, 'desktop_surface_layer2', '#F4F5F6'), /\[TOKEN-base\].*desktop_surface_layer2/],
    ['dark layer2 偏灰', 'darkSurface', (t) => setToken(t, 'desktop_surface_layer2', '#232324'), /\[TOKEN-dark\].*desktop_surface_layer2/],
    ['base hairline_l4 回淡描边', 'baseColor', (t) => setToken(t, 'desktop_hairline_l4', '#1A191C20'), /\[TOKEN-base\].*desktop_hairline_l4/],
    ['dark hairline_l4 回退', 'darkColor', (t) => setToken(t, 'desktop_hairline_l4', '#26FFFFFF'), /\[TOKEN-dark\].*desktop_hairline_l4/],
    ['dark hairline_l2 回强线', 'darkColor', (t) => setToken(t, 'desktop_hairline_l2', '#33FFFFFF'), /\[TOKEN-dark\].*desktop_hairline_l2/],
    ['base warn_tertiary 回退', 'baseSurface', (t) => setToken(t, 'desktop_surface_warn_tertiary', '#FFF4E1'), /\[TOKEN-base\].*desktop_surface_warn_tertiary/],
    ['dark warn_tertiary 回退', 'darkSurface', (t) => setToken(t, 'desktop_surface_warn_tertiary', '#2A2A2A'), /\[TOKEN-dark\].*desktop_surface_warn_tertiary/],
    ['base warn_border 回 100%', 'baseColor', (t) => setToken(t, 'desktop_state_warn_border', '#F59E0B'), /\[TOKEN-base\].*desktop_state_warn_border/],
    ['dark warn_border 回 100%', 'darkColor', (t) => setToken(t, 'desktop_state_warn_border', '#F59E0B'), /\[TOKEN-dark\].*desktop_state_warn_border/],
    ['账号身份卡底色回 workspace_panel', 'account', (t) => replaceOnce(t, "      .backgroundColor($r('app.color.desktop_surface_layer2'))", "      .backgroundColor($r('app.color.workspace_panel'))"), /\[F02\].*workspace_panel|\[F02\].*两张卡/],
    ['账号余额卡描边回 workspace_border', 'account', (t) => replaceNth(t, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })", 1, ".border({ width: 0.5, color: $r('app.color.workspace_border') })"), /\[F02\].*workspace_border|\[F02\].*两张卡/],
    ['账号分隔线回 workspace_border', 'account', (t) => replaceOnce(t, "Divider().color($r('app.color.desktop_hairline_l2')).strokeWidth(0.5)", "Divider().color($r('app.color.workspace_border')).strokeWidth(0.5)"), /\[F02\].*workspace_border|\[F02\].*desktop_hairline_l2/],
    ['账号卡片圆角回 r12', 'account', (t) => replaceOnce(t, accountCardShell, ".borderRadius(Radius.L).border({ width: 0.5, color: $r('app.color.desktop_hairline_l4') })\n      .backgroundColor($r('app.color.desktop_surface_layer2'))"), /\[F02\].*两张卡/],
    ['账号卡片 padding 回 12', 'account', (t) => replaceOnce(t, '.padding({ left: 16, right: 16, top: 12, bottom: 12 })', '.padding({ left: 12, right: 12, top: 12, bottom: 12 })'), /\[F02\].*padding 12px 16px/],
    ['远程顶层 gap 回 14', 'remote', (t) => replaceOnce(t, 'Column({ space: 28 })', 'Column({ space: 14 })'), /\[F03\].*gap 28|\[F03\].*space: 14/],
    ['远程地址卡漏背景', 'remote', (t) => replaceNth(t, remoteCardBg, 0, ''), /\[F03\].*三张卡/],
    ['远程邀请卡漏背景', 'remote', (t) => replaceNth(t, remoteCardBg, 1, ''), /\[F03\].*三张卡/],
    ['远程配对卡漏背景', 'remote', (t) => replaceNth(t, remoteCardBg, 2, ''), /\[F03\].*三张卡/],
    ['远程地址卡描边回旧', 'remote', (t) => replaceNth(t, ".borderColor($r('app.color.desktop_hairline_l4'))", 0, ".borderColor($r('app.color.workspace_border'))"), /\[F03\].*workspace_border|\[F03\].*三张卡/],
    ['远程邀请卡描边回旧', 'remote', (t) => replaceNth(t, ".borderColor($r('app.color.desktop_hairline_l4'))", 1, ".borderColor($r('app.color.workspace_border'))"), /\[F03\].*workspace_border|\[F03\].*三张卡/],
    ['远程配对卡描边回旧', 'remote', (t) => replaceNth(t, ".borderColor($r('app.color.desktop_hairline_l4'))", 2, ".borderColor($r('app.color.workspace_border'))"), /\[F03\].*workspace_border|\[F03\].*三张卡/],
    ['远程卡片圆角回 r16', 'remote', (t) => replaceOnce(t, '.padding(16).borderRadius(Radius.XL)', '.padding(16).borderRadius(Radius.L)'), /\[F03\].*padding 16 \/ Radius\.XL/],
    ['警示框描边回 100% primary', 'remote', (t) => replaceOnce(t, ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_border') })", ".border({ width: 0.5, color: $r('app.color.desktop_state_warn_primary') })"), /\[F04\].*desktop_state_warn_primary|\[F04\].*desktop_state_warn_border/],
    ['警示框丢图标', 'remote', (t) => replaceOnce(t, warnIcon, ''), /\[F04\].*dsh_permission_warning_outline/],
    ['警示框图标回退 100% 或丢读屏忽略', 'remote', (t) => replaceOnce(t, ".accessibilityLevel('no')", ''), /\[F04\].*dsh_permission_warning_outline/],
    ['链接预览描边回 workspace_border', 'remote', (t) => replaceOnce(t, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') }).borderRadius(Radius.S)", ".border({ width: 0.5, color: $r('app.color.workspace_border') }).borderRadius(Radius.S)"), /\[F04\].*desktop_hairline_l2|\[F04\].*workspace_border/],
    ['配对请求行描边回 workspace_border', 'remote', (t) => replaceNth(t, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') })", 1, ".border({ width: 0.5, color: $r('app.color.workspace_border') })"), /\[F04\].*border-l2|\[F04\].*workspace_border/],
    ['警告图标 media 改为非 warn 色', 'warnIcon', (t) => t.replaceAll('#F59E0B', '#DD8629'), /\[F04\].*dsh_permission_warning_outline/],
    ['账号焦点环丢失', 'account', (t) => replaceOnce(t, 'focusBox(desktopFocusBox())', 'focusBox(myBox)'), /\[PRESERVE\].*账号 4 个按钮焦点环/],
    ['账号 focusOnTouch 回退', 'account', (t) => replaceOnce(t, 'focusOnTouch(false)', 'focusOnTouch(true)'), /\[PRESERVE\].*账号 4 个按钮 focusOnTouch/],
    ['远程焦点环丢失', 'remote', (t) => replaceOnce(t, 'focusBox(desktopFocusBox())', 'focusBox(myBox)'), /\[PRESERVE\].*远程连接 3 个按钮焦点环/],
    ['账号 md 按钮圆角回退', 'account', (t) => replaceOnce(t, '.constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.M)', '.constraintSize({ minWidth: 58 }).padding({ left: 14, right: 14 }).borderRadius(Radius.S)'), /\[PRESERVE\].*Usage\/TopUp md 按钮/],
  ];
  let missed = 0;
  for (const [label, key, mutate, expect] of mutations) {
    let mutated;
    try {
      mutated = { ...texts, [key]: mutate(texts[key]) };
    } catch (err) {
      console.error(`✗ 自检：${label}：${err.message}`);
      missed += 1;
      continue;
    }
    if (mutated[key] === texts[key]) {
      console.error(`✗ 自检：变异锚点未命中（${label} / ${key}）`);
      missed += 1;
      continue;
    }
    const found = judge(mutated);
    if (!found.some((problem) => expect.test(problem))) {
      console.error(`✗ 自检：变异体未判红（${label}，期望 ${expect}，实际 ${found.join(' | ') || '无问题'}）`);
      missed += 1;
    }
  }
  if (missed > 0) process.exit(3);
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
}