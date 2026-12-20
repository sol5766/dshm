#!/usr/bin/env node
/**
 * 浏览器截图能力守卫（2026-12-20 起：旧扩展方案已移除；PC 走海泰 CDP / 移动端走 ArkWeb）。
 *
 * 判据：
 *   ① 插件（dshm-tool-browser）：
 *      · 保留 browserScreenshotEnabled 开关（DSHM_BROWSER_SCREENSHOT=off 可关），默认开启；
 *      · browser_screenshot 注册被 browserScreenshotEnabled() 条件包住；
 *      · browser_status 区分 ArkWeb 截图能力（enabled(arkweb)）。
 *   ② CDP 后端（hostcore/app/dshm-browser-cdp.cjs）：
 *      · screenshot 工具走 Page.captureScreenshot 并返回 base64（插件负责落盘）；
 *      · 不再引用旧的扩展（chrome.debugger / chrome.tabs）。
 *   ③ Host 不再残留旧扩展方案（browser-extension / /dshm-browser/start）。
 * 对照臂（变异体）必须判红。
 */
import { readFileSync } from 'node:fs';

const PLUGIN = 'hostcore/plugins/dshm-tool-browser/lib/index.js';
const CDP = 'hostcore/app/dshm-browser-cdp.cjs';
const HOST = 'hostcore/app/main.js';

export function inspectScreenshot(pluginSource, cdpSource, hostSource) {
  const problems = [];
  if (!pluginSource.includes('export function browserScreenshotEnabled(env = process.env)')) {
    problems.push('Host 插件缺少 browserScreenshotEnabled 开关');
  }
  if (!/String\(env\.DSHM_BROWSER_SCREENSHOT[^\n]*\n\s*return mode !== 'off'/.test(pluginSource)) {
    problems.push('截图开关默认开启，且必须保留 DSHM_BROWSER_SCREENSHOT=off 关闭开关');
  }
  const condition = pluginSource.indexOf('if (browserScreenshotEnabled())');
  const register = pluginSource.indexOf("name: 'browser_screenshot'");
  if (condition < 0 || register < 0 || condition > register) {
    problems.push('browser_screenshot 注册没有被 browserScreenshotEnabled() 条件包住');
  }
  if (!pluginSource.includes('screenshot = browserScreenshotEnabled()')
    || !pluginSource.includes("'enabled(arkweb)'")) {
    problems.push('browser_status 没有区分 ArkWeb 截图能力（enabled(arkweb)）');
  }
  if (!cdpSource.includes("tool === 'screenshot'") || !cdpSource.includes('Page.captureScreenshot')
    || !cdpSource.includes('base64: data')) {
    problems.push('海泰 CDP 后端缺少 screenshot（Page.captureScreenshot → base64）');
  }
  if (cdpSource.includes('chrome.debugger') || cdpSource.includes('chrome.tabs')) {
    problems.push('CDP 后端不应引用旧扩展 API');
  }
  if (hostSource.includes('browser-extension') || hostSource.includes('/dshm-browser/start')) {
    problems.push('Host 仍残留旧扩展方案（browser-extension / /dshm-browser/start）');
  }
  return problems;
}

const pluginSource = readFileSync(PLUGIN, 'utf8');
const cdpSource = readFileSync(CDP, 'utf8');
const hostSource = readFileSync(HOST, 'utf8');
const problems = inspectScreenshot(pluginSource, cdpSource, hostSource);

if (process.argv.includes('--self-test')) {
  const badPlugin = pluginSource.replace('if (browserScreenshotEnabled()) {', 'if (true) {');
  const badCdp = cdpSource.replace("tool === 'screenshot'", "tool === 'screenshot_off'");
  const badStatus = pluginSource.replace("'enabled(arkweb)'", "'enabled'");
  const badHost = hostSource + '\n// browser-extension\n';
  const arms = [
    ['Host 无条件注册 browser_screenshot', inspectScreenshot(badPlugin, cdpSource, hostSource).length > 0],
    ['CDP 后端缺少 screenshot 分支', inspectScreenshot(pluginSource, badCdp, hostSource).length > 0],
    ['browser_status 不再区分 ArkWeb 截图能力', inspectScreenshot(badStatus, cdpSource, hostSource).length > 0],
    ['Host 残留旧扩展方案', inspectScreenshot(pluginSource, cdpSource, badHost).length > 0],
  ];
  const missed = arms.filter(([, red]) => !red).map(([label]) => label);
  if (missed.length > 0) {
    console.error(`SELF-TEST FAIL: 变异体没有被截图门禁识别：${missed.join(' / ')}`);
    process.exit(3);
  }
  console.log('SELF-TEST PASS');
}

if (problems.length > 0) {
  for (const p of problems) console.error('FAIL: ' + p);
  process.exit(1);
}
console.log('PASS: 截图能力守卫通过（PC 海泰 CDP / 移动端 ArkWeb，旧扩展方案已移除）');
