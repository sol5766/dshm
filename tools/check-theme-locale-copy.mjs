#!/usr/bin/env node
/**
 * 「外观 / 字体段跟随应用内语言」门禁（独立、轻量：不编译、不装应用、不碰真机）。
 *
 * 真机踩过（MatePad Edge QA / 中文系统 → 应用 English）：`build()` 里直接读的
 * `Text(this.copy().appearanceTitle)` 变成了 Appearance，而同一次重建里
 * `AppearanceOption(...)` 的 `Text(label)` 仍是「浅色」。根因是 ArkUI 的
 * `@Builder` **值参数在调用点按值冻结**：状态变化只让 builder 体用旧参数重画。
 * 所以本门禁不只核对字典字段，而是钉住「文案怎么进到 UI」这条通路：
 *
 *   1. 八语字典齐全（zh / en / ja / es / fr / de / ru / pt），字段集与接口一致、无空值；
 *   2. 逐字等于随包 WebUI `@deepseek-ai/dsh-client-ui-theme/src/client/locales.ts`
 *      的 `settings.theme` 原文（给出 --web-locales 时才核对，否则跳过并提示）；
 *   3. 语言切换按 id 命中，`zh-Hant` / `pt_BR` 落到主语言，未知语言回退英文；
 *   4. 桌面段不再用 `$r('app.string.desktop_theme_*')`，语言来自 `@Prop locale`；
 *   5. **每个 @Builder 的每一处文案/无障碍文本都在渲染时从 `this` 取**：
 *      不许把文案当参数传（`Text(label)` 这类会被冻结），builder 只接稳定标识
 *      （value / spec / delta），且调用点不许把 `this` 的计算结果当参数塞进去；
 *   6. 字体行在 `build()` 作用域里直接构造（不跨 builder 边界），三个文案 prop
 *      都是 `this.copy()`；`TextInput` 的草稿 / 焦点 / IME 契约不变；
 *   7. 字典 25 个字段**全部**被消费（不是"字段存在"而已）。
 *
 * 根目录由脚本路径推导，不依赖调用方 cwd。--self-test 用变异臂验证每条不变量都能判红。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 仓库里其它脚本也这么干：TS strip 只在 Node ≥ 22.13 上有，缺了就给一句人话。
let stripTypeScriptTypes;
try {
  ({ stripTypeScriptTypes } = await import('node:module'));
} catch (_) {
  stripTypeScriptTypes = undefined;
}
if (typeof stripTypeScriptTypes !== 'function') {
  console.log('需要 Node ≥ 22.13（stripTypeScriptTypes）来跑本回放；请用仓库约定的 Node 执行。');
  process.exit(2);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  copy: 'entry/src/main/ets/desktop/DesktopThemeCopy.ets',
  settings: 'entry/src/main/ets/desktop/DesktopThemeSettings.ets',
  general: 'entry/src/main/ets/view/SettingsGeneral.ets',
};
const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];
const FALLBACK = 'en';

/** 参数名一旦叫这些，就说明文案又打算走值参数（会被冻结）。 */
const COPY_PARAM_NAMES = ['label', 'title', 'hint', 'placeholder', 'text', 'tip', 'copy', 'copyText'];

/** 允许跨 builder 边界传递的稳定标识（其余一律不许当参数）。 */
const STABLE_PARAMS = ['value', 'spec', 'delta', 'icon', 'field', 'key'];

/** Native field -> Web `settings.theme` key. */
const KEY_MAP = {
  appearanceTitle: 'appearance.title',
  appearanceLight: 'appearance.light',
  appearanceDark: 'appearance.dark',
  appearanceSystem: 'appearance.system',
  textSizeTitle: 'fontSize.text.title',
  textSizeDescription: 'fontSize.text.description',
  textSizeIncrease: 'fontSize.text.increase',
  textSizeDecrease: 'fontSize.text.decrease',
  codeSizeTitle: 'fontSize.code.title',
  codeSizeDescription: 'fontSize.code.description',
  codeSizeIncrease: 'fontSize.code.increase',
  codeSizeDecrease: 'fontSize.code.decrease',
  terminalSizeTitle: 'fontSize.terminal.title',
  terminalSizeDescription: 'fontSize.terminal.description',
  terminalSizeIncrease: 'fontSize.terminal.increase',
  terminalSizeDecrease: 'fontSize.terminal.decrease',
  sizeUnit: 'fontSize.unit',
  textFamilyTitle: 'fontFamily.text.title',
  textFamilyDescription: 'fontFamily.text.description',
  codeFamilyTitle: 'fontFamily.code.title',
  codeFamilyDescription: 'fontFamily.code.description',
  terminalFamilyTitle: 'fontFamily.terminal.title',
  terminalFamilyDescription: 'fontFamily.terminal.description',
  familyPlaceholder: 'fontFamily.placeholder',
  moreFonts: 'fontSize.more',
};

/** 与字典表相互独立的第二来源：只用来看「切语言是不是真的换了文案」。 */
const SPOT = {
  zh: { appearanceTitle: '外观', familyPlaceholder: '默认' },
  en: { appearanceTitle: 'Appearance', familyPlaceholder: 'Default' },
  ja: { appearanceTitle: '外観', familyPlaceholder: 'デフォルト' },
  es: { appearanceTitle: 'Apariencia', familyPlaceholder: 'Predeterminado' },
  fr: { appearanceTitle: 'Apparence', familyPlaceholder: 'Par défaut' },
  de: { appearanceTitle: 'Aussehen', familyPlaceholder: 'Standard' },
  ru: { appearanceTitle: 'Внешний вид', familyPlaceholder: 'По умолчанию' },
  pt: { appearanceTitle: 'Aparência', familyPlaceholder: 'Padrão' },
};

/** 非英文语言里允许与英文逐字相同的键数（`px` 单位、de 的 System 等）。 */
const MAX_EN_IDENTICAL = 3;

function readAll() {
  const sources = {};
  for (const [key, relative] of Object.entries(FILES)) {
    const path = join(ROOT, relative);
    sources[key] = existsSync(path) ? readFileSync(path, 'utf8') : '';
  }
  return sources;
}

/** 从 `{` 起花括号配平（跳过字符串与注释），返回结束下标。 */
function spanEnd(source, openAt) {
  let depth = 0;
  let quote = '';
  let lineComment = false;
  let blockComment = false;
  let escaped = false;
  for (let i = openAt; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote !== '') {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

function methodBody(source, signature) {
  const signatureAt = source.indexOf(signature);
  const openAt = signatureAt < 0 ? -1 : source.indexOf('{', signatureAt + signature.length);
  if (openAt < 0) return '';
  const end = spanEnd(source, openAt);
  return end < 0 ? '' : source.slice(openAt + 1, end - 1);
}

function methodByName(source, name) {
  const at = source.indexOf(`private ${name}(`);
  if (at < 0) return '';
  const openAt = source.indexOf('{', at);
  const end = spanEnd(source, openAt);
  return end < 0 ? '' : source.slice(openAt + 1, end - 1);
}

/** 找出 `@Builder` 的定义（含参数表与体区间），区间用于判断"是否跨 builder 边界"。 */
function findBuilders(source) {
  const builders = [];
  const pattern = /@Builder\s+(?:public\s+|private\s+)?([A-Za-z_]\w*)\s*\(([^)]*)\)/g;
  for (const match of source.matchAll(pattern)) {
    const openAt = source.indexOf('{', match.index + match[0].length);
    if (openAt < 0) continue;
    const end = spanEnd(source, openAt);
    if (end < 0) continue;
    const params = match[2].split(',').map((part) => part.trim()).filter((part) => part.length > 0)
      .map((part) => {
        const colon = part.indexOf(':');
        return { name: (colon < 0 ? part : part.slice(0, colon)).trim(), type: colon < 0 ? '' : part.slice(colon + 1).trim() };
      });
    builders.push({ name: match[1], params,
      body: stripComments(source.slice(openAt + 1, end - 1)), start: openAt, end });
  }
  return builders;
}

/** 剥掉注释（保留字符串），避免说明性文字里的 `Text(...)` 被当成文案节点。 */
function stripComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const char = source[i];
    const next = source[i + 1];
    if (char === '/' && next === '/') {
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (char === '\'' || char === '"' || char === '`') {
      const quote = char;
      out += char;
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') { out += source[i]; i += 1; }
        out += source[i];
        i += 1;
      }
      out += source[i] ?? '';
      i += 1;
      continue;
    }
    out += char;
    i += 1;
  }
  return out;
}

/** 取 `Text(` / `.accessibilityText(` 这类调用的第一个实参（括号配平）。 */
function firstArgument(body, callAt, openParenAt) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = openParenAt; i < body.length; i += 1) {
    const char = body[i];
    if (quote !== '') {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return body.slice(openParenAt + 1, i).trim();
    }
  }
  return '';
}

/** 收集 builder 体里所有"可见文案 / 无障碍文案"实参。 */
function textSinks(body) {
  const sinks = [];
  for (const pattern of [/(?<![\w.])Text\s*\(/g, /\.accessibilityText\s*\(/g, /\.accessibilityDescription\s*\(/g]) {
    for (const match of body.matchAll(pattern)) {
      const openAt = match.index + match[0].length - 1;
      const argument = firstArgument(body, match.index, openAt);
      if (argument.length > 0) sinks.push(argument);
    }
  }
  return sinks;
}

/** builder 调用点的实参（`this.Name(...)`，Name 是该组件自己的 @Builder）。 */
function builderCalls(source, names) {
  const calls = [];
  for (const name of names) {
    const pattern = new RegExp(`this\\s*\\.\\s*${name}\\s*\\(`, 'g');
    for (const match of source.matchAll(pattern)) {
      const openAt = match.index + match[0].length - 1;
      calls.push({ name, argument: firstArgument(source, match.index, openAt), at: match.index });
    }
  }
  return calls;
}

/** 把字典模块按 TS strip 后真跑起来，拿到解析函数与表本身。 */
function loadCopyModule(source) {
  const body = stripTypeScriptTypes(source.replaceAll('\nexport ', '\n').replace(/^export /, ''), { mode: 'strip' });
  const factory = new Function(body + '\nreturn { desktopThemeCopy, COPY, desktopThemeHostChangeCopy, HOST_CHANGE_COPY };');
  return factory();
}

function interfaceFields(source) {
  const block = source.match(/export interface DesktopThemeCopy \{([\s\S]*?)\n\}/)?.[1] ?? '';
  return [...block.matchAll(/^\s{2}(\w+): string;/gm)].map((match) => match[1]).sort();
}

/** 从随包 Web locales.ts 里取出八语 settings.theme 字典（逐字，不做任何改写）。 */
function readWebDictionaries(path) {
  const text = readFileSync(path, 'utf8');
  const dictionaries = {};
  for (const locale of LOCALES) {
    const block = text.match(new RegExp(`export const ${locale} = \\{([\\s\\S]*?)\\} satisfies`))?.[1];
    if (block === undefined) { throw new Error(`随包 Web locales.ts 缺 ${locale} 字典`); }
    const entries = {};
    const pattern = /'([^']+)':\s*("((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g;
    for (const match of block.matchAll(pattern)) {
      entries[match[1]] = (match[3] ?? match[4]).replaceAll('\\\'', '\'').replaceAll('\\"', '"');
    }
    dictionaries[locale] = entries;
  }
  return dictionaries;
}

function webLocalesPath() {
  const argument = process.argv.find((value) => value.startsWith('--web-locales='));
  const env = process.env.DSHM_THEME_WEB_LOCALES;
  const path = argument === undefined ? env : argument.slice('--web-locales='.length);
  return path === undefined || path.length === 0 ? '' : resolve(path);
}

export function collectProblems(sources = readAll(), web = undefined) {
  const problems = [];
  for (const [key, relative] of Object.entries(FILES)) {
    if ((sources[key] ?? '').length === 0) problems.push(`缺少 ${relative}`);
  }
  if (problems.length > 0) return problems;

  let copy;
  let table;
  let hostCopy;
  let hostTable;
  try {
    ({ desktopThemeCopy: copy, COPY: table, desktopThemeHostChangeCopy: hostCopy, HOST_CHANGE_COPY: hostTable } =
      loadCopyModule(sources.copy));
    assert.equal(typeof copy, 'function');
    assert.equal(typeof table, 'object');
    assert.equal(typeof hostCopy, 'function');
    assert.equal(typeof hostTable, 'object');
  } catch (error) {
    problems.push('字典模块实际回放失败：' + error.message);
    return problems;
  }

  // 1. 八语齐全、字段集与接口一致、无空值。
  const fields = interfaceFields(sources.copy);
  if (fields.length !== Object.keys(KEY_MAP).length) {
    problems.push(`接口字段数 ${fields.length} 与 Web 键数 ${Object.keys(KEY_MAP).length} 不一致`);
  }
  for (const field of Object.keys(KEY_MAP)) {
    if (!fields.includes(field)) problems.push(`接口缺字段 ${field}`);
  }
  for (const locale of LOCALES) {
    const entry = table[locale];
    if (entry === undefined) {
      problems.push(`字典缺语言 ${locale}`);
      continue;
    }
    const keys = Object.keys(entry).sort();
    if (keys.length !== fields.length || keys.some((key, index) => key !== fields[index])) {
      problems.push(`${locale} 的字段集与接口不一致：${keys.join(', ')}`);
      continue;
    }
    for (const field of keys) {
      if (typeof entry[field] !== 'string' || entry[field].length === 0) {
        problems.push(`${locale}.${field} 为空或不是字符串`);
      }
    }
    if (locale !== FALLBACK) {
      const identical = keys.filter((field) => entry[field] === table[FALLBACK][field]).length;
      if (identical > MAX_EN_IDENTICAL) {
        problems.push(`${locale} 有 ${identical} 条与英文逐字相同（疑似整段未翻译）`);
      }
    }
  }

  // 2. 与随包 Web 原文逐字一致（没给路径就跳过）。
  if (web !== undefined) {
    for (const locale of LOCALES) {
      for (const [field, key] of Object.entries(KEY_MAP)) {
        const expected = web[locale]?.[key];
        if (expected === undefined) {
          problems.push(`随包 Web ${locale} 缺 ${key}`);
          continue;
        }
        if (table[locale]?.[field] !== expected) {
          problems.push(`${locale}.${field} 与 Web ${key} 不一致：「${table[locale]?.[field]}」≠「${expected}」`);
        }
      }
    }
  }

  // 3. 语言切换 / 区域回退 / 未知语言。
  // 3a. native-only 的"宿主/账号变更需重新聚焦"提示也必须八语齐全、同解析。
  for (const locale of LOCALES) {
    const entry = hostTable?.[locale];
    if (entry === undefined || typeof entry.refocusAfterHostChange !== 'string' ||
      entry.refocusAfterHostChange.length === 0) {
      problems.push(`宿主变更提示缺语言 ${locale} 或为空`);
    }
  }
  if (hostTable?.zh?.refocusAfterHostChange === hostTable?.en?.refocusAfterHostChange) {
    problems.push('宿主变更提示的英文仍是中文原文（没有翻译）');
  }
  for (const regional of [['zh-Hant', 'zh'], ['pt_BR', 'pt'], ['de-AT', 'de'], ['EN-us', 'en']]) {
    try {
      if (JSON.stringify(hostCopy(regional[0])) !== JSON.stringify(hostTable[regional[1]])) {
        problems.push(`宿主变更提示 ${regional[0]} 没有落到主语言 ${regional[1]}`);
      }
    } catch (error) {
      problems.push(`宿主变更提示 ${regional[0]} 解析抛错：${error.message}`);
    }
  }
  for (const unknown of ['ko', '', 'system', 'xx-YY', '  ']) {
    try {
      if (JSON.stringify(hostCopy(unknown)) !== JSON.stringify(hostTable[FALLBACK])) {
        problems.push(`宿主变更提示未知语言「${unknown}」没有回退英文`);
      }
    } catch (error) {
      problems.push(`宿主变更提示未知语言「${unknown}」解析抛错：${error.message}`);
    }
  }
  for (const locale of LOCALES) {
    for (const [field, value] of Object.entries(SPOT[locale])) {
      if (copy(locale)[field] !== value) {
        problems.push(`切到 ${locale} 时 ${field} 不是「${value}」`);
      }
    }
  }
  if (copy('ja').appearanceDark !== 'ダーク') problems.push('ja 的深色文案没跟着切');
  if (copy('de').textSizeTitle !== 'Schriftgröße') problems.push('de 的字号标题没跟着切');
  for (const regional of [['zh-Hant', 'zh'], ['pt_BR', 'pt'], ['de-AT', 'de'], ['EN-us', 'en']]) {
    try {
      const resolved = copy(regional[0]);
      if (JSON.stringify(resolved) !== JSON.stringify(table[regional[1]])) {
        problems.push(`${regional[0]} 没有落到主语言 ${regional[1]}`);
      }
    } catch (error) {
      problems.push(`${regional[0]} 解析抛错：${error.message}`);
    }
  }
  for (const unknown of ['ko', '', 'system', 'xx-YY', '  ']) {
    try {
      if (JSON.stringify(copy(unknown)) !== JSON.stringify(table[FALLBACK])) {
        problems.push(`未知语言「${unknown}」没有回退英文`);
      }
    } catch (error) {
      problems.push(`未知语言「${unknown}」解析抛错：${error.message}`);
    }
  }

  // 4. 桌面段不再吃 `$r('app.string.desktop_theme_*')`，语言来自 @Prop。
  const settings = sources.settings;
  if (settings.includes('app.string.desktop_theme_')) {
    problems.push('DesktopThemeSettings 仍在用 app.string.desktop_theme_ 资源（只认系统语言）');
  }
  if (!settings.includes('@Prop locale: string')) {
    problems.push('DesktopThemeSettings 没有 @Prop locale');
  }
  if (!methodBody(settings, 'private copy(): DesktopThemeCopy').includes('desktopThemeCopy(this.locale)')) {
    problems.push('DesktopThemeSettings 的 copy() 没有按 @Prop locale 取字典');
  }

  // 5. builder 参数刷新通路（真机踩过的那条）。
  const builders = findBuilders(settings);
  const names = builders.map((builder) => builder.name);
  for (const expected of ['AppearanceOption', 'FontStep', 'SizeRow']) {
    if (!names.includes(expected)) problems.push(`缺少 @Builder ${expected}`);
  }
  if (names.includes('FamilyRow')) {
    problems.push('FamilyRow 又变成 @Builder（字体行不该跨 builder 边界传文案）');
  }
  for (const builder of builders) {
    for (const param of builder.params) {
      if (COPY_PARAM_NAMES.includes(param.name)) {
        problems.push(`@Builder ${builder.name} 接收了文案参数「${param.name}」（值参数会被冻结）`);
      }
      if (!STABLE_PARAMS.includes(param.name)) {
        problems.push(`@Builder ${builder.name} 的参数「${param.name}」不是稳定标识`);
      }
      if (param.type.includes('DesktopThemeCopy')) {
        problems.push(`@Builder ${builder.name} 把整份字典当值参数传（同样会被冻结）`);
      }
    }
    const sinks = textSinks(builder.body);
    if (sinks.length === 0) problems.push(`@Builder ${builder.name} 没有任何文案节点`);
    for (const sink of sinks) {
      if (!sink.includes('this.')) {
        problems.push(`@Builder ${builder.name} 的文案「${sink}」没有在渲染时从 this 取`);
        continue;
      }
      // 数值显示（String(this.currentSize(...))）不是文案，不要求读字典。
      if (sink.includes('this.copy(') || sink.trim().startsWith('String(')) { continue; }
      const helper = sink.match(/this\s*\.\s*([A-Za-z_]\w*)\s*\(/)?.[1];
      if (helper !== undefined && !methodByName(settings, helper).includes('this.copy(')) {
        problems.push(`@Builder ${builder.name} 的文案走了 ${helper}()，但它没有读 this.copy()`);
      }
    }
  }
  // 调用点不许把 `this` 的结果当参数塞进 builder（那同样会被冻结）。
  for (const call of builderCalls(settings, names)) {
    if (call.argument.includes('this.')) {
      problems.push(`@Builder ${call.name} 的调用点把 this 的计算结果当参数传了：${call.argument}`);
    }
    if (call.argument.includes('app.string.')) {
      problems.push(`@Builder ${call.name} 的调用点传了文案资源：${call.argument}`);
    }
  }

  // 6. 字体行在 build() 作用域直接构造，三个文案 prop 都来自 this.copy()。
  const rowConstructions = [];
  for (const match of settings.matchAll(/DesktopFontFamilyRow\s*\(\s*\{/g)) {
    const insideBuilder = builders.some((builder) => match.index >= builder.start && match.index < builder.end);
    const head = settings.slice(match.index, match.index + 420);
    rowConstructions.push({ insideBuilder, head });
  }
  for (const construction of rowConstructions) {
    if (construction.insideBuilder) problems.push('字体行在 @Builder 体内构造（文案会被冻结）');
    for (const prop of ['label', 'hint', 'placeholder']) {
      if (!construction.head.includes(`${prop}: this.copy().`)) {
        problems.push(`字体行构造点的 ${prop} 不是从 this.copy() 取的`);
      }
    }
  }
  if (rowConstructions.length !== 3) {
    problems.push(`字体行构造点应为 3 个（正文 / 代码 / 终端），实得 ${rowConstructions.length}`);
  }
  const row = settings.slice(settings.indexOf('struct DesktopFontFamilyRow'), settings.indexOf('export struct DesktopThemeSettings'));
  for (const field of ['label', 'hint', 'placeholder']) {
    if (!row.includes(`@Prop ${field}: string`)) {
      problems.push(`字体行的 ${field} 不是 @Prop 字符串（语言变化不会刷新）`);
    }
  }
  /*
   * 输入框必须**双向**绑定草稿（`$$`）。单向 `text: this.draft` 在输入法组合期间
   * 会把控件里的组合文本按旧的 draft 重置回去：真机上表现为"屏上有候选词、
   * 输入框仍是空的"（用户报的「字体输入为空」），住手再敲一遍又变成重复文本。
   */
  if (!row.includes('TextInput({ text: $$this.draft, placeholder: this.placeholder })')) {
    problems.push('字体输入框没有吃字典占位符，或草稿不是双向绑定（输入法组合会被重置）');
  }
  for (const contract of ['.key(\'desktopThemeField-\' + this.field)', '.onChange(', '.onBlur(', '.onSubmit(',
    '.enabled(!this.locked)']) {
    if (!row.includes(contract)) problems.push(`字体输入框丢了 ${contract}`);
  }
  if (row.includes('@Watch(\'syncDraft\') label')) problems.push('标签变化会触发 syncDraft（会清掉草稿）');
  if (row.includes('ForEach')) problems.push('字体行引入了 ForEach（会重建输入框）');

  // 7. 字典 25 个字段全部被消费（不是"字段存在"而已）。
  for (const field of Object.keys(KEY_MAP)) {
    if (!settings.includes(`copy().${field}`) && !settings.includes(`copy.${field}`)) {
      problems.push(`字典字段 ${field} 没有被任何可见文案消费`);
    }
  }

  // 8. SettingsGeneral 传实时解析结果。
  const general = sources.general;
  if (!general.includes('DesktopThemeSettings({ items: this.themeItems(), locale: this.settingsLocale(), rowGutter: this.rowGutter })')) {
    problems.push('SettingsGeneral 没把实时语言传给 DesktopThemeSettings');
  }
  if (!methodBody(general, 'private settingsLocale(): string').includes('desktopLanguageResolved(')) {
    problems.push('settingsLocale 没有复用 locale.preference 的实时解析');
  }
  if (!general.includes('DesktopShortcutSettingsRow({ locale: this.settingsLocale()')) {
    problems.push('快捷键入口的文案语言被改掉了');
  }

  return problems;
}

const webPath = webLocalesPath();
let web;
let webNote = '';
if (webPath.length > 0) {
  if (existsSync(webPath)) {
    try {
      web = readWebDictionaries(webPath);
    } catch (error) {
      webNote = `随包 Web 文案解析失败（${error.message}），已跳过原文核对`;
    }
  } else {
    webNote = `没找到随包 Web 文案 ${webPath}，已跳过原文核对`;
  }
} else {
  webNote = '未给 --web-locales=<locales.ts>，已跳过与随包 Web 原文的逐字核对';
}

if (process.argv.includes('--self-test')) {
  const sources = readAll();
  const arms = [
    {
      name: '掉一种语言（pt）',
      mutate: (value) => ({ ...value, copy: value.copy.replace("'pt': {", "'pt-broken': {") }),
    },
    {
      name: '文案被换回英文（zh 外观标题）',
      mutate: (value) => ({ ...value, copy: value.copy.replace("appearanceTitle: '外观',", "appearanceTitle: 'Appearance',") }),
    },
    {
      name: '未知语言不回退英文（改回中文）',
      mutate: (value) => ({ ...value, copy: value.copy.replace("COPY['en']", "COPY['zh']") }),
    },
    {
      name: '外观段改回 $r 资源',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace('Text(this.copy().appearanceTitle)', "Text($r('app.string.desktop_theme_light'))") }),
    },
    {
      name: '语言值没有从 SettingsGeneral 传下去',
      mutate: (value) => ({ ...value,
        general: value.general.replace('DesktopThemeSettings({ items: this.themeItems(), locale: this.settingsLocale(), rowGutter: this.rowGutter })',
          'DesktopThemeSettings({ items: this.themeItems() })') }),
    },
    {
      name: '字体输入框退回单向绑定（输入法组合被重置）',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace('TextInput({ text: $$this.draft, placeholder: this.placeholder })',
          'TextInput({ text: this.draft, placeholder: this.placeholder })') }),
    },
    {
      name: '字体行标签退回普通成员（语言变化不刷新）',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace('@Prop label: string = \'\';', 'label: string = \'\';') }),
    },
    {
      name: '外观选项文案退回值参数（真机踩过的那条）',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace('Text(this.appearanceLabel(value))', 'Text(value)') }),
    },
    {
      name: '字号行文案退回裸参数',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace('Text(this.sizeTitle(spec))', 'Text(spec.field)') }),
    },
    {
      name: '调用点把 this 的结果当 builder 参数传',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace("this.AppearanceOption('light', $r('app.media.dsh_theme_light_outline'))",
          "this.AppearanceOption('light', this.copy().appearanceLight)") }),
    },
    {
      name: '字体行构造点被塞进 builder 体内',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace("        Text(this.copy().sizeUnit).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 单位 14/22",
          "        DesktopFontFamilyRow({ current: '', locked: false, field: 'codeFontFamily',\n" +
          "          label: this.copy().codeFamilyTitle, hint: this.copy().codeFamilyDescription,\n" +
          "          placeholder: this.copy().familyPlaceholder, onCommit: (value: string): void => {} })\n" +
          "        Text(this.copy().sizeUnit).fontSize(Fs.SECONDARY).lineHeight(22) // token-exempt: WebUI 单位 14/22") }),
    },
    {
      name: '字典字段没接上（正文说明换成代码说明）',
      mutate: (value) => ({ ...value,
        settings: value.settings.replace('hint: this.copy().textFamilyDescription', 'hint: this.copy().codeFamilyDescription') }),
    },
    {
      name: '宿主变更提示掉一种语言（ja）',
      mutate: (value) => ({ ...value,
        copy: value.copy.replace("'ja': { refocusAfterHostChange:", "'ja-broken': { refocusAfterHostChange:") }),
    },
    {
      name: '宿主变更提示英文仍是中文',
      mutate: (value) => ({ ...value,
        copy: value.copy.replace(
          "'en': { refocusAfterHostChange: 'The host or account changed, so this input was reset. Click the field again to continue editing.' }",
          "'en': { refocusAfterHostChange: '宿主或账号已切换，当前输入已失效。请重新点击输入框后继续编辑。' }") }),
    },
  ];
  let failures = 0;
  for (const arm of arms) {
    const problems = collectProblems(arm.mutate(sources), web);
    if (problems.length === 0) {
      failures += 1;
      console.log(`  ✗ 对照臂没判红：${arm.name}`);
    } else {
      const first = problems[0];
      console.log(`  ✓ 对照臂判红：${arm.name}（${problems.length} 条，首条：${first}）`);
    }
  }
  console.log(`# 对照臂 ${arms.length - failures}/${arms.length} 通过`);
  process.exit(failures === 0 ? 0 : 1);
}

console.log('# 外观 / 字体段语言跟随门禁');
if (webNote.length > 0) console.log(`  ⚠ ${webNote}`);
const problems = collectProblems(readAll(), web);
if (problems.length === 0) {
  console.log('✅ 八语齐全、切换与未知语言回退正确；builder 只接稳定标识、文案在渲染时从 this 取；字体行不跨 builder 边界且输入契约未变。');
  process.exit(0);
}
for (const problem of problems) console.log(`  ✗ ${problem}`);
process.exit(1);
