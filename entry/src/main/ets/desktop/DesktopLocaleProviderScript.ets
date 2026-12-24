// Capture the bundled locale service at module activation and project its directory and title.
export const DESKTOP_LOCALE_MAX_OPTIONS: number = 256;
// Preserve the previous maximum total label length (256 options of 64 UTF-16 units).
export const DESKTOP_LOCALE_LABEL_BUDGET: number = DESKTOP_LOCALE_MAX_OPTIONS * 64;

// <dsh-locale-provider-script>
export const DESKTOP_LOCALE_PROVIDER_SCRIPT: string = `(() => {
  'use strict';
  if (window.top !== window) { return; }
  var MODULE_ID = '@deepseek-ai/dsh-client-locale';
  var SETTINGS_NAMESPACE = 'settings.locale';
  var TITLE_KEY = 'language.title';
  var MAX_OPTIONS = ${DESKTOP_LOCALE_MAX_OPTIONS};
  var MAX_ID = 35;
  var LABEL_BUDGET = ${DESKTOP_LOCALE_LABEL_BUDGET};
  var MAX_TITLE = 80;
  var face = null;
  var fiber = null;
  // waiting = 还没见到 provide；linked = 已捕获真实 LocaleFace；locked = 本页无法观察
  var boot = 'waiting';

  function text(value, limit) {
    return typeof value === 'string' && value.length > 0 && value.length <= limit;
  }

  function shortenLabel(label, limit) {
    if (label.length <= limit) { return label; }
    var trimmed = label.trim();
    if (trimmed.length <= limit) { return trimmed; }
    var end = limit - 1;
    var last = trimmed.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) { end--; }
    return trimmed.slice(0, end) + '…';
  }

  function fitLabels(options, totalLength) {
    if (totalLength <= LABEL_BUDGET) { return; }
    // Reserve shorter labels before sharing the remaining space among longer labels.
    var lengths = options.map(function (option) { return option.label.length; });
    lengths.sort(function (left, right) { return left - right; });
    var remaining = LABEL_BUDGET;
    for (var index = 0; index < lengths.length; index++) {
      var limit = Math.floor(remaining / (lengths.length - index));
      if (lengths[index] > limit) {
        for (var row = 0; row < options.length; row++) {
          options[row].label = shortenLabel(options[row].label, limit);
        }
        return;
      }
      remaining -= lengths[index];
    }
  }

  /* 只在 provide('locale', ...) 处调用：确认拿到的是真实 LocaleFace，而不是某个同形对象。 */
  function capture(ctx, value) {
    if (!value || typeof value !== 'object') { return; }
    if (typeof value.getSnapshot !== 'function' || typeof value.subscribe !== 'function' ||
      typeof value.bind !== 'function') { return; }
    face = value;
    fiber = ctx && ctx.fiber ? ctx.fiber : null;
    boot = 'linked';
  }

  function readTitle() {
    try {
      var lookup = face.bind(SETTINGS_NAMESPACE);
      var title = typeof lookup === 'function' ? lookup(TITLE_KEY) : '';
      return typeof title === 'string' ? title : '';
    } catch (error) {
      return '';
    }
  }

  function read() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return '{"state":"hidden"}';
    }
    if (boot === 'locked') { return '{"state":"unavailable"}'; }
    if (face === null) { return '{"state":"missing"}'; }
    // 插件被 dispose 后 ctx.fiber.uid 会变成 null：这是「还拿着对象但已失效」的唯一判据。
    if (fiber !== null) {
      try {
        if (fiber.uid === null) { face = null; fiber = null; boot = 'waiting'; return '{"state":"stale"}'; }
      } catch (error) { }
    }
    var state;
    try {
      state = face.getSnapshot();
    } catch (error) {
      face = null; fiber = null; boot = 'waiting';
      return '{"state":"stale"}';
    }
    if (!state || typeof state !== 'object' || !Array.isArray(state.locales)) { return '{"state":"weak"}'; }
    if (state.locales.length === 0 || state.locales.length > MAX_OPTIONS) { return '{"state":"weak"}'; }
    var revision = state.revision;
    if (typeof revision !== 'number' || !isFinite(revision) || revision < 0 || Math.floor(revision) !== revision) {
      return '{"state":"weak"}';
    }
    if (!text(state.active, MAX_ID)) { return '{"state":"weak"}'; }
    var active = state.active;
    var options = [];
    var activeIndex = -1;
    var labelLength = 0;
    for (var index = 0; index < state.locales.length; index++) {
      var row = state.locales[index];
      if (!row || typeof row !== 'object') { return '{"state":"weak"}'; }
      if (!text(row.id, MAX_ID) || typeof row.label !== 'string' || row.label.trim().length === 0) {
        return '{"state":"weak"}';
      }
      var option = { id: row.id, label: row.label };
      if (typeof row.fallback === 'string') {
        if (!text(row.fallback, MAX_ID)) { return '{"state":"weak"}'; }
        option.fallback = row.fallback;
      } else if (row.fallback !== undefined && row.fallback !== null) {
        return '{"state":"weak"}';
      }
      if (row.id === active) { activeIndex = options.length; }
      labelLength += option.label.length;
      options.push(option);
    }
    if (activeIndex < 0) { return '{"state":"weak"}'; }
    fitLabels(options, labelLength);
    var title = readTitle();
    if (title.length > MAX_TITLE) { return '{"state":"weak"}'; }
    if (title.length === 0) { title = shortenLabel(options[activeIndex].label, MAX_TITLE); }
    return JSON.stringify({
      state: 'live', revision: revision, active: active, title: title, options: options
    });
  }

  try {
    // 不可枚举 + 不可写：页面枚举 globalThis 时看不到它，也没有任何原生方法挂在上面。
    Object.defineProperty(window, '__dshLocaleProvider', {
      value: { read: read }, configurable: false, enumerable: false, writable: false
    });
  } catch (error) {
    return;
  }

  var property = '__ModuleLoader__';
  if (Object.prototype.hasOwnProperty.call(window, property)) {
    // 装载器已存在 ⇒ 本页无法再观察（不补装、不劫持现成装载器）。
    boot = 'locked';
    return;
  }

  var profiled = new WeakSet();

  function observe(registration) {
    if (!registration || registration.id !== MODULE_ID || profiled.has(registration)) { return registration; }
    var factory = registration.factory;
    if (typeof factory !== 'function') { return registration; }
    var traced = Object.assign({}, registration);
    traced.factory = function (require) {
      var exports = factory(require);
      if (!exports || typeof exports.apply !== 'function') { return exports; }
      var apply = exports.apply;
      var observed = function (ctx) {
        var provide = ctx ? ctx.provide : undefined;
        var scoped = ctx;
        if (typeof provide === 'function') {
          // 只把 provide 换成旁观版，其余成员原样透传（与原 apply 的语义完全一致）。
          scoped = new Proxy(ctx, { get: function (target, name) {
            if (name === 'provide') {
              return function (key, value) {
                var result = Reflect.apply(provide, target, [key, value]);
                if (key === 'locale') { capture(target, value); }
                return result;
              };
            }
            var member = Reflect.get(target, name, target);
            return typeof member === 'function' ? member.bind(target) : member;
          } });
        }
        return Reflect.apply(apply, this, [scoped]);
      };
      return Object.defineProperty(exports, 'apply', { value: observed, configurable: true, writable: true });
    };
    profiled.add(registration);
    return traced;
  }

  var current = null;
  try {
    Object.defineProperty(window, property, {
      configurable: true,
      get: function () { return current; },
      set: function (loader) {
        current = loader;
        if (!loader || typeof loader.load !== 'function') { return; }
        var callback = loader.load;
        Object.defineProperty(loader, 'load', {
          configurable: true,
          get: function () {
            return function (registration) { return Reflect.apply(callback, this, [observe(registration)]); };
          },
          set: function (next) { callback = next; }
        });
      }
    });
  } catch (error) {
    boot = 'locked';
  }
})();`;
// </dsh-locale-provider-script>

/**
 * 原生侧每次采样执行的表达式。
 *
 * 用 IIFE 包一层的原因：`runJavaScript` 的返回值必须始终是一段可解析的 JSON 文本 ——
 * 探针对象不存在（脚本被同源闸门挡掉、或本页装载器已存在）时不能抛异常，否则每次轮询
 * 都要走一次 reject 分支，日志里全是噪声。
 */
export const DESKTOP_LOCALE_PROVIDER_READ: string = `(function () {
  try {
    if (window.__dshLocaleProvider && typeof window.__dshLocaleProvider.read === 'function') {
      return window.__dshLocaleProvider.read();
    }
  } catch (error) { }
  return '{"state":"unavailable"}';
})()`;
