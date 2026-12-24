import { url } from '@kit.ArkTS';

/** Read the active third-party skin in a bounded same-origin document. */
const MAX_SKIN_IMAGE_BYTES: number = 384 * 1024;
export const DESKTOP_WORKSPACE_SKIN_IMAGE_CHARS: number = Math.ceil(MAX_SKIN_IMAGE_BYTES / 3) * 4 + 32;
const FAILED: string =
  '{"state":"failed","backdrop":"","trim":"","sidebarSwag":"","sidebarCorner":"","composerLace":""}';
export const DESKTOP_WORKSPACE_SKIN_STORAGE_SIGNAL_PREFIX: string = '__DSHM_DESKTOP_SKIN_STORAGE__:';
export const DESKTOP_WORKSPACE_SKIN_STORAGE_EVENT: string = 'dshm.desktop.skin.storage.invalidated';

/** Scheme/authority only; never returns launch query credentials. */
export function desktopWorkspaceSkinOrigin(launchUrl: string): string {
  const raw: string = launchUrl.trim();
  if (raw.length === 0 || raw.length > 16384) { return ''; }
  try {
    const parsed = url.URL.parseURL(raw);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname ||
      parsed.username || parsed.password) { return ''; }
    return parsed.origin;
  } catch (_) {
    return '';
  }
}

/**
 * Transparently observe actual localStorage mutations in a trusted same-origin UI.
 * The only signal crossing to ArkTS is a fixed marker plus a document epoch; keys,
 * values, cookies and launch credentials stay in the browser context.
 */
export function desktopWorkspaceSkinStorageSignalScript(origin: string, epoch: string): string {
  if (origin.length === 0 || epoch.length === 0) { return ''; }
  const expectedOrigin: string = JSON.stringify(origin);
  const signal: string = JSON.stringify(DESKTOP_WORKSPACE_SKIN_STORAGE_SIGNAL_PREFIX + epoch);
  return `(function () {
    try {
      if (window !== window.top || location.origin !== ${expectedOrigin}) return;
      var store = window.localStorage;
      if (!store) return;
      function signalChange() {
        console.info(${signal});
      }
      function replace(method, makeWrapper) {
        var descriptor = Object.getOwnPropertyDescriptor(Storage.prototype, method);
        if (!descriptor || !descriptor.configurable || typeof descriptor.value !== 'function') return;
        Object.defineProperty(Storage.prototype, method, {
          configurable: descriptor.configurable,
          enumerable: descriptor.enumerable,
          writable: true,
          value: makeWrapper(descriptor.value)
        });
      }
      replace('setItem', function (original) {
        return function (key, value) {
          var tracked = this === store && typeof key === 'string';
          var previous = tracked ? store.getItem(key) : null;
          var result = original.call(this, key, value);
          if (tracked && previous !== store.getItem(key)) signalChange();
          return result;
        };
      });
      replace('removeItem', function (original) {
        return function (key) {
          var tracked = this === store && typeof key === 'string';
          var existed = tracked && store.getItem(key) !== null;
          var result = original.call(this, key);
          if (existed) signalChange();
          return result;
        };
      });
      replace('clear', function (original) {
        return function () {
          var changed = this === store && store.length > 0;
          var result = original.call(this);
          if (changed) signalChange();
          return result;
        };
      });
    } catch (_) {}
  })();`;
}

export function desktopWorkspaceSkinStart(origin: string, appearance: string, clearWhenMissing: boolean = false): string {
  return `(function () {
    if (window.top !== window || location.origin !== ${JSON.stringify(origin)}) return;
    globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'workspace-skin';
    const appearance = ${JSON.stringify(appearance)};
    const limit = ${MAX_SKIN_IMAGE_BYTES};
    let result = { state: 'pending', backdrop: '', trim: '', sidebarSwag: '', sidebarCorner: '', composerLace: '' };
    let fetching = false;
    let missingArtCount = 0;

    function hideWorkbench() {
      if (!document.documentElement) return false;
      const style = document.createElement('style');
      style.textContent = '#root,body::before,body::after{display:none!important}';
      (document.head || document.documentElement).appendChild(style);
      return true;
    }
    if (!hideWorkbench()) document.addEventListener('readystatechange', hideWorkbench, { once: true });

    function asset(value) {
      const match = /^url\\(["']?(.*?)["']?\\)$/.exec(value.trim());
      if (!match) return null;
      const base = new URL('skin-assets/maid-atelier/', document.baseURI);
      const url = new URL(match[1], document.baseURI);
      const name = url.pathname.slice(base.pathname.length);
      if (base.origin !== location.origin || url.origin !== location.origin || url.username || url.password ||
          url.search || url.hash || !url.pathname.startsWith(base.pathname) ||
          !/^[0-9a-f]{64}\\.(webp|png|jpg)$/.test(name)) return null;
      return url;
    }

    async function readImage(url) {
      const response = await fetch(url, { credentials: 'same-origin', redirect: 'error' });
      const mime = url.pathname.endsWith('.webp') ? 'image/webp' :
        (url.pathname.endsWith('.png') ? 'image/png' : 'image/jpeg');
      if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0].trim() !== mime ||
          Number(response.headers.get('Content-Length')) > limit || !response.body) throw Error('skin asset');
      const reader = response.body.getReader();
      const chunks = [];
      let bytes = 0;
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > limit) throw Error('skin asset size');
          chunks.push(part.value);
        }
      } finally {
        if (bytes > limit) await reader.cancel();
        reader.releaseLock();
      }
      if (!bytes) throw Error('empty skin asset');
      return new Promise((resolve, reject) => {
        const file = new FileReader();
        file.onload = () => resolve(file.result);
        file.onerror = () => reject(file.error);
        file.readAsDataURL(new Blob(chunks, { type: mime }));
      });
    }

    function begin() {
      const body = document.body;
      if (!body?.hasAttribute('data-dsh-maid-atelier')) {
        if (${clearWhenMissing ? 'true' : 'false'} && ++missingArtCount >= 3) result.state = 'none';
        return;
      }
      if ((appearance === 'dark' || appearance === 'light') &&
          body.hasAttribute('data-ds-dark-theme') !== (appearance === 'dark')) {
        body.toggleAttribute('data-ds-dark-theme', appearance === 'dark');
        return;
      }
      const style = getComputedStyle(body);
      const backdrop = asset(style.getPropertyValue('--maid-palace-art'));
      if (!backdrop) {
        if (${clearWhenMissing ? 'true' : 'false'} && ++missingArtCount >= 3) result.state = 'none';
        return;
      }
      missingArtCount = 0;
      const laceOff = document.documentElement?.getAttribute('data-maid-sidebar-lace') === 'off';
      const optional = (value) => {
        const url = asset(value);
        return url ? readImage(url).catch(() => '') : '';
      };
      fetching = true;
      Promise.all([
        readImage(backdrop),
        optional(style.getPropertyValue('--maid-top-trim-art')),
        laceOff ? '' : optional(style.getPropertyValue('--maid-sidebar-swag-art')),
        optional(style.getPropertyValue('--maid-sidebar-corner-art')),
        optional(style.getPropertyValue('--maid-composer-lace-art'))
      ]).then(([background, ornament, swag, corner, lace]) => {
        result = { state: 'ready', backdrop: background, trim: ornament, sidebarSwag: swag, sidebarCorner: corner, composerLace: lace };
        fetching = false;
      }).catch(() => { fetching = false; result.state = 'failed'; });
    }

    Object.defineProperty(globalThis, '__DSHM_WORKSPACE_SKIN_READ__', { value: () => {
      try {
        if (!fetching && (result.state === 'pending' ||
            (result.state === 'none' && ${clearWhenMissing ? 'true' : 'false'}))) {
          if (result.state === 'none') result.state = 'pending';
          begin();
        }
        return JSON.stringify(result);
      } catch (_) { return '${FAILED}'; }
    } });
  })();`;
}

export const DESKTOP_WORKSPACE_SKIN_READ: string =
  `(typeof globalThis.__DSHM_WORKSPACE_SKIN_READ__ === 'function' ? globalThis.__DSHM_WORKSPACE_SKIN_READ__() : '${FAILED}')`;
