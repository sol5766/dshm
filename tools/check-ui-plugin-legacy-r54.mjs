#!/usr/bin/env node
/**
 * R54-2 门禁（R50-2 F11/F12/F13）：插件设置 Billing 选择器、插件接口 Web 分区 chips、
 * 旧版插件设置页卡片/输入样式对齐 WebUI，并锁旧回归。
 *
 * 受检文件（仅这 3 个）：
 *   billing entry/src/main/ets/desktop/DesktopPluginSettings.ets（F11）
 *   pane   entry/src/main/ets/view/SettingsPane.ets（F12）
 *   plugins entry/src/main/ets/view/SettingsPlugins.ets（F13）
 *
 * 标签：
 *   [BILLING]    Billing 选择器与同页 Provider 选择器同规格：h34 / padding12 / Radius.M(12) /
 *                0.5 desktop_hairline_l4 / bg-layer-3，hover 自绘 desktop_surface_hover；
 *                去 systemMaterial 覆盖与旧 Radius.S(r8) 孤例。
 *   [WEB-CHIP]   插件接口 Web 分区 chips 对齐 SettingsRoot `.navCell`：h40 / padding 9 16 9 12 /
 *                label 14/22/400；未选中透明底、hover desktop_surface_hover 薄纱；不再是 h32 /
 *                padding12 / r12 / 12 号字。
 *   [LEGACY-CARD] 旧插件页三张卡（插件行 / 安装块 / 豁免块）r20(Radius.XL) + desktop_surface_layer2 +
 *                0.5 desktop_hairline_l4；内边距 0 16、行内上下 12；不再用 sys.color.background_secondary 旧卡壳。
 *   [LEGACY-FIELD] 安装 / 豁免两个 TextInput 统一 h34 / Radius.M(12) / 0.5 l4 / bg-layer-3。
 *   [REGRESS]    功能 / 焦点 / 可访问性 / 关键 key / 选中逻辑不被本轮样式修改删掉。
 *
 * 只读源码断言 + `--self-test` 逐条注入旧行为变异臂必须判红。不登记 gates.yml。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  billing: 'entry/src/main/ets/desktop/DesktopPluginSettings.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  plugins: 'entry/src/main/ets/view/SettingsPlugins.ets',
};

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  const out = {};
  for (const [k, rel] of Object.entries(FILES)) out[k] = read(rel);
  return out;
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
  if (i < 0) throw new Error(`self-test 锚点未命中：${needle.slice(0, 60)}`);
  return text.slice(0, i) + replacement + text.slice(i + needle.length);
}

function count(text, needle) {
  let n = 0;
  let at = 0;
  for (;;) {
    const i = text.indexOf(needle, at);
    if (i < 0) return n;
    n += 1;
    at = i + needle.length;
  }
}

export function judge(d) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };

  const billing = String(d?.billing ?? '').replace(/\r\n/g, '\n');
  const pane = String(d?.pane ?? '').replace(/\r\n/g, '\n');
  const plugins = String(d?.plugins ?? '').replace(/\r\n/g, '\n');

  // ── F11 Billing 选择器 ──────────────────────────────────────────────────
  const billingBuilder = slice(billing, 'private Billing(capability: string', '\n  @Builder\n  private WebCard');
  // 结束锚点取按钮链之后的下一语句（R668 起按钮字号由 Fs.SECONDARY 改为 Fs.COMPACT，不锁尾部样式顺序）。
  const billingBtn = slice(billingBuilder, ".key('pluginSetting-' + capability + 'Billing')",
    "\n        if (desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) &&");
  need('BILLING', billing.includes('@State private billingHoverField: string = \'\';'),
    'Billing hover 状态字段 billingHoverField 未声明');
  need('BILLING', billing.includes('@State private billingFocusField: string = \'\';'),
    'Billing 焦点状态字段 billingFocusField 未声明');
  need('BILLING', /\.borderColor\(this\.billingFocusField === capability && this\.canEdit\(\) &&\s*!desktopPluginBillingLocked\(this\.document\(WEB_API_SETTINGS\), capability\) \?\s*\$r\('app\.color\.desktop_state_business_primary'\) : \$r\('app\.color\.desktop_hairline_l4'\)\)/.test(billingBtn),
    'Billing 选择器聚焦时必须保持 desktop_state_business_primary 焦点边框（失焦/锁定回落 hairline_l4）');
  need('BILLING', /\.onFocus\(\(\): void => \{\s*if \(this\.canEdit\(\) && !desktopPluginBillingLocked\(this\.document\(WEB_API_SETTINGS\), capability\)\) \{\s*this\.billingFocusField = capability;\s*\}\s*\}\)/.test(billingBtn),
    'Billing 选择器 onFocus 必须在可编辑且未锁定时写入 billingFocusField');
  need('BILLING', /\.onBlur\(\(\): void => \{\s*if \(this\.billingFocusField === capability\) \{ this\.billingFocusField = ''; \}\s*\}\)/.test(billingBtn),
    'Billing 选择器 onBlur 必须清空当前 capability 的 billingFocusField');
  need('BILLING', billingBtn.includes('.borderRadius(Radius.M)'),
    'Billing 选择器圆角必须为 Radius.M(12)，不得保留旧 Radius.S(r8) 孤例');
  need('BILLING', billingBtn.includes('.border({ width: DESKTOP_HAIRLINE_BORDER, color: $r(\'app.color.desktop_hairline_l4\') })'),
    'Billing 选择器必须有 0.5 desktop_hairline_l4 描边');
  need('BILLING', billingBtn.includes('.backgroundColor(this.billingHoverField === capability && this.canEdit() &&') &&
    billingBtn.includes('$r(\'app.color.desktop_surface_hover\') : $r(\'app.color.desktop_surface_layer3\')'),
    'Billing 选择器底色必须 bg-layer-3，hover 切 desktop_surface_hover 薄纱');
  need('BILLING', !billingBtn.includes('.systemMaterial(controlMaterial())'),
    'Billing 选择器必须移除 systemMaterial 覆盖');
  need('BILLING', !billingBtn.includes('.borderRadius(Radius.S)'),
    'Billing 选择器不得残留 Radius.S(r8) 圆角');
  need('BILLING', billingBtn.includes('.onHover((hovered: boolean): void => {'),
    'Billing 选择器必须自绘 hover（onHover 切 billingHoverField）');
  need('BILLING', billingBtn.includes('.hoverEffect(HoverEffect.None)'),
    'Billing 选择器 hover 走自绘薄纱，必须关闭系统灰底 HoverEffect.Auto');

  // ── F12 插件接口 Web 分区 chips ──────────────────────────────────────────
  const webToolbar = slice(pane, 'private pluginInterfaceWebToolbar() {', '\n  /**\n   * 第三方原版设置分区');
  need('WEB-CHIP', pane.includes('@State private hoveredWebSectionId: string = \'\';'),
    'Web 分区 chips hover 状态字段 hoveredWebSectionId 未声明');
  need('WEB-CHIP', webToolbar.includes('.height(40)'),
    'Web 分区 chip 高必须为 40（.navCell h40）');
  need('WEB-CHIP', webToolbar.includes('.padding({ top: 9, bottom: 9, left: 12, right: 16 })'),
    'Web 分区 chip padding 必须为 9 16 9 12（左 12 右 16）');
  need('WEB-CHIP', webToolbar.includes('.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)'),
    'Web 分区 chip 文字必须 14/22/400（.navCell label）');
  need('WEB-CHIP', webToolbar.includes('.backgroundColor(this.pluginInterfaceSectionSelection() === row.id ?') &&
    webToolbar.includes('$r(\'app.color.desktop_settings_nav_selected\') :') &&
    webToolbar.includes('(this.hoveredWebSectionId === row.id ? $r(\'app.color.desktop_surface_hover\') : Color.Transparent)'),
    'Web 分区 chip 选中底 nav_selected、未选中透明、hover 薄纱');
  need('WEB-CHIP', webToolbar.includes('.hoverEffect(HoverEffect.None)') &&
    webToolbar.includes('if (hovered) { this.hoveredWebSectionId = row.id; }'),
    'Web 分区 chip hover 走自绘薄纱（HoverEffect.None + onHover 切 hoveredWebSectionId）');
  const chipSlice = slice(webToolbar, 'ForEach(this.pluginSectionRows()', '}, (row: PluginSectionRow): string => row.id)');
  need('WEB-CHIP', !/\.height\(32\)/.test(chipSlice),
    'Web 分区 chip 不得残留旧 h32');
  need('WEB-CHIP', !chipSlice.includes('.fontSize(Fs.CAPTION)'),
    'Web 分区 chip 文字不得残留旧 12 号（Fs.CAPTION）');

  // ── F13 旧插件页卡片 ────────────────────────────────────────────────────
  need('LEGACY-CARD', count(plugins, '.borderRadius(Radius.XL)') >= 3,
    '三张旧卡圆角必须为 Radius.XL(20)（插件行 / 安装块 / 豁免块）');
  need('LEGACY-CARD', count(plugins, ".backgroundColor($r('app.color.desktop_surface_layer2'))") >= 3,
    '三张旧卡底色必须 desktop_surface_layer2（settings-card-fill）');
  need('LEGACY-CARD', count(plugins, '.border({ width: DESKTOP_HAIRLINE_BORDER, color: $r(\'app.color.desktop_hairline_l4\') })') >= 3,
    '三张旧卡必须有 0.5 desktop_hairline_l4 描边（settings-card-stroke）');
  need('LEGACY-CARD', !plugins.includes('sys.color.background_secondary'),
    '旧卡不得残留 sys.color.background_secondary 旧底色');
  need('LEGACY-CARD', !plugins.includes('.padding(Sp.M)'),
    '旧卡壳不得残留 padding(Sp.M) 旧内边距');

  // ── F13 旧插件页字段输入 ─────────────────────────────────────────────────
  const installInput = slice(plugins, "key('desktopSettingsInstallSpec')", '.onChange');
  const compatInput = slice(plugins, "key('desktopSettingsCompatInput')", '.onChange');
  need('LEGACY-FIELD', installInput.includes('.height(34)') && compatInput.includes('.height(34)'),
    '安装 / 豁免输入必须 h34');
  need('LEGACY-FIELD', installInput.includes('.borderRadius(Radius.M)') && compatInput.includes('.borderRadius(Radius.M)'),
    '安装 / 豁免输入圆角必须 Radius.M(12)');
  need('LEGACY-FIELD', installInput.includes(".backgroundColor($r('app.color.desktop_surface_layer3'))") &&
    compatInput.includes(".backgroundColor($r('app.color.desktop_surface_layer3'))"),
    '安装 / 豁免输入底色必须 bg-layer-3');
  need('LEGACY-FIELD', installInput.includes('.border({ width: DESKTOP_HAIRLINE_BORDER, color: $r(\'app.color.desktop_hairline_l4\') })') &&
    compatInput.includes('.border({ width: DESKTOP_HAIRLINE_BORDER, color: $r(\'app.color.desktop_hairline_l4\') })'),
    '安装 / 豁免输入必须有 0.5 l4 描边');

  // ── 旧回归：焦点 / 可访问性 / 关键 key / 选中逻辑 ──────────────────────────
  need('REGRESS', billing.includes("'pluginSetting-' + capability + 'Billing'") &&
    billing.includes('.focusBox(desktopFocusBox()).focusOnTouch(false)'),
    'Billing 按钮 key 与焦点环保留');
  need('REGRESS', webToolbar.includes(".key('desktopPluginWebSection-' + row.id)") &&
    webToolbar.includes('.accessibilitySelected(this.pluginInterfaceSectionSelection() === row.id)') &&
    webToolbar.includes('.accessibilityText(row.label.length > 0 ? row.label : row.id)'),
    'Web 分区 chip key / accessibilitySelected / accessibilityText 保留');
  need('REGRESS', plugins.includes("key('desktopSettingsInstallSpec')") &&
    plugins.includes("key('desktopSettingsCompatInput')") &&
    plugins.includes('desktopSettingsInstallMessage') &&
    plugins.includes('desktopSettingsCompatMessage'),
    '安装 / 豁免输入与结果消息 key 保留');
  need('REGRESS', count(plugins, 'focusBox(desktopFocusBox())') >= 3,
    '旧插件页按钮焦点环数量回退（提交 / 授予 / 撤销 ≥3）');
  need('REGRESS', billing.includes('desktopPluginBillingLocked') &&
    billingBuilder.includes('.enabled(this.canEdit() && !desktopPluginBillingLocked'),
    'Billing 禁用 / 锁定判定逻辑保留');
  need('REGRESS', webToolbar.includes('this.pluginInterfaceSectionId = row.id;'),
    'Web 分区 chip 选中切换逻辑保留');

  return fails;
}

function selfTest(data) {
  const baseFails = judge(data);
  if (baseFails.length > 0) {
    for (const f of baseFails) console.log('  FAIL 基线：' + f);
    return 3;
  }
  // Billing 按钮样式锚点（含新增的 borderColor 焦点边框，锚点随源码同步更新）。
  const BILLING_STYLE = ".height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)\n          .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })\n          .borderColor(this.billingFocusField === capability && this.canEdit() &&\n            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?\n            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4'))\n          .backgroundColor(this.billingHoverField === capability && this.canEdit() &&\n            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?\n            $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))";

  const arms = [
    {
      name: '旧 F11：Billing 圆角回退 Radius.S(r8)',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        BILLING_STYLE,
        BILLING_STYLE.replace('.borderRadius(Radius.M)', '.borderRadius(Radius.S)')) }),
    },
    {
      name: '旧 F11：Billing 回退 systemMaterial 覆盖',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        BILLING_STYLE,
        '.borderRadius(Radius.S)\n          .systemMaterial(controlMaterial())\n          .backgroundColor(this.billingHoverField') }),
    },
    {
      name: '旧 F11：Billing 去掉 l4 描边',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })\n          .borderColor(this.billingFocusField",
        '.borderColor(this.billingFocusField') }),
    },
    {
      name: '旧 F11：Billing 去掉 l4 描边且底色回退 background_secondary',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })\n          .borderColor(this.billingFocusField === capability && this.canEdit() &&\n            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?\n            $r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4'))\n          .backgroundColor(this.billingHoverField === capability && this.canEdit() &&\n            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?\n            $r('app.color.desktop_surface_hover') : $r('app.color.desktop_surface_layer3'))",
        ".backgroundColor(this.billingHoverField === capability && this.canEdit() &&\n            !desktopPluginBillingLocked(this.document(WEB_API_SETTINGS), capability) ?\n            $r('app.color.desktop_surface_hover') : $r('sys.color.background_secondary'))") }),
    },
    {
      name: '焦点态负例：Billing 焦点边框色失效（恒为 hairline_l4）',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        "$r('app.color.desktop_state_business_primary') : $r('app.color.desktop_hairline_l4'))",
        "$r('app.color.desktop_hairline_l4') : $r('app.color.desktop_hairline_l4'))") }),
    },
    {
      name: '焦点态负例：Billing onFocus 不再写入 billingFocusField',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        'this.billingFocusField = capability;',
        "this.billingFocusField = '';") }),
    },
    {
      name: '焦点态负例：Billing onBlur 不再清空 billingFocusField',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        "if (this.billingFocusField === capability) { this.billingFocusField = ''; }",
        'if (this.billingFocusField === capability) { this.billingFocusField = capability; }') }),
    },
    {
      name: '焦点态负例：Billing 焦点状态字段 billingFocusField 被删',
      expect: /\[BILLING\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        "@State private billingFocusField: string = '';",
        '@State private billingFocusFieldX: string = \'\';') }),
    },
    {
      name: '旧 F12：chip 高回退 h32',
      expect: /\[WEB-CHIP\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        '              .height(40)\n              .constraintSize({ minWidth: 64, maxWidth: 220 })',
        '              .height(32)\n              .constraintSize({ minWidth: 56, maxWidth: 200 })') }),
    },
    {
      name: '旧 F12：chip 文字回退 12 号 / 旧 padding',
      expect: /\[WEB-CHIP\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
                '.fontSize(Fs.SECONDARY).lineHeight(22).fontWeight(FontWeight.Normal)',
                '.fontSize(Fs.CAPTION)') }),
    },
    {
      name: '旧 F12：chip 去掉 hover 薄纱回退透明底',
      expect: /\[WEB-CHIP\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        "                $r('app.color.desktop_settings_nav_selected') :\n                (this.hoveredWebSectionId === row.id ? $r('app.color.desktop_surface_hover') : Color.Transparent))",
        "                $r('app.color.desktop_settings_nav_selected') : Color.Transparent)") }),
    },
    {
      name: '旧 F13：旧卡圆角回退 Radius.M + background_secondary',
      expect: /\[LEGACY-CARD\]/,
      mutate: (d) => ({ ...d, plugins: replaceOnce(d.plugins,
        '.padding({ top: 12, bottom: 12, left: 16, right: 16 })\n        .borderRadius(Radius.XL)',
        '.padding(Sp.M)\n        .borderRadius(Radius.M)') }),
    },
    {
      name: '旧 F13：旧卡底色回退 background_secondary 且去掉 l4 描边',
      expect: /\[LEGACY-CARD\]/,
      mutate: (d) => ({ ...d, plugins: replaceOnce(d.plugins,
        ".border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })\n        .backgroundColor($r('app.color.desktop_surface_layer2'))",
        ".backgroundColor($r('sys.color.background_secondary'))") }),
    },
    {
      name: '旧 F13：安装输入回退系统默认（去 h34/r12/layer3/l4）',
      expect: /\[LEGACY-FIELD\]/,
      mutate: (d) => ({ ...d, plugins: replaceOnce(d.plugins,
        "            // F13：字段输入 h34 / r12 / 0.5 l4 / bg-layer3（与官方 `.field` 同规格）。\n            .height(34).padding({ left: 12, right: 12 }).borderRadius(Radius.M)\n            .backgroundColor($r('app.color.desktop_surface_layer3'))\n            .border({ width: DESKTOP_HAIRLINE_BORDER, color: $r('app.color.desktop_hairline_l4') })",
        '') }),
    },
    {
      name: '回归：Billing 按钮 key 被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ ...d, billing: replaceOnce(d.billing,
        "'pluginSetting-' + capability + 'Billing'",
        "'pluginSetting-' + capability + 'BillingX'") }),
    },
    {
      name: '回归：chip 选中切换逻辑被删',
      expect: /\[REGRESS\]/,
      mutate: (d) => ({ ...d, pane: replaceOnce(d.pane,
        'this.pluginInterfaceSectionId = row.id;',
        'this.pluginInterfaceSectionId = \'\';') }),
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

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  if (process.argv.includes('--self-test')) {
    const base = judge(data);
    if (base.length > 0) {
      for (const fail of base) console.error('FAIL ' + fail);
      console.error(`BASELINE FAIL ui-plugin-legacy-r54：${base.length} 条`);
      process.exitCode = 1;
    } else {
      process.exitCode = selfTest(data);
    }
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL ui-plugin-legacy-r54：${fails.length} 条`);
      process.exitCode = 1;
    } else {
      console.log('PASS R54-2 Billing 选择器 / Web 分区 chips / 旧插件页卡片与输入样式对齐（F11/F12/F13）');
    }
  }
}
