#!/usr/bin/env node
/**
 * 门禁 R24-11（R24 visual audit F1/P1 + F2/P2：conversation-region 禁 enabled 隐藏 + 1vp/0×0 探针不占 Tab）：
 *
 * F1（P1 回归）：R23-16 用 `.enabled(pageActive()/regionHeaderReady/regionBodyReady)` 隐藏
 *   conversation-region 探针 Web 与两块宿主外层。ArkWeb 自 `visible=false` 起 `enabled(false)`
 *   会连带冻结文档加载与脚本执行（同仓 2026-12-12 真机结论，DesktopNativePluginSurface.ets:7796 先例），
 *   探针可能永不 onPageEnd / 永不 ready → conversation.header / conversation.body 插件永不显示。
 *   要求：三处 `.enabled(...)` 全部移除（不得以 enabled(false)/enabled(条件) 隐藏探针），
 *   保留 focusable / tabIndex / opacity / hitTestBehavior / accessibilityLevel 隔离与全部加载/轮询链路。
 *
 * F2（P2）：DesktopConversationPane.ets 的 `conversation-node` 1vp 探针与 `input-trigger-menu`
 *   0×0 探针在页面 ready 后仍会经 `DesktopNativePluginSurface.webFocusable()` 进入 Tab 序。
 *   要求：两处探测挂载显式传 `hiddenProbeSurface: true`（surface 内 webFocusable/webHitTest/
 *   webAccessible 对该标记恒关），且不得对探针使用 `.enabled(false)` 冻结 ArkWeb 加载
 *   （surfaceWebEnabled 不因 hiddenProbeSurface 变 false）；真实会话 / 输入区插件面仍可聚焦。
 *
 * 新门禁不登记 gates.yml；用法：node tools/check-conversation-probe-focus-r24.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  region: 'entry/src/main/ets/desktop/DesktopConversationRegionSurface.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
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

/** 纯判定：t = { region, pane, surface }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const region = (t.region ?? '').replace(/\r\n/g, '\n');
  const pane = (t.pane ?? '').replace(/\r\n/g, '\n');
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  need(region.length > 0, '✗ 缺少 DesktopConversationRegionSurface.ets');
  need(pane.length > 0, '✗ 缺少 DesktopConversationPane.ets');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');

  // ── F1-a：探针 Web 不得以 .enabled(...) 隐藏，保留全部隔离与加载链路 ─────────────
  {
    const web = slice(region,
      "Web({ src: 'about:blank', controller: this.controller, incognitoMode: true })",
      ['.onPermissionRequest(']);
    need(web !== undefined, '✗ region：找不到探针 Web 链');
    if (web !== undefined) {
      need(!web.includes('.enabled('),
        '✗ region：探针 Web 带 .enabled(...)（R24 F1：enabled(false) 冻结 ArkWeb 加载/脚本，探针永不 ready）');
      need(!web.includes('.enabled(this.pageActive())'),
        '✗ region：旧 .enabled(pageActive()) 隐藏门控回退（R24 F1）');
      need(web.includes('.focusable(this.pageActive())'),
        '✗ region：隐藏探针丢失 focusable(pageActive()) 隔离');
      need(web.includes('.tabIndex(this.pageActive() ? 0 : -1)'),
        '✗ region：隐藏探针丢失 tabIndex(pageActive ? 0 : -1) 隔离');
      need(web.includes('.opacity(this.pageActive() ? 1 : 0)'),
        '✗ region：隐藏探针丢失 opacity 显隐');
      need(web.includes('.hitTestBehavior(this.pageActive() ? HitTestMode.Default : HitTestMode.None)'),
        '✗ region：隐藏探针丢失 hitTestBehavior 门控');
      need(web.includes(".accessibilityLevel(this.pageActive() ? 'auto' : 'no-hide-descendants')"),
        '✗ region：隐藏探针丢失无障碍隔离');
      // 真实内容加载 / 轮询 / 显示闭环不得被改
      need(web.includes('runJavaScriptOnDocumentStart(this.startScripts())') &&
        web.includes('.onPageEnd(') && web.includes('.onControllerAttached('),
        '✗ region：探针加载 / 文档注入 / onPageEnd 闭环被破坏');
    }
    const poll = slice(region, 'private poll(): void {', ['\n  }']);
    need(poll !== undefined && poll.includes('this.controller.runJavaScript(script)') &&
      poll.includes('this.report(ready, ready ? snapshot.slot : \'\', ready ? snapshot.plugin : \'\')'),
      '✗ region：poll() 轮询 / report 显示闭环被改动');
    const activeFn = slice(region, 'private pageActive(): boolean {', ['\n  }']);
    need(activeFn !== undefined && activeFn.includes('return this.visible && this.target.length > 0;'),
      '✗ region：pageActive() 判活回退');
  }

  // ── F1-b：两块宿主外层不得以 .enabled(...) 隐藏，保留 focusable/hitTest/a11y ───────
  {
    const layers = slice(pane, 'private ConversationRegionLayers() {',
      ['\n  /**\n   * 轨迹族插件面的挂载前提']);
    need(layers !== undefined, '✗ pane：找不到 ConversationRegionLayers()');
    if (layers !== undefined) {
      const headerChain = slice(layers, ".width('100%').height(this.conversationHeaderExtent())",
        ['\n        if (this.regionBodyMounted']);
      need(headerChain !== undefined, '✗ pane：找不到头部回退面外层链');
      if (headerChain !== undefined) {
        need(!headerChain.includes('.enabled('),
          '✗ pane：头部回退面外层带 .enabled(...) 隐藏门控（R24 F1：冻结探针加载）');
        need(headerChain.includes('.focusable(false)'),
          '✗ pane：头部回退面外层丢失 focusable(false)');
        need(headerChain.includes('.hitTestBehavior(this.regionHeaderReady ? HitTestMode.Default : HitTestMode.None)'),
          '✗ pane：头部回退面命中门控回退');
        need(headerChain.includes(".accessibilityLevel(this.regionHeaderReady ? 'auto' : 'no-hide-descendants')"),
          '✗ pane：头部回退面无障碍门控回退');
      }
      const bodyChain = slice(layers, ".width('100%').height(this.conversationBodyExtent())",
        ['\n      }.width(\'100%\')']);
      need(bodyChain !== undefined, '✗ pane：找不到正文回退面外层链');
      if (bodyChain !== undefined) {
        need(!bodyChain.includes('.enabled('),
          '✗ pane：正文回退面外层带 .enabled(...) 隐藏门控（R24 F1：冻结探针加载）');
        need(bodyChain.includes('.focusable(false)'),
          '✗ pane：正文回退面外层丢失 focusable(false)');
        need(bodyChain.includes('.hitTestBehavior(this.regionBodyReady ? HitTestMode.Default : HitTestMode.None)'),
          '✗ pane：正文回退面命中门控回退');
        need(bodyChain.includes(".accessibilityLevel(this.regionBodyReady ? 'auto' : 'no-hide-descendants')"),
          '✗ pane：正文回退面无障碍门控回退');
        need(bodyChain.includes('.position({ x: 0, y: this.conversationBodyTop })'),
          '✗ pane：正文回退面原位投影回退');
      }
      need(countOf(layers, '.enabled(') === 0,
        `✗ pane：ConversationRegionLayers 内出现 ${countOf(layers, '.enabled(')} 处 .enabled(...)（R24 F1 禁 enabled 门控）`);
    }
  }

  // ── F2-a：conversation-node 1vp 探针与 input-trigger 0×0 探针挂载隐藏探针语义 ──────
  {
    const nodeProbe = slice(pane, '      if (this.userNodeProbeAvailable()) {',
      ['\n      if (this.nodeLaneAvailable()) {']);
    need(nodeProbe !== undefined, '✗ pane：找不到 conversation-node 1vp 探针挂载');
    if (nodeProbe !== undefined) {
      need(nodeProbe.includes('mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE'),
        '✗ pane：conversation-node 探针 mode 锚点回退');
      need(nodeProbe.includes('hiddenProbeSurface: true'),
        '✗ pane：conversation-node 1vp 探针未传 hiddenProbeSurface: true（就绪后仍可进 Tab，R24 F2）');
      need(!nodeProbe.includes('.enabled(') && !nodeProbe.includes('enabled: false'),
        '✗ pane：conversation-node 探针不得用 .enabled(false) 隐藏（会冻结 ArkWeb 加载）');
      need(nodeProbe.includes('.width(1).height(1).opacity(0).hitTestBehavior(HitTestMode.None)') &&
        nodeProbe.includes(".accessibilityLevel('no-hide-descendants')"),
        '✗ pane：conversation-node 探针 1vp / 透明 / 不接命中 / 读屏隔离回退');
      for (const hook of ['pluginEpoch: this.pluginEpoch', 'onNodeSlots:', 'onSeatSlotNames:']) {
        need(nodeProbe.includes(hook), `✗ pane：conversation-node 探针回调/属性锚点回退 ${hook}`);
      }
    }
    const triggerProbe = slice(pane,
      "      if (this.palette === 'reference' && this.referenceToken !== undefined",
      ['\n      if (!this.showTrajectory && this.snapshot?.historyRepair !== undefined) {']);
    need(triggerProbe !== undefined, '✗ pane：找不到 input-trigger-menu 0×0 探针挂载');
    if (triggerProbe !== undefined) {
      need(triggerProbe.includes('mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER'),
        '✗ pane：input-trigger-menu 探针 mode 锚点回退');
      need(triggerProbe.includes('hiddenProbeSurface: true'),
        '✗ pane：input-trigger-menu 0×0 探针未传 hiddenProbeSurface: true（仍可进 Tab，R24 F2）');
      need(!triggerProbe.includes('.enabled(') && !triggerProbe.includes('enabled: false'),
        '✗ pane：input-trigger 探针不得用 .enabled(false) 隐藏（会冻结 ArkWeb 加载）');
      need(triggerProbe.includes('.width(0).height(0).opacity(0).hitTestBehavior(HitTestMode.None)') &&
        triggerProbe.includes(".accessibilityLevel('no-hide-descendants')"),
        '✗ pane：input-trigger 探针 0×0 / 透明 / 不接命中 / 读屏隔离回退');
      for (const hook of ['onInputTriggerRows:', 'onInputTriggerInsert:', 'inputTriggerDraft: this.paletteDraft']) {
        need(triggerProbe.includes(hook), `✗ pane：input-trigger 探针回调/属性锚点回退 ${hook}`);
      }
    }
  }

  // ── F2-b：surface 的 hiddenProbeSurface 语义（不 enable false，真实面仍可聚焦） ────
  {
    need(surface.includes('@Prop hiddenProbeSurface: boolean = false;'),
      '✗ surface：缺少 @Prop hiddenProbeSurface（默认 false，真实面不受影响）');

    const webFocusable = slice(surface, '  private webFocusable(): boolean {',
      ['  /**\n   * 输入浮层指针按下即接管平台焦点']);
    need(webFocusable !== undefined, '✗ surface：找不到 webFocusable()');
    if (webFocusable !== undefined) {
      need(webFocusable.includes('if (this.hiddenProbeSurface) { return false; }'),
        '✗ surface：webFocusable() 未对 hiddenProbeSurface 恒关（1vp/0×0 探针仍可进 Tab）');
      // 真实会话 / 输入区插件面仍可聚焦（不得一刀切 false）
      need(webFocusable.includes('if (this.inputOverlayMode()) {\n      return this.bodyReady && this.inputOverlayRegions.length > 0;'),
        '✗ surface：webFocusable() 输入浮层真实面可聚焦分支回退');
      need(webFocusable.includes('if (this.assistantActionsMode() || this.optionsOverlayMode() || this.sessionPanelMode() ||\n      this.pluginConfigMode()) {\n      return this.bodyReady;'),
        '✗ surface：webFocusable() 会话/助手真实面可聚焦分支回退');
      need(/\n    return true;\n  \}/.test(webFocusable),
        '✗ surface：webFocusable() 默认分支（真实插件面可聚焦）回退');
    }

    const webHitTest = slice(surface, '  private webHitTest(): HitTestMode {', ['\n  private webAccessible(): boolean {']);
    need(webHitTest !== undefined && webHitTest.includes('if (this.hiddenProbeSurface) { return HitTestMode.None; }'),
      '✗ surface：webHitTest() 未对 hiddenProbeSurface 关闭命中');

    const webAccessible = slice(surface, '  private webAccessible(): boolean {',
      ['  /**\n   * ArkWeb 是否允许被键盘聚焦']);
    need(webAccessible !== undefined && webAccessible.includes('if (this.hiddenProbeSurface) { return false; }'),
      '✗ surface：webAccessible() 未对 hiddenProbeSurface 关闭无障碍暴露');

    const webEnabled = slice(surface, '  private surfaceWebEnabled(): boolean {', ['\n  }\n']);
    need(webEnabled !== undefined, '✗ surface：找不到 surfaceWebEnabled()');
    if (webEnabled !== undefined) {
      need(!webEnabled.includes('hiddenProbeSurface'),
        '✗ surface：surfaceWebEnabled() 引用 hiddenProbeSurface（若因此 enabled(false) 会冻结探针 ArkWeb 加载）');
      need(webEnabled.includes('return !(this.rowProjectionMode() || this.managerSlotMode()) || this.surfaceState !== STATE_FAILED;'),
        '✗ surface：surfaceWebEnabled() 加载期放行语义回退（仅失败态禁用）');
    }

    const pageWeb = slice(surface, '      .enabled(this.surfaceWebEnabled())', ['      .focusOnTouch(']);
    need(pageWeb !== undefined, '✗ surface：找不到 pageWeb 的 enabled/focusable 链');
    if (pageWeb !== undefined) {
      need(pageWeb.includes('.focusable(this.webFocusable())') &&
        pageWeb.includes('.tabIndex(this.webFocusable() ? 0 : -1)'),
        '✗ surface：pageWeb 缺少 focusable/tabIndex 与 webFocusable 同步');
      need(!pageWeb.includes('.enabled(false)'),
        '✗ surface：pageWeb 写死 enabled(false) 会冻结 ArkWeb 加载');
    }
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
      const base = files[key].replace(/\r\n/g, '\n');
      const mutated = mutate(base);
      if (mutated === base) {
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

    // F1：旧 enabled 门控回退（三处）
    expectFail('F1 旧 enabled 门控：探针 Web 重新加 .enabled(pageActive())', 'region',
      (s) => rep(s, '.focusable(this.pageActive())',
        '.focusable(this.pageActive())\n          .enabled(this.pageActive())'));
    expectFail('F1 旧 enabled 门控：头部外层重新加 .enabled(regionHeaderReady)', 'pane',
      (s) => rep(s, '          .focusable(false)\n          .hitTestBehavior(this.regionHeaderReady',
        '          .focusable(false)\n          .enabled(this.regionHeaderReady)\n          .hitTestBehavior(this.regionHeaderReady'));
    expectFail('F1 旧 enabled 门控：正文外层重新加 .enabled(regionBodyReady)', 'pane',
      (s) => rep(s, '            .focusable(false)\n            .hitTestBehavior(this.regionBodyReady',
        '            .focusable(false)\n            .enabled(this.regionBodyReady)\n            .hitTestBehavior(this.regionBodyReady'));
    expectFail('F1 探针 Web 写死 enabled(false)（冻结加载）', 'region',
      (s) => rep(s, '.focusable(this.pageActive())', '.enabled(false)\n          .focusable(this.pageActive())'));
    expectFail('F1 头部外层写死 enabled(false)', 'pane',
      (s) => rep(s, '          .focusable(false)\n          .hitTestBehavior(this.regionHeaderReady',
        '          .focusable(false)\n          .enabled(false)\n          .hitTestBehavior(this.regionHeaderReady'));
    expectFail('F1 探针 Web 丢失 focusable(pageActive()) 隔离', 'region',
      (s) => rep(s, '.focusable(this.pageActive())', '.focusable(true)'));
    expectFail('F1 探针 Web 丢失 tabIndex 隔离', 'region',
      (s) => rep(s, '.tabIndex(this.pageActive() ? 0 : -1)', '.tabIndex(0)'));
    expectFail('F1 探针 Web onPageEnd 链路被删', 'region',
      (s) => rep(s, '.onPageEnd(', '.onPageEndRemoved('));
    expectFail('F1 探针 poll() report 显示闭环被改', 'region',
      (s) => rep(s, "this.report(ready, ready ? snapshot.slot : '', ready ? snapshot.plugin : '');", 'void 0;'));

    // F2：旧 1vp / 0×0 探针未隐藏 / 用 enabled(false) / 一刀切关真实面
    expectFail('F2 旧 1vp 探针：conversation-node 去掉 hiddenProbeSurface', 'pane',
      (s) => rep(s, '          mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE,\n          hiddenProbeSurface: true,\n',
        '          mode: DESKTOP_NATIVE_PLUGIN_MODE_CONVERSATION_NODE,\n'));
    expectFail('F2 旧 0×0 探针：input-trigger 去掉 hiddenProbeSurface', 'pane',
      (s) => rep(s, 'mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER, hiddenProbeSurface: true, sessionId: this.sessionId,',
        'mode: DESKTOP_NATIVE_PLUGIN_MODE_INPUT_TRIGGER, sessionId: this.sessionId,'));
    expectFail('F2 conversation-node 探针改用 .enabled(false) 隐藏（冻结加载）', 'pane',
      (s) => rep(s, "          .width(1).height(1).opacity(0).hitTestBehavior(HitTestMode.None)\n          .accessibilityLevel('no-hide-descendants')",
        "          .width(1).height(1).opacity(0).hitTestBehavior(HitTestMode.None)\n          .enabled(false)\n          .accessibilityLevel('no-hide-descendants')"));
    expectFail('F2 input-trigger 探针改用 .enabled(false) 隐藏（冻结加载）', 'pane',
      (s) => rep(s, "          .width(0).height(0).opacity(0).hitTestBehavior(HitTestMode.None)\n          .accessibilityLevel('no-hide-descendants')",
        "          .width(0).height(0).opacity(0).hitTestBehavior(HitTestMode.None)\n          .enabled(false)\n          .accessibilityLevel('no-hide-descendants')"));
    expectFail('F2 webFocusable 去掉 hiddenProbeSurface 恒关（探针 ready 后仍可聚焦）', 'surface',
      (s) => rep(s, '    // R24：隐藏探针面（1vp 自举目录面）不占 Tab 序；加载与回调不依赖焦点，保持 enabled 不变。\n    if (this.hiddenProbeSurface) { return false; }\n', ''));
    expectFail('F2 webHitTest 去掉 hiddenProbeSurface 关命中', 'surface',
      (s) => rep(s, '    // R24：隐藏探针面 / pointer-passive 整壳槽不接命中（宿主包装 hitTestBehavior(None) 的内层兜底）。\n    if (this.hiddenProbeSurface) { return HitTestMode.None; }\n', ''));
    expectFail('F2 webAccessible 去掉 hiddenProbeSurface 关读屏', 'surface',
      (s) => rep(s, '    // R24：隐藏探针面永不进入无障碍树（加载 / 回报链路不变）。\n    if (this.hiddenProbeSurface) { return false; }\n', ''));
    expectFail('F2 surfaceWebEnabled 因 hiddenProbeSurface 禁用（冻结加载）', 'surface',
      (s) => rep(s, '  private surfaceWebEnabled(): boolean {\n    return !(this.rowProjectionMode()',
        '  private surfaceWebEnabled(): boolean {\n    if (this.hiddenProbeSurface) { return false; }\n    return !(this.rowProjectionMode()'));
    expectFail('F2 pageWeb 丢失 tabIndex 同步', 'surface',
      (s) => rep(s, '      .tabIndex(this.webFocusable() ? 0 : -1)\n', ''));
    expectFail('F2 webFocusable 一刀切关掉真实输入浮层面', 'surface',
      (s) => rep(s, '    if (this.inputOverlayMode()) {\n      return this.bodyReady && this.inputOverlayRegions.length > 0;\n    }',
        '    if (this.inputOverlayMode()) { return false; }'));
    expectFail('F2 hiddenProbeSurface 默认 true（连带关闭真实插件面焦点）', 'surface',
      (s) => rep(s, '@Prop hiddenProbeSurface: boolean = false;', '@Prop hiddenProbeSurface: boolean = true;'));

    if (failures.length > 0) {
      console.error(`❌ 自检失败 ${failures.length} 项`);
      process.exit(1);
    }
    console.log(`自检通过：${mutationCount} 个变异体全部判红（F1 旧 enabled 隐藏门控 / 加载链路破坏；F2 旧 1vp、0×0 探针可聚焦 / enabled(false) 冻结 / hiddenProbeSurface 失守 / 真实面误关）`);
    return;
  }

  if (errors.length > 0) {
    for (const error of errors) console.log('  ' + error);
    console.error(`❌ conversation-region 禁 enabled 隐藏 + 探针焦点隔离门禁 ${errors.length} 项不成立`);
    process.exit(1);
  }
  console.log('✅ conversation-region 不以 enabled 隐藏探针、加载/轮询链路完整；conversation-node 1vp / input-trigger 0×0 探针不进 Tab 且不冻结加载；真实插件面仍可聚焦 均通过');
}

if (process.argv[1] !== undefined && process.argv[1].endsWith('check-conversation-probe-focus-r24.mjs')) { main(); }