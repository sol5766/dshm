#!/usr/bin/env node
/**
 * 手机壳第 12 轮 follow-up 门禁（R12-5 复核发现落地）。
 *
 * 【钉什么】
 *   P1  N3 状态闸门：webThemeReported 接管判据；启动期第二次系统切换仍生效；
 *       非 READY / web 未上报时 AppStorage 外观键写空串（不锁陈旧值）；onPhaseChanged 不再重放陈旧 themeMode。
 *   P2  扫描按钮 8 语言 + findPlus 结构兜底（aria-haspopup=listbox / _add）+ 禁用态镜像；
 *       无 [data-composer-seat] input[type=file] 或 disabled 时不调 startScan。
 *   P6  pendingScanMode 3s TTL，过期不污染普通文件选择。
 *   P3  新建会话 8 语言。
 *   P4  侧栏 8 语言 + 点击意图结构兜底（data-sidebar-opener / data-sidebar-toggle；第 14 轮 F1 起禁止裸 _toggle）+ 快滑左右开栏 8 语言。
 *   P5  插件详情返回 8 语言 + 前缀/后缀兜底恢复 detail !== null 门控（第 14 轮 R-05/F2）。
 *   P7  工作区浮层嵌套 Scroll 加 nestedScroll。
 *   P8  浮层提示先挂载后播报（open=true 先于 note，note 延迟到焦点落位后）。
 *   P9  reassertWindowChrome / 主题切换重放使用采样 pageBg（dshPageBg），不被固定 chrome 色覆写。
 *   P12 CloudSyncSettings 开关可读名资源化（platform HAR base/en）。
 *   P13 ShareReceiverAbility description 走 $string（base/en 均有键）。
 *   P14 phone 未引用的 sidebar_toggle.svg 不再存在。
 *
 * 用法：
 *   node tools/check-phone-shell-parity-3.mjs
 *   node tools/check-phone-shell-parity-3.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */

import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
function read(rel) {
  return readFileSync(ROOT + '/' + rel, 'utf8');
}
function stripTs(code) {
  if (typeof nodeModule.stripTypeScriptTypes !== 'function') {
    throw new Error('需要 Node 22+（node:module.stripTypeScriptTypes 不可用）');
  }
  return nodeModule.stripTypeScriptTypes(code, { mode: 'strip' });
}

function load() {
  return {
    web: read('phone/src/main/ets/pages/WebApp.ets'),
    entry: read('phone/src/main/ets/entryability/EntryAbility.ets'),
    cloud: read('platform/src/main/ets/view/CloudSyncSettings.ets'),
    moduleJson: read('phone/src/main/module.json5'),
    base: read('phone/src/main/resources/base/element/string.json'),
    en: read('phone/src/main/resources/en_US/element/string.json'),
    platformBase: read('platform/src/main/resources/base/element/string.json'),
    platformEn: read('platform/src/main/resources/en_US/element/string.json'),
    phoneToggleSvg: existsSync(ROOT + '/phone/src/main/resources/base/media/sidebar_toggle.svg'),
  };
}

/* 按花括号切函数体（忽略字符串/注释里的括号）。 */
function extractFn(src, name) {
  const re = new RegExp('\\n  (?:private )?' + name + '\\([^\\n]*\\)[^{\\n]*\\{');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index + 1;
  let depth = 0;
  let quote = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); i = nl < 0 ? src.length : nl; continue; }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}

/* 切出顶层 JS function（用于 SCAN_SHIM_JS 内的小函数） */
function extractJsFn(src, name) {
  const re = new RegExp('\\n  function ' + name + '\\([^\\n]*\\) \\{');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index + 1;
  let depth = 0;
  let quote = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); i = nl < 0 ? src.length : nl; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}

function scanRegion(web) {
  const at = web.indexOf('const SCAN_SHIM_JS: string = `');
  if (at < 0) return '';
  return web.slice(at, web.indexOf('`;\n', at + 30) + 3);
}

function evaluate(src) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const web = src.web;
  const entry = src.entry;
  const scan = scanRegion(web);

  /* ---------- P1 状态闸门 ---------- */
  const onCfg = extractFn(web, 'onSystemConfigChanged');
  need('P1', /private webThemeReported: boolean = false;/.test(web), '缺 webThemeReported 字段');
  need('P1', /this\.webThemeReported = true;/.test(web), 'themeBridge 回调未置 webThemeReported=true');
  need('P1', /this\.phase !== WebPhase\.READY \|\| !this\.webThemeReported/.test(onCfg), 'onSystemConfigChanged 接管判据未改为 READY+webThemeReported');
  need('P1', !/this\.systemBarApplied === ''/.test(onCfg), 'onSystemConfigChanged 仍用 systemBarApplied 空串当接管判据');
  const applyTheme = extractFn(web, 'applySystemBarTheme');
  need('P1', /AppStorage\.setOrCreate<string>\(KEY_APPEARANCE_MODE, ''\)/.test(applyTheme), '非接管态未把外观键清空（AppStorage 残留具体模式）');
  need('P1', /if \(this\.phase === WebPhase\.READY && this\.webThemeReported\) \{\s*AppStorage\.setOrCreate<string>\(KEY_APPEARANCE_MODE, mode\)/.test(applyTheme), 'AppStorage 发布未按 READY+webThemeReported 门控');
  const onPhase = extractFn(web, 'onPhaseChanged');
  need('P1', /this\.phase === WebPhase\.READY && this\.webThemeReported/.test(onPhase) && /this\.applySystemBarTheme\(this\.systemAppearance\(\)\)/.test(onPhase), 'onPhaseChanged 未按接管态分流（ERROR/启动期按系统外观）');

  /* ---------- P9 pageBg 跨层 ---------- */
  const applyPage = extractFn(web, 'applyPageBackground');
  need('P9', /AppStorage\.setOrCreate<string>\('dshPageBg', hex\)/.test(applyPage), 'applyPageBackground 未发布 dshPageBg');
  need('P9', /AppStorage\.setOrCreate<string>\('dshPageBg', ''\)/.test(applyTheme), '主题切换未清空 dshPageBg');
  need('P9', /replayPageBackground\(\)/.test(onCfg) && /setWindowBackgroundColor\(bg\)/.test(extractFn(web, 'replayPageBackground')), 'onSystemConfigChanged 未重放采样 pageBg');
  const reassert = extractFn(entry, 'reassertWindowChrome');
  need('P9', /AppStorage\.get<string>\('dshPageBg'\)/.test(reassert) && /#\[0-9A-Fa-f\]\{6\}/.test(reassert), 'reassertWindowChrome 未读取/校验 dshPageBg');
  need('P9', /setWindowBackgroundColor\(replayBg\)/.test(reassert) && !/setWindowBackgroundColor\(chrome\.bg\)/.test(reassert), 'reassertWindowChrome 仍写固定 chrome.bg');

  /* ---------- P2 扫描语言/结构/禁用/点击守卫 ---------- */
  const titles = extractJsFn(scan, 'scanTitles');
  const langFn = extractJsFn(scan, 'scanLang');
  need('P2', langFn.length > 0 && titles.length > 0, 'SCAN_SHIM 缺 scanLang/scanTitles');
  for (const code of ['ja', 'de', 'fr', 'es', 'ru', 'pt']) {
    need('P2', titles.includes("lang === '" + code + "'"), `扫描按钮缺 ${code} 文案分支`);
  }
  need('P2', ["zh ? '扫描文档' : 'Scan document'", "zh ? '提取表格' : 'Extract table'"].every((x) => titles.includes(x)), '旧 zh/en 三元字面量丢失');
  const findPlus = extractJsFn(scan, 'findPlus');
  need('P2', /aria-haspopup'\) === 'listbox'/.test(findPlus), 'findPlus 缺 aria-haspopup=listbox 结构兜底');
  need('P2', /_add/.test(findPlus), 'findPlus 缺 _add 类结构兜底');
  need('P2', findPlus.includes("label.indexOf('Add files') >= 0"), '旧 Add files 字面量丢失');
  const clickAt = scan.indexOf("btn.addEventListener('click', function () {");
  const clickBody = clickAt < 0 ? '' : scan.slice(clickAt, scan.indexOf('});', clickAt) + 3);
  need('P2', /document\.querySelector\('\[data-composer-seat\] input\[type=file\]'\)/.test(clickBody), '点击未查 composer 文件输入');
  need('P2', /if \(!input \|\| input\.disabled\) \{ return; \}/.test(clickBody), '输入缺失/禁用时未直接 return（仍会 startScan）');
  need('P2', clickBody.indexOf('if (!input || input.disabled)') < clickBody.indexOf('bridges.startScan'), 'startScan 早于输入可用性检查');
  need('P2', /function syncDisabled\(btn, plus\)/.test(scan) && /syncDisabled\(docBtn, plus\)/.test(scan) && /syncDisabled\(existingDoc, mirrorPlus\)/.test(scan), '缺禁用态镜像（插入后 + O(1) 路径）');

  /* ---------- P6 pendingScanMode TTL ---------- */
  need('P6', /private pendingScanAt: number = 0;/.test(web), '缺 pendingScanAt 时间戳');
  need('P6', /this\.pendingScanAt = Date\.now\(\);/.test(web), 'startScan 未记录时间戳');
  need('P6', /Date\.now\(\) - this\.pendingScanAt > 3000/.test(web), 'onShowFileSelector 未做过期判定');

  /* ---------- P3 新建会话 8 语言 ---------- */
  const nsAt = web.indexOf('const NEW_SESSION_SCRIPT: string = `');
  const ns = nsAt < 0 ? '' : web.slice(nsAt, web.indexOf('`;\n', nsAt + 30));
  for (const label of ['新建会话', 'New session', '新規セッション', 'Nueva sesión', 'Nouvelle séance', 'Neue Sitzung', 'Новая сессия', 'Nova sessão']) {
    need('P3', ns.includes("'" + label + "'"), `新建会话缺语言标签：${label}`);
  }

  /* ---------- P4 侧栏 8 语言 + 结构意图 + 快滑 ---------- */
  for (const label of ['收起侧边栏', 'Collapse sidebar', 'サイドバーを折りたたむ', 'Contraer barra lateral', 'Réduire la barre latérale', 'Seitenleiste einklappen', 'Свернуть боковую панель', 'Recolher barra lateral']) {
    need('P4', web.includes("'" + label + "'"), `侧栏缺收起标签：${label}`);
  }
  for (const label of ['打开侧边栏', 'Open sidebar', 'サイドバーを開く', 'Abrir barra lateral', 'Ouvrir la barre latérale', 'Seitenleiste öffnen', 'Открыть боковую панель']) {
    need('P4', web.includes("'" + label + "'"), `侧栏缺打开标签：${label}`);
  }
  need('P4', /node\.hasAttribute\('data-sidebar-opener'\)/.test(web), '点击意图缺 data-sidebar-opener 结构兜底');
  need('P4', /node\.hasAttribute\('data-sidebar-toggle'\)/.test(web) && /var before = state\(\);/.test(web)
    && !/indexOf\('_toggle'\)/.test(web), '点击意图缺 data-sidebar-toggle 结构判据（第 14 轮 F1：禁止裸 _toggle 子串）');
  need('P4', /function stateOf\(el\)[\s\S]{0,700}?stateFromFrame\(\)/.test(extractJsFn(web, 'stateOf')), 'stateOf 缺非 zh/en 结构兜底');
  for (const label of ['打开右侧边栏', 'Open right sidebar', '右サイドバーを開く', 'Abrir barra lateral derecha', 'Ouvrir la barre latérale droite', 'Rechte Seitenleiste öffnen', 'Открыть правую боковую панель', 'Abrir barra lateral direita']) {
    need('P4', web.includes("'" + label + "'"), `右栏打开缺语言标签：${label}`);
  }
  need('P4', /function findLeftOpener\(\)/.test(web) && /hasAttribute\('data-sidebar-opener'\)/.test(web), '快滑 openLeft 缺 data-sidebar-opener 兜底');
  need('P4', /var btn = findButton\(RIGHT_OPEN_LABELS\)/.test(web), '快滑 openRight 未用 8 语言表');

  /* ---------- P5 插件详情返回 ---------- */
  for (const label of ['返回插件', 'Back to plugins', 'プラグイン一覧に戻る', 'Volver a complementos', 'Retour aux plugins', 'Zurück zu Plugins', 'Вернуться к плагинам', 'Voltar aos plug-ins']) {
    need('P5', web.includes("'" + label + "'"), `面板返回缺语言标签：${label}`);
  }
  const panelBack = web.slice(web.indexOf('function panelBackButton() {'), web.indexOf('function consumePanelBack() {'));
  need('P5', /PANEL_BACK_PREFIXES/.test(panelBack) && /text\.indexOf\(PANEL_BACK_PREFIXES\[p\]\) === 0/.test(panelBack), '面板返回缺前缀兜底');
  /* 第 14 轮 R-05：前缀/后缀兜底仅限详情态；F2：补 pt backToPackage 前缀与 ja 后缀。 */
  need('P5', /if \(!matched && detail !== null\) \{\s*for \(var p = 0; p < PANEL_BACK_PREFIXES\.length; p \+= 1\) \{/.test(panelBack),
    '前缀兜底未恢复 detail !== null 门控（R-05）');
  need('P5', web.includes("'Voltar para '") && web.includes("'に戻る'"), '面板返回缺 ja 后缀 / pt backToPackage 前缀（F2）');

  /* ---------- P7 nestedScroll ---------- */
  const overlayAt = web.indexOf('WorkspaceBrowserOverlay() {');
  const overlay = overlayAt < 0 ? '' : web.slice(overlayAt, web.indexOf('  /** 扫描配置', overlayAt) > overlayAt ? web.indexOf('  /** 扫描配置', overlayAt) : web.length);
  need('P7', /\.nestedScroll\(\{\s*scrollForward: NestedScrollMode\.SELF_FIRST,\s*scrollBackward: NestedScrollMode\.SELF_FIRST\s*\}\)/.test(overlay), '目录内层 Scroll 缺 nestedScroll SELF_FIRST');
  need('P7', /\.fadingEdge\(true\)/.test(overlay) && /constraintSize\(\{ maxHeight: 240 \}\)/.test(overlay), 'N7 旧断言（fadingEdge/240 限高）丢失');

  /* ---------- P8 浮层提示播报时序 ---------- */
  const reqAt = web.indexOf('private async requestWorkspaceBrowser(');
  const reqEnd = web.indexOf('private workspaceBrowserList()', reqAt);
  const req = reqAt < 0 || reqEnd < 0 ? '' : web.slice(reqAt, reqEnd);
  const openAt = req.indexOf('this.workspaceBrowserOpen = true;');
  const noteAt = req.indexOf('this.workspaceBrowserNote = note;');
  need('P8', openAt >= 0 && noteAt > openAt, 'workspaceBrowserNote 仍早于 workspaceBrowserOpen 设置');
  need('P8', /setTimeout\(\(\): void => \{[\s\S]{0,300}?this\.workspaceBrowserNote = note;[\s\S]{0,200}?\}, 140\)/.test(req), '提示播报未延迟到挂载/焦点之后');
  need('P8', !/this\.workspaceBrowserNote = note;/.test(req.slice(0, openAt)), 'open 之前仍直接写 note');

  /* ---------- P12 CloudSync a11y 资源化 ---------- */
  need('P12', /\.accessibilityText\(this\.syncA11yEnable\)/.test(src.cloud) && /\.accessibilityText\(this\.syncA11yPlugins\)/.test(src.cloud), 'CloudSync 开关可读名未资源化');
  need('P12', /syncA11yEnable: Resource = \$r\('app\.string\.platform_cloud_sync_a11y_enable'\)/.test(src.cloud)
    && /syncA11yPlugins: Resource = \$r\('app\.string\.platform_cloud_sync_a11y_plugins'\)/.test(src.cloud), 'CloudSync 缺资源属性声明');
  {
    const pb = JSON.parse(src.platformBase);
    const pe = JSON.parse(src.platformEn);
    const find = (j, n) => (j.string || []).find((x) => x.name === n);
    need('P12', find(pb, 'platform_cloud_sync_a11y_enable')?.value === '开启云同步'
      && find(pb, 'platform_cloud_sync_a11y_plugins')?.value === '同步已装插件', 'platform base 资源值不对');
    need('P12', find(pe, 'platform_cloud_sync_a11y_enable')?.value === 'Enable cloud sync'
      && find(pe, 'platform_cloud_sync_a11y_plugins')?.value === 'Sync installed plugins', 'platform en_US 资源值不对');
  }

  /* ---------- P13 module description 资源化 ---------- */
  need('P13', /"description": "\$string:share_receiver_desc"/.test(src.moduleJson), 'ShareReceiverAbility description 仍硬编码');
  need('P13', !/"description": "接收其他应用分享/.test(src.moduleJson), 'module.json5 仍残留中文硬编码 description');
  {
    const jb = JSON.parse(src.base);
    const je = JSON.parse(src.en);
    const find = (j, n) => (j.string || []).find((x) => x.name === n);
    need('P13', !!find(jb, 'share_receiver_desc') && !!find(je, 'share_receiver_desc'), 'share_receiver_desc 缺 base/en 键');
    need('P13', !/[\u4e00-\u9fff]/.test(find(je, 'share_receiver_desc')?.value || ''), 'share_receiver_desc en 含中文');
  }

  /* ---------- P14 phone 未引用 sidebar_toggle.svg ---------- */
  need('P14', src.phoneToggleSvg === false, 'phone 仍有未引用的 base/media/sidebar_toggle.svg');
  need('P14', !/sidebar_toggle/.test(web), 'WebApp 新引用 sidebar_toggle（应改用自绘/既有资源）');

  return fails;
}

/* ------------------------------------------------------------------ */
/* 行为测试                                                            */
/* ------------------------------------------------------------------ */

function scanBehavior(web) {
  const scan = scanRegion(web);
  const langFn = extractJsFn(scan, 'scanLang');
  const titles = extractJsFn(scan, 'scanTitles');
  const findPlus = extractJsFn(scan, 'findPlus');
  assert.ok(langFn && titles && findPlus, '扫描垫片函数切取失败');

  const mkCtx = (lang, buttons) => ({
    document: {
      documentElement: { lang },
      querySelectorAll: () => buttons,
    },
  });
  for (const [lang, docExp, sheetExp] of [
    ['zh-CN', '扫描文档', '提取表格'],
    ['en-US', 'Scan document', 'Extract table'],
    ['ja', '書類をスキャン', '表を抽出'],
    ['de-DE', 'Dokument scannen', 'Tabelle extrahieren'],
    ['fr', 'Numériser un document', 'Extraire le tableau'],
    ['es', 'Escanear documento', 'Extraer tabla'],
    ['ru', 'Сканировать документ', 'Извлечь таблицу'],
    ['pt-BR', 'Digitalizar documento', 'Extrair tabela'],
    ['ko', 'Scan document', 'Extract table'],
  ]) {
    const v = runInNewContext(langFn + '\n' + titles + '\nscanTitles()', mkCtx(lang, []), { timeout: 1000 });
    assert.equal(v.doc, docExp, `scanTitles(${lang}).doc`);
    assert.equal(v.sheet, sheetExp, `scanTitles(${lang}).sheet`);
  }

  const btn = (attrs, title) => ({
    attrs: attrs || {},
    title: title || '',
    getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
  });
  /* 结构兜底：aria-haspopup=listbox（文案不认识） */
  let b1 = btn({ 'aria-label': 'Dateien hinzufügen', 'aria-haspopup': 'listbox' }, '');
  let other = btn({ 'aria-label': 'Mikrofon' }, '');
  let got = runInNewContext('var document = this.__doc; ' + findPlus + '\nfindPlus()', { __doc: { querySelectorAll: () => [other, b1] } }, { timeout: 1000 });
  assert.equal(got, b1, 'findPlus 未按 aria-haspopup=listbox 识别加号');
  /* 结构兜底：class 含 _add */
  let b2 = btn({ 'aria-label': 'Añadir', class: 'x_add y' }, '');
  got = runInNewContext('var document = this.__doc; ' + findPlus + '\nfindPlus()', { __doc: { querySelectorAll: () => [other, b2] } }, { timeout: 1000 });
  assert.equal(got, b2, 'findPlus 未按 _add 类识别加号');
  /* 文本多语言 */
  for (const lab of ['ファイルを追加またはコマンドを実行', 'Dateien hinzufügen', 'Ajouter des fichiers', 'Agregar archivos', 'Добавляйте файлы', 'Adicione arquivos']) {
    const b = btn({ 'aria-label': lab }, '');
    got = runInNewContext('var document = this.__doc; ' + findPlus + '\nfindPlus()', { __doc: { querySelectorAll: () => [other, b] } }, { timeout: 1000 });
    assert.equal(got, b, `findPlus 未识别文案：${lab}`);
  }
  /* 非加号：返回 null */
  got = runInNewContext('var document = this.__doc; ' + findPlus + '\nfindPlus()', { __doc: { querySelectorAll: () => [other] } }, { timeout: 1000 });
  assert.equal(got, null, 'findPlus 误识别非加号按钮');
}

function themeBehavior(web) {
  const names = ['applySystemBarTheme', 'applySystemBarTheme', 'samplePageBackground', 'schedulePageBackgroundResample',
    'applyPageBackground', 'onSystemConfigChanged', 'replayPageBackground'];
  const methods = [...new Set(names)].map((n) => extractFn(web, n)).join('\n');
  const published = [];
  const bgCalls = [];
  const src = stripTs(`class Probe {
  pageBg = '';
  pageBgMode = '';
  systemBarApplied = '';
  webThemeReported = false;
  themeMode = '';
  windowBg = '';
  phase = 'booting';
  everReady = false;
  handheld = false;
  decorWin = undefined;
  splashDark = false;
  fakeSystem = 'light';
  applyDecorButtonMode(mode) {}
  readWindowStatus() { return 1; }
  systemAppearance() { return this.fakeSystem; }
${methods}
}
Probe`);
  const context = {
    Promise, console, JSON, Math, Object, Number, String, RegExp,
    AppStorage: {
      setOrCreate: (k, v) => { published.push([k, v]); },
      get: () => undefined,
    },
    KEY_APPEARANCE_MODE: 'dshAppearanceMode',
    WebPhase: { BOOTING: 'booting', LOADING: 'loading', READY: 'ready', ERROR: 'error' },
    windowChromeFor: (mode) => (mode === 'dark'
      ? { bg: '#151517', lightIcon: false, content: '#FFFFFF' }
      : { bg: '#FFFFFF', lightIcon: true, content: '#182431' }),
    statusBarOwnedByApp: () => true,
    SYSTEM_BAR_HANDOFF_BG: '#00000000',
    hilog: { info: () => {}, debug: () => {}, warn: () => {} },
    DOMAIN: 0, TAG: 't',
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  const Probe = runInNewContext(src, context, { timeout: 2000 });
  const p = new Probe();
  p.decorWin = {
    setWindowSystemBarProperties: () => Promise.resolve(),
    setWindowBackgroundColor: (v) => { bgCalls.push(v); },
  };
  p.controller = { runJavaScript: () => {} };

  /* P1：启动期系统切两次深浅都生效，且 AppStorage 外观键写空串（不锁陈旧具体模式） */
  p.phase = 'booting';
  p.fakeSystem = 'dark';
  p.onSystemConfigChanged();
  assert.equal(p.splashDark, true);
  assert.equal(p.systemBarApplied, 'dark');
  assert.equal(published.filter((x) => x[0] === 'dshAppearanceMode').every((x) => x[1] === ''), true,
    '非接管态向 AppStorage 写了具体模式（陈旧值会顶掉系统后续切换）');
  p.fakeSystem = 'light';
  p.onSystemConfigChanged();
  assert.equal(p.systemBarApplied, 'light', '启动期第二次系统切换被幂等闸门挡住');
  assert.equal(p.splashDark, false);

  /* P1：READY 但 web 尚未上报 ⇒ 仍按系统外观 */
  p.phase = 'ready';
  p.webThemeReported = false;
  p.themeMode = 'light';
  p.fakeSystem = 'dark';
  p.onSystemConfigChanged();
  assert.equal(p.systemBarApplied, 'dark', 'READY 未上报时未按系统外观');

  /* P1 + P9：web 已接管 ⇒ 不覆盖 web 外观，AppStorage 发布具体模式，并按采样 pageBg 重放窗口底色 */
  p.phase = 'ready';
  p.webThemeReported = true;
  p.themeMode = 'dark';
  p.pageBg = '#202124';
  p.pageBgMode = 'dark';
  p.systemBarApplied = 'dark';
  p.fakeSystem = 'light';
  published.length = 0;
  bgCalls.length = 0;
  p.onSystemConfigChanged();
  assert.equal(p.systemBarApplied, 'dark', 'web 已接管时被系统外观覆盖');
  assert.equal(bgCalls[bgCalls.length - 1], '#202124', '系统配置变化后未重放采样 pageBg');
  assert.equal(p.windowBg, '#202124');
  p.applySystemBarTheme('dark');
  assert.equal(published[published.length - 1][1], 'dark', 'web 接管态未向 AppStorage 发布具体外观');
}

function entryChromeBehavior(entry) {
  const body = extractFn(entry, 'reassertWindowChrome');
  assert.ok(body, 'EntryAbility reassertWindowChrome 切取失败');
  const src = stripTs(`class Probe {
  mainWindow = undefined;
  appearanceMode() { return 'dark'; }
  reassertDecorButtons(win) { return 'ok'; }
${body}
}
Probe`);
  const make = (stored) => {
    const bg = [];
    const ctx = {
      Promise, console, Math, String, RegExp, Number, Object,
      AppStorage: { get: (k) => (k === 'dshPageBg' ? stored : undefined) },
      windowChromeFor: () => ({ bg: '#151517', content: '#FFFFFF', lightIcon: false }),
      isHandheldForm: () => true,
      readWindowStatusOf: () => 1,
      statusBarOwnedByApp: () => true,
      SYSTEM_BAR_HANDOFF_BG: '#00000000',
      hilog: { info: () => {}, debug: () => {}, warn: () => {} },
      DOMAIN: 0, TAG: 't',
    };
    const Probe = runInNewContext(src, ctx, { timeout: 2000 });
    const p = new Probe();
    p.mainWindow = {
      setWindowSystemBarProperties: () => Promise.resolve(),
      setWindowBackgroundColor: (v) => { bg.push(v); },
    };
    p.reassertWindowChrome('test');
    return bg[bg.length - 1];
  };
  assert.equal(make('#202124'), '#202124', 'reassertWindowChrome 未采用采样 pageBg');
  assert.equal(make(''), '#151517', '无有效采样时未回落 chrome.bg');
  assert.equal(make('not-a-color'), '#151517', '非法 dshPageBg 未回落 chrome.bg');
}

async function behavior(src) {
  scanBehavior(src.web);
  themeBehavior(src.web);
  entryChromeBehavior(src.entry);
}

/* ------------------------------------------------------------------ */
/* 自检                                                                */
/* ------------------------------------------------------------------ */
function selfTest(src) {
  const base = evaluate(src);
  if (base.length > 0) {
    console.error('自检前置失败：当前源码本就判红：\n' + base.map((x) => '  ' + x).join('\n'));
    return 3;
  }
  const arms = [];
  const mutate = (name, edit) => {
    const copy = { ...src };
    edit(copy);
    const fails = evaluate(copy);
    arms.push({ name, red: fails.some((f) => f.startsWith('[' + name + ']')), fails });
  };

  mutate('P1', (s) => { s.web = s.web.replace('this.phase !== WebPhase.READY || !this.webThemeReported', 'this.systemBarApplied === \'\''); });
  mutate('P1', (s) => { s.web = s.web.replace("      AppStorage.setOrCreate<string>(KEY_APPEARANCE_MODE, '');", ''); });
  mutate('P1', (s) => { s.web = s.web.replace('this.webThemeReported = true;', ''); });
  mutate('P9', (s) => { s.web = s.web.replace("AppStorage.setOrCreate<string>('dshPageBg', hex);", ''); });
  mutate('P9', (s) => { s.entry = s.entry.replace('win.setWindowBackgroundColor(replayBg);', 'win.setWindowBackgroundColor(chrome.bg);'); });
  mutate('P2', (s) => { s.web = s.web.replace("if (lang === 'ja') { doc = '書類をスキャン'; sheet = '表を抽出'; }", ''); });
  mutate('P2', (s) => { s.web = s.web.replace("if (listboxHit === null && scoped && buttons[s].getAttribute('aria-haspopup') === 'listbox') { listboxHit = buttons[s]; }", ''); });
  mutate('P2', (s) => { s.web = s.web.replace('if (!input || input.disabled) { return; }', ''); });
  mutate('P2', (s) => { s.web = s.web.replace('function syncDisabled(btn, plus) {', 'function syncDisabledOff(btn, plus) {'); });
  mutate('P6', (s) => { s.web = s.web.replace(' && Date.now() - this.pendingScanAt > 3000', ''); });
  mutate('P3', (s) => { s.web = s.web.replace("'Nova sessão'", "''"); });
  mutate('P4', (s) => { s.web = s.web.replace("'Recolher barra lateral'", "''"); });
  mutate('P4', (s) => { s.web = s.web.replace("if (node.hasAttribute('data-sidebar-opener')) {", 'if (false) {'); });
  mutate('P4', (s) => { s.web = s.web.replace("var btn = findButton(RIGHT_OPEN_LABELS);", "var btn = findButton(['打开右侧边栏', 'Open right sidebar']);"); });
  mutate('P5', (s) => { s.web = s.web.replace("'Voltar aos plug-ins'", "''"); });
  mutate('P5', (s) => { s.web = s.web.replace("if (text.indexOf(PANEL_BACK_PREFIXES[p]) === 0) { matched = true; }", ''); });
  mutate('P7', (s) => { s.web = s.web.replace("          .nestedScroll({\n            scrollForward: NestedScrollMode.SELF_FIRST,\n            scrollBackward: NestedScrollMode.SELF_FIRST\n          })\n", ''); });
  mutate('P8', (s) => {
    s.web = s.web.replace("    this.workspaceBrowserNote = '';\n    this.workspaceBrowserFocusKey = 'workspaceBrowserTitle';\n    this.workspaceBrowserOpen = true;\n    this.workspaceBrowserList();", "    this.workspaceBrowserFocusKey = 'workspaceBrowserTitle';\n    this.workspaceBrowserNote = note;\n    this.workspaceBrowserOpen = true;\n    this.workspaceBrowserList();");
  });
  mutate('P12', (s) => { s.cloud = s.cloud.replace('syncA11yPlugins: Resource = $r(\'app.string.platform_cloud_sync_a11y_plugins\');', ''); });
  mutate('P12', (s) => { s.platformEn = s.platformEn.replace('Enable cloud sync', '开启云同步'); });
  mutate('P13', (s) => { s.moduleJson = s.moduleJson.replace('"description": "$string:share_receiver_desc"', '"description": "接收其他应用分享的文本、图片或文件"'); });
  mutate('P14', (s) => { s.phoneToggleSvg = true; });

  let bad = 0;
  for (const arm of arms) {
    if (arm.red) console.log(`  ✅ ${arm.name} 变异 ⇒ 判红（${arm.fails.length} 条）`);
    else { bad++; console.error(`  ❌ ${arm.name} 变异未判红（门禁有漏）`); console.error('     ' + arm.fails.join('\n     ')); }
  }
  if (bad > 0) {
    console.error(`\n❌ 自检失败：${bad}/${arms.length} 个变异臂未判红。`);
    return 3;
  }
  console.log(`\n✅ 自检通过：${arms.length} 条变异臂全部判红。`);
  return 0;
}

const src = load();
if (process.argv.includes('--self-test')) {
  process.exit(selfTest(src));
}
const fails = evaluate(src);
if (fails.length > 0) {
  console.error('❌ check-phone-shell-parity-3 判红 ' + fails.length + ' 条：');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
try {
  await behavior(src);
} catch (e) {
  console.error('❌ 行为测试判红：' + (e && e.stack ? e.stack : String(e)));
  process.exit(1);
}
console.log('✅ 通过：手机壳第 12 轮 follow-up 门禁（P1 状态闸门 / P2 扫描语言+结构+禁用 / P6 pending TTL / P3-P5 8 语言 / P7 nestedScroll / P8 播报时序 / P9 pageBg / P12-P14 本地化与清理）。');