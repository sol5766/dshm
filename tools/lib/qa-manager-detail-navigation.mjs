import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { nativePluginRowIdentitySource } from './native-plugin-row-identity.mjs';

function sliceFn(source, start) {
  const open = source.indexOf('{', start);
  assert.ok(open > start, 'function has no body');
  let depth = 0, quote = '', line = false, block = false;
  for (let i = open; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (line) { if (c === '\n') line = false; continue; }
    if (block) { if (c === '*' && n === '/') { block = false; i++; } continue; }
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '/' && n === '/') { line = true; i++; continue; }
    if (c === '/' && n === '*') { block = true; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unbalanced function body');
}

function buildRuntime(source) {
  const starts = new Map();
  const re = /^(?:function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{)/gm;
  for (const m of source.matchAll(re)) {
    const name = m[1] || m[2];
    if (!starts.has(name)) starts.set(name, m.index);
  }
  const body = (name) => sliceFn(source, starts.get(name));
  const opener = 'openManagerSlotDetail';
  assert.ok(starts.has(opener), 'client.js 缺 openManagerSlotDetail helper');
  const names = new Set();
  const queue = ['locatePluginManagerSlot', opener];
  while (queue.length > 0) {
    const name = queue.shift();
    if (names.has(name)) continue;
    assert.ok(starts.has(name), `client.js 缺函数 ${name}`);
    names.add(name);
    for (const m of body(name).matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (starts.has(m[1]) && !names.has(m[1])) queue.push(m[1]);
    }
  }
  let defs = [...names].map(body).join('\n');
  for (const m of source.matchAll(/^const ([A-Z][A-Z0-9_]+) = ([^\n]+);$/gm)) {
    if (new RegExp('\\b' + m[1] + '\\b').test(defs) && !new RegExp('\\b(?:const|let|var) ' + m[1] + '\\b').test(defs)) {
      defs = m[0] + '\n' + defs;
    }
  }
  const sandbox = { document: null };
  const runtime = runInNewContext(
    defs + `\n;({ locate: locatePluginManagerSlot, open: ${opener} })`, sandbox);
  return { runtime, sandbox };
}

function compileCompound(part) {
  part = part.trim();
  const enabled = /:not\(\[disabled\]\)|:not\(:disabled\)/.test(part);
  part = part.replace(/:not\(\[disabled\]\)|:not\(:disabled\)/g, '');
  const tag = (/^[a-zA-Z][\w-]*/.exec(part) || [''])[0].toUpperCase();
  const attrs = [];
  for (const m of part.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) attrs.push([m[1], m[2]]);
  const needDisabled = part.includes(':disabled');
  return (el) => {
    if (tag && el.tagName !== tag) return false;
    if (needDisabled && !el.disabled) return false;
    if (enabled && el.disabled) return false;
    for (const [name, value] of attrs) {
      const actual = el.getAttribute(name);
      if (actual === null) return false;
      if (value !== undefined && actual !== value) return false;
    }
    return true;
  };
}

function allFrom(root, selector, includeRoot) {
  const out = [];
  for (const raw of selector.split(',')) {
    const sel = raw.trim();
    if (sel.startsWith(':scope')) {
      let cur = [root];
      for (const part of sel.split('>').map((s) => s.trim()).slice(1)) {
        const match = compileCompound(part);
        const next = [];
        for (const node of cur) for (const child of node.children) if (match(child)) next.push(child);
        cur = next;
      }
      for (const node of cur) if (!out.includes(node)) out.push(node);
      continue;
    }
    const match = compileCompound(sel);
    const walk = (node) => {
      if (includeRoot && match(node) && !out.includes(node)) out.push(node);
      for (const child of node.children) { if (match(child) && !out.includes(child)) out.push(child); walk(child); }
    };
    walk(root);
  }
  return out;
}

function mk(tag, attrs = {}, children = []) {
  const el = {
    tagName: tag.toUpperCase(), attrs: {}, children: [], parentElement: null,
    textContent: '', isConnected: true, hidden: false, disabled: false, clicks: 0,
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
    hasAttribute(name) { return this.getAttribute(name) !== null; },
    setAttribute(name, value) { this.attrs[name] = String(value); },
    removeAttribute(name) { delete this.attrs[name]; },
    matches(selector) { return selector.split(',').some((s) => compileCompound(s)(this)); },
    closest(selector) {
      let node = this;
      while (node) {
        if (node.matches(selector)) return node;
        node = node.parentElement;
      }
      return null;
    },
    click() { this.clicks += 1; },
    get firstElementChild() { return this.children[0] || null; },
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const i = this.parentElement.children.indexOf(this);
      return this.parentElement.children[i + 1] || null;
    },
    querySelectorAll(selector) { return allFrom(this, selector, false); },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  };
  for (const [name, value] of Object.entries(attrs)) el.attrs[name] = value;
  if (el.attrs.disabled !== undefined) el.disabled = true;
  if (el.attrs.type !== undefined) el.type = el.attrs.type;
  if (el.attrs.role !== undefined) el.role = el.attrs.role;
  if (el.attrs.id !== undefined) el.id = el.attrs.id;
  if (el.attrs.hidden !== undefined) el.hidden = true;
  for (const child of children) { child.parentElement = el; el.children.push(child); }
  return el;
}

function makePage() {
  const body = mk('body');
  const html = mk('html', {}, [body]);
  const doc = {
    body, documentElement: html,
    querySelector(s) { return allFrom(body, s, true)[0] || null; },
    querySelectorAll(s) { return allFrom(body, s, true); }
  };
  return { body, doc };
}

function makeCard(attr, id, options = {}) {
  const titleClass = options.unmarkedTitle ? 'demo_cardTitle' : 'demo_cardTitle demo_cardOpen';
  const title = mk('button', { type: 'button', 'aria-label': '打开 ' + id, class: titleClass });
  if (options.disabled) { title.disabled = true; title.attrs.disabled = ''; title.attrs['aria-disabled'] = 'true'; }
  const extra = [];
  if (options.duplicateTitle) {
    extra.push(mk('button', { type: 'button', 'aria-label': '打开 ' + id, class: titleClass }));
  }
  const switcher = mk('button', { role: 'switch', 'aria-label': '启用开关' });
  const third = mk('button', { type: 'button', 'aria-label': '第三方按钮' });
  const summary = mk('span', { 'data-real': 'summary' });
  summary.textContent = '一行摘要';
  const head = mk('div', {}, options.noTitle ? [] : [title, ...extra]);
  const main = mk('div', {}, [third, mk('div', {}, [summary, head])]);
  const card = mk('li', { [attr]: id }, [switcher, main]);
  const clicks = () => switcher.clicks + third.clicks + extra.reduce((sum, node) => sum + node.clicks, 0);
  return { card, title, decoys: clicks };
}

function addDetail(doc, target, kind) {
  const id = target.slice(target.indexOf(':') + 1);
  const root = mk('div', { [target.startsWith('item:') ? 'data-plugin-item-detail' : 'data-plugin-detail']: id });
  const outlet = (slot) => mk('div', { 'data-slot': slot }, [
    mk('div', { 'data-slot-item': '' }, [mk('span', { 'data-real': slot })])
  ]);
  if (kind === 'probe') {
    root.children.push(outlet('plugins.detail.actions'), outlet('plugins.detail.badge'),
      outlet('plugins.detail.section'), mk('div', { 'data-plugin-config': '' }, [outlet('plugins.item')]));
  } else if (kind === 'plugins.item') {
    root.children.push(mk('div', { 'data-plugin-config': '' }, [outlet('plugins.item')]));
  } else {
    root.children.push(outlet(kind));
  }
  for (const child of root.children) child.parentElement = root;
  root.parentElement = doc.body;
  doc.body.children.push(root);
}

function makeRowCard(entryId, rowId, options = {}) {
  const openClass = options.unmarked ? 'demo_cardOpen' : 'demo_rowOpen';
  const open = mk('button', { type: 'button', 'aria-label': '配置 ' + rowId, class: openClass });
  if (options.disabled) { open.disabled = true; open.attrs.disabled = ''; open.attrs['aria-disabled'] = 'true'; }
  if (options.openHidden) { open.hidden = true; open.attrs.hidden = ''; }
  const extra = options.duplicateRow ? [mk('button', { type: 'button', 'aria-label': '配置 ' + rowId, class: openClass })] : [];
  const switcher = mk('button', { role: 'switch', 'aria-label': '启用开关' });
  const third = mk('button', { type: 'button', 'aria-label': '第三方按钮' });
  const inner = mk('div', {}, [open, ...extra]);
  const outer = mk('div', {}, [switcher, third, inner]);
  const attrs = {};
  if (rowId !== null && rowId !== undefined) attrs['data-dshm-plugin-row-id'] = rowId;
  if (entryId !== null && entryId !== undefined) attrs['data-plugin-row'] = entryId;
  const row = mk('li', attrs, [outer]);
  if (options.rowHidden) { row.hidden = true; row.attrs.hidden = ''; }
  const decoys = () => switcher.clicks + third.clicks + extra.reduce((sum, node) => sum + node.clicks, 0);
  return { row, open, decoys };
}

function addPackageDetail(doc, pkg, rowCards) {
  const rows = mk('div', { 'data-plugin-rows': '' }, rowCards);
  const root = mk('div', { 'data-plugin-detail': pkg }, [rows]);
  root.parentElement = doc.body;
  doc.body.children.push(root);
  return root;
}

function addRowDetail(doc, pkg, rowId, kind) {
  const root = mk('div', { 'data-plugin-row-detail': pkg + '#' + rowId });
  const outlet = (slot) => mk('div', { 'data-slot': slot }, [
    mk('div', { 'data-slot-item': '' }, [mk('span', { 'data-real': slot })])
  ]);
  if (kind === 'probe') {
    root.children.push(outlet('plugins.detail.actions'), outlet('plugins.detail.badge'),
      outlet('plugins.detail.section'), mk('div', { 'data-plugin-config': '' }, [outlet('plugins.row.config')]));
  } else if (kind === 'plugins.row.config') {
    root.children.push(mk('div', { 'data-plugin-config': '' }, [outlet('plugins.row.config')]));
  } else {
    root.children.push(outlet(kind));
  }
  for (const child of root.children) child.parentElement = root;
  root.parentElement = doc.body;
  doc.body.children.push(root);
  return root;
}

function resultElements(result) {
  return result && Array.isArray(result.elements) ? result.elements : [];
}

function hasMark(nodes, mark) {
  return nodes.some((node) => allFrom(node, `[data-real="${mark}"]`, true).length > 0);
}

function checkCase(runtime, sandbox, slot, target, probe, kind, marks) {
  const label = `${slot} ${target} probe=${probe}`;
  const page = makePage();
  sandbox.document = page.doc;
  const attr = target.startsWith('item:') ? 'data-plugin-item' : 'data-plugin-package';
  const id = target.slice(target.indexOf(':') + 1);
  const card = makeCard(attr, id);
  const state = { slot, target, probe, clicked: new Set() };
  let result = runtime.locate(state);
  assert.equal(card.title.clicks + card.decoys(), 0, `${label}: 卡片缺失时不得点击`);
  assert.equal(state.clicked.size, 0, `${label}: 卡片缺失不得消耗点击机会`);
  assert.equal(resultElements(result).length, 0, `${label}: 卡片缺失不得返回摘要/正文`);
  page.body.children.push(card.card);
  card.card.parentElement = page.body;
  result = runtime.locate(state);
  assert.equal(card.title.clicks, 1, `${label}: 出现后只点目标标题一次`);
  assert.equal(card.decoys(), 0, `${label}: 开关/第三方按钮不得被点`);
  assert.equal(result.pending, true, `${label}: 点后未进详情应保持 pending`);
  assert.equal(hasMark(resultElements(result), 'summary'), false, `${label}: 摘要绝不能当正文`);
  result = runtime.locate(state);
  assert.equal(card.title.clicks, 1, `${label}: 未进详情不得重复点击标题`);
  assert.equal(result.pending, true, `${label}: 未进详情应继续 pending`);
  assert.equal(resultElements(result).length, 0, `${label}: pending 不得返回摘要`);
  addDetail(page.doc, target, kind);
  result = runtime.locate(state);
  assert.notEqual(result.pending, true, `${label}: 进入详情后应定位成功`);
  assert.equal(card.title.clicks, 1, `${label}: 详情出现后不得再点`);
  const elements = resultElements(result);
  assert.ok(elements.length > 0, `${label}: 应返回实际目标内容`);
  assert.equal(hasMark(elements, 'summary'), false, `${label}: 不得返回摘要`);
  for (const mark of marks) assert.ok(hasMark(elements, mark), `${label}: 缺实际目标内容 ${mark}`);
}

function checkBlocked(runtime, sandbox, label, slot, target, probe, setup) {
  const page = makePage();
  sandbox.document = page.doc;
  const cards = setup(page);
  const state = { slot, target, probe, clicked: new Set() };
  runtime.locate(state);
  for (const card of cards) {
    assert.equal(card.title.clicks, 0, `${label}: 标题不得被点击`);
    assert.equal(card.decoys(), 0, `${label}: 开关/第三方按钮不得被点击`);
  }
  assert.equal(state.clicked.size, 0, `${label}: 被阻止的卡片不得消耗点击机会`);
}

function checkRowCase(runtime, sandbox, slot, target, probe, kind, marks) {
  const label = `${slot} ${target} probe=${probe}`;
  const page = makePage();
  sandbox.document = page.doc;
  const card = makeCard('data-plugin-package', '@demo/pkg');
  const row = makeRowCard('entry-foo', 'foo');
  const state = { slot, target, probe, clicked: new Set() };
  let result = runtime.locate(state);
  assert.equal(card.title.clicks + card.decoys() + row.open.clicks + row.decoys(), 0, `${label}: 入口缺失不得点击`);
  assert.equal(state.clicked.size, 0, `${label}: 入口缺失不得消耗点击机会`);
  assert.equal(resultElements(result).length, 0, `${label}: 入口缺失不得返回内容`);
  card.card.parentElement = page.body;
  page.body.children.push(card.card);
  result = runtime.locate(state);
  assert.equal(card.title.clicks, 1, `${label}: 只点唯一标题打开包一次`);
  assert.equal(card.decoys(), 0, `${label}: 包卡开关/第三方按钮不得被点`);
  assert.equal(row.open.clicks, 0, `${label}: 包详情未出现不得点行`);
  assert.equal(row.decoys(), 0, `${label}: 行内开关/第三方按钮不得被点`);
  assert.equal(result.pending, true, `${label}: 包详情未出现应保持 pending`);
  result = runtime.locate(state);
  assert.equal(card.title.clicks, 1, `${label}: 包标题不得重复点击`);
  assert.equal(row.open.clicks, 0, `${label}: 包详情未出现仍不得点行`);
  assert.equal(result.pending, true, `${label}: 包详情未出现应继续 pending`);
  addPackageDetail(page.doc, '@demo/pkg', [row.row]);
  result = runtime.locate(state);
  assert.equal(card.title.clicks, 1, `${label}: 包开关后不得再点标题`);
  assert.equal(row.open.clicks, 1, `${label}: 唯一行只点打开按钮一次`);
  assert.equal(card.decoys() + row.decoys(), 0, `${label}: 开关/第三方按钮不得被点`);
  assert.equal(result.pending, true, `${label}: 行详情未出现应保持 pending`);
  result = runtime.locate(state);
  assert.equal(row.open.clicks, 1, `${label}: 行详情未出现不得重复点行`);
  assert.equal(result.pending, true, `${label}: 行详情未出现应继续 pending`);
  assert.equal(hasMark(resultElements(result), 'summary'), false, `${label}: 摘要绝不能当正文`);
  addRowDetail(page.doc, '@other/pkg', 'foo', kind);
  result = runtime.locate(state);
  assert.equal(row.open.clicks, 1, `${label}: 错包详情不得触发再次点击`);
  assert.equal(result.pending, true, `${label}: 错包详情不得当目标`);
  assert.equal(resultElements(result).length, 0, `${label}: 错包详情不得返回内容`);
  addRowDetail(page.doc, '@demo/pkg', 'foo', kind);
  result = runtime.locate(state);
  assert.notEqual(result.pending, true, `${label}: 精准行详情出现后应定位成功`);
  assert.equal(card.title.clicks, 1, `${label}: 详情出现后不得再点包`);
  assert.equal(row.open.clicks, 1, `${label}: 详情出现后不得再点行`);
  assert.equal(card.decoys() + row.decoys(), 0, `${label}: 开关/第三方按钮不得被点`);
  const elements = resultElements(result);
  assert.ok(elements.length > 0, `${label}: 应返回实际目标内容`);
  assert.equal(hasMark(elements, 'summary'), false, `${label}: 不得返回摘要`);
  for (const mark of marks) assert.ok(hasMark(elements, mark), `${label}: 缺实际目标内容 ${mark}`);
}

function checkRowBlocked(runtime, sandbox, label, slot, target, probe, build) {
  const page = makePage();
  sandbox.document = page.doc;
  const card = makeCard('data-plugin-package', '@demo/pkg');
  card.card.parentElement = page.body;
  page.body.children.push(card.card);
  const state = { slot, target, probe, clicked: new Set() };
  runtime.locate(state);
  const cards = build(page);
  runtime.locate(state);
  assert.equal(card.title.clicks, 1, `${label}: 包标题只点一次`);
  assert.equal(card.decoys(), 0, `${label}: 包卡开关/第三方按钮不得被点`);
  for (const row of cards) {
    assert.equal(row.open.clicks, 0, `${label}: 行打开按钮不得被点击`);
    assert.equal(row.decoys(), 0, `${label}: 行内开关/第三方按钮不得被点击`);
  }
}

function checkRowIdentity() {
  const anchor = '"data-plugin-row":row.entryId??row.rowId,';
  const fixture = `function rowIdentity(row){return {${anchor}next:1};}`;
  const patched = nativePluginRowIdentitySource(fixture);
  assert.ok(patched.includes(anchor), 'row identity: 原 data-plugin-row 锚点必须保留');
  assert.equal(nativePluginRowIdentitySource(patched), patched, 'row identity: 必须幂等');
  assert.throws(() => nativePluginRowIdentitySource('const x = 1;'), /anchor missing/);
  assert.throws(() => nativePluginRowIdentitySource(fixture + fixture), /duplicated/);
  const sandbox = {};
  const read = runInNewContext(patched + '\n;rowIdentity', sandbox);
  const plain = read({ entryId: 'entry-1', rowId: 'foo' });
  assert.equal(plain['data-plugin-row'], 'entry-1', 'row identity: 原 data-plugin-row 值保留');
  assert.equal(plain['data-dshm-plugin-row-id'], undefined, 'row identity: 非管理槽不得写 rowId');
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'settings';
  const other = read({ entryId: 'entry-1', rowId: 'foo' });
  assert.equal(other['data-plugin-row'], 'entry-1', 'row identity: 其它 mode 保留原 data-plugin-row');
  assert.equal(other['data-dshm-plugin-row-id'], undefined, 'row identity: 其它 mode 不得写 rowId');
  sandbox.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__ = 'plugin-manager-slot';
  const managed = read({ entryId: 'entry-1', rowId: 'foo' });
  assert.equal(managed['data-plugin-row'], 'entry-1', 'row identity: 管理槽保留原 data-plugin-row');
  assert.equal(managed['data-dshm-plugin-row-id'], 'foo', 'row identity: 管理槽使用 row.rowId');
  const fallback = read({ rowId: 'foo' });
  assert.equal(fallback['data-plugin-row'], 'foo', 'row identity: 缺 entryId 时原回退保留');
  assert.equal(fallback['data-dshm-plugin-row-id'], 'foo', 'row identity: 管理槽回退仍用 rowId');
}

function checkAddActionsCreator(runtime, sandbox) {
  const OWNER = '@deepseek-ai/dsh-client-ui-agent-preset';
  const entry = (mark, attrs = {}, text = mark) => {
    const content = mk('span', { 'data-real': mark });
    content.textContent = text;
    return mk('div', { 'data-slot-item': '', ...attrs }, [content]);
  };
  const locateAdd = (children) => {
    const page = makePage();
    sandbox.document = page.doc;
    const menu = mk('div', { role: 'menu' }, children);
    menu.parentElement = page.body;
    page.body.children.push(menu);
    const result = runtime.locate({ slot: 'plugins.add.actions', target: 'add', probe: false, clicked: new Set(), menuClickedAt: 0 });
    assert.equal(result.error, undefined, '添加菜单定位不应报错');
    assert.notEqual(result.pending, true, '添加菜单定位不应停在 pending');
    return resultElements(result);
  };
  const outlet = (children) => mk('div', { 'data-slot': 'plugins.add.actions' }, children);
  const stock = (mark, text) => {
    const content = mk('span', { 'data-real': mark });
    content.textContent = text;
    return mk('li', { role: 'menuitem' }, [content]);
  };
  // 精确直接 wrapper（owner + id）去重，第三方贡献保留。
  const filtered = locateAdd([outlet([
    entry('creator', { 'data-plugin': OWNER, 'data-slot-entry-id': 'create-plugin' }, 'Create plugin'),
    entry('third-party', { 'data-plugin': 'third-party-qa', 'data-slot-entry-id': 'other-action' }, 'QA action'),
  ])]);
  assert.equal(hasMark(filtered, 'creator'), false, '真实 owner+id 直接 wrapper 必须被略过');
  assert.equal(hasMark(filtered, 'third-party'), true, '其它贡献项不得被连带删除');
  // 同 id 第三方、同 owner 别的条目、缺元数据（中英文标题均不参与判定）都保留。
  const kept = locateAdd([outlet([
    entry('other-owner', { 'data-plugin': 'third-party-qa', 'data-slot-entry-id': 'create-plugin' }, 'Create plugin'),
    entry('same-owner-other', { 'data-plugin': OWNER, 'data-slot-entry-id': 'another-entry' }, '创建插件'),
    entry('missing-id', { 'data-plugin': OWNER }, 'Create plugin'),
    entry('missing-owner', { 'data-slot-entry-id': 'create-plugin' }, '创建插件'),
  ])]);
  for (const mark of ['other-owner', 'same-owner-other', 'missing-id', 'missing-owner']) {
    assert.equal(hasMark(kept, mark), true, `不得误删 ${mark}（只按 owner + id 精确匹配，不看标题）`);
  }
  // 不可信深层节点不算直接 wrapper，即便带齐 owner + id 也保留。
  const deep = locateAdd([outlet([
    mk('div', {}, [entry('deep', { 'data-plugin': OWNER, 'data-slot-entry-id': 'create-plugin' }, 'Create plugin')]),
  ])]);
  assert.equal(hasMark(deep, 'deep'), true, '深层非直接 wrapper 不得被去重');
  // 空贡献：过滤后不得回退 items.slice(1) 复活菜单项；缺出口时保留原 fallback。
  const empty = locateAdd([
    stock('stock-install', '安装插件'),
    stock('stock-creator', '创建插件'),
    outlet([entry('creator-only', { 'data-plugin': OWNER, 'data-slot-entry-id': 'create-plugin' }, 'Create plugin')]),
  ]);
  assert.equal(empty.length, 0, '过滤后为空不得回退复活菜单项');
  const fallback = locateAdd([stock('stock-install', '安装插件'), stock('stock-legacy', 'Create plugin')]);
  assert.equal(fallback.length, 1, '缺出口时旧菜单 fallback 保持原行为');
  assert.equal(hasMark(fallback, 'stock-legacy'), true, '缺出口 fallback 应返回第二个菜单项');
  // 该去重只属于 plugins.add.actions：其它槽的同 owner+id 条目保留。
  const page = makePage();
  sandbox.document = page.doc;
  const detail = mk('div', { 'data-plugin-detail': 'demo' }, [
    mk('div', { 'data-slot': 'plugins.detail.actions' }, [
      entry('same-creator-elsewhere', { 'data-plugin': OWNER, 'data-slot-entry-id': 'create-plugin' }, 'Create plugin'),
    ]),
  ]);
  detail.parentElement = page.body;
  page.body.children.push(detail);
  const elsewhere = runtime.locate({ slot: 'plugins.detail.actions', target: 'bundle:demo', probe: false, clicked: new Set() });
  assert.equal(hasMark(resultElements(elsewhere), 'same-creator-elsewhere'), true,
    'Creator 去重只能作用于 plugins.add.actions，不得外溢到其它槽');
}

export function checkManagerDetailNavigation(client) {
  assert.equal(typeof client, 'string');
  const { runtime, sandbox } = buildRuntime(client);
  const cases = [
    ['plugins.detail.actions', 'item:demo', false, 'plugins.detail.actions', ['plugins.detail.actions']],
    ['plugins.detail.actions', 'bundle:demo', false, 'plugins.detail.actions', ['plugins.detail.actions']],
    ['plugins.detail.badge', 'item:demo', false, 'plugins.detail.badge', ['plugins.detail.badge']],
    ['plugins.detail.badge', 'bundle:demo', false, 'plugins.detail.badge', ['plugins.detail.badge']],
    ['plugins.detail.section', 'item:demo', false, 'plugins.detail.section', ['plugins.detail.section']],
    ['plugins.detail.section', 'bundle:demo', false, 'plugins.detail.section', ['plugins.detail.section']],
    ['plugins.item', 'item:demo', false, 'plugins.item', ['plugins.item']],
    ['plugins.bundle.config', 'bundle:demo', false, 'plugins.bundle.config', ['plugins.bundle.config']],
    ['plugins.detail.actions', 'item:demo', true, 'probe',
      ['plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section', 'plugins.item']],
    ['plugins.detail.actions', 'bundle:demo', true, 'probe',
      ['plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section', 'plugins.item']]
  ];
  for (const row of cases) checkCase(runtime, sandbox, ...row);
  const modes = [
    ['plugins.detail.actions', 'item:demo', false],
    ['plugins.detail.actions', 'bundle:demo', false],
    ['plugins.detail.actions', 'item:demo', true],
    ['plugins.detail.actions', 'bundle:demo', true],
    ['plugins.bundle.config', 'bundle:demo', false]
  ];
  for (const [slot, target, probe] of modes) {
    const attr = target.startsWith('item:') ? 'data-plugin-item' : 'data-plugin-package';
    const id = target.slice(target.indexOf(':') + 1);
    checkBlocked(runtime, sandbox, `歧义卡片 ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id), b = makeCard(attr, id);
      for (const card of [a.card, b.card]) { card.parentElement = page.body; page.body.children.push(card); }
      return [a, b];
    });
    checkBlocked(runtime, sandbox, `禁用标题 ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id, { disabled: true });
      a.card.parentElement = page.body; page.body.children.push(a.card);
      return [a];
    });
    checkBlocked(runtime, sandbox, `缺失标题 ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id, { noTitle: true });
      a.card.parentElement = page.body; page.body.children.push(a.card);
      return [a];
    });
    checkBlocked(runtime, sandbox, `未标记标题 ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id, { unmarkedTitle: true });
      a.card.parentElement = page.body; page.body.children.push(a.card);
      return [a];
    });
    checkBlocked(runtime, sandbox, `标题重复 ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id, { duplicateTitle: true });
      a.card.parentElement = page.body; page.body.children.push(a.card);
      return [a];
    });
    checkBlocked(runtime, sandbox, `祖先 inert ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id);
      const wrap = mk('div', { inert: '' }, [a.card]);
      wrap.parentElement = page.body; page.body.children.push(wrap);
      return [a];
    });
    checkBlocked(runtime, sandbox, `祖先 hidden ${target} probe=${probe}`, slot, target, probe, (page) => {
      const a = makeCard(attr, id);
      const wrap = mk('div', { hidden: '' }, [a.card]);
      wrap.parentElement = page.body; page.body.children.push(wrap);
      return [a];
    });
  }
  const rowCases = [
    ['plugins.row.config', '@demo/pkg#foo', false, 'plugins.row.config', ['plugins.row.config']],
    ['plugins.detail.actions', 'row:@demo/pkg#foo', false, 'plugins.detail.actions', ['plugins.detail.actions']],
    ['plugins.detail.badge', 'row:@demo/pkg#foo', false, 'plugins.detail.badge', ['plugins.detail.badge']],
    ['plugins.detail.section', 'row:@demo/pkg#foo', false, 'plugins.detail.section', ['plugins.detail.section']],
    ['plugins.detail.actions', 'row:@demo/pkg#foo', true, 'probe',
      ['plugins.detail.actions', 'plugins.detail.badge', 'plugins.detail.section', 'plugins.row.config']]
  ];
  for (const row of rowCases) checkRowCase(runtime, sandbox, ...row);
  const rowScenarios = [
    ['行重复', (page) => {
      const a = makeRowCard('entry-foo', 'foo'), b = makeRowCard('entry-foo', 'foo');
      addPackageDetail(page.doc, '@demo/pkg', [a.row, b.row]);
      return [a, b];
    }],
    ['隐藏行', (page) => {
      const a = makeRowCard('entry-foo', 'foo', { rowHidden: true });
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      return [a];
    }],
    ['隐藏按钮', (page) => {
      const a = makeRowCard('entry-foo', 'foo', { openHidden: true });
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      return [a];
    }],
    ['禁用按钮', (page) => {
      const a = makeRowCard('entry-foo', 'foo', { disabled: true });
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      return [a];
    }],
    ['未标记按钮', (page) => {
      const a = makeRowCard('entry-foo', 'foo', { unmarked: true });
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      return [a];
    }],
    ['无rowId不可猜', (page) => {
      const a = makeRowCard('foo', null);
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      return [a];
    }],
    ['同entryId错rowId', (page) => {
      const a = makeRowCard('foo', 'bar');
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      return [a];
    }],
    ['跨包行', (page) => {
      const a = makeRowCard('entry-foo', 'foo');
      addPackageDetail(page.doc, '@other/pkg', [a.row]);
      return [a];
    }],
    ['重复包详情', (page) => {
      const a = makeRowCard('entry-foo', 'foo'), b = makeRowCard('entry-foo', 'foo');
      addPackageDetail(page.doc, '@demo/pkg', [a.row]);
      addPackageDetail(page.doc, '@demo/pkg', [b.row]);
      return [a, b];
    }]
  ];
  for (const [slot, target, probe] of rowCases) {
    for (const [name, build] of rowScenarios) {
      checkRowBlocked(runtime, sandbox, `${name} ${slot} ${target} probe=${probe}`,
        slot, target, probe, build);
    }
  }
  checkRowIdentity();
  checkAddActionsCreator(runtime, sandbox);
  return {
    cases: cases.length, blocked: modes.length * 7, opener: true,
    rowCases: rowCases.length, rowBlocked: rowCases.length * rowScenarios.length, rowIdentity: true,
    addActionsCreator: true
  };
}
