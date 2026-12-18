#!/usr/bin/env node
/**
 * R33-4 门禁：嵌入式设置宿主隐藏 C 原生 selectorRow（R32-4 UI 1:1 审计 #1/#2 双级头安全小改）。
 *
 * 受检契约：
 *   PROP     DesktopNativePluginSurface 新增 @Prop embeddedSettingsHost: boolean = false（默认 false，
 *            不带 @Watch；文件内 embeddedSettingsHost 只出现 2 次：声明 + build 条件，无 JS/CSS 注入）。
 *   POS      新增 prop 位置在 onDomainRegistry 回调声明之后、onClose 之前（不破坏 R31-2 连续锚点）。
 *   BUILD    build() 的 selectorRow 门条件同时保留 overlay/inline/managerSlot 三个原否定并追加
 *            `&& !this.embeddedSettingsHost`；selectorRow 本体保留，this.selectorRow() 全文件恰好 1 处。
 *   EMBED    SettingsPane 常驻 C（pluginOriginalSection）与插件接口 WebUI 支各传
 *            `embeddedSettingsHost: true,`（位于 onDomainRegistry 回调块之后、onClose 之前），恰好 2 处；
 *            其它 .ets 调用点不得传（不传默认 false，其它宿主仍画 selectorRow）。
 *   MUTEX    保留 R31-2 零第三方门禁 + 常驻 C / 插件接口 WebUI 支单宿主互斥、pluginSectionActive 未被污染。
 *   ANCHOR   保留 R31-2 gate 依赖的连续三行锚点（shareOriginalWebStorage→sharedSettingsProbe→hiddenPollActive，
 *            sharedProbeRefresh→poolParked→onDomainRegistry）；C 的 presetSection / 焦点 / 显隐 / 探针锚点不变。
 *   CLIENT   hostcore/plugins/dshm-native-plugin-surface/lib/client.js 不出现 embeddedSettingsHost / selectorRow。
 *
 * 只读源码断言 + `--self-test` 变异体自检。不登记 gates.yml。
 * 用法：node tools/check-embedded-settings-chrome-r33.mjs [--self-test]
 * 退出码：0 通过；1 判红；3 自检变异体未判红或锚点未命中。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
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

  // ── PROP：声明与默认 false ──────────────────────────────────────────────────
  const propDecl = '@Prop embeddedSettingsHost: boolean = false;';
  const propAt = surface.indexOf(propDecl);
  need('PROP', propAt >= 0, 'DesktopNativePluginSurface 缺少 @Prop embeddedSettingsHost: boolean = false');
  need('PROP',
    !/@Prop\s+@Watch\([^)]*\)\s+embeddedSettingsHost/.test(surface) &&
    !/@Prop\s+embeddedSettingsHost:\s*boolean\s*=\s*true/.test(surface),
    'embeddedSettingsHost 默认值应为 false 且不应带 @Watch');
  const surfaceHits = (surface.match(/embeddedSettingsHost/g) ?? []).length;
  need('PROP', surfaceHits === 2,
    `DesktopNativePluginSurface 内 embeddedSettingsHost 应只出现 2 次（声明 + build 条件），实际 ${surfaceHits}（疑似新增 JS 代理 / 注入 / 额外分支）`);

  // ── POS：prop 位于 onDomainRegistry 回调之后、onClose 之前 ───────────────────
  const domainDeclAt = surface.indexOf('  onDomainRegistry: (rows: DesktopNativeDomainRegistrySlot[], available: boolean) => void =');
  const domainEndAt = domainDeclAt >= 0
    ? surface.indexOf('(_rows: DesktopNativeDomainRegistrySlot[], _available: boolean): void => {};', domainDeclAt)
    : -1;
  const onCloseDeclAt = surface.indexOf('  onClose: () => void = (): void => {};');
  need('POS',
    propAt >= 0 && domainDeclAt >= 0 && domainEndAt >= 0 && onCloseDeclAt >= 0 &&
    propAt > domainEndAt && propAt < onCloseDeclAt,
    'embeddedSettingsHost 声明位置必须在 onDomainRegistry 回调声明之后、onClose 之前（避免破坏 R31-2 连续锚点）');

  // ── BUILD：selectorRow 条件追加 !embeddedSettingsHost，selectorRow 本体保留 ──
  const buildAt = surface.indexOf('build() {');
  const buildText = buildAt >= 0 ? surface.slice(buildAt, buildAt + 700) : '';
  const chromeRe = /if \(!this\.overlayMode\(\) && !this\.inlineMode\(\) && !this\.managerSlotMode\(\) &&\s*!this\.embeddedSettingsHost\) \{\s*this\.selectorRow\(\)\s*Divider\(\)\.color\(\$r\('app\.color\.desktop_hairline_l2'\)\)\s*\}/;
  need('BUILD',
    buildText.length > 0 && chromeRe.test(buildText),
    'build() 的 chrome 条件必须在原 overlay/inline/managerSlot 否定后追加 && !this.embeddedSettingsHost 并包住 selectorRow + Divider');
  need('BUILD',
    (surface.match(/this\.selectorRow\(\)/g) ?? []).length === 1 &&
    surface.includes('private selectorRow() {') &&
    surface.includes('this.choose(row.id)'),
    'selectorRow() 本体或唯一调用点丢失（其它宿主应继续渲染既有 selectorRow）');

  // ── EMBED：SettingsPane 两处挂载点传 embeddedSettingsHost: true ─────────────
  const originalBuilder = slice(pane, 'private pluginOriginalSection() {', '\n  @Builder\n  private pluginInterfaceSection()');
  const interfaceBuilder = slice(pane, 'private pluginInterfaceSection() {', '\n  /**\n   * 插件分区');
  const webBranch = slice(interfaceBuilder, '} else if (this.pluginCompatible) {', '} else if (!this.nativePluginFieldsAvailable()) {');
  const paneEmbedHits = (pane.match(/embeddedSettingsHost:\s*true/g) ?? []).length;
  need('EMBED',
    paneEmbedHits === 2 &&
    (pane.match(/embeddedSettingsHost/g) ?? []).length === 2 &&
    (originalBuilder.match(/embeddedSettingsHost: true,/g) ?? []).length === 1 &&
    (interfaceBuilder.match(/embeddedSettingsHost: true,/g) ?? []).length === 1,
    `SettingsPane 必须仅在常驻 C 与插件接口 WebUI 支各传 1 次 embeddedSettingsHost: true（实际 ${paneEmbedHits} 处）`);
  need('EMBED',
    originalBuilder.includes('this.acceptSharedDomainRegistry(rows, available);\n        },\n        embeddedSettingsHost: true,\n        onClose:') &&
    webBranch.includes('this.acceptSharedDomainRegistry(rows, available);\n          },\n          embeddedSettingsHost: true,\n          onClose:') &&
    (interfaceBuilder.match(/embeddedSettingsHost: true,/g) ?? []).length === 1,
    'SettingsPane 的 embeddedSettingsHost: true 必须位于 onDomainRegistry 回调块之后、onClose 之前（常驻 C 与接口 WebUI 支）');
  need('EMBED',
    (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 2 &&
    (pane.match(/this\.pluginOriginalSection\(\)/g) ?? []).length === 1,
    'SettingsPane 必须保持恰好 2 处整页宿主挂载点与 1 处 pluginOriginalSection() 调用');
  const leaked = otherEts.filter((f) => /embeddedSettingsHost/.test(f.text)).map((f) => f.rel);
  need('EMBED', leaked.length === 0,
    `其它 .ets 宿主不得传 embeddedSettingsHost（会误隐藏非嵌入宿主的 selectorRow）：${leaked.join(', ')}`);

  // ── MUTEX：R31-2 零第三方门禁 + 单宿主互斥 + pluginSectionActive 口径 ────────
  need('MUTEX',
    originalBuilder.includes('if (!this.pluginPrewarmSuspended) {\n' +
      '    // R31-2：插件接口 WebUI 支激活时卸载常驻 C（与唯一整页宿主显式互斥；普通插件分区路径不变）。\n' +
      '    if (!this.pluginInterfaceWebSurfaceActive()) {') &&
    originalBuilder.includes('if (this.pluginCompatible) {'),
    '常驻 C 与插件接口 WebUI 支的 R31-2 单宿主互斥 / 零第三方门禁被破坏');
  need('MUTEX',
    interfaceBuilder.includes('} else if (this.pluginCompatible) {') &&
    !/}\s*else\s*\{\s*DesktopNativePluginSurface/.test(interfaceBuilder) &&
    webBranch.includes('DesktopNativePluginSurface({') &&
    !interfaceBuilder.includes('Visibility.None') &&
    !interfaceBuilder.includes('Visibility.Hidden') &&
    !interfaceBuilder.includes('.overlay(') &&
    !interfaceBuilder.includes('.enabled(false)'),
    '插件接口 WebUI 支的零第三方门禁 / 无隐藏预热约束被破坏');
  need('MUTEX',
    pane.includes('private pluginSectionActive(): boolean {\n    return this.pluginSectionIdOf(this.section).length > 0;\n  }'),
    'pluginSectionActive 口径被改动（仍必须仅识别 plugin-section:*）');

  // ── ANCHOR：R31-2 连续三行锚点 + C 既有行为锚点 ─────────────────────────────
  const anchorHidden = 'shareOriginalWebStorage: true,\n          sharedSettingsProbe: true,\n          hiddenPollActive: this.sharedSettingsProbeServing(),\n';
  const anchorProbeInterface = '          sharedProbeRefresh: this.sharedProbeRefreshToken,\n          poolParked: this.poolParkedNow(),\n          onDomainRegistry:';
  const anchorProbeOriginal = '        sharedProbeRefresh: this.sharedProbeRefreshToken,\n        poolParked: this.poolParkedNow(),\n        onDomainRegistry:';
  need('ANCHOR',
    pane.includes(anchorHidden) &&
    (pane.split(anchorProbeInterface).length - 1) === 1 &&
    (pane.split(anchorProbeOriginal).length - 1) === 1,
    'R31-2 gate 依赖的连续三行锚点（sharedSettingsProbe→hiddenPollActive / poolParked→onDomainRegistry）被破坏');
  need('ANCHOR',
    originalBuilder.includes('presetSection: this.pluginSectionIdOf(this.section),') &&
    originalBuilder.includes('hiddenProbeSurface: !this.pluginSectionActive(),') &&
    originalBuilder.includes('sharedSettingsProbe: true,') &&
    originalBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    originalBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    originalBuilder.includes('poolParked: this.poolParkedNow(),') &&
    originalBuilder.includes('.visibility(this.pluginSectionActive() ? Visibility.Visible : Visibility.None)') &&
    originalBuilder.includes('.hitTestBehavior(this.pluginSectionActive() ? HitTestMode.Default : HitTestMode.None)') &&
    originalBuilder.includes(".accessibilityLevel(this.pluginSectionActive() ? 'auto' : 'no-hide-descendants')") &&
    !originalBuilder.includes('onSections') &&
    !originalBuilder.includes('.key(') &&
    !originalBuilder.includes('.enabled(') &&
    !originalBuilder.includes('Visibility.Hidden'),
    '常驻 C 的 presetSection / 隐藏隔离 / 焦点 / a11y / 探针 / 无冻结锚点被改动');
  need('ANCHOR',
    interfaceBuilder.includes('sharedSettingsProbe: true,') &&
    interfaceBuilder.includes('hiddenPollActive: this.sharedSettingsProbeServing(),') &&
    interfaceBuilder.includes('sharedProbeRefresh: this.sharedProbeRefreshToken,') &&
    interfaceBuilder.includes('poolParked: this.poolParkedNow(),') &&
    interfaceBuilder.includes('this.acceptSharedDomainRegistry(rows, available);'),
    '插件接口 WebUI 支宿主共享探针 / 停放停表 / 域注册表回调锚点被改动');

  // ── CLIENT：hostcore 零改动（selectorRow 不在 DOM，禁止 CSS/JS 注入）──────────
  need('CLIENT',
    !client.includes('embeddedSettingsHost') && !client.includes('selectorRow'),
    'hostcore client.js 不得出现 embeddedSettingsHost / selectorRow（chrome 隐藏只在原生 build 分支）');

  return fails;
}

function selfTest(data) {
  const arms = [
    {
      name: '旧重复 selectorRow：build 条件不排除 embeddedSettingsHost',
      expect: /\[BUILD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '&&\n        !this.embeddedSettingsHost) {',
          ') {') }),
    },
    {
      name: '旧非嵌入宿主误隐藏：prop 默认改成 true',
      expect: /\[PROP\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          '@Prop embeddedSettingsHost: boolean = false;',
          '@Prop embeddedSettingsHost: boolean = true;') }),
    },
    {
      name: '旧非嵌入宿主误隐藏：chrome 条件丢掉原 mode 守卫只剩 !embeddedSettingsHost',
      expect: /\[BUILD\]/,
      mutate: (d) => ({ ...d,
        surface: replaceOnce(d.surface,
          'if (!this.overlayMode() && !this.inlineMode() && !this.managerSlotMode() &&\n        !this.embeddedSettingsHost) {',
          'if (!this.embeddedSettingsHost) {') }),
    },
    {
      name: '旧 prop 位置锚点：新增 prop 插到 onDomainRegistry 之前（poolParked 后）',
      expect: /\[POS\]/,
      mutate: (d) => {
        const block = '  /**\n' +
          '   * R33：嵌入原生设置壳（SettingsPane）时的宿主形态。\n' +
          '   * 原生 212 导航轨 / 设置 header 已承担分区导航与标题，本组件不再画自带的\n' +
          '   * selectorRow（原始插件设置标题 + 重新载入 + 分区 chips），避免重复 chrome；\n' +
          '   * 其它宿主保持默认 false，渲染路径不变。只影响 build() 的 chrome 分支。\n' +
          '   */\n' +
          '  @Prop embeddedSettingsHost: boolean = false;\n';
        return { ...d,
          surface: replaceOnce(
            replaceOnce(d.surface, block, ''),
            "  @Prop @Watch('poolParkChanged') poolParked: boolean = false;\n",
            "  @Prop @Watch('poolParkChanged') poolParked: boolean = false;\n" + block) };
      },
    },
    {
      name: '旧 prop 位置锚点：新增 prop 放到 onClose 之后',
      expect: /\[POS\]/,
      mutate: (d) => {
        const block = '  /**\n' +
          '   * R33：嵌入原生设置壳（SettingsPane）时的宿主形态。\n' +
          '   * 原生 212 导航轨 / 设置 header 已承担分区导航与标题，本组件不再画自带的\n' +
          '   * selectorRow（原始插件设置标题 + 重新载入 + 分区 chips），避免重复 chrome；\n' +
          '   * 其它宿主保持默认 false，渲染路径不变。只影响 build() 的 chrome 分支。\n' +
          '   */\n' +
          '  @Prop embeddedSettingsHost: boolean = false;\n';
        return { ...d,
          surface: replaceOnce(
            replaceOnce(d.surface, block, ''),
            '  onClose: () => void = (): void => {};\n',
            '  onClose: () => void = (): void => {};\n' + block) };
      },
    },
    {
      name: '旧常驻 C 不传 embeddedSettingsHost（重复 selectorRow 留在设置壳）',
      expect: /\[EMBED\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '        embeddedSettingsHost: true,\n        onClose:',
          '        onClose:') }),
    },
    {
      name: '旧插件接口 WebUI 支不传 embeddedSettingsHost（双级头残留）',
      expect: /\[EMBED\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '          embeddedSettingsHost: true,\n          onClose:',
          '          onClose:') }),
    },
    {
      name: '旧非设置宿主误传 true（其它 .ets 调用点被隐藏 selectorRow）',
      expect: /\[EMBED\]/,
      mutate: (d) => ({ ...d,
        otherEts: [...d.otherEts, {
          rel: 'entry/src/main/ets/view/OtherHost.ets',
          text: 'DesktopNativePluginSurface({ launchUrl: this.url, embeddedSettingsHost: true })\n'
        }] }),
    },
    {
      name: '旧 hostcore 注入：client.js 出现 selectorRow 隐藏脚本',
      expect: /\[CLIENT\]/,
      mutate: (d) => ({ ...d,
        client: d.client + '\n// hide selectorRow\n' }),
    },
    {
      name: '旧 R31-2 互斥破坏：常驻 C 不再按 pluginInterfaceWebSurfaceActive 卸载',
      expect: /\[MUTEX\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          'if (!this.pluginInterfaceWebSurfaceActive()) {\n    Stack() {',
          'if (true) {\n    Stack() {') }),
    },
    {
      name: '旧 R31-2 连续锚点破坏：poolParked→onDomainRegistry 之间插入行',
      expect: /\[ANCHOR\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '          sharedProbeRefresh: this.sharedProbeRefreshToken,\n          poolParked: this.poolParkedNow(),\n          onDomainRegistry:',
          '          sharedProbeRefresh: this.sharedProbeRefreshToken,\n          poolParked: this.poolParkedNow(),\n          // R33 插入注释\n          onDomainRegistry:') }),
    },
    {
      name: '旧行为锚点破坏：常驻 C 丢失 presetSection',
      expect: /\[ANCHOR\]/,
      mutate: (d) => ({ ...d,
        pane: replaceOnce(d.pane,
          '        presetSection: this.pluginSectionIdOf(this.section),\n',
          '') }),
    }
  ];

  let bad = 0;
  for (const arm of arms) {
    const mutated = arm.mutate(data);
    const changed = mutated.surface !== data.surface ||
      mutated.pane !== data.pane ||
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
      console.error(`BASELINE FAIL embedded-settings-chrome-r33：${base.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL embedded-settings-chrome-r33：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      console.log('PASS R33-4 嵌入式设置宿主隐藏 C 原生 selectorRow（两处嵌入传参 + prop 位置 + R31-2 互斥/连续锚点 + 其它宿主默认不变 + client.js 零改动）');
    }
  }
}