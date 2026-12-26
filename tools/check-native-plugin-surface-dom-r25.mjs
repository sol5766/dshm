#!/usr/bin/env node
/**
 * 门禁 R25-5（plugin-manager-slot / snapshot 页面侧 DOM 抖动优化）：
 *
 * 1. `plugin-manager-slot`（`hostcore/plugins/dshm-native-plugin-surface/lib/client.js`）：
 *    · 观察器不再每条 mutation 同步全量扫描：只标脏 + rAF/80ms 合并，卸载 / 就绪清理；
 *    · 观察范围从整份 body 缩圈到目标所在 body 顶层子树（定位前才观察 body；item 控制卡片
 *      仅额外看 body 直接子节点以发现弹层 portal）；
 *    · 不再每拍全文档 querySelectorAll 清属性：只撤 state 登记过的节点，且仅属性值变化才写；
 *    · 不再每拍 scrollIntoView：仅目标不在视口内（滚动 / 布局失效后的脏扫描）才滚；
 *    · 目标定位 / 几何缓存：缓存有效时 snapshot 零 DOM 查询 / 零几何读取；失效（观察器、
 *      ResizeObserver、窗口 resize、isConnected 变化、无观察器回退）才重算；
 *    · 重试有界且就绪即停（BUDGET + stopRetry + clearTimeout），不得无限定时；
 *    · itemControlProjection 的 O(n²) 重复 id 过滤改为单趟计数；不新增 fetch/跨源读取。
 * 2. 其它 snapshot 热路径（同文件）：
 *    · plugin-config：观察器只标脏 + 80ms 合并；详情节点缓存 + 失配校验；快照读时补扫；
 *    · hero-frame：同一正文根 + 同一几何不重复写 14 条内联样式；
 *    · approval-card / plan-review-actions：观察器只标脏 + rAF 合并；可见 / 过期属性不重复写；
 *      快照缓存 + ResizeObserver / resize / pending 变化失效。
 *
 * 用法：node tools/check-native-plugin-surface-dom-r25.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_FILE = 'hostcore/plugins/dshm-native-plugin-surface/lib/client.js';

function slice(text, start, ends) {
  const from = text.indexOf(start);
  if (from < 0) return '';
  let to = text.length;
  for (const end of ends) {
    const at = text.indexOf(end, from + start.length);
    if (at >= 0 && at < to) to = at;
  }
  return text.slice(from, to);
}

/** 纯判定：client = client.js 文本（CRLF/LF 均可，可传变异文本）。返回问题列表。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const text = String(t.client ?? '').replace(/\r\n/g, '\n');
  need(text.length > 0, '✗ 缺少 client.js');

  // ── 1. plugin-manager-slot ────────────────────────────────────────────────
  const managerRegion = slice(text, 'const PLUGIN_MANAGER_SLOT_GLOBAL =',
    ['function applyHeroOptionsMode(ctx) {']);
  need(managerRegion.length > 0, '✗ plugin-manager-slot 区域缺失');
  const applyBody = slice(managerRegion, 'function applyPluginManagerSlotMode(ctx) {', ['function applyHeroOptionsMode(ctx) {']);
  const clearBody = slice(text, 'function clearPluginManagerSlotTags(state) {', ['function pluginManagerSlotSetAttr']);
  const setAttrBody = slice(text, 'function pluginManagerSlotSetAttr(node, name, value) {', ['/**']);
  const tagBody = slice(text, 'function tagPluginManagerSlot(state, elements, slot, target) {', ['/** 观察器缩圈用的目标根']);
  const scanBody = slice(text, 'function scanPluginManagerSlot(state) {', ['function pluginManagerSlotSnapshot(state) {']);
  const snapshotBody = slice(text, 'function pluginManagerSlotSnapshot(state) {', ['/**\n * 原生插件管理器的槽位内嵌面。']);
  const scrollBody = slice(text, 'function scrollPluginManagerSlotIfNeeded(state, elements) {', ['/** 贡献块的自然高度']);
  const projectionBody = slice(managerRegion, 'function itemControlProjection(state) {', ['function pluginManagerSlotRequest() {']);

  need(applyBody.length > 0 && scanBody.length > 0 && snapshotBody.length > 0 && clearBody.length > 0,
    '✗ plugin-manager-slot 关键函数无法提取');

  // 1.1 观察器：只标脏 + rAF 合并；缩圈到目标子树；禁止旧全 body 同步扫描回调
  need(applyBody.includes('markDirty(); scheduleFlush();') || applyBody.includes('state.dirty = true; scheduleFlush();'),
    '✗ plugin-manager-slot：观察器回调未改为「标脏 + rAF/去抖合并」');
  need(applyBody.includes('syncObservation') && applyBody.includes('observer.observe(nextRoot,'),
    '✗ plugin-manager-slot：观察器未缩圈到目标所在 body 顶层子树');
  need(applyBody.includes("observer.observe(document.body, { childList: true });"),
    '✗ plugin-manager-slot：item 控制卡片未用 body 直接子节点 childList 发现弹层 portal');
  need(!/observer\.observe\(\s*document\.body\s*,\s*\{\s*childList:\s*true\s*,\s*subtree:\s*true\s*,\s*attributes:\s*true/.test(applyBody),
    '✗ 旧全 body 观察：plugin-manager-slot 仍以 childList+subtree+attributes 观察整份 body');
  need(!/new MutationObserver\(\(\) => \{ if \(scanPluginManagerSlot\(state\)\) notify\(\); \}\)/.test(applyBody),
    '✗ 旧观察回调：每条 mutation 同步全量 scanPluginManagerSlot');
  need(!applyBody.includes('setInterval('),
    '✗ plugin-manager-slot：不得使用 setInterval 常驻轮询');

  // 1.2 清属性 / 打属性：只撤自己登记的节点，值不变不写
  need(clearBody.includes('state.taggedElements') && clearBody.includes('state.taggedPaths'),
    '✗ plugin-manager-slot：clearPluginManagerSlotTags 未按登记的 taggedElements/taggedPaths 清理');
  need(!clearBody.includes('querySelectorAll'),
    '✗ 旧每拍清属性：clearPluginManagerSlotTags 仍全文档 querySelectorAll 扫描清理');
  need(!/clearPluginManagerSlotTags\(\s*\)/.test(managerRegion),
    '✗ 旧每拍清属性：scan/apply 仍无参调用 clearPluginManagerSlotTags() 全量清标记');
  need(setAttrBody.includes('node.getAttribute(name) === value'),
    '✗ 旧每拍重写属性：pluginManagerSlotSetAttr 未在值相同时跳过 setAttribute');
  need(tagBody.includes('pluginManagerSlotSetAttr(nextElements[i], PLUGIN_MANAGER_SLOT_ATTR, value)') &&
    tagBody.includes('pluginManagerSlotSetAttr(nextPaths[i], PLUGIN_MANAGER_SLOT_PATH_ATTR, value)'),
  '✗ plugin-manager-slot：tagPluginManagerSlot 未走「仅变更才写」的 setAttr 路径');
  need(!tagBody.includes('element.setAttribute(PLUGIN_MANAGER_SLOT_ATTR, value);'),
    '✗ 旧每拍重写属性：tagPluginManagerSlot 仍逐个无条件 setAttribute');

  // 1.3 scrollIntoView：只在视口条件不满足时滚，不在每拍扫描里直接滚
  need(scanBody.includes('scrollPluginManagerSlotIfNeeded(state, elements);'),
    '✗ plugin-manager-slot：scan 未走按需滚动 helper');
  need(!scanBody.includes('scrollIntoView('),
    '✗ 旧每拍 scrollIntoView：scanPluginManagerSlot 仍直接调用 scrollIntoView');
  const rectAt = scrollBody.indexOf('getBoundingClientRect');
  const guardAt = scrollBody.indexOf('if (visible) return;');
  const scrollAt = scrollBody.indexOf('scrollIntoView({ block: \'nearest\', inline: \'nearest\' })');
  need(rectAt >= 0 && guardAt > rectAt && scrollAt > guardAt,
    '✗ plugin-manager-slot：scrollIntoView 未放在可见性判断之后（条件不满足才滚）');

  // 1.4 缓存 / 失效：snapshot 走 refresh；有效缓存零扫描；isConnected / ResizeObserver / resize 失效
  need(snapshotBody.includes("typeof state.refresh === 'function'") && snapshotBody.includes('state.refresh()'),
    '✗ plugin-manager-slot：snapshot 未走缓存刷新（refresh）入口');
  need(applyBody.includes('cacheValid') && applyBody.includes('state.dirty !== true'),
    '✗ plugin-manager-slot：refresh 未做缓存有效性短路');
  need(applyBody.includes('el.isConnected === false') || applyBody.includes('.isConnected === false'),
    '✗ plugin-manager-slot：缓存未用 isConnected 校验目标仍在文档');
  need(applyBody.includes('ResizeObserver') && applyBody.includes("window.addEventListener('resize', onViewportChange)") &&
    applyBody.includes("window.removeEventListener('resize', onViewportChange)"),
  '✗ plugin-manager-slot：几何 / 视口变化失效（ResizeObserver / resize 监听及清理）缺失');
  need(applyBody.includes('observer.disconnect()') && applyBody.includes('resizeObserver.disconnect()') &&
    applyBody.includes('clearPluginManagerSlotTags(state);'),
  '✗ plugin-manager-slot：卸载未清理观察器 / ResizeObserver / 标记');

  // 1.5 有界重试：就绪即停 + budget 守卫 + clearTimeout；setTimeout(step) 只能出现在 armRetry 内
  const armBody = slice(applyBody, 'const armRetry = () => {', ['const refresh = () => {']);
  need(armBody.includes('if (retryTimer !== -1 || state.ready || retryLeft <= 0) return;'),
    '✗ 旧无限重试：armRetry 缺少 retryTimer/ready/budget 守卫');
  need(contractCount(applyBody, 'retryTimer = setTimeout(step, PLUGIN_MANAGER_SLOT_RETRY_MS);') === 1,
    '✗ 旧无限重试：setTimeout(step) 必须只在 armRetry 单点调度');
  need(contractCount(applyBody, 'stopRetry();') >= 2 &&
    applyBody.includes('clearTimeout(retryTimer)') &&
    applyBody.includes('PLUGIN_MANAGER_SLOT_RETRY_BUDGET'),
  '✗ 旧无限重试：缺少 BUDGET / stopRetry / clearTimeout 清理');
  need(applyBody.includes('if (state.ready) {\n\t\t\t\tstopRetry();'),
    '✗ 旧无限重试：就绪后未停止重试定时器');

  // 1.6 重复 id 过滤 O(n²) → O(n)
  need(projectionBody.includes('duplicateIds') && projectionBody.includes('seenIds'),
    '✗ plugin-manager-slot：itemControlProjection 未改为单趟重复 id 计数');
  need(!projectionBody.includes('cards.filter(row => row.getAttribute'),
    '✗ plugin-manager-slot：itemControlProjection 仍有 O(n²) cards.filter 全局读取');

  // 1.7 安全边界：不新增跨源 / 用户数据读取
  for (const token of ['fetch(', 'XMLHttpRequest', 'localStorage', 'sessionStorage', '.contentWindow', 'document.cookie']) {
    need(!managerRegion.includes(token), `✗ 安全边界：plugin-manager-slot 区域出现 "${token}"`);
  }

  // 1.8 独立正文投影留白：只允许两条精准规则——
  //     SCOPE [PATH][data-global-panel] 顶距归零；
  //     SCOPE [PATH][data-plugin-panel]>[PATH][data-plugin-body] 上下留白归零（仅 stock page 直接子级）。
  const slotCss = extractManagerSlotCss(managerRegion);
  need(slotCss.length > 0, '✗ plugin-manager-slot：无法求值 PLUGIN_MANAGER_SLOT_CSS');
  const slotRules = slotCss.split('}').map((rule) => rule.trim()).filter(Boolean).map((rule) => rule + '}');
  const allowedRules = [
    'SCOPE [PATH][data-global-panel]{padding-top:0!important}',
    'SCOPE [PATH][data-plugin-panel]>[PATH][data-plugin-body]{padding-top:0!important;padding-bottom:0!important}',
  ];
  for (const rule of allowedRules) {
    need(slotRules.filter((item) => item === rule).length === 1,
      `✗ plugin-manager-slot：缺少或重复精准留白规则 "${rule}"`);
  }
  const unsafeLeaks = slotRules.filter((rule) =>
    (/\[data-global-panel\]|\[data-plugin-body\]/.test(rule)) && !allowedRules.includes(rule));
  need(unsafeLeaks.length === 0,
    '✗ plugin-manager-slot：留白规则被扩大作用域或未保持 page 直接子级精准选择器：' + unsafeLeaks.join(' | '));

  // ── 2. plugin-config：观察器去抖 + 详情缓存 + 快照补扫 ────────────────────
  const configRegion = slice(text, "const MODE_PLUGIN_CONFIG = 'plugin-config';", ['const MODE_ASSISTANT_ACTIONS =']);
  need(configRegion.length > 0, '✗ plugin-config 区域缺失');
  need(configRegion.includes('state.dirty = true; scheduleFlush();'),
    '✗ plugin-config：观察器未改为「标脏 + 去抖合并」');
  need(!configRegion.includes('new MutationObserver(() => { if (scanPluginConfig(state)) notify(); })'),
    '✗ 旧 plugin-config 观察器：每条 mutation 同步全局扫描');
  need(configRegion.includes('observer.observe(document.body, { childList: true, subtree: true });'),
    '✗ plugin-config：观察器选项被扩大（应保持 childList+subtree 且不观察属性）');
  need(configRegion.includes("typeof state.refresh === 'function'") && configRegion.includes('state.refresh()'),
    '✗ plugin-config：snapshot 未补扫 dirty 状态');
  need(configRegion.includes('pluginConfigDetailMatches') && configRegion.includes('state.detail'),
    '✗ plugin-config：详情节点缓存 / 失配校验缺失');

  // ── 3. hero-frame：同一根 + 同一几何不重复写内联样式 ─────────────────────
  const heroRegion = slice(text, 'function scanHeroFrame(state) {', ['function heroFrameSnapshot(state) {']);
  need(heroRegion.length > 0, '✗ hero-frame scan 区域缺失');
  const heroGuardAt = heroRegion.indexOf('state.pinSignature === signature');
  const heroPinAt = heroRegion.indexOf('pinHeroFrame(root, rect)');
  need(heroGuardAt >= 0 && heroPinAt > heroGuardAt,
    '✗ 旧每拍写样式：hero-frame 未在几何/根未变时跳过 pinHeroFrame');
  need(heroRegion.includes("state.pinSignature = '';"),
    '✗ hero-frame：撤销钉住后未清 pinSignature 缓存');

  // ── 4. approval-card / plan-review-actions：观察器 rAF 合并 + 属性去重 + 快照缓存 ──
  const approvalApply = slice(text, 'function applyApprovalSurfaceMode(ctx, mode) {', ['function applyComposerSeatsMode(ctx) {']);
  const approvalSnapshot = slice(text, 'function approvalSurfaceSnapshot(state) {', ['/**\n * 审批 / 计划评审载体入口。']);
  need(approvalApply.length > 0 && approvalSnapshot.length > 0, '✗ approval 面区域缺失');
  need(approvalApply.includes('new MutationObserver(() => { state.dirty = true; schedulePublish(); })'),
    '✗ approval：观察器未改为「标脏 + rAF 合并」');
  need(!approvalApply.includes('new MutationObserver(publish)') &&
    !approvalApply.includes('state.visibleNode.setAttribute(visibleAttr, \'\');'),
  '✗ 旧 approval 热路径：每条 mutation 同步 publish 且每次重写可见属性');
  need(approvalApply.includes('setAttrIfChanged(') && approvalApply.includes('node.getAttribute(name) === value'),
    '✗ approval：可见 / 过期属性未做值相同去重');
  need(approvalSnapshot.includes("if (typeof state.refresh === 'function') state.refresh();"),
    '✗ approval：snapshot 未走缓存刷新');
  need(approvalApply.includes('ResizeObserver') && approvalApply.includes('ResizeObserver') &&
    approvalApply.includes("window.addEventListener('resize', onViewportChange)"),
  '✗ approval：几何 / 视口变化失效缺失');

  // 全局兜底：不得在本次范围外新增把 publish 直接交给 MutationObserver 的同步热路径
  need(!approvalApply.includes('new MutationObserver(publish)'),
    '✗ 全局：approval 面仍有 new MutationObserver(publish) 同步热路径');

  return problems;
}

function contractCount(text, needle) {
  return needle.length === 0 ? 0 : text.split(needle).length - 1;
}

/** 求值真实 PLUGIN_MANAGER_SLOT_CSS：用占位常量替换作用域/属性名，便于按规则断言。 */
function extractManagerSlotCss(managerRegion) {
  const start = managerRegion.indexOf('const PLUGIN_MANAGER_SLOT_CSS = [');
  const endMarker = "].join('');";
  const end = start < 0 ? -1 : managerRegion.indexOf(endMarker, start);
  if (start < 0 || end < 0) return '';
  try {
    return String(runInNewContext(managerRegion.slice(start, end + endMarker.length) + ';PLUGIN_MANAGER_SLOT_CSS', {
      PLUGIN_MANAGER_SLOT_SCOPE: 'SCOPE',
      PLUGIN_MANAGER_SLOT_PATH_ATTR: 'PATH',
      PLUGIN_MANAGER_SLOT_ATTR: 'SLOT'
    }));
  } catch (error) {
    return '';
  }
}

function main() {
  const file = resolve(ROOT, CLIENT_FILE);
  const original = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const baseline = judge({ client: original });
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    if (baseline.length > 0) {
      console.error('❌ 自检基线不合规：');
      for (const item of baseline) console.error('  - ' + item);
      process.exit(1);
    }
    const failures = [];
    let mutationCount = 0;
    const expectFail = (label, mutate) => {
      mutationCount += 1;
      const mutated = mutate(original);
      if (mutated === original) {
        failures.push(`${label}（变异未生效）`);
        return;
      }
      const problems = judge({ client: mutated });
      if (problems.length === 0) failures.push(`${label}（变异后仍判绿）`);
    };

    // 旧全 body 观察 + 同步全量扫描
    expectFail('旧全 body 观察', (src) => src.replace(
      "observer = new MutationObserver(() => { markDirty(); scheduleFlush(); });",
      "observer = new MutationObserver(() => { if (scanPluginManagerSlot(state)) notify(); });\n\t\t\t\tobserver.observe(document.body, { childList: true, subtree: true, attributes: true });"
    ).replace(
      'observer.observe(nextRoot, { childList: true, subtree: true, attributes: true,',
      'observer.observe(document.body, { childList: true, subtree: true, attributes: true,'
    ));
    // 旧每拍全文档清属性
    expectFail('旧每拍清属性（全文档 querySelectorAll）', (src) => src.replace(
      'function clearPluginManagerSlotTags(state) {\n\tif (state === null || state === undefined) return;',
      "function clearPluginManagerSlotTags(state) {\n\tlet marked = [];\n\ttry { marked = Array.from(document.querySelectorAll('[data-dshm-native-plugin-manager-slot]')); } catch (error) { return; }\n\tstate.taggedElements = marked;\n\tif (false) return;"
    ));
    expectFail('旧每拍清属性（scan 无参全清）', (src) => src.replace(
      'tagPluginManagerSlot(state, elements, state.slot, state.target);',
      'clearPluginManagerSlotTags();\n\t\t\t\ttagPluginManagerSlot(state, elements, state.slot, state.target);'
    ));
    expectFail('旧每拍重写属性（无值比较）', (src) => src.replace(
      "if (typeof node.getAttribute === 'function' && node.getAttribute(name) === value) return;",
      '// old: always write'
    ));
    // 旧每拍 scrollIntoView
    expectFail('旧每拍 scrollIntoView', (src) => src.replace(
      'scrollPluginManagerSlotIfNeeded(state, elements);',
      "if (state.slot !== ITEM_CONTROL_SLOT && typeof elements[0].scrollIntoView === 'function') elements[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });"
    ));
    // 旧无限重试
    expectFail('旧无限重试（去掉 budget/ready 守卫）', (src) => src.replace(
      'if (retryTimer !== -1 || state.ready || retryLeft <= 0) return;',
      'if (retryTimer !== -1) return;'
    ));
    expectFail('旧无限重试（多点 setTimeout(step)）', (src) => src.replace(
      'if (refresh()) notify();\n\t\t};\n\t\tconst ledgerOffs = [];',
      'if (refresh()) notify();\n\t\t\tretryTimer = setTimeout(step, PLUGIN_MANAGER_SLOT_RETRY_MS);\n\t\t};\n\t\tconst ledgerOffs = [];'
    ));
    // 旧缓存短路缺失
    expectFail('旧每拍全量扫描（snapshot 不补扫缓存 / 缓存短路缺失）', (src) => src.replace(
      "if (typeof state.refresh === 'function' && state.refresh()) notify();\n\t// 只有 plugins.tab",
      '\t// 只有 plugins.tab'
    ));
    // 旧 O(n²) 投影
    expectFail('旧 O(n²) 投影', (src) => src.replace(
      'if (!id || duplicateIds.has(id)) continue;',
      "if (!id || cards.filter(row => row.getAttribute('data-plugin-item') === id).length !== 1) continue;"
    ));
    // 旧 plugin-config 观察器
    expectFail('旧 plugin-config 同步扫描观察器', (src) => src.replace(
      'observer = new MutationObserver(() => { state.dirty = true; scheduleFlush(); });',
      'observer = new MutationObserver(() => { if (scanPluginConfig(state)) notify(); });'
    ));
    // 旧 hero-frame 每拍写 14 条样式
    expectFail('旧 hero-frame 每拍写样式', (src) => src.replace(
      "if (state.pinned === root && state.pinSignature === signature) {\n\t\treturn { ready: true, error: '' };\n\t}",
      '// old: always pin'
    ));
    // 旧 approval 热路径
    expectFail('旧 approval 每条 mutation 同步 publish', (src) => src.replace(
      'observer = new MutationObserver(() => { state.dirty = true; schedulePublish(); });',
      'observer = new MutationObserver(publish);'
    ));
    expectFail('旧 approval 每次重写可见属性', (src) => src.replace(
      "setAttrIfChanged(state.visibleNode, visibleAttr, '');",
      "state.visibleNode.setAttribute(visibleAttr, '');"
    ));
    // R363：独立正文投影留白只允许两条精准规则（缺规则 / 作用域扩大 / 非直接子级 / 漏底部归零 均判红）
    expectFail('R363 缺少 mainPanel 顶距归零规则', (src) => src.replace(
      "\tPLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-global-panel]{padding-top:0!important}',\n",
      ''
    ));
    expectFail('R363 mainPanel 规则扩大到未打标节点', (src) => src.replace(
      "PLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-global-panel]{padding-top:0!important}',",
      "PLUGIN_MANAGER_SLOT_SCOPE + ' [data-global-panel]{padding-top:0!important}',"
    ));
    expectFail('R363 pageBody 规则退回 R356 宽选择器', (src) => src.replace(
      "'][data-plugin-panel]>[' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-body]{padding-top:0!important;padding-bottom:0!important}',",
      "'][data-plugin-body]{padding-top:0!important;padding-bottom:0!important}',"
    ));
    expectFail('R363 pageBody 规则由直接子级放宽为后代', (src) => src.replace(
      "'][data-plugin-panel]>[' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-body]",
      "'][data-plugin-panel] [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-body]"
    ));
    expectFail('R363 pageBody 规则未要求 body 自身在 PATH 链', (src) => src.replace(
      "'][data-plugin-panel]>[' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-body]",
      "'][data-plugin-panel]>[data-plugin-body]"
    ));
    expectFail('R363 pageBody 规则漏掉底部归零', (src) => src.replace(
      '{padding-top:0!important;padding-bottom:0!important}',
      '{padding-top:0!important}'
    ));
    expectFail('R363 额外追加一条宽 pageBody 规则', (src) => src.replace(
      "\tPLUGIN_MANAGER_SLOT_SCOPE + ' body{visibility:hidden!important;",
      "\tPLUGIN_MANAGER_SLOT_SCOPE + ' [' + PLUGIN_MANAGER_SLOT_PATH_ATTR + '][data-plugin-body]{padding-top:0!important}',\n\tPLUGIN_MANAGER_SLOT_SCOPE + ' body{visibility:hidden!important;"
    ));

    if (failures.length > 0) {
      console.error(`❌ 自检失败（${failures.length} 项）：`);
      for (const item of failures) console.error('  - ' + item);
      process.exit(1);
    }
    console.log(`✅ 自检通过（${mutationCount} 个变异体全部判红）`);
    return;
  }

  if (baseline.length > 0) {
    console.error(`❌ check-native-plugin-surface-dom-r25：${baseline.length} 项不合规`);
    for (const item of baseline) console.error('  - ' + item);
    process.exit(1);
  }
  console.log('✅ PASS native-plugin-surface-dom-r25（plugin-manager-slot 缓存/缩圈/去重 + plugin-config/hero-frame/approval 快照去抖与写去重）');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}