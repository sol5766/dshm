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
import { checkExternalDirectoryLifetime } from './lib/qa-external-directory-lifetime.mjs';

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
  const requiredBootIds = ['@deepseek-ai/dsh-host-directory-picker-auto',
    '@deepseek-ai/dsh-client-ui-directory-picker-browse', '@deepseek-ai/dsh-client-ui-workspace'];
  function page(version = '0.3.0-rc.4', bootIds = requiredBootIds) {
    const listeners = {};
    const socketEvents = {};
    class Socket {
      constructor(url) { this.url = url; this.readyState = 1; }
      addEventListener(event, fn) { socketEvents[event] = fn; }
    }
    class Node {
      constructor(tag = 'div', options = {}) {
        this.tagName = String(tag).toUpperCase();
        this.classes = new Set(options.classes || []);
        this.attrs = new Map();
        this.children = [];
        this.parentElement = options.parentElement || null;
        this.ariaLabel = options.ariaLabel || '';
        this.disabled = Boolean(options.disabled);
        this.role = options.role || '';
        if (this.role) this.attrs.set('role', this.role);
        for (const [name, value] of Object.entries(options.attrs || {})) this.attrs.set(name, String(value));
        this.modalError = Boolean(options.modalError);
        this.textContent = options.textContent || '';
        this.popover = '';
        this._open = false;
        this.inert = false;
        this.isConnected = true;
        this.sheet = {};
        if (this.parentElement) this.parentElement.children.push(this);
      }
      get visible() { return this.hasAttribute('data-dshm-external-visible'); }
      get open() { return this._open; }
      setAttribute(name, value) { this.attrs.set(name, String(value)); }
      removeAttribute(name) { this.attrs.delete(name); }
      hasAttribute(name) { return this.attrs.has(name); }
      getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
      showPopover() { this._open = true; }
      hidePopover() { this._open = false; }
      append(child) { child.parentElement = this; this.children.push(child); }
      contains(node) {
        for (let cur = node; cur; cur = cur.parentElement) if (cur === this) return true;
        return false;
      }
      closest(selector) {
        for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(selector)) return cur;
        return null;
      }
      querySelectorAll(selector) {
        const found = [];
        for (const child of this.children) {
          if (child.matches(selector)) found.push(child);
          found.push(...child.querySelectorAll(selector));
        }
        return found;
      }
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
      matches(selector) {
        return String(selector).split(',').some(part => {
          const chain = part.split('>').map(segment => segment.trim()).filter(Boolean);
          let node = this;
          for (let i = chain.length - 1; i >= 0; i -= 1) {
            if (!node || !node.matchesCompound(chain[i])) return false;
            if (i > 0) node = node.parentElement;
          }
          return chain.length > 0;
        });
      }
      matchesCompound(part) {
        if (!part) return false;
        if (part.includes(':has(._G5b-a_modalError')) return this.modalError;
        if (part.includes('._7dXmda_root')) return this.classes.has('_7dXmda_root') && this.role === 'presentation';
        if (part.includes('._7dXmda_dialog')) {
          if ((this.role !== 'dialog' && this.role !== 'alertdialog') || !this.classes.has('_7dXmda_dialog')) return false;
          if (part.includes('.ZuhsRW_dialog') && !this.classes.has('ZuhsRW_dialog')) return false;
          if (part.includes('.ZuhsRW_createDialog') && !this.classes.has('ZuhsRW_createDialog')) return false;
          if (part.includes('_G5b-a_modalError') && !this.modalError) return false;
          return true;
        }
        let rest = part.trim();
        const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
        if (tagMatch) {
          if (this.tagName !== tagMatch[0].toUpperCase()) return false;
          rest = rest.slice(tagMatch[0].length);
        }
        while (rest) {
          if (rest[0] === '.') {
            const cls = rest.slice(1).match(/^[A-Za-z0-9_-]+/);
            if (!cls || !this.classes.has(cls[0])) return false;
            rest = rest.slice(1 + cls[0].length);
          } else if (rest[0] === '[') {
            const end = rest.indexOf(']');
            if (end < 0) return false;
            const expr = rest.slice(1, end);
            const eq = expr.indexOf('=');
            if (eq < 0) {
              if (!this.hasAttribute(expr.trim())) return false;
            } else {
              const name = expr.slice(0, eq).trim();
              const value = expr.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
              if (this.attrs.get(name) !== value) return false;
            }
            rest = rest.slice(end + 1);
          } else if (rest.startsWith(':popover-open')) {
            if (!this._open) return false;
            rest = rest.slice(':popover-open'.length);
          } else if (rest.startsWith(':not(')) {
            const end = rest.indexOf(')');
            if (end < 0) return false;
            if (this.matches(rest.slice(':not('.length, end))) return false;
            rest = rest.slice(end + 1);
          } else return false;
        }
        return true;
      }
    }
    const body = new Node('body');
    const button = new Node('button', { parentElement: body, ariaLabel: 'Add workspace' });
    const buttons = [button], dialogs = [];
    const scripts = ['globalThis["__DSH_REMOTE_ACCESS__"] = {"type":"baseline","owner":true}',
      'globalThis["__DSH_DIRECTORY_PICKER_BACKEND__"] = {"kind":"browse"}'].map(textContent => ({ textContent }));
    const document = {
      body, baseURI: origin + '/', readyState: 'complete',
      head: { querySelectorAll: () => scripts, append() {} },
      createElement: tag => new Node(tag),
      querySelectorAll: selector => {
        if (selector === '[role="dialog"],[role="alertdialog"],dialog[open]') return dialogs;
        if (selector === '[data-sidebar-workspace-header] .bhn1Oq_headerActions > button.bhn1Oq_iconButton:has(> svg[data-icon="dsw-icon-project-add-outline-regular"])') return buttons;
        return body.querySelectorAll(selector);
      },
      querySelector: selector => document.querySelectorAll(selector)[0] || null
    };
    const scope = {
      location: new URL(document.baseURI), document, Element: Node, WebSocket: Socket,
      addEventListener(name, fn) { listeners[name] = fn; },
      __DSH_BOOT__: { release: { version }, entries: bootIds.map(id => ({ id: id })) },
      __DSH_REMOTE_ACCESS__: { type: 'baseline', owner: true },
      __DSH_DIRECTORY_PICKER_BACKEND__: { kind: 'browse' },
    };
    scope.top = scope.window = scope;
    runInNewContext(script, scope);
    const socket = new scope.WebSocket('wss://workspace.invalid/api/remote.mux');
    const dialog = (suffix, parent = body) => {
      const portal = new Node('div', { parentElement: parent, classes: ['_7dXmda_root'], role: 'presentation' });
      const classes = ['_7dXmda_dialog'];
      if (suffix === '.ZuhsRW_dialog') classes.push('ZuhsRW_dialog');
      if (suffix === '.ZuhsRW_createDialog') classes.push('ZuhsRW_createDialog');
      return new Node('div', {
        parentElement: portal, classes, role: 'dialog',
        modalError: suffix.includes('_G5b-a_modalError')
      });
    };
    const click = (trusted, target = button, extra = {}) => {
      let blocked = false;
      listeners.click({ target, isTrusted: trusted, ...extra,
        preventDefault() { blocked = true; }, stopImmediatePropagation() {} });
      return !blocked;
    };
    return { scope, body, button, buttons, dialogs, dialog, socket, socketEvents, scripts, click,
      node: (tag, options) => new Node(tag, options),
      read: scope.__DSHM_EXTERNAL_DIRECTORY_STATE__ };
  }
  for (const id of requiredBootIds) {
    const missing = page('0.3.0-rc.4', requiredBootIds.filter(name => name !== id));
    assert.equal(missing.read(), 'failed', 'missing boot entry ' + id);
    assert.ok(!missing.click(true), 'missing boot entry blocks click ' + id);

    const duplicate = page('0.3.0-rc.4', requiredBootIds.concat([id]));
    assert.equal(duplicate.read(), 'failed', 'duplicate boot entry ' + id);
    assert.ok(!duplicate.click(true), 'duplicate boot entry blocks click ' + id);

    const revoked = page();
    assert.equal(revoked.read(), 'ready', 'ready before revoking ' + id);
    revoked.scope.__DSH_BOOT__.entries = revoked.scope.__DSH_BOOT__.entries.filter(entry => entry.id !== id);
    assert.ok(!revoked.click(true), 'revoked boot entry blocks trusted click ' + id);
    assert.equal(revoked.read(), 'failed', 'revoked boot entry ' + id);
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
    assert.equal(p.read(), 'ready', '首次空轮询处于弹窗替换间隙仍 ready');
    assert.equal(p.read(), 'closed', '连续两次空轮询才 closed');
    assert.equal(p.read(), 'closed', 'closed 保持终态');
  }
  for (const version of ['0.3.0-rc.3', '0.3.0-rc.40', '0.3.0-rc.4+custom', '0.3.0']) {
    assert.equal(page(version).read(), 'failed', version);
  }
  {
    const p = page('0.3.0-rc.4');
    assert.equal(p.read(), 'ready', 'ready before document loading');
    p.scope.document.readyState = 'loading';
    assert.ok(!p.click(true), 'document loading blocks trusted click');
  }
  {
    const p = page('0.3.0-rc.4');
    p.scope.__DSH_BOOT__.entries.push(null);
    assert.equal(p.read(), 'failed', 'null boot entry rejected');
  }
  {
    const reads = new Map(requiredBootIds.map(id => [id, 0]));
    const p = page('0.3.0-rc.4');
    p.scope.__DSH_BOOT__.entries = requiredBootIds.map(id => ({
      get id() { reads.set(id, reads.get(id) + 1); return id; }
    }));
    assert.equal(p.read(), 'ready', 'getter boot entries ready');
    for (const id of requiredBootIds) reads.set(id, 0);
    assert.ok(p.click(true), 'getter boot entries trusted click accepted');
    for (const id of requiredBootIds) {
      assert.equal(reads.get(id), 1, 'boot entry id read once per entry: ' + id);
    }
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
  // Layered replacement: stale visibility marks must be removed, replaced layers must reject clicks,
  // a nested create dialog owns input while open, and a stray marker node must never be interactive.
  {
    const p = page('0.3.0-rc.4');
    assert.equal(p.read(), 'ready');
    assert.ok(p.button.visible && p.button.open);
    assert.ok(!p.click(false));
    assert.ok(p.click(true));
    assert.ok(!p.click(true), 'single activation');
    const main = p.dialog('.ZuhsRW_dialog');
    const mainChild = p.node('button', { parentElement: main });
    p.dialogs.push(main);
    assert.equal(p.read(), 'ready');
    assert.ok(!p.button.visible, 'button marker cleared when main layer opens');
    assert.ok(main.parentElement.visible, 'main layer marked');
    assert.ok(p.click(true, main), 'main layer accepts trusted click');
    assert.ok(p.click(true, mainChild), 'main layer descendant accepts trusted click');
    assert.ok(!p.click(false, main), 'main layer rejects simulated click');

    const nested = p.dialog('.ZuhsRW_createDialog');
    const nestedChild = p.node('div', { parentElement: nested });
    p.dialogs.push(nested);
    assert.equal(p.read(), 'ready');
    assert.ok(nested.parentElement.visible, 'nested layer marked');
    assert.ok(p.click(true, nested), 'active nested top accepts trusted click');
    assert.ok(p.click(true, nestedChild), 'active nested descendant accepts trusted click');
    assert.ok(!p.click(true, main), 'main dialog rejected while nested top active');
    assert.ok(!p.click(true, mainChild), 'main descendant rejected while nested top active');
    assert.ok(!p.click(true, main.parentElement), 'main layer rejected while nested top active');
    assert.ok(p.click(true, nested), 'active nested top remains usable');

    p.dialogs.pop();
    assert.equal(p.read(), 'ready');
    assert.ok(!nested.parentElement.visible, 'nested marker removed after returning to main');
    assert.ok(main.parentElement.visible, 'main marker retained after nested closes');
    assert.ok(p.click(true, main), 'main layer usable after nested closes');
    assert.ok(!p.click(true, nested), 'closed nested layer rejects click');
    p.dialogs.push(nested);
    assert.equal(p.read(), 'ready');

    const error = p.dialog(':has(._G5b-a_modalError[role="alert"])');
    const errorChild = p.node('div', { parentElement: error });
    p.dialogs.splice(0, p.dialogs.length, error);
    assert.equal(p.read(), 'ready');
    assert.ok(!main.parentElement.visible, 'stale main marker removed after error page');
    assert.ok(!nested.parentElement.visible, 'stale nested marker removed after error page');
    assert.ok(error.parentElement.visible, 'error page marked');
    assert.ok(!p.click(true, main), 'old main layer click rejected');
    assert.ok(!p.click(true, nested), 'old nested layer click rejected');
    assert.ok(p.click(true, error), 'active error page accepts trusted click');
    assert.ok(p.click(true, errorChild), 'active error page descendant accepts trusted click');

    const decoy = p.node('div', { parentElement: p.body, attrs: { 'data-dshm-external-visible': '' } });
    const decoyChild = p.node('button', { parentElement: decoy });
    assert.ok(!p.click(true, decoy), 'stray marked node rejected');
    assert.ok(!p.click(true, decoyChild), 'stray marked subtree rejected');
    assert.equal(p.read(), 'ready', 'stray marker does not disturb active layer');
    assert.ok(p.click(true, error), 'active error page still usable beside stray marker');

    p.scope.__DSH_REMOTE_ACCESS__.owner = false;
    assert.equal(p.read(), 'failed', 'revocation fails active layer');
    assert.ok(!error.parentElement.visible, 'revocation clears stale layer marker');
    assert.ok(!p.click(true, error), 'revoked active layer rejects click');
    assert.ok(!p.click(true, decoy), 'revoked stray marker rejects click');
  }
  {
    const p = page('0.3.0-rc.4');
    assert.equal(p.read(), 'ready');
    assert.ok(p.click(true));
    const main = p.dialog('.ZuhsRW_dialog');
    const mainChild = p.node('button', { parentElement: main });
    p.dialogs.push(main);
    assert.equal(p.read(), 'ready');
    assert.ok(main.parentElement.visible);
    p.dialogs.length = 0;
    assert.equal(p.read(), 'ready', '主弹窗后首次空轮询是替换间隙仍 ready');
    assert.equal(p.read(), 'closed', '连续两次空轮询才 closed');
    assert.ok(!main.parentElement.visible, 'closed layer marker removed');
    assert.ok(!p.click(true, main), 'closed old layer rejects click');
    assert.ok(!p.click(true, mainChild), 'closed old layer descendant rejects click');
    assert.ok(!p.click(true, main.parentElement), 'closed old portal rejects click');
    assert.equal(p.read(), 'closed');
  }
  {
    const p = page('0.3.0-rc.4');
    assert.equal(p.read(), 'ready');
    assert.ok(p.click(true));
    const main = p.dialog('.ZuhsRW_dialog');
    p.dialogs.push(main);
    assert.equal(p.read(), 'ready');
    p.dialogs.length = 0;
    assert.equal(p.read(), 'ready', 'gap keeps ready');
    const error = p.dialog(':has(._G5b-a_modalError[role="alert"])');
    p.dialogs.push(error);
    assert.equal(p.read(), 'ready', '替换间隙下一拍错误弹窗可恢复');
    assert.ok(error.parentElement.visible, 'error layer marked after gap recovery');
    assert.ok(!main.parentElement.visible, 'stale main layer marker cleared on gap recovery');
    assert.ok(!p.click(true, main), 'old main layer rejected after gap recovery');
    assert.ok(p.click(true, error), 'recovered error layer accepts trusted click');
    p.dialogs.length = 0;
    assert.equal(p.read(), 'ready', '恢复后首次空轮询仍 ready');
    assert.equal(p.read(), 'closed', '恢复后连续两次空轮询才 closed');
    assert.ok(!error.parentElement.visible, 'error layer marker removed on close');
  }
  {
    const p = page('0.3.0-rc.4');
    assert.equal(p.read(), 'ready');
    assert.ok(p.click(true));
    const main = p.dialog('.ZuhsRW_dialog');
    const mainChild = p.node('button', { parentElement: main });
    p.dialogs.push(main);
    assert.equal(p.read(), 'ready');
    p.dialogs.length = 0;
    assert.equal(p.read(), 'ready', 'gap ready before old-layer probes');
    assert.ok(!p.click(true, main), 'replacement gap rejects old layer trusted click');
    assert.ok(!p.click(true, mainChild), 'replacement gap rejects old layer descendant click');
    assert.ok(!p.click(true, main.parentElement), 'replacement gap rejects old portal click');
  }
  {
    const p = page('0.3.0-rc.4');
    assert.equal(p.read(), 'ready');
    assert.ok(p.click(true));
    const main = p.dialog('.ZuhsRW_dialog');
    p.dialogs.push(main);
    assert.equal(p.read(), 'ready');
    p.dialogs.length = 0;
    assert.equal(p.read(), 'ready', 'gap ready before revocation');
    p.scope.__DSH_REMOTE_ACCESS__.owner = false;
    assert.equal(p.read(), 'failed', '替换间隙失去授权立即 failed');
    assert.ok(!main.parentElement.visible, 'revocation clears layer marker during gap');
    assert.ok(!p.click(true, main), 'revoked gap old layer rejects click');
    assert.equal(p.read(), 'failed', 'failed remains terminal');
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
  need('ISO', ws.includes(
    '      } else if (this.externalDirectoryOpen()) {\n' +
    '        ForEach([this.externalDirectoryVisit], (visit: number) => {\n' +
    '          DesktopExternalDirectory({ origin: this.externalDirectoryHost, visit: visit,\n' +
    '            current: (currentVisit: number): boolean => this.externalDirectoryCurrent(currentVisit),\n' +
    '            close: (closedVisit: number): void => {\n' +
    '              if (closedVisit === this.externalDirectoryVisit) { this.closeExternalDirectory(); }\n' +
    '            } })\n' +
    '        }, (visit: number): string => visit.toString())'),
    '外部目录模态需由 externalDirectoryOpen() 挂载，ForEach 以 externalDirectoryVisit / visit.toString() 键控，子组件接收 visit 且保留 current / close 校验');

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
    '        this.stop(); this.close(this.boundVisit);\n      }))'),
    '模态根 Escape 关闭行为丢失');
  need('BEHAVIOR', ext.includes('.onClick((): void => { this.stop(); this.close(this.boundVisit); })'),
    '关闭钮未停止会话并回报绑定 visit');

  // ---------- D. 既有外部目录加载/失败/选择行为保留 ----------
  const loadBody = between(ext, 'private load(): void {', '\n  private begin(): void {');
  need('BEHAVIOR', loadBody.includes('if (!this.valid() || !this.boundOrigin || externalDirectoryOrigin(this.boundOrigin) !== this.boundOrigin) {') &&
    loadBody.includes("const launch: string = AppStorage.get<string>('dshHostLaunchUrl') ?? '';") &&
    loadBody.includes("const prefix: string = this.boundOrigin + '/?token=';") &&
    loadBody.includes('if (launch.length <= prefix.length || !launch.startsWith(prefix)) {') &&
    loadBody.includes('this.page.loadUrl(launch);') &&
    !loadBody.includes('loadUrl(AppStorage'),
    '外部目录加载/来源校验回退');
  need('BEHAVIOR', ext.includes('response.setResponseCode(403)') &&
    ext.includes('this.timer = setTimeout((): void => {\n        if (this.owns(epoch, visit, origin)) { this.poll(); }\n      }, 120);') &&
    (ext.includes("if (state === 'closed') { this.stop(); this.close(this.visit); return; }") ||
      ext.includes("if (state === 'closed') { this.stop(); this.close(this.boundVisit); return; }")),
    '外部目录拦截/轮询归属守卫/关闭回调回退');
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
      ['旧层标记未撤：替换弹层保留旧 parent 标记', 'if (!nextParents.includes(parent)) unmark(parent);', 'if (!nextParents.includes(parent)) {}'],
      ['活动层仍为主层：嵌套创建子层不接管点击', 'const top = childDialog || mainDialog;', 'const top = mainDialog;'],
      ['点击只认可见标记：旧层/无关标记节点可穿透', 'if (target !== parent || !contains(parent, el)) return false;', 'if (!target) return false;'],
      ['结束状态不清理层标记：关闭/撤权留下旧可见层', '      clearLayers();\n', ''],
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
      mutate: (d) => ({ ...d, workspace: replaceOnce(d.workspace, 'else if (this.externalDirectoryOpen()) {\n        ForEach([this.externalDirectoryVisit]', 'else if (this.externalDirectoryVisit > 0 && this.externalDirectoryCurrent(this.externalDirectoryVisit)) {\n        ForEach([this.externalDirectoryVisit]') }),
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
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, "      .onKeyEvent((event: KeyEvent): boolean => desktopDialogEscapeClose(event, (): void => {\n        this.stop(); this.close(this.boundVisit);\n      }))\n", '') }),
    },
    {
      name: '轮询计时器去掉归属守卫',
      expect: /\[BEHAVIOR\]/,
      mutate: (d) => ({ ...d, external: replaceOnce(d.external, 'this.timer = setTimeout((): void => {\n        if (this.owns(epoch, visit, origin)) { this.poll(); }\n      }, 120);', 'this.timer = setTimeout((): void => { this.poll(); }, 120);') }),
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
  await checkExternalDirectoryLifetime(ROOT, process.argv.includes('--self-test'));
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