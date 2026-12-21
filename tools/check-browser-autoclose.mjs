#!/usr/bin/env node
/**
 * 门禁：浏览器「任务结束自动关闭」的接线（2026-12-20 起：PC 海泰 CDP / 移动端 ArkWeb，旧扩展方案已移除）。
 *
 * 判据：
 *   ① Host（hostcore/app/main.js）：
 *      · `/dshm-open-link` 成功拉起后才调用 onLaunched（只关"为本次任务开的"浏览器）；
 *      · boot 链把 armAutoClose 交给外开桥端点；全局订阅 session/event（global:true），只认 turn/end；
 *      · turn/end 时调用 closeLaunchedBrowser → PC 走 browserCdpBackend.invoke('close'，移动端走 arkWeb.invoke('close'；
 *      · 两小时未等到 turn/end 只解除武装（不强行关）；DSHM_BROWSER_AUTOCLOSE=off 可关闭；
 *      · 旧扩展方案（WS 桥 / 调试页 / 扩展解压）不残留。
 *   ② CDP 后端（hostcore/app/dshm-browser-cdp.cjs）：
 *      · close 用 Target.closeTarget；单标签页只保留不关闭（避免海泰 terminate timeout 卡死）。
 *   ③ 插件（dshm-tool-browser）：
 *      · click/type/tab_select 内部失败会抛错（assertInnerOk）；browserToolsEnabled 守卫在注册前；不再引用旧扩展。
 * 对照臂（变异体）必须判红。
 */
import { readFileSync } from 'node:fs';

const HOST_FILE = 'hostcore/app/main.js';
const CDP_FILE = 'hostcore/app/dshm-browser-cdp.cjs';
const PLUGIN_FILE = 'hostcore/plugins/dshm-tool-browser/lib/index.js';
const BROWSER_PANE_FILE = 'entry/src/main/ets/desktop/DesktopBrowserPane.ets';

function inspect(files) {
  const notes = [];
  let pass = 0;
  let fail = 0;
  const ok = (cond, msg) => {
    if (cond) { pass++; notes.push('  PASS  ' + msg); } else { fail++; notes.push('  FAIL  ' + msg); }
  };
  const host = files.host;
  const cdp = files.cdp;
  const plugin = files.plugin;

  // ── Host ──
  ok(host.includes("path: '/dshm-open-link'"), 'Host：外开端点仍在');
  ok(host.includes('onLaunched({ url: target, id });'), 'Host：只有拉起成功才回调 onLaunched（武装自动关闭）');
  ok(host.includes("result.ok === true && typeof onLaunched === 'function'"),
    'Host：onLaunched 的触发条件 = result.ok === true');
  ok(host.includes('registerOpenLinkEndpoint(ctx, browserBridge && browserBridge.armAutoClose);'),
    'Host：boot 链把 armAutoClose 交给外开桥');
  ok(host.includes("void closeLaunchedBrowser('turn-end turn=' + turn);"),
    'Host：自动关闭的 session/event 监听真的接上');
  ok(host.includes('{ global: true }'),
    'Host：订阅带 { global: true }（否则 session 作用域的 filter 会把根上下文排除）');
  ok(host.includes("event.type !== 'turn/end'"), 'Host：只认 turn/end');
  ok(host.includes("browserCdpBackend.invoke('close'"), 'Host：turn/end 时调用海泰浏览器 CDP close');
  ok(host.includes("arkWeb.invoke('close'"), 'Host：移动端 turn/end 时调用内置浏览器 close');
  ok(host.includes('DSHM_BROWSER_AUTOCLOSE'), 'Host：提供 DSHM_BROWSER_AUTOCLOSE 开关');
  ok(host.includes("disarmAutoClose('deadline") && !host.includes("closeLaunchedBrowser('deadline')"),
    'Host：deadline 只解除武装，不强行关闭');
  ok(host.includes('function browserAutomationEnabled(env = process.env)') &&
    host.includes("if (mode === 'off') return false;") &&
    host.includes('browserAutomationEnabled() ? registerBrowserBridge(ctx) : null'),
    'Host：浏览器桥三端注册（DSHM_BROWSER_TOOLS=off 可关）');
  ok(!host.includes("path: '/browser-bridge'") && !host.includes("path: '/dshm-browser/start'") &&
    !host.includes('browser-extension') && !host.includes("path: '/dshm-browser/extension'"),
    'Host：旧扩展方案（WS 桥 / 调试页 / 扩展解压）已全部移除');
  ok(!host.includes('DSHM Browser Bridge') && !host.includes('invokeOnClient'),
    'Host：无旧扩展客户端桥接残留');

  // ── CDP 后端 ──
  ok(cdp.includes("tool === 'close'"), 'CDP：close 工具分支存在');
  ok(cdp.includes('if (pages.length <= 1)'), 'CDP：单标签页保护分支存在');
  ok(cdp.includes("via: 'single-tab-kept'"), 'CDP：单标签页只保留、不关闭（避免海泰 terminate 卡死）');
  ok(cdp.includes('Target.closeTarget'), 'CDP：多标签页用 Target.closeTarget 关闭本次页');

  // ── 插件 ──
  ok(plugin.includes('function assertInnerOk(tool, result)') &&
    plugin.includes("assertInnerOk('browser_click', result)") &&
    plugin.includes("assertInnerOk('browser_type', result)"),
    '插件：click/type 的浏览器内失败不再包装成成功');
  ok(plugin.includes("assertInnerOk('browser_tab_select', result)") &&
    plugin.includes('browser_tab_select：标签页没有成功切到前台'),
    '插件：切标签页未激活时如实失败');
  ok(plugin.includes('export function browserToolsEnabled(env = process.env)') &&
    plugin.includes('if (!browserToolsEnabled())') &&
    plugin.indexOf('if (!browserToolsEnabled())') < plugin.indexOf('ctx.tools.register('),
    '插件：browser_* 三端注册（由 browserToolsEnabled() 守卫）');
  ok(!plugin.includes('DSHM Browser Bridge') && !plugin.includes('浏览器扩展'),
    '插件：不再引用旧扩展方案');
  return { pass, fail, notes };
}

// F-09：浏览器是通用不可信内容面，必须沿用 DesktopHtmlPreview.ets 已编译的 onPermissionRequest deny 写法，
// 同时不丢掉既有的 DOM storage / 导航 / 无痕 / file·geolocation 拒绝。WebApp 与语音权限路由不在此列。
function inspectBrowserPermission(files) {
  const notes = [];
  let pass = 0;
  let fail = 0;
  const ok = (cond, msg) => {
    if (cond) { pass++; notes.push('  PASS  ' + msg); } else { fail++; notes.push('  FAIL  ' + msg); }
  };
  const pane = files.browserPane;
  const deny = '.onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })';

  ok(pane.includes(deny), '浏览器：Web 显式 onPermissionRequest -> deny（与 DesktopHtmlPreview 已编译写法逐字一致）');
  ok(pane.includes('incognitoMode: true'), '浏览器：保留 incognitoMode: true');
  ok(pane.includes('domStorageAccess(true)'), '浏览器：保留 domStorageAccess(true)');
  ok(pane.includes('fileAccess(false)'), '浏览器：保留 fileAccess(false) 拒绝');
  ok(pane.includes('geolocationAccess(false)'), '浏览器：保留 geolocationAccess(false) 拒绝');
  ok(pane.includes('.onLoadIntercept(') && pane.includes('.onPageEnd('), '浏览器：保留导航拦截与页面结束接线');

  return { pass, fail, notes };
}

const files = {
  host: readFileSync(HOST_FILE, 'utf8'),
  cdp: readFileSync(CDP_FILE, 'utf8'),
  plugin: readFileSync(PLUGIN_FILE, 'utf8'),
  browserPane: readFileSync(BROWSER_PANE_FILE, 'utf8'),
};

console.log('== 主体：任务结束自动关闭浏览器 ==');
const main = inspect(files);
for (const line of main.notes) console.log(line);
console.log(`  小计：${main.pass} passed / ${main.fail} failed`);
console.log('\n== F-09：浏览器网页权限拒绝契约 ==');
const perm = inspectBrowserPermission(files);
for (const line of perm.notes) console.log(line);
console.log(`  小计：${perm.pass} passed / ${perm.fail} failed`);

let failed = main.fail > 0 || perm.fail > 0;

const arms = [
  { name: 'A：摘掉 session/event 订阅（永远不会触发关闭）',
    files: { ...files, host: files.host.replace("void closeLaunchedBrowser('turn-end turn=' + turn);", '/* removed */') } },
  { name: 'B：把 turn/end 改成 turn/start（一开始任务就关）',
    files: { ...files, host: files.host.replace("event.type !== 'turn/end'", "event.type !== 'turn/start'") } },
  { name: 'C：PC close 不再走海泰 CDP',
    files: { ...files, host: files.host.replace("browserCdpBackend.invoke('close'", "someOther.invoke('close'") } },
  { name: 'D：删掉 CDP 单标签页保护（会再次触发海泰 terminate 卡死）',
    files: { ...files, cdp: files.cdp.replace('if (pages.length <= 1) {', 'if (false) {') } },
  { name: 'E：外开成功后不再武装（自动关闭整体失效）',
    files: { ...files, host: files.host.replace('onLaunched({ url: target, id });', '/* unarmed */') } },
  { name: 'F：click 失败不再抛错（工具层误报成功）',
    files: { ...files, plugin: files.plugin.replace("assertInnerOk('browser_click', result);", '') } },
  { name: 'G：删掉 browserToolsEnabled 守卫',
    files: { ...files, plugin: files.plugin.replace('if (!browserToolsEnabled()) {', 'if (false) {') } },
  { name: 'H：Host 删掉 DSHM_BROWSER_TOOLS=off 开关',
    files: { ...files, host: files.host.replace("if (mode === 'off') return false;", '/* off switch removed */') } },
  { name: 'I：旧扩展残留回归（加回 /browser-bridge 路径）',
    files: { ...files, host: files.host + "\n// path: '/browser-bridge'\n" } },
  { name: 'K：摘掉浏览器 onPermissionRequest deny（不可信网页又能申请 Web 权限）',
    inspector: inspectBrowserPermission,
    files: {
      ...files,
      browserPane: files.browserPane.replace(
        '.onPermissionRequest((event: OnPermissionRequestEvent): void => { event.request.deny(); })',
        '/* removed */'),
    },
  },
];

for (const arm of arms) {
  const mutated = (arm.inspector || inspect)(arm.files);
  const red = mutated.fail > 0;
  console.log(`\n== 对照臂 ${arm.name} ==`);
  console.log(`  变异体：${mutated.pass} passed / ${mutated.fail} failed（期望 failed > 0）`);
  if (!red) {
    console.log('  FAIL  变异体竟然全绿 => 判据是恒真摆设，必须修');
    failed = true;
  } else {
    console.log('  PASS  变异体如期变红 => 判据有牙');
  }
}

console.log('\nRESULT: ' + (failed ? 'FAIL' : 'PASS')
  + ` —— 主体 ${main.pass}/${main.fail}，对照臂 ${arms.length} 组`);
process.exit(failed ? 1 : 0);
