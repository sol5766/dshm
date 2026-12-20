/**
 * R51 槽位身份专项门禁（离线）。
 * 静态核对 emitNodeAction 的事件/延迟拒收查找不得回退到 slots.indexOf（必须走 Map），
 * 并在 Node VM 中实际回放 CompatMirrorSurface.applyRows + emitNodeAction：
 * 五类受控控件在同 id+kind 下的权限撤销/恢复、parentId/secret 变化、删除再加、
 * 唯一实例键、旧槽位与延迟拒收回调隔离、generation 隔离、普通值/invalid/排序复用。
 * 由 check-compat-ui-protocol-r51.mjs 调用；不读取 dist、设备或凭据。
 */
import assert from 'node:assert/strict';

const TAG = '[SLOT]';
const CONTROLS = ['text-input', 'textarea', 'slider', 'select', 'switch'];
const EDIT_STATES = ['disabled', 'readOnly', 'loading'];

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchBrace(src, open) {
  let depth = 0;
  let i = open;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\') { i += 1; }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { return i; }
    }
    i += 1;
  }
  return -1;
}

function extractMember(src, name) {
  const method = new RegExp('(?:^|\\n)[ \\t]*(?:(?:private|public|protected|readonly)[ \\t]+)*' +
    escapeRe(name) + '\\s*\\(').exec(src);
  if (method) {
    const open = src.indexOf('{', method.index + method[0].length);
    if (open >= 0) {
      const close = matchBrace(src, open);
      if (close >= 0) { return src.slice(method.index, close + 1); }
    }
  }
  const arrow = new RegExp('(?:^|\\n)[ \\t]*(?:(?:private|public|protected|readonly)[ \\t]+)*' +
    escapeRe(name) + '\\s*(?::[^=\\n]+)?=\\s*[^\\n]*=>\\s*\\{').exec(src);
  if (arrow) {
    const open = src.indexOf('{', arrow.index + arrow[0].length - 1);
    if (open >= 0) {
      const close = matchBrace(src, open);
      if (close >= 0) { return src.slice(arrow.index, close + 1); }
    }
  }
  return '';
}

function collectReachable(src, start) {
  const parts = [];
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) { return; }
    seen.add(name);
    const body = extractMember(src, name);
    if (!body) { return; }
    parts.push(body);
    const calls = /this\.([A-Za-z_$][\w$]*)\s*\(/g;
    let call;
    while ((call = calls.exec(body)) !== null) { visit(call[1]); }
  };
  visit(start);
  return parts.join('\n');
}

function mapFieldNames(src) {
  const names = [];
  const re = /(?:^|\n)[ \t]*(?:private[ \t]+|public[ \t]+|protected[ \t]+|readonly[ \t]+)*([A-Za-z_$][\w$]*)\s*:\s*Map\s*</g;
  let m;
  while ((m = re.exec(src)) !== null) { names.push(m[1]); }
  return names;
}

/** 静态判据：任何热路径不得线性 slots.indexOf，动作身份核对必须走 Map。 */
export function checkCompatSlotIdentityStatic(surface) {
  const fails = [];
  const add = (message) => fails.push(`${TAG} ${message}`);
  if (typeof surface !== 'string' || surface.length === 0) {
    add('CompatMirrorSurface 源码为空');
    return fails;
  }
  if (/slots\s*(?:\?\.)?\s*\.\s*(?:indexOf|lastIndexOf|findIndex)\s*\(/.test(surface)) {
    add('applyRows/emitNodeAction 热路径不得使用 slots.indexOf（事件与延迟拒收必须走 Map 槽位索引）');
  }
  const emit = extractMember(surface, 'emitNodeAction');
  if (!emit) {
    add('缺少 emitNodeAction');
    return fails;
  }
  const reachable = collectReachable(surface, 'emitNodeAction');
  if (!/\.(?:get|has)\s*\(/.test(reachable)) {
    add('emitNodeAction 必须通过 Map 索引查找当前槽位与延迟拒收回调');
  }
  const maps = mapFieldNames(surface);
  const referencesMap = maps.some((name) =>
    new RegExp('\\bthis\\s*\\.\\s*' + escapeRe(name) + '\\b').test(reachable));
  if (maps.length === 0 || !referencesMap) {
    add('emitNodeAction 的事件与延迟拒收查找必须引用 Map 槽位索引');
  }
  return fails;
}

function controlNode(kind) {
  const node = { id: 'target', parentId: '', kind, label: 'Target' };
  if (kind === 'switch') {
    node.value = false;
  } else if (kind === 'slider') {
    node.value = 25;
    node.min = 0;
    node.max = 100;
    node.step = 5;
  } else if (kind === 'select') {
    node.value = 'a';
    node.options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
  } else {
    node.value = 'alpha';
  }
  return node;
}

function nextValue(kind) {
  if (kind === 'switch') { return true; }
  if (kind === 'slider') { return 75; }
  if (kind === 'select') { return 'b'; }
  return 'beta';
}

function assertNodeValue(slot, kind, value, message) {
  if (kind === 'switch') {
    assert.equal(slot.boolValue, value, message);
  } else if (kind === 'slider') {
    assert.equal(slot.numberValue, value, message);
  } else {
    assert.equal(slot.textValue, value, message);
  }
}

function textNode(id, parentId = '') {
  return { id, kind: 'text', label: id, parentId };
}

function playControl(runtime, kind, parse, makeMirror, show, findSlot) {
  const base = controlNode(kind);
  const { mirror, events, rejects } = makeMirror();
  const value = nextValue(kind);
  const changed = { ...base, value };
  const siblings = () => [textNode('s1'), textNode('s2')];

  let tree = parse([base, ...siblings()]);
  show(mirror, tree);
  let slot = findSlot(mirror, base);
  const originalKey = slot.key;
  assert.equal(slot.isEditable(), true, `${kind} baseline must be editable`);

  // 普通值变化 / invalid 切换 / 排序：同 id+kind 复用同一槽位对象与键。
  tree = parse([changed, ...siblings()]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} value change must reuse slot`);
  assert.equal(slot.key, originalKey, `${kind} value change must keep slot key`);
  assertNodeValue(slot, kind, value, `${kind} value must update`);
  tree = parse([{ ...changed, state: ['invalid'] }, ...siblings()]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} invalid must reuse slot`);
  assert.equal(slot.invalid, true, `${kind} invalid flag must set`);
  tree = parse([changed, ...siblings()]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} invalid clear must reuse slot`);
  assert.equal(slot.invalid, false, `${kind} invalid flag must clear`);
  tree = parse([textNode('s1'), changed, textNode('s2')]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} reorder must reuse slot`);
  tree = parse([textNode('s2'), textNode('s1'), changed]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} sort must reuse slot`);
  assert.equal(slot.key, originalKey, `${kind} reorder must keep slot key`);

  // 撤销可写权限时换新槽与键；恢复时可复用冻结期的新槽。
  for (const flag of EDIT_STATES) {
    const prior = slot;
    const priorKey = prior.key;
    tree = parse([{ ...changed, state: [flag] }, textNode('s1')]);
    show(mirror, tree);
    slot = findSlot(mirror, base);
    assert.notEqual(slot, prior, `${kind} ${flag} must replace slot`);
    assert.notEqual(slot.key, priorKey, `${kind} ${flag} must allocate a unique instance key`);
    assert.equal(mirror.slots.includes(prior), false, `${kind} ${flag} old slot must be detached`);
    assert.equal(slot[flag], true, `${kind} ${flag} field must set`);
    assert.equal(slot.isEditable(), false, `${kind} ${flag} must revoke write`);
    const frozenKey = slot.key;
    tree = parse([changed, textNode('s1')]);
    show(mirror, tree);
    assert.equal(findSlot(mirror, base), slot, `${kind} ${flag} restore must reuse frozen slot`);
    assert.equal(slot.key, frozenKey, `${kind} ${flag} restore must keep frozen slot key`);
    assert.equal(slot[flag], false, `${kind} ${flag} field must clear`);
    assert.equal(slot.isEditable(), true, `${kind} ${flag} restore must re-enable write`);
  }

  // parentId 变化：替换实例与键并更新字段。
  tree = parse([changed, textNode('s1')]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} parent baseline must reuse slot`);
  const parentPrior = slot;
  const parentPriorKey = parentPrior.key;
  tree = parse([{ id: 'box', kind: 'card' }, { ...changed, parentId: 'box' }, textNode('s1')]);
  show(mirror, tree);
  slot = findSlot(mirror, base);
  assert.notEqual(slot, parentPrior, `${kind} parentId change must replace slot`);
  assert.notEqual(slot.key, parentPriorKey, `${kind} parentId change must allocate a unique instance key`);
  assert.equal(mirror.slots.includes(parentPrior), false, `${kind} parentId change old slot must be detached`);
  assert.equal(slot.parentId, 'box', `${kind} parentId must update`);
  const parentChanged = slot;
  const parentChangedKey = parentChanged.key;
  tree = parse([changed, textNode('s1')]);
  show(mirror, tree);
  slot = findSlot(mirror, base);
  assert.notEqual(slot, parentChanged, `${kind} parentId restore must replace slot`);
  assert.notEqual(slot.key, parentChangedKey, `${kind} parentId restore must allocate a unique instance key`);
  assert.equal(mirror.slots.includes(parentChanged), false, `${kind} parentId restore old slot must be detached`);
  assert.equal(slot.parentId, '', `${kind} parentId must restore`);

  // secret 变化：替换实例与键（文本控件 empty value 才允许 secret）。
  const secretSafe = kind === 'text-input' || kind === 'textarea' ? { ...changed, value: '' } : changed;
  tree = parse([secretSafe, textNode('s1')]);
  show(mirror, tree);
  assert.equal(findSlot(mirror, base), slot, `${kind} secret setup must reuse slot`);
  for (const secret of [true, false]) {
    const prior = slot;
    const priorKey = prior.key;
    tree = parse([{ ...secretSafe, secret }, textNode('s1')]);
    show(mirror, tree);
    slot = findSlot(mirror, base);
    assert.notEqual(slot, prior, `${kind} secret=${secret} must replace slot`);
    assert.notEqual(slot.key, priorKey, `${kind} secret=${secret} must allocate a unique instance key`);
    assert.equal(mirror.slots.includes(prior), false, `${kind} secret=${secret} old slot must be detached`);
    assert.equal(slot.secret, secret, `${kind} secret must become ${secret}`);
  }

  // 删除后再加同一 id+kind：新实例、新 ForEach 键，旧槽位与旧回调不得命中新目标。
  const stable = { ...changed };
  tree = parse([stable, textNode('s1')]);
  show(mirror, tree);
  const live = findSlot(mirror, base);
  assert.equal(live, slot, `${kind} delete setup must keep slot`);
  const actionsBeforeEdit = events.length;
  mirror.emitNodeAction(base.id, 'edit', 'pending', 'commit', live);
  assert.equal(events.length, actionsBeforeEdit + 1, `${kind} live edit must emit`);
  const oldReject = rejects[rejects.length - 1];
  assert.equal(typeof oldReject, 'function', `${kind} live edit must expose reject`);
  const oldSlot = live;
  const oldKey = live.key;

  tree = parse([textNode('s1')]);
  show(mirror, tree);
  assert.equal(mirror.slots.some((item) => item.id === base.id), false, `${kind} delete must remove slot`);
  assert.equal(mirror.slotByKey.get(`${base.id}|${base.kind}`), undefined, `${kind} delete must remove slot index`);
  assert.equal(mirror.liveIds.has(base.id), false, `${kind} delete must remove live id`);

  tree = parse([stable, textNode('s1')]);
  show(mirror, tree);
  const fresh = findSlot(mirror, base);
  assert.notEqual(fresh, oldSlot, `${kind} readd must create a new slot instance`);
  assert.notEqual(fresh.key, oldKey, `${kind} readd must allocate a unique instance key`);
  assert.equal(mirror.slotByKey.get(`${base.id}|${base.kind}`), fresh, `${kind} readd must rebind slot index`);
  assert.equal(mirror.slots.includes(oldSlot), false, `${kind} old slot must be detached`);

  const freshRevision = fresh.editRevision;
  oldReject();
  assert.equal(fresh.editRevision, freshRevision, `${kind} old reject callback must not hit new target`);
  const actionsBeforeStale = events.length;
  const oldCallback = (nodeId, type, valueArg, phase) =>
    mirror.emitNodeAction(nodeId, type, valueArg, phase, oldSlot);
  oldCallback(base.id, 'edit', 'stale', 'commit');
  assert.equal(events.length, actionsBeforeStale, `${kind} old slot callback must not hit new target`);
  assert.equal(fresh.editRevision, freshRevision, `${kind} old slot callback must not alter new target`);

  mirror.emitNodeAction(base.id, 'edit', 'fresh', 'commit', fresh);
  assert.equal(events.length, actionsBeforeStale + 1, `${kind} new slot must emit`);
  const newReject = rejects[rejects.length - 1];
  const revisionBeforeReject = fresh.editRevision;
  newReject();
  assert.equal(fresh.editRevision, revisionBeforeReject + 1, `${kind} delayed reject on current slot must apply`);
}

/** Node VM 实际回放：applyRows 槽位身份 + emitNodeAction 事件/拒收归属。 */
export function checkCompatSlotIdentity(runtime) {
  const { compatParseTree, CompatMirrorSurface } = runtime;
  assert.equal(typeof compatParseTree, 'function', '缺少 compatParseTree');
  assert.equal(typeof CompatMirrorSurface, 'function', '缺少 CompatMirrorSurface');
  let seq = 0;
  const parse = (nodes, generation = 1, status = 'ready') => {
    seq += 1;
    const raw = JSON.stringify({ v: 1, surfaceId: 'fixture', seq, generation, status, nodes });
    const result = compatParseTree(raw);
    assert.equal(result.ok, true, `parse fixture failed: ${result.code}`);
    return result.tree;
  };
  const makeMirror = () => {
    const mirror = new CompatMirrorSurface();
    const events = [];
    const rejects = [];
    mirror.mirrorEnabled = true;
    mirror.onCompatAction = (action, reject) => {
      events.push(action);
      rejects.push(reject);
    };
    mirror.onCompatActionDiag = () => {};
    mirror.onCompatMirrorRender = () => {};
    mirror.onCompatFallback = () => {};
    return { mirror, events, rejects };
  };
  const show = (mirror, tree) => {
    mirror.tree = tree;
    mirror.syncTree();
    const keys = new Set();
    for (const slot of mirror.slots) {
      assert.ok(!keys.has(slot.key), 'duplicate ForEach slot key');
      keys.add(slot.key);
    }
    assert.equal(mirror.slotByKey.size, mirror.slots.length, 'stale slot');
    assert.equal(mirror.liveIds.size, mirror.slots.length, 'liveIds mismatch');
    for (const slot of mirror.slots) {
      assert.ok(mirror.liveIds.has(slot.id), 'missing live id');
      assert.equal(mirror.slotByKey.get(`${slot.id}|${slot.kind}`), slot, 'slotByKey identity mismatch');
    }
    return mirror.slots;
  };
  const findSlot = (mirror, node) => {
    const slot = mirror.slots.find((item) => item.id === node.id && item.kind === node.kind);
    assert.ok(slot, `missing slot ${node.id}|${node.kind}`);
    return slot;
  };

  for (const kind of CONTROLS) {
    playControl(runtime, kind, parse, makeMirror, show, findSlot);
  }

  // generation 隔离：旧代槽位、旧拒收与旧回调同样不得命中新代目标。
  {
    const base = controlNode('text-input');
    const { mirror, events, rejects } = makeMirror();
    let tree = parse([base], 1);
    show(mirror, tree);
    const first = findSlot(mirror, base);
    mirror.emitNodeAction(base.id, 'edit', 'pending-gen1', 'commit', first);
    assert.equal(events.length, 1, 'generation baseline edit must emit');
    const reject1 = rejects[rejects.length - 1];
    tree = parse([{ ...base, value: 'g2' }], 2);
    show(mirror, tree);
    const second = findSlot(mirror, base);
    assert.notEqual(second, first, 'generation change must replace slot');
    assert.notEqual(second.key, first.key, 'generation change must change slot key');
    assert.equal(mirror.slots.includes(first), false, 'old generation slot must be detached');
    const revision = second.editRevision;
    reject1();
    assert.equal(second.editRevision, revision, 'old generation reject must not hit new slot');
    const count = events.length;
    mirror.emitNodeAction(base.id, 'edit', 'stale-gen1', 'commit', first);
    assert.equal(events.length, count, 'old generation slot callback must not hit new target');
    mirror.emitNodeAction(base.id, 'edit', 'fresh-gen2', 'commit', second);
    assert.equal(events.length, count + 1, 'new generation slot must emit');
  }
}
