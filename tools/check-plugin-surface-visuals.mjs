#!/usr/bin/env node
/**
 * 门禁：插件面（插件管理 / 市场 / 详情 / 右坞旁）可见 1:1 残差 + `plugins.*` 槽位可达性。
 *
 * 【解决什么】`check-native-plugin-surface` 只证明「槽位 / 模式 / 挂载点」在位，管不到
 * 「卡片、提示条、弹层用的是不是 WebUI 那一档尺寸与语义色」。这一批残差（兼容性提示条、
 * 弹层宽度与圆角、页内距、卡片 hover、版本摘要图标）一旦回退，界面不会报错、构建也不会红，
 * 只能靠把 WebUI 真源的关键取值钉进断言。
 *
 * WebUI 真源（随包 0.3.0-rc.2+dshm.40）：
 *   · `dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:84-101` `.notice`
 *     （padding 10/12、radius md=12、warn-tertiary 底、12/18、图标 warn-primary）
 *     :112-126 `.card`（透明底、:hover 才铺 interactive-bg-hover）
 *     :366-368 `.dialog{width:min(480px,100vw-32px)}`
 *   · `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css`
 *     :11-35 页内距 `clamp(24px,4vw,48px)`（<768 为 20）、:790-792 `.installDialog{min(560px,100%)}`、
 *     :2214-2216 `.updateDialog{min(460px,100%)}`、:2011-2039 `.versionGlyph`（32 圆 + tone 色）
 *   · `dsh-client-ui-primitives/src/client/Modal.module.css:31-41`（radius-panel=28、默认 min(380px,100%)）
 *
 * 断言分三组：
 *   1) 视觉取值：提示条容器 / 图标色 / 字号行高、弹层宽度与圆角、页内距公式、卡片 hover 令牌；
 *   2) 行为等价的性能约束：卡片开关不再在 build 里 filter 全表、市场指纹有缓存并在清单替换时清空；
 *   3) 槽位可达性：契约里每个 native `plugins.*` 槽都要在 ArkTS 源里被真实引用，`webui-fallback`
 *      必须仍有说明（防止「实际未接管却记 native」或反向漏记）。
 *
 * 退出码：0 通过；1 判定失败；3 前置文件缺失。
 */
import { readFileSync, existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { buttonChains } from './check-plugin-focus-batch-r24.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  compat: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginCompatibility.ets'),
  confirm: join(ROOT, 'entry/src/main/ets/desktop/DesktopMarketInstallConfirm.ets'),
  detail: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginMarketDetail.ets'),
  pane: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginsPane.ets'),
  slot: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets'),
  addMenu: join(ROOT, 'entry/src/main/ets/desktop/DesktopPluginAddMenu.ets'),
  surface: join(ROOT, 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets'),
  contract: join(ROOT, 'tools/lib/webui-slot-contract.json')
};

/** 取一个 @Builder / 方法体：从锚点之后第一个 `{` 开始按大括号配平。 */
function block(text, anchor) {
  const at = text.indexOf(anchor);
  if (at < 0) { return ''; }
  const start = text.indexOf('{', at + anchor.length - 1);
  if (start < 0) { return ''; }
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') { depth += 1; }
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return text.slice(start, i + 1); }
    }
  }
  return text.slice(start);
}

const errors = [];

function expect(condition, message) {
  if (!condition) { errors.push(message); }
}

/** 兼容性提示条：warn（或 error）语义卡片，不是一列裸文本。 */
function checkNoticeCard(source, label, anchor) {
  const body = block(source, anchor);
  expect(body.length > 0, label + '：找不到 ' + anchor);
  expect(/Image\(\$r\('app\.media\.dsh_action_card_warning'\)\)/.test(body),
    label + '：提示条缺少 warning 图标（.notice > svg）');
  expect(/colorFilter\(\$r\('app\.color\.desktop_state_warn_primary'\)\)/.test(body),
    label + '：提示条图标没有取 warn 语义色（.notice > svg{color:state-warn-primary} · desktop_state_warn_primary）');
  expect(/backgroundColor\(\$r\('app\.color\.desktop_surface_warn_tertiary'\)\)/.test(body),
    label + '：提示条缺少 warn-tertiary 底色（desktop_surface_warn_tertiary）');
  expect(/\.borderRadius\(Radius\.M\)/.test(body),
    label + '：提示条圆角必须是 radius-md(12)（Radius.M）');
  expect(/padding\(\{ left: 12, right: 12, top: 10, bottom: 10 \}\)/.test(body),
    label + '：提示条内距必须是 10/12（.notice{padding:10px 12px}）');
  expect(/fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/.test(body),
    label + '：提示条正文必须是 12/18（.notice{font-size:12;line-height:18}）');
}

// DiscoverSection.module.css (.crumb, .blocked, .versions) and Button.module.css (.sm, .ghost, .outline).
function checkMarketActions(detail) {
  const actions = buttonChains(detail).map(chain => chain.text);
  const version = block(detail, 'private Version(row:');
  expect(version.includes('main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8)') &&
    version.includes(".padding({ top: 8, bottom: 8 })") &&
    version.includes(".fontColor($r('app.color.desktop_surface_label_tertiary'))"),
    '版本行换行间距、纵向留白或副标题色偏离 DiscoverSection.module.css');
  const action = anchor => actions.find(text => text.includes(anchor)) ?? '';
  const crumb = action('.key(DESKTOP_MARKET_DETAIL_BACK_ID)');
  expect(crumb.includes('.colorFilter(this.pointer.crumbInk())') &&
    crumb.includes('.fontColor(this.pointer.crumbInk())') && crumb.includes('.backgroundColor(Color.Transparent)') &&
    crumb.includes("this.pointer.hover('back', entered)"), '市场详情面包屑悬停只切换图标与文字的前景色');
  expect(actions.length === 7 && actions.every(text => text.includes('.stateEffect(false).hoverEffect(HoverEffect.None)')),
    '市场动作需禁用系统默认灰色覆盖');
  for (const text of actions.filter(text => text !== crumb)) {
    expect(text.includes('.height(28)') && text.includes('.borderRadius(Radius.S)') &&
      text.includes('.padding({ left: 10, right: 10 })') && text.includes('.fontSize(Fs.CAPTION)') &&
      !text.includes('.fontSize(Fs.COMPACT)') && text.includes(".fontColor($r('app.color.desktop_surface_label_primary'))"),
      '市场小号操作按钮应为 28 高、12 字号、左右 10 内边距、sm 圆角');
  }
  for (const [anchor, key, enabled, ghost] of [
    ['.key(this.updateKey)', "'update'", 'this.canUpdate', false],
    ['.key(this.installedKey)', "'installed'", 'this.canOpen', true],
    ['.enabled(this.installEnabled)', "'install'", 'this.installEnabled', false],
    ['.key(key)', 'key', '!this.busy', true],
    [".key('desktopPluginMarketDetailRetry')", "'retry'", 'true', false]
  ]) {
    const text = action(anchor);
    expect(text.includes('this.pointer.fill(' + key + ', ' + enabled + ')') &&
      text.includes('this.pointer.hover(' + key + ', entered)') &&
      text.includes('this.pointer.hover(' + key + ', false)') &&
      text.includes('this.pointer.touch(' + key + ', event.type)') === ghost &&
      (enabled === 'true' || text.includes('.opacity(' + enabled + ' ? 1 : 0.4)')),
      '市场按钮 hover / active / disabled 状态不完整 ' + anchor);
  }
  expect(action('.enabled(false)').includes('.opacity(0.5)') &&
    action('.enabled(false)').includes("this.pointer.fill('blocked', true)") &&
    !action('.enabled(false)').includes('.onClick(') &&
    detail.includes('}.onHover((hovered: boolean): void => { this.hoverBlocked(hovered); })') &&
    detail.includes('.onDisAppear((): void => { this.hoverBlocked(false); })'),
    '兼容限制安装按钮应半透明，悬停说明由外层触发');
  expect(/Column\(\)\s*\{\s*ForEach\(versions,/.test(block(detail, 'private VersionList(')),
    '版本列表的标题间距不能插入版本行之间');

  // Run the actual pointer state transitions including a late leave from a sibling row.
  const TouchType = { Down: 0, Up: 1, Cancel: 2, Move: 3 };
  const body = block(detail, 'class MarketDetailPointer');
  if (!body) { expect(false, '缺少市场按钮交互状态'); return; }
  const pointer = runInNewContext(stripTypeScriptTypes('new (class MarketDetailPointer ' + body + ')()'),
    { TouchType, Color: { Transparent: 'transparent' }, $r: name => name });
  const timers = new Map();
  const hint = runInNewContext(stripTypeScriptTypes('new (class { hoverBlocked(inside: boolean) ' +
    block(detail, 'private hoverBlocked(') + ' })()'), {
    setTimeout(fn, ms) { timers.set(1, { fn, ms }); return 1; },
    clearTimeout(id) { timers.delete(id); }
  });
  Object.assign(hint, { pointer, hintTimer: -1, hintOpen: false });
  hint.hoverBlocked(true);
  expect(pointer.fill('blocked', true) === 'app.color.desktop_surface_hover' &&
    !hint.hintOpen && timers.get(1)?.ms === 300, '禁装提示须延迟，悬停底色须即时响应');
  hint.hoverBlocked(false);
  expect(timers.size === 0 && !hint.hintOpen, '移出不能留下说明计时器');
  hint.hoverBlocked(true);
  timers.get(1)?.fn();
  expect(hint.hintOpen, '兼容性提示未展开');
  hint.hoverBlocked(false);
  expect(!hint.hintOpen, '兼容性提示未关闭');
  pointer.hover('back', true);
  expect(pointer.crumbInk() === 'app.color.desktop_surface_label_primary', '面包屑 hover 颜色错误');
  pointer.hover('version', true);
  pointer.hover('back', false);
  expect(pointer.crumbInk() === 'app.color.desktop_surface_label_tertiary' &&
    pointer.fill('version', true) === 'app.color.desktop_surface_hover', '迟到的离开事件清除了另一项悬停');
  pointer.touch('version', TouchType.Down);
  pointer.touch('version', TouchType.Move);
  expect(pointer.fill('version', true) === 'app.color.desktop_surface_active' &&
    pointer.fill('version', false) === 'transparent' && pointer.fill('other', true) === 'transparent',
    '按下反馈应限于当前可操作项');
  pointer.touch('version', TouchType.Cancel);
  expect(pointer.fill('version', true) === 'app.color.desktop_surface_hover', '取消按压应恢复悬停');
  pointer.touch('version', TouchType.Down);
  pointer.touch('version', TouchType.Up);
  expect(pointer.fill('version', true) === 'app.color.desktop_surface_hover', '松开按压应恢复悬停');
  pointer.touch('version', TouchType.Down);
  pointer.hover('version', false);
  expect(pointer.fill('version', true) === 'transparent', '离开应清除悬停与按下');
}

function checkVisuals(sources) {
  checkMarketActions(sources.detail);
  checkNoticeCard(sources.compat, 'DesktopPluginCompatibilityNotice', 'build()');

  const note = block(sources.confirm, 'private Note(');
  expect(note.length > 0, 'DesktopMarketInstallConfirm：找不到 Note builder');
  expect(/backgroundColor\(\$r\('app\.color\.desktop_surface_warn_tertiary'\)\)/.test(note) &&
    /\.borderRadius\(Radius\.M\)/.test(note) &&
    /fontSize\(Fs\.CAPTION\)\.lineHeight\(18\)/.test(note) &&
    /padding\(\{ left: 12, right: 12, top: 10, bottom: 10 \}\)/.test(note),
    'DesktopMarketInstallConfirm：确认弹层提示必须是 warn 卡片（10/12 内距、md 圆角、12/18）');

  const detailNotice = block(sources.detail, 'private Notice(');
  expect(detailNotice.length > 0 && /desktop_surface_warn_tertiary/.test(detailNotice),
    'DesktopPluginMarketDetail：详情页缺 `.notice` 兼容性提示条（warn-tertiary）');
  expect(/this\.hasPresentedNotice\(\)/.test(sources.detail) && /this\.Notice\(this\.presentedNotice\(\)/.test(sources.detail),
    'DesktopPluginMarketDetail：详情页提示条没有被渲染（缺 hasPresentedNotice / Notice 调用）');

  const trust = block(sources.pane, 'private MarketSourceTrustNotice(');
  expect(trust.length > 0, 'DesktopPluginsPane：找不到索引源信任提示条');
  expect(/desktop_surface_warn_tertiary/.test(trust) && /\.borderRadius\(Radius\.M\)/.test(trust) &&
    /padding\(\{ left: 12, right: 12, top: 10, bottom: 10 \}\)/.test(trust),
    'DesktopPluginsPane：索引源信任提示条必须与 `.notice` 同档（warn 底、md 圆角、10/12 内距）');
  expect(!/workspace_canvas/.test(trust),
    'DesktopPluginsPane：索引源信任提示条不能再用 workspace_canvas 当提示底色');

  // 弹层宽度 / 圆角（Modal 是 radius-panel 28）。
  expect(/Math\.min\(560, this\.paneWidth - 48\)/.test(sources.pane),
    'DesktopPluginsPane：安装向导宽度必须是 min(560, 面板宽-48)（.installDialog{min(560px,100%)}）');
  expect(/Math\.min\(480, this\.paneWidth - 32\)/.test(sources.pane),
    'DesktopPluginsPane：市场弹层宽度必须是 min(480, 面板宽-32)（.dialog{min(480px,100vw-32px)}）');
  expect(/removal \? 380 : 460/.test(sources.pane),
    'DesktopPluginsPane：维护弹层宽度必须区分卸载 380 / 更新 460（Modal 默认 / .updateDialog）');
  expect(!/cornerRadius: 22/.test(sources.pane),
    'DesktopPluginsPane：插件弹层圆角必须取 radius-panel(28)，不能再是 22');
  expect((sources.pane.match(/cornerRadius: 28/g) ?? []).length >= 5,
    'DesktopPluginsPane：五个插件弹层都应使用 cornerRadius 28');

  // 页内距 clamp(24px, 4vw, 48px) / <768 → 20。
  expect(/if \(this\.paneWidth < 768\) \{ return 20; \}/.test(sources.pane) &&
    /Math\.min\(48, Math\.max\(24, this\.paneWidth \* 0\.04\)\)/.test(sources.pane),
    'DesktopPluginsPane：页内距必须是 clamp(24, 4vw, 48)，<768 为 20');

  // 卡片 hover / 按下：pluginCardFill 保留透明默认 + 指针门控 hover wash + active。
  expect(/\.backgroundColor\(this\.pluginCardFill\(this\.hoveredBundleCard, row\.id, 'bundle:' \+ row\.id\)\)/.test(sources.pane),
    'DesktopPluginsPane：插件卡片必须走 pluginCardFill（默认透明、hover 才上色、按下 active）');
  expect(/\.backgroundColor\(this\.busy \? Color\.Transparent :\s*this\.pluginCardFill\(this\.hoveredSettingsCard,\s*this\.settingsBasicCardId\(scope\), 'basic:' \+ scope\)\)/.test(sources.pane),
    'DesktopPluginsPane：内置设置卡片必须走 pluginCardFill（默认透明、hover 才上色、按下 active）');
  expect(!/hoveredBundleCard === row\.id \? \$r\('app\.color\.workspace_selection'\)/.test(sources.pane),
    'DesktopPluginsPane：插件卡片不能用常驻 workspace_selection 实底当 hover');
  const cardFill = block(sources.pane, 'private pluginCardFill(');
  expect(cardFill.length > 0 &&
    /if \(this\.hoverPointer && hovered === id\) \{\s*return this\.rowHoverFill\(hovered, id\);\s*\}/.test(cardFill) &&
    /if \(pressId === this\.pressedPluginCard && !this\.busy\) \{\s*return \$r\('app\.color\.desktop_surface_active'\);\s*\}/.test(cardFill) &&
    /return this\.rowHoverFill\(hovered, id\);/.test(cardFill),
    'DesktopPluginsPane：pluginCardFill 必须保留指针门控 hover wash、按下 desktop_surface_active、默认透明回退');
  const rowHover = block(sources.pane, 'private rowHoverFill(');
  expect(rowHover.length > 0 &&
    /this\.hoverPointer && current === id \?/.test(rowHover) &&
    /\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent;/.test(rowHover),
    'DesktopPluginsPane：rowHoverFill 必须默认透明、仅指针 hover 时铺 desktop_surface_hover');
  const cardTouch = block(sources.pane, 'private trackPluginCardTouch(');
  expect(cardTouch.length > 0 &&
    /event\.type === TouchType\.Down && !this\.busy/.test(cardTouch) &&
    /this\.pressedPluginCard = id;/.test(cardTouch) &&
    /this\.pressedPluginCard === id && \(event\.type === TouchType\.Up \|\| event\.type === TouchType\.Cancel\)/.test(cardTouch) &&
    /this\.pressedPluginCard = '';/.test(cardTouch),
    'DesktopPluginsPane：pluginCardFill 的按下态必须由按下建立、抬起 / 取消清除');
  const hover = block(sources.pane, 'private bundleCardHover(');
  expect(/if \(!this\.hoverPointer\) \{ return; \}/.test(hover),
    'DesktopPluginsPane：bundleCardHover 必须按指针模态门控（WebUI hover 只在 :hover 生效）');
  expect(/if \(this\.hoveredBundleCard === row\.id\) \{ this\.hoveredBundleCard = ''; \}/.test(sources.pane) ||
    /this\.hoveredBundleCard = '';/.test(sources.pane),
    'DesktopPluginsPane：离开时必须清掉卡片 hover 归属');

  // 版本摘要图标：圆形 + tone 色。
  const glyph = block(sources.pane, 'private VersionSummary(');
  expect(/\.borderRadius\(Radius\.PILL\)/.test(glyph),
    'DesktopPluginsPane：版本摘要图标必须是圆形（.versionGlyph{border-radius:50%}）');
  expect(/colorFilter\(\$r\('app\.color\.desktop_state_warn_primary'\)\)/.test(glyph) &&
    /colorFilter\(\$r\('app\.color\.desktop_state_business_primary'\)\)/.test(glyph),
    'DesktopPluginsPane：版本摘要图标必须按 tone 取语义色');
}

function checkPerformance(source) {
  const toggle = block(source, 'private BundleEnableSwitch(');
  expect(toggle.length > 0, 'DesktopPluginsPane：找不到 BundleEnableSwitch');
  expect(!/this\.bundles\.filter\(/.test(toggle),
    'DesktopPluginsPane：BundleEnableSwitch 不能在 build 里 filter 全表（应走 bundleById）');
  expect(/this\.latestBundleRows\(row\.id\)/.test(toggle),
    'DesktopPluginsPane：BundleEnableSwitch 必须走 latestBundleRows');
  expect(/private failedEntryIds: Set<string>/.test(source),
    'DesktopPluginsPane：失败条目应一次收敛成 Set，而不是每张卡再扫一遍 plugins');
  expect(!/this\.plugins\.some\(/.test(block(source, 'private bundleRuntimeProblem(')),
    'DesktopPluginsPane：bundleRuntimeProblem 不能再逐组件扫 plugins');

  const fingerprint = block(source, 'private marketVersionFingerprint(');
  expect(/this\.marketFingerprints\.get\(cacheKey\)/.test(fingerprint) &&
    /this\.marketFingerprints\.set\(cacheKey, fingerprint\)/.test(fingerprint),
    'DesktopPluginsPane：市场卡指纹必须按条目缓存，避免每帧重建');
  expect((source.match(/this\.marketFingerprints\.clear\(\)/g) ?? []).length >= 2,
    'DesktopPluginsPane：市场清单替换 / 切源时必须清空指纹缓存（行为等价）');
  expect(/private marketEntryOffersInstall\(/.test(source) && /this\.marketEntryOffersInstall\(entry\)/.test(source),
    'DesktopPluginsPane：卡片「版本」按钮不能在 build 里重算 marketVersionChoices（应走缓存的指纹判定）');
  expect(!/marketVersionChoices\(getString\(entry, 'name'\)/.test(source),
    'DesktopPluginsPane：build 里不能按名字再查一遍 marketVersionChoices');
}

function checkSlots(contract, sources) {
  const rows = [...(contract.slots ?? []), ...(contract.factories ?? [])]
    .filter((row) => typeof row?.id === 'string' && row.id.startsWith('plugins.'));
  expect(rows.length > 0, '契约里找不到 plugins.* 槽位');

  // 槽位 id → ArkTS 常量名（单源在 DesktopPluginManagerSlot）。
  const constants = new Map();
  const declaration = /export const (DESKTOP_PLUGIN_MANAGER_SLOT_[A-Z_]+): string = '([^']+)'/g;
  let found;
  while ((found = declaration.exec(sources.slot)) !== null) { constants.set(found[2], found[1]); }

  for (const row of rows) {
    if (row.surface !== 'native') { continue; }
    // `plugins.bundle.config` 走 plugin-config 形态：由宿主页把 bundle 名注进原版页面，
    // 不是 manager-slot 的 `slot:` 参数，单独认这条可达路径。
    if (row.mode === 'plugin-config') {
      expect(sources.surface.includes('__DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__') &&
        sources.surface.includes('pluginConfigBundle'),
        '契约把 ' + row.id + ' 记为 native/plugin-config，但宿主页没有注入 bundle 目标（可达性缺失）');
      continue;
    }
    const constant = constants.get(row.id);
    expect(constant !== undefined,
      '契约把 ' + row.id + ' 记为 native，但 DesktopPluginManagerSlot 没有对应常量（可达性缺失）');
    if (constant === undefined) { continue; }
    const referenced = sources.pane.includes(constant) || sources.addMenu.includes(constant);
    expect(referenced,
      '契约把 ' + row.id + ' 记为 native，但插件管理页 / 添加菜单没有引用 ' + constant +
      '（实际未接管，契约与实现不一致）');
  }

  const fallback = (contract.slots ?? []).filter((row) => row.surface === 'webui-fallback');
  for (const row of fallback) {
    expect(typeof row.note === 'string' && row.note.trim().length >= 8,
      'webui-fallback 槽位 ' + row.id + ' 必须写清为什么只能回退');
  }
  const allowed = ['native', 'webui-fallback', 'host-only'];
  for (const row of [...(contract.slots ?? []), ...(contract.factories ?? [])]) {
    expect(allowed.includes(row.surface) || row.surface === 'unclassified' ||
      row.surface === undefined, '未知 surface：' + row.id + '=' + row.surface);
    expect(row.surface !== 'unclassified', '槽位 ' + row.id + ' 仍未分类');
  }
}

function checkAll(read) {
  const sources = {
    compat: read(FILES.compat), confirm: read(FILES.confirm), detail: read(FILES.detail),
    pane: read(FILES.pane), slot: read(FILES.slot), addMenu: read(FILES.addMenu),
    surface: read(FILES.surface)
  };
  const contract = JSON.parse(read(FILES.contract));
  checkVisuals(sources);
  checkPerformance(sources.pane);
  checkSlots(contract, sources);
  return sources;
}

for (const [label, file] of Object.entries(FILES)) {
  if (!existsSync(file)) {
    console.error('缺少前置文件：' + label + ' -> ' + file);
    process.exit(3);
  }
}

const read = (file) => readFileSync(file, 'utf8');
const sources = checkAll(read);
if (errors.length) {
  for (const message of errors) console.error('  ✗ ' + message);
  process.exit(1);
}

if (process.argv.includes('--self-test')) {
  const mutations = [];
  const mutate = (label, from, to, all = false) => {
    const current = read(FILES[label]);
    const changed = all ? current.split(from).join(to) : current.replace(from, to);
    if (changed === current) { throw new Error('self-test 锚点不存在：' + label + ' / ' + from); }
    return changed;
  };
  const run = (name, reader) => {
    errors.length = 0;
    try { checkAll(reader); } catch (_) { /* 解析失败也算判红 */ }
    if (errors.length === 0) { throw new Error('self-test 变异未被判红：' + name); }
    mutations.push(name);
  };

  for (const [name, before, after] of [
    ['面包屑不换图标颜色', '.colorFilter(this.pointer.crumbInk())', '.colorFilter(Color.Black)'],
    ['版本行间距多 12', 'Column() {\n          ForEach(versions,', 'Column({ space: 12 }) {\n          ForEach(versions,'],
    ['禁装按钮漏悬停底', "this.pointer.fill('blocked', true)", 'Color.Transparent'],
    ['禁装提示无延迟', '}, 300);', '}, 0);'],
    ['移出后提示仍会展开', 'clearTimeout(this.hintTimer);', ''],
    ['禁装颜色混用', '.opacity(0.5)', '.opacity(0.4)'],
    ['忙时仍有悬停', 'if (!enabled) { return Color.Transparent; }', ''],
    ['版本行换行间距压缩', 'main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8)', 'main: LengthMetrics.vp(8), cross: LengthMetrics.vp(4)'],
    ['松开后保留按下', 'type === TouchType.Up || ', ''],
    ['取消后保留按下', ' || type === TouchType.Cancel', ''],
    ['版本操作丢失按下', 'this.pointer.touch(key, event.type)', '']
  ]) {
    run(name, file => file === FILES.detail ? mutate('detail', before, after) : read(file));
  }
  run('提示条去掉 warn 底色', (file) => file === FILES.compat ?
    mutate('compat', "backgroundColor($r('app.color.desktop_surface_warn_tertiary'))", "backgroundColor($r('app.color.workspace_panel'))") : read(file));
  run('提示条改成裸文本外距', (file) => file === FILES.confirm ?
    mutate('confirm', 'padding({ left: 12, right: 12, top: 10, bottom: 10 })', 'padding(8)') : read(file));
  run('提示条图标色回退 sys.color.warning', (file) => file === FILES.compat ?
    mutate('compat', "$r('app.color.desktop_state_warn_primary')", "$r('sys.color.warning')") : read(file));
  run('详情页提示条不渲染', (file) => file === FILES.detail ?
    mutate('detail', 'if (this.hasPresentedNotice()) {', 'if (false) {') : read(file));
  run('索引源提示条底色回退', (file) => file === FILES.pane ?
    mutate('pane', '$r(\'app.color.desktop_surface_warn_tertiary\'))', '$r(\'app.color.workspace_canvas\'))') : read(file));
  run('安装弹层宽度回退到 496', (file) => file === FILES.pane ?
    mutate('pane', 'Math.min(560, this.paneWidth - 48)', 'Math.min(496, this.paneWidth - 28)') : read(file));
  run('弹层圆角回退到 22', (file) => file === FILES.pane ?
    mutate('pane', 'cornerRadius: 28', 'cornerRadius: 22') : read(file));
  run('页内距固定 48', (file) => file === FILES.pane ?
    mutate('pane', 'if (this.paneWidth < 768) { return 20; }', 'return 48;') : read(file));
  run('卡片 hover / 按下用实底', (file) => file === FILES.pane ?
    mutate('pane', ".backgroundColor(this.pluginCardFill(this.hoveredBundleCard, row.id, 'bundle:' + row.id))",
      ".backgroundColor(this.hoveredBundleCard === row.id ? $r('app.color.workspace_selection') : Color.Transparent)")
    : read(file));
  run('插件卡片按下 active 丢失', (file) => file === FILES.pane ?
    mutate('pane', "return $r('app.color.desktop_surface_active');", 'return Color.Transparent;') : read(file));
  run('卡片 hover 指针门控去除', (file) => file === FILES.pane ?
    mutate('pane', 'if (this.hoverPointer && hovered === id) {', 'if (hovered === id) {') : read(file));
  run('卡片 hover 默认不再透明', (file) => file === FILES.pane ?
    mutate('pane', "return this.hoverPointer && current === id ?\n      $r('app.color.desktop_surface_hover') : Color.Transparent;",
      "return this.hoverPointer && current === id ?\n      $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_hover');")
    : read(file));
  run('卡片按下抬起不清除', (file) => file === FILES.pane ?
    mutate('pane', 'this.pressedPluginCard === id && (event.type === TouchType.Up || event.type === TouchType.Cancel)',
      'this.pressedPluginCard === id && event.type === TouchType.Move')
    : read(file));
  run('指纹缓存去掉', (file) => file === FILES.pane ?
    mutate('pane', 'const cached = this.marketFingerprints.get(cacheKey);', 'const cached: string | undefined = undefined;')
    : read(file));
  run('卡片按钮回到全量归一化', (file) => file === FILES.pane ?
    mutate('pane', '} else if (this.marketEntryOffersInstall(entry)) {',
      "} else if (this.marketVersionChoices(getString(entry, 'name') ?? '').length > 0) {") : read(file));
  run('开关回到 filter 全表', (file) => file === FILES.pane ?
    mutate('pane', 'ForEach(this.latestBundleRows(row.id),', 'ForEach(this.bundles.filter((current: DesktopPluginRow): boolean => current.id === row.id),')
    : read(file));
  run('槽位可达性缺失', (file) => file === FILES.pane ?
    mutate('pane', 'DESKTOP_PLUGIN_MANAGER_SLOT_DETAIL_SECTION', 'DESKTOP_PLUGIN_MANAGER_SLOT_ITEM', true) : read(file));
  console.log('插件面视觉 / 性能 / 槽位门禁 self-test 通过（' + mutations.length + ' 个变异体均判红）。');
} else {
  console.log('插件面视觉 / 性能 / 槽位门禁通过：提示条 / 弹层宽度与圆角 / 页内距 / 卡片 hover / 版本图标 / 性能约束 / plugins.* 可达性。');
}
