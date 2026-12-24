#!/usr/bin/env node
/**
 * 门禁 R23-16（隐藏 conversation-region 探针 Web 仍可聚焦 / 读屏 / 交互 —— R23 keyboard audit #4 / P2）：
 *
 * 背景：会话整域回退面（DesktopConversationRegionSurface.ets）的探针 ArkWeb 此前仅切
 * `opacity` / `hitTestBehavior` / `accessibilityLevel`，未同步 `focusable` / `tabIndex`。
 * 无第三方插件（原生兜底）的普通会话里，隐藏探针仍在 Tab 序列中，键盘焦点会停在
 * 不可见的 ArkWeb 上；外层宿主（DesktopConversationPane.ets ConversationRegionLayers）也只换了
 * `hitTestBehavior`，未按真实接管状态退出焦点 / 隐藏无障碍子树。
 *
 * R24 修订（R24 visual audit F1 / P1 回归）：R23 曾用 `.enabled(pageActive()/regionHeaderReady/regionBodyReady)`
 * 做隐藏门控，但 ArkWeb 自 `visible=false` 起被 `enabled(false)` 会连带冻结文档加载与脚本执行
 * （同仓 2026-12-12 真机结论，见 DesktopNativePluginSurface.ets:7796 先例），探针可能永不 onPageEnd /
 * 永不 ready。本门禁改为要求：**禁止任何 `.enabled(...)` 隐藏门控**，保留其它隔离手段。
 *
 * 本门禁要求：
 * 1. DesktopConversationRegionSurface.ets
 *    · `pageActive()` 按真实可见 + 目标链接判活（visible && target.length > 0）；
 *    · 探针 Web 链按同一判据同步 `.focusable(...)` / `.tabIndex(... ? 0 : -1)` /
 *      `.opacity` / `.hitTestBehavior` / `.accessibilityLevel(... 'no-hide-descendants')`；
 *      可见/激活时恢复（不得写死 true），隐藏时退出 Tab / 焦点 / 交互 / 读屏；
 *    · 禁止对探针 Web 使用 `.enabled(...)`（R24：会冻结 ArkWeb 加载，探针永不 ready）；
 *    · 保留 100% 宽高布局、`clip(true)`、文档开始注入与轮询链路；不得改用 `visibility` 隐藏
 *      或卸载探针（会破坏布局与尺寸测量）。
 * 2. DesktopConversationPane.ets
 *    · `ConversationRegionLayers()` 头部 / 正文两块宿主外层按 `regionHeaderReady` / `regionBodyReady`
 *      同步 `.focusable(false)` / `.hitTestBehavior(...)` / `.accessibilityLevel(... 'no-hide-descendants')`；
 *      禁止 `.enabled(...)` 隐藏门控（R24 同上，避免冻结探针加载）；就绪后恢复真实原版内容语义；
 *    · 保留头部/正文实测 extent、正文原位 position 与 Transparent 外层 Stack；
 *    · 只门控两块探针宿主，不得把原生会话内容（ConversationContents 等）一起包进焦点/使能门控；
 *    · 原生让位占位（R20 `enabled(!regionHeaderReplacesNative())` / `enabled(!regionBodyReplacesNative())`）
 *      与接管判据原样保留。
 *
 * 用法：
 *   node tools/check-conversation-region-focus-r23.mjs
 *   node tools/check-conversation-region-focus-r23.mjs --self-test
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  region: 'entry/src/main/ets/desktop/DesktopConversationRegionSurface.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
};

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

function countOf(text, needle) {
  if (!needle) return 0;
  return text.split(needle).length - 1;
}

/** 纯判定：t = { region, pane }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const region = (t.region ?? '').replace(/\r\n/g, '\n');
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  need(region.length > 0, '✗ 缺少 DesktopConversationRegionSurface.ets');
  need(pane.length > 0, '✗ 缺少 DesktopConversationPane.ets');

  // ── 1. 探针页：按真实可见/激活状态同步焦点 / Tab 序 / 无障碍，且不得 enabled 隐藏 ──────────
  {
    const activeFn = slice(region, 'private pageActive(): boolean {', ['\n  }']);
    need(activeFn !== undefined, '✗ region：找不到 pageActive() 激活判据');
    if (activeFn !== undefined) {
      need(activeFn.includes('return this.visible && this.target.length > 0;'),
        '✗ region：pageActive() 未按真实可见（visible）与目标链接判活');
    }
    const web = slice(region,
      "Web({ src: 'about:blank', controller: this.controller, incognitoMode: true })",
      ['.onPermissionRequest(']);
    need(web !== undefined, '✗ region：找不到探针 Web 链');
    if (web !== undefined) {
      need(web.includes('.focusable(this.pageActive())'),
        '✗ region：隐藏探针未同步 focusable（旧仅 opacity/hitTest，ArkWeb 默认仍可聚焦）');
      need(web.includes('.tabIndex(this.pageActive() ? 0 : -1)'),
        '✗ region：隐藏探针未从 Tab 序列排除（缺 tabIndex -1）');
      need(web.includes('.opacity(this.pageActive() ? 1 : 0)'),
        '✗ region：探针显隐未与 pageActive 同步');
      need(web.includes('.hitTestBehavior(this.pageActive() ? HitTestMode.Default : HitTestMode.None)'),
        '✗ region：探针命中未与 pageActive 同步');
      need(web.includes(".accessibilityLevel(this.pageActive() ? 'auto' : 'no-hide-descendants')"),
        '✗ region：隐藏探针未从无障碍树排除（缺 no-hide-descendants）');
      need(!/\.focusable\(true\)|\.enabled\(true\)/.test(web),
        '✗ region：探针焦点/使能被写死为 true（隐藏时仍可聚焦/交互）');
      // R24：旧 R23-16 的 `.enabled(pageActive())` 会冻结 ArkWeb 加载，必须完全移除。
      need(!web.includes('.enabled('),
        '✗ region：探针 Web 仍带 .enabled(...) 隐藏门控（R24 F1：enabled(false) 会冻结 ArkWeb 加载与脚本，探针永不 ready）');
      need(web.includes(".width('100%').height('100%')") && web.includes('.clip(true)'),
        '✗ region：探针 100% 布局 / clip 被改动（需保留布局与尺寸测量）');
      need(!web.includes('.visibility('),
        '✗ region：不得改用 visibility 隐藏探针（会破坏布局与尺寸测量）');
      need(web.includes('runJavaScriptOnDocumentStart(this.startScripts())') && web.includes('.onPageEnd('),
        '✗ region：探针文档注入 / 轮询测量链路被破坏');
    }
    const build = region.slice(region.lastIndexOf('  build() {'));
    need(build.includes(".width('100%').height('100%').alignItems(HorizontalAlign.Start)"),
      '✗ region：根 Column 布局尺寸被改动');
  }

  // ── 2. 宿主外层：与真实接管状态同步（禁 enabled），且不屏蔽原生会话内容 ────────────────
  {
    const layers = slice(pane, 'private ConversationRegionLayers() {',
      ['\n  /**\n   * 轨迹族插件面的挂载前提']);
    need(layers !== undefined, '✗ pane：找不到 ConversationRegionLayers()');
    if (layers !== undefined) {
      need(countOf(layers, 'DesktopConversationRegionSurface({') === 2,
        '✗ pane：会话整域回退面宿主数量异常（应仅头部 / 正文两块）');

      const headerChain = slice(layers, ".width('100%').height(this.conversationHeaderExtent())",
        ['\n        if (this.regionBodyMounted']);
      need(headerChain !== undefined, '✗ pane：找不到头部回退面外层链');
      if (headerChain !== undefined) {
        need(headerChain.includes('.focusable(false)'),
          '✗ pane：头部回退面外层未声明 self 不可聚焦');
        need(!headerChain.includes('.enabled('),
          '✗ pane：头部回退面外层仍带 .enabled(...) 隐藏门控（R24 F1：会冻结探针 ArkWeb 加载，探针永不 ready）');
        need(headerChain.includes('.hitTestBehavior(this.regionHeaderReady ? HitTestMode.Default : HitTestMode.None)'),
          '✗ pane：头部回退面命中门控回退');
        need(headerChain.includes(".accessibilityLevel(this.regionHeaderReady ? 'auto' : 'no-hide-descendants')"),
          '✗ pane：头部回退面未按状态隐藏无障碍子树');
        need(headerChain.includes('.zIndex(3)'),
          '✗ pane：头部回退面层级（zIndex 3）回退');
      }

      const bodyChain = slice(layers, ".width('100%').height(this.conversationBodyExtent())",
        ['\n      }.width(\'100%\')']);
      need(bodyChain !== undefined, '✗ pane：找不到正文回退面外层链');
      if (bodyChain !== undefined) {
        need(bodyChain.includes('.position({ x: 0, y: this.conversationBodyTop })'),
          '✗ pane：正文回退面原位投影回退');
        need(bodyChain.includes('.focusable(false)'),
          '✗ pane：正文回退面外层未声明 self 不可聚焦');
        need(!bodyChain.includes('.enabled('),
          '✗ pane：正文回退面外层仍带 .enabled(...) 隐藏门控（R24 F1：会冻结探针 ArkWeb 加载，探针永不 ready）');
        need(bodyChain.includes('.hitTestBehavior(this.regionBodyReady ? HitTestMode.Default : HitTestMode.None)'),
          '✗ pane：正文回退面命中门控回退');
        need(bodyChain.includes(".accessibilityLevel(this.regionBodyReady ? 'auto' : 'no-hide-descendants')"),
          '✗ pane：正文回退面未按状态隐藏无障碍子树');
        need(bodyChain.includes('.zIndex(3)'),
          '✗ pane：正文回退面层级（zIndex 3）回退');
      }

      need(layers.includes("}.width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent)"),
        '✗ pane：回退面外层 Stack 命中策略被改动（可能挡住真实会话内容）');
      need(!layers.includes('ConversationContents(') && !layers.includes('ConversationFooter('),
        '✗ pane：回退面层不得把原生会话内容一起包进焦点/使能门控');
      need(countOf(layers, '.enabled(') === 0,
        `✗ pane：回退面层不得使用 .enabled(...) 门控（实际 ${countOf(layers, '.enabled(')} 处，R24 F1 禁 enabled 隐藏以免冻结探针 / 屏蔽真实内容）`);
    }

    // 原生让位占位与接管判据保留（R20/R22 不回退）
    need(pane.includes('private regionHeaderReplacesNative(): boolean {') &&
      pane.includes('return this.regionHeaderReady && !this.embedded && !this.pluginToolsOpen &&'),
      '✗ pane：regionHeaderReplacesNative() 接管判据被改动');
    need(pane.includes('private regionBodyReplacesNative(): boolean {') &&
      pane.includes('return this.regionBodyReady && this.regionBodyMounted &&'),
      '✗ pane：regionBodyReplacesNative() 接管判据被改动');
    need(countOf(pane, '.enabled(!this.regionHeaderReplacesNative())') >= 2,
      '✗ pane：头部原生占位让位门控回退（R20）');
    need(countOf(pane, '.enabled(!this.regionBodyReplacesNative())') >= 1,
      '✗ pane：正文原生占位让位门控回退（R20）');
    need(pane.includes('this.ConversationContents()') && pane.includes('this.ConversationRegionLayers()'),
      '✗ pane：原生会话内容与回退面挂载关系被改动');
  }

  return problems;
}

function readAll() {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    const path = join(ROOT, rel);
    if (!existsSync(path)) throw new Error('缺少前置文件：' + path);
    out[key] = readFileSync(path, 'utf8');
  }
  return out;
}

function main() {
  let files;
  try { files = readAll(); } catch (error) { console.error('❌ ' + error.message); process.exit(3); }
  const errors = judge(files);

  if (process.argv.includes('--self-test')) {
    const failures = [];
    let mutationCount = 0;
    if (errors.length > 0) failures.push(...errors);
    const expectFail = (name, key, mutate) => {
      mutationCount++;
      const mutated = mutate(files[key].replace(/\r\n/g, '\n'));
      if (mutated === files[key].replace(/\r\n/g, '\n')) {
        failures.push(name + '（变异未生效）');
        console.log(`  FAIL  变异未生效：${name}`);
        return;
      }
      const found = judge({ ...files, [key]: mutated });
      if (found.length === 0) {
        failures.push(name);
        console.log(`  FAIL  变异体未被判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };
    const rep = (value, from, to) => value.split(from).join(to);

    // 旧探针：仅 opacity / hitTest / a11y，仍可聚焦 / 交互 / 进 Tab
    expectFail('旧探针：仅 opacity/hitTest/a11y（无 focusable/tabIndex）', 'region', (s) => s.replace(
      "          .focusable(this.pageActive())\n          .tabIndex(this.pageActive() ? 0 : -1)\n          .opacity(this.pageActive() ? 1 : 0)\n          .hitTestBehavior(this.pageActive() ? HitTestMode.Default : HitTestMode.None)\n          .accessibilityLevel(this.pageActive() ? 'auto' : 'no-hide-descendants')",
      "          .opacity(this.visible ? 1 : 0)\n          .hitTestBehavior(this.visible ? HitTestMode.Default : HitTestMode.None)\n          .accessibilityLevel(this.visible ? 'auto' : 'no-hide-descendants')"));
    expectFail('隐藏探针仍可聚焦（focusable(true)）', 'region',
      (s) => rep(s, '.focusable(this.pageActive())', '.focusable(true)'));
    expectFail('隐藏探针仍留在 Tab 序列（tabIndex 0）', 'region',
      (s) => rep(s, '.tabIndex(this.pageActive() ? 0 : -1)', '.tabIndex(0)'));
    expectFail('隐藏探针仍暴露读屏（accessibilityLevel auto）', 'region',
      (s) => rep(s, ".accessibilityLevel(this.pageActive() ? 'auto' : 'no-hide-descendants')",
        ".accessibilityLevel('auto')"));
    expectFail('R24 旧 enabled 门控回退：探针 Web 重新加 .enabled(pageActive())（冻结 ArkWeb 加载）', 'region',
      (s) => rep(s, '.focusable(this.pageActive())',
        '.focusable(this.pageActive())\n          .enabled(this.pageActive())'));
    expectFail('探针 Web 写死 enabled(false)（冻结 ArkWeb 加载）', 'region',
      (s) => rep(s, '.focusable(this.pageActive())',
        '.enabled(false)\n          .focusable(this.pageActive())'));
    expectFail('改用 visibility 隐藏探针（破坏尺寸测量）', 'region',
      (s) => rep(s, '.opacity(this.pageActive() ? 1 : 0)',
        '.visibility(this.pageActive() ? Visibility.Visible : Visibility.Hidden)'));
    expectFail('探针布局宽高回退（height 0%）', 'region',
      (s) => s.replace(".width('100%').height('100%')\n          .darkMode", ".width('100%').height('0%')\n          .darkMode"));
    expectFail('激活判据写死 true（隐藏时仍算激活）', 'region',
      (s) => s.replace('return this.visible && this.target.length > 0;', 'return true;'));

    // 旧宿主外层：仅 hitTest，无 focusable / a11y 门控
    expectFail('旧宿主外层：头部仅 hitTest（无 focusable/a11y）', 'pane', (s) => s.replace(
      "          .focusable(false)\n          .hitTestBehavior(this.regionHeaderReady ? HitTestMode.Default : HitTestMode.None)\n          .accessibilityLevel(this.regionHeaderReady ? 'auto' : 'no-hide-descendants')",
      "          .hitTestBehavior(this.regionHeaderReady ? HitTestMode.Default : HitTestMode.None)"));
    expectFail('R24 旧 enabled 门控回退：头部外层重新加 .enabled(regionHeaderReady)', 'pane',
      (s) => rep(s, '          .focusable(false)\n          .hitTestBehavior(this.regionHeaderReady',
        '          .focusable(false)\n          .enabled(this.regionHeaderReady)\n          .hitTestBehavior(this.regionHeaderReady'));
    expectFail('头部外层写死 enabled(false)（冻结探针加载 / 屏蔽真实内容）', 'pane',
      (s) => rep(s, '          .focusable(false)\n          .hitTestBehavior(this.regionHeaderReady',
        '          .focusable(false)\n          .enabled(false)\n          .hitTestBehavior(this.regionHeaderReady'));
    expectFail('头部外层隐藏时仍暴露读屏（accessibilityLevel auto）', 'pane',
      (s) => rep(s, ".accessibilityLevel(this.regionHeaderReady ? 'auto' : 'no-hide-descendants')",
        ".accessibilityLevel('auto')"));
    expectFail('旧宿主外层：正文仅 hitTest（无 focusable/a11y）', 'pane', (s) => s.replace(
      "            .focusable(false)\n            .hitTestBehavior(this.regionBodyReady ? HitTestMode.Default : HitTestMode.None)\n            .accessibilityLevel(this.regionBodyReady ? 'auto' : 'no-hide-descendants')",
      "            .hitTestBehavior(this.regionBodyReady ? HitTestMode.Default : HitTestMode.None)"));
    expectFail('R24 旧 enabled 门控回退：正文外层重新加 .enabled(regionBodyReady)', 'pane',
      (s) => rep(s, '            .focusable(false)\n            .hitTestBehavior(this.regionBodyReady',
        '            .focusable(false)\n            .enabled(this.regionBodyReady)\n            .hitTestBehavior(this.regionBodyReady'));
    expectFail('正文外层写死 enabled(false)（冻结探针加载 / 屏蔽真实内容）', 'pane',
      (s) => rep(s, '            .focusable(false)\n            .hitTestBehavior(this.regionBodyReady',
        '            .focusable(false)\n            .enabled(false)\n            .hitTestBehavior(this.regionBodyReady'));
    expectFail('正文外层隐藏时仍暴露读屏（accessibilityLevel auto）', 'pane',
      (s) => rep(s, ".accessibilityLevel(this.regionBodyReady ? 'auto' : 'no-hide-descendants')",
        ".accessibilityLevel('auto')"));
    expectFail('正文原位投影 position 回退', 'pane',
      (s) => rep(s, '.position({ x: 0, y: this.conversationBodyTop })', ''));
    expectFail('把真实会话内容一起包进 enabled(false) 门控', 'pane',
      (s) => rep(s, "}.width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent)",
        "}.width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent).enabled(false)"));
    expectFail('R20 头部原生占位让位门控回退', 'pane',
      (s) => rep(s, '.enabled(!this.regionHeaderReplacesNative())', '.enabled(true)'));
    expectFail('R20 正文原生占位让位门控回退', 'pane',
      (s) => rep(s, '.enabled(!this.regionBodyReplacesNative())', '.enabled(true)'));

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（旧 opacity/hitTest 探针、旧仅 hitTest 外层、仍可聚焦/读屏、R24 旧 enabled 隐藏门控回退、visibility 破坏测量、内容误屏蔽、R20 回退）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ 隐藏 conversation-region 探针焦点/读屏/交互门控 ${errors.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ conversation-region 隐藏探针退出 Tab/焦点/读屏且不以 enabled 冻结加载、显示恢复，宿主外层同步门控且不屏蔽真实会话内容 均通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-conversation-region-focus-r23.mjs')) { main(); }