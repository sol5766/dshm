#!/usr/bin/env node
/**
 * P3 性能与冗余收口门禁（离线源码对账）。
 *
 * 对应 `docs/PARITY-AND-PLUGIN-GAPS.md` 的 P3：以冷启、长历史滚动、切会话、
 * 插件兼容槽位挂载/卸载为基线，钉住"重复扫描 / 重建 / 订阅 / 多余 ArkWeb /
 * 隐藏镜像页面保活回收"这些离线可确认的不变量。
 *
 * 本门禁只读源码文本，不需要核心树、设备、SDK、外网或 DevEco 构建。
 * 真机首帧 / 帧率 / CPU / 内存 / 挂载计数 / 回收仍由 `tools/measure-device-perf.mjs`
 * 在受控平板上采集；本门禁不能替代真机剖面。
 *
 * 覆盖的不变量：
 *   A 兼容镜像（CompatMirrorSurface）：默认关闭；关闭态不建 Web/ArkWeb、不订阅；
 *      空树即清槽，不常驻隐藏镜像页。
 *   B 插件管理槽（DesktopPluginManagerSlot）：单条共享探测/展示面，不另起第二块 ArkWeb；
 *      隐藏保活只摘交互/焦点/读屏并停表（hiddenProbeSurface / poolParked），不写 enabled(false)；
 *      探针确认空态即卸载 1vp 探测面，epoch 变化可复活重探。
 *   C 侧栏槽位挂载（DesktopSidebarSlotMount）：hostUrl 非空 + 槽位白名单两道闸；
 *      空清单不挂载任何 ArkWeb。
 *   D 长历史（DesktopConversationPane）：LazyForEach 走稳定 cell 键与行/cell 缓存；
 *      行键不做 JSON.stringify，结构不变的前缀行复用同一 cell 对象。
 *   E 切会话回收：会话模型与面板在消失/关闭时撤销 follow / 投影流订阅并清历史定时器；
 *      不留迟到回调触碰已销毁组件。
 *   F 冷启单飞（startup-work.cjs）：延后任务按 key 单飞，done 守卫跳过，不并发重复执行。
 *   H 区域 ArkWeb 面回收：卸载/换会话即停表撤导航；旧会话正文面按 sessionId 不匹配撤掉；
 *      隐藏面只摘焦点/命中/读屏，不用 enabled(false) 冻结 ArkWeb。
 *
 * 用法：
 *   node tools/check-p3-performance-redundancy.mjs
 *   node tools/check-p3-performance-redundancy.mjs --self-test
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const FILES = {
  mirror: 'entry/src/main/ets/desktop/CompatMirrorSurface.ets',
  manager: 'entry/src/main/ets/desktop/DesktopPluginManagerSlot.ets',
  sidebar: 'entry/src/main/ets/desktop/DesktopSidebarSlotMount.ets',
  pane: 'entry/src/main/ets/desktop/DesktopConversationPane.ets',
  region: 'entry/src/main/ets/desktop/DesktopConversationRegionSurface.ets',
  conv: 'entry/src/main/ets/desktop/DesktopConversation.ets',
  startup: 'hostcore/app/startup-work.cjs',
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  skin: 'entry/src/main/ets/desktop/DesktopOriginalSkin.ets'
};

function read(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : '';
}

/** 从 `marker` 起按花括号配对截出整段方法 / 分支块（跳过字符串与注释）。 */
function methodBlock(text, marker) {
  const start = text.indexOf(marker);
  if (start < 0) return '';
  let i = text.indexOf('{', start);
  if (i < 0) return '';
  let depth = 0;
  for (; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1;
        i += 1;
      }
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

function countOccurrences(text, needle) {
  if (needle.length === 0) return 0;
  let count = 0;
  let at = text.indexOf(needle);
  while (at >= 0) {
    count += 1;
    at = text.indexOf(needle, at + needle.length);
  }
  return count;
}

function judge(input) {
  const problems = [];
  const { mirror, manager, sidebar, pane, region, conv, startup, workspace, skin } = input;

  for (const [key, rel] of Object.entries(FILES)) {
    if (!input[key]) problems.push(`✗ 缺少文件：${rel}`);
  }
  if (problems.length) return problems;

  /* ── A. 兼容镜像：默认关闭，关闭态不建 Web/ArkWeb、不订阅 ─────────────── */
  if (!mirror.includes('COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = false')) {
    problems.push('✗ A1 镜像默认开关未保持 false：零第三方/默认路径不得改变 R43 的关闭行为');
  }
  const webInstantiation = ['Web(', 'ArkWeb', 'Webview(', 'WebView('].filter(
    (token) => mirror.includes(token));
  if (webInstantiation.length > 0) {
    problems.push(`✗ A2 镜像文件直接实例化了 Web/ArkWeb（${webInstantiation.join('、')}）：关闭态不得建第二份页面`);
  }
  const mirrorSync = methodBlock(mirror, 'private syncTree(): void {');
  const mirrorDisabled = mirrorSync ? methodBlock(mirrorSync, 'if (!this.mirrorEnabled) {') : '';
  if (mirrorSync && mirrorDisabled === '') {
    problems.push('✗ A3 镜像同步未在关闭态短路：关闭时必须清槽且不订阅任何东西');
  }
  if (mirrorDisabled && !mirrorDisabled.includes('this.clearSlots();')) {
    problems.push('✗ A3 镜像关闭态未清空既有槽位：不得把上一轮隐藏镜像页常驻到本轮');
  }
  const mirrorBuild = methodBlock(mirror, 'build() {');
  if (mirrorBuild && !mirrorBuild.includes('Column() {}')) {
    problems.push('✗ A2 镜像关闭分支未渲染空 Column：关闭态不允许承载业务节点/观察者/定时器');
  }

  /* ── B. 插件管理槽：单条共享面，隐藏保活停表，空态卸载探针 ─────────────── */
  const surfaceInstantiations = countOccurrences(manager, 'DesktopNativePluginSurface({');
  if (surfaceInstantiations !== 1) {
    problems.push(`✗ B1 管理槽内 ArkWeb 实例数=${surfaceInstantiations}：探测/展示必须共用同一条 surfaceBody，不另起第二块 WebView`);
  }
  if (!manager.includes('@Builder\n  private surfaceBody() {') &&
    !manager.includes('private surfaceBody() {')) {
    problems.push('✗ B2 缺少共享 surfaceBody Builder：探测/兜底/展示分支必须复用同一承载面');
  }
  const surfaceBodyCalls = countOccurrences(manager, 'this.surfaceBody()');
  if (surfaceBodyCalls < 3) {
    problems.push(`✗ B2 surfaceBody 复用点=${surfaceBodyCalls}：probe/optional/control 分支都应回到同一条面`);
  }
  if (!manager.includes('hiddenProbeSurface: !this.slotVisible')) {
    problems.push('✗ B3 隐藏保活未传 hiddenProbeSurface：隐藏面必须摘 Tab 序/读屏/命中，不得保持可聚焦');
  }
  if (!manager.includes('poolParked: !this.slotVisible')) {
    problems.push('✗ B3 隐藏保活未传 poolParked：隐藏面必须立即停表（轮询/即时补拍），不写 enabled(false) 冻结文档');
  }
  const mounted = methodBlock(manager, 'private mounted(): boolean {');
  if (mounted && !mounted.includes('!this.probeSettled()')) {
    problems.push('✗ B4 探针确认空态仍被挂载：probeSettled 必须从 mounted() 排除，卸载 1vp 探测面');
  }
  const settle = methodBlock(manager, 'private settleProbeEmpty(): void {');
  if (settle && !settle.includes('this.slotHeight = 0')) {
    problems.push('✗ B4 探针空态收起未归零高度：不得把探测面留在排版流里常驻');
  }
  if (settle && !settle.includes('this.clearTimeout();')) {
    problems.push('✗ B4 探针空态收起未清超时表：卸载后不得再残留轮询/超时回调');
  }

  /* ── C. 侧栏槽位挂载：双闸，空清单不挂 ArkWeb ────────────────────────── */
  const sidebarReady = methodBlock(sidebar, 'private slotReady(): boolean {');
  if (sidebarReady && !sidebarReady.includes('this.launchUrl.length === 0')) {
    problems.push('✗ C1 侧栏槽未校验 hostUrl 非空：没有 Host 时侧栏不得挂任何投影面');
  }
  if (sidebarReady && !sidebarReady.includes('desktopSidebarSlotId(this.slotId)')) {
    problems.push('✗ C1 侧栏槽未走白名单命中闸：拼错/硬塞的 id 不应悄悄创建同源 ArkWeb');
  }
  const projection = methodBlock(sidebar, 'private Projection() {');
  if (projection && !projection.includes('if (this.slotReady()) {')) {
    problems.push('✗ C2 投影面未按 slotReady 条件挂载：空清单必须连一块 ArkWeb 都不起');
  }

  /* ── D. 长历史：LazyForEach 稳定键 + 行/cell 缓存，键不做 JSON.stringify ── */
  if (!pane.includes('LazyForEach(this.transcriptList,')) {
    problems.push('✗ D1 历史正文未走 transcriptList 的 LazyForEach：长列表必须懒加载，不一次性重建整段历史');
  }
  if (!pane.includes('this.transcriptCellCache?.get(row);') || !pane.includes('this.transcriptCellCache?.set(row, {')) {
    problems.push('✗ D1 历史行/cell 缓存缺失：结构不变的前缀行必须复用同一 cell 对象，避免整段重投影');
  }
  if (!pane.includes('nextLiveCells.set(cachedCell.cell.key, cachedCell.cell);')) {
    problems.push('✗ D1 历史 live cell 登记表缺失：复用时必须同步登记存活 cell，出屏回收才不丢节点');
  }
  if (!pane.includes('(cell: DesktopTranscriptListItem): string => cell.key')) {
    problems.push('✗ D1 LazyForEach 未按稳定 cell.key 生成器：行增删/换代次不应连带重建后续行');
  }
  const rowKey = methodBlock(pane, 'private transcriptRowKey(');
  if (rowKey && rowKey.includes('JSON.stringify')) {
    problems.push('✗ D2 历史行键仍用 JSON.stringify：键只编码结构身份，避免每次重算序列化串');
  }

  /* ── E. 切会话回收：撤销订阅、清历史定时器 ──────────────────────────── */
  const paneDisappear = methodBlock(pane, 'aboutToDisappear(): void {');
  if (paneDisappear) {
    if (!paneDisappear.includes('this.stopScheduleWatch?.();')) {
      problems.push('✗ E1 面板消失未撤销日程目录 watch：切会话/关闭后不得保留迟到订阅回调');
    }
    if (!paneDisappear.includes('clearTimeout(this.historyCommitTimer);') ||
      !paneDisappear.includes('clearTimeout(this.historyProbeTimer);')) {
      problems.push('✗ E1 面板消失未清历史分页定时器：离开会话后不得再触发历史补拍');
    }
  }
  if (!conv.includes('this.stopFollow?.();') || !conv.includes('this.stopFollow = undefined;')) {
    problems.push('✗ E2 会话模型关闭未撤销 follow 流并置空：旧流迟到回调不得触碰已销毁组件');
  }
  if (!conv.includes('this.stopProjectionStream;') || !conv.includes('this.stopProjectionStream = undefined;')) {
    problems.push('✗ E2 会话模型关闭未撤销投影流并置空：切会话后投影订阅必须随代次作废');
  }

  /* ── F. 冷启单飞：延后任务按 key 单飞，done 守卫跳过 ─────────────────── */
  if (!startup.includes('const tasks = new Map();')) {
    problems.push('✗ F1 延后任务缺单飞登记表：冷启扫描结果必须按 key 去重，不重复执行');
  }
  if (!/if \(!tasks\.has\(key\)\) tasks\.set\(key, \{ run, available, done: false \}\);/.test(startup)) {
    problems.push('✗ F1 延后任务请求未按 key 去重：同一任务不得二次登记并发跑');
  }
  if (!startup.includes('if (task.done) continue;') || !startup.includes('if (!task.available()) continue;')) {
    problems.push('✗ F1 延后任务缺 done/available 守卫：已完成或不可用任务不得在 drain 里重复执行');
  }

  /* ── G. 滚动期区域 ArkWeb 面休眠：滚动窗口卸载，停止后重建 ───────────── */
  if (!pane.includes('!this.transcriptScrolling &&') || !pane.includes('this.markTranscriptScrolling();')) {
    problems.push('✗ G1 区域 ArkWeb 面未按滚动窗口休眠：滚动期间必须卸载常驻区域面，停止后 onAppear 重建');
  }
  if (!pane.includes('this.transcriptScrollIdleTimer = setTimeout(') ||
    !pane.includes('if (this.transcriptScrolling) { this.transcriptScrolling = false; }')) {
    problems.push('✗ G1 滚动休眠缺定时恢复：停止滚动后必须结束休眠窗口并恢复区域面');
  }

  /* ── H. 区域 ArkWeb 面回收：卸载/换会话即停表撤导航，旧会话正文面不残留 ── */
  const regionDisappear = methodBlock(region, 'aboutToDisappear(): void {');
  if (regionDisappear) {
    if (!regionDisappear.includes('this.cancelNavigate();')) {
      problems.push('✗ H1 区域面消失未撤待导航回调：卸载/切会话后不得残留 navigate 定时器回写旧文档');
    }
    if (!regionDisappear.includes('this.stopPolling();')) {
      problems.push('✗ H1 区域面消失未停快照轮询：离开会话后不得再发 snapshotScript 或登记下一拍');
    }
  }
  const regionReload = methodBlock(region, 'private reload(): void {');
  if (regionReload && !regionReload.includes('this.stopPolling();')) {
    problems.push('✗ H2 区域面换会话/重载未先停旧轮询：旧文档的拍次不得带进新文档');
  }
  if (/\.enabled\(\s*(false|this\.pageActive\(\)|this\.visible\(\))\s*\)/.test(region)) {
    problems.push('✗ H3 区域隐藏面用 enabled 门控冻结 ArkWeb：隐藏态只能摘焦点/命中/读屏，enabled(false) 会冻结文档加载');
  }
  if (!pane.includes('this.regionBodySession === this.sessionId')) {
    problems.push('✗ H4 正文回退面未按会话 id 卸载：切会话后旧会话的正文 ArkWeb 面必须随 sessionId 不匹配而撤掉');
  }

  /* ── I. R235-P3 长历史稳态：无真实可见贡献的承载面条件挂载，静默窗结束整棵卸载 ── */
  // I1 P 整壳探针：报到 + 静默窗收口卸载；新一轮 / 换宿主 / 插件变更重新武装重建。
  if (!workspace.includes('@State private shellProbeSettled: boolean = false;')) {
    problems.push('✗ I1 P 探针缺少收口态 shellProbeSettled：报到后静默窗结束无法整棵卸载 1vp 探测面');
  }
  if (!workspace.includes('private armShellProbeSettle(): void {') ||
    !workspace.includes('private resetShellProbeSettle(): void {')) {
    problems.push('✗ I1 P 探针缺少静默窗计时 / 复位方法：慢插件晚报到后无法重建探测面');
  }
  const shellSuppressed = methodBlock(workspace, 'private surfaceShellProbeSuppressed(): boolean {');
  if (!shellSuppressed.includes('if (this.shellProbeSettled) { return true; }')) {
    problems.push('✗ I1 P 探针抑制闸未并入收口态：静默窗结束后 P 面仍会常驻挂载');
  }
  if (!workspace.includes('this.armShellProbeSettle();')) {
    problems.push('✗ I1 P 探针槽位报到后未推静默窗：报到到达即应收口计时');
  }
  for (const resetPoint of ['private startSurfaceRound(): void {', 'private resetSurfaceCacheState(): void {',
    'private invalidateSurfaceCacheForPluginChange(): void {', 'private rearmSidebarSlotProbe(): void {']) {
    const block = methodBlock(workspace, resetPoint);
    if (block && !block.includes('this.resetShellProbeSettle();')) {
      problems.push(`✗ I1 收口态未在 ${resetPoint.slice(8, -11)} 复位：新一轮 / 换宿主 / 插件变更后 P 探针无法重建`);
    }
  }
  // I2 侧栏行投影：窄窗抽屉关闭 / 面板非可见时投影目标行不可见，不得挂整页宿主。
  const projectionTarget = methodBlock(workspace, 'private rowProjectionTarget(): string {');
  if (!projectionTarget.includes('this.tabletNarrowDrawer() && !this.sidebarDrawerOpen')) {
    problems.push('✗ I2 行投影未判窄窗抽屉关闭：抽屉收起后不可见行仍会挂整页投影宿主');
  }
  // I3 会话工具浮层：仅真实打开且面板可见时挂载；embedded / 不可见不挂整页宿主。
  if (!pane.includes('if (this.pluginToolsOpen && (!this.embedded || this.pageVisible)) {')) {
    problems.push('✗ I3 会话工具浮层缺少可见性闸：非可见态仍会挂载插件工具整页宿主');
  }
  // I4 皮肤采集器：探针 Web 只在采样/预览需要期间挂载，结束后随 webMounted 卸载（已采状态保留）。
  if (!skin.includes('if (this.webMounted) {')) {
    problems.push('✗ I4 皮肤采集器未按 webMounted 条件挂载：采样结束后探针 ArkWeb 未整棵卸载');
  }
  // I5 右坞：坞收起整棵撤掉；非活动 CHAT/PLUGIN 页签只留页签骨架，宿主面按活动态挂载。
  if (!workspace.includes('if (this.dockBranchVisible() && this.rightDock.expanded) {')) {
    problems.push('✗ I5 右坞未按展开态条件挂载：坞收起后坞内 ArkWeb 承载面未整棵卸载');
  }
  if (!workspace.includes('this.rightDock.panes[index]?.active === tab.id) {')) {
    problems.push('✗ I5 坞页签宿主未按活动态挂载：非活动页签仍常驻整棵会话/插件宿主');
  }

  return problems;
}

function load() {
  const texts = {};
  for (const [key, file] of Object.entries(FILES)) {
    texts[key] = read(file);
  }
  return texts;
}

const input = load();
const problems = judge(input);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log('PASS P3 性能与冗余收口：镜像关闭态零订阅/零 Web、管理槽单共享面与隐藏停表/空态卸载、' +
  '侧栏双闸、长历史 LazyForEach 稳定键缓存、切会话订阅回收、冷启任务单飞均未回退。');

if (process.argv.includes('--self-test')) {
  const mutate = (key, fn) => ({ ...input, [key]: fn(input[key]) });
  const arms = [
    ['A1 镜像默认开关被置真', mutate('mirror', (s) =>
      s.replace('COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = false',
        'COMPAT_UI_MIRROR_DEFAULT_ENABLED: boolean = true')), /A1/],
    ['A2 镜像直接实例化 Web', mutate('mirror', (s) =>
      s.replace('Column() {}', 'Web({ src: \'about:blank\' })')), /A2/],
    ['A3 镜像关闭态不清槽', mutate('mirror', (s) =>
      methodBlock(s, 'private syncTree(): void {').replace('this.clearSlots();', '/* clearSlots removed */')), /A3/],
    ['B1 管理槽起第二块 ArkWeb', mutate('manager', (s) =>
      s.replace('@Builder\n  private surfaceBody() {', '@Builder\n  private surfaceBody() {\n    DesktopNativePluginSurface({});')), /B1/],
    ['B3 隐藏保活不再传 poolParked', mutate('manager', (s) =>
      s.replace('poolParked: !this.slotVisible,', '/* poolParked removed */')), /B3/],
    ['B4 探针空态仍挂载', mutate('manager', (s) =>
      methodBlock(s, 'private mounted(): boolean {').replace('&& !this.probeSettled()', '')), /B4/],
    ['C1 侧栏槽去掉 hostUrl 闸', mutate('sidebar', (s) =>
      methodBlock(s, 'private slotReady(): boolean {')
        .replace('if (this.launchUrl.length === 0 || this.stripWidth <= 0 || slotId.length === 0) { return false; }',
          'if (this.stripWidth <= 0 || slotId.length === 0) { return false; }')), /C1/],
    ['D1 历史行/cell 缓存移除', mutate('pane', (s) =>
      s.replace('const cachedCell = this.transcriptCellCache?.get(row);',
        'const cachedCell = undefined;')), /D1/],
    ['D2 历史行键回退 JSON.stringify', mutate('pane', (s) =>
      methodBlock(s, 'private transcriptRowKey(')
        .replace('return this.sessionId + \':\' + row.key + referenceKey +',
          "return JSON.stringify([this.sessionId, row.key, referenceKey]);")), /D2/],
    ['E1 面板消失不清历史定时器', mutate('pane', (s) =>
      methodBlock(s, 'aboutToDisappear(): void {').replace('clearTimeout(this.historyCommitTimer);', '/* historyCommitTimer cleared */')), /E1/],
    ['E2 会话模型不撤销 follow 流', mutate('conv', (s) =>
      s.replace('this.stopFollow?.();', '/* stopFollow released */')), /E2/],
    ['F1 冷启任务去掉单飞登记', mutate('startup', (s) =>
      s.replace('if (!tasks.has(key)) tasks.set(key, { run, available, done: false });',
        'tasks.set(key, { run, available, done: false });')), /F1/],
    ['G1 滚动休眠条件被移除', mutate('pane', (s) =>
      s.replace('!this.transcriptScrolling &&', '')), /G1/],
    ['H1 区域面消失不停轮询', mutate('region', (s) =>
      methodBlock(s, 'aboutToDisappear(): void {').replace('this.stopPolling();', '/* stopPolling removed */')), /H1/],
    ['H2 区域面换会话不停旧轮询', mutate('region', (s) =>
      methodBlock(s, 'private reload(): void {').replace('this.stopPolling();', '/* stopPolling removed */')), /H2/],
    ['H3 区域隐藏面回退 enabled 冻结', mutate('region', (s) =>
      s.replace('Web({ src: \'about:blank\', controller: this.controller, incognitoMode: true })',
        'Web({ src: \'about:blank\', controller: this.controller, incognitoMode: true }).enabled(false)')), /H3/],
    ['H4 正文面去掉会话 id 卸载闸', mutate('pane', (s) =>
      s.replaceAll('this.regionBodySession === this.sessionId', 'this.regionBodyMounted')), /H4/],
    ['I1 P 探针收口态被移除', mutate('workspace', (s) =>
      s.replace('@State private shellProbeSettled: boolean = false;',
        '/* shellProbeSettled removed */')), /I1/],
    ['I1 P 探针抑制闸丢收口分支', mutate('workspace', (s) =>
      s.replace('if (this.shellProbeSettled) { return true; }', '/* settled gate removed */')), /I1/],
    ['I1 P 探针报到后不推静默窗', mutate('workspace', (s) =>
      s.replace('this.armShellProbeSettle();', '/* settle armed on report removed */')), /I1/],
    ['I1 P 探针新一轮不复员收口态', mutate('workspace', (s) =>
      methodBlock(s, 'private startSurfaceRound(): void {').replace('this.resetShellProbeSettle();',
        '/* resetShellProbeSettle removed */')), /I1/],
    ['I2 行投影丢抽屉关闭闸', mutate('workspace', (s) =>
      methodBlock(s, 'private rowProjectionTarget(): string {')
        .replace('if (this.tabletNarrowDrawer() && !this.sidebarDrawerOpen) { return \'\'; }',
          '/* drawer guard removed */')), /I2/],
    ['I3 工具浮层丢可见性闸', mutate('pane', (s) =>
      s.replace('if (this.pluginToolsOpen && (!this.embedded || this.pageVisible)) {',
        'if (this.pluginToolsOpen) {')), /I3/],
    ['I4 皮肤采集器丢 webMounted 挂载闸', mutate('skin', (s) =>
      s.replace('if (this.webMounted) {', '/* webMounted gate removed */\n      if (true) {')), /I4/],
    ['I5 右坞丢展开态挂载闸', mutate('workspace', (s) =>
      s.replace('if (this.dockBranchVisible() && this.rightDock.expanded) {',
        'if (this.dockBranchVisible()) {')), /I5/]
  ];

  let missed = 0;
  for (const [label, mutated, expect] of arms) {
    const changed = Object.keys(input).some((key) => mutated[key] !== input[key]);
    if (!changed) {
      console.error(`✗ 自检：变异锚点未命中（${label}）`);
      missed += 1;
      continue;
    }
    if (!judge(mutated).some((p) => expect.test(p))) {
      console.error(`✗ 自检：变异体未判红（${label}）`);
      missed += 1;
    }
  }
  if (missed > 0) {
    console.error(`自检失败：${missed}/${arms.length} 个变异体未按期望判红。`);
    process.exit(3);
  }
  console.log(`自检通过：${arms.length} 个变异体全部判红。`);
}
