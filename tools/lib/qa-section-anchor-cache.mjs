// Dynamic replay of the real ArkTS surface cache codec + section `before` anchor contract.
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const ANCHORS = ['account', 'general', 'models', 'agent-presets', 'remote-connection', 'dshm-cloud-sync', 'dshm-user-extensions'];

function body(src, start, end = '\n}') {
  const i = src.indexOf(start);
  const j = src.indexOf(end, i);
  assert.ok(i !== -1 && j > i, start);
  return src.slice(i, j + end.length);
}

function stripImportsAndExports(src) {
  return src.replace(/^import\b[\s\S]*?from\s+'[^']+';?[ \t]*$/gm, '').replace(/^export\s+/gm, '');
}

function wireValue(text) {
  assert.ok(text.startsWith('v1|'), 'cache wire must stay v1|');
  return JSON.parse(decodeURIComponent(text.slice(3)));
}

function wireOf(value) {
  return 'v1|' + encodeURIComponent(JSON.stringify(value));
}

function baseRecord() {
  return { host: 'host', rev: 'rev', release: 'version#build', savedAt: 1, sections: [],
    sidebarSlots: [], sidebarPanelSlots: [], forgeReview: false, shellSlotModes: [], domainRows: [] };
}

export function createSurfaceCacheRuntime(cache, surface) {
  const c = cache.replaceAll('\r\n', '\n'), s = surface.replaceAll('\r\n', '\n');
  const surfaceParts = [
    body(s, 'export function desktopSidebarPanelId(', '\n}'),
    body(s, 'export function safeDesktopNativePluginLabel(', '\n}'),
    ...(s.match(/^const MAX_SECTION_LABEL_CHARS: .*?;/gm) ?? [])
  ].join('\n');
  const source = stripImportsAndExports(surfaceParts + '\n' + c);
  const js = stripTypeScriptTypes(source);
  let store = new Map();
  const prefs = {
    getSync: (key, fallback) => store.has(key) ? store.get(key) : fallback,
    putSync: (key, value) => { store.set(key, value); },
    deleteSync: key => { store.delete(key); },
    flush: () => Promise.resolve()
  };
  const field = (obj, key) => obj !== null && obj !== undefined && typeof obj === 'object' && key in obj ? obj[key] : undefined;
  const getString = (obj, key) => typeof field(obj, key) === 'string' ? field(obj, key) : undefined;
  const getNumber = (obj, key) => typeof field(obj, key) === 'number' ? field(obj, key) : undefined;
  const getBoolean = (obj, key) => typeof field(obj, key) === 'boolean' ? field(obj, key) : undefined;
  const getArray = (obj, key) => Array.isArray(field(obj, key)) ? field(obj, key) : undefined;
  const getRecord = (obj, key) => {
    const value = field(obj, key);
    return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
  };
  const api = runInNewContext(js + '\n;({ saveDesktopSurfaceCache, decodeDesktopSurfaceCache, readDesktopSurfaceCache })', {
    preferences: { getPreferencesSync: () => prefs },
    getField: field, getString, getNumber, getBoolean, getArray, getRecord,
    DESKTOP_DOMAIN_REGISTRY_SLOT_IDS: [],
    DESKTOP_NATIVE_PLUGIN_MODE_SHELL_LEADING: 'shell-leading',
    DESKTOP_NATIVE_PLUGIN_MODE_SHELL_BOTTOM: 'shell-bottom',
    DESKTOP_NATIVE_PLUGIN_MODE_SHELL_QUOTA_NOTICE: 'shell-quota-notice',
    DESKTOP_NATIVE_PLUGIN_MODE_ROOT_SLOT: 'root-slot',
    DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER_DIRECTORY_FLOW: 'workspace-picker-directory-flow',
    DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST: 'workspace-toast',
    DESKTOP_NATIVE_PLUGIN_MODE_CONTEXT_MENU_BUTTON: 'context-menu-button',
    DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_PICKER: 'workspace-picker',
    DESKTOP_NATIVE_PLUGIN_MODE_WORKSPACE_TOAST_CONTENT: 'workspace-toast-content',
    desktopSidebarSlotIds: () => [],
    desktopPluginSectionId: value => typeof value === 'string' && value.indexOf('plugin-section:') === 0 ?
      value.substring('plugin-section:'.length) : '',
    PLUGIN_SECTION_ID_PREFIX: 'plugin-section:',
    validSurfaceManifestRev: value => typeof value === 'string' && value.length > 0 && value.length <= 256 &&
      /^[A-Za-z0-9._:-]+$/.test(value),
    validSurfaceReleasePart: value => typeof value === 'string' && value.length > 0 && /^[A-Za-z0-9._:-]+$/.test(value)
  });
  return {
    encode(record) {
      store = new Map();
      api.saveDesktopSurfaceCache({}, record);
      return store.get('surfaceCache') ?? '';
    },
    decode(text, host) { return api.decodeDesktopSurfaceCache(text, host); },
    read(text, host) {
      store = new Map([['surfaceCache', text]]);
      const record = api.readDesktopSurfaceCache({}, host);
      return { record, cleared: !store.has('surfaceCache') };
    }
  };
}

function verifyCodec(runtime) {
  const sections = ANCHORS.map((before, i) => ({
    id: 'plugin-' + i, label: i % 2 === 0 ? '模型 · ' + i : '設定 🚀 ' + i, before: before
  }));
  sections.push({ id: 'plugin-plain', label: '无锚点 ✓' });
  const text = runtime.encode({ ...baseRecord(), sections: sections });
  assert.ok(text.startsWith('v1|') && text.length <= 8192);
  const wire = wireValue(text);
  assert.equal(wire.s.length, sections.length);
  for (let i = 0; i < sections.length; i++) {
    assert.equal(wire.s[i].length, 3, 'sections s entries must be [id,label,before]');
    assert.deepEqual(wire.s[i], [sections[i].id, sections[i].label, sections[i].before ?? '']);
  }
  const decoded = runtime.decode(text, 'host');
  assert.ok(decoded, 'valid cache must hit');
  assert.deepEqual(Array.from(decoded.sections, row => [row.id, row.label, row.before ?? '']),
    sections.map(row => [row.id, row.label, row.before ?? '']), 'unicode labels, order and before must survive');
  assert.equal(wireValue(runtime.encode({ ...baseRecord(), sections: [] })).s.length, 0);
  const emptyRead = runtime.read(wireOf({ ...wire, s: [] }), 'host');
  assert.ok(emptyRead.record && emptyRead.record.sections.length === 0 && !emptyRead.cleared, 'empty sections stay compatible');
  const dirty = wireValue(runtime.encode({ ...baseRecord(), sections: [{ id: 'plugin-bad', label: 'Bad', before: 'settings.general' }] }));
  assert.equal(dirty.s[0][2], '', 'invalid anchor must not be persisted');
  const oldWire = { ...wire, s: sections.map(row => [row.id, row.label]) };
  const oldText = wireOf(oldWire);
  assert.equal(runtime.decode(oldText, 'host'), undefined, 'old two-element non-empty cache must miss');
  const oldRead = runtime.read(oldText, 'host');
  assert.equal(oldRead.record, undefined, 'old cache must re-probe');
  assert.equal(oldRead.cleared, true, 'old cache miss must clear stored key');
  const mixed = { ...wire, s: [wire.s[0], [sections[1].id, sections[1].label]] };
  assert.equal(runtime.decode(wireOf(mixed), 'host'), undefined, 'mixed old/new sections must miss');
  for (const bad of ['unknown', 'settings.general', 'general ', '插件', 'general\n']) {
    const badWire = { ...wire, s: wire.s.map((entry, i) => i === 0 ? [entry[0], entry[1], bad] : entry) };
    assert.equal(runtime.decode(wireOf(badWire), 'host'), undefined, 'invalid anchor must be rejected: ' + JSON.stringify(bad));
  }
}

export function checkSectionAnchorCache({ cache, surface }, selfTest) {
  const runtime = createSurfaceCacheRuntime(cache, surface);
  verifyCodec(runtime);
  if (!selfTest) return;
  const cases = [
    ['decode loses before', {
      ...runtime,
      decode(text, host) {
        const record = runtime.decode(text, host);
        return record === undefined ? undefined : { ...record, sections: record.sections.map(row => ({ id: row.id, label: row.label })) };
      }
    }],
    ['encode writes two-element sections', {
      ...runtime,
      encode(record) {
        const wire = wireValue(runtime.encode(record));
        wire.s = wire.s.map(entry => entry.slice(0, 2));
        return wireOf(wire);
      }
    }],
    ['decode accepts old two-element cache', {
      ...runtime,
      decode(text, host) {
        const record = runtime.decode(text, host);
        if (record !== undefined) return record;
        const wire = wireValue(text);
        return { ...baseRecord(), sections: (wire.s ?? []).filter(Array.isArray).map(entry => ({
          id: entry[0], label: entry[1], before: entry[2] ?? '' })) };
      }
    }],
    ['missed read keeps stale key', {
      ...runtime,
      read(text, host) {
        const result = runtime.read(text, host);
        return { record: result.record, cleared: false };
      }
    }]
  ];
  for (const [label, mutant] of cases) {
    assert.throws(() => verifyCodec(mutant), assert.AssertionError, label);
  }
}
