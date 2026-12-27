#!/usr/bin/env node
/**
 * R32-2 门禁：设置导航行稳定 key 的 host 作用域（R30-2 回归审计 P3 #10）。
 *
 * 背景：R25-2 把导航行 key 定为 `desktopNavRowKey(id) = id`，解决了预检注册表到达时
 * （`id + '|' + domainIconSignature`）整行重建丢焦点 / 悬停的问题；但 key 只含分区 id，
 * 换宿主（本机 ↔ 远程 / 两个远程）且新旧宿主分区 id 重合时，ForEach 会复用旧 ListItem，
 * 旧宿主行的聚焦 / 悬停状态残留到新宿主同名行；同 id 分区在 native↔plugin 目录间迁移
 * 同样会命中同一个 id key。
 *
 * 受检契约（只锚定 SettingsPane.ets）：
 *   KEY    desktopNavRowKey = host 作用域 + 行类别 + 分区 id；host 作用域取自既有宿主字段
 *          `desktopPluginSurfaceUrl`（桌面设置即工作台 `dshHostLaunchUrl`）的确定性短哈希，
 *          不混入图标 / 注册表 / 插件清单 / 分区清单等同宿主可变内容（同 host 刷新保持稳定）。
 *   KIND   native↔plugin 同 id 行 key 不同（`desktopNavRowKind` 走 `pluginSectionIdOf`）。
 *   HOST   换宿主 / 拓扑代次：`desktopPluginSurfaceUrl` 的 @Watch 在 `onPluginSurfaceUrlChanged`
 *          清掉旧行悬停（hoveredNavId / hoveredChipId），并保留既有换宿主清理与重排锚点；
 *          rail / strip 两套 ForEach（原生 + 第三方目录）全部继续走 `desktopNavRowKey`。
 *   FOCUS  行本体焦点 / a11y / 图标槽原地切换锚点不变（defaultFocus / focusBox /
 *          accessibilitySelected / domainIconRegistered 分支）；不引入 enabled(false) 等冻结。
 *   MODEL  确定性模型：旧「仅 id key」换宿主复用同一 key（判红）；旧「id + 图标签名」同 host
 *          图标变化换 key（判红）；新 key 换宿主重建、同 host 图标变化稳定。
 *
 * `--self-test` 逐条把旧实现 / 回退变异注入源码，必须判红。不登记 gates.yml。
 * 用法：node tools/check-settings-nav-key-r32.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = 'entry/src/main/ets/view/SettingsPane.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  return { pane: read(SETTINGS) };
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

/** 与 SettingsPane.desktopNavHostScope 同一算法的 JS 参照实现（仅用于确定性模型断言）。 */
export function navHostScopeToken(raw) {
  if (raw.length === 0) return 'none';
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash ^ raw.charCodeAt(i)) >>> 0;
    hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
  }
  return 'h' + hash.toString(16) + '-' + raw.length;
}

/** 确定性模型：按不同 key 策略生成行 key，检验「换宿主必须重建 / 同宿主图标刷新不得重建」。 */
export function modelRowKey(mode, hostUrl, kind, id, iconSignature) {
  if (mode === 'new') {
    const scope = navHostScopeToken(hostUrl);
    return `${scope}\u0000${kind}\u0000${id}`;
  }
  if (mode === 'old-id') return id;
  if (mode === 'old-icon') return `${id}|${iconSignature}`;
  if (mode === 'old-const-host') return `none\u0000${kind}\u0000${id}`;
  throw new Error(`unknown model mode: ${mode}`);
}

/**
 * 模型口径：
 * · 换宿主（同 id 行）：key 必须变化 → 旧 ListItem 不复用；
 * · 同宿主图标 / 注册表刷新：key 必须不变 → 行不重建、焦点悬停保留；
 * · native↔plugin 同 id：key 必须变化 → 不跨目录复用错行。
 */
export function checkKeyModel() {
  const fails = [];
  const want = (ok, msg) => { if (!ok) fails.push(`[MODEL] ${msg}`); };
  const hostA = 'http://127.0.0.1:4517/?token=aaa';
  const hostB = 'http://192.168.1.20:4517/?token=bbb';
  const id = 'settings.general';
  // 新实现：三条不变式全部满足。
  want(modelRowKey('new', hostA, 'native', id, '0') !== modelRowKey('new', hostB, 'native', id, '0'),
    '新 key 换宿主未变化（会复用旧行）');
  want(modelRowKey('new', hostA, 'native', id, '0') === modelRowKey('new', hostA, 'native', id, '1'),
    '新 key 同宿主图标变化发生了重建');
  want(modelRowKey('new', hostA, 'native', id, '0') !== modelRowKey('new', hostA, 'plugin', id, '0'),
    '新 key native↔plugin 同 id 未区分');
  want(navHostScopeToken('') === 'none' && navHostScopeToken(hostA) !== navHostScopeToken(hostA + 'x'),
    'host 作用域令牌对空链接 / 不同链接不稳定');
  // 旧实现必须判红（记录口径，确保本门禁能识别旧缺陷）。
  want(modelRowKey('old-id', hostA, 'native', id, '0') === modelRowKey('old-id', hostB, 'native', id, '0'),
    '模型异常：旧仅 id key 本应跨宿主复用同一 key');
  want(modelRowKey('old-icon', hostA, 'native', id, '0') !== modelRowKey('old-icon', hostA, 'native', id, '1'),
    '模型异常：旧图标签名 key 本应同宿主图标变化时重建');
  return fails;
}

export function judge(data) {
  const pane = String(data?.pane ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };

  const keyFn = slice(pane, 'private desktopNavRowKey(id: string): string {', '\n  }');
  const scopeFn = slice(pane, 'private desktopNavHostScope(): string {', '\n  }');
  const kindFn = slice(pane, 'private desktopNavRowKind(id: string): string {', '\n  }');
  const urlFn = slice(pane, 'private onPluginSurfaceUrlChanged(): void {', '\n  private onCatalogChanged(): void {');
  const cellFn = slice(pane, 'private desktopNavCell(id: string, index: number) {', '\n  @Builder\n  tabBar()');

  // ── KEY：key = host 作用域 + 行类别 + id，且不依赖同宿主可变内容 ──────────────
  need('KEY', keyFn.length > 0 && keyFn.includes('this.desktopNavHostScope()') &&
    keyFn.includes('this.desktopNavRowKind(id)') && /\+\s*id;\s*\n\s*}\s*$/.test(keyFn) &&
    !/return\s+id\s*;/.test(keyFn),
    'desktopNavRowKey 仍只返回分区 id（缺 host 作用域 / 行类别）');
  need('KEY', !/domainIcon|iconSignature|domainRegistrations|domainIconReadyIds|pluginSectionsJson|this\.plugins|this\.sections|this\.hosts/.test(keyFn),
    'desktopNavRowKey 混入了同宿主可变数据（图标 / 注册表 / 清单变化会重建整行）');
  need('KEY', !/private\s+domainIconSignature\s*\(/.test(pane),
    'domainIconSignature 仍存在（行 key 会随预检注册表到达变化）');
  need('KEY',
    (pane.match(/ForEach\(this\.desktopNavRows\(\),/g) ?? []).length === 2 &&
    (pane.match(/this\.desktopNavRowKey\(id\)\)/g) ?? []).length === 2,
    'rail / strip（含第三方目录行）未全部改用 desktopNavRowKey 生成 ForEach key');
  need('KEY', pane.includes("@Prop @Watch('onPluginSurfaceUrlChanged') desktopPluginSurfaceUrl: string = '';"),
    'desktopPluginSurfaceUrl 的 @Watch 声明丢失（换宿主不会触发 key 作用域更新与清理）');

  // ── SCOPE：host 作用域来自既有宿主字段，确定性短哈希，空链接固定 'none' ───────
  need('SCOPE', scopeFn.length > 0 && scopeFn.includes('this.desktopPluginSurfaceUrl') &&
    scopeFn.includes('charCodeAt') && scopeFn.includes("return 'none';") &&
    !/domainIcon|domainRegistrations|domainIconReadyIds|pluginSectionsJson|this\.plugins|this\.sections|this\.hosts/.test(scopeFn),
    'desktopNavHostScope 未从既有宿主字段 desktopPluginSurfaceUrl 派生（或混入同宿主可变数据）');
  need('KIND', kindFn.length > 0 && kindFn.includes('this.pluginSectionIdOf(id)') &&
    kindFn.includes("'plugin'") && kindFn.includes("'native'"),
    'desktopNavRowKind 未按 pluginSectionIdOf 区分 native / plugin（native↔plugin 同 id 会复用错行）');

  // ── HOVER：换宿主清旧行悬停，并保留既有换宿主清理 / 重排锚点 ──────────────────
  need('HOVER', urlFn.length > 0 && urlFn.includes('this.hoveredNavId = \'\';') &&
    urlFn.includes('this.hoveredChipId = \'\';'),
    'onPluginSurfaceUrlChanged 未清掉旧宿主导航行 / 页签 chip 的悬停状态（换宿主残留旧 hover）');
  need('HOVER', urlFn.includes('this.domainGate.reset();') &&
    urlFn.includes('this.domainIconReadyIds = [];') &&
    urlFn.includes('this.cancelPluginSurfacePrewarm();') &&
    urlFn.includes('if (this.domainPaneAppeared) { this.scheduleDomainRegistryArm(); }') &&
    urlFn.includes('this.syncSharedSettingsProbePresence();'),
    'onPluginSurfaceUrlChanged 既有换宿主清理 / 预检重排 / 共享面在场同步锚点回退');

  // ── FOCUS：行本体焦点 / a11y / 图标槽原地切换不变 ─────────────────────────────
  const stripFn = slice(pane, 'private desktopNavStrip() {', '\n  @Builder\n  private desktopNavCell');
  need('FOCUS', cellFn.length > 0 &&
    cellFn.includes('if (this.domainIconRegistered(id)) {') &&
    cellFn.includes('.focusBox(outlineFocusBox())') &&
    (cellFn.match(/\.colorFilter\(\$r\('app\.color\.desktop_surface_label_primary'\)\)/g) ?? []).length === 2 &&
    cellFn.includes('this.section === id ? $r(\'app.color.desktop_settings_nav_selected\') :') &&
    cellFn.includes("this.hoveredNavId === id ? $r('app.color.desktop_surface_hover') : Color.Transparent") &&
    cellFn.includes('.accessibilitySelected(this.section === id).defaultFocus(this.section === id)') &&
    cellFn.includes(".key('desktopSettingsSection-' + id)") &&
    !cellFn.includes('.enabled('),
    'desktopNavCell 焦点环 / 图标色 / 选中优先于 hover / a11y 锚点被改动');
  need('FOCUS', stripFn.length > 0 && stripFn.includes('.scrollBar(BarState.Off)') &&
    !stripFn.includes('.scrollBar(BarState.On)'),
    '窄窗横向导航未隐藏滚动条（WebUI <768 .navList scrollbar-width:none）');

  // ── MODEL：旧策略判红、新策略不变式成立 ───────────────────────────────────────
  fails.push(...checkKeyModel());

  return fails;
}

function selfTest(data) {
  const keyReturn = "return this.desktopNavHostScope() + '\\u0000' + this.desktopNavRowKind(id) + '\\u0000' + id;";
  const arms = [
    {
      name: '旧仅 id key：desktopNavRowKey 退回 return id',
      expect: /\[KEY\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, keyReturn, 'return id;') }),
    },
    {
      name: '旧换 host 复用错行：host 作用域恒为 none（不读 desktopPluginSurfaceUrl）',
      expect: /\[SCOPE\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        'const raw: string = this.desktopPluginSurfaceUrl;',
        "const raw: string = '';") }),
    },
    {
      name: '旧同 host 图标变重建：行 key 混入图标就绪态',
      expect: /\[KEY\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, keyReturn,
        "return this.desktopNavHostScope() + '\\u0000' + id + '\\u0000' + this.domainIconReadyIds.length;") }),
    },
    {
      name: '旧同 host 注册表变重建：行 key 混入 domainRegistrations',
      expect: /\[KEY\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, keyReturn,
        "return this.desktopNavHostScope() + '\\u0000' + id + '\\u0000' + this.domainRegistrations.length;") }),
    },
    {
      name: '旧 native↔plugin 同 id 混用：行 key 去掉行类别',
      expect: /\[(KEY|KIND)\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, keyReturn,
        "return this.desktopNavHostScope() + '\\u0000' + id;") }),
    },
    {
      name: '旧换 host 不清悬停：onPluginSurfaceUrlChanged 丢掉 hoveredNavId 复位',
      expect: /\[HOVER\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        "    this.hoveredNavId = '';\n    this.hoveredChipId = '';\n", '') }),
    },
    {
      name: '旧焦点锚点回退：desktopNavCell 丢掉 defaultFocus',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane,
        '.accessibilitySelected(this.section === id).defaultFocus(this.section === id)',
        '.accessibilitySelected(this.section === id)') }),
    },
    {
      name: '旧内缩焦点环：desktopNavCell 回 desktopFocusBox',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, '.focusBox(outlineFocusBox())', '.focusBox(desktopFocusBox())') }),
    },
    {
      name: '旧图标色：desktopNavCell 图标去掉 label-primary colorFilter',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ pane: d.pane.replace("Image(this.sectionGlyph(id)).width(16).height(16).supportSvg2(true).draggable(false)\n            .colorFilter($r('app.color.desktop_surface_label_primary'))", "Image(this.sectionGlyph(id)).width(16).height(16).supportSvg2(true).draggable(false)") }),
    },
    {
      name: '旧窄窗滚条：desktopNavStrip 回 BarState.On',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ pane: replaceOnce(d.pane, '.edgeEffect(EdgeEffect.None).scrollBar(BarState.Off)', '.edgeEffect(EdgeEffect.None).scrollBar(BarState.On)') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    const mutated = arm.mutate(data);
    const changed = mutated.pane !== data.pane;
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
      console.error(`BASELINE FAIL settings-nav-key-r32：${base.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL settings-nav-key-r32：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      console.log('PASS R32-2 设置导航行稳定 key 的 host 作用域（换宿主重建 / 同 host 图标刷新稳定 / 行类别隔离 / 悬停清理）');
    }
  }
}