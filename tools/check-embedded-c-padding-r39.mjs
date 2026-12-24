#!/usr/bin/env node
/**
 * R39-3 门禁：嵌入式 C 正文左右 24vp（紧凑 16vp）、底部 24vp 内边距（R34-2 P2 #2 视觉对齐）。
 *
 * 受检契约：
 *   PAD       DesktopNativePluginSurface 新增 embeddedBodyPadding(): Padding：
 *             非嵌入宿主（!embeddedRecoveryHost）→ 全 0；嵌入设置壳（SettingsPane 唯一常驻 C）
 *             → 左右 compact ? 16 : 24、底部 24、顶部 0，对齐随包 WebUI
 *             `SettingsRoot.module.css` `.options { padding: 0 24px 24px }`；只保留两条返回路径。
 *   WIRE      build() 正文 Stack 在 `.width('100%').layoutWeight(1)` 后绑定且只绑定一次
 *             `.padding(this.embeddedBodyPadding())`；该容器链上不得再叠加其它 padding；
 *             pageWeb 仍 100%×100% 铺满内边距后的正文区（C 根 / DOM fixed inset 不改）；
 *             embeddedBodyPadding 全文件只出现 2 次（helper 定义 + build 绑定）。
 *   DOUBLE    嵌入 notice 行（embeddedRecoveryHost && notice）去掉水平 16/24，仅留上下 8，
 *             由正文 Stack 的左右内边距统一承担（防 24+24=48 双 padding 导致过窄）。
 *   HOST      surface 内 embeddedSettingsHost 仍恰好 2 次（声明 + selectorRow 条件，兼容 R33/R35
 *             既有门禁）；内边距判据 embeddedRecoveryHost 默认 false，且仅 SettingsPane 唯一常驻 C
 *             同一挂载点（compact + embeddedSettingsHost: true + embeddedRecoveryHost: true）传真；
 *             其它 .ets 宿主不得传这两个 prop（非嵌入宿主保持 0 内边距 / 原 selectorRow）。
 *   SELECTOR  R33-4 保留：build chrome 条件仍排除 overlay/inline/managerSlot/embeddedSettingsHost；
 *             selectorRow 本体与唯一调用点保留，embedding prop 默认 false 且无 @Watch。
 *   R35       R35-1 保留：notice 渲染条件、reloadTokenChanged 守卫 reload、statusOverlay 对
 *             STATE_UNAVAILABLE/STATE_FAILED 重试、标题栏 reload、接口 WebUI chips/reload。
 *   R36       R36 保留：SettingsPane 唯一 DesktopNativePluginSurface 挂载点、同列共享接口 WebUI
 *             chrome（pluginInterfaceSection 不挂第二宿主）、presetSection/共享探针/暖池锚点。
 *   R34       Surface 仍 9 个按钮、focusBox 不减少（Normal + 半径 + 焦点契约由 R33/R34 门禁细查）。
 *   CLIENT    hostcore client.js root fixed inset 锚点不变，不出现 embeddedBodyPadding /
 *             embeddedRecoveryHost / selectorRow（禁止 JS/CSS 注入，本轮不改 hostcore）。
 *
 * 只读源码断言 + `--self-test` 变异自检（旧无 padding / 旧非嵌入误加 / 旧重复 padding /
 * 旧 R35 / 旧 R36 / 旧 selector 隐藏坏 等变体必须判红）。不登记 gates.yml。
 * 用法：node tools/check-embedded-c-padding-r39.mjs [--self-test]
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SURFACE = 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets';
const SETTINGS = 'entry/src/main/ets/view/SettingsPane.ets';
const CLIENT = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js';
const ETS_ROOT = 'entry/src/main/ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function walkEts(dirRel, out) {
  const abs = join(ROOT, dirRel);
  if (!existsSync(abs)) return;
  for (const name of readdirSync(abs)) {
    const childRel = `${dirRel}/${name}`;
    const info = statSync(join(ROOT, childRel));
    if (info.isDirectory()) {
      walkEts(childRel, out);
    } else if (name.endsWith('.ets') && childRel !== SURFACE && childRel !== SETTINGS) {
      out.push({ rel: childRel, text: read(childRel).replace(/\r\n/g, '\n') });
    }
  }
}

function load() {
  const otherEts = [];
  walkEts(ETS_ROOT, otherEts);
  return {
    surface: read(SURFACE),
    pane: read(SETTINGS),
    mirror: read('entry/src/main/ets/desktop/CompatMirrorSurface.ets'),
    client: read(CLIENT),
    otherEts
  };
}

function slice(text, start, end) {
  const a = text.indexOf(start);
  if (a < 0) return '';
  const b = text.indexOf(end, a + start.length);
  if (b < 0) return '';
  return text.slice(a, b + end.length);
}

function replaceOnce(text, needle, replacement) {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 70)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

export function judge(data) {
  const surface = String(data?.surface ?? '').replace(/\r\n/g, '\n');
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const client = String(data?.client ?? '').replace(/\r\n/g, '\n');
  const otherEts = Array.isArray(data?.otherEts) ? data.otherEts : [];
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  const ready = slice(data.mirror ?? '', 'Scroll() {', '.scrollBar(BarState.Auto)');
  need('DOUBLE', ready.includes('ForEach(this.slots,') && !ready.includes('.padding('),
    '镜像与原版必须共用宿主外边距，镜像列表不得重复 padding');
  const buildAt = surface.indexOf('build() {');
  const buildText = buildAt >= 0 ? surface.slice(buildAt) : '';

  // ── PAD：嵌入 C 正文内边距 helper ────────────────────────────────────────────
  const helper = slice(surface, 'private embeddedBodyPadding(): Padding {', '\n  }');
  need('PAD', helper.length > 0, '缺少 embeddedBodyPadding(): Padding（嵌入式 C 正文 24vp 内边距 helper）');
  const zeroGuard = 'if (!this.embeddedRecoveryHost) {\n      return { left: 0, right: 0, top: 0, bottom: 0 };\n    }';
  const insetDecl = 'const inset: number = this.compact ? 16 : 24;';
  const padReturn = 'return { left: inset, right: inset, top: 0, bottom: 24 };';
  need('PAD', helper.includes(zeroGuard),
    '非嵌入宿主（!embeddedRecoveryHost）必须返回全 0 内边距（其它宿主保持原全幅布局）');
  need('PAD', helper.includes(insetDecl),
    '嵌入式 C 内边距必须按 24vp / 紧凑态 16vp 计算（对照 .options padding: 0 24px 24px）');
  need('PAD', helper.includes(padReturn),
    '嵌入式 C 内边距必须为左右 inset、底部 24、顶部 0（不得漏底部或误加顶部）');
  need('PAD',
    helper.indexOf(zeroGuard) >= 0 && helper.indexOf(insetDecl) > helper.indexOf(zeroGuard) &&
    helper.indexOf(padReturn) > helper.indexOf(insetDecl),
    'helper 必须先判非嵌入返回 0，再计算嵌入内边距（顺序防非嵌入误加）');
  need('PAD', (helper.match(/\breturn\b/g) ?? []).length === 2,
    'helper 只应保留非嵌入 0 与嵌入 inset 两条返回路径');

  // ── WIRE：正文 Stack 绑定 & 单一 padding 源 ─────────────────────────────────
  const bodyAnchor = "      .width('100%').layoutWeight(1)\n" +
    '      .padding(this.embeddedBodyPadding())\n' +
    '      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :';
  need('WIRE', buildText.includes(bodyAnchor),
    'build() 正文 Stack 必须在 .layoutWeight(1) 后绑定 .padding(this.embeddedBodyPadding())（不得改 hitTest / statusOverlay / selectorRow 链）');
  need('WIRE', (surface.match(/embeddedBodyPadding/g) ?? []).length === 2,
    `embeddedBodyPadding 全文件只应出现 2 次（helper 定义 + build 绑定），实际 ${(surface.match(/embeddedBodyPadding/g) ?? []).length}`);
  need('WIRE', (surface.match(/\.padding\(this\.embeddedBodyPadding\(\)\)/g) ?? []).length === 1,
    '正文 Stack 只应绑定一次 embeddedBodyPadding（不得重复 padding）');
  const bodyChain = slice(buildText,
    "      .width('100%').layoutWeight(1)\n",
    '      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :');
  need('WIRE', bodyChain.length > 0 && (bodyChain.match(/\.padding\(/g) ?? []).length === 1,
    '正文容器修饰链只允许 embeddedBodyPadding 这一处 padding（不得叠加其它内距导致过窄）');
  need('WIRE',
    surface.includes(".width('100%').height('100%')\n      .backgroundColor(this.pageBackground())"),
    'pageWeb 必须保持 100%×100% 铺满内边距后的正文区（C 根 / DOM fixed inset 语义不变）');
  need('WIRE',
    buildText.includes("    .width('100%').height(this.rowProjectionMode() ?") &&
    buildText.includes(".backgroundColor(this.rowProjectionMode() ?"),
    'C 根 Column 尺寸 / 底色表达式回退（内边距只作用于正文 Stack）');

  // ── DOUBLE：notice 行不得与父级左右内边距叠加 ───────────────────────────────
  const noticeBlock = slice(surface,
    'if (this.embeddedRecoveryHost && this.notice.length > 0) {',
    '.hitTestBehavior(HitTestMode.None)\n        }');
  need('DOUBLE',
    noticeBlock.length > 0 &&
    noticeBlock.includes('.padding({ left: 0, right: 0, top: 8, bottom: 8 })') &&
    (noticeBlock.match(/\.padding\(/g) ?? []).length === 1 &&
    !noticeBlock.includes('this.compact ? 16 : 24'),
    '嵌入 notice 行必须去掉水平 16/24（改由正文 Stack 提供左右 24/16），避免 24+24 双 padding 过窄');
  need('DOUBLE',
    noticeBlock.includes('Text(this.notice)') &&
    noticeBlock.includes("$r('app.color.desktop_surface_menu_fill')"),
    'R35-1 notice 行的文案 / 底色锚点回退');

  // ── HOST：非嵌入宿主判据与唯一 C 随行 prop ──────────────────────────────────
  need('HOST', surface.includes('@Prop embeddedRecoveryHost: boolean = false;'),
    'embeddedRecoveryHost 应保持默认 false（内边距判据不得默认开启）');
  need('HOST', surface.includes('@Prop embeddedSettingsHost: boolean = false;'),
    'embeddedSettingsHost 声明丢失或默认值被改');
  need('HOST', (surface.match(/embeddedSettingsHost/g) ?? []).length === 2,
    `surface 内 embeddedSettingsHost 必须仍恰好 2 次（声明 + selectorRow 条件），实际 ${(surface.match(/embeddedSettingsHost/g) ?? []).length}`);
  const original = slice(pane, 'private pluginOriginalSection() {', '\n  @Builder\n  private pluginInterfaceSection()');
  need('HOST',
    original.length > 0 &&
    (pane.match(/embeddedSettingsHost:\s*true/g) ?? []).length === 1 &&
    (pane.match(/embeddedRecoveryHost:\s*true/g) ?? []).length === 1 &&
    original.includes('compact: this.settingsCompact,') &&
    original.includes('embeddedSettingsHost: true,') &&
    original.includes('embeddedRecoveryHost: true,'),
    'SettingsPane 必须仅在唯一常驻 C 同对象传 compact + embeddedSettingsHost: true + embeddedRecoveryHost: true（内边距判据与嵌入壳一致）');
  const leaked = otherEts
    .filter((f) => /embeddedRecoveryHost|embeddedSettingsHost/.test(f.text))
    .map((f) => f.rel);
  need('HOST', leaked.length === 0,
    `其它 .ets 宿主不得传 embeddedRecoveryHost / embeddedSettingsHost（非嵌入宿主必须保持 0 内边距与原 selectorRow）：${leaked.join(', ')}`);

  // ── SELECTOR：R33-4 嵌入壳隐藏 selectorRow 保留 ──────────────────────────────
  const chromeRe = /if \(!this\.overlayMode\(\) && !this\.inlineMode\(\) && !this\.managerSlotMode\(\) &&\s*!this\.embeddedSettingsHost\) \{\s*this\.selectorRow\(\)\s*Divider\(\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)\s*\}/;
  need('SELECTOR', buildText.length > 0 && chromeRe.test(buildText),
    'R33-4 回退：build() chrome 条件必须保留 !embeddedSettingsHost 并包住 selectorRow + Divider');
  need('SELECTOR',
    (surface.match(/this\.selectorRow\(\)/g) ?? []).length === 1 &&
    surface.includes('private selectorRow() {'),
    'selectorRow 本体或唯一调用点丢失');
  need('SELECTOR',
    !/@Prop\s+@Watch\([^)]*\)\s+embeddedSettingsHost/.test(surface) &&
    !/@Prop\s+embeddedSettingsHost:\s*boolean\s*=\s*true/.test(surface),
    'embeddedSettingsHost 仍须默认 false 且不带 @Watch');
  need('SELECTOR',
    buildText.indexOf('this.selectorRow()') >= 0 &&
    buildText.indexOf('this.selectorRow()') < buildText.indexOf('Stack({ alignContent: Alignment.TopStart }) {'),
    'selectorRow 与正文 Stack 顺序回退（嵌入内边距不得作用于 selectorRow / 工具条）');

  // ── R35：reload / notice / UNAVAILABLE 重试保留 ─────────────────────────────
  const overlay = slice(surface, 'private statusOverlay() {', '\n  /** 主区插件面板');
  const retryCond = 'if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {';
  need('R35', surface.includes('if (this.embeddedRecoveryHost && this.notice.length > 0) {'),
    'R35-1 回退：嵌入 notice 回执渲染条件丢失');
  need('R35',
    overlay.length > 0 && overlay.includes(retryCond) &&
    overlay.includes("Button($r('app.string.desktop_native_plugin_surface_retry')"),
    'R35-1 回退：statusOverlay 必须对 UNAVAILABLE 与 FAILED 都提供重试按钮');
  const reloadWatch = slice(surface, 'private reloadTokenChanged(): void {', '\n  }');
  need('R35',
    reloadWatch.includes('if (!this.embeddedRecoveryHost) { return; }') &&
    reloadWatch.includes('this.reload();'),
    'R35-1 回退：reloadTokenChanged 必须守卫 embeddedRecoveryHost 并调用 reload()');
  const headerReload = slice(pane, 'private onPluginReloadRequest(): void {', '\n  }');
  const webToolbar = slice(pane, 'private pluginInterfaceWebToolbar() {', '\n  /**\n   * 第三方原版设置分区');
  need('R35',
    headerReload.includes('this.pluginReloadToken++') && headerReload.includes('this.pluginReloadRequest'),
    'R35-1 回退：标题栏 reload 未送达嵌入 C');
  need('R35',
    webToolbar.includes('ForEach(this.pluginSectionRows()') &&
    webToolbar.includes("Button($r('app.string.desktop_native_plugin_surface_reload')") &&
    webToolbar.includes('this.pluginReloadToken++'),
    'R35-1 回退：接口 WebUI 分区 chips / reload 工具条丢失');
  need('R35',
    !original.includes('this.embeddedOriginalToolbar()') &&
    original.includes('reloadToken: this.pluginReloadToken'),
    'R35-1 回退：唯一 C 应接收 reloadToken，且正文内不重复工具条');

  // ── R36：同一常驻 C 共享（插件分区 ∪ 接口 WebUI 支）保留 ─────────────────────
  need('R36',
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1 &&
    (pane.match(/this\.pluginOriginalSection\(\)/g) ?? []).length === 1 &&
    original.includes('if (!this.pluginPrewarmSuspended) {\n    Stack() {') &&
    original.includes('if (this.pluginInterfaceWebSurfaceActive()) {\n          this.pluginInterfaceSection()\n        }'),
    'R36 回退：SettingsPane 必须保留唯一常驻 C 挂载点并在同一 C 列内共享接口 WebUI chrome');
  const interfaceB = slice(pane, 'private pluginInterfaceSection() {', '\n  /** R32-5：插件接口原生字段正文');
  need('R36',
    interfaceB.length > 0 &&
    !interfaceB.includes('DesktopNativePluginSurface({') &&
    !interfaceB.includes('embeddedRecoveryHost') &&
    !interfaceB.includes('embeddedSettingsHost'),
    'R36 回退：接口 WebUI 支不得再挂第二份宿主 / 独立嵌入 prop');
  need('R36',
    original.includes('presetSection: this.pluginOriginalPresetSection(),') &&
    original.includes('sharedSettingsProbe: true,') &&
    original.includes('poolParked: this.poolParkedNow(),'),
    'R36 回退：唯一 C 的 presetSection / 共享探针 / 暖池停放锚点被改动');

  // ── R34：Surface 按钮 / 焦点契约未被本轮副作用改动 ───────────────────────────
  const surfaceButtons = (surface.match(/^\s*(?:\}\s*)?Button\s*\(/gm) ?? []).length;
  need('R34', surfaceButtons === 9, `Surface Button 数必须保持 9（R33/R35 契约），实际 ${surfaceButtons}`);
  need('R34', (surface.match(/\.focusBox\(desktopFocusBox\(\)\)/g) ?? []).length >= 11,
    'Surface focusBox 数量回退（R34 焦点契约）');

  // ── CLIENT：hostcore 零改动（root fixed inset 锚点 + 无原生标记注入）──────────
  need('CLIENT',
    client.includes('.dshmNativeSurface_root{position:fixed;inset:0;z-index:80;box-sizing:border-box;display:flex;flex-direction:column;min-width:0;min-height:0;overflow-x:hidden;overflow-y:auto;'),
    'hostcore client.js 的 .dshmNativeSurface_root fixed inset 根布局锚点被改动');
  need('CLIENT',
    !client.includes('embeddedBodyPadding') &&
    !client.includes('embeddedRecoveryHost') &&
    !client.includes('selectorRow'),
    'hostcore client.js 不得出现 embeddedBodyPadding / embeddedRecoveryHost / selectorRow');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '镜像额外 16vp 内边距',
      expect: /\[DOUBLE\]/,
      mutate: d => ({ ...d, mirror: replaceOnce(d.mirror, '.scrollBar(BarState.Auto)', '.padding(16).scrollBar(BarState.Auto)') }),
    },
    {
      name: '紧凑模式底部错误缩为 16',
      expect: /\[PAD\]/,
      mutate: d => ({ ...d, surface: replaceOnce(d.surface, 'top: 0, bottom: 24 };', 'top: 0, bottom: inset };') }),
    },
    {
      name: '旧无 padding：build 正文 Stack 不绑定 embeddedBodyPadding',
      expect: /\[(WIRE|PAD)\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '      .width(\'100%\').layoutWeight(1)\n      .padding(this.embeddedBodyPadding())\n      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :',
          '      .width(\'100%\').layoutWeight(1)\n      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :') }),
    },
    {
      name: '旧无 padding：helper 整体缺失',
      expect: /\[PAD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '  private embeddedBodyPadding(): Padding {\n    if (!this.embeddedRecoveryHost) {\n      return { left: 0, right: 0, top: 0, bottom: 0 };\n    }\n    const inset: number = this.compact ? 16 : 24;\n    return { left: inset, right: inset, top: 0, bottom: 24 };\n  }\n\n',
          '') }),
    },
    {
      name: '旧非嵌入误加：helper 丢掉 !embeddedRecoveryHost 守卫，所有宿主都吃 24',
      expect: /\[PAD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '    if (!this.embeddedRecoveryHost) {\n      return { left: 0, right: 0, top: 0, bottom: 0 };\n    }\n',
          '') }),
    },
    {
      name: '旧非嵌入误加：guard 反转（if (this.embeddedRecoveryHost) 才返回 0）',
      expect: /\[PAD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          'if (!this.embeddedRecoveryHost) {\n      return { left: 0, right: 0, top: 0, bottom: 0 };',
          'if (this.embeddedRecoveryHost) {\n      return { left: 0, right: 0, top: 0, bottom: 0 };') }),
    },
    {
      name: '旧顶部误加：padding 顶部也加 inset（破坏标题与原生卡片垂直对齐）',
      expect: /\[PAD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          'return { left: inset, right: inset, top: 0, bottom: 24 };',
          'return { left: inset, right: inset, top: inset, bottom: inset };') }),
    },
    {
      name: '旧漏底部：padding 去掉 bottom',
      expect: /\[PAD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          'return { left: inset, right: inset, top: 0, bottom: 24 };',
          'return { left: inset, right: inset, top: 0, bottom: 0 };') }),
    },
    {
      name: '旧重复 padding：notice 行仍留水平 16/24（24+24 双内距）',
      expect: /\[DOUBLE\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '.padding({ left: 0, right: 0, top: 8, bottom: 8 })',
          '.padding({ left: this.compact ? 16 : 24, right: this.compact ? 16 : 24, top: 8, bottom: 8 })') }),
    },
    {
      name: '旧重复 padding：正文 Stack 链上再叠一处 padding',
      expect: /\[WIRE\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '      .padding(this.embeddedBodyPadding())\n      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :',
          '      .padding(this.embeddedBodyPadding())\n      .padding({ left: 24, right: 24, bottom: 24 })\n      .hitTestBehavior(this.rowProjectionMode() ? this.rowProjectionHitMode() :') }),
    },
    {
      name: '旧 C 根 / pageWeb 回退：pageWeb 不再 100%×100% 铺满内容区',
      expect: /\[WIRE\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          ".width('100%').height('100%')\n      .backgroundColor(this.pageBackground())",
          ".width('100%')\n      .backgroundColor(this.pageBackground())") }),
    },
    {
      name: '旧 R35 回退：嵌入 notice 渲染被关掉',
      expect: /\[R35\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          'if (this.embeddedRecoveryHost && this.notice.length > 0) {',
          'if (false) {') }),
    },
    {
      name: '旧 R35 回退：UNAVAILABLE 无重试',
      expect: /\[R35\]/,
      mutate: (d) => ({ ...d,
        surface: d.surface.replaceAll(
          'if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {',
          'if (this.surfaceState === STATE_FAILED) {') }),
    },
    {
      name: '旧 R35 回退：唯一 C 丢 reloadToken',
      expect: /\[R35\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '        embeddedRecoveryHost: true,\n        reloadToken: this.pluginReloadToken,\n',
          '        embeddedRecoveryHost: true,\n') }),
    },
    {
      name: '旧 R36 回退：接口 WebUI 支不再复用常驻 C 列内接口 chrome',
      expect: /\[R36\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '        if (this.pluginInterfaceWebSurfaceActive()) {\n          this.pluginInterfaceSection()\n        }\n',
          '') }),
    },
    {
      name: '旧 R36 回退：SettingsPane 出现第二份 DesktopNativePluginSurface 宿主',
      expect: /\[(R36|HOST)\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '      DesktopNativePluginSurface({\n        launchUrl: this.desktopPluginSurfaceUrl, compact: this.settingsCompact,',
          '      DesktopNativePluginSurface({})\n      DesktopNativePluginSurface({\n        launchUrl: this.desktopPluginSurfaceUrl, compact: this.settingsCompact,') }),
    },
    {
      name: '旧 selector 隐藏坏：build 条件不再排除 embeddedSettingsHost',
      expect: /\[SELECTOR\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '&&\n        !this.embeddedSettingsHost) {',
          ') {') }),
    },
    {
      name: '旧 selector 隐藏坏：embeddedSettingsHost 默认改成 true',
      expect: /\[(SELECTOR|HOST)\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '@Prop embeddedSettingsHost: boolean = false;',
          '@Prop embeddedSettingsHost: boolean = true;') }),
    },
    {
      name: '旧非嵌入误加：其它 .ets 宿主也被传 embeddedRecoveryHost',
      expect: /\[HOST\]/,
      mutate: (d) => ({ ...d,
        otherEts: [...d.otherEts, {
          rel: 'entry/src/main/ets/view/OtherHost.ets',
          text: 'DesktopNativePluginSurface({ launchUrl: this.url, embeddedRecoveryHost: true })\n'
        }] }),
    },
    {
      name: '旧 hostcore 注入：client.js 写死 root padding',
      expect: /\[CLIENT\]/,
      mutate: (d) => ({ ...d,
        client: d.client.replace(
          '.dshmNativeSurface_root{position:fixed;inset:0;z-index:80;box-sizing:border-box;',
          '.dshmNativeSurface_root{position:fixed;inset:0;z-index:80;padding:0 24px 24px;box-sizing:border-box;') }),
    }
  ];

  let bad = 0;
  for (const arm of arms) {
    let mutated;
    try {
      mutated = arm.mutate({ ...data });
    } catch (e) {
      console.log(`  FAIL 自检：${arm.name}（${e.message}）`);
      bad += 1;
      continue;
    }
    const changed = mutated.surface !== data.surface ||
      mutated.pane !== data.pane ||
      mutated.mirror !== data.mirror ||
      mutated.client !== data.client ||
      mutated.otherEts !== data.otherEts;
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  if (process.argv.includes('--self-test')) {
    const base = judge(data);
    if (base.length > 0) {
      for (const fail of base) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL embedded-c-padding-r39：${base.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL embedded-c-padding-r39：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      console.log('PASS R39-3 嵌入式 C 正文内边距（左右 24vp·紧凑 16vp + 底部 24vp + 非嵌入 0 + notice 与镜像不重复 + R35/R36/selector 保留 + hostcore 零改动）');
    }
  }
}