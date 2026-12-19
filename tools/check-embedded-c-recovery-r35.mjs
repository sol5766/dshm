/**
 * R35-1：嵌入式插件设置恢复 reload / notice / STATE_UNAVAILABLE 重试，
 * 插件接口 WebUI 支恢复分区 chips + reload，同时保持 R33-4「无重复标题」与 R31-2 互斥。
 *
 * 标题栏重载用实际 ArkTS 方法回放，包含分区切换、停放和重复点击。
 * `--self-test` 逐条把旧实现 / 回退变体喂给同一判定，必须判红。
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
  pane: 'entry/src/main/ets/view/SettingsPane.ets',
  index: 'entry/src/main/ets/pages/IndexContent.ets',
};

const load = () => {
  const out = {};
  for (const [key, rel] of Object.entries(FILES)) {
    out[key] = readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  }
  return out;
};

const slice = (text, start, end) => {
  const a = text.indexOf(start);
  if (a < 0) return undefined;
  const b = text.indexOf(end, a + start.length);
  if (b < 0) return undefined;
  return text.slice(a, b);
};

const buttonShape = (text, fails, name, radius = 'Radius.M') => {
  if (!text.includes('type: ButtonType.Normal')) {
    fails.push(`[BUTTON] ${name}: Button must declare ButtonType.Normal`);
  }
  if (!text.includes('.borderRadius(' + radius + ')')) {
    fails.push(`[BUTTON] ${name}: Button must keep explicit radius ${radius}`);
  }
  if (!text.includes('.focusBox(desktopFocusBox())')) {
    fails.push(`[BUTTON] ${name}: Button must keep focusBox(desktopFocusBox())`);
  }
  if (!text.includes('.accessibilityText(')) {
    fails.push(`[BUTTON] ${name}: Button must keep accessibilityText`);
  }
};

function judge({ surface, pane, index }) {
  const fails = [];

  // ── Surface：恢复能力 ────────────────────────────────────────────────
  if (!surface.includes('@Prop embeddedRecoveryHost: boolean = false;')) {
    fails.push('[SURFACE] missing embeddedRecoveryHost prop');
  }
  if (!surface.includes("@Prop @Watch('reloadTokenChanged') reloadToken: number = 0;")) {
    fails.push('[RELOAD] missing reloadToken prop/watch');
  }
  const reloadWatch = slice(surface, 'private reloadTokenChanged(): void {', '\n  }');
  if (!reloadWatch || !reloadWatch.includes('if (!this.embeddedRecoveryHost) { return; }') ||
    !reloadWatch.includes('this.reload();')) {
    fails.push('[RELOAD] reloadTokenChanged must guard embeddedRecoveryHost and call reload()');
  }

  // R33-4 保留：嵌入壳仍不画 selectorRow（仅 2 处引用），其余宿主默认路径不变。
  const hostRefs = (surface.match(/embeddedSettingsHost/g) || []).length;
  if (hostRefs !== 2) {
    fails.push(`[CHROME] embeddedSettingsHost references must stay 2 (got ${hostRefs})`);
  }
  if (!surface.includes('if (!this.overlayMode() && !this.inlineMode() && !this.managerSlotMode() &&\n' +
    '        !this.embeddedSettingsHost) {\n        this.selectorRow()')) {
    fails.push('[CHROME] R33-4 selectorRow gating changed');
  }
  if (!surface.includes('private selectorRow()')) {
    fails.push('[CHROME] selectorRow builder removed');
  }
  if (surface.includes('.enabled(false)')) {
    fails.push('[CHROME] surface must not use enabled(false)');
  }
  const surfaceButtons = (surface.match(/^\s*(?:\}\s*)?Button\s*\(/gm) || []).length;
  if (surfaceButtons !== 9) {
    fails.push(`[BUTTON] surface Button count must remain 9 (got ${surfaceButtons})`);
  }

  // ── Surface：UNAVAILABLE 状态卡也要有重试 ────────────────────────────
  const overlay = slice(surface, 'private statusOverlay() {', '\n  /** 主区插件面板');
  const shellCard = slice(surface, 'private shellStateCard() {', '\n  private statusOverlay()');
  const retryCond = 'if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {';
  const retryButton = "Button($r('app.string.desktop_native_plugin_surface_retry')";
  if (!overlay || !overlay.includes(retryCond) || !overlay.includes(retryButton)) {
    fails.push('[RETRY] statusOverlay must offer retry for STATE_UNAVAILABLE and STATE_FAILED');
  }
  if (!shellCard || !shellCard.includes(retryCond) || !shellCard.includes(retryButton)) {
    fails.push('[RETRY] shellStateCard must offer retry for STATE_UNAVAILABLE and STATE_FAILED');
  }

  // ── Surface：notice 回执在嵌入壳内可见，选择失败写回执 ───────────────
  if (!surface.includes('if (this.embeddedRecoveryHost && this.notice.length > 0) {') ||
    !surface.includes('Text(this.notice)')) {
    fails.push('[NOTICE] embedded recovery host must render notice');
  }
  const preset = slice(surface, 'private applyPresetSection(): void {', '\n  private consumeInputTrigger');
  const noticeAssigns = preset ? (preset.match(
    /this\.notice = this\.text\(\$r\('app\.string\.desktop_native_plugin_surface_select_failed'\)\)/g) || []).length : 0;
  if (noticeAssigns < 2) {
    fails.push('[NOTICE] applyPresetSection must write select-failure notice on reject and catch');
  }

  // ── SettingsPane：标题栏 reload（不重复占用正文） ────
  if (!pane.includes("@State private pluginInterfaceSectionId: string = '';")) {
    fails.push('[WEBUI-SECTION] missing explicit WebUI section state');
  }
  if (!pane.includes('@State private pluginReloadToken: number = 0;')) {
    fails.push('[RELOAD] missing reload token state');
  }
  const original = slice(pane, 'private pluginOriginalSection() {', '\n  @Builder\n  private pluginInterfaceSection()');
  if (!original) {
    fails.push('[RELOAD] pluginOriginalSection builder missing');
  } else {
    if (original.includes('this.embeddedOriginalToolbar()')) {
      fails.push('[RELOAD] embedded C must not repeat the header reload');
    }
    if (!original.includes('embeddedRecoveryHost: true,')) {
      fails.push('[NOTICE] embedded C mount must opt into recovery notice host');
    }
    if (!original.includes('reloadToken: this.pluginReloadToken')) {
      fails.push('[RELOAD] embedded C mount must receive reloadToken');
    }
    if (!original.includes('if (!this.pluginPrewarmSuspended) {\n    Stack() {')) {
      fails.push('[CHROME] R26/R36 single-host mount anchor missing');
    }
    if (!original.includes('if (this.pluginInterfaceWebSurfaceActive()) {\n          this.pluginInterfaceSection()\n        }')) {
      fails.push('[CHROME] R36 shared C reuse anchor missing (interface WebUI chrome must render in same C column)');
    }
    if (!original.includes('presetSection: this.pluginOriginalPresetSection(),')) {
      fails.push('[WEBUI-SECTION] single C must receive pluginOriginalPresetSection()');
    }
    if (!original.includes('if (this.pluginCompatible) {') || !original.includes('DesktopNativePluginSurface({')) {
      fails.push('[ZERO] embedded C zero-third-party gate missing');
    }
    if (!original.includes('embeddedSettingsHost: true,')) {
      fails.push('[CHROME] embedded C must keep embeddedSettingsHost');
    }
    if (original.includes('.key(') || original.includes('.enabled(') ||
      original.includes('Visibility.Hidden') || original.includes('onSections')) {
      fails.push('[CHROME] embedded C builder must keep no .key()/.enabled()/Visibility.Hidden/onSections');
    }
    if (/if\s*\(\s*this\.(section|pluginSectionActive)/.test(original)) {
      fails.push('[CHROME] embedded C builder must not switch by section');
    }
    if (original.includes('this.selectorRow()')) {
      fails.push('[NO-TITLE] embedded C must not restore duplicate selectorRow chrome');
    }
  }

  const headerButton = slice(index, 'private settingsPluginReloadButton(', '\n  }') ?? '';
  const receive = slice(pane, 'private onPluginReloadRequest(): void {', '\n  }') ?? '';
  if (!index.includes("@Provide('desktopSettingsPluginReload') pluginReloadRequest: string = '';") ||
    !pane.includes("@Consume('desktopSettingsPluginReload') @Watch('onPluginReloadRequest') pluginReloadRequest: string;") ||
    !index.includes('desktopPluginSectionId(this.nav.settingsSection).length > 0) {\n              this.settingsPluginReloadButton(this.nav.settingsSection)') ||
    !headerButton.includes(".key('desktopSettingsEmbeddedPluginReload')") ||
    !headerButton.includes(".accessibilityText($r('app.string.desktop_native_plugin_surface_reload'))") ||
    !headerButton.includes('this.requestPluginReload(section);') ||
    !receive.includes('this.pluginReloadToken++')) {
    fails.push('[RELOAD] missing section-scoped header reload');
  }
  if (headerButton.includes('desktop_native_plugin_surface_title') || headerButton.includes('ForEach(')) {
    fails.push('[NO-TITLE] embedded header must not add duplicate title or chips');
  }
  buttonShape(headerButton, fails, 'header reload', 'Radius.S');

  // ── SettingsPane：插件接口 WebUI 支 chips + reload + 明确分区 ─────────
  const webBranchHolder = slice(pane, 'private pluginInterfaceSection() {', '\n  /**\n   * 插件分区');
  const webBranch = webBranchHolder ?
    slice(webBranchHolder, '} else if (this.pluginCompatible) {', '} else if (!this.nativePluginFieldsAvailable()) {') : undefined;
  if (!webBranch) {
    fails.push('[ZERO] WebUI branch zero-third-party gate missing');
  } else {
    if (!webBranch.includes('this.pluginInterfaceWebToolbar()')) {
      fails.push('[CHIPS] WebUI branch must render section chips + reload toolbar');
    }
    if (webBranch.includes('DesktopNativePluginSurface({')) {
      fails.push('[ZERO] WebUI branch must not mount a second surface (R36 single shared C)');
    }
    const presetFn = slice(pane, 'private pluginOriginalPresetSection(): string {', '\n  }');
    if (!presetFn || !presetFn.includes('if (this.pluginSectionActive()) { return this.pluginSectionIdOf(this.section); }') ||
      !presetFn.includes('if (this.pluginInterfaceSectionId.length === 0) { return DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION; }') ||
      !presetFn.includes('return this.pluginInterfaceSectionSelection();')) {
      fails.push('[WEBUI-SECTION] shared C preset helper must keep plugin id / first-section sentinel / explicit chip id');
    }
  }

  const webToolbar = slice(pane, 'private pluginInterfaceWebToolbar() {', '\n  /**\n   * 第三方原版设置分区');
  if (!webToolbar) {
    fails.push('[CHIPS] pluginInterfaceWebToolbar builder missing');
  } else {
    if (!webToolbar.includes('ForEach(this.pluginSectionRows()')) {
      fails.push('[CHIPS] WebUI toolbar must render third-party section chips');
    }
    if (!webToolbar.includes('this.pluginInterfaceSectionId = row.id')) {
      fails.push('[CHIPS] chip click must select explicit section id');
    }
    if (!webToolbar.includes("Button($r('app.string.desktop_native_plugin_surface_reload')") ||
      !webToolbar.includes('this.pluginReloadToken++')) {
      fails.push('[RELOAD] WebUI toolbar must keep manual reload');
    }
    if (webToolbar.includes('desktop_native_plugin_surface_title')) {
      fails.push('[NO-TITLE] WebUI toolbar must not restate the original plugin settings title');
    }
    buttonShape(webToolbar, fails, 'webui toolbar');
  }

  const selection = slice(pane, 'private pluginInterfaceSectionSelection(): string {', '\n  }');
  if (!selection || !selection.includes('rows[index].id === this.pluginInterfaceSectionId') ||
    !selection.includes('return rows[0].id;')) {
    fails.push('[WEBUI-SECTION] selection helper must honor explicit id and fall back to first section');
  }
  const switchable = slice(pane, 'private pluginInterfaceSectionSwitchable(): boolean {', '\n  }');
  if (!switchable || !switchable.includes('this.pluginSectionRows().length > 1')) {
    fails.push('[CHIPS] chips must appear when >=2 third-party sections exist');
  }

  // R36 既有约束：唯一常驻嵌入挂载点 / 零第三方 / 语义不变 / 不冻结。
  if ((pane.match(/embeddedSettingsHost: true,/g) || []).length !== 1 ||
    (pane.match(/DesktopNativePluginSurface\(\{/g) || []).length !== 1) {
    fails.push('[ZERO] SettingsPane must keep exactly 1 embedded mount site (shared C)');
  }
  const activeFn = slice(pane, 'private pluginSectionActive(): boolean {', '\n  }');
  if (!activeFn || !activeFn.includes('return this.pluginSectionIdOf(this.section).length > 0;')) {
    fails.push('[CHROME] pluginSectionActive semantics changed');
  }
  if (pane.includes("} else {\n        DesktopNativePluginSurface({")) {
    fails.push('[ZERO] WebUI surface must not mount without pluginCompatible gate');
  }

  return fails;
}

// Replay the real request and delivery methods, including a section switch between them.
function replayReload({ index, pane }) {
  const method = (source, name) => slice(source, 'private ' + name + '(', '\n  }') + '\n  }';
  const Reload = runInNewContext(stripTypeScriptTypes('(class Reload { ' +
    method(index, 'requestPluginReload') + '\n' + method(pane, 'onPluginReloadRequest') + ' })'),
    { StackPage: { MAIN: 'main' }, desktopPluginSectionId: id => id.startsWith('plugin-section:') ? id.slice(15) : '' });
  const host = new Reload();
  const first = 'plugin-section:provider:settings';
  Object.assign(host, {
    desktopSettingsVisible: true, stackPage: 'main', pluginReloadSerial: 0, pluginReloadToken: 0,
    nav: { settingsSection: first }, section: first, pluginCompatible: true,
    bodyReady: true, pluginSurfaceMounted: true, pluginSectionActive: () => host.section.startsWith('plugin-section:')
  });
  host.requestPluginReload(first);
  const sent = host.pluginReloadRequest;
  host.section = 'plugin-section:other';
  host.onPluginReloadRequest();
  assert.equal(host.pluginReloadToken, 0, 'late request after section switch');
  host.section = first;
  for (const guard of ['overlayDormant', 'pluginPrewarmSuspended', 'pluginCompatible', 'pluginSurfaceMounted', 'bodyReady']) {
    const previous = host[guard];
    host[guard] = !previous;
    host.onPluginReloadRequest();
    host[guard] = previous;
  }
  assert.equal(host.pluginReloadToken, 0, 'dormant or suspended host');
  host.onPluginReloadRequest();
  host.requestPluginReload(first);
  assert.notEqual(host.pluginReloadRequest, sent, 'repeated clicks must remain distinguishable');
  host.onPluginReloadRequest();
  assert.equal(host.pluginReloadToken, 2);
  host.desktopSettingsVisible = false;
  host.requestPluginReload(first);
  host.desktopSettingsVisible = true;
  host.nav.settingsSection = 'settings.general';
  host.requestPluginReload(first);
  host.requestPluginReload('settings.general');
  assert.equal(host.pluginReloadSerial, 2, 'stale callback or non-plugin section');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const texts = load();
  const fails = judge(texts);
  replayReload(texts);
  if (process.argv.includes('--self-test')) {
    const arms = [
      {
        name: '旧嵌入 C 无 reload',
        expect: /\[RELOAD\]/,
        mutate: (t) => ({ ...t, index: t.index.replace('this.settingsPluginReloadButton(this.nav.settingsSection)', '') }),
      },
      {
        name: '旧 UNAVAILABLE 无重试',
        expect: /\[RETRY\]/,
        mutate: (t) => ({
          ...t,
          surface: t.surface.replaceAll(
            'if (this.surfaceState === STATE_FAILED || this.surfaceState === STATE_UNAVAILABLE) {',
            'if (this.surfaceState === STATE_FAILED) {'),
        }),
      },
      {
        name: '旧 notice 丢',
        expect: /\[NOTICE\]/,
        mutate: (t) => ({
          ...t,
          surface: t.surface.replace('if (this.embeddedRecoveryHost && this.notice.length > 0) {', 'if (false) {'),
        }),
      },
      {
        name: '旧选择失败无回执',
        expect: /\[NOTICE\]/,
        mutate: (t) => ({
          ...t,
          surface: t.surface.replace(
            "this.notice = this.text($r('app.string.desktop_native_plugin_surface_select_failed'));", ''),
        }),
      },
      {
        name: '旧接口无 chips',
        expect: /\[(CHIPS|RELOAD)\]/,
        mutate: (t) => ({ ...t, pane: t.pane.replace('        this.pluginInterfaceWebToolbar()\n', '') }),
      },
      {
        name: '旧接口 presetSection 缺失/锁死',
        expect: /\[WEBUI-SECTION\]/,
        mutate: (t) => ({
          ...t,
          pane: t.pane.replace(
            'if (this.pluginInterfaceSectionId.length === 0) { return DESKTOP_PLUGIN_SETTINGS_FIRST_SECTION; }\n      return this.pluginInterfaceSectionSelection();\n',
            'return this.pluginInterfaceSectionSelection();\n'),
        }),
      },
      {
        name: '旧重复 title',
        expect: /\[NO-TITLE\]/,
        mutate: (t) => ({
          ...t,
          index: t.index.replace('private settingsPluginReloadButton(section: string) {',
            "private settingsPluginReloadButton(section: string) {\n      Text($r('app.string.desktop_native_plugin_surface_title'))"),
        }),
      },
      {
        name: '旧零第三方误挂',
        expect: /\[ZERO\]/,
        mutate: (t) => ({
          ...t,
          pane: t.pane.replace('      if (this.pluginCompatible) {\n      Column() {',
            '      if (true) {\n      Column() {'),
        }),
      },
      {
        name: '旧按钮形状',
        expect: /\[BUTTON\]/,
        mutate: (t) => ({
          ...t,
          index: t.index.replace(
            'private settingsPluginReloadButton(section: string) {\n    Button({ type: ButtonType.Normal,',
            'private settingsPluginReloadButton(section: string) {\n    Button({'),
        }),
      },
    ];
    let broken = 0;
    for (const arm of arms) {
      const next = arm.mutate({ ...texts });
      const changed = next.surface !== texts.surface || next.pane !== texts.pane || next.index !== texts.index;
      if (!changed) {
        broken++;
        console.error(`✗ self-test 变异锚点未命中：${arm.name}`);
        continue;
      }
      const got = judge(next);
      if (!got.some((line) => arm.expect.test(line))) {
        broken++;
        console.error(`✗ self-test 未判红：${arm.name}（得到：${got.join(' | ') || '无'}）`);
      }
    }
    if (broken > 0) process.exit(1);
    if (fails.length > 0) {
      for (const line of fails) console.error(line);
      process.exit(1);
    }
    console.log(`PASS self-test（${arms.length} 个旧实现 / 回退变体全部判红）`);
    process.exit(0);
  }
  if (fails.length > 0) {
    for (const line of fails) console.error(line);
    console.error(`FAIL R35-1 嵌入式设置恢复门禁：${fails.length} 条失败`);
    process.exit(1);
  }
  console.log('PASS R35-1/R36 嵌入式设置恢复（reload / notice / UNAVAILABLE 重试 + 唯一常驻 C 共享接口 WebUI 标题 + 分区 chips / 首分区哨兵 / 无重复标题）');
}