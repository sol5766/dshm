#!/usr/bin/env node
/**
 * 门禁 R26-1（设置页插件原版分区空闲预热）：
 *
 * 背景（R25 设置审计 Top #1 / #9 / §6；20261217-r25-device：DevEco Code 插件设置首次打开仍约 8s 冷启动）：
 * · R25-2 已把第三方原版设置分区（`plugin-section:*`）做成面板生命周期内常驻复用，但首次点击前
 *   原版面 surface 未挂载——点击那一下才开始建 ArkWeb + 加载整份 DSH WebUI；
 * · 本门禁要求设置面板首帧之后，在「真实目录里已经存在第三方原版设置分区」时延迟空闲预热：
 *   提前以隐藏 / 不参与命中 / 不可聚焦（不是 enabled(false)）方式挂载 R25-2 的同一个常驻面，
 *   用户首次点击任一插件分区只做显隐切换 + 页内 select。
 *
 * 本门禁要求 SettingsPane.ets：
 * 1. 空闲预热（P0）：
 *    · 常量 `PLUGIN_SURFACE_PREWARM_DELAY_MS` 在 400–3000ms（晚于首帧 / 原生设置稳定）；
 *    · `canPrewarmPluginSurface()` 只认真实目录 `pluginSectionRows().length === 0` 不预热（不凭猜测），
 *      并要求 desktopShortcuts / 宿主链接非空 / 可见；
 *    · `schedulePluginSurfacePrewarm()` 用 `setTimeout` + 延迟常量，到点复核后再置
 *      `pluginPrewarmSuspended = false` + `pluginSurfaceMounted = true`（挂载同一个常驻面）；
 *    · onAppear（首帧后）与可见性恢复排队；不直接同步置 `pluginSurfaceMounted = true`（不阻塞首帧）；
 *    · 不新增第二个 `pluginOriginalSection()` 调用点 / 不新增第三个 `DesktopNativePluginSurface({`
 *      （设置壳只有常驻原版面 + 既有插件接口支两个挂载点）。
 * 2. 取消 / 停止（关闭 / 隐藏 / 无插件分区 / 换宿主）：
 *    · onDisAppear 清预热定时器；
 *    · 可见性变 false 时 cancel + suspendUnusedPrewarmSurface；
 *    · 目录清空 / 宿主链接清空时 cancel + suspend；onPluginSurfaceUrlChanged 取消旧预热；
 *    · suspendUnusedPrewarmSurface 只撤销「未被用户选中」的预热面（已有 `pluginSurfaceVisited` 早退），
 *      已使用的 R25-2 常驻面绝不销毁；`pluginSurfaceMounted` 全文件不得置 false。
 * 3. 隐藏态隔离 + R25-2 复用不回归：
 *    · 常驻面 builder 外层 `if (!this.pluginPrewarmSuspended)` 才挂载；
 *    · 保持 `hiddenProbeSurface: !this.pluginSectionActive()`、`Visibility.None`、外层 hitTest(None) 与
 *      `no-hide-descendants`；禁止 `.enabled(`、`.key(`、`Visibility.Hidden`、`onSections`；
 *    · 挂载条件仍为 `if (this.bodyReady && this.pluginSurfaceMounted) { this.pluginOriginalSection() }`，
 *      不得混入分区 / 可见性（否则切原生即销毁重载）；
 *    · 点击 / 导航真值进入插件分区仍立即 `cancel + clear suspension + mounted`，不重复导航 / 不串 section。
 * 4. 运行时口径模型：对比「旧点击才加载」与「新空闲预热」在点击 / 隐藏 / 关闭 / 无目录场景下的整页挂载次数。
 *
 * 用法：node tools/check-settings-prewarm-r26.mjs [--self-test]
 */
import { checkGeneralInlinePark } from './lib/qa-general-inline-park.mjs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  general: 'entry/src/main/ets/view/SettingsGeneral.ets',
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

function matchBrace(text, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '/' && next === '/') {
      const nl = text.indexOf('\n', i);
      if (nl < 0) return -1;
      i = nl + 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return -1;
      i = end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i++;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === quote) break;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * 预热策略的整页挂载模型（只数「新建 WebView + 整份 DSH WebUI 冷启」）：
 * events: { t, type: 'open'|'timer'|'click'|'hide'|'show'|'close'|'catalog', catalog?, delay?, section? }
 * · old：点击前从不挂载，首次点击才冷启（旧现状）。
 * · new：open 且真实目录非空则排空闲预热；timer 到点复核后隐藏挂载（mounts++）；点击只 select；
 *   hide / catalog 空 / close 取消定时器，未使用的预热面撤销（不重复计数已发生的挂载）。
 */
export function simulatePrewarm(mode, events, delay = 900) {
  let catalog = true;
  let visible = true;
  let clicked = false;
  let mounted = false;
  let visited = false;
  let suspended = false;
  let timerAt = -1;
  let timerToken = 0;
  let mounts = 0;
  let selects = 0;
  let hiddenMounts = 0;
  let visibleMounts = 0;
  let current = '';
  const cancelTimer = () => { timerToken++; timerAt = -1; };
  const schedule = (t) => {
    if (timerAt >= 0) return;
    if (!catalog || !visible) return;
    if (mounted && !suspended) return;
    if (visited) return;
    timerAt = t + delay;
  };
  for (const ev of events) {
    catalog = ev.catalog ?? catalog;
    if (ev.type === 'open') {
      catalog = ev.catalog ?? true;
      visible = ev.visible ?? true;
      if (mode === 'new') schedule(ev.t);
    } else if (ev.type === 'timer') {
      if (mode === 'new' && timerAt >= 0 && ev.t >= timerAt) {
        timerAt = -1;
        if (visible && catalog && !visited && !(mounted && !suspended)) {
          const wasMounted = mounted;
          suspended = false;
          mounted = true;
          if (!wasMounted) { mounts++; hiddenMounts++; }
        }
      }
    } else if (ev.type === 'click') {
      clicked = true;
      visited = true;
      cancelTimer();
      suspended = false;
      if (!mounted) {
        mounted = true;
        mounts++;
        visibleMounts++;
      }
      if (current !== ev.section) { current = ev.section; selects++; }
    } else if (ev.type === 'hide') {
      visible = false;
      cancelTimer();
      if (mounted && !visited) { mounted = false; suspended = true; }
    } else if (ev.type === 'show') {
      visible = true;
      if (mode === 'new') schedule(ev.t);
    } else if (ev.type === 'catalog') {
      if (!catalog) {
        cancelTimer();
        if (mounted && !visited) { mounted = false; suspended = true; }
      } else if (mode === 'new') {
        schedule(ev.t);
      }
    } else if (ev.type === 'close') {
      cancelTimer();
      mounted = false;
    }
  }
  return { clicked, mounts, hiddenMounts, visibleMounts, selects, pendingTimer: timerAt >= 0 };
}

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const pane = (t[FILES.settings] ?? '').replace(/\r\n/g, '\n');
  need(pane.length > 0, '✗ settings：读不到 SettingsPane.ets');

  // Replay the real General URL binding and the guard around its inline WebView.
  const general = t[FILES.general] ?? '';
  const binding = /SettingsGeneral\(\{[\s\S]*?desktopPluginSurfaceUrl:\s*([^,\n]+)/.exec(pane);
  const guard = /if \((this\.desktopShortcuts && desktopNativePluginTarget\(this\.desktopPluginSurfaceUrl\).*?)\) \{\s*if \(this\.generalExtensionsRequested\) \{\s*DesktopNativePluginSurface\(\{[^{}]*mode: DESKTOP_NATIVE_PLUGIN_MODE_GENERAL_EXTENSIONS/.exec(general);
  const start = general.indexOf('private extensionVisibility(');
  const end = general.indexOf('\n  }', start);
  need(general.includes('@State private generalExtensionsRequested: boolean = false;') &&
    general.includes("Column().width('100%').height(1).focusable(false)") &&
    general.includes('this.extensionVisibility(visible);') && general.includes('this.extensionVisibility(false);') &&
    start >= 0 && end > start, '通用页必须延后屏幕外的扩展面，卸载时取消');
  if (start >= 0 && end > start) {
    const timers = new Map();
    let serial = 0;
    const Panel = runInNewContext(stripTypeScriptTypes('(class Panel {' + general.slice(start, end + 4) + '})'), {
      setTimeout(fn) { timers.set(++serial, fn); return serial; }, clearTimeout(id) { timers.delete(id); }
    });
    const panel = Object.assign(new Panel(), { active: false, generalExtensionsRequested: false,
      generalExtensionsTimer: -1, desktopPluginSurfaceUrl: 'local', languageAvailable: () => false });
    panel.extensionVisibility(true);
    need(timers.size === 0 && !panel.generalExtensionsRequested, '卸载后不得启动扩展页');
    panel.active = true;
    panel.extensionVisibility(true);
    need(timers.size === 1 && !panel.generalExtensionsRequested, '冷启动短暂可见不得直接加载');
    panel.extensionVisibility(false);
    need(timers.size === 0 && !panel.generalExtensionsRequested, '屏幕外不应启动扩展页');
    panel.extensionVisibility(true);
    for (const fn of timers.values()) fn();
    need(panel.generalExtensionsRequested, '无语言行时也要允许持续可见的扩展页加载');
    panel.extensionVisibility(false);
    need(panel.generalExtensionsRequested, '滚回顶部不能销毁已加载的扩展页');
    panel.generalExtensionsRequested = false;
    panel.languageAvailable = () => true;
    panel.extensionVisibility(true);
    need(panel.generalExtensionsRequested, '布局就绪后进入视口应直接挂载');
  }
  if (!binding || !guard) {
    need(false, '通用扩展页缺少来源或挂载条件');
  } else {
    const mount = runInNewContext('(function () { this.desktopPluginSurfaceUrl = (' + binding[1] +
      '); return (' + guard[1] + '); })', { desktopNativePluginTarget: url => url });
    for (const [pluginCompatible, pluginCompatibleConfirmed, desktopShortcuts, url, expected] of [
      [false, false, true, 'local', false], [true, false, true, 'local', true],
      [true, true, true, 'local', true], [true, true, true, '', false], [true, true, false, 'local', false]
    ]) {
      need(mount.call({ pluginCompatible, pluginCompatibleConfirmed, desktopShortcuts, desktopPluginSurfaceUrl: url })
        === expected, '通用扩展页仅在兼容入口可用且有宿主时挂载，保留清单异常时的功能入口');
    }
  }

  // ── 1. 空闲预热常量 / 状态 / 真实目录条件 ──
  const delayMatch = pane.match(/const PLUGIN_SURFACE_PREWARM_DELAY_MS: number = (\d+);/);
  need(delayMatch !== null, '✗ 阻塞首帧：缺少 PLUGIN_SURFACE_PREWARM_DELAY_MS 空闲预热延迟常量');
  if (delayMatch !== null) {
    const delay = Number(delayMatch[1]);
    need(delay >= 400 && delay <= 3000,
      `✗ 阻塞首帧 / 延迟窗口不合理：PLUGIN_SURFACE_PREWARM_DELAY_MS=${delay}（应在 400–3000ms，晚于首帧与原生设置稳定）`);
  }
  need(pane.includes('@State private pluginPrewarmSuspended: boolean = false;'),
    '✗ 旧隐藏仍预热：缺少 @State private pluginPrewarmSuspended（无法撤销未使用的预热面）');
  need(pane.includes('private pluginPrewarmTimer: number = -1;'),
    '✗ 关闭仍预热：缺少 pluginPrewarmTimer 定时器字段');
  need(pane.includes('private pluginSurfaceVisited: boolean = false;'),
    '✗ 常驻复用回退：缺少 pluginSurfaceVisited（隐藏时无法区分已使用常驻面与未使用预热面）');
  need(pane.includes('@State private pluginSurfaceMounted: boolean = false;') &&
    !/this\.pluginSurfaceMounted\s*=\s*false/.test(pane),
    '✗ 常驻复用回退：R25-2 惰性闩 pluginSurfaceMounted 必须默认 false 且全文件不得置回 false（离开原生分区即销毁）');

  const canFn = slice(pane, 'private canPrewarmPluginSurface(): boolean {', ['\n  /**']);
  need(canFn !== undefined, '✗ 旧无插件也预热：缺少 canPrewarmPluginSurface() 条件判据');
  if (canFn !== undefined) {
    need(canFn.includes('if (!this.bodyReady) { return false; }'),
      '✗ 旧阻塞首帧：canPrewarmPluginSurface 未要求正文帧已就绪（bodyReady）');
    need(canFn.includes('if (!this.desktopShortcuts) { return false; }'),
      '✗ 旧无插件也预热：canPrewarmPluginSurface 未限定桌面形态');
    need(canFn.includes('if (this.desktopPluginSurfaceUrl.length === 0) { return false; }'),
      '✗ 旧无插件也预热：canPrewarmPluginSurface 未检查宿主链接非空');
    need(canFn.includes('if (this.pluginSectionRows().length === 0) { return false; }'),
      '✗ 旧无插件也预热 / 凭猜测：canPrewarmPluginSurface 必须按真实目录 pluginSectionRows().length 判定（空目录不预热）');
    need(canFn.includes('if (!this.domainPanelVisible && this.domainPanelEverVisible) { return false; }'),
      '✗ 旧隐藏仍预热：canPrewarmPluginSurface 未按面板可见性拦截');
    need(!canFn.includes('this.section === DESKTOP_NATIVE_PLUGIN_SECTION && !this.useNativePluginFields()') &&
      !canFn.includes('pluginInterfaceWebSurfaceActive'),
      '✗ R36：插件接口 WebUI 支与插件分区共用同一常驻 C，canPrewarmPluginSurface 不得再跳过预热');
  }

  // ── 2. 空闲预热调度：延迟、到点复核、只挂同一个常驻面、不阻塞首帧 ──
  const schedFn = slice(pane, 'private schedulePluginSurfacePrewarm(): void {', ['\n  /** R26-1：取消']);
  need(schedFn !== undefined, '✗ 旧点击才加载：缺少 schedulePluginSurfacePrewarm() 空闲预热调度');
  if (schedFn !== undefined) {
    need(schedFn.includes('setTimeout((): void => {') && schedFn.includes('}, PLUGIN_SURFACE_PREWARM_DELAY_MS);'),
      '✗ 旧阻塞首帧：空闲预热未用 setTimeout + PLUGIN_SURFACE_PREWARM_DELAY_MS 延迟（同步挂载会压首帧）');
    need(schedFn.includes('if (!this.canPrewarmPluginSurface()) { return; }'),
      '✗ 旧无插件也预热：schedulePluginSurfacePrewarm 未在排队/到点时复核真实目录与可见性');
    need(schedFn.includes('this.pluginPrewarmSuspended = false;') &&
      schedFn.includes('if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }'),
      '✗ 旧点击才加载：预热到点未置 pluginPrewarmSuspended=false 并挂载常驻面');
    need(schedFn.includes('if (this.pluginPrewarmTimer >= 0) { return; }'),
      '✗ 多份预热：schedulePluginSurfacePrewarm 未去重（重复排队会重复触发）');
    need(!schedFn.includes('DesktopNativePluginSurface({'),
      '✗ 两个插件原版 surface：预热调度里不得另建第二份 DesktopNativePluginSurface');
  }
  const cancelFn = slice(pane, 'private cancelPluginSurfacePrewarm(): void {', ['\n  /**']);
  need(cancelFn !== undefined && cancelFn.includes('clearTimeout(this.pluginPrewarmTimer);') &&
    cancelFn.includes('this.pluginPrewarmTimer = -1;'),
    '✗ 关闭仍预热：cancelPluginSurfacePrewarm 未清预热定时器');
  const suspendFn = slice(pane, 'private suspendUnusedPrewarmSurface(): void {', ['\n  /**']);
  need(suspendFn !== undefined && suspendFn.includes('if (this.pluginSurfaceVisited) { return; }') &&
    suspendFn.includes('if (!this.pluginPrewarmSuspended) { this.pluginPrewarmSuspended = true; }'),
    '✗ 常驻复用回退 / 隐藏仍预热：suspendUnusedPrewarmSurface 必须只撤销未被用户选中的预热面');
  const clearFn = slice(pane, 'private clearPluginPrewarmSuspension(): void {', ['\n  /**']);
  need(clearFn !== undefined && clearFn.includes('this.pluginPrewarmSuspended = false;'),
    '✗ 用户进入插件分区未清预热撤销：缺少 clearPluginPrewarmSuspension()');
  const sharedCanFn = slice(pane, 'private canPrewarmSharedSettingsSurface(): boolean {', ['\n  }']);
  need(sharedCanFn !== undefined &&
    !sharedCanFn.includes('this.section === DESKTOP_NATIVE_PLUGIN_SECTION && !this.useNativePluginFields()') &&
    !sharedCanFn.includes('pluginInterfaceWebSurfaceActive'),
    '✗ R36：canPrewarmSharedSettingsSurface 不得再因插件接口 WebUI 支跳过预热（同一份常驻 C）');
  const syncFn = slice(pane, 'private syncPluginSurfacePrewarmForSection(): void {', ['\n  /** R27-1：零第三方门禁变化']);
  need(syncFn !== undefined &&
    syncFn.includes('this.notePluginInterfaceWebSelected();') &&
    syncFn.includes('this.schedulePluginSurfacePrewarm();') &&
    !syncFn.includes('this.suspendUnusedPrewarmSurface();') &&
    !syncFn.includes('this.section === DESKTOP_NATIVE_PLUGIN_SECTION && !this.useNativePluginFields()'),
    '✗ R36：syncPluginSurfacePrewarmForSection 在插件接口 WebUI 支应复用同一常驻 C（不撤销 / 不暂停），其余照常排队');
  const interfaceNoteFn = slice(pane, 'private notePluginInterfaceWebSelected(): void {', ['\n  }']);
  need(interfaceNoteFn !== undefined &&
    interfaceNoteFn.includes('this.pluginInterfaceWebSurfaceActive()') &&
    interfaceNoteFn.includes('this.pluginSurfaceVisited = true;') &&
    interfaceNoteFn.includes('this.pluginSurfaceMounted = true;') &&
    interfaceNoteFn.includes('this.cancelPluginSurfacePrewarm();') &&
    !interfaceNoteFn.includes('= false'),
    '✗ R36：notePluginInterfaceWebSelected 未把同一常驻 C 立即置为已使用（清撤销 / 挂载惰性闩且不复位）');
  const requestFn = slice(pane, 'private requestDomainRefresh(): void {', ['private cancelDomainRefresh(): void {']);
  need(requestFn !== undefined && requestFn.includes('this.notePluginSectionSelected(this.section);') &&
    requestFn.includes('this.syncPluginSurfacePrewarmForSection();'),
    '✗ 分区变化未同步预热状态：requestDomainRefresh 未调用 syncPluginSurfacePrewarmForSection（且保持惰性闩在隐藏早退前）');
  need(pane.includes('private onSectionChanged(): void {\n    this.requestDomainRefresh();\n  }'),
    '✗ R22/R23 锚点回归：onSectionChanged 本体必须保持只调 requestDomainRefresh（预热同步放 requestDomainRefresh 内）');

  // ── 3. 生命周期接线：首帧后排队（不阻塞）、关闭取消、隐藏取消/撤销、恢复重排 ──
  const onAppearPart = slice(pane, '.onAppear((): void => {', ['})\n      .onDisAppear']);
  need(onAppearPart !== undefined && onAppearPart.includes('this.scheduleDomainRegistryArm();'),
    '✗ R25-2 预检延后武装回退：onAppear 丢失 scheduleDomainRegistryArm');
  need(onAppearPart !== undefined &&
    onAppearPart.indexOf('this.schedulePluginSurfacePrewarm();') > onAppearPart.indexOf('this.scheduleDomainRegistryArm();'),
    '✗ 旧点击才加载：onAppear 未在预检排队之后调度空闲预热（首开插件分区仍要点击才冷启）');
  need(onAppearPart !== undefined && !onAppearPart.includes('this.pluginSurfaceMounted = true;') &&
    !onAppearPart.includes('DesktopNativePluginSurface({'),
    '✗ 旧阻塞首帧：onAppear 不得同步挂载原版面 / 直接置 pluginSurfaceMounted（会压设置首帧）');
  const onDisappear = slice(pane, '.onDisAppear((): void => {', ['})\n      .onVisibleAreaChange']);
  need(onDisappear !== undefined && onDisappear.includes('this.cancelDomainRegistryArm();') &&
    onDisappear.includes('this.cancelPluginSurfacePrewarm();'),
    '✗ 旧关闭仍预热：onDisAppear 未取消尚未到点的空闲预热（关闭设置后仍挂载/加载）');
  const visFn = slice(pane, 'private onDomainPanelVisibility(visible: boolean): void {', ['\n  /** 注册表内容签名']);
  need(visFn !== undefined, '✗ 缺少 onDomainPanelVisibility()');
  if (visFn !== undefined) {
    need(visFn.includes('this.scheduleDomainRegistryArm();') && visFn.includes('this.schedulePluginSurfacePrewarm();'),
      '✗ 旧隐藏仍预热：可见性恢复未重新排队空闲预热（或队列被隐藏打断后不再预热）');
    const hiddenPart = visFn.slice(visFn.indexOf('this.domainPanelVisible = false;'));
    need(hiddenPart.includes('this.cancelPluginSurfacePrewarm();') &&
      hiddenPart.includes('this.suspendUnusedPrewarmSurface();'),
      '✗ 旧隐藏仍预热：面板隐藏时未取消定时器 / 撤销未使用的预热面（隐藏仍加载）');
  }

  // ── 4. 目录 / 宿主链接变化：无插件分区不预热，目录清空取消 ──
  const catalogFn = slice(pane, 'private onCatalogChanged(): void {', ['/**\n   * 预设名单的回执文案']);
  need(catalogFn !== undefined, '✗ 缺少 onCatalogChanged()');
  if (catalogFn !== undefined) {
    need(catalogFn.includes('if (this.pluginSectionRows().length === 0) {\n      this.cancelPluginSurfacePrewarm();\n      this.suspendUnusedPrewarmSurface();\n    } else {\n      this.schedulePluginSurfacePrewarm();\n    }'),
      '✗ 目录清空仍预热 / 无插件也预热：onCatalogChanged 未按真实目录取消、撤销或重排空闲预热');
    need(catalogFn.includes('const rows: PluginSectionRow[] = this.pluginSectionRows();\n    if (rows.length === 0) { return; }') &&
      catalogFn.includes("this.onSelectSection('settings.native-plugin-interfaces');"),
      '✗ 分区目录消失回退逻辑被改动（R25/R22 既有行为回退）');
  }
  const urlFn = slice(pane, 'private onPluginSurfaceUrlChanged(): void {', ['\n  private onCatalogChanged(): void {']);
  need(urlFn !== undefined && urlFn.includes('this.cancelPluginSurfacePrewarm();') &&
    urlFn.includes('this.suspendUnusedPrewarmSurface();'),
    '✗ 换宿主仍预热 / 旧链接预热残留：onPluginSurfaceUrlChanged 未取消旧预热并在空链接时撤销');
  need(urlFn !== undefined && urlFn.includes('if (this.domainPaneAppeared) { this.scheduleDomainRegistryArm(); }'),
    '✗ R25-2 预检延后武装回退：换宿主链接未重新排队');

  // ── 5. 进入插件分区：立即取消预热、清撤销、不新增第二个 surface ──
  const noteFn = slice(pane, 'private notePluginSectionSelected(sectionId: string): void {', ['\n  /**']);
  need(noteFn !== undefined && noteFn.includes('this.pluginSectionIdOf(sectionId).length === 0') &&
    noteFn.includes('this.pluginSurfaceVisited = true;') &&
    noteFn.includes('this.cancelPluginSurfacePrewarm();') &&
    noteFn.includes('this.clearPluginPrewarmSuspension();') &&
    noteFn.includes('this.pluginSurfaceMounted = true;') && !noteFn.includes('= false'),
    '✗ 常驻复用回退 / 重复导航：notePluginSectionSelected 未置 visited、取消预热、清撤销并置惰性闩（且不得复位）');
  const navCell = slice(pane, 'private desktopNavCell(', ['\n  @Builder']);
  need(navCell !== undefined && /this\.notePluginSectionSelected\(id\);\s*this\.onSelectSection\(id\);/.test(navCell),
    '✗ 点击插件分区未先同步进入（首次进入会迟挂 / 闪空帧）');

  // ── 6. 常驻面 builder：单一 surface、隐藏撤销、隐藏态隔离、不重载 ──
  const build = slice(pane, 'build() {', ['\n  aboutToAppear()']);
  need(build !== undefined, '✗ 找不到 build()');
  const flexStart = build ? build.indexOf('Flex({ direction: this.settingsCompact') : -1;
  const flexBody = flexStart >= 0 ? build.slice(flexStart) : '';
  const flexEnd = flexBody.indexOf(".layoutWeight(1).width('100%')");
  const flex = flexEnd >= 0 ? flexBody.slice(0, flexEnd) : flexBody;
  if (flex.length > 0) {
    const bodyIf = flex.indexOf('if (this.bodyReady) {');
    const bodyBrace = bodyIf >= 0 ? flex.indexOf('{', bodyIf) : -1;
    const bodyEnd = bodyBrace >= 0 ? matchBrace(flex, bodyBrace) : -1;
    const afterBody = bodyEnd > 0 ? flex.slice(bodyEnd + 1) : '';
    need(/if\s*\(\s*this\.bodyReady\s*&&\s*this\.pluginSurfaceMounted\s*\)\s*\{\s*this\.pluginOriginalSection\(\)\s*\}/.test(afterBody),
      '✗ 常驻原版面未固定挂在正文路由之外（if (this.bodyReady && this.pluginSurfaceMounted)）');
    need(!/if\s*\(\s*this\.bodyReady\s*&&\s*this\.pluginSurfaceMounted\s*&&/.test(afterBody),
      '✗ 旧重载：常驻面挂载条件混入分区 / 可见性（切原生分区即销毁，回来重载整页）');
    need(!pane.includes('} else if (this.pluginSectionIdOf(this.section).length > 0) {'),
      '✗ 旧重载：原版面回到 else-if 分支（切原生分区销毁 / 再进冷启）');
  }
  const calls = (pane.match(/this\.pluginOriginalSection\(\)/g) ?? []).length;
  need(calls === 1, `✗ 两个插件原版 surface：pluginOriginalSection() 调用点应恰好 1 处（实际 ${calls}）`);
  const surfaceMounts = (pane.match(/DesktopNativePluginSurface\(\{/g) ?? []).length;
  need(surfaceMounts === 1,
    `✗ 两个插件原版 surface：DesktopNativePluginSurface 挂载点应恰为 1 处（唯一常驻 C，插件分区与接口 WebUI 共用），实际 ${surfaceMounts}`);
  const surface = slice(pane, 'private pluginOriginalSection() {', ['\n  @Builder\n  private pluginInterfaceSection()']);
  need(surface !== undefined, '✗ 找不到 pluginOriginalSection()');
  if (surface !== undefined) {
    need(surface.includes('if (!this.pluginPrewarmSuspended) {') &&
      (surface.match(/DesktopNativePluginSurface\(\{/g) ?? []).length === 1,
      '✗ 旧隐藏仍预热 / 两个插件原版 surface：常驻面外层必须按 !pluginPrewarmSuspended 挂载且只挂一个 surface');
    need(surface.includes('presetSection: this.pluginOriginalPresetSection(),'),
      '✗ 常驻面未传 presetSection（点击插件 A↔B 无法原位 select，会串 section）');
    need(surface.includes('hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),'),
      '✗ 隐藏预热面仍可聚焦 / 读屏 / 命中：未用 hiddenProbeSurface 摘掉内部 ArkWeb 交互');
    need(surface.includes('.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)'),
      '✗ 隐藏预热面仍占布局：隐藏态必须 Visibility.None（Visibility.Hidden 仍占位）');
    need(!surface.includes('Visibility.Hidden'),
      '✗ 隐藏预热面仍占布局：不得用 Visibility.Hidden 隐藏');
    need(surface.includes('.hitTestBehavior(this.pluginOriginalSurfaceActive() ? HitTestMode.Default : HitTestMode.None)'),
      '✗ 隐藏预热面仍可命中：外层容器隐藏态未落 hitTestBehavior(None)');
    need(surface.includes(".accessibilityLevel(this.pluginOriginalSurfaceActive() ? 'auto' : 'no-hide-descendants')"),
      '✗ 隐藏预热面仍可读屏：外层容器隐藏态未落 no-hide-descendants');
    need(!/\.enabled\s*\(/.test(surface),
      '✗ 隐藏冻结 ArkWeb：常驻面不得用 .enabled(false) 隐藏（R24 F1：会冻结文档加载与脚本）');
    need(!surface.includes('.key('),
      '✗ 切分区换 key 重建 / 预热重载：常驻面不得随 section 换 key');
    need(!/if\s*\(\s*this\.(section|pluginSectionActive)/.test(surface),
      '✗ 旧重载：常驻面 builder 内不得按分区条件渲染');
    need(!surface.includes('onSections'),
      '✗ 目录写者回退：设置壳常驻面只读，不得写回目录（onSections）');
  }

  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.values(FILES)) {
    out[rel] = readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutateSource(texts, mutator, file = FILES.settings) {
  const next = { ...texts };
  const before = next[file];
  const after = mutator(before);
  if (after === undefined || after === before) return undefined;
  next[file] = after;
  return next;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await checkGeneralInlinePark(ROOT, process.argv.includes('--self-test'));
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  const S = FILES.settings;
  // 运行时口径（仅模型，不替代真机）：首屏原生分区，t=0 开设置，t=2000 首次点击插件分区 A。
  const seq = [
    { t: 0, type: 'open', catalog: true },
    { t: 900, type: 'timer' },
    { t: 2000, type: 'click', section: 'plugin-section:A' },
  ];
  const oldRun = simulatePrewarm('old', seq);
  const newRun = simulatePrewarm('new', seq);
  const noCatalog = simulatePrewarm('new', [
    { t: 0, type: 'open', catalog: false },
    { t: 900, type: 'timer' },
  ]);
  const hiddenBefore = simulatePrewarm('new', [
    { t: 0, type: 'open', catalog: true },
    { t: 300, type: 'hide' },
    { t: 900, type: 'timer' },
  ]);
  const closedBefore = simulatePrewarm('new', [
    { t: 0, type: 'open', catalog: true },
    { t: 300, type: 'close' },
    { t: 900, type: 'timer' },
  ]);
  if (!(oldRun.mounts === 1 && oldRun.visibleMounts === 1 &&
    newRun.mounts === 1 && newRun.hiddenMounts === 1 && newRun.visibleMounts === 0 && newRun.selects === 1 &&
    noCatalog.mounts === 0 && hiddenBefore.mounts === 0 && closedBefore.mounts === 0)) {
    console.error('✗ 运行时模型口径不符：旧点击才加载 / 新空闲预热 / 无目录 / 隐藏取消 / 关闭取消');
    process.exit(1);
  }
  console.log('PASS settings-prewarm-r26（第三方原版设置分区首帧后延迟空闲预热：真实目录判定、隐藏态隔离、'
    + '关闭/隐藏/无目录取消或撤销、单一常驻面零额外重载）');
  console.log(`  模型口径（t=0 开设置·t=900 预热·t=2000 点击 A）：旧整页冷启 ${oldRun.mounts} 次（可见 ${oldRun.visibleMounts}）；`
    + `新隐藏预热 ${newRun.hiddenMounts} 次 + 点击后整页冷启 ${newRun.visibleMounts} 次 / 页内 select ${newRun.selects} 次；`
    + `无目录 ${noCatalog.mounts} / 隐藏取消 ${hiddenBefore.mounts} / 关闭取消 ${closedBefore.mounts}`);

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['屏幕外仍保留冷启动计时器', s => s.replace('clearTimeout(this.generalExtensionsTimer);', ''), /屏幕外/, FILES.general],
      ['迟到回调重建扩展页', s => s.replace('!visible || !this.active || this.generalExtensionsRequested', '!visible || this.generalExtensionsRequested'), /卸载后/, FILES.general],
      ['冷启短暂可见直接加载', s => s.replace('if (this.languageAvailable()) {\n      this.generalExtensionsRequested', 'if (true) {\n      this.generalExtensionsRequested'), /冷启动/, FILES.general],
      ['无插件仍起通用扩展页', pane => pane.replace("this.pluginCompatible ? this.desktopPluginSurfaceUrl : ''", 'this.desktopPluginSurfaceUrl'), /通用扩展页/],
      ['清单暂不可用时误关功能入口', pane => pane.replace("this.pluginCompatible ? this.desktopPluginSurfaceUrl : ''", "this.pluginCompatibleConfirmed ? this.desktopPluginSurfaceUrl : ''"), /通用扩展页/],
      ['旧点击才加载：onAppear 去掉空闲预热调度', (pane) => {
        const anchor = '        // R26-1：首帧之后空闲预热第三方原版设置面（仅当真实目录存在插件分区；延迟 900ms）。\n        this.schedulePluginSurfacePrewarm();\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '');
      }, /旧点击才加载|点击才加载/],
      ['旧点击才加载：预热调度改为空操作（不置 mounted）', (pane) => {
        const anchor = '      this.pluginPrewarmSuspended = false;\n      if (!this.pluginSurfaceMounted) { this.pluginSurfaceMounted = true; }\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '      this.pluginPrewarmSuspended = false;\n');
      }, /旧点击才加载|点击才加载/],
      ['旧无插件也预热：canPrewarm 去掉真实目录判定', (pane) => {
        const anchor = '    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }\n    if (this.pluginSectionRows().length === 0) { return false; }\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '    if (this.desktopPluginSurfaceUrl.length === 0) { return false; }\n');
      }, /旧无插件也预热|凭猜测/],
      ['旧关闭仍预热：onDisAppear 去掉取消预热', (pane) => {
        const anchor = '        // R26-1：关闭 / 离开设置即取消尚未到点的空闲预热（预热面随面板整棵树一起释放）。\n        this.cancelPluginSurfacePrewarm();\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '');
      }, /旧关闭仍预热|关闭仍预热/],
      ['旧隐藏仍预热：可见性变 false 不取消/不撤销', (pane) => {
        const anchor = '      this.domainPanelVisible = false;\n      // R26-1：面板隐藏即取消尚未到点的预热，并撤销尚未被用户选中的预热面（停止预热加载）。\n      this.cancelPluginSurfacePrewarm();\n      this.suspendUnusedPrewarmSurface();\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '      this.domainPanelVisible = false;\n');
      }, /旧隐藏仍预热|隐藏仍预热/],
      ['旧阻塞首帧：预热延迟改成 0ms（同帧挂载）', (pane) => {
        const anchor = 'const PLUGIN_SURFACE_PREWARM_DELAY_MS: number = 900;';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, 'const PLUGIN_SURFACE_PREWARM_DELAY_MS: number = 0;');
      }, /阻塞首帧|延迟窗口/],
      ['旧阻塞首帧：onAppear 同步置 pluginSurfaceMounted', (pane) => {
        const anchor = '        // R25-2：预检面推迟到首帧之后武装，错开首帧 / 正文 / 自举面同帧整页冷启。\n        this.scheduleDomainRegistryArm();';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor,
          '        // R25-2：预检面推迟到首帧之后武装，错开首帧 / 正文 / 自举面同帧整页冷启。\n        this.pluginSurfaceMounted = true;\n        this.scheduleDomainRegistryArm();');
      }, /旧阻塞首帧|阻塞首帧/],
      ['旧重载：常驻面挂载条件混入 pluginSectionActive（切原生即销毁）', (pane) => {
        const anchor = 'if (this.bodyReady && this.pluginSurfaceMounted) {';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, 'if (this.bodyReady && this.pluginSurfaceMounted && this.pluginSectionActive()) {');
      }, /旧重载|重载/],
      ['旧撤销影响已使用常驻面：suspend 去掉 visited 早退', (pane) => {
        const anchor = '  private suspendUnusedPrewarmSurface(): void {\n    if (!this.pluginSurfaceMounted) { return; }\n    if (this.pluginSurfaceVisited) { return; }\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '  private suspendUnusedPrewarmSurface(): void {\n    if (!this.pluginSurfaceMounted) { return; }\n');
      }, /常驻复用回退|隐藏仍预热/],
      ['旧目录清空仍预热：onCatalogChanged 去掉取消/撤销/重排', (pane) => {
        const anchor = '    // R26-1：真实目录清空时取消 / 撤销尚未使用的预热面；目录到达后按空闲窗口排队预热。\n    if (this.pluginSectionRows().length === 0) {\n      this.cancelPluginSurfacePrewarm();\n      this.suspendUnusedPrewarmSurface();\n    } else {\n      this.schedulePluginSurfacePrewarm();\n    }\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '');
      }, /目录清空仍预热|无插件也预热/],
      ['旧隐藏撤销失效：常驻面 builder 去掉 !pluginPrewarmSuspended 闸门', (pane) => {
        // R31-2：常驻面外层 if 内部新增了「插件接口 WebUI 支激活时卸载 C」互斥闸门，
        // Stack() 不再紧邻外层 if；按外层闸门行本身定位，仍把 !pluginPrewarmSuspended 变异为恒真。
        const anchor = '    if (!this.pluginPrewarmSuspended) {\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '    if (true) {\n');
      }, /旧隐藏仍预热|两个插件原版 surface/],
      ['两个插件原版 surface：新增第二个 pluginOriginalSection() 调用点', (pane) => {
        const anchor = '          if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor,
          '          if (this.bodyReady && this.pluginSurfaceMounted) {\n            this.pluginOriginalSection()\n          }\n          if (this.bodyReady && this.pluginPrewarmSuspended) {\n            this.pluginOriginalSection()\n          }');
      }, /两个插件原版 surface/],
      ['隐藏仍可聚焦：常驻面去掉 hiddenProbeSurface', (pane) => {
        const anchor = '        hiddenProbeSurface: !this.pluginOriginalSurfaceActive(),\n';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '');
      }, /隐藏预热面仍可聚焦|hiddenProbeSurface/],
      ['隐藏冻结 ArkWeb：常驻面加 .enabled(false)', (pane) => {
        const anchor = '.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None)';
        if (!pane.includes(anchor)) return undefined;
        return pane.replace(anchor, '.visibility(this.pluginOriginalSurfaceActive() ? Visibility.Visible : Visibility.None).enabled(false)');
      }, /隐藏冻结 ArkWeb|enabled/],
    ];
    let failed = 0;
    for (const [name, mutator, pattern, file] of mutations) {
      const mutated = mutateSource(texts, mutator, file);
      if (mutated === undefined) {
        failed++;
        console.error(`✗ self-test 变异锚点未命中：${name}`);
        continue;
      }
      const found = judge(mutated);
      if (!found.some((line) => pattern.test(line))) {
        failed++;
        console.error(`✗ self-test 未判红：${name}（实际：${found.join(' | ') || '无'}）`);
      }
    }
    if (failed > 0) process.exit(1);
    console.log(`PASS self-test（${mutations.length} 个旧实现 / 回退变异全部判红）`);
  }
}