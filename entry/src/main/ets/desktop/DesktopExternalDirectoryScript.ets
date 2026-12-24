import { url } from '@kit.ArkTS';

/** Only explicit external root launches. Never derive eligibility from the absence of the local picker. */
export function externalDirectoryOrigin(base: string): string {
  if (!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::[1-9][0-9]{0,4})?$/.test(base)) {
    return '';
  }
  try {
    const parsed = url.URL.parseURL(base);
    if (parsed.origin !== base || parsed.hostname.endsWith('.localhost')) { return ''; }
    return parsed.origin;
  } catch (_) {
    return '';
  }
}

/** Only the reviewed rc.2 and rc.4 workspace buttons and their three portal types can be exposed.
 * No bridge, no slot invocation, no path or credentials in either direction.
 * The Host remains responsible for authentication and authorizing every operation.
 */
export function externalDirectoryScript(origin: string): string {
  return `(() => {
    if (window !== window.top || location.href !== ${JSON.stringify(origin)} + '/') return;
    const selector = '[data-sidebar-workspace-header] .bhn1Oq_headerActions > button.bhn1Oq_iconButton:has(> svg[data-icon="dsw-icon-project-add-outline-regular"])';
    const dialog = '[role="dialog"]._7dXmda_dialog';
    const main = dialog + '.ZuhsRW_dialog';
    const nested = dialog + '.ZuhsRW_createDialog';
    const error = dialog + ':has(._G5b-a_modalError[role="alert"])';
    const portal = 'body > ._7dXmda_root[role="presentation"]';
    const allowed = '[data-dshm-external-visible]';
    const dialogSelector = '[role="dialog"],[role="alertdialog"],dialog[open]';
    let terminal = '', active = false, clicked = false, opened = false, button, channel, style;
    let mainDialog = null, childDialog = null, layerParents = [];
    let closedPolls = 0;
    function mark(node) {
      if (!node || typeof node.setAttribute !== 'function') return;
      if (typeof node.hasAttribute === 'function' && node.hasAttribute('data-dshm-external-visible')) return;
      node.setAttribute('data-dshm-external-visible','');
    }
    function unmark(node) {
      if (!node || typeof node.removeAttribute !== 'function') return;
      if (typeof node.hasAttribute === 'function' && !node.hasAttribute('data-dshm-external-visible')) return;
      node.removeAttribute('data-dshm-external-visible');
    }
    function clearLayers() {
      for (const parent of layerParents) unmark(parent);
      layerParents = [];
      mainDialog = null;
      childDialog = null;
    }
    function connected(node) {
      if (!node) return false;
      return typeof node.isConnected === 'boolean' ? node.isConnected : true;
    }
    function contains(root, node) {
      if (!root || !node) return false;
      if (root === node) return true;
      if (typeof root.contains === 'function') {
        try { return root.contains(node); } catch (_) { return false; }
      }
      let current = node.parentElement;
      for (let depth = 0; current && depth < 128; depth += 1) {
        if (current === root) return true;
        current = current.parentElement;
      }
      return false;
    }
    function isDialogLike(node) {
      if (!node || typeof node.matches !== 'function') return false;
      try {
        if (node.matches(main) || node.matches(nested) || node.matches(error)) return true;
        return node.matches(dialogSelector);
      } catch (_) {
        return false;
      }
    }
    function setLayers(dialogs) {
      let nextMain = null, nextChild = null;
      const nextParents = [];
      for (const el of dialogs) {
        if (el.matches(main) || el.matches(error)) nextMain = el;
        if (el.matches(nested)) nextChild = el;
        if (el.parentElement && !nextParents.includes(el.parentElement)) nextParents.push(el.parentElement);
      }
      for (const parent of layerParents) {
        if (!nextParents.includes(parent)) unmark(parent);
      }
      mainDialog = nextMain;
      childDialog = nextChild;
      layerParents = nextParents;
      for (const parent of nextParents) mark(parent);
    }
    function liveLayer() {
      const top = childDialog || mainDialog;
      if (!mainDialog || !top || !connected(mainDialog)) return null;
      if (childDialog && !connected(childDialog)) return null;
      if (!mainDialog.matches(main) && !mainDialog.matches(error)) return null;
      if (childDialog && !childDialog.matches(nested)) return null;
      const parent = top.parentElement;
      if (!parent || !connected(parent) || !parent.matches(portal) || !layerParents.includes(parent)) return null;
      if (typeof parent.hasAttribute === 'function' && !parent.hasAttribute('data-dshm-external-visible')) return null;
      return top;
    }
    function authorized(el, target) {
      if (!el || !target) return false;
      if (!mainDialog && !childDialog) {
        if (opened || !button || !connected(button) || target !== button) return false;
        if (typeof button.hasAttribute === 'function' && !button.hasAttribute('data-dshm-external-visible')) return false;
        return contains(button, el);
      }
      const top = liveLayer();
      if (!top) return false;
      const parent = top.parentElement;
      if (target !== parent || !contains(parent, el)) return false;
      let current = el;
      for (let depth = 0; current && depth < 128; depth += 1) {
        if (isDialogLike(current)) return current === top;
        if (current === parent) break;
        current = current.parentElement;
      }
      return true;
    }
    function finish(state = 'failed') {
      if (!terminal) terminal = state;
      if (document.body) document.body.inert = true;
      clearLayers();
      unmark(button);
      active = false;
      return terminal;
    }
    // The stock mux is the document's own authenticated transport. Never inspect messages.
    const path = 'wss://' + location.host + '/api/remote.mux';
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(target, args, type) {
        const socket = Reflect.construct(target, args, type);
        if (socket.url === path) {
          if (channel) finish();
          channel = socket;
          socket.addEventListener('close', () => finish(), {once:true});
          socket.addEventListener('error', () => finish(), {once:true});
        }
        return socket;
      }
    });
    addEventListener('pagehide', () => finish(), true);
    addEventListener('offline', () => finish(), true);
    const installed = [
      'dsh-host-directory-picker-auto',
      'dsh-client-ui-directory-picker-browse',
      'dsh-client-ui-workspace'
    ].map(name => '@deepseek-ai/' + name);
    function eligible() {
      const boot = window.__DSH_BOOT__;
      const access = window.__DSH_REMOTE_ACCESS__;
      const version = boot?.release?.version;
      if (location.href !== ${JSON.stringify(origin)} + '/' || document.baseURI !== location.href ||
          window.__DSH_TRANSPORT__ || window.__DSH_DIRECTORY_PICKER__ ||
          window.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ ||
          access?.type !== 'baseline' || access.owner !== true ||
          window.__DSH_DIRECTORY_PICKER_BACKEND__?.kind !== 'browse' ||
          (version !== '0.3.0-rc.2' && version !== '0.3.0-rc.4') || !Array.isArray(boot.entries)) return false;
      let seen = 0;
      for (const row of boot.entries) {
        if (row === null || row === undefined) return false;
        const slot = installed.indexOf(row.id);
        if (slot < 0) continue;
        const bit = 1 << slot;
        if (seen & bit) return false;
        seen |= bit;
      }
      if (seen !== (1 << installed.length) - 1) return false;
      const index = Array.from(document.head.querySelectorAll('script:not([src])'));
      return index.some(node => node.textContent === 'globalThis["__DSH_REMOTE_ACCESS__"] = {"type":"baseline","owner":true}') &&
        index.some(node => node.textContent === 'globalThis["__DSH_DIRECTORY_PICKER_BACKEND__"] = {"kind":"browse"}');
    }
    function read(advanceClose) {
      if (terminal) return terminal;
      if (!document.body || document.readyState === 'loading') return 'pending';
      if (!eligible()) return finish();
      const buttons = document.querySelectorAll(selector);
      if (buttons.length > 1 || (button && button !== buttons[0])) return finish();
      if (channel?.readyState !== 1 || !buttons.length) return active ? finish() : 'pending';
      if (!style) {
        style = document.createElement('style');
        style.textContent = 'html,body{background:transparent!important;overflow:hidden!important} body *{visibility:hidden!important;pointer-events:none!important} ' +
          'body ' + allowed + ',body ' + allowed + ' *{visibility:visible!important;pointer-events:auto!important} ' +
          'body button' + allowed + ':popover-open{position:fixed!important;inset:0!important;margin:auto!important;display:flex!important;align-items:center;justify-content:center;gap:10px;width:max-content!important;height:44px!important;padding:0 18px!important;border-radius:12px} ' +
          'body button' + allowed + '::after{content:attr(aria-label);white-space:nowrap}';
        document.head.append(style);
      }
      if (!style.isConnected || !style.sheet) return finish();
      const dialogs = [...document.querySelectorAll(dialogSelector)];
      if (dialogs.length > 0) {
        if (!clicked || dialogs.length > 2 || !dialogs.every(el => el.parentElement?.matches(portal) &&
            (el.matches(main) || el.matches(nested) || el.matches(error)))) return finish();
        if (dialogs.filter(el => el.matches(main) || el.matches(error)).length !== 1) return finish();
        opened = true;
        closedPolls = 0;
        setLayers(dialogs);
        unmark(button);
        if (button && typeof button.matches === 'function' && button.matches(':popover-open')) button.hidePopover();
      } else if (opened) {
        clearLayers();
        unmark(button);
        if (advanceClose === false) return 'pending';
        closedPolls += 1;
        if (closedPolls >= 2) return finish('closed');
        active = true;
        return 'ready';
      } else if (!button) {
        button = buttons[0];
        if (!button.ariaLabel || button.disabled || typeof button.showPopover !== 'function') return finish();
        button.popover = 'manual';
        mark(button);
        button.showPopover();
      }
      active = true;
      return 'ready';
    }
    // Install before the normal shortcut layer. Only a real click on the exact owner
    // can open a flow. Keep native text editing inside the projected dialog.
    for (const name of ['click','pointerdown','keydown','keyup','submit','contextmenu']) {
      addEventListener(name, event => {
        const el = event.target instanceof Element ? event.target : null;
        let readyHere;
        if (active && event.isTrusted && (name === 'click' || name === 'pointerdown' || name === 'submit')) {
          try { readyHere = read(false) === 'ready'; } catch (_) { finish(); readyHere = false; }
        }
        const target = el && typeof el.closest === 'function' ? el.closest(allowed) : null;
        const edit = el?.matches('input,textarea');
        const modifier = (event.ctrlKey || event.metaKey || event.altKey) &&
          !(edit && !event.altKey && ['a','c','x','v','z','y'].includes(event.key?.toLowerCase()));
        if (!active || !event.isTrusted || !target || modifier || name === 'contextmenu' ||
            channel?.readyState !== 1 || (readyHere === undefined ? !eligible() : !readyHere) || !authorized(el, target) ||
            (target === button && clicked)) {
          event.preventDefault(); event.stopImmediatePropagation(); return;
        }
        if (name === 'click' && target === button) clicked = true;
      }, true);
    }
    Object.defineProperty(window, '__DSHM_EXTERNAL_DIRECTORY_STATE__', {
      value: () => { try { return read(); } catch (_) { return finish(); } }
    });
  })()`;
}
