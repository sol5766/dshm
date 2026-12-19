#!/usr/bin/env node
/**
 * 第 23 轮任务 3 门禁：phone 工作区回退目录弹层（R22 visual audit #2 / #3 / #8）。
 *
 * 【钉什么】
 *   FALLBACK-BG     亮/暗表面层级与对比度：保留 R21-5 语义表面（BG 4 / BG_SECONDARY 3）与
 *                   反色主按钮；卡片/目录行/上一级/新建/取消补 SemanticColor.DIVIDER 描边；
 *                   根 chip 选中态不再仅靠 #4176E6 文字（亮档 4.24:1 < AA），改为高对比
 *                   sys.color.font_primary + 2vp 品牌描边（app.color.desktop_state_business_primary）
 *                   + 加粗（非颜色通道）+ accessibilitySelected；不新增 phone 颜色资源。
 *   FALLBACK-MODAL  模态隔离：workspaceBrowserOverlay 打开时底层 Web / 启动页 / ERROR 重试
 *                   enabled(false)+focusable(false)+accessibilityLevel('no-hide-descendants')；
 *                   弹层根 hitTestBehavior(Default)+focusable/defaultFocus+onKeyEvent；
 *                   Tab/Shift+Tab 在弹层焦点 id 列表内循环、Escape 取消关闭（path null）、
 *                   关闭后恢复 Web 焦点；保留打开/选择/回传/错误播报语义。
 *   FALLBACK-LABEL  等宽两列按钮与根切换全部 labelStyle({ maxLines: 1, Ellipsis, min/maxFontSize,
 *                   MIN_FONT_SIZE_FIRST }) 自适应；保留 R21-5 主按钮配色。
 *
 * 用法：
 *   node tools/check-phone-fallback-r23.mjs
 *   node tools/check-phone-fallback-r23.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FILES = {
  web: 'phone/src/main/ets/pages/WebApp.ets',
  platformTokens: 'platform/src/main/ets/ui/Tokens.ets',
  phoneBaseColor: 'phone/src/main/resources/base/element/color.json',
  phoneDarkColor: 'phone/src/main/resources/dark/element/color.json',
  platformBaseColor: 'platform/src/main/resources/base/element/color.json',
  platformDarkColor: 'platform/src/main/resources/dark/element/color.json',
};

const EXPECTED_PHONE_COLORS = {
  base: {
    start_window_background: '#FFFFFF',
    desktop_state_warn_label: '#DD8629',
    desktop_state_business_primary: '#4176E6',
  },
  dark: {
    start_window_background: '#151517',
    desktop_state_warn_label: '#DD8629',
    desktop_state_business_primary: '#7AAAFF',
  },
};

/* R21-5 报告口径：HarmonyOS sys.color.font_primary 亮 #0F1115 / 暗 #F9FAFB。 */
const FONT_PRIMARY = { light: '#0F1115', dark: '#F9FAFB' };

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少文件：${rel}`);
  return readFileSync(abs, 'utf8');
}

function parseJson(rel) {
  return JSON.parse(read(rel));
}

function colorMap(parsed) {
  const out = new Map();
  const rows = parsed && Array.isArray(parsed.color) ? parsed.color : [];
  for (const row of rows) {
    if (row && typeof row.name === 'string') out.set(row.name, String(row.value || '').toUpperCase());
  }
  return out;
}

function load() {
  return {
    web: read(FILES.web),
    platformTokens: read(FILES.platformTokens),
    phoneBaseColor: colorMap(parseJson(FILES.phoneBaseColor)),
    phoneDarkColor: colorMap(parseJson(FILES.phoneDarkColor)),
    platformBaseColor: colorMap(parseJson(FILES.platformBaseColor)),
    platformDarkColor: colorMap(parseJson(FILES.platformDarkColor)),
  };
}

function extractBalanced(src, startMarker) {
  const at = src.indexOf(startMarker);
  if (at < 0) return '';
  const brace = src.indexOf('{', at + startMarker.length - 1);
  if (brace < 0) return '';
  let depth = 0;
  let quote = null;
  for (let i = brace; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); i = nl < 0 ? src.length : nl; continue; }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

function channelLinear(value) {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex) {
  const h = String(hex || '').replace('#', '');
  if (h.length !== 6) return NaN;
  const r = channelLinear(parseInt(h.slice(0, 2), 16));
  const g = channelLinear(parseInt(h.slice(2, 4), 16));
  const b = channelLinear(parseInt(h.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  if (Number.isNaN(la) || Number.isNaN(lb)) return 0;
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function expectColorMap(tag, need, map, expected, where) {
  const keys = [...map.keys()].sort();
  const wantKeys = Object.keys(expected).sort();
  need(tag, keys.length === wantKeys.length && keys.every((k, i) => k === wantKeys[i]),
    `${where} 颜色键集合漂移（实际 ${keys.join(',')}；期望 ${wantKeys.join(',')}）`);
  for (const [k, v] of Object.entries(expected)) {
    need(tag, map.get(k) === v, `${where} ${k} 期望 ${v}，实际 ${map.get(k) || '缺失'}`);
  }
}

function judge(data) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const { web } = data;

  /* ================= FALLBACK-BG：表面层级 / 对比度 / 选中态 ================= */
  const overlay = extractBalanced(web, '@Builder\n  WorkspaceBrowserOverlay()');
  need('FALLBACK-BG', overlay.length > 0, '未能切取 WorkspaceBrowserOverlay（锚点缺失）');

  const bgCount = (overlay.match(/SemanticColor\.BG\b/g) || []).length;
  const raisedCount = (overlay.match(/SemanticColor\.BG_SECONDARY\b/g) || []).length;
  need('FALLBACK-BG', bgCount === 4, `WorkspaceBrowserOverlay 中 SemanticColor.BG 应为 4 处，实际 ${bgCount}`);
  need('FALLBACK-BG', raisedCount === 3, `WorkspaceBrowserOverlay 中 SemanticColor.BG_SECONDARY 应为 3 处，实际 ${raisedCount}`);

  need('FALLBACK-BG', /static readonly DIVIDER: Resource = \$r\('app\.color\.platform_divider'\);/.test(data.platformTokens),
    'platform SemanticColor 缺 DIVIDER → platform_divider 映射');
  need('FALLBACK-BG', /static readonly BG: Resource = \$r\('app\.color\.platform_surface_1'\);/.test(data.platformTokens)
    && /static readonly BG_SECONDARY: Resource = \$r\('app\.color\.platform_surface_2'\);/.test(data.platformTokens),
    'platform SemanticColor 表面 token 映射缺失');

  expectColorMap('FALLBACK-BG', need, data.phoneBaseColor, EXPECTED_PHONE_COLORS.base, 'phone base color.json');
  expectColorMap('FALLBACK-BG', need, data.phoneDarkColor, EXPECTED_PHONE_COLORS.dark, 'phone dark color.json');
  need('FALLBACK-BG', data.platformBaseColor.get('platform_divider') === '#1A000000'
    && data.platformDarkColor.get('platform_divider') === '#1FFFFFFF',
    'platform_divider 亮/暗取值漂移（应 #1A000000 / #1FFFFFFF）');

  const cardOk = /\.padding\(Sp\.L\)\s*\.borderRadius\(Radius\.L\)\s*\.border\(\{ width: Border\.HAIRLINE, color: SemanticColor\.DIVIDER \}\)\s*\.backgroundColor\(SemanticColor\.BG_SECONDARY\)/.test(overlay);
  need('FALLBACK-BG', cardOk, '目录弹层卡片缺少 DIVIDER 描边（亮档白卡与白底融为一片）');

  const dirRowOk = /\.backgroundColor\(SemanticColor\.BG\)\s*\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)\s*\.accessibilityText\(name\)\s*\.border\(\{ width: Border\.HAIRLINE, color: SemanticColor\.DIVIDER \}\)/.test(overlay);
  need('FALLBACK-BG', dirRowOk, '目录行缺少 DIVIDER 描边或破坏 BG→accessibilityRole 锚点');

  const buttonHasBorder = (header) => {
    const at = overlay.indexOf(header);
    if (at < 0) return false;
    const slice = overlay.slice(at, at + 1500);
    return /\.border\(\{ width: Border\.HAIRLINE, color: SemanticColor\.DIVIDER \}\)/.test(slice);
  };
  for (const header of [
    "Button($r('app.string.desktop_webapp_up_one_level'))",
    "Button($r('app.string.desktop_webapp_new_folder'))",
    "Button($r('app.string.desktop_common_cancel'))",
  ]) {
    need('FALLBACK-BG', buttonHasBorder(header), `按钮缺 DIVIDER 描边：${header}`);
  }

  need('FALLBACK-BG', /\? SemanticColor\.BG : SemanticColor\.BG_SECONDARY\)/.test(overlay),
    '根 chip 表面 token 三元式漂移（应保留 ? SemanticColor.BG : SemanticColor.BG_SECONDARY）');
  need('FALLBACK-BG', /\.fontColor\(index === this\.workspaceBrowserRootIndex\s*\n\s*\? \$r\('sys\.color\.font_primary'\) : \$r\('sys\.color\.font_secondary'\)\)/.test(overlay),
    '根 chip 选中文字未改用 sys.color.font_primary（旧 #4176E6 on 白 4.24:1 低于 AA）');
  need('FALLBACK-BG', !/\.fontColor\(index === this\.workspaceBrowserRootIndex[\s\S]{0,160}?desktop_state_business_primary/.test(overlay),
    '根 chip 选中文字仍用 desktop_state_business_primary（亮档 AA 不达标）');
  need('FALLBACK-BG', /\.fontWeight\(index === this\.workspaceBrowserRootIndex \? FontWeight\.Bold : FontWeight\.Normal\)/.test(overlay),
    '根 chip 选中态缺加粗（仅靠颜色）');
  need('FALLBACK-BG', /width: index === this\.workspaceBrowserRootIndex \? 2 : Border\.HAIRLINE/.test(overlay)
    && /color: index === this\.workspaceBrowserRootIndex\s*\n\s*\? \$r\('app\.color\.desktop_state_business_primary'\) : SemanticColor\.DIVIDER/.test(overlay),
    '根 chip 选中态缺 2vp 品牌描边（非颜色/形状通道）');
  need('FALLBACK-BG', /\.accessibilitySelected\(index === this\.workspaceBrowserRootIndex\)/.test(overlay),
    '根 chip 缺 accessibilitySelected 选中语义');

  {
    const lightSurf1 = data.platformBaseColor.get('platform_surface_1');
    const lightSurf2 = data.platformBaseColor.get('platform_surface_2');
    const darkSurf1 = data.platformDarkColor.get('platform_surface_1');
    const darkSurf2 = data.platformDarkColor.get('platform_surface_2');
    const lightBrand = data.phoneBaseColor.get('desktop_state_business_primary');
    const darkBrand = data.phoneDarkColor.get('desktop_state_business_primary');
    need('FALLBACK-BG', contrast(FONT_PRIMARY.light, lightSurf1) >= 4.5
      && contrast(FONT_PRIMARY.light, lightSurf2) >= 4.5,
      `亮档 chip 选中文字对比度不足 AA（font_primary vs surface_1/2）`);
    need('FALLBACK-BG', contrast(FONT_PRIMARY.dark, darkSurf1) >= 4.5
      && contrast(FONT_PRIMARY.dark, darkSurf2) >= 4.5,
      `暗档 chip 选中文字对比度不足 AA（font_primary vs surface_1/2）`);
    need('FALLBACK-BG', contrast(lightBrand, lightSurf1) >= 3
      && contrast(darkBrand, darkSurf1) >= 3,
      `根 chip 选中描边对比度不足 3:1（亮 ${contrast(lightBrand, lightSurf1).toFixed(2)} / 暗 ${contrast(darkBrand, darkSurf1).toFixed(2)}）`);
  }

  const primaryRe = /Button\(\$r\('app\.string\.desktop_webapp_use_this_folder'\)\)([\s\S]*?)\.onClick\(\(\) => \{([\s\S]*?)\}\)(?:\.[A-Za-z0-9_]+\([^()]*\))*\s*\n\s*\}/;
  const primary = primaryRe.exec(overlay);
  need('FALLBACK-BG', primary !== null, '未找到“使用此文件夹”主按钮（锚点缺失）');
  if (primary) {
    need('FALLBACK-BG', /\.backgroundColor\(\$r\('sys\.color\.font_primary'\)\)/.test(primary[1])
      && /\.fontColor\(\$r\('app\.color\.start_window_background'\)\)/.test(primary[1]),
      'R21-5 反色主按钮底/字被破坏');
    need('FALLBACK-BG', /this\.closeWorkspaceBrowser\(\{ path: this\.workspaceBrowserPath, error: '' \}\);/.test(primary[2]),
      '主按钮确认回传 path 行为被改动');
  }

  /* ================= FALLBACK-MODAL：模态焦点/读屏隔离 ================= */
  const webAt = web.indexOf('        Web({');
  const webEnd = webAt >= 0 ? web.indexOf('.padding({ bottom: this.handheld ? WEB_BOTTOM_BREATH_VP : 0 })', webAt) : -1;
  const webRegion = webAt >= 0 && webEnd > webAt ? web.slice(webAt, webEnd) : '';
  need('FALLBACK-MODAL', webRegion.length > 0, '未能切取 Web 组件区域');
  need('FALLBACK-MODAL', webRegion.includes(".id('webAppWebView')"), 'Web 组件缺 id(webAppWebView)（关层后焦点恢复锚点）');
  need('FALLBACK-MODAL', webRegion.includes('.enabled(!this.workspaceBrowserOpen)'), 'Web 未在弹层打开时 enabled(false)');
  need('FALLBACK-MODAL', webRegion.includes('.focusable(!this.workspaceBrowserOpen)'), 'Web 未在弹层打开时 focusable(false)');
  need('FALLBACK-MODAL', webRegion.includes(".accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')"),
    'Web 未在弹层打开时移出读屏树（no-hide-descendants）');

  const bootAt = web.indexOf('if (this.phase === WebPhase.BOOTING');
  const scanAt = bootAt >= 0 ? web.indexOf('// ── Vision Kit', bootAt) : -1;
  const bootRegion = bootAt >= 0 && scanAt > bootAt ? web.slice(bootAt, scanAt) : '';
  need('FALLBACK-MODAL', bootRegion.includes('.enabled(!this.workspaceBrowserOpen)')
    && bootRegion.includes(".accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')"),
    '启动页未在弹层打开时隔离');

  const errorAt = web.indexOf('if (this.phase === WebPhase.ERROR)');
  const errorEnd = errorAt >= 0 ? web.indexOf('if (this.workspaceBrowserOpen)', errorAt) : -1;
  const errorRegion = errorAt >= 0 && errorEnd > errorAt ? web.slice(errorAt, errorEnd) : '';
  need('FALLBACK-MODAL', errorRegion.length > 0, '未能切取 ERROR 覆盖层');
  need('FALLBACK-MODAL', errorRegion.includes('.enabled(!this.workspaceBrowserOpen)')
    && errorRegion.includes(".accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')"),
    'ERROR 覆盖层未在弹层打开时禁焦/移出读屏树');
  need('FALLBACK-MODAL', /Button\(\$r\('app\.string\.desktop_web_error_retry'\)\)([\s\S]{0,240}?)\.onClick/.test(errorRegion)
    && /Button\(\$r\('app\.string\.desktop_web_error_retry'\)\)[\s\S]{0,240}?\.enabled\(!this\.workspaceBrowserOpen\)[\s\S]{0,160}?\.focusable\(!this\.workspaceBrowserOpen\)/.test(errorRegion),
    'ERROR 重试按钮未随弹层禁焦/禁用');

  const rootAnchor = overlay.lastIndexOf(".backgroundColor('#66000000')");
  const rootTail = rootAnchor >= 0 ? overlay.slice(rootAnchor) : '';
  need('FALLBACK-MODAL', rootTail.includes('.hitTestBehavior(HitTestMode.Default)'), '弹层根缺 hitTestBehavior(Default)');
  need('FALLBACK-MODAL', rootTail.includes('.focusable(true)') && rootTail.includes('.defaultFocus(true)'),
    '弹层根缺 focusable/defaultFocus 焦点入口');
  need('FALLBACK-MODAL', rootTail.includes('.onKeyEvent((event: KeyEvent): boolean => this.handleWorkspaceBrowserKey(event))'),
    '弹层根缺 onKeyEvent 键盘陷阱');
  need('FALLBACK-MODAL', rootTail.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)')
    && rootTail.includes(".accessibilityText($r('app.string.desktop_webapp_pick_workspace'))"),
    '弹层 DIALOG 角色/可读名称丢失');

  const keyHandler = extractBalanced(web, '  private handleWorkspaceBrowserKey(event: KeyEvent): boolean');
  need('FALLBACK-MODAL', keyHandler.length > 0, '未找到 handleWorkspaceBrowserKey');
  need('FALLBACK-MODAL', keyHandler.includes('KeyCode.KEYCODE_ESCAPE')
    && keyHandler.includes("this.closeWorkspaceBrowser({ path: null, error: '' });"),
    'Escape 未按取消语义关闭弹层（closeWorkspaceBrowser path:null）');
  need('FALLBACK-MODAL', keyHandler.includes('KeyCode.KEYCODE_TAB')
    && keyHandler.includes("event.getModifierKeyState?.(['Shift']) === true")
    && keyHandler.includes('this.workspaceBrowserFocusIds()')
    && keyHandler.includes('requestFocus(ids[next])')
    && keyHandler.includes('event.stopPropagation()'),
    'Tab / Shift+Tab 未在弹层内循环');
  need('FALLBACK-MODAL', keyHandler.includes('this.workspaceBrowserOpen') && keyHandler.includes('this.workspaceBrowserFocusKey'),
    '键盘处理未受弹层打开状态/焦点键约束');

  const focusIds = extractBalanced(web, '  private workspaceBrowserFocusIds(): string[]');
  need('FALLBACK-MODAL', focusIds.length > 0, '未找到 workspaceBrowserFocusIds');
  for (const token of [
    "'workspaceBrowserTitle'", '`workspaceBrowserRoot-${i}`', '`workspaceBrowserDir-${i}`',
    "'workspaceBrowserUp'", "'workspaceBrowserNewFolder'", "'workspaceBrowserCancel'", "'workspaceBrowserConfirm'",
  ]) {
    need('FALLBACK-MODAL', focusIds.includes(token), `焦点循环列表缺 ${token}`);
  }

  const focusControls = [
    ".id('workspaceBrowserTitle')",
    ".id('workspaceBrowserRoot-' + index)",
    ".id('workspaceBrowserDir-' + index)",
    ".id('workspaceBrowserUp')",
    ".id('workspaceBrowserNewFolder')",
    ".id('workspaceBrowserCancel')",
    ".id('workspaceBrowserConfirm')",
  ];
  for (const ctl of focusControls) {
    need('FALLBACK-MODAL', overlay.includes(ctl), `弹层控件缺焦点 id：${ctl}`);
  }
  const onFocusCount = (overlay.match(/\.onFocus\(\(\) => \{/g) || []).length;
  need('FALLBACK-MODAL', onFocusCount === 7, `弹层控件的 onFocus 焦点跟踪应为 7 处，实际 ${onFocusCount}`);

  const closeMethod = extractBalanced(web, '  private closeWorkspaceBrowser(result: WorkspaceBrowserPickResult): void');
  need('FALLBACK-MODAL', closeMethod.includes('this.restoreWorkspaceBrowserFocus();'), '关闭弹层后未触发焦点恢复');
  const restoreMethod = extractBalanced(web, '  private restoreWorkspaceBrowserFocus(): void');
  need('FALLBACK-MODAL', restoreMethod.includes("requestFocus('webAppWebView')")
    && restoreMethod.includes('if (this.workspaceBrowserOpen || this.cloudSyncOpen)'),
    '焦点恢复未回到 webAppWebView 或缺少其它浮层守卫');
  const backMethod = extractBalanced(web, '  private consumeNativeOverlayBack(): boolean');
  need('FALLBACK-MODAL', backMethod.includes('this.workspaceBrowserOpen')
    && backMethod.includes("this.closeWorkspaceBrowser({ path: null, error: '' });"),
    '返回键关闭工作区弹层的语义丢失');

  const reqMethod = extractBalanced(web, '  private async requestWorkspaceBrowser(ctx: common.Context): Promise<WorkspaceBrowserPickResult>');
  need('FALLBACK-MODAL', reqMethod.includes('this.workspaceBrowserOpen = true;')
    && reqMethod.includes("requestFocus('workspaceBrowserTitle')")
    && reqMethod.includes('this.workspaceBrowserList();')
    && reqMethod.includes('this.workspaceBrowserNote = note;'),
    '打开弹层/初始焦点/列表/错误提示播报语义丢失');
  need('FALLBACK-MODAL', overlay.includes("this.closeWorkspaceBrowser({ path: null, error: '' });")
    && overlay.includes("this.closeWorkspaceBrowser({ path: this.workspaceBrowserPath, error: '' });"),
    '取消/确认回传语义丢失');
  need('FALLBACK-MODAL', overlay.includes('this.workspaceBrowserNote.length > 0')
    && web.includes('onWorkspaceBrowserNoteChanged')
    && web.includes("announceForAccessibilityNotInterrupt"),
    '错误/提示 Text 展示或读屏播报丢失');

  /* ================= FALLBACK-LABEL：等宽两列/根 chip 单行自适应 ================= */
  const labelBlocks = [...overlay.matchAll(/\.labelStyle\(\{([\s\S]*?)\}\)/g)].map((m) => m[1]);
  need('FALLBACK-LABEL', labelBlocks.length === 5, `弹层 labelStyle 应为 5 处，实际 ${labelBlocks.length}`);
  for (const block of labelBlocks) {
    need('FALLBACK-LABEL', /maxLines:\s*1/.test(block), 'labelStyle 缺 maxLines: 1');
    need('FALLBACK-LABEL', /overflow:\s*TextOverflow\.Ellipsis/.test(block), 'labelStyle 缺 Ellipsis');
    need('FALLBACK-LABEL', /minFontSize:\s*Fs\./.test(block) && /maxFontSize:\s*Fs\./.test(block),
      'labelStyle 缺 minFontSize/maxFontSize 自适应');
    need('FALLBACK-LABEL', /heightAdaptivePolicy:\s*TextHeightAdaptivePolicy\.MIN_FONT_SIZE_FIRST/.test(block),
      'labelStyle 缺 MIN_FONT_SIZE_FIRST 高度自适应策略');
  }
  const labelHeaders = [
    'Button(root.label)',
    "Button($r('app.string.desktop_webapp_up_one_level'))",
    "Button($r('app.string.desktop_webapp_new_folder'))",
    "Button($r('app.string.desktop_common_cancel'))",
    "Button($r('app.string.desktop_webapp_use_this_folder'))",
  ];
  for (const header of labelHeaders) {
    const at = overlay.indexOf(header);
    const region = at >= 0 ? overlay.slice(at, at + 1400) : '';
    need('FALLBACK-LABEL', region.includes('.labelStyle({') && /maxLines:\s*1/.test(region),
      `按钮缺单行 labelStyle：${header}`);
  }
  {
    const at = overlay.indexOf("Button($r('app.string.desktop_webapp_use_this_folder'))");
    const region = at >= 0 ? overlay.slice(at, at + 1100) : '';
    const labelAt = region.indexOf('.labelStyle({');
    const bgAt = region.indexOf(".backgroundColor($r('sys.color.font_primary'))");
    const fgAt = region.indexOf(".fontColor($r('app.color.start_window_background'))");
    need('FALLBACK-LABEL', labelAt >= 0 && bgAt > labelAt && fgAt > bgAt,
      '主按钮 labelStyle 未放在 R21-5 反色底/字之前（保留主按钮配色）');
  }
  need('FALLBACK-LABEL', /\.maxLines\(1\)\s*\.textOverflow\(\{ overflow: TextOverflow\.Ellipsis \}\)/.test(overlay),
    '目录行文字 maxLines(1)/Ellipsis 丢失');

  return fails;
}

function selfTest(data) {
  const baseline = judge(data);
  if (baseline.length > 0) {
    console.error('FAIL 基线未通过，无法做自检：');
    for (const f of baseline) console.error('  ' + f);
    return 3;
  }
  const arms = [
    {
      name: '旧白卡：卡片去掉 DIVIDER 描边',
      expect: /\[FALLBACK-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "        .borderRadius(Radius.L)\n        .border({ width: Border.HAIRLINE, color: SemanticColor.DIVIDER })\n        .backgroundColor(SemanticColor.BG_SECONDARY)",
        "        .borderRadius(Radius.L)\n        .backgroundColor(SemanticColor.BG_SECONDARY)") }),
    },
    {
      name: '旧白行：目录行去掉 DIVIDER 描边',
      expect: /\[FALLBACK-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "                .accessibilityText(name)\n                .border({ width: Border.HAIRLINE, color: SemanticColor.DIVIDER })\n                .id('workspaceBrowserDir-' + index)",
        "                .accessibilityText(name)\n                .id('workspaceBrowserDir-' + index)") }),
    },
    {
      name: '旧低对比：根 chip 选中字退回 #4176E6 business_primary',
      expect: /\[FALLBACK-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        ".fontColor(index === this.workspaceBrowserRootIndex\n                  ? $r('sys.color.font_primary') : $r('sys.color.font_secondary'))",
        ".fontColor(index === this.workspaceBrowserRootIndex\n                  ? $r('app.color.desktop_state_business_primary') : $r('sys.color.font_secondary'))") }),
    },
    {
      name: '仅颜色选中：去掉根 chip 选中加粗',
      expect: /\[FALLBACK-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "                .fontWeight(index === this.workspaceBrowserRootIndex ? FontWeight.Bold : FontWeight.Normal)\n", '') }),
    },
    {
      name: '新增颜色资源：phone color.json 多出键',
      expect: /\[FALLBACK-BG\]/,
      mutate: (d) => ({ ...d, phoneBaseColor: new Map([...d.phoneBaseColor, ['new_surface', '#FFFFFF']]) }),
    },
    {
      name: '旧主按钮：删掉 R21-5 反色底/字',
      expect: /\[FALLBACK-BG\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "              .backgroundColor($r('sys.color.font_primary'))\n              .fontColor($r('app.color.start_window_background'))\n", '') }),
    },
    {
      name: '旧无模态隔离：Web 去掉 no-hide-descendants',
      expect: /\[FALLBACK-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "          .accessibilityLevel(this.workspaceBrowserOpen ? 'no-hide-descendants' : 'auto')\n", '') }),
    },
    {
      name: '旧无模态隔离：ERROR 重试去掉 enabled/focusable',
      expect: /\[FALLBACK-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "          Button($r('app.string.desktop_web_error_retry'))\n            .enabled(!this.workspaceBrowserOpen)\n            .focusable(!this.workspaceBrowserOpen)",
        "          Button($r('app.string.desktop_web_error_retry'))") }),
    },
    {
      name: '旧无键盘陷阱：弹层根去掉 onKeyEvent',
      expect: /\[FALLBACK-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "    .onKeyEvent((event: KeyEvent): boolean => this.handleWorkspaceBrowserKey(event))\n", '') }),
    },
    {
      name: '旧无 Escape：key handler 去掉 KEYCODE_ESCAPE 分支',
      expect: /\[FALLBACK-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace(
        "    if (key === KeyCode.KEYCODE_ESCAPE) {\n      event.stopPropagation();\n      this.closeWorkspaceBrowser({ path: null, error: '' });\n      return true;\n    }",
        "    if (key === -1) {\n      return false;\n    }") }),
    },
    {
      name: '旧无焦点恢复：closeWorkspaceBrowser 去掉 restore',
      expect: /\[FALLBACK-MODAL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace('    this.restoreWorkspaceBrowserFocus();\n', '') }),
    },
    {
      name: '旧无 maxLines：根按钮 labelStyle 缺失',
      expect: /\[FALLBACK-LABEL\]/,
      mutate: (d) => ({ ...d, web: d.web.replace('.labelStyle({', '.labelStyleOld({') }),
    },
    {
      name: '旧无自适应：heightAdaptivePolicy 改为 MAX_LINES_FIRST',
      expect: /\[FALLBACK-LABEL\]/,
      mutate: (d) => ({ ...d, web: d.web.replaceAll(
        'heightAdaptivePolicy: TextHeightAdaptivePolicy.MIN_FONT_SIZE_FIRST',
        'heightAdaptivePolicy: TextHeightAdaptivePolicy.MAX_LINES_FIRST') }),
    },
  ];

  let bad = 0;
  for (const arm of arms) {
    const fails = judge(arm.mutate(data));
    const red = fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符合预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const data = load();
if (process.argv.includes('--self-test')) {
  process.exitCode = selfTest(data);
} else {
  const fails = judge(data);
  if (fails.length > 0) {
    for (const f of fails) console.error('FAIL ' + f);
    process.exitCode = 1;
  } else {
    console.log('PASS phone fallback r23（表面描边/选中对比度/模态焦点隔离/按钮单行自适应）');
  }
}