#!/usr/bin/env node
/**
 * 门禁 R24-2（隐藏 Web 焦点 / 读屏隔离：PluginCatalogBootstrap 1vp 与整壳被动槽）：
 *
 * 1. `DesktopWorkspace.ets`：
 *    · `PluginCatalogBootstrap` 的 1×1 透明自举 ArkWeb 向 surface 传 `hiddenProbeSurface: true`，
 *      包装 Stack 保留 `opacity(0) / hitTestBehavior(None) / accessibilityLevel('no-hide-descendants')`
 *      并补 `.focusable(false).tabIndex(-1)`；真实回调（onSections / onSidebarSlots /
 *      onSidebarPanelSlots / onForgeReview）保留，加载 / 回调链路不变。
 *    · `ShellSlotProjectionLayer` 七个 pointer-passive 整壳槽（宿主 hitTestBehavior(None)）
 *      包装层加 `.focusable(false).tabIndex(-1).accessibilityLevel('no-hide-descendants')`；
 *      shell-bottom / shell-leading 两个真实交互槽保持 `HitTestMode.Transparent` 且不加 focusable(false)。
 * 2. `DesktopNativePluginSurface.ets`：
 *    · 新增 `@Prop hiddenProbeSurface: boolean = false`，webHitTest / webAccessible / webFocusable
 *      对 hiddenProbeSurface 恒关（None / false / false），pageWeb 落 `.tabIndex(this.webFocusable() ? 0 : -1)`。
 *    · 七个 pointer-passive 整壳槽模式在 webHitTest / webAccessible / webFocusable 恒关；
 *      shell-leading / shell-bottom（shellBarMode）分支保持可聚焦 / 可读屏 / 按 shellControls 接命中。
 *    · `surfaceWebEnabled()` 不因 hiddenProbeSurface / 被动槽而返回 false（enabled(false) 会冻结 ArkWeb
 *      文档加载与脚本执行，必须保留真实加载 / 轮询 / 回调）。
 *    · 保留 R23 门控 / 心跳 / 卸载锚点（POLL_IDLE_MS=4000、POLL_STABLE_ROUNDS=3、managerSlotProbe /
 *      managerSlotReloadPending、probeOnly-empty 回调）。
 *
 * 新门禁不登记 gates.yml；用法：node tools/check-plugin-hidden-web-r24.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  workspace: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
  surface: 'entry/src/main/ets/desktop/DesktopNativePluginSurface.ets',
};

const PASSIVE_MODES = [
  'SHELL_QUOTA_NOTICE', 'ROOT_SLOT', 'WORKSPACE_PICKER_DIRECTORY_FLOW', 'WORKSPACE_TOAST',
  'CONTEXT_MENU_BUTTON', 'WORKSPACE_PICKER', 'WORKSPACE_TOAST_CONTENT',
];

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

/** 纯判定：t = { workspace, surface }（可传变异文本）。 */
export function judge(t) {
  const problems = [];
  const need = (cond, msg) => { if (!cond) problems.push(msg); };
  const workspace = (t.workspace ?? '').replace(/\r\n/g, '\n');
  const surface = (t.surface ?? '').replace(/\r\n/g, '\n');
  need(workspace.length > 0, '✗ 缺少 DesktopWorkspace.ets');
  need(surface.length > 0, '✗ 缺少 DesktopNativePluginSurface.ets');

  // ── 1. PluginCatalogBootstrap 1vp 自举 ArkWeb 不占 Tab / 读屏 ───────────────
  {
    const bootstrap = slice(workspace, 'private PluginCatalogBootstrap() {',
      ['  /**\n   * 整壳槽位注册聚合探针']);
    need(bootstrap !== undefined, '✗ workspace：找不到 PluginCatalogBootstrap()');
    if (bootstrap !== undefined) {
      need(bootstrap.includes('hiddenProbeSurface: true,'),
        '✗ workspace：自举面未向 DesktopNativePluginSurface 传 hiddenProbeSurface: true（旧 1vp Web 可聚焦）');
      for (const hook of ['onSections:', 'acceptBootstrapPluginSections(rows)',
        'onSidebarSlots:', 'acceptSidebarSlots(ids)', 'onSidebarPanelSlots:', 'onForgeReview:']) {
        need(bootstrap.includes(hook),
          `✗ workspace：自举面真实回调锚点回退 ${hook}`);
      }
      need(bootstrap.includes(".opacity(0).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')"),
        '✗ workspace：自举面包装丢失 opacity(0)/hitTest None/no-hide-descendants');
      need(bootstrap.includes('.focusable(false).tabIndex(-1)'),
        '✗ workspace：自举面包装缺少 .focusable(false).tabIndex(-1)');
    }
    need(workspace.includes('if (this.pluginCatalogBootstrapNeeded()) {\n        this.PluginCatalogBootstrap()\n      }'),
      '✗ workspace：自举面挂载条件 / 调用回退');
  }

  // ── 2. DesktopNativePluginSurface：hiddenProbeSurface 与被动槽恒关焦点 / 读屏 / 命中 ──
  {
    need(surface.includes('@Prop hiddenProbeSurface: boolean = false;'),
      '✗ surface：缺少 @Prop hiddenProbeSurface: boolean = false');

    const hit = slice(surface, 'private webHitTest(): HitTestMode {', ['private webAccessible(): boolean {']);
    need(hit !== undefined, '✗ surface：找不到 webHitTest()');
    if (hit !== undefined) {
      need(hit.includes('if (this.hiddenProbeSurface) { return HitTestMode.None; }'),
        '✗ surface：webHitTest 未对 hiddenProbeSurface 恒关命中');
      const passive = slice(hit, '// R24：隐藏探针面 / pointer-passive 整壳槽不接命中',
        ['if (this.managerSlotMode())']);
      need(passive !== undefined && passive.includes('return HitTestMode.None;'),
        '✗ surface：webHitTest 未对 pointer-passive 整壳槽恒关命中');
      if (passive !== undefined) {
        for (const mode of PASSIVE_MODES) {
          need(passive.includes(`this.mode === DESKTOP_NATIVE_PLUGIN_MODE_${mode}`),
            `✗ surface：webHitTest pointer-passive 分支缺少 ${mode}`);
        }
      }
      need(hit.includes('if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0 ? HitTestMode.Default : HitTestMode.None; }'),
        '✗ surface：webHitTest 真实交互壳（shellBarMode）分支回退');
    }

    const accessible = slice(surface, 'private webAccessible(): boolean {',
      ['/**\n   * ArkWeb 是否允许被键盘聚焦']);
    need(accessible !== undefined, '✗ surface：找不到 webAccessible()');
    if (accessible !== undefined) {
      need(accessible.includes('if (this.hiddenProbeSurface) { return false; }'),
        '✗ surface：webAccessible 未对 hiddenProbeSurface 恒关读屏');
      need(accessible.includes('if (this.shellBarPaused) { return false; }'),
        '✗ surface：webAccessible 丢失 shellBarPaused 守卫');
      const passive = slice(accessible, '// R24：pointer-passive 整壳槽不进读屏',
        ['if (this.managerSlotMode())']);
      need(passive !== undefined && passive.includes('return false;'),
        '✗ surface：webAccessible 未对 pointer-passive 整壳槽恒关读屏（旧实现 bodyReady 即暴露）');
      if (passive !== undefined) {
        for (const mode of PASSIVE_MODES) {
          need(passive.includes(`this.mode === DESKTOP_NATIVE_PLUGIN_MODE_${mode}`),
            `✗ surface：webAccessible pointer-passive 分支缺少 ${mode}`);
        }
      }
      need(accessible.includes('if (this.shellSlotMode()) { return this.bodyReady; }'),
        '✗ surface：webAccessible 丢失 shellSlotMode 分支（既有契约）');
    }

    const focusable = slice(surface, 'private webFocusable(): boolean {',
      ['private focusInputOverlayPageOnPress(): void {']);
    need(focusable !== undefined, '✗ surface：找不到 webFocusable()');
    if (focusable !== undefined) {
      need(focusable.includes('if (this.hiddenProbeSurface) { return false; }'),
        '✗ surface：webFocusable 未对 hiddenProbeSurface 恒关（旧 1vp 自举面落入默认 return true）');
      need(focusable.includes('if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0; }'),
        '✗ surface：webFocusable 真实交互壳（shellBarMode）分支回退（leading/bottom 应仍可聚焦）');
      const passive = slice(focusable, '// R24：pointer-passive 整壳槽不进入键盘焦点',
        ['if (this.managerSlotMode())']);
      need(passive !== undefined && passive.includes('return false;'),
        '✗ surface：webFocusable 未对 pointer-passive 整壳槽恒关（旧实现 bodyReady 即 true）');
      if (passive !== undefined) {
        for (const mode of PASSIVE_MODES) {
          need(passive.includes(`this.mode === DESKTOP_NATIVE_PLUGIN_MODE_${mode}`),
            `✗ surface：webFocusable pointer-passive 分支缺少 ${mode}`);
        }
      }
      need(focusable.includes('if (this.shellSlotMode()) { return this.bodyReady; }'),
        '✗ surface：webFocusable 丢失 shellSlotMode 分支（既有契约）');
      need(focusable.includes('if (this.managerSlotMode()) { return !this.managerSlotProbe && this.bodyReady && this.managerSlotHeight > 0; }'),
        '✗ surface：webFocusable 丢失 R20 probeOnly 排除锚点');
    }

    const web = slice(surface, 'private pageWeb() {', ['private menuIcon(key: string)']);
    need(web !== undefined, '✗ surface：找不到 pageWeb()');
    if (web !== undefined) {
      need(web.includes('.enabled(this.surfaceWebEnabled())'),
        '✗ surface：pageWeb 丢失 .enabled(this.surfaceWebEnabled())');
      need(web.includes('.focusable(this.webFocusable())'),
        '✗ surface：pageWeb 丢失 .focusable(this.webFocusable())');
      need(web.includes('.tabIndex(this.webFocusable() ? 0 : -1)'),
        '✗ surface：pageWeb 缺少 .tabIndex(this.webFocusable() ? 0 : -1)（隐藏 Web 仍可进 Tab 序）');
      need(web.includes(".accessibilityLevel(this.webAccessible() ? 'auto' : 'no-hide-descendants')"),
        '✗ surface：pageWeb 丢失 accessibilityLevel 门控');
    }

    const enabled = slice(surface, 'private surfaceWebEnabled(): boolean {', ['/** 槽位请求变化']);
    need(enabled !== undefined, '✗ surface：找不到 surfaceWebEnabled()');
    if (enabled !== undefined) {
      need(enabled.includes('return !(this.rowProjectionMode() || this.managerSlotMode()) || this.surfaceState !== STATE_FAILED;'),
        '✗ surface：surfaceWebEnabled 既有判定回退');
      for (const token of ['hiddenProbeSurface', 'SHELL_QUOTA_NOTICE', 'WORKSPACE_TOAST_CONTENT']) {
        need(!enabled.includes(token),
          `✗ surface：surfaceWebEnabled 不得因 ${token} 返回 false（enabled(false) 会冻结加载 / 脚本）`);
      }
    }

    // R23 保留项：心跳降频 / 探针排除 / 空探针卸载回调
    need(surface.includes('const POLL_IDLE_MS: number = 4000;'), '✗ surface：R23-2 POLL_IDLE_MS=4000 回退');
    need(surface.includes('const POLL_STABLE_ROUNDS: number = 3;'), '✗ surface：R23-2 POLL_STABLE_ROUNDS=3 回退');
    need(surface.includes('private managerSlotReloadPending: boolean = false;'),
      '✗ surface：R22-3/R23 managerSlotReloadPending 回退');
    need(surface.includes("if (this.managerSlotProbe && reason === 'plugin-manager-slot-empty' &&"),
      '✗ surface：R23-13 probeOnly-empty 回调锚点回退');
  }

  // ── 3. ShellSlotProjectionLayer 被动槽包装层不聚焦 / 不读屏；交互槽保持 Transparent ──
  {
    const layer = slice(workspace, 'private ShellSlotProjectionLayer() {', ['\n  build() {']);
    need(layer !== undefined, '✗ workspace：找不到 ShellSlotProjectionLayer()');
    if (layer !== undefined) {
      for (const mode of PASSIVE_MODES) {
        const marker = `mode: DESKTOP_NATIVE_PLUGIN_MODE_${mode},`;
        const idx = layer.indexOf(marker);
        need(idx >= 0, `✗ workspace：ShellSlotProjectionLayer 缺少被动槽挂载 ${mode}`);
        if (idx < 0) continue;
        const next = layer.indexOf('if (this.shellSlotRegistered(', idx + marker.length);
        const seg = layer.slice(idx, next < 0 ? layer.length : next);
        need(seg.includes('.hitTestBehavior(HitTestMode.None)'),
          `✗ workspace：${mode} 被动槽宿主包装丢失 HitTestMode.None`);
        need(seg.includes('.focusable(false)') && seg.includes('.tabIndex(-1)'),
          `✗ workspace：${mode} 被动槽包装缺少 focusable(false)/tabIndex(-1)`);
        need(seg.includes(".accessibilityLevel('no-hide-descendants')"),
          `✗ workspace：${mode} 被动槽包装缺少 accessibilityLevel('no-hide-descendants')`);
      }
      const bottomIdx = layer.indexOf('mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM,');
      need(bottomIdx >= 0, '✗ workspace：ShellSlotProjectionLayer 缺少 shell-bottom 挂载');
      if (bottomIdx >= 0) {
        const next = layer.indexOf('if (this.shellSlotRegistered(', bottomIdx);
        const seg = layer.slice(bottomIdx, next < 0 ? layer.length : next);
        need(seg.includes('HitTestMode.Transparent'),
          '✗ workspace：shell-bottom 交互槽丢失 HitTestMode.Transparent');
        need(!seg.includes('.focusable(false)'),
          '✗ workspace：shell-bottom 真实交互槽不得被包装层 focusable(false) 禁用');
      }
    }
    const leadingIdx = workspace.indexOf('mode: DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING,');
    need(leadingIdx >= 0, '✗ workspace：缺少 shell-leading 挂载');
    if (leadingIdx >= 0) {
      const seg = workspace.slice(leadingIdx, leadingIdx + 420);
      need(seg.includes('HitTestMode.Transparent'),
        '✗ workspace：shell-leading 交互槽丢失 HitTestMode.Transparent');
      need(!seg.includes('.focusable(false)'),
        '✗ workspace：shell-leading 真实交互槽不得被包装层 focusable(false) 禁用');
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
    const clone = () => ({ workspace: files.workspace, surface: files.surface });
    const expectFail = (name, mutate) => {
      mutationCount++;
      const mutated = clone();
      const before = mutated.workspace + '\n' + mutated.surface;
      mutate(mutated);
      if (mutated.workspace + '\n' + mutated.surface === before) {
        failures.push(`${name}（变异锚点未命中）`);
        console.log(`  FAIL  变异体未生效：${name}`);
        return;
      }
      const found = judge(mutated);
      if (found.length === 0) {
        failures.push(name);
        console.log(`  FAIL  变异体未判红：${name}`);
      } else {
        console.log(`  ok    判红：${name} → ${found[0]}`);
      }
    };
    const rep = (obj, key, from, to) => { obj[key] = obj[key].split(from).join(to); };

    const passiveFocusBlock = [
      '    // R24：pointer-passive 整壳槽不进入键盘焦点（与宿主 hitTestBehavior(None) 语义一致）；',
      '    // shell-leading / shell-bottom 在上面 shellBar 分支保持可聚焦。',
      '    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {',
      '      return false;',
      '    }',
      '',
    ].join('\n');
    const passiveAccessibleBlock = [
      '    // R24：pointer-passive 整壳槽不进读屏；真实交互槽（shell-leading / shell-bottom）仍走 shellBar 分支。',
      '    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {',
      '      return false;',
      '    }',
      '',
    ].join('\n');
    const passiveHitBlock = [
      '    if (this.mode === DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER ||',
      '      this.mode === DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT) {',
      '      return HitTestMode.None;',
      '    }',
      '',
    ].join('\n');

    // 旧 1vp 自举面：未传 hiddenProbeSurface / 包装未 focusable / webFocusable 默认 true / 未加 tabIndex
    expectFail('旧 1vp：PluginCatalogBootstrap 未传 hiddenProbeSurface',
      (s) => rep(s, 'workspace', 'shareOriginalWebStorage: true, hiddenProbeSurface: true,',
        'shareOriginalWebStorage: true,'));
    expectFail('旧 1vp：自举面包装缺 focusable(false)/tabIndex(-1)',
      (s) => rep(s, 'workspace',
        ".opacity(0).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')\n" +
        '    // R24：1vp 自举 ArkWeb 永不占 Tab 序（内部 Web 另由 hiddenProbeSurface 落 focusable(false)/tabIndex(-1)）。\n' +
        '    .focusable(false).tabIndex(-1)',
        ".opacity(0).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')"));
    expectFail('旧 1vp：webFocusable 落入默认 return true',
      (s) => rep(s, 'surface',
        '    if (this.hiddenProbeSurface) { return false; }\n' +
        '    if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0; }',
        '    if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0; }'));
    expectFail('旧 1vp：webAccessible 未隐藏探针读屏',
      (s) => rep(s, 'surface',
        '    if (this.hiddenProbeSurface) { return false; }\n    if (this.shellBarPaused) { return false; }',
        '    if (this.shellBarPaused) { return false; }'));
    expectFail('旧 1vp：pageWeb 未设 tabIndex(-1)',
      (s) => rep(s, 'surface',
        '      .focusable(this.webFocusable())\n      .tabIndex(this.webFocusable() ? 0 : -1)',
        '      .focusable(this.webFocusable())'));

    // 旧 passive 槽：webFocusable / webAccessible / webHitTest 仍按 bodyReady 打开
    expectFail('旧 passive：webFocusable 就绪后可聚焦',
      (s) => rep(s, 'surface', passiveFocusBlock, ''));
    expectFail('旧 passive：webAccessible 就绪后可读屏',
      (s) => rep(s, 'surface', passiveAccessibleBlock, ''));
    expectFail('旧 passive：webHitTest 就绪后接管命中',
      (s) => rep(s, 'surface', passiveHitBlock, ''));
    expectFail('旧 passive：宿主包装层未 focusable(false)/tabIndex(-1)',
      (s) => rep(s, 'workspace',
        '.position({ x: Math.max(0, (this.workbenchWidth - 420) / 2), y: 40 })\n' +
        '            .hitTestBehavior(HitTestMode.None).focusable(false).tabIndex(-1)\n' +
        "            .accessibilityLevel('no-hide-descendants')",
        '.position({ x: Math.max(0, (this.workbenchWidth - 420) / 2), y: 40 })\n' +
        "            .hitTestBehavior(HitTestMode.None)\n            .accessibilityLevel('no-hide-descendants')"));

    // 加载 / 交互 / 既有 R23 回归
    expectFail('错误加载回归：隐藏/被动面 enabled(false) 冻结加载',
      (s) => rep(s, 'surface',
        'return !(this.rowProjectionMode() || this.managerSlotMode()) || this.surfaceState !== STATE_FAILED;',
        'return !(this.rowProjectionMode() || this.managerSlotMode() || this.hiddenProbeSurface) || this.surfaceState !== STATE_FAILED;'));
    expectFail('交互槽回归：shell-leading/bottom 被误关焦点',
      (s) => rep(s, 'surface',
        'if (this.shellBarMode()) { return !this.shellBarPaused && this.bodyReady && this.shellControls.length > 0; }',
        'if (this.shellBarMode()) { return false; }'));
    expectFail('R23-2 心跳回归：POLL_IDLE_MS 被改回 900',
      (s) => rep(s, 'surface', 'const POLL_IDLE_MS: number = 4000;', 'const POLL_IDLE_MS: number = 900;'));

    if (failures.length > 0) {
      console.error(`❌ 自检失败（${failures.length} 项）：`);
      for (const item of failures) console.error('  - ' + item);
      process.exit(1);
    }
    console.log(`✅ 自检通过（${mutationCount} 个变异体全部判红）`);
    return;
  }

  if (errors.length > 0) {
    console.error(`❌ check-plugin-hidden-web-r24：${errors.length} 项不合规`);
    for (const item of errors) console.error('  - ' + item);
    process.exit(1);
  }
  console.log('✅ PASS plugin-hidden-web-r24（1vp 自举 Web 与 pointer-passive 整壳槽不占 Tab / 读屏 / 命中，交互槽与加载链路保留）');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}