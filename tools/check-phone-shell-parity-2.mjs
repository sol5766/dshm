#!/usr/bin/env node
/**
 * 手机壳第 11 轮 follow-up 门禁（R10-6 N1..N8/N10 + R10-3 AR-14/AR-15）。
 *
 * 【钉什么】
 *   N1 主题切换重采 pageBg：pageBg 按主题模式打标，切主题旧采样作废并两拍重采；旧主题回调作废。
 *   N2 SIDEBAR_SHIM_JS 每拍 class 自愈（setFlag 幂等；七个档位类在 key 早退之前）。
 *   N3 phone EntryAbility.onConfigurationUpdate + 页面 dshConfigTick 刷新 splashDark/窗口外观。
 *   N4 扫描/提取按钮文案跟随 <html lang> 热更新（属性观察 + 在场即刷）。
 *   N5 目录选择 20s 超时与 API 23-25 内置浮层冲突：浮层打开前原生调用 HOLD 暂停超时。
 *   N6/N7 工作区浮层：DIALOG 语义/标题焦点/根选中态/目录行 Button/提示播报；外层 Scroll 防溢出。
 *   N8 残余硬编码中文改资源（新建目录前缀/云同步禁用/同步失败/选择器三类错误），保留旧兜底。
 *   N10 扫描垫片：按钮在场不再扫 DOM；不在场 300ms 节流 + composer 局部优先。
 *   AR-14 CloudSyncSettings：遮罩不进焦点树，两个开关与插件复选框可读名，notice 播报（错误 alert 语气）。
 *   AR-15 WorkspaceBrowserOverlay：目录行 role/focusable/name、根切换选中态、提示播报。
 *
 * 用法：
 *   node tools/check-phone-shell-parity-2.mjs
 *   node tools/check-phone-shell-parity-2.mjs --self-test
 *
 * 退出码：0 通过；1 判红；3 自检有变异臂未判红（门禁不可信）。需要 Node 22+（stripTypeScriptTypes）。
 */

import { readFileSync } from 'node:fs';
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
    base: read('phone/src/main/resources/base/element/string.json'),
    en: read('phone/src/main/resources/en_US/element/string.json'),
    platformBase: read('platform/src/main/resources/base/element/string.json'),
    platformEn: read('platform/src/main/resources/en_US/element/string.json'),
  };
}

/* ------------------------------------------------------------------ */
/* 源码片段工具                                                        */
/* ------------------------------------------------------------------ */

function extractMethod(src, name) {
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

function templateAfter(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return '';
  const open = src.indexOf('`', at);
  if (open < 0) return '';
  let end = -1;
  for (let i = open + 1; i < src.length; i++) {
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === '`') { end = i; break; }
  }
  if (end < 0) return '';
  /* 按模板字面量求值（还原 \\s 等转义），与运行时注入网页的脚本逐字一致；
     SIDEBAR_SHIM_JS 内插值 ${SIDEBAR_STATE_ATTR} 在沙箱里给同名常量。 */
  try {
    return runInNewContext(src.slice(open, end + 1), { SIDEBAR_STATE_ATTR: 'data-dshm-sidebar' }, { timeout: 1000 });
  } catch (e) {
    return '';
  }
}

function overlayRegion(src) {
  const at = src.indexOf('WorkspaceBrowserOverlay() {');
  if (at < 0) return '';
  const end = src.indexOf('  /** 扫描配置', at);
  if (end < 0) return '';
  return src.slice(at, end);
}

/* ------------------------------------------------------------------ */
/* 静态判据（可被 self-test 变异）                                      */
/* ------------------------------------------------------------------ */

function evaluate(src) {
  const fails = [];
  const need = (tag, cond, msg) => { if (!cond) fails.push(`[${tag}] ${msg}`); };

  const web = src.web || '';
  const entry = src.entry || '';
  const cloud = src.cloud || '';
  const base = src.base || '';
  const en = src.en || '';
  const sidebar = templateAfter(web, 'const SIDEBAR_SHIM_JS: string =');
  const scan = templateAfter(web, 'const SCAN_SHIM_JS: string =');
  const picker = templateAfter(web, 'const PICKER_SHIM_JS: string =');
  const overlay = overlayRegion(web);

  /* ---------- N1 主题切换重采 ---------- */
  const applyTheme = extractMethod(web, 'applySystemBarTheme');
  const applyPage = extractMethod(web, 'applyPageBackground');
  const sample = extractMethod(web, 'samplePageBackground');
  need('N1', /private pageBgMode: string = ''/.test(web), '缺少 pageBgMode 打标字段');
  need('N1', /this\.pageBgMode !== mode/.test(applyTheme) && /this\.pageBg = '';/.test(applyTheme),
    'applySystemBarTheme 未在主题模式变化时作废旧 pageBg');
  need('N1', /this\.schedulePageBackgroundResample\(\)/.test(applyTheme), '主题切换未调度重采');
  need('N1', /private schedulePageBackgroundResample\(\): void/.test(web), '缺少 schedulePageBackgroundResample');
  need('N1', /const sampledMode: string = this\.themeMode;/.test(sample), 'samplePageBackground 未记录采样时主题');
  need('N1', /sampledMode: string/.test(applyPage) && /sampledMode !== this\.themeMode/.test(applyPage),
    'applyPageBackground 未丢弃旧主题回调');
  need('N1', /this\.pageBgMode = this\.themeMode;/.test(applyPage), 'applyPageBackground 未记录 pageBgMode');

  /* ---------- N2 侧栏 class 每拍自愈 ---------- */
  const earlyAt = sidebar.indexOf('if (key === appliedFormKey)');
  need('N2', earlyAt >= 0, 'SIDEBAR_SHIM_JS 缺少 appliedFormKey 幂等键');
  const flagNames = ['HANDHELD_CLASS', 'DESKTOP_CLASS', 'PC_CLASS', 'COMPACT_CLASS', 'PHONE_CLASS', 'TABLET_CLASS', 'FOLDABLE_CLASS'];
  for (const flag of flagNames) {
    const at = sidebar.indexOf('setFlag(htmlEl, ' + flag);
    need('N2', at >= 0 && (earlyAt < 0 || at < earlyAt), `setFlag(${flag}) 未提到 key 早退之前（每拍自愈缺失）`);
  }
  need('N2', /if \(on === has\) \{ return; \}/.test(sidebar), 'setFlag 非幂等（目标类已是当前态仍写 DOM）');

  /* ---------- N3 onConfigurationUpdate ---------- */
  need('N3', /import \{[^}]*\bConfiguration\b[^}]*\} from '@kit\.AbilityKit'/.test(entry), 'EntryAbility 未导入 Configuration');
  const cfg = extractMethod(entry, 'onConfigurationUpdate');
  need('N3', cfg.length > 0, 'phone EntryAbility 缺少 onConfigurationUpdate');
  need('N3', /this\.reassertWindowChrome\(/.test(cfg), 'onConfigurationUpdate 未重放窗口外观');
  need('N3', /dshConfigTick/.test(cfg), 'onConfigurationUpdate 未递增 dshConfigTick');
  need('N3', /@StorageProp\('dshConfigTick'\) @Watch\('onSystemConfigChanged'\)/.test(web), '页面未监听 dshConfigTick');
  const onCfg = extractMethod(web, 'onSystemConfigChanged');
  need('N3', /this\.splashDark = this\.systemAppearance\(\) === 'dark'/.test(onCfg), 'onSystemConfigChanged 未刷新 splashDark');
  need('N3', /this\.phase !== WebPhase\.READY \|\| !this\.webThemeReported/.test(onCfg), 'onSystemConfigChanged 未限定未接管态（非 READY 或 web 未上报）');

  /* ---------- N4 扫描按钮语言热更新 ---------- */
  need('N4', /document\.documentElement\.lang/.test(scan) && /function scanTitles\(\)/.test(scan),
    'SCAN_SHIM_JS 未现读 <html lang>');
  need('N4', /function applyLang\(/.test(scan) && /applyLang\(existingDoc, titles\.doc\)/.test(scan),
    '已在场按钮未刷新语言');
  need('N4', /attributeFilter: \['lang'\]/.test(scan), '未监听 lang 属性变化');
  for (const old of ["zh ? '扫描文档' : 'Scan document'", "zh ? '提取表格' : 'Extract table'",
    "makeButton('dshm-scan-sheet'", "makeButton('dshm-scan-doc'",
    "label.indexOf('Add files') >= 0", 'width:32px;height:32px',
    'background:var(--dsw-specific-selector)', 'border-radius:999px']) {
    need('N4', scan.includes(old), `旧断言丢失：${old}`);
  }
  need('N4', scan.indexOf("makeButton('dshm-scan-sheet'") < scan.indexOf("makeButton('dshm-scan-doc'"),
    '扫描/表格插入顺序被改反');

  /* ---------- N5 选择器 HOLD + 本地化 ---------- */
  need('N5', /globalThis\.__DSH_DIR_PICKER_HOLD__ = function/.test(picker), 'PICKER_SHIM 缺少 HOLD');
  need('N5', /}, 20000\);/.test(picker) && !picker.includes('120000'), 'P1-7 20s 超时旧断言破坏');
  need('N5', !picker.includes('resolve(null);'), 'P1-7 不许静默旧断言破坏');
  for (const zh of ['原生目录选择器不可用', '目录选择超时', '目录选择器未能启动']) {
    need('N5', picker.includes(zh), `P1-7 中文兜底字面量丢失：${zh}`);
  }
  need('N5', /__DSHM_PICK_TEXT__/.test(picker), 'PICKER_SHIM 未读取本地化文案');
  const hold = extractMethod(web, 'holdPickTimer');
  need('N5', /__DSH_DIR_PICKER_HOLD__/.test(hold), 'holdPickTimer 未调用 HOLD');
  const doPickAt = web.indexOf('async doPick(');
  const holdCallAt = web.indexOf('this.holdPickTimer(id)', doPickAt);
  const openAt = web.indexOf('this.openWorkspaceBrowser(ctx)', doPickAt);
  need('N5', doPickAt >= 0 && holdCallAt > doPickAt && openAt > holdCallAt, 'doPick 未在打开内置浮层前暂停超时');
  const loc = extractMethod(web, 'localizedShimScripts');
  need('N5', /__DSHM_PICK_TEXT__/.test(loc) && /desktop_webapp_pick_unavailable/.test(loc)
    && /item\.script === PICKER_SHIM_JS/.test(loc), 'localizedShimScripts 未注入 PICKER 文案');

  /* ---------- N6 / N7 / AR-15 工作区浮层 ---------- */
  need('N6', overlay.length > 0, '找不到 WorkspaceBrowserOverlay 区域');
  need('N6', /\.accessibilityRole\(AccessibilityRoleType\.DIALOG\)/.test(overlay),
    '浮层根缺 DIALOG 语义');
  need('N6', /\.id\('workspaceBrowserTitle'\)/.test(overlay) && /\.focusable\(true\)/.test(overlay),
    '标题未声明焦点锚点');
  need('N6', /requestFocus\('workspaceBrowserTitle'\)/.test(web), '打开浮层后未移入焦点');
  need('N6', /\.accessibilityRole\(AccessibilityRoleType\.TEXT\)/.test(overlay), '标题缺可读 role');
  need('AR-15', /\.accessibilitySelected\(index === this\.workspaceBrowserRootIndex\)/.test(overlay),
    '根切换缺 accessibilitySelected 选中态');
  need('AR-15', /Button\(\) \{/.test(overlay) && /\.accessibilityRole\(AccessibilityRoleType\.BUTTON\)/.test(overlay)
    && /\.accessibilityText\(name\)/.test(overlay), '目录行缺 Button/role/name');
  need('AR-15', /@State @Watch\('onWorkspaceBrowserNoteChanged'\) workspaceBrowserNote/.test(web)
    && /announceForAccessibilityNotInterrupt/.test(extractMethod(web, 'onWorkspaceBrowserNoteChanged')),
    '浮层提示未播报');
  need('N7', /constraintSize\(\{ maxHeight: '100%' \}\)/.test(overlay), '卡片外层未限高可滚');
  need('N7', /constraintSize\(\{ maxHeight: 240 \}\)/.test(overlay) && !/\.height\(240\)/.test(overlay),
    '目录列表仍固定 240 高');
  need('N7', /\.fadingEdge\(true\)/.test(overlay), '目录列表 fadingEdge 旧断言丢失');

  /* ---------- N8 残余中文资源化 ---------- */
  need('N8', !web.includes('工作区-${stamp}'), '新建目录前缀仍硬编码中文');
  need('N8', /desktop_webapp_new_folder_prefix/.test(web), '新建目录前缀未走资源');
  const stateJson = extractMethod(web, 'cloudSyncStateJson');
  /* 云同步状态/动作已委托 platform 共享编码器（encodeCloudState / encodeCloudActionReply），
     旧的内联禁用桩（desktop_webapp_cloud_disabled + 中文兜底 + disabled:true）已退役。 */
  need('N8', /encodeCloudState\(\)/.test(stateJson), 'cloudSyncStateJson 未委托 platform 共享编码器 encodeCloudState()');
  const actionJson = extractMethod(web, 'cloudSyncAction');
  need('N8', /encodeCloudActionReply\(/.test(actionJson) && /decideCloudAction\(/.test(actionJson),
    'cloudSyncAction 未委托 platform 共享判定 encodeCloudActionReply()/decideCloudAction()');
  need('N8', /desktop_webapp_sync_failed/.test(web) && /desktop_webapp_sync_unknown_error/.test(web),
    '同步失败提示未资源化');
  let jb = null;
  let je = null;
  try { jb = JSON.parse(base); } catch (e) { /* 下面判红 */ }
  try { je = JSON.parse(en); } catch (e) { /* 下面判红 */ }
  need('N8', jb !== null && je !== null, 'phone base/en string.json 非法');
  if (jb !== null && je !== null) {
    const namesBase = new Set(jb.string.map((x) => x.name));
    const namesEn = new Set(je.string.map((x) => x.name));
    for (const key of ['desktop_webapp_new_folder_prefix', 'desktop_webapp_cloud_disabled',
      'desktop_webapp_sync_failed', 'desktop_webapp_sync_unknown_error',
      'desktop_webapp_pick_unavailable', 'desktop_webapp_pick_timeout', 'desktop_webapp_pick_not_started']) {
      need('N8', namesBase.has(key) && namesEn.has(key), `资源缺键：${key}`);
    }
    const enCjk = je.string.filter((x) => /[\u4e00-\u9fff]/.test(x.value)).map((x) => x.name);
    need('N8', enCjk.length === 0, `en_US 资源含中文：${enCjk.join(',')}`);
    need('N8', namesBase.size === namesEn.size, 'base/en 键数不一致');
  }

  /* ---------- N10 扫描垫片性能 ---------- */
  need('N10', /existingDoc && existingDoc\.isConnected && existingSheet && existingSheet\.isConnected/.test(scan),
    '按钮在场时未走 O(1) 早退');
  need('N10', /SCAN_RETRY_MS/.test(scan) && /requestEnsure\(false\)/.test(scan), '未节流 DOM 扫描');
  need('N10', /!force && now - lastScanAt < SCAN_RETRY_MS/.test(scan), 'requestEnsure 未按 SCAN_RETRY_MS 节流');
  need('N10', scan.includes('[data-composer-seat] button'), 'findPlus 未优先 composer 局部');

  /* ---------- AR-14 CloudSyncSettings ---------- */
  need('AR-14', /import \{ accessibility \} from '@kit\.AccessibilityKit'/.test(cloud), '未导入 AccessibilityKit');
  need('AR-14', /@State @Watch\('onNoticeChanged'\) private noticeSeq: number = 0/.test(cloud), 'notice 未挂 @Watch');
  const setNotice = extractMethod(cloud, 'setNotice');
  need('AR-14', /this\.noticeSeq \+= 1/.test(setNotice), 'setNotice 未递增播报序号');
  const announce = extractMethod(cloud, 'announceNotice');
  need('AR-14', /announceForAccessibility' : 'announceForAccessibilityNotInterrupt'/.test(announce)
    && /accessibility\.sendAccessibilityEvent/.test(announce), 'announceNotice 未按错误/普通语气播报');
  need('AR-14', /\.accessibilityText\(this\.syncA11yEnable\)/.test(cloud), '开启云同步开关缺可读名');
  need('AR-14', /\.accessibilityText\(this\.syncA11yPlugins\)/.test(cloud), '同步已装插件开关缺可读名');
  /* 第 12 轮：两条可读名资源化（platform HAR 自带 base/en） */
  need('AR-14', /syncA11yEnable: Resource = \$r\('app\.string\.platform_cloud_sync_a11y_enable'\)/.test(cloud)
    && /syncA11yPlugins: Resource = \$r\('app\.string\.platform_cloud_sync_a11y_plugins'\)/.test(cloud),
    'CloudSyncSettings 开关可读名未走 platform 资源');
  {
    const pb = JSON.parse(src.platformBase);
    const pe = JSON.parse(src.platformEn);
    const find = (j, n) => (j.string || []).find((x) => x.name === n);
    need('AR-14', find(pb, 'platform_cloud_sync_a11y_enable')?.value === '开启云同步'
      && find(pb, 'platform_cloud_sync_a11y_plugins')?.value === '同步已装插件',
      'platform base 资源缺 CloudSync 开关可读名');
    need('AR-14', typeof find(pe, 'platform_cloud_sync_a11y_enable')?.value === 'string'
      && find(pe, 'platform_cloud_sync_a11y_enable').value.length > 0
      && !/[\u4e00-\u9fff]/.test(find(pe, 'platform_cloud_sync_a11y_enable').value)
      && !/[\u4e00-\u9fff]/.test(find(pe, 'platform_cloud_sync_a11y_plugins')?.value || ''),
      'platform en_US 资源缺 CloudSync 开关可读名或含中文');
  }
  need('AR-14', /\.accessibilityText\(p\.name\)/.test(cloud), '插件复选框缺可读名');
  need('AR-14', /\.accessibilityLevel\('no'\)/.test(cloud), '遮罩未移出无障碍焦点树');
  /* 原有功能不回退（开关/复选框统一为 API 26 沉浸光感控件，保留绑定与可读名） */
  need('AR-14', /import \{ ImmersiveCheckbox, ImmersiveSwitch \} from '\.\.\/ui\/ImmersiveControls'/.test(cloud),
    '云同步开关/复选框未走沉浸光感控件');
  need('AR-14', /ImmersiveSwitch\(\{\s*isOn: this\.engineState\.enabled,/.test(cloud)
    && /ImmersiveSwitch\(\{\s*isOn: this\.pluginSyncOn,/.test(cloud)
    && /ImmersiveCheckbox\(\{\s*checked: this\.pluginPicked\.has\(p\.name\),/.test(cloud),
    '云同步控件被改动/删除');

  /* ---------- 不回退 ---------- */
  need('KEEP', /dialogMaterial\(\)/.test(web), 'dialogMaterial() 被改动');
  need('KEEP', !/\bImmersiveMaterialKit\b(?!.*保留)/.test(cloud), 'CloudSyncSettings 不应引入 ImmersiveMaterialKit');

  return fails;
}

/* ------------------------------------------------------------------ */
/* 行为测试                                                            */
/* ------------------------------------------------------------------ */

function makePickerFixture(shim) {
  const model = { timers: [], next: 1, at: 1000 };
  const context = {
    Promise, Error, Math, JSON,
    Date: { now: () => model.at },
    setTimeout: (fn, delay) => { const id = model.next++; model.timers.push({ id, fn, at: model.at + delay }); return id; },
    clearTimeout: (id) => { model.timers = model.timers.filter((t) => t.id !== id); },
  };
  runInNewContext(shim, context, { timeout: 2000 });
  const advance = (ms) => {
    const target = model.at + ms;
    for (;;) {
      model.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      if (!model.timers.length || model.timers[0].at > target) break;
      const t = model.timers.shift();
      model.at = t.at;
      t.fn();
    }
    model.at = target;
  };
  return { model, context, advance };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function pickerBehavior(shim) {
  /* ① 无桥 + 有注入文案 ⇒ 本地化 reject */
  let f = makePickerFixture(shim);
  f.context.__DSHM_PICK_TEXT__ = { unavailable: 'EN unavailable', timeout: 'EN timeout', notStarted: 'EN start (%s)' };
  let settled = null;
  f.context.__DSH_DIRECTORY_PICKER__.pick().then((v) => { settled = { v }; }, (e) => { settled = { e: e.message }; });
  await flush();
  assert.deepEqual(settled, { e: 'EN unavailable' });

  /* ② 无桥 + 无注入 ⇒ 中文兜底（旧断言字面量） */
  f = makePickerFixture(shim);
  settled = null;
  f.context.__DSH_DIRECTORY_PICKER__.pick().then((v) => { settled = { v }; }, (e) => { settled = { e: e.message }; });
  await flush();
  assert.ok(settled && settled.e && settled.e.includes('原生目录选择器不可用'), '无注入时应退回中文兜底');

  /* ③ startPick 非 ok ⇒ 本地化 notStarted（%s 替换） */
  f = makePickerFixture(shim);
  f.context.__DSHM_PICK_TEXT__ = { unavailable: 'EN unavailable', timeout: 'EN timeout', notStarted: 'EN start (%s)' };
  f.context.__DSHM_BRIDGES__ = { startPick: () => 'busy' };
  settled = null;
  f.context.__DSH_DIRECTORY_PICKER__.pick().then((v) => { settled = { v }; }, (e) => { settled = { e: e.message }; });
  await flush();
  assert.deepEqual(settled, { e: 'EN start (busy)' });

  /* ④ 内置浮层 HOLD：暂停 20s 超时；之后 RESOLVE 仍能拿到结果 */
  let pickId = '';
  f = makePickerFixture(shim);
  f.context.__DSHM_PICK_TEXT__ = { unavailable: 'EN unavailable', timeout: 'EN timeout', notStarted: 'EN start (%s)' };
  f.context.__DSHM_BRIDGES__ = { startPick: (id) => { pickId = id; return 'ok'; } };
  settled = null;
  f.context.__DSH_DIRECTORY_PICKER__.pick().then((v) => { settled = { v }; }, (e) => { settled = { e: e.message }; });
  await flush();
  assert.ok(pickId.length > 0, 'startPick 未收到 id');
  assert.equal(f.context.__DSH_DIR_PICKER_HOLD__(pickId), true, 'HOLD 未命中 pending');
  f.advance(25000);
  await flush();
  assert.equal(settled, null, '浮层打开期间仍被 20s 超时 reject');
  f.context.__DSH_DIR_PICKER_RESOLVE__(pickId, { path: '/storage/demo' });
  await flush();
  assert.deepEqual(settled, { v: '/storage/demo' });

  /* ⑤ 无 HOLD ⇒ 20s 超时 reject 且清理 pending */
  f = makePickerFixture(shim);
  f.context.__DSHM_PICK_TEXT__ = { unavailable: 'EN unavailable', timeout: 'EN timeout', notStarted: 'EN start (%s)' };
  f.context.__DSHM_BRIDGES__ = { startPick: (id) => { pickId = id; return 'ok'; } };
  settled = null;
  f.context.__DSH_DIRECTORY_PICKER__.pick().then((v) => { settled = { v }; }, (e) => { settled = { e: e.message }; });
  await flush();
  f.advance(20000);
  await flush();
  assert.deepEqual(settled, { e: 'EN timeout' });
  assert.equal(f.context.__DSH_DIR_PICKER_HOLD__(pickId), false, '超时后 pending 未清理');

  /* ⑥ 取消（path:null）照常结算 null */
  f = makePickerFixture(shim);
  f.context.__DSHM_BRIDGES__ = { startPick: (id) => { pickId = id; return 'ok'; } };
  settled = 'unset';
  f.context.__DSH_DIRECTORY_PICKER__.pick().then((v) => { settled = { v }; }, (e) => { settled = { e: e.message }; });
  await flush();
  f.context.__DSH_DIR_PICKER_RESOLVE__(pickId, { path: null });
  await flush();
  assert.deepEqual(settled, { v: null });
}

function scanFixture(shim) {
  const model = { at: 100000, childCbs: [], attrCbs: [], intervals: [], fullScans: 0, composerScans: 0, plusPresent: true };
  const byId = {};
  let plus = null;

  const mkEl = (tag) => {
    const attrs = {};
    const listeners = {};
    const el = {
      id: '', tagName: tag.toUpperCase(), title: '', innerHTML: '', value: '',
      style: { cssText: '' }, isConnected: false, parentNode: null,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      click() { (listeners.click || []).forEach((fn) => fn()); },
    };
    return el;
  };

  const host = {
    children: [],
    insertBefore(node, ref) {
      if (node.parentNode) {
        const old = node.parentNode.children.indexOf(node);
        if (old >= 0) node.parentNode.children.splice(old, 1);
      }
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(node); else this.children.splice(at, 0, node);
      node.parentNode = this;
      node.isConnected = true;
      if (node.id) byId[node.id] = node;
      return node;
    },
    removeChild(node) {
      const at = this.children.indexOf(node);
      if (at >= 0) this.children.splice(at, 1);
      node.parentNode = null;
      node.isConnected = false;
      return node;
    },
  };
  plus = mkEl('button');
  plus.setAttribute('aria-label', 'Add files');
  plus.parentElement = host;
  Object.defineProperty(plus, 'nextSibling', {
    get() { const i = host.children.indexOf(plus); return i < 0 || i + 1 >= host.children.length ? null : host.children[i + 1]; },
  });
  host.children.push(plus);

  const document = {
    readyState: 'complete',
    documentElement: { lang: 'zh-CN' },
    body: host,
    createElement: (tag) => mkEl(tag),
    getElementById: (id) => { const el = byId[id]; return el && el.isConnected ? el : null; },
    querySelectorAll: (sel) => {
      if (sel === '[data-composer-seat] button,[data-composer-seat] [role=button]') {
        model.composerScans++;
        return model.plusPresent ? [plus] : [];
      }
      if (sel === 'button,[role=button]') {
        model.fullScans++;
        return model.plusPresent ? [plus] : [];
      }
      return [];
    },
    querySelector: () => null,
    addEventListener: () => {},
  };
  class MutationObserver {
    constructor(cb) { this.cb = cb; }
    observe(target, opts) {
      if (opts && opts.attributes) model.attrCbs.push(this.cb); else model.childCbs.push(this.cb);
    }
    disconnect() {}
  }
  const context = {
    document, window: {}, MutationObserver, console, JSON, Math, Promise,
    Date: { now: () => model.at },
    setInterval: (fn, ms) => { model.intervals.push({ fn, ms }); return model.intervals.length; },
    setTimeout: () => 0,
    clearInterval: () => {},
  };
  runInNewContext(shim, context, { timeout: 2000 });
  return { model, document, host, plus, byId };
}

function scanBehavior(shim) {
  const f = scanFixture(shim);
  assert.ok(f.model.childCbs.length > 0, '未安装 childList 观察器');
  assert.ok(f.model.attrCbs.length > 0, '未安装 lang 属性观察器');
  const { host, byId, document } = f;

  /* 初始插入：加号 → 扫描文档 → 提取表格 */
  assert.deepEqual(host.children.map((c) => c.id || 'plus'), ['plus', 'dshm-scan-doc', 'dshm-scan-sheet'],
    '扫描/提取按钮顺序错误');
  const doc = byId['dshm-scan-doc'];
  const sheet = byId['dshm-scan-sheet'];
  assert.equal(doc.title, '扫描文档');
  assert.equal(doc.getAttribute('aria-label'), '扫描文档');
  assert.equal(sheet.title, '提取表格');
  assert.ok(doc.style.cssText.includes('width:32px;height:32px'), '按钮尺寸回退');
  assert.ok(doc.style.cssText.includes('background:var(--dsw-specific-selector)'), '按钮底色回退');
  assert.ok(doc.style.cssText.includes('border-radius:999px'), '按钮圆角回退');
  assert.ok(doc.innerHTML.includes('<svg'), '按钮图标缺失');
  const docHtml = doc.innerHTML;

  /* N4：lang 热切换 ⇒ title/aria-label 更新、不重建节点 */
  document.documentElement.lang = 'en-US';
  f.model.attrCbs.forEach((cb) => cb());
  assert.equal(byId['dshm-scan-doc'], doc, '语言切换重建了按钮');
  assert.equal(doc.title, 'Scan document');
  assert.equal(doc.getAttribute('aria-label'), 'Scan document');
  assert.equal(sheet.title, 'Extract table');
  assert.equal(doc.innerHTML, docHtml, '语言切换不应重绘图标');

  /* N10：按钮在场时，childList 变更不再触发 DOM 扫描 */
  f.model.fullScans = 0;
  f.model.composerScans = 0;
  for (let i = 0; i < 10; i++) {
    f.model.at += 1000;
    f.model.childCbs.forEach((cb) => cb());
  }
  assert.equal(f.model.fullScans, 0, '按钮在场时仍全量 querySelectorAll');
  assert.equal(f.model.composerScans, 0, '按钮在场时仍查 composer');

  /* 按钮被 SPA 重渲染清掉 ⇒ 重新插入（composer 局部命中，不落全量兜底） */
  host.removeChild(byId['dshm-scan-doc']);
  host.removeChild(byId['dshm-scan-sheet']);
  f.model.at += 1000;
  f.model.composerScans = 0;
  f.model.fullScans = 0;
  f.model.childCbs.forEach((cb) => cb());
  assert.deepEqual(host.children.map((c) => c.id || 'plus'), ['plus', 'dshm-scan-doc', 'dshm-scan-sheet'],
    '按钮被清除后未自愈');
  assert.equal(byId['dshm-scan-doc'].title, 'Scan document', '重插后文案未跟随当前语言');
  assert.ok(f.model.composerScans >= 1, '未优先 composer 局部查找');
  assert.equal(f.model.fullScans, 0, 'composer 命中时不应全量扫描');

  /* N10：找不到加号时按 300ms 节流（同拍重复变更只扫一次） */
  f.model.plusPresent = false;
  host.removeChild(byId['dshm-scan-doc']);
  host.removeChild(byId['dshm-scan-sheet']);
  f.model.at += 1000;
  f.model.childCbs.forEach((cb) => cb());
  f.model.composerScans = 0;
  f.model.fullScans = 0;
  for (let i = 0; i < 10; i++) f.model.childCbs.forEach((cb) => cb());
  assert.equal(f.model.fullScans + f.model.composerScans, 0, '300ms 内重复变更未节流');
  f.model.at += 400;
  f.model.childCbs.forEach((cb) => cb());
  assert.equal(f.model.composerScans, 1, '节流窗口后未重试');
  assert.equal(f.model.fullScans, 1, 'composer 未命中时应全量兜底一次');
}

function sidebarBehavior(shim) {
  const start = shim.indexOf('function setFlag(');
  assert.ok(start >= 0, 'SIDEBAR_SHIM 缺少 setFlag');
  let depth = 0;
  let end = -1;
  for (let i = shim.indexOf('{', start); i < shim.length; i++) {
    if (shim[i] === '{') depth++;
    else if (shim[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  assert.ok(end > start, 'setFlag 解析失败');
  const fn = runInNewContext(shim.slice(start, end) + '\nsetFlag', {}, { timeout: 1000 });
  const calls = [];
  let cls = 'dshm-handheld dshm-phone';
  const el = { getAttribute: (k) => (k === 'class' ? cls : null), setAttribute: (k, v) => { cls = v; calls.push(v); } };
  fn(el, 'dshm-phone', true);   // 已在 ⇒ 不写 DOM
  fn(el, 'dshm-desktop', false); // 不在 + 关 ⇒ 不写 DOM
  assert.equal(calls.length, 0, 'setFlag 对已是当前态的类仍写 DOM');
  fn(el, 'dshm-desktop', true);  // 需补 ⇒ 写一次
  assert.equal(calls.length, 1);
  assert.ok(cls.split(' ').includes('dshm-desktop'));
  fn(el, 'dshm-phone', false);   // 需摘 ⇒ 写一次
  assert.equal(calls.length, 2);
  assert.ok(!cls.split(' ').includes('dshm-phone'));
}

function themeFixture(web) {
  const names = ['applySystemBarTheme', 'samplePageBackground', 'schedulePageBackgroundResample',
    'applyPageBackground', 'onSystemConfigChanged', 'replayPageBackground'];
  const methods = names.map((n) => extractMethod(web, n)).join('\n');
  const src = stripTs(`class Probe {
  pageBg = '';
  pageBgMode = '';
  systemBarApplied = '';
  webThemeReported = false;
  themeMode = '';
  windowBg = '';
  phase = 'ready';
  everReady = true;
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
  const model = { timers: [], next: 1, at: 0, bgCalls: [], css: 'rgb(255, 255, 255)', jsCbs: [] };
  const context = {
    Promise, console, JSON, Math, Object, Number, String, RegExp,
    AppStorage: { setOrCreate: () => {} },
    KEY_APPEARANCE_MODE: 'dshAppearanceMode',
    WebPhase: { BOOTING: 'booting', LOADING: 'loading', READY: 'ready', ERROR: 'error' },
    windowChromeFor: (mode) => (mode === 'dark'
      ? { bg: '#151517', lightIcon: false, content: '#FFFFFF' }
      : { bg: '#FFFFFF', lightIcon: true, content: '#182431' }),
    statusBarOwnedByApp: () => true,
    SYSTEM_BAR_HANDOFF_BG: '#00000000',
    hilog: { info: () => {}, debug: () => {}, warn: () => {} },
    DOMAIN: 0, TAG: 't',
    setTimeout: (fn, delay) => { const id = model.next++; model.timers.push({ id, fn, at: model.at + (delay || 0) }); return id; },
    clearTimeout: (id) => { model.timers = model.timers.filter((t) => t.id !== id); },
  };
  const Probe = runInNewContext(src, context, { timeout: 2000 });
  const make = () => {
    const p = new Probe();
    p.decorWin = {
      setWindowSystemBarProperties: () => Promise.resolve(),
      setWindowBackgroundColor: (v) => { model.bgCalls.push(v); },
    };
    p.controller = { runJavaScript: (js, cb) => { model.jsCbs.push(cb); } };
    return p;
  };
  const runTimers = () => {
    for (let guard = 0; guard < 20 && model.timers.length; guard++) {
      model.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const t = model.timers.shift();
      model.at = t.at;
      t.fn();
    }
  };
  const flushJs = () => {
    const cbs = model.jsCbs;
    model.jsCbs = [];
    for (const cb of cbs) cb(null, model.css);
  };
  return { make, model, runTimers, flushJs };
}

function themeBehavior(web) {
  /* N1 ①：亮→暗切换，旧 pageBg 作废，窗口底色退回深色 chrome，再重采深色页面底 */
  let f = themeFixture(web);
  let p = f.make();
  p.themeMode = 'light';
  p.pageBg = '#FFFFFF';
  p.pageBgMode = 'light';
  p.systemBarApplied = 'light';
  p.applySystemBarTheme('dark');
  assert.equal(p.themeMode, 'dark');
  assert.equal(p.pageBg, '', '切主题未作废旧 pageBg');
  assert.equal(p.windowBg, '#151517', '切主题后窗口底色仍停在旧主题色');
  assert.equal(f.model.bgCalls[f.model.bgCalls.length - 1], '#151517');
  f.model.css = 'rgb(21, 21, 23)';
  f.runTimers();
  f.flushJs();
  assert.equal(p.pageBg, '#151517', '未重采到新主题页面底色');
  assert.equal(p.pageBgMode, 'dark');
  assert.equal(p.windowBg, '#151517');
  assert.equal(f.model.bgCalls[f.model.bgCalls.length - 1], '#151517');

  /* N1 ②：旧主题采样回调晚到 ⇒ 作废（不能把浅色写回深色状态） */
  f = themeFixture(web);
  p = f.make();
  p.themeMode = 'light';
  p.pageBg = '#FFFFFF';
  p.pageBgMode = 'light';
  p.systemBarApplied = 'light';
  p.samplePageBackground();
  f.model.css = 'rgb(255, 255, 255)';
  p.applySystemBarTheme('dark');
  f.flushJs();
  assert.equal(p.pageBg, '', '旧主题采样回调把旧色写回了');
  assert.equal(p.pageBgMode, '');

  /* N3：系统切深浅且页面未接管（非 READY / web 主题桥未上报）⇒ splashDark 与窗口外观立即刷新 */
  f = themeFixture(web);
  p = f.make();
  p.phase = 'booting';
  p.everReady = false;
  p.fakeSystem = 'dark';
  p.systemBarApplied = '';
  p.webThemeReported = false;
  p.onSystemConfigChanged();
  assert.equal(p.splashDark, true, '系统切深色后 splashDark 未刷新');
  assert.equal(p.systemBarApplied, 'dark', '启动页未按系统新外观重放窗口外观');
  /* 第 12 轮 P1：启动期第二次系统切换仍生效（旧判据 systemBarApplied==='' 会挡住第二次） */
  p.fakeSystem = 'light';
  p.onSystemConfigChanged();
  assert.equal(p.systemBarApplied, 'light', '启动期第二次系统切换未生效');

  /* N3：web 已接管（READY + webThemeReported）⇒ 不覆盖 web 上报的外观，并按采样底色重放窗口底色 */
  f = themeFixture(web);
  p = f.make();
  p.phase = 'ready';
  p.webThemeReported = true;
  p.themeMode = 'light';
  p.pageBg = '#FFFFFF';
  p.pageBgMode = 'light';
  p.systemBarApplied = 'light';
  p.fakeSystem = 'dark';
  p.onSystemConfigChanged();
  assert.equal(p.splashDark, true);
  assert.equal(p.systemBarApplied, 'light', 'web 已接管时被系统外观覆盖');
}

function announceBehavior(cloud, web) {
  const events = [];
  function EventInfo(type, bundle, module) { this.type = type; this.bundle = bundle; this.module = module; this.textAnnouncedForAccessibility = ''; }
  const accessibility = {
    EventInfo,
    sendAccessibilityEvent: (ev) => { events.push(ev); return Promise.resolve(); },
  };
  const freshCtx = () => ({ Promise, accessibility, console });

  /* AR-14：错误用 alert 语气，普通提示不打断 */
  const cloudSrc = stripTs(`class Probe {
  notice = '';
  noticeIsError = false;
  getUIContext() { return { getHostContext: () => ({ applicationInfo: { name: 'com.dshm.phone' } }) }; }
${extractMethod(cloud, 'onNoticeChanged')}
${extractMethod(cloud, 'announceNotice')}
}
Probe`);
  const CloudProbe = runInNewContext(cloudSrc, freshCtx(), { timeout: 2000 });
  const c = new CloudProbe();
  c.notice = '';
  c.onNoticeChanged();
  assert.equal(events.length, 0, '空提示不应播报');
  c.notice = '同步失败：网断了';
  c.noticeIsError = true;
  c.onNoticeChanged();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'announceForAccessibility', '错误提示未按 alert 语气播报');
  assert.equal(events[0].textAnnouncedForAccessibility, '同步失败：网断了');
  c.notice = '已开始同步';
  c.noticeIsError = false;
  c.onNoticeChanged();
  assert.equal(events.length, 2);
  assert.equal(events[1].type, 'announceForAccessibilityNotInterrupt', '普通提示应不打断语气');

  /* AR-15：工作区浮层提示播报 */
  events.length = 0;
  const webSrc = stripTs(`class Probe {
  workspaceBrowserNote = '';
  getUIContext() { return { getHostContext: () => ({ applicationInfo: { name: 'com.dshm.phone' } }) }; }
${extractMethod(web, 'onWorkspaceBrowserNoteChanged')}
}
Probe`);
  const WebProbe = runInNewContext(webSrc, freshCtx(), { timeout: 2000 });
  const w = new WebProbe();
  w.workspaceBrowserNote = '没有权限访问该目录';
  w.onWorkspaceBrowserNoteChanged();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'announceForAccessibilityNotInterrupt');
  assert.equal(events[0].textAnnouncedForAccessibility, '没有权限访问该目录');
}

async function behavior(src) {
  const scan = templateAfter(src.web, 'const SCAN_SHIM_JS: string =');
  const picker = templateAfter(src.web, 'const PICKER_SHIM_JS: string =');
  const sidebar = templateAfter(src.web, 'const SIDEBAR_SHIM_JS: string =');
  await pickerBehavior(picker);
  scanBehavior(scan);
  sidebarBehavior(sidebar);
  themeBehavior(src.web);
  announceBehavior(src.cloud, src.web);
}

/* ------------------------------------------------------------------ */
/* 自检：每个变异臂必须判红                                             */
/* ------------------------------------------------------------------ */

function selfTest(src) {
  const base = evaluate(src);
  if (base.length > 0) {
    console.error('自检前置失败：当前源码本就判红，无法区分变异臂：\n' + base.map((x) => '  ' + x).join('\n'));
    return 3;
  }
  const arms = [];
  const mutate = (name, edit) => {
    const copy = { ...src };
    edit(copy);
    const fails = evaluate(copy);
    const red = fails.some((f) => f.startsWith('[' + name + ']') || (name === 'AR-15' && f.startsWith('[AR-15]')));
    arms.push({ name, red, fails });
  };

  mutate('N1', (s) => { s.web = s.web.replace('if (this.pageBgMode !== mode) {', 'if (false) {'); });
  mutate('N1', (s) => { s.web = s.web.replace('if (sampledMode !== this.themeMode) {', 'if (false) {'); });
  mutate('N2', (s) => { s.web = s.web.replace('setFlag(htmlEl, HANDHELD_CLASS, !desktop);', ''); });
  mutate('N2', (s) => { s.web = s.web.replace('if (on === has) { return; }', ''); });
  mutate('N3', (s) => { s.entry = s.entry.replace(/  onConfigurationUpdate\(newConfig: Configuration\): void \{[\s\S]*?\n  \}/, ''); });
  mutate('N3', (s) => { s.web = s.web.replace(/@StorageProp\('dshConfigTick'\) @Watch\('onSystemConfigChanged'\)/, ''); });
  mutate('N4', (s) => { s.web = s.web.replace('      applyLang(existingDoc, titles.doc);\n      applyLang(existingSheet, titles.sheet);', ''); });
  mutate('N4', (s) => { s.web = s.web.replace("attributeFilter: ['lang']", 'attributeFilter: []'); });
  mutate('N5', (s) => { s.web = s.web.replace('globalThis.__DSH_DIR_PICKER_HOLD__ = function (id) {', 'globalThis.__DSH_DIR_PICKER_HOLD_OFF__ = function (id) {'); });
  mutate('N5', (s) => { s.web = s.web.replace('        this.holdPickTimer(id);', ''); });
  mutate('N6', (s) => { s.web = s.web.replace('    .accessibilityRole(AccessibilityRoleType.DIALOG)\n', ''); });
  mutate('N6', (s) => { s.web = s.web.replace("requestFocus('workspaceBrowserTitle')", "requestFocus('other')"); });
  mutate('N7', (s) => { s.web = s.web.replace("      .constraintSize({ maxHeight: '100%' })\n", ''); });
  mutate('N7', (s) => { s.web = s.web.replace('.constraintSize({ maxHeight: 240 })', '.height(240)'); });
  mutate('N8', (s) => {
    s.web = s.web.replace("const prefix: string = this.textRes($r('app.string.desktop_webapp_new_folder_prefix'));", "const prefix: string = '工作区-';");
    s.web = s.web.replace("${prefix.length > 0 ? prefix : 'workspace-'}${stamp}", '工作区-${stamp}');
  });
  mutate('N8', (s) => { s.web = s.web.replace("return encodeCloudState();", "return '{\"ready\":false,\"disabled\":true}'"); });
  mutate('N8', (s) => { s.web = s.web.replace('const decision: CloudActionDecision = decideCloudAction(action,', 'const decision: CloudActionDecision = decideCloudActionDisabled(action,'); });
  mutate('N8', (s) => { s.en = s.en.replace(/\{\s*"name": "desktop_webapp_pick_timeout",\s*"value": "[^"]*"\s*\},?/, ''); });
  mutate('N10', (s) => { s.web = s.web.replace('    if (existingDoc && existingDoc.isConnected && existingSheet && existingSheet.isConnected) {', '    if (false) {'); });
  mutate('N10', (s) => { s.web = s.web.replace('    if (!force && now - lastScanAt < SCAN_RETRY_MS) { return; }', ''); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace('                    .accessibilityText(this.syncA11yEnable)\n', ''); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace('this.noticeSeq += 1;', ''); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace("        .accessibilityLevel('no')\n", ''); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace('isOn: this.engineState.enabled,', 'isOn: false,'); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace('isOn: this.pluginSyncOn,', 'isOn: false,'); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace('checked: this.pluginPicked.has(p.name),', 'checked: false,'); });
  mutate('AR-14', (s) => { s.cloud = s.cloud.replace('ImmersiveSwitch({', 'Toggle({ type: ToggleType.Switch,'); });
  mutate('AR-15', (s) => { s.web = s.web.replace('                .accessibilitySelected(index === this.workspaceBrowserRootIndex)\n', ''); });
  mutate('AR-15', (s) => { s.web = s.web.replace("                .accessibilityRole(AccessibilityRoleType.BUTTON)\n                .accessibilityText(name)\n", ''); });

  let bad = 0;
  for (const arm of arms) {
    if (arm.red) {
      console.log(`  ✅ ${arm.name} 变异 ⇒ 判红（${arm.fails.length} 条）`);
    } else {
      bad++;
      console.error(`  ❌ ${arm.name} 变异未判红（门禁有漏）`);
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

/* ------------------------------------------------------------------ */
/* 入口                                                                */
/* ------------------------------------------------------------------ */

const src = load();
if (process.argv.includes('--self-test')) {
  process.exit(selfTest(src));
}

const fails = evaluate(src);
if (fails.length > 0) {
  console.error('❌ check-phone-shell-parity-2 判红 ' + fails.length + ' 条：');
  for (const f of fails) console.error('  ✗ ' + f);
  process.exit(1);
}
try {
  await behavior(src);
} catch (e) {
  console.error('❌ 行为测试判红：' + (e && e.stack ? e.stack : String(e)));
  process.exit(1);
}
console.log('✅ 通过：手机壳第 11 轮 follow-up 门禁（N1 主题重采 / N2 class 自愈 / N3 配置更新 / N4 语言 / N5 浮层超时 / N6-N7 浮层 a11y+溢出 / N8 资源化 / N10 扫描性能 / AR-14 / AR-15）。');