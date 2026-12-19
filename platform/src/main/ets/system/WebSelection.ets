/**
 * 平板 WebUI 的鼠标拖选垫片。
 *
 * ArkWeb 在带触控的平板形态下没有稳定提供桌面浏览器“按下左键直接拖选文字”的
 * 默认动作，常见表现是拖了没有选区、要长按后才进入选择。这里不改官方组件：
 * 同时监听 Pointer Events（pointerType=mouse）与兼容的 Mouse Events（HDC/部分
 * 鼠标在 ArkWeb 上只稳定产生鼠标事件，且会被标成 firesTouchEvents），把左键
 * 起点和当前点映射为文本 caret，再通过标准 Selection.setBaseAndExtent 设置选区。
 * 官方 ChatView 的 pointerup → selectionchange 逻辑仍会收到选区变化，操作条与
 * 右键复制继续走原路径。
 *
 * 实测物理鼠标在 ArkWeb 上拖动期间的 DOM mousemove 会被 ArkUI 吞掉；因此另开原生
 * 兜底入口 external()：tablet 的 Web.onTouch 把 sourceTool 为鼠标的 Down/Move/Up
 * 组件坐标转发进来，和 DOM 链共用同一套 caret → Selection 逻辑。
 *
 * 仅作用于触控形态（platformForm 为 tablet/phone/foldable），PC 不接管。
 * 纯触摸的 pointerType=touch 不进入拖选；触摸点击合成的 mousedown 没有后续
 * mousemove，不会形成选区。按钮、输入框、文本域、菜单项、滑块、可拖拽物与
 * 滚动条都不进入拖选；普通点击（位移 < 3px）不 preventDefault。
 */

export const WEB_MOUSE_SELECTION_SHIM_JS: string = `(function () {
  if (globalThis.__DSHM_MOUSE_SELECT__) { return; }
  var drag = null;
  var suppressClick = false;
  var suppressTimer = 0;
  var lastResult = 'idle';
  var blockedSelector = 'button,input,textarea,select,summary,option,[contenteditable="false"],[role="button"],[role="tab"],[role="menuitem"],[role="slider"],[role="switch"],[draggable="true"],[data-window-drag],[data-context-menu-trigger]';
  /*
   * 原生右键菜单打开时 ArkUI 会拿走窗口焦点，Chromium 把非活动 Web 的默认选区
   * 渲染成灰色。原生侧在 openMenu 前给 html 临时加 data-dshm-web-menu-open，
   * 这里用作者级 ::selection 在菜单打开期间维持与活动态一致的蓝底白字（实测活动
   * 态为 #2e4b7f / #f9fafb）。菜单关闭由原生摘标记，立刻恢复官方默认样式。
   */
  var menuSelectionCss = 'html[data-dshm-web-menu-open] ::selection {' +
    ' background-color:#2e4b7f !important; color:#f9fafb !important; }';
  try {
    if (typeof document.createElement === 'function') {
      var menuSelectionStyle = document.createElement('style');
      menuSelectionStyle.id = 'dshm-menu-selection-style';
      menuSelectionStyle.textContent = menuSelectionCss;
      var menuSelectionHost = document.head || document.documentElement;
      if (menuSelectionHost && typeof menuSelectionHost.appendChild === 'function') {
        menuSelectionHost.appendChild(menuSelectionStyle);
      }
    }
  } catch (e) { /* 配色样式失败不阻塞拖选 */ }
  function form() {
    try {
      var b = globalThis.__DSHM_BRIDGES__;
      return b && typeof b.platformForm === 'function' ? String(b.platformForm()) : '';
    } catch (e) { return ''; }
  }
  function elementOf(node) {
    if (!node) { return null; }
    return node.nodeType === 1 ? node : (node.parentElement || null);
  }
  function blocked(node) {
    var el = elementOf(node);
    if (el === null || typeof el.closest !== 'function') { return true; }
    try { return el.closest(blockedSelector) !== null; } catch (e) { return true; }
  }
  function selectionAllowed(node) {
    var el = elementOf(node);
    if (el === null || blocked(el)) { return false; }
    for (var n = el; n !== null; n = n.parentElement) {
      var style;
      try { style = getComputedStyle(n); } catch (e) { continue; }
      var userSelect = style ? (style.userSelect || style.webkitUserSelect || '') : '';
      if (userSelect === 'none') { return false; }
    }
    return true;
  }
  /*
   * 把视口坐标变成文本插入点。Chromium 的 caretRangeFromPoint 直接给 Text 节点；
   * 新 API caretPositionFromPoint 在个别 ArkWeb 版本会返回父元素边界，因此优先旧 API，
   * 拿不到文本节点时再回退新 API。
   */
  function caretAt(x, y) {
    var fallback = null;
    try {
      if (typeof document.caretRangeFromPoint === 'function') {
        var range = document.caretRangeFromPoint(x, y);
        if (range && range.startContainer) {
          if (range.startContainer.nodeType === 3) { return { node: range.startContainer, offset: range.startOffset }; }
          fallback = { node: range.startContainer, offset: range.startOffset };
        }
      }
    } catch (e) { /* 回退新 API */ }
    try {
      if (typeof document.caretPositionFromPoint === 'function') {
        var pos = document.caretPositionFromPoint(x, y);
        if (pos && pos.offsetNode && pos.offsetNode.nodeType === 3) { return { node: pos.offsetNode, offset: pos.offset }; }
      }
    } catch (e2) { /* 没有文本 caret */ }
    return fallback;
  }
  function textPoint(x, y) {
    var caret = caretAt(x, y);
    if (caret === null || caret.node === null || caret.node.nodeType !== 3) { return null; }
    if (!selectionAllowed(caret.node)) { return null; }
    return caret;
  }
  function clearSuppressTimer() {
    if (suppressTimer !== 0) { clearTimeout(suppressTimer); suppressTimer = 0; }
  }
  function beginDrag(x, y, kind) {
    clearSuppressTimer();
    suppressClick = false;
    drag = null;
    var f = form();
    if (f === '' || f === 'desktop') { return false; }
    if (globalThis.__DSHM_TOUCH_SCROLLBAR__ && typeof globalThis.__DSHM_TOUCH_SCROLLBAR__.pressed === 'function'
      && globalThis.__DSHM_TOUCH_SCROLLBAR__.pressed() === true) { return false; }
    var anchor = textPoint(x, y);
    if (anchor === null) { return false; }
    drag = { x: x, y: y, node: anchor.node, offset: anchor.offset, moved: false, kind: kind };
    lastResult = 'armed';
    return true;
  }
  /*
   * 原生兜底入口：部分 ArkWeb 版本会把鼠标拖动吞在 ArkUI 层，DOM 只收到零星
   * mousedown/click，收不到连续的 mousemove。tablet 的 Web.onTouch 把鼠标
   * Down/Move/Up 的组件坐标转发到这里（单位 vp），按宽度比换成 CSS px。
   */
  function nativePoint(rawX, rawY) {
    var scale = 1;
    try {
      var b = globalThis.__DSHM_BRIDGES__;
      var vw = b && typeof b.platformViewWidth === 'function' ? Number(b.platformViewWidth()) : -1;
      if (vw > 0 && window.innerWidth > 0) { scale = window.innerWidth / vw; }
    } catch (e) { scale = 1; }
    return { x: rawX * scale, y: rawY * scale };
  }
  function external(phase, rawX, rawY) {
    if (typeof rawX !== 'number' || typeof rawY !== 'number') { return lastResult; }
    var p = nativePoint(rawX, rawY);
    if (phase === 'down') {
      if (drag !== null) { return lastResult; }
      beginDrag(p.x, p.y, 'native');
    } else if (phase === 'move') {
      if (drag !== null && drag.kind === 'native') {
        moveDrag({ clientX: p.x, clientY: p.y, cancelable: false });
      }
    } else if (phase === 'up') {
      if (drag !== null && drag.kind === 'native') {
        upDrag({ clientX: p.x, clientY: p.y, cancelable: false });
      }
    } else if (phase === 'cancel') {
      if (drag !== null && drag.kind === 'native') { cancel(); }
    }
    return lastResult;
  }
  function downPointer(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.isPrimary === false) { return; }
    if (drag !== null && drag.kind === 'mouse') { return; }
    beginDrag(e.clientX, e.clientY, 'pointer');
  }
  function downMouse(e) {
    if (e.button !== 0) { return; }
    /* 真实鼠标通常先发 pointerdown(mouse) 再发 mousedown；已在同一手势中则由 pointer 链负责。 */
    if (drag !== null && drag.kind === 'pointer') { return; }
    beginDrag(e.clientX, e.clientY, 'mouse');
  }
  function applySelection(cur) {
    if (drag === null || cur === null) { return false; }
    try {
      var selection = window.getSelection();
      if (selection === null) { return false; }
      if (typeof selection.setBaseAndExtent === 'function') {
        selection.setBaseAndExtent(drag.node, drag.offset, cur.node, cur.offset);
        return selection.rangeCount > 0 && selection.toString().length > 0;
      }
      var range = document.createRange();
      range.setStart(drag.node, drag.offset);
      range.setEnd(cur.node, cur.offset);
      if (range.collapsed) {
        range = document.createRange();
        range.setStart(cur.node, cur.offset);
        range.setEnd(drag.node, drag.offset);
      }
      selection.removeAllRanges();
      selection.addRange(range);
      return selection.toString().length > 0;
    } catch (e) { return false; }
  }
  function moveDrag(e) {
    if (drag === null) { return; }
    if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 3) { return; }
    /*
     * 鼠标从可选中文字滑到按钮/图标/输入框/user-select:none 等不支持选区的控件上时：
     * 不把那个控件的 DOM 节点当新焦点，也不结束手势。保留上一个有效文字端点（选区
     * 停在最近的有效位置），继续滑回文字区时仍由同一锚点延伸，不会因经过控件而失效。
     * 位移阈值一过就标记 moved：即使整段拖动没有形成非空选区，也吞掉松手后的 click，
     * 避免把“从文字误拖到按钮”意外点成控件动作。
     */
    drag.moved = true;
    var cur = textPoint(e.clientX, e.clientY);
    if (cur !== null) {
      var selected = applySelection(cur);
      if (selected) { lastResult = 'selecting'; }
    }
    if (drag.moved && e.cancelable === true) {
      try { e.preventDefault(); } catch (e2) { /* 被动监听无法阻止时选区已设置 */ }
    }
  }
  function movePointer(e) {
    if (drag !== null && drag.kind === 'pointer') { moveDrag(e); }
  }
  function moveMouse(e) {
    /* pointer 链与 mousedown 链可能同时收到坐标相同的事件；moveDrag 幂等。 */
    if (drag !== null) { moveDrag(e); }
  }
  function armClickSuppress() {
    suppressClick = true;
    clearSuppressTimer();
    suppressTimer = setTimeout(function () { suppressTimer = 0; suppressClick = false; }, 350);
  }
  function finish() {
    if (drag !== null && drag.moved) {
      armClickSuppress();
      lastResult = 'selected';
    } else if (drag !== null) {
      lastResult = 'click';
    }
    drag = null;
  }
  function upDrag(e) {
    if (drag === null) { return; }
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      var cur = textPoint(e.clientX, e.clientY);
      if (cur !== null) { applySelection(cur); }
    }
    var wasMoved = drag.moved;
    finish();
    if (wasMoved && e.cancelable === true) {
      try { e.preventDefault(); } catch (e2) { /* 忽略 */ }
    }
  }
  function upPointer(e) {
    if (drag !== null && drag.kind === 'pointer') { upDrag(e); }
  }
  function cancel() {
    if (drag !== null && drag.moved) { armClickSuppress(); lastResult = 'cancelled'; }
    drag = null;
  }
  /* Pointer Events 覆盖真实鼠标的主路径；Mouse Events 兜底只产生兼容鼠标事件的鼠标输入。 */
  document.addEventListener('pointerdown', downPointer, true);
  document.addEventListener('pointermove', movePointer, { capture: true, passive: false });
  document.addEventListener('pointerup', upPointer, true);
  document.addEventListener('pointercancel', function (e) {
    if (e.pointerType === 'mouse') { cancel(); }
  }, true);
  document.addEventListener('mousedown', downMouse, true);
  document.addEventListener('mousemove', moveMouse, { capture: true, passive: false });
  document.addEventListener('mouseup', upDrag, true);
  window.addEventListener('blur', cancel);
  document.addEventListener('click', function (e) {
    if (!suppressClick) { return; }
    suppressClick = false;
    clearSuppressTimer();
    try {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') { e.stopImmediatePropagation(); }
    } catch (e2) { /* 忽略 */ }
  }, true);
  globalThis.__DSHM_MOUSE_SELECT__ = {
    state: function () { return drag === null ? 'idle' : (drag.moved ? 'selecting' : 'armed'); },
    last: function () { return lastResult; },
    external: external
  };
})();`
