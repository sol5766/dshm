/**
 * Mirrors the workbench account menu into the native shell after the upstream
 * menu opens. Keep the original buttons as the owners of their actions.
 */
export const ACCOUNT_MENU_SHIM_JS: string = `(function () {
  if (window.top !== window || !/^http:\\/\\/127\\.0\\.0\\.1:[0-9]+$/.test(location.origin) ||
    window.__DSHM_ACCOUNT_MENU__) { return; }

  // 登录与未登录的账号按钮属性不同（signed-in 时没有 data-signed-out）；按菜单语义兜底匹配。
  var triggerSelector = 'button[data-collapsed][aria-haspopup="menu"]';
  var menuSelector = '[role="menu"]';
  var itemSelector = 'button[role="menuitem"]';
  var active = null;
  var requestId = 0;

  function findMenu(before) {
    var menus = Array.from(document.querySelectorAll(menuSelector)).filter(function (menu) {
      return before.indexOf(menu) < 0 && menu.getBoundingClientRect().width > 0;
    });
    if (menus.length !== 1) { return null; }
    var node = menus[0];
    var items = Array.from(node.querySelectorAll(itemSelector));
    // 菜单项数量随登录态/版本变化（未登录 3 项，已登录可能 3-5 项），不能写死 ===3。
    if (items.length < 2 || items.length > 8 || items.some(function (item) {
      return item.disabled || item.closest(menuSelector) !== node ||
        item.getAttribute('aria-disabled') === 'true' || item.hasAttribute('aria-haspopup');
    })) { return null; }
    var labels = items.map(function (item) {
      // The shortcut and decorative glyphs are separate from the item label.
      var label = item.querySelector('span[class*="itemLabel"]');
      return label ? label.textContent.trim() : String(item.textContent || '').trim();
    });
    if (labels.some(function (label) { return !label || label.length > 80; }) ||
      new Set(labels).size !== labels.length) { return null; }
    // 只认账号菜单（含设置/反馈/登录/退出登录/账号等语义项），避免误改其它菜单。
    var hints = ['设置', '意见反馈', '登录', '退出登录', '账号', '关于dshm', 'settings', 'feedback', 'sign out', 'log out', 'account'];
    var looksAccount = labels.some(function (label) {
      var lower = label.toLowerCase();
      return hints.some(function (hint) { return lower.indexOf(hint) >= 0; });
    });
    if (!looksAccount) { return null; }
    return { node: node, items: items, labels: labels };
  }

  // 系统材质不可用时保留 Web 菜单。单独创建按钮，绝不复用登录/退出按钮的事件。
  function addAbout(trigger, menu) {
    var b = window.__DSHM_BRIDGES__;
    if (!b || typeof b.openProjectAbout !== 'function' || menu.node.querySelector('[data-dshm-about]')) return;
    var last = menu.items[menu.items.length - 1];
    var item = document.createElement('button');
    item.type = 'button';
    item.className = menu.items[0].className;
    item.setAttribute('role', 'menuitem');
    item.setAttribute('data-dshm-about', '');
    var label = document.createElement('span');
    var sourceLabel = last.querySelector('span[class*="itemLabel"]') || last.querySelector('span');
    if (sourceLabel) { label.className = sourceLabel.className; }
    label.textContent = '关于DSHM';
    // 克隆原菜单图标容器，换成信息圆环图标，保持与设置/反馈/登录同一视觉体系。
    var sourceIcon = menu.items[0].querySelector('svg');
    if (sourceIcon) {
      var icon = sourceIcon.cloneNode(true);
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke-width', '1');
      icon.setAttribute('aria-hidden', 'true');
      /* 与 DSH 原生 product icon 'info-outline' 的 1px 描边风格一致。 */
      icon.innerHTML = '<circle vector-effect="non-scaling-stroke" cx="8" cy="8" r="6.5" stroke="currentColor"></circle>'
        + '<path vector-effect="non-scaling-stroke" d="M8 7V11M8 4.5V5.5" stroke="currentColor"></path>';
      item.appendChild(icon);
    }
    item.appendChild(label);
    item.addEventListener('click', function (event) {
      event.stopPropagation();
      if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
      b.openProjectAbout();
    });
    last.after(item);
  }

  /*
   * PC/2in1 语音伴随入口：只有 entry 壳提供 openCompanion 时才追加（phone/tablet 没有该方法）。
   */
  function addCompanion(trigger, menu) {
    var b = window.__DSHM_BRIDGES__;
    if (!b || typeof b.openCompanion !== 'function' || menu.node.querySelector('[data-dshm-companion]')) return;
    var last = menu.items[menu.items.length - 1];
    var item = document.createElement('button');
    item.type = 'button';
    item.className = menu.items[0].className;
    item.setAttribute('role', 'menuitem');
    item.setAttribute('data-dshm-companion', '');
    var label = document.createElement('span');
    var lastLabel = last.querySelector('span[class*="itemLabel"]') || last.querySelector('span');
    if (lastLabel) { label.className = lastLabel.className; }
    label.textContent = '语音伴随';
    var sourceIcon = menu.items[0].querySelector('svg');
    if (sourceIcon) {
      var icon = sourceIcon.cloneNode(true);
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke-width', '1');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = '<rect vector-effect="non-scaling-stroke" x="6" y="2.2" width="4" height="7" rx="2" stroke="currentColor"></rect>'
        + '<path vector-effect="non-scaling-stroke" d="M3.8 7.6a4.2 4.2 0 0 0 8.4 0M8 11.8V14M5.6 14h4.8" stroke="currentColor"></path>';
      item.appendChild(icon);
    }
    item.appendChild(label);
    item.addEventListener('click', function (event) {
      event.stopPropagation();
      if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
      b.openCompanion();
    });
    var about = menu.node.querySelector('[data-dshm-about]');
    if (about) { about.before(item); } else { last.after(item); }
  }

  /*
   * 手机端原生界面风格入口：只有原生壳提供 openUiStyleSwitch 时才追加
   *（entry/tablet 没有该方法，菜单保持原样）。
   */
  function addUiStyle(trigger, menu) {
    var b = window.__DSHM_BRIDGES__;
    if (!b || typeof b.openUiStyleSwitch !== 'function' || menu.node.querySelector('[data-dshm-ui-style]')) return;
    var last = menu.items[menu.items.length - 1];
    var item = document.createElement('button');
    item.type = 'button';
    item.className = menu.items[0].className;
    item.setAttribute('role', 'menuitem');
    item.setAttribute('data-dshm-ui-style', '');
    var label = document.createElement('span');
    var lastLabel = last.querySelector('span[class*="itemLabel"]') || last.querySelector('span');
    if (lastLabel) { label.className = lastLabel.className; }
    label.textContent = '界面风格';
    var sourceIcon = menu.items[0].querySelector('svg');
    if (sourceIcon) {
      var icon = sourceIcon.cloneNode(true);
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke-width', '1');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = '<path vector-effect="non-scaling-stroke" d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor"></path>'
        + '<circle vector-effect="non-scaling-stroke" cx="5.5" cy="4" r="1.4" fill="currentColor" stroke="none"></circle>'
        + '<circle vector-effect="non-scaling-stroke" cx="10.5" cy="8" r="1.4" fill="currentColor" stroke="none"></circle>'
        + '<circle vector-effect="non-scaling-stroke" cx="6.5" cy="12" r="1.4" fill="currentColor" stroke="none"></circle>';
      item.appendChild(icon);
    }
    item.appendChild(label);
    item.addEventListener('click', function (event) {
      event.stopPropagation();
      if (trigger.getAttribute('aria-expanded') === 'true') trigger.click();
      b.openUiStyleSwitch();
    });
    var anchor = menu.node.querySelector('[data-dshm-about]') || last;
    anchor.after(item);
  }

  /*
   * 菜单出现时机由官方 React 决定：平板宽侧栏 + 系统材质下可能比手机慢几帧，
   * 旧值 4 帧（约 64ms）会把「关于DSHM」漏掉。这里给足 ~1s 的观察窗口，且不再要求
   * 触发器必须位于 .dshm-sbcol 内（平板档布局/签名可能与手机不同）。
   */
  function whenOpen(trigger, before, visit, frames) {
    requestAnimationFrame(function () {
      if (!trigger.isConnected) { return; }
      var found = trigger.getAttribute('aria-expanded') === 'true' ? findMenu(before) : null;
      if (found) { visit(found); }
      else if (frames > 1) { whenOpen(trigger, before, visit, frames - 1); }
    });
  }

  // Desktop already owns capture and replay. Share the fallback button without a second click listener.
  if (window.__DSHM_ACTION_MENU__) {
    window.__DSHM_ACTION_MENU__.addAccountAbout = addAbout;
    return;
  }

  document.addEventListener('click', function (event) {
    if (!event.isTrusted || active || !(event.target instanceof Element)) { return; }
    var trigger = event.target.closest(triggerSelector);
    if (!trigger || trigger.getAttribute('aria-expanded') !== 'false') { return; }
    var b = window.__DSHM_BRIDGES__;
    if (!b || (typeof b.openWebAccountMenu !== 'function' && typeof b.openProjectAbout !== 'function')) { return; }
    var before = Array.from(document.querySelectorAll(menuSelector));
    var id = ++requestId;
    whenOpen(trigger, before, function (menu) {
      if (id !== requestId || active) { return; }
      var rect = trigger.getBoundingClientRect();
      var accepted = false;
      if (typeof b.openWebAccountMenu === 'function') {
        try {
          accepted = b.openWebAccountMenu(id, Math.max(0, rect.left) / window.innerWidth,
            Math.max(0, rect.top) / window.innerHeight, menu.labels[0], menu.labels[1], menu.labels[2]) === true;
        } catch (e) { accepted = false; }
      }
      /* 手机端没有原生账号菜单：走 Web 菜单兜底，追加独立的「关于DSHM」与「界面风格」项。 */
      if (!accepted) { addAbout(trigger, menu); addCompanion(trigger, menu); addUiStyle(trigger, menu); return; }
      active = { id: id, trigger: trigger, menu: menu, visibility: menu.node.style.visibility };
      menu.node.style.visibility = 'hidden';
    }, 90);
  }, true);

  window.__DSHM_ACCOUNT_MENU__ = {
    finish: function (id, action) {
      if (!active || id !== active.id) { return; }
      var entry = active;
      active = null;
      entry.menu.node.style.visibility = entry.visibility;
      if (!entry.trigger.isConnected) { return; }
      if (entry.menu.node.isConnected && entry.trigger.getAttribute('aria-expanded') === 'true') {
        if (action === -2) { addAbout(entry.trigger, entry.menu); addCompanion(entry.trigger, entry.menu); addUiStyle(entry.trigger, entry.menu); }
        else if (action === -1) { entry.trigger.click(); }
        else if (action >= 0) {
          var item = entry.menu.items[action];
          if (item && item.isConnected && !item.disabled && item.getAttribute('aria-disabled') !== 'true') { item.click(); }
        }
        return;
      }
      if (action < -2 || action === -1 || entry.trigger.getAttribute('aria-expanded') !== 'false') { return; }
      // Some Web versions dismiss the source menu when native focus moves.
      var before = Array.from(document.querySelectorAll(menuSelector));
      entry.trigger.click();
      if (action === -2) {
        whenOpen(entry.trigger, before, function (menu) { addAbout(entry.trigger, menu); addCompanion(entry.trigger, menu); addUiStyle(entry.trigger, menu); }, 90);
      } else if (action >= 0) {
        whenOpen(entry.trigger, before, function (menu) {
          if (requestId === id && menu.labels.join('\\n') === entry.menu.labels.join('\\n') && menu.items[action]) {
            menu.items[action].click();
          }
        }, 90);
      }
    }
  };
})();
`;
