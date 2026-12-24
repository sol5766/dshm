#!/usr/bin/env node
/**
 * 门禁 R22-1（2026-12-18 设置预检一次性再探测，R20-B 回归修复）：
 *
 * 背景：R20-B 在注册表预检 READY 后停止 1Hz 轮询并卸载隐藏预检 WebView，节电生效；
 * 但设置页打开期间启停 / 升级插件导致宿主注册表变化后没有任何刷新通道（永久失明）。
 *
 * 本门禁要求：
 * 1. desktop/DesktopSettingsDomainSlot.ets（DesktopSettingsDomainRegistry）
 *    · 提供 `refreshToken` / `active` 两个 @Prop @Watch 信号；
 *    · 收到信号只做「一次性再探测」：换控制器 / 递增代数 / 回到 LOADING 重挂 1vp 预检面，
 *      不恢复常驻 1Hz；READY 后仍 stopPollTimer() + controllerAttached = false 卸载；
 *    · 隐藏 / 非活动（active=false）时暂停加载中的探测并停定时器；恢复可见再探测；
 *    · 再探测失败保留上次已确认注册表（confirmedRows），不把已上屏槽位清空；
 *    · 保留加载 / 失败 / 解析去重 / 隐藏面不进 Tab 与读屏（R20-B 修复不回退）。
 * 2. view/SettingsPane.ets
 *    · 在插件清单、分区清单、第三方目录、当前分区变化，以及重新 onAppear / 可见性恢复时
 *      递增 `domainRefreshToken`（同一帧多项变化用短定时器合并）；
 *    · 把 `refreshToken` 与 `active`（面板可见性）传给 DesktopSettingsDomainRegistry；
 *    · 组件销毁清理合并定时器；保留 R20-B 写入回执单次播报与 1vp 隐藏挂载点。
 *
 * 用法：node tools/check-settings-precheck-r22.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  settings: 'entry/src/main/ets/view/SettingsPane.ets',
  domain: 'entry/src/main/ets/desktop/DesktopSettingsDomainSlot.ets',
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

export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };

  // ── 1. DesktopSettingsDomainRegistry ──
  {
    const src = (t[FILES.domain] ?? '').replace(/\r\n/g, '\n');
    const start = src.indexOf('export struct DesktopSettingsDomainRegistry ');
    const registry = start >= 0 ? src.slice(start) : '';
    need(start >= 0, '✗ domain：找不到 DesktopSettingsDomainRegistry');
    if (start < 0) return problems;

    need(registry.includes("@Prop @Watch('onRefreshRequested') refreshToken: number = 0;"),
      '✗ domain：缺少 refreshToken 刷新信号（旧实现只加载一次后永不刷新）');
    need(registry.includes("@Prop @Watch('onActiveChanged') active: boolean = true;"),
      '✗ domain：缺少 active 可见性/活动信号（隐藏时不暂停探测）');
    need(registry.includes('private confirmedRows: DesktopSettingsDomainRegistration[] | undefined = undefined;'),
      '✗ domain：缺少 confirmedRows（再探测失败无法保留已确认注册表）');

    const mounted = slice(registry, 'private webMounted(): boolean {', ['private startScripts()']);
    need(mounted !== undefined, '✗ domain：找不到注册表 webMounted()');
    if (mounted !== undefined) {
      need(mounted.includes('this.hostUrl().length > 0 && this.registryState === STATE_LOADING'),
        '✗ domain：预检 WebView 仅应在加载期挂载（READY/失败后卸载）');
      need(!mounted.includes('STATE_FAILED'),
        '✗ domain：旧挂载条件会常驻隐藏 WebView');
    }

    const onRefresh = slice(registry, 'private onRefreshRequested(): void {', ['/** 可见性变化']);
    need(onRefresh !== undefined, '✗ domain：缺少 onRefreshRequested()');
    if (onRefresh !== undefined) {
      need(onRefresh.includes('this.refreshProbe();'),
        '✗ domain：刷新信号未触发一次性再探测 refreshProbe()（只加载一次后永不刷新）');
    }

    const refresh = slice(registry, 'private refreshProbe(): void {', ['/** 隐藏 / 非活动']);
    need(refresh !== undefined, '✗ domain：缺少 refreshProbe()');
    if (refresh !== undefined) {
      need(refresh.includes('if (!this.alive || this.hostUrl().length === 0) { return; }'),
        '✗ domain：refreshProbe 缺少卸载/空链接守卫');
      need(refresh.includes('if (this.registryState === STATE_LOADING) { return; }'),
        '✗ domain：refreshProbe 未忽略进行中的加载');
      need(refresh.includes('this.targetEpoch++;'),
        '✗ domain：refreshProbe 未递增 targetEpoch（预检面不会按新文档重挂）');
      need(refresh.includes('this.controller = new webview.WebviewController();'),
        '✗ domain：refreshProbe 未换控制器（旧文档回调仍可能串状态）');
      need(refresh.includes('this.stopPolling();'),
        '✗ domain：refreshProbe 未清理旧轮询 / 加载定时器');
      need(refresh.includes('this.documentReady = false;'),
        '✗ domain：refreshProbe 未复位 documentReady');
      need(refresh.includes('this.controllerAttached = false;'),
        '✗ domain：refreshProbe 未解除旧预检面挂载');
      need(refresh.includes('this.registryState = STATE_LOADING;'),
        '✗ domain：refreshProbe 未回到 LOADING（预检面不会重挂）');
      need(!refresh.includes('setInterval'),
        '✗ domain：refreshProbe 不得恢复常驻定时轮询（应仅在 onPageEnd 后短暂轮询）');
    }

    const onActive = slice(registry, 'private onActiveChanged(): void {', ['/** 触发一次一次性再探测']);
    need(onActive !== undefined, '✗ domain：缺少 onActiveChanged()');
    if (onActive !== undefined) {
      need(onActive.includes('if (!this.active) {') && onActive.includes('this.suspendProbe();'),
        '✗ domain：隐藏 / 非活动时未暂停加载中的探测');
      need(onActive.includes('this.refreshProbe();'),
        '✗ domain：可见性恢复后未补一次再探测');
    }

    const suspend = slice(registry, 'private suspendProbe(): void {', ['private fail(): void {']);
    need(suspend !== undefined, '✗ domain：缺少 suspendProbe()');
    if (suspend !== undefined) {
      need(suspend.includes('if (this.registryState !== STATE_LOADING) { return; }'),
        '✗ domain：suspendProbe 只应作用于加载中状态');
      need(suspend.includes('this.stopPolling();'),
        '✗ domain：隐藏 / 非活动时未停止轮询定时器');
      need(suspend.includes('this.controllerAttached = false;'),
        '✗ domain：隐藏 / 非活动时未卸载预检 WebView');
      need(suspend.includes('this.registryState = this.confirmedRows !== undefined ? STATE_READY : STATE_FAILED;'),
        '✗ domain：suspendProbe 未保留已确认注册表状态');
    }

    const failFn = slice(registry, 'private fail(): void {', ['private startPolling(): void {']);
    need(failFn !== undefined, '✗ domain：找不到注册表 fail()');
    if (failFn !== undefined) {
      need(failFn.includes('this.stopPolling();') && failFn.includes('this.registryState === STATE_READY') &&
        failFn.includes('this.registryState = STATE_FAILED;') && failFn.includes('this.report(empty);'),
        '✗ domain：初始加载失败语义回退（停轮询 / 不上报空表）');
      need(failFn.includes('if (this.confirmedRows !== undefined) {') &&
        failFn.includes('this.registryState = STATE_READY;') &&
        failFn.includes('this.controllerAttached = false;'),
        '✗ domain：再探测失败会清空已确认注册表（应保留 confirmedRows 并回到 READY）');
    }

    const poll = slice(registry, 'private async poll(): Promise<void> {', ['/** 注册表预检宿主']);
    need(poll !== undefined, '✗ domain：找不到注册表 poll()');
    if (poll !== undefined) {
      const readyAt = poll.indexOf('this.report(snapshot.slots);');
      need(readyAt >= 0, '✗ domain：poll() 缺少注册表上报 report(snapshot.slots)');
      const stopAt = readyAt >= 0 ? poll.indexOf('this.stopPollTimer();', readyAt) : -1;
      const detachAt = stopAt >= 0 ? poll.indexOf('this.controllerAttached = false;', stopAt) : -1;
      need(stopAt > readyAt,
        '✗ domain：READY 后未停止 1Hz 轮询（回到常驻 1Hz 的旧实现）');
      need(detachAt > stopAt,
        '✗ domain：READY 后未解除预检 WebView 挂载（旧实现常驻隐藏 WebView）');
      need(poll.includes('this.acceptedRaw = raw.length <= 262144 ? raw : \'\';'),
        '✗ domain：注册表同值复用 acceptedRaw 语义回退');
      need(poll.includes('this.confirmedRows = snapshot.slots;'),
        '✗ domain：成功探测未记录 confirmedRows');
      need(poll.includes('if (snapshot.error.length > 0) {') && poll.includes('this.fail();'),
        '✗ domain：注册表 error 失败语义回退');
      need(poll.includes('this.registryState !== STATE_READY && Date.now() > this.pollDeadline'),
        '✗ domain：注册表超时失败语义回退');
      need(poll.includes('if (this.registryState === STATE_READY && raw === this.acceptedRaw) {') &&
        poll.includes('this.stopPollTimer();'),
        '✗ domain：READY 同值快速返回时的停轮询语义回退');
    }

    need(registry.includes('private stopPollTimer(): void {') &&
      /clearInterval\(this\.pollTimer\);\s*this\.pollTimer = -1;/.test(registry),
      '✗ domain：缺少停止轮询定时器（clearInterval）实现');
    const stopPoll = slice(registry, 'private stopPolling(): void {', ['private report(']);
    need(stopPoll !== undefined && stopPoll.includes('this.stopPollTimer();') &&
      stopPoll.includes('this.clearLoadTimer();'),
      '✗ domain：stopPolling 必须清理轮询定时器与加载定时器');
    const launch = slice(registry, 'private onLaunchChanged(): void {', ['aboutToDisappear(): void {']);
    need(launch !== undefined && launch.includes('this.stopPolling();') &&
      launch.includes('this.registryState = this.hostUrl().length > 0 ? STATE_LOADING : STATE_FAILED;'),
      '✗ domain：启动链接变化时的停止 / 重试（LOADING）语义回退');
    need(/\.onPageEnd\(\(event: OnPageEndEvent\): void => \{[\s\S]*?this\.registryState !== STATE_LOADING[\s\S]*?this\.startPolling\(\);/.test(registry),
      '✗ domain：onPageEnd 仅在 LOADING 时启动轮询（READY/失败后不得重启）');
    const startCalls = (registry.match(/this\.startPolling\(\)/g) ?? []).length;
    need(startCalls === 1,
      '✗ domain：startPolling() 只应在 onPageEnd 后启动一次（不得在刷新路径恢复常驻轮询）');

    const web = slice(registry, 'private pageWeb(surface: string) {', ['build() {']);
    need(web !== undefined, '✗ domain：找不到注册表 pageWeb()');
    if (web !== undefined) {
      need(web.includes('.focusable(false)'),
        '✗ domain：预检 WebView 未禁用焦点（仍可被 Tab 停靠）');
      need(web.includes(".accessibilityLevel('no-hide-descendants')"),
        '✗ domain：预检 WebView 未对读屏隐藏');
    }
    const build = registry.slice(registry.indexOf('build() {'));
    need(/build\s*\(\)\s*\{\s*Column\s*\(\s*\)\s*\{\s*if\s*\(this\.webMounted\(\)\)/.test(build),
      '✗ domain：注册表 build 应按 webMounted() 条件卸载预检 WebView');
    need(build.includes('.hitTestBehavior(HitTestMode.None)') && build.includes('.focusable(false)') &&
      build.includes(".accessibilityLevel('no-hide-descendants')"),
      '✗ domain：隐藏预检容器需保持禁用命中 / 焦点 / 读屏子树');
    need(registry.includes('parseDomainRegistrySnapshot(raw)'),
      '✗ domain：注册表白名单解析 parseDomainRegistrySnapshot 丢失');
  }

  // ── 2. SettingsPane 刷新信号与接线 ──
  {
    const src = (t[FILES.settings] ?? '').replace(/\r\n/g, '\n');
    need(src.includes('const DOMAIN_REFRESH_DEBOUNCE_MS: number = 120;'),
      '✗ settings：缺少信号合并窗口常量');
    need(src.includes("@Prop @Watch('onPluginsChanged') plugins: PluginItem[] = [];"),
      '✗ settings：插件清单缺少 changed 监听（宿主注册表变化无触发）');
    need(src.includes("@Prop @Watch('onSectionChanged') section: string = 'settings.general';"),
      '✗ settings：当前分区缺少 changed 监听（分区激活无触发）');
    need(src.includes("@Prop @Watch('onSectionListChanged') sections: PanelDescriptor[] = [];"),
      '✗ settings：分区清单缺少 changed 监听（第三方分区增删无触发）');
    need(src.includes("@StorageProp('dshPluginSettingsSections') @Watch('onCatalogChanged') private pluginSectionsJson: string = '[]';"),
      '✗ settings：第三方分区目录 AppStorage 镜像被改动');
    need(src.includes('@State private domainRefreshToken: number = 0;'),
      '✗ settings：缺少 domainRefreshToken 再探测信号状态');
    need(src.includes('@State private domainPanelVisible: boolean = true;'),
      '✗ settings：缺少 domainPanelVisible 可见性状态');

    const requestFn = slice(src, 'private requestDomainRefresh(): void {', ['private cancelDomainRefresh(): void {']);
    need(requestFn !== undefined, '✗ settings：缺少 requestDomainRefresh()');
    if (requestFn !== undefined) {
      need(requestFn.includes('setTimeout((): void => {') && requestFn.includes('this.domainRefreshTimer = -1;') &&
        requestFn.includes('this.domainRefreshToken++;'),
        '✗ settings：刷新请求未用短定时器合并并递增 domainRefreshToken');
      need(requestFn.includes('DOMAIN_REFRESH_DEBOUNCE_MS'),
        '✗ settings：刷新请求未使用合并窗口');
    }
    const cancelFn = slice(src, 'private cancelDomainRefresh(): void {', ['/** 宿主插件清单']);
    need(cancelFn !== undefined && cancelFn.includes('clearTimeout(this.domainRefreshTimer);') &&
      cancelFn.includes('this.domainRefreshTimer = -1;'),
      '✗ settings：缺少合并定时器清理 cancelDomainRefresh()');

    const pluginsFn = slice(src, 'private onPluginsChanged(): void {', ['/** 可用分区清单变化']);
    need(pluginsFn !== undefined && pluginsFn.includes('this.domainPluginsSignatureOf()') &&
      pluginsFn.includes('this.requestDomainRefresh();'),
      '✗ settings：插件清单变化未触发一次性再探测');
    const sectionsFn = slice(src, 'private onSectionListChanged(): void {', ['/** 切换设置分区']);
    need(sectionsFn !== undefined && sectionsFn.includes('this.domainSectionListSignatureOf()') &&
      sectionsFn.includes('this.requestDomainRefresh();'),
      '✗ settings：分区清单变化未触发一次性再探测');
    const sectionFn = slice(src, 'private onSectionChanged(): void {', ['/** 可见性变化']);
    need(sectionFn !== undefined && sectionFn.includes('this.requestDomainRefresh();'),
      '✗ settings：切换分区未触发一次性再探测');

    const visibilityFn = slice(src, 'private onDomainPanelVisibility(visible: boolean): void {', ['/** 刷新信号']);
    need(visibilityFn !== undefined, '✗ settings：缺少 onDomainPanelVisibility()');
    if (visibilityFn !== undefined) {
      need(visibilityFn.includes('this.domainPanelEverVisible = true;') &&
        visibilityFn.includes('this.domainPanelVisible = true;') &&
        visibilityFn.includes('this.domainPanelVisible = false;'),
        '✗ settings：可见性变化未维护 domainPanelVisible');
      need(visibilityFn.includes('if (!this.domainPanelVisible) { this.domainPanelVisible = true; }'),
        '✗ settings：恢复可见未翻转 domainPanelVisible（不会触发 active 变化）');
    }

    const catalogFn = slice(src, 'private onCatalogChanged(): void {', ['/**\n   * 预设名单的回执文案']);
    need(catalogFn !== undefined && catalogFn.includes('this.requestDomainRefresh();'),
      '✗ settings：第三方分区目录变化未触发一次性再探测');
    need(catalogFn !== undefined &&
      catalogFn.includes('const rows: PluginSectionRow[] = this.pluginSectionRows();\n    if (rows.length === 0) { return; }') &&
      catalogFn.includes("this.onSelectSection('settings.native-plugin-interfaces');"),
      '✗ settings：分区目录消失回退逻辑被改动');

    const registryBuilder = slice(src, 'private settingsDomainRegistry() {', ['private domainChromeRowVisible(): boolean {']);
    need(registryBuilder !== undefined, '✗ settings：缺少 settingsDomainRegistry()');
    if (registryBuilder !== undefined) {
      need(registryBuilder.includes('refreshToken: this.domainRefreshToken,'),
        '✗ settings：预检面未接 refreshToken（设置页无法触发再探测）');
      need(registryBuilder.includes('active: this.domainPanelVisible,'),
        '✗ settings：预检面未接 active（隐藏时不能暂停）');
      need(registryBuilder.includes('.width(1)') && registryBuilder.includes('.height(1)') &&
        registryBuilder.includes('.position({ x: 0, y: 0 })') &&
        registryBuilder.includes('.hitTestBehavior(HitTestMode.None)') &&
        registryBuilder.includes(".accessibilityLevel('no-hide-descendants')"),
        '✗ settings：1vp 隐藏预检挂载点（命中/读屏隐藏）回退');
    }

    const buildCall = slice(src, 'build() {', ['@Builder\n  private options()']);
    need(buildCall !== undefined, '✗ settings：找不到 build()');
    if (buildCall !== undefined) {
      need(buildCall.includes('.onVisibleAreaChange([0.0, 1.0]') &&
        buildCall.includes('this.onDomainPanelVisibility(isVisible)'),
        '✗ settings：设置面板未监听可见性恢复（隐藏/复显无生命周期刷新）');
      need(buildCall.includes('if (this.domainPaneAppeared) { this.requestDomainRefresh(); }') &&
        buildCall.includes('else { this.domainPaneAppeared = true; }'),
        '✗ settings：重新 onAppear 未触发一次性再探测');
      need(buildCall.includes('this.cancelDomainRefresh();'),
        '✗ settings：onDisAppear 未清理合并定时器');
    }
    need(src.includes('aboutToDisappear(): void {\n    this.cancelDomainRefresh();\n  }'),
      '✗ settings：销毁时未清理合并定时器（隐藏后仍可能触发刷新）');
    need(src.includes('aboutToAppear(): void {\n    this.domainPluginsSignature = this.domainPluginsSignatureOf();\n    this.domainSectionListSignature = this.domainSectionListSignatureOf();\n  }'),
      '✗ settings：缺少 aboutToAppear 签名初始化');
    need(src.includes("@Prop @Watch('onWriteNoteChanged') writeNote: string = '';") &&
      src.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
      src.includes('private lastAnnouncedWrite: string = \'\';'),
      '✗ settings：R20-B 写入回执单次播报回退');
  }

  return problems;
}

/** 运行时行为：在隔离沙箱里实例化 DesktopSettingsDomainRegistry，驱动 READY→刷新→隐藏→恢复→失败。 */
async function checkRegistryRuntime(src) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const source = (src ?? '').replace(/\r\n/g, '\n');
  const start = source.indexOf('export struct DesktopSettingsDomainRegistry ');
  const end = source.indexOf('\n  @Builder', start);
  if (start < 0 || end <= start) {
    return ['✗ domain 运行时：找不到 DesktopSettingsDomainRegistry 主体'];
  }
  const consts = (source.slice(0, start).match(/^const\s+[A-Za-z_$][\w$]*\s*(?::[^=\n]+)?=\s*[^;\n]+;/gm) ?? []).join('\n');
  const body = source.slice(start, end).replace('export struct', 'class')
    .replace(/@(State|Prop|Watch\('[^']+'\))\s+/g, '');
  let host;
  let raw = '';
  let controllerSerial = 0;
  try {
    const script = stripTypeScriptTypes(consts + '\n' + body + '\n}\nnew DesktopSettingsDomainRegistry()');
    const sandbox = {
      Date,
      webview: {
        WebviewController: class {
          constructor() { controllerSerial++; this.serial = controllerSerial; }
          runJavaScript() { return Promise.resolve(raw); }
        }
      },
      parseDomainRegistrySnapshot: (text) => {
        try { return JSON.parse(text); } catch (_) { return undefined; }
      },
      parseDomainSnapshot: () => undefined,
      setTimeout: () => -1,
      clearTimeout: () => {},
      clearInterval: () => {},
      setInterval: () => -1,
    };
    host = runInNewContext(script, sandbox);
  } catch (error) {
    return ['✗ domain 运行时：无法实例化 DesktopSettingsDomainRegistry：' + error.message];
  }
  if (!host || typeof host !== 'object') {
    return ['✗ domain 运行时：沙箱未返回注册表实例'];
  }
  const events = [];
  host.launchUrl = 'https://unit.invalid/';
  host.alive = true;
  host.pollTimer = -1;
  host.loadTimer = -1;
  host.onRegistrations = (rows) => events.push(rows.length === 0 ? 'empty' : rows[0].count + ':' + rows[0].keys.join(','));

  // 首轮：LOADING → READY 后停轮询并卸载预检面（无 idle 定时器）。
  raw = JSON.stringify({ ready: true, error: '', slots: [{ slot: 'settings.header', count: 1, keys: ['a'] }] });
  host.documentReady = true;
  host.pollDeadline = Date.now() + 60000;
  await host.poll();
  need(host.registryState === 'ready', '✗ domain 运行时：首轮 poll 未进入 READY');
  need(host.controllerAttached === false, '✗ domain 运行时：READY 后未卸载预检面（controllerAttached 仍为 true）');
  need(host.pollTimer === -1, '✗ domain 运行时：READY 后仍保留轮询定时器（旧常驻 1Hz）');
  need(events.length === 1 && events[0] === '1:a', '✗ domain 运行时：首轮未上报注册表');

  // 刷新信号：一次性再探测回到 LOADING，换控制器，且不立即启动定时器。
  const before = host.controller;
  host.refreshToken = 1;
  host.onRefreshRequested();
  need(host.registryState === 'loading', '✗ domain 运行时：刷新信号未把状态拉回 LOADING（只加载一次后永不刷新）');
  need(host.documentReady === false, '✗ domain 运行时：刷新未复位 documentReady');
  need(host.controllerAttached === false, '✗ domain 运行时：刷新未解除旧预检面挂载');
  need(host.controller !== before, '✗ domain 运行时：刷新未换 WebviewController');
  need(host.pollTimer === -1, '✗ domain 运行时：刷新路径创建了常驻轮询定时器');
  need(host.webMounted === undefined || typeof host.webMounted === 'function', '✗ domain 运行时：webMounted 缺失');

  // 刷新中途隐藏：暂停探测并保留已确认状态。
  host.active = false;
  host.onActiveChanged();
  need(host.registryState === 'ready', '✗ domain 运行时：隐藏时未保留已确认注册表（应回到 READY）');
  need(host.controllerAttached === false && host.pollTimer === -1,
    '✗ domain 运行时：隐藏后仍保留预检面/定时器');

  // 恢复可见：再次一次性探测，读到新注册表并上报。
  host.active = true;
  host.onActiveChanged();
  need(host.registryState === 'loading', '✗ domain 运行时：可见性恢复未触发再探测');
  host.documentReady = true;
  host.pollDeadline = Date.now() + 60000;
  raw = JSON.stringify({ ready: true, error: '', slots: [{ slot: 'settings.header', count: 2, keys: ['a', 'b'] }] });
  await host.poll();
  need(host.registryState === 'ready' && host.controllerAttached === false && host.pollTimer === -1,
    '✗ domain 运行时：再探测 READY 后未停轮询/卸载预检面');
  need(events.length === 2 && events[1] === '2:a,b',
    '✗ domain 运行时：再探测未上报新注册表（插件启停后设置页仍失明）');

  // 再探测失败：保留已确认注册表，不上报空表。
  host.refreshToken = 2;
  host.onRefreshRequested();
  host.documentReady = true;
  host.pollDeadline = Date.now() + 60000;
  raw = JSON.stringify({ ready: true, error: 'boom', slots: [] });
  await host.poll();
  need(host.registryState === 'ready', '✗ domain 运行时：再探测失败应回到 READY 并保留已确认注册表');
  need(host.controllerAttached === false && host.pollTimer === -1,
    '✗ domain 运行时：再探测失败后仍保留预检面/定时器');
  need(events.length === 2, '✗ domain 运行时：再探测失败不应清空已上屏槽位（上报了空表）');

  // 同值复用：再次探测同值不重复上报（解析去重保留）。
  host.refreshToken = 3;
  host.onRefreshRequested();
  host.documentReady = true;
  host.pollDeadline = Date.now() + 60000;
  raw = JSON.stringify({ ready: true, error: '', slots: [{ slot: 'settings.header', count: 2, keys: ['a', 'b'] }] });
  await host.poll();
  need(host.registryState === 'ready' && host.controllerAttached === false && host.pollTimer === -1,
    '✗ domain 运行时：同值再探测后未停轮询/卸载');
  need(events.length === 2, '✗ domain 运行时：同值再探测重复上报（lastJson 去重回退）');
  return problems;
}

function load() {
  const out = {};
  for (const rel of Object.values(FILES)) {
    out[rel] = readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
}

function mutate(texts, file, from, to) {
  const next = { ...texts };
  if (!next[file].includes(from)) return undefined;
  next[file] = next[file].split(from).join(to);
  return next;
}

async function judgeAll(texts) {
  const staticProblems = judge(texts);
  let runtimeProblems = [];
  try {
    runtimeProblems = await checkRegistryRuntime(texts[FILES.domain]);
  } catch (error) {
    runtimeProblems = ['✗ domain 运行时：执行异常：' + (error && error.message ? error.message : String(error))];
  }
  return [...staticProblems, ...runtimeProblems];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = await judgeAll(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS settings-precheck-r22（预检 READY 后仍停轮询/卸载；插件/分区/目录/激活/可见性变化触发一次性再探测，隐藏时暂停，失败保留已确认注册表）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧实现：只加载一次后永不刷新（去掉 refreshToken 监听）', FILES.domain,
        "@Prop @Watch('onRefreshRequested') refreshToken: number = 0;",
        "@Prop refreshToken: number = 0;", /refreshToken/],
      ['旧实现：刷新信号不触发再探测（onRefreshRequested 空实现）', FILES.domain,
        `private onRefreshRequested(): void {
    this.refreshProbe();
  }`,
        `private onRefreshRequested(): void {
  }`, /永不刷新|refreshProbe/],
      ['刷新不重挂预检面（refreshProbe 不回到 LOADING）', FILES.domain,
        '    this.registryState = STATE_LOADING;\n  }\n\n  /** 隐藏 / 非活动',
        '  }\n\n  /** 隐藏 / 非活动', /LOADING|运行时/],
      ['刷新不换控制器/代数（旧文档可串状态）', FILES.domain,
        '    this.revision++;\n    this.targetEpoch++;\n    this.controller = new webview.WebviewController();\n    this.stopPolling();\n    this.documentReady = false;\n    this.documentEpoch++;\n    this.controllerAttached = false;\n    this.registryState = STATE_LOADING;',
        '    this.stopPolling();\n    this.documentReady = false;\n    this.documentEpoch++;\n    this.controllerAttached = false;\n    this.registryState = STATE_LOADING;', /targetEpoch|控制器|运行时/],
      ['刷新不清理旧轮询定时器', FILES.domain,
        '    this.controller = new webview.WebviewController();\n    this.stopPolling();\n    this.documentReady = false;\n    this.documentEpoch++;\n    this.controllerAttached = false;\n    this.registryState = STATE_LOADING;',
        '    this.controller = new webview.WebviewController();\n    this.documentReady = false;\n    this.documentEpoch++;\n    this.controllerAttached = false;\n    this.registryState = STATE_LOADING;', /stopPolling|旧轮询|清理/],
      ['旧实现：READY 后不停 1Hz 轮询（常驻轮询）', FILES.domain,
        `    this.report(snapshot.slots);
    // 注册表已 READY（预检完成）：停止 1Hz 轮询并卸载预检 WebView，避免面板常开时持续唤醒。
    this.stopPollTimer();
    this.controllerAttached = false;`,
        '    this.report(snapshot.slots);', /1Hz|轮询|卸载|运行时/],
      ['旧实现：READY 后不卸载隐藏预检 WebView', FILES.domain,
        `    this.stopPollTimer();
    this.controllerAttached = false;
  }`,
        `    this.stopPollTimer();
  }`, /卸载|解除|controllerAttached|运行时/],
      ['再探测失败清空已确认注册表', FILES.domain,
        `    if (this.confirmedRows !== undefined) {
      // 一次性再探测失败：保留上次已确认的注册表并回到 READY（预检面卸载），
      // 等下一次刷新信号再试，不能把已上屏的设置槽清空。
      this.registryState = STATE_READY;
      this.controllerAttached = false;
      return;
    }`,
        '', /confirmedRows|清空|运行时/],
      ['隐藏/非活动时不暂停探测', FILES.domain,
        `    if (this.registryState !== STATE_LOADING) { return; }
    this.revision++;
    this.stopPolling();`,
        `    if (this.registryState !== STATE_LOADING) { return; }
    this.revision++;`, /停止轮询|定时器|暂停/],
      ['设置页未把 refreshToken 传给预检面', FILES.settings,
        '          refreshToken: this.domainRefreshToken,\n          active: this.domainPanelVisible,\n',
        '', /refreshToken/],
      ['设置页未监听插件清单变化', FILES.settings,
        "@Prop @Watch('onPluginsChanged') plugins: PluginItem[] = [];",
        "@Prop plugins: PluginItem[] = [];", /插件清单/],
      ['设置页未监听分区清单变化', FILES.settings,
        "@Prop @Watch('onSectionListChanged') sections: PanelDescriptor[] = [];",
        "@Prop sections: PanelDescriptor[] = [];", /分区清单/],
      ['设置页切换分区不触发再探测', FILES.settings,
        `  private onSectionChanged(): void {
    this.requestDomainRefresh();
  }`,
        `  private onSectionChanged(): void {
  }`, /切换分区/],
      ['设置页目录变化不触发再探测', FILES.settings,
        `    // 第三方分区目录变化往往伴随插件启停 / 升级：先请求一次合并后的再探测。
    this.requestDomainRefresh();
    this.pruneHoveredNav();
    const id: string = this.pluginSectionIdOf(this.section);`,
        `    this.pruneHoveredNav();
    const id: string = this.pluginSectionIdOf(this.section);`, /目录变化/],
      ['设置页未监听可见性恢复', FILES.settings,
        `      .onVisibleAreaChange([0.0, 1.0], (isVisible: boolean, _ratio: number): void => {
        this.onDomainPanelVisibility(isVisible);
      })`,
        '', /可见性/],
      ['设置页重新 onAppear 不刷新', FILES.settings,
        `        if (this.domainPaneAppeared) { this.requestDomainRefresh(); }
        else { this.domainPaneAppeared = true; }`,
        '', /onAppear/],
      ['设置页销毁不清理合并定时器', FILES.settings,
        `  aboutToDisappear(): void {
    this.cancelDomainRefresh();
  }`,
        `  aboutToDisappear(): void {
  }`, /销毁/],
      ['设置页合并定时器不递增 token', FILES.settings,
        '      this.domainRefreshToken++;',
        '', /token/i],
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = await judgeAll(next);
      if (hit.length === 0 || !hit.some((p) => expect.test(p))) {
        console.log(`  FAIL 自检未判红：${name}（${hit.join('；') || '无问题'}）`);
        bad++;
      } else {
        console.log(`  ok   ${name}`);
      }
    }
    if (bad > 0) {
      console.error(`✗ 自检失败：${bad} / ${mutations.length}`);
      process.exit(1);
    }
    console.log(`自检通过（${mutations.length} 个变异体全部判红）`);
  }
}