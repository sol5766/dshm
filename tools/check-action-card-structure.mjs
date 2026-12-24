#!/usr/bin/env node
/**
 * 门禁：动作卡折叠算法与 Page 卡 / 插件推荐卡内部结构 1:1（2026-12-16 任务 C）。
 *
 * 【真源】
 *   · 折叠：随包 WebUI `dsh-client-ui-action-cards/src/client/Card.tsx:37-60`
 *     （WIDE_GRAPHEME、FOLD_WIDTH=260、空白归一化、按字素累计宽度、首次超预算时
 *       slice(0,index).trimEnd() + '…'，未超预算不显示切换）；
 *   · 通用卡：`dsh-client-ui-action-cards/src/client/Card.module.css:1-7`；
 *   · Page 卡：`dsh-client-ui-creation-recommendations/src/client/Card.module.css:1-28` + `Card.tsx:187-219`；
 *   · 插件卡：`dsh-client-ui-plugin-recommendations/src/client/Card.module.css:1-16` + `Card.tsx:199-236`。
 *
 * 【钉什么】
 *   1) 运行时执行 `DesktopActionCardFold.ets` 的纯函数（Node 22 用 stripTypeScriptTypes，
 *      Node 20 用受控去类型回退），验证 260 宽预算、宽字计 2、省略号、空白折叠、trimEnd、字素簇；
 *   2) 静态断言原生不再使用旧的 `>100 字 / >2 行 + maxLines(2)` 判据，预览按源文本缓存，
 *      展开态返回完整原文；
 *   3) Page 卡：header 12/18 + heading gap 4、info 块（margin 12/20、padding 12、radius 12、
 *      bg-module-platform、13/22、段距 4）、controls/placement 上边线、locationLabel 12/19 secondary、
 *      textarea 描边 l4/圆角 12/内距 8-10、content 上 12 与标签、状态 12/19；
 *   4) 插件卡：header 两端对齐、body padding 20、details calc(100%+16) + hover wash、
 *      placeholder 骨架条、状态 12/19 + 上分隔、lookup 显示 lookupNote、footer 上 16 + padding 16 + 分隔；
 *   5) 不回退：动作卡外框 Radius.L + 0.5 l2 + layer1、标题 16/24/500、正文 13/22、body 12/20/20 ≥2 处。
 *
 * 退出码：0 通过；1 判红；3 自检有变异体没判红。
 *
 * 用法：
 *   node tools/check-action-card-structure.mjs
 *   node tools/check-action-card-structure.mjs --root <仓库根目录>
 *   node tools/check-action-card-structure.mjs --self-test
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeModule from 'node:module';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const FILES = {
  actionCard: 'entry/src/main/ets/desktop/DesktopActionCardPane.ets',
  fold: 'entry/src/main/ets/desktop/DesktopActionCardFold.ets',
  stringsBase: 'entry/src/main/resources/base/element/string.json',
  stringsEn: 'entry/src/main/resources/en_US/element/string.json',
};

/** 去掉受控 TS 文件里的类型标注，供 Node 20 执行（Node 22+ 直接用 stripTypeScriptTypes）。 */
function stripTypes(source) {
  let code;
  if (typeof nodeModule.stripTypeScriptTypes === 'function') {
    code = nodeModule.stripTypeScriptTypes(source);
  } else {
    code = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const type = '(?:string\\[\\]|number\\[\\]|string\\s*\\|\\s*undefined|string|number|boolean)';
    code = code.replace(new RegExp(`(\\)\\s*):\\s*${type}(\\s*\\{)`, 'g'), '$1$2');
    code = code.replace(new RegExp(`([A-Za-z_$][\\w$]*)(\\s*):\\s*${type}(?=\\s*[,)])`, 'g'), '$1');
    code = code.replace(new RegExp(`([A-Za-z_$][\\w$]*)(\\s*):\\s*${type}(\\s*=)`, 'g'), '$1$3');
  }
  return code.replace(/^\s*export\s+/gm, '');
}

function loadFold(source) {
  const js = stripTypes(source);
  const factory = new Function(js + '\nreturn { ACTION_CARD_FOLD_WIDTH, desktopGraphemes, desktopFoldPreview };');
  return factory();
}

function brief(value) {
  if (value === undefined) return 'undefined';
  const s = String(value);
  return s.length > 24 ? `${s.slice(0, 12)}…(${s.length})` : JSON.stringify(s);
}

/** 运行时校验折叠算法（输入/输出与 WebUI Card.tsx:48-60 等价）。 */
function judgeFoldSource(source) {
  const problems = [];
  if (source.trim().length === 0) {
    problems.push(`✗ 缺少受检文件：${FILES.fold}`);
    return problems;
  }
  let api;
  try {
    api = loadFold(source);
  } catch (error) {
    problems.push(`✗ 折叠算法无法加载：${error && error.message ? error.message : error}`);
    return problems;
  }
  if (api.ACTION_CARD_FOLD_WIDTH !== 260) {
    problems.push(`✗ 折叠预算 ACTION_CARD_FOLD_WIDTH 应为 260（WebUI Card.tsx:40 FOLD_WIDTH），实得 ${api.ACTION_CARD_FOLD_WIDTH}`);
  }
  const cases = [
    ['短文本不折叠', 'hello', undefined],
    ['260 拉丁恰在预算内', 'a'.repeat(260), undefined],
    ['261 拉丁截断', 'a'.repeat(261), 'a'.repeat(260) + '…'],
    ['单宽字跨界', 'a'.repeat(259) + '汉' + 'b', 'a'.repeat(259) + '…'],
    ['130 个 CJK 恰在预算内', '汉'.repeat(130), undefined],
    ['131 个 CJK 截断', '汉'.repeat(131), '汉'.repeat(130) + '…'],
    ['全角标点计 2', '。'.repeat(131), '。'.repeat(130) + '…'],
    ['全角字母计 2', 'Ａ'.repeat(131), 'Ａ'.repeat(130) + '…'],
    ['半角片假名计 2', 'ｱ'.repeat(131), 'ｱ'.repeat(130) + '…'],
    ['谚文计 2', '한'.repeat(131), '한'.repeat(130) + '…'],
    ['空白折叠为单空格', 'a'.repeat(130) + '\n\n\t' + 'b'.repeat(140), 'a'.repeat(130) + ' ' + 'b'.repeat(129) + '…'],
    ['截断处尾部空白去除', 'a'.repeat(259) + ' ' + 'b'.repeat(10), 'a'.repeat(259) + '…'],
    ['emoji 按 1 计且不拆代理对', '😀'.repeat(261), '😀'.repeat(260) + '…'],
    ['组合字素簇按 1 计', 'e\u0301'.repeat(261), 'e\u0301'.repeat(260) + '…'],
    ['ZWJ 字素簇按 1 计', '👨‍👩‍👧'.repeat(261), '👨‍👩‍👧'.repeat(260) + '…'],
    ['首尾空白 trim 后计宽', '  ' + 'a'.repeat(261) + '  ', 'a'.repeat(260) + '…'],
  ];
  for (const [name, input, expected] of cases) {
    let got;
    try {
      got = api.desktopFoldPreview(input);
    } catch (error) {
      problems.push(`✗ 折叠预览「${name}」抛错：${error && error.message ? error.message : error}`);
      continue;
    }
    if (got !== expected) {
      problems.push(`✗ 折叠预览「${name}」不符：预期 ${brief(expected)}，实得 ${brief(got)}`);
    }
  }
  return problems;
}

/** 收集问题；空数组即绿。 */
function judge(texts) {
  const problems = [];
  const raw = texts.actionCard;
  if (raw.length === 0) {
    problems.push(`✗ 缺少受检文件：${FILES.actionCard}`);
    return problems;
  }
  const flat = raw.replace(/\r?\n\s*/g, ' ');

  // ---- 折叠算法接入（Card.tsx:48-60）----
  problems.push(...judgeFoldSource(texts.fold));
  if (!/import \{ desktopFoldPreview \} from '\.\/DesktopActionCardFold';/.test(raw)) {
    problems.push(`✗ ${FILES.actionCard}：未引入折叠算法 desktopFoldPreview（WebUI Card.tsx:48-60）`);
  }
  if (/text\.length > 100/.test(raw) || /text\.split\('\\n'\)\.length > 2/.test(raw)) {
    problems.push('✗ 动作卡仍保留旧的 `>100 字 / >2 行` 折叠判据（应改 260 宽预算）');
  }
  if (/\.maxLines\(/.test(raw)) {
    problems.push('✗ 动作卡折叠仍用 maxLines 截断（WebUI `.text` 无行数截断，预览串已自带省略号）');
  }
  const calls = (raw.match(/desktopFoldPreview\(/g) ?? []).length;
  const ensureSlice = raw.slice(raw.indexOf('private ensureFold('), raw.indexOf('private collapsedText('));
  const cachedCalls = (ensureSlice.match(/desktopFoldPreview\(/g) ?? []).length;
  if (calls !== 2 || cachedCalls !== 2) {
    problems.push(`✗ desktopFoldPreview 应只在 ensureFold 缓存方法里按 brief/content 各调用 1 次，实得总 ${calls} / 缓存内 ${cachedCalls}`);
  }
  if (!/private briefSource: string = '';/.test(raw) || !/private contentSource: string = '';/.test(raw) ||
    !/if \(this\.briefSource === text\) \{ return; \}/.test(raw) || !/if \(this\.contentSource === text\) \{ return; \}/.test(raw)) {
    problems.push('✗ 折叠预览缺源文本键缓存（性能：文本未变时不应重复扫描字素）');
  }
  if (!/private collapsedText\(text: string, prefilled: boolean\): string \{/.test(raw)) {
    problems.push('✗ 动作卡缺 collapsedText 折叠预览方法（折叠态显示预览串，未超预算显示原文）');
  }
  if (!/if \(this\.expanded\(prefilled\)\) \{\s*Text\(text\)\.width\('100%'\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(ACTION_TEXT_LINE\)\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)\s*\.margin\(\{ top: 8 \}\)/.test(flat)) {
    problems.push('✗ Folded 展开态分支未原样输出完整原文（13/22 secondary 上距 8，完整文本不改写）');
  }
  if (!/Text\(this\.collapsedText\(text, prefilled\)\)\.width\('100%'\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(ACTION_TEXT_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)\.margin\(\{ top: 8 \}\)/.test(flat)) {
    problems.push('✗ Folded 折叠态分支未显示预览串（13/22 secondary 上距 8，action-cards Card.module.css:4）');
  }
  if (!/this\.Folded\(this\.card\.brief\)/.test(flat) ||
    !/this\.Folded\(getString\(this\.card\.details, 'initialContent'\) \?\? '', true\)/.test(flat)) {
    problems.push('✗ 动作卡 summary / Page initialContent 未通过 Folded 渲染');
  }
  const foldSlice = raw.slice(raw.indexOf('private Folded('), raw.indexOf('private StatusLine('));
  if ((foldSlice.match(/\.margin\(\{ top: 8 \}\)/g) ?? []).length < 3) {
    problems.push('✗ Folded 两分支正文与切换按钮缺上距 8（Card.module.css:4-5 `.text`/`.toggle` margin-top 8）');
  }

  // ---- Page 卡 header / info / body（creation-recommendations Card.module.css:1-28）----
  if (!/Row\(\{ space: 4 \}\) \{\s*Text\(\$r\('app\.string\.desktop_action_page_title'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_HEADER_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(flat)) {
    problems.push('✗ Page header 标题未取 12/18 secondary（Card.module.css:1）或 heading gap 不是 4（:2）');
  }
  if (!/\.justifyContent\(FlexAlign\.SpaceBetween\)\.alignItems\(VerticalAlign\.Center\)\s*\.padding\(\{ top: 12, left: 20, right: 20, bottom: 0 \}\)/.test(flat)) {
    problems.push('✗ Page header 未两端对齐或内距不是 padding 12 20 0（Card.module.css:1）');
  }
  if (!/Text\(this\.pagePhaseText\(this\.card\.phase \?\? ''\)\)\.key\('desktopActionCardPhase'\)\.fontSize\(Fs\.CAPTION\)\s*\.lineHeight\(ACTION_HEADER_LINE\)\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/.test(flat)) {
    problems.push('✗ Page phase 未取 12/18 label-primary（Card.module.css:1,8）');
  }
  if (!/\.margin\(\{ top: 12, left: 20, right: 20 \}\)\.padding\(12\)\s*\.borderRadius\(Radius\.M\)\.backgroundColor\(\$r\('app\.color\.composer_selector_fill'\)\)/.test(flat)) {
    problems.push('✗ Page info 提示块未取 margin 12/20、padding 12、radius-md(12)、bg-module-platform（Card.module.css:4）');
  }
  if (!/Column\(\{ space: 4 \}\) \{\s*this\.InfoBody\(\)/.test(flat)) {
    problems.push('✗ Page info 正文段距不是 4 或未通过 InfoBody 渲染三段（Card.module.css:4-6 `.info p + p` margin-top 4）');
  }
  if (/Text\(\$r\('app\.string\.desktop_action_info_body'\)\)/.test(raw)) {
    problems.push('✗ Page info 仍把 desktop_action_info_body 整段塞进单个 Text（应拆三段、第 2 段加粗）');
  }
  if (!/interface DesktopActionInfoLine \{\s*text: ResourceStr;\s*strong: boolean;\s*\}/.test(flat)) {
    problems.push('✗ 缺 Page info 段落模型 DesktopActionInfoLine（text + strong）');
  }
  const infoLines = flat.slice(flat.indexOf('private infoLines()'), flat.indexOf('private InfoBody()'));
  for (const [token, label] of [
    ["const resource = $r('app.string.desktop_action_info_body');", '读取现有 desktop_action_info_body（不新增/拆资源）'],
    ['const copy = manager?.getStringSync(resource.id);', '按当前语言解析资源原文'],
    ['const lines: string[] = copy.split(/\\r?\\n/);', '按换行拆段（三段正文）'],
    ['if (lines.length === 3) {', '必须恰好三段'],
    ['text: text, strong: index === 1', '第 2 段（index 1）加粗'],
    ['return [{ text: resource, strong: false }];', '解析失败回退完整原文（不丢字）'],
  ]) {
    if (!infoLines.includes(token)) {
      problems.push(`✗ Page info 段落解析缺 ${label}：应为 ${token}`);
    }
  }
  const infoBody = flat.slice(flat.indexOf('private InfoBody()'), flat.indexOf('private LocationMenu()'));
  if (!/ForEach\(this\.infoLines\(\), \(line: DesktopActionInfoLine, index: number\): void => \{/.test(infoBody)) {
    problems.push('✗ Page info 未用 InfoBody 遍历 infoLines 渲染三段');
  }
  if (!/Text\(line\.text\)\.key\('desktopActionCardInfo-' \+ index\)\.width\('100%'\)\.fontSize\(Fs\.COMPACT\)\s*\.lineHeight\(ACTION_TEXT_LINE\)\s*\.fontWeight\(line\.strong \? FontWeight\.Medium : FontWeight\.Normal\)\s*\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/.test(infoBody)) {
    problems.push('✗ Page info 段落未取 13/22 primary 且第 2 段 FontWeight.Medium（Card.module.css:4-7 `.info strong` 500）');
  }
  if (!/manager\?\.getStringSync\(resource\.id\)/.test(infoLines)) {
    problems.push('✗ Page info 未使用 resourceManager.getStringSync 保留完整原文字符串');
  }
  for (const [key, rel] of [['stringsBase', FILES.stringsBase], ['stringsEn', FILES.stringsEn]]) {
    const source = texts[key] ?? '';
    if (source.trim().length === 0) {
      problems.push(`✗ 缺少受检资源：${rel}`);
      continue;
    }
    let value;
    try {
      const parsed = JSON.parse(source);
      const rows = Array.isArray(parsed.string) ? parsed.string : [];
      const row = rows.find((item) => item && item.name === 'desktop_action_info_body');
      value = row && typeof row.value === 'string' ? row.value : undefined;
    } catch (error) {
      problems.push(`✗ 资源不是合法 JSON：${rel}（${error && error.message ? error.message : error}）`);
      continue;
    }
    if (typeof value !== 'string') {
      problems.push(`✗ 资源 ${rel} 缺 desktop_action_info_body`);
      continue;
    }
    const lines = value.split(/\r?\n/);
    if (lines.length !== 3 || lines.some((line) => line.trim().length === 0)) {
      problems.push(`✗ 资源 ${rel} 的 desktop_action_info_body 应为三段非空文本（实得 ${lines.length} 段）`);
    }
  }
  if (!/desktop_action_info_undo'\)\)\.width\('100%'\)\.fontSize\(Fs\.COMPACT\)\.lineHeight\(ACTION_TEXT_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_primary'\)\)/.test(flat)) {
    problems.push('✗ Page info 的 sourceRetained 段未取 13/22（Card.module.css:4）');
  }
  if (/workspace_selection/.test(raw)) {
    problems.push('✗ 动作卡仍使用 workspace_selection（Page info 应为 bg-module-platform = composer_selector_fill）');
  }
  if (!/Text\(\$r\('app\.string\.desktop_action_prefill'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(flat)) {
    problems.push('✗ Page contentLabel 未取 12/19 secondary（Card.module.css:11）');
  }
  const pageSlice = flat.slice(flat.indexOf('private Page()'), flat.indexOf('private Plugin()'));
  if (!/desktop_action_prefill[\s\S]{0,420}\.margin\(\{ top: 12 \}\)/.test(pageSlice)) {
    problems.push('✗ Page content 块缺上距 12（Card.module.css:10 `.content` margin-top:12）');
  }
  if (!/\.width\('100%'\)\.alignItems\(HorizontalAlign\.Start\)\s*\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 16 \}\)\s*\.border\(this\.topRule\(\)\)/.test(pageSlice)) {
    problems.push('✗ Page controls 缺上 16 + padding-top 16 + border-l1 上边线（Card.module.css:17）');
  }
  if (!/\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 12 \}\)\s*\.border\(this\.topRule\(\)\)/.test(pageSlice)) {
    problems.push('✗ Page placement 缺上 16 + padding-top 12 + border-l1 上边线（Card.module.css:12）');
  }
  if (!/private topRule\(\): BorderOptions \{\s*return \{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l1'\) \};\s*\}/.test(flat)) {
    problems.push('✗ topRule 未返回 0.5px border-l1 上边线（Card.module.css:12,13,17）');
  }
  if (!/Text\(\$r\('app\.string\.desktop_action_add_to'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(pageSlice)) {
    problems.push('✗ Page locationLabel（添加到）未取 12/19 secondary（Card.module.css:20）');
  }
  if (!/Text\(\$r\('app\.string\.desktop_action_where'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(pageSlice)) {
    problems.push('✗ Page customLabel（你希望放在哪里）未取 12/19 secondary（Card.module.css:20）');
  }
  if (!/Row\(\{ space: 8 \}\) \{\s*Text\(this\.placeText\(this\.location\(\)\)\)\.fontSize\(Fs\.COMPACT\)/.test(pageSlice)) {
    problems.push('✗ Page locationButton 缺 gap 8（Card.module.css:21）');
  }
  if (!/Text\(\$r\('app\.string\.desktop_action_added_to'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(pageSlice) ||
    !/Text\(this\.addedTargetText\(\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(pageSlice)) {
    problems.push('✗ Page placement 说明未取 12/19 secondary（Card.module.css:13）');
  }
  if (!/Column\(\{ space: 6 \}\)/.test(pageSlice)) {
    problems.push('✗ Page customLocation 缺 gap 6（Card.module.css:25）');
  }
  const taStart = pageSlice.indexOf('TextArea({ text: this.customLocation()');
  const taEnd = pageSlice.indexOf('.onChange(', taStart);
  const textarea = taStart >= 0 && taEnd > taStart ? pageSlice.slice(taStart, taEnd) : '';
  for (const [token, label] of [
    [".width('100%').height(72)", 'width 100% / min-height 72'],
    ['.fontSize(Fs.COMPACT).lineHeight(ACTION_TEXT_LINE)', '13/22'],
    ['.fontColor($r(\'sys.color.font_primary\'))', 'label-primary 文字色'],
    ['.placeholderColor($r(\'sys.color.font_secondary\'))', 'label-secondary placeholder'],
    ['.padding({ left: 10, right: 10, top: 8, bottom: 8 })', 'padding 8 10'],
    ['.border({ width: 0.5, color: $r(\'app.color.desktop_hairline_l4\') })', '0.5 border-l4'],
    ['.borderRadius(Radius.M)', 'radius-md(12)'],
    ['.backgroundColor($r(\'app.color.desktop_surface_layer1\'))', 'bg-layer-1'],
  ]) {
    if (!textarea.includes(token)) {
      problems.push(`✗ Page textarea 缺 ${label}（Card.module.css:26）：应为 ${token}`);
    }
  }
  const statusSlice = flat.slice(flat.indexOf('private StatusLine('), flat.indexOf('private PluginStatus('));
  if (!/fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)/.test(statusSlice) ||
    !/fontColor\(\$r\('sys\.color\.font_secondary'\)\)/.test(statusSlice) || !/\.margin\(\{ top: 12 \}\)/.test(statusSlice)) {
    problems.push('✗ 通用/Page `.status` 未取 12/19 secondary + 上 12（Card.module.css:6,16）');
  }

  // ---- 插件推荐卡（plugin-recommendations Card.module.css:1-16）----
  const pluginSlice = flat.slice(flat.indexOf('private Plugin()'), flat.indexOf('private Action('));
  if (!/Row\(\) \{\s*Text\(\$r\('app\.string\.desktop_action_recommended'\)\)/.test(pluginSlice) ||
    !/justifyContent\(FlexAlign\.SpaceBetween\)\s*\.padding\(\{ left: 20, right: 20, top: 10, bottom: 10 \}\)/.test(pluginSlice)) {
    problems.push('✗ 插件卡 header 未两端对齐（justify-content: space-between）或内距 10/20 或 12/18 secondary（Card.module.css:1）');
  }
  if (!/\.width\('100%'\)\.padding\(20\)\.alignItems\(HorizontalAlign\.Start\)/.test(pluginSlice)) {
    problems.push('✗ 插件卡 body 内距未取 padding 20（plugin-recommendations Card.module.css:3）；原生效的 top 12 应移除');
  }
  const detailsStart = pluginSlice.indexOf('desktopActionCardPluginDetails');
  const detailsEnd = pluginSlice.indexOf('.hoverEffect(', detailsStart);
  const details = detailsStart >= 0 && detailsEnd > detailsStart ? pluginSlice.slice(detailsStart, detailsEnd) : '';
  for (const [token, label] of [
    [".width('calc(100% + 16vp)')", 'width calc(100% + 16px)'],
    ['.padding(8)', 'padding 8'],
    ['.margin({ left: -8, right: -8 })', 'margin -8'],
    ['.borderRadius(Radius.S)', 'radius-sm(8)'],
    ["this.detailsHovered || this.detailsFocused ? $r('app.color.desktop_surface_hover') : Color.Transparent", 'hover/focus interactive-bg-hover'],
    ['.overlay(this.DetailsFocusRing())', 'focus-visible 2px inset ring overlay'],
    ['.onHover((active: boolean): void => { this.detailsHovered = active; })', 'hover 状态'],
    ['.onFocus((): void => { this.detailsFocused = true; })', 'focus 状态'],
    ['.onBlur((): void => { this.detailsFocused = false; })', 'blur 状态'],
    ['.focusOnTouch(false)', '仅键盘 focus-visible（点击不亮 ring）'],
  ]) {
    if (!details.includes(token)) {
      problems.push(`✗ 插件卡 details 按钮缺 ${label}（plugin-recommendations Card.module.css:4-5）：应为 ${token}`);
    }
  }
  if (!/@State private detailsFocused: boolean = false;/.test(raw)) {
    problems.push('✗ 插件卡缺 detailsFocused 焦点状态（`:focus-visible` 2px ring 需布尔状态）');
  }
  if (!/\.focusOnTouch\(false\)\.hoverEffect\(HoverEffect\.None\)/.test(pluginSlice)) {
    problems.push('✗ 插件卡 details 按钮缺 focusOnTouch(false) + 系统高亮关闭（HoverEffect.None）');
  }
  const focusRing = flat.slice(flat.indexOf('private DetailsFocusRing()'), flat.indexOf('private Summary()'));
  if (!/if \(this\.detailsFocused\) \{\s*Row\(\)\.width\('100%'\)\.height\('100%'\)\.borderRadius\(Radius\.S\)\s*\.border\(\{ width: 2, color: \$r\('app\.color\.desktop_state_business_primary'\) \}\)\s*\.hitTestBehavior\(HitTestMode\.None\)\.accessibilityLevel\('no'\)/.test(focusRing)) {
    problems.push('✗ 插件卡 details focus-visible 未画 2px inset desktop_state_business_primary ring（Card.module.css:6）');
  }
  if (!/Row\(\)\.width\('50%'\)\.height\(10\)\.borderRadius\(Radius\.XS\)\.backgroundColor\(\$r\('app\.color\.desktop_hairline_l1'\)\)/.test(pluginSlice)) {
    problems.push('✗ 插件卡加载态未用 50% 宽骨架条 / radius-xs（Card.module.css:9 `.placeholder`）');
  }
  const pluginStatus = flat.slice(flat.indexOf('private PluginStatus('), flat.indexOf('private LocationMenu('));
  if (!/fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)/.test(pluginStatus) ||
    !/\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 12 \}\)\s*\.border\(this\.topRule\(\)\)/.test(pluginStatus)) {
    problems.push('✗ 插件卡状态未取 12/19 secondary + 上 16 + padding-top 12 + border-l1 上分隔（Card.module.css:13）');
  }
  if (!pluginSlice.includes('this.PluginStatus(this.lookupNote)') || pluginSlice.includes('Text(this.lookup')) {
    problems.push('✗ 插件卡 lookup 失败态未渲染 lookupNote（禁止直接渲染内部状态串 this.lookup）');
  }
  if (!/\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 16 \}\)\s*\.border\(\{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/.test(pluginSlice)) {
    problems.push('✗ 插件卡 footer 缺上 16 + padding-top 16 + border-l1 上分隔（Card.module.css:10）');
  }
  if (!/Text\(\$r\('app\.string\.desktop_action_scope'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_HEADER_LINE\)/.test(pluginSlice)) {
    problems.push('✗ 插件卡 footer scope 未取 12/18 secondary（Card.module.css:11）');
  }

  // ---- LocationMenu 视口约束（creation-recommendations Card.module.css:23）----
  if (!/import \{ window \} from '@kit\.ArkUI';/.test(raw)) {
    problems.push("✗ 缺 `import { window } from '@kit.ArkUI';`（LocationMenu maxWidth 需读窗口视口）");
  }
  const menuSlice = flat.slice(flat.indexOf('private LocationMenu()'), flat.indexOf('private DetailsFocusRing()'));
  if (!/\.width\(264\)\.constraintSize\(\{ maxWidth: this\.locationMenuMaxWidth\(\) \}\)/.test(menuSlice)) {
    problems.push('✗ LocationMenu 未保留 width 264 并加 maxWidth 视口约束（Card.module.css:22 `.locationMenu`）');
  }
  const maxWidthSlice = flat.slice(flat.indexOf('private locationMenuMaxWidth()'), flat.indexOf('private infoLines()'));
  for (const [token, label] of [
    ['const name = ui.getWindowName();', '读取当前窗口名'],
    ['window.findWindow(name).getWindowProperties().windowRect', '读取窗口视口矩形'],
    ['if (rect.width > 0) { return Math.max(1, ui.px2vp(rect.width) - 24); }', 'max-width = 视口宽(vp) - 24'],
    ['return 264;', '视口不可读时回退 264 不影响 width'],
  ]) {
    if (!maxWidthSlice.includes(token)) {
      problems.push(`✗ LocationMenu maxWidth 约束缺 ${label}：应为 ${token}`);
    }
  }

  // ---- 不回退（上一轮已对齐值，action-cards Card.module.css:1-3）----
  if (!/Text\(this\.card\.title\)\.fontSize\(Fs\.TITLE_S\)\.lineHeight\(ACTION_TITLE_LINE\)\.fontWeight\(FontWeight\.Medium\)/.test(raw)) {
    problems.push('✗ 回退：动作卡标题未取 16/24/500（action-cards Card.module.css:3）');
  }
  if (!/\.borderRadius\(Radius\.L\)\.clip\(true\)\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l2'\) \}\)/.test(raw) ||
    !/\.backgroundColor\(\$r\('app\.color\.desktop_surface_layer1'\)\)/.test(raw)) {
    problems.push('✗ 回退：动作卡外框未保持 Radius.L(16) + 0.5 l2 + layer1 + overflow:hidden（Card.module.css:1）');
  }
  const bodyPad = (raw.match(/\.padding\(\{\s*top:\s*12,\s*left:\s*20,\s*right:\s*20,\s*bottom:\s*20\s*\}\)/g) ?? []).length;
  if (bodyPad < 2) {
    problems.push(`✗ 回退：动作卡 body 内距 12/20/20 仅 ${bodyPad} 处（至少 Page / 通用卡 2 处）`);
  }
  if (/\.borderRadius\(\{ topLeft: 12, topRight: 12 \}\)/.test(raw)) {
    problems.push('✗ 回退：插件卡 header 自带内层圆角');
  }
  return problems;
}

function loadSources(root) {
  const texts = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const abs = join(root, rel);
    texts[key] = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  }
  return texts;
}

function run(root) {
  const problems = judge(loadSources(root));
  if (problems.length) {
    for (const p of problems) console.error(p);
    return 1;
  }
  console.log('动作卡折叠算法与 Page/插件卡内部结构契约通过（260 宽预算 + 字素、Page info/controls/placement/textarea、插件 details/status/footer）。');
  return 0;
}

const rootArg = process.argv.indexOf('--root');
const ROOT = rootArg >= 0 ? resolve(process.argv[rootArg + 1]) : DEFAULT_ROOT;

if (process.argv.includes('--self-test')) {
  const base = loadSources(ROOT);
  const mutations = [
    // 折叠算法运行时（改源码后重新加载执行）
    ['fold', /ACTION_CARD_FOLD_WIDTH: number = 260;/, 'ACTION_CARD_FOLD_WIDTH: number = 250;', /260 拉丁恰在预算内/],
    ['fold', /if \(width > ACTION_CARD_FOLD_WIDTH\) \{/, 'if (width >= ACTION_CARD_FOLD_WIDTH) {', /260 拉丁恰在预算内/],
    ['fold', /width \+= desktopWideCodePoint\(code\) \? 2 : 1;/, 'width += desktopWideCodePoint(code) ? 1 : 1;', /131 个 CJK 截断/],
    ['fold', /\+ '…';/, "+ '...';", /261 拉丁截断/],
    ['fold', /\.trimEnd\(\)/, '', /截断处尾部空白去除/],
    ['fold', /text\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)/, "text.replace(/ +/g, ' ').trim()", /空白折叠为单空格/],
    ['fold', /if \(code >= 0x3000 && code <= 0x303f\) \{ return true; \}/, 'if (false) { return true; }', /全角标点计 2/],
    ['fold', /if \(code >= 0xac00 && code <= 0xd7af\) \{ return true; \}/, '', /谚文计 2/],
    ['fold', /if \(desktopExtendCodePoint\(code\)\) \{/, 'if (false) {', /组合字素簇按 1 计/],
    ['fold', /if \(joined\) \{/, 'if (false) {', /ZWJ 字素簇按 1 计/],
    // 动作卡接入 / 缓存 / 非回归
    ['actionCard', /import \{ desktopFoldPreview \} from '\.\/DesktopActionCardFold';/, '', /未引入折叠算法/],
    ['actionCard', /if \(this\.briefSource === text\) \{ return; \}/, 'if (false) { return; }', /源文本键缓存/],
    ['actionCard', /private expanded\(prefilled: boolean\): boolean \{/, 'private oldFold(text: string): boolean { return text.length > 100; }\n  private expanded(prefilled: boolean): boolean {', /旧的/],
    ['actionCard', /Text\(text\)\.width\('100%'\)/, 'Text(text).maxLines(2).width(\'100%\')', /maxLines/],
    ['actionCard', /if \(this\.expanded\(prefilled\)\) \{\s*Text\(text\)/, 'if (false) {\n      Text(text)', /展开态分支/],
    // Page 卡
    ['actionCard', /desktop_action_page_title'\)\)\.fontSize\(Fs\.CAPTION\)/, "desktop_action_page_title')).fontSize(Fs.COMPACT)", /Page header 标题/],
    ['actionCard', /\.margin\(\{ top: 12, left: 20, right: 20 \}\)\.padding\(12\)/, '.margin({ top: 12, left: 20, right: 20 }).padding(8)', /Page info 提示块/],
    ['actionCard', /borderRadius\(Radius\.M\)\.backgroundColor\(\$r\('app\.color\.composer_selector_fill'\)\)/, "borderRadius(Radius.S).backgroundColor($r('app.color.composer_selector_fill'))", /Page info 提示块/],
    ['actionCard', /borderRadius\(Radius\.M\)\.backgroundColor\(\$r\('app\.color\.composer_selector_fill'\)\)/, "borderRadius(Radius.M).backgroundColor($r('app.color.workspace_selection'))", /Page info 提示块|workspace_selection/],
    ['actionCard', /Column\(\{ space: 4 \}\) \{\s*this\.InfoBody\(\)/, "Column({ space: 8 }) {\n        this.InfoBody()", /Page info/],
    ['actionCard', /this\.InfoBody\(\)/, "Text($r('app.string.desktop_action_info_body'))", /desktop_action_info_body/],
    ['actionCard', /copy\.split\(\/\\r\?\\n\/\)/, "copy.split('|')", /copy\.split/],
    ['actionCard', /text: text, strong: index === 1/, 'text: text, strong: index === 0', /index === 1/],
    ['actionCard', /line\.strong \? FontWeight\.Medium : FontWeight\.Normal/, 'FontWeight.Normal', /FontWeight\.Medium/],
    ['actionCard', /\.lineHeight\(ACTION_TEXT_LINE\)\s*\.fontWeight\(line\.strong/, '.lineHeight(20).fontWeight(line.strong', /13\/22/],
    ['actionCard', /return \[\{ text: resource, strong: false \}\];/, 'return [];', /strong: false/],
    ['stringsBase', /desktop_action_info_body",\s*"value": "[^"]*\\n[^"]*\\n[^"]*"/, 'desktop_action_info_body",\n      "value": "only one line"', /desktop_action_info_body/],
    ['actionCard', /\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 16 \}\)/, '.margin({ top: 16 }).padding({ top: 12 })', /Page controls/],
    ['actionCard', /\.width\('100%'\)\.alignItems\(VerticalAlign\.Center\)\s*\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 12 \}\)/, ".width('100%').alignItems(VerticalAlign.Center)\n          .margin({ top: 16 }).padding({ top: 8 })", /Page placement/],
    ['actionCard', /Text\(\$r\('app\.string\.desktop_action_add_to'\)\)\.fontSize\(Fs\.CAPTION\)/, "Text($r('app.string.desktop_action_add_to')).fontSize(Fs.COMPACT)", /locationLabel/],
    ['actionCard', /\.border\(\{ width: 0\.5, color: \$r\('app\.color\.desktop_hairline_l4'\) \}\)\.borderRadius\(Radius\.M\)/, ".border({ width: 0.5, color: $r('app.color.desktop_hairline_l2') }).borderRadius(Radius.M)", /textarea 缺 0\.5 border-l4/],
    ['actionCard', /\.padding\(\{ left: 10, right: 10, top: 8, bottom: 8 \}\)/, '.padding(8)', /textarea 缺 padding 8 10/],
    ['actionCard', /\.width\('100%'\)\.height\(72\)/, ".width('100%').height(70)", /textarea 缺 width 100% \/ min-height 72/],
    // 插件卡
    ['actionCard', /justifyContent\(FlexAlign\.SpaceBetween\)\s*\.padding\(\{ left: 20, right: 20, top: 10, bottom: 10 \}\)/, '.justifyContent(FlexAlign.Start).padding({ left: 20, right: 20, top: 10, bottom: 10 })', /插件卡 header/],
    ['actionCard', /\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 16 \}\)\s*\.border\(\{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l1'\) \}\)/, ".margin({ top: 16 }).padding({ top: 16 })\n          .border({ width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l2') })", /footer/],
    ['actionCard', /private topRule\(\): BorderOptions \{\s*return \{ width: \{ top: 0\.5 \}, color: \$r\('app\.color\.desktop_hairline_l1'\) \};\s*\}/, "private topRule(): BorderOptions {\n    return { width: { top: 0.5 }, color: $r('app.color.desktop_hairline_l2') };\n  }", /topRule/],
    ['actionCard', /\.width\('100%'\)\.padding\(20\)\.alignItems\(HorizontalAlign\.Start\)/, ".width('100%').padding({ top: 12, left: 20, right: 20, bottom: 20 }).alignItems(HorizontalAlign.Start)", /插件卡 body/],
    ['actionCard', /\.width\('calc\(100% \+ 16vp\)'\)/, ".width('100%')", /插件卡 details 按钮缺 width calc/],
    ['actionCard', /this\.detailsHovered \|\| this\.detailsFocused \?\s*\$r\('app\.color\.desktop_surface_hover'\) : Color\.Transparent/, 'Color.Transparent', /hover\/focus/],
    ['actionCard', /this\.detailsHovered \|\| this\.detailsFocused \?/, 'this.detailsHovered ?', /hover\/focus/],
    ['actionCard', /\.overlay\(this\.DetailsFocusRing\(\)\)/, '', /DetailsFocusRing/],
    ['actionCard', /width: 2, color: \$r\('app\.color\.desktop_state_business_primary'\)/, "width: 1, color: $r('app.color.desktop_hairline_l2')", /2px inset/],
    ['actionCard', /\.onFocus\(\(\): void => \{ this\.detailsFocused = true; \}\)/, '.onFocus((): void => { this.detailsFocused = false; })', /focus 状态/],
    ['actionCard', /\.onBlur\(\(\): void => \{ this\.detailsFocused = false; \}\)/, '.onBlur((): void => { this.detailsFocused = true; })', /blur 状态/],
    ['actionCard', /\.focusOnTouch\(false\)\.hoverEffect\(HoverEffect\.None\)/, '.hoverEffect(HoverEffect.None)', /focusOnTouch/],
    ['actionCard', /\.hitTestBehavior\(HitTestMode\.None\)\.accessibilityLevel\('no'\)/, ".accessibilityLevel('no')", /2px inset/],
    ['actionCard', /\.width\(264\)\.constraintSize\(\{ maxWidth: this\.locationMenuMaxWidth\(\) \}\)/, '.width(264)', /LocationMenu/],
    ['actionCard', /\.width\(264\)\.constraintSize/, '.width(280).constraintSize', /LocationMenu/],
    ['actionCard', /ui\.px2vp\(rect\.width\) - 24/, 'ui.px2vp(rect.width) - 12', /max-width = /],
    ['actionCard', /return 264;/, 'return 200;', /return 264/],
    ['actionCard', /import \{ window \} from '@kit\.ArkUI';\r?\n/, '', /window/],
    ['actionCard', /fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_STATUS_LINE\)\s*\.fontColor\(\$r\('sys\.color\.font_secondary'\)\)\s*\.margin\(\{ top: 16 \}\)\.padding\(\{ top: 12 \}\)/, "fontSize(Fs.COMPACT).lineHeight(ACTION_STATUS_LINE)\n      .fontColor($r('sys.color.font_secondary'))\n      .margin({ top: 16 }).padding({ top: 12 })", /插件卡状态/],
    ['actionCard', /this\.PluginStatus\(this\.lookupNote\)/, 'Text(this.lookup)', /lookupNote/],
    ['actionCard', /desktop_action_scope'\)\)\.fontSize\(Fs\.CAPTION\)\.lineHeight\(ACTION_HEADER_LINE\)/, "desktop_action_scope')).fontSize(Fs.CAPTION)", /footer scope/],
    // 不回退
    ['actionCard', /\.padding\(\{\s*top:\s*12,\s*left:\s*20,\s*right:\s*20,\s*bottom:\s*20\s*\}\)/g, '.padding(12)', /body 内距/],
  ];
  let missed = 0;
  for (const [key, find, repl, expect] of mutations) {
    const mutated = { ...base, [key]: base[key].replace(find, repl) };
    if (mutated[key] === base[key]) {
      console.error(`✗ 自检：变异锚点未命中（${key} ${find}）`);
      missed += 1;
      continue;
    }
    const problems = judge(mutated);
    if (!problems.some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${key} ${find} → ${repl}）\n  实得：${problems.slice(0, 3).join(' | ') || '（无问题）'}`);
      missed += 1;
    }
  }
  if (missed > 0) {
    process.exit(3);
  }
  console.log(`自检通过：${mutations.length} 个变异体全部判红。`);
  process.exit(0);
}

process.exit(run(ROOT));