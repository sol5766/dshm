import { HostStore } from 'platform';

/**
 * The caller separately verifies the current local owner. Only the stock healthy-page UI
 * may handle operations. Expose a four-state handshake, never the plugin's data or actions.
 */
export function desktopSecurityCenterScript(origin: string): string {
  if (!HostStore.isLocalOrigin(origin)) { return ''; }
  return `(() => {
    const rootUrl = ${JSON.stringify(origin)} + '/';
    const local = () => window === window.top && location.href === rootUrl;
    if (!local() || window.__DSHM_CENTER_VIEW_STATE__) return;
    let phase = 'pending', requested = false, subscribed = false, overlay = null;
    let retry = 0, deadline = 0, delay = 60, style = null;
    const terminal = () => phase === 'closed' || phase === 'failed';
    const observer = new MutationObserver(inspect);
    function finish(result) {
      if (terminal()) return;
      phase = result;
      observer.disconnect();
      clearTimeout(retry);
      clearTimeout(deadline);
      if (overlay) overlay.removeAttribute('data-dshm-center-open');
      if (document.body) document.body.inert = true;
      document.title = result === 'closed' ? 'DSHM_CENTER_CLOSED' : 'DSHM_CENTER_FAILED';
    }
    function isolate() {
      if (!document.documentElement) return;
      if (!style || !style.isConnected) {
        style = document.createElement('style');
        style.textContent = 'html,body{background:transparent!important;overflow:hidden!important}' +
          'body>:not([data-dshm-center-open]){opacity:0!important;visibility:hidden!important;pointer-events:none!important}';
        (document.head || document.documentElement).appendChild(style);
      }
      if (!document.body) return;
      for (const child of document.body.children) {
        if (child === overlay) continue;
        if (child.hasAttribute('data-dshm-center-open')) child.removeAttribute('data-dshm-center-open');
        if (!child.inert) child.inert = true;
        if (child.getAttribute('aria-hidden') !== 'true') child.setAttribute('aria-hidden', 'true');
      }
    }
    function inspect() {
      if (terminal()) return;
      try {
        if (!local() || window.__DSHM_BOOT_RESCUE_ACTIVE__ === true) return finish('failed');
        isolate();
        const page = window.__DSHM_PAGE_STATE__;
        if (!page || typeof page.get !== 'function') {
          if (requested) finish('failed');
          return;
        }
        const health = page.get();
        if (health === 'failure' || (requested && health !== 'healthy')) return finish('failed');
        if (!subscribed && typeof page.onChange === 'function') {
          subscribed = true;
          page.onChange(() => { if (!terminal()) inspect(); });
          if (terminal() || requested) return;
        }
        if (health !== 'healthy' || !document.body) return;
        if (!requested) {
          const entry = document.querySelector('button[data-dshm-security-sidebar="1"],button[data-dshm-security-edge="1"]');
          const api = window.__DSHM_SECURITY_CENTER__;
          if (!entry || entry.disabled || !api || typeof api.open !== 'function' || typeof api.close !== 'function') return;
          if (document.querySelector('.dshm-sec-overlay')) return finish('failed');
          requested = true;
          api.open({ mode: 'sidebar' });
        }
        const layers = document.querySelectorAll('body > .dshm-sec-overlay');
        if (layers.length === 0) {
          if (overlay) finish('closed');
          return;
        }
        if (layers.length !== 1 || (overlay && layers[0] !== overlay)) return finish('failed');
        const panel = layers[0].querySelector(':scope > .dshm-sec-panel[data-mode="normal"]');
        const close = panel && panel.querySelector('button.dshm-sec-close');
        if (!close || !panel.querySelector('[data-dshm-security-panel="status"]')) return finish('failed');
        if (overlay) return;
        overlay = layers[0];
        overlay.setAttribute('data-dshm-center-open', '');
        overlay.inert = false;
        overlay.removeAttribute('aria-hidden');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        const title = panel.querySelector('[role="tablist"]')?.getAttribute('aria-label');
        if (title) panel.setAttribute('aria-label', title);
        observer.disconnect();
        observer.observe(document.documentElement, { childList: true });
        observer.observe(document.body, { childList: true });
        observer.observe(overlay, { childList: true });
        observer.observe(panel, { attributes: true, attributeFilter: ['data-mode'] });
        clearTimeout(retry);
        clearTimeout(deadline);
        phase = 'ready';
        document.title = 'DSHM_CENTER_READY';
        close.focus();
      } catch (_) { finish('failed'); }
    }
    Object.defineProperty(window, '__DSHM_CENTER_VIEW_STATE__', {
      value: () => { inspect(); return phase; }
    });
    document.addEventListener('focusin', event => {
      if (phase !== 'ready' || !overlay.contains(event.target)) {
        event.stopImmediatePropagation();
        if (phase === 'ready') overlay.querySelector('button.dshm-sec-close')?.focus();
        else event.target.blur?.();
      }
    }, true);
    document.addEventListener('keydown', event => {
      if (phase !== 'ready' || !overlay.contains(event.target)) {
        if (phase === 'ready' && event.key === 'Tab') overlay.querySelector('button.dshm-sec-close')?.focus();
        event.preventDefault(); event.stopImmediatePropagation(); return;
      }
      if (event.key !== 'Tab') return;
      const stops = Array.from(overlay.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex]'))
        .filter(node => node.tabIndex >= 0 && !node.disabled && node.getClientRects().length &&
          !node.closest('[hidden],[inert],[aria-hidden="true"]'));
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (edge && edge === event.target) {
        event.preventDefault(); event.stopImmediatePropagation();
        stops[event.shiftKey ? stops.length - 1 : 0].focus();
      }
    }, true);
    window.addEventListener('pagehide', () => finish('closed'), { once: true });
    window.addEventListener('hashchange', inspect);
    window.addEventListener('popstate', inspect);
    observer.observe(document, { childList: true, subtree: true });
    deadline = setTimeout(() => finish('failed'), 15000);
    function probe() {
      inspect();
      if (phase !== 'pending') return;
      retry = setTimeout(probe, delay);
      delay = Math.min(1000, delay * 2);
    }
    probe();
  })()`;
}
