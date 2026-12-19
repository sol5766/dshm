// Replay rc.4 import answers with the actual connection JSON helpers. No filesystem upload or account request.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const failures = [
  'too-large', 'unreadable-archive', 'missing-manifest', 'missing-index', 'unsupported-version',
  'no-conversations', 'workspace-not-found', 'busy', 'signed-out', 'no-chat-account',
  'account-request-failed', 'export-failed', 'export-timeout', 'download-failed', 'staging-failed'
];
const owner = 'test-"工作区"';
const secret = 'not-for-display';
const skip = { conversationId: secret, title: null, reason: secret };
const summary = {
  workspaceId: owner, workspacePath: secret, sessionIds: [secret, 'second'], skipped: [skip, { ...skip, title: secret }],
  conversationCount: 7, omittedByLimit: 3
};
const success = (value = summary, extra = {}) => ({ type: 'outcome', outcome: { ok: true, value, ...extra } });
const failure = (reason, message = secret) => ({ type: 'outcome', outcome: { ok: false, error: { reason, message } } });
const writing = (done, total) => ({ type: 'progress', done, total });
const download = (received, total) => ({ type: 'download', received, total });
const line = JSON.stringify;
const plain = value => value === undefined ? undefined : JSON.parse(line(value));

function replay(json, model, checkLimit = false) {
  const src = [json, model.replace(/^import .+ from 'connection';$/m, ''),
    '({ limits: desktopChatImportLimits, Reader: DesktopChatImportReader })'].join('\n').replace(/^export /gm, '');
  const { limits, Reader } = runInNewContext(stripTypeScriptTypes(src));
  const cap = { maxUploadBytes: 5 * 1024 ** 3, maxSessions: 1000, account: false };
  assert.deepEqual(plain(limits({ ...cap, ignored: secret })), cap);
  assert.equal(limits({ ...cap, account: true }).account, true);
  for (const bad of [undefined, null, [], {}, { ...cap, account: 'false' }, { ...cap, account: undefined }]) {
    assert.equal(limits(bad), undefined);
  }
  for (const field of ['maxUploadBytes', 'maxSessions']) {
    for (const bad of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '8', null, undefined]) {
      assert.equal(limits({ ...cap, [field]: bad }), undefined, field);
    }
  }

  // Reused account export, repeated polls, unknown download size, then a count that excludes the skipped attempts.
  const account = new Reader(owner, '/fixture');
  for (const [event, phase, done = 0, total = 0] of [
    [{ type: 'export', state: 'requesting' }, 'requesting'],
    [{ type: 'export', state: 'waiting' }, 'waiting'],
    [{ type: 'export', state: 'waiting' }, 'waiting'],
    [download(32, null), 'downloading', 32],
    [download(64, 0), 'downloading', 64],
    [download(100, 128), 'downloading', 100, 128],
    [writing(0, 2), 'importing', 0, 2], [writing(1, 2), 'importing', 1, 2], [writing(2, 2), 'importing', 2, 2]
  ]) {
    assert.equal(account.take(line({ ...event, ignored: secret })), true, phase);
    assert.deepEqual(plain(account.progress), { phase, done, total });
  }
  const reusedExportAt = 1723456789000;
  assert.equal(account.take(line(success({ ...summary, workspacePath: '/fixture' }, { reusedExportAt }))), true);
  const expected = { ok: true, reason: '', imported: 2, skipped: 2, conversationCount: 7, omittedByLimit: 3 };
  assert.deepEqual(plain(account.finish()), { ...expected, reusedExportAt });
  assert.equal(account.progress, undefined);
  assert.equal(account.take(line(failure('busy'))), false);
  assert.deepEqual(plain(account.finish()), { ...expected, reusedExportAt });
  assert.ok(!line(account).includes(secret));

  // A file import may have fewer successes than the progress target. Its response has no export timestamp.
  const upload = new Reader(owner);
  assert.equal(upload.take(line(writing(0, 2))), true);
  const allSkipped = { ...summary, conversationCount: 2, omittedByLimit: 0, sessionIds: [] };
  assert.equal(upload.take(line(success(allSkipped)) + '\r'), true);
  assert.deepEqual(plain(upload.finish()), { ...expected, imported: 0, conversationCount: 2, omittedByLimit: 0 });
  for (const reason of failures) {
    const reader = new Reader(owner);
    assert.equal(reader.take(line(failure(reason))), true, reason);
    assert.deepEqual(plain(reader.finish()), {
      ok: false, reason, imported: 0, skipped: 0, conversationCount: 0, omittedByLimit: 0
    });
    assert.ok(!line(reader).includes(secret), reason);
  }

  const interrupted = new Reader();
  assert.equal(interrupted.take(line(writing(1, 3))), true);
  assert.equal(interrupted.finish(), undefined);
  assert.equal(interrupted.take(line(success())), false);
  const invalid = (bad, first) => {
    const reader = new Reader(owner, summary.workspacePath);
    if (first) assert.equal(reader.take(line(first)), true);
    assert.equal(reader.take(typeof bad === 'string' ? bad : line(bad)), false, 'invalid line accepted');
    assert.equal(reader.take(line(success())), false, 'bad stream recovered');
    assert.equal(reader.finish(), undefined, 'previous outcome survived a corrupt stream');
    assert.equal(reader.progress, undefined);
  };
  for (const bad of [
    '', 'null', 'not JSON', '{}\n{}', [], {}, { type: 'export', state: 'failed' }, { type: 'unknown' },
    download(1, undefined), download(2, 1), download(-1, null), download(2, '2'), writing(1, null),
    writing(-1, 1), writing(3, 2), writing(0, 0), writing(1, 1.5), writing(1, Number.MAX_SAFE_INTEGER + 1),
    { type: 'outcome', outcome: null }, { type: 'outcome', outcome: { ok: 1, value: summary } },
    failure('unexpected'), failure('busy', null), success(summary, { reusedExportAt: null }),
    success(summary, { reusedExportAt: 8640000000000001 }), success(summary, { reusedExportAt: '0' })
  ]) invalid(bad);
  for (const change of [
    { workspaceId: 'other' }, { workspacePath: undefined }, { workspacePath: '/elsewhere' },
    { conversationCount: 3 }, { omittedByLimit: -1 },
    { sessionIds: ['id', null] }, { sessionIds: secret }, { skipped: {} }, { skipped: [skip, null] },
    { skipped: [skip, { ...skip, title: 1 }] }, { skipped: [skip, { ...skip, conversationId: 8 }] },
    { skipped: [skip, { ...skip, reason: null }] }
  ]) invalid(success({ ...summary, ...change }));
  invalid(success(), success());
  invalid(failure('busy'), success());
  invalid(writing(1, 2), failure('busy'));
  invalid('broken', success());
  invalid(writing(0, 2), writing(1, 2));
  invalid(writing(1, 3), writing(1, 2));
  invalid(download(1, 2), writing(0, 1));
  if (checkLimit) invalid(line(success()).padEnd(8 * 1024 * 1024 + 1));
}

function replayCopy(copy, queue, resources) {
  const size = queue.match(/export function desktopQueueFileSize\([\s\S]*?\n}/)?.[0];
  assert.ok(size, 'attachment file size formatter');
  const src = [size, copy.replace(/^import .+;$/gm, ''),
    '({ desktopChatImportError, desktopChatImportSize, desktopChatImportProgressText, desktopChatImportSummary })']
    .join('\n').replace(/^export /gm, '');
  let locale;
  const api = runInNewContext(stripTypeScriptTypes(src), {
    $r: (key, ...args) => ({ key: key.replace(/^app\.string\.desktop_chat_import_/, ''), args }),
    i18n: { System: { getAppPreferredLanguage: () => locale } }
  });
  const { desktopChatImportSize: format, desktopChatImportError: error,
    desktopChatImportProgressText: progress, desktopChatImportSummary: summaryText } = api;
  const msg = (key, ...args) => ({ key, args });
  for (const [bytes, text] of [
    [0, '0B'], [1023, '1023B'], [1024, '1.0KB'], [10 * 1024, '10KB'], [1.5 * 1024 ** 2, '1.5MB'],
    [66.6 * 1024 ** 2, '67MB'], [5 * 1024 ** 3, '5.0GB']
  ]) assert.equal(format(bytes), text);
  const messages = [];
  for (const reason of failures) {
    const expected = msg('error_' + reason.replaceAll('-', '_'));
    if (reason === 'too-large') expected.args.push('5.0GB');
    assert.deepEqual(error(reason, 5 * 1024 ** 3), expected);
    messages.push(expected);
  }
  assert.deepEqual(error('not-zip', 0), msg('error_unreadable_archive'));
  assert.deepEqual(error('file-read', 0), msg('error_file_read'));
  assert.deepEqual(error('transport', 0), msg('error_transport'));
  assert.deepEqual(error('request-failed', 0), msg('error_transport'));
  assert.deepEqual(error('preflight', 0), msg('error_preflight'));
  assert.deepEqual(error(secret, 0), msg('error_transport'));
  messages.push(msg('error_file_read'), msg('error_preflight'), msg('error_transport'));
  for (const [phase, done, total, expected] of [
    ['uploading', 2, 3, msg('uploading', '66%')], ['reading', 0, 0, msg('importing')],
    ['requesting', 0, 0, msg('requesting_export')], ['waiting', 0, 0, msg('waiting_export')],
    ['downloading', 1024, 0, msg('downloading_size', '1.0KB')], ['downloading', 5, 6, msg('downloading', '83%')],
    ['importing', 0, 2, msg('importing_count', '0', '2')]
  ]) {
    assert.deepEqual(progress({ phase, done, total }), expected);
    messages.push(expected);
  }
  for (const [lang, entries] of Object.entries(resources)) {
    locale = lang === 'base' ? 'zh-CN' : 'en-US';
    const table = new Map(entries.string.map(({ name, value }) => [name.replace(/^desktop_chat_import_/, ''), value]));
    const expected = [...messages];
    for (const key of ['drop', 'drop_active', 'drop_hint', 'source', 'source_account', 'source_file', 'account_fallback',
      'account_signed_out', 'sign_in', 'file', 'change_file', 'workspace', 'choose_workspace', 'one_time_note',
      'cancel', 'close', 'waiting_export_hint', 'done']) expected.push(msg(key));
    expected.push(msg('limit_note', '1000'));
    assert.deepEqual(plain(summaryText({ ok: false }, secret)), []);
    const stamp = 0;
    const time = new Date(stamp).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
    for (const count of [0, 1, 2]) {
      const data = { ok: true, imported: count, skipped: count, omittedByLimit: count };
      const form = count === 1 ? '_one' : '_other';
      const rows = [msg('result_imported' + form, String(count), owner)];
      if (count > 0) {
        data.reusedExportAt = stamp;
        rows.push(msg('result_skipped' + form, String(count)), msg('result_reused_export', time),
          msg('result_omitted' + form, String(count)));
      }
      assert.deepEqual(plain(summaryText(data, owner)), rows);
      expected.push(...rows);
    }
    for (const { key, args } of expected) {
      const text = table.get(key);
      assert.ok(text, lang + ' missing ' + key);
      assert.deepEqual(text.match(/%\d+\$s/g) ?? [], args.map((_, index) => '%' + (index + 1) + '$s'), key);
      assert.doesNotMatch(text, /\{message\}/);
    }
    assert.match(table.get('error_transport'), lang === 'base' ? /重复/ : /duplicate/i);
    assert.match(table.get('limit_note'), lang === 'base' ? /重复/ : /duplicate/i);
  }
}

export function checkChatImportModel(root, selfTest) {
  const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
  const json = read('connection/src/main/ets/protocol/JsonValue.ets');
  const model = read('entry/src/main/ets/desktop/DesktopChatImportModel.ets');
  const copy = read('entry/src/main/ets/desktop/DesktopChatImportCopy.ets');
  const queue = read('entry/src/main/ets/desktop/DesktopPromptQueue.ets');
  const resources = Object.fromEntries(['base', 'en_US'].map(lang =>
    [lang, JSON.parse(read('entry/src/main/resources/' + lang + '/element/desktop_chat_import.json'))]));
  replay(json, model, true);
  replayCopy(copy, queue, resources);
  if (!selfTest) return;
  for (const [from, to] of [
    ['Math.floor', 'Math.round'],
    ['error_transport\')', "error_transport', reason)"],
    ['result.reusedExportAt !== undefined', 'result.reusedExportAt'],
    ['result_omitted_one', 'result_omitted_other']
  ]) {
    assert.ok(copy.includes(from), from);
    assert.throws(() => replayCopy(copy.replace(from, to), queue, resources), assert.AssertionError, from);
  }
  for (const [from, to] of [
    ['account === undefined', 'false'],
    ['Number.isSafeInteger(value)', 'true'],
    ['target !== workspaceId', 'false'],
    ['path !== workspacePath', 'false'],
    ['!IMPORT_FAILURES.includes(reason)', 'false'],
    ['reason: reason, imported:', "reason: getString(error, 'message'), imported:"],
    ['getString(error, \'message\') === undefined', 'false'],
    ["getField(row, 'total') === null", "getField(row, 'total') === undefined"],
    ['!skipped.every(validSkip)', 'false'],
    ['result.reusedExportAt = stamp', 'result.reusedExportAt = 0'],
    ['next.done >= current.done', 'true'],
    ['this.outcome !== undefined || line.length', 'line.length'],
    ['this.outcome = undefined;', ''],
    ['if (this.ended)', 'if (false)']
  ]) {
    assert.ok(model.includes(from), from);
    assert.throws(() => replay(json, model.replace(from, to)), assert.AssertionError, from);
  }
}
