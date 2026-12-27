'use strict';

// 原生导航标签和浏览器地址栏的局部复核。
const unsafe = /密码|授权|转账|提交|付款|支付|购买|删除|发送|确认|登录|允许|验证码|取消|卸载|清空|转出|退出|重置|\b(pay|delete|submit|send|confirm|allow|purchase|password|login|reset)\b/i;
const modal = /dialog|popup|menuitem|password|overlay|actionsheet|alert/i;
const off = v => v === false || v === 'false' || v === 0 || v === '0';
const name = n => String(n.text || '').trim() || String(n.label || '').trim();
const inside = (a, b) => a.l >= b.l && a.t >= b.t && a.r <= b.r && a.b <= b.b;
const contains = (a, x, y) => a && x >= a.l && x < a.r && y >= a.t && y < a.b;

function box(bounds) {
  const m = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(bounds);
  if (!m) return null;
  const [, l, t, r, b] = m.map(Number);
  return [l, t, r, b].every(Number.isSafeInteger) && r > l && b > t ? { l, t, r, b } : null;
}

// PC 模式下地址栏布局可能宽于可见窗口。组件必须来自原生工具栏，网页同名输入框不算。
function browserAddress(frame) {
  if (frame?.bundle !== 'com.huawei.hmos.browser' || !frame.ok || !frame.window?.id ||
      frame.window.focused !== true || frame.window.bundle !== frame.bundle || frame.accessibilityDoubleTap) return null;
  const nodes = frame.nodes;
  const find = key => nodes.filter(n => n.componentId === key && !n.webRootId);
  const fields = nodes.filter(n => n.type === 'TextInput' && n.id && n.componentId && !n.webRootId &&
    n.clickable === true && find('location_bar_' + n.componentId).length === 1);
  const holders = find('pc_search_box_in_location');
  if (fields.length !== 1 || holders.length !== 1) return null;
  const field = fields[0], holder = holders[0], bar = find('location_bar_' + field.componentId)[0];
  if (find(field.componentId).length !== 1 || nodes.indexOf(bar) >= nodes.indexOf(holder) ||
      nodes.indexOf(holder) >= nodes.indexOf(field) || [bar, holder, field].some(n =>
        !n.id || String(n.visible) !== 'true' || String(n.enabled) !== 'true')) return null;
  const region = box(field.bounds), row = box(holder.bounds), strip = box(bar.bounds);
  const win = box(frame.window.bounds);
  if (!region || !row || !strip || !win || !inside(region, row) || !inside(row, strip) ||
      !contains(win, Math.floor((region.l + region.r) / 2), Math.floor((region.t + region.b) / 2))) return null;
  return field;
}

// 唯一空网页根可在两次读帧之间换编号。只允许点击其上方的地址栏，绝不据此点击网页。
function addressHit(frame, p) {
  if (p.action !== 'tap' || p.text !== undefined || p.doubleClick || p.double_click || p.beats ||
      !Number.isSafeInteger(p.x) || !Number.isSafeInteger(p.y)) return false;
  const field = browserAddress(frame);
  if (!field || !contains(box(frame.window.bounds), p.x, p.y) || !contains(box(field.bounds), p.x, p.y)) return false;
  const web = frame.nodes.filter(n => n.webRootId || n.type === 'rootWebArea');
  const root = web[0];
  if (web.length !== 1 || root.type !== 'rootWebArea' || root.webRootId !== root.id ||
      !box(root.bounds) || box(root.bounds).t < box(field.bounds).b) return false;
  return !frame.nodes.some(n => n !== field && (modal.test(n.type) ||
    (contains(box(n.bounds), p.x, p.y) && (n.clickable || /^(Text|Image|Button|TextInput|TextField)$/i.test(n.type)))));
}

function navigation(node, bundle) {
  if (node?.clickable !== true || !node.id || !name(node) || off(node.visible) || off(node.enabled)) return false;
  if (/^(?:Tab|TabItem|TabBar|TabBarItem|NavigationBarItem)$/i.test(node.type)) return true;
  // 某些时钟版本将导航项暴露为普通容器。这里只允许切换标签。
  return bundle === 'com.huawei.hmos.clock' && /^(?:Column|Row|Stack|Flex|Button)$/i.test(node.type)
    && /^(?:闹钟|世界时钟|秒表|计时器)$/.test(name(node));
}

function distantDecoration(n, from, to, target) {
  if (!from || !to || n.type !== 'Image' || !n.id || n.clickable !== false || name(n) ||
      [n.focusable, n.focused].some(v => v != null && !off(v))) return false;
  // 比较移动扫过的整个矩形，防止只看两个端点而漏掉经过目标的图片。
  return Math.max(from.r, to.r) <= target.l - 16 || Math.min(from.l, to.l) >= target.r + 16 ||
    Math.max(from.b, to.b) <= target.t - 16 || Math.min(from.t, to.t) >= target.b + 16;
}

function localTap(saved, fresh, p) {
  if (!p || (p.action && p.action !== 'tap') || p.doubleClick || p.double_click || p.beats ||
      !saved?.ok || !fresh?.ok || !saved.bundle || saved.bundle !== fresh.bundle ||
      !saved.window?.id || saved.window.focused !== true || fresh.window?.focused !== true ||
      saved.window.id !== fresh.window.id || saved.window.bounds !== fresh.window.bounds ||
      saved.window.bundle !== fresh.window.bundle || (saved.window.bundle && saved.window.bundle !== saved.bundle) ||
      saved.page !== fresh.page || saved.accessibilityDoubleTap || fresh.accessibilityDoubleTap ||
      !Array.isArray(saved.nodes) || !Array.isArray(fresh.nodes) || saved.nodes.length !== fresh.nodes.length) return null;
  const text = typeof p.text === 'string' ? p.text.trim() : '';
  if (text ? p.x !== undefined || p.y !== undefined :
    p.text !== undefined || !Number.isSafeInteger(p.x) || !Number.isSafeInteger(p.y)) return null;
  const window = box(saved.window.bounds);
  const hits = saved.nodes.filter(n => navigation(n, saved.bundle) &&
    (text ? name(n) === text : contains(box(n.bounds), p.x, p.y)));
  if (!window || hits.length !== 1) return null;
  const hit = hits[0], target = box(hit.bounds);
  if (!target || !inside(target, window)) return null;
  const x = text ? Math.floor((target.l + target.r) / 2) : p.x;
  const y = text ? Math.floor((target.t + target.b) / 2) : p.y;
  if (x < 0 || y < 0 || x > 32767 || y > 32767) return null;

  for (const [i, n] of saved.nodes.entries()) {
    const next = fresh.nodes[i];
    if (!next || !n?.type || n.webRootId || modal.test(n.type) || unsafe.test((n.text || '') + ' ' + (n.label || '')) ||
        Object.keys(n).length !== Object.keys(next).length ||
        Object.keys(n).some(k => k !== 'bounds' && n[k] !== next[k])) return null;
    if (n === hit) {
      if (n.bounds !== next.bounds) return null;
      continue;
    }
    const a = box(n.bounds);
    if (n.id === hit.id || (n.bounds !== next.bounds && !distantDecoration(n, a, box(next.bounds), target))) return null;
    // 同一导航项的无障碍标签和内部文字会重名。只允许包含在按钮内的非交互文字。
    const caption = a && !n.clickable && /^(Text|Span|Label)$/i.test(n.type) &&
      inside(a, target) && name(n) === name(hit);
    if (text && name(n) === text && !caption) return null;
    if (!contains(a, x, y) || caption) continue;
    const icon = n.type === 'Image' && inside(a, target) && !name(n);
    const container = inside(target, a) && !/^(Text|Image|Span|Label|Button|TextInput|TextField)$/i.test(n.type);
    if (n.clickable || (!icon && !container)) return null;
  }
  return { x, y };
}

module.exports = { localTap, browserAddress, addressHit };
