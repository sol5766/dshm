#!/usr/bin/env node
/**
 * 门禁：手机原生壳（phone）第 9 轮收口 —— 返回键/单套横滑/设置 gate/工作区浮层/启动页/
 * 选择器错误/抽屉遮罩/按压主题/扫描按钮/状态栏带/本地化资源一致性。
 *
 * 全部离线、只读源码与资源；不依赖设备/构建。
 *
 * 用法：
 *   node tools/check-phone-shell-parity.mjs
 *   node tools/check-phone-shell-parity.mjs --self-test
 *
 * 退出码：0 通过；1 有缺陷；3 自检失败。
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FILES = {
  web: 'phone/src/main/ets/pages/WebApp.ets',
  touch: 'dshcompat/src/main/ets/TouchFeedback.ets',
  baseStrings: 'phone/src/main/resources/base/element/string.json',
  enStrings: 'phone/src/main/resources/en_US/element/string.json',
  baseColors: 'phone/src/main/resources/base/element/color.json',
  darkColors: 'phone/src/main/resources/dark/element/color.json',
};

function loadSources() {
  const out = {};
  for (const [k, rel] of Object.entries(FILES)) {
    out[k] = readFileSync(join(ROOT, rel), 'utf8');
  }
  out.media = {
    baseFolder: existsSync(join(ROOT, 'phone/src/main/resources/base/media/dsh_file_folder.svg')),
    baseChevron: existsSync(join(ROOT, 'phone/src/main/resources/base/media/dsh_browser_chevron_right_outline.svg')),
    darkChevron: existsSync(join(ROOT, 'phone/src/main/resources/dark/media/dsh_browser_chevron_right_outline.svg')),
  };
  return out;
}

function shimOf(src, name) {
  const marker = 'const ' + name + ': string = `';
  const at = src.indexOf(marker);
  if (at < 0) return '';
  const start = at + marker.length;
  const end = src.indexOf('`;', start);
  return end > start ? src.slice(start, end) : '';
}

const CJK = /[\u4e00-\u9fff]/;

function judge(src) {
  const problems = [];
  const web = src.web;
  const touch = src.touch;
  const base = JSON.parse(src.baseStrings).string;
  const en = JSON.parse(src.enStrings).string;
  const baseMap = new Map(base.map((s) => [s.name, s.value]));
  const enMap = new Map(en.map((s) => [s.name, s.value]));
  const baseColors = JSON.parse(src.baseColors).color;
  const darkColors = JSON.parse(src.darkColors).color;

  /* ── P1-2 返回键先关原生浮层 ─────────────────────────────────────────── */
  if (!/private consumeNativeOverlayBack\(\): boolean \{/.test(web)) {
    problems.push('P1-2: 缺少 consumeNativeOverlayBack()');
  }
  const backMethod = /onBackPress\(\): boolean \{([\s\S]*?)\n  \}/.exec(web);
  if (!backMethod || !/if \(this\.consumeNativeOverlayBack\(\)\) \{\s*return true;/.test(backMethod[1])) {
    problems.push('P1-2: onBackPress 没有先消费原生浮层');
  }
  if (!/private requestWebRootBack\(\): void \{\s*if \(this\.consumeNativeOverlayBack\(\)\) \{ return; \}/.test(web)) {
    problems.push('P1-2: requestWebRootBack 没有先消费原生浮层');
  }
  if (!/private onBackTickRequest\(\): void \{\s*if \(this\.consumeNativeOverlayBack\(\)\) \{ return; \}/.test(web)) {
    problems.push('P1-2: onBackTickRequest 没有先消费原生浮层');
  }
  const helper = /private consumeNativeOverlayBack\(\): boolean \{([\s\S]*?)\n  \}/.exec(web);
  if (helper) {
    const body = helper[1];
    if (!body.includes('this.workspaceBrowserOpen') || !body.includes('this.closeWorkspaceBrowser({ path: null, error: \'\' })')) {
      problems.push('P1-2: 原生浮层助手没有关闭工作区浏览器并取消');
    }
    if (!body.includes('this.cloudSyncOpen') || !body.includes('this.cloudSyncAutoLogin = false')) {
      problems.push('P1-2: 原生浮层助手没有关闭云同步面板');
    }
  }

  /* ── P1-3 只保留一套横滑 + 单一 onTouch ───────────────────────────────── */
  const touchHandlers = (web.match(/\.onTouch\(/g) || []).length;
  if (touchHandlers !== 1) {
    problems.push('P1-3: Web 组件 .onTouch 数量应为 1（实际 ' + touchHandlers + '），双回调会覆盖/粘住按压态');
  }
  if (!web.includes('finishWebTouchFeedback(event, this.controller)')) {
    problems.push('P1-3: 唯一 onTouch 没有驱动 finishWebTouchFeedback');
  }
  for (const dead of ['handleWebSwipeTouch', 'runSwipeShim', '__DSHM_SWIPE__']) {
    if (web.includes(dead)) problems.push('P1-3: 原生横滑残留 ' + dead + '（与 JS 快滑双触发）');
  }
  const sidebar = shimOf(web, 'SIDEBAR_SHIM_JS');
  if (!sidebar.includes('__DSHM_FLICK__') || !sidebar.includes('openLeft()') || !sidebar.includes('openRight()')) {
    problems.push('P1-3: 缺少唯一保留的 JS 快滑（__DSHM_FLICK__）');
  }
  if (!sidebar.includes("querySelector('[role=\"dialog\"],[data-shortcut-modal],[aria-modal=\"true\"],[role=\"menu\"],[role=\"listbox\"]')")) {
    problems.push('P1-3: JS 快滑没有排除 data-shortcut-modal 等浮层');
  }

  /* ── P1-4 设置横置垫片仅直板机（折叠屏保持 PC 竖排） ──────────────────── */
  const settings = shimOf(web, 'SETTINGS_SHIM_JS');
  const compactFn = /function compact\(\) \{([\s\S]*?)\n  \}/.exec(settings);
  if (!compactFn) {
    problems.push('P1-4: 找不到 SETTINGS_SHIM_JS compact()');
  } else {
    const body = compactFn[1];
    if (body.includes('COMPACT_CLASS') || body.includes('|| cur.indexOf(PHONE_CLASS) >= 0')) {
      problems.push('P1-4: compact() 仍把 dshm-compact 当启用条件（折叠屏单屏被误伤）');
    }
    if (!/if \(cur\.indexOf\(FOLDABLE_CLASS\) >= 0\) \{ return false; \}/.test(body)) {
      problems.push('P1-4: compact() 没有在折叠屏早退');
    }
    if (!/if \(cur\.indexOf\(PHONE_CLASS\) >= 0\) \{ return true; \}/.test(body)) {
      problems.push('P1-4: compact() 丢了直板机（PHONE_CLASS）路径');
    }
  }
  if (!settings.includes("var MOBILE_CLASS = 'dshm-set-mobile'")) {
    problems.push('P1-4: 设置垫片缺少自管启用类 MOBILE_CLASS');
  }
  if (!settings.includes("var P = 'html.' + MOBILE_CLASS")) {
    problems.push('P1-4: 设置 CSS 选择器未统一挂到 MOBILE_CLASS');
  }
  if (!settings.includes('removeClass(html, MOBILE_CLASS)') || !settings.includes('addClass(html, MOBILE_CLASS)')) {
    problems.push('P1-4: tick 未随判据挂/摘 MOBILE_CLASS');
  }

  /* ── P1-5 工作区兜底浮层与 entry 对齐（资源/图标/告警色/fadingEdge） ──── */
  const overlayAt = web.indexOf('WorkspaceBrowserOverlay() {');
  const overlayEnd = web.indexOf('  /** 扫描配置', overlayAt);
  const overlay = overlayAt >= 0 && overlayEnd > overlayAt ? web.slice(overlayAt, overlayEnd) : '';
  if (!overlay) {
    problems.push('P1-5: 找不到 WorkspaceBrowserOverlay');
  } else {
    for (const need of [
      "app.string.desktop_webapp_pick_workspace",
      "app.string.desktop_webapp_api_no_folder_picker",
      "app.string.desktop_common_cancel",
      "app.media.dsh_file_folder",
      "app.media.dsh_browser_chevron_right_outline",
      "app.color.desktop_state_warn_label",
      '.fadingEdge(true)',
    ]) {
      if (!overlay.includes(need)) problems.push('P1-5: 工作区浮层缺少 ' + need);
    }
    for (const m of overlay.matchAll(/'([^'\n]*)'/g)) {
      if (CJK.test(m[1])) problems.push('P1-5: 工作区浮层仍有硬编码中文文案：' + m[1].slice(0, 40));
    }
  }
  if (!web.includes('label: ResourceStr;')) {
    problems.push('P1-5: WorkspaceBrowserRoot.label 应为 ResourceStr');
  }
  if (!/private textRes\(res: Resource, arg\?: string \| number\): string \{/.test(web)) {
    problems.push('P1-5: 缺少 textRes 资源取文案助手');
  }
  for (const hard of ['应用下载目录', '读取目录失败：', '新建目录失败：', '已经在当前可访问范围的根目录']) {
    if (web.includes(hard)) problems.push('P1-5: 仍有硬编码中文：' + hard);
  }

  /* ── P1-6 启动页淡出/令牌色/重试键 ───────────────────────────────────── */
  if (!/TransitionEffect\.opacity\(0\)\.animation\(\{ duration: 132, curve: Curve\.EaseOut \}\)/.test(web)) {
    problems.push('P1-6: 启动页缺少 132ms 淡出过渡');
  }
  if (!web.includes('.color(HarmonyColor.TEXT_PRIMARY)') || !web.includes('.backgroundColor(HarmonyColor.SURFACE_TERTIARY)')) {
    problems.push('P1-6: 启动页进度条未用 HarmonyColor 令牌');
  }
  if (!/import \{[^}]*HarmonyColor[^}]*\} from 'appstate'/.test(web)) {
    problems.push('P1-6: 未从 appstate 引入 HarmonyColor');
  }
  if (web.includes("app.string.desktop_account_onboarding_retry")) {
    problems.push('P1-6: 错误页重试仍用 onboarding 重试键');
  }
  if (!web.includes("app.string.desktop_web_error_retry")) {
    problems.push('P1-6: 错误页缺少 desktop_web_error_retry');
  }

  /* ── P1-7 目录选择器桥不许静默（reject + 20s） ───────────────────────── */
  const picker = shimOf(web, 'PICKER_SHIM_JS');
  if (!picker) {
    problems.push('P1-7: 找不到 PICKER_SHIM_JS');
  } else {
    if (picker.includes('resolve(null);')) problems.push('P1-7: PICKER_SHIM 仍 resolve(null) 静默失败');
    if (picker.includes('120000')) problems.push('P1-7: PICKER_SHIM 超时仍是 120s');
    if (!picker.includes('}, 20000);')) problems.push('P1-7: PICKER_SHIM 超时不是 20s');
    if (!picker.includes('原生目录选择器不可用') || !picker.includes('目录选择超时') || !picker.includes('目录选择器未能启动')) {
      problems.push('P1-7: PICKER_SHIM 缺少可读的 reject 原因');
    }
  }

  /* ── P2-8 抽屉遮罩令牌/过渡 ─────────────────────────────────────────── */
  if (sidebar.includes('rgba(0,0,0,0.38)')) problems.push('P2-8: 抽屉遮罩仍硬编码 rgba(0,0,0,0.38)');
  if (!sidebar.includes('background:var(--dsw-alias-bg-mask-1);backdrop-filter:var(--dsw-mask-blur);opacity:0;transition:opacity var(--ds-transition-duration-slow) var(--ds-ease-in-out)')) {
    problems.push('P2-8: 抽屉遮罩未使用官方遮罩令牌/模糊/透明度过渡');
  }
  if (!sidebar.includes('opacity:1;pointer-events:auto')) {
    problems.push('P2-8: 抽屉遮罩展开态未切到 opacity:1');
  }
  if (sidebar.includes('box-shadow:0 6px 28px')) {
    problems.push('P2-8: 自绘抽屉仍带 box-shadow 投影（官方无投影）');
  }

  /* ── P2-9 按压墨色按应用主题 ────────────────────────────────────────── */
  const theme = shimOf(web, 'THEME_SHIM_JS');
  if (!theme.includes("setAttribute('data-dshm-theme', mode)")) {
    problems.push('P2-9: THEME_SHIM 没有把应用主题写到 html[data-dshm-theme]');
  }
  if (!touch.includes('html[data-dshm-theme="light"] { --dshm-touch-ink:') ||
      !touch.includes('html[data-dshm-theme="dark"] { --dshm-touch-ink:')) {
    problems.push('P2-9: TouchFeedback 未按 html[data-dshm-theme] 取墨色');
  }

  /* ── P2-10 扫描/提取按钮尺寸/底色/顺序/文案 ─────────────────────────── */
  const scan = shimOf(web, 'SCAN_SHIM_JS');
  if (!scan) {
    problems.push('P2-10: 找不到 SCAN_SHIM_JS');
  } else {
    if (scan.includes('width:20px;height:20px') || scan.includes('background:transparent')) {
      problems.push('P2-10: 扫描按钮仍是 20×20 透明');
    }
    if (!scan.includes('width:32px;height:32px') || !scan.includes('background:var(--dsw-specific-selector)') ||
        !scan.includes('color:var(--dsw-alias-label-primary)') || !scan.includes('border-radius:999px')) {
      problems.push('P2-10: 扫描按钮未对齐官方 .add（32px 圆形 + selector 底 + primary 前景）');
    }
    if (!scan.includes("zh ? '扫描文档' : 'Scan document'") || !scan.includes("zh ? '提取表格' : 'Extract table'")) {
      problems.push('P2-10: 扫描/提取按钮缺少英文无障碍文案');
    }
    if (!scan.includes("label.indexOf('Add files') >= 0")) {
      problems.push('P2-10: findPlus 不识别英文加号按钮（Add files）');
    }
    const sheetAt = scan.indexOf("makeButton('dshm-scan-sheet'");
    const docAt = scan.indexOf("makeButton('dshm-scan-doc'");
    if (sheetAt < 0 || docAt < 0 || !(sheetAt < docAt)) {
      problems.push('P2-10: 插入顺序应保证 DOM 为 加号 → 扫描文档 → 提取表格');
    }
  }

  /* ── P2-11 原生浮层覆盖状态栏带 ─────────────────────────────────────── */
  if (overlay && !overlay.includes('.expandSafeArea(')) {
    problems.push('P2-11: 工作区浮层未 expandSafeArea 到状态栏带');
  }
  const cloudAt = web.indexOf('CloudSyncSettings({');
  if (cloudAt < 0) {
    problems.push('P2-11: 找不到 CloudSyncSettings 挂载');
  } else {
    const cloudBlock = web.slice(Math.max(0, cloudAt - 140), cloudAt + 700);
    if (!/Column\(\) \{\s*CloudSyncSettings\(\{/.test(cloudBlock) || !cloudBlock.includes('.expandSafeArea(')) {
      problems.push('P2-11: 云同步面板未包一层 expandSafeArea 覆盖状态栏带');
    }
  }

  /* ── P2-12 系统弹窗/错误页本地化 ────────────────────────────────────── */
  for (const need of [
    "app.string.desktop_webapp_share_title",
    "app.string.desktop_cloud_login",
    "app.string.desktop_cloud_login_confirm",
    "app.string.desktop_cloud_login_submit",
    "app.string.desktop_cloud_login_done",
    "app.string.desktop_cloud_login_failed",
    "app.string.desktop_webapp_open_browser_title",
    "app.string.desktop_webapp_open_action",
    "app.string.desktop_webapp_open_browser_failed_title",
    "app.string.desktop_webapp_open_browser_failed_message",
    "app.string.desktop_webapp_preview_failed_title",
    "app.string.desktop_webapp_preview_failed_message",
    "app.string.phone_common_ok",
    "app.string.phone_bg_transfer_title_on",
    "app.string.phone_bg_transfer_title_off",
    "app.string.phone_bg_transfer_message_on",
    "app.string.phone_bg_transfer_message_off",
    "app.string.phone_bg_transfer_action_on",
    "app.string.phone_bg_transfer_action_off",
    "app.string.desktop_webapp_error_main_resource",
    "app.string.desktop_webapp_error_token_rejected",
    "app.string.desktop_webapp_error_http_status",
    "app.string.phone_webapp_render_exit",
    "app.string.phone_webapp_open_local_core_failed",
  ]) {
    if (!web.includes(need)) problems.push('P2-12: 缺少资源接线 ' + need);
  }
  const codeOnly = web
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/[^\n]*$/gm, '');
  for (const hard of ['打开外部浏览器？', '无法打开外部浏览器', '系统预览未受理', '登录华为账号',
    '开启后台继续任务？', '关闭后台继续任务？', '主资源加载失败：', '页面渲染进程异常退出',
    'Host 拒绝了本次令牌', 'Host 返回 HTTP', 'DSHM 回答', '未能打开本地核心页面', '知道了']) {
    if (codeOnly.includes(hard)) problems.push('P2-12: 仍有硬编码中文文案：' + hard);
  }

  /* ── P3-13 / 资源一致性 ─────────────────────────────────────────────── */
  if (base.length !== en.length) {
    problems.push(`P3-13: 手机 base(${base.length}) 与 en_US(${en.length}) 文案条数不一致`);
  }
  for (const name of baseMap.keys()) {
    if (!enMap.has(name)) problems.push('P3-13: en_US 缺少字符串 ' + name);
  }
  for (const name of enMap.keys()) {
    if (!baseMap.has(name)) problems.push('P3-13: base 缺少字符串 ' + name);
  }
  if (!enMap.get('perm_privacy_window_reason') || CJK.test(enMap.get('perm_privacy_window_reason') || '')) {
    problems.push('P3-13: en_US 缺少 perm_privacy_window_reason 或仍是中文');
  }
  for (const m of web.matchAll(/\$r\('app\.string\.([A-Za-z0-9_]+)'/g)) {
    const name = m[1];
    if (!baseMap.has(name)) problems.push('资源缺失: base 缺少 app.string.' + name);
    if (!enMap.has(name)) problems.push('资源缺失: en_US 缺少 app.string.' + name);
  }
  for (const m of web.matchAll(/r\('app\.string\.([A-Za-z0-9_]+)'/g)) {
    void m;
  }
  const newEn = ['desktop_webapp_root_downloads', 'desktop_webapp_pick_workspace', 'desktop_web_error_retry',
    'desktop_common_cancel', 'desktop_cloud_login', 'desktop_cloud_login_confirm', 'desktop_cloud_login_done',
    'desktop_cloud_login_failed', 'phone_common_ok', 'phone_webapp_render_exit', 'phone_webapp_open_local_core_failed',
    'phone_bg_transfer_title_on', 'phone_bg_transfer_title_off', 'phone_bg_transfer_message_on',
    'phone_bg_transfer_message_off', 'phone_bg_transfer_action_on', 'phone_bg_transfer_action_off'];
  for (const name of newEn) {
    const v = enMap.get(name);
    if (!v || CJK.test(v)) problems.push('P2-12: en_US 文案缺失或含中文：' + name);
  }
  if (!baseColors.some((c) => c.name === 'desktop_state_warn_label' && c.value === '#DD8629') ||
      !darkColors.some((c) => c.name === 'desktop_state_warn_label' && c.value === '#DD8629')) {
    problems.push('P1-5: phone base/dark color.json 缺少 desktop_state_warn_label');
  }
  if (!src.media.baseFolder || !src.media.baseChevron || !src.media.darkChevron) {
    problems.push('P1-5: phone 缺少目录/箭头 SVG 资源');
  }

  return problems;
}

const src = loadSources();
const problems = judge(src);
const selfTest = process.argv.includes('--self-test');

if (!selfTest) {
  if (problems.length > 0) {
    console.error(`❌ 手机壳一致性有 ${problems.length} 处缺陷：`);
    for (const p of problems) console.error('   · ' + p);
    process.exit(1);
  }
  console.log('✅ 通过：手机返回键/单套触控与横滑/设置直板机 gate/工作区浮层/启动页/选择器错误/'
    + '遮罩令牌/按压主题/扫描按钮/状态栏带/本地化资源，全部对齐。');
  process.exit(0);
}

const arms = [
  { name: 'P1-2 返回键不再关原生浮层', mutate: (s) => ({ ...s, web: s.web.replace(/if \(this\.consumeNativeOverlayBack\(\)\) \{\s*return true;\s*\}/, '') }) },
  { name: 'P1-2 浮层助手漏关云同步', mutate: (s) => ({ ...s, web: s.web.replace("this.cloudSyncOpen = false;\n      this.cloudSyncAutoLogin = false;\n      this.cloudSyncFocusKey = '';", "this.cloudSyncOpen = false;\n      this.cloudSyncFocusKey = '';") }) },
  { name: 'P1-3 恢复第二个 onTouch', mutate: (s) => ({ ...s, web: s.web.replace('.darkMode(WebDarkMode.Auto)', ".darkMode(WebDarkMode.Auto)\n          .onTouch((event: TouchEvent) => { void event; })") }) },
  { name: 'P1-3 快滑漏排浮层', mutate: (s) => ({ ...s, web: s.web.replace('[role="dialog"],[data-shortcut-modal],[aria-modal="true"],[role="menu"],[role="listbox"]', '[role="dialog"]') }) },
  { name: 'P1-4 设置 gate 退回 COMPACT_CLASS', mutate: (s) => ({ ...s, web: s.web.replace('if (cur.indexOf(FOLDABLE_CLASS) >= 0) { return false; }', 'if (cur.indexOf(COMPACT_CLASS) >= 0) { return true; }') }) },
  { name: 'P1-5 工作区文案退回硬编码', mutate: (s) => ({ ...s, web: s.web.replace("$r('app.string.desktop_webapp_pick_workspace')", "'选择工作区'") }) },
  { name: 'P1-5 浮层丢 fadingEdge', mutate: (s) => ({ ...s, web: s.web.replace('.fadingEdge(true)', '') }) },
  { name: 'P1-6 启动页丢淡出', mutate: (s) => ({ ...s, web: s.web.replace('TransitionEffect.opacity(0).animation({ duration: 132, curve: Curve.EaseOut })', 'TransitionEffect.IDENTITY') }) },
  { name: 'P1-7 选择器退回 resolve(null)', mutate: (s) => ({ ...s, web: s.web.replace("reject(new Error('目录选择器未能启动（状态：' + started + '）'));", 'resolve(null);') }) },
  { name: 'P1-7 选择器超时退回 120s', mutate: (s) => ({ ...s, web: s.web.replace('}, 20000);', '}, 120000);') }) },
  { name: 'P2-8 遮罩退回硬编码黑', mutate: (s) => ({ ...s, web: s.web.replace('background:var(--dsw-alias-bg-mask-1);backdrop-filter:var(--dsw-mask-blur);opacity:0;transition:opacity var(--ds-transition-duration-slow) var(--ds-ease-in-out)', 'background:rgba(0,0,0,0.38)') }) },
  { name: 'P2-9 主题属性不再写入', mutate: (s) => ({ ...s, web: s.web.replace("try { document.documentElement.setAttribute('data-dshm-theme', mode); } catch (e) { /* 无 DOM 属性：退回 prefers-color-scheme */ }", '') }) },
  { name: 'P2-9 墨色退回只跟系统', mutate: (s) => ({ ...s, touch: s.touch.replace('html[data-dshm-theme="dark"] { --dshm-touch-ink: rgba(225, 230, 242, .16); }', '') }) },
  { name: 'P2-10 扫描按钮退回 20×20 透明', mutate: (s) => ({ ...s, web: s.web.replace('width:32px;height:32px;border-radius:999px;', 'width:20px;height:20px;') }) },
  { name: 'P2-10 扫描按钮英文文案丢失', mutate: (s) => ({ ...s, web: s.web.replace("zh ? '扫描文档' : 'Scan document'", "'扫描文档'") }) },
  { name: 'P2-11 云同步浮层未包 Column 扩展层', mutate: (s) => ({ ...s, web: s.web.replace("        Stack() {\n          Column() {\n            CloudSyncSettings({", "        Stack() {\n          Row() {\n            CloudSyncSettings({") }) },
  { name: 'P3-13 英文隐私理由缺失', mutate: (s) => {
    const j = JSON.parse(s.enStrings);
    j.string = j.string.filter((x) => x.name !== 'perm_privacy_window_reason');
    return { ...s, enStrings: JSON.stringify(j) };
  } },
];

let armsOk = true;
console.log('--self-test：变异体必须逐条判红 --');
console.log(`   基线：${problems.length} 处问题（应为 0）`);
if (problems.length !== 0) {
  armsOk = false;
  console.log('   ❌ 基线自己就红，无法判定臂的灵敏度');
  for (const p of problems) console.log('      ' + p);
}
for (const arm of arms) {
  const mutated = arm.mutate(src);
  const changed = Object.keys(src).some((k) => mutated[k] !== src[k]);
  const judged = changed ? judge(mutated) : ['（变异未命中源码，臂失效）'];
  const red = changed && judged.length > 0;
  console.log(`  ${red ? '✅' : '❌'} ${arm.name} ⇒ ${red ? `判红（${judged.length} 处）` : '未判红（门禁没牙）'}`);
  if (!red) armsOk = false;
}
console.log(armsOk ? `\n✅ 自检通过：${arms.length} 条变异臂全部判红。` : '\n❌ 自检失败。');
process.exit(armsOk ? 0 : 3);