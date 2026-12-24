#!/usr/bin/env node
/**
 * 「链接打开方式」设置行语言 + 选择弹窗生命周期门禁
 * （独立、轻量：不编译、不装应用、不碰真机）。
 *
 * 真机证据（MatePad Edge QA / 中文系统 → 应用 English）：
 * `C:/Users/ncsb1/dshm-theme-locale-qa-20261204/device-231424-834/english.json`
 * 里 `desktopLinkOpening` 仍然显示「网页链接默认打开方式」/「应用内侧边栏」。
 * 根因不是词典缺项，而是 `SettingRow` 把这一行的标题 / 说明 / 选项写死成中文，
 * 且没有接收 `SettingsGeneral` 已经算好的实时 `locale.preference` 结果。
 *
 * Review 追加要求（C:/Users/ncsb1/dshm-setting-review-20261205.md）：
 * `SettingsGeneral` 对 ui-chat 行用 `JSON.stringify(item)` 做 key，Host 字段更新
 * 会销毁旧 `SettingRow` 而不是触发它的 @Watch；旧 `bindMenu` 回调因此可能在
 * **行已销毁 / Host 账号已换 / 权限已撤回** 后才到。本门禁因此钉住：
 *
 *   1. 八语字典齐全，逐字等于随包 WebUI `dsh-client-ui-chat/src/client/locale.ts`
 *      的 `settings.links.*`；区域标签回落主语言，未知语言回落英文；
 *   2. 链接行改为**可控 native popup**（bindPopup，不再是 bindMenu），语言 /
 *      来源 / 选项 / 权限变化时能主动关闭；
 *   3. 选择弹窗快照带行世代、键/当前值、选项、sourceOwner、locale、键盘来源；
 *      落盘前逐项复核，任一项变化零写；
 *   4. `aboutToDisappear` 主动失效；旧行销毁后的 postFrame 回调零写；
 *   5. Host/账号令牌变化零写；只读/不可写撤回零写；
 *   6. 键盘打开/取消/重开恢复焦点，触摸打开关闭时不抢焦点；
 *   7. 链接行在 ui-chat 的 ForEach key 稳定为 `item.key`（语言/外观切换不销毁
 *      当前行、不丢焦点），其他 generic 行仍用原 key；
 *   8. 没有第二条链接设置按钮 / 没有一个链接行仍走旧 bindMenu。
 *
 * 根目录由脚本路径推导，不依赖调用方 cwd。--self-test 用变异臂验证每条不变量都能判红。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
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
  copy: 'entry/src/main/ets/desktop/DesktopChatLinkCopy.ets',
  row: 'entry/src/main/ets/view/SettingRow.ets',
  general: 'entry/src/main/ets/view/SettingsGeneral.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  language: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
};
const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];
const FALLBACK = 'en';

/** Native field -> Web `settings.links` key. */
const KEY_MAP = {
  title: 'settings.links.title',
  description: 'settings.links.description',
  sidebar: 'settings.links.sidebar',
  newTab: 'settings.links.newTab',
};

/** 与字典表相互独立的第二来源：只用来看「切语言是不是真的换了文案」。 */
const SPOT = {
  zh: { title: '网页链接默认打开方式', newTab: '默认浏览器' },
  en: { title: 'Open chat links in', newTab: 'Default Browser' },
  ja: { title: 'チャットリンクを開く場所', newTab: '既定のブラウザー' },
  es: { title: 'Abrir enlaces de chat en', newTab: 'Navegador predeterminado' },
  fr: { title: 'Ouvrir les liens de discussion dans', newTab: 'Navigateur par défaut' },
  de: { title: 'Öffnen Sie Chat-Links in', newTab: 'Standardbrowser' },
  ru: { title: 'Открыть ссылки на чат в', newTab: 'Браузер по умолчанию' },
  pt: { title: 'Abra links de bate-papo em', newTab: 'Navegador padrão' },
};

/** 非英文语言里允许与英文逐字相同的键数（这四项都不该整段未翻译）。 */
const MAX_EN_IDENTICAL = 0;

/** 这一行历史上写死过的四条中文文案；修复后 SettingRow 里不能再出现。 */
const HARD_CODED = ['网页链接默认打开方式', '对话中网页链接的打开位置', '应用内侧边栏', '默认浏览器'];

function readAll() {
  const sources = {};
  for (const [key, relative] of Object.entries(FILES)) {
    const path = join(ROOT, relative);
    sources[key] = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n') : '';
  }
  return sources;
}

function normalize(source) {
  return source.replace(/\s+/g, ' ');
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
  return methodBody(source, `private ${name}(`);
}

/** 从 `(` 起圆括号配平（跳过字符串与注释），返回结束下标。 */
function parenEnd(source, openAt) {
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
    if (char === '(') depth += 1;
    else if (char === ')' && --depth === 0) return i + 1;
  }
  return -1;
}

/** 把字典模块按 TS strip 后真跑起来，拿到解析函数与表本身。 */
function loadCopyModule(source) {
  const body = stripTypeScriptTypes(source.replaceAll('\nexport ', '\n').replace(/^export /, ''), { mode: 'strip' });
  const factory = new Function(body + '\nreturn { desktopChatLinkCopy, desktopChatLinkValueLabel, COPY };');
  return factory();
}

/** 把某个方法体 TS strip 后编成函数，用真实源码语义回放（不是再造一份实现）。 */
function compileMethodBody(body, parameters) {
  // stripTypeScriptTypes 按 module 语法解析，顶层 return 非法；包一层函数再取回函数体。
  const wrapped = stripTypeScriptTypes(`function __dshmMethod() {${body}\n}`, { mode: 'strip' });
  const inner = wrapped.slice(wrapped.indexOf('{') + 1, wrapped.lastIndexOf('}'));
  return new Function(...parameters, inner);
}

function interfaceFields(source) {
  const block = source.match(/export interface DesktopChatLinkCopy \{([\s\S]*?)\n\}/)?.[1] ?? '';
  return [...block.matchAll(/^\s{2}(\w+): string;/gm)].map((match) => match[1]).sort();
}

/** 从随包 Web locales.ts 里取出八语 settings.links 字典（逐字，不做任何改写）。 */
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
  const env = process.env.DSHM_CHAT_LINK_WEB_LOCALES;
  const path = argument === undefined ? env : argument.slice('--web-locales='.length);
  return path === undefined || path.length === 0 ? '' : resolve(path);
}

/** 统计 entry 源码里某个渲染 key 的出现次数，防止顺手加出第二行重复设置。 */
function countInEntry(pattern) {
  const root = join(ROOT, 'entry/src/main/ets');
  let count = 0;
  const walk = (directory) => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (!name.endsWith('.ets')) { continue; }
      const text = readFileSync(path, 'utf8');
      count += text.split(pattern).length - 1;
    }
  };
  if (existsSync(root)) { walk(root); }
  return count;
}

/** 同步执行的 FrameCallback 替身：让源码里的 postFrame 复核在测试里真的跑一遍。 */
class SyncFrameCallback {
  constructor(afterFrame) {
    this.afterFrame = afterFrame;
  }

  onIdle() {
    this.afterFrame();
  }
}

function fakeUIContext() {
  return { postFrameCallback: (callback) => callback.onIdle(0) };
}

/**
 * 把 SettingRow 里链接弹窗的**真实方法体**编成函数，喂假 this 回放。
 * 这不是重写一套 UI 逻辑：方法体来自源码，测试只是替换 ArkUI 宿主接口。
 */
function buildRowReplayer(row, copy, valueLabel) {
  const labelFn = compileMethodBody(methodByName(row, 'labelOf'),
    ['item', 'splitSettingKey', 'officialSettingLabel']);
  const hintFn = compileMethodBody(methodByName(row, 'hintOf'),
    ['item', 'splitSettingKey', 'officialSettingHint']);
  const valueFn = compileMethodBody(methodByName(row, 'valueLabelOf'),
    ['item', 'splitSettingKey', 'officialSettingValue', 'choiceLabel', 'desktopChatLinkValueLabel']);
  const writableFn = compileMethodBody(methodByName(row, 'linkWritable'), []);
  const choicesFn = compileMethodBody(methodByName(row, 'linkChoices'), []);
  const matchesFn = compileMethodBody(methodByName(row, 'linkPickerMatches'), ['picker']);
  const returnsFn = compileMethodBody(methodByName(row, 'linkReturnsFocus'), ['picker']);
  const currentFn = compileMethodBody(methodByName(row, 'currentLinkPicker'), ['picker']);
  const toggleFn = compileMethodBody(methodByName(row, 'toggleLinkPicker'), ['keyboard']);
  const closeFn = compileMethodBody(methodByName(row, 'closeLinkPicker'), ['picker', 'returnFocus']);
  const dismissFn = compileMethodBody(methodByName(row, 'dismissLinkPicker'), ['picker', 'returnFocus']);
  const contextFn = compileMethodBody(methodByName(row, 'dismissLinkPickerForContextChange'), ['LINK_OPENING_KEY']);
  const finishFn = compileMethodBody(methodByName(row, 'finishLinkPicker'), ['picker']);
  const chooseFn = compileMethodBody(methodByName(row, 'chooseLinkOption'), ['picker', 'value']);
  const writeFn = compileMethodBody(methodByName(row, 'writeLinkSelection'),
    ['picker', 'StartupFrameCallback']);
  const cancelFn = compileMethodBody(methodByName(row, 'cancelLinkPicker'), []);
  const disappearFn = compileMethodBody(methodBody(row, 'aboutToDisappear(): void'), ['LINK_OPENING_KEY']);

  const fake = {
    active: true,
    locale: FALLBACK,
    sourceOwner: 'owner-a',
    linkPickerId: 1,
    linkPicker: undefined,
    linkPickerOpen: false,
    linkItemsFocusable: false,
    item: {
      key: 'ui-chat.linkOpening', label: 'Host label', hint: 'Host 设置项 ui-chat.linkOpening',
      textValue: 'sidebar', hostWritable: true, readOnly: false,
      choices: [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }],
    },
    onPickChoice: undefined,
    restoreLinkButton: undefined,
    writeLinkSelection: undefined,
    releaseLinkKeyboard: () => {},
    linkCopy: () => copy(FALLBACK),
    linkWritable: () => writableFn.call(fake),
    linkChoices: () => choicesFn.call(fake),
    linkPickerMatches: (picker) => matchesFn.call(fake, picker),
    linkReturnsFocus: (picker) => returnsFn.call(fake, picker),
    currentLinkPicker: (picker) => currentFn.call(fake, picker),
    closeLinkPicker: (picker, returnFocus) => closeFn.call(fake, picker, returnFocus),
    dismissLinkPicker: (picker, returnFocus) => dismissFn.call(fake, picker, returnFocus),
    dismissLinkPickerForContextChange: () => contextFn.call(fake, 'ui-chat.linkOpening'),
    finishLinkPicker: (picker) => finishFn.call(fake, picker),
    toggleLinkPicker: (keyboard) => toggleFn.call(fake, keyboard),
    chooseLinkOption: (picker, value) => chooseFn.call(fake, picker, value),
    cancelLinkPicker: () => cancelFn.call(fake),
    aboutToDisappear: () => disappearFn.call(fake, 'ui-chat.linkOpening'),
    getUIContext: () => fakeUIContext(),
  };
  fake.linkCopy = () => copy(fake.locale);

  const picker = (id, overrides = {}) => ({
    id,
    key: 'ui-chat.linkOpening',
    value: 'sidebar',
    choices: ['sidebar', 'new-tab'],
    sourceOwner: 'owner-a',
    locale: FALLBACK,
    keyboardOpened: false,
    keyboardNavigated: false,
    keyboardActive: false,
    focusRequest: '',
    returnFocus: false,
    selection: '',
    ...overrides,
  });

  return {
    labelFn, hintFn, valueFn, writableFn, matchesFn, chooseFn, writeFn, fake, picker,
    toggleFn, currentFn, closeFn, dismissFn, finishFn, returnsFn, contextFn,
  };
}

export function collectProblems(sources = readAll(), web = undefined) {
    const problems = [];
    for (const [key, relative] of Object.entries(FILES)) {
      if ((sources[key] ?? '').length === 0) problems.push(`缺少 ${relative}`);
    }
    if (problems.length > 0) return problems;

    let copy;
    let table;
    let valueLabel;
    try {
      ({ desktopChatLinkCopy: copy, desktopChatLinkValueLabel: valueLabel, COPY: table } = loadCopyModule(sources.copy));
      assert.equal(typeof copy, 'function');
      assert.equal(typeof valueLabel, 'function');
      assert.equal(typeof table, 'object');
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
    for (const locale of LOCALES) {
      for (const [field, expected] of Object.entries(SPOT[locale])) {
        if (copy(locale)[field] !== expected) {
          problems.push(`切到 ${locale} 时 ${field} 不是「${expected}」`);
        }
      }
    }
    for (const regional of [['zh-Hant', 'zh'], ['pt_BR', 'pt'], ['de-AT', 'de'], ['EN-us', 'en']]) {
      if (table[regional[1]] === undefined) { continue; }
      try {
        if (JSON.stringify(copy(regional[0])) !== JSON.stringify(table[regional[1]])) {
          problems.push(`${regional[0]} 没有落到主语言 ${regional[1]}`);
        }
      } catch (error) {
        problems.push(`${regional[0]} 解析抛错：${error.message}`);
      }
    }
    for (const unknown of ['ko', '', 'system', 'xx-YY', '  ']) {
      if (table[FALLBACK] === undefined) { continue; }
      try {
        if (JSON.stringify(copy(unknown)) !== JSON.stringify(table[FALLBACK])) {
          problems.push(`未知语言「${unknown}」没有回退英文`);
        }
      } catch (error) {
        problems.push(`未知语言「${unknown}」解析抛错：${error.message}`);
      }
    }

    // 4. 选项值的八语映射；未知值仍交给调用方回落。
    for (const locale of LOCALES) {
      const entry = table[locale];
      if (entry === undefined) { continue; }
      if (valueLabel(locale, 'sidebar') !== entry.sidebar) {
        problems.push(`${locale} 的 sidebar 选项文案没有跟字典`);
      }
      if (valueLabel(locale, 'new-tab') !== entry.newTab) {
        problems.push(`${locale} 的 new-tab 选项文案没有跟字典`);
      }
    }

    const row = sources.row;
    const rowNorm = normalize(row);

    // 5. 链接行静态契约：快照、来源、生命周期、native popup、无旧 bindMenu。
    if (!row.includes("@Prop @Watch('onLinkLocaleChanged') locale: string = 'zh'")) {
      problems.push('SettingRow 没有接收实时语言（locale @Prop @Watch）');
    }
    if (!row.includes("@Prop @Watch('onLinkSourceChanged') sourceOwner: string = ''")) {
      problems.push('SettingRow 没有接收 Host/账号来源令牌');
    }
    if (!row.includes('@State private linkPickerOpen: boolean = false;') ||
      !row.includes('private linkPicker?: DesktopChatLinkPicker;')) {
      problems.push('链接弹窗没有可控的 open / snapshot 状态');
    }
    if (!methodBody(row, 'aboutToDisappear(): void').includes('this.active = false;') ||
      !methodBody(row, 'aboutToDisappear(): void').includes('this.cancelLinkPicker();')) {
      problems.push('行销毁时没有失效弹窗（aboutToDisappear）');
    }
    const contextBody = methodByName(row, 'dismissLinkPickerForContextChange');
    if (!contextBody.includes('this.dismissLinkPicker(picker, this.linkReturnsFocus(picker));')) {
      problems.push('语言 / 来源 / 选项变化没有主动关闭旧菜单');
    }
    if (!methodByName(row, 'linkReturnsFocus').includes('return picker.keyboardOpened || picker.keyboardNavigated;')) {
      problems.push('触摸打开 / 未用键盘时仍会抢焦点');
    }
    for (const method of ['onLinkItemChanged', 'onLinkLocaleChanged', 'onLinkSourceChanged']) {
      if (!methodByName(row, method).includes('this.dismissLinkPickerForContextChange();')) {
        problems.push(`${method} 没有接到主动关闭`);
      }
    }
    const matchesBody = methodByName(row, 'linkPickerMatches');
    for (const contract of ['!this.active', '!this.linkWritable()', 'picker.id !== this.linkPickerId',
      'this.item.key !== picker.key', 'this.item.textValue !== picker.value',
      'this.sourceOwner !== picker.sourceOwner', 'this.locale !== picker.locale']) {
      if (!matchesBody.includes(contract)) problems.push(`linkPickerMatches 缺 ${contract}`);
    }
    const writeBody = methodByName(row, 'writeLinkSelection');
    for (const contract of ['picker.id !== this.linkPickerId', 'this.linkPicker !== undefined',
      '!this.active', '!this.linkPickerMatches(picker)',
      'this.onPickChoice(picker.key, current, selection);']) {
      if (!writeBody.includes(contract)) problems.push(`writeLinkSelection 缺 ${contract}`);
    }
    const linkChooseBody = methodByName(row, 'chooseLinkOption');
    if (!linkChooseBody.includes('this.linkReturnsFocus(picker)')) {
      problems.push('选择关闭没有区分键盘 / 触摸焦点语义');
    }
    const popupBody = methodByName(row, 'linkPopupOptions');
    for (const contract of ['DismissReason.TOUCH_OUTSIDE', 'picker.returnFocus = false;',
      'DismissReason.PRESS_BACK', 'picker.returnFocus = true;', 'this.finishLinkPicker(picker);']) {
      if (!popupBody.includes(contract)) problems.push(`linkPopupOptions 缺 ${contract}`);
    }
    if (!rowNorm.includes('Button(this.linkValueLabel(), { buttonStyle: ButtonStyleMode.TEXTUAL })')) {
      problems.push('链接行没有独立的可聚焦按钮');
    }
    if (!rowNorm.includes('.key(LINK_BUTTON_ID).id(LINK_BUTTON_ID)')) {
      problems.push('链接按钮没有稳定 key/id');
    }
    if (!rowNorm.includes('.onClick((): void => { this.toggleLinkPicker(false); })')) {
      problems.push('触摸打开没有走非焦点路径');
    }
    if (!rowNorm.includes('.onKeyPreIme((event: KeyEvent): boolean => this.linkButtonKey(event))')) {
      problems.push('键盘打开没有走焦点路径');
    }
    if (!rowNorm.includes('.bindPopup(this.linkPickerOpen, this.linkPopupOptions())')) {
      problems.push('链接弹窗仍不是可控 native popup（bindPopup）');
    }
    if (rowNorm.includes('this.chooseMenuOption(') || rowNorm.includes('this.menuEpoch')) {
      problems.push('链接行仍残留旧 bindMenu 世代守卫');
    }
    if (methodByName(row, 'inlineChoices').includes('ui-chat.linkOpening')) {
      problems.push('generic bindMenu 仍在处理链接行');
    }
    if (!methodByName(row, 'restoreLinkButton').includes('this.requestLinkFocus(LINK_BUTTON_ID)')) {
      problems.push('键盘取消没有把焦点还给链接按钮');
    }
    if (!methodByName(row, 'focusLinkEntry').includes('this.requestLinkFocus(this.linkEntryId())')) {
      problems.push('键盘打开没有把焦点放进菜单入口');
    }
    if (!rowNorm.includes("this.item.key === LINK_OPENING_KEY && (this.preferenceRow || (!this.item.readOnly && this.item.choices.length > 0))")) {
      problems.push('链接行没有走独立 popup 分支');
    }
    if (!rowNorm.includes("} else if (this.item.key === 'ui-chat.performanceUsage' && (this.preferenceRow || (!this.item.readOnly && this.item.choices.length > 0)))")) {
      problems.push('performanceUsage 的原有 bindMenu 分支被改掉');
    }
    for (const text of HARD_CODED) {
      if (row.includes(text)) problems.push(`SettingRow 仍写死中文「${text}」`);
    }
    if (row.includes("key === 'linkOpening'")) {
      problems.push('SettingRow 仍保留 linkOpening 的中文官方措辞分支');
    }

    // 6. 真实方法回放：文案 + 快照 + 落盘 + 键盘取消重开。
    try {
      const replay = buildRowReplayer(row, copy, valueLabel);
      const { fake, picker, labelFn, hintFn, valueFn, writableFn, matchesFn, chooseFn, writeFn,
        toggleFn, currentFn, closeFn, dismissFn, finishFn, returnsFn, contextFn } = replay;
      const noSplit = () => undefined;
      const noOfficial = () => '';
      const choiceLabelFallback = (item) => item.textValue;

      for (const locale of LOCALES) {
        if (table[locale] === undefined) { continue; }
        fake.locale = locale;
        fake.linkCopy = () => copy(locale);
        fake.item.textValue = 'sidebar';
        if (labelFn.call(fake, fake.item, noSplit, noOfficial) !== table[locale].title) {
          problems.push(`${locale} 的实际 SettingRow.labelOf 没有切到字典标题`);
        }
        if (hintFn.call(fake, fake.item, noSplit, noOfficial) !== table[locale].description) {
          problems.push(`${locale} 的实际 SettingRow.hintOf 没有切到字典说明`);
        }
        if (valueFn.call(fake, fake.item, noSplit, noOfficial, choiceLabelFallback, valueLabel) !== table[locale].sidebar) {
          problems.push(`${locale} 的实际 SettingRow.valueLabelOf 没有切到侧边栏文案`);
        }
      }
      fake.locale = FALLBACK;
      fake.linkCopy = () => copy(FALLBACK);
      fake.item.textValue = 'sidebar';

      // linkWritable：Host 不可写 / 只读 / 空选项都不许开。
      if (writableFn.call(fake) !== true) problems.push('linkWritable 正常态不是 true');
      fake.item.readOnly = true;
      if (writableFn.call(fake) !== false) problems.push('linkWritable 没有拒绝只读');
      fake.item.readOnly = false;
      fake.item.hostWritable = false;
      if (writableFn.call(fake) !== false) problems.push('linkWritable 没有拒绝 Host 不可写');
      fake.item.hostWritable = true;
      const savedChoices = fake.item.choices;
      fake.item.choices = [];
      if (writableFn.call(fake) !== false) problems.push('linkWritable 没有拒绝空选项');
      fake.item.choices = savedChoices;

      // linkPickerMatches：行销毁 / Host 切换 / 权限撤回 / 语言或选项变化都必须 false。
      const base = picker(1);
      const expectMatch = (label, expected) => {
        const actual = matchesFn.call(fake, base);
        if (actual !== expected) problems.push(`linkPickerMatches ${label} 期望 ${expected}，实际 ${actual}`);
      };
      fake.active = true; fake.sourceOwner = 'owner-a'; fake.locale = FALLBACK;
      fake.linkPickerId = 1; fake.item.textValue = 'sidebar'; fake.item.readOnly = false; fake.item.hostWritable = true;
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }];
      expectMatch('正常态', true);
      fake.active = false; expectMatch('旧行销毁', false); fake.active = true;
      fake.sourceOwner = 'owner-b'; expectMatch('Host/账号切换', false); fake.sourceOwner = 'owner-a';
      fake.item.readOnly = true; expectMatch('只读撤回', false); fake.item.readOnly = false;
      fake.locale = 'zh'; expectMatch('语言变化', false); fake.locale = FALLBACK;
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }];
      expectMatch('选项目录变化', false);
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }];
      fake.item.textValue = 'new-tab'; expectMatch('当前值变化', false); fake.item.textValue = 'sidebar';
      fake.linkPickerId = 2; expectMatch('旧世代', false); fake.linkPickerId = 1;

      // 真实 aboutToDisappear 回放：先打开弹窗，再让行销毁；随后旧回调必须零写。
      fake.active = true;
      fake.linkPickerId = 1;
      fake.linkPicker = picker(1, { selection: 'new-tab' });
      fake.linkPickerOpen = true;
      fake.aboutToDisappear();
      if (fake.active) problems.push('aboutToDisappear 没有把行标记为已销毁');
      if (fake.linkPicker !== undefined) problems.push('aboutToDisappear 没有释放 picker');
      const disposedSnapshot = picker(1, { selection: 'new-tab' });
      const disposedWrites = [];
      fake.onPickChoice = (key, current, selection) => { disposedWrites.push([key, current, selection]); };
      writeFn.call(fake, disposedSnapshot, SyncFrameCallback);
      if (disposedWrites.length !== 0) problems.push('aboutToDisappear 后的旧回调仍写入');

      // writeLinkSelection：旧行销毁 / Host 切换 / 权限撤回 / 语言变化 / 旧 id 都零写。
      const writes = [];
      fake.active = true;
      fake.linkPickerId = 1;
      fake.linkPicker = undefined;
      fake.linkPickerOpen = false;
      fake.onPickChoice = (key, current, selection) => { writes.push([key, current, selection]); };
      fake.active = true; fake.sourceOwner = 'owner-a'; fake.locale = FALLBACK;
      fake.item.textValue = 'sidebar'; fake.item.readOnly = false; fake.item.hostWritable = true;
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }];
      fake.linkPickerMatches = (p) => matchesFn.call(fake, p);
      const selected = picker(1, { selection: 'new-tab' });
      const writeAndReset = () => {
        writes.length = 0;
        writeFn.call(fake, selected, SyncFrameCallback);
        return writes.slice();
      };
      if (writeAndReset().length !== 1 || writes[0][1] !== 'sidebar' || writes[0][2] !== 'new-tab') {
        problems.push('正常选择没有写入 onPickChoice');
      }
      fake.active = false; if (writeAndReset().length !== 0) problems.push('旧行销毁后的回调仍写入');
      fake.active = true; fake.sourceOwner = 'owner-b';
      if (writeAndReset().length !== 0) problems.push('Host/账号切换后的回调仍写入');
      fake.sourceOwner = 'owner-a'; fake.item.readOnly = true;
      if (writeAndReset().length !== 0) problems.push('权限撤回后的回调仍写入');
      fake.item.readOnly = false; fake.locale = 'zh';
      if (writeAndReset().length !== 0) problems.push('语言变化后的回调仍写入');
      fake.locale = FALLBACK; fake.linkPickerId = 2;
      if (writeAndReset().length !== 0) problems.push('旧世代回调仍写入');
      fake.linkPickerId = 1; fake.linkPicker = {};
      if (writeAndReset().length !== 0) problems.push('已被新 picker 取代的旧回调仍写入');
      fake.linkPicker = undefined; fake.item.textValue = 'new-tab';
      if (writeAndReset().length !== 0) problems.push('与当前值相同的选择仍写入');

      // 键盘取消 / 触摸关闭 / 取消后重开：只恢复键盘打开时的焦点。
      const restores = [];
      const finishes = [];
      fake.restoreLinkButton = (p, attempt) => { restores.push([p.id, attempt]); };
      fake.writeLinkSelection = (p) => { finishes.push(p.selection); };
      fake.releaseLinkKeyboard = () => {};
      fake.active = true;
      fake.linkPicker = undefined;
      fake.linkPickerOpen = false;
      fake.linkPickerId = 0;
      fake.item.textValue = 'sidebar';
      fake.item.readOnly = false;
      fake.item.hostWritable = true;
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }];
      fake.currentLinkPicker = (p) => currentFn.call(fake, p);
      fake.closeLinkPicker = (p, r) => closeFn.call(fake, p, r);
      fake.dismissLinkPicker = (p, r) => dismissFn.call(fake, p, r);
      fake.finishLinkPicker = (p) => finishFn.call(fake, p);
      fake.toggleLinkPicker = (keyboard) => toggleFn.call(fake, keyboard);

      fake.active = false;
      if (fake.toggleLinkPicker(false) !== false || fake.linkPicker !== undefined) {
        problems.push('已销毁的行仍能打开新弹窗');
      }
      fake.active = true;

      if (fake.toggleLinkPicker(false) !== true || fake.linkPicker === undefined ||
        fake.linkPicker.keyboardOpened !== false) {
        problems.push('触摸打开没有建立非键盘 picker');
      }
      const touchPicker = fake.linkPicker;
      // 弹窗打开时 focusEntry 可能已把 keyboardActive 置 true；触摸关闭仍不能回焦。
      touchPicker.keyboardActive = true;
      fake.dismissLinkPicker(touchPicker, fake.linkReturnsFocus(touchPicker));
      fake.finishLinkPicker(touchPicker);
      if (restores.length !== 0) problems.push('触摸关闭抢了键盘焦点');
      if (fake.linkPicker !== undefined) problems.push('触摸关闭没有释放 picker');

      if (fake.toggleLinkPicker(true) !== true || fake.linkPicker === undefined ||
        fake.linkPicker.keyboardOpened !== true) {
        problems.push('键盘打开没有建立 keyboard picker');
      }
      const keyboardPicker = fake.linkPicker;
      fake.dismissLinkPicker(keyboardPicker, fake.linkReturnsFocus(keyboardPicker));
      fake.finishLinkPicker(keyboardPicker);
      if (restores.length !== 1) problems.push('键盘取消没有恢复按钮焦点');
      if (fake.linkPicker !== undefined) problems.push('键盘取消没有释放 picker');

      if (fake.toggleLinkPicker(true) !== true || fake.linkPicker === undefined ||
        fake.linkPicker.id <= keyboardPicker.id) {
        problems.push('取消后重开没有产生新的 picker 世代');
      }

      // 语言 / 来源变化走真实的上下文关闭方法：弹窗真的收起，键盘打开才回焦。
      fake.linkPickerOpen = false;
      fake.linkPicker = undefined;
      fake.linkPickerId = 11;
      const staleLocale = picker(11, { keyboardActive: true, keyboardOpened: false });
      fake.linkPicker = staleLocale;
      fake.linkPickerOpen = true;
      fake.locale = 'zh';
      fake.dismissLinkPickerForContextChange();
      if (fake.linkPickerOpen || staleLocale.returnFocus) {
        problems.push('语言变化没有主动关闭或触摸关闭仍抢焦点');
      }
      fake.linkPickerOpen = false;
      fake.linkPicker = undefined;
      fake.linkPickerId = 12;
      const keyboardStale = picker(12, { keyboardOpened: true, keyboardActive: true });
      fake.linkPicker = keyboardStale;
      fake.linkPickerOpen = true;
      fake.locale = 'zh';
      fake.dismissLinkPickerForContextChange();
      if (fake.linkPickerOpen || !keyboardStale.returnFocus) {
        problems.push('语言变化关闭后没有为键盘打开保留回焦');
      }

      // 已收起、但 onStateChange 还没到的旧世代：没有待写选择时应允许马上重开。
      fake.active = true;
      fake.locale = FALLBACK;
      fake.sourceOwner = 'owner-a';
      fake.item.textValue = 'sidebar';
      fake.item.readOnly = false;
      fake.item.hostWritable = true;
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }];
      fake.linkPickerOpen = false;
      fake.linkPicker = keyboardStale;
      fake.linkPickerId = keyboardStale.id;
      if (fake.toggleLinkPicker(false) !== true || fake.linkPicker === undefined ||
        fake.linkPicker.id <= keyboardStale.id) {
        problems.push('旧弹窗收起期间没有让新菜单可操作');
      }
      fake.linkPickerOpen = false;
      fake.linkPicker = undefined;

      // Host 不可写也走同一条零写门（不仅 readOnly）。
      fake.linkPickerOpen = false;
      fake.linkPicker = undefined;
      fake.linkPickerId = 13;
      fake.active = true;
      fake.sourceOwner = 'owner-a';
      fake.locale = FALLBACK;
      fake.item.textValue = 'sidebar';
      fake.item.readOnly = false;
      fake.item.hostWritable = false;
      fake.item.choices = [{ value: 'sidebar', label: 'sidebar' }, { value: 'new-tab', label: 'new-tab' }];
      const hostWrite = picker(13, { selection: 'new-tab' });
      writes.length = 0;
      writeFn.call(fake, hostWrite, SyncFrameCallback);
      if (writes.length !== 0) problems.push('Host 不可写后的回调仍写入');
      fake.item.hostWritable = true;

      // chooseLinkOption：触摸不要求回焦，键盘要求回焦，且必须命中当前快照选项。
      fake.linkPicker = picker(9, { keyboardOpened: false, keyboardNavigated: false, keyboardActive: true });
      fake.linkPickerOpen = true;
      fake.linkPickerId = 9;
      fake.currentLinkPicker = (p) => currentFn.call(fake, p);
      fake.closeLinkPicker = (p, r) => closeFn.call(fake, p, r);
      if (fake.chooseLinkOption(fake.linkPicker, 'new-tab') !== true ||
        fake.linkPicker.selection !== 'new-tab' || fake.linkPicker.returnFocus !== false) {
        problems.push('触摸选择没有关闭且不要求焦点');
      }
      fake.linkPicker = picker(10, { keyboardOpened: true, keyboardNavigated: false, keyboardActive: true });
      fake.linkPickerOpen = true;
      fake.linkPickerId = 10;
      fake.currentLinkPicker = (p) => currentFn.call(fake, p);
      fake.closeLinkPicker = (p, r) => closeFn.call(fake, p, r);
      if (fake.chooseLinkOption(fake.linkPicker, 'new-tab') !== true ||
        fake.linkPicker.returnFocus !== true) {
        problems.push('键盘选择没有要求恢复焦点');
      }
    } catch (error) {
      problems.push('SettingRow 真实语义回放失败：' + error.message);
    }

    // 7. SettingsGeneral / SettingsPane 的来源令牌与稳定 key。
    const general = sources.general;
    if (!general.includes("@Prop @Watch('preferenceSourceChanged') sourceOwner: string = '';")) {
      problems.push('SettingsGeneral 没有接收 Host/账号来源令牌');
    }
    // 链接行由 SettingsGeneral 里遍历 chatPreferenceItems('ui-chat.linkOpening') 的
    // ForEach 单独渲染（不再走通用分组循环），所以语言 / 来源令牌 / 稳定 key 都要在这个
    // 独立渲染点里核对；不绑定具体 @Builder 名称，避免渲染块拆分时报错漂移。
    const chatPreferenceBody = methodBody(general, 'private chatPreferenceItems(key: string)');
    if (!chatPreferenceBody.includes('item.key === key')) {
      problems.push('chatPreferenceItems 没有按稳定 item.key 过滤链接行');
    }
    if (!chatPreferenceBody.includes('usesTranscriptRows(')) {
      problems.push('chatPreferenceItems 没有复用 usesTranscriptRows 的群组归属判据');
    }
    const linkForEachAt = general.indexOf("ForEach(this.chatPreferenceItems('ui-chat.linkOpening')");
    let rowBlock = '';
    if (linkForEachAt >= 0) {
      const openAt = general.indexOf('(', linkForEachAt);
      const end = openAt < 0 ? -1 : parenEnd(general, openAt);
      if (end > openAt) rowBlock = general.slice(openAt + 1, end);
    }
    if (rowBlock.length === 0) {
      problems.push('SettingsGeneral 没有单独渲染链接打开方式行（ForEach chatPreferenceItems(ui-chat.linkOpening)）');
    } else {
      if (!rowBlock.includes('SettingRow({')) {
        problems.push('链接打开方式行的独立渲染点没有使用 SettingRow');
      }
      if (!rowBlock.includes('preferenceRow: true,')) {
        problems.push('链接打开方式行没有走 PreferenceRow 变体');
      }
      if (!rowBlock.includes('locale: this.settingsLocale(),') &&
        !rowBlock.includes("locale: key === 'ui-chat.linkOpening' ? this.settingsLocale() : 'zh',")) {
        problems.push('SettingsGeneral 没有只把实时语言传给链接打开方式行');
      }
      if (!rowBlock.includes('sourceOwner: this.linkSourceOwner(),') &&
        !rowBlock.includes("sourceOwner: key === 'ui-chat.linkOpening' ? this.linkSourceOwner() : '',")) {
        problems.push('SettingsGeneral 没有只把来源令牌传给链接打开方式行');
      }
      if (!rowBlock.includes('}, (item: SettingItem): string => item.key)')) {
        problems.push('链接行 ForEach key 不是稳定的 item.key');
      }
      if (rowBlock.includes('JSON.stringify(item)')) {
        problems.push('链接行 key 仍会被 JSON.stringify(item) 变化销毁');
      }
    }
    const linkOwnerBody = methodBody(general, 'private linkSourceOwner(): string');
    if (!linkOwnerBody.includes('this.writable') || !linkOwnerBody.includes('this.sourceOwner')) {
      problems.push('链接来源令牌没有同时带 Host 来源与通用页可写权限');
    }
    if (general.includes('JSON.stringify(item)')) {
      problems.push('SettingsGeneral 的 ForEach key 仍用 JSON.stringify(item)，会销毁行/丢焦点');
    }
    const localeBody = methodBody(general, 'private settingsLocale(): string');
    if (!localeBody.includes('desktopLanguageResolved(') || !localeBody.includes('items[0].textValue')) {
      problems.push('settingsLocale 没有复用 locale.preference 的实时值');
    }
    if (!general.includes('DesktopThemeSettings({ items: this.themeItems(), locale: this.settingsLocale(), rowGutter: this.rowGutter })')) {
      problems.push('外观 / 字体段的实时语言被改掉了');
    }
    if (!general.includes('DesktopShortcutSettingsRow({ locale: this.settingsLocale()')) {
      problems.push('快捷键入口的实时语言被改掉了');
    }
    const pane = sources.pane;
    const ownerBody = methodBody(pane, 'private settingsSourceOwner(): string');
    for (const contract of ['this.localeSourceUrl', 'identity.signedIn', 'identity.revision', 'host.authority']) {
      if (!ownerBody.includes(contract)) problems.push(`settingsSourceOwner 缺 ${contract}`);
    }
    if (!pane.includes('sourceOwner: this.settingsSourceOwner(),')) {
      problems.push('SettingsPane 没有把来源令牌传给 SettingsGeneral');
    }

    // 8. 语言行自己的旧菜单保护仍在（用户选语言时，已打开的旧菜单不能误选）。
    const language = sources.language;
    const chooseBody = methodByName(language, 'chooseOption');
    if (!chooseBody.includes('if (!this.isLiveOption(id) || !this.closePicker(picker, true)) { return false; }')) {
      problems.push('语言弹窗没有先核对仍有效选项 / 先关菜单');
    }
    if (!chooseBody.includes('this.onPickChoice(this.item.key, this.locale(), id);')) {
      problems.push('语言弹窗没有沿用原来的 onPickChoice 写入');
    }
    if (chooseBody.indexOf('isLiveOption') >= chooseBody.indexOf('onPickChoice')) {
      problems.push('语言弹窗没有在写入前核对仍有效选项');
    }
    if (!methodByName(language, 'isLiveOption').includes('for (const option of this.menuOptions())')) {
      problems.push('语言弹窗的有效选项核对不是基于当前目录');
    }
    const sourceUrlBody = methodByName(language, 'onLocaleSourceUrlChanged');
    for (const contract of ['this.cancelPicker();', 'this.generation++;', 'this.catalog = undefined;']) {
      if (!sourceUrlBody.includes(contract)) problems.push(`语言目录换代丢了 ${contract}`);
    }
    if (!methodByName(language, 'togglePicker').includes('if (!this.writable()) { return false; }')) {
      problems.push('语言弹窗丢了只读 / 权限守卫');
    }
    if (!language.includes("if (picker === undefined || this.picker !== picker) { return; }")) {
      problems.push('语言弹窗状态变化没有核对还是同一个 picker');
    }
    if (!language.includes("option.id + '|' + option.label + '|' + (this.locale() === option.id ? '1' : '0')")) {
      problems.push('语言菜单项 key 没有带选中 / 文案状态，旧菜单可能被复用');
    }

    // 9. 没有重复链接按钮 / 没有第二个链接设置。
    if (countInEntry("'desktopLinkOpening'") !== 1) {
      problems.push('链接打开方式的稳定 key 不是恰好一个');
    }
    if (countInEntry('this.LinkOpeningButton()') !== 1) {
      problems.push('链接打开方式出现了重复按钮渲染点');
    }
    if (countInEntry('this.LinkOpeningSelector()') !== 1) {
      problems.push('链接打开方式出现了重复 PreferenceRow 选择器渲染点');
    }
    for (const builder of ['LinkOpeningButton', 'LinkOpeningSelector']) {
      const body = methodByName(row, builder);
      if (!body.includes('.bindPopup(this.linkPickerOpen, this.linkPopupOptions())')) {
        problems.push(`${builder} 的链接选择器不是可控 native popup（bindPopup）`);
      }
      if (body.includes('bindMenu(')) {
        problems.push(`${builder} 的链接行仍在用旧 bindMenu`);
      }
    }
    if ((row.match(/\.bindMenu\(desktopSettingsChoiceMenu\(this\.inlineChoices\(\)\)/g) ?? []).length < 1) {
      problems.push('通用 CHOICE 行的 bindMenu 渲染点被删掉（链接行不共用它，但通用行必须仍在）');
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
    webNote = '未给 --web-locales=<locale.ts>，已跳过与随包 Web 原文的逐字核对';
  }

  if (process.argv.includes('--self-test')) {
    const sources = readAll();
    const arms = [
      {
        name: '掉一种语言（pt）',
        mutate: (value) => ({ ...value, copy: value.copy.replace("'pt': {", "'pt-broken': {") }),
      },
      {
        name: '中文标题被换成英文',
        mutate: (value) => ({ ...value, copy: value.copy.replace("title: '网页链接默认打开方式',", "title: 'Open chat links in',") }),
      },
      {
        name: '未知语言不回退英文（改回中文）',
        mutate: (value) => ({ ...value, copy: value.copy.replace("return primary ?? COPY['en'];", "return primary ?? COPY['zh'];") }),
      },
      {
        name: 'SettingRow 不再接收实时语言',
        mutate: (value) => ({ ...value, row: value.row.replace("@Prop @Watch('onLinkLocaleChanged') locale: string = 'zh';\n", '') }),
      },
      {
        name: 'SettingRow 不再接收来源令牌',
        mutate: (value) => ({ ...value, row: value.row.replace("@Prop @Watch('onLinkSourceChanged') sourceOwner: string = '';\n", '') }),
      },
      {
        name: 'SettingsGeneral 不再传来源令牌',
        mutate: (value) => ({ ...value, general: value.general.replace(
          /(ForEach\(this\.chatPreferenceItems\('ui-chat\.linkOpening'\)[\s\S]*?)sourceOwner: this\.linkSourceOwner\(\),\n/, '$1') }),
      },
      {
        name: '链接来源令牌丢掉通用页可写权限',
        mutate: (value) => ({ ...value, general: value.general.replace(
          'return `${this.sourceOwner}|w:${this.writable ? \'1\' : \'0\'}`;',
          'return this.sourceOwner;') }),
      },
      {
        name: 'SettingRow 标题退回中文硬编码',
        mutate: (value) => ({ ...value, row: value.row.replace(
          "if (item.key === 'ui-chat.linkOpening') { return this.linkCopy().title; }",
          "if (item.key === 'ui-chat.linkOpening') { return '网页链接默认打开方式'; }") }),
      },
      {
        name: '说明重新拼 Host 技术串',
        mutate: (value) => ({ ...value, row: value.row.replace(
          "if (item.key === 'ui-chat.linkOpening') { return this.linkCopy().description; }",
          "if (item.key === 'ui-chat.linkOpening') { return this.linkCopy().description + ' · ' + item.hint; }") }),
      },
      {
        name: '行销毁不失效弹窗',
        mutate: (value) => ({ ...value, row: value.row.replace(
          'this.active = false;\n    if (this.item.key === LINK_OPENING_KEY) { this.cancelLinkPicker(); }',
          'if (this.item.key === LINK_OPENING_KEY) { this.cancelLinkPicker(); }') }),
      },
      {
        name: '匹配不再检查行是否存活',
        mutate: (value) => ({ ...value, row: value.row.replace('if (!this.active || !this.linkWritable() || picker.id', 'if (!this.linkWritable() || picker.id') }),
      },
      {
        name: '匹配不再检查来源所有者',
        mutate: (value) => ({ ...value, row: value.row.replace('this.sourceOwner !== picker.sourceOwner || this.locale !== picker.locale', 'this.locale !== picker.locale') }),
      },
      {
        name: '匹配不再检查权限',
        mutate: (value) => ({ ...value, row: value.row.replace('if (!this.active || !this.linkWritable() || picker.id', 'if (!this.active || picker.id') }),
      },
      {
        name: '落盘前不检查旧世代',
        mutate: (value) => ({ ...value, row: value.row.replace(
          'if (picker.id !== this.linkPickerId || this.linkPicker !== undefined ||\n        !this.active || !this.linkPickerMatches(picker))',
          'if (this.linkPicker !== undefined ||\n        !this.active || !this.linkPickerMatches(picker))') }),
      },
      {
        name: '落盘前不检查旧 picker 已被替换',
        mutate: (value) => ({ ...value, row: value.row.replace(
          'if (picker.id !== this.linkPickerId || this.linkPicker !== undefined ||\n        !this.active || !this.linkPickerMatches(picker))',
          'if (picker.id !== this.linkPickerId ||\n        !this.active || !this.linkPickerMatches(picker))') }),
      },
      {
        name: '落盘前不检查行存活',
        mutate: (value) => ({ ...value, row: value.row.replace('!this.active || !this.linkPickerMatches(picker)) { return; }', '!this.linkPickerMatches(picker)) { return; }') }),
      },
      {
        name: '触摸关闭也抢焦点',
        mutate: (value) => ({ ...value, row: value.row.replace('return picker.keyboardOpened || picker.keyboardNavigated;', 'return true;') }),
      },
      {
        name: '键盘取消不恢复焦点',
        mutate: (value) => ({ ...value, row: value.row.replace('if (returnFocus) { this.restoreLinkButton(picker, 0); }', '') }),
      },
      {
        name: '取消后焦点不还给链接按钮',
        mutate: (value) => ({ ...value, row: value.row.replace(
          'if (!this.requestLinkFocus(LINK_BUTTON_ID) && attempt < 2)',
          'if (false && attempt < 2)') }),
      },
      {
        name: '旧行销毁后仍能打开新弹窗',
        mutate: (value) => ({ ...value, row: value.row.replace(
          'if (!this.active) { return false; }',
          '') }),
      },
      {
        name: '语言变化不主动关闭菜单',
        mutate: (value) => ({ ...value, row: value.row.replace('this.dismissLinkPicker(picker, this.linkReturnsFocus(picker));', '') }),
      },
      {
        name: '链接行仍在用旧 bindMenu',
        mutate: (value) => ({ ...value, row: value.row.replace('.bindPopup(this.linkPickerOpen, this.linkPopupOptions())', '.bindMenu(this.inlineChoices(), desktopMenuOptions(Placement.BottomRight))') }),
      },
      {
        name: '链接行 key 又被 JSON.stringify',
        mutate: (value) => ({ ...value, general: value.general.replace(
          /(ForEach\(this\.chatPreferenceItems\('ui-chat\.linkOpening'\)[\s\S]*?\}, \(item: SettingItem\): string => )item\.key\)/,
          '$1JSON.stringify(item))') }),
      },
      {
        name: '链接行不再走独立 ForEach 渲染点',
        mutate: (value) => ({ ...value, general: value.general.replace(
          "ForEach(this.chatPreferenceItems('ui-chat.linkOpening')",
          "ForEach(this.chatPreferenceItems('ui-chat.performanceUsage')") }),
      },
      {
        name: '链接行不再传实时语言',
        mutate: (value) => ({ ...value, general: value.general.replace(
          'locale: this.settingsLocale(),\n', 'locale: \'zh\',\n') }),
      },
      {
        name: 'PreferenceRow 链接选择器还在用旧 bindMenu',
        mutate: (value) => ({ ...value, row: value.row.replace(
          '.bindPopup(this.linkPickerOpen, this.linkPopupOptions()).hoverEffect(HoverEffect.None)',
          '.bindMenu(this.inlineChoices(), desktopMenuOptions(Placement.BottomRight)).hoverEffect(HoverEffect.None)') }),
      },
      {
        name: '来源令牌不再包含账号 revision',
        mutate: (value) => ({ ...value, pane: value.pane.replace('const revision: number = identity !== undefined ? identity.revision : 0;', 'const revision: number = 0;') }),
      },
      {
        name: '语言弹窗不核对仍有效选项',
        mutate: (value) => ({ ...value, language: value.language.replace(
          'if (!this.isLiveOption(id) || !this.closePicker(picker, true)) { return false; }',
          'if (!this.closePicker(picker, true)) { return false; }') }),
      },
      {
        name: '语言弹窗先写后关',
        mutate: (value) => ({ ...value, language: value.language.replace(
          'if (!this.isLiveOption(id) || !this.closePicker(picker, true)) { return false; }\n    this.onPickChoice(this.item.key, this.locale(), id);',
          'this.onPickChoice(this.item.key, this.locale(), id);\n    if (!this.isLiveOption(id) || !this.closePicker(picker, true)) { return false; }') }),
      },
      {
        name: '语言目录换代不取消旧弹窗',
        mutate: (value) => ({ ...value, language: value.language.replace('this.cancelPicker();\n    this.sourceEpoch++;', 'this.sourceEpoch++;') }),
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

  console.log('# 链接打开方式设置行语言 / 弹窗生命周期门禁');
  if (webNote.length > 0) console.log(`  ⚠ ${webNote}`);
  const problems = collectProblems(readAll(), web);
  if (problems.length === 0) {
    console.log('✅ 八语齐全、切换与未知语言回退正确；链接行改为可控 native popup；行销毁 / Host 账号切换 / 权限撤回 / 语言或选项变化均主动关闭且旧回调零写；键盘取消恢复焦点、触摸不抢焦点、取消后可重开；链接行 key 稳定且无重复按钮。');
    process.exit(0);
  }
  for (const problem of problems) console.log(`  ✗ ${problem}`);
  process.exit(1);
