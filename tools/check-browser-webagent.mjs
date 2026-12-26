#!/usr/bin/env node
/**
 * 门禁：PC 海泰浏览器直连的 HT Web Agent 1.x 动作集对齐（2026-12-24，海泰 2.0.29 / HT Web Agent 1.0.23）。
 *
 * 判据：
 *   ① CDP 后端（hostcore/app/dshm-browser-cdp.cjs）：
 *      · 持久 Page.enable 会话，能接收 Page.javascriptDialogOpening 并处理 JS 对话框；
 *      · 具备 back/forward/reload/find/hover/scroll/press/select/select_text/get_html/wait/upload/dialog/tab_new/tab_close 分支；
 *      · screenshot 支持 fullPage，状态回报 Haitai 版本；
 *      · 不引入旧扩展桥（/browser-bridge、chrome.debugger、chrome.tabs）。
 *   ② 插件（dshm-tool-browser）：
 *      · 注册上述 browser_* 工具（PC desktop 专用，移动端仍保留原有 ArkWeb 工具集）；
 *      · click 支持 selector/text/坐标，type 支持 selector/submit，screenshot 支持 fullPage；
 *      · 错误仍走 assertInnerOk，不再引用旧扩展。
 * 带 2 个变异体对照臂。
 */
import { readFileSync } from 'node:fs';

const CDP_FILE = 'hostcore/app/dshm-browser-cdp.cjs';
const PLUGIN_FILE = 'hostcore/plugins/dshm-tool-browser/lib/index.js';

function inspect(files) {
  const cdp = files.cdp;
  const plugin = files.plugin;
  const notes = [];
  let pass = 0;
  let fail = 0;
  const ok = (cond, msg) => {
    if (cond) { pass++; notes.push('  PASS  ' + msg); } else { fail++; notes.push('  FAIL  ' + msg); }
  };
  const backendTools = ['back', 'forward', 'reload', 'find', 'hover', 'scroll', 'press', 'select', 'select_text', 'get_html', 'wait', 'upload', 'dialog', 'tab_new', 'tab_close'];
  ok(cdp.includes('function getPageSession') && cdp.includes("s.call('Page.enable'") && cdp.includes('Page.javascriptDialogOpening')
    && cdp.includes('Page.handleJavaScriptDialog') && cdp.includes('assertNoPendingDialog'),
    'CDP：持久 Page.enable 会话 + 对话框事件捕获/处理');
  ok(backendTools.every((t) => cdp.includes(`tool === '${t}'`)),
    'CDP：Web Agent 动作分支齐全（' + backendTools.join('/') + '）');
  ok(cdp.includes("tool === 'screenshot'") && cdp.includes('Page.getLayoutMetrics') && cdp.includes('cssContentSize')
    && cdp.includes('fullPage === true'), 'CDP：截图支持 fullPage（Page.getLayoutMetrics）');
  ok(cdp.includes('haitaiVersion') && cdp.includes('htbrowser'), 'CDP：状态解析并回报海泰版本');
  ok(!cdp.includes('/browser-bridge') && !cdp.includes('chrome.debugger') && !cdp.includes('chrome.tabs'),
    'CDP：不引入旧扩展桥/扩展 API');

  const pluginTools = ['browser_back', 'browser_forward', 'browser_reload', 'browser_find', 'browser_hover', 'browser_scroll',
    'browser_press', 'browser_select', 'browser_select_text', 'browser_html', 'browser_wait', 'browser_upload',
    'browser_dialog', 'browser_tab_new', 'browser_tab_close', 'browser_eval'];
  ok(pluginTools.every((t) => plugin.includes(`name: '${t}'`)),
    '插件：注册全部 Web Agent 对等工具（' + pluginTools.length + ' 个）');
  ok(plugin.includes('if (isDesktopForm()) {') && plugin.indexOf('if (isDesktopForm()) {') > plugin.indexOf('function apply(ctx)'),
    '插件：扩强工具仅在 PC desktop 暴露（移动端保留 ArkWeb 工具集）');
  ok(plugin.includes("selector: { type: 'string'") && plugin.includes("submit: { type: 'boolean'")
    && plugin.includes("fullPage: { type: 'boolean'"), '插件：click/type/screenshot 扩展参数（selector/text/坐标/submit/fullPage）');
  ok(plugin.includes("assertInnerOk('browser_click', result)") && plugin.includes("assertInnerOk('browser_type', result)")
    && plugin.includes('assertInnerOk(spec.name, result)') && plugin.includes('registerCdpTool(ctx, {'),
    '插件：动作失败继续经 assertInnerOk 如实报错');
  ok(plugin.includes('haitaiVersion') && plugin.includes('Haitai ') && plugin.includes('browser_status'),
    '插件：状态详情展示海泰版本');
  ok(!plugin.includes('DSHM Browser Bridge') && !plugin.includes('浏览器扩展'), '插件：不引用旧扩展方案');
  return { pass, fail, notes };
}

const files = { cdp: readFileSync(CDP_FILE, 'utf8'), plugin: readFileSync(PLUGIN_FILE, 'utf8') };
const main = inspect(files);
console.log('== 主体：海泰 CDP / HT Web Agent 动作集 ==');
for (const line of main.notes) console.log(line);
console.log(`  小计：${main.pass} passed / ${main.fail} failed`);
let failed = main.fail > 0;

const arms = [
  { name: 'A：CDP 删掉 find 分支', files: { ...files, cdp: files.cdp.replace("if (tool === 'find')", "if (tool === 'find_removed')") } },
  { name: 'B：插件删掉 browser_upload 注册', files: { ...files, plugin: files.plugin.replace("name: 'browser_upload'", "name: 'browser_upload_removed'") } },
];
for (const arm of arms) {
  const mutated = inspect(arm.files);
  const red = mutated.fail > 0;
  console.log(`\n== 对照臂 ${arm.name} ==`);
  console.log(`  变异体：${mutated.pass} passed / ${mutated.fail} failed（期望 failed > 0）`);
  if (!red) { console.log('  FAIL  变异体竟然全绿'); failed = true; } else console.log('  PASS  变异体如期变红');
}
console.log('\nRESULT: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
