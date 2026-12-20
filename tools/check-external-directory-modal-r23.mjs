#!/usr/bin/env node
/**
 * R23-17 门禁：DesktopExternalDirectory 桌面模态的焦点/读屏隔离（P2）。
 *
 * 旧缺陷（R22 审计）：
 *   - 外部目录模态是唯一直挂 DesktopWorkspace 顶层 Stack 的桌面模态，打开时底层工作台
 *     既没有 enabled(false)/no-hide-descendants，也没有焦点陷阱；
 *   - 加载中的 ArkWeb 仍可被 Tab/读屏命中；
 *   - 关闭后焦点不回到打开它的入口按钮。
 *
 * 本门禁只读受检源码并断言 R23-17 修复契约；`--self-test` 逐条注入回归变异臂必须判红。
 * 不登记 gates.yml（由 lead 收口）。
 */
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = 'entry/src/main/ets/pages/DesktopWorkspace.ets';
const SCRIPT = 'entry/src/main/ets/desktop/DesktopExternalDirectoryScript.ets';
const EXTERNAL = 'entry/src/main/ets/desktop/DesktopExternalDirectory.ets';

function read(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) throw new Error(`缺少受检文件：${rel}`);
  return readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

function load() {
  return { workspace: read(WORKSPACE), external: read(EXTERNAL), script: read(SCRIPT) };
}

// Replays the actual document-start script against an isolated page with no network or real paths.
// The role/class selectors match Modal.tsx, WorkspaceBrowser.tsx and DirectoryBrowser.tsx in rc.2 and rc.4.
function replayDirectory(source) {
  const api = runInNewContext(stripTypeScriptTypes(source.replace(/^import .*$/m, '').replace(/^export /gm, '')) +
    '\n;({ externalDirectoryOrigin, externalDirectoryScript })', { url: { URL: { parseURL: s => new URL(s) } } });
  const origin = 'https://workspace.invalid';
  assert.equal(api.externalDirectoryOrigin(origin), origin);
  for (const invalid of ['http://workspace.invalid', origin + '/', origin + '/?x', 'https://example.localhost']) {
    assert.equal(api.externalDirectoryOrigin(invalid), '', 'origin');
  }
  const script = api.externalDirectoryScript(origin);
  function page(version = '0.3.0-rc.4') {
    const listeners = {};
    const socketEvents = {};
    class Socket {
      constructor(url) { this.url = url; this.readyState = 1; }
      addEventListener(event, fn) { socketEvents[event] = fn; }
    }
    class Node {
      ariaLabel = 'Add workspace';
      visible = false;
      open = false;
      setAttribute(name) { if (name === 'data-dshm-external-visible') this.visible = true; }
      removeAttribute() { this.visible = false; }
      showPopover() { this.open = true; }
      hidePopover() { this.open = false; }
      matches(selector) { return selector === ':popover-open' && this.open; }
      closest() { return this.visible ? this : null; }
    }
    const button = new Node();
    const buttons = [button], dialogs = [];
    const scripts = ['globalThis["__DSH_REMOTE_ACCESS__"] = {"type":"baseline","owner":true}',
      'globalThis["__DSH_DIRECTORY_PICKER_BACKEND__"] = {"kind":"browse"}'].map(textContent => ({ textContent }));
    const document = {
      body: {}, baseURI: origin + '/', readyState: 'complete',
      head: { querySelectorAll: () => scripts, append() {} },
      createElement: () => ({ isConnected: true, sheet: {} }),
      querySelectorAll: selector => {
        if (selector === '[role="dialog"],[role="alertdialog"],dialog[open]') return dialogs;
        assert.equal(selector, '[data-sidebar-workspace-header] .bhn1Oq_headerActions > button.bhn1Oq_iconButton:has(> svg[data-icon="dsw-icon-project-add-outline-regular"])');
        return buttons;
      }
    };
    const scope = {
      location: new URL(document.baseURI), document, Element: Node, WebSocket: Socket,
      addEventListener(name, fn) { listeners[name] = fn; },
      __DSH_BOOT__: { release: { version }, entries: ['dsh-host-directory-picker-auto',
        'dsh-client-ui-directory-picker-browse','dsh-client-ui-workspace'].map(name => ({ id: '@deepseek-ai/' + name })) },
      __DSH_REMOTE_ACCESS__: { type: 'baseline', owner: true },
      __DSH_DIRECTORY_PICKER_BACKEND__: { kind: 'browse' },
    };
    scope.top = scope.window = scope;
    runInNewContext(script, scope);
    const socket = new scope.WebSocket('wss://workspace.invalid/api/remote.mux');
    const dialog = suffix => {
      const portal = new Node();
      portal.matches = selector => selector === 'body > ._7dXmda_root[role="presentation"]';
      return { parentElement: portal, matches: key => key === '[role="dialog"]._7dXmda_dialog' + suffix };
    };
    const click = trusted => {
      let blocked = false;
      listeners.click({ target: button, isTrusted: trusted, preventDefault() { blocked = true; }, stopImmediatePropagation() {} });
      return !blocked;
    };
    return { scope, button, buttons, dialogs, dialog, socket, socketEvents, scripts, click,
      read: scope.__DSHM_EXTERNAL_DIRECTORY_STATE__ };
  }
  for (const version of ['0.3.0-rc.2', '0.3.0-rc.4']) {
    const p = page(version);
    assert.equal(p.read(), 'ready', version);
    assert.ok(p.button.visible && p.button.open);
    assert.ok(!p.click(false) && p.click(true) && !p.click(true), 'trusted single activation');
    p.dialogs.push(p.dialog('.ZuhsRW_dialog'), p.dialog('.ZuhsRW_createDialog'));
    assert.equal(p.read(), 'ready');
    assert.ok(!p.button.visible && p.dialogs.every(d => d.parentElement.visible));
    p.dialogs.splice(0, 2, p.dialog(':has(._G5b-a_modalError[role="alert"])'));
    assert.equal(p.read(), 'ready');
    p.dialogs.pop();
    assert.equal(p.read(), 'closed');
    assert.equal(p.read(), 'closed');
  }
  for (const version of ['0.3.0-rc.3', '0.3.0-rc.40', '0.3.0-rc.4+custom', '0.3.0']) {
    assert.equal(page(version).read(), 'failed', version);
  }
  for (const invalidate of [
    p => { p.scope.__DSH_REMOTE_ACCESS__.owner = false; },
    p => { p.scope.__DSH_DIRECTORY_PICKER_BACKEND__.kind = 'native'; },
    p => { p.scope.__DSH_DIRECTORY_PICKER__ = {}; },
    p => { p.scope.__DSH_TRANSPORT__ = {}; },
    p => { p.scope.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings'; },
    p => { p.scope.__DSH_BOOT__.entries.pop(); },
    p => { p.scripts.length = 0; },
    p => { p.scope.document.baseURI = 'https://other.invalid/'; },
    p => { p.scope.location = new URL('https://other.invalid/'); },
    p => { p.buttons.push(p.button); },
    p => { p.click(true); p.dialogs.push(p.dialog('.unknown')); },
    p => { p.socketEvents.close(); }
  ]) {
    const p = page();
    assert.equal(p.read(), 'ready');
    invalidate(p);
    assert.equal(p.read(), 'failed', String(invalidate));
    assert.equal(p.click(true), false);
  }
}

// Exercise the same owner decision for the sidebar plus and its keyboard shortcut.
function replayWorkspaceAdd(source) {
  const methods = ['workspaceShortcut', 'workspaceShortcutsAvailable', 'requestWorkspaceAdd', 'openExternalDirectory',
    'externalDirectoryCurrent', 'externalDirectoryAvailable', 'directoryAccessAllowed'].map(name => {
    const start = source.indexOf('private ' + name + '(');
    const end = source.indexOf('\n  }', start);
    return start < 0 ? '' : source.slice(start, end + 4);
  }).join('\n');
  const host = 'https://fixture.invalid';
  const url = host + '/?token=fixture';
  const Model = runInNewContext(stripTypeScriptTypes('(class Page { ' + methods + ' })'), {
    DesktopShortcut: { ADD_WORKSPACE: 'workspace.add' }, EXTERNAL_DIRECTORY_TRIGGER_ID: 'add',
    AppStorage: { get: () => url }, desktopLocalDirectoryHost: value => value === 'local'
  });
  function fixture(patch = {}) {
    const page = Object.assign(new Model(), {
      pageActive: true, pageVisible: true, startupMainWindow: true, ready: true, readingFocused: true,
      accountOnboarding: {}, accountDialog: -1, feedbackDialog: -1, logDialog: -1, imageDialog: -1,
      externalDirectoryVisit: 0, externalDirectorySerial: 0, externalDirectoryHost: host,
      externalDirectoryOwner: true, hostUrl: url, directoryHostOrigin: '', archivedAccessRevision: 1,
      data: { matchesDirectoryConnection: value => value === url }, localCalls: 0,
      addWorkspace() { this.localCalls++; }, sessionRowAccess: { allowsDirectoryPicker: () => true }, ...patch
    });
    return page;
  }
  const active = fixture();
  assert.equal(active.workspaceShortcut('workspace.add'), true);
  assert.equal(active.externalDirectoryVisit, 1, 'owner shortcut must open the remote flow');
  assert.equal(active.externalDirectoryReturnFocus, 'add');
  assert.equal(active.localCalls, 0);
  assert.equal(active.workspaceShortcut('workspace.add'), false, 'a modal owns keyboard input');
  assert.equal(active.externalDirectoryVisit, 1);
  for (const patch of [{ externalDirectoryOwner: false }, { hostUrl: 'https://other.invalid/' },
      { startupMainWindow: false }, { settingsOpen: true }, { readingFocused: false },
      { workspaceBusy: true }, { pluginShellTarget: {} }, { searchOpen: true }, { externalDirectoryVisit: 7 }]) {
    const blocked = fixture(patch);
    blocked.workspaceShortcut('workspace.add');
    assert.equal(blocked.localCalls, 0, 'denied remote intent reached local picker');
    assert.equal(blocked.externalDirectoryVisit, patch.externalDirectoryVisit ?? 0);
  }
  const local = fixture({ hostUrl: 'local', directoryHostOrigin: 'local', externalDirectoryOwner: false });
  local.workspaceShortcut('workspace.add');
  assert.equal(local.localCalls, 1);
  assert.equal(local.externalDirectoryVisit, 0);
}

export function judge(data) {
  const ws = String(data?.workspace ?? '').replace(/\r\n/g, '\n');
  const ext = String(data?.external ?? '').replace(/\r\n/g, '\n');
  const fails = [];
  const need = (area, ok, msg) => { if (!ok) fails.push(`[${area}] ${msg}`); };
  const count = (text, needle) => text.split(needle).length - 1;
  const between = (text, start, end) => {
    const a = text.indexOf(start);
    if (a < 0) return '';
    const b = text.indexOf(end, a + start.length);
    return b < 0 ? '' : text.slice(a + start.length, b);
  };

  // ---------- A. Workspace：模态边界内的底层 enabled/a11y 隔离 ----------
  need('ISO', ws.includes("const EXTERNAL_DIRECTORY_TRIGGER_ID: string = 'desktopWorkspaceAddWorkspace';"),
    '缺少打开入口稳定 id 常量');
  need('ISO', /private externalDirectoryOpen\(\): boolean \{\n    return this\.externalDirectoryVisit > 0 && this\.externalDirectoryCurrent\(this\.externalDirectoryVisit\);\n  \}/.test(ws),
    '缺少 externalDirectoryOpen()（挂载与底层隔离必须共用同一判定）');
  const workbenchCall = ws.indexOf('this.WorkbenchContent()');
  const wrapperWindow = workbenchCall < 0 ? '' : ws.slice(Math.max(0, workbenchCall - 240), workbenchCall + 300);
  need('ISO', wrapperWindow.includes('Stack() {') && wrapperWindow.includes('.enabled(!this.externalDirectoryOpen())'),
    '底层工作台打开外部目录模态时未 enabled(false)（旧无隔离）');
  need('ISO', wrapperWindow.includes(".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')"),
    '底层工作台打开外部目录模态时未移出无障碍树（旧无隔离）');
  need('ISO', ws.includes('.enabled(!this.externalDirectoryOpen())') &&
    ws.includes(".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')"),
    '外部目录模态底层隔离链缺失');
  need('ISO', ws.includes(
    ".visibility(this.accountOnboarding.visible && !this.retainOnboardingPreview() ? Visibility.Hidden : Visibility.Visible)\n" +
    "      .enabled(!this.accountOnboarding.visible)\n" +
    "      .accessibilityLevel(this.accountOnboarding.visible ? 'no-hide-descendants' : 'auto')"),
    '账号引导既有隔离链被改动（不得影响其它对话框）');
  need('ISO', ws.includes('if (this.externalDirectoryOpen()) {\n        DesktopExternalDirectory('),
    '外部目录模态挂载条件未与 externalDirectoryOpen() 对齐');

  // ---------- B. Workspace：关闭后焦点归还入口按钮 ----------
  need('FOCUS', ws.includes('.id(EXTERNAL_DIRECTORY_TRIGGER_ID).onClick(action)'),
    '打开外部目录的加号入口按钮缺稳定 id（旧无还焦目标）');
  need('FOCUS', /private openExternalDirectory\(\): void \{\n    if \(!this\.externalDirectoryAvailable\(\) \|\| !this\.readingFocused\) \{ return; \}\n    this\.externalDirectoryReturnFocus = EXTERNAL_DIRECTORY_TRIGGER_ID;\n    this\.externalDirectoryVisit = \+\+this\.externalDirectorySerial;\n  \}/.test(ws),
    'openExternalDirectory() 未记录还焦目标或打开守卫回退');
  need('FOCUS', ws.includes('this.openExternalDirectory();'),
    '外部目录入口未调用 openExternalDirectory()');
  need('FOCUS', /private closeExternalDirectory\(\): void \{\n    if \(this\.externalDirectoryVisit > 0\) \{\n      this\.externalDirectoryVisit = 0;\n      this\.restoreExternalDirectoryFocus\(\);\n(?:      \/\/ R40-1：[^\n]*\n      this\.prewarmTimingLog\('prewarm\.opportunity', 'reason=external-dir-closed'\);\n      this\.scheduleSettingsOverlayPrewarm\(\);\n)?    \}\n  \}/.test(ws),
    'closeExternalDirectory() 关闭后未归还焦点（旧无还焦）');
  need('FOCUS', ws.includes('private restoreExternalDirectoryFocus(): void {') &&
    ws.includes('this.getUIContext().getFocusController().requestFocus(target);'),
    '还焦未显式 requestFocus 到原入口');
  need('FOCUS', ws.includes('!this.pageActive || !this.pageVisible || !this.readingFocused || this.externalDirectoryVisit > 0'),
    '还焦缺少页面活动/窗口焦点/模态已关守卫');
  need('FOCUS', ws.includes('clearTimeout(this.externalDirectoryFocusTimer);') &&
    ws.includes('this.externalDirectoryFocusTimer = -1;'),
    '还焦定时器未清理');
  need('FOCUS', ws.includes('private restoreExternalDirectoryFocus(): void {') &&
    ws.includes('setTimeout((): void => {\n      this.externalDirectoryFocusTimer = -1;'),
    '还焦未延后到模态卸载/底层恢复交互之后');

  // ---------- C. DesktopExternalDirectory：模态焦点进入/循环/加载期不可聚焦 ----------
  need('MODAL', ext.includes("import { KeyCode } from '@kit.InputKit';"),
    '模态缺 KeyCode 导入（无法截获 Tab）');
  need('MODAL', ext.includes("const EXTERNAL_DIRECTORY_CLOSE_ID: string = 'desktopExternalDirectoryClose';") &&
    ext.includes("const EXTERNAL_DIRECTORY_PAGE_ID: string = 'desktopExternalDirectoryPage';"),
    '缺关闭钮/页面稳定焦点 id 常量');
  need('MODAL', /Button\(\$r\('app\.string\.desktop_common_close'\)\)\.key\('desktopExternalDirectoryClose'\)\n\s*\.defaultFocus\(true\)\.focusBox\(desktopFocusBox\(\)\)\.focusOnTouch\(false\)\n\s*\.id\(EXTERNAL_DIRECTORY_CLOSE_ID\)/.test(ext),
    '关闭钮缺默认焦点/焦点环/稳定 id');
  need('MODAL', ext.includes('.onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_CLOSE_ID; })'),
    '关闭钮未同步当前焦点标记');
  need('MODAL', ext.includes('.onFocus((): void => { this.focusKey = EXTERNAL_DIRECTORY_PAGE_ID; })'),
    '外部页面未同步当前焦点标记');
  need('MODAL', count(ext, '.onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))') >= 2,
    '关闭钮与页面容器未挂 Tab 焦点陷阱');
  need('MODAL', ext.includes('.focusable(this.ready)'),
    '加载中的 Web 仍可聚焦（旧 Web 可聚焦；必须 focusable(this.ready)）');
  need('MODAL', !ext.includes('.focusable(true)'),
    'Web/模态内出现硬编码 focusable(true)，加载期会暴露 Tab');
  need('MODAL', ext.includes('.hitTestBehavior(this.ready ? HitTestMode.Default : HitTestMode.None)'),
    '加载中 Web 命中阻断回退');
  need('MODAL', ext.includes(".accessibilityLevel(this.ready ? 'auto' : 'no-hide-descendants')"),
    '加载中 Web 仍暴露读屏（旧读屏泄漏）');
  need('MODAL', /aboutToAppear\(\): void \{[\s\S]{0,320}?requestFocus\(EXTERNAL_DIRECTORY_CLOSE_ID\)/.test(ext),
    '打开后未显式把焦点送入模态关闭钮');
  const tabBody = between(ext, 'private externalDirectoryTabKey(event: KeyEvent): boolean {', '\n  private fail(): void {');
  need('MODAL', tabBody.includes('event.type !== KeyType.Down || event.keyCode !== KeyCode.KEYCODE_TAB'),
    'Tab 陷阱未限定 KeyType.Down + KEYCODE_TAB');
  need('MODAL', tabBody.includes('this.ready ? [EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID] :') &&
    tabBody.includes('[EXTERNAL_DIRECTORY_CLOSE_ID];'),
    'Tab 循环未按 ready 收敛候选（加载期不得含 Web）');
  need('MODAL', tabBody.includes("event.getModifierKeyState?.(['Shift']) === true"),
    'Tab 循环未处理 Shift+Tab');
  need('MODAL', tabBody.includes('this.getUIContext().getFocusController().requestFocus(ids[next]);') &&
    tabBody.includes('event.stopPropagation();') && tabBody.includes('return true;'),
    'Tab 陷阱未请求下一焦点/未消费事件（焦点可逃逸到底层）');
  need('BEHAVIOR', ext.includes('.onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n' +
    '        this.stop(); this.close(this.visit);\n      }))'),
    '模态根 Escape 关闭行为丢失');

  // ---------- D. 既有外部目录加载/失败/选择行为保留 ----------
  need('BEHAVIOR', ext.includes("this.page.loadUrl(AppStorage.get<string>('dshHostLaunchUrl') ?? '');") &&
    ext.includes('externalDirectoryOrigin(this.origin) !== this.origin'),
    '外部目录加载/来源校验回退');
  need('BEHAVIOR', ext.includes('response.setResponseCode(403)') &&
    ext.includes('this.timer = setTimeout((): void => { this.poll(); }, 120);') &&
    ext.includes("if (state === 'closed') { this.stop(); this.close(this.visit); return; }"),
    '外部目录拦截/轮询/关闭回调回退');
  need('BEHAVIOR', ext.includes('.accessibilityRole(AccessibilityRoleType.DIALOG)') &&
    ext.includes('.hitTestBehavior(HitTestMode.Default)'),
    '模态 DIALOG 角色/命中阻断回退');

  try { replayWorkspaceAdd(ws); } catch (error) { fails.push('[SHORTCUT] ' + error.message); }
  try { replayDirectory(data.script); } catch (error) { fails.push('[DIRECTORY] ' + error.message); }
  return fails;
}

function replaceOnce(text, search, replacement) {
  if (!text.includes(search)) return text;
  return text.replace(search, replacement);
}

function selfTest(data) {
  const arms = [
    ...[
      ['shortcut forced local', 'DesktopShortcut.ADD_WORKSPACE) { this.requestWorkspaceAdd()', 'DesktopShortcut.ADD_WORKSPACE) { this.addWorkspace()'],
      ['modal shortcuts', 'this.externalDirectoryVisit === 0 && !this.settingsOpen', '!this.settingsOpen'],
      ['remote blocked falls through', 'else if (this.directoryAccessAllowed()) { this.addWorkspace(); }', 'else { this.addWorkspace(); }']
    ].map(([name, before, after]) => ({
      name, expect: /\[SHORTCUT\]/, mutate: d => ({ ...d, workspace: replaceOnce(d.workspace, before, after) })
    })),
    ...[
      ['旧版本硬拦截 rc.4', "version !== '0.3.0-rc.4'", 'true'],
      ['任意版本均被接受', "version !== '0.3.0-rc.4'", 'false'],
      ['取消 owner 检查', 'access.owner !== true', 'false'],
      ['本地系统 picker 串入', 'window.__DSH_DIRECTORY_PICKER__ ||', ''],
      ['插件表面模式仍投影外部侧栏', 'window.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ ||', ''],
      ['错误后端被接受', "window.__DSH_DIRECTORY_PICKER_BACKEND__?.kind !== 'browse'", 'false'],
      ['允许模拟点击', '!event.isTrusted ||', ''],
      ['旧连接失效后继续', "socket.addEventListener('close', () => finish(), {once:true});", ''],
    ].map(([name, before, after]) => ({
      name, expect: /\[DIRECTORY\]/,
      mutate: d => ({ ...d, script: replaceOnce(d.script, before, after) }),
    })),
    {
      name: '旧无底层隔离：WorkbenchContent 包裹层去掉 enabled(false)',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '.enabled(!this.externalDirectoryOpen())', '.enabled(true)') }),
    },
    {
      name: '旧无底层读屏隔离：包裹层 accessibilityLevel 回 auto',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, ".accessibilityLevel(this.externalDirectoryOpen() ? 'no-hide-descendants' : 'auto')", ".accessibilityLevel('auto')") }),
    },
    {
      name: '旧挂载条件硬编码：模态挂载不走 externalDirectoryOpen()',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, 'if (this.externalDirectoryOpen()) {\n        DesktopExternalDirectory(', 'if (this.externalDirectoryVisit > 0 && this.externalDirectoryCurrent(this.externalDirectoryVisit)) {\n        DesktopExternalDirectory(') }),
    },
    {
      name: '破坏账号引导既有隔离链（影响其它对话框）',
      expect: /\[ISO\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, ".enabled(!this.accountOnboarding.visible)\n      .accessibilityLevel(this.accountOnboarding.visible ? 'no-hide-descendants' : 'auto')", ".enabled(true)\n      .accessibilityLevel('auto')") }),
    },
    {
      name: '旧无还焦：closeExternalDirectory 去掉 restoreExternalDirectoryFocus',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '      this.restoreExternalDirectoryFocus();\n', '') }),
    },
    {
      name: '旧无还焦目标：openExternalDirectory 不记录入口 id',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '    this.externalDirectoryReturnFocus = EXTERNAL_DIRECTORY_TRIGGER_ID;\n', '') }),
    },
    {
      name: '旧无入口 id：加号按钮去掉稳定 id',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '.id(EXTERNAL_DIRECTORY_TRIGGER_ID).onClick(action)', '.onClick(action)') }),
    },
    {
      name: '还焦无守卫：关闭后无条件抢焦点',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, '!this.pageActive || !this.pageVisible || !this.readingFocused || this.externalDirectoryVisit > 0', 'false') }),
    },
    {
      name: '还焦定时器不清理',
      expect: /\[FOCUS\]/,
      mutate: (d) => ({ ...d, workspace: d.workspace.split('clearTimeout(this.externalDirectoryFocusTimer);').join('') }),
    },
    {
      name: '旧 Web 可聚焦：focusable(this.ready) 改为 focusable(true)',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, '.focusable(this.ready)', '.focusable(true)') }),
    },
    {
      name: '旧加载期读屏暴露：accessibilityLevel 回 auto',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, ".accessibilityLevel(this.ready ? 'auto' : 'no-hide-descendants')", ".accessibilityLevel('auto')") }),
    },
    {
      name: '旧无 Tab 陷阱：去掉关闭钮与容器 onKeyEvent',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: d.external.split('.onKeyEvent((event: KeyEvent): boolean => this.externalDirectoryTabKey(event))').join('') }),
    },
    {
      name: '加载期即把 Web 纳入 Tab 循环',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'this.ready ? [EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID] :\n      [EXTERNAL_DIRECTORY_CLOSE_ID];', '[EXTERNAL_DIRECTORY_CLOSE_ID, EXTERNAL_DIRECTORY_PAGE_ID];') }),
    },
    {
      name: 'Tab 陷阱不移动焦点（requestFocus 丢失）',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'this.getUIContext().getFocusController().requestFocus(ids[next]);', '') }),
    },
    {
      name: '打开后不把焦点送入模态',
      expect: /\[MODAL\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'requestFocus(EXTERNAL_DIRECTORY_CLOSE_ID);', 'requestFocus(EXTERNAL_DIRECTORY_PAGE_ID);') }),
    },
    {
      name: '旧 Escape 关闭丢失',
      expect: /\[BEHAVIOR\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, "      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n        this.stop(); this.close(this.visit);\n      }))\n", '') }),
    },
    {
      name: '旧 DIALOG 角色丢失',
      expect: /\[BEHAVIOR\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, '      .accessibilityRole(AccessibilityRoleType.DIALOG)\n', '') }),
    },
  ];

  const baseline = judge(data);
  if (baseline.length) { console.error(baseline); return 1; }
  let bad = 0;
  for (const arm of arms) {
    const mutated = arm.mutate(data);
    const changed = mutated.workspace !== data.workspace || mutated.external !== data.external || mutated.script !== data.script;
    const fails = judge(mutated);
    const red = changed && fails.length > 0 && fails.some((f) => arm.expect.test(f));
    console.log(`  ${red ? 'PASS' : 'FAIL'} 自检：${arm.name}`);
    if (!red) {
      bad += 1;
      if (!changed) console.log('    变异臂未命中源码锚点（anchor drift）');
      else if (fails.length === 0) console.log('    变异体竟然全绿');
      else console.log('    失败标签不符预期：' + fails.join(' | '));
    }
  }
  console.log(`自检：${arms.length - bad}/${arms.length} 条变异臂判红`);
  return bad > 0 ? 3 : 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const data = load();
  if (process.argv.includes('--self-test')) {
    process.exitCode = selfTest(data);
  } else {
    const fails = judge(data);
    if (fails.length > 0) {
      for (const fail of fails) console.error('FAIL ' + fail);
      console.error(`FAIL external-directory-modal-r23：${fails.length} 处`);
      process.exitCode = 1;
    } else {
      console.log('PASS R23-17 外部目录模态焦点/读屏隔离（底层 enabled/no-hide-descendants、模态焦点循环/Escape、加载期 Web 不可聚焦、关闭还焦入口）');
    }
  }
}