#!/usr/bin/env node
/**
 * 「语言行重置后原位显示最终生效语言」门禁（独立、轻量：不编译、不装应用、不碰真机）。
 *
 * 【真机证据（两次独立复现，2026-12-05）】
 * 隔离应用、系统中文：默认语言行是「中文」；改成 English；向下滚到「网页链接默认打开方式」
 * 再滚回顶部，点语言行「重置」；等 3 秒后语言行**仍显示 English**，同一次重建里
 * 「外观」标题却已变回中文 —— 说明设置快照已回落默认，只有语言行还拿着重置前从
 * 隐藏探针读到的目录 `active`（`dshm-language-reset-repeat-20261205/after-reset.json`
 * 的语言行标题是 "Language"、值是 English，`inPlaceAfterReset=English`）。
 * 关掉再打开设置就变回中文（`restored-language.json`：标题「语言」、值「中文」、没有重置链接）。
 *
 * 【根因与修法（本门禁各钉一条）】
 *  ① 显示层把目录当**永久权威**：`catalog?.active ?? 解析(偏好)`。目录永远"有"，于是偏好
 *     被重置之后它仍然把**重置前**的 active 当现状（dump 里标题 Language + 值 English，
 *     而同一次重建的「外观」已是中文，直接证明这一点）。修法：目录的权威性带时效 ——
 *     只对"采纳它时的那个偏好值"（`catalogPreference`）负责；偏好变了就降级为字典，
 *     显示改走与设置页其余文案同源的解析，同时**重挂探针**去读变更之后的目录。
 *  ② 采样层把页面自称 `hidden` 当成**永久停表**（`stop()`），恢复只等可见性回调或世代
 *     变化。复现路径必经滚动（语言行滚出、再滚回视口）——一旦那一次读数撞上页面不可见，
 *     目录就再也不会更新，等 3 秒也等不到新目录。修法：hidden 改为退避续采，页面回到
 *     可见后的第一次 live 读数自动恢复基频（整个窗口隐藏仍由 hostVisible 停表）。
 *
 * 【本门禁钉住的行为】
 *  1. 回放（真跑纯模型，不是静态猜）：重置成功后**不加任何等待**立即显示最终生效语言；
 *     旧目录继续当字典（扩展语言的母语名不丢），新目录回来后接管且**不出现 A→B→A 闪动**。
 *  2. 回放：写入失败 / 同值提交 / 重载导致的对象重建都不改显示、也不重建探针。
 *  3. 回放：旧 Host 与滞后目录的回报必须按世代拒绝（`settings` 换了 Host 也一样）。
 *  4. 回放（真跑 `parseDesktopLocaleCatalog`）：qaa 注册 / 移除 / 回归 / 卸载回退；
 *     目录 `active` 因插件卸载回退到 en 时，**按目录显示 en**，不按语言 id 猜。
 *  5. 回放：目录在偏好不变时实时变化（运行时 addLanguage）⇒ 跟着目录走。
 *  6. 接线：语言行只用单一投影、偏好真变才重建探针；探针 hidden 分支不得停表。
 *
 * 用法：
 *   node tools/check-language-reset-display.mjs            # 回放 + 接线
 *   node tools/check-language-reset-display.mjs --self-test  # 变异对照臂必须判红
 *
 * 根目录由脚本路径推导，不依赖调用方 cwd。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  model: 'entry/src/main/ets/desktop/DesktopLanguagePreferenceModel.ets',
  row: 'entry/src/main/ets/desktop/DesktopLanguagePreference.ets',
  provider: 'entry/src/main/ets/desktop/DesktopLocaleProvider.ets',
  catalog: 'entry/src/main/ets/desktop/DesktopLocaleCatalog.ets',
  script: 'entry/src/main/ets/desktop/DesktopLocaleProviderScript.ets',
  sessionMenu: 'entry/src/main/ets/desktop/DesktopSessionMenu.ets',
};

const MODEL_EXPORTS = [
  'desktopLanguageView', 'desktopLanguagePreferenceChanged', 'desktopLocaleReportAccepted',
  'desktopLanguageLabel', 'desktopLanguageTitle', 'desktopLanguageResolved',
];

/* ─────────────────────────── 载入（真跑源码） ─────────────────────────── */

/** 去掉 import 行与 `export` 关键字，把 .ets 交给 TypeScript 擦除类型后当纯 JS 跑。 */
function pureBody(source) {
  return source
    .split('\n')
    .filter((line) => !line.trim().startsWith('import '))
    .join('\n')
    .replaceAll('\nexport ', '\n')
    .replace(/^export /, '');
}

function loadPure(source, params, args, returns) {
  const js = stripTypeScriptTypes(pureBody(source), { mode: 'strip' });
  const factory = new Function(...params, `${js}\nreturn { ${returns.join(', ')} };`);
  return factory(...args);
}

/** `JsonValue.ets` 的取值口径：类型不符一律 undefined，绝不抛。 */
const JSON_HELPERS = {
  getString: (source, key) => (source !== null && typeof source === 'object' && !Array.isArray(source) &&
    typeof source[key] === 'string' ? source[key] : undefined),
  getNumber: (source, key) => (source !== null && typeof source === 'object' && !Array.isArray(source) &&
    typeof source[key] === 'number' && !Number.isNaN(source[key]) ? source[key] : undefined),
  getArray: (source, key) => (source !== null && typeof source === 'object' && !Array.isArray(source) &&
    Array.isArray(source[key]) ? source[key] : undefined),
  parseJson: (text) => {
    try {
      return JSON.parse(text);
    } catch (_) {
      return undefined;
    }
  },
};

/** 回放用的「系统语言顺序」：与 ondevice 证据一致（系统中文、偏好列表 zh 优先）。 */
const SYSTEM_LANGUAGES = ['zh-Hans', 'en-US'];

function build(sources) {
  const sessionMenu = loadPure(sources.sessionMenu, [], [], ['desktopSessionMenuExplicit', 'desktopSessionMenuLocale']);
  const script = loadPure(sources.script, [], [], ['DESKTOP_LOCALE_MAX_OPTIONS', 'DESKTOP_LOCALE_LABEL_BUDGET']);
  const i18n = {
    System: {
      getPreferredLanguageList: () => SYSTEM_LANGUAGES.slice(),
      getSystemLanguage: () => 'zh',
    },
  };
  const model = loadPure(
    sources.model,
    ['i18n', 'desktopSessionMenuExplicit', 'desktopSessionMenuLocale'],
    [i18n, sessionMenu.desktopSessionMenuExplicit, sessionMenu.desktopSessionMenuLocale],
    MODEL_EXPORTS,
  );
  const catalog = loadPure(
    sources.catalog,
    ['getArray', 'getNumber', 'getString', 'parseJson', 'DESKTOP_LOCALE_LABEL_BUDGET', 'DESKTOP_LOCALE_MAX_OPTIONS'],
    [JSON_HELPERS.getArray, JSON_HELPERS.getNumber, JSON_HELPERS.getString, JSON_HELPERS.parseJson,
      script.DESKTOP_LOCALE_LABEL_BUDGET, script.DESKTOP_LOCALE_MAX_OPTIONS],
    ['parseDesktopLocaleCatalog', 'sameDesktopLocaleCatalog'],
  );
  return { model, catalog };
}

/* ────────────────────────────── 夹具 ────────────────────────────── */

/**
 * 随包 WebUI 的八个内置语言（label 与 addLanguage 逐字一致）。
 * 页面快照里除根语言 en 之外**每条都必须带 fallback**（目录解析的硬前提，见
 * `DesktopLocaleCatalog.readOption`），WebUI 的 `addLanguage` 也是这么注册的。
 */
const BUNDLED = [
  { id: 'zh', label: '中文', fallback: 'en' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語', fallback: 'en' },
  { id: 'es', label: 'Español', fallback: 'en' },
  { id: 'fr', label: 'Français', fallback: 'en' },
  { id: 'de', label: 'Deutsch', fallback: 'en' },
  { id: 'ru', label: 'Русский', fallback: 'en' },
  { id: 'pt', label: 'Português', fallback: 'en' },
];

/** 运行时 addLanguage 的扩展语言：非 en 条目必须挂 fallback（这里挂 en）。 */
const QAA = { id: 'qaa', label: 'Qaa', fallback: 'en' };

function catalogOf(active, title, options, revision = 1) {
  return { revision, active, title, options };
}

const ZH_TITLE = '语言';
const EN_TITLE = 'Language';

/** 回放里的「设置项原值」形态：与 `locale` 命名空间投影一致，重置后是空串。 */
const EN_CATALOG = catalogOf('en', EN_TITLE, BUNDLED);
const ZH_CATALOG = catalogOf('zh', ZH_TITLE, BUNDLED);
const QAA_UNLOADED_CATALOG = catalogOf('en', EN_TITLE, BUNDLED.concat([QAA]));

/* ────────────────────────────── 断言工具 ────────────────────────────── */

function viewSignature(view) {
  return `${view.locale}/${view.label}/${view.title}`;
}

/** 显示序列里不许出现「改了又改回去」：任一时间点之后不得回到更早出现过的签名。 */
function expectNoFlipFlop(problems, label, views) {
  const seen = [];
  for (let index = 0; index < views.length; index += 1) {
    const signature = viewSignature(views[index]);
    if (seen.includes(signature) && index > 0 && signature !== viewSignature(views[index - 1])) {
      problems.push(`${label}：显示出现回跳（第 ${index + 1} 帧回到「${signature}」），属于用户可见的闪动`);
    }
    seen.push(signature);
  }
}

/* ───────────────────────── 源码定位（接线断言用） ───────────────────────── */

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

/** 取一个方法体（`private name(...)` 之后第一个 `{` 到配平处）。 */
function methodBody(source, signature) {
  const at = source.indexOf(signature);
  if (at < 0) return '';
  const openAt = source.indexOf('{', at + signature.length);
  if (openAt < 0) return '';
  const end = spanEnd(source, openAt);
  return end < 0 ? '' : source.slice(openAt + 1, end - 1);
}

/** 取一个 `if (...) {` 分支体。 */
function branchBody(source, signature) {
  const at = source.indexOf(signature);
  if (at < 0) return '';
  const openAt = source.indexOf('{', at);
  if (openAt < 0) return '';
  const end = spanEnd(source, openAt);
  return end < 0 ? '' : source.slice(openAt + 1, end - 1);
}

/* ────────────────────────────── 主判据 ────────────────────────────── */

export function collectProblems(rawSources = readAll()) {
  const problems = [];
  for (const [key, relative] of Object.entries(FILES)) {
    if ((rawSources[key] ?? '').length === 0) { problems.push(`缺少 ${relative}`); }
  }
  if (problems.length > 0) { return problems; }

  let model;
  let catalog;
  try {
    ({ model, catalog } = build(rawSources));
  } catch (error) {
    problems.push('纯模型/目录解析实际回放失败：' + error.message);
    return problems;
  }

  /* ── 1. 真机复现的那条：重置成功后原位显示最终生效语言，且不闪动 ── */

  const frames = [];
  const before = model.desktopLanguageView('en', EN_CATALOG, 'en');
  frames.push(before);
  if (before.locale !== 'en' || before.title !== EN_TITLE) {
    problems.push(`重置前应显示 English / Language，实为 ${viewSignature(before)}`);
  }

  // 成功重置：`settings/unset` 删掉用户层，设置快照回落到 `value:{}` ⇒ 偏好空串；
  // 这时旧目录（active=en）还是重置前读到的，权威性必须立即失效。
  const afterReset = model.desktopLanguageView('', EN_CATALOG, 'en');
  frames.push(afterReset);
  if (afterReset.locale !== 'zh' || afterReset.label !== '中文' || afterReset.title !== ZH_TITLE) {
    problems.push(`重置成功后立即显示应为中文/中文/语言，实为 ${viewSignature(afterReset)}（仍拿重置前目录的 active 当现状）`);
  }
  if (afterReset.fromCatalog) {
    problems.push('重置后仍把显示标成"来自目录"（会让人以为旧快照就是现状）');
  }
  if (model.desktopLanguagePreferenceChanged('en', '') !== true) {
    problems.push('偏好 en → 空没有被判成"真的变了"，探针不会重建，目录会一直停在快照上');
  }

  // 旧世代的迟到目录：必须拒绝，且不改变当前显示。
  if (model.desktopLocaleReportAccepted(3, 4, true)) {
    problems.push('旧世代的目录回报被采纳了（会把重置前的 active 又盖回来）');
  }
  const stillAfterLate = model.desktopLanguageView('', EN_CATALOG, 'en');
  frames.push(stillAfterLate);
  if (viewSignature(stillAfterLate) !== viewSignature(afterReset)) {
    problems.push('迟到的旧世代目录改变了显示');
  }

  // 重建后的探针读到最终生效值（系统中文）并且带回 zh 字典。
  const afterRecheck = model.desktopLanguageView('', ZH_CATALOG, '');
  frames.push(afterRecheck);
  if (viewSignature(afterRecheck) !== 'zh/中文/语言') {
    problems.push(`重建后的目录接管后应为中文/中文/语言，实为 ${viewSignature(afterRecheck)}`);
  }
  expectNoFlipFlop(problems, '重置回放', frames);

  /* ── 2. 失败 / 同值 / 设置重载：不得改变显示、不得重建探针 ── */

  if (model.desktopLanguagePreferenceChanged('en', 'en')) {
    problems.push('同值（en → en）被判成变了，会白白重建探针');
  }
  if (model.desktopLanguagePreferenceChanged('en', ' EN ')) {
    problems.push('trim/大小写差异被判成变了，会白白重建探针');
  }
  const failed = model.desktopLanguageView('en', EN_CATALOG, 'en');
  if (viewSignature(failed) !== 'en/English/Language') {
    problems.push('写入失败（偏好没变）时显示被改动了');
  }
  // 冲突回滚：宿主把值改回它真正持有的 zh ⇒ 视为真变化，显示跟随宿主。
  const conflicted = model.desktopLanguageView('zh', EN_CATALOG, 'en');
  if (conflicted.locale !== 'zh' || conflicted.label !== '中文') {
    problems.push('冲突后宿主值为 zh 时，语言行没有跟着宿主值走');
  }

  /* ── 3. 旧 Host / 换来源：只有"有来源且世代一致"才采纳 ── */

  if (model.desktopLocaleReportAccepted(4, 4, false)) {
    problems.push('没有目录来源（手机 / 其他分区）时仍采纳了探针回报');
  }
  if (!model.desktopLocaleReportAccepted(4, 4, true)) {
    problems.push('当前世代的回报被拒绝了（目录永远收不到）');
  }
  if (model.desktopLocaleReportAccepted(2, 4, true)) {
    problems.push('旧 Host（旧世代）的回报被采纳了');
  }
  // 换来源时旧目录被清空：显示回落到随包八语，且不抛。
  const switched = model.desktopLanguageView('ja', undefined, '');
  if (viewSignature(switched) !== 'ja/日本語/言語') {
    problems.push(`换 Host 后（目录尚未到）应回落随包八语，实为 ${viewSignature(switched)}`);
  }

  /* ── 4. qaa：注册 / 移除 / 回归 / 卸载回退 / 不按 id 猜 ── */

  const liveQaa = catalog.parseDesktopLocaleCatalog(JSON.stringify({
    state: 'live', revision: 9, active: 'qaa', title: EN_TITLE, options: BUNDLED.concat([QAA]),
  }));
  if (liveQaa === undefined || liveQaa.active !== 'qaa') {
    problems.push('qaa 注册后无法从页面读数解析出目录');
  }
  const qaaView = model.desktopLanguageView('qaa', liveQaa, 'qaa');
  if (viewSignature(qaaView) !== 'qaa/Qaa/Language') {
    problems.push(`偏好 qaa 且目录 active=qaa 时应显示 Qaa，实为 ${viewSignature(qaaView)}`);
  }

  // 插件卸载：qaa 条目还在（WebUI 保留依赖项），运行时回退到 en ⇒ active 变 en。
  const unloaded = catalog.parseDesktopLocaleCatalog(JSON.stringify({
    state: 'live', revision: 10, active: 'en', title: EN_TITLE, options: BUNDLED.concat([QAA]),
  }));
  if (unloaded === undefined || unloaded.active !== 'en') {
    problems.push('qaa 卸载后的目录解析失败');
  }
  const fallbackView = model.desktopLanguageView('qaa', unloaded, 'qaa');
  if (viewSignature(fallbackView) !== 'en/English/Language') {
    problems.push(`qaa 卸载回退后必须显示目录真实生效的 English，不得按 id 猜成 Qaa/系统语言，实为 ${viewSignature(fallbackView)}`);
  }
  if (!fallbackView.fromCatalog) {
    problems.push('目录仍然可用（active=en）时，显示却没有标记为来自目录');
  }

  // 但卸载后如果用同一个 fallback 链的依赖项（qaa 的 fallback 插件不见了）仍要能解析。
  const dangling = catalog.parseDesktopLocaleCatalog(JSON.stringify({
    state: 'live', revision: 11, active: 'en', title: EN_TITLE,
    options: BUNDLED.concat([{ id: 'xx', label: 'Xx', fallback: 'ja' }]).filter((row) => row.id !== 'ja'),
  }));
  if (dangling === undefined) {
    problems.push('fallback 插件卸载后，依赖项被整体判成非法（WebUI 会保留它并回退 en）');
  }

  // 回归：qaa 被重新注册，active 回到 qaa。
  const reRegistered = catalog.parseDesktopLocaleCatalog(JSON.stringify({
    state: 'live', revision: 12, active: 'qaa', title: EN_TITLE, options: BUNDLED.concat([QAA]),
  }));
  if (reRegistered === undefined || reRegistered.active !== 'qaa') {
    problems.push('qaa 重新注册后目录没有回来');
  }
  if (viewSignature(model.desktopLanguageView('qaa', reRegistered, 'qaa')) !== 'qaa/Qaa/Language') {
    problems.push('qaa 回归后显示没有回到 Qaa');
  }

  // active 指向目录里不存在的 id（移除当前语言）⇒ 整体判非法，安全回落到端侧解析。
  const removedActive = catalog.parseDesktopLocaleCatalog(JSON.stringify({
    state: 'live', revision: 13, active: 'qaa', title: EN_TITLE, options: BUNDLED,
  }));
  if (removedActive !== undefined) {
    problems.push('active 不在 options 里的目录被接受了（会显示一个已移除的语言）');
  }
  if (viewSignature(model.desktopLanguageView('qaa', removedActive, 'qaa')) !== 'zh/中文/语言') {
    problems.push('目录不可用且偏好仍是 qaa 时，显示没有回落到端侧解析结果');
  }

  // 偏好刚换成扩展语言、旧目录里已经有该 id：先借旧目录的母语名，不等新目录。
  const movedToQaa = model.desktopLanguageView('qaa', QAA_UNLOADED_CATALOG, 'en');
  if (viewSignature(movedToQaa) !== 'qaa/Qaa/Language') {
    problems.push(`偏好切到 qaa（旧目录里已有该 id）时应先借旧目录的母语名 Qaa，实为 ${viewSignature(movedToQaa)}`);
  }

  /* ── 5. 偏好不变、目录实时变化（运行时 addLanguage）⇒ 跟着目录走 ── */

  const liveChanged = model.desktopLanguageView('en', QAA_UNLOADED_CATALOG, 'en');
  if (liveChanged.locale !== 'en') {
    problems.push('偏好不变、目录 active 变化时显示没有跟随目录');
  }
  const extended = model.desktopLanguageView('zh', catalogOf('zh', ZH_TITLE, BUNDLED.concat([QAA])), 'zh');
  if (viewSignature(extended) !== 'zh/中文/语言') {
    problems.push('目录里多出扩展语言后，当前值/标题被带偏了');
  }
  if (!catalog.sameDesktopLocaleCatalog(liveQaa, catalog.parseDesktopLocaleCatalog(JSON.stringify({
    state: 'live', revision: 99, active: 'qaa', title: EN_TITLE, options: BUNDLED.concat([QAA]),
  })))) {
    problems.push('同内容、仅 revision 变化被判成不同（等价发布会被反复重绘）');
  }

  /* ── 6. 接线：语言行只用单一投影，偏好真变才重建；探针 hidden 不再停表 ── */

  const row = rawSources.row;
  if (!row.includes("@Prop @Watch('onItemChanged') item")) {
    problems.push('语言行没有 @Watch 监听设置项：偏好变了也不会重建探针，目录永远停在重置前');
  }
  const viewBody = methodBody(row, 'private view(): DesktopLanguageView');
  if (!viewBody.includes('desktopLanguageView(this.item.textValue, this.catalog, this.catalogPreference)')) {
    problems.push('语言行显示没有走 desktopLanguageView（值/母语名/标题会各取各的来源）');
  }
  if (row.includes('desktopLanguageResolved(') || row.includes('catalog?.active')) {
    problems.push('语言行里还留着"目录 active 优先 / 直接按 id 解析"的旧路径');
  }
  const itemChanged = methodBody(row, 'private onItemChanged(): void');
  if (!itemChanged.includes('desktopLanguagePreferenceChanged(this.lastPreference, next)')) {
    problems.push('onItemChanged 没有用 desktopLanguagePreferenceChanged 判"真的变了"（对象重建会反复重建探针）');
  }
  if (!itemChanged.includes('return') || !itemChanged.includes('this.reseedCatalog()')) {
    problems.push('onItemChanged 缺少"没变就返回 / 变了才重建探针"的分支');
  }
  const reseed = methodBody(row, 'private reseedCatalog(): void');
  if (!reseed.includes('this.generation++')) {
    problems.push('reseedCatalog 没有递增世代，探针不会重建，旧目录无法换成新目录');
  }
  if (!reseed.includes('this.localeSourceUrl.length === 0')) {
    problems.push('reseedCatalog 没有判"有没有目录来源"');
  }
  if (reseed.includes('this.catalog = undefined')) {
    problems.push('reseedCatalog 把旧目录整个丢掉：扩展语言的母语名会在重建期间退化成英文兜底');
  }
  if (reseed.includes('this.catalogPreference')) {
    problems.push('reseedCatalog 改写了"采纳目录时的偏好"：旧目录会重新变成权威，重置后又显示旧语言');
  }
  if (reseed.includes('cancelPicker')) {
    problems.push('reseedCatalog 顺手作废菜单：用户选完语言后焦点回不到按钮（picker 的世代必须只跟换 Host 走）');
  }
  if (row.includes('picker.generation')) {
    problems.push('菜单生命周期还绑在目录世代上：偏好一变就作废菜单/丢焦点');
  }
  const accept = methodBody(row, 'private acceptCatalog(catalog: DesktopLocaleCatalog | undefined, reported: number): void');
  if (!accept.includes('desktopLocaleReportAccepted(reported, this.generation, this.localeSourceUrl.length > 0)')) {
    problems.push('acceptCatalog 没有走世代 + 来源校验（旧 Host 的迟到目录会串进来）');
  }
  if (!accept.includes('this.catalogPreference = catalog === undefined ?')) {
    problems.push('acceptCatalog 没有把"采纳时的偏好"记下来，后续无法判断目录是否滞后');
  }
  const sourceChanged = methodBody(row, 'private onLocaleSourceUrlChanged(): void');
  if (!sourceChanged.includes('this.generation++') || !sourceChanged.includes('this.catalog = undefined')) {
    problems.push('换来源时没有清空旧目录 / 递增世代');
  }

  const provider = rawSources.provider;
  const hiddenBranch = branchBody(provider, 'if (state === STATE_HIDDEN)');
  if (hiddenBranch.length === 0) {
    problems.push('探针缺少 STATE_HIDDEN 分支');
  } else {
    if (hiddenBranch.includes('this.stop()')) {
      problems.push('探针把页面自称 hidden 当成永久停表（滚动裁切后可见性回调可能不再来，目录会冻结）');
    }
    if (!hiddenBranch.includes('this.noteMiss()')) {
      problems.push('探针 hidden 分支没有走退避续采');
    }
  }
  const sample = methodBody(provider, 'private async sample(): Promise<void>');
  if (sample.split('this.current(run, epoch)').length - 1 < 2) {
    problems.push('探针采样把 await 前后的世代校验拆掉了（迟到的旧文档读数会混进来）');
  }

  return problems;
}

function readAll() {
  const sources = {};
  for (const [key, relative] of Object.entries(FILES)) {
    const path = join(ROOT, relative);
    sources[key] = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : '';
  }
  return sources;
}

/* ─────────────────────────────── 自检 ─────────────────────────────── */

const MUTATIONS = [
  {
    name: '目录永远权威（不再看采纳时的偏好）',
    mutate: (sources) => ({ ...sources, model: sources.model.replace(
      'catalog !== undefined && localeKey(catalogPreference) === localeKey(preference)',
      'catalog !== undefined') }),
  },
  {
    name: '重置后仍拿旧目录标题（标题/值不同源）',
    mutate: (sources) => ({ ...sources, model: sources.model.replace(
      "    title: desktopLanguageTitle(locale),\n    fromCatalog: false",
      "    title: catalog !== undefined ? catalog.title : desktopLanguageTitle(locale),\n    fromCatalog: false") }),
  },
  {
    name: '不用目录 active 判生效语言（改按偏好 id 猜）',
    mutate: (sources) => ({ ...sources, model: sources.model.replace(
      '      locale: catalog.active,\n      label: label,',
      '      locale: desktopLanguageResolved(preference),\n      label: label,') }),
  },
  {
    name: '旧目录只剩兜底、不再当字典（qaa 退化成英文）',
    mutate: (sources) => ({ ...sources, model: sources.model.replace(
      '  if (catalog !== undefined && localeKey(preference).length > 0) {',
      '  if (catalog !== undefined && localeKey(preference).length > 0 && false) {') }),
  },
  {
    name: '同值/大小写差异也判成变了',
    mutate: (sources) => ({ ...sources, model: sources.model.replace(
      'return localeKey(previous) !== localeKey(next);',
      'return previous !== next;') }),
  },
  {
    name: '回报不校验来源',
    mutate: (sources) => ({ ...sources, model: sources.model.replace(
      'return hasSource && reported === generation;',
      'return reported === generation;') }),
  },
  {
    name: '语言行不监听设置项（偏好变了不重建探针）',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      "@Prop @Watch('onItemChanged') item", '@Prop item') }),
  },
  {
    name: '语言行退回"目录 active 优先"',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      'return desktopLanguageView(this.item.textValue, this.catalog, this.catalogPreference);',
      'return this.catalog !== undefined ? { locale: this.catalog.active, label: this.catalog.active, title: this.catalog.title, fromCatalog: true } : desktopLanguageView(this.item.textValue, undefined, \'\');') }),
  },
  {
    name: '重建探针时丢掉旧目录（扩展语言母语名退化）',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      '    this.generation++;\n  }\n\n  private acceptCatalog',
      '    this.generation++;\n    this.catalog = undefined;\n  }\n\n  private acceptCatalog') }),
  },
  {
    name: '不递增世代（旧目录永远换不掉）',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      '    this.generation++;\n  }\n\n  private acceptCatalog',
      '  }\n\n  private acceptCatalog') }),
  },
  {
    name: '重建探针时把采纳时的偏好清零（旧目录又变成"权威"）',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      '    this.generation++;\n  }\n\n  private acceptCatalog',
      "    this.generation++;\n    this.catalogPreference = '';\n  }\n\n  private acceptCatalog") }),
  },
  {
    name: '采纳回报不校验世代（旧 Host 串页）',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      'if (!desktopLocaleReportAccepted(reported, this.generation, this.localeSourceUrl.length > 0)) { return; }',
      'if (this.localeSourceUrl.length === 0) { return; }') }),
  },
  {
    name: '偏好变化时顺手作废菜单（选完语言焦点回不去）',
    mutate: (sources) => ({ ...sources, row: sources.row.replace(
      '    // 只推进目录世代；已打开/待回收焦点的菜单不动（菜单内容没变，见 sourceEpoch）。\n    this.generation++;',
      '    this.cancelPicker();\n    this.generation++;') }),
  },
  {
    name: '菜单世代并回目录世代（偏好一变菜单就失效）',
    mutate: (sources) => ({ ...sources, row: sources.row
      .replaceAll('picker.sourceEpoch === this.sourceEpoch', 'picker.generation === this.generation') }),
  },
  {
    name: '探针 hidden 又停表',
    mutate: (sources) => ({ ...sources, provider: sources.provider.replace(
      '      this.noteMiss();\n      return;',
      '      this.stop();\n      return;') }),
  },
  {
    name: '探针采样拆掉 await 后的世代校验',
    mutate: (sources) => ({ ...sources, provider: sources.provider.replace(
      'if (!this.current(run, epoch) || !this.hostVisible || !this.acceptDocument(this.controller.getUrl())) {',
      'if (!this.hostVisible || !this.acceptDocument(this.controller.getUrl())) {') }),
  },
];

if (process.argv.includes('--self-test')) {
  const sources = readAll();
  let failures = 0;
  for (const arm of MUTATIONS) {
    let problems;
    try {
      problems = collectProblems(arm.mutate(sources));
    } catch (error) {
      problems = ['回放抛错：' + error.message];
    }
    if (problems.length === 0) {
      failures += 1;
      console.log(`  ✗ 对照臂没判红：${arm.name}`);
    } else {
      console.log(`  ✓ 对照臂判红：${arm.name}（${problems.length} 条，首条：${problems[0]}）`);
    }
  }
  console.log(`# 对照臂 ${MUTATIONS.length - failures}/${MUTATIONS.length} 通过`);
  process.exit(failures === 0 ? 0 : 1);
}

console.log('# 语言行重置回放 / 接线门禁');
const problems = collectProblems(readAll());
if (problems.length === 0) {
  console.log('✅ 重置成功后原位立即显示最终生效语言（旧目录只当字典、不闪动）；失败/同值/换来源不误改；');
  console.log('   qaa 注册/移除/回归与卸载回退按目录判定、不按 id 猜；探针 hidden 不再永久停表。');
  process.exit(0);
}
for (const problem of problems) console.log(`  ✗ ${problem}`);
process.exit(1);
