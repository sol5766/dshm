'use strict';

// 只刷新已由 dumpLayout 定位的窗口，不凭文本转储发现新目标。
// 格式非结构化，严格匹配已知的 ArkUI 字段和树形结构，无法核对时交还完整读取。
const FIELDS = ('ID compid text accessibilityText accessibilityGroup accessibilityLevel accessibilityCustomRole ' +
  'top left width height visible debugLine clickable longclickable checkable scrollable checked hint childTree ' +
  'accessibilitySelected accessibilityRole').split(' ');

function refreshFrame(raw, frame, allowTextResize = false) {
  if (!frame?.window?.focused || !frame.bundle || frame.bundle !== frame.window.bundle || !frame.nodes?.length ||
      typeof raw !== 'string' || raw.length > 1024 * 1024 || raw.includes('\0')) return null;
  const lines = raw.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const start = lines.findIndex(line => line.includes('|->'));
  if (start < 1 || (lines.length - start) % (FIELDS.length + 1)) return null;
  const header = Object.create(null);
  for (const line of lines.slice(0, start)) {
    const field = /^ *(\w+): *(.*)$/.exec(line);
    if (!field) continue;
    if (field[1] in header) return null;
    header[field[1]] = field[2].trim();
  }
  if (header.WinId !== frame.window.id || header.bundleName !== frame.bundle ||
      header.IsVisible !== 'true' || header.isPrivacyMode !== 'false' || header.isRSVisible === 'false') return null;
  const rect = /^\[\s*(-?\d+),\s*(-?\d+),\s*(\d+),\s*(\d+)\s*\]$/.exec(header.WindowRect);
  if (!rect) return null;
  const [, x, y, w, h] = rect.map(Number);
  if ('[' + x + ',' + y + '][' + (x + w) + ',' + (y + h) + ']' !== frame.window.bounds) return null;

  const nodes = [], stack = [], seen = new Set();
  for (let i = start; i < lines.length;) {
    const head = /^( *)\|-> ([\w.:-]+) childSize:(\d+)$/.exec(lines[i++]);
    if (!head || /dialog|popup|menuitem|password/i.test(head[2])) return null;
    const indent = head[1].length;
    while (stack.length && stack.at(-1).indent >= indent) {
      if (stack.pop().left !== 0) return null;
    }
    const parent = stack.at(-1);
    if (parent) {
      if (parent.left < 1 || indent !== parent.indent + 2) return null;
      parent.left--;
    } else if (seen.size || head[2] !== 'root') return null;
    const attrs = Object.create(null);
    for (const key of FIELDS) {
      const line = lines[i++].trimStart().replace(/^\| /, '');
      if (!line.startsWith(key + ':')) return null;
      attrs[key] = line.slice(key.length + 1).replace(/^ /, '');
    }
    if (!/^\d+$/.test(attrs.ID) || seen.has(attrs.ID) ||
        !/^[01]$/.test(attrs.visible) || !/^[01]$/.test(attrs.clickable)) return null;
    seen.add(attrs.ID);
    const hidden = !!parent?.hidden || attrs.visible === '0';
    stack.push({ indent, hidden, left: Number(head[3]) });
    if (hidden) continue;
    const prev = frame.nodes[nodes.length];
    if (!prev || prev.id !== attrs.ID || (prev.componentId || '') !== attrs.compid ||
        !!prev.clickable !== (attrs.clickable === '1')) return null;
    if (prev.type !== head[2] && !(prev.type === 'DecorBar' && head[2] === 'Row' &&
        attrs.compid === 'ContainerModalTitleRow')) return null;
    const geometry = [attrs.left, attrs.top, attrs.width, attrs.height];
    if (!geometry.every(value => /^-?\d+(\.\d+)?$/.test(value))) return null;
    const [l, t, width, height] = geometry.map(Number);
    if (![l, t, width, height].every(Number.isSafeInteger) || width < 0 || height < 0) return null;
    const bounds = '[' + l + ',' + t + '][' + (l + width) + ',' + (t + height) + ']';
    if (bounds !== prev.bounds && !(allowTextResize && prev.type === 'Text' && !prev.clickable &&
        prev.text !== attrs.text)) return null;
    // Inspector 在窗口容器上重复显示应用标题，dumpLayout 只在标题栏显示。
    const text = prev.type === 'ContainerModal' && !prev.text ? '' : attrs.text;
    nodes.push({ ...prev, text, label: attrs.accessibilityText, bounds });
  }
  if (nodes.length !== frame.nodes.length || stack.some(item => item.left !== 0)) return null;
  return { ...frame, nodes, capturedAt: Date.now() };
}

module.exports = { refreshFrame };
