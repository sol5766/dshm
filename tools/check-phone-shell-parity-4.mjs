#!/usr/bin/env node
/**
 * 手机壳第 14 轮门禁（R13 审计修复：phone/run、本地化、性能、回归）。
 *
 * 【钉什么】
 *   F1  侧栏点击意图不再用裸 _toggle 子串，改用官方 data-sidebar-toggle；findToggle/railToggle/stateOf 同源。
 *   F2  面板返回补 ja 后缀 / pt backToPackage 前缀，且 detail 态才用前缀/后缀兜底（R-05）。
 *   F3  收起态铁路图标/品牌标用 button[data-sidebar-toggle] 结构选择器覆盖 8 语言。
 *   F8  离开 READY / fail() / 整页导航时 webThemeReported 复位。
 *   F9  dshPageBg 多窗口：WebApp 写本窗键 dshPageBg:<windowId>，EntryAbility 优先读本窗键并回落旧键；销毁清理。
 *   F10 BOOTING/LOADING/ERROR 期返回键最小化，不吞键；overlay 仍优先。
 *   F11 QueryTaskStatusImpl 用 EntryAbility 发布的 dshHostFilesDir，不写死 haps/phone 路径。
 *   F12 AI 声明注入统一走 esc()。
 *   R-06 findPlus 结构匹配：_add 优先，aria-haspopup 仅 composer 作用域内兜底。
 *   P-02 AI 声明 MutationObserver 节流（MIN_GAP_MS）。
 *   P-05 可见性早退 / 座位钉底去重写 / 设置面板未开早退。
 *   F4/F7 手机通知、窗标签资源化 + 6 语言（ja/de/fr/es/ru/pt）关键文案；module.json5 权限面注释 11 条。
 *
 * 用法：
 *   node tools/check-phone-shell-parity-4.mjs
 *   node tools/check-phone-shell-parity-4.mjs --self-test
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红。需要 Node 22+。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (rel) => readFileSync(ROOT + '/' + rel, 'utf8');
const stripTs = (code) => {
  if (typeof nodeModule.stripTypeScriptTypes !== 'function') {
    throw new Error('需要 Node 22+（node:module.stripTypeScriptTypes 不可用）');
  }
  return nodeModule.stripTypeScriptTypes(code, { mode: 'strip' });
};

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
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}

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
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}

function region(web, name) {
  const at = web.indexOf('const ' + name + ': string = `');
  if (at < 0) return '';
  const end = web.indexOf('`;\n', at + 30);
  if (end < 0) return '';
  return web.slice(at, end + 3);
}

const LOCALES = ['ja_JP', 'de_DE', 'fr_FR', 'es_ES', 'ru_RU', 'pt_PT'];

function load() {
  const web = read('phone/src/main/ets/pages/WebApp.ets');
  const entry = read('phone/src/main/ets/entryability/EntryAbility.ets');
  const entryHost = read('entry/src/main/ets/entryability/EntryAbility.ets');
  const tabletHost = read('tablet/src/main/ets/entryability/EntryAbility.ets');
  const speech = read('phone/src/main/ets/speech/HmsSpeechBridge.ets');
  const query = read('phone/src/main/ets/insightintents/QueryTaskStatusImpl.ets');
  const moduleJson = read('phone/src/main/module.json5');
  const base = JSON.parse(read('phone/src/main/resources/base/element/string.json'));
  const en = JSON.parse(read('phone/src/main/resources/en_US/element/string.json'));
  const baseColors = read('phone/src/main/resources/base/element/color.json');
  const darkColors = read('phone/src/main/resources/dark/element/color.json');
  const etsRoot = ROOT + '/phone/src/main/ets';
  /* 任务 8 独占文件不进本门禁的 locale 覆盖集合（避免并行任务新增引用时互相牵制） */
  const otherTask = ['form/CardState.ets', 'form/pages/UsageCard.ets', 'form/UsageFormAbility.ets',
    'system/CardStateWatcher.ets', 'agentextability/AgentExtAbility.ets', 'speech/SystemSpeechRecognizer.ets'];
  let etsAll = '';
  for (const rel of readdirSync(etsRoot, { recursive: true })) {
    const norm = String(rel).split('\\').join('/');
    if (norm.endsWith('.ets') && !otherTask.includes(norm)) etsAll += '\n' + readFileSync(etsRoot + '/' + rel, 'utf8');
  }
  /* 第 20 轮任务 L：profile JSON（form_config/shortcuts_config 等）的 $string: 引用也计入 usedKeys */
  let profileAll = '';
  const profileRoot = ROOT + '/phone/src/main/resources/base/profile';
  for (const rel of readdirSync(profileRoot)) {
    if (String(rel).endsWith('.json')) profileAll += '\n' + readFileSync(profileRoot + '/' + rel, 'utf8');
  }
  const usedKeys = new Set();
  for (const m of (etsAll + '\n' + moduleJson + '\n' + profileAll).matchAll(/app\.string\.([A-Za-z0-9_]+)|\$string:([A-Za-z0-9_]+)/g)) {
    usedKeys.add(m[1] || m[2]);
  }
  const locales = {};
  for (const l of LOCALES) {
    const p = 'phone/src/main/resources/' + l + '/element/string.json';
    locales[l] = existsSync(ROOT + '/' + p) ? JSON.parse(read(p)) : null;
  }
  return { web, entry, entryHost, tabletHost, speech, query, moduleJson, base, en, baseColors, darkColors, usedKeys: [...usedKeys], locales };
}

function evaluate(src) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };
  const { web, entry, entryHost, tabletHost, speech, query, moduleJson, base, en, locales } = src;
  const sidebar = region(web, 'SIDEBAR_SHIM_JS');
  const ai = region(web, 'AI_DISCLOSURE_SHIM_JS');
  const scan = region(web, 'SCAN_SHIM_JS');
  const composer = region(web, 'COMPOSER_PIN_SHIM_JS');
  const active = region(web, 'ACTIVE_SESSION_REPORTER_JS');
  const settings = region(web, 'SETTINGS_SHIM_JS');

  /* ---------- F1 侧栏点击意图 ---------- */
  need('F1', /node\.hasAttribute\('data-sidebar-toggle'\)/.test(sidebar), '点击意图缺官方 data-sidebar-toggle');
  need('F1', !/indexOf\('_toggle'\)/.test(sidebar), '侧栏垫片仍出现裸 _toggle 子串判据');
  const findToggle = extractJsFn(sidebar, 'findToggle');
  const railToggle = extractJsFn(sidebar, 'railToggle');
  const stateOf = extractJsFn(sidebar, 'stateOf');
  need('F1', /hasAttribute\('data-sidebar-toggle'\)/.test(findToggle) && !/_toggle/.test(findToggle), 'findToggle 仍依赖 _toggle 类名');
  need('F1', /hasAttribute\('data-sidebar-toggle'\)/.test(railToggle) && !/_toggle/.test(railToggle), 'railToggle 仍依赖 _toggle 类名');
  need('F1', /hasAttribute\('data-sidebar-toggle'\)/.test(stateOf) && !/_toggle/.test(stateOf), 'stateOf 仍依赖 _toggle 类名');

  /* ---------- F2 / R-05 面板返回 ---------- */
  const backVars = (web.match(/var PANEL_BACK_LABELS = \[[^\n]+\];/) || [''])[0]
    + '\n' + (web.match(/var PANEL_BACK_PREFIXES = \[[^\n]+\];/) || [''])[0]
    + '\n' + (web.match(/var PANEL_BACK_SUFFIXES = \[[^\n]+\];/) || [''])[0];
  need('F2', web.includes("'Voltar para '"), '缺 pt backToPackage 前缀');
  need('F2', web.includes("'に戻る'"), '缺 ja 返回后缀');
  const panelBack = extractJsFn(web, 'panelBackButton');
  need('R05', /if \(!matched && detail !== null\) \{/.test(panelBack), '前缀/后缀兜底未限定 detail 态（R-05）');
  /* 第 16 轮 F1：贡献页签二级页 tabpanel / tabPage 子树也要允许前缀/后缀兜底 */
  need('F1TAB', /el\.closest\('\[role="tabpanel"\]'\) !== null \|\| el\.closest\('\[class\*="_tabPage"\]'\) !== null/.test(panelBack),
    '面板返回兜底未覆盖 tabpanel/tabPage 二级页（F1）');
  need('F2', backVars.includes("'Voltar para '") && backVars.includes("'に戻る'"), 'PANEL_BACK 常量表缺 ja/pt');

  /* ---------- F3 铁路图标结构选择器 ---------- */
  need('F3', /button\[data-sidebar-toggle\] \[class\*="_panelIcon"\]\{display:inline !important\}/.test(sidebar), '缺收起态 panelIcon 结构选择器（8 语言）');
  need('F3', /button\[data-sidebar-toggle\] \[class\*="_railMark"\]\{display:none !important\}/.test(sidebar), '缺收起态 railMark 结构选择器（8 语言）');

  /* ---------- F8 离开 READY 复位 ---------- */
  const onPhase = extractFn(web, 'onPhaseChanged');
  need('F8', /if \(this\.phase !== WebPhase\.READY\) \{\s*this\.webThemeReported = false;/.test(onPhase), 'onPhaseChanged 离开 READY 未复位 webThemeReported');
  const failFn = extractFn(web, 'fail');
  need('F8', /this\.webThemeReported = false;/.test(failFn), 'fail() 未复位 webThemeReported');
  need('F8', /\.onPageBegin\([\s\S]{0,1600}?this\.webThemeReported = false;/.test(web), 'onPageBegin 整页导航未复位 webThemeReported');

  /* ---------- F9 dshPageBg 多窗口 ---------- */
  const applyPage = extractFn(web, 'applyPageBackground');
  need('F9', /this\.pageBgKey\) \{\s*AppStorage\.setOrCreate<string>\(this\.pageBgKey, hex\)/.test(applyPage) && /AppStorage\.setOrCreate<string>\('dshPageBg', hex\)/.test(applyPage), 'applyPageBackground 未同时写本窗键与兼容键');
  const setupDecor = extractFn(web, 'setupDecorAvoidance');
  need('F9', /'dshPageBg:' \+ String\(win\.getWindowProperties\(\)\.id\)/.test(setupDecor), 'setupDecorAvoidance 未记录本窗 pageBg 键');
  const reappear = extractFn(web, 'aboutToDisappear');
  need('F9', /AppStorage\.get<string>\(this\.pageBgKey\) === this\.pageBg/.test(reappear), 'aboutToDisappear 未清理本窗 pageBg 键');
  const reassert = extractFn(entry, 'reassertWindowChrome');
  need('F9', /AppStorage\.get<string>\('dshPageBg:' \+ this\.windowId\)/.test(reassert) && /if \(sampledBg === undefined\) \{\s*sampledBg = AppStorage\.get<string>\('dshPageBg'\);/.test(reassert), 'EntryAbility 未优先读本窗键并回落旧键');
  /* 第 16 轮 F7：本窗 pageBg 键就绪晚于首次采样时立即补写 */
  need('F9', /if \(this\.pageBgKey\.length > 0 && this\.pageBg\.length > 0\) \{\s*AppStorage\.setOrCreate<string>\(this\.pageBgKey, this\.pageBg\);/.test(setupDecor),
    'setupDecorAvoidance 未在本窗 pageBg 键就绪后补写（F7）');
  /* 第 16 轮 F2：三端 startCardStateWatcher 实参都带 resourceManager */
  const watcherCall = /startCardStateWatcher\(this\.context\.filesDir, this\.context\.resourceManager\);/;
  need('F2W', watcherCall.test(entry) && watcherCall.test(entryHost) && watcherCall.test(tabletHost)
    && !/startCardStateWatcher\(this\.context\.filesDir\);/.test(entry), '三端 startCardStateWatcher 未传 resourceManager（F2）');
  /* 第 16 轮 F5：启动失败前缀走资源（base/en + 6 语言），不再硬编码中文 */
  need('F5', entry.includes("$r('app.string.phone_host_runtime_unavailable')") && entry.includes("$r('app.string.phone_host_boot_failed')")
    && entry.includes("$r('app.string.phone_host_no_handle')") && !entry.includes('`核心运行时不可用：') && !entry.includes("'核心启动失败：未返回可用 Host'")
    && !entry.includes("startsWith('核心')"), 'EntryAbility 启动失败前缀未资源化（F5）');
  /* 第 16 轮 F6：语音桥错误文案走资源，不再写死中文 */
  need('F6', speech.includes("speechText($r('app.string.phone_speech_err_json')") && speech.includes("$r('app.string.phone_speech_err_no_audio')")
    && speech.includes("$r('app.string.phone_speech_err_too_short')") && speech.includes("$r('app.string.phone_speech_err_no_source')")
    && speech.includes('SPEECH_ERROR_BUSY') && speech.includes("$r('app.string.phone_speech_err_busy')")
    && speech.includes('SPEECH_ERROR_START_TIMEOUT') && speech.includes("$r('app.string.phone_speech_err_start_timeout')")
    && !/writeResult\(queueDir, id, true, `请求 JSON 解析失败/.test(speech) && !/writeResult\(queueDir, id, true, '请求里没有 audio/.test(speech)
    && !/writeResult\(queueDir, req\.id, true, `音频过短/.test(speech), 'HmsSpeechBridge 错误文案未资源化（F6）');

  /* ---------- F10 BOOTING/ERROR 返回 ---------- */
  const onBack = extractFn(web, 'onBackTickRequest');
  need('F10', /consumeNativeOverlayBack\(\)/.test(onBack) && /String\(this\.phase\) !== 'READY'/.test(onBack) && /this\.minimizeToBackground\(\);/.test(onBack), 'onBackTickRequest 非 READY 未最小化');
  need('F10', onBack.indexOf('consumeNativeOverlayBack') < onBack.indexOf("String(this.phase) !== 'READY'"), 'overlay 返回优先级被破坏');

  /* ---------- F11 QueryTaskStatus 路径 ---------- */
  need('F11', /AppStorage\.get<string>\('dshHostFilesDir'\)/.test(query) && /\$\{dir\}\/dsh\/home\/task-status\.json/.test(query), 'QueryTaskStatusImpl 未读 dshHostFilesDir');
  need('F11', /AppStorage\.setOrCreate<string>\('dshHostFilesDir', this\.context\.filesDir\)/.test(entry), 'EntryAbility 未发布 dshHostFilesDir');

  /* ---------- F12 AI 声明转义 ---------- */
  const localizedShim = extractFn(web, 'localizedShimScripts');
  need('F12', /text = esc\(manager\.getStringSync\(\$r\('app\.string\.desktop_ai_disclosure'\)\.id\)\);/.test(localizedShim), 'AI 声明未走 esc()');
  need('F12', !/text = manager\.getStringSync\(/.test(localizedShim), 'AI 声明仍直接注入未转义文案');

  /* ---------- R-06 findPlus 结构优先 ---------- */
  const findPlus = extractJsFn(scan, 'findPlus');
  need('R06', /addCls\.indexOf\('_add'\) >= 0\) \{ return buttons\[s\]; \}/.test(findPlus), 'findPlus 缺 _add 优先命中');
  need('R06', /listboxHit === null && scoped && buttons\[s\]\.getAttribute\('aria-haspopup'\) === 'listbox'/.test(findPlus), 'aria-haspopup 未限定 composer 作用域兜底');
  need('R06', findPlus.indexOf("indexOf('_add')") < findPlus.indexOf('listboxHit !== null'), '_add 优先级未高于 listbox');

  /* ---------- P-02 AI 声明节流 ---------- */
  need('P02', /var MIN_GAP_MS = \d+;/.test(ai) && /var wait = MIN_GAP_MS - \(Date\.now\(\) - lastPlaceAt\);/.test(ai), 'AI 声明缺少 mutation 最小间隔合并');
  need('P02', /pending = setTimeout\(function \(\) \{ pending = 0; tick\(\); \}, wait\);/.test(ai), 'AI 声明节流未作用到 setTimeout 延迟');
  need('P02', /new MutationObserver\(schedule\)/.test(ai), 'AI 声明 observer 回调被改名');

  /* ---------- P-05 性能：可见性早退 / 去重写 / 设置早退 ---------- */
  need('P05', /pinState/.test(composer) && /r\.width <= 0 \|\| r\.height <= 0/.test(composer) && /document\.visibilityState === 'hidden'/.test(composer), 'composer pin 缺去重/早退');
  need('P05', /document\.visibilityState === 'hidden'/.test(active) && /visibilitychange/.test(active), 'ACTIVE_SESSION 缺可见性门控');
  need('P05', /if \(document\.visibilityState === 'hidden'\) \{ return; \}\s*requestEnsure\(true\);/.test(scan) && /function requestEnsure\(force\) \{\s*if \(document\.visibilityState === 'hidden'\) \{ return; \}/.test(scan), 'SCAN 缺可见性门控');
  need('P05', /if \(document\.querySelector\(PANEL_SEL\) === null\) \{ return; \}/.test(settings), '设置垫片面板未开未早退');
  /* 第 16 轮 F-08：设置垫片用根属性 data-dshm-panel 廉价早退；composer pin hidden 早退在 ensureStyle 之前 */
  need('P05', /var panelOpenAttr = html\.getAttribute\('data-dshm-panel'\);\s*if \(panelOpenAttr === 'closed'\) \{ return; \}/.test(settings),
    '设置垫片空闲态未用根属性早退（F-08）');
  const composerTick = extractJsFn(composer, 'tick');
  need('P05', composerTick.indexOf("document.visibilityState === 'hidden'") >= 0
    && composerTick.indexOf("document.visibilityState === 'hidden'") < composerTick.indexOf('ensureStyle()'),
    'composer pin hidden 早退应在 ensureStyle 之前（F-08）');
  /* 第 16 轮 F-07：AI 声明 observer 过滤正文 class/style 抖动 + 同拍样式/几何缓存 + getClientRects 快速否决 */
  need('P02', /function ignoreRecord\(rec\)/.test(ai) && /target\.closest\('\[data-conversation-content\]'\) !== null/.test(ai),
    'AI 声明 observer 未过滤正文 class/style 抖动（F-07）');
  need('P02', /styleCache = new Map\(\)/.test(ai) && /rectCache = new Map\(\)/.test(ai) && /getClientRects\(\)\.length === 0/.test(ai),
    'AI 声明未做同拍样式/几何缓存与快速否决（F-07）');
  /* 第 16 轮 D15-02：phone WebApp 根切换选中/品牌蓝走 phone 自有 business_primary token */
  const baseColorJson = (() => { try { return JSON.parse(src.baseColors || '{"color":[]}').color || []; } catch (e) { return []; } })();
  const darkColorJson = (() => { try { return JSON.parse(src.darkColors || '{"color":[]}').color || []; } catch (e) { return []; } })();
  need('D15-02', /\$r\('app\.color\.desktop_state_business_primary'\)/.test(web) && !/sys\.color\.brand/.test(web),
    'phone WebApp 根切换选中字未用 app.color.desktop_state_business_primary（D15-02）');
  need('D15-02', baseColorJson.some((c) => c.name === 'desktop_state_business_primary' && c.value === '#4176E6')
    && darkColorJson.some((c) => c.name === 'desktop_state_business_primary' && c.value === '#7AAAFF'),
    'phone base/dark color.json 缺 desktop_state_business_primary（D15-02）');

  /* ---------- F4/F7 资源与权限面 ---------- */
  const baseNames = base.string.map((x) => x.name);
  const enNames = en.string.map((x) => x.name);
  need('LOC', new Set(baseNames).size === baseNames.length && new Set(enNames).size === enNames.length, '手机 string.json 存在重名键');
  need('LOC', baseNames.length === enNames.length && baseNames.every((n) => enNames.includes(n)), '手机 base/en string 键集合不一致');
  const newKeys = ['phone_task_notify_default_title', 'phone_task_notify_turn', 'phone_task_notify_running',
    'phone_task_notify_progress_title', 'phone_task_notify_failed', 'phone_task_notify_done',
    'phone_task_notify_done_with_time', 'phone_task_notify_exec_failed', 'phone_task_notify_completed',
    'phone_restore_error', 'phone_window_session_prefix', 'phone_window_session', 'phone_window_main'];
  for (const k of newKeys) {
    need('LOC', baseNames.includes(k) && enNames.includes(k), '缺资源键 base/en：' + k);
  }
  for (const l of LOCALES) {
    const j = locales[l];
    need('F7', j !== null && Array.isArray(j.string), `缺少语言目录 ${l}`);
    if (j !== null && Array.isArray(j.string)) {
      const m = new Map(j.string.map((x) => [x.name, x.value]));
      need('F7', m.has('phone_task_notify_done') && m.has('share_receiver_desc') && m.get('phone_task_notify_done').length > 0, `${l} 缺关键回退文案`);
      need('F7', m.get('phone_task_notify_done') !== (base.string.find((x) => x.name === 'phone_task_notify_done') || {}).value, `${l} 关键文案仍是中文兜底`);
      /* 第 16 轮 F4：手机代码/module 实际引用的键全部覆盖（非中文拷贝、占位符一致） */
      const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
      const ph = (s) => (String(s).match(/%[sd]/g) || []).join(',');
      const bm = new Map(base.string.map((x) => [x.name, x.value]));
      for (const k of (src.usedKeys || [])) {
        if (!bm.has(k)) continue;
        const v = m.get(k);
        need('F7', typeof v === 'string' && v.length > 0, `${l} 缺已引用键 ${k}`);
        if (typeof v === 'string' && v.length > 0) {
          need('F7', ph(v) === ph(bm.get(k)), `${l} 占位符与 base 不一致：${k}`);
          if (l !== 'ja_JP') need('F7', !CJK.test(v), `${l} 已引用键含中文：${k}`);
        }
      }
    }
  }
  need('F16', /固定 11 条/.test(moduleJson) && !/固定 9 条/.test(moduleJson), 'module.json5 权限面注释未更新为 11 条');
  need('F16', /固定 11 条/.test(web) && !/固定 8 条/.test(web), 'WebApp 权限面注释未更新为 11 条');
  for (const k of ['phone_task_notify_default_title', 'phone_task_notify_turn', 'phone_task_notify_running',
    'phone_task_notify_progress_title', 'phone_task_notify_failed', 'phone_task_notify_done',
    'phone_task_notify_done_with_time', 'phone_task_notify_exec_failed', 'phone_task_notify_completed']) {
    need('LOC', entry.includes(`$r('app.string.${k}')`), 'EntryAbility 未资源化：' + k);
  }
  need('LOC', entry.includes("$r('app.string.phone_window_main')") && entry.includes("$r('app.string.phone_restore_error')"), 'EntryAbility 窗标签/恢复异常未资源化');

  return fails;
}

/* ------------------------------------------------------------------ */
/* 行为测试                                                            */
/* ------------------------------------------------------------------ */
function panelBackBehavior(web) {
  const vars = (web.match(/var PANEL_BACK_LABELS = \[[^\n]+\];/) || [''])[0]
    + '\n' + (web.match(/var PANEL_BACK_PREFIXES = \[[^\n]+\];/) || [''])[0]
    + '\n' + (web.match(/var PANEL_BACK_SUFFIXES = \[[^\n]+\];/) || [''])[0];
  const fn = extractJsFn(web, 'panelBackButton');
  assert.ok(fn, 'panelBackButton 切取失败');
  function run(detailPresent, labels, ancestor) {
    const nodes = labels.map((aria) => ({
      aria,
      getAttribute: (n) => (n === 'aria-label' ? aria : null),
      textContent: aria,
      closest: (sel) => {
        if (ancestor === 'tabpanel' && sel.indexOf('tabpanel') >= 0) return {};
        if (ancestor === 'tabPage' && sel.indexOf('_tabPage') >= 0) return {};
        return null;
      },
    }));
    const detail = { querySelectorAll: () => nodes };
    const scope = { querySelector: () => (detailPresent ? detail : null), querySelectorAll: () => nodes };
    const ctx = {
      document: { querySelector: () => scope },
      visible: () => true,
    };
    runInNewContext(vars + '\n' + fn + '\nvar result = panelBackButton();', ctx, { timeout: 1000 });
    return ctx.result;
  }
  assert.equal(run(true, ['プラグイン一覧に戻る']).aria, 'プラグイン一覧に戻る', 'ja 精确返回未命中');
  assert.equal(run(true, ['連携プラグインに戻る']).aria, '連携プラグインに戻る', 'ja 后缀兜底未命中');
  assert.equal(run(true, ['Voltar para complementos']).aria, 'Voltar para complementos', 'pt 前缀兜底未命中');
  assert.equal(run(false, ['Voltar para algo']), null, '根列表不应命中前缀兜底（R-05）');
  assert.equal(run(false, ['Back to plugins']).aria, 'Back to plugins', '根列表精确标签应仍可命中');
  assert.equal(run(false, ['Back to Contributed'], 'tabpanel').aria, 'Back to Contributed', 'tabpanel 二级页前缀兜底未命中（F1）');
  assert.equal(run(false, ['連携プラグインに戻る'], 'tabPage').aria, '連携プラグインに戻る', 'tabPage 二级页后缀兜底未命中（F1）');
}

function findPlusBehavior(web) {
  const fn = extractJsFn(region(web, 'SCAN_SHIM_JS'), 'findPlus');
  assert.ok(fn, 'findPlus 切取失败');
  const mk = (cls, extra) => ({
    cls, extra,
    getAttribute(n) { return n === 'class' ? this.cls : (this.extra[n] || null); },
    title: '',
  });
  function run(scopedList, fullList) {
    const ctx = {
      document: {
        querySelectorAll: (sel) => (sel.indexOf('[data-composer-seat]') >= 0 ? scopedList : fullList),
      },
    };
    runInNewContext(fn + '\nvar result = findPlus();', ctx, { timeout: 1000 });
    return ctx.result;
  }
  const add = mk('x_add');
  const listbox = mk('x_drop', { 'aria-haspopup': 'listbox' });
  const label = mk('x_other', { 'aria-label': 'Add files' });
  assert.equal(run([listbox, add], [listbox, add]), add, 'composer 内 _add 应优先于 listbox');
  assert.equal(run([listbox, label], [listbox, label]), listbox, 'composer 内无 _add 时应回落 listbox');
  assert.equal(run([], [listbox, add]), add, '全量兜底应优先 _add');
  assert.equal(run([], [listbox, label]), label, '全量兜底不应认 listbox');
}

function backTickBehavior(web) {
  const body = extractFn(web, 'onBackTickRequest');
  assert.ok(body, 'onBackTickRequest 切取失败');
  const src = stripTs(`class Probe {
  phase = 'BOOTING';
  handheld = true;
  backInFlight = false;
  overlay = false;
  minimized = 0;
  consumed = 0;
  consumeNativeOverlayBack() { return this.overlay; }
  minimizeToBackground() { this.minimized += 1; }
  consumeWebBack() { this.consumed += 1; }
${body}
}
Probe`);
  const make = () => new (runInNewContext(src, {}, { timeout: 1000 }))();
  const boot = make();
  boot.phase = 'BOOTING';
  boot.onBackTickRequest();
  assert.equal(boot.minimized, 1, 'BOOTING 返回未最小化');
  assert.equal(boot.consumed, 0, 'BOOTING 返回不应消费 web 返回');
  const err = make();
  err.phase = 'ERROR';
  err.onBackTickRequest();
  assert.equal(err.minimized, 1, 'ERROR 返回未最小化');
  const ready = make();
  ready.phase = 'READY';
  ready.onBackTickRequest();
  assert.equal(ready.consumed, 1, 'READY 返回未消费 web 返回');
  assert.equal(ready.minimized, 0, 'READY 返回不应最小化');
  const legacy = make();
  legacy.phase = undefined;
  legacy.onBackTickRequest();
  assert.equal(legacy.consumed, 1, '无 phase 的旧探针应走原路径');
}

function entryScopedBgBehavior(entry) {
  const body = extractFn(entry, 'reassertWindowChrome');
  assert.ok(body, 'reassertWindowChrome 切取失败');
  const src = stripTs(`class Probe {
  mainWindow = undefined;
  windowId = 'w1';
  appearanceMode() { return 'dark'; }
  reassertDecorButtons(win) { return 'ok'; }
${body}
}
Probe`);
  const bg = [];
  const ctx = {
    Promise, console, Math, String, RegExp, Number, Object,
    AppStorage: { get: (k) => (k === 'dshPageBg:w1' ? '#112233' : (k === 'dshPageBg' ? '#445566' : undefined)) },
    windowChromeFor: () => ({ bg: '#151517', content: '#FFFFFF', lightIcon: false }),
    isHandheldForm: () => true,
    readWindowStatusOf: () => 1,
    statusBarOwnedByApp: () => true,
    SYSTEM_BAR_HANDOFF_BG: '#00000000',
    hilog: { info: () => {}, debug: () => {}, warn: () => {} },
    DOMAIN: 0, TAG: 't',
  };
  const Ctor = runInNewContext(src, ctx, { timeout: 1000 });
  const p = new Ctor();
  p.mainWindow = {
    setWindowSystemBarProperties: () => Promise.resolve(),
    setWindowBackgroundColor: (v) => { bg.push(v); },
  };
  p.reassertWindowChrome('test');
  assert.equal(bg[bg.length - 1], '#112233', 'EntryAbility 未优先采用本窗 pageBg');
  bg.length = 0;
  const p2 = new Ctor();
  p2.windowId = 'w9';
  p2.mainWindow = p.mainWindow;
  p2.reassertWindowChrome('test');
  assert.equal(bg[bg.length - 1], '#445566', '本窗键不存在时未回落兼容键');
}

async function behavior(src) {
  panelBackBehavior(src.web);
  findPlusBehavior(src.web);
  backTickBehavior(src.web);
  entryScopedBgBehavior(src.entry);
}

function selfTest(src) {
  const base = evaluate(src);
  if (base.length > 0) {
    console.error('自检前置失败：当前源码本就判红：\n' + base.map((x) => '  ' + x).join('\n'));
    return 3;
  }
  const arms = [];
  const mutate = (tag, edit) => {
    const copy = { ...src };
    edit(copy);
    const fails = evaluate(copy);
    arms.push({ tag, red: fails.some((f) => f.startsWith('[' + tag + ']')), fails });
  };
  mutate('F1', (s) => { s.web = s.web.replace("node.hasAttribute('data-sidebar-toggle')", "node.hasAttribute('data-sidebar-opener')"); });
  mutate('F1', (s) => { s.web = s.web.replace("if (buttons[j].hasAttribute('data-sidebar-toggle')) { return buttons[j]; }", "if ((buttons[j].getAttribute('class') || '').indexOf('_toggle') >= 0) { return buttons[j]; }"); });
  mutate('F2', (s) => { s.web = s.web.replace("'Voltar para '", "''"); });
  mutate('R05', (s) => { s.web = s.web.replace('if (!matched && detail !== null) {', 'if (!matched) {'); });
  mutate('F3', (s) => { s.web = s.web.replace('button[data-sidebar-toggle] [class*="_panelIcon"]{display:inline !important}', ''); });
  mutate('F8', (s) => { s.web = s.web.replace('if (this.phase !== WebPhase.READY) {\n      this.webThemeReported = false;\n    }', ''); });
  mutate('F9', (s) => { s.entry = s.entry.replace("sampledBg = AppStorage.get<string>('dshPageBg:' + this.windowId);", ''); });
  mutate('F10', (s) => { s.web = s.web.replace("if (this.phase !== undefined && String(this.phase) !== 'READY') {", 'if (false) {'); });
  mutate('F11', (s) => { s.query = s.query.replace("AppStorage.get<string>('dshHostFilesDir')", "AppStorage.get<string>('other')"); });
  mutate('F12', (s) => { s.web = s.web.replace("text = esc(manager.getStringSync($r('app.string.desktop_ai_disclosure').id));", "text = manager.getStringSync($r('app.string.desktop_ai_disclosure').id);"); });
  mutate('R06', (s) => { s.web = s.web.replace("if (listboxHit === null && scoped && buttons[s].getAttribute('aria-haspopup') === 'listbox') { listboxHit = buttons[s]; }", ''); });
  mutate('P02', (s) => { s.web = s.web.replace('var MIN_GAP_MS = 150;', ''); });
  mutate('P05', (s) => { s.web = s.web.replace("if (document.querySelector(PANEL_SEL) === null) { return; }", ''); });
  mutate('F7', (s) => { s.locales = { ...s.locales, ja_JP: null }; });
  mutate('F16', (s) => { s.moduleJson = s.moduleJson.replace('固定 11 条', '固定 9 条'); });
  mutate('LOC', (s) => { s.base = { string: s.base.string.filter((x) => x.name !== 'phone_window_main') }; });
  /* 第 16 轮新增变异臂 */
  mutate('F1TAB', (s) => { s.web = s.web.replace(' || el.closest(\'[class*="_tabPage"]\') !== null', ''); });
  mutate('F2W', (s) => { s.entry = s.entry.replace('startCardStateWatcher(this.context.filesDir, this.context.resourceManager);', 'startCardStateWatcher(this.context.filesDir);'); });
  mutate('F5', (s) => { s.entry = s.entry.replace("$r('app.string.phone_host_runtime_unavailable')", "'核心运行时不可用：%s'"); });
  mutate('F6', (s) => { s.speech = s.speech.replace("speechText($r('app.string.phone_speech_err_no_audio'), '请求里没有 audio 字段')", "'请求里没有 audio 字段'"); });
  mutate('P02', (s) => { s.web = s.web.replace("target.closest('[data-conversation-content]') !== null", 'false'); });
  mutate('P02', (s) => { s.web = s.web.replace(/styleCache = new Map\(\);\n    rectCache = new Map\(\);/, ''); });
  mutate('P05', (s) => { s.web = s.web.replace("if (panelOpenAttr === 'closed') { return; }", ''); });
  mutate('P05', (s) => {
    s.web = s.web.replace(/function tick\(\) \{\n\s*\/\*[^\n]*F-08[^\n]*\*\/\n\s*if \(document\.visibilityState === 'hidden'\) \{ return; \}\n\s*ensureStyle\(\);/,
      "function tick() {\n    ensureStyle();\n    if (document.visibilityState === 'hidden') { return; }");
  });
  mutate('D15-02', (s) => { s.web = s.web.replace("$r('app.color.desktop_state_business_primary')", "$r('sys.color.brand')"); });
  mutate('F7', (s) => {
    const j = JSON.parse(JSON.stringify(s.locales.de_DE));
    j.string = j.string.filter((x) => x.name !== 'perm_microphone_reason');
    s.locales = { ...s.locales, de_DE: j };
  });
  mutate('F7', (s) => {
    const j = JSON.parse(JSON.stringify(s.locales.fr_FR));
    j.string = j.string.map((x) => (x.name === 'desktop_webapp_error_http_status' ? { ...x, value: 'Erreur HTTP' } : x));
    s.locales = { ...s.locales, fr_FR: j };
  });
  mutate('F16', (s) => { s.web = s.web.replace('固定 11 条', '固定 8 条'); });
  /* 第 20 轮任务 L：profile JSON $string: 引用键纳入 F7 覆盖 */
  mutate('F7', (s) => {
    const j = JSON.parse(JSON.stringify(s.locales.es_ES));
    j.string = j.string.filter((x) => x.name !== 'form_display_name');
    s.locales = { ...s.locales, es_ES: j };
  });

  let bad = 0;
  for (const arm of arms) {
    if (arm.red) console.log(`  ✅ ${arm.tag} 变异 ⇒ 判红（${arm.fails.length} 条）`);
    else {
      bad++;
      console.error(`  ❌ ${arm.tag} 变异未判红（门禁有漏）`);
      console.error('     ' + arm.fails.join('\n     '));
    }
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
  console.error('❌ check-phone-shell-parity-4 判红 ' + fails.length + ' 条：');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
try {
  await behavior(src);
} catch (e) {
  console.error('❌ 行为测试判红：' + (e && e.stack ? e.stack : String(e)));
  process.exit(1);
}
console.log('✅ 通过：手机壳第 14 轮门禁（F1/F2/F3/F8/F9/F10/F11/F12/R05/R06/P02/P05/F7/F16）。');