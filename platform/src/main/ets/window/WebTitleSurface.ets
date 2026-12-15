// Web 直接铺到顶边，侧栏、引导和所有遮罩都由原页面绘制。
// 只有与系统三键相交的工具栏让位。用比例换算 ArkUI vp 和 CSS px。
export const WEB_TITLE_SURFACE_JS: string = `(function () {
  if (window !== window.top || location.hostname !== '127.0.0.1' || globalThis.__DSHM_TITLE_SURFACE__) return;
  globalThis.__DSHM_TITLE_SURFACE__ = true;
  var dragHeight = 0;
  // 只报告真实按下命中的空白，不修改网页事件，也不轮询 DOM。
  document.addEventListener('pointerdown', function (event) {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0 ||
        event.clientY >= dragHeight || !(event.target instanceof Element)) return;
    var el = event.target;
    if (el.closest('button,a,input,textarea,select,summary,[contenteditable],[draggable="true"],' +
        '[role="button"],[role="link"],[role="tab"],[role="menu"],[role="dialog"],[role="slider"],' +
        '[role="separator"],[role="presentation"],[data-window-drag-exclude],[aria-modal="true"]')) return;
    var cursor = getComputedStyle(el).cursor;
    if (cursor !== 'auto' && cursor !== 'default' && cursor !== 'grab' && cursor !== 'move') return;
    var bridge = globalThis.__DSHM_BRIDGES__;
    if (bridge && typeof bridge.allowTitleDrag === 'function') bridge.allowTitleDrag();
  }, true);

  var style = document.createElement('style');
  style.id = 'dshm-title-surface';
  style.textContent = [
    // RC2 会话面板未挂载时，不为停靠探针预留右侧空间。
    '.dshm-frame [data-conversation-content]:has([data-session-panel-reserve]):not(:has([data-session-panel])) {',
    '  --dsh-chat-end-reserve:0px;',
    '}',
    // 保留交互区的安全间距。侧栏背景延伸穿过上下留白，随收起/拖宽自动对齐。
    'html[data-dshm-safe] .dshm-frame {box-sizing:border-box;padding-block:var(--dshm-safe-top) var(--dshm-safe-bottom);}',
    'html[data-dshm-safe] .dshm-frame > .dshm-sbcol {box-sizing:border-box;',
    '  margin-block:calc(0px - var(--dshm-safe-top)) calc(0px - var(--dshm-safe-bottom));',
    '  padding-block:var(--dshm-safe-top) var(--dshm-safe-bottom);',
    '  background:var(--dsw-specific-sidebar-fill);}',
    'html[data-dshm-safe] .dshm-frame:not([data-sidebar-drawer]) > .dshm-sbcol {box-shadow:none;border-right:0;}',
    // 左侧品牌按钮原来 flex:1 吞掉整行。按钮只包住标识，余下空间可起拖。
    'html[data-dshm-decor] .dshm-sbcol :has(> [data-window-drag]) {padding-top:0;}',
    'html[data-dshm-decor] .dshm-sbcol [data-window-drag] {height:var(--dshm-decor-height);padding-block:0;}',
    'html[data-dshm-decor] .dshm-sbcol [data-window-drag] > button:has(> span[aria-hidden="true"]) {',
    '  flex:0 1 auto;margin-right:auto;',
    '}',
    // 会话工具行最小高度 30px，另计 1px 分隔线。上下等分剩余空间，图标中心对齐原生装饰区中线。
    'html[data-dshm-decor] header[data-window-drag]:has(> [data-conversation-header-leading]) {',
    '  padding-block:max(0px, calc((var(--dshm-decor-height) - 31px) / 2));',
    '}',
    'html[data-dshm-decor] [data-rightbar-col],',
    'html[data-dshm-decor] [data-global-panel] { margin-top:var(--dshm-decor-height); }',
    'html[data-dshm-decor] [data-rightbar-collapsed] header[data-window-drag]:has(> [data-conversation-header-leading]) {',
    '  padding-right:var(--dshm-decor-right);',
    '}',
    '@media(max-width:720px){',
    '  html[data-dshm-decor] [data-rightbar-collapsed] header[data-window-drag]:has(> [data-conversation-header-leading]) {',
    '    margin-top:var(--dshm-decor-height);padding-right:12px;',
    '  }',
    '}'
  ].join(' ');
  function sync() {
    var root = document.documentElement;
    var bridge = globalThis.__DSHM_BRIDGES__;
    if (!root || !bridge || typeof bridge.titleButtonInset !== 'function') return;
    if (!style.isConnected) (document.head || root).appendChild(style);
    var width = bridge.platformViewWidth();
    var scale = width > 0 ? innerWidth / width : 1;
    var inset = bridge.titleButtonInset();
    if (typeof bridge.tabletSafeArea === 'function') {
      var edges = bridge.tabletSafeArea().split(',').map(Number);
      root.style.setProperty('--dshm-safe-top', edges[0] * scale + 'px');
      root.style.setProperty('--dshm-safe-bottom', edges[1] * scale + 'px');
      root.toggleAttribute('data-dshm-safe', !inset && (edges[0] > 0 || edges[1] > 0));
    }
    if (inset <= 0) {
      dragHeight = 0;
      root.removeAttribute('data-dshm-decor');
      return;
    }
    root.style.setProperty('--dshm-decor-right', Math.ceil(inset * scale) + 'px');
    dragHeight = Math.ceil(38 * scale);
    root.style.setProperty('--dshm-decor-height', dragHeight + 'px');
    root.setAttribute('data-dshm-decor', '');
  }
  window.addEventListener('resize', sync);
  window.addEventListener('dshm-decor-change', sync);
  window.addEventListener('pageshow', sync);
  document.addEventListener('DOMContentLoaded', sync);
  sync();
})();`;
