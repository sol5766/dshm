#!/usr/bin/env node
/**
 * 门禁 R20-B（2026-12-18 设置写入播报 + 隐藏预检 WebView 轮询）：
 *
 * 1. view/SettingsPane.ets 写入回执 `writeNote`（成功 / 冲突 / 被拒）：
 *    WebUI 对应字段回执为 role="alert"；原生用项目既有
 *    `announceForAccessibilityNotInterrupt` + `textAnnouncedForAccessibility` 单次播报。
 *    只在回执变化且当前分区真正显示时播报（与两处渲染条件一致），同一条回执不重复播报。
 *    保留文案 / focus / 读屏顺序 / 布局（两处 Text(this.writeNote) 与 key 不变）。
 *
 * 2. desktop/DesktopSettingsDomainSlot.ets 隐藏注册表预检 WebView：
 *    注册表 READY（预检完成）、失败、销毁后停止 1Hz 轮询与定时器，卸载不再需要的
 *    WebView；保留加载 / 失败重试 / 状态语义与解析去重；隐藏面不暴露给读屏 / Tab。
 *
 * 用法：node tools/check-settings-announce-r20.mjs [--self-test]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

  // 1. SettingsPane 写入回执播报
  {
    const src = (t[FILES.settings] ?? '').replace(/\r\n/g, '\n');
    need(src.includes("import { accessibility } from '@kit.AccessibilityKit';"),
      '✗ settings：缺少 AccessibilityKit 导入（无法发送读屏播报事件）');
    need(src.includes("@Prop @Watch('onWriteNoteChanged') writeNote: string = '';"),
      '✗ settings：writeNote 缺少 changed 监听（旧无播报）');
    need(src.includes("private lastAnnouncedWrite: string = '';"),
      '✗ settings：缺少写入回执去重 token 字段');

    const visible = slice(src, 'private writeNoteVisible(): boolean {', ['private onWriteNoteChanged(): void {']);
    need(visible !== undefined, '✗ settings：缺少 writeNoteVisible() 可见性判定');
    if (visible !== undefined) {
      need(visible.includes('this.writeNote.length > 0') &&
        visible.includes('this.writeDomain.length === 0 || this.writeDomain === this.section'),
        '✗ settings：writeNoteVisible 必须与渲染条件一致（回执非空且域匹配当前分区）');
    }

    const handler = slice(src, 'private onWriteNoteChanged(): void {',
      ['\n  private onDomainIconVisible(']);
    need(handler !== undefined, '✗ settings：缺少 onWriteNoteChanged() 播报处理');
    if (handler !== undefined) {
      need(handler.includes('this.writeNoteVisible()'),
        '✗ settings：播报前未按可见性（当前分区）过滤');
      need(handler.includes("const token: string = this.section + '\\u0000' + text;") &&
        handler.includes('if (token === this.lastAnnouncedWrite) { return; }') &&
        handler.includes('this.lastAnnouncedWrite = token;'),
        '✗ settings：缺少同一条回执去重（避免重复播报）');
      need(handler.includes('this.lastAnnouncedWrite = \'\';'),
        '✗ settings：回执清空 / 不可见时未重置去重状态');
      need(handler.includes("new accessibility.EventInfo('announceForAccessibilityNotInterrupt',") &&
        handler.includes('event.textAnnouncedForAccessibility = text;') &&
        handler.includes('accessibility.sendAccessibilityEvent(event).catch('),
        '✗ settings：写入回执未用 announceForAccessibilityNotInterrupt 单次播报');
      need(!handler.includes("'announceForAccessibility',"),
        '✗ settings：写入回执不应使用打断式 announceForAccessibility');
      need(handler.includes('context === undefined') && handler.includes('try {'),
        '✗ settings：播报缺少上下文 / 异常兜底');
    }

    need((src.match(/if \(this\.writeNote\.length > 0 && \(this\.writeDomain\.length === 0 \|\| this\.writeDomain === this\.section\)\) \{/g) || []).length >= 2,
      '✗ settings：写入回执两处渲染条件被改动（需保持文案/布局/域过滤）');
    need((src.match(/Text\(this\.writeNote\)/g) || []).length >= 2,
      '✗ settings：写入回执 Text 渲染被删除或改写');
    need(src.includes(".key('desktopPluginFieldWriteNote')"),
      '✗ settings：插件字段页写入回执 key 丢失');
  }

  // 2. DesktopSettingsDomainRegistry 隐藏预检 WebView
  {
    const src = (t[FILES.domain] ?? '').replace(/\r\n/g, '\n');
    const start = src.indexOf('export struct DesktopSettingsDomainRegistry ');
    const registry = start >= 0 ? src.slice(start) : '';
    need(start >= 0, '✗ domain：找不到 DesktopSettingsDomainRegistry');

    const mounted = slice(registry, 'private webMounted(): boolean {', ['private startScripts()']);
    need(mounted !== undefined, '✗ domain：找不到注册表 webMounted()');
    if (mounted !== undefined) {
      need(mounted.includes('this.hostUrl().length > 0 && this.registryState === STATE_LOADING'),
        '✗ domain：预检 WebView 仅应在加载期挂载（READY/失败后卸载）');
      need(!mounted.includes('STATE_FAILED'),
        '✗ domain：旧挂载条件（!== STATE_FAILED）会常驻隐藏 WebView');
    }

    const poll = slice(registry, 'private async poll(): Promise<void> {', ['/** 注册表预检宿主']);
    need(poll !== undefined, '✗ domain：找不到注册表 poll()');
    if (poll !== undefined) {
      const readyAt = poll.indexOf('this.report(snapshot.slots);');
      const stopAt = poll.indexOf('this.stopPollTimer();', readyAt >= 0 ? readyAt : 0);
      need(readyAt >= 0, '✗ domain：poll() 缺少注册表上报 report(snapshot.slots)');
      need(stopAt > readyAt,
        '✗ domain：READY 后未停止 1Hz 轮询（旧轮询会在面板挂载期间持续唤醒）');
      need(poll.includes('this.acceptedRaw = raw.length <= 262144 ? raw : \'\';'),
        '✗ domain：注册表同值复用 acceptedRaw 语义回退');
      need(poll.includes('if (snapshot.error.length > 0) {') && poll.includes('this.fail();'),
        '✗ domain：注册表 error 失败语义回退');
      need(poll.includes('this.registryState !== STATE_READY && Date.now() > this.pollDeadline'),
        '✗ domain：注册表超时失败语义回退');
      const afterStop = poll.slice(stopAt);
      need(afterStop.includes('this.controllerAttached = false;'),
        '✗ domain：READY 后未解除预检 WebView 挂载（controllerAttached）');
    }

    const stopPoll = slice(registry, 'private stopPolling(): void {', ['private report(']);
    need(stopPoll !== undefined, '✗ domain：找不到注册表 stopPolling()');
    if (stopPoll !== undefined) {
      need(stopPoll.includes('this.stopPollTimer();') && stopPoll.includes('this.clearLoadTimer();'),
        '✗ domain：stopPolling 必须清理轮询定时器与加载定时器');
    }
    need(registry.includes('private stopPollTimer(): void {') &&
      /clearInterval\(this\.pollTimer\);\s*this\.pollTimer = -1;/.test(registry),
      '✗ domain：缺少停止轮询定时器（clearInterval）实现');
    const load = slice(registry, 'private loadSurface(): void {', ['private acceptDocument(']);
    need(load !== undefined, '✗ domain：找不到注册表 loadSurface()');
    if (load !== undefined) {
      need(load.includes('this.clearLoadTimer();') && load.includes('this.loadTimer = setTimeout((): void => {') &&
        load.includes('this.loadTimer = -1;'),
        '✗ domain：加载 setTimeout 未被跟踪 / 清理');
    }

    const failFn = slice(registry, 'private fail(): void {', ['private startPolling(): void {']);
    need(failFn !== undefined && failFn.includes('this.stopPolling();') &&
      failFn.includes('this.registryState = STATE_FAILED;') &&
      failFn.includes('this.registryState === STATE_READY'),
      '✗ domain：失败路径必须停止轮询、保持 FAILED 语义且不覆盖已 READY 的注册表');
    need(/\.onPageEnd\(\(event: OnPageEndEvent\): void => \{[\s\S]*?this\.registryState !== STATE_LOADING[\s\S]*?this\.startPolling\(\);/.test(registry),
      '✗ domain：onPageEnd 仅在 LOADING 时启动轮询（READY/失败后不得重启）');
    const launch = slice(registry, 'private onLaunchChanged(): void {', ['aboutToDisappear(): void {']);
    need(launch !== undefined && launch.includes('this.stopPolling();') &&
      launch.includes('this.registryState = this.hostUrl().length > 0 ? STATE_LOADING : STATE_FAILED;'),
      '✗ domain：启动链接变化时的停止 / 重试（LOADING）语义回退');
    need(registry.includes('parseDomainRegistrySnapshot(raw)'),
      '✗ domain：注册表白名单解析 parseDomainRegistrySnapshot 丢失');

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
  }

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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const problems = judge(texts);
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('PASS settings-announce-r20（设置写入回执单次播报；隐藏预检 WebView READY/失败/销毁后停轮询并卸载且不暴露读屏/Tab）');

  if (process.argv.includes('--self-test')) {
    const mutations = [
      ['旧无播报：writeNote 去掉 @Watch', FILES.settings,
        "@Prop @Watch('onWriteNoteChanged') writeNote: string = '';",
        "@Prop writeNote: string = '';", /@Watch|无播报/],
      ['旧无播报：去掉 announce 事件调用', FILES.settings,
        "const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',\n        context.applicationInfo.name, 'common');",
        'return;', /announceForAccessibilityNotInterrupt/],
      ['播报改回打断式 announce', FILES.settings,
        "new accessibility.EventInfo('announceForAccessibilityNotInterrupt',",
        "new accessibility.EventInfo('announceForAccessibility',", /打断|announceForAccessibilityNotInterrupt/],
      ['丢失去重（重复播报）', FILES.settings,
        'if (token === this.lastAnnouncedWrite) { return; }', '', /去重/],
      ['播报不按当前分区可见性过滤', FILES.settings,
        `return this.writeNote.length > 0 &&
      (this.writeDomain.length === 0 || this.writeDomain === this.section);`,
        'return this.writeNote.length > 0;', /可见性|writeNoteVisible/],
      ['旧轮询：预检 WebView 常驻挂载（!== FAILED）', FILES.domain,
        'return this.hostUrl().length > 0 && this.registryState === STATE_LOADING;',
        'return this.hostUrl().length > 0 && this.registryState !== STATE_FAILED;', /仅应在加载期|旧挂载/],
      ['旧轮询：READY 后不停 stopPollTimer', FILES.domain,
        `this.report(snapshot.slots);
    // 注册表已 READY（预检完成）：停止 1Hz 轮询并卸载预检 WebView，避免面板常开时持续唤醒。
    this.stopPollTimer();
    this.controllerAttached = false;`,
        'this.report(snapshot.slots);', /READY|轮询/],
      ['旧轮询：stopPolling 不清理加载定时器', FILES.domain,
        `this.stopPollTimer();
    this.clearLoadTimer();`, 'this.stopPollTimer();', /清理轮询定时器与加载定时器/],
      ['旧挂载：预检 WebView 去掉 focusable(false)', FILES.domain,
        `      .focusable(false)
      .accessibilityLevel('no-hide-descendants')
  }

  build() {`,
        `      .accessibilityLevel('no-hide-descendants')
  }

  build() {`, /禁用焦点|Tab/],
      ['旧挂载：隐藏容器去掉 focusable(false)', FILES.domain,
        `    .hitTestBehavior(HitTestMode.None)
    .focusable(false)
    .accessibilityLevel('no-hide-descendants')`,
        `    .hitTestBehavior(HitTestMode.None)
    .accessibilityLevel('no-hide-descendants')`, /禁用命中 \/ 焦点/],
    ];
    let bad = 0;
    for (const [name, file, from, to, expect] of mutations) {
      const next = mutate(texts, file, from, to);
      if (next === undefined) {
        console.log(`  FAIL 自检变异未命中：${name}`);
        bad++;
        continue;
      }
      const hit = judge(next);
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