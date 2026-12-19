import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const ns = 'ui-sidebar-documentpreview';
const row = (newFilePreview, revision = 5) => ({ ns, revision, value: { newFilePreview } });
const describe = (...namespaces) => ({ writable: true, namespaces });
const ok = value => ({ ok: true, value });

function method(source, name) {
  const start = source.search(new RegExp('^  private (?:async )?' + name + '\\(', 'm'));
  const end = source.indexOf('\n  }', start);
  assert.ok(start >= 0 && end > start, name);
  return source.slice(start, end + 4);
}

async function replay({ shared, prefs, apply, save }) {
  const code = [shared, prefs, 'class General {', apply, save, '}',
    '({ General, read: readDesktopGeneralHostDocuments })'].join('\n')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const { General, read } = runInNewContext(stripTypeScriptTypes(code), { $r: id => id });
  const before = row(false);
  // Other General toggles also have boolean fields. They must never supply the preview switch.
  const others = [{ ns: 'action-cards', revision: 2, value: { enabled: true } },
    { ns: 'session-log-deepseek', revision: 3, value: { enabled: false } }];
  assert.equal(read(describe(...others)).preview, undefined);
  for (const value of [undefined, null, 0, 1, 'true', {}, []]) {
    assert.equal(read(describe(row(value))).preview, undefined, 'reject non-boolean preview');
  }
  for (const entry of [{ ...before, ns: ns + '.other' }, row(true, -1), row(true, 0.1),
    { ...before, value: { enabled: true } }]) {
    assert.equal(read(describe(entry)).preview, undefined, 'reject wrong namespace, revision or field');
  }
  assert.equal(read(describe(row(true, 0))).preview?.value.newFilePreview, true, 'accept true');
  assert.equal(read(describe(before)).preview?.value.newFilePreview, false, 'accept false');
  assert.equal(read({ writable: 1, namespaces: [before] }).writable, false);

  function fixture(...answers) {
    const calls = [];
    const settingsHost = { call: async (endpoint, body) => {
      calls.push([endpoint, body]);
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    } };
    const page = Object.assign(new General(), { active: true, desktopShortcuts: true, sourceOwner: 'A', settingsHost,
      pluginPoolParked: false, writable: true, previewSaving: false, previewFailed: false, previewToggleEpoch: 0,
      loadEpoch: 0, toggleReadEpoch: 0 });
    const set = (...entries) => page.applyToggleDocuments(read(describe(...entries)));
    set(before);
    return { page, calls, set, endpoints: () => calls.map(([endpoint]) => endpoint) };
  }

  const accept = fixture(ok(row(true, 6)), ok(row(false, 7)));
  const { page } = accept;
  const write = page.savePreview(true);
  assert.equal(page.previewSaving, true);
  assert.equal(page.previewDocument.value.newFilePreview, false, 'do not optimistically replace accepted state');
  const duplicate = page.savePreview(true);
  await Promise.all([write, duplicate]);
  assert.equal(accept.calls.length, 1, 'single-flight write');
  assert.equal(page.previewSaving, false);
  assert.equal(page.previewFailed, false);
  assert.equal(page.previewToggleEpoch, 1);
  assert.equal(page.previewDocument.revision, 6, 'save accepted revision');
  await page.savePreview(false);
  assert.deepEqual(JSON.parse(JSON.stringify(accept.calls)), [true, false].map((value, i) => ['settings/mutate',
    { ns, ops: [{ op: 'set', path: ['newFilePreview'], value }], expectedRevision: 5 + i }]), 'one field and correct revision');
  assert.equal(page.previewDocument.value.newFilePreview, false);
  accept.set(row(true, 6));
  assert.equal(page.previewDocument.revision, 7, 'ignore stale reads');
  accept.set(...others, row(false, 7));
  assert.equal(page.recommendationDocument?.revision, 2);
  assert.equal(page.uploadDocument?.revision, 3);
  assert.equal(page.previewDocument.revision, 7, 'preserve preview with unrelated settings');
  page.applyToggleDocuments(read(describe()));
  assert.equal(page.previewDocument, undefined, 'remove a withdrawn preference on a complete read');

  for (const patch of [{ active: false }, { pluginPoolParked: true }, { writable: false },
    { settingsHost: undefined }, { previewDocument: undefined }]) {
    const f = fixture();
    Object.assign(f.page, patch);
    await f.page.savePreview(true);
    assert.equal(f.calls.length, 0, 'unavailable or read-only preview');
  }
  const unchanged = fixture();
  await unchanged.page.savePreview(false);
  assert.equal(unchanged.calls.length, 0, 'no-op must not write');

  const newer = fixture(ok(row(true, 6)));
  const stale = newer.page.savePreview(true);
  newer.set(row(false, 9));
  await stale;
  assert.equal(newer.page.previewDocument.revision, 9, 'late success cannot replace a newer revision');
  const withdrawn = fixture(ok(row(true, 6)));
  const delayed = withdrawn.page.savePreview(true);
  withdrawn.page.applyToggleDocuments(read(describe()));
  await delayed;
  assert.equal(withdrawn.page.previewDocument, undefined, 'a withdrawn preference cannot be resurrected');
  const conflict = { ok: false, error: { code: 'settings/conflict' } };
  for (const change of [{ sourceOwner: 'B' }, { settingsHost: undefined }, { active: false }, { previewToggleEpoch: 2 }]) {
    for (const answer of [ok(row(true, 6)), conflict, new Error('late')]) {
      const f = fixture(answer);
      const pending = f.page.savePreview(true);
      Object.assign(f.page, change);
      await pending;
      assert.equal(f.page.previewDocument.revision, 5, 'ignore a stale result after the owner changed');
      assert.equal(f.page.previewFailed, false, 'a stale response cannot publish an error');
      assert.equal(f.calls.length, 1, 'a stale conflict cannot trigger a refresh');
    }
  }
  for (const refusal of [conflict, ok(row(false, 6)),
    ok(row(true, 4)), ok({ ...row(true, 6), ns: 'unrelated' })]) {
    const f = fixture(refusal, ok(describe(row(false, 8))));
    await f.page.savePreview(true);
    assert.deepEqual(f.endpoints(), ['settings/mutate', 'settings/describe'], 'conflict must refresh once, never retry');
    assert.equal(f.page.previewDocument.revision, 8);
    assert.equal(f.page.previewFailed, true);
    assert.equal(f.page.previewSaving, false);
  }
  for (const change of [{ sourceOwner: 'B' }, { settingsHost: undefined }]) {
    let finish;
    const f = fixture(conflict, new Promise(resolve => { finish = resolve; }));
    const pending = f.page.savePreview(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.endpoints(), ['settings/mutate', 'settings/describe']);
    Object.assign(f.page, change);
    finish(ok(describe(row(true, 9))));
    await pending;
    assert.equal(f.page.previewDocument.revision, 5, 'ignore stale conflict refresh after changing source');
  }
  for (const refusal of [new Error('fixture failure'), { ok: false, error: { code: 'refused' } }]) {
    const f = fixture(refusal, ok(row(true, 6)));
    await f.page.savePreview(true);
    assert.deepEqual(f.endpoints(), ['settings/mutate']);
    assert.equal(f.page.previewDocument.value.newFilePreview, false);
    assert.equal(f.page.previewFailed, true, 'report refused writes');
    assert.equal(f.page.previewSaving, false);
    await f.page.savePreview(true);
    assert.equal(f.page.previewFailed, false, 'clear failure on successful retry');
    assert.equal(f.page.previewDocument.revision, 6);
  }
}

export async function checkGeneralPreview(root, selfTest) {
  const read = path => readFileSync(join(root, path + '.ets'), 'utf8').replaceAll('\r\n', '\n');
  const dir = 'entry/src/main/ets/';
  const page = read(dir + 'view/SettingsGeneral');
  const aliases = read('dshcompat/src/main/ets/Aliases').match(/^export const SETTINGS_(?:MUTATE_ENDPOINT|DESCRIBE_ENDPOINT|CONFLICT)\b.*$/gm);
  const inputs = {
    shared: [...aliases, read('connection/src/main/ets/protocol/JsonValue'),
      read(dir + 'desktop/DesktopPluginSettingsModel')].join('\n'),
    prefs: read(dir + 'desktop/DesktopGeneralHostPreferences'),
    apply: ['applyToggleDocuments', 'loadTogglePreferences'].map(key => method(page, key)).join('\n'),
    save: method(page, 'savePreview')
  };
  await replay(inputs);
  if (!selfTest) return;
  for (const [key, original, replacement, message] of [
    ['prefs', "getBoolean(document.value, 'newFilePreview') !== undefined", 'true', /reject non-boolean/],
    ['prefs', "'expectedRevision': document.revision", "'expectedRevision': 0", /correct revision/],
    ['apply', 'owner !== this.sourceOwner ||', '', /stale conflict refresh/],
    ['apply', '|| host !== this.settingsHost', '', /stale conflict refresh/],
    ['apply', 'preview.revision >=', 'true || preview.revision >=', /ignore stale reads/],
    ['save', "host, document, 'newFilePreview', enabled", "host, document, 'enabled', enabled", /correct revision/],
    ['save', 'this.previewSaving ||', '', /single-flight/],
    ['save', '!this.writable ||', '', /read-only/],
    ['save', 'this.pluginPoolParked ||', '', /read-only/],
    ['save', 'this.settingsHost !== host ||', '', /ignore a stale result/],
    ['save', 'owner !== this.sourceOwner ||', '', /ignore a stale result/],
    ['save', 'epoch !== this.previewToggleEpoch ||', '', /ignore a stale result/],
    ['save', 'saved.revision >= this.previewDocument.revision', 'true', /late success/],
    ['save', 'result.error?.code === SETTINGS_CONFLICT ||', '', /refresh once/],
    ['save', 'this.previewFailed = false;', '', /clear failure/]
  ]) {
    const changed = inputs[key].replace(original, replacement);
    assert.ok(changed !== inputs[key], 'mutation missing ' + original);
    await assert.rejects(replay({ ...inputs, [key]: changed }), message);
  }
}
